import { expect, test } from "vitest";
import { fitColumnWidths, pinnedColumnOffsets } from "./tableColumns";

test("keeps column floors, redistributes spare width, and preserves fixed tracks", () => {
  expect(fitColumnWidths(180, [100, 100, 40], [80, 80, 40], new Set([2]))).toEqual([80, 80, 40]);
  expect(fitColumnWidths(220, [100, 100, 40], [80, 80, 40], new Set([2]))).toEqual([90, 90, 40]);
  expect(fitColumnWidths(280, [100, 100, 40], [80, 80, 40], new Set([2]))).toEqual([120, 120, 40]);
});
test("accumulates multiple pins in physical order, deduplicates, and permits no pins", () => {
  const pins = pinnedColumnOffsets([100, 80, 120, 90, 52], { left: [1, 0, 0], right: [3, 4, 1] });
  expect([...pins]).toEqual([
    [0, { side: "left", offset: 0, edge: false }],
    [1, { side: "left", offset: 100, edge: true }],
    [4, { side: "right", offset: 0, edge: false }],
    [3, { side: "right", offset: 52, edge: true }],
  ]);
  expect(pinnedColumnOffsets([100], {}).size).toBe(0);
});
