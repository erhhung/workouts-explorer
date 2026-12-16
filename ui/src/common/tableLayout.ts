export function tablePageSize(preferred: number) {
  return Math.max(1, Math.floor(preferred));
}

export function tableVisibleRowLimit(preferred: number) {
  return preferred === 10 ? 10 : 25;
}

export function tableRowSlots(unfilteredCount: number | undefined, preferred: number) {
  const maximum = tableVisibleRowLimit(preferred);
  return Math.max(1, Math.min(maximum, unfilteredCount ?? maximum));
}

export function fitTableRowSlots(
  maximum: number,
  availableHeight: number,
  nonRowHeight: number,
  rowHeight: number,
) {
  // Exact fractional row multiples must not lose a slot to floating-point rounding.
  return Math.max(
    1,
    Math.min(maximum, Math.floor((availableHeight - nonRowHeight + 0.000001) / rowHeight)),
  );
}
