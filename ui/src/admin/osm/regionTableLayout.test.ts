import { expect, test } from "vitest";
import { regionPinnedColumnWidths } from "./regionTableLayout";

test("preserves portrait Name but restores original wide Name and Status tracks", () => {
  expect(
    regionPinnedColumnWidths({ frameWidth: 941, availableWidth: 939, rootFontSize: 16 }),
  ).toEqual({ 0: 208, 7: 0 });
  const wide = regionPinnedColumnWidths({
    frameWidth: 1392,
    availableWidth: 1390,
    rootFontSize: 16,
  });
  expect(wide[0]).toBeCloseTo(314.586, 2);
  expect(wide[7]).toBeGreaterThan(120);
  expect(wide[7]).toBeLessThan(130);
  expect(
    regionPinnedColumnWidths({ frameWidth: 1392, availableWidth: 1375, rootFontSize: 16 })[0],
  ).toBeLessThan(wide[0]);
});
