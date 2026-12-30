import type { StyleSpecification } from "maplibre-gl";

type Entry<T> = { value: T; expires: number; bytes: number };
const TTL = 5 * 60_000;
class ProviderStyleError extends Error {}

class MetadataCache<T> {
  private entries = new Map<string, Entry<T>>();
  constructor(
    private capacity: number,
    private budget: number,
  ) {}
  get(key: string) {
    const entry = this.entries.get(key);
    if (!entry) return;
    this.entries.delete(key);
    if (entry.expires <= Date.now()) return;
    this.entries.set(key, entry);
    return entry.value;
  }
  set(key: string, value: T) {
    this.entries.delete(key);
    const bytes = new TextEncoder().encode(JSON.stringify(value)).length;
    if (bytes > this.budget) return;
    this.entries.set(key, { value, expires: Date.now() + TTL, bytes });
    let bytesUsed = [...this.entries.values()].reduce((sum, entry) => sum + entry.bytes, 0);
    while (this.entries.size > this.capacity || bytesUsed > this.budget) {
      const oldest = this.entries.keys().next().value!;
      bytesUsed -= this.entries.get(oldest)!.bytes;
      this.entries.delete(oldest);
    }
  }
}

function recognizedURL(value: string) {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.host === "api.maptiler.com" &&
      !url.username &&
      !url.password &&
      /^\/maps\/(streets|outdoor)-v4(-dark)?\/style\.json$/.test(url.pathname)
    );
  } catch {
    return false;
  }
}

function resourceURL(value: string, base: string) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return value;
  let resolved = new URL(value, base).href;
  for (const [token] of value.matchAll(/\{[^}]+\}/g))
    resolved = resolved.replaceAll(encodeURIComponent(token), token);
  return resolved;
}

function imageCandidates(value: unknown): unknown[][] | undefined {
  if (!Array.isArray(value) || value[0] !== "coalesce" || value.length < 3) return;
  const candidates = value.slice(1);
  if (
    !candidates.every(
      (arg) =>
        Array.isArray(arg) &&
        arg.length === 2 &&
        arg[0] === "image" &&
        (typeof arg[1] === "string" ||
          (Array.isArray(arg[1]) &&
            arg[1].length === 2 &&
            arg[1][0] === "get" &&
            ["class", "subclass", "cuisine"].includes(arg[1][1]))),
    ) ||
    typeof candidates.at(-1)[1] !== "string"
  )
    return;
  return candidates;
}

function shieldExpression(value: unknown) {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value[0] === "concat" &&
    value[1] === "transportation:" &&
    Array.isArray(value[2]) &&
    value[2][0] === "case" &&
    JSON.stringify(value[2].at(-1)) ===
      JSON.stringify(["concat", "road_", ["to-string", ["get", "ref_length"]]])
  );
}

