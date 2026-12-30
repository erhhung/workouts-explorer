import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useKeyboardShortcut } from "../../common/keyboardShortcuts";
import {
  StatusBadge as SharedStatusBadge,
  type StatusBadgeTone,
} from "../../common/components/StatusBadge";
import { LabeledDropdown, LabeledDropdownItem } from "../../common/components/LabeledDropdown";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { createJobSnapshots } from "./jobSnapshots";
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import {
  api,
  ApiError,
  type DataSync as DataSyncModel,
  type DataSyncSource,
  type IngestAccepted,
  type IngestActivity,
  type IngestCreate,
  type JobDetail,
  type JobDisplayStatus,
  type JobEvent,
  type JobEventList,
  type JobFileList,
  type JobList,
  type JobLog,
  type JobLogList,
  type JobProgress,
  type JobStatus,
  type JobSummary,
  type Notification,
  type Preferences,
  type SourceStatus,
} from "../../common/api";
import { ContentBackground } from "../../common/components/ContentBackground";
import { DateInput } from "../../common/components/DateInput";
import { ComboButton } from "../../common/components/ComboButton";
import { UploadDialog } from "./UploadDialog";
import { invalidUploadNames, recognizedUploadName } from "./uploadTransfer";
import { TextAction } from "../../common/components/TextAction";
import { DisclosureChevron } from "../../common/components/DisclosureChevron";
import { NoticeDismissButton } from "../../common/components/NoticeDismissButton";
import { PageNavigation } from "../../common/components/PageNavigation";
import { useTabActive } from "../../common/components/RetainedTab";
import {
  TableActionMenuContent,
  TableActionMenuRoot,
  TableActionMenuTrigger,
  type TableActionMenuSurface,
} from "../../common/components/TableActionMenuContent";
import { InfoTip, instantZone, Tooltip, ZoneBadge } from "../../common/components/Tooltip";
import {
  captureContentScroll,
  currentContentScroll,
  restoreContentScroll,
  type ContentScrollPosition,
} from "../../common/contentScroll";
import {
  formatDateOnly,
  formatEnglishDate,
  validISODate as validDate,
  type DateFormat,
} from "../../common/date";
import { autoSyncIntervalLabel } from "../../common/formatters";
import { tableEmptyMessage } from "../../common/tableMessages";
import { tableVisibleRowLimit } from "../../common/tableLayout";
import { completeDateRangeOnBlur } from "../dateRange";
import type { MapWorkoutTarget } from "../map/routeNavigation";

