import type { TableColumnSizingContext } from "../../common/tableColumns";

export function regionPinnedColumnWidths({
  availableWidth,
  frameWidth,
  rootFontSize: rem,
}: TableColumnSizingContext) {
  if (frameWidth + 0.5 < 87 * rem) return { 0: 13 * rem, 7: 0 };
  const inset = frameWidth - availableWidth,
    basis = 80 * rem - inset,
    actions = 3.25 * rem,
    unit = (basis * 0.94) / 107;
  // Preserve the pre-pinning desktop transfers from Downloaded/Status into Name.
  const name = 26.6 * unit + 0.1 * (basis - 95 * unit - actions);
  const other = (14 + 14 + 14.4 + 11 + 15) * unit - rem + 9 * rem + actions;
  return { 0: name, 7: basis + 7 * rem - name - other };
}
