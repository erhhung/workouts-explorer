import { describe, expect, test } from "vitest";
import { mapControlHideCount } from "./mapControlCapacity";

const layout = {
  routeCount: 8,
  rowHeight: 40,
  rowGap: 2,
  controlHeights: [45, 60, 60],
  controlGap: 12,
};

describe("Map control height budget", () => {
  test.each([
    [208, 0],
    [207.5, 1],
    [151, 1],
    [150.5, 2],
    [79, 2],
    [78.5, 3],
    [7, 3],
    [-100, 3],
  ])(
    "hides the minimum ordered controls with %spx initially available",
    (availableHeight, hidden) => {
      expect(mapControlHideCount({ ...layout, availableHeight })).toBe(hidden);
    },
  );

  test.each([1, 2, 3, 4, 5])(
    "requires only %s complete rows when fewer routes exist",
    (routeCount) => {
      const availableHeight = routeCount * 40 + (routeCount - 1) * 2;
      expect(mapControlHideCount({ ...layout, routeCount, availableHeight })).toBe(0);
      expect(
        mapControlHideCount({ ...layout, routeCount, availableHeight: availableHeight - 0.5 }),
      ).toBe(1);
    },
  );

  test("does not manufacture capacity for empty or unmeasurable rows", () => {
    expect(mapControlHideCount({ ...layout, routeCount: 0, availableHeight: -100 })).toBe(0);
    expect(mapControlHideCount({ ...layout, rowHeight: 0, availableHeight: -100 })).toBe(0);
  });

  test("uses measured fractional row heights and gaps rather than rounding partial rows up", () => {
    const fractional = { ...layout, rowHeight: 42.25, rowGap: 2.5 };
    expect(mapControlHideCount({ ...fractional, availableHeight: 221.25 })).toBe(0);
    expect(mapControlHideCount({ ...fractional, availableHeight: 221 })).toBe(1);
  });
});
