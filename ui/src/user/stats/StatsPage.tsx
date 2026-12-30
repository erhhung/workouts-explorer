import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import {
  api,
  ApiError,
  type DateRangePreference,
  type NewCoverageBucketList,
  type NewCoverageMetric,
  type NewCoverageVisit,
  type NewCoverageVisitList,
  type Pagination,
  type Preferences,
  type StatsGrouping,
  type StatsReportScope,
} from "../../common/api";
import { ContentBackground } from "../../common/components/ContentBackground";
import { DataTable, TableDialogContent, TableFooter } from "../../common/components/DataTable";
import { useDateFormat } from "../../common/components/DateFormat";
import * as Dialog from "../../common/components/Dialog";
import { NoticeDismissButton } from "../../common/components/NoticeDismissButton";
import { NavigationPane } from "../../common/components/NavigationPane";
import { PageNavigation } from "../../common/components/PageNavigation";
import { useTabActive } from "../../common/components/RetainedTab";
import { SearchField } from "../../common/components/SearchField";
import { SegmentedField } from "../../common/components/SegmentedField";
import { SortIndicator } from "../../common/components/SortIndicator";
import { TableCellValue } from "../../common/components/TableCellValue";
import { TableViewport } from "../../common/components/TableViewport";
import { TableRetryAction } from "../../common/components/TableRetryAction";
import { Tooltip } from "../../common/components/Tooltip";
import {
  captureContentScroll,
  restoreContentScroll,
  type ContentScrollPosition,
} from "../../common/contentScroll";
import { formatDateOnly, formatEnglishDate, type DateFormat } from "../../common/date";
import { useKeyboardShortcut } from "../../common/keyboardShortcuts";
import { tablePageSize, tableRowSlots } from "../../common/tableLayout";
import { tableEmptyMessage } from "../../common/tableMessages";
import { useTableRowDividers } from "../../common/useTableRowDividers";
import { CustomDateRangeDialog } from "../components/CustomDateRangeDialog";
import { DateRangePicker } from "../components/DateRangePicker";
import { useRecentDateRanges } from "../components/RecentDateRanges";
import { dateRangeRequest } from "../dateRanges";
import { preferredName } from "../map/mapLabelLanguage";
import { ConsistencyReport } from "./ConsistencyReport";
import { DEFAULT_STATS_STATE, STATS_REPORTS, type Sort, type StatsViewState } from "./statsState";
import { newCoverageTableWidths } from "./newCoverageTableLayout";

type VisitField = "name" | "place" | "new-visit" | "previous-visit";

const METRIC_LABELS: Record<NewCoverageMetric, string> = {
  "all-time": "New visits (all time)",
  "past-year": "New visits (past year)",
};

export function statsBucketLabel(value: string, group: StatsGrouping, order?: DateFormat) {
  return group === "year"
    ? value.slice(0, 4)
    : formatEnglishDate(
        new Date(`${value}T00:00:00Z`),
        { month: "long", year: "numeric", timeZone: "UTC" },
        order,
      );
}

export type StatsMapTarget =
  | { kind: "entity"; entityId: string; entityKind: "path" | "park"; name: string }
  | { kind: "workout"; workoutId: string };

function nextSort<F extends string>(current: Sort<F>, field: F): Sort<F> {
  return {
    field,
    direction: current.field === field && current.direction === "desc" ? "asc" : "desc",
  };
}

function SortHeader<F extends string>({
  field,
  label,
  sort,
  onSort,
  help,
}: {
  field: F;
  label: string;
  sort: Sort<F>;
  onSort: (field: F) => void;
  help?: string;
}) {
  const selected = sort.field === field;
  const button = (
    <button type="button" onClick={() => onSort(field)}>
      <span className="column-label">{label}</span>
      <SortIndicator direction={selected ? sort.direction : undefined} />
    </button>
  );
  return (
    <th
      scope="col"
      aria-sort={selected ? (sort.direction === "asc" ? "ascending" : "descending") : "none"}
    >
      {help ? (
        <Tooltip content={help} portal multiline focusable={false} className="stats-header-tooltip">
          {button}
        </Tooltip>
      ) : (
        button
      )}
    </th>
  );
}

