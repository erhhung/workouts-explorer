import { describe, expect, test } from "vitest";
import { checkboxColumns } from "./checkboxPicker";

describe("balanced checkbox columns", () => {
  test.each([
    [0, 8, []],
    [1, 8, [1]],
    [12, 8, [6, 6]],
    [16, 8, [8, 8]],
    [19, 8, [7, 6, 6]],
    [12, 5, [4, 4, 4]],
    [16, 6, [6, 5, 5]],
    [19, 5, [5, 5, 5, 4]],
    [16, 4, [4, 4, 4, 4]],
    [4, 1, [1, 1, 1, 1]],
  ] as const)("balances %i options with at most %i rows", (count, rows, lengths) => {
    const items = Array.from({ length: count }, (_, id) => ({ id }));
    const columns = checkboxColumns(items, rows);
    expect(columns.map((column) => column.length)).toEqual(lengths);
    expect(columns.flat()).toEqual(items);
    if (columns.length)
      expect(
        Math.max(...columns.map((column) => column.length)) -
          Math.min(...columns.map((column) => column.length)),
      ).toBeLessThanOrEqual(1);
  });
});
