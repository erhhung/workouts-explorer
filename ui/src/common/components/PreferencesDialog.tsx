import { useId, useMemo, useRef, useState, useLayoutEffect, type FormEvent } from "react";
import { api, type AccountPreferences, type AccountPreferencesPatch, type Profile } from "../api";
import { browserTimeZone } from "../browserTimeZone";
import {
  accountPreferencesOnly,
  saveBrowserTablePageSize,
  tablePageSizeChoices,
  useBrowserTablePageSize,
} from "../browserTablePreferences";
import { DATE_FORMATS, DEFAULT_DATE_FORMAT } from "../date";
import { applyTheme } from "../theme";
import * as Dialog from "./Dialog";
import { ErrorSummary, focusSummary, TextField } from "./FormFields";
import { PreferenceSelect } from "./PreferenceSelect";
const WORKOUT_COLUMN_CHOICES = [
  ["date", "Date"],
  ["type", "Type"],
  ["duration", "Duration"],
  ["distance", "Distance"],
  ["pace", "Pace"],
  ["calories", "Calories"],
  ["heart-rate", "Heart rate"],
  ["elevation-gain", "Elevation gain"],
] as const;
const FALLBACK_TIME_ZONES = [
  "Pacific/Honolulu",
  "America/Anchorage",
  "America/Los_Angeles",
  "America/Denver",
  "America/Chicago",
  "America/New_York",
  "America/Halifax",
  "America/Sao_Paulo",
  "Atlantic/Azores",
  "Europe/London",
  "Europe/Paris",
  "Europe/Athens",
  "Africa/Nairobi",
  "Asia/Dubai",
  "Asia/Karachi",
  "Asia/Kolkata",
  "Asia/Dhaka",
  "Asia/Bangkok",
  "Asia/Shanghai",
  "Asia/Tokyo",
  "Australia/Sydney",
  "Pacific/Auckland",
];

interface TimeZoneOption {
  value: string;
  label: string;
  offsetMinutes: number;
}

function createTimeZoneOption(timeZone: string): TimeZoneOption {
  let offset = "GMT";
  try {
    offset =
      new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })
        .formatToParts(new Date())
        .find((part) => part.type === "timeZoneName")?.value ?? "GMT";
  } catch {
    /* The form validator reports unsupported stored zones. */
  }
  const match = /^GMT([+-])(\d{1,2})(?::?(\d{2}))?$/.exec(offset);
  const direction = match?.[1] === "-" ? -1 : 1;
  const hours = Number(match?.[2] ?? 0);
  const minutes = Number(match?.[3] ?? 0);
  const offsetMinutes = direction * (hours * 60 + minutes);
  const sign = offsetMinutes < 0 ? "-" : "+";
  const absolute = Math.abs(offsetMinutes);
  return {
    value: timeZone,
    label: `${timeZone} (UTC ${sign}${Math.floor(absolute / 60)}:${String(absolute % 60).padStart(2, "0")})`,
    offsetMinutes,
  };
}

function sortedTimeZoneOptions(current: string) {
  const supportedValuesOf = (
    Intl as typeof Intl & { supportedValuesOf?: (key: "timeZone") => string[] }
  ).supportedValuesOf;
  const zones = supportedValuesOf ? supportedValuesOf("timeZone") : FALLBACK_TIME_ZONES;
  const unique = new Set(zones);
  unique.add(current);
  return [...unique]
    .map(createTimeZoneOption)
    .sort(
      (left, right) =>
        left.offsetMinutes - right.offsetMinutes || left.value.localeCompare(right.value),
    );
}

