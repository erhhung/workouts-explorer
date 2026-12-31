import type { FeatureCollection, Point, Polygon } from "geojson";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import type { Theme } from "../../common/theme";
import type { CurrentLocation } from "./useCurrentLocation";

export const CURRENT_LOCATION_SOURCE_IDS = [
  "current-location-accuracy-source",
  "current-location-source",
] as const;
export const CURRENT_LOCATION_LAYER_IDS = [
  "current-location-accuracy",
  "current-location-heading",
  "current-location-dot",
] as const;

const [ACCURACY_SOURCE, POSITION_SOURCE] = CURRENT_LOCATION_SOURCE_IDS;
const [ACCURACY_LAYER, HEADING_LAYER, DOT_LAYER] = CURRENT_LOCATION_LAYER_IDS;
const HEADING_IMAGE = "current-location-heading-image";
const DOT_IMAGE_IDS: Record<Theme, string> = {
  light: "current-location-dot-light-image",
  dark: "current-location-dot-dark-image",
};
const DOT_FILL_RADIUS = 9;
const DOT_OUTER_RADIUS = 12;
const DOT_FEATHER_RADIUS = DOT_OUTER_RADIUS + 1;
const BLUE = "#2684ff";
const EARTH_RADIUS = 6_371_008.8;
const MAX_LATITUDE = 85.0511287798066;
const ANIMATION_MS = 850;
const RAD = Math.PI / 180;
type Data = FeatureCollection<Point | Polygon>;
type Sprite = { width: number; height: number; data: Uint8Array };
const dotImages = new Map<Theme, Sprite>();

function dotImage(theme: Theme): Sprite {
  const cached = dotImages.get(theme);
  if (cached) return cached;
  const width = (DOT_FEATHER_RADIUS + 1) * 8,
    height = width;
  const data = new Uint8Array(width * height * 4);
  const base = [38, 132, 255];
  const border = theme === "dark" ? 255 : 64 + (255 - 64) * 0.1;
  // CSS-style radial stops: flat center through 2px, blue edge at 8.5px, border at 9.5px.
  const stops = {
    center: { radius: 2, color: base.map((value) => value + (255 - value) * 0.1) },
    edge: {
      radius: DOT_FILL_RADIUS - 0.5,
      color: base.map((value) => (theme === "dark" ? value * 0.7 : value + (255 - value) * 0.35)),
    },
    border: { radius: DOT_FILL_RADIUS + 0.5, color: [border, border, border] },
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let red = 0,
        green = 0,
        blue = 0,
        alphaSum = 0;
      // Match the preview's 4x4 samples per image pixel, retaining float colors until averaging.
      for (let sy = 0; sy < 4; sy++) {
        for (let sx = 0; sx < 4; sx++) {
          const dx = (x + (sx + 0.5) / 4 - width / 2) / 4;
          const dy = (y + (sy + 0.5) / 4 - height / 2) / 4;
          const radius = Math.hypot(dx, dy);
          const alpha = Math.max(0, Math.min(1, DOT_FEATHER_RADIUS - radius));
          if (!alpha) continue;
          alphaSum += alpha;
          const start = radius <= stops.edge.radius ? stops.center : stops.edge;
          const end = radius <= stops.edge.radius ? stops.edge : stops.border;
          const amount = Math.max(
            0,
            Math.min(1, (radius - start.radius) / (end.radius - start.radius)),
          );
          red += (start.color[0] + (end.color[0] - start.color[0]) * amount) * alpha;
          green += (start.color[1] + (end.color[1] - start.color[1]) * amount) * alpha;
          blue += (start.color[2] + (end.color[2] - start.color[2]) * amount) * alpha;
        }
      }
      if (!alphaSum) continue;
      const offset = (y * width + x) * 4;
      // Store straight RGB; MapLibre premultiplies it when uploading the sprite to the GPU.
      data[offset] = Math.round(red / alphaSum);
      data[offset + 1] = Math.round(green / alphaSum);
      data[offset + 2] = Math.round(blue / alphaSum);
      data[offset + 3] = Math.round((255 * alphaSum) / 16);
    }
  }
  const image = { width, height, data };
  dotImages.set(theme, image);
  return image;
}

