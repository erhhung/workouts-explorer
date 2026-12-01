import { createContext, useContext } from "react";
import type { Preferences } from "./api";
import { DateFormatProvider } from "./DateFormat";
import type { ReactNode } from "react";

export type AdminPreferences = Pick<
  Preferences,
  "theme" | "units" | "timezone" | "clockFormat" | "dateFormat" | "pageSize" | "initialized"
>;
const defaults: AdminPreferences = {
  theme: "dark",
  units: "imperial",
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
  clockFormat: "12h",
  dateFormat: "mm/dd/yyyy",
  pageSize: 25,
  initialized: false,
};
const Context = createContext<AdminPreferences>(defaults);
export function useAdminPreferences() {
  return useContext(Context);
}
export function AdminPreferencesProvider({
  value,
  children,
}: {
  value: AdminPreferences;
  children: ReactNode;
}) {
  return (
    <Context.Provider value={value}>
      <DateFormatProvider value={value.dateFormat}>{children}</DateFormatProvider>
    </Context.Provider>
  );
}
export function adminPreferenceShape(value: AdminPreferences): Preferences {
  return {
    ...value,
    firstWeekday: "monday",
    workoutColumns: [],
    customDateRangeLimit: 5,
    recentCustomDateRanges: [],
    coverageDiagnosticsEnabled: false,
  };
}
export function pickAdminPreferences(value: Preferences): AdminPreferences {
  const { theme, units, timezone, clockFormat, dateFormat, pageSize, initialized } = value;
  return { theme, units, timezone, clockFormat, dateFormat, pageSize, initialized };
}
