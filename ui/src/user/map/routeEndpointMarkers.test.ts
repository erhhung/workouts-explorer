import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import {
  routeEndpointImage,
  ROUTE_ENDPOINT_PIXEL_RATIO,
  type RouteEndpointImage,
} from "./routeEndpointMarkers";

function pixel(image: RouteEndpointImage, x: number, y: number) {
  const offset = (y * image.width + x) * 4;
  return [...image.data.slice(offset, offset + 4)];
}

function pixelFromCenter(image: RouteEndpointImage, dx: number, dy: number) {
  return pixel(image, image.width / 2 + dx, image.height / 2 + dy);
}

function finishPixel(image: RouteEndpointImage, x: number, y: number) {
  return pixelFromCenter(image, x - 48, y - 48);
}

test.each([
  { kind: "start", size: 112, frame: 28 },
  { kind: "finish", size: 104, frame: 26 },
] as const)(
  "provides a centered native 4x RGBA $kind sprite in a $frame px frame",
  ({ kind, size, frame }) => {
    const image = routeEndpointImage(kind);
    expect(ROUTE_ENDPOINT_PIXEL_RATIO).toBe(4);
    expect(image).toMatchObject({ width: size, height: size, data: expect.any(Uint8Array) });
    expect(image.data).toHaveLength(size * size * 4);
    expect(image.width / ROUTE_ENDPOINT_PIXEL_RATIO).toBe(frame);
    expect(pixel(image, 0, 0)).toEqual([0, 0, 0, 0]);
  },
);

test("keeps a six-pixel circular start core at the approved 15% white blend", () => {
  const image = routeEndpointImage("start");
  const center = [65, 178, 123, 255];
  for (const [x, y] of [
    [0, 0],
    [-12, 0],
    [11, 0],
    [0, -12],
    [0, 11],
  ])
    expect(pixelFromCenter(image, x, y)).toEqual(center);
  expect(pixelFromCenter(image, -12, -12)).not.toEqual(center);
  expect(pixelFromCenter(image, 12, 0)).not.toEqual(center);
});

test("reaches the start edge color at radius 8.5 and blends through a 1px band into solid outline at 9.5", () => {
  const image = routeEndpointImage("start");
  expect(Array.from({ length: 8 }, (_, index) => pixelFromCenter(image, 32 + index, 0))).toEqual([
    [30, 142, 88, 255],
    [28, 140, 86, 255],
    [30, 130, 85, 255],
    [36, 111, 85, 255],
    [42, 93, 85, 255],
    [48, 74, 85, 255],
    [51, 65, 85, 255],
    [51, 65, 85, 255],
  ]);
  for (const x of [38, 40, 44, 47]) expect(pixelFromCenter(image, x, 0)).toEqual([51, 65, 85, 255]);
  expect(pixelFromCenter(image, 38, 38)).toEqual([0, 0, 0, 0]);
});

test("centers the start blend halfway between unrounded edge green and slate at nominal radius 9", () => {
  const image = routeEndpointImage("start");
  // Adjacent pixel centers straddle radius 9; their mean includes at most half a byte of rounding.
  const inner = pixelFromCenter(image, 35, 0);
  const outer = pixelFromCenter(image, 36, 0);
  const midpoint = [39.1, 102.2, 85]; // 50% of [27.2, 139.4, 85] and [51, 65, 85].
  for (let channel = 0; channel < 3; channel++)
    expect((inner[channel] + outer[channel]) / 2).toBeCloseTo(midpoint[channel], 0);
  expect(inner[3]).toBe(255);
  expect(outer[3]).toBe(255);
});

test("preserves the centered opaque start interior and inner blend byte-for-byte", () => {
  const image = routeEndpointImage("start");
  const crop = new Uint8Array(64 * 64 * 4);
  for (let row = 0; row < 64; row++) {
    const from = ((image.height / 2 - 32 + row) * image.width + image.width / 2 - 32) * 4;
    crop.set(image.data.subarray(from, from + 64 * 4), row * 64 * 4);
  }
  expect(createHash("sha256").update(crop).digest("hex")).toBe(
    "f461a4f3066905577b0c7e3678594f05c7fdcd1cad796530ff7e2237ba5c3d20",
  );
});

