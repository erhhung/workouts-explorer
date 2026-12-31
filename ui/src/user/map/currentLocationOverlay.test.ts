import { createHash } from "node:crypto";
import { validateStyleMin } from "@maplibre/maplibre-gl-style-spec";
import type { FeatureCollection, Point, Polygon } from "geojson";
import type { LayerSpecification, Map as MapLibreMap } from "maplibre-gl";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Theme } from "../../common/theme";
import {
  CURRENT_LOCATION_LAYER_IDS,
  CURRENT_LOCATION_SOURCE_IDS,
  CurrentLocationOverlay,
} from "./currentLocationOverlay";
import type { CurrentLocation } from "./useCurrentLocation";

type Data = FeatureCollection<Point | Polygon>;
type Image = { width: number; height: number; data: Uint8Array };
const [accuracySource, positionSource] = CURRENT_LOCATION_SOURCE_IDS;
const [accuracyLayer, headingLayer, dotLayer] = CURRENT_LOCATION_LAYER_IDS;
const dotImageIds = {
  light: "current-location-dot-light-image",
  dark: "current-location-dot-dark-image",
};
const pixel = (image: Image, x: number, y: number) => [
  ...image.data.slice((y * image.width + x) * 4, (y * image.width + x) * 4 + 4),
];
const fix = (overrides: Partial<CurrentLocation> = {}): CurrentLocation => ({
  longitude: 12,
  latitude: 45,
  accuracy: 100,
  heading: 30,
  timestamp: 1_000,
  ...overrides,
});

function mapHarness() {
  let loaded = true;
  let stylePresent = true;
  let zoom = 15;
  let pitchScale = 1;
  const layers = new Map<string, LayerSpecification>();
  const sources = new Map<string, { data: Data; setData: ReturnType<typeof vi.fn> }>();
  const images = new Map<string, Image>();
  const listeners = new Map<string, Set<() => void>>();
  const assertLoaded = () => {
    if (!loaded || !stylePresent) throw new Error("Style is not done loading");
  };
  const map = {
    on: vi.fn((event: string, handler: () => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(handler);
    }),
    off: vi.fn((event: string, handler: () => void) => listeners.get(event)?.delete(handler)),
    isStyleLoaded: vi.fn(() => loaded && stylePresent),
    getStyle: vi.fn(() =>
      stylePresent
        ? {
            version: 8 as const,
            sources: Object.fromEntries(
              [...sources].map(([id, source]) => [
                id,
                { type: "geojson" as const, data: source.data },
              ]),
            ),
            layers: [...layers.values()],
          }
        : undefined,
    ),
    getSource: vi.fn((id: string) => sources.get(id)),
    addSource: vi.fn((id: string, spec: { data: Data }) => {
      assertLoaded();
      if (sources.has(id)) throw new Error("Duplicate source");
      const source = {
        data: structuredClone(spec.data),
        setData: vi.fn((data: Data) => {
          assertLoaded();
          source.data = structuredClone(data);
        }),
      };
      sources.set(id, source);
    }),
    removeSource: vi.fn((id: string) => {
      assertLoaded();
      if ([...layers.values()].some((layer) => "source" in layer && layer.source === id))
        throw new Error("Source still in use");
      sources.delete(id);
    }),
    getLayer: vi.fn((id: string) => layers.get(id)),
    addLayer: vi.fn((layer: LayerSpecification) => {
      assertLoaded();
      if (layers.has(layer.id)) throw new Error("Duplicate layer");
      if ("source" in layer && !sources.has(layer.source as string))
        throw new Error("Missing source");
      layers.set(layer.id, structuredClone(layer));
    }),
    removeLayer: vi.fn((id: string) => {
      assertLoaded();
      layers.delete(id);
    }),
    getLayoutProperty: vi.fn(
      (id: string, property: string) =>
        (layers.get(id)?.layout as Record<string, unknown> | undefined)?.[property],
    ),
    setLayoutProperty: vi.fn((id: string, property: string, value: unknown) => {
      assertLoaded();
      const layer = layers.get(id)!;
      layer.layout = { ...layer.layout, [property]: value };
    }),
    hasImage: vi.fn((id: string) => images.has(id)),
    addImage: vi.fn((id: string, image: Image, _options: { pixelRatio: number }) => {
      assertLoaded();
      if (images.has(id)) throw new Error("Duplicate image");
      images.set(id, image);
    }),
    removeImage: vi.fn((id: string) => {
      assertLoaded();
      if (
        [...layers.values()].some(
          (layer) => layer.type === "symbol" && layer.layout?.["icon-image"] === id,
        )
      )
        throw new Error("Image still in use");
      images.delete(id);
    }),
    project: vi.fn(([longitude, latitude]: number[]) => {
      const world = 512 * 2 ** zoom;
      return {
        x: ((longitude + 180) / 360) * world * pitchScale,
        y:
          ((1 - Math.log(Math.tan(Math.PI / 4 + (latitude * Math.PI) / 360)) / Math.PI) / 2) *
          world *
          pitchScale,
      };
    }),
    flyTo: vi.fn(),
    easeTo: vi.fn(),
    jumpTo: vi.fn(),
    fitBounds: vi.fn(),
    moveLayer: vi.fn(),
  };
  const emit = (event: string) => {
    for (const callback of [...(listeners.get(event) ?? [])]) callback();
  };
  return {
    map,
    layers,
    sources,
    images,
    listeners,
    emit,
    setLoaded: (value: boolean) => (loaded = value),
    setStylePresent: (value: boolean) => (stylePresent = value),
    setZoom: (value: number) => {
      zoom = value;
      emit("zoom");
    },
    setPitchScale: (value: number) => {
      pitchScale = value;
      emit("pitch");
    },
    dropStyle: (preserveSourcesAndLayers = false) => {
      if (!preserveSourcesAndLayers) {
        sources.clear();
        layers.clear();
      }
      images.clear();
    },
    position: () => {
      const feature = sources.get(positionSource)!.data.features[0];
      if (feature?.geometry.type !== "Point") throw new Error("Expected current location point");
      return { coordinates: feature.geometry.coordinates, heading: feature.properties?.heading };
    },
    ring: () => {
      const geometry = sources.get(accuracySource)!.data.features[0]?.geometry;
      if (geometry?.type !== "Polygon") throw new Error("Expected accuracy polygon");
      return geometry.coordinates[0];
    },
    accuracyVisible: () => map.getLayoutProperty(accuracyLayer, "visibility") === "visible",
  };
}

