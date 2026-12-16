import { expect, test } from "vitest";
import { newCoverageTableWidths } from "./newCoverageTableLayout";

test.each([
  [343, [100, 190, 200]],
  [450, [100, 190, 200]],
  [520, [130, 190, 200]],
  [687, [251.14, 217.93, 217.93]],
  [900, [332.08, 283.96, 283.96]],
] as const)(
  "reduces only the bucket track at %ipx while respecting readable minima",
  (availableWidth, expected) => {
    const minimumWidths = [100, 190, 200];
    const widths = newCoverageTableWidths({
      availableWidth,
      rootFontSize: 16,
      frameWidth: availableWidth,
      minimumWidths,
    });
    for (const index of [0, 1, 2] as const) expect(widths[index]).toBeCloseTo(expected[index], 6);
  },
);
