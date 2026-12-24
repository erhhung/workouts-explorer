import type { DateRangeEnum, DateRangePreference } from "../common/api";
export const DATE_RANGE_SHORTCUTS: ReadonlyArray<[DateRangeEnum, string]> = [
  ["this-week", "This week"],
  ["last-week", "Last week"],
  ["last-7-days", "Last 7 days"],
  ["last-30-days", "Last 30 days"],
  ["this-month", "This month"],
  ["last-month", "Last month"],
  ["this-year", "This year"],
  ["last-year", "Last year"],
  ["all-time", "All time"],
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
  return "last-30-days" satisfies DateRangeEnum;
}
