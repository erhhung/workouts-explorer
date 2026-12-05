import type { DateRangeEnum, DateRangePreference } from "../common/api";
export const DATE_RANGE_SHORTCUTS: ReadonlyArray<[DateRangeEnum, string]> = [
  ["thisWeek", "This week"],
  ["lastWeek", "Last week"],
  ["last7Days", "Last 7 days"],
  ["last30Days", "Last 30 days"],
  ["thisMonth", "This month"],
  ["lastMonth", "Last month"],
  ["thisYear", "This year"],
  ["lastYear", "Last year"],
  ["allTime", "All time"],
];

export function dateRangeRequest(range: DateRangePreference, timezone: string) {
  const explicit = /^(\d{4}-\d{2}-\d{2})\/(\d{4}-\d{2}-\d{2})$/.exec(range);
  return explicit
    ? { startDate: explicit[1], endDate: explicit[2] }
    : { dateRangeEnum: range, tz: timezone };
}
const EXPLICIT_RANGE = /^(\d{4}-\d{2}-\d{2})\/(\d{4}-\d{2}-\d{2})$/;
function isDateRangeEnum(value: string): value is DateRangeEnum {
  return DATE_RANGE_SHORTCUTS.some(([shortcut]) => shortcut === value);
}
export function initialRange(preference?: DateRangePreference | null) {
  if (preference && (isDateRangeEnum(preference) || EXPLICIT_RANGE.test(preference)))
    return preference;
  return "last30Days" satisfies DateRangeEnum;
}
