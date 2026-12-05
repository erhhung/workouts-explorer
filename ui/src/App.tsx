import { PublicFrame } from "./PublicFrame";
import { ApplicationLoadingState } from "./ApplicationLoadingState";
import { HeaderBrandLink } from "./HeaderBrandLink";
import { EmailPasswordReset, PasswordResetForm, RecoveryRequest } from "./RecoveryViews";
import {
  ownerResetReturnTo,
  recoveredResetPage,
  rememberResetPage,
} from "./passwordResetNavigation";
import { AccountMenu, AboutDialog, Mark } from "./AccountMenu";
import { PreferencesDialog, browserTimeZone } from "./PreferencesDialog";
import { ErrorSummary, focusSummary, TextField } from "./FormFields";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { rangeForWorkoutNavigation, type MapWorkoutTarget } from "./routeNavigation";
import {
  lazy,
  Suspense,
  type FormEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ApiError,
  DEFAULT_WORKOUT_SORT,
  SESSION_EXPIRED_EVENT,
  type DateRangePreference,
  type MapSelectionWorkout,
  type Preferences,
  type Profile,
  type PublicConfig,
  type Session,
  type WorkoutSort,
  api,
} from "./api";
import { DataSync } from "./DataSync";
import { ContentBackground } from "./ContentBackground";
import { useKeyboardShortcut } from "./keyboardShortcuts";
import { RetainedTab } from "./RetainedTab";
import { StatsPage, DEFAULT_STATS_STATE, type StatsMapTarget } from "./StatsPage";
import { DataSourcesDialog } from "./DataSourcesDialog";
import { AdminRoot } from "./AdminApp";
import { initialRange, Summary, type AcceptedWorkoutDeletion } from "./Summary";
import { applyTheme } from "./theme";
import { DateFormatProvider } from "./DateFormat";
import { AnnouncementBanners } from "./AnnouncementBanners";
import { DEFAULT_DATE_FORMAT } from "./date";
import type {
  CoverageEntityTarget,
  MapBaseMapState,
  MapCameraState,
  MapMode,
  RoadCoverageCache,
} from "./MapPage";

const MapPage = lazy(() => import("./MapPage"));

const SAFE_ERRORS = {
  login: "Sign-in failed. Check your details and try again.",
  invitation: "This invitation is unavailable or has expired.",
  registration: "Create account failed. Review the fields and try again.",
  recovery: "Request failed. Please try again later.",
  preferences: "Your changes weren't saved. Review the fields and try again.",
};
const LOADING_CONFIG: PublicConfig = {
  productName: "Workouts Explorer",
  pollingIntervalSeconds: 30,
  mapFitPaddingPixels: 48,
  baseMaps: { families: [], fallbackFamilyId: "", workoutTypeMappings: [] },
  passwordMinimumLength: 12,
  pageSizeMaximum: 100,
  features: { coverageMatcherDiagnostics: false },
};
function preferenceInitialization(preferences: Preferences) {
  return {
    theme: preferences.theme,
    units: preferences.units,
    timezone: browserTimeZone(),
    firstWeekday: preferences.firstWeekday,
    clockFormat: preferences.clockFormat,
    dateFormat: preferences.dateFormat ?? DEFAULT_DATE_FORMAT,
    workoutColumns: preferences.workoutColumns ?? [],
    pageSize: preferences.pageSize,
    coverageDiagnosticsEnabled: false,
  };
}

async function loadPublicConfig() {
  const config = await api<PublicConfig>("/api/config");
  if (
    !Number.isInteger(config.passwordMinimumLength) ||
    config.passwordMinimumLength < 12 ||
    config.passwordMinimumLength > 64 ||
    !Number.isInteger(config.pageSizeMaximum) ||
    config.pageSizeMaximum < 25 ||
    config.pageSizeMaximum > 1000
  ) {
    throw new Error("Invalid public configuration");
  }
  return config;
}

function usePathname() {
  const [pathname, setPathname] = useState(window.location.pathname + window.location.search);
  useEffect(() => {
    const update = () => setPathname(window.location.pathname + window.location.search);
    window.addEventListener("popstate", update);
    return () => window.removeEventListener("popstate", update);
  }, []);
  return pathname;
}

