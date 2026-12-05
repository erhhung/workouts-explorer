import { useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useEffect, useRef } from "react";
import {
  api,
  ApiError,
  SESSION_EXPIRED_EVENT,
  type PublicConfig,
  type Session,
} from "./common/api";
import { recoveredResetPage } from "./common/auth/passwordResetNavigation";
import { ApplicationLoadingState } from "./common/components/ApplicationLoadingState";
import { Mark } from "./common/components/Mark";

import { AdminSessionBoundary } from "./common/auth/AdminSessionBoundary";
import { useOwnerInitialization } from "./common/auth/sessionInitialization";
import { ForgotPassword, Login, Registration, ResetPassword } from "./common/auth/AuthViews";
import { ModuleLoadBoundary } from "./common/components/LazyWorkspace";
import {
  acceptResetSession,
  isAdminPath,
  isPublicPath,
  navigate,
  protectedReturnPath,
  usePathname,
} from "./common/navigation";
function preloadInitialWorkspace(view: Promise<unknown> | undefined) {
  // Rendering the workspace owns its load error and recovery UI.
  void view?.catch(() => {});
}

const UserApp = lazy(() => {
  const shell = import("./user/UserApp");
  const path = protectedReturnPath(window.location.pathname + window.location.search).split("?")[0];
  preloadInitialWorkspace(
    path === "/map"
      ? import("./user/map/MapPage")
      : path === "/stats"
        ? import("./user/stats/StatsPage")
        : path === "/data-sync" || /^\/data-sync\/jobs\/[0-9a-f]{32}$/i.test(path)
          ? import("./user/data-sync/DataSync")
          : path === "/account/reset-password"
            ? undefined
            : import("./user/summary/Summary"),
  );
  return shell;
});
const AdminApp = lazy(() => {
  const shell = import("./admin/AdminApp");
  const path = protectedReturnPath(window.location.pathname + window.location.search).split("?")[0];
  preloadInitialWorkspace(
    path === "/admin/reset-password" || path === "/admin/osm/history"
      ? undefined
      : path.startsWith("/admin/osm/storage")
        ? import("./admin/osm/AdminOSMStorage")
        : path.startsWith("/admin/osm")
          ? import("./admin/osm/AdminOSMRegions")
          : path.startsWith("/admin/operations")
            ? import("./admin/announcements/AdminAnnouncements")
            : path.startsWith("/admin/settings/configuration")
              ? import("./admin/settings/AdminHelmConfiguration")
              : path.startsWith("/admin/settings")
                ? import("./admin/settings/AdminApplicationSettings")
                : import("./admin/accounts/AdminUsers"),
  );
  return shell;
});
const LOADING_CONFIG: PublicConfig = {
  productName: "Workouts Explorer",
  pollingIntervalSeconds: 30,
  mapFitPaddingPixels: 48,
  baseMaps: { families: [], fallbackFamilyId: "", workoutTypeMappings: [] },
  passwordMinimumLength: 12,
  pageSizeMaximum: 100,
  features: { coverageMatcherDiagnostics: false },
};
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
    <AdminSessionBoundary
      path={path}
      navigate={navigate}
      login={<Login returnTo={protectedReturnPath(path)} />}
    >
      {(session, config) => (
        <ModuleLoadBoundary>
          <Suspense fallback={<ApplicationLoadingState />}>
            <AdminApp
              key={`${session.id}:${session.identity.id}:${session.identity.role}`}
              session={session}
              config={config}
              path={path}
              navigate={navigate}
              brand={
                <>
                  <Mark compact />
                  <span>Workouts Explorer</span>
                </>
              }
            />
          </Suspense>
        </ModuleLoadBoundary>
      )}
    </AdminSessionBoundary>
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
  const initialPath = path.split("?")[0];
  const tokenFlow =
    initialPath === "/reset-password" ||
    initialPath === "/register" ||
    initialPath.startsWith("/password-resets/") ||
    initialPath.startsWith("/invitations/");
  const publicOnly =
    isPublicPath(path) &&
    (tokenFlow ||
      !session.data ||
      new URLSearchParams(path.split("?")[1] ?? "").has("switchAccount"));
  const initialization = useOwnerInitialization(
    session.data && publicConfig.data && !publicOnly ? session.data : undefined,
  );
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
  if (publicOnly) {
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
      <ModuleLoadBoundary>
        <Suspense
          fallback={
            <ApplicationLoadingState>
              <Mark />
            </ApplicationLoadingState>
          }
        >
          <UserApp
            initialization={initialization}
            key={`${session.data.id}:${session.data.identity.id}:${session.data.identity.role}`}
            session={session.data}
            config={config}
            path={pathname === "/login" ? protectedReturnPath(path) : path}
          />
        </Suspense>
      </ModuleLoadBoundary>
    );
  return <Login returnTo={protectedReturnPath(path)} />;
}
