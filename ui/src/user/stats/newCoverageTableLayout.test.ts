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

test.each([240, 343, 450, 687])(
  "keeps the measured full month and numeric header floors at %ipx",
  (availableWidth) => {
    for (const monthMinimum of [138, 180, 260]) {
      const minimumWidths = [monthMinimum, 190, 200];
      const configured = newCoverageTableWidths({
        availableWidth,
        rootFontSize: 16,
        frameWidth: availableWidth,
        minimumWidths,
      });
      const widths = [configured[0], configured[1], configured[2]];
      minimumWidths.forEach((minimum, index) => {
        expect(widths[index]).toBeGreaterThanOrEqual(minimum);
      });
      expect(widths.reduce((sum, width) => sum + width, 0)).toBeGreaterThanOrEqual(
        Math.max(availableWidth, monthMinimum + 190 + 200),
      );
    }
  },
);
