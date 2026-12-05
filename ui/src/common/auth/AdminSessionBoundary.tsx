import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import {
  ADMIN_SESSION_EXPIRED_EVENT,
  ApiError,
  api,
  type PublicConfig,
  type Session,
} from "../api";
import { ApplicationLoadingState } from "../components/ApplicationLoadingState";
import { adminPreferencesQuery, adminProfileQuery } from "./sessionInitialization";
type GateProps = {
  path: string;
  navigate: (path: string, replace?: boolean) => void;
  login: ReactNode;
  children: (session: Session, config: PublicConfig) => ReactNode;
};
export function AdminSessionBoundary(props: GateProps) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: false, refetchOnWindowFocus: false },
          mutations: { retry: false },
        },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <AdminApplication {...props} />
    </QueryClientProvider>
  );
}

function AdminApplication({ path, navigate, login, children }: GateProps) {
  const client = useQueryClient();
  const session = useQuery({
    queryKey: ["admin-session"],
    queryFn: async ({ signal }) => {
      try {
        const value = await api<Session>("/api/admin/session", { signal });
        if (value.identity.role !== "administrator") throw new ApiError(403);
        return value;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
  });
  const config = useQuery({
    queryKey: ["public-config"],
    queryFn: ({ signal }) => api<PublicConfig>("/api/config", { signal }),
  });
  useEffect(() => {
    if (!session.data) return;
    void client.prefetchQuery(adminProfileQuery());
    void client.prefetchQuery(adminPreferencesQuery(session.data));
  }, [client, session.data]);
  useEffect(() => {
    const original = session.data;
    if (!original) return;
    const controller = new AbortController();
    let checking = false;
    let timer: number;
    const current = () =>
      !controller.signal.aborted && client.getQueryData(["admin-session"]) === original;
    const confirm = async () => {
      if (!current() || checking) return;
      checking = true;
      try {
        const fresh = await api<Session>("/api/admin/session", { signal: controller.signal });
        if (!current()) return;
        if (fresh.identity.role !== "administrator") throw new ApiError(401);
        if (fresh.id !== original.id || fresh.identity.id !== original.identity.id) {
          await client.cancelQueries({
            predicate: (query) =>
              query.queryKey[0] !== "public-config" && query.queryKey[0] !== "admin-session",
          });
          if (!current()) return;
          client.removeQueries({
            predicate: (query) =>
              query.queryKey[0] !== "public-config" && query.queryKey[0] !== "admin-session",
          });
        }
        if (
          fresh.id !== original.id ||
          fresh.expiresAt !== original.expiresAt ||
          fresh.csrfToken !== original.csrfToken ||
          fresh.identity.id !== original.identity.id
        )
          client.setQueryData(["admin-session"], fresh);
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 401 || !current()) return;
        await client.cancelQueries({
          predicate: (query) =>
            query.queryKey[0] !== "public-config" && query.queryKey[0] !== "admin-session",
        });
        if (!current()) return;
        client.removeQueries({
          predicate: (query) =>
            query.queryKey[0] !== "public-config" && query.queryKey[0] !== "admin-session",
        });
        client.setQueryData(["admin-session"], null);
        navigate(
          `/login?returnTo=${encodeURIComponent(window.location.pathname + window.location.search)}`,
          true,
        );
      } finally {
        checking = false;
      }
    };
    const deadline = () => {
      window.clearTimeout(timer);
      const remaining = Date.parse(original.expiresAt) - Date.now();
      if (!Number.isFinite(remaining) || remaining <= 0) {
        void confirm();
        timer = window.setTimeout(deadline, 10_000);
      } else timer = window.setTimeout(deadline, Math.min(remaining, 2_147_483_647));
    };
    const event = () => {
      void confirm();
    };
    const visibility = () => {
      if (document.visibilityState === "visible") event();
    };
    deadline();
    window.addEventListener(ADMIN_SESSION_EXPIRED_EVENT, event);
    window.addEventListener("focus", event);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      window.removeEventListener(ADMIN_SESSION_EXPIRED_EVENT, event);
      window.removeEventListener("focus", event);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [client, navigate, session.data]);
  useEffect(() => {
    if (session.data && path.split("?")[0] === "/login") {
      const candidate = new URLSearchParams(path.split("?")[1] ?? "").get("returnTo") ?? "/admin";
      navigate(
        candidate.startsWith("/admin/") || candidate === "/admin" ? candidate : "/admin",
        true,
      );
    }
  }, [session.data, path, navigate]);
  if (session.isPending || config.isPending) return <ApplicationLoadingState />;
  if ((!session.data && session.isError) || config.isError)
    return (
      <main className="center-state">
        <h1>Administration is unavailable.</h1>
        <p role="alert">We couldn't check your administrator session or application settings.</p>
        <button
          onClick={() => {
            void session.refetch();
            void config.refetch();
          }}
        >
          Try again
        </button>
        <a href="/login?switchAccount=1">Sign in</a>
      </main>
    );
  if (!session.data) return login;
  return <>{children(session.data, config.data)}</>;
}
