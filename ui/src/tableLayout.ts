export function tablePageSize(preferred: number) {
  return Math.max(1, Math.floor(preferred));
}

export function tableRowSlots(unfilteredCount: number | undefined, preferred: number) {
  const maximum = Math.min(25, tablePageSize(preferred));
  return Math.max(1, Math.min(maximum, unfilteredCount ?? maximum));
}
