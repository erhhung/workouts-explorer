import "./styles.css";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, type PublicConfig, type Session } from "../common/api";
import { ApplicationLoadingState } from "../common/components/ApplicationLoadingState";
import { ContentBackground } from "../common/components/ContentBackground";
import { ResponsiveHeader } from "../common/components/ResponsiveHeader";

import { lazy } from "react";
import type { AccountPreferences, AdminPreferences, Profile } from "../common/api";
import { adminResetReturnTo, rememberResetPage } from "../common/auth/passwordResetNavigation";
import { adminPreferencesQuery, adminProfileQuery } from "../common/auth/sessionInitialization";
import { accountPreferencesOnly, useBrowserTablePageSize } from "../common/browserTablePreferences";
import { AboutDialog, AccountMenu } from "../common/components/AccountMenu";
import { NoContentNotice } from "../common/components/NoContentNotice";
import { LazyWorkspace } from "../common/components/LazyWorkspace";
import { NavigationPane } from "../common/components/NavigationPane";
import { PreferencesDialog } from "../common/components/PreferencesDialog";
import { RetainedTab } from "../common/components/RetainedTab";
import { useKeyboardShortcut } from "../common/keyboardShortcuts";
import { applyTheme } from "../common/theme";
import { AdminPasswordReset } from "./AdminPasswordReset";
import {
  AdminPreferencesProvider,
  adminPreferenceShape,
  pickAdminPreferences,
} from "./AdminPreferences";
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
const AdminUsers = lazy(() =>
  import("./accounts/AdminUsers").then((module) => ({ default: module.AdminUsers })),
);
const AdminOSMRegions = lazy(() =>
  import("./osm/AdminOSMRegions").then((module) => ({ default: module.AdminOSMRegions })),
);
const AdminOSMStorage = lazy(() =>
  import("./osm/AdminOSMStorage").then((module) => ({ default: module.AdminOSMStorage })),
);
const AdminAnnouncements = lazy(() =>
  import("./announcements/AdminAnnouncements").then((module) => ({
    default: module.AdminAnnouncements,
  })),
);
const AdminApplicationSettings = lazy(() =>
  import("./settings/AdminApplicationSettings").then((module) => ({
    default: module.AdminApplicationSettings,
  })),
);
const AdminHelmConfiguration = lazy(() =>
  import("./settings/AdminHelmConfiguration").then((module) => ({
    default: module.AdminHelmConfiguration,
  })),
);
export default function AdminApp({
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
  const profile = useQuery(adminProfileQuery());
  const preferences = useQuery(adminPreferencesQuery(session));
  const { pageSize } = useBrowserTablePageSize(config);
  const resolvedPreferences = useMemo(
    () => preferences.data && { ...preferences.data, pageSize },
    [preferences.data, pageSize],
  );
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
      if (current()) client.setQueryData(["admin-preferences"], accountPreferencesOnly(saved));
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
        <AdminPreferencesProvider value={resolvedPreferences!}>
          <div className="shell admin-shell" ref={shell} hidden={resetting} inert={resetting}>
            <ResponsiveHeader
              home="/admin"
              onBrandNavigate={() => navigate("/admin")}
              brand={brand}
              navigationLabel="Administration"
              tabs={TABS.map((item) => ({
                href: `/admin/${item.id}/${remembered[item.id] ?? item.sections[0][0]}`,
                label: item.title,
                current: tab.id === item.id,
                onNavigate: () =>
                  navigate(`/admin/${item.id}/${remembered[item.id] ?? item.sections[0][0]}`),
              }))}
              account={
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
              }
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
              administrator
              isCurrent={current}
              onOpenChange={(open) => setDialog(open ? "preferences" : null)}
              onCloseFocus={() => accountTrigger.current?.focus()}
              profile={profile.data}
              preferences={adminPreferenceShape(preferences.data)}
              csrfToken={session.csrfToken}
              pageSizeMaximum={config.pageSizeMaximum}
              defaultTableRowsPerPage={config.defaultTableRowsPerPage}
              onSaved={(savedProfile: Profile, savedPreferences: AccountPreferences) => {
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
              preferences={resolvedPreferences!}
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
                    <NavigationPane
                      title={item.title}
                      value={selected[0]}
                      items={item.sections.map(([id, title]) => ({ value: id, label: title }))}
                      onSelect={(id) => {
                        if (!item.sections.some(([section]) => section === id)) return;
                        setRemembered((old) => ({ ...old, [item.id]: id }));
                        navigate(`/admin/${item.id}/${id}`);
                      }}
                    />
                    <div className="stats-report-viewport content-background">
                      <ContentBackground />
                      <section
                        className={`stats-report admin-content${(item.id === "osm" && selected[0] === "storage") || (item.id === "settings" && selected[0] === "configuration") ? " stats-report--titled" : ""}${planned ? " admin-content--planned" : ""}${item.id === "osm" && selected[0] === "storage" ? " admin-content--storage" : ""}${item.id === "settings" && selected[0] === "configuration" ? " admin-content--helm" : ""}`}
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
                            <header className="stats-heading page-centered">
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
                            <LazyWorkspace>
                              <AdminOSMRegions
                                baseMaps={config.baseMaps}
                                polling={config.pollingIntervalSeconds}
                                session={session}
                                headingId={`admin-heading-${item.id}`}
                              />
                            </LazyWorkspace>
                          </RetainedTab>
                        )}
                        {item.id === "operations" && (
                          <RetainedTab
                            id="/admin/operations/announcements"
                            active={tab.id === "operations" && selected[0] === "announcements"}
                          >
                            <LazyWorkspace>
                              <AdminAnnouncements
                                session={session}
                                polling={config.pollingIntervalSeconds}
                                headingId={`admin-heading-${item.id}`}
                              />
                            </LazyWorkspace>
                          </RetainedTab>
                        )}
                        {item.id === "osm" && (
                          <RetainedTab
                            id="/admin/osm/storage"
                            active={tab.id === "osm" && selected[0] === "storage"}
                          >
                            <LazyWorkspace>
                              <AdminOSMStorage polling={config.pollingIntervalSeconds} />
                            </LazyWorkspace>
                          </RetainedTab>
                        )}
                        {item.id === "settings" && (
                          <RetainedTab
                            id="/admin/settings/configuration"
                            active={tab.id === "settings" && selected[0] === "configuration"}
                          >
                            <LazyWorkspace>
                              <AdminHelmConfiguration polling={config.pollingIntervalSeconds} />
                            </LazyWorkspace>
                          </RetainedTab>
                        )}
                        {item.id === "operations" ? null : item.id === "osm" &&
                          selected[0] === "regions" ? null : item.id === "accounts" &&
                          selected[0] === "users" ? (
                          <LazyWorkspace>
                            <AdminUsers
                              polling={config.pollingIntervalSeconds}
                              session={session}
                              headingId={`admin-heading-${item.id}`}
                            />
                          </LazyWorkspace>
                        ) : item.id === "osm" && selected[0] === "storage" ? null : item.id ===
                            "settings" && selected[0] === "application" ? (
                          <LazyWorkspace>
                            <AdminApplicationSettings
                              session={session}
                              headingId={`admin-heading-${item.id}`}
                            />
                          </LazyWorkspace>
                        ) : item.id === "settings" && selected[0] === "configuration" ? null : (
                          <NoContentNotice>
                            This section will be implemented in a future release.
                          </NoContentNotice>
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