export function PreferencesDialog({
  administrator = false,
  isCurrent,
  open,
  onOpenChange,
  onCloseFocus,
  profile,
  preferences,
  csrfToken,
  pageSizeMaximum,
  defaultTableRowsPerPage,
  onSaved,
}: {
  administrator?: boolean;
  isCurrent?: () => boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseFocus: () => void;
  profile: Profile;
  preferences: AccountPreferences;
  csrfToken: string;
  pageSizeMaximum: number;
  defaultTableRowsPerPage?: number;
  onSaved: (profile: Profile, preferences: AccountPreferences) => void;
}) {
  const summaryRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [dialogElement, setDialogElement] = useState<HTMLDivElement | null>(null);
  const browserTable = useBrowserTablePageSize({ pageSizeMaximum, defaultTableRowsPerPage });
  const [pageSizeSelection, setPageSizeSelection] = useState(browserTable.selection);
  useLayoutEffect(() => {
    setPageSizeSelection(browserTable.selection);
  }, [open, browserTable.selection]);
  useLayoutEffect(() => {
    if (!dialogElement || administrator || !open || typeof window.matchMedia !== "function") return;
    const body = dialogElement.querySelector<HTMLElement>(".preferences-body"),
      boundary = dialogElement
        .querySelector<HTMLElement>('[name="preferEnglishMapLabels"]')
        ?.closest<HTMLElement>(".field");
    if (!body || !boundary) return;
    const portrait = window.matchMedia(
      "(orientation: portrait) and (any-pointer: coarse) and (min-width: 46.5rem)",
    );
    let frame = 0,
      disposed = false;
    const measure = () => {
      frame = 0;
      if (disposed) return;
      if (!portrait.matches) {
        dialogElement.style.removeProperty("--preferences-portrait-height");
        return;
      }
      const scale = dialogElement.getBoundingClientRect().height / dialogElement.offsetHeight || 1;
      const offset =
        (boundary.getBoundingClientRect().top - body.getBoundingClientRect().top) / scale +
        body.scrollTop;
      const chrome =
        (dialogElement.getBoundingClientRect().height - body.getBoundingClientRect().height) /
        scale;
      dialogElement.style.setProperty("--preferences-portrait-height", offset + chrome + "px");
    };
    const schedule = () => {
      if (!disposed && !frame) frame = requestAnimationFrame(measure);
    };
    measure();
    const observer =
      typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(schedule);
    observer?.observe(body);
    observer?.observe(boundary);
    const mutations = new MutationObserver(schedule);
    mutations.observe(body, { childList: true, subtree: true, characterData: true });
    portrait.addEventListener("change", schedule);
    window.addEventListener("resize", schedule);
    document.fonts?.addEventListener("loadingdone", schedule);
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      observer?.disconnect();
      mutations.disconnect();
      portrait.removeEventListener("change", schedule);
      window.removeEventListener("resize", schedule);
      document.fonts?.removeEventListener("loadingdone", schedule);
      dialogElement.style.removeProperty("--preferences-portrait-height");
    };
  }, [dialogElement, administrator, open]);
  const initialTimeZone = preferences.initialized ? preferences.timezone : browserTimeZone();
  const timeZoneOptions = useMemo(
    () => (open ? sortedTimeZoneOptions(initialTimeZone) : []),
    [open, initialTimeZone],
  );
  const pageSizeChoices = tablePageSizeChoices(pageSizeMaximum);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const formData = new FormData(event.currentTarget);
    const values = Object.fromEntries(formData) as Record<string, string>;
    try {
      new Intl.DateTimeFormat("en", { timeZone: values.timezone }).format();
    } catch {
      setError("Enter a valid time zone, such as America/Denver.");
      focusSummary(summaryRef);
      return;
    }
    const pageSize = Number(values.pageSize);
    if (!pageSizeChoices.includes(pageSize)) {
      setError("Choose one of the available page sizes.");
      focusSummary(summaryRef);
      return;
    }
    const selectedColumns = new Set(formData.getAll("workoutColumns").map(String));
    const customDateRangeLimit = administrator
      ? preferences.customDateRangeLimit
      : Number(values.customDateRangeLimit);
    const maxConcurrentUploads = administrator
      ? (preferences.maxConcurrentUploads ?? 2)
      : Number(values.maxConcurrentUploads);
    if (![1, 2, 3, 4, 5].includes(maxConcurrentUploads)) {
      setError("Choose a maximum of 1-5 concurrent uploads.");
      focusSummary(summaryRef);
      return;
    }
    if (![1, 2, 3, 4, 5].includes(customDateRangeLimit)) {
      setError("Choose how many date ranges to remember (1-5).");
      focusSummary(summaryRef);
      return;
    }
    const workoutColumns = WORKOUT_COLUMN_CHOICES.map(([value]) => value).filter((value) =>
      selectedColumns.has(value),
    );
    const nextProfile = { ...profile, fullName: values.fullName.trim() };
    const preferencePatch: AccountPreferencesPatch = {
      theme: values.theme as AccountPreferences["theme"],
      units: values.units as AccountPreferences["units"],
      timezone: values.timezone,
      clockFormat: values.clockFormat as AccountPreferences["clockFormat"],
      dateFormat: values.dateFormat as AccountPreferences["dateFormat"],
      ...(!administrator
        ? {
            firstWeekday: values.firstWeekday as AccountPreferences["firstWeekday"],
            workoutColumns,
            customDateRangeLimit,
            maxConcurrentUploads,
            coverageDiagnosticsEnabled: formData.has("coverageDiagnosticsEnabled"),
            preferEnglishMapLabels: formData.has("preferEnglishMapLabels"),
          }
        : {}),
    };
    setSaving(true);
    try {
      if (isCurrent && !isCurrent()) return;
      const savedProfile = await api<Profile>(
        administrator ? "/api/admin/me" : "/api/me",
        { method: "PATCH", body: JSON.stringify({ fullName: nextProfile.fullName }) },
        csrfToken,
      );
      if (isCurrent && !isCurrent()) return;
      const saved = await api<AccountPreferences>(
        administrator ? "/api/admin/me/preferences" : "/api/me/preferences",
        { method: "PATCH", body: JSON.stringify(preferencePatch) },
        csrfToken,
      );
      if (isCurrent && !isCurrent()) return;
      if (values.pageSize !== browserTable.selection)
        saveBrowserTablePageSize(pageSize, pageSizeMaximum);
      const savedPreferences = accountPreferencesOnly({ ...preferences, ...saved });
      applyTheme(savedPreferences.theme);
      onSaved(savedProfile, savedPreferences);
      onOpenChange(false);
    } catch {
      setError("Your changes weren't saved. Review the fields and try again.");
      focusSummary(summaryRef);
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content
          ref={setDialogElement}
          className={`dialog-content compact-dialog preferences-dialog${administrator ? " preferences-dialog--administrator" : ""}`}
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            onCloseFocus();
          }}
        >
          <header className="dialog-heading preferences-header">
            <Dialog.Title>Preferences</Dialog.Title>
            <Dialog.Close className="icon-button" aria-label="Close Preferences">
              &times;
            </Dialog.Close>
          </header>
          <form onSubmit={submit} className="preferences-form" noValidate>
            <div className="preferences-body">
              <ErrorSummary message={error} summaryRef={summaryRef} />
              <fieldset>
                <legend>Profile</legend>
                <div className="settings-grid">
                  <TextField
                    label="Username"
                    name="readonly-username"
                    id={`${id}-username`}
                    defaultValue={profile.username}
                    readOnly
                  />
                  <TextField
                    label="E-mail"
                    name="readonly-email"
                    id={`${id}-email`}
                    defaultValue={profile.email}
                    readOnly
                  />
                  <TextField
                    label="Full name"
                    name="fullName"
                    id={`${id}-full-name`}
                    defaultValue={profile.fullName}
                    autoComplete="name"
                  />
                </div>
              </fieldset>
              <fieldset>
                <legend>Display</legend>
                <div className="settings-grid">
                  <SelectField
                    label="Theme"
                    name="theme"
                    id={`${id}-theme`}
                    value={preferences.theme}
                    options={["dark", "light"]}
                  />
                  <SelectField
                    label="Units"
                    name="units"
                    id={`${id}-units`}
                    value={preferences.units}
                    options={["imperial", "metric"]}
                  />
                  <PreferenceSelect
                    label="Time zone"
                    id={`${id}-timezone`}
                    name="timezone"
                    defaultValue={initialTimeZone}
                    options={timeZoneOptions}
                  />
                  <SelectField
                    label="Clock format"
                    name="clockFormat"
                    id={`${id}-clock`}
                    value={preferences.clockFormat}
                    options={["12h", "24h"]}
                  />
                  <PreferenceSelect
                    label="Date format"
                    id={`${id}-date-format`}
                    name="dateFormat"
                    defaultValue={preferences.dateFormat ?? DEFAULT_DATE_FORMAT}
                    options={DATE_FORMATS.map((value) => ({ value, label: value }))}
                  />
                  {!administrator && (
                    <SelectField
                      label="First weekday"
                      name="firstWeekday"
                      id={`${id}-weekday`}
                      value={preferences.firstWeekday}
                      options={["monday", "sunday"]}
                    />
                  )}
                  {!administrator && (
                    <PreferenceSelect
                      label="Custom date ranges"
                      id={`${id}-custom-date-ranges`}
                      name="customDateRangeLimit"
                      defaultValue={String(preferences.customDateRangeLimit)}
                      options={[1, 2, 3, 4, 5].map((choice) => ({
                        value: String(choice),
                        label: String(choice),
                      }))}
                    />
                  )}
                  <PreferenceSelect
                    label="Table rows per page"
                    id={`${id}-page-size`}
                    name="pageSize"
                    defaultValue={browserTable.selection}
                    value={pageSizeSelection}
                    onValueChange={setPageSizeSelection}
                    options={pageSizeChoices.map((choice) => ({
                      value: String(choice),
                      label: String(choice),
                    }))}
                  />
                  {!administrator && (
                    <div className="field field--wide">
                      <span className="field-label" id={`${id}-columns`}>
                        Workout columns
                      </span>
                      <div className="checkbox-list" role="group" aria-labelledby={`${id}-columns`}>
                        {WORKOUT_COLUMN_CHOICES.map(([value, label]) => (
                          <label className="checkbox-option" key={value}>
                            <input
                              type="checkbox"
                              name="workoutColumns"
                              value={value}
                              defaultChecked={preferences.workoutColumns?.includes(value) ?? false}
                            />
                            <span>{label}</span>
                          </label>
                        ))}
                      </div>
                      <span className="field-hint">
                        Choose the columns to show in the Workout Log table (they will always appear
                        in this order).
                      </span>
                    </div>
                  )}
                  {!administrator && (
                    <div className="field">
                      <label className="checkbox-option">
                        <input
                          type="checkbox"
                          name="preferEnglishMapLabels"
                          defaultChecked={preferences.preferEnglishMapLabels ?? false}
                        />
                        <span>Prefer map labels in English</span>
                      </label>
                    </div>
                  )}
                </div>
              </fieldset>
              {!administrator && (
                <fieldset>
                  <legend>Performance</legend>
                  <div className="settings-grid">
                    <SelectField
                      label="Max concurrent uploads"
                      id={id}
                      name="maxConcurrentUploads"
                      value={String(preferences.maxConcurrentUploads ?? 2)}
                      options={["1", "2", "3", "4", "5"]}
                    />
                  </div>
                </fieldset>
              )}
              {!administrator && (
                <fieldset>
                  <legend>Diagnostics</legend>
                  <div className="settings-grid diagnostics-settings">
                    <div className="field">
                      <label className="checkbox-option">
                        <input
                          type="checkbox"
                          name="coverageDiagnosticsEnabled"
                          defaultChecked={preferences.coverageDiagnosticsEnabled}
                        />
                        <span>Enable coverage diagnostics</span>
                      </label>
                    </div>
                    <span className="field-hint field--wide">
                      Show the matcher review tool for the focused route instead of aggregate
                      coverage.
                    </span>
                  </div>
                </fieldset>
              )}
            </div>
            <footer className="dialog-actions">
              <Dialog.Close type="button" className="secondary preferences-action">
                Cancel
              </Dialog.Close>
              <button className="primary preferences-action" disabled={saving}>
                {saving ? "Saving..." : "Save"}
              </button>
            </footer>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function SelectField({
  label,
  name,
  id,
  value,
  options,
}: {
  label: string;
  name: string;
  id: string;
  value: string;
  options: string[];
}) {
  return (
    <PreferenceSelect
      label={label}
      id={id}
      name={name}
      defaultValue={value}
      options={options.map((option) => ({
        value: option,
        label:
          option === "12h"
            ? "12-hour"
            : option === "24h"
              ? "24-hour"
              : option[0].toUpperCase() + option.slice(1),
      }))}
    />
  );
}
