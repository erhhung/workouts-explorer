import { fitColumnWidths, type TableColumnSizingContext } from "../../common/tableColumns";

export function newCoverageTableWidths({
  availableWidth,
  rootFontSize,
  minimumWidths = [0, 0, 0],
}: TableColumnSizingContext) {
  const previousAvailable = availableWidth + rootFontSize;
  const previousPreferred = Math.max(previousAvailable, 37.5 * rootFontSize);
  // Reconstruct the prior padding so the trim leaves both visit tracks unchanged at tight widths.
  const previousMinimums = minimumWidths.map(
    (width, index) => width + (index === 0 ? rootFontSize : 0),
  );
  const previous = fitColumnWidths(
    previousAvailable,
    [previousPreferred * 0.38, previousPreferred * 0.31, previousPreferred * 0.31],
    previousMinimums,
  );
  return {
    0: Math.max(minimumWidths[0] ?? 0, previous[0] - rootFontSize),
    1: previous[1],
    2: previous[2],
  };
}
