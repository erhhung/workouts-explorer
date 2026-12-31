export const ROUTE_ENDPOINT_PIXEL_RATIO = 4;

export type RouteEndpointImage = { width: number; height: number; data: Uint8Array };
type Kind = "start" | "finish";
type RGB = readonly [number, number, number];

const OUTLINE: RGB = [51, 65, 85];
const DEFAULT_START: RGB = [32, 164, 100];
const FINISH: RGB = [211, 66, 63];
const images = new Map<Kind, { color: string; image: RouteEndpointImage }>();

function startRGB(color: string): RGB {
  const hex = color.trim().match(/^#([\da-f]{3}|[\da-f]{6})$/i)?.[1];
  const rgb = hex
    ? (hex.length === 3 ? [...hex].map((digit) => digit + digit).join("") : hex)
        .match(/../g)!
        .map((channel) => parseInt(channel, 16))
    : color
        .trim()
        .match(/^rgb\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)\s*\)$/i)
        ?.slice(1)
        .map(Number);
  return rgb?.length === 3 && rgb.every((channel) => channel >= 0 && channel <= 255)
    ? [rgb[0], rgb[1], rgb[2]]
    : DEFAULT_START;
}

function finishInsetDepth(x: number, y: number) {
  const qx = Math.abs(x) - 8,
    qy = Math.abs(y) - 8;
  // A 22px rounded rectangle with outer radius 3px, inset uniformly along its contour.
  return 3 - Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - Math.min(Math.max(qx, qy), 0);
}

/** Shared, theme-independent sprites; replacing a custom start color keeps the cache bounded. */
export function routeEndpointImage(kind: Kind, startColor = "#20a464"): RouteEndpointImage {
  const base = kind === "start" ? startRGB(startColor) : FINISH;
  const color = base.join(",");
  const cached = images.get(kind);
  if (cached?.color === color) return cached.image;
  const center = base.map(
    (channel) => channel + (255 - channel) * (kind === "start" ? 0.15 : 0.25),
  );
  const edge = base.map((channel) => channel * (kind === "start" ? 0.85 : 0.9));
  const size = kind === "start" ? 112 : 104;
  const frameRadius = size / (2 * ROUTE_ENDPOINT_PIXEL_RATIO);
  const image: RouteEndpointImage = {
    width: size,
    height: size,
    data: new Uint8Array(size * size * 4),
  };
  const samples = 4;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      let red = 0,
        green = 0,
        blue = 0,
        alphaSum = 0;
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const dx = (x + (sx + 0.5) / samples) / ROUTE_ENDPOINT_PIXEL_RATIO - frameRadius;
          const dy = (y + (sy + 0.5) / samples) / ROUTE_ENDPOINT_PIXEL_RATIO - frameRadius;
          const radius =
            kind === "start" ? Math.hypot(dx, dy) : Math.max(Math.abs(dx), Math.abs(dy));
          const depth = kind === "finish" ? finishInsetDepth(dx, dy) : 0;
          if (kind === "start" ? radius >= 13 : depth <= -1) continue;
          const alpha = kind === "start" ? Math.min(1, 13 - radius) : Math.min(1, 1 + depth);
          alphaSum += alpha;
          let rgb: readonly number[];
          if (kind === "start" ? radius >= 9.5 : depth < 2) rgb = OUTLINE;
          else if (kind === "start" && radius >= 8.5) {
            const t = radius - 8.5;
            rgb = edge.map((channel, index) => channel + (OUTLINE[index] - channel) * t);
          } else if (kind === "finish" && depth < 3) {
            // The inner border is composited over red, never made translucent over the map.
            rgb = edge.map((channel, index) => channel * 0.6 + OUTLINE[index] * 0.4);
          } else {
            const core = kind === "start" ? 3 : 2;
            const t = Math.max(0, Math.min(1, (radius - core) / (kind === "start" ? 5.5 : 6)));
            rgb = center.map((channel, index) => channel + (edge[index] - channel) * t);
          }
          red += rgb[0] * alpha;
          green += rgb[1] * alpha;
          blue += rgb[2] * alpha;
        }
      }
      if (!alphaSum) continue;
      const offset = (y * image.width + x) * 4;
      // Keep RGB straight: MapLibre performs premultiplication when uploading the sprite.
      image.data[offset] = Math.round(red / alphaSum);
      image.data[offset + 1] = Math.round(green / alphaSum);
      image.data[offset + 2] = Math.round(blue / alphaSum);
      image.data[offset + 3] = Math.round((255 * alphaSum) / (samples * samples));
    }
  }
  images.set(kind, { color, image });
  return image;
}