const ACTIVE_STATUSES = new Set<JobStatus>(["queued", "running"]);
function FailureSummary({ text }: { text: string }) {
  return (
    <>
      {text
        .split(/`([^`]+)`/g)
        .map((part, index) => (index % 2 ? <code key={index}>{part}</code> : part))}
    </>
  );
}
const ACTIVITY_LABELS: Record<IngestActivity["phase"], string> = {
  resuming: "Resuming incomplete sync job.",
  preparing: "Preparing to read workout files.",
  discovering: "Looking for workout files that need to be processed.",
  importing: "Parsing workout files and importing new and changed workouts.",
  "analyzing-imported-routes": "Analyzing map data for imported routes.",
  "analyzing-existing-routes": "Analyzing map data for existing routes.",
  "updating-time-zones": "Determining and updating workout time zones.",
  cleanup: "Cleaning up temporary files.",
};
const RETRYABLE_STATUSES = new Set<JobStatus>(["failed", "canceled", "partially-succeeded"]);
const RETRY_EXPLANATIONS = {
  "already-current": "All failed routes in this run now have up-to-date coverage.",
  superseded:
    "The failed routes in this run have been replaced by later Coverage work; matching may still be pending.",
  "no-eligible-routes":
    "This run has no current failed or canceled route targets eligible for retry. They may have been replaced or may no longer be ready for matching. Review the current runs or refresh the details.",
  "not-latest": "A newer retry exists. Open the latest attempt in this chain.",
  "retry-limit": "This run has reached its retry limit. Another retry cannot be created.",
  "not-terminal": "This run is still active. Wait for it to finish before retrying.",
};

type RetryUnavailableReason = keyof typeof RETRY_EXPLANATIONS;
type HistoryCommand = "retry" | "cancel";
type BlockedJobRetry = { jobId: string; reason: RetryUnavailableReason; dataUpdateCount: number };

function historyCommandStatus(job: JobSummary, command: HistoryCommand) {
  const status = job.displayStatus ?? job.status;
  return command === "retry"
    ? job.operation !== "manual-upload" && (status === "failed" || status === "partially-succeeded")
    : !job.cancelRequested &&
        (job.operation === "workout-deletion"
          ? status === "running"
          : status === "running" || status === "queued");
}

function jobActionPolicy(job: JobDetail, blockedReason?: RetryUnavailableReason) {
  const deletion = job.operation === "workout-deletion",
    coverage = job.operation === "coverage-update";
  const superseded = coverage && job.displayStatus === "superseded";
  return {
    cancel: deletion
      ? job.status === "running"
      : !job.cancelRequested && ACTIVE_STATUSES.has(job.status),
    retry:
      job.operation !== "manual-upload" &&
      !(deletion && job.status === "canceled") &&
      RETRYABLE_STATUSES.has(job.status) &&
      !job.latestRetryJobId &&
      (!coverage || !job.parentJobId),
    retryDisabled:
      !deletion &&
      (superseded ||
        (RETRYABLE_STATUSES.has(job.status) &&
          (job.retryEligibility?.canRetry === false || blockedReason !== undefined))),
    retryLabel: deletion ? "Retry deletion" : "Retry run",
  };
}

function retryBlockedReason(error: ApiError): RetryUnavailableReason | undefined {
  const prefix = "https://workouts-explorer.invalid/problems/coverage-retry/";
  if (error.problem.type?.startsWith(prefix)) {
    const reason = error.problem.type.slice(prefix.length);
    if (Object.hasOwn(RETRY_EXPLANATIONS, reason)) return reason as RetryUnavailableReason;
  }
  return undefined;
}

function retryConflictMessage(error: ApiError) {
  const reason = retryBlockedReason(error);
  if (reason) return RETRY_EXPLANATIONS[reason];
  if (error.problem.type === "https://workouts-explorer.invalid/problems/coverage-retry/busy")
    return "Coverage work is being updated. Wait a moment, then try Retry again.";
  return "The retry was not started. Review the refreshed run details for retry availability.";
}
const SOURCE_STATUS_LABELS: Record<SourceStatus, string> = {
  "checking-connection": "Checking connection",
  connected: "Connected",
  "connection-failed": "Connection failed",
};
const STATUS_LABELS: Record<JobDisplayStatus, string> = {
  queued: "Queued",
  running: "Running",
  succeeded: "Completed",
  "partially-succeeded": "Partially succeeded",
  failed: "Failed",
  canceled: "Canceled",
  abandoned: "Abandoned",
  superseded: "Superseded",
};
const STATUS_OPTIONS = Object.entries(STATUS_LABELS) as Array<[JobDisplayStatus, string]>;
const OPERATION_OPTIONS = [
  ["manual-sync", "Manual sync"],
  ["manual-upload", "Manual upload"],
  ["automated-sync", "Automated sync"],
  ["coverage-update", "Coverage update"],
  ["workout-deletion", "Workout deletion"],
] as const;

function dateTime(
  value: string | undefined,
  preferences: Preferences,
  timeZone = preferences.timezone,
) {
  if (!value) return "Never";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unavailable";
  try {
    return formatEnglishDate(
      date,
      {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone,
        hour12: preferences.clockFormat === "12h",
      },
      preferences.dateFormat,
    );
  } catch {
    return formatEnglishDate(
      date,
      { dateStyle: "medium", timeStyle: "short", hour12: preferences.clockFormat === "12h" },
      preferences.dateFormat,
    );
  }
}

function calendarDate(value: string | undefined, order?: DateFormat) {
  if (!value) return "Never";
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? "Unavailable" : formatDateOnly(value, order);
}

function staleSourceMessage(source: DataSyncSource, preferences: Preferences) {
  const subject = ` for ${source.displayName}`;
  const discovered = new Date(source.freshness.lastNewExportDiscoveredAt ?? "");
  if (Number.isNaN(discovered.getTime())) return `No recent export has been discovered${subject}.`;
  let label: string;
  try {
    label = formatEnglishDate(
      discovered,
      { dateStyle: "medium", timeZone: preferences.timezone },
      preferences.dateFormat,
    );
  } catch {
    label = formatEnglishDate(discovered, { dateStyle: "medium" }, preferences.dateFormat);
  }
  return `No new export has been discovered${subject} since ${label}.`;
}

function historyOperation(job: JobSummary) {
  if (job.operation === "manual-upload") return "Manual upload";
  if (job.operation === "coverage-update") return "Coverage update";
  return job.operation === "workout-deletion"
    ? "Workout deletion"
    : job.trigger === "manual"
      ? "Manual sync"
      : "Automated sync";
}

function countedItems(count: number, item: "file" | "route" | "workout") {
  return `${count} ${item}${count === 1 ? "" : "s"}`;
}

function historyProgress(count: number, total: number, item: "route" | "workout") {
  return `${count === total ? "" : `${count} of `}${countedItems(total, item)}`;
}

function historyResults(job: JobSummary) {
  if (job.operation === "coverage-update")
    return historyProgress(
      job.routeStats?.processed ?? job.progress.current,
      job.routeStats?.total ?? job.progress.total,
      "route",
    );
  if (job.operation === "workout-deletion")
    return historyProgress(job.progress.current, job.progress.total, "workout");
  return `${countedItems(job.progress.filesSucceeded, "file")} | ${job.progress.workoutsCreated} new`;
}

function CoverageProgress({ job }: { job: JobDetail }) {
  const stats = job.routeStats;
  if (!stats || stats.total === 0)
    return <p className="sync-progress sync-progress--unknown">Preparing routes</p>;
  return (
    <div className="sync-progress">
      <span>
        {stats.processed} of {stats.total} routes
      </span>
      <progress value={Math.min(stats.processed, stats.total)} max={stats.total} />
    </div>
  );
}

function CoverageResults({ job }: { job: JobDetail }) {
  const stats = job.routeStats;
  if (!stats) return null;
  return (
    <dl className="result-counts result-counts--coverage">
      <div>
        <dt>Routes Processed</dt>
        <dd>{stats.processed}</dd>
      </div>
      <div>
        <dt>Routes Succeeded</dt>
        <dd>{stats.succeeded}</dd>
      </div>
      <div>
        <dt>Routes Failed</dt>
        <dd>{stats.failed}</dd>
      </div>
      <div>
        <dt>Routes Canceled</dt>
        <dd>{stats.canceled}</dd>
      </div>
      <div>
        <dt>Routes Superseded</dt>
        <dd>{stats.superseded}</dd>
      </div>
    </dl>
  );
}

function NextRun({ value, preferences }: { value?: string; preferences: Preferences }) {
  if (!value) return <>Never</>;
  const instant = new Date(value);
  if (Number.isNaN(instant.getTime())) return <>Unavailable</>;
  const zone = instantZone(preferences.timezone, instant);
  const unavailable = zone.label === "TZ unavailable";
  const timeZone = unavailable ? "UTC" : preferences.timezone;
  const date = formatEnglishDate(
    instant,
    { dateStyle: "medium", timeZone },
    preferences.dateFormat,
  );
  const time = formatEnglishDate(
    instant,
    { timeStyle: "short", timeZone, hour12: preferences.clockFormat === "12h" },
    preferences.dateFormat,
  );
  return (
    <span className="next-run-value">
      <span className="next-run-date">{date},</span>{" "}
      <span className="next-run-time">
        <span className="next-run-time-text">{time}</span>
        <ZoneBadge
          label={unavailable ? "UTC" : zone.label}
          title={
            unavailable
              ? `${preferences.timezone} unavailable; displayed in UTC (UTC+0:00)`
              : zone.title
          }
        />
      </span>
    </span>
  );
}

function sourceType(value: string) {
  if (value === "health-auto-export-icloud") return "Health Auto Export — iCloud Drive";
  return value === "health-auto-export-local" ? "Health Auto Export — Server Path" : value;
}

function StatusBadge({
  status,
  cancelRequested = false,
  displayStatus,
  style,
}: {
  status: JobStatus;
  cancelRequested?: boolean;
  displayStatus?: JobDisplayStatus;
  style?: CSSProperties;
}) {
  const cancellationRequested = cancelRequested && ACTIVE_STATUSES.has(status);
  const tones: Record<JobDisplayStatus, StatusBadgeTone> = {
    queued: "info",
    running: "running",
    succeeded: "success",
    "partially-succeeded": "partial",
    failed: "error",
    canceled: "neutral",
    abandoned: "neutral",
    superseded: "success",
  };
  return (
    <SharedStatusBadge
      tone={cancellationRequested ? "warning" : tones[displayStatus ?? status]}
      className={`sync-status sync-status--${cancellationRequested ? "cancellation" : (displayStatus ?? status)}`}
      style={style}
    >
      {cancellationRequested ? "Canceling" : STATUS_LABELS[displayStatus ?? status]}
    </SharedStatusBadge>
  );
}

function StatusText({
  status,
  cancelRequested,
}: {
  status: JobDisplayStatus;
  cancelRequested?: boolean;
}) {
  const canceling = cancelRequested && (status === "queued" || status === "running");
  return (
    <span className={`sync-status-text sync-status-text--${canceling ? "canceling" : status}`}>
      {canceling ? "Canceling" : STATUS_LABELS[status]}
    </span>
  );
}

function Progress({
  progress,
  status,
  style,
  unit = "files",
}: {
  progress: JobProgress;
  status: JobStatus;
  style?: CSSProperties;
  unit?: "files" | "workouts";
}) {
  if (progress.total === 0 && ACTIVE_STATUSES.has(status) && !progress.totalKnown)
    return (
      <p className="sync-progress sync-progress--unknown" style={style}>
        {unit === "workouts" ? "Workout" : "File"} total not yet known.
      </p>
    );
  if (progress.total === 0)
    return ACTIVE_STATUSES.has(status) ? (
      <p className="sync-progress sync-progress--unknown" style={style}>
        No {unit} need processing.
      </p>
    ) : null;
  return (
    <div className="sync-progress" style={style}>
      <span>
        {progress.current} of {progress.total} {unit}
      </span>
      <progress value={Math.min(progress.current, progress.total)} max={progress.total} />
    </div>
  );
}

function Results({
  progress,
  results,
  status,
}: {
  progress: JobProgress;
  results?: JobDetail["results"];
  status: JobStatus;
}) {
  const rejectedHelpId = useId();
  const values = results ?? progress;
  const noData =
    progress.filesSkipped === 0 &&
    (values.filesSucceeded ?? 0) === 0 &&
    (values.filesFailed ?? 0) === 0 &&
    (values.workoutsCreated ?? 0) === 0 &&
    (values.workoutsUpdated ?? 0) === 0 &&
    (values.workoutsUnchanged ?? 0) === 0 &&
    (values.workoutsRejected ?? 0) === 0;
  if (noData)
    return status === "succeeded" || (progress.totalKnown && progress.total === 0) ? null : (
      <p className="sync-no-data">No files were processed.</p>
    );
  return (
    <dl className="result-counts result-counts--ingest">
      <div>
        <dt>Files Processed</dt>
        <dd className="sync-file-count">
          <span>
            {Math.max(
              0,
              (values.filesSucceeded ?? 0) +
                (values.filesFailed ?? 0) -
                (progress.uploadsFailed ?? 0),
            )}
          </span>{" "}
          <span className="sync-route-count">({progress.filesSkipped ?? 0} skipped)</span>
        </dd>
      </div>
      <div>
        <dt>Workouts Imported</dt>
        <dd className="sync-workout-count">
          <span>{values.workoutsCreated ?? 0}</span>
          {values.workoutsCreatedWithRoute != null && (
            <>
              {" "}
              <span className="sync-route-count">
                ({values.workoutsCreatedWithRoute}{" "}
                {values.workoutsCreatedWithRoute === 1 ? "route" : "routes"})
              </span>
            </>
          )}
        </dd>
      </div>
      <div>
        <dt>Workouts Unchanged</dt>
        <dd>{values.workoutsUnchanged ?? 0}</dd>
      </div>
      <div>
        <dt>Files Failed</dt>
        <dd>{values.filesFailed ?? 0}</dd>
      </div>
      <div>
        <dt>Workouts Updated</dt>
        <dd className="sync-workout-count">
          <span>{values.workoutsUpdated ?? 0}</span>
          {values.workoutsUpdatedWithRoute != null && (
            <>
              {" "}
              <span className="sync-route-count">
                ({values.workoutsUpdatedWithRoute}{" "}
                {values.workoutsUpdatedWithRoute === 1 ? "route" : "routes"})
              </span>
            </>
          )}
        </dd>
      </div>
      <div>
        <dt>Workouts Rejected</dt>
        <dd aria-describedby={rejectedHelpId}>{values.workoutsRejected ?? 0}</dd>
        <span id={rejectedHelpId} className="visually-hidden">
          Workout records skipped while their source file continued processing.
        </span>
      </div>
    </dl>
  );
}

function SyncActivity({
  job,
  canceling = false,
  sourceName,
}: {
  job: JobDetail;
  canceling?: boolean;
  sourceName?: string;
}) {
  const active = ACTIVE_STATUSES.has(job.status);
  const values = job.results ?? job.progress;
  const importType =
    job.operation === "manual-upload"
      ? "Upload"
      : job.trigger === "scheduled"
        ? "Automated sync"
        : "Manual sync";
  let message: string | undefined;
  if (active && (canceling || job.cancelRequested)) message = "Canceling...";
  else if (job.displayStatus === "abandoned")
    message = "Upload abandoned. Select the files again to start a new upload.";
  else if (
    job.operation === "manual-upload" &&
    (job.displayStatus ?? job.status) === "partially-succeeded"
  )
    message = "Some files could not be uploaded or imported.";
  else if (job.status === "succeeded" && (job.displayStatus ?? job.status) === "succeeded")
    message =
      (values.workoutsCreated ?? 0) + (values.workoutsUpdated ?? 0) === 0
        ? `${importType} completed, but no new data were imported.`
        : `${importType === "Upload" ? "Upload and import" : importType} completed successfully.`;
  else if (job.status === "queued") message = "Waiting for sync job to start.";
  else if (job.status === "running") {
    const activeChildren = job.children.filter((child) => ACTIVE_STATUSES.has(child.status));
    if (activeChildren.length > 0)
      return (
        <>
          {activeChildren.map((child) => (
            <SyncActivity
              key={child.id}
              job={child}
              sourceName={
                activeChildren.length > 1
                  ? (child.source?.displayName ?? "Source unavailable")
                  : undefined
              }
            />
          ))}
        </>
      );
    if (job.activity) message = ACTIVITY_LABELS[job.activity.phase];
  }
  if (!message) return null;
  const activity = job.activity;
  const routes =
    job.status === "running" &&
    !canceling &&
    !job.cancelRequested &&
    (activity?.phase === "analyzing-imported-routes" ||
      activity?.phase === "analyzing-existing-routes") &&
    activity.current != null;
  return (
    <div className="sync-no-data">
      <p role="status" aria-live="polite">
        {sourceName && `${sourceName}: `}
        {message}
      </p>
      {routes && (
        <p>
          Routes checked: {activity.current}
          {activity.total != null ? ` of ${activity.total}` : ""}
        </p>
      )}
    </div>
  );
}

function DeletionRunSummary({ job }: { job: JobDetail }) {
  let message: string | undefined;
  switch (job.status) {
    case "succeeded":
      message = "Workout deletion completed successfully.";
      break;
    case "canceled":
      message =
        job.progress.current > 0
          ? "Some workouts were not deleted due to cancellation."
          : "No workouts were deleted due to cancellation.";
      break;
    case "failed":
    case "partially-succeeded":
      message = "Workout deletion could not be completed.";
      break;
  }
  return (
    <div className="deletion-run-summary">
      <Progress progress={job.progress} status={job.status} unit="workouts" />
      {message && (
        <p className="sync-no-data" role="status" aria-live="polite">
          {message}
        </p>
      )}
    </div>
  );
}

function IngestRunSummary({ job, canceling = false }: { job: JobDetail; canceling?: boolean }) {
  return (
    <div className="ingest-run-summary">
      <Progress progress={job.progress} status={job.status} />
      <Results progress={job.progress} results={job.results} status={job.status} />
      <SyncActivity job={job} canceling={canceling} />
    </div>
  );
}

function ordinal(value: number) {
  const words = [
    "",
    "First",
    "Second",
    "Third",
    "Fourth",
    "Fifth",
    "Sixth",
    "Seventh",
    "Eighth",
    "Ninth",
    "Tenth",
  ];
  if (words[value]) return words[value];
  const remainder = value % 100;
  const suffix =
    remainder >= 11 && remainder <= 13
      ? "th"
      : value % 10 === 1
        ? "st"
        : value % 10 === 2
          ? "nd"
          : value % 10 === 3
            ? "rd"
            : "th";
  return `${value}${suffix}`;
}

function HistoryFilter({
  label,
  value,
  allLabel,
  options,
  onChange,
}: {
  label: string;
  value: string;
  allLabel: string;
  options: ReadonlyArray<readonly [string, string]>;
  onChange: (value: string) => void;
}) {
  const selectedLabel = options.find(([option]) => option === value)?.[1] ?? allLabel;
  const trigger = useRef<HTMLButtonElement>(null);
  const anchor = useRef({
    contextElement: undefined as Element | undefined,
    getBoundingClientRect() {
      return trigger.current?.closest(".history-filters")?.getBoundingClientRect() ?? new DOMRect();
    },
  });
  const choices = [["", allLabel], ...options] as const;
  return (
    <LabeledDropdown
      label={label}
      value={selectedLabel}
      ariaLabel={`Filter by ${label.toLowerCase()}`}
      menuLabel={`${label} filter`}
      triggerClassName="history-filter-trigger"
      contentClassName="history-filter-menu"
      anchorRef={anchor}
      modal={false}
      focusCurrentOnPointer
      loop
      triggerRef={(node) => {
        trigger.current = node;
        anchor.current.contextElement = node?.closest(".history-filters") ?? undefined;
      }}
    >
      <DropdownMenu.RadioGroup value={value}>
        {choices.map(([option, optionLabel]) => (
          <LabeledDropdownItem
            key={option}
            radioValue={option}
            current={value === option}
            textValue={optionLabel}
            className="history-filter-option"
            onSelect={() => {
              if (value !== option) onChange(option);
            }}
          >
            {optionLabel}
          </LabeledDropdownItem>
        ))}
      </DropdownMenu.RadioGroup>
    </LabeledDropdown>
  );
}

function QueryError({ copy, retry }: { copy: string; retry: () => void }) {
  return (
    <div className="sync-query-error" role="alert">
      <span className="content-state-message">{copy}</span>
      <button type="button" className="secondary" onClick={retry}>
        Try again
      </button>
    </div>
  );
}

type ArtifactKind = "files" | "events" | "logs";

function ArtifactDisclosure({
  jobId,
  kind,
  preferences,
  filesFailed = 0,
  jobStatus,
  active = true,
}: {
  jobId: string;
  kind: ArtifactKind;
  preferences: Preferences;
  filesFailed?: number;
  jobStatus?: JobStatus;
  active?: boolean;
}) {
  const tabVisible = useTabActive();
  const tabActive = tabVisible && active;
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const artifactPageSize = tableVisibleRowLimit(preferences.pageSize);
  const [paging, setPaging] = useState({ page: 1, pageSize: artifactPageSize });
  const page = paging.pageSize === artifactPageSize ? paging.page : 1;
  const setPage = (next: number) => setPaging({ page: next, pageSize: artifactPageSize });
  const [showFailuresOnly, setShowFailuresOnly] = useState(false);
  const [inventoryFailures, setInventoryFailures] = useState<{ jobId: string; count: number }>();
  const availableFailures =
    inventoryFailures?.jobId === jobId ? inventoryFailures.count : filesFailed;
  const failuresOnly = kind === "files" && availableFailures > 0 && showFailuresOnly;
  const failuresFilterRef = useRef<HTMLInputElement>(null);
  const [retainedPage, setRetainedPage] = useState<{
    page: number;
    failuresOnly: boolean;
    pageSize: number;
    data: JobFileList | JobEventList | JobLogList;
  }>();
  const resultsRef = useRef<HTMLDivElement>(null);
  const paginationRef = useRef<HTMLElement>(null);
  const fullPageHeight = useRef(0);
  const pendingScroll = useRef<
    (ContentScrollPosition & { page: number; paginationTop?: number; restore: boolean }) | undefined
  >(undefined);
  const [resultsMinHeight, setResultsMinHeight] = useState<number>();
  useLayoutEffect(() => {
    setPaging((previous) =>
      previous.pageSize === artifactPageSize ? previous : { page: 1, pageSize: artifactPageSize },
    );
    fullPageHeight.current = 0;
    pendingScroll.current = undefined;
    setResultsMinHeight(undefined);
    setRetainedPage(undefined);
  }, [artifactPageSize]);
  const label = kind[0].toUpperCase() + kind.slice(1);
  const query = useQuery({
    queryKey: [
      ...(failuresOnly
        ? ["job-artifacts", jobId, kind, page, "failures-only"]
        : ["job-artifacts", jobId, kind, page]),
      ...(artifactPageSize === 10 ? ["rows-10"] : []),
    ],
    queryFn: ({ signal }) =>
      api<JobFileList | JobEventList | JobLogList>(
        `/api/jobs/${encodeURIComponent(jobId)}/${kind}?page=${page}&pageSize=${artifactPageSize}${failuresOnly ? "&failuresOnly=true" : ""}`,
        { signal },
      ),
    enabled: tabActive && open,
    placeholderData: (previousData, previousQuery) => {
      const key = previousQuery?.queryKey;
      return key?.[0] === "job-artifacts" &&
        key[1] === jobId &&
        key[2] === kind &&
        key.includes("rows-10") === (artifactPageSize === 10) &&
        key[3] !== page &&
        (key[4] === "failures-only") === failuresOnly
        ? previousData
        : undefined;
    },
  });
  const retainedData =
    retainedPage?.page === page &&
    retainedPage.failuresOnly === failuresOnly &&
    retainedPage.pageSize === artifactPageSize
      ? retainedPage.data
      : undefined;
  // Keep visible rows until a cached final page can shrink and anchor together.
  const data =
    retainedData &&
    (query.isFetching || query.isError) &&
    query.data?.pagination.page === page &&
    (query.data.pagination.totalPages === 0 ||
      (page === query.data.pagination.totalPages &&
        query.data.items.length < query.data.pagination.pageSize))
      ? retainedData
      : (query.data ?? retainedData);

  useLayoutEffect(() => {
    if (
      kind === "files" &&
      !query.isPlaceholderData &&
      query.data &&
      "failureCount" in query.data &&
      query.data.failureCount !== undefined
    )
      setInventoryFailures({ jobId, count: query.data.failureCount });
  }, [kind, jobId, query.data, query.isPlaceholderData]);

  function changeFailures(next: boolean) {
    changePage(1);
    setRetainedPage(undefined);
    fullPageHeight.current = 0;
    setShowFailuresOnly(next);
  }
  useKeyboardShortcut("job-files", failuresFilterRef, () => {
    if (kind !== "files" || !open || !tabActive || availableFailures === 0) return false;
    changeFailures(!failuresOnly);
    return true;
  });

  useLayoutEffect(
    () => () => {
      pendingScroll.current = undefined;
    },
    [],
  );

  useLayoutEffect(() => {
    if (!tabActive || !open) return;
    const stopRestoring = () => {
      if (pendingScroll.current) pendingScroll.current.restore = false;
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || target.closest("input, textarea, select"))
      )
        return;
      if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(event.key)) {
        if (event.key === " " && target instanceof HTMLElement && target.closest("button")) return;
        stopRestoring();
      }
    };
    window.addEventListener("wheel", stopRestoring, { passive: true });
    window.addEventListener("touchmove", stopRestoring, { passive: true });
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("wheel", stopRestoring);
      window.removeEventListener("touchmove", stopRestoring);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [tabActive, open]);

  function reserveHeight() {
    const height = resultsRef.current?.getBoundingClientRect().height;
    if (height) setResultsMinHeight((previous) => Math.max(previous ?? 0, height));
  }

  function refreshActiveRun() {
    if (kind === "files" && jobStatus && ACTIVE_STATUSES.has(jobStatus))
      void queryClient.invalidateQueries({ queryKey: ["job", jobId], exact: true });
  }

  function changePage(nextPage: number) {
    const pagination = paginationRef.current?.getBoundingClientRect();
    pendingScroll.current = {
      page: nextPage,
      ...captureContentScroll(resultsRef.current),
      paginationTop: pagination?.height ? pagination.top : undefined,
      restore: true,
    };
    reserveHeight();
    if (data) setRetainedPage({ page: nextPage, failuresOnly, data, pageSize: artifactPageSize });
    setPage(nextPage);
    refreshActiveRun();
  }

  function close() {
    pendingScroll.current = undefined;
    fullPageHeight.current = 0;
    setResultsMinHeight(undefined);
    setRetainedPage(undefined);
    setShowFailuresOnly(false);
    if (failuresOnly) setPage(1);
    setOpen(false);
  }

  useLayoutEffect(() => {
    if (tabVisible) return;
    pendingScroll.current = undefined;
    if (kind !== "files") close();
  }, [tabVisible, kind]);

  useLayoutEffect(() => {
    if (
      !tabActive ||
      !open ||
      query.isPlaceholderData ||
      !query.isSuccess ||
      query.data.pagination.page !== page
    )
      return;
    const loaded = query.data;
    const finalPartial =
      loaded.pagination.totalPages === 0 ||
      (loaded.pagination.page === loaded.pagination.totalPages &&
        loaded.items.length < loaded.pagination.pageSize);
    // Cached full pages need immediate anchoring; shrinking waits for fresh data.
    if (finalPartial && query.isFetching) return;
    if (!finalPartial) {
      // Measure the rows, not the wrapper's reserved height from the previous filter.
      fullPageHeight.current = Math.max(
        fullPageHeight.current,
        resultsRef.current?.querySelector(".artifact-list")?.getBoundingClientRect().height ?? 0,
      );
    }
    setRetainedPage(undefined);
    const pending = pendingScroll.current;
    if (!pending || pending.page !== page) return;
    setResultsMinHeight(finalPartial ? undefined : fullPageHeight.current || undefined);
    const frame = window.requestAnimationFrame(() => {
      if (pendingScroll.current !== pending) return;
      if (!query.isFetching) pendingScroll.current = undefined;
      if (!pending.restore) return;
      const pagination = paginationRef.current?.getBoundingClientRect();
      const y =
        pending.paginationTop !== undefined && pagination?.height
          ? currentContentScroll(pending).y + pagination.top - pending.paginationTop
          : pending.y;
      restoreContentScroll(pending, y);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [
    tabActive,
    open,
    page,
    query.data,
    query.isFetching,
    query.isPlaceholderData,
    query.isSuccess,
  ]);

  function escape(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") close();
  }
  return (
    <div className="artifact-disclosure" onKeyDown={escape} data-paging-region>
      <button
        type="button"
        className="artifact-trigger"
        aria-expanded={open}
        onClick={() => {
          if (open) close();
          else {
            setOpen(true);
            refreshActiveRun();
          }
        }}
      >
        {label}
        <DisclosureChevron open={open} size="compact" />
      </button>
      {open && (
        <div className="artifact-panel" aria-busy={query.isFetching}>
          <div
            className="artifact-results"
            ref={resultsRef}
            style={resultsMinHeight ? { minHeight: resultsMinHeight } : undefined}
          >
            {query.isPending && !data && (
              <p className="content-state-message content-state-message--centered" role="status">
                Loading {kind}...
              </p>
            )}
            {query.isError && (
              <QueryError
                copy={`${label} are unavailable.`}
                retry={() => {
                  reserveHeight();
                  void query.refetch();
                }}
              />
            )}
            {data && data.items.length === 0 && (
              <p className="content-state-message content-state-message--centered">
                No {failuresOnly ? "failed files" : kind} recorded.
              </p>
            )}
            {data && kind === "files" && (
              <ul className="artifact-list">
                {(data as JobFileList).items.map((file) => (
                  <li key={file.id}>
                    <strong>{file.basename}</strong>
                    <span>
                      {file.uploadOrdinal !== undefined
                        ? "Browser uploads"
                        : (file.source?.displayName ?? "Unknown source")}{" "}
                      |{" "}
                      {(
                        {
                          "upload-pending": "waiting for upload",
                          "processing-pending": "waiting for processing",
                        } as Record<string, string>
                      )[file.state] ?? file.state.replaceAll("-", " ")}
                    </span>
                    <span>{file.sizeBytes.toLocaleString()} bytes</span>
                    {file.failureSummary && (
                      <span className="failure-copy">
                        <FailureSummary text={file.failureSummary} />
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {data && kind !== "files" && (
              <ul className="artifact-list">
                {(data.items as Array<JobEvent | JobLog>).map((item) => (
                  <li key={item.id}>
                    <strong>
                      {item.severity}: {item.message}
                    </strong>
                    <span>
                      {dateTime(item.createdAt, preferences)} | {item.code}
                    </span>
                    {Object.keys(item.fields).length > 0 && (
                      <dl className="safe-fields">
                        {Object.entries(item.fields).map(([key, value]) => (
                          <div key={key}>
                            <dt>{key}</dt>
                            <dd>{value}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {(kind === "files" || (data && data.pagination.totalPages > 1)) && (
            <PageNavigation
              className={kind === "files" ? "artifact-files-pagination" : ""}
              label={`${label} pages`}
              ref={paginationRef}
              value={data?.pagination ?? { page, totalPages: 0 }}
              busy={query.isFetching}
              unavailable={!data || (!query.isFetching && data.pagination.page !== page)}
              onPage={changePage}
            >
              {kind === "files" && (
                <label className="artifact-failures-filter">
                  <input
                    ref={failuresFilterRef}
                    className="inline-checkbox"
                    type="checkbox"
                    checked={failuresOnly}
                    disabled={availableFailures === 0}
                    aria-keyshortcuts="F"
                    onChange={(event) => {
                      changeFailures(event.target.checked);
                    }}
                  />
                  Show failures only
                </label>
              )}
            </PageNavigation>
          )}
        </div>
      )}
    </div>
  );
}

function JobHistoryActions({
  job,
  surface,
  enabled,
  busy,
  blockedRetry,
  onView,
  onCancel,
  onRetry,
}: {
  job: JobSummary;
  surface: TableActionMenuSurface;
  enabled: boolean;
  busy: boolean;
  blockedRetry: { jobId: string; reason: RetryUnavailableReason; dataUpdateCount: number } | null;
  onView: (id: string) => void;
  onCancel: (job: JobDetail) => void;
  onRetry: (job: JobDetail) => void;
}) {
  const [requested, setRequested] = useState(false),
    [prepared, setPrepared] = useState<
      { job: JobDetail; policy: ReturnType<typeof jobActionPolicy> } | { error: true }
    >(),
    trigger = useRef<HTMLButtonElement>(null),
    client = useQueryClient();
  const version = useRef(0),
    available = useRef(enabled && !busy);
  available.current = enabled && !busy;
  function close() {
    version.current++;
    setRequested(false);
    setPrepared(undefined);
  }
  async function prepare() {
    if (!available.current) return;
    const current = ++version.current;
    setRequested(true);
    setPrepared(undefined);
    try {
      const detail = await client.fetchQuery({
        queryKey: ["job", job.id],
        staleTime: 0,
        retry: false,
        queryFn: async ({ signal }) => {
          const result = await api<JobDetail>(`/api/jobs/${encodeURIComponent(job.id)}`, {
            signal,
          });
          if (result.id !== job.id) throw new Error("Run identity changed");
          return result;
        },
      });
      if (current !== version.current || !available.current) return;
      const count = client.getQueryState(["job", job.id])?.dataUpdateCount ?? 0;
      const blocked =
        blockedRetry?.jobId === job.id &&
        (!detail.retryEligibility || count <= blockedRetry.dataUpdateCount)
          ? blockedRetry.reason
          : undefined;
      setPrepared({ job: detail, policy: jobActionPolicy(detail, blocked) });
    } catch {
      if (current === version.current && available.current) setPrepared({ error: true });
    }
  }
  useEffect(() => {
    if (!enabled || busy) close();
  }, [enabled, busy]);
  useEffect(
    () => () => {
      version.current++;
    },
    [],
  );
  useEffect(() => {
    if (!requested || prepared) return;
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    };
    window.addEventListener("keydown", escape, true);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("keydown", escape, true);
      window.removeEventListener("blur", close);
    };
  }, [requested, prepared]);
  const action = prepared && "job" in prepared ? prepared : undefined;
  return (
    <span
      className="history-action-control"
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <TableActionMenuRoot
        open={requested && enabled && Boolean(prepared)}
        pendingOpen={requested && enabled && !busy && !prepared}
        onOpenChange={(open) => {
          if (open) void prepare();
          else close();
        }}
      >
        <TableActionMenuTrigger
          ref={trigger}
          className="data-table-action-trigger"
          disabled={!enabled || busy}
          aria-busy={requested && !prepared}
          aria-label={`Actions for ${historyOperation(job)} ${job.id.slice(0, 8)} on ${job.startedAt ?? job.createdAt}`}
        >
          <span aria-hidden="true">...</span>
        </TableActionMenuTrigger>
        <DropdownMenu.Portal>
          <TableActionMenuContent
            surface={surface}
            className="history-action-menu"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              if (trigger.current?.isConnected && enabled) {
                const target = trigger.current.disabled
                  ? trigger.current.closest<HTMLElement>(".history-job-row,.history-job-card")
                  : trigger.current;
                target?.focus({ preventScroll: true });
              }
            }}
          >
            <DropdownMenu.Item onSelect={() => onView(job.id)}>View detail</DropdownMenu.Item>
            {((prepared && "error" in prepared) ||
              action?.policy.cancel ||
              action?.policy.retry) && <DropdownMenu.Separator />}
            {prepared && "error" in prepared && (
              <DropdownMenu.Item
                onSelect={(event) => {
                  event.preventDefault();
                  void prepare();
                }}
              >
                Reload actions
              </DropdownMenu.Item>
            )}
            {action?.policy.cancel && (
              <DropdownMenu.Item
                className="danger-item"
                disabled={busy || action.job.cancelRequested}
                onSelect={() => onCancel(action.job)}
              >
                {action.job.operation === "workout-deletion"
                  ? "Cancel deletion"
                  : action.job.cancelRequested
                    ? "Canceling..."
                    : "Cancel run"}
              </DropdownMenu.Item>
            )}
            {action?.policy.retry && (
              <DropdownMenu.Item
                disabled={busy || action.policy.retryDisabled}
                onSelect={() => onRetry(action.job)}
              >
                {action.policy.retryLabel}
              </DropdownMenu.Item>
            )}
          </TableActionMenuContent>
        </DropdownMenu.Portal>
      </TableActionMenuRoot>
    </span>
  );
}

function JobHistoryBulkActions({
  jobs,
  surface,
  scope,
  enabled,
  busy,
  blockedRetry,
  onRun,
}: {
  jobs: JobSummary[];
  surface: TableActionMenuSurface;
  scope: string;
  enabled: boolean;
  busy: boolean;
  blockedRetry: BlockedJobRetry | null;
  onRun: (command: HistoryCommand, targets: JobDetail[]) => void;
}) {
  const client = useQueryClient(),
    trigger = useRef<HTMLButtonElement>(null);
  const [requested, setRequested] = useState(false);
  const [prepared, setPrepared] = useState<{
    retry: JobDetail[];
    cancel: JobDetail[];
    failed: boolean;
  }>();
  const version = useRef(0),
    available = useRef(enabled && !busy);
  available.current = enabled && !busy;
  function close() {
    version.current++;
    setRequested(false);
    setPrepared(undefined);
  }
  async function prepare() {
    if (!available.current) return;
    const current = ++version.current;
    setRequested(true);
    setPrepared(undefined);
    const candidates = [
      ...new Map(
        jobs
          .filter(
            (job) => historyCommandStatus(job, "retry") || historyCommandStatus(job, "cancel"),
          )
          .map((job) => [job.id, job]),
      ).values(),
    ];
    const result: { retry: JobDetail[]; cancel: JobDetail[]; failed: boolean } = {
      retry: [],
      cancel: [],
      failed: false,
    };
    let next = 0;
    // Bound detail lookups; command submissions themselves remain sequential.
    await Promise.all(
      Array.from({ length: Math.min(4, candidates.length) }, async () => {
        while (current === version.current && available.current && next < candidates.length) {
          const summary = candidates[next++];
          try {
            const job = await client.fetchQuery({
              queryKey: ["job", summary.id],
              staleTime: 0,
              retry: false,
              queryFn: async ({ signal }) => {
                const value = await api<JobDetail>(`/api/jobs/${encodeURIComponent(summary.id)}`, {
                  signal,
                });
                if (value.id !== summary.id) throw new Error("Run identity changed");
                return value;
              },
            });
            if (current !== version.current || !available.current) return;
            const count = client.getQueryState(["job", job.id])?.dataUpdateCount ?? 0;
            const blocked =
              blockedRetry?.jobId === job.id &&
              (!job.retryEligibility || count <= blockedRetry.dataUpdateCount)
                ? blockedRetry.reason
                : undefined;
            const policy = jobActionPolicy(job, blocked);
            if (
              historyCommandStatus(summary, "retry") &&
              historyCommandStatus(job, "retry") &&
              policy.retry &&
              !policy.retryDisabled
            )
              result.retry.push(job);
            if (
              historyCommandStatus(summary, "cancel") &&
              historyCommandStatus(job, "cancel") &&
              policy.cancel &&
              !job.cancelRequested
            )
              result.cancel.push(job);
          } catch {
            result.failed = true;
          }
        }
      }),
    );
    const order = new Map(candidates.map((job, index) => [job.id, index]));
    result.retry.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
    result.cancel.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
    if (current === version.current && available.current) setPrepared(result);
  }
  useEffect(() => {
    close();
  }, [enabled, busy, scope]);
  useEffect(
    () => () => {
      version.current++;
    },
    [],
  );
  useEffect(() => {
    if (!requested || prepared) return;
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    };
    window.addEventListener("keydown", escape, true);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("keydown", escape, true);
      window.removeEventListener("blur", close);
    };
  }, [requested, prepared]);
  return (
    <span
      className="history-action-control"
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <TableActionMenuRoot
        open={requested && enabled && Boolean(prepared)}
        pendingOpen={requested && enabled && !busy && !prepared}
        onOpenChange={(open) => {
          if (open) void prepare();
          else close();
        }}
      >
        <TableActionMenuTrigger
          ref={trigger}
          className="data-table-action-trigger"
          disabled={!enabled || busy}
          aria-busy={requested && !prepared}
          aria-label="Task history actions"
        >
          <span aria-hidden="true">...</span>
        </TableActionMenuTrigger>
        <DropdownMenu.Portal>
          <TableActionMenuContent
            surface={surface}
            className="history-action-menu"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              if (trigger.current?.isConnected && enabled) {
                const target = trigger.current.disabled
                  ? trigger.current.closest<HTMLElement>(".history-section")
                  : trigger.current;
                target?.focus({ preventScroll: true });
              }
            }}
          >
            <DropdownMenu.Label className="history-action-menu-label">
              Jobs on this page only
            </DropdownMenu.Label>
            <DropdownMenu.Item
              disabled={busy || !prepared?.retry.length || prepared.failed}
              onSelect={() => {
                if (prepared) onRun("retry", prepared.retry);
              }}
            >
              Retry (partially) failed jobs
            </DropdownMenu.Item>
            <DropdownMenu.Item
              className="danger-item"
              disabled={busy || !prepared?.cancel.length || prepared.failed}
              onSelect={() => {
                if (prepared) onRun("cancel", prepared.cancel);
              }}
            >
              Cancel running/queued jobs
            </DropdownMenu.Item>
            {prepared?.failed && (
              <>
                <DropdownMenu.Separator />
                <DropdownMenu.Item
                  onSelect={(event) => {
                    event.preventDefault();
                    void prepare();
                  }}
                >
                  Reload actions
                </DropdownMenu.Item>
              </>
            )}
          </TableActionMenuContent>
        </DropdownMenu.Portal>
      </TableActionMenuRoot>
    </span>
  );
}

function coverageRunCreationTime(value?: string) {
  const milliseconds = Date.parse(value ?? "");
  if (!Number.isFinite(milliseconds)) return undefined;
  // Normalize offsets while retaining the API's sub-millisecond timestamp precision.
  const fraction = value?.match(/\.(\d+)(?:Z|[+-]\d{2}:\d{2})$/)?.[1] ?? "";
  return new Date(milliseconds).toISOString().replace(/Z$/, "") + fraction.slice(3).padEnd(6, "0");
}

function useCurrentCoverageJobIds(ids: string[], history: JobSummary[], active: boolean) {
  const client = useQueryClient();
  const tabActive = useTabActive();
  const uniqueIds = [...new Set(ids)];
  const known = new Map(
    uniqueIds.map((id) => {
      const job =
        history.find((item) => item.id === id) ?? client.getQueryData<JobDetail>(["job", id]);
      return [id, coverageRunCreationTime(job?.createdAt)];
    }),
  );
  const timestamps = useQueries({
    queries: uniqueIds.map((id) => ({
      // Cache only immutable chronology, without merging replacement status into job snapshots.
      queryKey: ["coverage-run-created-at", id],
      queryFn: async ({ signal }: { signal: AbortSignal }) => {
        const job = await api<JobDetail>(`/api/jobs/${encodeURIComponent(id)}`, { signal });
        const createdAt = coverageRunCreationTime(job.createdAt);
        if (job.id !== id || createdAt === undefined)
          throw new Error("Coverage run creation time is unavailable");
        return createdAt;
      },
      initialData: known.get(id),
      enabled: tabActive && active && uniqueIds.length > 1 && known.get(id) === undefined,
      staleTime: Infinity,
      retry: false,
    })),
  });
  const createdAt = new Map(
    uniqueIds.map((id, index) => [id, known.get(id) ?? timestamps[index].data ?? "~"]),
  );
  // Supersession follows parent creation, not worker start/finish order. Unknown dates sort last.
  return uniqueIds.sort((a, b) => {
    const left = createdAt.get(a)!,
      right = createdAt.get(b)!;
    return left < right ? -1 : left > right ? 1 : a < b ? -1 : a > b ? 1 : 0;
  });
}

function JobDetailCard({
  job,
  history,
  preferences,
  busy,
  onCancel,
  onRetry,
  onSelectJob,
  blockedRetryReason,
  commandPending = false,
  readOnly = false,
  suspendArtifacts = false,
  onShowWorkoutOnMap,
}: {
  job: JobDetail;
  history: JobSummary[];
  preferences: Preferences;
  busy: "cancel" | "retry" | null;
  onCancel: () => void;
  onRetry: () => void;
  onSelectJob: (jobId: string) => void;
  blockedRetryReason?: RetryUnavailableReason;
  commandPending?: boolean;
  readOnly?: boolean;
  suspendArtifacts?: boolean;
  onShowWorkoutOnMap: (target: MapWorkoutTarget) => void;
}) {
  const deletion = job.operation === "workout-deletion";
  const coverage = job.operation === "coverage-update";
  const upload = job.operation === "manual-upload";
  const retryEligibility = coverage ? job.retryEligibility : undefined;
  const superseded = coverage && job.displayStatus === "superseded";
  const policy = jobActionPolicy(job, blockedRetryReason);
  const canCancel = policy.cancel;
  const retryBlocked = policy.retryDisabled;
  const retryReason =
    blockedRetryReason ?? retryEligibility?.reason ?? (superseded ? "already-current" : undefined);
  const alreadyCurrent = retryReason === "already-current";
  const latestRetryJobId = retryReason === "not-latest" ? job.latestRetryJobId : undefined;
  const currentCoverageJobIds = useCurrentCoverageJobIds(
    retryEligibility?.currentCoverageJobIds ?? [],
    history,
    !readOnly && !suspendArtifacts,
  );
  const currentCoverageLinks = currentCoverageJobIds.map((id, index) => (
    <Fragment key={id}>
      {index > 0 ? ", " : ""}
      <a
        href={`/data-sync/jobs/${id}`}
        aria-label={`View current Coverage run ${id.slice(0, 8).toUpperCase()}`}
        onClick={(event) => {
          event.preventDefault();
          onSelectJob(id);
        }}
      >
        {id.slice(0, 8).toUpperCase()}
      </a>
    </Fragment>
  ));
  const retryExplanationId = useId();
  const waitingAfterStart = coverage && job.status === "queued" && Boolean(job.startedAt);
  return (
    <article
      className={`sync-card job-detail-card${deletion ? " job-detail-card--deletion" : ""}`}
      inert={readOnly}
    >
      <div className="sync-card-heading">
        <div>
          <p className="card-kicker">Job {job.id.slice(0, 8)}</p>
          <h2>{deletion ? "Workout deletion" : coverage ? "Coverage update" : "Run detail"}</h2>
        </div>
        <StatusBadge
          status={job.status}
          displayStatus={job.displayStatus}
          cancelRequested={job.cancelRequested}
        />
      </div>
      <dl className="job-metadata">
        <div>
          <dt>{deletion || coverage ? "Operation" : "Trigger"}</dt>
          <dd>
            {deletion
              ? "Workout deletion"
              : coverage
                ? "Coverage update"
                : job.trigger === "manual"
                  ? "Manual"
                  : "Scheduled"}
          </dd>
        </div>
        <div>
          <dt>{deletion ? "Workouts" : upload ? "Files" : coverage ? "Routes" : "Sources"}</dt>
          <dd>
            {deletion || upload
              ? job.progress.total
              : coverage
                ? (job.routeStats?.total ?? job.children.length)
                : job.children.length || (job.source ? 1 : 0)}
          </dd>
        </div>
        <div>
          <dt>Queued</dt>
          <dd>{dateTime(job.createdAt, preferences)}</dd>
        </div>
        {coverage && job.coverage && (
          <div>
            <dt>Regions</dt>
            <dd>
              {[
                ...new Set(
                  job.coverage.regionIds?.length ? job.coverage.regionIds : [job.coverage.regionId],
                ),
              ].join(", ")}
            </dd>
          </div>
        )}
        <div>
          <dt>{coverage ? "First started" : "Started"}</dt>
          <dd>{dateTime(job.startedAt, preferences)}</dd>
        </div>
        {waitingAfterStart && (
          <div>
            <dt>Waiting since</dt>
            <dd>{dateTime(job.updatedAt, preferences)}</dd>
          </div>
        )}
        <div>
          <dt>Finished</dt>
          <dd>{dateTime(job.terminalAt, preferences)}</dd>
        </div>
        {job.retryRootJobId && job.retryOrdinal != null && job.retryOrdinal > 1 ? (
          <div>
            <dt>
              Retry of job{" "}
              <a
                href={`/data-sync/jobs/${job.retryRootJobId}`}
                onClick={(event) => {
                  event.preventDefault();
                  onSelectJob(job.retryRootJobId!);
                }}
              >
                {job.retryRootJobId.slice(0, 8)}
              </a>
            </dt>
            <dd className="retry-ordinal">
              <span>{ordinal(job.retryOrdinal)}</span>
              {job.retryOrdinal > 1 && job.retryOfJobId && (
                <small className="retry-previous">
                  |&nbsp; view{" "}
                  <a
                    href={`/data-sync/jobs/${job.retryOfJobId}`}
                    onClick={(event) => {
                      event.preventDefault();
                      onSelectJob(job.retryOfJobId!);
                    }}
                  >
                    {ordinal(job.retryOrdinal - 1).toLowerCase()}
                  </a>
                </small>
              )}
            </dd>
          </div>
        ) : (
          job.latestRetryJobId && (
            <div>
              <dt>
                Retry by job{" "}
                <a
                  href={`/data-sync/jobs/${job.latestRetryJobId}`}
                  onClick={(event) => {
                    event.preventDefault();
                    onSelectJob(job.latestRetryJobId!);
                  }}
                >
                  {job.latestRetryJobId.slice(0, 8)}
                </a>
              </dt>
              <dd className="visually-hidden">Latest retry in chain</dd>
            </div>
          )
        )}
      </dl>
      {deletion ? (
        <DeletionRunSummary job={job} />
      ) : coverage ? (
        <div className="coverage-run-summary">
          <CoverageProgress job={job} />
          <CoverageResults job={job} />
        </div>
      ) : (
        <IngestRunSummary job={job} canceling={busy === "cancel"} />
      )}
      {!coverage && job.failureSummary && (
        <p className="failure-copy">
          <strong>Run issue:</strong> <FailureSummary text={job.failureSummary} />
        </p>
      )}
      {retryBlocked && (
        <div
          className="sync-feedback"
          role="note"
          aria-label="Retry availability"
          id={retryExplanationId}
        >
          <strong>
            {alreadyCurrent || retryReason === "superseded"
              ? "No retry needed. "
              : retryReason === "not-latest"
                ? "Retry unavailable"
                : "Retry unavailable. "}
          </strong>
          {alreadyCurrent ? (
            currentCoverageJobIds.length > 0 ? (
              <>
                All failed routes in this run now have up-to-date coverage from{" "}
                {currentCoverageJobIds.length === 1
                  ? "a later, successful run"
                  : "later, successful runs"}
                : {currentCoverageLinks}
              </>
            ) : (
              RETRY_EXPLANATIONS["already-current"]
            )
          ) : retryReason === "superseded" ? (
            <>
              {RETRY_EXPLANATIONS.superseded.replace(/\.$/, "")}
              {currentCoverageJobIds.length > 0 ? <>: {currentCoverageLinks}</> : "."}
            </>
          ) : retryReason === "not-latest" ? (
            <>
              —a newer retry exists. Open the latest attempt in this chain
              {latestRetryJobId ? (
                <>
                  :{" "}
                  <a
                    href={`/data-sync/jobs/${latestRetryJobId}`}
                    onClick={(event) => {
                      event.preventDefault();
                      onSelectJob(latestRetryJobId);
                    }}
                  >
                    {latestRetryJobId.slice(0, 8).toUpperCase()}
                  </a>
                </>
              ) : (
                "."
              )}
            </>
          ) : (
            (RETRY_EXPLANATIONS[retryReason as keyof typeof RETRY_EXPLANATIONS] ??
            "Review the refreshed run details for retry availability.")
          )}
        </div>
      )}
      {!retryBlocked && currentCoverageJobIds.length > 0 && (
        <p className="sync-no-data">Current Coverage runs: {currentCoverageLinks}</p>
      )}
      {job.children.length > 0 && (
        <section className="source-runs" aria-labelledby="source-runs-heading">
          <h3 id="source-runs-heading">{coverage ? "Route runs" : "Source runs"}</h3>
          {job.children.map((child) => (
            <article
              key={child.id}
              className={`source-run${coverage ? " coverage-route-run" : ""}`}
              style={
                coverage
                  ? ({
                      "--coverage-region-rows": child.coverageRoute?.targetGenerations.length ?? 0,
                    } as CSSProperties)
                  : undefined
              }
            >
              {coverage ? (
                <div className="coverage-route-run-heading">
                  <div className="coverage-route-title">
                    {child.coverageDeletedWorkout ? (
                      <strong>Workout deleted</strong>
                    ) : child.coverageRoute ? (
                      <a
                        className="coverage-route-reference"
                        href={`/map?workoutId=${encodeURIComponent(child.coverageRoute.workoutId)}`}
                        onClick={(event) => {
                          event.preventDefault();
                          onShowWorkoutOnMap(child.coverageRoute!);
                        }}
                      >
                        <strong>{child.coverageRoute.workoutType}</strong>{" "}
                        <span>
                          (
                          {child.coverageRoute.localStartDate
                            ? calendarDate(child.coverageRoute.localStartDate)
                            : dateTime(child.coverageRoute.startedAt, preferences)}
                          )
                        </span>
                      </a>
                    ) : (
                      <strong>Workout unavailable</strong>
                    )}
                  </div>
                  {!child.coverageDeletedWorkout && child.coverageRoute && (
                    <div className="coverage-generation-block">
                      {/* A hidden caption shifts the inline table's exported baseline. */}
                      <table className="coverage-generation-list" aria-label="OSM generations">
                        <tbody>
                          {child.coverageRoute.targetGenerations.map((generation) => (
                            <tr key={`${generation.regionId}-${generation.generation}`}>
                              <td>{generation.regionId}</td>
                              <td className={generation.latest ? "is-latest" : undefined}>
                                {generation.regionalGeneration ?? "\u2014"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  <StatusBadge status={child.status} cancelRequested={child.cancelRequested} />
                </div>
              ) : (
                <div className="source-run-heading">
                  <div>
                    <strong>{child.source?.displayName ?? "Source unavailable"}</strong>{" "}
                    <span>
                      ({child.source ? sourceType(child.source.sourceType) : "Type unavailable"})
                    </span>
                  </div>
                  <StatusBadge
                    status={child.status}
                    displayStatus={child.displayStatus}
                    cancelRequested={child.cancelRequested}
                  />
                </div>
              )}
              {coverage ? (
                <p className="sync-no-data">
                  {child.coverageDeletedWorkout
                    ? `${child.coverageDeletedWorkout.workoutType} (${calendarDate(child.coverageDeletedWorkout.localStartDate)})`
                    : (child.coverageRoute?.resultOutcome
                        ?.replaceAll("-", " ")
                        .replace(/^./, (letter) => letter.toUpperCase()) ??
                      (ACTIVE_STATUSES.has(child.status) ? "Processing" : "No result"))}
                  {!child.coverageDeletedWorkout &&
                  child.coverageRoute?.durationMilliseconds != null
                    ? ` | ${child.coverageRoute.durationMilliseconds.toLocaleString()} ms`
                    : ""}
                </p>
              ) : (
                <IngestRunSummary
                  job={child}
                  canceling={busy === "cancel" || job.cancelRequested}
                />
              )}
              {child.failureSummary && (
                <p className="failure-copy">
                  <FailureSummary text={child.failureSummary} />
                </p>
              )}
            </article>
          ))}
        </section>
      )}
      {(canCancel || policy.retry) && (
        <div className="job-actions">
          {canCancel && (
            <button
              type="button"
              className="secondary danger-button"
              disabled={commandPending || busy !== null || job.cancelRequested}
              aria-busy={deletion && (busy === "cancel" || job.cancelRequested) ? true : undefined}
              onClick={onCancel}
            >
              {!deletion && (busy === "cancel" || job.cancelRequested) ? "Canceling..." : "Cancel"}
            </button>
          )}
          {policy.retry && (
            <button
              type="button"
              className="primary"
              disabled={commandPending || busy !== null || retryBlocked}
              aria-describedby={retryBlocked ? retryExplanationId : undefined}
              onClick={onRetry}
            >
              {busy === "retry" ? "Retrying..." : "Retry"}
            </button>
          )}
        </div>
      )}
      <div className="artifact-group" aria-label="Run records">
        {!coverage && !deletion && (
          <ArtifactDisclosure
            key={`${job.id}-files`}
            jobId={job.id}
            kind="files"
            preferences={preferences}
            filesFailed={job.progress.filesFailed}
            active={!suspendArtifacts}
            jobStatus={job.status}
          />
        )}
        <ArtifactDisclosure
          key={`${job.id}-events`}
          jobId={job.id}
          kind="events"
          active={!suspendArtifacts}
          preferences={preferences}
        />
        <ArtifactDisclosure
          key={`${job.id}-logs`}
          jobId={job.id}
          kind="logs"
          active={!suspendArtifacts}
          preferences={preferences}
        />
      </div>
    </article>
  );
}

function NotificationBanner({
  notification,
  source,
  preferences,
  pending,
  onDismiss,
  onSelectJob,
}: {
  notification: Notification;
  source?: DataSyncSource;
  preferences: Preferences;
  pending: boolean;
  onDismiss: () => void;
  onSelectJob: (jobId: string) => void;
}) {
  const [showSourceDetail, setShowSourceDetail] = useState(false);
  const sourceDetailId = useId();
  const sourceFailure =
    notification.subjectType === "source" && notification.type === "source-connection-failed";
  return (
    <article
      className={`sync-notification sync-notification--${notification.severity}${["unresolved", "remind"].includes(notification.state) ? " dismissible-notice" : ""}`}
    >
      <div>
        <strong>
          {notification.type === "source-stale" && notification.subjectType === "source"
            ? "No recent workout data."
            : notification.title}
        </strong>
        <p>
          {notification.type === "source-stale" && notification.subjectType === "source" && source
            ? staleSourceMessage(source, preferences)
            : notification.message}
        </p>
        {sourceFailure && showSourceDetail && (
          <div id={sourceDetailId}>
            {source ? (
              <>
                <p>
                  <strong>{source.displayName}</strong>: {SOURCE_STATUS_LABELS[source.status]}
                </p>
                {source.statusSummary && <p>{source.statusSummary}</p>}
                {source.statusCode && (
                  <p>
                    Code: <code>{source.statusCode}</code>
                  </p>
                )}
                <p>Last checked: {dateTime(source.checkedAt, preferences)}</p>
                {source.type === "health-auto-export-icloud" &&
                  source.statusCode === "source-auth-expired" && (
                    <p>
                      Run <code>rclone config reconnect remote:</code>, then update source
                      credentials. Automatic sync can resume after a successful connection check if
                      enabled.
                    </p>
                  )}
              </>
            ) : (
              <p>This source is no longer available.</p>
            )}
          </div>
        )}
      </div>
      <div className="notification-actions">
        {sourceFailure ? (
          <button
            type="button"
            className="detail-link"
            aria-expanded={showSourceDetail}
            aria-controls={sourceDetailId}
            onClick={() => setShowSourceDetail((shown) => !shown)}
          >
            {showSourceDetail ? "Hide detail" : "View detail"}
          </button>
        ) : notification.subjectType === "job" && notification.jobId ? (
          <button
            type="button"
            className="detail-link"
            onClick={() => onSelectJob(notification.jobId!)}
          >
            View detail
          </button>
        ) : null}
        {(notification.state === "unresolved" || notification.state === "remind") && (
          <NoticeDismissButton pending={pending} onDismiss={onDismiss} />
        )}
      </div>
    </article>
  );
}

export function DataSync({
  csrfToken,
  preferences,
  pollingIntervalSeconds,
  selectedJobId,
  navigate,
  onShowWorkoutOnMap,
  onDataSources,
  onWorkoutDeletionCanceled,
  uploadsEnabled = true,
}: {
  csrfToken: string;
  preferences: Preferences;
  pollingIntervalSeconds: number;
  selectedJobId?: string;
  navigate: (to: string, replace?: boolean) => void;
  onShowWorkoutOnMap?: (target: MapWorkoutTarget) => void;
  onDataSources?: () => void;
  onWorkoutDeletionCanceled?: () => void;
  uploadsEnabled?: boolean;
}) {
  const tabActive = useTabActive();
  const tabActiveRef = useRef(tabActive);
  tabActiveRef.current = tabActive;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const queryClient = useQueryClient();
  const historyPageSize = preferences.pageSize;
  const [jobSnapshots] = useState(createJobSnapshots);
  const [historyPaging, setHistoryPaging] = useState({ page: 1, pageSize: historyPageSize });
  const historyPage = historyPaging.pageSize === historyPageSize ? historyPaging.page : 1;
  if (historyPaging.pageSize !== historyPageSize)
    setHistoryPaging({ page: 1, pageSize: historyPageSize });
  const [statusFilter, setStatusFilter] = useState("");
  const [operationFilter, setOperationFilter] = useState("");
  const [selectedSources, setSelectedSources] = useState<Set<string>>(new Set());
  const selectionInitialized = useRef(false);
  const [rangeMode, setRangeMode] = useState<"incremental" | "bounded">("incremental");
  const manualForm = useRef<HTMLFormElement>(null);
  const uploadInput = useRef<HTMLInputElement>(null);
  const [uploadFiles, setUploadFiles] = useState<File[] | null>(null);
  const [uploadError, setUploadError] = useState("");
  const finishUploads = useCallback(() => {
    setUploadFiles(null);
    void queryClient.invalidateQueries();
    requestAnimationFrame(() =>
      manualForm.current
        ?.querySelector<HTMLButtonElement>(".combo-button-caret,button.primary")
        ?.focus({ preventScroll: true }),
    );
  }, [queryClient]);
  const chooseUploads = () => uploadInput.current?.click();
  const [datesValid, setDatesValid] = useState(false);
  const validateManualDates = useCallback(() => {
    const start = manualForm.current?.elements.namedItem("startDate");
    const end = manualForm.current?.elements.namedItem("endDate");
    setDatesValid(
      start instanceof HTMLInputElement &&
        end instanceof HTMLInputElement &&
        validDate(start.value) &&
        validDate(end.value) &&
        start.validity.valid &&
        end.validity.valid &&
        start.value <= end.value,
    );
  }, []);
  const [reprocessAllFiles, setReprocessAllFiles] = useState(false);
  const [formError, setFormError] = useState("");
  const [formErrorArea, setFormErrorArea] = useState<"sources" | "dates" | "request" | null>(null);
  const formErrorRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLElement>(null);
  const [detailRequest, setDetailRequest] = useState<{ id: string } | undefined>();
  const [rememberedJobId, setRememberedJobId] = useState<string>();
  const acceptedDetail = useRef<JobDetail | undefined>(undefined);
  const historyResultsRef = useRef<HTMLDivElement>(null);
  const pendingHistoryPageScroll = useRef<ContentScrollPosition | undefined>(undefined);
  const [historyResultsMinHeight, setHistoryResultsMinHeight] = useState<number>();
  const [announcement, setAnnouncement] = useState("");
  const [blockedRetry, setBlockedRetry] = useState<{
    jobId: string;
    reason: RetryUnavailableReason;
    dataUpdateCount: number;
  } | null>(null);
  const bulkCommandJobs = useRef(new Set<string>());
  const currentCSRF = useRef(csrfToken);
  currentCSRF.current = csrfToken;
  const previousStatus = useRef<{ id: string; status: JobStatus } | undefined>(undefined);
  const restoredDeletionJobs = useRef(new Set<string>());
  const observeRestoredDeletion = useCallback(
    (job: JobSummary) => {
      if (
        job.operation !== "workout-deletion" ||
        job.status !== "canceled" ||
        restoredDeletionJobs.current.has(job.id)
      )
        return;
      restoredDeletionJobs.current.add(job.id);
      onWorkoutDeletionCanceled?.();
      for (const key of ["summary", "workouts", "workout-provenance", "stats"])
        void queryClient.invalidateQueries({ queryKey: [key] });
    },
    [onWorkoutDeletionCanceled, queryClient],
  );
  const formErrorId = useId();
  const reprocessHelpId = useId();

  const activePollInterval = Math.min(10_000, pollingIntervalSeconds * 1000);
  const historyQueryKey = [
    "jobs",
    historyPage,
    operationFilter,
    statusFilter,
    historyPageSize,
  ] as const;
  const snapshot = useQuery({
    enabled: tabActive,
    queryKey: ["data-sync"],
    queryFn: ({ signal }) => api<DataSyncModel>("/api/data-sync", { signal }),
    refetchInterval: (query) => {
      const data = query.state.data;
      const id =
        selectedJobId ??
        rememberedJobId ??
        data?.defaultJobId ??
        data?.activeJob?.id ??
        data?.latestJob?.id;
      const selected = queryClient.getQueryData<JobDetail>(["job", id]);
      const history = queryClient.getQueryData<JobList>(historyQueryKey);
      return [data?.activeJob, selected, ...(history?.items ?? [])].some(
        (job) => job && ACTIVE_STATUSES.has(job.status),
      )
        ? activePollInterval
        : pollingIntervalSeconds * 1000;
    },
  });
  useEffect(() => {
    if (!snapshot.data || selectionInitialized.current) return;
    selectionInitialized.current = true;
    const connected = snapshot.data.sources.filter((source) => source.status === "connected");
    setSelectedSources(new Set(connected.length === 1 ? [connected[0].id] : []));
  }, [snapshot.data]);

  const effectiveJobId =
    selectedJobId ??
    rememberedJobId ??
    snapshot.data?.defaultJobId ??
    snapshot.data?.activeJob?.id ??
    snapshot.data?.latestJob?.id;
  const detailQuery = useQuery({
    queryKey: ["job", effectiveJobId],
    queryFn: async ({ signal }) => {
      const order = jobSnapshots.startRequest();
      const job = await api<JobDetail>(`/api/jobs/${encodeURIComponent(effectiveJobId!)}`, {
        signal,
      });
      if (!signal.aborted) jobSnapshots.observe(job, order);
      return job;
    },
    structuralSharing: false,
    enabled: tabActive && Boolean(effectiveJobId),
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status === 404) && failureCount < 3,
    refetchOnWindowFocus: (query) =>
      !(query.state.error instanceof ApiError && query.state.error.status === 404),
    refetchOnReconnect: (query) =>
      !(query.state.error instanceof ApiError && query.state.error.status === 404),
    refetchInterval: (query) =>
      !(query.state.error instanceof ApiError && query.state.error.status === 404) &&
      query.state.data &&
      (ACTIVE_STATUSES.has(query.state.data.status) ||
        (query.state.data.operation === "coverage-update" &&
          !query.state.data.parentJobId &&
          RETRYABLE_STATUSES.has(query.state.data.status)))
        ? ACTIVE_STATUSES.has(query.state.data.status)
          ? activePollInterval
          : pollingIntervalSeconds * 1000
        : false,
    refetchIntervalInBackground: false,
  });
  const historyParams = new URLSearchParams({
    page: String(historyPage),
    pageSize: String(historyPageSize),
  });
  if (operationFilter) historyParams.set("operation", operationFilter);
  if (statusFilter) historyParams.set("status", statusFilter);
  const jobsQuery = useQuery({
    enabled: tabActive,
    queryKey: historyQueryKey,
    queryFn: async ({ signal }) => {
      const order = jobSnapshots.startRequest();
      const list = await api<JobList>(`/api/jobs?${historyParams}`, { signal });
      if (!signal.aborted) for (const job of list.items) jobSnapshots.observe(job, order);
      return list;
    },
    structuralSharing: false,
    refetchInterval: (query) =>
      query.state.data?.items.some((job) => ACTIVE_STATUSES.has(job.status)) ||
      (detailQuery.data && ACTIVE_STATUSES.has(detailQuery.data.status)) ||
      (snapshot.data?.activeJob && ACTIVE_STATUSES.has(snapshot.data.activeJob.status))
        ? activePollInterval
        : pollingIntervalSeconds * 1000,
    placeholderData: (previousData, previousQuery) => {
      const key = previousQuery?.queryKey;
      const sameFilters =
        key?.length === historyQueryKey.length &&
        key[0] === "jobs" &&
        key[2] === operationFilter &&
        key[3] === statusFilter &&
        key[4] === historyPageSize;
      return sameFilters && key?.[1] !== historyPage ? previousData : undefined;
    },
  });
  if (detailQuery.data) jobSnapshots.observe(detailQuery.data);
  if (!jobsQuery.isPlaceholderData)
    for (const job of jobsQuery.data?.items ?? []) jobSnapshots.observe(job);
  const detail = {
    ...detailQuery,
    data: detailQuery.data ? jobSnapshots.detail(detailQuery.data) : undefined,
  };
  const jobs = {
    ...jobsQuery,
    data: jobsQuery.data
      ? { ...jobsQuery.data, items: jobsQuery.data.items.map(jobSnapshots.summary) }
      : undefined,
  };
  if (detail.isSuccess && !detail.isFetching && detail.data?.id === effectiveJobId)
    acceptedDetail.current = detail.data;
  useEffect(() => {
    if (tabActive && detail.isSuccess && !detail.isFetching && detail.data?.id === effectiveJobId)
      setRememberedJobId(effectiveJobId);
  }, [tabActive, detail.isSuccess, detail.isFetching, detail.data?.id, effectiveJobId]);
  const detailUpdateCount =
    queryClient.getQueryState(["job", effectiveJobId])?.dataUpdateCount ?? 0;
  const previousDetailUpdate = useRef<{ jobId: string; count: number } | undefined>(undefined);
  useEffect(() => {
    if (!effectiveJobId || !detail.isSuccess || detail.isFetching || detail.error) return;
    const previous = previousDetailUpdate.current;
    if (previous?.jobId === effectiveJobId && previous.count === detailUpdateCount) return;
    previousDetailUpdate.current = { jobId: effectiveJobId, count: detailUpdateCount };
    // Refresh the open file page with each successful snapshot, even if counts match.
    void queryClient.invalidateQueries(
      { queryKey: ["job-artifacts", effectiveJobId, "files"] },
      { cancelRefetch: false },
    );
    // Persisted phase events preserve transitions that happened between polls.
    if (
      detail.data?.operation === "workout-deletion" ||
      detail.data?.activity ||
      detail.data?.children.some((child) => child.activity)
    )
      void queryClient.invalidateQueries(
        { queryKey: ["job-artifacts", effectiveJobId, "events"] },
        { cancelRefetch: false },
      );
    if (detail.data?.operation === "workout-deletion")
      void queryClient.invalidateQueries(
        { queryKey: ["job-artifacts", effectiveJobId, "logs"] },
        { cancelRefetch: false },
      );
  }, [
    effectiveJobId,
    detailUpdateCount,
    detail.isSuccess,
    detail.isFetching,
    detail.error,
    detail.data,
    queryClient,
  ]);
  useEffect(() => {
    if (
      blockedRetry &&
      blockedRetry.jobId === effectiveJobId &&
      !detail.error &&
      detail.data?.retryEligibility &&
      detailUpdateCount > blockedRetry.dataUpdateCount
    ) {
      setBlockedRetry(null);
      if (detail.data?.retryEligibility?.canRetry)
        setAnnouncement((current) =>
          current === RETRY_EXPLANATIONS[blockedRetry.reason]
            ? "Run details refreshed. Retry is now available."
            : current,
        );
    }
  }, [
    blockedRetry,
    effectiveJobId,
    detail.error,
    detailUpdateCount,
    detail.data?.retryEligibility?.canRetry,
  ]);
  const detailNotFound = detail.error instanceof ApiError && detail.error.status === 404;
  if (detailNotFound) acceptedDetail.current = undefined;
  const displayedDetail =
    effectiveJobId && !detailNotFound && acceptedDetail.current
      ? jobSnapshots.detail(acceptedDetail.current)
      : undefined;
  const detailReadOnly =
    displayedDetail?.id !== effectiveJobId || Boolean(detail.error) || detail.isPending;
  useLayoutEffect(() => {
    if (
      !tabActive ||
      !detailRequest ||
      displayedDetail?.id !== detailRequest.id ||
      detailReadOnly ||
      detail.isFetching
    )
      return;
    const frame = requestAnimationFrame(() => {
      const element = detailRef.current;
      if (!mounted.current || !tabActiveRef.current || !element) return;
      element.focus({ preventScroll: true });
      const position = captureContentScroll(element),
        bounds = element.getBoundingClientRect(),
        owner = position.owner;
      const top = owner ? owner.getBoundingClientRect().top + owner.clientTop : 0,
        bottom = owner ? top + owner.clientHeight : innerHeight;
      if (bounds.height > 0 && (bounds.top < top || bounds.top >= bottom)) {
        const gap = parseFloat(getComputedStyle(element).marginTop) || 0;
        restoreContentScroll(position, position.y + bounds.top - top - gap);
      }
      setDetailRequest(undefined);
    });
    return () => cancelAnimationFrame(frame);
  }, [tabActive, detailRequest, displayedDetail?.id, detailReadOnly, detail.isFetching]);
  useEffect(() => {
    if (!tabActive || !detailNotFound) return;
    setRememberedJobId((current) => (current === effectiveJobId ? undefined : current));
    void queryClient.invalidateQueries({ queryKey: ["data-sync"] });
    if (selectedJobId) navigate("/data-sync", true);
  }, [tabActive, selectedJobId, effectiveJobId, detailNotFound, navigate, queryClient]);
  const snapshotJobSignature = `${snapshot.data?.activeJob?.id ?? ""}:${snapshot.data?.activeJob?.status ?? ""}:${snapshot.data?.activeJob?.updatedAt ?? ""}:${snapshot.data?.latestJob?.id ?? ""}:${snapshot.data?.latestJob?.status ?? ""}:${snapshot.data?.latestJob?.updatedAt ?? ""}`;
  const previousSnapshotJobs = useRef<string | null>(null);
  useEffect(() => {
    if (!snapshot.data || previousSnapshotJobs.current === snapshotJobSignature) return;
    const hadSnapshot = previousSnapshotJobs.current !== null;
    previousSnapshotJobs.current = snapshotJobSignature;
    if (hadSnapshot) void queryClient.invalidateQueries({ queryKey: ["jobs"] });
  }, [queryClient, snapshot.data, snapshotJobSignature]);

  function changeHistoryPage(nextPage: number) {
    pendingHistoryPageScroll.current = captureContentScroll(historyResultsRef.current);
    const currentHeight = historyResultsRef.current?.getBoundingClientRect().height;
    if (currentHeight) setHistoryResultsMinHeight((height) => Math.max(height ?? 0, currentHeight));
    setHistoryPaging({ page: nextPage, pageSize: historyPageSize });
  }

  function resetHistoryPage() {
    pendingHistoryPageScroll.current = undefined;
    setHistoryResultsMinHeight(undefined);
    setHistoryPaging({ page: 1, pageSize: historyPageSize });
  }

  useLayoutEffect(() => {
    if (tabActive) return;
    pendingHistoryPageScroll.current = undefined;
    setHistoryResultsMinHeight(undefined);
    setHistoryPaging({ page: 1, pageSize: historyPageSize });
    setDetailRequest(undefined);
  }, [tabActive, historyPageSize]);

  useLayoutEffect(() => {
    pendingHistoryPageScroll.current = undefined;
    setHistoryResultsMinHeight(undefined);
  }, [historyPageSize]);

  useLayoutEffect(() => {
    if (!jobs.isSuccess || jobs.isFetching || jobs.isPlaceholderData || !jobs.data) return;
    const lastPage = Math.max(1, jobs.data.pagination.totalPages);
    if (historyPage > lastPage) {
      pendingHistoryPageScroll.current = undefined;
      setHistoryPaging({ page: lastPage, pageSize: historyPageSize });
    }
  }, [
    jobs.isSuccess,
    jobs.isFetching,
    jobs.isPlaceholderData,
    jobs.data,
    historyPage,
    historyPageSize,
  ]);

  useEffect(() => {
    if (
      !tabActive ||
      !pendingHistoryPageScroll.current ||
      jobs.isFetching ||
      jobs.isPlaceholderData ||
      !jobs.isSuccess
    )
      return;
    const position = pendingHistoryPageScroll.current;
    pendingHistoryPageScroll.current = undefined;
    const frame = window.requestAnimationFrame(() => restoreContentScroll(position));
    return () => window.cancelAnimationFrame(frame);
  }, [
    tabActive,
    historyPageSize,
    jobs.dataUpdatedAt,
    jobs.isFetching,
    jobs.isPlaceholderData,
    jobs.isSuccess,
  ]);

  function selectJob(jobId: string, command?: string) {
    if (!mounted.current) return;
    if (tabActiveRef.current) {
      setDetailRequest({ id: jobId });
      navigate(`/data-sync/jobs/${jobId}`);
    }
    if (command) setAnnouncement(command);
    void queryClient.invalidateQueries({ queryKey: ["data-sync"] });
    void queryClient.invalidateQueries({ queryKey: ["jobs"] });
  }

  async function refreshOperations(jobId?: string) {
    if (!mounted.current) return;
    const refreshes = [
      queryClient.invalidateQueries({ queryKey: ["data-sync"] }),
      queryClient.invalidateQueries({ queryKey: ["jobs"] }),
    ];
    if (jobId) refreshes.push(queryClient.invalidateQueries({ queryKey: ["job", jobId] }));
    await Promise.all(refreshes);
  }

  const ingest = useMutation({
    mutationFn: (body: IngestCreate) =>
      api<IngestAccepted>("/api/ingest", { method: "POST", body: JSON.stringify(body) }, csrfToken),
    onMutate: () => setAnnouncement("Starting sync..."),
    onSuccess: async (accepted) => {
      if (!mounted.current) return;
      selectJob(
        accepted.jobId,
        accepted.reused
          ? "Existing run selected."
          : accepted.status === "queued"
            ? "Manual sync job has been queued."
            : "Sync started.",
      );
      // Acceptance is final; detail retrieval errors belong to the run panel, not the form.
      await queryClient
        .fetchQuery({
          queryKey: ["job", accepted.jobId],
          queryFn: ({ signal }) =>
            api<JobDetail>(`/api/jobs/${encodeURIComponent(accepted.jobId)}`, { signal }),
          retry: false,
        })
        .catch(() => undefined);
    },
    onError: () => {
      setAnnouncement("");
      setFormError("The sync could not be started. Please try again.");
      setFormErrorArea("request");
      setTimeout(() => formErrorRef.current?.focus());
    },
  });
  useEffect(() => {
    const status = detail.data?.status;
    const id = detail.data?.id;
    if (
      !ingest.isPending &&
      status &&
      previousStatus.current &&
      previousStatus.current.id === id &&
      ACTIVE_STATUSES.has(previousStatus.current.status) &&
      !ACTIVE_STATUSES.has(status)
    ) {
      if (!id || !bulkCommandJobs.current.has(id)) setAnnouncement("");
      if (id) bulkCommandJobs.current.delete(id);
      void queryClient.invalidateQueries({ queryKey: ["jobs"] });
    }
    previousStatus.current = status && id ? { id, status } : undefined;
  }, [
    detail.data?.id,
    detail.data?.status,
    detail.data?.displayStatus,
    detail.data?.operation,
    onWorkoutDeletionCanceled,
    ingest.isPending,
    queryClient,
  ]);
  useEffect(() => {
    if (detail.data) observeRestoredDeletion(detail.data);
    for (const job of jobs.data?.items ?? [])
      if (bulkCommandJobs.current.has(job.id)) observeRestoredDeletion(job);
  }, [detail.data, jobs.data, observeRestoredDeletion]);
  const [commandBusy, setCommandBusy] = useState<"cancel" | "retry" | null>(null);
  const [commandJobId, setCommandJobId] = useState<string>();
  const commandLock = useRef(false);
  async function cancel(target: JobDetail | undefined = detail.data) {
    if (!target || commandLock.current || !jobActionPolicy(target).cancel || target.cancelRequested)
      return;
    commandLock.current = true;
    setCommandJobId(target.id);
    setCommandBusy("cancel");
    try {
      const updated = await api<JobDetail>(
        `/api/jobs/${encodeURIComponent(target.id)}/cancellation`,
        { method: "POST", body: "{}" },
        csrfToken,
      );
      if (!mounted.current) return;
      jobSnapshots.observe(updated);
      queryClient.setQueryData(["job", target.id], updated);
      observeRestoredDeletion(updated);
      queryClient.setQueriesData<JobList>({ queryKey: ["jobs"] }, (current) =>
        current
          ? {
              ...current,
              items: current.items.map((job) =>
                job.id === updated.id ? jobSnapshots.summary(updated) : job,
              ),
            }
          : current,
      );
      setAnnouncement(
        ACTIVE_STATUSES.has(updated.status)
          ? "Canceling."
          : updated.status === "succeeded"
            ? ""
            : `Run ${STATUS_LABELS[updated.status].toLowerCase()}.`,
      );
      await refreshOperations(target.id);
    } catch (error) {
      if (!mounted.current) return;
      await refreshOperations(target.id);
      if (target.operation === "workout-deletion") {
        const state = queryClient.getQueryState<JobDetail>(["job", target.id]);
        if (!state?.error && state?.data?.status === "canceled") {
          setAnnouncement("Run canceled.");
          return;
        }
        if (!state?.error && state?.data?.status === "succeeded") {
          setAnnouncement("");
          return;
        }
        if (state?.error || !state?.data) {
          setAnnouncement(
            "Cancellation could not be confirmed. Refresh the run to check its status.",
          );
          return;
        }
      }
      setAnnouncement(
        error instanceof ApiError && error.status === 409
          ? "The run changed before cancellation could be requested."
          : target.operation === "workout-deletion"
            ? "Cancellation could not be completed. Deletion will resume."
            : "Cancellation could not be requested.",
      );
    } finally {
      commandLock.current = false;
      setCommandBusy(null);
      setCommandJobId(undefined);
    }
  }
  async function retry(target: JobDetail | undefined = detail.data) {
    const cached = target ? queryClient.getQueryState<JobDetail>(["job", target.id]) : undefined;
    const blockedReason =
      target &&
      blockedRetry?.jobId === target.id &&
      (!cached?.data?.retryEligibility ||
        cached.error ||
        (cached.dataUpdateCount ?? 0) <= blockedRetry.dataUpdateCount)
        ? blockedRetry.reason
        : undefined;
    if (
      !target ||
      commandLock.current ||
      !jobActionPolicy(target).retry ||
      jobActionPolicy(target, blockedReason).retryDisabled
    )
      return;
    commandLock.current = true;
    setCommandJobId(target.id);
    setCommandBusy("retry");
    try {
      const accepted = await api<IngestAccepted>(
        `/api/jobs/${encodeURIComponent(target.id)}/retry`,
        { method: "POST", body: "{}" },
        csrfToken,
      );
      if (!mounted.current) return;
      setAnnouncement("");
      selectJob(accepted.jobId);
      await refreshOperations(target.id);
    } catch (error) {
      if (!mounted.current) return;
      const updateCount = queryClient.getQueryState(["job", target.id])?.dataUpdateCount ?? 0;
      const reason =
        error instanceof ApiError && error.status === 409 ? retryBlockedReason(error) : undefined;
      if (error instanceof ApiError && error.status === 409) {
        if (reason)
          setBlockedRetry({
            jobId: target.id,
            reason,
            dataUpdateCount: updateCount,
          });
      }
      await refreshOperations(target.id);
      const refreshed = queryClient.getQueryState<JobDetail>(["job", target.id]);
      setAnnouncement(
        reason &&
          !refreshed?.error &&
          (refreshed?.dataUpdateCount ?? 0) > updateCount &&
          refreshed?.data?.retryEligibility?.canRetry
          ? "Run details refreshed. Retry is now available."
          : error instanceof ApiError && error.status === 409
            ? retryConflictMessage(error)
            : "The retry could not be started.",
      );
    } finally {
      commandLock.current = false;
      setCommandBusy(null);
      setCommandJobId(undefined);
    }
  }

  async function runHistoryCommand(command: HistoryCommand, targets: JobDetail[]) {
    if (
      commandLock.current ||
      !tabActiveRef.current ||
      !mounted.current ||
      jobs.isPlaceholderData ||
      jobs.isPending ||
      jobs.error
    )
      return;
    const visible = new Map((jobs.data?.items ?? []).map((job) => [job.id, job]));
    const eligible = [...new Map(targets.map((job) => [job.id, job])).values()].filter((job) => {
      const row = visible.get(job.id),
        policy = jobActionPolicy(job);
      return (
        row &&
        historyCommandStatus(row, command) &&
        historyCommandStatus(job, command) &&
        (command === "retry"
          ? policy.retry && !policy.retryDisabled
          : policy.cancel && !job.cancelRequested)
      );
    });
    if (!eligible.length) return;
    commandLock.current = true;
    setCommandBusy(command);
    setCommandJobId(undefined);
    bulkCommandJobs.current = new Set([
      ...eligible.map((job) => job.id),
      ...(effectiveJobId ? [effectiveJobId] : []),
    ]);
    const executionCSRF = csrfToken;
    let accepted = 0,
      failed = 0;
    setAnnouncement(
      command === "retry"
        ? "Retrying failed jobs..."
        : "Requesting cancellation of running jobs...",
    );
    try {
      for (let index = 0; index < eligible.length; index++) {
        if (!mounted.current || currentCSRF.current !== executionCSRF) {
          failed += eligible.length - index;
          break;
        }
        const job = eligible[index];
        try {
          if (command === "retry") {
            await api<IngestAccepted>(
              `/api/jobs/${encodeURIComponent(job.id)}/retry`,
              { method: "POST", body: "{}" },
              executionCSRF,
            );
          } else {
            const updated = await api<JobDetail>(
              `/api/jobs/${encodeURIComponent(job.id)}/cancellation`,
              { method: "POST", body: "{}" },
              executionCSRF,
            );
            if (mounted.current && currentCSRF.current === executionCSRF) {
              queryClient.setQueryData(["job", job.id], updated);
              observeRestoredDeletion(updated);
            }
          }
          accepted++;
        } catch (error) {
          failed++;
          if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
            failed += eligible.length - index - 1;
            break;
          }
        }
      }
      if (!mounted.current || currentCSRF.current !== executionCSRF) return;
      await Promise.all([
        refreshOperations(),
        ...eligible.map((job) => queryClient.invalidateQueries({ queryKey: ["job", job.id] })),
      ]);
      if (!mounted.current || currentCSRF.current !== executionCSRF) return;
      const label = command === "retry" ? "Retry all" : "Cancel all";
      setAnnouncement(
        failed
          ? `${label}: ${accepted} accepted; ${failed} could not be accepted. Review the refreshed runs and try again.`
          : command === "retry"
            ? ""
            : `${label} accepted.`,
      );
    } finally {
      commandLock.current = false;
      if (mounted.current) {
        setCommandBusy(null);
        setCommandJobId(undefined);
      }
    }
  }

  const [hiddenNotifications, setHiddenNotifications] = useState<Set<string>>(() => new Set());
  const [dismissingNotifications, setDismissingNotifications] = useState<Set<string>>(
    () => new Set(),
  );
  const dismissalTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const pendingDismissals = useRef(new Set<string>());
  useEffect(
    () => () => {
      for (const timer of dismissalTimers.current.values()) clearTimeout(timer);
      dismissalTimers.current.clear();
    },
    [],
  );
  const hideNotification = (id: string) => {
    clearTimeout(dismissalTimers.current.get(id));
    dismissalTimers.current.delete(id);
    pendingDismissals.current.delete(id);
    if (!mounted.current) return;
    setHiddenNotifications((previous) => new Set([...previous, id]));
    setDismissingNotifications((previous) => {
      const next = new Set(previous);
      next.delete(id);
      return next;
    });
  };
  const dismiss = useMutation({
    retry: 1,
    retryDelay: 500,
    mutationFn: (id: string) =>
      api<Notification>(
        `/api/notifications/${encodeURIComponent(id)}/dismissal`,
        { method: "POST", body: "{}" },
        csrfToken,
      ),
    onSuccess: (_notification, id) => {
      hideNotification(id);
      void snapshot.refetch();
    },
  });
  function dismissNotification(id: string) {
    if (pendingDismissals.current.has(id) || hiddenNotifications.has(id)) return;
    pendingDismissals.current.add(id);
    setDismissingNotifications((previous) => new Set([...previous, id]));
    dismissalTimers.current.set(
      id,
      setTimeout(() => hideNotification(id), 1000),
    );
    dismiss.mutate(id);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (ingest.isPending) return;
    if (!connected.length) return;
    const values = new FormData(event.currentTarget);
    const startDate = String(values.get("startDate") ?? "");
    const endDate = String(values.get("endDate") ?? "");
    const connectedIds = new Set(
      snapshot.data?.sources
        .filter((source) => source.status === "connected")
        .map((source) => source.id),
    );
    const requestedSources = [...selectedSources].filter((id) => connectedIds.has(id));
    if (requestedSources.length === 0) {
      setFormError("Select at least one connected source.");
      setFormErrorArea("sources");
      setTimeout(() => formErrorRef.current?.focus());
      return;
    }
    if (rangeMode === "bounded" && (!validDate(startDate) || !validDate(endDate))) {
      setFormError("Enter both inclusive dates.");
      setFormErrorArea("dates");
      setTimeout(() => formErrorRef.current?.focus());
      return;
    }
    if (rangeMode === "bounded" && startDate > endDate) {
      setFormError("Start date must be on or before end date.");
      setFormErrorArea("dates");
      setTimeout(() => formErrorRef.current?.focus());
      return;
    }
    setFormError("");
    setFormErrorArea(null);
    const body: IngestCreate = { sourceIds: requestedSources };
    if (rangeMode === "bounded") {
      body.startDate = startDate;
      body.endDate = endDate;
      body.reprocessAllFiles = reprocessAllFiles;
    }
    ingest.mutate(body);
  }

  const connected = snapshot.data?.sources.filter((source) => source.status === "connected") ?? [];
  useEffect(() => {
    if (!connected.length && (formErrorArea === "sources" || formErrorArea === "dates")) {
      setFormError("");
      setFormErrorArea(null);
    }
  }, [connected.length, formErrorArea]);
  const notifications = (snapshot.data?.notifications ?? []).filter(
    (notification) => !hiddenNotifications.has(notification.id),
  );
  const historyReadonly =
    !tabActive || jobs.isPlaceholderData || jobs.isPending || Boolean(jobs.error);
  const rowClick = (event: React.MouseEvent<HTMLElement>, job: JobSummary) => {
    if (
      historyReadonly ||
      event.defaultPrevented ||
      (event.target instanceof Element && event.target.closest("button,a,[role='menuitem']"))
    )
      return;
    selectJob(job.id);
  };
  const rowKey = (event: KeyboardEvent<HTMLElement>, job: JobSummary) => {
    if (
      historyReadonly ||
      event.target !== event.currentTarget ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.nativeEvent.isComposing ||
      !["Enter", " "].includes(event.key)
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    selectJob(job.id);
  };
  const historyActions = (job: JobSummary, surface: TableActionMenuSurface = "table") => (
    <JobHistoryActions
      job={job}
      surface={surface}
      enabled={!historyReadonly}
      busy={commandBusy !== null}
      blockedRetry={blockedRetry}
      onView={(id) => selectJob(id)}
      onCancel={(job) => void cancel(job)}
      onRetry={(job) => void retry(job)}
    />
  );
  const historyBulkActions = (surface: TableActionMenuSurface = "table") => (
    <JobHistoryBulkActions
      jobs={jobs.data?.items ?? []}
      surface={surface}
      scope={`${historyPageSize}:${historyPage}:${operationFilter}:${statusFilter}:${jobs.data?.items.map((job) => job.id).join(",") ?? ""}`}
      enabled={!historyReadonly}
      busy={commandBusy !== null}
      blockedRetry={blockedRetry}
      onRun={(command, targets) => void runHistoryCommand(command, targets)}
    />
  );
  return (
    <main className="data-sync-page content-background" data-app-content tabIndex={-1}>
      <ContentBackground />
      {uploadFiles && (
        <UploadDialog files={uploadFiles} csrfToken={csrfToken} onClose={finishUploads} />
      )}
      {uploadError && (
        <div
          className="sync-feedback sync-command-feedback sync-inline-error dismissible-notice"
          role="alert"
        >
          <span>{uploadError}</span>
          <NoticeDismissButton onDismiss={() => setUploadError("")} />
        </div>
      )}
      <div
        className={
          announcement
            ? "sync-feedback sync-command-feedback dismissible-notice"
            : "visually-hidden"
        }
        role="status"
        aria-label="Sync feedback"
        aria-atomic="true"
      >
        {announcement && <span>{announcement}</span>}
        {announcement && <NoticeDismissButton onDismiss={() => setAnnouncement("")} />}
      </div>

      {notifications.map((notification) => (
        <NotificationBanner
          key={notification.id}
          notification={notification}
          source={snapshot.data?.sources.find((source) => source.id === notification.sourceId)}
          preferences={preferences}
          pending={dismissingNotifications.has(notification.id)}
          onDismiss={() => dismissNotification(notification.id)}
          onSelectJob={(jobId) => selectJob(jobId)}
        />
      ))}
      {snapshot.data?.notificationsTruncated && (
        <p className="notification-truncation">More notifications are available.</p>
      )}

      <div
        className={`sync-operational-grid${!snapshot.data || snapshot.data.sources.length === 0 ? " sync-operational-grid--empty" : ""}${snapshot.data?.sources.length === 1 && rangeMode === "incremental" ? " is-balanced" : ""}`}
      >
        <section className="sync-card manual-card" aria-labelledby="manual-sync-heading">
          <div className="sync-card-heading">
            <div>
              <p className="card-kicker">Manual</p>
              <h2 id="manual-sync-heading">Start a sync</h2>
            </div>
          </div>
          {snapshot.isPending && (
            <p
              className="sync-retrieval-state content-state-message content-state-message--centered"
              role="status"
              aria-busy="true"
            >
              Retrieving sources...
            </p>
          )}
          {snapshot.isError && (
            <QueryError
              copy="Data Sync status is unavailable."
              retry={() => void snapshot.refetch()}
            />
          )}
          {snapshot.data && (
            <form ref={manualForm} onSubmit={submit} noValidate aria-busy={ingest.isPending}>
              {formError && (
                <div
                  className="error-summary"
                  id={formErrorId}
                  role="alert"
                  tabIndex={-1}
                  ref={formErrorRef}
                >
                  {formError}
                </div>
              )}
              {connected.length > 0 ? (
                <fieldset aria-describedby={formErrorArea === "sources" ? formErrorId : undefined}>
                  <legend>Sources</legend>
                  {connected.length >= 2 && (
                    <button
                      type="button"
                      className="select-all"
                      onClick={() =>
                        setSelectedSources(new Set(connected.map((source) => source.id)))
                      }
                    >
                      Select all connected
                    </button>
                  )}
                  {connected.length > 0 && (
                    <div className="sync-source-options">
                      {snapshot.data.sources.map((source) => (
                        <label key={source.id} className="sync-source-option">
                          <input
                            type="checkbox"
                            checked={
                              source.status === "connected" && selectedSources.has(source.id)
                            }
                            disabled={source.status !== "connected"}
                            onChange={(event) =>
                              setSelectedSources((current) => {
                                const next = new Set(current);
                                if (event.target.checked) next.add(source.id);
                                else next.delete(source.id);
                                return next;
                              })
                            }
                          />
                          <span>
                            <strong>{source.displayName}</strong>
                            <small>
                              {sourceType(source.type)} | {SOURCE_STATUS_LABELS[source.status]}
                              {source.status === "connected" && source.autoSyncEnabled
                                ? ", Automated sync"
                                : ""}
                            </small>
                            {source.status === "connection-failed" && source.statusSummary && (
                              <small>{source.statusSummary}</small>
                            )}
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                </fieldset>
              ) : (
                <div className="sync-source-guidance">
                  Configure a{" "}
                  <TextAction className="sync-source-link" onClick={() => onDataSources?.()}>
                    data source
                  </TextAction>
                  {uploadsEnabled ? " or upload files directly." : "."}
                </div>
              )}
              {connected.length > 0 && (
                <fieldset aria-describedby={formErrorArea === "dates" ? formErrorId : undefined}>
                  <legend>Scope</legend>
                  <div className="field-pair sync-radio-options">
                    <label>
                      <input
                        type="radio"
                        name="mode"
                        checked={rangeMode === "incremental"}
                        onChange={() => {
                          setRangeMode("incremental");
                          setReprocessAllFiles(false);
                        }}
                      />{" "}
                      <span>
                        <strong>New data only</strong>
                        <small>Import data not previously processed</small>
                      </span>
                    </label>
                    <label>
                      <input
                        type="radio"
                        name="mode"
                        checked={rangeMode === "bounded"}
                        onChange={() => {
                          setDatesValid(false);
                          setRangeMode("bounded");
                        }}
                      />{" "}
                      <span>
                        <strong>Specific date range</strong>
                        <small>Import data in inclusive date range</small>
                      </span>
                    </label>
                  </div>
                </fieldset>
              )}
              {connected.length > 0 && rangeMode === "bounded" && (
                <div className="field-pair sync-date-fields">
                  <div className="field">
                    <label htmlFor="sync-start-date">Start date</label>
                    <DateInput
                      id="sync-start-date"
                      name="startDate"
                      required
                      onValidityChange={validateManualDates}
                      aria-invalid={formErrorArea === "dates" || undefined}
                      aria-describedby={formErrorArea === "dates" ? formErrorId : undefined}
                      onBlur={completeDateRangeOnBlur}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="sync-end-date">End date</label>
                    <DateInput
                      id="sync-end-date"
                      name="endDate"
                      required
                      onValidityChange={validateManualDates}
                      aria-invalid={formErrorArea === "dates" || undefined}
                      aria-describedby={formErrorArea === "dates" ? formErrorId : undefined}
                    />
                  </div>
                </div>
              )}
              {connected.length > 0 && rangeMode === "bounded" && (
                <Tooltip
                  id={reprocessHelpId}
                  className="manual-reprocess"
                  bubbleClassName="manual-reprocess-help"
                  content={
                    "Download and process every eligible file in this\ndate range, including previously successful files\n(this may be slow and transfer substantial data)"
                  }
                  multiline
                  asChild
                  focusable={false}
                >
                  <label className="manual-reprocess-option">
                    <input
                      type="checkbox"
                      name="reprocessAllFiles"
                      checked={reprocessAllFiles}
                      disabled={ingest.isPending}
                      aria-describedby={reprocessHelpId}
                      onChange={(event) => setReprocessAllFiles(event.target.checked)}
                    />
                    <span>Reprocess all files in this date range</span>
                  </label>
                </Tooltip>
              )}
              {uploadsEnabled && (
                <input
                  ref={uploadInput}
                  type="file"
                  accept=".json"
                  multiple
                  hidden
                  aria-label="Select workout JSON files"
                  onChange={(event) => {
                    const files = Array.from(event.currentTarget.files ?? []);
                    event.currentTarget.value = "";
                    if (!files.length) return;
                    if (files.some((file) => !recognizedUploadName(file.name))) {
                      setUploadError(invalidUploadNames);
                      return;
                    }
                    setUploadError("");
                    setUploadFiles(files);
                  }}
                />
              )}
              {connected.length > 0 ? (
                <ComboButton
                  label={ingest.isPending ? "Starting sync..." : "Start sync"}
                  value="sync"
                  type="submit"
                  busy={ingest.isPending}
                  primaryDisabled={rangeMode === "bounded" && !datesValid}
                  menuLabel="Manual sync options"
                  alternatives={uploadsEnabled ? [{ label: "Upload files", value: "upload" }] : []}
                  onAction={(value) => {
                    if (value === "upload") chooseUploads();
                  }}
                />
              ) : (
                uploadsEnabled && (
                  <button type="button" className="primary" onClick={chooseUploads}>
                    Upload files
                  </button>
                )
              )}
            </form>
          )}
        </section>

        <section className="sync-card schedule-card" aria-labelledby="schedule-heading">
          <div className="sync-card-heading">
            <div>
              <p className="card-kicker">Automated</p>
              <h2 id="schedule-heading">Schedule & freshness</h2>
            </div>
            {snapshot.data && (
              <SharedStatusBadge
                tone={snapshot.data.schedule.enabled ? "success" : "neutral"}
                size="compact"
                className={`schedule-state schedule-state--${snapshot.data.schedule.enabled ? "enabled" : "disabled"}`}
              >
                {snapshot.data.schedule.enabled ? "Enabled" : "Disabled"}
              </SharedStatusBadge>
            )}
          </div>
          {snapshot.isPending && (
            <p
              className="sync-retrieval-state content-state-message content-state-message--centered"
              role="status"
            >
              Retrieving schedule...
            </p>
          )}
          {snapshot.isError && (
            <QueryError
              copy="Schedule details are unavailable."
              retry={() => void snapshot.refetch()}
            />
          )}
          {snapshot.data && (
            <>
              <dl className="schedule-details">
                <div>
                  <dt>
                    <span>Interval</span>
                    <InfoTip
                      label="About Interval"
                      content="Automatically run a sync job on this interval"
                    />
                  </dt>
                  <dd>{autoSyncIntervalLabel(snapshot.data.schedule.cadenceSeconds)}</dd>
                </div>
                <div>
                  <dt>
                    <span>Sources enabled</span>
                    <InfoTip
                      label="About Sources enabled"
                      content="Number of sources with automated sync enabled"
                    />
                  </dt>
                  <dd>{snapshot.data.schedule.sourceCount}</dd>
                </div>
                <div>
                  <dt>
                    <span>Stale after</span>
                    <InfoTip
                      label="About Stale after"
                      content={
                        "Show a warning after this period if no new\nworkouts have been imported by auto-sync"
                      }
                    />
                  </dt>
                  <dd>
                    {snapshot.data.schedule.staleDays}{" "}
                    {snapshot.data.schedule.staleDays === 1 ? "day" : "days"}
                  </dd>
                </div>
                <div>
                  <dt>
                    <span>Next run</span>
                    <InfoTip
                      label="About Next run"
                      content="Local date/time when the next sync job will run"
                    />
                  </dt>
                  <dd>
                    <NextRun value={snapshot.data.schedule.nextRunAt} preferences={preferences} />
                  </dd>
                </div>
              </dl>
              <div className="freshness-list">
                {snapshot.data.sources.map((source) => (
                  <article
                    key={source.id}
                    className={source.freshness.staleSince ? "is-stale" : ""}
                  >
                    <div>
                      <strong>{source.displayName}</strong>
                      {source.freshness.staleSince && (
                        <SharedStatusBadge tone="stale" size="compact" className="stale-flag">
                          Stale
                        </SharedStatusBadge>
                      )}
                    </div>
                    <dl>
                      <div>
                        <dt>Last successful sync</dt>
                        <dd>{dateTime(source.freshness.lastSyncSucceededAt, preferences)}</dd>
                      </div>
                      <div>
                        <dt>Latest file import</dt>
                        <dd>{dateTime(source.freshness.lastNewExportDiscoveredAt, preferences)}</dd>
                      </div>
                      <div>
                        <dt>Last sync started</dt>
                        <dd>{dateTime(source.freshness.lastSyncStartedAt, preferences)}</dd>
                      </div>
                      <div>
                        <dt>Latest export date</dt>
                        <dd>
                          {calendarDate(source.freshness.lastNewExportDate, preferences.dateFormat)}
                        </dd>
                      </div>
                    </dl>
                  </article>
                ))}
              </div>
            </>
          )}
        </section>
      </div>

      {effectiveJobId && !detailNotFound && (
        <section
          className="detail-region"
          ref={detailRef}
          tabIndex={-1}
          aria-label="Selected run"
          aria-busy={detail.isFetching}
        >
          {detail.isPending && !displayedDetail && (
            <div className="sync-card">
              <p className="content-state-message content-state-message--centered" role="status">
                Loading run detail...
              </p>
            </div>
          )}
          {detail.isError && (
            <div className="sync-card">
              <QueryError copy="Run detail is unavailable." retry={() => void detail.refetch()} />
            </div>
          )}
          {detail.isPending && displayedDetail && (
            <span className="visually-hidden" role="status">
              Loading selected run...
            </span>
          )}
          {displayedDetail && (
            <JobDetailCard
              job={displayedDetail}
              history={jobs.isPlaceholderData ? [] : (jobs.data?.items ?? [])}
              preferences={preferences}
              busy={commandJobId === displayedDetail.id ? commandBusy : null}
              commandPending={commandBusy !== null || detailReadOnly}
              readOnly={detailReadOnly}
              suspendArtifacts={displayedDetail.id !== effectiveJobId}
              onCancel={() => {
                if (!detailReadOnly) void cancel(displayedDetail);
              }}
              onRetry={() => {
                if (!detailReadOnly) void retry(displayedDetail);
              }}
              onSelectJob={selectJob}
              onShowWorkoutOnMap={(target) =>
                onShowWorkoutOnMap
                  ? onShowWorkoutOnMap(target)
                  : navigate(`/map?workoutId=${encodeURIComponent(target.workoutId)}`)
              }
              blockedRetryReason={
                blockedRetry && blockedRetry.jobId === displayedDetail.id
                  ? blockedRetry.reason
                  : undefined
              }
            />
          )}
        </section>
      )}

      <section
        className="history-section"
        aria-labelledby="history-heading"
        data-paging-region
        tabIndex={-1}
      >
        <div className="history-heading">
          <div>
            <p className="card-kicker">Task history</p>
            <h2 id="history-heading">Recent activity</h2>
          </div>
          <div className="history-filters">
            <HistoryFilter
              label="Operation"
              value={operationFilter}
              allLabel="All operations"
              options={OPERATION_OPTIONS}
              onChange={(value) => {
                setOperationFilter(value);
                resetHistoryPage();
              }}
            />
            <HistoryFilter
              label="Status"
              value={statusFilter}
              allLabel="All statuses"
              options={STATUS_OPTIONS}
              onChange={(value) => {
                setStatusFilter(value);
                resetHistoryPage();
              }}
            />
          </div>
        </div>
        {jobs.isPending && (
          <p className="sync-history-state content-state-message" role="status">
            Loading task history...
          </p>
        )}
        {jobs.isError && (
          <QueryError copy="Task history is unavailable." retry={() => void jobs.refetch()} />
        )}
        {jobs.data?.items.length === 0 && (
          <p className="sync-history-state content-state-message">
            {operationFilter || statusFilter
              ? "No tasks match your filters."
              : "No tasks have been run."}
          </p>
        )}
        {jobs.data && jobs.data.items.length > 0 && (
          <div
            ref={historyResultsRef}
            className="sync-history-results"
            style={historyResultsMinHeight ? { minHeight: historyResultsMinHeight } : undefined}
            aria-busy={jobs.isFetching}
          >
            <div className="sync-history-table">
              <table>
                <colgroup>
                  <col className="history-started-column" />
                  <col className="history-operation-column" />
                  <col className="history-results-column" />
                  <col className="history-status-column" />
                  <col className="history-action-column" />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col">Started</th>
                    <th scope="col">Operation</th>
                    <th scope="col">Results</th>
                    <th scope="col">Status</th>
                    <th scope="col" className="history-actions-cell">
                      <span className="visually-hidden">Action</span>
                      {historyBulkActions()}
                    </th>
                  </tr>
                </thead>
                <tbody inert={historyReadonly}>
                  {jobs.data.items.map((job) => (
                    <tr
                      key={job.id}
                      className="history-job-row"
                      tabIndex={historyReadonly ? -1 : 0}
                      aria-label={`View detail for ${historyOperation(job)} on ${job.startedAt ?? job.createdAt}`}
                      onClick={(event) => rowClick(event, job)}
                      onKeyDown={(event) => rowKey(event, job)}
                    >
                      <td>{dateTime(job.startedAt ?? job.createdAt, preferences)}</td>
                      <td>{historyOperation(job)}</td>
                      <td>{historyResults(job)}</td>
                      <td>
                        <StatusText
                          status={job.displayStatus ?? job.status}
                          cancelRequested={job.cancelRequested}
                        />
                      </td>
                      <td className="history-actions-cell">{historyActions(job)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="sync-history-cards">
              <div className="history-card-actions">{historyBulkActions("card")}</div>
              {jobs.data.items.map((job) => (
                <article
                  key={job.id}
                  className="history-job-card"
                  tabIndex={historyReadonly ? -1 : 0}
                  aria-label={`View detail for ${historyOperation(job)} on ${job.startedAt ?? job.createdAt}`}
                  onClick={(event) => rowClick(event, job)}
                  onKeyDown={(event) => rowKey(event, job)}
                >
                  <div className="history-card-heading">
                    <dl className="history-card-started">
                      <div>
                        <dt>Started</dt>
                        <dd>
                          <time dateTime={job.startedAt ?? job.createdAt}>
                            {dateTime(job.startedAt ?? job.createdAt, preferences)}
                          </time>
                        </dd>
                      </div>
                    </dl>
                    <span className="history-card-status">
                      <StatusText
                        status={job.displayStatus ?? job.status}
                        cancelRequested={job.cancelRequested}
                      />
                      <StatusBadge
                        status={job.status}
                        displayStatus={job.displayStatus}
                        cancelRequested={job.cancelRequested}
                      />
                    </span>
                    {historyActions(job, "card")}
                  </div>
                  <dl className="history-card-fields">
                    <div>
                      <dt>Operation</dt>
                      <dd>{historyOperation(job)}</dd>
                    </div>
                    <div>
                      <dt>Results</dt>
                      <dd>{historyResults(job)}</dd>
                    </div>
                  </dl>
                </article>
              ))}
            </div>
          </div>
        )}
        {jobs.data && jobs.data.pagination.totalPages > 1 && (
          <PageNavigation
            value={jobs.data.pagination}
            label="Task history pages"
            keyboardDefault
            busy={jobs.isFetching}
            onPage={changeHistoryPage}
          />
        )}
      </section>
    </main>
  );
}
