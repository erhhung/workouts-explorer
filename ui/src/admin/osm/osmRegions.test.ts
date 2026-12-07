import { expect, test } from "vitest";
import { elapsedTotal, updateElapsedLabel, type RegionUpdate } from "./osmRegions";

test.each([
  [0, "0.00s total"],
  [0.879, "0.88s total"],
  [2.744, "2.74s total"],
  [2.45, "2.45s total"],
  [9.999, "10.00s total"],
  [10, "10s total"],
  [10.999, "10s total"],
  [924.999, "15m 24s total"],
  [3599.999, "59m 59s total"],
  [3600, "1h 0m 0s total"],
  [3600.999, "1h 0m 0s total"],
  [3635, "1h 0m 35s total"],
  [7200, "2h 0m 0s total"],
  [10835, "3h 0m 35s total"],
  [59063.5, "16h 24m 23s total"],
])("formats %s successful seconds as %s", (seconds, expected) => {
  expect(elapsedTotal(seconds)).toBe(expected);
});

test("live execution labels retain zero minutes and seconds precision", () => {
  const now = Date.parse("2026-12-07T03:00:00Z");
  const update = {
    state: "processing",
    executionElapsed: 10835,
    executionSince: new Date(now).toISOString(),
  } as RegionUpdate;
  expect(updateElapsedLabel(update, now)).toBe("3h 0m 35s elapsed");
});
