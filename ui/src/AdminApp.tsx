import {
  QueryClient,
  QueryClientProvider,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ADMIN_SESSION_EXPIRED_EVENT, ApiError, api, type PublicConfig, type Session } from "./api";
import { ContentBackground } from "./ContentBackground";
import { ApplicationLoadingState } from "./ApplicationLoadingState";
import { HeaderBrandLink } from "./HeaderBrandLink";
import { AdminUsers } from "./AdminUsers";
import { AdminOSMRegions } from "./AdminOSMRegions";
import { AdminApplicationSettings } from "./AdminApplicationSettings";
import { AdminHelmConfiguration } from "./AdminHelmConfiguration";
import { AdminOSMStorage } from "./AdminOSMStorage";
import { AdminAnnouncements } from "./AdminAnnouncements";
import { FutureReleasePlaceholder } from "./FutureReleasePlaceholder";
import { RetainedTab } from "./RetainedTab";
import { useKeyboardShortcut } from "./keyboardShortcuts";
import { AdminPasswordReset, adminResetReturnTo } from "./AdminPasswordReset";
import { rememberResetPage } from "./passwordResetNavigation";
import { AccountMenu, AboutDialog } from "./AccountMenu";
import { PreferencesDialog, browserTimeZone } from "./PreferencesDialog";
import {
  AdminPreferencesProvider,
  adminPreferenceShape,
  pickAdminPreferences,
  type AdminPreferences,
} from "./AdminPreferences";
import { applyTheme } from "./theme";
import { SidebarNavigation } from "./SidebarNavigation";
import type { Profile, Preferences } from "./api";

const TABS = [
  {
    id: "accounts",
    title: "Accounts",
    sections: [["users", "Users"]],
  },
  {
    id: "osm",
    title: "OSM Maps",
    sections: [
      ["regions", "Regions"],
      ["storage", "Storage usage"],
      ["history", "Update history"],
    ],
  },
  {
    id: "operations",
    title: "Operations",
    sections: [["announcements", "Announcements"]],
  },
  {
    id: "settings",
    title: "Settings",
    sections: [
      ["application", "Application settings"],
      ["configuration", "Helm configuration"],
    ],
  },
] as const;
type Navigate = (path: string, replace?: boolean) => void;

