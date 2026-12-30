import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
} from "react";
import {
  api,
  ApiError,
  DEFAULT_WORKOUT_SORT,
  downloadApi,
  type DateRangePreference,
  type ExactMetric,
  type Preferences,
  type SummaryTotals,
  type Workout,
  type WorkoutColumn,
  type WorkoutDeletionAccepted,
  type WorkoutList,
  type WorkoutProvenance,
  type WorkoutProvenanceWarning,
  type WorkoutSort,
  type WorkoutSortDirection,
  type WorkoutSummary,
  type WorkoutType,
} from "../../common/api";
import { ContentBackground } from "../../common/components/ContentBackground";
import { DataTable, TableCaption, TableFooter } from "../../common/components/DataTable";
import * as Dialog from "../../common/components/Dialog";
import { FittedAggregateValue } from "../../common/components/FittedAggregateValue";
import { NoticeDismissButton } from "../../common/components/NoticeDismissButton";
import { PageNavigation } from "../../common/components/PageNavigation";
import { useTabActive } from "../../common/components/RetainedTab";
import {
  TableActionMenuContent,
  TableActionMenuRoot,
  TableActionMenuTrigger,
  type TableActionMenuSurface,
} from "../../common/components/TableActionMenuContent";
import { TableViewport } from "../../common/components/TableViewport";
import { TableRetryAction } from "../../common/components/TableRetryAction";
import { TextAction } from "../../common/components/TextAction";
import {
  AUTO_HIDE_TOOLTIP_MS,
  instantZone,
  offsetLabel,
  Tooltip,
  zoneAbbreviation,
  ZoneBadge,
  zoneOffsetAt,
} from "../../common/components/Tooltip";
import {
  captureContentScroll,
  restoreContentScroll,
  type ContentScrollPosition,
} from "../../common/contentScroll";
import { formatDateOnly, formatEnglishDate, type DateFormat } from "../../common/date";
import { dateTimeFormatter, numberFormatter } from "../../common/formatters";
import { LONG_PRESS_DELAY } from "../../common/interaction";
import { allowsHover, beginsHover, HOVER_INPUT_CHANGE } from "../../common/hoverInput";
import { tableEmptyMessage } from "../../common/tableMessages";
import { tableVisibleRowLimit } from "../../common/tableLayout";
import { CustomDateRangeDialog } from "../components/CustomDateRangeDialog";
import { DateRangePicker } from "../components/DateRangePicker";
import { useRecentDateRanges } from "../components/RecentDateRanges";
import { initialRange } from "../dateRanges";
import { WorkoutColumnFilter } from "./WorkoutColumnFilter";
import { scheduleSummaryReveal } from "./summaryReveal";
import {
  WORKOUT_COLUMN_LABELS as COLUMN_LABELS,
  columnFilterEnabled,
  workoutFilterParams,
  type ColumnFilters,
  type NumericFilter,
} from "./workoutFilters";
import {
  formatAggregateDuration,
  formatDuration,
  formatWorkoutMetric as metric,
  workoutDurationValues,
} from "./workoutMetrics";

const CANONICAL_COLUMNS = Object.keys(COLUMN_LABELS) as WorkoutColumn[];
const EXPLICIT_RANGE = /^(\d{4}-\d{2}-\d{2})\/(\d{4}-\d{2}-\d{2})$/;

function validDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.toISOString().slice(0, 10) === value;
}

function rangeParams(range: DateRangePreference, timezone: string) {
  const params = new URLSearchParams();
  const explicit = EXPLICIT_RANGE.exec(range);
  if (explicit) {
    params.set("startDate", explicit[1]);
    params.set("endDate", explicit[2]);
  } else {
    params.set("dateRangeEnum", range);
    params.set("tz", timezone);
  }
  return params;
}

function decimal(value: string, maximumFractionDigits = 2) {
  return numberFormatter(undefined, { maximumFractionDigits }).format(Number(value));
}

function durationTooltip(value: string, aggregate = false) {
  const totalSeconds = Math.round(Number(value));
  const days = aggregate ? Math.floor(totalSeconds / 86400) : 0;
  const hours = Math.floor((totalSeconds % (days ? 86400 : Number.POSITIVE_INFINITY)) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (days)
    return `${days}d ${hours}h ${String(minutes).padStart(2, "0")}m ${String(seconds).padStart(2, "0")}s`;
  if (hours)
    return `${hours}h ${String(minutes).padStart(2, "0")}m ${String(seconds).padStart(2, "0")}s`;
  if (minutes) return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
  return `${seconds}s`;
}

function DurationValue({
  value,
  focusable = true,
  aggregate = false,
  detail,
}: {
  value: string;
  focusable?: boolean;
  aggregate?: boolean;
  detail?: string;
}) {
  const display = aggregate ? formatAggregateDuration(value) : formatDuration(value);
  const exact = detail ?? durationTooltip(value, aggregate);
  const label = `Duration ${display}; ${detail ?? `rounded to nearest second ${exact}`}`;
  if (!focusable)
    return (
      <span className="duration-value" title={exact} aria-label={label}>
        {display}
      </span>
    );
  return (
    <Tooltip content={exact} className="duration-value" focusable={focusable} label={label}>
      {display}
    </Tooltip>
  );
}

function clockDuration(value: number) {
  const totalSeconds = Math.max(0, Math.round(value));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function Unavailable({ children = "Unavailable" }: { children?: ReactNode }) {
  return <span className="unavailable">{children}</span>;
}

function convertedElevation(metricValue: ExactMetric, units: Preferences["units"]) {
  let value = Number(metricValue.value);
  let unit = metricValue.unit;
  if (units === "imperial" && unit === "m") {
    value *= 3.280839895;
    unit = "ft";
  }
  return { value, unit };
}

function resolveZone(workoutZone: string | null, instant: Date) {
  if (workoutZone) {
    const zoneOffset = zoneOffsetAt(workoutZone, instant);
    if (zoneOffset != null) return workoutZone;
  }
  return null;
}

function rangeDate(value: string, order?: DateFormat) {
  return formatDateOnly(value, order);
}

function currentZone(timeZone: string) {
  const zone = instantZone(timeZone, new Date());
  return zone.label === "TZ unavailable"
    ? { ...zone, title: `${timeZone} (current offset unavailable)` }
    : zone;
}

interface LocalInstant {
  dateTime: string;
  weekday: string;
  zoneLabel: string;
  zoneTitle: string;
  unavailable: boolean;
}

function localInstant(
  value: string,
  workoutZone: string | null,
  offset: number | null,
  preferences: Preferences,
  knownDate?: string | null,
): LocalInstant {
  const instant = new Date(value);
  const options: Intl.DateTimeFormatOptions = {
    dateStyle: "medium",
    timeStyle: "short",
    hour12: preferences.clockFormat === "12h",
  };
  if (!Number.isNaN(instant.getTime())) {
    const timeZone = resolveZone(workoutZone, instant);
    if (timeZone) {
      const resolvedOffset = zoneOffsetAt(timeZone, instant)!;
      return {
        dateTime: formatEnglishDate(instant, { ...options, timeZone }, preferences.dateFormat),
        weekday: dateTimeFormatter("en-US", { weekday: "short", timeZone }).format(instant),
        zoneLabel: zoneAbbreviation(timeZone, instant),
        zoneTitle:
          offset == null || resolvedOffset === offset
            ? `${offsetLabel(resolvedOffset)} recorded`
            : `${timeZone} | ${offsetLabel(resolvedOffset)} at workout | ${offsetLabel(offset)} recorded`,
        unavailable: false,
      };
    }
    if (offset != null) {
      const shifted = new Date(instant.getTime() + offset * 60_000);
      return {
        dateTime: formatEnglishDate(
          shifted,
          { ...options, timeZone: "UTC" },
          preferences.dateFormat,
        ),
        weekday: dateTimeFormatter("en-US", { weekday: "short", timeZone: "UTC" }).format(shifted),
        zoneLabel: offsetLabel(offset, true),
        zoneTitle: `${offsetLabel(offset)} recorded | time zone unavailable`,
        unavailable: false,
      };
    }
  }
  if (knownDate && validDate(knownDate)) {
    const date = new Date(`${knownDate}T00:00:00Z`);
    return {
      dateTime: `${formatEnglishDate(date, { dateStyle: "medium", timeZone: "UTC" }, preferences.dateFormat)}, time unavailable`,
      weekday: dateTimeFormatter("en-US", { weekday: "short", timeZone: "UTC" }).format(date),
      zoneLabel: "TZ unavailable",
      zoneTitle: "Recorded offset/time zone unavailable",
      unavailable: true,
    };
  }
  return {
    dateTime: "Unavailable",
    weekday: "---",
    zoneLabel: "TZ unavailable",
    zoneTitle: "Recorded offset/time zone unavailable",
    unavailable: true,
  };
}

function workoutTimes(workout: Workout, preferences: Preferences) {
  return {
    start: localInstant(
      workout.startedAt,
      workout.timezone,
      workout.originalStartOffsetMinutes,
      preferences,
      workout.localStartDate,
    ),
    end: localInstant(
      workout.endedAt,
      workout.timezone,
      workout.originalEndOffsetMinutes,
      preferences,
    ),
  };
}

function compactWorkoutTime(
  value: string,
  workoutZone: string | null,
  offset: number | null,
  preferences: Preferences,
) {
  const instant = new Date(value);
  if (Number.isNaN(instant.getTime())) return "time unavailable";
  const resolvedZone = resolveZone(workoutZone, instant);
  const display =
    resolvedZone || offset == null ? instant : new Date(instant.getTime() + offset * 60_000);
  const parts = dateTimeFormatter("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: preferences.clockFormat === "12h",
    timeZone: resolvedZone ?? (offset == null ? preferences.timezone : "UTC"),
  }).formatToParts(display);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? "";
  return `${part("hour").replace(/^0/, "")}:${part("minute")}${preferences.clockFormat === "12h" ? part("dayPeriod").slice(0, 1).toLowerCase() : ""}`;
}

function workoutDurationDetail(workout: Workout, preferences: Preferences) {
  const start = compactWorkoutTime(
    workout.startedAt,
    workout.timezone,
    workout.originalStartOffsetMinutes,
    preferences,
  );
  const end = compactWorkoutTime(
    workout.endedAt,
    workout.timezone,
    workout.originalEndOffsetMinutes,
    preferences,
  );
  const { timespan, active } = workoutDurationValues(workout);
  return `${start} - ${end} | ${clockDuration(timespan)} timespan | ${clockDuration(active)} active`;
}

function metricTooltip(display: string, detail: string, label: string) {
  return (
    <Tooltip
      content={detail}
      className="workout-metric-value"
      label={`${label} ${display}; ${detail}`}
    >
      {display}
    </Tooltip>
  );
}

function alignedMetric(display: string) {
  return <span className="workout-metric-display">{display}</span>;
}

function paceDisplay(pace: ExactMetric, preferences: Preferences) {
  let seconds = Number(pace.value) * 60;
  if (preferences.units === "imperial" && pace.unit === "min/km") seconds *= 1.609344;
  const rounded = Math.round(seconds);
  return `${Math.floor(rounded / 60)}m ${String(rounded % 60).padStart(2, "0")}s`;
}

function workoutMetricValue(
  column: Exclude<WorkoutColumn, "date" | "type" | "duration" | "distance">,
  workout: Workout,
  preferences: Preferences,
) {
  if (column === "calories") {
    if (!workout.calories) return <Unavailable />;
    const display = decimal(workout.calories.value, 0);
    const active = workout.activeCalories
      ? `${decimal(workout.activeCalories.value, 0)} kcal active`
      : "active unavailable";
    return metricTooltip(
      display,
      `${decimal(workout.calories.value, 0)} kcal total | ${active}`,
      "Calories",
    );
  }
  if (column === "heart-rate") {
    if (!workout.heartRate) return <Unavailable />;
    const display = `${decimal(workout.heartRate.value, 0)} bpm`;
    const maximum = workout.maximumHeartRate
      ? `${decimal(workout.maximumHeartRate.value, 0)} bpm maximum`
      : "maximum unavailable";
    return metricTooltip(
      display,
      `${decimal(workout.heartRate.value, 0)} bpm average | ${maximum}`,
      "Heart rate",
    );
  }
  if (column === "pace") {
    if (!workout.pace) return <Unavailable />;
    const display = paceDisplay(workout.pace, preferences);
    const splits =
      preferences.units === "imperial" ? workout.splitPaces?.mile : workout.splitPaces?.kilometer;
    if (!splits) return alignedMetric(display);
    const splitUnit = preferences.units === "imperial" ? "mi" : "km";
    const splitPace = (value: string) => {
      const total = Math.round(Number(value));
      return `${Math.floor(total / 60)}'${String(total % 60).padStart(2, "0")}\"/${splitUnit}`;
    };
    return metricTooltip(
      display,
      `${splitPace(splits.fastestSeconds)} fastest | ${splitPace(splits.slowestSeconds)} slowest`,
      "Pace",
    );
  }
  if (!workout.elevationGain) return <Unavailable />;
  const gain = convertedElevation(workout.elevationGain, preferences.units);
  const display = `${numberFormatter(undefined, { maximumFractionDigits: 0 }).format(gain.value)} ${gain.unit}`;
  if (!workout.minimumElevation || !workout.maximumElevation) return alignedMetric(display);
  const minimum = convertedElevation(workout.minimumElevation, preferences.units);
  const maximum = convertedElevation(workout.maximumElevation, preferences.units);
  const detail = `${numberFormatter(undefined, { maximumFractionDigits: 0 }).format(minimum.value)} ${minimum.unit} lowest | ${numberFormatter(undefined, { maximumFractionDigits: 0 }).format(maximum.value)} ${maximum.unit} highest`;
  return metricTooltip(display, detail, "Elevation gain");
}

function DateTimeValue({
  value,
  focusableHelp = true,
  compactUnavailable = false,
}: {
  value: LocalInstant;
  focusableHelp?: boolean;
  compactUnavailable?: boolean;
}) {
  if (compactUnavailable && value.dateTime === "Unavailable")
    return <span className="data-table-na">n/a</span>;
  return (
    <span className={`workout-date${value.unavailable ? " unavailable" : ""}`}>
      <span className="weekday-badge" aria-hidden="true">
        <span className="date-badge-text">{value.weekday}</span>
      </span>
      <span className="local-date-time">{value.dateTime}</span>
      <ZoneBadge label={value.zoneLabel} title={value.zoneTitle} focusable={focusableHelp} />
    </span>
  );
}

function columnValue(column: WorkoutColumn, workout: Workout, preferences: Preferences) {
  if (column === "date") {
    return (
      <DateTimeValue
        value={localInstant(
          workout.startedAt,
          workout.timezone,
          workout.originalStartOffsetMinutes,
          preferences,
          workout.localStartDate,
        )}
      />
    );
  }
  if (column === "type") return workout.type.displayName;
  if (column === "duration")
    return (
      <DurationValue
        value={String(workoutDurationValues(workout).active)}
        detail={workoutDurationDetail(workout, preferences)}
      />
    );
  if (column === "distance") {
    if (!workout.distance) return <Unavailable />;
    const display = metric(workout.distance, "distance", preferences.units)!;
    if (workout.distance.unit !== "km") return alignedMetric(display);
    const other =
      preferences.units === "imperial"
        ? `${decimal(workout.distance.value)} km`
        : `${decimal(String(Number(workout.distance.value) * 0.621371192))} mi`;
    return metricTooltip(display, other, "Distance");
  }
  return workoutMetricValue(column, workout, preferences);
}

function workoutColumnExtent(column: WorkoutColumn, data: WorkoutList, preferences: Preferences) {
  const extent = data.columnExtents;
  if (!extent) return undefined;
  if (column === "duration") return extent.duration ? formatDuration(extent.duration) : undefined;
  if (column === "distance")
    return extent.distance
      ? (metric(extent.distance, "distance", preferences.units) ?? undefined)
      : undefined;
  if (column === "pace") return extent.pace ? paceDisplay(extent.pace, preferences) : undefined;
  if (column === "calories") return extent.calories ? decimal(extent.calories.value, 0) : undefined;
  if (column === "heart-rate")
    return extent.heartRate ? `${decimal(extent.heartRate.value, 0)} bpm` : undefined;
  if (column === "elevation-gain" && extent.elevationGain) {
    const converted = convertedElevation(extent.elevationGain, preferences.units);
    return `${numberFormatter(undefined, { maximumFractionDigits: 0 }).format(converted.value)} ${converted.unit}`;
  }
  return undefined;
}

function workoutHasColumnValue(column: WorkoutColumn, workout: Workout) {
  if (column === "duration") return true;
  if (column === "distance") return workout.distance != null;
  if (column === "pace") return workout.pace != null;
  if (column === "calories") return workout.calories != null;
  if (column === "heart-rate") return workout.heartRate != null;
  if (column === "elevation-gain") return workout.elevationGain != null;
  return false;
}

function isWorkoutMetricColumn(column: WorkoutColumn) {
  return column !== "date" && column !== "type";
}

function QueryError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className="query-error" role="alert">
      <span className="content-state-message">{message}</span>
      <button className="secondary" onClick={retry}>
        Retry
      </button>
    </div>
  );
}