let now = 0;
let nextFrame = 0;
let reducedMotion = false;
const frames = new Map<number, FrameRequestCallback>();
const overlays: CurrentLocationOverlay[] = [];
function overlayFor(harness = mapHarness(), theme?: Theme) {
  const overlay = new CurrentLocationOverlay(harness.map as unknown as MapLibreMap, theme);
  overlays.push(overlay);
  return { ...harness, overlay };
}
function advance(time: number) {
  now = time;
  const pending = [...frames.values()];
  frames.clear();
  for (const callback of pending) callback(time);
}
beforeEach(() => {
  now = nextFrame = 0;
  reducedMotion = false;
  frames.clear();
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal(
    "requestAnimationFrame",
    vi.fn((callback: FrameRequestCallback) => {
      const id = ++nextFrame;
      frames.set(id, callback);
      return id;
    }),
  );
  vi.stubGlobal(
    "cancelAnimationFrame",
    vi.fn((id: number) => frames.delete(id)),
  );
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({ matches: reducedMotion })),
  );
});
afterEach(() => {
  for (const overlay of overlays.splice(0)) overlay.dispose();
  vi.unstubAllGlobals();
});

describe("current location map overlay", () => {
  test.each(["light", "dark"] as const)(
    "uses valid native layers and the approved procedural dot in the %s theme",
    (theme) => {
      document.documentElement.dataset.theme = theme;
      const { overlay, map, layers, images } = overlayFor(undefined, theme);
      overlay.update(fix());
      expect([...layers.keys()]).toEqual([...CURRENT_LOCATION_LAYER_IDS]);
      expect(layers.get(dotLayer)).toMatchObject({
        type: "symbol",
        source: positionSource,
        layout: {
          "icon-image": dotImageIds[theme],
          "icon-size": 1,
          "icon-anchor": "center",
          "icon-rotation-alignment": "viewport",
          "icon-pitch-alignment": "viewport",
          "icon-allow-overlap": true,
          "icon-ignore-placement": true,
        },
      });
      expect(map.addImage).toHaveBeenCalledWith(
        dotImageIds[theme],
        images.get(dotImageIds[theme]),
        { pixelRatio: 4 },
      );
      expect(layers.get(accuracyLayer)).toMatchObject({
        type: "fill",
        paint: { "fill-color": "#2684ff", "fill-opacity": 0.25 },
      });
      expect(validateStyleMin(map.getStyle()!)).toEqual([]);
      expect(frames.size).toBe(0);
      for (const camera of [map.flyTo, map.easeTo, map.jumpTo, map.fitBounds, map.moveLayer])
        expect(camera).not.toHaveBeenCalled();
    },
  );

  test("keeps the dot viewport-aligned while the heading and geographic accuracy follow map tilt", () => {
    const { overlay, layers, sources, setPitchScale, setZoom, ring } = overlayFor();
    overlay.update(fix());
    const geographicRing = structuredClone(ring());
    const writes = [...sources.values()].map((source) => source.setData.mock.calls.length);
    for (const pitchScale of [0.3, 0.6, 1]) {
      setPitchScale(pitchScale);
      setZoom(17);
      expect(layers.get(dotLayer)).toMatchObject({
        type: "symbol",
        layout: {
          "icon-size": 1,
          "icon-rotation-alignment": "viewport",
          "icon-pitch-alignment": "viewport",
        },
      });
      expect(layers.get(headingLayer)).toMatchObject({
        type: "symbol",
        layout: { "icon-rotation-alignment": "map", "icon-pitch-alignment": "map" },
      });
      expect(layers.get(accuracyLayer)).toMatchObject({ type: "fill", source: accuracySource });
      expect(sources.get(accuracySource)!.data.features[0].geometry.type).toBe("Polygon");
      expect(ring()).toEqual(geographicRing);
    }
    expect([...sources.values()].map((source) => source.setData.mock.calls.length)).toEqual(writes);
    expect(frames.size).toBe(0);
  });

  test.each(["light", "dark"] as const)(
    "matches the %s 18px-fill, 24px dot's float-color, supersampled pixels",
    (theme) => {
      const { images } = overlayFor(undefined, theme);
      const image = images.get(dotImageIds[theme])!;
      expect(image.width).toBe(112);
      expect(image.height).toBe(112);
      expect(image.data).toBeInstanceOf(Uint8Array);
      expect(image.data.length).toBe(112 * 112 * 4);
      for (const [x, y] of [
        [56, 56],
        [62, 56],
        [49, 55],
        [55, 62],
      ])
        expect(pixel(image, x, y)).toEqual([60, 144, 255, 255]);
      const samples =
        theme === "dark"
          ? [
              [64, 56, 59, 143, 253],
              [66, 56, 56, 139, 248],
              [80, 56, 39, 111, 206],
              [91, 56, 113, 154, 207],
              [91, 59, 122, 160, 211],
            ]
          : [
              [64, 56, 61, 145, 255],
              [66, 56, 65, 147, 255],
              [80, 56, 94, 164, 255],
              [91, 56, 102, 140, 190],
              [91, 59, 101, 137, 183],
            ];
      for (const [x, y, ...rgb] of samples) expect(pixel(image, x, y)).toEqual([...rgb, 255]);
      const border = theme === "dark" ? 255 : 83;
      for (const x of [94, 96, 103])
        expect(pixel(image, x, 56)).toEqual([border, border, border, 255]);
      expect(pixel(image, 89, 90)).toEqual([border, border, border, 244]);
      expect(pixel(image, 90, 90)).toEqual([border, border, border, 205]);
      for (let index = 0; index < 112; index++) {
        for (const pad of [0, 1, 2, 3, 108, 109, 110, 111]) {
          expect(pixel(image, pad, index)).toEqual([0, 0, 0, 0]);
          expect(pixel(image, index, pad)).toEqual([0, 0, 0, 0]);
        }
      }
    },
  );

  test.each(["light", "dark"] as const)(
    "feathers the %s dot only from radius 8.5 to 9.5, centered on the 9px fill boundary",
    (theme) => {
      const { images } = overlayFor(undefined, theme);
      const image = images.get(dotImageIds[theme])!;
      // Four 0.25 CSS-pixel bands span the one-pixel transition between the endpoint stops.
      const samples =
        theme === "dark"
          ? [
              [89, 27, 93, 180],
              [90, 55, 113, 188],
              [91, 113, 154, 207],
              [92, 170, 194, 226],
              [93, 227, 235, 246],
              [94, 255, 255, 255],
            ]
          : [
              [89, 113, 174, 255],
              [90, 110, 163, 233],
              [91, 102, 140, 190],
              [92, 95, 117, 147],
              [93, 87, 94, 104],
              [94, 83, 83, 83],
            ];
      for (const [x, ...rgb] of samples) expect(pixel(image, x, 56)).toEqual([...rgb, 255]);

      // Radius 9 is exactly the 50/50 edge/border color before rasterization. Interpolate the four
      // surrounding pixels at that position; supersampling/byte rounding differs by less than 1.
      const edge = theme === "dark" ? [26.6, 92.4, 178.5] : [113.95, 175.05, 255];
      const border = theme === "dark" ? 255 : 83.1;
      const surrounding = [
        [91, 55],
        [92, 55],
        [91, 56],
        [92, 56],
      ].map(([x, y]) => pixel(image, x, y));
      for (let channel = 0; channel < 3; channel++) {
        const midpoint = surrounding.reduce((sum, rgba) => sum + rgba[channel], 0) / 4;
        expect(Math.abs(midpoint - (edge[channel] + border) / 2)).toBeLessThan(1);
      }
      for (const rgba of surrounding) expect(rgba[3]).toBe(255);
    },
  );

  test.each(["light", "dark"] as const)(
    "matches the resized %s opaque interior and stores straight border RGB in the halo",
    (theme) => {
      const { images } = overlayFor(undefined, theme);
      const image = images.get(dotImageIds[theme])!;
      const opaque: number[] = [];
      const haloColors = new Set<string>();
      let outsideIsZero = true;
      for (let y = 0; y < image.height; y++) {
        for (let x = 0; x < image.width; x++) {
          const rgba = pixel(image, x, y);
          const dx = [(x + 0.125 - 56) / 4, (x + 0.875 - 56) / 4];
          const dy = [(y + 0.125 - 56) / 4, (y + 0.875 - 56) / 4];
          const maxRadius = Math.hypot(
            Math.max(...dx.map(Math.abs)),
            Math.max(...dy.map(Math.abs)),
          );
          if (maxRadius <= 12) opaque.push(...rgba);
          if (rgba[3] > 0 && rgba[3] < 255) haloColors.add(rgba.slice(0, 3).join(","));
          const nearestX = dx[0] <= 0 && dx[1] >= 0 ? 0 : Math.min(...dx.map(Math.abs));
          const nearestY = dy[0] <= 0 && dy[1] >= 0 ? 0 : Math.min(...dy.map(Math.abs));
          if (Math.hypot(nearestX, nearestY) >= 13 && rgba.some((value) => value !== 0))
            outsideIsZero = false;
        }
      }
      // Frozen from independent geometry for the 18px fill and 24px opaque diameter.
      expect(opaque.length / 4).toBe(7_104);
      expect(createHash("sha256").update(Uint8Array.from(opaque)).digest("hex")).toBe(
        theme === "dark"
          ? "e1a7369012cde04a0ffd678f7228e27a87c3f89e61b24233c806a3137587bd0a"
          : "792adb44fd7c0732d2058a658f77af6f95acfb1c39e2c8eac4d43abd83c8933f",
      );
      expect(haloColors).toEqual(new Set([theme === "dark" ? "255,255,255" : "83,83,83"]));
      expect(outsideIsZero).toBe(true);
    },
  );

  test.each(["light", "dark"] as const)(
    "adds only an outward, linear one-CSS-pixel alpha feather to the %s dot",
    (theme) => {
      const { images } = overlayFor(undefined, theme);
      const image = images.get(dotImageIds[theme])!;
      const border = theme === "dark" ? 255 : 83;
      for (const [x, alpha] of [
        [103, 255],
        [104, 223],
        [105, 159],
        [106, 95],
        [107, 32],
      ])
        expect(pixel(image, x, 56)).toEqual([border, border, border, alpha]);
      expect(pixel(image, 108, 56)).toEqual([0, 0, 0, 0]);
      // These radii fall between image-pixel centers. Interpolate their four surrounding texels.
      for (const [radius, opacity] of [
        [12.25, 0.75],
        [12.5, 0.5],
        [12.75, 0.25],
      ]) {
        const left = 56 + radius * 4 - 0.5;
        const x = Math.floor(left);
        const fraction = left - x;
        const alpha =
          [55, 56].reduce(
            (sum, y) =>
              sum + pixel(image, x, y)[3] * (1 - fraction) + pixel(image, x + 1, y)[3] * fraction,
            0,
          ) / 2;
        expect(Math.abs(alpha - opacity * 255)).toBeLessThan(1);
      }
    },
  );

  test("caches both dot sprites across overlays and defaults to the light theme", () => {
    const first = overlayFor();
    const second = overlayFor(undefined, "dark");
    expect(first.map.getLayoutProperty(dotLayer, "icon-image")).toBe(dotImageIds.light);
    for (const id of Object.values(dotImageIds))
      expect(first.images.get(id)).toBe(second.images.get(id));
    const sprites = [...first.images.values()];
    first.overlay.update(fix());
    first.overlay.update(fix({ heading: 80 }));
    advance(425);
    first.overlay.setTheme("dark");
    first.overlay.setTheme("light");
    expect([...first.images.values()]).toEqual(sprites);
    expect(first.map.addImage).toHaveBeenCalledTimes(3);
  });

  test("switches theme during position/heading animation without restarting frames or rewriting sources", () => {
    const { overlay, map, layers, sources, position } = overlayFor();
    overlay.update(fix({ longitude: 0, heading: 359 }));
    overlay.update(fix({ longitude: 10, heading: 1 }));
    advance(212.5);
    expect(position()).toEqual({ coordinates: [1.5625, 45], heading: 359.3125 });
    const dot = layers.get(dotLayer);
    const cone = layers.get(headingLayer);
    const pending = [...frames.entries()];
    const writes = [...sources.values()].map((source) => source.setData.mock.calls.length);
    overlay.setTheme("dark");
    expect(position()).toEqual({ coordinates: [1.5625, 45], heading: 359.3125 });
    expect([...frames.entries()]).toEqual(pending);
    expect([...sources.values()].map((source) => source.setData.mock.calls.length)).toEqual(writes);
    expect(map.getLayoutProperty(dotLayer, "icon-image")).toBe(dotImageIds.dark);
    const layoutWrites = map.setLayoutProperty.mock.calls.length;
    overlay.setTheme("dark");
    expect(map.setLayoutProperty).toHaveBeenCalledTimes(layoutWrites);
    advance(425);
    expect(position()).toEqual({ coordinates: [5, 45], heading: 0 });
    overlay.setTheme("light");
    advance(850);
    expect(position()).toEqual({ coordinates: [10, 45], heading: 1 });
    expect(map.setLayoutProperty.mock.calls.filter(([id]) => id === dotLayer)).toEqual([
      [dotLayer, "icon-image", dotImageIds.dark],
      [dotLayer, "icon-image", dotImageIds.light],
    ]);
    expect(layers.get(dotLayer)).toBe(dot);
    expect(layers.get(headingLayer)).toBe(cone);
    expect(map.addSource).toHaveBeenCalledTimes(2);
    expect(map.addLayer).toHaveBeenCalledTimes(3);
    expect(map.addImage).toHaveBeenCalledTimes(3);
    expect(map.getStyle).toHaveBeenCalledOnce();
    for (const camera of [map.flyTo, map.easeTo, map.jumpTo, map.fitBounds, map.moveLayer])
      expect(camera).not.toHaveBeenCalled();
    expect(frames.size).toBe(0);
  });

  test("retains a theme selected while style images are unavailable and reinstalls both dot sprites", () => {
    const { overlay, map, sources, images, setLoaded, dropStyle, emit, position } = overlayFor();
    overlay.update(fix());
    const installedSources = [...sources.values()];
    setLoaded(false);
    dropStyle(true);
    expect(() => overlay.setTheme("dark")).not.toThrow();
    setLoaded(true);
    emit("style.load");
    expect(position()).toEqual({ coordinates: [12, 45], heading: 30 });
    expect(map.getLayoutProperty(dotLayer, "icon-image")).toBe(dotImageIds.dark);
    for (const id of Object.values(dotImageIds)) expect(images.has(id)).toBe(true);
    expect(images.size).toBe(3);
    expect([...sources.values()]).toEqual(installedSources);
    expect(frames.size).toBe(0);
  });

  test("replaces a preserved legacy circle under the same dot layer ID without recreating other resources", () => {
    const { overlay, map, layers, sources } = overlayFor();
    overlay.update(fix());
    const cone = layers.get(headingLayer);
    const installedSources = [...sources.values()];
    layers.set(dotLayer, { id: dotLayer, type: "circle", source: positionSource });
    overlay.restore();
    expect(layers.get(dotLayer)).toMatchObject({
      id: dotLayer,
      type: "symbol",
      layout: { "icon-image": dotImageIds.light, "icon-pitch-alignment": "viewport" },
    });
    expect([...layers.keys()]).toEqual([...CURRENT_LOCATION_LAYER_IDS]);
    expect(layers.get(headingLayer)).toBe(cone);
    expect([...sources.values()]).toEqual(installedSources);
    expect(map.removeLayer).toHaveBeenCalledExactlyOnceWith(dotLayer);
    expect(map.addLayer).toHaveBeenCalledTimes(4);
    expect(map.addSource).toHaveBeenCalledTimes(2);
    expect(map.addImage).toHaveBeenCalledTimes(3);
  });

  test("builds the approved 18px-neck, 40px tapered sector without canvas or downloads", () => {
    const canvas = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => {
      throw new Error("Canvas must not be needed");
    });
    const fetch = vi.spyOn(globalThis, "fetch");
    const { overlay, map, layers, images, position } = overlayFor();
    overlay.update(fix({ heading: 90 }));
    expect(layers.get(headingLayer)).toMatchObject({
      type: "symbol",
      source: positionSource,
      filter: ["has", "heading"],
      layout: {
        "icon-anchor": "bottom",
        "icon-rotate": ["get", "heading"],
        "icon-rotation-alignment": "map",
        "icon-pitch-alignment": "map",
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
      },
    });
    expect(position().heading).toBe(90);
    const image = [...images.values()][0];
    expect(map.addImage).toHaveBeenCalledWith(expect.any(String), image, { pixelRatio: 2 });
    expect(image.data).toBeInstanceOf(Uint8Array);
    expect([image.width, image.height]).toEqual([112, 84]);
    expect(image.data.length).toBe(image.width * image.height * 4);
    expect(createHash("sha256").update(image.data).digest("hex")).toBe(
      "b7d837710454fbf5427f97f857aad082b1146075cb7187bbda12723baaea40a2",
    );
    const alpha = (dx: number, north: number) => {
      const x = Math.floor(image.width / 2 + dx * 2);
      const y = Math.floor(image.height - north * 2);
      return image.data[(y * image.width + x) * 4 + 3];
    };
    expect(alpha(0, 8)).toBeGreaterThan(alpha(0, 30));
    expect(alpha(0, 30)).toBeGreaterThan(alpha(0, 39));
    expect(alpha(0, 41)).toBe(0);
    expect(alpha(0, 20)).toBeGreaterThan(alpha(9, 20));
    expect(alpha(16, 20)).toBe(0);
    expect(pixel(image, 55, 83)).toEqual([38, 132, 255, 164]);
    expect(pixel(image, 56, 68)).toEqual([38, 132, 255, 159]);
    expect(pixel(image, 68, 67)).toEqual([38, 132, 255, 83]);
    expect(pixel(image, 69, 67)).toEqual([38, 132, 255, 70]);
    expect(pixel(image, 70, 67)).toEqual([38, 132, 255, 57]);
    expect(pixel(image, 71, 67)).toEqual([38, 132, 255, 44]);
    expect(pixel(image, 72, 67)).toEqual([38, 132, 255, 29]);
    expect(pixel(image, 73, 67)).toEqual([38, 132, 255, 14]);
    expect(pixel(image, 74, 67)).toEqual([0, 0, 0, 0]);
    expect(pixel(image, 73, 68)).toEqual([38, 132, 255, 5]);
    expect(pixel(image, 74, 68)).toEqual([0, 0, 0, 0]);
    expect(pixel(image, 56, 4)).toEqual([38, 132, 255, 2]);
    expect(pixel(image, 56, 2)).toEqual([0, 0, 0, 0]);
    for (let offset = 0; offset < image.data.length; offset += 4)
      if (image.data[offset + 3])
        expect([...image.data.slice(offset, offset + 3)]).toEqual([38, 132, 255]);
    expect(canvas).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  test("does not invent a north heading and immediately removes stale heading during movement", () => {
    const { overlay, position } = overlayFor();
    overlay.update(fix({ heading: null }));
    expect(position().heading).toBeUndefined();
    overlay.update(fix({ longitude: 13, heading: 270 }));
    expect(position().heading).toBe(270);
    advance(425);
    expect(position().heading).toBe(270);
    overlay.update(fix({ longitude: 14, heading: null }));
    expect(position().heading).toBeUndefined();
    advance(850);
    expect(position().heading).toBeUndefined();
    advance(1_275);
    expect(position().coordinates[0]).toBe(14);
    expect(position().heading).toBeUndefined();
    expect(frames.size).toBe(0);
  });

  test("snaps the first heading, then smoothly rotates without recreating or hiding its symbol", () => {
    const { overlay, map, layers, sources, position } = overlayFor();
    overlay.update(fix({ heading: 359 }));
    expect(position().heading).toBe(359);
    expect(frames.size).toBe(0);
    const cone = layers.get(headingLayer)!;
    const point = sources.get(positionSource)!;
    const accuracy = sources.get(accuracySource)!;
    const accuracyWrites = accuracy.setData.mock.calls.length;
    const layoutWrites = map.setLayoutProperty.mock.calls.length;
    const headings = [position().heading as number];
    overlay.update(fix({ heading: 1 }));
    for (let time = 85; time <= 850; time += 85) {
      advance(time);
      headings.push(position().heading as number);
      expect(layers.get(headingLayer)).toBe(cone);
      expect(sources.get(positionSource)).toBe(point);
    }
    for (let index = 1; index < headings.length; index++) {
      const sweep = (headings[index] - headings[index - 1] + 360) % 360;
      expect(sweep).toBeGreaterThan(0);
      expect(sweep).toBeLessThan(0.3);
    }
    expect(position().heading).toBe(1);
    expect(cone).toMatchObject({
      layout: { "icon-allow-overlap": true, "icon-ignore-placement": true },
      paint: { "icon-opacity-transition": { duration: 0 } },
    });
    expect(point.setData.mock.calls.length).toBeGreaterThan(1);
    expect(accuracy.setData).toHaveBeenCalledTimes(accuracyWrites);
    expect(map.setLayoutProperty).toHaveBeenCalledTimes(layoutWrites);
    expect(map.addSource).toHaveBeenCalledTimes(2);
    expect(map.addLayer).toHaveBeenCalledTimes(3);
    expect(map.addImage).toHaveBeenCalledTimes(3);
    expect(map.removeLayer).not.toHaveBeenCalled();
    expect(map.getStyle).toHaveBeenCalledOnce();
    expect(frames.size).toBe(0);
  });

  test("stationary heading acquisition and loss snap immediately without idle animation frames", () => {
    const { overlay, position } = overlayFor();
    overlay.update(fix({ heading: null }));
    overlay.update(fix({ heading: 270 }));
    expect(position().heading).toBe(270);
    expect(frames.size).toBe(0);
    overlay.update(fix({ heading: 280 }));
    expect(frames.size).toBe(1);
    overlay.update(fix({ heading: null }));
    expect(position().heading).toBeUndefined();
    expect(frames.size).toBe(0);
  });

  test("makes a closed geographic circle at the actual accuracy, capped at 10km across the dateline", () => {
    const { overlay, ring } = overlayFor();
    const distance = (center: CurrentLocation, point: number[]) => {
      const rad = Math.PI / 180;
      const dLat = (point[1] - center.latitude) * rad;
      const dLon = (point[0] - center.longitude) * rad;
      const h =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(center.latitude * rad) * Math.cos(point[1] * rad) * Math.sin(dLon / 2) ** 2;
      return 2 * 6_371_008.8 * Math.asin(Math.sqrt(h));
    };
    for (const accuracy of [25, 1_000, 50_000]) {
      const location = fix({ longitude: 179.9999, latitude: 60, accuracy });
      overlay.update(location, false);
      const coordinates = ring();
      expect(coordinates).toHaveLength(65);
      expect(coordinates[0]).toEqual(coordinates.at(-1));
      for (const point of coordinates) {
        expect(distance(location, point)).toBeCloseTo(Math.min(accuracy, 10_000), 5);
        expect(Math.abs(point[0] - location.longitude)).toBeLessThan(1);
      }
      expect(coordinates.some(([longitude]) => longitude > 180)).toBe(true);
    }
  });

  test("hides accuracy at <=12 projected CSS pixels and rechecks on zoom and pitch without data churn", () => {
    const { overlay, map, sources, accuracyVisible, setZoom, setPitchScale } = overlayFor();
    overlay.update(fix({ latitude: 0, accuracy: 100 }));
    expect(accuracyVisible()).toBe(true);
    const writes = [...sources.values()].map((source) => source.setData.mock.calls.length);
    setZoom(12);
    expect(accuracyVisible()).toBe(false);
    setZoom(15);
    expect(accuracyVisible()).toBe(true);
    setPitchScale(0.1);
    expect(accuracyVisible()).toBe(false);
    setPitchScale(1);
    expect(accuracyVisible()).toBe(true);
    expect([...sources.values()].map((source) => source.setData.mock.calls.length)).toEqual(writes);
    map.project.mockImplementation(([longitude, latitude]) => ({
      x: longitude === 12 && latitude === 0 ? 0 : 12,
      y: 0,
    }));
    setZoom(16);
    expect(accuracyVisible()).toBe(false);
    map.project.mockImplementation(([longitude, latitude]) => ({
      x: longitude === 12 && latitude === 0 ? 0 : 12.001,
      y: 0,
    }));
    setZoom(17);
    expect(accuracyVisible()).toBe(true);
    expect(frames.size).toBe(0);
  });

  test("interpolates position and heading along their shortest sweeps and stops after 850ms", () => {
    const { overlay, position } = overlayFor();
    overlay.update(fix({ longitude: 179, latitude: 40, heading: 359, accuracy: 100 }));
    overlay.update(fix({ longitude: -179, latitude: 42, heading: 1, accuracy: 200 }));
    expect(frames.size).toBe(1);
    advance(425);
    expect(Math.abs(position().coordinates[0])).toBe(180);
    expect(position().coordinates[1]).toBe(41);
    expect(position().heading).toBe(0);
    expect(frames.size).toBe(1);
    advance(850);
    expect(position()).toEqual({ coordinates: [-179, 42], heading: 1 });
    expect(frames.size).toBe(0);
    advance(2_000);
    expect(frames.size).toBe(0);
    overlay.update(fix({ longitude: 179, latitude: 42, heading: 359 }));
    advance(2_425);
    expect(Math.abs(position().coordinates[0])).toBe(180);
    expect(position().heading).toBe(0);
    advance(2_850);
    expect(position()).toEqual({ coordinates: [179, 42], heading: 359 });
  });

  test("retargets from the displayed frame and rejects a cancelled animation's late callback", () => {
    const { overlay, position } = overlayFor();
    overlay.update(fix({ longitude: 0, heading: 10 }));
    overlay.update(fix({ longitude: 10, heading: 30 }));
    advance(425);
    expect(position().coordinates[0]).toBe(5);
    const stale = [...frames.values()][0];
    overlay.update(fix({ longitude: 9, heading: 50 }));
    stale(850);
    expect(position().coordinates[0]).toBe(5);
    expect(frames.size).toBe(1);
    advance(850);
    expect(position().coordinates[0]).toBe(7);
    expect(position().heading).toBe(35);
    advance(1_275);
    expect(position().coordinates[0]).toBe(9);
    expect(frames.size).toBe(0);
  });

  test("snaps for explicit non-animation and reduced motion, including a changed live preference", () => {
    const { overlay, position } = overlayFor();
    overlay.update(fix({ longitude: 0 }));
    overlay.update(fix({ longitude: 5 }));
    overlay.update(fix({ longitude: 5 }), false);
    expect(position().coordinates[0]).toBe(5);
    expect(frames.size).toBe(0);
    reducedMotion = true;
    overlay.update(fix({ longitude: 10 }));
    expect(position().coordinates[0]).toBe(10);
    expect(frames.size).toBe(0);
    reducedMotion = false;
    overlay.update(fix({ longitude: 20 }));
    reducedMotion = true;
    advance(100);
    expect(position().coordinates[0]).toBe(20);
    expect(frames.size).toBe(0);
  });

  test("avoids redundant writes and does not restart an active animation for a newer timestamp", () => {
    const { overlay, map, sources } = overlayFor();
    const location = fix();
    overlay.update(location);
    const counts = [...sources.values()].map((source) => source.setData.mock.calls.length);
    const visibilityChanges = map.setLayoutProperty.mock.calls.length;
    overlay.update({ ...location, timestamp: 2_000 });
    overlay.restore();
    expect([...sources.values()].map((source) => source.setData.mock.calls.length)).toEqual(counts);
    expect(map.setLayoutProperty).toHaveBeenCalledTimes(visibilityChanges);
    expect(map.addLayer).toHaveBeenCalledTimes(3);
    expect(map.addSource).toHaveBeenCalledTimes(2);
    expect(map.addImage).toHaveBeenCalledTimes(3);
    expect(map.getStyle).toHaveBeenCalledOnce();
    overlay.update(fix({ longitude: 20 }));
    const pending = [...frames.keys()];
    overlay.update(fix({ longitude: 20, timestamp: 3_000 }));
    expect([...frames.keys()]).toEqual(pending);
    advance(850);
    expect(frames.size).toBe(0);
  });

  test.each([false, true])(
    "restores the latest fix and image after style reload (preserved sources/layers: %s)",
    (preserved) => {
      const { overlay, map, dropStyle, emit, position, sources, layers, images } = overlayFor();
      overlay.update(fix());
      overlay.update(fix({ longitude: 13, heading: 60 }));
      overlay.setTheme("dark");
      const installedImages = new Map(images);
      const stale = [...frames.values()][0];
      dropStyle(preserved);
      if (preserved) map.setLayoutProperty(dotLayer, "icon-image", dotImageIds.light);
      emit("style.load");
      expect(position()).toEqual({ coordinates: [13, 45], heading: 60 });
      expect(sources.size).toBe(2);
      expect([...layers.keys()]).toEqual([...CURRENT_LOCATION_LAYER_IDS]);
      expect(images.size).toBe(3);
      for (const id of Object.values(dotImageIds))
        expect(images.get(id)).toBe(installedImages.get(id));
      expect(map.getLayoutProperty(dotLayer, "icon-image")).toBe(dotImageIds.dark);
      expect(map.addImage).toHaveBeenCalledTimes(6);
      expect(map.addSource).toHaveBeenCalledTimes(preserved ? 2 : 4);
      stale(500);
      expect(position().coordinates[0]).toBe(13);
      expect(frames.size).toBe(0);
      for (const camera of [map.flyTo, map.easeTo, map.jumpTo, map.fitBounds, map.moveLayer])
        expect(camera).not.toHaveBeenCalled();
    },
  );

  test("retains updates made before a style exists and while mutations are rejected during loading", () => {
    const harness = mapHarness();
    harness.setStylePresent(false);
    const { overlay, setStylePresent, setLoaded, emit, position, sources } = overlayFor(harness);
    overlay.update(fix());
    expect(sources.size).toBe(0);
    setStylePresent(true);
    setLoaded(false);
    expect(() => overlay.restore()).not.toThrow();
    overlay.update(fix({ longitude: 14 }));
    advance(850);
    setLoaded(true);
    emit("style.load");
    expect(position().coordinates[0]).toBe(14);
    expect(frames.size).toBe(0);
  });

  test("survives a style replacement between animation callbacks, and clears undefined fixes", () => {
    const { overlay, setLoaded, dropStyle, emit, position, sources, accuracyVisible } =
      overlayFor();
    overlay.update(fix());
    overlay.update(fix({ longitude: 13 }));
    setLoaded(false);
    dropStyle();
    expect(() => advance(425)).not.toThrow();
    overlay.update(undefined);
    setLoaded(true);
    emit("style.load");
    expect(sources.get(positionSource)!.data.features).toEqual([]);
    expect(sources.get(accuracySource)!.data.features).toEqual([]);
    expect(accuracyVisible()).toBe(false);
    expect(frames.size).toBe(0);
    overlay.update(fix({ longitude: 20 }));
    expect(position().coordinates[0]).toBe(20);
    expect(frames.size).toBe(0);
  });

  test("does not gate ordinary source updates on isStyleLoaded while source tiles are loading", () => {
    const { overlay, map, position } = overlayFor();
    overlay.update(fix());
    map.isStyleLoaded.mockReturnValue(false);
    overlay.update(fix({ longitude: 13 }), false);
    expect(position().coordinates[0]).toBe(13);
    overlay.update(undefined);
    expect(map.getSource(positionSource)!.data.features).toEqual([]);
  });

  test("undefined cancels an animation and rejects its late frame without repopulating either source", () => {
    const { overlay, sources } = overlayFor();
    overlay.update(fix());
    overlay.update(fix({ longitude: 13 }));
    const stale = [...frames.values()][0];
    overlay.update(undefined);
    stale(850);
    for (const source of sources.values()) expect(source.data.features).toEqual([]);
    expect(frames.size).toBe(0);
  });

  test("repairs partially installed resources after a style changes during a mutation", () => {
    const harness = mapHarness();
    harness.map.addImage.mockImplementationOnce(() => {
      harness.setLoaded(false);
      throw new Error("Style is not done loading");
    });
    const { overlay, sources, layers, setLoaded, emit, position } = overlayFor(harness);
    expect(sources.size).toBe(2);
    expect(layers.size).toBe(0);
    overlay.update(fix());
    setLoaded(true);
    emit("style.load");
    expect(position()).toEqual({ coordinates: [12, 45], heading: 30 });
    expect(layers.size).toBe(3);
  });

  test.each([NaN, Infinity, -5, 0])("omits invalid or zero accuracy (%s)", (accuracy) => {
    const { overlay, sources, accuracyVisible } = overlayFor();
    overlay.update(fix({ accuracy }));
    expect(sources.get(accuracySource)!.data.features).toEqual([]);
    expect(accuracyVisible()).toBe(false);
  });

  test("bounds polar geometry and treats invalid coordinates or headings as unavailable", () => {
    const { overlay, ring, position, sources } = overlayFor();
    overlay.update(fix({ latitude: 90, accuracy: 1e100, heading: Infinity }));
    for (const [longitude, latitude] of ring()) {
      expect(Number.isFinite(longitude)).toBe(true);
      expect(Number.isFinite(latitude)).toBe(true);
      expect(Math.abs(latitude)).toBeLessThanOrEqual(85.0511287798066);
    }
    expect(position().heading).toBeUndefined();
    overlay.update(fix({ longitude: Infinity }), false);
    expect(sources.get(positionSource)!.data.features).toEqual([]);
    overlay.update(fix({ latitude: 91 }), false);
    expect(sources.get(positionSource)!.data.features).toEqual([]);
    overlay.update(fix({ longitude: 372, heading: -1 }), false);
    expect(position()).toEqual({ coordinates: [12, 45], heading: 359 });
  });

  test("disposes idempotently, removes only owned resources, and ignores every stale entry point", () => {
    const { overlay, map, sources, layers, images, emit, listeners } = overlayFor();
    layers.set("unrelated", { id: "unrelated", type: "background" });
    overlay.update(fix());
    overlay.update(fix({ longitude: 15 }));
    const stale = [...frames.values()][0];
    const staleStyleLoad = [...listeners.get("style.load")!][0];
    const staleZoom = [...listeners.get("zoom")!][0];
    overlay.dispose();
    expect(sources.size).toBe(0);
    expect([...layers.keys()]).toEqual(["unrelated"]);
    expect(images.size).toBe(0);
    expect(map.removeLayer.mock.calls.map(([id]) => id)).toEqual(
      [...CURRENT_LOCATION_LAYER_IDS].reverse(),
    );
    expect(frames.size).toBe(0);
    expect([...listeners.values()].every((callbacks) => callbacks.size === 0)).toBe(true);
    const additions = map.addLayer.mock.calls.length;
    overlay.dispose();
    overlay.restore();
    overlay.update(fix());
    overlay.setTheme("dark");
    stale(850);
    staleStyleLoad();
    staleZoom();
    emit("style.load");
    emit("zoom");
    expect(map.addLayer).toHaveBeenCalledTimes(additions);
    expect(map.removeLayer).toHaveBeenCalledTimes(3);
    expect(map.removeImage).toHaveBeenCalledTimes(3);
    expect(Math.max(...map.removeLayer.mock.invocationCallOrder)).toBeLessThan(
      Math.min(...map.removeImage.mock.invocationCallOrder),
    );
    expect(frames.size).toBe(0);
  });

  test("disposal tolerates an already unavailable style", () => {
    const { overlay, setLoaded, setStylePresent } = overlayFor();
    overlay.update(fix());
    overlay.update(fix({ longitude: 15 }));
    setLoaded(false);
    setStylePresent(false);
    expect(() => overlay.dispose()).not.toThrow();
    expect(frames.size).toBe(0);
  });
});
