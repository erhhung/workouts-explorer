import { createContext, useContext, type ReactNode } from "react";
import type { Preferences } from "../api";
import { DEFAULT_DATE_FORMAT, normalizeDateFormat, type DateFormat } from "../date";
const DateFormatContext = createContext<DateFormat>(DEFAULT_DATE_FORMAT);
const FirstWeekdayContext = createContext<Preferences["firstWeekday"]>("monday");
export function DateFormatProvider({
  value,
  firstWeekday,
  children,
}: {
  value?: DateFormat;
  firstWeekday?: Preferences["firstWeekday"];
  children: ReactNode;
}) {
  return (
    <DateFormatContext.Provider value={normalizeDateFormat(value)}>
      <FirstWeekdayContext.Provider value={firstWeekday === "sunday" ? "sunday" : "monday"}>
        {children}
      </FirstWeekdayContext.Provider>
    </DateFormatContext.Provider>
  );
}
export const useDateFormat = () => useContext(DateFormatContext);
export const useFirstWeekday = () => useContext(FirstWeekdayContext);