function WorkoutActions({
  workout,
  surface = "table",
  enabled = true,
  onShowOnMap,
  onViewProvenance,
  onExportGeoJSON,
  onExportPoints,
  onDelete,
}: {
  workout: Workout;
  surface?: TableActionMenuSurface;
  enabled?: boolean;
  onShowOnMap?: (workoutId: string) => void;
  onViewProvenance: (workout: Workout, returnFocus: HTMLButtonElement | null) => void;
  onExportGeoJSON: (workout: Workout) => void;
  onExportPoints: (workout: Workout) => void;
  onDelete: (workout: Workout, returnFocus: HTMLButtonElement | null) => void;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!enabled) setOpen(false);
  }, [enabled]);
  return (
    <TableActionMenuRoot open={open && enabled} onOpenChange={setOpen}>
      <TableActionMenuTrigger
        ref={triggerRef}
        className="data-table-action-trigger"
        disabled={!enabled}
        aria-label={`Actions for ${workout.type.displayName} on ${workout.localStartDate ?? "unknown date"}`}
      >
        <span aria-hidden="true">...</span>
      </TableActionMenuTrigger>
      <DropdownMenu.Portal>
        <TableActionMenuContent surface={surface}>
          {workout.routePointCount >= 2 && onShowOnMap && (
            <DropdownMenu.Item onSelect={() => onShowOnMap(workout.id)}>
              View on map
            </DropdownMenu.Item>
          )}
          <DropdownMenu.Item onSelect={() => onViewProvenance(workout, triggerRef.current)}>
            View provenance
          </DropdownMenu.Item>
          {(workout.routePointCount >= 2 || workout.routeAvailable) && <DropdownMenu.Separator />}
          {workout.routePointCount >= 2 && (
            <DropdownMenu.Item onSelect={() => onExportGeoJSON(workout)}>
              Export GeoJSON
            </DropdownMenu.Item>
          )}
          {workout.routeAvailable && (
            <DropdownMenu.Item onSelect={() => onExportPoints(workout)}>
              Export points
            </DropdownMenu.Item>
          )}
          <DropdownMenu.Separator />
          <DropdownMenu.Item
            className="danger-item"
            onSelect={() => onDelete(workout, triggerRef.current)}
          >
            Delete workout
          </DropdownMenu.Item>
        </TableActionMenuContent>
      </DropdownMenu.Portal>
    </TableActionMenuRoot>
  );
}

function provenanceKindLabel(kind: WorkoutProvenance["items"][number]["kind"]) {
  return {
    created: "Imported",
    updated: "Updated",
    "matched-unchanged": "Matched unchanged",
    adopted: "Adopted",
    "skipped-live-owner": "Skipped: owned by another source",
  }[kind];
}

function provenanceTime(value: string, preferences: Preferences) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Time unavailable";
  return formatEnglishDate(
    date,
    {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: preferences.timezone,
      hour12: preferences.clockFormat === "12h",
    },
    preferences.dateFormat,
  );
}

function warningLabel(warning: WorkoutProvenanceWarning) {
  const code = warning.code.replaceAll("-", " ");
  const field = warning.field.replaceAll("-", " ");
  return warning.routePoint == null
    ? `${code}: ${field}`
    : `${code}: ${field}, point ${warning.routePoint + 1}`;
}

function subtractExact(left: string, right: string) {
  const [leftWhole, leftFraction = ""] = left.split(".");
  const [rightWhole, rightFraction = ""] = right.split(".");
  const scale = Math.max(leftFraction.length, rightFraction.length);
  const scaled = (whole: string, fraction: string) => BigInt(whole + fraction.padEnd(scale, "0"));
  const value = scaled(leftWhole, leftFraction) - scaled(rightWhole, rightFraction);
  if (value <= 0n) return "0";
  const digits = value.toString().padStart(scale + 1, "0");
  if (scale === 0) return digits;
  const fraction = digits.slice(-scale).replace(/0+$/, "");
  return fraction ? `${digits.slice(0, -scale)}.${fraction}` : digits.slice(0, -scale);
}

function subtractWorkoutTotals(totals: SummaryTotals, workout: Workout): SummaryTotals {
  const subtractMetric = (total: ExactMetric | null, item: ExactMetric | null) =>
    total && item && total.unit === item.unit
      ? { ...total, value: subtractExact(total.value, item.value) }
      : total;
  const count = Math.max(0, totals.count - 1);
  const distanceCount = Math.max(
    0,
    totals.distanceCount - (workout.distance?.unit === "km" ? 1 : 0),
  );
  const energyCount = Math.max(
    0,
    (totals.energyCount ?? totals.count) - (workout.calories?.unit === "kcal" ? 1 : 0),
  );
  return {
    count,
    duration: subtractExact(totals.duration, workout.duration),
    distance:
      distanceCount > 0 || count === 0 ? subtractMetric(totals.distance, workout.distance) : null,
    distanceCount,
    energy: energyCount > 0 || count === 0 ? subtractMetric(totals.energy, workout.calories) : null,
    energyCount,
    routeCount: Math.max(0, totals.routeCount - (workout.routeAvailable ? 1 : 0)),
    routedDistance: workout.routeAvailable
      ? subtractMetric(totals.routedDistance, workout.distance)
      : totals.routedDistance,
  };
}

function hideWorkoutFromSummary(summary: WorkoutSummary, workout: Workout): WorkoutSummary {
  return {
    ...summary,
    totals: subtractWorkoutTotals(summary.totals, workout),
    byType: summary.byType.flatMap((entry) => {
      if (entry.type.id !== workout.type.id) return [entry];
      const totals = subtractWorkoutTotals(entry.totals, workout);
      return totals.count === 0 ? [] : [{ ...entry, totals }];
    }),
  };
}

function emptyWorkoutSummary(summary: WorkoutSummary): WorkoutSummary {
  const zeroMetric = (metric: ExactMetric | null) => (metric ? { ...metric, value: "0" } : null);
  return {
    ...summary,
    totals: {
      count: 0,
      duration: "0",
      distance: zeroMetric(summary.totals.distance),
      distanceCount: 0,
      energy: zeroMetric(summary.totals.energy),
      energyCount: 0,
      routeCount: 0,
      routedDistance: zeroMetric(summary.totals.routedDistance),
    },
    byType: [],
  };
}

interface AggregateBreakdown {
  id: string;
  label: string;
  value: ReactNode;
}

function average(value: string, count: number) {
  return count > 0 ? String(Number(value) / count) : "0";
}

function averageMetric(value: ExactMetric | null, count: number) {
  return value && count > 0 ? { ...value, value: average(value.value, count) } : null;
}

function descending<T>(items: T[], value: (item: T) => number, label: (item: T) => string) {
  return [...items].sort(
    (left, right) => value(right) - value(left) || label(left).localeCompare(label(right)),
  );
}

