export function checkboxColumns<T>(items: readonly T[], maxRows = 8) {
  const columns = Math.ceil(items.length / Math.max(1, Math.floor(maxRows)));
  if (!columns) return [];
  const rows = Math.floor(items.length / columns),
    extra = items.length % columns;
  return Array.from({ length: columns }, (_, index) => {
    const start = index * rows + Math.min(index, extra);
    return items.slice(start, start + rows + (index < extra ? 1 : 0));
  });
}