function useReportRead<T extends { scope: StatsReportScope }>(
  scope: StatsReportScope | undefined,
  path: string | undefined,
  refresh: number,
  onUnavailable: () => void,
  continuityKey: string,
) {
  const [state, setState] = useState<{
    path?: string;
    value?: T;
    error?: string;
    pending: boolean;
    continuityKey?: string;
    valuePath?: string;
    refresh?: number;
  }>({ pending: false });
  const unavailable = useRef(onUnavailable);
  unavailable.current = onUnavailable;
  useEffect(() => {
    if (!scope || !path) return;
    const controller = new AbortController();
    setState((current) => ({
      path,
      continuityKey,
      value: current.continuityKey === continuityKey ? current.value : undefined,
      valuePath: current.continuityKey === continuityKey ? current.valuePath : undefined,
      pending: true,
      refresh,
    }));
    void api<T>(path, { signal: controller.signal })
      .then((value) => {
        if (controller.signal.aborted) return;
        if (
          value.scope.id !== scope.id ||
          value.scope.dataGeneration !== scope.dataGeneration ||
          value.scope.coverageDisplayRevision !== scope.coverageDisplayRevision ||
          value.scope.coverageDisplayPolicy !== scope.coverageDisplayPolicy
        )
          throw new Error("Report scope changed");
        setState({ path, valuePath: path, continuityKey, value, pending: false, refresh });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 404) {
          unavailable.current();
          return;
        }
        setState((current) => ({
          ...current,
          path,
          pending: false,
          error:
            error instanceof ApiError && error.status === 422
              ? "This report page exceeds the response limit. Reduce rows per page in Preferences."
              : "This report could not be loaded. Please try again.",
        }));
      });
    return () => controller.abort();
  }, [path, scope?.id, refresh, continuityKey]);
  const compatible = state.continuityKey === continuityKey;
  return {
    value: compatible ? state.value : undefined,
    pending: !scope || state.path !== path || state.pending || state.refresh !== refresh,
    current: compatible && state.valuePath === path && state.value?.scope.id === scope?.id,
    error: compatible && state.path === path ? state.error : undefined,
  };
}

function usePagingScroll(value: unknown, pending: boolean, current: boolean) {
  const tabActive = useTabActive();
  const ref = useRef<HTMLDivElement>(null);
  useTableRowDividers(ref);
  const position = useRef<(ContentScrollPosition & { top: number; left: number }) | undefined>(
    undefined,
  );
  useLayoutEffect(() => {
    if (!tabActive || !current || pending || !position.current) return;
    const saved = position.current;
    position.current = undefined;
    if (ref.current) {
      ref.current.scrollTop = saved.top;
      ref.current.scrollLeft = saved.left;
    }
    restoreContentScroll(saved);
  }, [tabActive, value, pending, current]);
  return {
    ref,
    reset(scroll = true) {
      position.current = undefined;
      if (scroll && ref.current) ref.current.scrollTop = 0;
    },
    capture() {
      position.current = {
        ...captureContentScroll(ref.current),
        top: ref.current?.scrollTop ?? 0,
        left: ref.current?.scrollLeft ?? 0,
      };
    },
  };
}