function workoutBreakdown(summary: WorkoutSummary): AggregateBreakdown[] {
  const entries = descending(
    summary.byType,
    (entry) => entry.totals.count,
    (entry) => entry.type.displayName,
  );
  if (summary.totals.count === 0) return [];
  const shares = entries.map((entry, index) => {
    const exact = (entry.totals.count * 100) / summary.totals.count;
    return { index, percentage: Math.floor(exact), remainder: exact - Math.floor(exact) };
  });
  let remaining = 100 - shares.reduce((sum, share) => sum + share.percentage, 0);
  for (const share of [...shares].sort(
    (left, right) => right.remainder - left.remainder || left.index - right.index,
  )) {
    if (remaining <= 0) break;
    share.percentage += 1;
    remaining -= 1;
  }
  return entries.map((entry, index) => ({
    id: entry.type.id,
    label: entry.type.displayName,
    value: `${decimal(String(entry.totals.count), 0)} (${shares[index].percentage}%)`,
  }));
}

const AggregatePreview = createContext<{
  owner?: string;
  change: (label: string, expanded: boolean) => void;
}>({ change: () => undefined });

function AggregateGrid({
  children,
  busy,
  ready,
  revision,
  scope,
}: {
  children: ReactNode;
  busy: boolean;
  ready: boolean;
  revision: number;
  scope: string;
}) {
  const tabActive = useTabActive();
  const gridRef = useRef<HTMLDivElement>(null);
  const [owner, setOwner] = useState<string>();
  useEffect(() => {
    setOwner(undefined);
  }, [tabActive, scope]);
  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid || !tabActive || !ready) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    grid.classList.remove("is-revealing");
    grid.classList.add("is-reveal-pending");
    const cancel = scheduleSummaryReveal(() => {
      grid.classList.add("is-revealing");
      grid.classList.remove("is-reveal-pending");
    });
    return () => {
      cancel();
      grid.classList.remove("is-reveal-pending", "is-revealing");
    };
  }, [tabActive, ready, revision, scope]);
  const change = (label: string, expanded: boolean) =>
    setOwner((current) => (expanded ? label : current === label ? undefined : current));
  return (
    <div ref={gridRef} className={`aggregate-grid${busy ? " is-refetching" : ""}`} aria-busy={busy}>
      <AggregatePreview.Provider value={{ owner, change }}>{children}</AggregatePreview.Provider>
    </div>
  );
}

