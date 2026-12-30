import type { ReactNode } from "react";
import { createContext, useContext } from "react";
import type { AccountPreferences, AdminPreferences, ResolvedAdminPreferences } from "../common/api";
import { DateFormatProvider } from "../common/components/DateFormat";

const defaults: ResolvedAdminPreferences = {
  theme: "dark",
  units: "imperial",
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
  clockFormat: "12h",
  dateFormat: "mm/dd/yyyy",
  pageSize: 25,
  initialized: false,
};
const Context = createContext<ResolvedAdminPreferences>(defaults);
export function useAdminPreferences() {
  return useContext(Context);
}
export function AdminPreferencesProvider({
  value,
  children,
}: {
  value: ResolvedAdminPreferences;
  children: ReactNode;
}) {
  return (
    <Context.Provider value={value}>
      <DateFormatProvider value={value.dateFormat}>{children}</DateFormatProvider>
    </Context.Provider>
  );
}
export function adminPreferenceShape(value: AdminPreferences): AccountPreferences {
  return {
    ...pickAdminPreferences(value),
    firstWeekday: "monday",
    workoutColumns: [],
    customDateRangeLimit: 5,
    recentCustomDateRanges: [],
    coverageDiagnosticsEnabled: false,
  };
}
export function pickAdminPreferences(value: AdminPreferences): AdminPreferences {
  const { theme, units, timezone, clockFormat, dateFormat, initialized } = value;
  return { theme, units, timezone, clockFormat, dateFormat, initialized };
}