function navigate(to: string, replace = false) {
  history[replace ? "replaceState" : "pushState"]({}, "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

async function acceptResetSession(client: QueryClient, session: Session, target: string) {
  await client.cancelQueries({ predicate: (query) => query.queryKey[0] !== "public-config" });
  client.removeQueries({
    predicate: (query) => !["public-config", "session"].includes(String(query.queryKey[0])),
  });
  client.setQueryData(["session"], session.identity.role === "user" ? session : null);
  rememberResetPage(session, target);
  navigate(target, true);
}

function AppLink({
  to,
  children,
  className,
  current,
  onNavigate,
}: {
  to: string;
  children: ReactNode;
  className?: string;
  current?: boolean;
  onNavigate?: () => void;
}) {
  return (
    <a
      className={className}
      href={to}
      aria-current={current ? "page" : undefined}
      onClick={(event) => {
        event.preventDefault();
        onNavigate?.();
        navigate(to);
      }}
    >
      {children}
    </a>
  );
}

function Login({ returnTo = "/" }: { returnTo?: string }) {
  const passwordReset = new URLSearchParams(window.location.search).get("passwordReset") === "1";
  const queryClient = useQueryClient();
  const summaryRef = useRef<HTMLDivElement>(null);
  const mutation = useMutation({
    mutationFn: (credentials: { username: string; password: string }) =>
      api<Session>("/api/session", { method: "POST", body: JSON.stringify(credentials) }),
    onSuccess: async (session) => {
      const key = [session.identity.role === "administrator" ? "admin-session" : "session"];
      await queryClient.cancelQueries({ queryKey: key, exact: true });
      queryClient.setQueryData(key, session);
      const adminTarget = isAdminPath(returnTo);
      navigate(
        session.identity.role === "administrator"
          ? adminTarget
            ? returnTo
            : "/admin"
          : adminTarget
            ? "/"
            : returnTo,
        true,
      );
    },
    onError: () => focusSummary(summaryRef),
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    mutation.mutate({
      username: String(form.get("username")),
      password: String(form.get("password")),
    });
  }
  return (
    <PublicFrame
      className="password-reset-page login-page"
      eyebrow="Welcome back"
      title="Find your way home"
      intro={
        passwordReset
          ? "Your password has been reset. Sign in with your new password."
          : "Sign in to return to your personal atlas of movement."
      }
    >
      <form className="stack" onSubmit={submit} noValidate>
        <div className="password-reset-fields">
          <TextField
            label="Username"
            name="username"
            placeholder="Username or E-mail"
            autoComplete="username"
          />
          <TextField
            label="Password"
            name="password"
            type="password"
            autoComplete="current-password"
          />
        </div>
        <ErrorSummary
          message={
            mutation.isError
              ? mutation.error instanceof ApiError &&
                mutation.error.status === 401 &&
                mutation.error.problem.type === "urn:workouts-explorer:problem:account-disabled"
                ? "Your account has been disabled."
                : SAFE_ERRORS.login
              : undefined
          }
          summaryRef={summaryRef}
        />
        <div className="form-options">
          <AppLink to="/forgot-password" className="text-action-link">
            Forgot password
          </AppLink>
        </div>
        <button className="primary" disabled={mutation.isPending}>
          {mutation.isPending ? "Signing in..." : "Sign in"}
        </button>
      </form>
    </PublicFrame>
  );
}

function ForgotPassword() {
  return <RecoveryRequest onSignIn={() => navigate("/login")} />;
}

function tokenFromPath(path: string, kind: "invitation" | "reset") {
  const params = new URLSearchParams(path.split("?")[1] ?? "");
  const prefix = kind === "invitation" ? "/invitations/" : "/password-resets/";
  const value = path.split("?")[0].startsWith(prefix)
    ? path.split("?")[0].slice(prefix.length)
    : (params.get("token") ?? "");
  try {
    return decodeURIComponent(value);
  } catch {
    return "";
  }
}

function Registration({
  path,
  passwordMinimumLength,
}: {
  path: string;
  passwordMinimumLength: number;
}) {
  const token = tokenFromPath(path, "invitation");
  const summaryRef = useRef<HTMLDivElement>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const invitation = useQuery({
    queryKey: ["invitation", token],
    queryFn: () => api<{ email: string }>(`/api/invitations/${encodeURIComponent(token)}`),
    enabled: Boolean(token),
    retry: false,
  });
  const registration = useMutation({
    mutationFn: (body: Record<string, string>) =>
      api<void>("/api/registrations", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => navigate("/login?registered=1"),
    onError: (error) => {
      if (error instanceof ApiError && error.problem.errors) {
        const allowed = new Set(["username", "fullName", "password", "passwordConfirmation"]);
        setErrors(
          Object.fromEntries(
            error.problem.errors
              .filter(({ field }) => allowed.has(field))
              .map(({ field, message }) => [field, message || "This value is invalid."]),
          ),
        );
      }
      focusSummary(summaryRef);
    },
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const next: Record<string, string> = {};
    if (values.password.length < passwordMinimumLength)
      next.password = `Use at least ${passwordMinimumLength} characters.`;
    if (values.password !== values.passwordConfirmation)
      next.passwordConfirmation = "Passwords must match.";
    setErrors(next);
    if (Object.keys(next).length) {
      focusSummary(summaryRef);
      return;
    }
    registration.mutate({
      token,
      username: values.username,
      fullName: values.fullName,
      password: values.password,
      passwordConfirmation: values.passwordConfirmation,
      timezone: browserTimeZone(),
    });
  }
  return (
    <PublicFrame
      eyebrow="Your invitation"
      title="Begin your own atlas."
      intro="Create the private account connected to this invitation."
    >
      {token && invitation.isPending && (
        <p role="status" className="loading-line">
          Checking invitation...
        </p>
      )}
      {(!token || invitation.isError) && (
        <>
          <div role="alert" className="error-summary">
            {SAFE_ERRORS.invitation}
          </div>
          <AppLink to="/login" className="quiet-link">
            Return to sign in
          </AppLink>
        </>
      )}
      {invitation.data && (
        <form className="stack" onSubmit={submit} noValidate>
          <ErrorSummary
            message={
              registration.isError
                ? SAFE_ERRORS.registration
                : Object.keys(errors).length
                  ? "Review the highlighted fields."
                  : undefined
            }
            summaryRef={summaryRef}
          />
          <TextField
            label="E-mail"
            name="email"
            type="email"
            defaultValue={invitation.data.email}
            readOnly
          />
          <TextField
            label="Username"
            name="username"
            autoComplete="username"
            error={errors.username}
          />
          <TextField
            label="Full name"
            name="fullName"
            autoComplete="name"
            error={errors.fullName}
          />
          <div className="field-pair">
            <TextField
              label="Password"
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={passwordMinimumLength}
              maxLength={512}
              error={errors.password}
            />
            <TextField
              label="Confirm password"
              name="passwordConfirmation"
              type="password"
              autoComplete="new-password"
              minLength={passwordMinimumLength}
              maxLength={512}
              error={errors.passwordConfirmation}
            />
          </div>
          <p className="field-hint">
            {passwordMinimumLength}-128 characters. Spaces and symbols are welcome.
          </p>
          <button className="primary" disabled={registration.isPending}>
            {registration.isPending ? "Creating account..." : "Create account"}
            <span aria-hidden="true">&rarr;</span>
          </button>
        </form>
      )}
    </PublicFrame>
  );
}

function ResetPassword({
  path,
  passwordMinimumLength,
  onComplete,
}: {
  path: string;
  passwordMinimumLength: number;
  onComplete: (session: Session, previous: Session[]) => void;
}) {
  const token = tokenFromPath(path, "reset");
  return (
    <EmailPasswordReset
      key={token}
      token={token}
      minimum={passwordMinimumLength}
      onComplete={onComplete}
      onSignIn={() => navigate("/login")}
    />
  );
}

function Shell({
  session,
  config,
  path,
}: {
  session: Session;
  config: PublicConfig;
  path: string;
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
  const [data, setData] = useState<{ profile: Profile; preferences: Preferences }>();
  const [loadError, setLoadError] = useState(false);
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
  useEffect(() => {
    let active = true;
    void (async () => {
      const [profile, storedPreferences] = await Promise.all([
        api<Profile>("/api/me"),
        api<Preferences>("/api/me/preferences"),
      ]);
      const preferences = storedPreferences.initialized
        ? storedPreferences
        : await api<Preferences>(
            "/api/me/preferences?initializeOnly=true",
            { method: "PATCH", body: JSON.stringify(preferenceInitialization(storedPreferences)) },
            session.csrfToken,
          );
      applyTheme(preferences.theme);
      if (active) {
        setData({ profile, preferences });
        setVisitRange(initialRange(preferences.dateRange));
      }
    })().catch(() => {
      if (active) setLoadError(true);
    });
    return () => {
      active = false;
    };
  }, []);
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
  if (loadError)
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
      void api<Preferences>(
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
    setData({ ...data, preferences: { ...data.preferences, theme } });
    try {
      const preferences = await api<Preferences>(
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
        <header className="app-header">
          <HeaderBrandLink home="/" onNavigate={() => navigate("/")}>
            <Mark compact />
            <span>Workouts Explorer</span>
          </HeaderBrandLink>
          <nav aria-label="Primary">
            <AppLink
              to="/"
              current={!dataSyncRoute && !mapRoute && !statsRoute}
              onNavigate={() => prepareTabNavigation("/")}
            >
              Summary
            </AppLink>
            <AppLink
              to="/map"
              current={mapRoute}
              onNavigate={() => {
                prepareTabNavigation("/map");
              }}
            >
              Map
            </AppLink>
            <AppLink
              to="/stats"
              current={statsRoute}
              onNavigate={() => prepareTabNavigation("/stats")}
            >
              Stats
            </AppLink>
            <AppLink
              to="/data-sync"
              current={dataSyncRoute}
              onNavigate={() => prepareTabNavigation("/data-sync")}
            >
              Data Sync
            </AppLink>
          </nav>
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
        </header>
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
          open={dialog === "preferences"}
          onOpenChange={(open) => setDialog(open ? "preferences" : null)}
          onCloseFocus={() => setContentFocusRequest((current) => current + 1)}
          profile={data.profile}
          preferences={data.preferences}
          csrfToken={session.csrfToken}
          pageSizeMaximum={config.pageSizeMaximum}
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
          <DataSync
            csrfToken={session.csrfToken}
            preferences={data.preferences}
            pollingIntervalSeconds={config.pollingIntervalSeconds}
            selectedJobId={canonicalJobId}
            navigate={navigate}
            onShowWorkoutOnMap={showWorkoutOnMap}
          />
        </RetainedTab>
        <RetainedTab id="/stats" active={!resetting && statsRoute}>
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
        </RetainedTab>
        <RetainedTab id="/map" active={!resetting && mapRoute}>
          <Suspense
            fallback={
              <main
                className="center-state content-background"
                aria-busy="true"
                data-app-content
                tabIndex={-1}
              >
                <ContentBackground />
                <Mark />
                <p role="status">Opening your map...</p>
              </main>
            }
          >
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
          </Suspense>
        </RetainedTab>
        <RetainedTab id="/" active={!resetting && activeTab === "/"}>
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
        </RetainedTab>
      </div>
    </DateFormatProvider>
  );
}

function isPublicPath(path: string) {
  const pathname = path.split("?")[0];
  return (
    pathname === "/login" ||
    pathname === "/forgot-password" ||
    pathname === "/reset-password" ||
    pathname === "/register" ||
    pathname.startsWith("/password-resets/") ||
    pathname.startsWith("/invitations/")
  );
}

export function protectedReturnPath(path: string) {
  const pathname = path.split("?")[0];
  if (pathname === "/login") {
    const candidate = new URLSearchParams(path.split("?")[1] ?? "").get("returnTo") ?? "";
    return candidate.startsWith("/") &&
      !candidate.startsWith("//") &&
      !candidate.includes("\\") &&
      !isPublicPath(candidate)
      ? candidate
      : "/";
  }
  return path.startsWith("/") &&
    !path.startsWith("//") &&
    !path.includes("\\") &&
    !isPublicPath(path)
    ? path
    : "/";
}

function isAdminPath(path: string) {
  const pathname = path.split("?")[0];
  return pathname === "/admin" || pathname.startsWith("/admin/");
}

export function App() {
  const path = usePathname();
  const ownerQueries = useQueryClient();
  const admin = isAdminPath(protectedReturnPath(path));
  useEffect(() => {
    if (!admin) return;
    const privateQuery = (query: { queryKey: readonly unknown[] }) =>
      query.queryKey[0] !== "public-config";
    void ownerQueries.cancelQueries({ predicate: privateQuery });
    ownerQueries.removeQueries({ predicate: privateQuery });
  }, [admin, ownerQueries]);
  return admin ? (
    <AdminRoot
      path={path}
      navigate={navigate}
      login={<Login returnTo={protectedReturnPath(path)} />}
      brand={
        <>
          <Mark compact />
          <span>Workouts Explorer</span>
        </>
      }
    />
  ) : (
    <ExplorerApp />
  );
}

function ExplorerApp() {
  const path = usePathname();
  const queryClient = useQueryClient();
  const expirationHandled = useRef(false);
  const session = useQuery({
    queryKey: ["session"],
    queryFn: async ({ signal }) => {
      const cached = queryClient.getQueryData<Session | null>(["session"]);
      try {
        return await api<Session>("/api/session", { signal });
      } catch (error) {
        if (
          cached &&
          queryClient.getQueryData(["session"]) === cached &&
          error instanceof ApiError &&
          error.status === 401
        )
          window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
        throw error;
      }
    },
    retry: false,
  });
  const publicConfig = useQuery({
    queryKey: ["public-config"],
    queryFn: loadPublicConfig,
    retry: false,
  });
  useEffect(() => {
    let active = true;
    expirationHandled.current = false;
    const originalSession = queryClient.getQueryData<Session | null>(["session"]);
    const stillCurrent = () => active && queryClient.getQueryData(["session"]) === originalSession;
    const expireSession = () => {
      if (!originalSession || !stillCurrent() || expirationHandled.current) return;
      expirationHandled.current = true;
      const sessionQuery = (query: { queryKey: readonly unknown[] }) =>
        query.queryKey[0] !== "public-config";
      const authenticatedQuery = (query: { queryKey: readonly unknown[] }) =>
        sessionQuery(query) && query.queryKey[0] !== "session";
      void (async () => {
        try {
          // Session GET is public: its 401 cannot recursively emit this event.
          const confirmed = await api<Session>("/api/session");
          if (!stillCurrent()) return;
          if (
            confirmed.id !== originalSession.id ||
            confirmed.identity.id !== originalSession.identity.id ||
            confirmed.identity.role !== originalSession.identity.role
          ) {
            await queryClient.cancelQueries({ predicate: sessionQuery });
            if (!stillCurrent()) return;
            queryClient.removeQueries({ predicate: authenticatedQuery });
            queryClient.setQueryData(["session"], confirmed);
          } else if (
            confirmed.expiresAt !== originalSession.expiresAt ||
            confirmed.csrfToken !== originalSession.csrfToken
          )
            queryClient.setQueryData(["session"], {
              ...originalSession,
              expiresAt: confirmed.expiresAt,
              csrfToken: confirmed.csrfToken,
            });
        } catch (error) {
          if (!(error instanceof ApiError) || error.status !== 401 || !stillCurrent()) return;
          await queryClient.cancelQueries({ predicate: sessionQuery });
          if (!stillCurrent()) return;
          queryClient.removeQueries({ predicate: authenticatedQuery });
          queryClient.setQueryData(["session"], null);
          navigate(
            `/login?returnTo=${encodeURIComponent(
              protectedReturnPath(window.location.pathname + window.location.search),
            )}`,
            true,
          );
        } finally {
          if (active) expirationHandled.current = false;
        }
      })();
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, expireSession);
    return () => {
      active = false;
      window.removeEventListener(SESSION_EXPIRED_EVENT, expireSession);
    };
  }, [queryClient, session.data]);
  useEffect(() => {
    if (
      session.data &&
      path.split("?")[0] === "/login" &&
      !new URLSearchParams(path.split("?")[1] ?? "").has("switchAccount")
    )
      navigate(protectedReturnPath(path), true);
  }, [session.data, path]);
  useEffect(() => {
    if (!session.data) return;
    const expiresAt = Date.parse(session.data.expiresAt);
    let timer: number;
    const expireIfNeeded = () => {
      window.clearTimeout(timer);
      const elapsed = !Number.isFinite(expiresAt) || Date.now() >= expiresAt;
      if (elapsed) window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
      // An early server deadline or transient check failure must not consume expiry forever.
      timer = window.setTimeout(
        expireIfNeeded,
        elapsed ? 10_000 : Math.min(2_147_483_647, Math.max(0, expiresAt - Date.now())),
      );
    };
    timer = window.setTimeout(
      expireIfNeeded,
      Math.min(2_147_483_647, Math.max(0, expiresAt - Date.now())),
    );
    const visibility = () => {
      if (document.visibilityState === "visible") expireIfNeeded();
    };
    window.addEventListener("focus", expireIfNeeded);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", expireIfNeeded);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [session.data?.id, session.data?.expiresAt]);
  const config = publicConfig.data ?? LOADING_CONFIG;
  if (publicConfig.isPending)
    return (
      <ApplicationLoadingState>
        <Mark />
      </ApplicationLoadingState>
    );
  if (publicConfig.isError)
    return (
      <main className="center-state">
        <Mark />
        <h1>Workouts Explorer is unavailable.</h1>
        <p role="alert">Application settings could not be loaded. Please try again later.</p>
      </main>
    );
  const pathname = path.split("?")[0];
  const tokenFlow =
    pathname === "/reset-password" ||
    pathname === "/register" ||
    pathname.startsWith("/password-resets/") ||
    pathname.startsWith("/invitations/");
  if (
    !tokenFlow &&
    !session.data &&
    session.isError &&
    !(session.error instanceof ApiError && session.error.status === 401)
  )
    return (
      <main className="center-state">
        <Mark />
        <h1>We couldn't check your session.</h1>
        <p role="alert">Your explorer is temporarily unavailable. Please try again.</p>
        <button
          className="secondary"
          disabled={session.isFetching}
          onClick={() => void session.refetch()}
        >
          Try again
        </button>
      </main>
    );
  if (
    isPublicPath(path) &&
    (tokenFlow ||
      !session.data ||
      new URLSearchParams(path.split("?")[1] ?? "").has("switchAccount"))
  ) {
    if (path.startsWith("/forgot-password")) return <ForgotPassword />;
    if (path.startsWith("/reset-password") || path.startsWith("/password-resets/"))
      return (
        <ResetPassword
          path={path}
          passwordMinimumLength={config.passwordMinimumLength}
          onComplete={(replacement, previous) =>
            void acceptResetSession(
              queryClient,
              replacement,
              recoveredResetPage(replacement, previous),
            )
          }
        />
      );
    if (path.startsWith("/register") || path.startsWith("/invitations/"))
      return <Registration path={path} passwordMinimumLength={config.passwordMinimumLength} />;
    return <Login returnTo={protectedReturnPath(path)} />;
  }
  if (session.isPending)
    return (
      <ApplicationLoadingState>
        <Mark />
      </ApplicationLoadingState>
    );
  if (session.data)
    return (
      <Shell
        key={`${session.data.id}:${session.data.identity.id}:${session.data.identity.role}`}
        session={session.data}
        config={config}
        path={pathname === "/login" ? protectedReturnPath(path) : path}
      />
    );
  return <Login returnTo={protectedReturnPath(path)} />;
}