function wrap(value: number) {
  return ((((value + 180) % 360) + 360) % 360) - 180;
}

function normalized(location: CurrentLocation | undefined): CurrentLocation | undefined {
  if (
    !location ||
    !Number.isFinite(location.longitude) ||
    !Number.isFinite(location.latitude) ||
    Math.abs(location.latitude) > 90
  )
    return;
  return {
    ...location,
    longitude: wrap(location.longitude),
    latitude: Math.max(-MAX_LATITUDE, Math.min(MAX_LATITUDE, location.latitude)),
    accuracy: Number.isFinite(location.accuracy)
      ? Math.max(0, Math.min(10_000, location.accuracy))
      : 0,
    heading:
      location.heading !== null && Number.isFinite(location.heading)
        ? ((location.heading % 360) + 360) % 360
        : null,
  };
}

function same(a: CurrentLocation | undefined, b: CurrentLocation | undefined) {
  return (
    a === b ||
    (a !== undefined &&
      b !== undefined &&
      a.longitude === b.longitude &&
      a.latitude === b.latitude &&
      a.accuracy === b.accuracy &&
      a.heading === b.heading)
  );
}

function accuracyData(location: CurrentLocation | undefined): Data {
  if (!location?.accuracy) return { type: "FeatureCollection", features: [] };
  const latitude = location.latitude * RAD;
  const distance = location.accuracy / EARTH_RADIUS;
  const ring: number[][] = [];
  for (let index = 0; index < 64; index++) {
    const bearing = (index / 64) * 2 * Math.PI;
    const lat = Math.asin(
      Math.max(
        -1,
        Math.min(
          1,
          Math.sin(latitude) * Math.cos(distance) +
            Math.cos(latitude) * Math.sin(distance) * Math.cos(bearing),
        ),
      ),
    );
    const longitude =
      Math.atan2(
        Math.sin(bearing) * Math.sin(distance) * Math.cos(latitude),
        Math.cos(distance) - Math.sin(latitude) * Math.sin(lat),
      ) / RAD;
    // Keep the ring in the point's world copy, including across the antimeridian.
    ring.push([
      location.longitude + longitude,
      Math.max(-MAX_LATITUDE, Math.min(MAX_LATITUDE, lat / RAD)),
    ]);
  }
  ring.push([...ring[0]]);
  return {
    type: "FeatureCollection",
    features: [
      { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } },
    ],
  };
}

function positionData(location: CurrentLocation | undefined): Data {
  return {
    type: "FeatureCollection",
    features: location
      ? [
          {
            type: "Feature",
            properties: location.heading === null ? {} : { heading: location.heading },
            geometry: { type: "Point", coordinates: [location.longitude, location.latitude] },
          },
        ]
      : [],
  };
}

function headingImage() {
  // A 2x RGBA sprite: the bottom-center anchor is the sector's origin, facing north.
  const width = 112,
    height = 84;
  const exitY = Math.sqrt(DOT_OUTER_RADIUS ** 2 - DOT_FILL_RADIUS ** 2);
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = (x + 0.5 - width / 2) / 2;
      const dy = (height - y - 0.5) / 2;
      const distance = Math.hypot(dx, dy);
      const halfWidth = DOT_FILL_RADIUS + (dy - exitY) * Math.tan(Math.PI / 6);
      const edge = Math.abs(dx) / halfWidth;
      if (distance >= 40 || halfWidth <= 0 || edge >= 1) continue;
      const offset = (y * width + x) * 4;
      data[offset] = 38;
      data[offset + 1] = 132;
      data[offset + 2] = 255;
      data[offset + 3] = Math.round(165 * (1 - (distance / 40) ** 2) * (1 - edge ** 2));
    }
  }
  return { width, height, data };
}

/** Native map layers only; camera control and global layer ordering belong to the caller. */
export class CurrentLocationOverlay {
  private target?: CurrentLocation;
  private displayed?: CurrentLocation;
  private accuracy: Data = accuracyData(undefined);
  private geometryLocation?: CurrentLocation;
  private installedData = new WeakMap<GeoJSONSource, string>();
  private frame?: number;
  private generation = 0;
  private disposed = false;
  private hasRenderedStyle = false;
  private readonly image = headingImage();
  private readonly onStyleLoad = () => this.restore();
  private readonly onProjectionChange = () => this.render();

