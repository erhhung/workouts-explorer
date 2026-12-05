import { expect, test } from "vitest";
import { tablePageSize, tableRowSlots } from "./tableLayout";

test.each([25, 50, 75, 100])(
  "page size %i is honored independently of the 25-row viewport",
  (preferred) => {
    expect(tablePageSize(preferred)).toBe(preferred);
    expect(tableRowSlots(200, preferred)).toBe(25);
    expect(tableRowSlots(10, preferred)).toBe(10);
  },
);
