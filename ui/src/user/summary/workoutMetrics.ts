import type { ExactMetric, Preferences, Workout } from "../../common/api";
import { numberFormatter } from "../../common/formatters";

export function workoutDurationValues(
  workout: Pick<Workout, "duration" | "startedAt" | "endedAt">,
) {
  const timespan = Math.max(
    0,
    (new Date(workout.endedAt).getTime() - new Date(workout.startedAt).getTime()) / 1000,
  );
  return { timespan, active: Math.max(0, Math.min(Number(workout.duration), timespan)) };
}

export function formatDuration(value: string) {
  const totalMinutes = Math.round(Number(value) / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours ? `${hours}h ${String(minutes).padStart(2, "0")}m` : `${totalMinutes}m`;
}

export function formatAggregateDuration(value: string) {
  const totalMinutes = Math.round(Number(value) / 60);
  const days = Math.floor(totalMinutes / 1440);
  if (!days) return formatDuration(value);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  return `${days}d ${hours}h ${String(minutes).padStart(2, "0")}m`;
}

export function formatWorkoutMetric(
  metricValue: ExactMetric | null,
  kind: "distance" | "pace" | "calories" | "heart-rate" | "elevation-gain",
  units: Preferences["units"],
  includeUnit = true,
  aggregate = false,
) {
  if (!metricValue) return null;
  let value = Number(metricValue.value);
  let unit = metricValue.unit;
  if (units === "imperial" && kind === "distance" && unit === "km") {
    value *= 0.621371192;
    unit = "mi";
  }
  if (units === "imperial" && kind === "elevation-gain" && unit === "m") {
    value *= 3.280839895;
    unit = "ft";
  }
  if (units === "imperial" && kind === "pace" && unit === "min/km") {
    value *= 1.609344;
    unit = "min/mi";
  }
  if (kind === "pace") {
    const roundedSeconds = Math.round(value * 60);
    return `${Math.floor(roundedSeconds / 60)}:${String(roundedSeconds % 60).padStart(2, "0")} ${unit}`;
  }
  const label = kind === "heart-rate" && unit === "count/min" ? "bpm" : unit;
  const maximumFractionDigits =
    kind === "calories" || (aggregate && kind === "distance" && value >= 100) ? 0 : 2;
  const display = numberFormatter(undefined, { maximumFractionDigits }).format(value);
  return includeUnit ? `${display} ${label}` : display;
}
