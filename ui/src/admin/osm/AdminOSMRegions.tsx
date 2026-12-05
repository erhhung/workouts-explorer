import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type RefObject,
} from "react";
import { api, type BaseMapsConfig, type Session } from "../../common/api";
import { DataTable, TableCaption, TableFooter } from "../../common/components/DataTable";
import * as Dialog from "../../common/components/Dialog";
import { NoticeDismissButton } from "../../common/components/NoticeDismissButton";
import { PageNavigation } from "../../common/components/PageNavigation";
import { useTabActive } from "../../common/components/RetainedTab";
import { SearchField } from "../../common/components/SearchField";
import { TableActionMenuContent } from "../../common/components/TableActionMenuContent";
import { TableViewport } from "../../common/components/TableViewport";
import { TextAction } from "../../common/components/TextAction";
import { Tooltip, dismissActivePortalTooltip } from "../../common/components/Tooltip";
import { useKeyboardShortcut } from "../../common/keyboardShortcuts";
import { tableEmptyMessage } from "../../common/tableMessages";
import { useAdminPreferences } from "../AdminPreferences";
import {
  clearBoundaryView,
  readBoundaryView,
  recoverBoundaryModule,
  rememberBoundaryView,
} from "./boundaryModuleRecovery";
import { OSMRegionBoundaryDialog } from "./OSMRegionBoundaryDialog";
import { OSMRegionProgressDialog } from "./OSMRegionProgressDialog";
import {
  REGION_COLUMNS,
  baseRegionStatus,
  canOpenStatusProgress,
  canViewRegionProgress,
  catalogPending,
  elapsedTotal,
  exactBytes,
  osmBytes,
  regionDatabaseTotalBytes,
  regionDate,
  regionExactTime,
  regionStatus,
  regionValue,
  retainedBuildBytes,
  updateActive,
  updateStatus,
  type CatalogRefresh,
  type OSMCatalogs,
  type OSMRegion,
  type RegionSort,
  type RegionUpdate,
} from "./osmRegions";
export { osmBytes } from "./osmRegions";
export type { CatalogRefresh, OSMCatalogs, OSMRegion } from "./osmRegions";

const KEY = ["admin-osm-regions"];
const DISABLED_NOTICE_KEY = "workouts:admin:region-updates-disabled-notice";
function RegionPolicyTooltip({ region, children }: { region: OSMRegion; children: ReactElement }) {
  if (regionStatus(region) !== "Stale") return children;
  return (
    <Tooltip
      content="Updated matcher policies require reprocessing"
      label={
        canOpenStatusProgress(region) ? `View job progress for ${region.name}: Stale` : undefined
      }
      asChild
      portal
      followPointer
      dismissOnPointerDown
      className="osm-regions-status-tooltip"
    >
      {children}
    </Tooltip>
  );
}