function AggregateCard({
  label,
  value,
  routeCount,
  breakdown,
  averages,
  onToggleMode,
}: {
  label: string;
  value: ReactNode;
  routeCount?: number;
  breakdown: AggregateBreakdown[];
  averages: boolean;
  onToggleMode: () => void;
}) {
  const preview = useContext(AggregatePreview);
  const expanded = preview.owner === label;
  const onPreviewChange = (open: boolean) => preview.change(label, open);
  const cardRef = useRef<HTMLElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const tabActive = useTabActive();
  const toggleMode = useRef(onToggleMode);
  toggleMode.current = onToggleMode;
  const touchPress = useRef<
    | {
        pointerId: number;
        x: number;
        y: number;
        expanded: boolean;
        consumed: boolean;
      }
    | undefined
  >(undefined);
  const pressTimer = useRef<number | undefined>(undefined);
  const [touchPreview, setTouchPreview] = useState(false);
  const previewChange = useRef(onPreviewChange);
  const focusSuppressed = useRef(false);
  previewChange.current = onPreviewChange;
  const interaction = useRef({
    pointerPreview: false,
    original: false,
    extended: false,
    shift: false,
    point: undefined as { x: number; y: number } | undefined,
  });
  const [shiftHeld, setShiftHeld] = useState(false);
  const [hint, setHint] = useState<{ x: number; y: number }>();
  const panelId = useId();
  const hintPosition = useRef({ x: 0, y: 0 });
  const showHintTimer = useRef<number | undefined>(undefined);
  const hideHintTimer = useRef<number | undefined>(undefined);
  const visible = expanded;
  function cancelPress() {
    window.clearTimeout(pressTimer.current);
    pressTimer.current = undefined;
  }
  function cancelTouch() {
    cancelPress();
    if (touchPress.current) touchPress.current.consumed = true;
  }
  function clearHint() {
    window.clearTimeout(showHintTimer.current);
    window.clearTimeout(hideHintTimer.current);
    setHint(undefined);
  }
  useEffect(() => {
    const changed = () => {
      if (!allowsHover()) clearHint();
    };
    document.addEventListener(HOVER_INPUT_CHANGE, changed);
    return () => document.removeEventListener(HOVER_INPUT_CHANGE, changed);
  }, []);
  function startPreview(event: PointerEvent<HTMLButtonElement>) {
    if (!allowsHover(event) || event.pointerType !== "mouse") return;
    setTouchPreview(false);
    focusSuppressed.current = false;
    interaction.current.pointerPreview = true;
    interaction.current.original = true;
    interaction.current.shift = event.shiftKey;
    interaction.current.point = { x: event.clientX, y: event.clientY };
    setShiftHeld(event.shiftKey);
    previewChange.current(true);
    clearHint();
    hintPosition.current = { x: event.clientX ?? 0, y: event.clientY ?? 0 };
    showHintTimer.current = window.setTimeout(() => {
      setHint(hintPosition.current);
      hideHintTimer.current = window.setTimeout(() => setHint(undefined), AUTO_HIDE_TOOLTIP_MS);
    }, 750);
  }
  function closePreview() {
    cancelTouch();
    interaction.current.pointerPreview = false;
    interaction.current.shift = false;
    interaction.current.extended = false;
    setShiftHeld(false);
    clearHint();
    previewChange.current(false);
  }
  function insideOriginal() {
    const point = interaction.current.point;
    const bounds = buttonRef.current?.getBoundingClientRect();
    return point && bounds && bounds.width > 0 && bounds.height > 0
      ? point.x >= bounds.left &&
          point.x < bounds.right &&
          point.y >= bounds.top &&
          point.y < bounds.bottom
      : interaction.current.original;
  }
  function insideExpanded(x: number, y: number) {
    return [buttonRef.current, panelRef.current].some((element) => {
      const bounds = element?.getBoundingClientRect();
      return (
        bounds &&
        bounds.width > 0 &&
        bounds.height > 0 &&
        x >= bounds.left &&
        x < bounds.right &&
        y >= bounds.top &&
        y < bounds.bottom
      );
    });
  }
  function loseWindowFocus() {
    // Window restoration can refocus the old button without a new user intent.
    focusSuppressed.current = true;
    closePreview();
  }
  useLayoutEffect(() => {
    const panel = panelRef.current,
      card = cardRef.current;
    if (!visible || !panel || !card) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const viewport = window.visualViewport;
      const bottom = (viewport?.offsetTop || 0) + (viewport?.height || window.innerHeight) - 16;
      const top = Math.max(panel.getBoundingClientRect().top, card.getBoundingClientRect().bottom);
      panel.style.maxHeight = Math.max(0, bottom - top) + "px";
    };
    const schedule = (event?: Event) => {
      if (event?.target === panel) return;
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    const observer =
      typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(() => schedule());
    observer?.observe(card);
    window.addEventListener("scroll", schedule, true);
    window.visualViewport?.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("scroll", schedule);
    panel.addEventListener("transitionend", schedule);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("scroll", schedule, true);
      window.visualViewport?.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("scroll", schedule);
      panel.removeEventListener("transitionend", schedule);
      panel.style.removeProperty("max-height");
    };
  }, [visible, breakdown]);
  useEffect(() => {
    if (!visible) {
      setTouchPreview(false);
      clearHint();
      setShiftHeld(false);
      interaction.current.shift = false;
      interaction.current.extended = false;
      interaction.current.pointerPreview = false;
      return;
    }
    const keyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closePreview();
      if (event.key !== "Shift") return;
      interaction.current.shift = true;
      setShiftHeld(true);
      clearHint();
    };
    const keyUp = (event: KeyboardEvent) => {
      if (event.key !== "Shift") return;
      interaction.current.shift = event.shiftKey;
      setShiftHeld(event.shiftKey);
      if (!event.shiftKey) {
        const extended = interaction.current.extended;
        interaction.current.extended = false;
        if (extended && !insideOriginal()) closePreview();
      }
    };
    const visibility = () => {
      if (document.visibilityState === "hidden") loseWindowFocus();
    };
    const focus = (event: FocusEvent) => {
      if (event.target instanceof Node && !cardRef.current?.contains(event.target)) closePreview();
    };
    const outside = (event: globalThis.PointerEvent) => {
      if (event.target instanceof Node && !cardRef.current?.contains(event.target)) closePreview();
    };
    const pointerMoved = (event: globalThis.PointerEvent | MouseEvent) => {
      if (!allowsHover(event)) return;
      if (!interaction.current.pointerPreview && !interaction.current.extended) return;
      const bounds = buttonRef.current?.getBoundingClientRect();
      const original =
        bounds && bounds.width > 0 && bounds.height > 0
          ? event.clientX >= bounds.left &&
            event.clientX < bounds.right &&
            event.clientY >= bounds.top &&
            event.clientY < bounds.bottom
          : event.target instanceof Node && buttonRef.current?.contains(event.target);
      const extended =
        event.shiftKey &&
        (insideExpanded(event.clientX, event.clientY) ||
          (!(bounds?.width && bounds.height) &&
            event.target instanceof Node &&
            panelRef.current?.contains(event.target)));
      interaction.current.point = { x: event.clientX, y: event.clientY };
      interaction.current.original = Boolean(original);
      interaction.current.shift = event.shiftKey;
      interaction.current.extended = Boolean(extended && !original);
      setShiftHeld(event.shiftKey);
      // Restoring an OS window can lose leave/keyup events; reconcile the actual pointer position.
      if (!original && !extended) closePreview();
    };
    window.addEventListener("keydown", keyDown);
    window.addEventListener("keyup", keyUp);
    window.addEventListener("blur", loseWindowFocus);
    window.addEventListener("focus", loseWindowFocus);
    window.addEventListener("resize", closePreview);
    document.addEventListener("visibilitychange", visibility);
    document.addEventListener("focusin", focus);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("pointermove", pointerMoved, true);
    document.addEventListener("mousemove", pointerMoved, true);
    return () => {
      window.removeEventListener("keydown", keyDown);
      window.removeEventListener("keyup", keyUp);
      window.removeEventListener("blur", loseWindowFocus);
      window.removeEventListener("focus", loseWindowFocus);
      window.removeEventListener("resize", closePreview);
      document.removeEventListener("visibilitychange", visibility);
      document.removeEventListener("focusin", focus);
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("pointermove", pointerMoved, true);
      document.removeEventListener("mousemove", pointerMoved, true);
      clearHint();
    };
  }, [visible]);
  useEffect(() => {
    if (!tabActive) cancelTouch();
    const pointerDown = (event: globalThis.PointerEvent) => {
      if (touchPress.current && event.pointerId !== touchPress.current.pointerId) cancelTouch();
    };
    const hidden = () => {
      if (document.visibilityState === "hidden") cancelTouch();
    };
    window.addEventListener("pointerup", cancelPress, true);
    window.addEventListener("pointercancel", cancelTouch, true);
    window.addEventListener("blur", cancelTouch);
    window.addEventListener("resize", cancelTouch);
    window.addEventListener("scroll", cancelTouch, true);
    document.addEventListener("pointerdown", pointerDown, true);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      cancelTouch();
      window.removeEventListener("pointerup", cancelPress, true);
      window.removeEventListener("pointercancel", cancelTouch, true);
      window.removeEventListener("blur", cancelTouch);
      window.removeEventListener("resize", cancelTouch);
      window.removeEventListener("scroll", cancelTouch, true);
      document.removeEventListener("pointerdown", pointerDown, true);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [tabActive]);
  useEffect(() => {
    const keyboardIntent = (event: KeyboardEvent) => {
      if (event.key === "Tab" && !event.altKey && !event.ctrlKey && !event.metaKey)
        focusSuppressed.current = false;
    };
    document.addEventListener("keydown", keyboardIntent, true);
    return () => {
      document.removeEventListener("keydown", keyboardIntent, true);
      window.clearTimeout(showHintTimer.current);
      window.clearTimeout(hideHintTimer.current);
    };
  }, []);
  return (
    <article
      ref={cardRef}
      className={`aggregate-card${routeCount !== undefined ? " aggregate-card-with-routes" : ""}${visible ? " is-visible" : ""}${visible && touchPreview ? " is-touch-expanded" : ""}${visible && shiftHeld ? " is-shift-held" : ""}`}
      onPointerLeave={(event) => {
        if (!allowsHover(event) || event.pointerType !== "mouse") return;
        if (
          event.relatedTarget instanceof Node &&
          event.currentTarget.contains(event.relatedTarget)
        )
          return;
        if (
          (event.shiftKey || interaction.current.shift) &&
          insideExpanded(event.clientX, event.clientY)
        )
          return;
        interaction.current.original = false;
        interaction.current.point = { x: event.clientX, y: event.clientY };
        closePreview();
      }}
      onClick={(event) => {
        const original = event.target instanceof Node && buttonRef.current?.contains(event.target);
        const press = touchPress.current;
        touchPress.current = undefined;
        // Safari may retarget a gap tap's compatibility click into a neighboring button.
        if (!press && event.detail !== 0 && !allowsHover(event)) return;
        if (original && press && event.detail !== 0) {
          if (!press.consumed) {
            setTouchPreview(true);
            previewChange.current(!press.expanded);
          }
          return;
        }
        if (!original && !(visible && (event.shiftKey || interaction.current.shift))) return;
        clearHint();
        onToggleMode();
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={visible}
        aria-controls={panelId}
        onPointerEnter={startPreview}
        onPointerDown={(event) => {
          if (event.isPrimary === false) {
            cancelTouch();
            return;
          }
          cancelPress();
          touchPress.current = undefined;
          if (event.pointerType !== "touch" && event.pointerType !== "pen") return;
          if (event.button !== 0 || !tabActive) return;
          focusSuppressed.current = true;
          interaction.current.pointerPreview = false;
          interaction.current.extended = false;
          clearHint();
          const press = {
            pointerId: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            expanded: visible,
            consumed: false,
          };
          touchPress.current = press;
          pressTimer.current = window.setTimeout(() => {
            pressTimer.current = undefined;
            press.consumed = true;
            setTouchPreview(true);
            previewChange.current(true);
            toggleMode.current();
          }, LONG_PRESS_DELAY);
        }}
        onPointerMove={(event) => {
          const press = touchPress.current;
          if (
            press &&
            event.pointerId === press.pointerId &&
            Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10
          )
            cancelTouch();
          if (event.pointerType === "mouse") {
            if (!allowsHover(event)) return;
            if (!interaction.current.pointerPreview && beginsHover(event)) startPreview(event);
            interaction.current.original = true;
            interaction.current.point = { x: event.clientX, y: event.clientY };
          }
          hintPosition.current = { x: event.clientX ?? 0, y: event.clientY ?? 0 };
          if (hint) setHint(hintPosition.current);
        }}
        onPointerLeave={(event) => {
          if (
            (event.pointerType === "touch" || event.pointerType === "pen") &&
            pressTimer.current !== undefined
          )
            cancelTouch();
          if (event.pointerType === "mouse" && allowsHover(event)) {
            interaction.current.original = false;
            interaction.current.point = { x: event.clientX, y: event.clientY };
            if (event.shiftKey || interaction.current.shift) interaction.current.extended = true;
            else closePreview();
            clearHint();
          }
        }}
        onFocus={(event) => {
          if (!focusSuppressed.current && event.currentTarget.matches(":focus-visible")) {
            setTouchPreview(false);
            previewChange.current(true);
          }
        }}
        onBlur={() => {
          if (!touchPreview) closePreview();
        }}
        onContextMenu={(event) => {
          if (touchPress.current) event.preventDefault();
        }}
        aria-pressed={averages}
        onKeyDown={(event) => {
          if (["Escape", "Enter", " ", "Tab"].includes(event.key)) cancelTouch();
          if (event.key === "Escape") {
            closePreview();
            return;
          }
          if (event.altKey || event.ctrlKey || event.metaKey) return;
          const panel = event.currentTarget.parentElement?.querySelector<HTMLElement>(
            ".aggregate-breakdown-list",
          );
          if (!visible || !panel || panel.scrollHeight <= panel.clientHeight) return;
          if (!/^(auto|scroll)$/.test(getComputedStyle(panel).overflowY)) return;
          const rowHeight =
            panel.firstElementChild?.getBoundingClientRect().height || panel.clientHeight;
          const next = new Map([
            ["ArrowDown", panel.scrollTop + rowHeight],
            ["ArrowUp", panel.scrollTop - rowHeight],
            ["PageDown", panel.scrollTop + panel.clientHeight],
            ["PageUp", panel.scrollTop - panel.clientHeight],
            ["Home", 0],
            ["End", panel.scrollHeight],
          ]).get(event.key);
          if (next !== undefined) {
            event.preventDefault();
            panel.scrollTop = next;
          }
        }}
      >
        <span>{label}</span>
        <FittedAggregateValue>{value}</FittedAggregateValue>
        {routeCount !== undefined && (
          <FittedAggregateValue
            className="aggregate-routed-count"
            aria-describedby={`${panelId}-routes`}
          >
            {decimal(String(routeCount), 0)}
          </FittedAggregateValue>
        )}
        <small>By workout type</small>
        {routeCount !== undefined && (
          <small className="aggregate-routed-label" id={`${panelId}-routes`}>
            With routes
          </small>
        )}
      </button>
      {visible && hint && (
        <span className="aggregate-mode-hint" role="tooltip" style={{ left: hint.x, top: hint.y }}>
          {`Click to view ${averages ? "totals" : "averages"}; press and hold shift`}
          <br />
          {`key to hover over ${averages ? "totals" : "averages"} by workout type`}
        </span>
      )}
      <div
        ref={panelRef}
        id={panelId}
        className="aggregate-breakdown"
        aria-hidden={!visible}
        inert={!visible}
        tabIndex={-1}
        onPointerMove={(event) => {
          if (!allowsHover(event) || event.pointerType !== "mouse") return;
          interaction.current.original = false;
          interaction.current.point = { x: event.clientX, y: event.clientY };
          if (event.shiftKey || interaction.current.shift) interaction.current.extended = true;
          clearHint();
          if (visible && !(event.shiftKey || interaction.current.shift)) closePreview();
        }}
        onMouseDown={(event) => {
          if (!visible || !(event.shiftKey || interaction.current.shift)) return;
          interaction.current.extended = true;
          interaction.current.original = false;
          interaction.current.point = { x: event.clientX, y: event.clientY };
          event.preventDefault();
          buttonRef.current?.focus({ preventScroll: true });
        }}
      >
        <div className="aggregate-breakdown-list">
          {breakdown.length ? (
            breakdown.map((entry) => (
              <span key={entry.id}>
                <b>{entry.label}</b>
                <em>{entry.value}</em>
              </span>
            ))
          ) : (
            <span>No workout types</span>
          )}
        </div>
      </div>
    </article>
  );
}

function WorkoutTable({
  data,
  loading = false,
  failure,
  busy,
  filters,
  onFilter,
  types,
  unfilteredTotal,
  preferences,
  sort,
  onSort,
  onShowOnMap,
  onViewProvenance,
  onExportGeoJSON,
  onExportPoints,
  onDelete,
}: {
  data?: WorkoutList;
  loading?: boolean;
  failure?: { retry: () => unknown; pending: boolean; key: unknown };
  busy: boolean;
  filters: ColumnFilters;
  onFilter: (column: WorkoutColumn, filter: string[] | NumericFilter | undefined) => void;
  types: WorkoutType[];
  unfilteredTotal: number;
  preferences: Preferences;
  sort: { field: WorkoutColumn; direction: WorkoutSortDirection };
  onSort: (field: WorkoutColumn) => void;
  onShowOnMap?: (workoutId: string) => void;
  onViewProvenance: (workout: Workout, returnFocus: HTMLButtonElement | null) => void;
  onExportGeoJSON: (workout: Workout) => void;
  onExportPoints: (workout: Workout) => void;
  onDelete: (workout: Workout, returnFocus: HTMLButtonElement | null) => void;
}) {
  const tabActive = useTabActive();
  const [openFilter, setOpenFilter] = useState<string>();
  const tableScroll = useRef<HTMLDivElement>(null);
  const rowPool = useRef<Workout[]>([]);
  useEffect(() => {
    if (!tabActive) setOpenFilter(undefined);
  }, [tabActive]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const selectedColumns = new Set<unknown>(
    Array.isArray(preferences.workoutColumns) ? preferences.workoutColumns : [],
  );
  const workouts = data?.items ?? [];
  if (data && workouts.length === 0) rowPool.current = [];
  else if (workouts.length > 0)
    rowPool.current = workouts.concat(rowPool.current.slice(workouts.length));
  const rows = workouts.length > 0 ? rowPool.current : [];
  const filteredColumns = CANONICAL_COLUMNS.filter((column) => selectedColumns.has(column));
  const columns = filteredColumns.length
    ? filteredColumns
    : (["date", "type", "duration"] satisfies WorkoutColumn[]);
  const columnWeights = columns.map((column) =>
    column === "date" ? 2 : column === "type" ? 1.4 : 1,
  );
  const totalWeight = columnWeights.reduce((total, weight) => total + weight, 0);
  let assignedWidth = 0;
  const columnWidths = columnWeights.map((weight, index) => {
    const width =
      index === columnWeights.length - 1
        ? 100 - assignedWidth
        : Number(((weight / totalWeight) * 100).toFixed(4));
    assignedWidth += width;
    return width.toFixed(4);
  });
  const columnExtents = new Map(
    columns.map((column) => [
      column,
      data ? workoutColumnExtent(column, data, preferences) : undefined,
    ]),
  );
  const header = (column: WorkoutColumn, placement: string) => {
    const owner = `${placement}-${column}`;
    return (
      <WorkoutColumnFilter
        column={column}
        mobile={placement === "mobile"}
        filters={filters}
        extents={data?.columnExtents}
        types={types}
        preferences={preferences}
        direction={sort.field === column ? sort.direction : undefined}
        open={openFilter === owner}
        canRestoreFocus={openFilter === undefined || openFilter === owner}
        onOpenChange={(open) =>
          setOpenFilter((current) => (open ? owner : current === owner ? undefined : current))
        }
        onSort={() => onSort(column)}
        onApply={(filter) => onFilter(column, filter)}
      />
    );
  };
  return (
    <>
      <div className="mobile-workout-filters" aria-label="Workout columns">
        {columns.map((column) => (
          <div key={column} data-sorted={sort.field === column || undefined}>
            {header(column, "mobile")}
          </div>
        ))}
      </div>
      <div className="workout-log-viewport">
        <TableViewport
          fitPageRows
          pageFitFallback={{
            // Empty feedback still needs a body slot; pending requests keep the accepted total.
            minimumRows: Math.min(5, Math.max(1, data?.pagination.totalItems ?? 5)),
            rowSlots: Math.max(
              1,
              Math.min(preferences.pageSize, data?.pagination.totalItems ?? preferences.pageSize),
            ),
          }}
          stickyHeader
          scrollLabel="Workout log rows"
          className={`data-table-scroll${loading ? " is-loading" : ""}`}
          rowSlots={tableVisibleRowLimit(preferences.pageSize)}
          scrollRef={tableScroll}
          rowClassName="data-table-row-measure"
          rowSample={<span className="data-table-row-sample">Sample workout</span>}
          message={
            failure
              ? "Workouts are unavailable."
              : !loading && data && workouts.length === 0
                ? unfilteredTotal > 0 &&
                  CANONICAL_COLUMNS.some((column) => columnFilterEnabled(filters, column))
                  ? tableEmptyMessage("workouts", { filtered: true })
                  : "No workouts in this date range."
                : undefined
          }
          messageAction={
            failure && !failure.pending ? (
              <TableRetryAction
                onRetry={failure.retry}
                retryKey={failure.key}
                focusRef={tableScroll}
              />
            ) : undefined
          }
          busy={busy}
        >
          <DataTable
            pinnedColumns={{
              left: columns.flatMap((column, index) =>
                column === "date" || column === "type" ? [index] : [],
              ),
              right: [columns.length],
            }}
            fitContentColumns
          >
            <colgroup>
              {columns.map((column, index) => (
                <col key={column} style={{ width: `${columnWidths[index]}%` }} />
              ))}
              <col className="data-table-actions-col" />
            </colgroup>
            <thead>
              <tr>
                {columns.map((column) => {
                  const selected = sort.field === column;
                  return (
                    <th
                      key={column}
                      aria-sort={
                        selected ? (sort.direction === "asc" ? "ascending" : "descending") : "none"
                      }
                      scope="col"
                    >
                      {header(column, "table")}
                    </th>
                  );
                })}
                <th className="data-table-actions-heading" scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody inert={busy}>
              {/* Reuse page cells, but reset action menus when the workout identity changes. */}
              {loading ? (
                <tr className="table-loading-row">
                  <td className="content-state-message" colSpan={columns.length + 1} role="status">
                    Loading workouts...
                  </td>
                </tr>
              ) : (
                rows.map((workout, index) => (
                  <tr
                    key={index}
                    hidden={index >= workouts.length}
                    inert={index >= workouts.length}
                  >
                    {columns.map((column) => {
                      const hasValue = workoutHasColumnValue(column, workout);
                      const value =
                        isWorkoutMetricColumn(column) && !hasValue ? (
                          <span className="data-table-na">n/a</span>
                        ) : (
                          columnValue(column, workout, preferences)
                        );
                      const extent = columnExtents.get(column);
                      return (
                        <td key={column}>
                          <div className={`workout-cell workout-cell--${column}`}>
                            {isWorkoutMetricColumn(column) ? (
                              <span
                                className="table-value-lane"
                                data-width-sample={extent ?? "n/a"}
                              >
                                <span className="workout-value-content">{value}</span>
                              </span>
                            ) : (
                              value
                            )}
                          </div>
                        </td>
                      );
                    })}
                    <td className="data-table-actions-cell">
                      <WorkoutActions
                        key={workout.id}
                        workout={workout}
                        enabled={!busy}
                        onShowOnMap={onShowOnMap}
                        onViewProvenance={onViewProvenance}
                        onExportGeoJSON={onExportGeoJSON}
                        onExportPoints={onExportPoints}
                        onDelete={onDelete}
                      />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </DataTable>
        </TableViewport>
      </div>
      <div className="mobile-workouts" inert={busy}>
        {!loading &&
          workouts.map((workout) => {
            const isExpanded = expanded.has(workout.id);
            const detailsId = `workout-details-${workout.id}`;
            const times = workoutTimes(workout, preferences);
            const durationDetail = workoutDurationDetail(workout, preferences);
            return (
              <article
                className={`mobile-workout${isExpanded ? " is-expanded" : ""}`}
                key={workout.id}
              >
                <div className="mobile-workout-summary">
                  <button
                    aria-expanded={isExpanded}
                    aria-controls={detailsId}
                    title={durationDetail}
                    onClick={() =>
                      setExpanded((current) => {
                        const next = new Set(current);
                        if (next.has(workout.id)) next.delete(workout.id);
                        else next.add(workout.id);
                        return next;
                      })
                    }
                  >
                    <DateTimeValue value={times.start} focusableHelp={false} compactUnavailable />
                    <strong>{workout.type.displayName}</strong>
                    <DurationValue
                      value={String(workoutDurationValues(workout).active)}
                      focusable={false}
                      detail={durationDetail}
                    />
                  </button>
                  <WorkoutActions
                    surface="card"
                    workout={workout}
                    enabled={!busy}
                    onShowOnMap={onShowOnMap}
                    onViewProvenance={onViewProvenance}
                    onExportGeoJSON={onExportGeoJSON}
                    onExportPoints={onExportPoints}
                    onDelete={onDelete}
                  />
                </div>
                <div id={detailsId} hidden={!isExpanded} className="mobile-workout-details">
                  {isExpanded && (
                    <>
                      <dl>
                        <div>
                          <dt>Start time</dt>
                          <dd>
                            <DateTimeValue value={times.start} compactUnavailable />
                          </dd>
                        </div>
                        <div>
                          <dt>End time</dt>
                          <dd>
                            <DateTimeValue value={times.end} compactUnavailable />
                          </dd>
                        </div>
                        <div>
                          <dt>Duration</dt>
                          <dd>
                            <DurationValue
                              value={String(workoutDurationValues(workout).active)}
                              detail={durationDetail}
                            />
                          </dd>
                        </div>
                        {(
                          ["distance", "pace", "calories", "heart-rate", "elevation-gain"] as const
                        ).map((column) => (
                          <div key={column}>
                            <dt>{COLUMN_LABELS[column]}</dt>
                            <dd>
                              {workoutHasColumnValue(column, workout) ? (
                                columnValue(column, workout, preferences)
                              ) : (
                                <span className="data-table-na">n/a</span>
                              )}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </>
                  )}
                </div>
              </article>
            );
          })}
      </div>
    </>
  );
}

const INITIAL_WORKOUT_SORT_DIRECTIONS: Record<WorkoutColumn, WorkoutSortDirection> = {
  date: "desc",
  type: "asc",
  duration: "desc",
  distance: "desc",
  pace: "asc",
  calories: "desc",
  "heart-rate": "desc",
  "elevation-gain": "desc",
};

export type AcceptedWorkoutDeletion = {
  workoutIds: string[];
  range?: { startDate: string; endDate: string };
};

export function Summary({
  preferences,
  csrfToken,
  selectedDateRange,
  onDateRangeSelected,
  selectedSort,
  onSortChange,
  selectedPage,
  onPageChange,
  onShowOnMap,
  onWorkoutsDeleted,
  onDateRangeSaved,
  onRecentDateRangesSaved,
}: {
  preferences: Preferences;
  csrfToken: string;
  selectedDateRange?: DateRangePreference;
  onDateRangeSelected?: (dateRange: DateRangePreference) => void;
  selectedSort?: WorkoutSort;
  onSortChange?: (sort: WorkoutSort) => void;
  selectedPage?: number;
  onPageChange?: (page: number) => void;
  onShowOnMap?: (workoutId: string) => void;
  onWorkoutsDeleted?: (deletion: AcceptedWorkoutDeletion) => void;
  onDateRangeSaved: (dateRange: DateRangePreference) => void;
  onRecentDateRangesSaved?: (ranges: string[]) => void;
}) {
  const queryClient = useQueryClient();
  const tabActive = useTabActive();
  const recentRanges = useRecentDateRanges(preferences, onRecentDateRangesSaved);
  const [range, setRange] = useState<DateRangePreference>(
    () => selectedDateRange ?? initialRange(preferences.dateRange),
  );
  const [averages, setAverages] = useState(false);
  const rangeRef = useRef(range);
  const latestSelection = useRef(0);
  const [pageState, setPageState] = useState({
    page: selectedPage ?? 1,
    pageSize: preferences.pageSize,
  });
  const page = pageState.pageSize === preferences.pageSize ? pageState.page : 1;
  const [localSort, setLocalSort] = useState<WorkoutSort>(DEFAULT_WORKOUT_SORT);
  const sort = selectedSort ?? localSort;
  const filterScope = `${range}:${preferences.timezone}:${preferences.firstWeekday}`;
  const [filterState, setFilterState] = useState<{ scope: string; value: ColumnFilters }>({
    scope: filterScope,
    value: {},
  });
  const filters = filterState.scope === filterScope ? filterState.value : {};
  const filterParams = JSON.stringify(workoutFilterParams(filters));
  const filtersEnabled = CANONICAL_COLUMNS.some((column) => columnFilterEnabled(filters, column));
  useEffect(() => {
    setFilterState((current) =>
      current.scope === filterScope ? current : { scope: filterScope, value: {} },
    );
  }, [filterScope]);
  const [sortActivity, setSortActivity] = useState<{
    field: WorkoutColumn;
    direction: WorkoutSortDirection;
    state: "sorting" | "complete";
  }>();
  const [customOpen, setCustomOpen] = useState(false);
  const [saveNotice, setSaveNotice] = useState("");
  const [exportError, setExportError] = useState("");
  const provenanceReturnFocus = useRef<HTMLButtonElement | null>(null);
  const [provenanceWorkout, setProvenanceWorkout] = useState<Workout>();
  const [deletionTarget, setDeletionTarget] = useState<Workout>();
  const [deletionError, setDeletionError] = useState("");
  const [deletionNotice, setDeletionNotice] = useState<string>();
  const deletionReturnFocus = useRef<HTMLButtonElement | null>(null);
  const deletionCancelRef = useRef<HTMLButtonElement>(null);
  const deletionErrorRef = useRef<HTMLParagraphElement>(null);
  const [rangeDeletionOpen, setRangeDeletionOpen] = useState(false);
  const [rangeConfirmation, setRangeConfirmation] = useState("");
  const [rangeDeletionError, setRangeDeletionError] = useState("");
  useEffect(() => {
    if (tabActive) return;
    setCustomOpen(false);
    setRangeDeletionOpen(false);
    setDeletionTarget(undefined);
    setProvenanceWorkout(undefined);
  }, [tabActive]);
  const [showWorkoutLoading, setShowWorkoutLoading] = useState(false);
  const workoutResultsRef = useRef<HTMLDivElement>(null);
  const pendingPageScroll = useRef<ContentScrollPosition | undefined>(undefined);
  const [workoutResultsMinHeight, setWorkoutResultsMinHeight] = useState<number>();
  const rangeDeletionCancelRef = useRef<HTMLButtonElement>(null);
  const rangeDeletionErrorRef = useRef<HTMLParagraphElement>(null);
  const explicit = EXPLICIT_RANGE.exec(range);
  useEffect(() => {
    onPageChange?.(page);
  }, [onPageChange, page]);
  useEffect(() => {
    if (selectedPage !== undefined && selectedPage !== pageState.page)
      setPageState((current) => ({ ...current, page: selectedPage }));
  }, [selectedPage]);
  useEffect(() => {
    const next = selectedDateRange ?? initialRange(preferences.dateRange);
    if (next !== rangeRef.current) {
      latestSelection.current += 1;
      rangeRef.current = next;
      setRange(next);
      setPageState((current) => ({ ...current, page: 1 }));
      setSortActivity(undefined);
      if (!selectedSort) setLocalSort(DEFAULT_WORKOUT_SORT);
      setSaveNotice("");
    }
  }, [preferences.dateRange, selectedDateRange]);
  useEffect(() => {
    if (pageState.pageSize !== preferences.pageSize) {
      setPageState({ page: 1, pageSize: preferences.pageSize });
      setSortActivity(undefined);
    }
  }, [pageState.pageSize, preferences.pageSize]);
  const persistence = useMutation({
    scope: { id: "summary-date-range" },
    mutationFn: ({ dateRange }: { dateRange: DateRangePreference; sequence: number }) =>
      api<Preferences>(
        "/api/me/preferences",
        { method: "PATCH", body: JSON.stringify({ dateRange }) },
        csrfToken,
      ),
    onSuccess: (saved, selection) => {
      recentRanges.saved(saved.recentCustomDateRanges);
      if (selection.sequence === latestSelection.current) {
        if (saved.dateRange === selection.dateRange) {
          setSaveNotice("");
          onDateRangeSaved(selection.dateRange);
        } else {
          setSaveNotice(
            "Your default date range was not saved. This view will continue using your selection.",
          );
        }
      }
    },
    onError: (_error, selection) => {
      if (selection.sequence === latestSelection.current)
        setSaveNotice(
          "Your default date range was not saved. This view will continue using your selection.",
        );
    },
  });
  function selectRange(next: DateRangePreference) {
    const sequence = latestSelection.current + 1;
    latestSelection.current = sequence;
    rangeRef.current = next;
    setRange(next);
    setPageState({ page: 1, pageSize: preferences.pageSize });
    setSortActivity(undefined);
    setSaveNotice("");
    if (!selectedSort) setLocalSort(DEFAULT_WORKOUT_SORT);
    onDateRangeSelected?.(next);
    persistence.mutate({ dateRange: next, sequence });
  }
  const summaryQueryKey = [
    "summary",
    range,
    preferences.timezone,
    preferences.firstWeekday,
  ] as const;
  const summaryQuery = useQuery({
    enabled: tabActive,
    queryKey: summaryQueryKey,
    queryFn: ({ signal }) =>
      api<WorkoutSummary>(`/api/summary?${rangeParams(range, preferences.timezone)}`, { signal }),
  });
  const workoutBaseKey = [
    "workouts",
    range,
    preferences.timezone,
    preferences.firstWeekday,
    page,
    preferences.pageSize,
  ] as const;
  const workoutQueryKey = [...workoutBaseKey, sort.field, sort.direction, filterParams] as const;
  const workoutsQuery = useQuery({
    enabled: tabActive,
    queryKey: workoutQueryKey,
    queryFn: ({ signal }) => {
      const params = rangeParams(range, preferences.timezone);
      params.set("page", String(page));
      params.set("pageSize", String(preferences.pageSize));
      params.set("sort", `${sort.field}:${sort.direction}`);
      if (filterParams !== "{}") params.set("filters", filterParams);
      return api<WorkoutList>(`/api/workouts?${params}`, { signal });
    },
    placeholderData: (previousData, previousQuery) => {
      const previousKey = previousQuery?.queryKey;
      const sameFilter =
        previousKey?.length === workoutQueryKey.length &&
        previousKey[0] === workoutQueryKey[0] &&
        previousKey[1] === range &&
        previousKey[2] === preferences.timezone &&
        previousKey[3] === preferences.firstWeekday &&
        previousKey[5] === preferences.pageSize;
      return sameFilter ? previousData : undefined;
    },
  });
  const provenanceQuery = useQuery({
    queryKey: ["workout-provenance", provenanceWorkout?.id],
    queryFn: ({ signal }) =>
      api<WorkoutProvenance>(
        `/api/workouts/${encodeURIComponent(provenanceWorkout!.id)}/provenance`,
        { signal },
      ),
    enabled: tabActive && Boolean(provenanceWorkout),
  });
  const deletion = useMutation({
    scope: { id: "workout-deletion" },
    mutationFn: (workout: Workout) =>
      api<WorkoutDeletionAccepted>(
        `/api/workouts/${encodeURIComponent(workout.id)}`,
        { method: "DELETE" },
        csrfToken,
      ),
    onMutate: async (workout) => {
      setDeletionError("");
      await Promise.all([
        queryClient.cancelQueries({ queryKey: workoutQueryKey, exact: true }),
        queryClient.cancelQueries({ queryKey: summaryQueryKey, exact: true }),
      ]);
      const previousWorkouts = queryClient.getQueryData<WorkoutList>(workoutQueryKey);
      const previousSummary = queryClient.getQueryData<WorkoutSummary>(summaryQueryKey);
      if (previousWorkouts)
        queryClient.setQueryData<WorkoutList>(workoutQueryKey, {
          ...previousWorkouts,
          items: previousWorkouts.items.filter((item) => item.id !== workout.id),
          pagination: {
            ...previousWorkouts.pagination,
            totalItems: Math.max(0, previousWorkouts.pagination.totalItems - 1),
            totalPages: Math.ceil(
              Math.max(0, previousWorkouts.pagination.totalItems - 1) /
                previousWorkouts.pagination.pageSize,
            ),
          },
        });
      if (previousSummary)
        queryClient.setQueryData(summaryQueryKey, hideWorkoutFromSummary(previousSummary, workout));
      return { previousWorkouts, previousSummary, workoutQueryKey, summaryQueryKey };
    },
    onError: (error, workout, context) => {
      if (error instanceof ApiError && error.status === 404) {
        onWorkoutsDeleted?.({ workoutIds: [workout.id] });
        setDeletionTarget(undefined);
        setDeletionNotice("This workout is no longer available. Summary was refreshed.");
        void queryClient.invalidateQueries({ queryKey: ["workouts"] });
        void queryClient.invalidateQueries({ queryKey: ["summary"] });
        setTimeout(() => document.getElementById("workouts-heading")?.focus());
        return;
      }
      if (context?.previousWorkouts)
        queryClient.setQueryData(context.workoutQueryKey, context.previousWorkouts);
      if (context?.previousSummary)
        queryClient.setQueryData(context.summaryQueryKey, context.previousSummary);
      setDeletionError(
        "The workout could not be queued for deletion. Nothing was changed. Try again.",
      );
      setTimeout(() => deletionErrorRef.current?.focus());
    },
    onSuccess: (_accepted, workout) => {
      onWorkoutsDeleted?.({ workoutIds: [workout.id] });
      setDeletionTarget(undefined);
      setDeletionNotice(undefined);
      if (provenanceWorkout?.id === workout.id) setProvenanceWorkout(undefined);
      for (const key of [
        ["workouts"],
        ["summary"],
        ["workout-provenance"],
        ["data-sync"],
        ["jobs"],
      ])
        void queryClient.invalidateQueries({ queryKey: key });
      setTimeout(() => document.getElementById("workouts-heading")?.focus());
    },
  });
  const rangeDeletion = useMutation({
    scope: { id: "workout-deletion" },
    mutationFn: ({
      startDate,
      endDate,
    }: {
      startDate: string;
      endDate: string;
      workoutIds: string[];
    }) => {
      const params = new URLSearchParams({ startDate, endDate });
      return api<WorkoutDeletionAccepted>(
        `/api/workouts?${params}`,
        { method: "DELETE" },
        csrfToken,
      );
    },
    onMutate: async () => {
      setRangeDeletionError("");
      await Promise.all([
        queryClient.cancelQueries({ queryKey: workoutQueryKey, exact: true }),
        queryClient.cancelQueries({ queryKey: summaryQueryKey, exact: true }),
      ]);
      const previousWorkouts = queryClient.getQueryData<WorkoutList>(workoutQueryKey);
      const previousSummary = queryClient.getQueryData<WorkoutSummary>(summaryQueryKey);
      if (previousWorkouts)
        queryClient.setQueryData<WorkoutList>(workoutQueryKey, {
          ...previousWorkouts,
          items: [],
          pagination: { ...previousWorkouts.pagination, totalItems: 0, totalPages: 0 },
        });
      if (previousSummary)
        queryClient.setQueryData(summaryQueryKey, emptyWorkoutSummary(previousSummary));
      return { previousWorkouts, previousSummary, workoutQueryKey, summaryQueryKey };
    },
    onError: (_error, _dates, context) => {
      if (context?.previousWorkouts)
        queryClient.setQueryData(context.workoutQueryKey, context.previousWorkouts);
      if (context?.previousSummary)
        queryClient.setQueryData(context.summaryQueryKey, context.previousSummary);
      setRangeDeletionError(
        "The range could not be queued for deletion. Nothing was changed. Try again.",
      );
      setTimeout(() => rangeDeletionErrorRef.current?.focus());
    },
    onSuccess: (_accepted, { startDate, endDate, workoutIds }) => {
      onWorkoutsDeleted?.({ workoutIds, range: { startDate, endDate } });
      setRangeDeletionOpen(false);
      setRangeConfirmation("");
      for (const key of [
        ["workouts"],
        ["summary"],
        ["workout-provenance"],
        ["data-sync"],
        ["jobs"],
      ])
        void queryClient.invalidateQueries({ queryKey: key });
      setTimeout(() => document.getElementById("workouts-heading")?.focus());
    },
  });
  function openProvenance(workout: Workout, returnFocus: HTMLButtonElement | null) {
    provenanceReturnFocus.current = returnFocus;
    setProvenanceWorkout(workout);
  }
  function closeProvenance() {
    setProvenanceWorkout(undefined);
  }
  function openDeletion(workout: Workout, returnFocus: HTMLButtonElement | null) {
    deletionReturnFocus.current = returnFocus;
    setDeletionError("");
    setDeletionTarget(workout);
  }
  async function exportRoute(workout: Workout, format: "geojson" | "points") {
    setExportError("");
    try {
      const suffix = format === "geojson" ? "route" : "route/points";
      const accept =
        format === "geojson"
          ? "application/geo+json, application/problem+json"
          : "application/json, application/problem+json";
      const download = await downloadApi(
        `/api/workouts/${encodeURIComponent(workout.id)}/${suffix}`,
        {},
        accept,
      );
      const url = URL.createObjectURL(download.blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = download.filename;
      link.hidden = true;
      document.body.append(link);
      try {
        link.click();
      } finally {
        link.remove();
        URL.revokeObjectURL(url);
      }
    } catch {
      setExportError(
        `Workout ${format === "geojson" ? "GeoJSON" : "points"} could not be exported. Try again.`,
      );
    }
  }
  const updateSort = (field: WorkoutColumn) => {
    const next =
      sort.field === field
        ? { field, direction: sort.direction === "asc" ? ("desc" as const) : ("asc" as const) }
        : { field, direction: INITIAL_WORKOUT_SORT_DIRECTIONS[field] };
    if (onSortChange) onSortChange(next);
    else setLocalSort(next);
    setSortActivity({ ...next, state: "sorting" });
    setPageState({ page: 1, pageSize: preferences.pageSize });
  };
  const changeWorkoutPage = (nextPage: number) => {
    pendingPageScroll.current = captureContentScroll(workoutResultsRef.current);
    const currentHeight = workoutResultsRef.current?.getBoundingClientRect().height;
    if (currentHeight) setWorkoutResultsMinHeight((height) => Math.max(height ?? 0, currentHeight));
    setPageState({ page: nextPage, pageSize: preferences.pageSize });
  };
  function applyFilters(next: ColumnFilters) {
    pendingPageScroll.current = captureContentScroll(workoutResultsRef.current);
    const currentHeight = workoutResultsRef.current?.getBoundingClientRect().height;
    if (currentHeight) setWorkoutResultsMinHeight((height) => Math.max(height ?? 0, currentHeight));
    setFilterState({ scope: filterScope, value: next });
    setPageState({ page: 1, pageSize: preferences.pageSize });
  }
  function updateFilter(column: WorkoutColumn, filter: string[] | NumericFilter | undefined) {
    applyFilters({ ...filters, [column]: filter });
  }
  const summary = summaryQuery.data;
  const acceptedWorkouts = useRef<
    { scope: string; filterParams: string; data: WorkoutList } | undefined
  >(undefined);
  const previousWorkouts = acceptedWorkouts.current;
  const rangeChanged = previousWorkouts?.scope !== filterScope;
  const awaitingWorkoutData =
    (rangeChanged && (workoutsQuery.fetchStatus !== "idle" || !workoutsQuery.isSuccess)) ||
    Boolean(
      queryClient.getQueryState(workoutQueryKey)?.isInvalidated &&
      workoutsQuery.data !== previousWorkouts?.data,
    );
  const currentWorkouts = awaitingWorkoutData ? undefined : workoutsQuery.data;
  if (
    tabActive &&
    workoutsQuery.isSuccess &&
    !workoutsQuery.isPlaceholderData &&
    !awaitingWorkoutData
  )
    acceptedWorkouts.current = { scope: filterScope, filterParams, data: workoutsQuery.data };
  // Keep only the empty surface across a range change, never another range's cached rows.
  const retainedEmptyWorkouts =
    rangeChanged &&
    previousWorkouts?.filterParams === "{}" &&
    previousWorkouts.data.items.length === 0 &&
    previousWorkouts.data.pagination.totalItems === 0 &&
    previousWorkouts.data.pagination.pageSize === preferences.pageSize
      ? previousWorkouts.data
      : undefined;
  const workouts =
    currentWorkouts ??
    ((workoutsQuery.isError || awaitingWorkoutData) && previousWorkouts?.scope === filterScope
      ? previousWorkouts.data
      : retainedEmptyWorkouts);
  const pageNeedsCorrection = Boolean(
    !workoutsQuery.isPlaceholderData &&
    workouts &&
    workouts.pagination.totalItems > 0 &&
    (workouts.pagination.page > workouts.pagination.totalPages || workouts.items.length === 0),
  );
  useEffect(() => {
    if (!workouts || !pageNeedsCorrection) return;
    const target =
      workouts.pagination.page > workouts.pagination.totalPages
        ? Math.max(1, workouts.pagination.totalPages)
        : 1;
    if (target !== page) setPageState({ page: target, pageSize: preferences.pageSize });
  }, [page, pageNeedsCorrection, preferences.pageSize, workouts]);
  useEffect(() => {
    if (
      sortActivity?.state !== "sorting" ||
      sortActivity.field !== sort.field ||
      sortActivity.direction !== sort.direction
    )
      return;
    if (workoutsQuery.isError) {
      setSortActivity(undefined);
      return;
    }
    if (workoutsQuery.isFetching || workoutsQuery.isPlaceholderData || !workoutsQuery.isSuccess)
      return;
    setSortActivity({ ...sortActivity, state: "complete" });
  }, [
    sort,
    sortActivity,
    workoutsQuery.isError,
    workoutsQuery.isFetching,
    workoutsQuery.isPlaceholderData,
    workoutsQuery.isSuccess,
  ]);
  useEffect(() => {
    if (
      !tabActive ||
      !pendingPageScroll.current ||
      workoutsQuery.isFetching ||
      workoutsQuery.isPlaceholderData ||
      !workoutsQuery.isSuccess
    )
      return;
    const position = pendingPageScroll.current;
    pendingPageScroll.current = undefined;
    const frame = window.requestAnimationFrame(() => restoreContentScroll(position));
    return () => window.cancelAnimationFrame(frame);
  }, [
    tabActive,
    workoutsQuery.dataUpdatedAt,
    workoutsQuery.isFetching,
    workoutsQuery.isPlaceholderData,
    workoutsQuery.isSuccess,
  ]);
  useEffect(() => {
    setWorkoutResultsMinHeight(undefined);
    pendingPageScroll.current = undefined;
  }, [range, preferences.pageSize]);
  useEffect(() => {
    if (
      !provenanceWorkout ||
      !(provenanceQuery.error instanceof ApiError) ||
      provenanceQuery.error.status !== 404
    )
      return;
    setProvenanceWorkout(undefined);
    void workoutsQuery.refetch();
    void summaryQuery.refetch();
    setTimeout(() => provenanceReturnFocus.current?.focus());
  }, [provenanceQuery.error, provenanceWorkout]);
  const displayedWorkouts = pageNeedsCorrection ? undefined : workouts;
  const emptyWorkoutError = workoutsQuery.isError && !displayedWorkouts?.items.length;
  const failedWorkoutSurface = useRef<string | undefined>(undefined);
  const workoutSurfaceKey = `${filterScope}:${preferences.pageSize}`;
  if (emptyWorkoutError) failedWorkoutSurface.current = workoutSurfaceKey;
  const retryingEmptyWorkout =
    !displayedWorkouts &&
    workoutsQuery.isFetching &&
    failedWorkoutSurface.current === workoutSurfaceKey;
  const filteredWorkoutCount =
    filtersEnabled &&
    acceptedWorkouts.current?.scope === filterScope &&
    acceptedWorkouts.current.filterParams === filterParams
      ? acceptedWorkouts.current.data.pagination.totalItems
      : undefined;
  const unfilteredTotal =
    displayedWorkouts?.filterOptions?.totalItems ??
    Math.max(summary?.totals.count ?? 0, displayedWorkouts?.pagination.totalItems ?? 0);
  useEffect(() => {
    const types = displayedWorkouts?.filterOptions?.types;
    if (filters.type && types?.length && types.every((type) => filters.type!.includes(type.id)))
      setFilterState((current) =>
        current.scope === filterScope
          ? { ...current, value: { ...current.value, type: undefined } }
          : current,
      );
  }, [displayedWorkouts?.filterOptions?.types, filters.type, filterScope]);
  const workoutLoadPending =
    workoutsQuery.isPending ||
    (awaitingWorkoutData && !workoutsQuery.isError) ||
    pageNeedsCorrection;
  const workoutLoading = workoutLoadPending && showWorkoutLoading && !displayedWorkouts;
  useEffect(() => {
    if (!workoutLoadPending) {
      setShowWorkoutLoading(false);
      return;
    }
    const timer = window.setTimeout(() => setShowWorkoutLoading(true), 1000);
    return () => window.clearTimeout(timer);
  }, [workoutLoadPending]);
  const sortActivityLabel =
    sortActivity &&
    `${COLUMN_LABELS[sortActivity.field]} ${sortActivity.direction === "asc" ? "ascending" : "descending"}`;
  const rangeZone = summary?.range && currentZone(summary.range.timezone);
  const workoutTypes = summary?.byType ?? [];
  const durationBreakdown = descending(
    workoutTypes,
    (entry) => Number(entry.totals.duration) / (averages ? entry.totals.count : 1),
    (entry) => entry.type.displayName,
  ).map((entry) => {
    const duration = averages
      ? average(entry.totals.duration, entry.totals.count)
      : entry.totals.duration;
    const display = averages ? formatDuration(duration) : formatAggregateDuration(duration);
    const detail = durationTooltip(duration, !averages);
    return {
      id: entry.type.id,
      label: entry.type.displayName,
      value: (
        <Tooltip
          content={detail}
          className="duration-value"
          focusable={false}
          label={`Duration ${display}; rounded to nearest second ${detail}`}
        >
          {display}
        </Tooltip>
      ),
    };
  });
  const distanceTypes = workoutTypes.filter(
    (entry) => entry.totals.distanceCount > 0 && entry.totals.distance,
  );
  const distanceBreakdown = descending(
    distanceTypes,
    (entry) =>
      Number(entry.totals.distance?.value) / (averages ? entry.totals.distanceCount : 1) || 0,
    (entry) => entry.type.displayName,
  ).map((entry) => ({
    id: entry.type.id,
    label: entry.type.displayName,
    value: metric(
      averages
        ? averageMetric(entry.totals.distance, entry.totals.distanceCount)
        : entry.totals.distance,
      "distance",
      preferences.units,
      true,
      !averages,
    ) ?? <Unavailable />,
  }));
  const energyBreakdown = descending(
    workoutTypes,
    (entry) =>
      Number(entry.totals.energy?.value) /
        (averages ? (entry.totals.energyCount ?? entry.totals.count) : 1) || 0,
    (entry) => entry.type.displayName,
  ).map((entry) => ({
    id: entry.type.id,
    label: entry.type.displayName,
    value: metric(
      averages
        ? averageMetric(entry.totals.energy, entry.totals.energyCount ?? entry.totals.count)
        : entry.totals.energy,
      "calories",
      preferences.units,
    ) ?? <Unavailable />,
  }));
  const displayedDuration = summary
    ? averages
      ? average(summary.totals.duration, summary.totals.count)
      : summary.totals.duration
    : "0";
  const displayedDistance =
    summary &&
    (averages && summary.totals.count > 0
      ? averageMetric(summary.totals.distance, summary.totals.distanceCount)
      : summary.totals.distance);
  const displayedEnergy =
    summary &&
    (averages && summary.totals.count > 0
      ? averageMetric(summary.totals.energy, summary.totals.energyCount ?? summary.totals.count)
      : summary.totals.energy);
  const toggleAggregateMode = () => setAverages((current) => !current);
  return (
    <main
      data-app-content
      tabIndex={-1}
      className="summary-page content-background"
      style={{ "--summary-inset": "var(--space-5)" } as CSSProperties}
    >
      <ContentBackground />
      <header className="summary-heading">
        <DateRangePicker
          range={range}
          recent={recentRanges.history}
          onSelect={selectRange}
          onCustom={() => setCustomOpen(true)}
        />
      </header>
      {saveNotice && (
        <div className="summary-notice dismissible-notice" role="status">
          <span>{saveNotice}</span>
          <NoticeDismissButton
            label="Dismiss date range warning"
            onDismiss={() => setSaveNotice("")}
          />
        </div>
      )}
      {exportError && (
        <div className="summary-notice summary-export-error dismissible-notice" role="alert">
          <span>{exportError}</span>
          <NoticeDismissButton label="Dismiss export error" onDismiss={() => setExportError("")} />
        </div>
      )}
      {deletionNotice && (
        <div className="summary-notice dismissible-notice" role="status">
          <span>{deletionNotice}</span>
          <NoticeDismissButton
            label="Dismiss deletion notice"
            onDismiss={() => setDeletionNotice(undefined)}
          />
        </div>
      )}
      <CustomDateRangeDialog
        open={customOpen}
        onOpenChange={setCustomOpen}
        range={range}
        onApply={selectRange}
      />

      <Dialog.Root
        open={rangeDeletionOpen}
        onOpenChange={(open) => {
          if (!rangeDeletion.isPending) {
            setRangeDeletionOpen(open);
            if (!open) {
              setRangeConfirmation("");
              setRangeDeletionError("");
            }
          }
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content
            className="dialog-content compact-dialog deletion-dialog single-deletion-dialog range-deletion-dialog"
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              setTimeout(() => rangeDeletionCancelRef.current?.focus());
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              document.getElementById("workouts-heading")?.focus();
            }}
          >
            <div className="dialog-heading">
              <div>
                <Dialog.Title>Delete workouts in this range?</Dialog.Title>
                <Dialog.Description>
                  {explicit
                    ? `Delete all workouts from ${rangeDate(explicit[1], preferences.dateFormat)} to ${rangeDate(explicit[2], preferences.dateFormat)}, inclusive?`
                    : "Delete all workouts in this explicit range?"}
                </Dialog.Description>
              </div>
            </div>
            <p className="deletion-confirmation-message">
              These workouts will be hidden from view immediately.
              <br />
              Workout data, including routes, workout-specific import and processing records, and
              coverage attributions, will be purged by a background task, and stats will be
              recalculated. Coverage job history will retain workout type and date. Cancel the task
              to keep workouts not yet deleted. Purged data cannot be restored.
            </p>
            {rangeDeletionError && (
              <p ref={rangeDeletionErrorRef} className="error-summary" role="alert" tabIndex={-1}>
                {rangeDeletionError}
              </p>
            )}
            <div className="field range-confirmation">
              <label htmlFor="range-delete-confirmation">
                Type <strong>DELETE</strong> to confirm.
              </label>
              <input
                id="range-delete-confirmation"
                value={rangeConfirmation}
                placeholder="DELETE"
                autoComplete="off"
                onChange={(event) => setRangeConfirmation(event.target.value)}
              />
            </div>
            <div className="dialog-actions">
              <Dialog.Close
                ref={rangeDeletionCancelRef}
                type="button"
                className="secondary"
                disabled={rangeDeletion.isPending}
              >
                Cancel
              </Dialog.Close>
              <button
                className="danger-action"
                disabled={rangeDeletion.isPending || rangeConfirmation !== "DELETE"}
                onClick={() => {
                  if (explicit)
                    rangeDeletion.mutate({
                      startDate: explicit[1],
                      endDate: explicit[2],
                      workoutIds: workoutsQuery.data?.items.map((workout) => workout.id) ?? [],
                    });
                }}
              >
                Yes
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root
        open={Boolean(deletionTarget)}
        onOpenChange={(open) => {
          if (!open && !deletion.isPending) {
            setDeletionTarget(undefined);
            setDeletionError("");
          }
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content
            className="dialog-content compact-dialog deletion-dialog single-deletion-dialog"
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              setTimeout(() => deletionCancelRef.current?.focus());
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              const target = deletionReturnFocus.current;
              if (target?.isConnected) target.focus();
              else document.getElementById("workouts-heading")?.focus();
            }}
          >
            <div className="dialog-heading">
              <div>
                <Dialog.Title>Delete workout?</Dialog.Title>
                <Dialog.Description>
                  {deletionTarget
                    ? `Delete ${deletionTarget.type.displayName} on ${deletionTarget.localStartDate ? rangeDate(deletionTarget.localStartDate, preferences.dateFormat) : "an unknown date"}?`
                    : "Delete this workout?"}
                </Dialog.Description>
              </div>
            </div>
            <p className="deletion-confirmation-message">
              This workout will be hidden from view immediately.
              <br />
              Workout data, including routes, workout-specific import and processing records, and
              coverage attributions, will be purged by a background task, and stats will be
              recalculated. Coverage job history will retain workout type and date. Cancel the task
              to keep workouts not yet deleted. Purged data cannot be restored.
            </p>
            {deletionError && (
              <p ref={deletionErrorRef} className="error-summary" role="alert" tabIndex={-1}>
                {deletionError}
              </p>
            )}
            <div className="dialog-actions">
              <Dialog.Close
                ref={deletionCancelRef}
                type="button"
                className="secondary"
                disabled={deletion.isPending}
              >
                Cancel
              </Dialog.Close>
              <button
                className="danger-action"
                disabled={deletion.isPending}
                onClick={() => {
                  if (deletionTarget) deletion.mutate(deletionTarget);
                }}
              >
                Yes
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root
        open={Boolean(provenanceWorkout)}
        onOpenChange={(open) => {
          if (!open) closeProvenance();
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content
            className="dialog-content compact-dialog provenance-dialog"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              provenanceReturnFocus.current?.focus();
            }}
          >
            <div className="dialog-heading provenance-dialog-header">
              <div>
                <Dialog.Title>Workout provenance</Dialog.Title>
                <Dialog.Description>
                  {provenanceWorkout
                    ? `${provenanceWorkout.type.displayName} on ${provenanceWorkout.localStartDate ?? "an unknown date"}. Full import history, oldest first.`
                    : "Full import history."}
                </Dialog.Description>
              </div>
              <Dialog.Close className="icon-button" aria-label="Close Workout provenance">
                &times;
              </Dialog.Close>
            </div>
            <div className="provenance-dialog-body">
              {provenanceQuery.isPending && (
                <p className="provenance-state content-state-message" role="status">
                  Loading provenance...
                </p>
              )}
              {provenanceQuery.isError &&
                !(
                  provenanceQuery.error instanceof ApiError && provenanceQuery.error.status === 404
                ) && (
                  <QueryError
                    message="Provenance is unavailable."
                    retry={() => void provenanceQuery.refetch()}
                  />
                )}
              {provenanceQuery.data?.items.length === 0 && (
                <p className="provenance-state content-state-message">
                  No import events were recorded.
                </p>
              )}
              {provenanceQuery.data && provenanceQuery.data.items.length > 0 && (
                <ol className="provenance-timeline">
                  {provenanceQuery.data.items.map((event) => (
                    <li key={event.id}>
                      <div className="provenance-event-heading">
                        <strong>{provenanceKindLabel(event.kind)}</strong>
                        <time className="local-date-time" dateTime={event.importedAt}>
                          {provenanceTime(event.importedAt, preferences)}
                        </time>
                      </div>
                      <dl>
                        <div>
                          <dt>Source</dt>
                          <dd>{event.sourceName}</dd>
                        </div>
                        <div>
                          <dt>File</dt>
                          <dd>{event.sourceFile}</dd>
                        </div>
                        <div>
                          <dt>Source type</dt>
                          <dd>{event.sourceType}</dd>
                        </div>
                        <div>
                          <dt>Job ID</dt>
                          <dd>
                            <code>{event.jobId}</code>
                          </dd>
                        </div>
                      </dl>
                      {event.warnings.length > 0 && (
                        <div className="provenance-warnings">
                          <strong>
                            {event.warnings.length}{" "}
                            {event.warnings.length === 1 ? "warning" : "warnings"}
                          </strong>
                          <ul>
                            {event.warnings.map((warning, index) => (
                              <li
                                key={`${warning.code}-${warning.field}-${warning.routePoint ?? "workout"}-${index}`}
                              >
                                {warningLabel(warning)}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <section className="aggregate-section" aria-labelledby="totals-heading">
        <div className="section-line">
          <h2 id="totals-heading">Range {averages ? "averages" : "totals"}</h2>
          {summary?.range && rangeZone && (
            <span className="range-metadata">
              <span>
                {rangeDate(summary.range.startDate, preferences.dateFormat)} to{" "}
                {rangeDate(summary.range.endDate, preferences.dateFormat)}
              </span>
              <ZoneBadge label={rangeZone.label} title={rangeZone.title} />
            </span>
          )}
        </div>
        {summaryQuery.isPending && (
          <p className="summary-loading content-state-message" role="status">
            Loading range {averages ? "averages" : "totals"}...
          </p>
        )}
        {summaryQuery.isError && (
          <QueryError
            message={`Range ${averages ? "averages" : "totals"} are unavailable.`}
            retry={() => void summaryQuery.refetch()}
          />
        )}
        {summary && (
          <AggregateGrid
            busy={summaryQuery.isFetching}
            ready={summaryQuery.isSuccess && !summaryQuery.isFetching}
            revision={summaryQuery.dataUpdatedAt}
            scope={`${range}:${preferences.timezone}:${preferences.pageSize}`}
          >
            <AggregateCard
              label="Workouts"
              value={decimal(String(summary.totals.count), 0)}
              routeCount={summary.totals.routeCount}
              breakdown={workoutBreakdown(summary)}
              averages={averages}
              onToggleMode={toggleAggregateMode}
            />
            <AggregateCard
              label="Duration"
              value={
                averages
                  ? formatDuration(displayedDuration)
                  : formatAggregateDuration(displayedDuration)
              }
              breakdown={durationBreakdown}
              averages={averages}
              onToggleMode={toggleAggregateMode}
            />
            <AggregateCard
              label="Distance"
              value={
                metric(
                  displayedDistance || null,
                  "distance",
                  preferences.units,
                  true,
                  !averages,
                ) ?? <Unavailable />
              }
              breakdown={distanceBreakdown}
              averages={averages}
              onToggleMode={toggleAggregateMode}
            />
            <AggregateCard
              label="Energy"
              value={
                metric(displayedEnergy || null, "calories", preferences.units) ?? <Unavailable />
              }
              breakdown={energyBreakdown}
              averages={averages}
              onToggleMode={toggleAggregateMode}
            />
          </AggregateGrid>
        )}
      </section>

      <section className="workouts-section" aria-labelledby="workouts-heading" data-paging-region>
        <TableCaption title="Workout log" id="workouts-heading">
          <div className="workout-log-actions">
            {explicit && displayedWorkouts && unfilteredTotal > 0 && (
              <Tooltip
                content="Delete workouts in this range"
                portal
                focusable={false}
                enabled={!rangeDeletionOpen}
                dismissOnPointerDown
              >
                <button
                  type="button"
                  className="range-delete-trigger"
                  aria-label="Delete workouts in this range"
                  onClick={() => {
                    setRangeConfirmation("");
                    setRangeDeletionError("");
                    setRangeDeletionOpen(true);
                  }}
                >
                  <svg
                    aria-hidden="true"
                    focusable="false"
                    viewBox="0 0 448 512"
                    fill="currentColor"
                  >
                    {/* Font Awesome Free, CC BY 4.0; see ATTRIBUTIONS in the project root. */}
                    <path d="M136.7 5.9C141.1-7.2 153.3-16 167.1-16l113.9 0c13.8 0 26 8.8 30.4 21.9L320 32 416 32c17.7 0 32 14.3 32 32s-14.3 32-32 32L32 96C14.3 96 0 81.7 0 64S14.3 32 32 32l96 0 8.7-26.1zM32 144l384 0 0 304c0 35.3-28.7 64-64 64L96 512c-35.3 0-64-28.7-64-64l0-304zm88 64c-13.3 0-24 10.7-24 24l0 192c0 13.3 10.7 24 24 24s24-10.7 24-24l0-192c0-13.3-10.7-24-24-24zm104 0c-13.3 0-24 10.7-24 24l0 192c0 13.3 10.7 24 24 24s24-10.7 24-24l0-192c0-13.3-10.7-24-24-24zm104 0c-13.3 0-24 10.7-24 24l0 192c0 13.3 10.7 24 24 24s24-10.7 24-24l0-192c0-13.3-10.7-24-24-24z" />
                  </svg>
                </button>
              </Tooltip>
            )}
            <TextAction disabled={!filtersEnabled} onClick={() => applyFilters({})}>
              Clear all filters
            </TextAction>
          </div>
        </TableCaption>
        {workoutsQuery.isError && !emptyWorkoutError && (
          <QueryError
            message="Workouts are unavailable."
            retry={() => void workoutsQuery.refetch()}
          />
        )}
        {sortActivity?.state === "sorting" && (
          <p className="visually-hidden workout-sort-status" role="status">
            Sorting by {sortActivityLabel}...
          </p>
        )}
        {sortActivity?.state === "complete" && (
          <span className="visually-hidden" role="status">
            Sorted by {sortActivityLabel}.
          </span>
        )}
        {(workoutLoading || displayedWorkouts || emptyWorkoutError || retryingEmptyWorkout) && (
          <div
            ref={workoutResultsRef}
            className="workout-results"
            style={
              workoutResultsMinHeight
                ? {
                    minHeight: `min(${workoutResultsMinHeight}px, var(--page-table-max-height, ${workoutResultsMinHeight}px))`,
                  }
                : undefined
            }
            aria-busy={workoutsQuery.isFetching || awaitingWorkoutData}
          >
            <WorkoutTable
              key={filterScope + ":" + preferences.pageSize}
              data={displayedWorkouts}
              loading={workoutLoading}
              failure={
                emptyWorkoutError
                  ? {
                      retry: () => workoutsQuery.refetch(),
                      pending: workoutsQuery.isFetching,
                      key: workoutsQuery.error,
                    }
                  : undefined
              }
              busy={
                workoutsQuery.isFetching ||
                awaitingWorkoutData ||
                workoutsQuery.isPlaceholderData ||
                workoutsQuery.isError
              }
              filters={filters}
              onFilter={updateFilter}
              types={
                displayedWorkouts?.filterOptions?.types ??
                summary?.byType
                  .map((entry) => entry.type)
                  .sort((left, right) => left.displayName.localeCompare(right.displayName)) ??
                []
              }
              unfilteredTotal={unfilteredTotal}
              preferences={preferences}
              sort={sort}
              onSort={updateSort}
              onShowOnMap={onShowOnMap}
              onViewProvenance={openProvenance}
              onExportGeoJSON={(workout) => void exportRoute(workout, "geojson")}
              onExportPoints={(workout) => void exportRoute(workout, "points")}
              onDelete={openDeletion}
            />
          </div>
        )}
        {displayedWorkouts && (
          <TableFooter flush fullWidthNavigation>
            <PageNavigation
              value={displayedWorkouts.pagination}
              label="Workout pages"
              keyboardDefault
              busy={workoutsQuery.isFetching || awaitingWorkoutData || workoutsQuery.isError}
              reserveTotalPages={Math.ceil(
                (displayedWorkouts.filterOptions?.totalItems ??
                  displayedWorkouts.pagination.totalItems) / preferences.pageSize,
              )}
              onPage={changeWorkoutPage}
            >
              {filteredWorkoutCount !== undefined && (
                <span className="workout-filtered-count">
                  <strong>{filteredWorkoutCount}</strong> filtered{" "}
                  {filteredWorkoutCount === 1 ? "workout" : "workouts"}
                </span>
              )}
            </PageNavigation>
          </TableFooter>
        )}
      </section>
    </main>
  );
}
