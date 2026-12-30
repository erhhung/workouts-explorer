import "./styles.css";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { lazy, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  api,
  DEFAULT_WORKOUT_SORT,
  type AccountPreferences,
  type DateRangePreference,
  type MapSelectionWorkout,
  type PublicConfig,
  type Session,
  type WorkoutSort,
} from "../common/api";
import { PasswordResetForm } from "../common/auth/RecoveryViews";
import { ownerResetReturnTo, rememberResetPage } from "../common/auth/passwordResetNavigation";
import type { OwnerInitialization } from "../common/auth/sessionInitialization";
import { useBrowserTablePageSize } from "../common/browserTablePreferences";
import { AboutDialog, AccountMenu } from "../common/components/AccountMenu";
import { ApplicationLoadingState } from "../common/components/ApplicationLoadingState";
import { ResponsiveHeader } from "../common/components/ResponsiveHeader";
import { Mark } from "../common/components/Mark";
import { PreferencesDialog } from "../common/components/PreferencesDialog";
import { rangeForWorkoutNavigation, type MapWorkoutTarget } from "./map/routeNavigation";

import { DateFormatProvider } from "../common/components/DateFormat";
import { LazyWorkspace } from "../common/components/LazyWorkspace";
import { RetainedTab } from "../common/components/RetainedTab";
import { useKeyboardShortcut } from "../common/keyboardShortcuts";
import { acceptResetSession, navigate } from "../common/navigation";
import { applyTheme } from "../common/theme";
import { AnnouncementBanners } from "./AnnouncementBanners";
import { initialRange } from "./dateRanges";
import type {
  CoverageEntityTarget,
  MapBaseMapState,
  MapCameraState,
  MapMode,
  RoadCoverageCache,
} from "./map/MapPage";
import { DataSourcesDialog } from "./sources/DataSourcesDialog";
import { type StatsMapTarget } from "./stats/StatsPage";
import { DEFAULT_STATS_STATE } from "./stats/statsState";
import { type AcceptedWorkoutDeletion } from "./summary/Summary";
const MapPage = lazy(() => import("./map/MapPage"));
const Summary = lazy(() =>
  import("./summary/Summary").then((module) => ({ default: module.Summary })),
);
const StatsPage = lazy(() =>
  import("./stats/StatsPage").then((module) => ({ default: module.StatsPage })),
);
const DataSync = lazy(() =>
  import("./data-sync/DataSync").then((module) => ({ default: module.DataSync })),
);
export default function UserApp({
  session,
  config,
  path,
  initialization,
}: {
  session: Session;
  config: PublicConfig;
  path: string;
  initialization: OwnerInitialization;
}) {
  const queryClient = useQueryClient();
  const shell = useRef<HTMLDivElement>(null);
  const mounted = useRef(true);
  const resetting = path.split("?")[0] === "/account/reset-password";
  const workspacePath = useRef(resetting ? "/" : path);
  if (!resetting) workspacePath.current = path;
  const returnTo = ownerResetReturnTo(
    new URLSearchParams(path.split("?")[1] ?? "").get("returnTo") ?? "/",
  );
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!resetting) rememberResetPage(session, path);
  }, [session.id, path, resetting]);
  const [contentFocusRequest, setContentFocusRequest] = useState(0);
  const [accountData, setData] = useState(initialization.data);
  const { pageSize } = useBrowserTablePageSize(config);
  const data = useMemo(
    () => accountData && { ...accountData, preferences: { ...accountData.preferences, pageSize } },
    [accountData, pageSize],
  );
  const initialized = useRef(false);
  const [visitRange, setVisitRange] = useState<DateRangePreference>();
  const [workoutSort, setWorkoutSort] = useState<WorkoutSort>(DEFAULT_WORKOUT_SORT);
  const [summaryPage, setSummaryPage] = useState(1);
  const [statsState, setStatsState] = useState(DEFAULT_STATS_STATE);
  const [statsMapVisit, setStatsMapVisit] = useState(false);
  const [mapEntityRequest, setMapEntityRequest] = useState<{
    key: number;
    entity: CoverageEntityTarget;
  }>();
  const statsMapSequence = useRef(0);
  const dateNavigationSequence = useRef(0);
  const mapPreferences = useMemo(
    () =>
      statsMapVisit && data
        ? { ...data.preferences, coverageDiagnosticsEnabled: false }
        : data?.preferences,
    [data?.preferences, statsMapVisit],
  );
  const [mapWorkoutIds, setMapWorkoutIds] = useState<string[] | undefined>();
  const [mapAvailableWorkouts, setMapAvailableWorkouts] = useState<MapSelectionWorkout[]>([]);
  const [mapCatalogLoaded, setMapCatalogLoaded] = useState(false);
  const [mapFocusedWorkoutId, setMapFocusedWorkoutId] = useState<string>();
  const [mapMode, setMapMode] = useState<MapMode>("routes");
  const [mapCanvasFocusRequest, setMapCanvasFocusRequest] = useState(0);
  const mapCameraState = useRef<MapCameraState | undefined>(undefined);
  const mapBaseMapState = useRef<MapBaseMapState | undefined>(undefined);
  const [roadCoverageCache, setRoadCoverageCache] = useState<RoadCoverageCache>();
  const [mapDeletions, setMapDeletions] = useState<{
    revision: number;
    events: AcceptedWorkoutDeletion[];
  }>({ revision: 0, events: [] });
  const mapDeletionsRef = useRef(mapDeletions);
  const mapAvailableRef = useRef(mapAvailableWorkouts);
  mapAvailableRef.current = mapAvailableWorkouts;
  function unavailableMapWorkout(workout: MapSelectionWorkout) {
    return mapDeletionsRef.current.events.some((event) =>
      event.workoutIds.includes(workout.id.toUpperCase()),
    );
  }
  function acceptWorkoutDeletion(event: AcceptedWorkoutDeletion) {
    const accepted = { ...event, workoutIds: event.workoutIds.map((id) => id.toUpperCase()) };
    if (accepted.range)
      accepted.workoutIds = [
        ...new Set([
          ...accepted.workoutIds,
          ...mapAvailableRef.current
            .filter(
              (workout) =>
                workout.localStartDate &&
                workout.localStartDate >= accepted.range!.startDate &&
                workout.localStartDate <= accepted.range!.endDate,
            )
            .map((workout) => workout.id),
        ]),
      ];
    const next = {
      revision: mapDeletionsRef.current.revision + 1,
      events: [...mapDeletionsRef.current.events, accepted],
    };
    mapDeletionsRef.current = next;
    const removed = new Set([
      ...accepted.workoutIds,
      ...mapAvailableRef.current.filter(unavailableMapWorkout).map((workout) => workout.id),
    ]);
    setMapDeletions(next);
    setMapAvailableWorkouts((current) =>
      current.filter((workout) => !unavailableMapWorkout(workout)),
    );
    setMapWorkoutIds((current) => current?.filter((id) => !removed.has(id)));
    setMapFocusedWorkoutId((current) => (current && removed.has(current) ? undefined : current));
    setRoadCoverageCache(undefined);
  }
  useLayoutEffect(() => {
    if (initialized.current || !initialization.data) return;
    initialized.current = true;
    applyTheme(initialization.data.preferences.theme);
    setData(initialization.data);
    setVisitRange(initialRange(initialization.data.preferences.dateRange));
  }, [initialization.data]);
  const [dialog, setDialog] = useState<"preferences" | "sources" | "about" | null>(null);
  const [menuError, setMenuError] = useState("");
  const avatarTriggerRef = useRef<HTMLButtonElement>(null);
  const signout = useMutation({
    mutationFn: () => api<void>("/api/session", { method: "DELETE" }, session.csrfToken),
    onSuccess: async () => {
      await queryClient.cancelQueries({ queryKey: ["session"], exact: true });
      queryClient.setQueryData(["session"], null);
      queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== "session" });
      navigate("/login");
    },
    onError: () => setMenuError("Sign out failed. Your session is still active."),
  });
  const pathname = workspacePath.current.split("?")[0];
  const jobMatch = /^\/data-sync\/jobs\/([0-9A-Fa-f]{32})$/.exec(pathname);
  const canonicalJobId = jobMatch ? jobMatch[1].toUpperCase() : undefined;
  const dataSyncRoute = pathname === "/data-sync" || Boolean(jobMatch);
  const mapRoute = pathname === "/map";
  const statsRoute = pathname === "/stats";
  const activeTab = mapRoute ? "/map" : statsRoute ? "/stats" : dataSyncRoute ? "/data-sync" : "/";
  function prepareTabNavigation(destination: string) {
    if (destination === "/map") {
      setStatsMapVisit(false);
      setMapEntityRequest(undefined);
    }
    setContentFocusRequest((value) => value + 1);
  }
  useKeyboardShortcut("tab", shell, (shortcut) => {
    if (shortcut.kind !== "tab" || !data || resetting) return false;
    if (path === shortcut.path) prepareTabNavigation(shortcut.path);
    else
      shell.current
        ?.querySelector<HTMLAnchorElement>(`nav[aria-label="Primary"] a[href="${shortcut.path}"]`)
        ?.click();
    return true;
  });
  useLayoutEffect(() => {
    if (!data) return;
    const workspace = shell.current?.querySelector(`[data-app-tab="${activeTab}"]`);
    if (mapRoute) {
      setMapCanvasFocusRequest((value) => value + 1);
      const fallback = workspace?.querySelector<HTMLElement>("main[data-app-content]");
      fallback?.focus({ preventScroll: true });
    } else
      workspace?.querySelector<HTMLElement>("[data-app-content]")?.focus({ preventScroll: true });
  }, [activeTab, contentFocusRequest, Boolean(data)]);
  useEffect(() => {
    if (jobMatch && jobMatch[1] !== canonicalJobId)
      navigate(`/data-sync/jobs/${canonicalJobId}`, true);
  }, [canonicalJobId, jobMatch?.[1]]);
  if (!data && initialization.isError)
    return (
      <main className="center-state">
        <Mark />
        <h1>We couldn't load your explorer.</h1>
        <p role="alert">Your session is active, but profile preferences are unavailable.</p>
        <button className="secondary" onClick={() => location.reload()}>
          Try again
        </button>
      </main>
    );
  if (!data)
    return (
      <ApplicationLoadingState>
        <Mark />
      </ApplicationLoadingState>
    );
  const selectedRange = visitRange ?? initialRange(data.preferences.dateRange);
  const selectDateRange = (next: DateRangePreference) => {
    dateNavigationSequence.current++;
    setMapEntityRequest(undefined);
    setStatsMapVisit(false);
    if (next !== selectedRange) {
      setWorkoutSort(DEFAULT_WORKOUT_SORT);
      setSummaryPage(1);
      setMapWorkoutIds(undefined);
      setMapAvailableWorkouts([]);
      setMapCatalogLoaded(false);
      setMapFocusedWorkoutId(undefined);
      setRoadCoverageCache(undefined);
    }
    setVisitRange(next);
  };
  const showWorkoutOnMap = (target: MapWorkoutTarget, allowRangeChange = true) => {
    const next = allowRangeChange
      ? rangeForWorkoutNavigation(selectedRange, target.localStartDate, data.preferences)
      : selectedRange;
    if (next !== selectedRange) {
      selectDateRange(next);
      const sequence = dateNavigationSequence.current;
      void api<AccountPreferences>(
        "/api/me/preferences",
        { method: "PATCH", body: JSON.stringify({ dateRange: next }) },
        session.csrfToken,
      )
        .then((saved) => {
          if (dateNavigationSequence.current !== sequence) return;
          setData((current) =>
            current
              ? { ...current, preferences: { ...current.preferences, dateRange: saved.dateRange } }
              : current,
          );
        })
        .catch(() => {
          if (dateNavigationSequence.current === sequence)
            setMenuError("The map date range changed for this visit, but could not be saved.");
        });
    }
    setStatsMapVisit(true);
    setMapEntityRequest(undefined);
    setMapMode("coverage");
    setMapFocusedWorkoutId(target.workoutId);
    setMapWorkoutIds((current) =>
      current ? [...new Set([...current, target.workoutId])].sort() : undefined,
    );
    navigate(`/map?workoutId=${encodeURIComponent(target.workoutId)}`);
  };
  const showStatsOnMap = (target: StatsMapTarget) => {
    if (target.kind === "workout") {
      showWorkoutOnMap(target, false);
      return;
    }
    setStatsMapVisit(true);
    setMapMode("coverage");
    setMapEntityRequest({
      key: ++statsMapSequence.current,
      entity: { entityId: target.entityId, entityKind: target.entityKind, name: target.name },
    });
    navigate("/map");
  };
  const saveRecentDateRanges = (ranges: string[]) => {
    setData((current) =>
      current
        ? {
            ...current,
            preferences: {
              ...current.preferences,
              recentCustomDateRanges: ranges.slice(0, current.preferences.customDateRangeLimit),
            },
          }
        : current,
    );
  };
  const switchTheme = async () => {
    const previous = data.preferences.theme;
    const theme = previous === "dark" ? "light" : "dark";
    applyTheme(theme);
    setData((current) =>
      current ? { ...current, preferences: { ...current.preferences, theme } } : current,
    );
    try {
      const preferences = await api<AccountPreferences>(
        "/api/me/preferences",
        { method: "PATCH", body: JSON.stringify({ theme }) },
        session.csrfToken,
      );
      applyTheme(preferences.theme);
      setData((current) =>
        current
          ? { ...current, preferences: { ...current.preferences, theme: preferences.theme } }
          : current,
      );
    } catch {
      applyTheme(previous);
      setData((current) =>
        current
          ? { ...current, preferences: { ...current.preferences, theme: previous } }
          : current,
      );
      setMenuError("Theme change wasn't saved.");
    }
  };
  return (
    <DateFormatProvider
      value={data.preferences.dateFormat}
      firstWeekday={data.preferences.firstWeekday}
    >
      {resetting && (
        <PasswordResetForm
          session={session}
          username={session.identity.username}
          minimum={config.passwordMinimumLength}
          endpoint="/api/me/password"
          backLabel="Back to explorer"
          onBack={() => navigate(returnTo)}
          isCurrent={() =>
            mounted.current && queryClient.getQueryData<Session>(["session"])?.id === session.id
          }
          onComplete={(replacement) => void acceptResetSession(queryClient, replacement, returnTo)}
        />
      )}
      <div className="shell owner-shell" ref={shell} hidden={resetting} inert={resetting}>
        <ResponsiveHeader
          home="/"
          onBrandNavigate={() => navigate("/")}
          brand={
            <>
              <Mark compact />
              <span>Workouts Explorer</span>
            </>
          }
          navigationLabel="Primary"
          tabs={[
            ["/", "Summary"],
            ["/map", "Map"],
            ["/stats", "Stats"],
            ["/data-sync", "Data Sync"],
          ].map(([href, label]) => ({
            href,
            label,
            current: activeTab === href,
            onNavigate: () => {
              prepareTabNavigation(href);
              navigate(href);
            },
          }))}
          account={
            <AccountMenu
              profile={data.profile}
              theme={data.preferences.theme}
              triggerRef={avatarTriggerRef}
              onPreferences={() => setDialog("preferences")}
              onDataSources={() => setDialog("sources")}
              onResetPassword={() => {
                setDialog(null);
                navigate(`/account/reset-password?returnTo=${encodeURIComponent(path)}`);
              }}
              onSwitchTheme={() => void switchTheme()}
              onAbout={() => setDialog("about")}
              onSignout={() => signout.mutate()}
              signingOut={signout.isPending}
            />
          }
        />
        <AnnouncementBanners
          sessionId={session.id}
          polling={config.pollingIntervalSeconds}
          enabled={!resetting}
        />
        {menuError && (
          <div className="shell-alert dismissible-notice" role="alert">
            {menuError}
            <button aria-label="Dismiss message" onClick={() => setMenuError("")}>
              &times;
            </button>
          </div>
        )}
        <PreferencesDialog
          isCurrent={() =>
            mounted.current &&
            queryClient.getQueryData<Session>(["session"])?.id === session.id &&
            queryClient.getQueryData<Session>(["session"])?.csrfToken === session.csrfToken
          }
          open={dialog === "preferences"}
          onOpenChange={(open) => setDialog(open ? "preferences" : null)}
          onCloseFocus={() => setContentFocusRequest((current) => current + 1)}
          profile={data.profile}
          preferences={accountData!.preferences}
          csrfToken={session.csrfToken}
          pageSizeMaximum={config.pageSizeMaximum}
          defaultTableRowsPerPage={config.defaultTableRowsPerPage}
          onSaved={(profile, preferences) => {
            if (
              preferences.coverageDiagnosticsEnabled !== data.preferences.coverageDiagnosticsEnabled
            ) {
              setStatsMapVisit(false);
              setMapEntityRequest(undefined);
            }
            setData((current) =>
              current
                ? {
                    profile,
                    preferences: { ...preferences, dateRange: current.preferences.dateRange },
                  }
                : { profile, preferences },
            );
          }}
        />
        {dialog === "sources" && (
          <DataSourcesDialog
            session={session}
            preferences={data.preferences}
            onClose={() => setDialog(null)}
            onCloseFocus={() => setContentFocusRequest((value) => value + 1)}
          />
        )}
        <AboutDialog
          preferences={data.preferences}
          open={dialog === "about"}
          onOpenChange={(open) => setDialog(open ? "about" : null)}
          returnFocus={avatarTriggerRef}
        />

        <RetainedTab id="/data-sync" active={!resetting && dataSyncRoute} restoreScroll={false}>
          <LazyWorkspace>
            <DataSync
              csrfToken={session.csrfToken}
              preferences={data.preferences}
              pollingIntervalSeconds={config.pollingIntervalSeconds}
              selectedJobId={canonicalJobId}
              navigate={navigate}
              onShowWorkoutOnMap={showWorkoutOnMap}
              onDataSources={() => setDialog("sources")}
              onWorkoutDeletionCanceled={() => {
                const next = { revision: mapDeletionsRef.current.revision + 1, events: [] };
                mapDeletionsRef.current = next;
                setMapDeletions(next);
                setMapAvailableWorkouts([]);
                setMapWorkoutIds(undefined);
                setMapFocusedWorkoutId(undefined);
                setRoadCoverageCache(undefined);
              }}
              uploadsEnabled={config.features.fileUploads === true}
            />
          </LazyWorkspace>
        </RetainedTab>
        <RetainedTab id="/stats" active={!resetting && statsRoute}>
          <LazyWorkspace>
            <StatsPage
              accountKey={session.id}
              preferences={data.preferences}
              csrfToken={session.csrfToken}
              dateRange={selectedRange}
              onDateRangeSelected={selectDateRange}
              onRecentDateRangesSaved={saveRecentDateRanges}
              state={statsState}
              onStateChange={setStatsState}
              pollingIntervalSeconds={config.pollingIntervalSeconds}
              deletionRevision={mapDeletions.revision}
              onShowOnMap={showStatsOnMap}
            />
          </LazyWorkspace>
        </RetainedTab>
        <RetainedTab id="/map" active={!resetting && mapRoute}>
          <LazyWorkspace label="Preparing to display your map...">
            <MapPage
              config={config}
              preferences={mapPreferences!}
              csrfToken={session.csrfToken}
              dateRange={selectedRange}
              onDateRangeSelected={selectDateRange}
              onRecentDateRangesSaved={saveRecentDateRanges}
              sort={workoutSort}
              persistedWorkoutIds={mapWorkoutIds}
              deletions={mapDeletions}
              availableWorkoutsLoaded={mapCatalogLoaded}
              onWorkoutSelectionChange={(ids) =>
                setMapWorkoutIds(
                  ids?.filter(
                    (id) =>
                      !mapDeletionsRef.current.events.some((event) =>
                        event.workoutIds.includes(id),
                      ),
                  ),
                )
              }
              persistedAvailableWorkouts={mapAvailableWorkouts}
              onAvailableWorkoutsChange={(workouts) => {
                setMapCatalogLoaded(true);
                setMapAvailableWorkouts(() =>
                  workouts.filter((workout) => !unavailableMapWorkout(workout)),
                );
              }}
              persistedFocusedWorkoutId={mapFocusedWorkoutId}
              onFocusedWorkoutChange={setMapFocusedWorkoutId}
              persistedMapMode={mapMode}
              onMapModeChange={setMapMode}
              roadCoverageCache={roadCoverageCache}
              onRoadCoverageCacheChange={setRoadCoverageCache}
              explicitCanvasFocusRequest={mapCanvasFocusRequest}
              navigationSearch={mapRoute ? (path.split("?")[1] ?? "") : undefined}
              entityFocusRequest={mapEntityRequest}
              cameraState={mapCameraState}
              entryBaseMapState={statsMapVisit ? mapBaseMapState.current : undefined}
              onBaseMapStateChange={(state) => {
                mapBaseMapState.current = state;
              }}
              onEntityFocusHandled={(key) =>
                setMapEntityRequest((current) => (current?.key === key ? undefined : current))
              }
            />
          </LazyWorkspace>
        </RetainedTab>
        <RetainedTab id="/" active={!resetting && activeTab === "/"}>
          <LazyWorkspace>
            <Summary
              preferences={data.preferences}
              csrfToken={session.csrfToken}
              selectedDateRange={visitRange}
              onDateRangeSelected={selectDateRange}
              onRecentDateRangesSaved={saveRecentDateRanges}
              selectedSort={workoutSort}
              onSortChange={setWorkoutSort}
              selectedPage={summaryPage}
              onPageChange={setSummaryPage}
              onWorkoutsDeleted={acceptWorkoutDeletion}
              onShowOnMap={(workoutId) => {
                setStatsMapVisit(false);
                setMapEntityRequest(undefined);
                const canonicalID = workoutId.toUpperCase();
                setMapWorkoutIds((current) =>
                  current === undefined || current.includes(canonicalID)
                    ? current
                    : [...current, canonicalID].sort(),
                );
                setMapFocusedWorkoutId(canonicalID);
                navigate(`/map?workoutId=${encodeURIComponent(canonicalID)}`);
              }}
              onDateRangeSaved={(dateRange) => {
                setVisitRange(dateRange);
                setData((current) =>
                  current
                    ? { ...current, preferences: { ...current.preferences, dateRange } }
                    : current,
                );
              }}
            />
          </LazyWorkspace>
        </RetainedTab>
      </div>
    </DateFormatProvider>
  );
}