function dismissedUpdatesNoticeSession() {
  try {
    return sessionStorage.getItem(DISABLED_NOTICE_KEY);
  } catch {
    return null;
  }
}
const NUMERIC = [
  "pbfModifiedAt",
  "pbfBytes",
  "downloadedAt",
  "generation",
  "databaseBytes",
  "workoutCount",
] as const;
function useNameColumnWidth(table: RefObject<HTMLTableElement | null>) {
  useLayoutEffect(() => {
    const element = table.current;
    if (!element) return;
    const update = () => {
      const section = element.closest<HTMLElement>(".data-table-section"),
        parent = section?.parentElement,
        rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      let width = element.getBoundingClientRect().width - 7 * rem;
      if (parent) {
        const style = getComputedStyle(parent);
        const available =
          parent.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        const inset = section!.getBoundingClientRect().width - element.parentElement!.clientWidth;
        width = Math.max(64 * rem, Math.min(available, 80 * rem) - inset);
        element.style.width = `${width + 7 * rem}px`;
        const columns = element.querySelectorAll("col");
        [26.6, 14, 14, 14.4, 11, 15].forEach((track, index) => {
          if (index > 0)
            columns[index].style.width =
              `${((track / 107) * 94 * width) / 100 - (index === 2 ? rem : 0)}px`;
        });
      }
      if (width <= 0) return;
      const actions = element
        .querySelector("th.data-table-actions-heading")!
        .getBoundingClientRect().width;
      const unit = (width * 0.94) / 107;
      const previousStatus = width - 95 * unit - actions;
      // Transfer a tenth of both original tracks; Status remains the flexible
      // last track so the fixed ellipsis boundary cannot develop spare space.
      element.style.setProperty(
        "--osm-regions-name-width",
        `${25 * unit + 1.6 * unit + 0.1 * previousStatus}px`,
      );
    };
    update();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : undefined;
    observer?.observe(element);
    if (element.closest(".data-table-section")?.parentElement)
      observer?.observe(element.closest(".data-table-section")!.parentElement!);
    window.addEventListener("resize", update);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [table]);
}
type Numeric = (typeof NUMERIC)[number];
function useExtents(regions: OSMRegion[], table: RefObject<HTMLTableElement | null>) {
  const display = useAdminPreferences();
  const candidates = useMemo(
    () =>
      Object.fromEntries(
        NUMERIC.map((field) => [
          field,
          [...new Set(regions.map((region) => regionValue(region, field, display)))],
        ]),
      ) as Record<Numeric, string[]>,
    [regions, display],
  );
  const fallback = useMemo(
    () =>
      Object.fromEntries(
        NUMERIC.map((field) => [
          field,
          candidates[field].reduce((a, b) => (b.length > a.length ? b : a), "n/a"),
        ]),
      ) as Record<Numeric, string>,
    [candidates],
  );
  const [measured, setMeasured] = useState(fallback);
  useLayoutEffect(() => {
    let alive = true;
    const measure = () => {
      if (!alive || !table.current) return;
      const style = getComputedStyle(
        table.current.querySelector(".workout-value-content") ?? table.current,
      );
      const probe = document.createElement("span");
      probe.setAttribute("aria-hidden", "true");
      Object.assign(probe.style, {
        position: "fixed",
        visibility: "hidden",
        left: "-10000px",
        whiteSpace: "pre",
        font: style.font,
        fontVariantNumeric: "tabular-nums",
        letterSpacing: style.letterSpacing,
      });
      document.body.append(probe);
      const next = { ...fallback };
      for (const field of NUMERIC) {
        let widest = 0;
        for (const value of candidates[field]) {
          probe.textContent = value;
          const width = probe.getBoundingClientRect().width;
          if (width > widest) {
            widest = width;
            next[field] = value;
          }
        }
      }
      probe.remove();
      setMeasured((old) => (NUMERIC.every((field) => old[field] === next[field]) ? old : next));
    };
    measure();
    void document.fonts?.ready.then(measure);
    document.fonts?.addEventListener("loadingdone", measure);
    return () => {
      alive = false;
      document.fonts?.removeEventListener("loadingdone", measure);
    };
  }, [candidates, fallback, table]);
  return measured;
}

function Value({
  region,
  field,
  extent,
}: {
  region: OSMRegion;
  field: RegionSort | "generation";
  extent?: string;
}) {
  const display = useAdminPreferences();
  const text = regionValue(region, field, display),
    unavailable = text === "n/a";
  const help =
    field === "workoutCount" && region.generation != null
      ? `${region.coverageRouteCount ?? 0} coverage routes${
          (region.coverageRouteCount ?? 0) < (region.workoutCount ?? 0) &&
          (region.missingRegionRouteCount ?? 0) > 0
            ? ` | ${region.missingRegionRouteCount} missing additional regions`
            : ""
        }`
      : field === "pbfModifiedAt"
        ? regionExactTime(region.pbfModifiedAt, display)
        : field === "pbfBytes"
          ? exactBytes(region.pbfBytes)
          : field === "downloadedAt"
            ? exactBytes(region.downloadedBytes)
            : field === "databaseBytes"
              ? exactBytes(region.databaseBytes)
              : field === "generation" && region.promotedAt
                ? [
                    regionDate(region.promotedAt, true, display),
                    elapsedTotal(region.generationElapsedSeconds),
                  ]
                    .filter(Boolean)
                    .join(" | ")
                : undefined;
  const progressClass =
    field === "workoutCount" && region.generation != null
      ? (region.coverageRouteCount ?? 0) === (region.workoutCount ?? 0)
        ? "osm-regions-workouts--complete"
        : (region.coverageRouteCount ?? 0) < (region.workoutCount ?? 0)
          ? "osm-regions-workouts--incomplete"
          : undefined
      : undefined;
  const content = <span className={unavailable ? "data-table-na" : progressClass}>{text}</span>;
  let value = help ? (
    <Tooltip
      content={help ?? ""}
      enabled={Boolean(help)}
      portal
      focusable={false}
      className={`osm-regions-value-tooltip${field === "generation" || field === "workoutCount" ? " osm-regions-generation-tooltip" : ""}`}
    >
      {content}
    </Tooltip>
  ) : (
    content
  );
  const buildBytes = field === "databaseBytes" ? retainedBuildBytes(region) : null;
  if (buildBytes !== null) {
    value = (
      <span className="osm-regions-database-usage">
        {region.databaseBytes !== null && (
          <>
            <Tooltip
              content={exactBytes(region.databaseBytes)!}
              focusable={false}
              className="osm-regions-value-tooltip"
            >
              <span>{osmBytes(region.databaseBytes, true)}</span>
            </Tooltip>
            <span className="osm-regions-build-usage"> + </span>
          </>
        )}
        <Tooltip
          content={exactBytes(buildBytes)!}
          focusable={false}
          className="osm-regions-value-tooltip"
        >
          <span className="osm-regions-build-usage">{osmBytes(buildBytes, true)}</span>
        </Tooltip>
      </span>
    );
  }
  return extent === undefined ? (
    value
  ) : (
    <span
      className={`table-value-lane${field === "generation" || field === "workoutCount" ? " osm-regions-generation-value" : ""}`}
      data-width-sample={extent}
    >
      <span className="workout-value-content">{value}</span>
    </span>
  );
}

function RegionActions({
  region,
  enabled,
  onBoundaries,
  updatesEnabled,
  onCommand,
  onProgress,
}: {
  region: OSMRegion;
  enabled: boolean;
  onBoundaries: () => void;
  updatesEnabled: boolean;
  onCommand: (
    action: "download" | "reprocess" | "pause" | "resume" | "cancel" | "clear" | "delete",
  ) => void;
  onProgress: () => void;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!enabled) setOpen(false);
  }, [enabled]);
  const status = regionStatus(region),
    running = status === "Downloading" || status === "Processing";
  const reprocess = status === "Ready" || status === "Stale";
  const update = region.update,
    active = updateActive(update),
    stopping = status === "Pausing" || update?.state === "canceling";
  const downloaded =
    region.downloadedBytes !== null || region.downloadedAt !== null || region.generation !== null;
  return (
    <DropdownMenu.Root open={open && enabled} onOpenChange={setOpen}>
      <DropdownMenu.Trigger
        className="data-table-action-trigger"
        aria-label={`Actions for ${region.name}`}
        disabled={!enabled}
      >
        <span aria-hidden="true">...</span>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <TableActionMenuContent>
          <DropdownMenu.Item onSelect={onBoundaries}>View boundaries</DropdownMenu.Item>
          {(running || canViewRegionProgress(region)) && (
            <>
              <DropdownMenu.Item disabled={!canViewRegionProgress(region)} onSelect={onProgress}>
                View job progress
              </DropdownMenu.Item>
              <DropdownMenu.Separator />
            </>
          )}
          {reprocess && !canViewRegionProgress(region) && <DropdownMenu.Separator />}
          {!active && status !== "Deleting" && status !== "Paused" && status !== "Failed" && (
            <DropdownMenu.Item
              disabled={!updatesEnabled || !region.available}
              onSelect={() => onCommand(reprocess ? "reprocess" : "download")}
            >
              {reprocess ? "Reprocess region" : "Download region"}
            </DropdownMenu.Item>
          )}
          {update && (status === "Paused" || status === "Failed") && (
            <DropdownMenu.Item disabled={!updatesEnabled} onSelect={() => onCommand("resume")}>
              Resume processing
            </DropdownMenu.Item>
          )}
          {active && status === "Processing" && (
            <DropdownMenu.Item
              disabled={!updatesEnabled || Boolean(update?.promoted)}
              onSelect={() => onCommand("pause")}
            >
              Pause processing
            </DropdownMenu.Item>
          )}
          {((active && status !== "Deleting") ||
            status === "Paused" ||
            (status === "Failed" && update?.resumable && !update.promoted)) && (
            <DropdownMenu.Item
              disabled={!updatesEnabled || stopping || Boolean(update?.promoted)}
              onSelect={() => onCommand("cancel")}
            >
              {status === "Paused" || update?.phase === "Processing"
                ? "Cancel processing"
                : "Cancel download"}
            </DropdownMenu.Item>
          )}
          {update && (status === "Failed" || status === "Canceled") && (
            <DropdownMenu.Item disabled={!updatesEnabled} onSelect={() => onCommand("clear")}>
              Clear job status
            </DropdownMenu.Item>
          )}
          {(downloaded || status === "Paused" || status === "Failed" || status === "Deleting") && (
            <>
              <DropdownMenu.Separator />
              <DropdownMenu.Item
                disabled={!updatesEnabled || active || status === "Deleting" || running || stopping}
                className="danger-item"
                onSelect={() => onCommand("delete")}
              >
                Delete region
              </DropdownMenu.Item>
            </>
          )}
        </TableActionMenuContent>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function AdminOSMRegions({
  session,
  polling,
  headingId,
  baseMaps,
}: {
  session: Session;
  polling: number;
  headingId: string;
  baseMaps: BaseMapsConfig;
}) {
  const display = useAdminPreferences();
  const active = useTabActive(),
    activeRef = useRef(active);
  activeRef.current = active;
  const client = useQueryClient(),
    submitLock = useRef(false),
    table = useRef<HTMLTableElement>(null),
    scroll = useRef<HTMLDivElement>(null),
    heading = useRef<HTMLHeadingElement>(null);
  const boundaryRecovery = useRef(readBoundaryView(session.id));
  const [search, setSearch] = useState(boundaryRecovery.current?.search ?? ""),
    [showAll, setShowAll] = useState(boundaryRecovery.current?.showAll ?? false),
    [page, setPage] = useState(boundaryRecovery.current?.page ?? 1);
  const [noticeDismissedFor, setNoticeDismissedFor] = useState(dismissedUpdatesNoticeSession);
  useKeyboardShortcut("osm-regions", table, (shortcut) => {
    if (shortcut.kind !== "osm-regions" || !activeRef.current) return false;
    setShowAll((current) => !current);
    setPage(1);
    return true;
  });
  const [sort, setSort] = useState<{ field: RegionSort; direction: "asc" | "desc" }>(
    boundaryRecovery.current?.sort ?? {
      field: "name",
      direction: "asc",
    },
  );
  const [selected, setSelected] = useState<OSMRegion>();
  const [deleteTarget, setDeleteTarget] = useState<OSMRegion>();
  const deleteCancel = useRef<HTMLButtonElement>(null),
    deleteFocus = useRef<HTMLButtonElement | null>(null);
  const [progressId, setProgressId] = useState<string>();
  const progressFocus = useRef<HTMLButtonElement | null>(null);
  const commandLock = useRef(false),
    commandFocus = useRef<HTMLButtonElement | null>(null);
  const lastSelected = useRef<string | undefined>(undefined);
  const query = useQuery({
    queryKey: KEY,
    queryFn: ({ signal }) => api<OSMCatalogs>("/api/admin/osm/regions", { signal }),
    enabled: active,
    refetchInterval: (query) =>
      active
        ? Math.min(
            polling * 1000,
            progressId || catalogPending(query.state.data?.refresh)
              ? 5000
              : query.state.data?.regions.some((region) => updateActive(region.update))
                ? 10000
                : Infinity,
          )
        : false,
    refetchIntervalInBackground: false,
  });
  useEffect(() => {
    if (query.data?.updatesEnabled && noticeDismissedFor === session.id) {
      setNoticeDismissedFor(null);
      try {
        sessionStorage.removeItem(DISABLED_NOTICE_KEY);
      } catch {
        /* In-memory dismissal still works. */
      }
    }
  }, [query.data?.updatesEnabled, noticeDismissedFor, session.id]);
  const refresh = useMutation({
    mutationFn: () =>
      api<CatalogRefresh>(
        "/api/admin/osm/catalog-refreshes",
        { method: "POST", body: "{}" },
        session.csrfToken,
      ),
    onSuccess: async (job) => {
      await client.cancelQueries({ queryKey: KEY, exact: true });
      if (client.getQueryData<Session>(["admin-session"])?.id !== session.id) return;
      client.setQueryData<OSMCatalogs>(KEY, (old) => (old ? { ...old, refresh: job } : old));
      void client.invalidateQueries({ queryKey: KEY, exact: true });
    },
    onSettled: () => {
      submitLock.current = false;
    },
  });
  const command = useMutation({
    mutationFn: ({
      region,
      action,
    }: {
      region: OSMRegion;
      action: "download" | "reprocess" | "pause" | "resume" | "cancel" | "clear" | "delete";
    }) =>
      api<RegionUpdate>(
        action === "download" || action === "reprocess" || action === "delete"
          ? "/api/admin/osm/region-updates"
          : `/api/admin/osm/region-updates/${region.update!.id}/commands`,
        {
          method: "POST",
          body: JSON.stringify(
            action === "download" || action === "reprocess" || action === "delete"
              ? { regionId: region.id, action }
              : { action },
          ),
        },
        session.csrfToken,
      ),
    onSuccess: async (update) => {
      setDeleteTarget(undefined);
      await client.cancelQueries({ queryKey: KEY, exact: true });
      if (client.getQueryData<Session>(["admin-session"])?.id !== session.id) return;
      client.setQueryData<OSMCatalogs>(KEY, (old) =>
        old
          ? {
              ...old,
              regions: old.regions.map((region) =>
                region.id === update.regionId
                  ? {
                      ...region,
                      update: update.cleared ? undefined : update,
                      status: update.cleared
                        ? baseRegionStatus(region)
                        : update.state === "succeeded" && update.operation !== "delete"
                          ? baseRegionStatus(region)
                          : updateStatus(update),
                    }
                  : region,
              ),
            }
          : old,
      );
      void client.invalidateQueries({ queryKey: KEY, exact: true });
      void client.invalidateQueries({ queryKey: ["admin-osm-region-update", update.id] });
    },
    onSettled: () => {
      commandLock.current = false;
    },
  });
  useEffect(() => {
    if (!command.isPending && commandFocus.current) {
      if (activeRef.current)
        (commandFocus.current.isConnected && !commandFocus.current.closest("[hidden]")
          ? commandFocus.current
          : heading.current
        )?.focus();
      commandFocus.current = null;
    }
  }, [command.isPending]);
  useEffect(() => {
    if (!active) {
      setSelected(undefined);
      setProgressId(undefined);
      setDeleteTarget(undefined);
    }
  }, [active]);
  useEffect(() => {
    if (query.data?.updatesEnabled === false && !command.isPending) setDeleteTarget(undefined);
  }, [query.data?.updatesEnabled, command.isPending]);
  const regions = query.data?.regions ?? EMPTY;
  useEffect(() => {
    const recovery = boundaryRecovery.current;
    if (!active || !query.data || !recovery || recovery.sessionId !== session.id) return;
    boundaryRecovery.current = undefined;
    clearBoundaryView();
    setPage(recovery.page);
    const region = query.data.regions.find((region) => region.id === recovery.regionId);
    if (region) {
      lastSelected.current = region.id;
      setSelected(region);
    }
  }, [active, query.data, session.id]);
  const selectedRegions = useMemo(
    () => regions.filter((region) => showAll || regionStatus(region) !== "Available"),
    [regions, showAll],
  );
  const rows = useMemo(
    () =>
      selectedRegions
        .filter((region) =>
          `${region.name} ${region.providerId} ${region.id}`
            .toLowerCase()
            .includes(search.trim().toLowerCase()),
        )
        .sort((a, b) => {
          const av =
              sort.field === "status"
                ? regionStatus(a)
                : sort.field === "databaseBytes"
                  ? regionDatabaseTotalBytes(a)
                  : a[sort.field],
            bv =
              sort.field === "status"
                ? regionStatus(b)
                : sort.field === "databaseBytes"
                  ? regionDatabaseTotalBytes(b)
                  : b[sort.field],
            nameOrder = a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
          if (av === null || bv === null) return av === bv ? nameOrder : av === null ? 1 : -1;
          const result =
            sort.field === "pbfModifiedAt" || sort.field === "downloadedAt"
              ? Date.parse(String(av)) - Date.parse(String(bv))
              : typeof av === "number" && typeof bv === "number"
                ? av - bv
                : String(av).localeCompare(String(bv), undefined, { sensitivity: "base" });
          return result * (sort.direction === "asc" ? 1 : -1) || nameOrder;
        }),
    [selectedRegions, search, sort],
  );
  const pages = Math.ceil(rows.length / display.pageSize),
    currentPage = Math.max(1, Math.min(page, Math.max(1, pages))),
    visible = rows.slice((currentPage - 1) * display.pageSize, currentPage * display.pageSize);
  const slots = display.pageSize;
  useEffect(() => setPage(1), [display.pageSize]);
  const pool = useRef<OSMRegion[]>([]);
  if (visible.length) pool.current = visible.concat(pool.current.slice(visible.length));
  const samples = useExtents(regions, table);
  useNameColumnWidth(table);
  useEffect(() => {
    if (page !== currentPage) setPage(currentPage);
  }, [page, currentPage]);
  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [search, showAll, sort, currentPage]);
  const enabled = active && !query.isError && !command.isPending;
  const showBoundaries = (region: OSMRegion) => {
    if (!enabled) return;
    dismissActivePortalTooltip();
    lastSelected.current = region.id;
    setSelected(region);
  };
  const returnFocus = () => {
    if (!activeRef.current) return;
    const trigger = [
      ...(table.current?.querySelectorAll<HTMLButtonElement>("[data-region-boundary-trigger]") ??
        []),
    ].find(
      (button) => button.dataset.regionId === lastSelected.current && !button.closest("[hidden]"),
    );
    (trigger ?? heading.current)?.focus({ preventScroll: true });
  };
  const showProgress = (region: OSMRegion, trigger?: HTMLButtonElement) => {
    if (!enabled || !canViewRegionProgress(region)) return;
    dismissActivePortalTooltip();
    lastSelected.current = region.id;
    progressFocus.current =
      trigger ??
      [...(table.current?.querySelectorAll<HTMLTableRowElement>("tr[data-region-id]") ?? [])]
        .find((row) => row.dataset.regionId === region.id)
        ?.querySelector<HTMLButtonElement>(".data-table-action-trigger") ??
      null;
    setProgressId(region.update!.id);
  };
  const returnProgressFocus = () => {
    if (!activeRef.current) return;
    if (progressFocus.current?.isConnected && !progressFocus.current.closest("[hidden]"))
      progressFocus.current.focus({ preventScroll: true });
    else returnFocus();
  };
  const job = query.data?.refresh,
    busy = catalogPending(job);
  const refreshing = refresh.isPending || busy;
  const refreshTotal = job?.progress.total || regions.length;
  const refreshHelp = refreshing
    ? `${busy ? (job?.progress.completed ?? 0) : 0} of ${refreshTotal} regions cataloged`
    : job?.state === "partially_succeeded"
      ? `${job.progress.failed ?? 0} metadata lookups unavailable — cached values retained`
      : "Refresh configured provider catalogs";
  return (
    <section className="data-table-section" aria-labelledby={headingId} data-paging-region>
      {query.data?.updatesEnabled === false && noticeDismissedFor !== session.id && (
        <article
          className="sync-notification sync-notification--warning osm-regions-disabled-notice dismissible-notice"
          role="status"
        >
          <span>Region updates have been disabled in this installation.</span>
          <NoticeDismissButton
            label="Dismiss region updates disabled notice"
            onDismiss={() => {
              setNoticeDismissedFor(session.id);
              try {
                sessionStorage.setItem(DISABLED_NOTICE_KEY, session.id);
              } catch {
                /* In-memory dismissal still works. */
              }
              heading.current?.focus({ preventScroll: true });
            }}
          />
        </article>
      )}
      <TableCaption title="Regions" headingRef={heading} id={headingId}>
        <Tooltip
          content={refreshHelp}
          portal
          focusable={false}
          keyboardFocusOnly
          dismissOnPointerDown
          dismissOnPointerLeave
        >
          {refreshing ? (
            <span className="text-action osm-regions-refreshing" role="status">
              Refreshing catalogs
            </span>
          ) : (
            <TextAction
              disabled={!enabled || !query.data?.refreshEnabled || refresh.isPending || busy}
              aria-busy={refresh.isPending || busy}
              onClick={() => {
                if (submitLock.current) return;
                submitLock.current = true;
                refresh.mutate();
              }}
            >
              Refresh catalogs
            </TextAction>
          )}
        </Tooltip>
      </TableCaption>
      <SearchField
        label="Search regions"
        id="admin-region-search"
        data-unfocused-shortcuts
        value={search}
        onChange={(event) => {
          setSearch(event.target.value);
          setPage(1);
        }}
        placeholder="Search regions"
      />
      <TableViewport
        flush
        stickyHeader
        scrollRef={scroll}
        className="data-table-scroll"
        rowSlots={slots}
        rowClassName="data-table-row-measure"
        rowSample={<span className="data-table-row-sample">Sample region</span>}
        busy={query.isFetching}
        message={
          query.isPending
            ? "Loading regions..."
            : !query.data && query.isError
              ? "Regions are unavailable."
              : !rows.length
                ? tableEmptyMessage("regions", { search })
                : undefined
        }
      >
        <DataTable ref={table} className="osm-regions-table">
          <colgroup>
            {[26.6, 14, 14, 14.4, 11, 15].map((width, i) => (
              <col
                key={i}
                style={{
                  width:
                    i === 0
                      ? `var(--osm-regions-name-width, ${(width / 107) * 94}%)`
                      : `${(width / 107) * 94}%`,
                }}
              />
            ))}
            <col style={{ width: "9rem" }} />
            <col />
            <col className="data-table-actions-col" />
          </colgroup>
          <thead>
            <tr>
              {REGION_COLUMNS.map((column) => (
                <th
                  key={column.field}
                  scope="col"
                  aria-sort={
                    column.initial
                      ? sort.field === column.field
                        ? sort.direction === "asc"
                          ? "ascending"
                          : "descending"
                        : "none"
                      : undefined
                  }
                >
                  {column.initial ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSort((old) => ({
                          field: column.field as RegionSort,
                          direction:
                            old.field === column.field
                              ? old.direction === "asc"
                                ? "desc"
                                : "asc"
                              : column.initial!,
                        }));
                        setPage(1);
                      }}
                    >
                      <span className="column-label">{column.label}</span>
                      <span className="sort-indicator" aria-hidden="true">
                        {sort.field === column.field ? (
                          sort.direction === "asc" ? (
                            <>&#9650;</>
                          ) : (
                            <>&#9660;</>
                          )
                        ) : (
                          <>&#9650; &#9660;</>
                        )}
                      </span>
                    </button>
                  ) : (
                    <span className="table-heading-label">{column.label}</span>
                  )}
                </th>
              ))}
              <th className="data-table-actions-heading" scope="col">
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {visible.length > 0 &&
              pool.current.map((region, index) => (
                <tr
                  key={index}
                  hidden={index >= visible.length}
                  inert={index >= visible.length}
                  className={enabled ? "osm-regions-row" : undefined}
                  data-region-id={region.id}
                  onClick={(event) => {
                    if (
                      event.defaultPrevented ||
                      (event.target instanceof Element &&
                        event.target.closest("button,a,[role='menuitem']"))
                    )
                      return;
                    showBoundaries(region);
                  }}
                >
                  <td className="table-action-cell">
                    <button
                      type="button"
                      className="table-cell-link"
                      data-region-boundary-trigger
                      data-region-id={region.id}
                      disabled={!enabled}
                      aria-haspopup="dialog"
                      aria-description="View boundaries"
                      onClick={() => showBoundaries(region)}
                    >
                      <Tooltip
                        content={region.id}
                        portal
                        followPointer
                        focusable={false}
                        dismissOnPointerDown
                        className="osm-regions-name-tooltip"
                      >
                        <span className="osm-regions-name-value">{region.name}</span>
                      </Tooltip>
                    </button>
                  </td>
                  <td>
                    <Value region={region} field="pbfModifiedAt" extent={samples.pbfModifiedAt} />
                  </td>
                  <td>
                    <Value region={region} field="pbfBytes" extent={samples.pbfBytes} />
                  </td>
                  <td>
                    <Value region={region} field="downloadedAt" extent={samples.downloadedAt} />
                  </td>
                  <td>
                    <Value region={region} field="generation" extent={samples.generation} />
                  </td>
                  <td>
                    <Value region={region} field="databaseBytes" extent={samples.databaseBytes} />
                  </td>
                  <td>
                    <Value region={region} field="workoutCount" extent={samples.workoutCount} />
                  </td>
                  <td className={canOpenStatusProgress(region) ? "table-action-cell" : undefined}>
                    <RegionPolicyTooltip region={region}>
                      {canOpenStatusProgress(region) ? (
                        <button
                          type="button"
                          className={`table-cell-link table-status osm-regions-status osm-regions-status--${regionStatus(region).toLowerCase()}`}
                          disabled={!enabled}
                          aria-haspopup="dialog"
                          aria-label={`View job progress for ${region.name}: ${regionStatus(region)}`}
                          onClick={(event) => showProgress(region, event.currentTarget)}
                        >
                          {regionStatus(region)}
                        </button>
                      ) : (
                        <span
                          className={`table-status osm-regions-status osm-regions-status--${regionStatus(region).toLowerCase()}`}
                        >
                          {regionStatus(region)}
                        </span>
                      )}
                    </RegionPolicyTooltip>
                  </td>
                  <td className="data-table-actions-cell osm-regions-actions-cell">
                    <RegionActions
                      key={region.id}
                      region={region}
                      enabled={enabled}
                      onBoundaries={() => showBoundaries(region)}
                      updatesEnabled={Boolean(query.data?.updatesEnabled)}
                      onProgress={() => showProgress(region)}
                      onCommand={(action) => {
                        if (!query.data?.updatesEnabled || commandLock.current) return;
                        if (action === "delete") {
                          deleteFocus.current =
                            [
                              ...(table.current?.querySelectorAll<HTMLTableRowElement>(
                                "tr[data-region-id]",
                              ) ?? []),
                            ]
                              .find((row) => row.dataset.regionId === region.id)
                              ?.querySelector<HTMLButtonElement>(".data-table-action-trigger") ??
                            null;
                          command.reset();
                          setDeleteTarget(region);
                          return;
                        }
                        commandLock.current = true;
                        commandFocus.current =
                          [
                            ...(table.current?.querySelectorAll<HTMLTableRowElement>(
                              "tr[data-region-id]",
                            ) ?? []),
                          ]
                            .find((row) => row.dataset.regionId === region.id)
                            ?.querySelector<HTMLButtonElement>(".data-table-action-trigger") ??
                          null;
                        command.mutate({ region, action });
                      }}
                    />
                  </td>
                </tr>
              ))}
          </tbody>
        </DataTable>
      </TableViewport>
      <TableFooter flush>
        <label className="osm-regions-show-all">
          <input
            className="inline-checkbox osm-regions-show-all-box"
            type="checkbox"
            aria-keyshortcuts="A"
            checked={showAll}
            onChange={(event) => {
              setShowAll(event.target.checked);
              setPage(1);
            }}
          />
          Show all regions
        </label>
        <PageNavigation
          value={{ page: currentPage, totalPages: pages }}
          reserveTotalPages={Math.ceil(selectedRegions.length / display.pageSize)}
          label="Region pages"
          busy={query.isPending}
          unavailable={!query.data}
          onPage={setPage}
        />
      </TableFooter>
      {(refresh.isError || query.isError) && (
        <div className="error-summary" role="alert">
          {refresh.isError
            ? "Catalog refresh could not be started. Try again."
            : "Regions could not be refreshed."}
          {query.isError && (
            <button className="text-action" onClick={() => void query.refetch()}>
              Retry
            </button>
          )}
        </div>
      )}
      {command.isError && (
        <div className="error-summary" role="alert">
          The region update command could not be accepted. Refresh the region and try again.
        </div>
      )}
      <OSMRegionProgressDialog
        jobId={progressId}
        regions={regions}
        onClose={() => setProgressId(undefined)}
        onReturnFocus={returnProgressFocus}
      />
      <Dialog.Root
        open={Boolean(deleteTarget) && active}
        onOpenChange={(open) => {
          if (!open && !command.isPending) setDeleteTarget(undefined);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content
            className="dialog-content compact-dialog deletion-dialog single-deletion-dialog"
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              deleteCancel.current?.focus();
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              if (activeRef.current)
                (deleteFocus.current?.isConnected ? deleteFocus.current : heading.current)?.focus();
            }}
            onEscapeKeyDown={(event) => {
              if (command.isPending) event.preventDefault();
            }}
            onPointerDownOutside={(event) => {
              if (command.isPending) event.preventDefault();
            }}
          >
            <div className="dialog-heading">
              <Dialog.Title>Delete region</Dialog.Title>
            </div>
            <Dialog.Description className="deletion-confirmation-message">
              Delete <strong>{deleteTarget?.name}</strong> ({deleteTarget?.id})?
              <br />
              This will permanently delete processed map data as well as data from any unfinished
              processing job to reclaim database storage; this region will then become available for
              download again.
              <br />
              Workout routes in this region that have already updated their coverage will continue
              to display unaffected.
            </Dialog.Description>
            {command.isError && (
              <p className="error-summary" role="alert">
                Region deletion could not be started. Refresh the region and try again.
              </p>
            )}
            <div className="dialog-actions">
              <Dialog.Close ref={deleteCancel} className="secondary" disabled={command.isPending}>
                Cancel
              </Dialog.Close>
              <button
                type="button"
                className="danger-action"
                disabled={command.isPending || !query.data?.updatesEnabled}
                aria-busy={command.isPending}
                onClick={() => {
                  const region = regions.find((region) => region.id === deleteTarget?.id);
                  if (
                    !query.data?.updatesEnabled ||
                    !region ||
                    commandLock.current ||
                    updateActive(region.update)
                  )
                    return;
                  commandLock.current = true;
                  command.mutate({ region, action: "delete" });
                }}
              >
                Delete
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <OSMRegionBoundaryDialog
        onModuleFailure={(isCurrent) =>
          selected
            ? recoverBoundaryModule(
                { sessionId: session.id, regionId: selected.id, search, showAll, page, sort },
                isCurrent,
              )
            : Promise.resolve(false)
        }
        onReload={() => {
          try {
            if (selected)
              rememberBoundaryView({
                sessionId: session.id,
                regionId: selected.id,
                search,
                showAll,
                page,
                sort,
              });
          } catch {
            /* An explicit reload is still useful without storage. */
          }
          location.reload();
        }}
        region={selected}
        baseMaps={baseMaps}
        onClose={() => setSelected(undefined)}
        onReturnFocus={returnFocus}
      />
    </section>
  );
}
const EMPTY: OSMRegion[] = [];