export function AdminRoot(props: {
  path: string;
  navigate: Navigate;
  login: ReactNode;
  brand: ReactNode;
}) {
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

function AdminApplication({
  path,
  navigate,
  login,
  brand,
}: {
  path: string;
  navigate: Navigate;
  login: ReactNode;
  brand: ReactNode;
}) {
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
  return (
    <AdminShell
      key={`${session.data.id}:${session.data.identity.id}`}
      path={path}
      session={session.data}
      config={config.data!}
      navigate={navigate}
      brand={brand}
    />
  );
}

function AdminShell({
  path,
  session,
  config,
  navigate,
  brand,
}: {
  path: string;
  session: Session;
  config: PublicConfig;
  navigate: Navigate;
  brand: ReactNode;
}) {
  const client = useQueryClient();
  const segments = path.split("?")[0].split("/");
  const tab = TABS.find((value) => value.id === segments[2]) ?? TABS[0];
  const shell = useRef<HTMLDivElement>(null);
  const shortcutFocus = useRef(false);
  const signoutLock = useRef(false);
  const accountTrigger = useRef<HTMLButtonElement>(null);
  const mounted = useRef(true);
  const [dialog, setDialog] = useState<"preferences" | "about" | null>(null);
  const [menuError, setMenuError] = useState("");
  const profile = useQuery({
    queryKey: ["admin-profile"],
    queryFn: ({ signal }) => api<Profile>("/api/admin/me", { signal }),
  });
  const preferences = useQuery({
    queryKey: ["admin-preferences"],
    queryFn: async ({ signal }) => {
      const stored = await api<AdminPreferences>("/api/admin/me/preferences", { signal });
      const value = stored.initialized
        ? stored
        : await api<AdminPreferences>(
            "/api/admin/me/preferences?initializeOnly=true",
            { method: "PATCH", body: JSON.stringify({ timezone: browserTimeZone() }), signal },
            session.csrfToken,
          );
      return value;
    },
  });
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const current = () =>
    mounted.current &&
    client.getQueryData<Session>(["admin-session"])?.id === session.id &&
    client.getQueryData<Session>(["admin-session"])?.csrfToken === session.csrfToken;
  useLayoutEffect(() => {
    if (preferences.data) applyTheme(preferences.data.theme);
  }, [preferences.data?.theme]);
  const [remembered, setRemembered] = useState<Record<string, string>>({});
  const selectedSection =
    tab.sections.find(([id]) => id === segments[3])?.[0] ?? tab.sections[0][0];
  useEffect(() => {
    setRemembered((old) =>
      old[tab.id] === selectedSection ? old : { ...old, [tab.id]: selectedSection },
    );
  }, [tab.id, selectedSection]);
  useKeyboardShortcut("tab", shell, (shortcut) => {
    if (shortcut.kind !== "tab") return false;
    const target = TABS[["/", "/map", "/stats", "/data-sync"].indexOf(shortcut.path)];
    if (!target) return false;
    if (target.id === tab.id) return true;
    shortcutFocus.current = true;
    navigate(`/admin/${target.id}/${remembered[target.id] ?? target.sections[0][0]}`);
    return true;
  });
  useLayoutEffect(() => {
    if (!shortcutFocus.current) return;
    shortcutFocus.current = false;
    shell.current
      ?.querySelector<HTMLElement>("[data-app-tab]:not([hidden]) [data-app-content]")
      ?.focus({ preventScroll: true });
  }, [tab.id]);
  useEffect(() => {
    if (tab.id === "accounts" && ["invitations", "deletions"].includes(segments[3]))
      navigate("/admin/accounts/users", true);
    if (tab.id === "operations" && segments[3] !== "announcements")
      navigate("/admin/operations/announcements", true);
    if (tab.id === "settings" && segments[3] === "preferences") {
      setDialog("preferences");
      navigate("/admin/settings/application", true);
    }
    if (tab.id === "settings" && segments[3] === "osm-processing")
      navigate("/admin/settings/application", true);
    if (tab.id === "settings" && segments[3] === "access") navigate("/admin/reset-password", true);
  }, [tab.id, segments[3], navigate]);
  const signout = useMutation({
    mutationFn: () => api<void>("/api/admin/session", { method: "DELETE" }, session.csrfToken),
    onSuccess: async () => {
      await client.cancelQueries();
      client.clear();
      client.setQueryData(["admin-session"], null);
      navigate("/login?returnTo=%2Fadmin", true);
    },
    onSettled: () => {
      signoutLock.current = false;
    },
  });
  async function switchTheme() {
    if (!preferences.data || !current()) return;
    const before = preferences.data,
      theme = before.theme === "dark" ? "light" : "dark";
    setMenuError("");
    try {
      const saved = await api<AdminPreferences>(
        "/api/admin/me/preferences",
        { method: "PATCH", body: JSON.stringify({ theme }) },
        session.csrfToken,
      );
      if (current()) client.setQueryData(["admin-preferences"], saved);
    } catch {
      if (current()) setMenuError("Theme change wasn't saved.");
    }
  }
  const resetting = path.split("?")[0] === "/admin/reset-password",
    returnTo = adminResetReturnTo(path);
  useEffect(() => {
    if (!resetting) rememberResetPage(session, path);
  }, [session.id, path, resetting]);
  const resetPage = resetting ? (
    <AdminPasswordReset
      session={session}
      minimum={config.passwordMinimumLength}
      isCurrent={current}
      onBack={() => navigate(returnTo)}
      onComplete={async (replacement) => {
        const privateQuery = (query: { queryKey: readonly unknown[] }) =>
          query.queryKey[0] !== "public-config" && query.queryKey[0] !== "admin-session";
        await client.cancelQueries({ predicate: privateQuery });
        client.removeQueries({ predicate: privateQuery });
        client.setQueryData(["admin-session"], replacement);
        navigate(returnTo, true);
      }}
    />
  ) : null;
  if (!resetting && (profile.isPending || preferences.isPending))
    return <ApplicationLoadingState />;
  if (!resetting && (!profile.data || !preferences.data))
    return (
      <main className="center-state">
        <p className="content-state-message" role="alert">
          Administrator preferences could not be loaded.
        </p>
        <button
          onClick={() => {
            void profile.refetch();
            void preferences.refetch();
          }}
        >
          Try again
        </button>
      </main>
    );
  return (
    <>
      {resetPage}
      {profile.data && preferences.data && (
        <AdminPreferencesProvider value={preferences.data}>
          <div className="shell admin-shell" ref={shell} hidden={resetting} inert={resetting}>
            <header className="app-header">
              <HeaderBrandLink home="/admin" onNavigate={() => navigate("/admin")}>
                {brand}
              </HeaderBrandLink>
              <nav aria-label="Administration">
                {TABS.map((item) => (
                  <a
                    key={item.id}
                    href={`/admin/${item.id}/${remembered[item.id] ?? item.sections[0][0]}`}
                    aria-current={tab.id === item.id ? "page" : undefined}
                    onClick={(event) => {
                      event.preventDefault();
                      navigate(`/admin/${item.id}/${remembered[item.id] ?? item.sections[0][0]}`);
                    }}
                  >
                    {item.title}
                  </a>
                ))}
              </nav>
              <AccountMenu
                profile={profile.data}
                theme={preferences.data.theme}
                triggerRef={accountTrigger}
                onPreferences={() => setDialog("preferences")}
                onResetPassword={() =>
                  navigate(`/admin/reset-password?returnTo=${encodeURIComponent(path)}`)
                }
                onAbout={() => setDialog("about")}
                onSwitchTheme={() => void switchTheme()}
                signingOut={signout.isPending}
                onSignout={() => {
                  if (!signoutLock.current) {
                    signoutLock.current = true;
                    signout.mutate();
                  }
                }}
              />
            </header>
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
              administrator
              isCurrent={current}
              onOpenChange={(open) => setDialog(open ? "preferences" : null)}
              onCloseFocus={() => accountTrigger.current?.focus()}
              profile={profile.data}
              preferences={adminPreferenceShape(preferences.data)}
              csrfToken={session.csrfToken}
              pageSizeMaximum={config.pageSizeMaximum}
              onSaved={(savedProfile: Profile, savedPreferences: Preferences) => {
                if (!current()) return;
                client.setQueryData(["admin-profile"], savedProfile);
                client.setQueryData(["admin-preferences"], pickAdminPreferences(savedPreferences));
                client.setQueryData(["admin-session"], {
                  ...session,
                  identity: { ...session.identity, fullName: savedProfile.fullName },
                });
              }}
            />
            <AboutDialog
              preferences={preferences.data}
              open={dialog === "about"}
              onOpenChange={(open) => setDialog(open ? "about" : null)}
              returnFocus={accountTrigger}
            />
            {TABS.map((item) => {
              const selected =
                item.sections.find(
                  ([id]) => id === (item.id === tab.id ? segments[3] : remembered[item.id]),
                ) ?? item.sections[0];
              const tableCaption =
                (item.id === "accounts" && selected[0] === "users") ||
                (item.id === "osm" && selected[0] === "regions") ||
                (item.id === "operations" && selected[0] === "announcements");
              const planned =
                !tableCaption &&
                !(item.id === "osm" && selected[0] === "storage") &&
                !(item.id === "settings" && ["application", "configuration"].includes(selected[0]));
              return (
                <RetainedTab
                  key={item.id}
                  id={`/admin/${item.id}`}
                  active={!resetting && item.id === tab.id}
                >
                  <main
                    className={`stats-page admin-page${tableCaption ? " admin-page--table-caption" : ""}`}
                  >
                    <aside className="stats-sidebar" data-app-scroll>
                      <SidebarNavigation
                        className="stats-report-nav"
                        aria-label={`${item.title} sections`}
                      >
                        <h2>{item.title}</h2>
                        {item.sections.map(([id, title]) => (
                          <button
                            type="button"
                            key={id}
                            aria-current={id === selected[0] ? "page" : undefined}
                            onClick={() => {
                              setRemembered((old) => ({ ...old, [item.id]: id }));
                              navigate(`/admin/${item.id}/${id}`);
                            }}
                          >
                            {title}
                          </button>
                        ))}
                      </SidebarNavigation>
                    </aside>
                    <div className="stats-report-viewport content-background">
                      <ContentBackground />
                      <section
                        className={`stats-report admin-content${planned ? " admin-content--planned" : ""}${item.id === "osm" && selected[0] === "storage" ? " admin-content--storage" : ""}`}
                        data-app-content
                        data-app-scroll
                        tabIndex={-1}
                        aria-labelledby={
                          planned || (item.id === "osm" && selected[0] === "storage")
                            ? undefined
                            : `admin-heading-${item.id}`
                        }
                        aria-label={
                          planned || (item.id === "osm" && selected[0] === "storage")
                            ? selected[1]
                            : undefined
                        }
                      >
                        {!tableCaption &&
                          !planned &&
                          !(item.id === "osm" && selected[0] === "storage") &&
                          !(item.id === "settings" && selected[0] === "application") && (
                            <header className="stats-heading">
                              {!(item.id === "settings" && selected[0] === "configuration") && (
                                <p className="eyebrow">Administration</p>
                              )}
                              <h1 id={`admin-heading-${item.id}`}>
                                {item.id === "settings" && selected[0] === "configuration"
                                  ? "Applied Chart Values"
                                  : selected[1]}
                              </h1>
                            </header>
                          )}
                        {signout.isError && (
                          <p role="alert" className="error-summary">
                            Sign out failed. Try again.
                          </p>
                        )}
                        {item.id === "osm" && (
                          <RetainedTab
                            id="/admin/osm/regions"
                            active={tab.id === "osm" && selected[0] === "regions"}
                          >
                            <AdminOSMRegions
                              baseMaps={config.baseMaps}
                              polling={config.pollingIntervalSeconds}
                              session={session}
                              headingId={`admin-heading-${item.id}`}
                            />
                          </RetainedTab>
                        )}
                        {item.id === "operations" && (
                          <RetainedTab
                            id="/admin/operations/announcements"
                            active={tab.id === "operations" && selected[0] === "announcements"}
                          >
                            <AdminAnnouncements
                              session={session}
                              polling={config.pollingIntervalSeconds}
                              headingId={`admin-heading-${item.id}`}
                            />
                          </RetainedTab>
                        )}
                        {item.id === "osm" && (
                          <RetainedTab
                            id="/admin/osm/storage"
                            active={tab.id === "osm" && selected[0] === "storage"}
                          >
                            <AdminOSMStorage polling={config.pollingIntervalSeconds} />
                          </RetainedTab>
                        )}
                        {item.id === "settings" && (
                          <RetainedTab
                            id="/admin/settings/configuration"
                            active={tab.id === "settings" && selected[0] === "configuration"}
                          >
                            <AdminHelmConfiguration polling={config.pollingIntervalSeconds} />
                          </RetainedTab>
                        )}
                        {item.id === "operations" ? null : item.id === "osm" &&
                          selected[0] === "regions" ? null : item.id === "accounts" &&
                          selected[0] === "users" ? (
                          <AdminUsers
                            polling={config.pollingIntervalSeconds}
                            session={session}
                            headingId={`admin-heading-${item.id}`}
                          />
                        ) : item.id === "osm" && selected[0] === "storage" ? null : item.id ===
                            "settings" && selected[0] === "application" ? (
                          <AdminApplicationSettings
                            session={session}
                            headingId={`admin-heading-${item.id}`}
                          />
                        ) : item.id === "settings" && selected[0] === "configuration" ? null : (
                          <FutureReleasePlaceholder />
                        )}
                      </section>
                    </div>
                  </main>
                </RetainedTab>
              );
            })}
          </div>
        </AdminPreferencesProvider>
      )}
    </>
  );
}
