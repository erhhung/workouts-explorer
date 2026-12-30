import { createExpression, latest } from "@maplibre/maplibre-gl-style-spec";
import type { StyleSpecification } from "maplibre-gl";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ProviderStylePreparation } from "./providerSprites";

const url = "https://api.maptiler.com/maps/streets-v4/style.json?key=fixture";
const poi = [
  "coalesce",
  ["image", ["get", "subclass"]],
  ["image", ["get", "class"]],
  ["image", "dot"],
];
const shield = [
  "concat",
  "transportation:",
  [
    "case",
    ["==", ["get", "network"], "JP:national"],
    ["concat", "JP-national-highway_", ["to-string", ["get", "ref_length"]]],
    ["concat", "road_", ["to-string", ["get", "ref_length"]]],
  ],
];
const sprite = (names: string[]) =>
  Object.fromEntries(
    names.map((name) => [name, { width: 1, height: 1, x: 0, y: 0, pixelRatio: 1 }]),
  );
function style(): StyleSpecification {
  return {
    version: 8,
    sources: {
      maptiler_planet_v4: {
        type: "vector",
        url: "https://api.maptiler.com/tiles/v4/tiles.json?key=fixture",
      },
    },
    sprite: [
      { id: "default", url: "https://api.maptiler.com/sprites/general/sprite?key=fixture" },
      {
        id: "transportation",
        url: "https://api.maptiler.com/sprites/transportation/sprite?key=fixture",
      },
    ],
    glyphs: "https://api.maptiler.com/fonts/{fontstack}/{range}.pbf?key=fixture",
    layers: [
      {
        id: "Shopping",
        type: "symbol",
        source: "maptiler_planet_v4",
        "source-layer": "poi_shopping",
        layout: { "icon-image": poi as never, "text-field": "{name}" },
      },
      {
        id: "Road shields",
        type: "symbol",
        source: "maptiler_planet_v4",
        "source-layer": "road_label",
        layout: { "icon-image": shield as never },
      },
      {
        id: "Unrelated",
        type: "symbol",
        source: "maptiler_planet_v4",
        "source-layer": "poi_tourism",
        layout: { "icon-image": ["get", "class"] },
      },
    ],
  };
}
function response(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), { status });
}
function setup(document = style(), catalogs = ["dot", "shop", "second_hand", "food:kiosk"]) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const path = String(input);
    if (path.includes("/maps/")) return response(document);
    return response(
      sprite(
        path.includes("transportation") ? ["road_1", "road_3", "JP-national-highway_3"] : catalogs,
      ),
    );
  });
}
function evaluate(
  document: string | StyleSpecification,
  id: string,
  properties: Record<string, unknown>,
  images: string[] = [],
) {
  if (typeof document === "string") throw new Error("Expected prepared style");
  const layer = document.layers.find((layer) => layer.id === id)!;
  if (layer.type !== "symbol") throw new Error("Expected symbol");
  const parsed = createExpression(layer.layout!["icon-image"], latest.layout_symbol["icon-image"]);
  if (parsed.result !== "success") throw new Error(JSON.stringify(parsed.value));
  const value = parsed.value.evaluate(
    { zoom: 16 },
    { type: "Point", properties },
    {},
    undefined,
    images,
  );
  return typeof value === "string" || !value ? value : value.name;
}
const signal = () => new AbortController().signal;
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("provider sprite preparation", () => {
  test("uses actual catalogs, preserving candidate order and raw identifiers before any sprite is available", async () => {
    const original = style();
    const fetch = setup(original);
    const prepared = await new ProviderStylePreparation().prepare(url, signal());
    expect(evaluate(prepared, "Shopping", { subclass: "second_hand", class: "shop" })).toBe(
      "second_hand",
    );
    expect(evaluate(prepared, "Shopping", { subclass: "hvac", class: "shop" })).toBe("shop");
    expect(evaluate(prepared, "Shopping", { subclass: "hvac", class: "craft" })).toBe("dot");
    expect(evaluate(prepared, "Shopping", {})).toBe("dot");
    expect(evaluate(prepared, "Shopping", { subclass: 7, class: null })).toBe("dot");
    expect(evaluate(prepared, "Shopping", { subclass: "food:kiosk" })).toBe("food:kiosk");
    expect(typeof prepared !== "string" && prepared.layers[2]).toEqual(original.layers[2]);
    expect(
      typeof prepared !== "string" &&
        prepared.layers[0].type === "symbol" &&
        prepared.layers[0].layout!["text-field"],
    ).toBe("{name}");
    for (const [, options] of fetch.mock.calls)
      expect(options).toMatchObject({ credentials: "omit", signal: expect.any(AbortSignal) });
  });

  test.each([undefined, null, "", "3", "bad", 0, -1, false])(
    "omits incomplete/nonpositive/nonnumeric shields (%s)",
    async (length) => {
      setup();
      const prepared = await new ProviderStylePreparation().prepare(url, signal());
      expect(
        evaluate(prepared, "Road shields", length === undefined ? {} : { ref_length: length }),
      ).toBeNull();
    },
  );

  test.each([{ ref_length: 1 }, { ref_length: 3 }, { ref_length: 3, network: "JP:national" }])(
    "preserves valid shield behavior %j",
    async (properties) => {
      setup();
      const prepared = await new ProviderStylePreparation().prepare(url, signal());
      expect(evaluate(prepared, "Road shields", properties)).toBe(
        evaluate(style(), "Road shields", properties),
      );
    },
  );

  test("supports namespaced and high-density catalogs without conflating catalog identities", async () => {
    const document = style();
    (document.layers[0] as { layout: object }).layout = {
      "icon-image": [
        "coalesce",
        ["image", ["get", "subclass"]],
        ["image", "transportation:road_3"],
      ],
    };
    const fetch = setup(document, ["dot", "second_hand"]);
    const preparation = new ProviderStylePreparation();
    const high = await preparation.prepare(url, signal(), 2);
    expect(evaluate(high, "Shopping", { subclass: "transportation:road_3" })).toBe(
      "transportation:road_3",
    );
    expect(evaluate(high, "Shopping", {})).toBe("transportation:road_3");
    expect(fetch.mock.calls.slice(1).map(([input]) => String(input))).toEqual([
      "https://api.maptiler.com/sprites/general/sprite@2x.json?key=fixture",
      "https://api.maptiler.com/sprites/transportation/sprite@2x.json?key=fixture",
    ]);
    await preparation.prepare(url, signal(), 1);
    expect(fetch).toHaveBeenCalledTimes(6);
  });

  test("preserves cuisine/class fallback order and an intentional empty provider fallback", async () => {
    const document = style();
    const food = document.layers[0];
    if (food.type !== "symbol") throw new Error("Expected symbol");
    food["source-layer"] = "poi_food";
    food.layout = {
      "icon-image": [
        "coalesce",
        ["image", ["get", "cuisine"]],
        ["image", ["get", "class"]],
        ["image", "restaurant"],
      ],
    };
    const fetch = setup(document, ["dot", "restaurant", "cafe", "sushi"]);
    const prepared = await new ProviderStylePreparation().prepare(url, signal());
    expect(evaluate(prepared, "Shopping", { cuisine: "sushi", class: "cafe" })).toBe("sushi");
    expect(evaluate(prepared, "Shopping", { cuisine: "unavailable", class: "cafe" })).toBe("cafe");
    expect(evaluate(prepared, "Shopping", { cuisine: null, class: "unavailable" })).toBe(
      "restaurant",
    );
    food.layout = { "icon-image": ["coalesce", ["image", ["get", "subclass"]], ["image", ""]] };
    fetch.mockResolvedValueOnce(response(document));
    const empty = await new ProviderStylePreparation().prepare(url, signal());
    expect(evaluate(empty, "Shopping", { subclass: "unavailable" })).toBeNull();
  });

  test("handles relative resource URLs against the style, not the app origin", async () => {
    const document = style();
    document.sprite = "../../../sprites/general/sprite";
    document.glyphs = "../../../fonts/{fontstack}/{range}.pbf";
    const fetch = setup(document);
    const prepared = await new ProviderStylePreparation().prepare(url, signal());
    expect(fetch.mock.calls[1][0]).toBe("https://api.maptiler.com/sprites/general/sprite.json");
    expect(typeof prepared !== "string" && prepared.glyphs).toBe(
      "https://api.maptiler.com/fonts/{fontstack}/{range}.pbf",
    );
  });

  test.each([503, 403])(
    "rejects sprite HTTP %s visibly, without exposing the key or caching failures",
    async (status) => {
      const fetch = setup();
      fetch.mockImplementation(async (input) =>
        String(input).includes("/maps/") ? response(style()) : response({}, status),
      );
      const preparation = new ProviderStylePreparation();
      await expect(preparation.prepare(url, signal())).rejects.toThrow(
        `Public map sprite catalog could not be loaded (HTTP ${status}).`,
      );
      await expect(preparation.prepare(url, signal())).rejects.not.toThrow("key=fixture");
      expect(fetch).toHaveBeenCalledTimes(4);
    },
  );

  test("rejects a missing deterministic fallback and malformed/network-failed catalogs", async () => {
    const fetch = setup(style(), ["shop"]);
    const preparation = new ProviderStylePreparation();
    await expect(preparation.prepare(url, signal())).rejects.toThrow("missing its POI fallback");
    const fresh = new ProviderStylePreparation();
    fetch.mockImplementation(async (input) =>
      String(input).includes("/maps/") ? response(style()) : response({ dot: {} }),
    );
    await expect(fresh.prepare(url, signal())).rejects.toThrow("sprite catalog is invalid");
    fetch.mockImplementation(async () => {
      throw new Error(url);
    });
    await expect(fresh.prepare(url, signal())).rejects.toThrow(
      "Public map style could not be loaded (invalid or unavailable metadata).",
    );
  });

  test("leaves custom URLs, source schemas and unrecognized expressions intact", async () => {
    const fetch = setup();
    const preparation = new ProviderStylePreparation();
    const custom = "https://tiles.example.test/maps/custom/style.json";
    expect(await preparation.prepare(custom, signal())).toBe(custom);
    expect(fetch).not.toHaveBeenCalled();
    const different = style();
    different.sources = {
      maptiler_planet_v4: { type: "vector", url: "https://api.maptiler.com/tiles/v3/tiles.json" },
    };
    fetch.mockResolvedValueOnce(response(different));
    expect(await preparation.prepare(url, signal())).toBe(url);
    const unknown = style();
    unknown.layers = [unknown.layers[2]];
    fetch.mockResolvedValueOnce(response(unknown));
    expect(await preparation.prepare(url, signal())).toBe(url);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test("bounds the style cache, uses fixed expiry, isolates callers and provider key identities", async () => {
    vi.useFakeTimers();
    const fetch = setup();
    const preparation = new ProviderStylePreparation();
    const first = await preparation.prepare(url, signal());
    if (typeof first !== "string") first.layers.splice(0);
    await vi.advanceTimersByTimeAsync(4 * 60_000);
    const second = await preparation.prepare(url, signal());
    expect(typeof second !== "string" && second.layers).toHaveLength(3);
    expect(fetch).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(60_000);
    await preparation.prepare(url, signal());
    expect(fetch).toHaveBeenCalledTimes(6);
    for (let index = 0; index < 9; index++)
      await preparation.prepare(url + `&variant=${index}`, signal());
    const requests = fetch.mock.calls.length;
    await preparation.prepare(url, signal());
    expect(fetch.mock.calls.length).toBeGreaterThan(requests);
    const beforeKeyChange = fetch.mock.calls.length;
    await preparation.prepare(url.replace("key=fixture", "key=other-fixture"), signal());
    expect(fetch).toHaveBeenCalledTimes(beforeKeyChange + 3);
  });

  test("cancels delayed style/sprite preparation and ignores late results across theme changes and disposal", async () => {
    const fetch = setup();
    let resolve!: (value: Response) => void;
    let aborted!: AbortSignal;
    fetch.mockImplementationOnce(async () => response(style()));
    fetch.mockImplementationOnce((_input, options) => {
      aborted = options!.signal!;
      return new Promise((done) => {
        resolve = done;
      });
    });
    const preparation = new ProviderStylePreparation();
    const apply = vi.fn(),
      failed = vi.fn();
    preparation.load(url, 1, apply, failed);
    await vi.waitFor(() => expect(resolve).toBeDefined());
    const dark = url.replace("streets-v4/", "streets-v4-dark/");
    preparation.load(dark, 1, apply, failed);
    await vi.waitFor(() => expect(apply).toHaveBeenCalledOnce());
    expect(aborted.aborted).toBe(true);
    resolve(response(sprite(["dot", "shop"])));
    await Promise.resolve();
    await Promise.resolve();
    expect(apply).toHaveBeenCalledOnce();
    expect(failed).not.toHaveBeenCalled();
    preparation.load(url, 1, apply, failed);
    preparation.cancel();
    await Promise.resolve();
    expect(apply).toHaveBeenCalledOnce();
    preparation.load("https://tiles.example.test/custom.json", 1, apply, failed);
    expect(apply).toHaveBeenLastCalledWith("https://tiles.example.test/custom.json");
  });

  test("does not retain oversized prepared styles in the byte-bounded cache", async () => {
    const document = style();
    document.metadata = { description: "x".repeat(4 * 1024 * 1024) };
    const fetch = setup(document);
    const preparation = new ProviderStylePreparation();
    await preparation.prepare(url, signal());
    await preparation.prepare(url, signal());
    expect(fetch.mock.calls.filter(([input]) => String(input) === url)).toHaveLength(2);
  });
});