function NewVisitsCount({
  count,
  label,
  actionKey,
  disabled,
  onActivate,
}: {
  count: number;
  label: string;
  actionKey: string;
  disabled: boolean;
  onActivate: (trigger: HTMLButtonElement) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const activate = () => {
    if (!disabled && trigger.current) onActivate(trigger.current);
  };
  return (
    <button
      ref={trigger}
      type="button"
      className="table-cell-link"
      disabled={disabled}
      aria-label={label}
      onClick={activate}
    >
      <TableCellValue
        text={count.toLocaleString()}
        touchAction={{ key: actionKey, onActivate: activate }}
      />
    </button>
  );
}

function NewVisitsDialog({
  scope,
  group,
  bucket,
  metric,
  count,
  pageSize,
  preferEnglish = false,
  refresh,
  onUnavailable,
  onClose,
  returnFocus,
  onShowOnMap,
}: {
  scope: StatsReportScope;
  group: StatsGrouping;
  bucket: string;
  metric: NewCoverageMetric;
  count: number;
  pageSize: number;
  preferEnglish?: boolean;
  refresh: number;
  onUnavailable: () => void;
  onClose: () => void;
  returnFocus: () => void;
  onShowOnMap?: (target: StatsMapTarget) => void;
}) {
  const searchId = useId();
  const closeButton = useRef<HTMLButtonElement>(null);
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<Sort<VisitField>>({ field: "new-visit", direction: "desc" });
  const [attempt, setAttempt] = useState(0);
  const effectivePageSize = tablePageSize(pageSize);
  const rowSlots = tableRowSlots(count, pageSize);
  const lastPagination = useRef<Pagination | undefined>(undefined);
  useEffect(() => {
    if (input === search) return;
    const timer = window.setTimeout(() => {
      setSearch(input);
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [input, search]);
  const params = new URLSearchParams({
    generation: String(scope.dataGeneration),
    groupBy: group,
    bucketStart: bucket,
    metric,
    search,
    page: String(page),
    pageSize: String(effectivePageSize),
    sort: `${sort.field}:${sort.direction}`,
  });
  const path = `/api/stats/report-scopes/${scope.id}/new-coverage/visits?${params}`;
  const result = useReportRead<NewCoverageVisitList>(
    scope,
    path,
    refresh + attempt,
    onUnavailable,
    `${scope.id}:${group}:${bucket}:${metric}:${preferEnglish}`,
  );
  const data = result.value;
  useLayoutEffect(() => {
    if (data && result.current && !result.pending) lastPagination.current = data.pagination;
  }, [data, result.current, result.pending]);
  const pagination = data?.pagination ??
    lastPagination.current ?? {
      page,
      pageSize: effectivePageSize,
      totalItems: count,
      totalPages: Math.ceil(count / effectivePageSize),
    };
  const paging = usePagingScroll(data, result.pending, result.current);
  const appliedSearch = useRef(search);
  useLayoutEffect(() => {
    paging.reset(false);
  }, [search]);
  useLayoutEffect(() => {
    if (data && result.current && !result.pending && appliedSearch.current !== search) {
      paging.reset();
      appliedSearch.current = search;
    }
  }, [data, result.current, result.pending, search]);
  const updating = result.pending || !result.current || input !== search;
  useEffect(() => {
    if (!result.current || result.pending) return;
    if (data && data.totalVisits !== count) onUnavailable();
    else if (data && page > Math.max(1, data.pagination.totalPages))
      setPage(Math.max(1, data.pagination.totalPages));
  }, [data, page, count, result.current, result.pending]);
  const dateFormat = useDateFormat();
  const inRange = (date: string) => date >= scope.range.startDate && date <= scope.range.endDate;
  const touchContext = JSON.stringify([scope, path, input, refresh, attempt, preferEnglish]);
  const showWorkout = (workoutId: string) => {
    if (updating || !onShowOnMap) return;
    onClose();
    onShowOnMap({ kind: "workout", workoutId });
  };
  const showEntity = (visit: NewCoverageVisit) => {
    if (updating || !onShowOnMap) return;
    onClose();
    onShowOnMap({
      kind: "entity",
      entityId: visit.entityId,
      entityKind: visit.entityKind,
      name: preferredName(visit.name, visit.englishName, preferEnglish).text,
    });
  };
  const dateCell = (visit: NewCoverageVisit, previous: boolean) => {
    const date = previous ? visit.previousVisit : visit.newVisit;
    const workoutId = previous ? visit.previousVisitWorkoutId : visit.newVisitWorkoutId;
    if (!date) return <span className="data-table-na">n/a</span>;
    return inRange(date) && workoutId && onShowOnMap ? (
      <button
        type="button"
        className="table-cell-link"
        key={`${visit.entityId}:${workoutId}:${date}`}
        aria-disabled={updating}
        onClick={() => showWorkout(workoutId)}
      >
        <TableCellValue
          text={formatDateOnly(date, dateFormat)}
          touchAction={{
            key: JSON.stringify([touchContext, visit.entityId, previous, workoutId, date]),
            onActivate: () => showWorkout(workoutId),
          }}
        />
      </button>
    ) : (
      <TableCellValue text={formatDateOnly(date, dateFormat)} />
    );
  };
  const columns: { field: VisitField; label: string }[] = [
    { field: "name", label: "Road/Path/Park" },
    { field: "place", label: "City/County/Region" },
    { field: "new-visit", label: "New visit" },
    ...(metric === "past-year"
      ? [{ field: "previous-visit" as const, label: "Previous visit" }]
      : []),
  ];
  const title = `${METRIC_LABELS[metric]} in ${statsBucketLabel(bucket, group, dateFormat)}`;
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <TableDialogContent
          className={`dialog-content stats-visits-dialog${metric === "past-year" ? " stats-visits-dialog--returns" : ""}`}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            returnFocus();
          }}
        >
          <div className="dialog-heading">
            <div>
              <Dialog.Title>{title}</Dialog.Title>
              <Dialog.Description className="visually-hidden">
                Named Coverage identities and the dates of their qualifying visits.
              </Dialog.Description>
            </div>
            <Dialog.Close ref={closeButton} className="icon-button" aria-label="Close new visits">
              &times;
            </Dialog.Close>
          </div>
          <SearchField
            label="Search roads, paths, parks, cities, or regions"
            id={searchId}
            value={input}
            maxLength={256}
            onChange={(event) => setInput(event.target.value)}
            placeholder="Search roads, paths, parks, cities, or regions"
          />
          {result.error && Boolean(data?.items.length) && (
            <div className="map-banner stats-visits-error" role="alert">
              <span>{result.error}</span>
              <button className="secondary" onClick={() => setAttempt((value) => value + 1)}>
                Retry
              </button>
            </div>
          )}
          <TableViewport
            stickyHeader
            scrollRef={paging.ref}
            className="data-table-scroll"
            busy={result.pending || input !== search}
            rowSlots={rowSlots}
            rowClassName="data-table-row-metric"
            rowSample={<span className="table-cell-value">{"\u00a0"}</span>}
            message={
              result.error
                ? data?.items.length
                  ? undefined
                  : result.error
                : !data
                  ? "Loading new visits..."
                  : !data.items.length
                    ? tableEmptyMessage("visits", { search: input })
                    : undefined
            }
            messageAction={
              result.error && !data?.items.length && !result.pending ? (
                <TableRetryAction
                  onRetry={() => setAttempt((value) => value + 1)}
                  focusRef={closeButton}
                />
              ) : undefined
            }
          >
            <DataTable fixedRows className="stats-visits-table">
              <thead>
                <tr>
                  {columns.map((column) => (
                    <SortHeader
                      key={column.field}
                      {...column}
                      sort={sort}
                      onSort={(field) => {
                        setSort((current) => nextSort(current, field));
                        setPage(1);
                      }}
                    />
                  ))}
                </tr>
              </thead>
              <tbody>
                {data &&
                  data.items.length > 0 &&
                  Array.from({ length: Math.max(rowSlots, data.items.length) }, (_, index) => {
                    const visit = data.items[index];
                    return visit ? (
                      <tr key={index}>
                        <td className={onShowOnMap ? "table-action-cell" : undefined}>
                          {onShowOnMap ? (
                            <button
                              key={visit.entityId}
                              type="button"
                              className="table-cell-link"
                              aria-disabled={updating}
                              onClick={() => showEntity(visit)}
                            >
                              <TableCellValue
                                text={
                                  preferredName(visit.name, visit.englishName, preferEnglish).text
                                }
                                alternateText={
                                  preferredName(visit.name, visit.englishName, preferEnglish)
                                    .alternate
                                }
                                touchAction={{
                                  key: JSON.stringify([
                                    touchContext,
                                    visit.entityKind,
                                    visit.entityId,
                                  ]),
                                  onActivate: () => showEntity(visit),
                                }}
                              />
                            </button>
                          ) : (
                            <TableCellValue
                              text={
                                preferredName(visit.name, visit.englishName, preferEnglish).text
                              }
                              alternateText={
                                preferredName(visit.name, visit.englishName, preferEnglish)
                                  .alternate
                              }
                            />
                          )}
                        </td>
                        <td>
                          <TableCellValue
                            text={
                              preferredName(visit.place, visit.englishPlace, preferEnglish).text
                            }
                            alternateText={
                              preferredName(visit.place, visit.englishPlace, preferEnglish)
                                .alternate
                            }
                          />
                        </td>
                        <td
                          className={
                            onShowOnMap && inRange(visit.newVisit) ? "table-action-cell" : undefined
                          }
                        >
                          {dateCell(visit, false)}
                        </td>
                        {metric === "past-year" && (
                          <td
                            className={
                              onShowOnMap && visit.previousVisit && inRange(visit.previousVisit)
                                ? "table-action-cell"
                                : undefined
                            }
                          >
                            {dateCell(visit, true)}
                          </td>
                        )}
                      </tr>
                    ) : (
                      <tr key={index} hidden aria-hidden="true">
                        <td colSpan={columns.length} />
                      </tr>
                    );
                  })}
              </tbody>
            </DataTable>
          </TableViewport>
          <TableFooter>
            <PageNavigation
              value={pagination}
              label="New visit pages"
              reserveTotalPages={Math.ceil(count / effectivePageSize)}
              busy={result.pending || !result.current || input !== search}
              unavailable={
                (!data && !lastPagination.current) || (Boolean(result.error) && !result.current)
              }
              onPage={(next) => {
                paging.capture();
                setPage(next);
              }}
            />
          </TableFooter>
        </TableDialogContent>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function StatsPage({
  accountKey,
  preferences,
  csrfToken,
  dateRange,
  onDateRangeSelected,
  onRecentDateRangesSaved,
  state,
  onStateChange,
  pollingIntervalSeconds,
  deletionRevision = 0,
  onShowOnMap,
}: {
  accountKey: string;
  preferences: Preferences;
  csrfToken: string;
  dateRange: DateRangePreference;
  onDateRangeSelected: (range: DateRangePreference) => void;
  onRecentDateRangesSaved: (ranges: string[]) => void;
  state: StatsViewState;
  onStateChange: Dispatch<SetStateAction<StatsViewState>>;
  pollingIntervalSeconds: number;
  deletionRevision?: number;
  onShowOnMap?: (target: StatsMapTarget) => void;
}) {
  const tabActive = useTabActive();
  const active =
    STATS_REPORTS.find((report) => report.id === state.activeReport) ?? STATS_REPORTS[0];
  const coverageSelected = active.id === "new-coverage";
  const consistencyVisited = useRef(!coverageSelected);
  if (!coverageSelected) consistencyVisited.current = true;
  const tabActiveRef = useRef(tabActive);
  tabActiveRef.current = tabActive && coverageSelected;
  const recent = useRecentDateRanges(preferences, onRecentDateRangesSaved);
  const [customOpen, setCustomOpen] = useState(false);
  const [rangeError, setRangeError] = useState("");
  const rangeSaveChain = useRef(Promise.resolve());
  const rangeSaveSequence = useRef(0);
  const rangeKey = `${dateRange}:${preferences.timezone}:${preferences.firstWeekday}`;
  const scopeKey = `${accountKey}:${rangeKey}:${deletionRevision}`;
  const current =
    state.newCoverage.rangeKey === rangeKey
      ? state.newCoverage
      : { ...state.newCoverage, rangeKey, sort: DEFAULT_STATS_STATE.newCoverage.sort, page: 1 };
  const currentRef = useRef(current);
  currentRef.current = current;
  const [prepared, setPrepared] = useState<{ key: string; scope: StatsReportScope }>();
  const scope = prepared?.key === scopeKey ? prepared.scope : undefined;
  const [scopeAttempt, setScopeAttempt] = useState(0);
  const [prepareError, setPrepareError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [dialog, setDialog] = useState<{
    bucket: string;
    metric: NewCoverageMetric;
    count: number;
    trigger: HTMLButtonElement;
  }>();
  const heading = useRef<HTMLHeadingElement>(null);
  const renewalTimer = useRef<number | undefined>(undefined);
  const renewals = useRef(0);
  const preparing = useRef(false);
  const refreshAction = useRef<() => void>(() => undefined);
  useEffect(() => {
    onStateChange((old) =>
      old.newCoverage.rangeKey === rangeKey
        ? old
        : {
            ...old,
            newCoverage: {
              ...old.newCoverage,
              rangeKey,
              page: 1,
              sort: DEFAULT_STATS_STATE.newCoverage.sort,
            },
          },
    );
    renewals.current = 0;
    setDialog(undefined);
  }, [rangeKey]);
  useEffect(() => {
    window.clearTimeout(renewalTimer.current);
    renewalTimer.current = undefined;
    renewals.current = 0;
  }, [scopeKey]);
  useEffect(() => {
    if (!coverageSelected) {
      preparing.current = false;
      setPrepared(undefined);
      setPrepareError("");
      setDialog(undefined);
      window.clearTimeout(renewalTimer.current);
      renewalTimer.current = undefined;
      return;
    }
    const controller = new AbortController();
    let owned: StatsReportScope | undefined;
    preparing.current = true;
    setPrepared(undefined);
    setPrepareError("");
    setDialog(undefined);
    const release = (value: StatsReportScope) => {
      void api<void>(
        `/api/stats/report-scopes/${value.id}`,
        { method: "DELETE", keepalive: true },
        csrfToken,
      ).catch(() => undefined);
    };
    void api<StatsReportScope>(
      "/api/stats/report-scopes",
      {
        method: "POST",
        body: JSON.stringify(dateRangeRequest(dateRange, preferences.timezone)),
        signal: controller.signal,
      },
      csrfToken,
    )
      .then((value) => {
        if (controller.signal.aborted) {
          release(value);
          return;
        }
        owned = value;
        preparing.current = false;
        setPrepared({ key: scopeKey, scope: value });
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          preparing.current = false;
          setPrepareError("New Coverage could not be prepared. Please try again.");
          renewScope("unavailable");
        }
      });
    return () => {
      controller.abort();
      preparing.current = false;
      if (owned) release(owned);
    };
  }, [scopeKey, scopeAttempt, csrfToken, coverageSelected]);
  useEffect(() => {
    if (!tabActive || !coverageSelected) return;
    const update = () => {
      if (document.visibilityState !== "hidden") refreshAction.current();
    };
    const timer = window.setInterval(
      update,
      Math.max(10, Math.min(60, pollingIntervalSeconds)) * 1000,
    );
    document.addEventListener("visibilitychange", update);
    window.addEventListener("focus", update);
    window.addEventListener("online", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("focus", update);
      window.removeEventListener("online", update);
    };
  }, [tabActive, pollingIntervalSeconds, coverageSelected]);
  const wasInactive = useRef(false);
  useLayoutEffect(() => {
    if (tabActive) {
      if (wasInactive.current) refreshAction.current();
      wasInactive.current = false;
    } else {
      wasInactive.current = true;
      setDialog(undefined);
      setCustomOpen(false);
      window.clearTimeout(renewalTimer.current);
      renewalTimer.current = undefined;
    }
  }, [tabActive]);
  useEffect(() => () => window.clearTimeout(renewalTimer.current), []);
  function renewScope(reason: "stale" | "unavailable" = "stale") {
    if (!tabActiveRef.current) return;
    if (renewalTimer.current != null) return;
    setDialog(undefined);
    setPrepared(undefined);
    if (renewals.current >= 3) {
      setPrepareError(
        reason === "stale"
          ? "Coverage is changing. Please retry the report in a moment."
          : "New Coverage could not be refreshed. Please try again.",
      );
      return;
    }
    const delay = 250 * 2 ** renewals.current++;
    renewalTimer.current = window.setTimeout(() => {
      renewalTimer.current = undefined;
      setScopeAttempt((value) => value + 1);
    }, delay);
  }
  refreshAction.current = () => {
    if (!tabActiveRef.current) return;
    if (preparing.current || renewalTimer.current != null) return;
    if (!scope) {
      renewals.current = 0;
      setScopeAttempt((value) => value + 1);
    } else if (Date.parse(scope.expiresAt) <= Date.now() + 5000) {
      renewals.current = 0;
      renewScope();
    } else setRefresh((value) => value + 1);
  };
  const params = new URLSearchParams({
    generation: String(scope?.dataGeneration),
    groupBy: current.groupBy,
    sort: `${current.sort.field}:${current.sort.direction}`,
    page: String(current.page),
    pageSize: String(preferences.pageSize),
  });
  const path =
    scope && coverageSelected
      ? `/api/stats/report-scopes/${scope.id}/new-coverage?${params}`
      : undefined;
  const result = useReportRead<NewCoverageBucketList>(scope, path, refresh, renewScope, scopeKey);
  const data = result.value;
  const reportRowSlots = tableRowSlots(data?.pagination.totalItems, preferences.pageSize);
  const displayedGroup = data?.groupBy ?? current.groupBy;
  const reportError = prepareError || result.error;
  const retryReport = () => {
    if (prepareError) {
      renewals.current = 0;
      window.clearTimeout(renewalTimer.current);
      renewalTimer.current = undefined;
      setScopeAttempt((value) => value + 1);
    } else setRefresh((value) => value + 1);
  };
  const [visibleReportError, setVisibleReportError] = useState<string>();
  const reportRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const report = reportRef.current;
    if (!report) return;
    const alignFeedback = () => {
      const bounds = report.getBoundingClientRect();
      report.style.setProperty("--report-feedback-center", `${bounds.left + bounds.width / 2}px`);
      report.style.setProperty("--report-feedback-width", `${bounds.width}px`);
    };
    alignFeedback();
    const observer =
      typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(alignFeedback);
    observer?.observe(report);
    window.addEventListener("resize", alignFeedback);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", alignFeedback);
    };
  }, []);
  useEffect(() => {
    setVisibleReportError(undefined);
    if (!reportError) return;
    if (!data) {
      setVisibleReportError(reportError);
      return;
    }
    const timer = window.setTimeout(() => setVisibleReportError(reportError), 500);
    return () => window.clearTimeout(timer);
  }, [reportError, Boolean(data)]);
  const paging = usePagingScroll(data, result.pending, result.current);
  useEffect(() => {
    if (!data || !result.current || result.pending) return;
    renewals.current = 0;
    if (current.page > Math.max(1, data.pagination.totalPages)) {
      const page = Math.max(1, data.pagination.totalPages);
      onStateChange((old) => ({ ...old, newCoverage: { ...old.newCoverage, page } }));
    }
  }, [data, current.page, result.current, result.pending]);
  async function selectRange(next: DateRangePreference) {
    if (next === dateRange) return;
    if (dateRange === next) return;
    onDateRangeSelected(next);
    setDialog(undefined);
    setRangeError("");
    const sequence = ++rangeSaveSequence.current;
    const request = rangeSaveChain.current.then(() =>
      api<Preferences>(
        "/api/me/preferences",
        { method: "PATCH", body: JSON.stringify({ dateRange: next }) },
        csrfToken,
      ),
    );
    rangeSaveChain.current = request.then(
      () => undefined,
      () => undefined,
    );
    try {
      const saved = await request;
      recent.saved(saved.recentCustomDateRanges);
    } catch {
      if (sequence === rangeSaveSequence.current)
        setRangeError(
          "Your default date range was not saved. This report will continue using your selection.",
        );
    }
  }
  function updateReport(patch: Partial<StatsViewState["newCoverage"]>) {
    onStateChange((old) => ({ ...old, newCoverage: { ...currentRef.current, ...patch } }));
  }
  function selectGrouping(group: "month" | "year") {
    updateReport({ groupBy: group, page: 1, sort: DEFAULT_STATS_STATE.newCoverage.sort });
    setDialog(undefined);
  }
  useKeyboardShortcut("stats", reportRef, (shortcut) => {
    if (!coverageSelected || shortcut.kind !== "stats" || shortcut.group === "week") return false;
    if (currentRef.current.groupBy !== shortcut.group) selectGrouping(shortcut.group);
    return true;
  });
  return (
    <main className="stats-page">
      <NavigationPane
        title="Reports"
        label="Reports"
        value={active.id}
        items={STATS_REPORTS.map((report) => ({
          value: report.id,
          label: report.id === "new-coverage" ? "New coverage" : report.title,
        }))}
        onSelect={(id) => {
          if (id === active.id) return;
          const report = STATS_REPORTS.find((item) => item.id === id);
          if (!report) return;
          setDialog(undefined);
          setPrepared(undefined);
          onStateChange((old) => ({ ...old, activeReport: report.id }));
        }}
        controls={
          <DateRangePicker
            range={dateRange}
            recent={recent.history}
            onSelect={(next) => void selectRange(next)}
            onCustom={() => setCustomOpen(true)}
          />
        }
      />
      <div className="stats-report-viewport content-background">
        <ContentBackground />
        <section
          ref={reportRef}
          className={`stats-report stats-report--titled${coverageSelected ? " stats-report--coverage" : ""}`}
          data-app-content
          data-app-scroll
          tabIndex={-1}
          aria-labelledby="stats-report-heading"
        >
          <header className="stats-heading page-centered">
            <h1 id="stats-report-heading" ref={heading} tabIndex={-1}>
              {active.title}
            </h1>
          </header>
          {rangeError && (
            <div className="stats-message dismissible-notice" role="status">
              <span>{rangeError}</span>
              <NoticeDismissButton onDismiss={() => setRangeError("")} />
            </div>
          )}
          {consistencyVisited.current && (
            <div
              hidden={coverageSelected}
              inert={coverageSelected}
              className="consistency-report-container"
            >
              <ConsistencyReport
                accountKey={accountKey}
                preferences={preferences}
                dateRange={dateRange}
                deletionRevision={deletionRevision}
                pollingIntervalSeconds={pollingIntervalSeconds}
                active={!coverageSelected}
                state={state.consistency}
                onChange={(consistency) => onStateChange((old) => ({ ...old, consistency }))}
              />
            </div>
          )}
          <div hidden={!coverageSelected} inert={!coverageSelected} className="new-coverage-report">
            <div className="stats-table-frame page-centered" data-paging-region>
              <SegmentedField label="Show new visits by">
                {(["month", "year"] as const).map((group) => (
                  <button
                    key={group}
                    type="button"
                    aria-pressed={current.groupBy === group}
                    onClick={() => selectGrouping(group)}
                  >
                    {group === "month" ? "Month" : "Year"}
                  </button>
                ))}
              </SegmentedField>
              <TableViewport
                stickyHeader
                flush
                scrollRef={paging.ref}
                className="data-table-scroll"
                busy={(!scope && !prepareError) || result.pending}
                fitPageRows
                rowSlots={reportRowSlots}
                rowClassName="data-table-row-metric"
                rowSample={<span className="table-cell-value">{"\u00a0"}</span>}
                scrollLabel="New Coverage results"
                message={
                  !data?.items.length && reportError
                    ? reportError
                    : !data
                      ? prepareError || result.error
                        ? "Report unavailable."
                        : "Loading new coverage..."
                      : !data.items.length
                        ? tableEmptyMessage("coverage results")
                        : undefined
                }
                messageAction={
                  !data?.items.length &&
                  reportError &&
                  visibleReportError === reportError &&
                  !preparing.current &&
                  (!scope || !result.pending) ? (
                    <TableRetryAction onRetry={retryReport} focusRef={heading} />
                  ) : undefined
                }
              >
                <DataTable
                  fixedRows
                  className="stats-table"
                  pinnedColumns={{ left: [0] }}
                  fitContentColumns={[0]}
                  fixedColumnWidths={newCoverageTableWidths}
                >
                  <thead>
                    <tr>
                      <SortHeader
                        field="bucket"
                        label={displayedGroup === "month" ? "Month" : "Year"}
                        sort={current.sort}
                        onSort={(field) =>
                          updateReport({ sort: nextSort(current.sort, field), page: 1 })
                        }
                      />
                      <SortHeader
                        field="all-time"
                        label={METRIC_LABELS["all-time"]}
                        sort={current.sort}
                        onSort={(field) =>
                          updateReport({ sort: nextSort(current.sort, field), page: 1 })
                        }
                      />
                      <SortHeader
                        field="past-year"
                        label={METRIC_LABELS["past-year"]}
                        help={"Includes first visits and return\nvisits after more than one year"}
                        sort={current.sort}
                        onSort={(field) =>
                          updateReport({ sort: nextSort(current.sort, field), page: 1 })
                        }
                      />
                    </tr>
                  </thead>
                  <tbody>
                    {/* Positional rows stay mounted while grouping or paging replaces their values. */}
                    {data?.items.map((bucket, index) => (
                      <tr key={index}>
                        <td>
                          <TableCellValue
                            text={statsBucketLabel(
                              bucket.bucketStart,
                              displayedGroup,
                              preferences.dateFormat,
                            )}
                          />
                        </td>
                        {(["all-time", "past-year"] as const).map((metric) => {
                          const count = metric === "all-time" ? bucket.allTime : bucket.pastYear;
                          return (
                            <td key={metric} className={count ? "table-action-cell" : undefined}>
                              {count ? (
                                <NewVisitsCount
                                  count={count}
                                  actionKey={JSON.stringify([
                                    scopeKey,
                                    scope,
                                    path,
                                    refresh,
                                    displayedGroup,
                                    bucket.bucketStart,
                                    metric,
                                    count,
                                  ])}
                                  disabled={!scope || result.pending || !result.current}
                                  label={`${METRIC_LABELS[metric]} in ${statsBucketLabel(bucket.bucketStart, displayedGroup, preferences.dateFormat)}: ${count.toLocaleString()}`}
                                  onActivate={(trigger) =>
                                    setDialog({
                                      bucket: bucket.bucketStart,
                                      metric,
                                      count,
                                      trigger,
                                    })
                                  }
                                />
                              ) : (
                                <span className="stats-zero">0</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </DataTable>
              </TableViewport>
              <TableFooter flush>
                <PageNavigation
                  value={data?.pagination ?? { page: 1, totalPages: 0 }}
                  label="New Coverage pages"
                  keyboardDefault
                  busy={!data || result.pending || !result.current}
                  unavailable={Boolean(result.error) && !result.current}
                  onPage={(page) => {
                    paging.capture();
                    updateReport({ page });
                  }}
                />
              </TableFooter>
            </div>
            {visibleReportError &&
              visibleReportError === reportError &&
              Boolean(data?.items.length) && (
                <div className="map-banner stats-report-feedback" role="alert">
                  <span>{visibleReportError}</span>
                  <button className="secondary" onClick={retryReport}>
                    Retry
                  </button>
                </div>
              )}
          </div>
        </section>
      </div>
      <CustomDateRangeDialog
        open={customOpen}
        onOpenChange={setCustomOpen}
        range={dateRange}
        onApply={(next) => void selectRange(next)}
      />
      {dialog && scope && coverageSelected && (
        <NewVisitsDialog
          key={`${scope.id}:${dialog.bucket}:${dialog.metric}`}
          scope={scope}
          group={displayedGroup}
          bucket={dialog.bucket}
          metric={dialog.metric}
          count={dialog.count}
          pageSize={preferences.pageSize}
          preferEnglish={preferences.preferEnglishMapLabels ?? false}
          refresh={refresh}
          onUnavailable={renewScope}
          onClose={() => setDialog(undefined)}
          onShowOnMap={onShowOnMap}
          returnFocus={() => {
            if (dialog.trigger.isConnected) dialog.trigger.focus();
            else heading.current?.focus();
          }}
        />
      )}
    </main>
  );
}