  constructor(
    private readonly map: MapLibreMap,
    private theme: Theme = "light",
  ) {
    map.on("style.load", this.onStyleLoad);
    map.on("zoom", this.onProjectionChange);
    map.on("pitch", this.onProjectionChange);
    map.on("moveend", this.onProjectionChange);
    this.restore();
  }

  setTheme(theme: Theme): void {
    if (this.disposed || theme === this.theme) return;
    this.theme = theme;
    this.render();
  }

  update(location: CurrentLocation | undefined, animate = true): void {
    if (this.disposed) return;
    const next = normalized(location);
    if (same(next, this.target) && (animate || this.frame === undefined)) {
      this.target = next;
      this.render();
      return;
    }
    this.cancelAnimation();
    this.target = next;
    const from = this.displayed;
    if (!next || !from || !animate || this.reducedMotion()) {
      this.displayed = next;
      this.render();
      return;
    }

    const generation = this.generation;
    const started = performance.now();
    // Missing headings switch immediately; never tween to or from an invented north bearing.
    this.displayed = {
      ...from,
      heading: next.heading === null ? null : (from.heading ?? next.heading),
    };
    this.render();
    if (same(this.displayed, next)) return;
    const tick = (now: number) => {
      if (this.disposed || generation !== this.generation) return;
      this.frame = undefined;
      const progress = this.reducedMotion()
        ? 1
        : Math.min(1, Math.max(0, (now - started) / ANIMATION_MS));
      const amount = progress * progress * (3 - 2 * progress);
      this.displayed =
        progress === 1
          ? next
          : {
              ...next,
              longitude: wrap(from.longitude + wrap(next.longitude - from.longitude) * amount),
              latitude: from.latitude + (next.latitude - from.latitude) * amount,
              accuracy: from.accuracy + (next.accuracy - from.accuracy) * amount,
              heading:
                next.heading === null
                  ? null
                  : from.heading === null
                    ? next.heading
                    : (((from.heading + wrap(next.heading - from.heading) * amount) % 360) + 360) %
                      360,
            };
      this.render();
      if (progress < 1 && !this.disposed && generation === this.generation)
        this.frame = requestAnimationFrame(tick);
    };
    if (!this.disposed && generation === this.generation) this.frame = requestAnimationFrame(tick);
  }

  /** Recreate lost style resources and show the latest fix without replaying its animation. */
  restore(): void {
    if (this.disposed) return;
    this.cancelAnimation();
    this.displayed = this.target;
    this.render();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelAnimation();
    this.map.off("style.load", this.onStyleLoad);
    this.map.off("zoom", this.onProjectionChange);
    this.map.off("pitch", this.onProjectionChange);
    this.map.off("moveend", this.onProjectionChange);
    this.target = this.displayed = undefined;
    for (const id of [...CURRENT_LOCATION_LAYER_IDS].reverse())
      this.cleanup(() => {
        if (this.map.getLayer(id)) this.map.removeLayer(id);
      });
    for (const id of CURRENT_LOCATION_SOURCE_IDS)
      this.cleanup(() => {
        if (this.map.getSource(id)) this.map.removeSource(id);
      });
    for (const id of [HEADING_IMAGE, ...Object.values(DOT_IMAGE_IDS)])
      this.cleanup(() => {
        if (this.map.hasImage(id)) this.map.removeImage(id);
      });
  }

  private reducedMotion() {
    return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  }

  private cancelAnimation() {
    this.generation++;
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    this.frame = undefined;
  }

  private cleanup(action: () => void) {
    try {
      action();
    } catch {
      // The owning map may already be removing or replacing its style.
    }
  }

  private syncSource(id: string, data: Data) {
    let source = this.map.getSource(id) as GeoJSONSource | undefined;
    const serialized = JSON.stringify(data);
    if (!source) {
      this.map.addSource(id, { type: "geojson", data });
      source = this.map.getSource(id) as GeoJSONSource | undefined;
    } else if (this.installedData.get(source) !== serialized) source.setData(data);
    if (source) this.installedData.set(source, serialized);
  }

