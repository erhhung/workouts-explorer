import type { Map as MapLibreMap } from "maplibre-gl";

const NATIVE_KEYS = ["name:nonlatin", "name", "name:local", "name_local"];
const ENGLISH_KEYS = ["name:en", "name_en"];
const NAME_KEYS = new Set([...NATIVE_KEYS, ...ENGLISH_KEYS, "name:latin"]);
const isNameKey = (value: unknown) =>
  typeof value === "string" &&
  (NAME_KEYS.has(value) || /^name(?::[a-z][a-z0-9_-]*|_[a-z]{2,3})$/i.test(value));

export function preferredName(
  native: string | null | undefined,
  english: string | null | undefined,
  preferEnglish = false,
) {
  const local = native?.trim() || undefined;
  const translated = english?.trim() || undefined;
  const text = (preferEnglish ? (translated ?? local) : (local ?? translated)) ?? "";
  const other = preferEnglish ? local : translated;
  return { text, alternate: other && other !== text ? other : undefined };
}

export function mapNameFallback(preferEnglish: boolean, original?: unknown): unknown[] {
  const keys = preferEnglish
    ? [...ENGLISH_KEYS, ...NATIVE_KEYS, "name:latin"]
    : [...NATIVE_KEYS, ...ENGLISH_KEYS, "name:latin"];
  return [
    "case",
    ...keys.flatMap((key) => [
      ["all", ["==", ["typeof", ["get", key]], "string"], ["!=", ["get", key], ""]],
      ["get", key],
    ]),
    original ?? "",
  ];
}

function containsName(value: unknown): boolean {
  if (typeof value === "string") return /\{(name(?::[^}]+|_[^}]+)?)\}/.test(value);
  return (
    Array.isArray(value) &&
    ((value[0] === "get" && value.length === 2 && isNameKey(value[1])) || value.some(containsName))
  );
}

function nameOnly(value: unknown): boolean {
  if (typeof value === "string") {
    const tokens = [...value.matchAll(/\{([^}]+)\}/g)];
    return (
      !value.trim() ||
      Boolean(
        tokens.length &&
        tokens.every((match) => isNameKey(match[1])) &&
        !value.replace(/\{[^}]+\}/g, "").trim(),
      )
    );
  }
  if (!Array.isArray(value)) return false;
  if (value[0] === "get") return value.length === 2 && isNameKey(value[1]);
  if (value[0] === "coalesce") return value.slice(1).every(nameOnly);
  if (value[0] === "format")
    return value
      .slice(1)
      .filter((_, index) => index % 2 === 0)
      .every(nameOnly);
  return false;
}

export function localizeMapTextField(value: unknown, preferEnglish: boolean): unknown {
  if (!containsName(value)) return value;
  const original =
    typeof value === "string"
      ? ["coalesce", ...[...value.matchAll(/\{([^}]+)\}/g)].map((match) => ["get", match[1]])]
      : value;
  const fallback = mapNameFallback(preferEnglish, original);
  if (nameOnly(value)) return fallback;
  if (Array.isArray(value) && value[0] === "coalesce" && nameOnly(value[1])) return fallback;
  if (typeof value === "string") {
    const parts: unknown[] = ["concat"];
    let cursor = 0;
    for (const match of value.matchAll(/\{([^}]+)\}/g)) {
      if (match.index! > cursor) parts.push(value.slice(cursor, match.index));
      parts.push(
        isNameKey(match[1])
          ? mapNameFallback(preferEnglish, ["get", match[1]])
          : ["coalesce", ["get", match[1]], ""],
      );
      cursor = match.index! + match[0].length;
    }
    if (cursor < value.length) parts.push(value.slice(cursor));
    return parts;
  }
  if (!Array.isArray(value) || value[0] === "literal") return value;
  return value.map((part, index) =>
    index === 0 ? part : localizeMapTextField(part, preferEnglish),
  );
}

const originalLabels = new WeakMap<MapLibreMap, Map<string, { layer: object; value: unknown }>>();

export function applyMapLabelLanguage(map: MapLibreMap, preferEnglish: boolean) {
  let labels = originalLabels.get(map);
  if (!labels) {
    labels = new Map();
    originalLabels.set(map, labels);
  }
  const present = new Set<string>();
  for (const layer of map.getStyle().layers ?? []) {
    if (layer.type !== "symbol") continue;
    const value = layer.layout?.["text-field"];
    if (value === undefined) continue;
    const live = map.getLayer(layer.id);
    if (!live) continue;
    present.add(layer.id);
    let original = labels.get(layer.id);
    if (!original || original.layer !== live) {
      original = { layer: live, value };
      labels.set(layer.id, original);
    }
    const translated = localizeMapTextField(original.value, preferEnglish);
    if (JSON.stringify(value) !== JSON.stringify(translated))
      map.setLayoutProperty(layer.id, "text-field", translated);
  }
  for (const id of labels.keys()) if (!present.has(id)) labels.delete(id);
}
