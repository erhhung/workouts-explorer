export function tableEmptyMessage(
  subject: string,
  { search = "", filtered = false }: { search?: string; filtered?: boolean } = {},
) {
  if (search.trim()) return `No ${subject} match this search.`;
  if (filtered) return `No ${subject} match these filters.`;
  return `No ${subject} to display.`;
}