test("keeps radius 12 opaque and fades straight slate outward over exactly one CSS pixel", () => {
  const image = routeEndpointImage("start");
  expect(Array.from({ length: 10 }, (_, index) => pixelFromCenter(image, 46 + index, 0))).toEqual([
    [51, 65, 85, 255],
    [51, 65, 85, 255],
    [51, 65, 85, 223],
    [51, 65, 85, 159],
    [51, 65, 85, 95],
    [51, 65, 85, 32],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const dx = Math.abs((x + 0.5) / 4 - 14);
      const dy = Math.abs((y + 0.5) / 4 - 14);
      if (Math.hypot(dx + 0.125, dy + 0.125) <= 12) expect(pixel(image, x, y)[3]).toBe(255);
      if (Math.hypot(Math.max(dx - 0.125, 0), Math.max(dy - 0.125, 0)) >= 13)
        expect(pixel(image, x, y)).toEqual([0, 0, 0, 0]);
    }
  }
});

test("leaves one transparent CSS pixel around the start halo without changing its anchor", () => {
  const image = routeEndpointImage("start");
  for (let pad = 0; pad < 4; pad++) {
    for (let edge = 0; edge < image.width; edge++) {
      expect(pixel(image, pad, edge)).toEqual([0, 0, 0, 0]);
      expect(pixel(image, image.width - 1 - pad, edge)).toEqual([0, 0, 0, 0]);
      expect(pixel(image, edge, pad)).toEqual([0, 0, 0, 0]);
      expect(pixel(image, edge, image.height - 1 - pad)).toEqual([0, 0, 0, 0]);
    }
  }
  expect(pixel(image, 4, 56)).toEqual([51, 65, 85, 32]);
  expect(pixel(image, 107, 56)).toEqual([51, 65, 85, 32]);
});

test.each(["#4080c0", "rgb(64, 128, 192)"])(
  "blends a configured start green %s continuously into the same solid outline",
  (color) => {
    const image = routeEndpointImage("start", color);
    expect(pixelFromCenter(image, 0, 0)).toEqual([93, 147, 201, 255]);
    expect(Array.from({ length: 6 }, (_, index) => pixelFromCenter(image, 33 + index, 0))).toEqual([
      [55, 110, 164, 255],
      [54, 103, 153, 255],
      [53, 92, 134, 255],
      [52, 81, 114, 255],
      [51, 70, 95, 255],
      [51, 65, 85, 255],
    ]);
    const inner = pixelFromCenter(image, 35, 0);
    const outer = pixelFromCenter(image, 36, 0);
    const midpoint = [52.7, 86.9, 124.1];
    for (let channel = 0; channel < 3; channel++)
      expect((inner[channel] + outer[channel]) / 2).toBeCloseTo(midpoint[channel], 0);
  },
);

test("supersamples the circular boundary without darkening the RGB of partially covered outline pixels", () => {
  const image = routeEndpointImage("start");
  let partial = 0;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const value = pixel(image, x, y);
      expect(value).toEqual(pixel(image, image.width - 1 - x, y));
      expect(value).toEqual(pixel(image, y, x));
      if (value[3] > 0 && value[3] < 255) {
        partial++;
        expect(value.slice(0, 3)).toEqual([51, 65, 85]);
      }
    }
  }
  expect(partial).toBeGreaterThan(0);
});

test("keeps the finish's entire 4px square core at the approved 25% white blend", () => {
  const image = routeEndpointImage("finish");
  for (let y = 40; y < 56; y++)
    for (let x = 40; x < 56; x++) expect(finishPixel(image, x, y)).toEqual([222, 113, 111, 255]);
  expect(finishPixel(image, 60, 48)).not.toEqual([222, 113, 111, 255]);
});

test.each([60, 68, 76])(
  "uses concentric square rather than radial gradients on shell %s",
  (shell) => {
    const image = routeEndpointImage("finish");
    const axis = finishPixel(image, shell, 48);
    expect(finishPixel(image, shell, 58)).toEqual(axis);
    expect(finishPixel(image, 48, shell)).toEqual(axis);
    const diagonal = finishPixel(image, shell, shell);
    // The same Chebyshev shell differs by at most one byte at a supersampled pixel corner.
    for (let channel = 0; channel < 3; channel++)
      expect(Math.abs(diagonal[channel] - axis[channel])).toBeLessThanOrEqual(1);
    expect(diagonal[3]).toBe(255);
  },
);

