import { forwardRef, useEffect, useImperativeHandle, useState, type KeyboardEvent } from "react";
import { validISODate } from "../date";
import { dateTimeFormatter } from "../formatters";
import { useFirstWeekday } from "./DateFormat";

const DAY = 86400000;
const MIN_DATE = "0001-01-01";
const MAX_DATE = "9999-12-31";
const locale = typeof navigator === "undefined" ? "en-US" : navigator.language;
const monthFormat = dateTimeFormatter(locale, { month: "long", year: "numeric", timeZone: "UTC" });
const dayFormat = dateTimeFormatter(locale, { dateStyle: "full", timeZone: "UTC" });
const weekdayFormat = dateTimeFormatter(locale, { weekday: "short", timeZone: "UTC" });
const fullWeekdayFormat = dateTimeFormatter(locale, { weekday: "long", timeZone: "UTC" });
const date = (value: string) => new Date(`${value}T00:00:00Z`);
function iso(value: Date) {
  return value.getUTCFullYear() >= 1 && value.getUTCFullYear() <= 9999
    ? value.toISOString().slice(0, 10)
    : "";
}
function todayISO() {
  const now = new Date();
  return `${now.getFullYear().toString().padStart(4, "0")}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}
function addMonths(value: string, months: number) {
  const current = date(value),
    day = current.getUTCDate();
  current.setUTCDate(1);
  current.setUTCMonth(current.getUTCMonth() + months);
  if (current.getUTCFullYear() < 1 || current.getUTCFullYear() > 9999) return value;
  const last = new Date(current);
  last.setUTCMonth(last.getUTCMonth() + 1);
  last.setUTCDate(0);
  current.setUTCDate(Math.min(day, last.getUTCDate()));
  return iso(current);
}

export type DateCalendarHandle = { handleKeyDown: (event: KeyboardEvent) => void };
export const DateCalendar = forwardRef<
  DateCalendarHandle,
  {
    id: string;
    value: string;
    min?: string | number;
    max?: string | number;
    step?: string | number;
    stepBase?: string;
    onChoose: (value: string) => void;
    onClose: () => void;
    onActiveChange: (id: string) => void;
  }
>(function DateCalendar(
  { id, value, min, max, step, stepBase, onChoose, onClose, onActiveChange },
  ref,
) {
  const weekStart = useFirstWeekday() === "sunday" ? 0 : 1;
  const lower = validISODate(String(min)) ? String(min) : MIN_DATE;
  const upper = validISODate(String(max)) ? String(max) : MAX_DATE;
  const clamp = (value: string) => (value < lower ? lower : value > upper ? upper : value);
  const today = todayISO();
  const [active, setActive] = useState(() => clamp(validISODate(value) ? value : today));
  const [keyboardNavigation, setKeyboardNavigation] = useState(false);
  useEffect(() => {
    if (validISODate(value)) setActive(clamp(value));
  }, [value, lower, upper]);
  useEffect(() => {
    onActiveChange(`${id}-day-${active}`);
    const frame = requestAnimationFrame(() => {
      const cell = document.getElementById(`${id}-day-${active}`);
      const popup = cell?.closest<HTMLElement>(".date-calendar-popover");
      if (!cell || !popup?.clientHeight) return;
      const rect = cell.getBoundingClientRect();
      const top = popup.querySelector(".date-calendar-grid th")!.getBoundingClientRect().bottom;
      const bottom = popup.querySelector(".date-calendar-actions")!.getBoundingClientRect().top;
      if (rect.bottom > bottom) popup.scrollTop += rect.bottom - bottom;
      else if (rect.top < top) popup.scrollTop -= top - rect.top;
    });
    return () => cancelAnimationFrame(frame);
  }, [active, id, onActiveChange, weekStart]);
  const allowed = (value: string) => {
    if (!validISODate(value) || value < lower || value > upper) return false;
    if (step === "any") return true;
    const parsed = Number(step),
      interval = Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
    const base = validISODate(String(min))
      ? String(min)
      : validISODate(stepBase ?? "")
        ? stepBase!
        : "1970-01-01";
    const count = (date(value).getTime() - date(base).getTime()) / DAY / interval;
    return Math.abs(count - Math.round(count)) < 1e-7;
  };
  const move = (value: string) => {
    if (value) setActive(clamp(value));
  };
  useImperativeHandle(ref, () => ({
    handleKeyDown(event) {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      let next: string | undefined;
      const current = date(active),
        weekday = (current.getUTCDay() - weekStart + 7) % 7;
      switch (event.key) {
        case "ArrowLeft":
          next = iso(new Date(current.getTime() - DAY));
          break;
        case "ArrowRight":
          next = iso(new Date(current.getTime() + DAY));
          break;
        case "ArrowUp":
          next = iso(new Date(current.getTime() - DAY * 7));
          break;
        case "ArrowDown":
          next = iso(new Date(current.getTime() + DAY * 7));
          break;
        case "Home":
          next = iso(new Date(current.getTime() - DAY * weekday));
          break;
        case "End":
          next = iso(new Date(current.getTime() + DAY * (6 - weekday)));
          break;
        case "PageUp":
          next = addMonths(active, event.shiftKey ? -12 : -1);
          break;
        case "PageDown":
          next = addMonths(active, event.shiftKey ? 12 : 1);
          break;
        case "Enter":
        case " ":
          if (allowed(active)) onChoose(active);
          break;
        case "Escape":
          onClose();
          break;
        case "Tab":
          onClose();
          return;
        default:
          return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (next !== undefined) {
        setKeyboardNavigation(true);
        move(next);
      }
    },
  }));
  const first = date(active.slice(0, 7) + "-01");
  const offset = (first.getUTCDay() - weekStart + 7) % 7;
  const cells = Array.from(
    { length: 42 },
    (_, index) => new Date(first.getTime() + DAY * (index - offset)),
  );
  const previous = addMonths(active, -1),
    next = addMonths(active, 1);
  const canPrevious = previous !== active && previous.slice(0, 7) >= lower.slice(0, 7);
  const canNext = next !== active && next.slice(0, 7) <= upper.slice(0, 7);
  return (
    <>
      <div className="date-calendar-heading">
        <button
          type="button"
          className="date-calendar-nav"
          aria-label="Previous month"
          disabled={!canPrevious}
          tabIndex={-1}
          onClick={() => move(previous)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m14 6-6 6 6 6" />
          </svg>
        </button>
        <h3 id={`${id}-month`} aria-live="polite">
          {monthFormat.format(first)}
        </h3>
        <button
          type="button"
          className="date-calendar-nav"
          aria-label="Next month"
          disabled={!canNext}
          tabIndex={-1}
          onClick={() => move(next)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m10 6 6 6-6 6" />
          </svg>
        </button>
      </div>
      <p className="visually-hidden" id={`${id}-help`}>
        Use arrow keys for days and weeks, Page Up and Page Down for months, or Shift with Page Up
        and Page Down for years. Enter selects a date; Escape closes the calendar.
      </p>
      <table
        id={id}
        role="grid"
        aria-labelledby={`${id}-month`}
        className="date-calendar-grid"
        data-keyboard-navigation={keyboardNavigation || undefined}
      >
        <thead>
          <tr>
            {Array.from({ length: 7 }, (_, index) => {
              const day = new Date(Date.UTC(2023, 0, 1 + ((weekStart + index) % 7)));
              return (
                <th key={index} scope="col" aria-label={fullWeekdayFormat.format(day)}>
                  {weekdayFormat.format(day)}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: 6 }, (_, row) => (
            <tr key={row}>
              {cells.slice(row * 7, row * 7 + 7).map((day, column) => {
                const valueISO = iso(day);
                return (
                  <td role="presentation" key={column}>
                    {valueISO && (
                      <button
                        type="button"
                        role="gridcell"
                        id={`${id}-day-${valueISO}`}
                        tabIndex={-1}
                        className="date-calendar-day"
                        aria-label={dayFormat.format(day)}
                        aria-selected={valueISO === value}
                        aria-current={valueISO === today ? "date" : undefined}
                        disabled={!allowed(valueISO)}
                        data-outside={day.getUTCMonth() !== first.getUTCMonth() || undefined}
                        data-active={valueISO === active || undefined}
                        onClick={() => onChoose(valueISO)}
                      >
                        {day.getUTCDate()}
                      </button>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="date-calendar-actions">
        <button
          type="button"
          className="date-calendar-action"
          tabIndex={-1}
          disabled={!value}
          onClick={() => onChoose("")}
        >
          Clear
        </button>
        <button
          type="button"
          className="date-calendar-action"
          tabIndex={-1}
          disabled={!allowed(today)}
          onClick={() => onChoose(today)}
        >
          Today
        </button>
      </div>
    </>
  );
});
