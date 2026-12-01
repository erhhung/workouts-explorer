import { expect, test } from "vitest";
import { autoSyncIntervalLabel } from "./formatters";

test.each([
  [86400, "Once a day"],
  [43200, "Twice a day"],
  [172800, "Every 2 days"],
  [259200, "Every 3 days"],
  [3600, "Every 1 hour"],
  [5400, "Every 1.5 hours"],
])("formats automated-sync interval %d as %s", (seconds, label) => {
  expect(autoSyncIntervalLabel(seconds)).toBe(label);
});
