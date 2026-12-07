import { describe, expect, test } from "vitest";
import { formatDuration, workoutDurationValues } from "./workoutMetrics";

describe("workout duration presentation", () => {
  test.each([
    { recorded: "4990", span: 4989, active: 4989, cell: "1h 23m" },
    { recorded: "5010", span: 5009.4, active: 5009.4, cell: "1h 23m" },
    { recorded: "5009.6", span: 5009.4, active: 5009.4, cell: "1h 23m" },
    { recorded: "4500", span: 4989, active: 4500, cell: "1h 15m" },
    { recorded: "0", span: 4989, active: 0, cell: "0m" },
    { recorded: "4990", span: 0, active: 0, cell: "0m" },
  ])("caps $recorded seconds to $span before rounding", ({ recorded, span, active, cell }) => {
    const startedAt = "2026-11-24T05:37:00.000Z";
    const workout = {
      duration: recorded,
      startedAt,
      endedAt: new Date(new Date(startedAt).getTime() + span * 1000).toISOString(),
    };
    const result = workoutDurationValues(workout);
    expect(result).toEqual({ active, timespan: span });
    expect(formatDuration(String(result.active))).toBe(cell);
    expect(Math.round(result.active)).toBeLessThanOrEqual(Math.round(result.timespan));
    expect(workout.duration).toBe(recorded);
  });

  test("computes the elapsed interval from instants across DST, not displayed clock values", () => {
    const result = workoutDurationValues({
      duration: "5401",
      startedAt: "2026-11-01T01:30:00-07:00",
      endedAt: "2026-11-01T02:00:00-08:00",
    });
    expect(result).toEqual({ active: 5400, timespan: 5400 });
    expect(formatDuration(String(result.active))).toBe("1h 30m");
  });
});