  private accuracyVisible() {
    const location = this.displayed;
    const geometry = this.accuracy.features[0]?.geometry;
    if (!location || geometry?.type !== "Polygon") return false;
    const center = this.map.project([location.longitude, location.latitude]);
    // Measure actual CSS pixels, including perspective/pitch, rather than comparing metres to pixels.
    return geometry.coordinates[0].some(([longitude, latitude]) => {
      const edge = this.map.project([longitude, latitude]);
      const radius = Math.hypot(edge.x - center.x, edge.y - center.y);
      return Number.isFinite(radius) && radius > DOT_OUTER_RADIUS;
    });
  }

  private render() {
    if (this.disposed) return;
    try {
      // getStyle serializes the entire provider style; avoid doing that on every animation frame.
      if (!this.hasRenderedStyle && !this.map.getStyle()) return;
      const location = this.displayed;
      if (
        location?.longitude !== this.geometryLocation?.longitude ||
        location?.latitude !== this.geometryLocation?.latitude ||
        location?.accuracy !== this.geometryLocation?.accuracy
      ) {
        this.accuracy = accuracyData(location);
        this.geometryLocation = location;
      }
      this.syncSource(ACCURACY_SOURCE, this.accuracy);
      this.syncSource(POSITION_SOURCE, positionData(location));
      if (!this.map.hasImage(HEADING_IMAGE))
        this.map.addImage(HEADING_IMAGE, this.image, { pixelRatio: 2 });
      for (const theme of ["light", "dark"] as const) {
        const id = DOT_IMAGE_IDS[theme];
        if (!this.map.hasImage(id)) this.map.addImage(id, dotImage(theme), { pixelRatio: 4 });
      }
      if (!this.map.getLayer(ACCURACY_LAYER))
        this.map.addLayer({
          id: ACCURACY_LAYER,
          type: "fill",
          source: ACCURACY_SOURCE,
          paint: { "fill-color": BLUE, "fill-opacity": 0.25 },
        });
      if (!this.map.getLayer(HEADING_LAYER))
        this.map.addLayer({
          id: HEADING_LAYER,
          type: "symbol",
          source: POSITION_SOURCE,
          filter: ["has", "heading"],
          layout: {
            "icon-image": HEADING_IMAGE,
            "icon-size": 1,
            "icon-anchor": "bottom",
            "icon-rotate": ["get", "heading"],
            "icon-rotation-alignment": "map",
            "icon-pitch-alignment": "map",
            // Allow immediate placement while retaining the same layer/image across source reloads.
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
          },
          paint: { "icon-opacity-transition": { duration: 0 } },
        });
      const dot = this.map.getLayer(DOT_LAYER);
      if (dot && dot.type !== "symbol") this.map.removeLayer(DOT_LAYER);
      if (!this.map.getLayer(DOT_LAYER))
        this.map.addLayer({
          id: DOT_LAYER,
          type: "symbol",
          source: POSITION_SOURCE,
          layout: {
            "icon-image": DOT_IMAGE_IDS[this.theme],
            "icon-size": 1,
            "icon-anchor": "center",
            "icon-rotation-alignment": "viewport",
            "icon-pitch-alignment": "viewport",
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
          },
          paint: { "icon-opacity-transition": { duration: 0 } },
        });
      else if (this.map.getLayoutProperty(DOT_LAYER, "icon-image") !== DOT_IMAGE_IDS[this.theme])
        this.map.setLayoutProperty(DOT_LAYER, "icon-image", DOT_IMAGE_IDS[this.theme]);
      const visibility = this.accuracyVisible() ? "visible" : "none";
      if (this.map.getLayoutProperty(ACCURACY_LAYER, "visibility") !== visibility)
        this.map.setLayoutProperty(ACCURACY_LAYER, "visibility", visibility);
      this.hasRenderedStyle = true;
    } catch (error) {
      // isStyleLoaded() also becomes false during ordinary source updates, so it cannot gate rendering.
      // A style.load (or the caller's restore) retries any mutation interrupted by style replacement.
      this.hasRenderedStyle = false;
      if (this.map.getStyle() && this.map.isStyleLoaded()) throw error;
    }
  }
}
