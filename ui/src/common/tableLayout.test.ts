import { expect, test } from "vitest";
import {
  fitTableRowSlots,
  tablePageSize,
  tableRowSlots,
  tableVisibleRowLimit,
} from "./tableLayout";

test.each([10, 25, 50, 75, 100])(
  "page size %i is honored independently of the conditional 10/25-row viewport",
  (preferred) => {
    expect(tablePageSize(preferred)).toBe(preferred);
    expect(tableRowSlots(200, preferred)).toBe(preferred === 10 ? 10 : 25);
    expect(tableVisibleRowLimit(preferred)).toBe(preferred === 10 ? 10 : 25);
    expect(tableRowSlots(10, preferred)).toBe(10);
  },
);

test("progress rows fit the measured iPad budget without taking the last row's pixels", () => {
  expect(fitTableRowSlots(20, 746, 47, 35)).toBe(19);
  expect(fitTableRowSlots(20, 747, 47, 35)).toBe(20);
  expect(fitTableRowSlots(20, 1000, 47, 35)).toBe(20);
});

test("the next-row preview is reserved in addition to complete progress rows", () => {
  expect(fitTableRowSlots(20, 746, 47 + 8.875, 35)).toBe(19);
  expect(fitTableRowSlots(20, 747, 47 + 8.875, 35)).toBe(19);
  expect(fitTableRowSlots(20, 755.875, 47 + 8.875, 35)).toBe(20);
  expect(fitTableRowSlots(20, 746, 47 + 35, 35)).toBe(18);
});

test("whole-row fitting preserves short inventories, fractional metrics and one usable row", () => {
  expect(fitTableRowSlots(3, 746, 47, 35)).toBe(3);
  expect(fitTableRowSlots(20, 47 + 19 * 34.2, 47, 34.2)).toBe(19);
  expect(fitTableRowSlots(20, 46 + 19 * 34.2, 47, 34.2)).toBe(18);
  expect(fitTableRowSlots(20, 60, 47, 35)).toBe(1);
});