test("averages unrounded red-gradient samples before rounding the final channels", () => {
  expect(finishPixel(routeEndpointImage("finish"), 70, 48)).toEqual([203, 81, 78, 255]);
});

test("composites the inner 1px finish border over the red edge at full alpha", () => {
  const image = routeEndpointImage("finish");
  // 60% of [189.9, 59.4, 56.7] plus 40% of [51, 65, 85], rounded only at output.
  const composite = [134, 62, 68, 255];
  for (let x = 80; x < 84; x++) {
    expect(finishPixel(image, x, 48)).toEqual(composite);
  }
  for (const x of [80, 81]) expect(finishPixel(image, x, x)).toEqual(composite);
  expect(finishPixel(image, 79, 48)).toEqual([191, 61, 58, 255]);
});

test("feathers the finish's opaque 3px corner radius outward to a 4px transparent contour", () => {
  const image = routeEndpointImage("finish");
  expect(Array.from({ length: 14 }, (_, index) => finishPixel(image, 79 + index, 91)[3])).toEqual([
    255, 255, 255, 253, 247, 232, 207, 178, 145, 108, 69, 28, 2, 0,
  ]);
  expect(
    Array.from({ length: 7 }, (_, y) =>
      Array.from({ length: 7 }, (_, x) => finishPixel(image, 85 + x, 85 + y)[3]),
    ),
  ).toEqual([
    [255, 255, 255, 255, 255, 251, 207],
    [255, 255, 255, 255, 255, 232, 178],
    [255, 255, 255, 255, 244, 197, 145],
    [255, 255, 255, 247, 207, 159, 108],
    [255, 255, 244, 207, 163, 117, 69],
    [251, 232, 197, 159, 117, 73, 28],
    [207, 178, 145, 108, 69, 28, 2],
  ]);
  for (const [x, y] of [
    [4, 4],
    [91, 4],
    [4, 91],
    [91, 91],
  ])
    expect(finishPixel(image, x, y)).toEqual([51, 65, 85, 2]);
  for (const [x, y] of [
    [3, 3],
    [92, 3],
    [3, 92],
    [92, 92],
  ])
    expect(finishPixel(image, x, y)).toEqual([0, 0, 0, 0]);
  expect(finishPixel(image, 88, 88)).toEqual([51, 65, 85, 247]);
  expect(finishPixel(image, 7, 88)).toEqual([51, 65, 85, 247]);
});

test("insets curved finish border bands uniformly from the 3px outer radius to the square fill", () => {
  const image = routeEndpointImage("finish");
  expect(
    Array.from({ length: 11 }, (_, index) => finishPixel(image, 79 + index, 79 + index)),
  ).toEqual([
    [190, 60, 57, 255],
    [134, 62, 68, 255],
    [134, 62, 68, 255],
    [129, 62, 69, 255],
    [51, 65, 85, 255],
    [51, 65, 85, 255],
    [51, 65, 85, 255],
    [51, 65, 85, 255],
    [51, 65, 85, 255],
    [51, 65, 85, 247],
    [51, 65, 85, 163],
  ]);
  // Insetting a 3px outer radius by the full 3px border leaves a square 16px fill.
  expect(finishPixel(image, 16, 16)).toEqual([190, 60, 57, 255]);
  expect(finishPixel(image, 79, 79)).toEqual([190, 60, 57, 255]);
});

test("preserves all 7584 frozen fully opaque END pixels after recentering from 48 to 52", () => {
  const image = routeEndpointImage("finish");
  const topInsets = [15, 11, 10, 8, 7, 7, 6, 5, 5, 5, 5, 4];
  const bytes: number[] = [];
  for (let y = 4; y < 92; y++) {
    const inset = topInsets[Math.min(y - 4, 91 - y)] ?? 4;
    for (let x = inset; x <= 95 - inset; x++) {
      const value = finishPixel(image, x, y);
      expect(value[3]).toBe(255);
      bytes.push(...value);
    }
  }
  expect(bytes.length / 4).toBe(7584);
  expect(createHash("sha256").update(new Uint8Array(bytes)).digest("hex")).toBe(
    "1c8b1b159b5899be72ad6c274431bb6619dc9a7492a346ed3169b587614710f9",
  );
});