async function jsonAsset(url: string, signal: AbortSignal, kind: string) {
  try {
    const response = await fetch(url, { signal, credentials: "omit" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const result: unknown = await response.json();
    signal.throwIfAborted();
    if (!result || typeof result !== "object" || Array.isArray(result))
      throw new Error("Invalid JSON object");
    return result as Record<string, unknown>;
  } catch (error) {
    signal.throwIfAborted();
    // Fetch/parser errors can contain provider keys. Report the failure without its URL or body.
    const status =
      error instanceof Error && /^HTTP \d+$/.test(error.message)
        ? error.message
        : "invalid or unavailable metadata";
    throw new ProviderStyleError(`Public map ${kind} could not be loaded (${status}).`);
  }
}

/** Exact catalogs avoid MapLibre's cold-worker coalesce(image(...)) availability race. */
export class ProviderStylePreparation {
  private styles = new MetadataCache<StyleSpecification>(8, 4 * 1024 * 1024);
  private catalogs = new MetadataCache<string[]>(16, 1024 * 1024);
  private current?: AbortController;
  private spriteAssets = new Set<string>();

  isSpriteError(url?: string) {
    return Boolean(url && this.spriteAssets.has(url));
  }

  private publish(
    style: string | StyleSpecification,
    apply: (style: string | StyleSpecification) => void,
  ) {
    this.spriteAssets.clear();
    if (typeof style !== "string") {
      const sprites =
        typeof style.sprite === "string" ? [{ url: style.sprite }] : (style.sprite ?? []);
      for (const sprite of sprites)
        for (const suffix of [".json", ".png", "@2x.json", "@2x.png"]) {
          const asset = new URL(sprite.url);
          asset.pathname += suffix;
          this.spriteAssets.add(asset.href);
        }
    }
    apply(style);
  }

  cancel() {
    const pending = Boolean(this.current);
    this.current?.abort();
    this.current = undefined;
    return pending;
  }

  load(
    url: string,
    pixelRatio: number,
    apply: (style: string | StyleSpecification) => void,
    failed: (error: Error) => void,
  ) {
    this.cancel();
    if (!recognizedURL(url)) {
      this.publish(url, apply);
      return;
    }
    const controller = new AbortController();
    this.current = controller;
    void this.prepare(url, controller.signal, pixelRatio).then(
      (style) => {
        if (this.current === controller && !controller.signal.aborted) {
          this.current = undefined;
          this.publish(style, apply);
        }
      },
      (error: Error) => {
        if (this.current === controller && !controller.signal.aborted) {
          this.current = undefined;
          failed(error);
        }
      },
    );
  }

  async prepare(
    url: string,
    signal: AbortSignal,
    pixelRatio = 1,
  ): Promise<string | StyleSpecification> {
    try {
      return await this.prepareStyle(url, signal, pixelRatio);
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof ProviderStyleError) throw error;
      throw new ProviderStyleError("Public map style preparation failed.");
    }
  }

  private async prepareStyle(
    url: string,
    signal: AbortSignal,
    pixelRatio: number,
  ): Promise<string | StyleSpecification> {
    signal.throwIfAborted();
    if (!recognizedURL(url)) return url;
    const suffix = pixelRatio > 1 ? "@2x" : "";
    const key = JSON.stringify([url, suffix]);
    const cached = this.styles.get(key);
    if (cached) return structuredClone(cached);
    const style = (await jsonAsset(url, signal, "style")) as unknown as StyleSpecification;
    const planet = style.sources?.maptiler_planet_v4;
    if (
      style.version !== 8 ||
      !Array.isArray(style.layers) ||
      planet?.type !== "vector" ||
      !planet.url ||
      new URL(planet.url, url).origin !== "https://api.maptiler.com" ||
      new URL(planet.url, url).pathname !== "/tiles/v4/tiles.json"
    )
      return url;
    const targets = style.layers.filter(
      (layer) =>
        layer.type === "symbol" &&
        layer.source === "maptiler_planet_v4" &&
        ((layer["source-layer"]?.startsWith("poi_") &&
          imageCandidates(layer.layout?.["icon-image"])) ||
          (layer.id === "Road shields" &&
            layer["source-layer"] === "road_label" &&
            shieldExpression(layer.layout?.["icon-image"]))),
    );
    if (!targets.length) return url;
    const sprites =
      typeof style.sprite === "string" ? [{ id: "default", url: style.sprite }] : style.sprite;
    if (!sprites?.length) throw new ProviderStyleError("Public map sprite catalog is missing.");
    const available = new Set<string>();
    for (const sprite of sprites) {
      const asset = new URL(sprite.url, url);
      asset.pathname += `${suffix}.json`;
      const catalogKey = JSON.stringify([url, sprite.id, asset.href]);
      let names = this.catalogs.get(catalogKey);
      if (!names) {
        const catalog = await jsonAsset(asset.href, signal, "sprite catalog");
        if (
          !Object.values(catalog).every(
            (entry) =>
              entry &&
              typeof entry === "object" &&
              "width" in entry &&
              typeof entry.width === "number" &&
              Number.isFinite(entry.width) &&
              entry.width > 0 &&
              "height" in entry &&
              typeof entry.height === "number" &&
              Number.isFinite(entry.height) &&
              entry.height > 0,
          )
        )
          throw new ProviderStyleError("Public map sprite catalog is invalid.");
        names = Object.keys(catalog);
        this.catalogs.set(catalogKey, names);
      }
      for (const name of names)
        available.add(sprite.id === "default" ? name : `${sprite.id}:${name}`);
    }
    const ids = [...available].sort();
    for (const layer of targets) {
      if (layer.type !== "symbol") continue;
      const original = layer.layout!["icon-image"];
      const candidates = imageCandidates(original);
      let replacement: unknown[];
      if (candidates) {
        const fallback = candidates.at(-1)![1] as string;
        if (fallback && !available.has(fallback))
          throw new ProviderStyleError(
            "Public map sprite catalog is missing its POI fallback image.",
          );
        replacement = ["case"];
        for (const [, candidate] of candidates.slice(0, -1)) {
          if (typeof candidate === "string") {
            replacement.push(available.has(candidate), candidate);
          } else {
            replacement.push(
              [
                "case",
                ["==", ["typeof", candidate], "string"],
                ["in", candidate, ["literal", ids]],
                false,
              ],
              candidate,
            );
          }
        }
        replacement.push(fallback);
      } else {
        replacement = [
          "case",
          ["==", ["typeof", ["get", "ref_length"]], "number"],
          ["case", [">", ["get", "ref_length"], 0], original, ""],
          "",
        ];
      }
      layer.layout = { ...layer.layout, "icon-image": replacement as never };
    }
    // Object styles do not retain the original URL as their relative-resource base.
    if (style.glyphs) style.glyphs = resourceURL(style.glyphs, url);
    style.sprite = sprites.map((sprite) => ({ ...sprite, url: resourceURL(sprite.url, url) }));
    for (const source of Object.values(style.sources)) {
      if ("url" in source && source.url) source.url = resourceURL(source.url, url);
      if ("tiles" in source && source.tiles)
        source.tiles = source.tiles.map((tile) => resourceURL(tile, url));
      if (source.type === "geojson" && typeof source.data === "string")
        source.data = resourceURL(source.data, url);
    }
    signal.throwIfAborted();
    this.styles.set(key, style);
    return structuredClone(style);
  }
}