test("fades END straight outward over one perpendicular CSS pixel at sides and 45-degree corners", () => {
  const image = routeEndpointImage("finish");
  expect(Array.from({ length: 10 }, (_, index) => pixelFromCenter(image, 42 + index, 0))).toEqual([
    [51, 65, 85, 255],
    [51, 65, 85, 255],
    [51, 65, 85, 223],
    [51, 65, 85, 159],
    [51, 65, 85, 96],
    [51, 65, 85, 32],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
  for (const x of [93, 94]) {
    const distance = Math.hypot((x + 0.5 - 84) / 4, (x + 0.5 - 84) / 4) - 3;
    const value = pixel(image, x, x);
    expect(Math.abs(value[3] - 255 * (1 - distance))).toBeLessThanOrEqual(1);
    expect(value.slice(0, 3)).toEqual([51, 65, 85]);
  }
  for (let y = 0; y < image.height; y++)
    for (let x = 0; x < image.width; x++) {
      const value = pixel(image, x, y);
      if (value[3] > 0 && value[3] < 255) expect(value.slice(0, 3)).toEqual([51, 65, 85]);
    }
});

test.each([
  { kind: "start", sha256: "3c6f685523efd1742d4d40a5e340d4c353df7118839d06f55faa8c50a582ed02" },
  { kind: "finish", sha256: "3ced14e697d076343034118d14bc62cfd49db94a745546d4177df13ec065c71d" },
] as const)("matches the full approved $kind raster golden", ({ kind, sha256 }) => {
  expect(createHash("sha256").update(routeEndpointImage(kind).data).digest("hex")).toBe(sha256);
});

test("keeps a 16px finish fill and opaque 22px outline inside the padded 24px soft footprint", () => {
  const image = routeEndpointImage("finish");
  for (let x = 84; x < 92; x++) expect(finishPixel(image, x, 48)).toEqual([51, 65, 85, 255]);
  for (let x = 0; x < 4; x++) {
    for (let y = 0; y < image.height; y++) {
      expect(pixel(image, x, y)).toEqual([0, 0, 0, 0]);
      expect(pixel(image, image.width - 1 - x, y)).toEqual([0, 0, 0, 0]);
      expect(pixel(image, y, x)).toEqual([0, 0, 0, 0]);
      expect(pixel(image, y, image.height - 1 - x)).toEqual([0, 0, 0, 0]);
    }
  }
  for (let x = 4; x < 92; x++) expect(finishPixel(image, x, 48)[3]).toBe(255);
  for (let x = 16; x < 80; x++) expect(finishPixel(image, x, 48)).not.toEqual([134, 62, 68, 255]);
  expect(pixel(image, 4, 52)).toEqual([51, 65, 85, 32]);
  expect(pixel(image, 99, 52)).toEqual([51, 65, 85, 32]);
});

test("reuses shared assets and normalizes the green token without unbounded color variants", () => {
  const start = routeEndpointImage("start");
  const finish = routeEndpointImage("finish");
  expect(routeEndpointImage("start", "rgb(32, 164, 100)")).toBe(start);
  expect(routeEndpointImage("finish", "#4080c0")).toBe(finish);
  const custom = routeEndpointImage("start", "#4080c0");
  expect(pixelFromCenter(custom, 0, 0)).toEqual([93, 147, 201, 255]);
  expect(routeEndpointImage("start", "rgb(64, 128, 192)")).toBe(custom);
  expect(routeEndpointImage("start")).not.toBe(start);
  expect(routeEndpointImage("finish")).toBe(finish);
});

test.each(["invalid", "rgb(300, 0, 0)"])(
  "falls back to approved green for an invalid token %s",
  (color) => {
    expect(routeEndpointImage("start", color)).toBe(routeEndpointImage("start"));
  },
);
