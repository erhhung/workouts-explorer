import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";
import { App } from "../App";
import { ADMIN_SESSION_EXPIRED_EVENT, SESSION_EXPIRED_EVENT, api } from "../common/api";
import { BROWSER_TABLE_PAGE_SIZE_KEY } from "../common/browserTablePreferences";
import { AdminUsers, validInvitationEmail } from "./accounts/AdminUsers";
import { helmConfigurationFixture } from "./settings/helmConfiguration.testFixtures";

const admin = {
  id: "A".repeat(32),
  expiresAt: new Date(Date.now() + 3600000).toISOString(),
  csrfToken: "admin-csrf",
  identity: {
    id: "B".repeat(32),
    username: "admin",
    fullName: "Administrator",
    role: "administrator",
  },
};
const owner = {
  ...admin,
  id: "C".repeat(32),
  identity: { ...admin.identity, id: "D".repeat(32), username: "owner", role: "user" },
};
const config = {
  productName: "Workouts Explorer",
  pollingIntervalSeconds: 30,
  mapFitPaddingPixels: 48,
  passwordMinimumLength: 12,
  pageSizeMaximum: 100,
  features: { coverageMatcherDiagnostics: false },
  baseMaps: { families: [], fallbackFamilyId: "", workoutTypeMappings: [] },
};
const users = {
  items: [
    {
      id: "C".repeat(32),
      kind: "user",
      accountId: "D".repeat(32),
      username: "trailrunner",
      fullName: "Avery Stone",
      email: "avery@example.test",
      registeredAt: "2025-10-16T12:00:00Z",
      activeSessionExpiresAt: null,
      state: "active",
    },
  ],
  pagination: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
};
const applicationSettings = {
  notifyOnUserRegistration: false,
  notifyOnOSMCompletion: false,
  monitorDatabaseStorage: true,
  storageMetricsConfigured: true,
  revision: 1,
  osmProcessingRevision: 1,
  updatedAt: "2026-11-28T00:00:00Z",
};
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
function setup(
  path = "/admin",
  handler?: (path: string, init?: RequestInit) => Response | Promise<Response> | undefined,
) {
  window.history.replaceState(null, "", path);
  const requests = vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    const target = String(input);
    const overridden = handler?.(target, init);
    if (overridden) return Promise.resolve(overridden);
    if (target === "/api/config") return Promise.resolve(json(config));
    if (target === "/api/admin/session") return Promise.resolve(json(admin));
    if (target === "/api/admin/me")
      return Promise.resolve(
        json({
          id: admin.identity.id,
          username: "admin",
          email: "admin@example.test",
          fullName: admin.identity.fullName,
          avatarUrl: "/api/admin/me/avatar",
        }),
      );
    if (target === "/api/admin/me/preferences")
      return Promise.resolve(
        json({
          theme: "dark",
          units: "imperial",
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
          clockFormat: "12h",
          dateFormat: "mm/dd/yyyy",
          initialized: true,
        }),
      );
    if (target.startsWith("/api/admin/me/avatar"))
      return Promise.resolve(new Response(null, { status: 204 }));
    if (target === "/api/admin/directory") return Promise.resolve(json(users));
    if (target === "/api/admin/application-settings")
      return Promise.resolve(json(applicationSettings));
    if (target === "/api/admin/osm/processing-settings")
      return Promise.resolve(
        json({
          monitorDatabaseStorage: false,
          storageMetricsConfigured: false,
          revision: 1,
          updatedAt: "2026-11-28T00:00:00Z",
        }),
      );
    if (target === "/api/admin/helm-config") return Promise.resolve(json(helmConfigurationFixture));
    if (target === "/api/admin/config")
      return Promise.resolve(
        json({
          passwordMinimumLength: 12,
          pageSizeMaximum: 100,
          sessionLifetimeSeconds: 21600,
          pollingIntervalSeconds: 30,
          mapFamilies: ["Outdoor", "Streets"],
        }),
      );
    if (target === "/api/session") return Promise.resolve(json({ title: "Unauthorized" }, 401));
    throw Error(`Unexpected request ${target}`);
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  );
  return { requests, client };
}

describe("administrator workspace", () => {
  test("administrator tables use the shared browser/default size and react to cross-tab changes", async () => {
    const entries = Array.from({ length: 80 }, (_, index) => ({
      ...users.items[0],
      id: index.toString(16).padStart(32, "0"),
      username: `reader${String(index).padStart(2, "0")}`,
    }));
    setup("/admin/accounts/users", (path) => {
      if (path === "/api/config") return json({ ...config, defaultTableRowsPerPage: 75 });
      if (path === "/api/admin/directory") return json({ ...users, items: entries });
      if (path === "/api/admin/me/preferences")
        return json({
          theme: "dark",
          units: "metric",
          timezone: "UTC",
          clockFormat: "24h",
          initialized: true,
        });
    });
    const table = await screen.findByRole("table", {}, { timeout: 5000 });
    await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(76));
    act(() => {
      localStorage.setItem(BROWSER_TABLE_PAGE_SIZE_KEY, "25");
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: BROWSER_TABLE_PAGE_SIZE_KEY,
          newValue: "25",
          storageArea: localStorage,
        }),
      );
    });
    await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(26));
    await userEvent.click(screen.getByRole("button", { name: /Open account menu/ }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Preferences" }));
    expect(screen.getByRole("combobox", { name: "Table rows per page" })).toHaveTextContent("25");
  });

  test("administrator signout retains an existing owner/browser page-size choice", async () => {
    localStorage.setItem(BROWSER_TABLE_PAGE_SIZE_KEY, "50");
    let signedOut = false;
    setup("/admin/accounts/users", (path, init) => {
      if (path === "/api/admin/session" && init?.method === "DELETE") {
        signedOut = true;
        return new Response(null, { status: 204 });
      }
      if (path === "/api/admin/session" && signedOut) return json({ title: "Unauthorized" }, 401);
      return undefined;
    });
    await userEvent.click(await screen.findByRole("button", { name: /Open account menu/ }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Preferences" }));
    expect(screen.getByRole("combobox", { name: "Table rows per page" })).toHaveTextContent("50");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await userEvent.click(screen.getByRole("button", { name: /Open account menu/ }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));
    await waitFor(() => expect(location.pathname).toBe("/login"));
    expect(localStorage.getItem(BROWSER_TABLE_PAGE_SIZE_KEY)).toBe("50");
  });

  test.each([
    ["accounts", "users", "Accounts", "Users"],
    ["osm", "history", "OSM Maps", "Update history"],
    ["operations", "announcements", "Operations", "Announcements"],
    ["settings", "configuration", "Settings", "Helm configuration"],
  ])(
    "phone %s navigation exposes only the section picker and keeps the same route action",
    async (tab, section, title, value) => {
      vi.stubGlobal("matchMedia", () => ({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }));
      try {
        setup(`/admin/${tab}/${section}`);
        const nav = await screen.findByRole("navigation", { name: `${title} sections` });
        const picker = within(nav).getByRole("button", { name: `${title} ${value}` });
        expect(within(nav).queryByRole("heading")).not.toBeInTheDocument();
        expect(within(nav).getAllByRole("button")).toHaveLength(1);
        await userEvent.click(picker);
        expect(screen.getByRole("menuitem", { name: value })).toHaveAttribute(
          "aria-current",
          "page",
        );
        await userEvent.click(screen.getByRole("menuitem", { name: value }));
        await waitFor(() => expect(picker).toHaveFocus());
        expect(location.pathname).toBe(`/admin/${tab}/${section}`);
      } finally {
        vi.unstubAllGlobals();
      }
    },
  );

  test("phone admin section pickers retain OSM and nested Settings routes across primary tabs", async () => {
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    try {
      localStorage.setItem("workouts:navigation-pane:collapsed", "true");
      setup("/admin/settings/application", (path) =>
        path === "/api/admin/osm/regions"
          ? json({
              refreshEnabled: false,
              updatesEnabled: true,
              providers: [],
              regions: [],
              refresh: null,
            })
          : undefined,
      );
      const user = userEvent.setup();
      const settings = await screen.findByRole("button", {
        name: "Settings Application settings",
      });
      await user.click(settings);
      await user.click(screen.getByRole("menuitem", { name: "Helm configuration" }));
      await waitFor(() => expect(location.pathname).toBe("/admin/settings/configuration"));
      const tabs = screen.getByRole("navigation", { name: "Administration" });
      await user.click(within(tabs).getByRole("link", { name: "OSM Maps" }));
      const osm = screen.getByRole("button", { name: "OSM Maps Regions" });
      await user.click(osm);
      await user.click(screen.getByRole("menuitem", { name: "Update history" }));
      await waitFor(() => expect(location.pathname).toBe("/admin/osm/history"));
      await user.click(within(tabs).getByRole("link", { name: "Settings" }));
      expect(location.pathname).toBe("/admin/settings/configuration");
      expect(
        screen.getByRole("button", { name: "Settings Helm configuration" }),
      ).toBeInTheDocument();
      await user.click(within(tabs).getByRole("link", { name: "OSM Maps" }));
      expect(location.pathname).toBe("/admin/osm/history");
      expect(screen.getByRole("button", { name: "OSM Maps Update history" })).toBeInTheDocument();
      expect(localStorage.getItem("workouts:navigation-pane:collapsed")).toBe("true");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test.each([
    ["accounts", "users", "users"],
    ["operations", "announcements", "announcements"],
    ["settings", "application", "configuration"],
    ["osm", "regions", "storage"],
  ])("Shift-arrow cycles the %s side menu without changing tabs", async (tab, first, second) => {
    setup(`/admin/${tab}/${first}`, (path) =>
      path === "/api/admin/osm/regions"
        ? json({
            refreshEnabled: false,
            updatesEnabled: true,
            providers: [],
            regions: [],
            refresh: null,
          })
        : undefined,
    );
    const names: Record<string, string> = {
      accounts: "Accounts",
      operations: "Operations",
      settings: "Settings",
      osm: "OSM Maps",
    };
    await screen.findByRole("navigation", { name: `${names[tab]} sections` });
    fireEvent.keyDown(document, { key: "ArrowDown", shiftKey: true });
    await waitFor(() => expect(location.pathname).toBe(`/admin/${tab}/${second}`));
    fireEvent.keyDown(document, { key: "ArrowUp", shiftKey: true });
    await waitFor(() => expect(location.pathname).toBe(`/admin/${tab}/${first}`));
    if (tab === "osm") {
      fireEvent.keyDown(document, { key: "ArrowUp", shiftKey: true });
      await waitFor(() => expect(location.pathname).toBe("/admin/osm/history"));
      fireEvent.keyDown(document, { key: "ArrowDown", shiftKey: true });
      await waitFor(() => expect(location.pathname).toBe("/admin/osm/regions"));
    }
  });

  test("Reset password replaces the session and returns to its originating admin page without email", async () => {
    const user = userEvent.setup();
    let attempts = 0;
    const replacement = { ...admin, id: "C".repeat(32), csrfToken: "replacement-admin-csrf" };
    const { requests, client } = setup("/admin/operations/announcements", (path, init) => {
      if (path === "/api/admin/session" && attempts >= 2) return json(replacement);
      if (path === "/api/admin/me/password" && init?.method === "POST") {
        attempts++;
        return attempts === 1 ? json({ title: "Unavailable" }, 503) : json(replacement);
      }
    });
    await user.click(
      await screen.findByRole("button", { name: "Open account menu for Administrator" }),
    );
    expect(screen.getAllByRole("menuitem")[1]).toHaveTextContent("Reset password");
    await user.click(screen.getByRole("menuitem", { name: "Reset password" }));
    await screen.findByRole("heading", { name: "Reset password" });
    expect(screen.getByText("Enter a new password for user @admin.")).toBeInTheDocument();
    expect(window.location.pathname).toBe("/admin/reset-password");
    expect(screen.queryByRole("button", { name: "Administrator access" })).not.toBeInTheDocument();
    expect(screen.getAllByLabelText(/password/i, { selector: "input" })).toHaveLength(2);
    const first = screen.getByLabelText("New password"),
      confirm = screen.getByLabelText("Confirm password");
    await user.type(first, "new synthetic administrator password");
    await user.type(confirm, "mismatch");
    await user.click(screen.getByRole("button", { name: "Reset password" }));
    expect(attempts).toBe(0);
    await user.clear(confirm);
    await user.type(confirm, "new synthetic administrator password");
    await user.click(screen.getByRole("button", { name: "Reset password" }));
    await screen.findByText("Your password could not be reset. Review the fields and try again.");
    expect(first).toHaveValue("new synthetic administrator password");
    await user.click(screen.getByRole("button", { name: "Reset password" }));
    await waitFor(() => expect(window.location.pathname).toBe("/admin/operations/announcements"));
    await user.click(
      await screen.findByRole("button", { name: "Open account menu for Administrator" }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Switch to light theme" }));
    await waitFor(() =>
      expect(
        requests.mock.calls.some(
          ([path, init]) =>
            path === "/api/admin/me/preferences" &&
            init?.method === "PATCH" &&
            new Headers(init.headers).get("X-CSRF-Token") === "replacement-admin-csrf",
        ),
      ).toBe(true),
    );
    const posts = requests.mock.calls.filter(([path]) => path === "/api/admin/me/password");
    expect(posts).toHaveLength(2);
    expect(JSON.parse(String(posts[1][1]?.body))).toEqual({
      password: "new synthetic administrator password",
      passwordConfirmation: "new synthetic administrator password",
    });
    expect(new Headers(posts[1][1]?.headers).get("X-CSRF-Token")).toBe("admin-csrf");
    expect(
      requests.mock.calls.some(([path]) => String(path).startsWith("/api/password-reset")),
    ).toBe(false);
  });
  test("retired Administrator access links open Reset password instead of a settings menu", async () => {
    setup("/admin/settings/access");
    await screen.findByRole("heading", { name: "Reset password" });
    expect(window.location.pathname).toBe("/admin/reset-password");
  });
  test("Storage usage retains both disclosure choices across menu pages and top-level tabs", async () => {
    const user = userEvent.setup();
    const GiB = 2 ** 30;
    setup("/admin/osm/storage", (path) => {
      if (path === "/api/admin/osm/storage-usage")
        return json({
          configured: true,
          checkedAt: "2026-11-27T00:00:00Z",
          databases: ["osm"],
          nodes: [0, 1].map((index) => ({
            pod: `postgres-${index}`,
            namespace: "postgresql",
            role: index === 0 ? "primary" : "replica",
            pvcs: [`data-${index}`],
            capacityBytes: 50 * GiB,
            usedBytes: 20 * GiB,
            availableBytes: 30 * GiB,
            applicationBytes: 10 * GiB,
            sampledAt: "2026-11-27T00:00:00Z",
          })),
        });
      if (path === "/api/admin/osm/regions")
        return json({ regions: [], providers: [], updatesEnabled: false });
    });
    const primary = await screen.findByRole("button", { name: "Read/write primary: postgres-0" });
    const replica = screen.getByRole("button", { name: "Read-only replica: postgres-1" });
    expect(primary).toHaveAttribute("aria-expanded", "true");
    expect(replica).toHaveAttribute("aria-expanded", "false");
    await user.click(primary);
    await user.click(replica);
    const sections = screen.getByRole("navigation", { name: "OSM Maps sections" });
    await user.click(within(sections).getByRole("button", { name: "Regions" }));
    await user.click(within(sections).getByRole("button", { name: "Storage usage" }));
    expect(screen.getByRole("button", { name: "Read/write primary: postgres-0" })).toBe(primary);
    expect(primary).toHaveAttribute("aria-expanded", "false");
    expect(replica).toHaveAttribute("aria-expanded", "true");
    await user.click(screen.getByRole("button", { name: "Open account menu for Administrator" }));
    await user.click(screen.getByRole("menuitem", { name: "Reset password" }));
    await screen.findByRole("heading", { name: "Reset password" });
    await user.click(screen.getByRole("button", { name: "Back to console" }));
    expect(window.location.pathname).toBe("/admin/osm/storage");
    expect(screen.getByRole("button", { name: "Read/write primary: postgres-0" })).toBe(primary);
    expect(primary).toHaveAttribute("aria-expanded", "false");
    expect(replica).toHaveAttribute("aria-expanded", "true");
    const tabs = screen.getByRole("navigation", { name: "Administration" });
    await user.click(within(tabs).getByRole("link", { name: "Operations" }));
    await user.click(within(tabs).getByRole("link", { name: "OSM Maps" }));
    expect(primary).toHaveAttribute("aria-expanded", "false");
    expect(replica).toHaveAttribute("aria-expanded", "true");
  });
  test("first settings load announces pending state without adding a footer-shifting content row", async () => {
    let release!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => {
      release = resolve;
    });
    setup("/admin/operations/announcements", (path) =>
      path === "/api/admin/application-settings" ? pending : undefined,
    );
    const user = userEvent.setup();
    const tabs = await screen.findByRole("navigation", { name: "Administration" });
    await user.click(within(tabs).getByRole("link", { name: "Settings" }));
    const loading = await screen.findByText("Loading application settings...");
    expect(loading).toHaveClass("visually-hidden");
    expect(loading.closest("form")).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    await act(async () => release(json(applicationSettings)));
    await waitFor(() =>
      expect(
        screen.getByRole("checkbox", { name: "Monitor available database storage" }),
      ).toBeEnabled(),
    );
    expect(screen.queryByText("Loading application settings...")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" }).closest("form")).toHaveAttribute(
      "aria-busy",
      "false",
    );
  });
  test("checkbox label mouse focus does not pin help, while keyboard focus still exposes it", async () => {
    const previous = document.documentElement.dataset.inputModality;
    try {
      document.documentElement.dataset.inputModality = "pointer";
      setup("/admin/settings/application");
      const user = userEvent.setup();
      const checkbox = await screen.findByRole("checkbox", {
        name: "Notify on new account registration",
      });
      await waitFor(() => expect(checkbox).toBeEnabled());
      const label = checkbox.closest("label")!,
        bubble = document.getElementById(checkbox.getAttribute("aria-describedby")!)!;
      const bounds = {
        x: 100,
        y: 100,
        left: 100,
        top: 100,
        right: 400,
        bottom: 144,
        width: 300,
        height: 44,
        toJSON() {},
      };
      vi.spyOn(label, "getBoundingClientRect").mockReturnValue(bounds);
      vi.spyOn(bubble, "getBoundingClientRect").mockReturnValue({
        ...bounds,
        width: 280,
        height: 50,
        right: 380,
        bottom: 150,
      });
      await user.hover(label);
      expect(bubble).toHaveClass("is-open");
      await user.click(label);
      expect(checkbox).toBeChecked();
      expect(checkbox).toHaveFocus();
      await user.unhover(label);
      expect(checkbox).toHaveFocus();
      expect(bubble).not.toHaveClass("is-open");
      const monitor = screen.getByRole("checkbox", { name: "Monitor available database storage" });
      const monitorLabel = monitor.closest("label")!,
        monitorBubble = document.getElementById(monitor.getAttribute("aria-describedby")!)!;
      vi.spyOn(monitorLabel, "getBoundingClientRect").mockReturnValue(bounds);
      vi.spyOn(monitorBubble, "getBoundingClientRect").mockReturnValue({
        ...bounds,
        width: 280,
        height: 100,
        right: 380,
        bottom: 200,
      });
      document.documentElement.dataset.inputModality = "keyboard";
      await user.tab();
      expect(monitor).toHaveFocus();
      expect(monitorBubble).toHaveClass("is-open");
      fireEvent.pointerLeave(monitorLabel);
      expect(monitorBubble).toHaveClass("is-open");
      await user.keyboard(" ");
      expect(monitorBubble).toHaveClass("is-open");
      await user.keyboard("{Escape}");
      expect(monitorBubble).not.toHaveClass("is-open");
    } finally {
      if (previous === undefined) delete document.documentElement.dataset.inputModality;
      else document.documentElement.dataset.inputModality = previous;
    }
  });
  test("Application settings uses category headings, exact tooltip lines and disabled notification defaults", async () => {
    const user = userEvent.setup();
    const { requests } = setup("/admin/settings/application");
    const registration = await screen.findByRole("checkbox", {
      name: "Notify on new account registration",
    });
    const completion = screen.getByRole("checkbox", {
      name: "Notify on job completion or failure",
    });
    const storage = screen.getByRole("checkbox", { name: "Monitor available database storage" });
    await waitFor(() => expect(storage).toBeEnabled());
    expect(registration).not.toBeChecked();
    expect(completion).not.toBeChecked();
    expect(storage).toBeChecked();
    expect(screen.queryByRole("heading", { name: "Administration" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
    expect(screen.getAllByRole("heading", { name: "Settings", level: 2 })).toHaveLength(2);
    expect(screen.getByRole("heading", { name: "Accounts", level: 3 })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "OSM processing", level: 3 })).toBeInTheDocument();
    expect(registration).toHaveAccessibleDescription(
      "Notify the administrator by e-mail when an\ninvited user completes account registration",
    );
    expect(completion).toHaveAccessibleDescription(
      "Notify the administrator by e-mail when\na region processing job succeeds or fails",
    );
    expect(storage).toHaveAccessibleDescription(
      "Ensure adequate database storage space before starting each\nprocessing batch—disable to skip overhead related to storage\nprobes, waiting for updated metrics, and database vacuuming.\nThis setting will be applied once when a job starts or resumes",
    );
    expect(
      within(screen.getByRole("navigation", { name: "Settings sections" })).getByRole("button", {
        name: "Application settings",
      }),
    ).toHaveAttribute("aria-current", "page");
    await user.click(registration);
    await user.click(completion);
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(
        requests.mock.calls.some(
          ([path, init]) => path === "/api/admin/application-settings" && init?.method === "PATCH",
        ),
      ).toBe(true),
    );
  });
  test("shares the profile menu and saves only the administrator preference subset", async () => {
    const user = userEvent.setup();
    let profile = {
      id: admin.identity.id,
      username: "admin",
      email: "bootstrap@example.test",
      fullName: "Administrator",
      avatarUrl: "/api/admin/me/avatar",
    };
    let preferences = {
      theme: "dark",
      units: "imperial",
      timezone: "UTC",
      clockFormat: "12h",
      dateFormat: "mm/dd/yyyy",
      initialized: true,
    };
    const { requests } = setup("/admin/operations/announcements", (path, init) => {
      if (path === "/api/admin/me") {
        if (init?.method === "PATCH") profile = { ...profile, ...JSON.parse(String(init.body)) };
        return json(profile);
      }
      if (path === "/api/admin/me/preferences") {
        if (init?.method === "PATCH")
          preferences = { ...preferences, ...JSON.parse(String(init.body)) };
        return json(preferences);
      }
    });
    await user.click(
      await screen.findByRole("button", { name: "Open account menu for Administrator" }),
    );
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Preferences",
      "Reset password",
      "Switch to light theme",
      "About Workouts Explorer",
      "Sign out",
    ]);
    expect(screen.queryByRole("menuitem", { name: "Data Sources" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("menuitem", { name: "Preferences" }));
    const dialog = screen.getByRole("dialog", { name: "Preferences" });
    expect(dialog).toHaveClass("preferences-dialog--administrator");
    expect(within(dialog).getByLabelText("Username")).toHaveValue("admin");
    expect(within(dialog).getByLabelText("Username")).toHaveAttribute("readonly");
    expect(within(dialog).getByLabelText("E-mail")).toHaveValue("bootstrap@example.test");
    expect(within(dialog).getByLabelText("E-mail")).toHaveAttribute("readonly");
    for (const name of ["First weekday", "Custom date ranges", "Workout columns", "Diagnostics"])
      expect(within(dialog).queryByText(name)).not.toBeInTheDocument();
    await user.clear(within(dialog).getByLabelText("Full name"));
    await user.type(within(dialog).getByLabelText("Full name"), "Riley Admin");
    for (const [label, value] of [
      ["Units", "Metric"],
      ["Clock format", "24-hour"],
      ["Date format", "yyyy/mm/dd"],
      ["Table rows per page", "50"],
    ]) {
      await user.click(within(dialog).getByRole("combobox", { name: label }));
      await user.click(screen.getByRole("option", { name: value }));
    }
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await screen.findByRole("button", { name: "Open account menu for Riley Admin" });
    const patch = requests.mock.calls.find(
      ([path, init]) => path === "/api/admin/me/preferences" && init?.method === "PATCH",
    )!;
    expect(JSON.parse(String(patch[1]?.body))).toEqual({
      theme: "dark",
      units: "metric",
      timezone: "UTC",
      clockFormat: "24h",
      dateFormat: "yyyy/mm/dd",
    });
    expect(localStorage.getItem(BROWSER_TABLE_PAGE_SIZE_KEY)).toBe("50");
    expect(preferences).not.toHaveProperty("pageSize");
    expect(new Headers(patch[1]?.headers).get("X-CSRF-Token")).toBe("admin-csrf");
    expect(
      requests.mock.calls.every(
        ([path]) => path === "/api/config" || String(path).startsWith("/api/admin/"),
      ),
    ).toBe(true);
  });

  test("theme shortcut persists the administrator setting and uses it in Preferences", async () => {
    const user = userEvent.setup();
    let theme = "dark";
    const { requests } = setup("/admin/operations/announcements", (path, init) => {
      if (path === "/api/admin/me/preferences") {
        if (init?.method === "PATCH") theme = JSON.parse(String(init.body)).theme;
        return json({
          theme,
          units: "imperial",
          timezone: "UTC",
          clockFormat: "12h",
          dateFormat: "mm/dd/yyyy",
          pageSize: 25,
          initialized: true,
        });
      }
    });
    await user.click(
      await screen.findByRole("button", { name: "Open account menu for Administrator" }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Switch to light theme" }));
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe("light"));
    const patch = requests.mock.calls.find(
      ([path, init]) => path === "/api/admin/me/preferences" && init?.method === "PATCH",
    )!;
    expect(JSON.parse(String(patch[1]?.body))).toEqual({ theme: "light" });
    await user.click(screen.getByRole("button", { name: "Open account menu for Administrator" }));
    await user.click(screen.getByRole("menuitem", { name: "Preferences" }));
    expect(screen.getByRole("combobox", { name: "Theme" })).toHaveTextContent("Light");
  });

  test.each([["history", "Update history"]])(
    "uses the shared future-release page for OSM %s",
    async (section, label) => {
      setup(`/admin/osm/${section}`);
      const message = await screen.findByText(
        "This section will be implemented in a future release.",
      );
      expect(message).toHaveClass("sync-feedback", "no-content-notice");
      expect(message.closest("section")).toHaveAttribute("aria-label", label);
      expect(within(message.closest("section")!).queryByRole("heading")).not.toBeInTheDocument();
      expect(
        screen.queryByText(
          "This section is planned for the next administration implementation slices.",
        ),
      ).not.toBeInTheDocument();
    },
  );

  test("unconfigured Storage Usage uses the shared error notice", async () => {
    setup("/admin/osm/storage", (path) =>
      path === "/api/admin/osm/storage-usage"
        ? json({ configured: false, checkedAt: "2026-11-27T00:00:00Z", databases: [], nodes: [] })
        : undefined,
    );
    const notice = await screen.findByRole("alert");
    expect(notice).toHaveTextContent("Storage usage information is not available because");
    expect(notice).toHaveTextContent("Prometheus metrics querying was never configured.");
    expect(notice).toHaveClass("sync-feedback", "no-content-notice", "no-content-notice--error");
    expect(notice.querySelector("br")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Storage Usage" })).toBeNull();
  });

  test("unconfigured storage metrics keep monitoring unchecked and disabled", async () => {
    setup("/admin/settings/osm-processing", (path) =>
      path === "/api/admin/application-settings"
        ? json({
            ...applicationSettings,
            monitorDatabaseStorage: false,
            storageMetricsConfigured: false,
            revision: 1,
            updatedAt: "2026-11-24T00:00:00Z",
          })
        : undefined,
    );
    const checkbox = await screen.findByRole("checkbox", {
      name: "Monitor available database storage",
    });
    expect(checkbox).toBeDisabled();
    expect(checkbox).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  test("OSM processing stores the monitoring default and retains it across tabs", async () => {
    const user = userEvent.setup();
    let settings = {
      ...applicationSettings,
      monitorDatabaseStorage: true,
      revision: 1,
      updatedAt: "2026-11-21T00:00:00Z",
    };
    const { requests } = setup("/admin/settings/osm-processing", (path, init) => {
      if (path !== "/api/admin/application-settings") return;
      if (init?.method === "PATCH") {
        expect(new Headers(init.headers).get("X-CSRF-Token")).toBe(admin.csrfToken);
        expect(JSON.parse(String(init.body))).toEqual({
          monitorDatabaseStorage: false,
          notifyOnUserRegistration: false,
          notifyOnOSMCompletion: false,
          osmProcessingRevision: 1,
          revision: 1,
        });
        settings = { ...settings, monitorDatabaseStorage: false, revision: 2 };
        return json(settings);
      }
      return json(settings);
    });
    const checkbox = await screen.findByRole("checkbox", {
      name: "Monitor available database storage",
    });
    await waitFor(() => expect(checkbox).toBeEnabled());
    expect(checkbox).toBeChecked();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    await user.click(checkbox);
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toBeDisabled());
    expect(screen.queryByText("Application settings saved.")).not.toBeInTheDocument();
    expect(checkbox).not.toBeChecked();
    const nav = screen.getByRole("navigation", { name: "Administration" });
    await user.click(within(nav).getByRole("link", { name: "Accounts" }));
    await user.click(within(nav).getByRole("link", { name: "Settings" }));
    expect(screen.getAllByRole("heading", { level: 2, name: "Settings" })).toHaveLength(2);
    expect(
      screen.getByRole("checkbox", { name: "Monitor available database storage" }),
    ).not.toBeChecked();
    expect(requests.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(1);
  });
  test("OSM settings conflict reloads the revision without silently discarding the requested value", async () => {
    const user = userEvent.setup();
    let revision = 1,
      attempts = 0;
    setup("/admin/settings/osm-processing", (path, init) => {
      if (path !== "/api/admin/application-settings") return;
      if (init?.method === "PATCH") {
        attempts++;
        if (attempts === 1) {
          revision = 2;
          return json({ title: "Conflict" }, 409);
        }
        expect(JSON.parse(String(init.body))).toEqual({
          monitorDatabaseStorage: false,
          notifyOnUserRegistration: false,
          notifyOnOSMCompletion: false,
          osmProcessingRevision: 1,
          revision: 2,
        });
        return json({
          ...applicationSettings,
          monitorDatabaseStorage: false,
          revision: 3,
          updatedAt: "2026-11-21T00:00:00Z",
        });
      }
      return json({
        ...applicationSettings,
        monitorDatabaseStorage: true,
        revision,
        updatedAt: "2026-11-21T00:00:00Z",
      });
    });
    const checkbox = await screen.findByRole("checkbox", {
      name: "Monitor available database storage",
    });
    await waitFor(() => expect(checkbox).toBeEnabled());
    await user.click(checkbox);
    await user.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText("Settings changed elsewhere. Review the latest values and save again.");
    expect(checkbox).not.toBeChecked();
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toBeDisabled());
    expect(screen.queryByText("Application settings saved.")).not.toBeInTheDocument();
  });
  test("OSM settings failed saves preserve the draft and allow retry", async () => {
    const user = userEvent.setup();
    let attempts = 0;
    setup("/admin/settings/osm-processing", (path, init) =>
      path === "/api/admin/application-settings"
        ? init?.method === "PATCH"
          ? ++attempts === 1
            ? json({ title: "Unavailable" }, 503)
            : json({
                ...applicationSettings,
                monitorDatabaseStorage: false,
                osmProcessingRevision: 2,
              })
          : json({
              ...applicationSettings,
              monitorDatabaseStorage: true,
              revision: 1,
              updatedAt: "2026-11-21T00:00:00Z",
            })
        : undefined,
    );
    const checkbox = await screen.findByRole("checkbox", {
      name: "Monitor available database storage",
    });
    await waitFor(() => expect(checkbox).toBeEnabled());
    await user.click(checkbox);
    await user.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText("Could not save application settings. Try again.");
    expect(checkbox).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toBeDisabled());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText("Application settings saved.")).not.toBeInTheDocument();
  });
  test("isolates private queries and retains left-nav selection across tabs", async () => {
    const user = userEvent.setup();
    const { requests } = setup("/admin/accounts/deletions");
    expect(await screen.findByRole("cell", { name: "trailrunner" })).toBeInTheDocument();
    await waitFor(() => expect(window.location.pathname).toBe("/admin/accounts/users"));
    expect(
      within(screen.getByRole("navigation", { name: "Accounts sections" }))
        .getAllByRole("button")
        .filter((button) => button.parentElement?.tagName === "NAV")
        .map((button) => button.textContent),
    ).toEqual(["Users"]);
    expect(screen.queryByText("Account deletions")).not.toBeInTheDocument();
    expect(screen.queryByText(/This section is planned/)).not.toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Administration" });
    expect(
      within(nav)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual(["Accounts", "OSM Maps", "Operations", "Settings"]);
    await user.click(within(nav).getByRole("link", { name: "Settings" }));
    await user.click(screen.getByRole("button", { name: "Helm configuration" }));
    expect(
      await screen.findByRole("treegrid", { name: "Overridden Helm values" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
    await user.click(within(nav).getByRole("link", { name: "Accounts" }));
    expect(await screen.findByRole("cell", { name: "trailrunner" })).toBeInTheDocument();
    await user.click(within(nav).getByRole("link", { name: "Settings" }));
    expect(
      screen.getByRole("heading", { level: 1, name: "Applied Chart Values" }),
    ).toBeInTheDocument();
    expect(
      requests.mock.calls.every(
        ([url]) => String(url) === "/api/config" || String(url).startsWith("/api/admin/"),
      ),
    ).toBe(true);
  });

  test.each(["", "overview", "tasks", "incidents", "audit", "recovery"])(
    "Operations only offers Announcements and canonicalizes the retired %s route",
    async (section) => {
      const { requests } = setup(`/admin/operations${section ? `/${section}` : ""}`);
      const nav = await screen.findByRole("navigation", { name: "Operations sections" });
      expect(
        within(nav)
          .getAllByRole("button")
          .filter((button) => button.parentElement === nav)
          .map((button) => button.textContent),
      ).toEqual(["Announcements"]);
      expect(within(nav).getByRole("button", { name: "Announcements" })).toHaveAttribute(
        "aria-current",
        "page",
      );
      await waitFor(() => expect(window.location.pathname).toBe("/admin/operations/announcements"));
      expect(screen.getByRole("region", { name: "Announcements" })).toBeInTheDocument();
      expect(
        requests.mock.calls.every(
          ([path]) => String(path) === "/api/config" || String(path).startsWith("/api/admin/"),
        ),
      ).toBe(true);
    },
  );

  test("Operations defaults to Announcements and retains it across top-level tabs", async () => {
    const user = userEvent.setup();
    setup();
    const nav = await screen.findByRole("navigation", { name: "Administration" });
    const operations = within(nav).getByRole("link", { name: "Operations" });
    expect(operations).toHaveAttribute("href", "/admin/operations/announcements");
    await user.click(operations);
    expect(screen.getByRole("region", { name: "Announcements" })).toBeInTheDocument();
    await user.click(within(nav).getByRole("link", { name: "Settings" }));
    await user.click(within(nav).getByRole("link", { name: "Operations" }));
    expect(window.location.pathname).toBe("/admin/operations/announcements");
    expect(screen.getByRole("region", { name: "Announcements" })).toBeInTheDocument();
  });

  test("shared login routes authenticated admin away from an owner return path", async () => {
    const user = userEvent.setup();
    setup("/login?returnTo=%2Fmap", (path, init) =>
      path === "/api/session" && init?.method === "POST" ? json(admin, 201) : undefined,
    );
    await user.type(await screen.findByLabelText("Username"), "admin");
    await user.type(screen.getByLabelText("Password"), "synthetic admin password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("navigation", { name: "Administration" })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/admin");
  });

  test("owner credentials entered on an admin deep link cannot mount administration", async () => {
    const user = userEvent.setup();
    const { requests } = setup("/login?returnTo=%2Fadmin", (path, init) => {
      if (path === "/api/admin/session") return json({ title: "Unauthorized" }, 401);
      if (path === "/api/session" && init?.method === "POST") return json(owner, 201);
      if (path === "/api/session") return json(owner);
      if (path.startsWith("/api/me")) return json({ title: "Unavailable" }, 503);
      return undefined;
    });
    await user.type(await screen.findByLabelText("Username"), "owner");
    await user.type(screen.getByLabelText("Password"), "synthetic owner password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(window.location.pathname).toBe("/"));
    expect(screen.queryByRole("navigation", { name: "Administration" })).not.toBeInTheDocument();
    expect(
      requests.mock.calls.some(([url]) => String(url).startsWith("/api/admin/directory")),
    ).toBe(false);
  });

  test("invites use the administrator CSRF and distinguish unconfirmed delivery", async () => {
    const user = userEvent.setup();
    let fail = false;
    let invited = false;
    const { requests } = setup("/admin/accounts/users", (path, init) => {
      if (path === "/api/admin/directory")
        return json({
          items: [
            ...users.items,
            ...(invited
              ? [
                  {
                    id: "E".repeat(32),
                    kind: "invitation",
                    username: null,
                    fullName: null,
                    email: "invitee@example.test",
                    state: "invited",
                  },
                ]
              : []),
          ],
        });
      if (path === "/api/admin/invitations" && init?.method === "POST") {
        if (fail) return json({ title: "Unavailable" }, 503);
        invited = true;
        return json({ id: "E".repeat(32), email: "invitee@example.test" }, 201);
      }
      return undefined;
    });
    await user.click(await screen.findByRole("button", { name: "Invite a user" }));
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    await user.type(screen.getByLabelText("Enter e-mail address"), "invalid");
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    await user.clear(screen.getByLabelText("Enter e-mail address"));
    await user.type(screen.getByLabelText("Enter e-mail address"), "invitee@example.test");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("cell", { name: "invitee@example.test" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "Invited" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const call = requests.mock.calls.find(([url]) => url === "/api/admin/invitations")!;
    expect(new Headers(call[1]?.headers).get("X-CSRF-Token")).toBe("admin-csrf");
    fail = true;
    await user.click(screen.getByRole("button", { name: "Invite a user" }));
    await user.type(screen.getByLabelText("Enter e-mail address"), "another@example.test");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Invitation email could not be sent",
    );
  });

  test("signout clears only administrator state and uses its session endpoint", async () => {
    const user = userEvent.setup();
    let signedOut = false;
    const { requests } = setup("/admin", (path, init) => {
      if (path === "/api/admin/session" && init?.method === "DELETE") {
        signedOut = true;
        return new Response(null, { status: 204 });
      }
      if (path === "/api/admin/session" && signedOut) return json({ title: "Unauthorized" }, 401);
      return undefined;
    });
    await screen.findByRole("cell", { name: "trailrunner" });
    await user.click(screen.getByRole("button", { name: "Open account menu for Administrator" }));
    await user.click(screen.getByRole("menuitem", { name: "Sign out" }));
    expect(await screen.findByRole("heading", { name: "Find your way home" })).toBeInTheDocument();
    expect(
      requests.mock.calls.some(
        ([url, init]) => url === "/api/session" && init?.method === "DELETE",
      ),
    ).toBe(false);
  });

  test("confirms admin expiry independently and ignores owner expiry events", async () => {
    let expired = false;
    setup("/admin", (path) =>
      path === "/api/admin/session" && expired ? json({ title: "Unauthorized" }, 401) : undefined,
    );
    await screen.findByRole("cell", { name: "trailrunner" });
    act(() => window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT)));
    expect(screen.getByRole("navigation", { name: "Administration" })).toBeInTheDocument();
    expired = true;
    act(() => window.dispatchEvent(new Event(ADMIN_SESSION_EXPIRED_EVENT)));
    expect(await screen.findByRole("heading", { name: "Find your way home" })).toBeInTheDocument();
    expect(screen.queryByText("avery@example.test")).not.toBeInTheDocument();
  });

  test("admin API 401 events do not expire owners or recursively confirm sessions", async () => {
    const ownerExpired = vi.fn(),
      adminExpired = vi.fn();
    window.addEventListener(SESSION_EXPIRED_EVENT, ownerExpired);
    window.addEventListener(ADMIN_SESSION_EXPIRED_EVENT, adminExpired);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ title: "Unauthorized" }, 401));
    await expect(api("/api/admin/users")).rejects.toBeInstanceOf(Error);
    expect(adminExpired).toHaveBeenCalledOnce();
    expect(ownerExpired).not.toHaveBeenCalled();
    await expect(api("/api/admin/session")).rejects.toBeInstanceOf(Error);
    expect(adminExpired).toHaveBeenCalledOnce();
    window.removeEventListener(SESSION_EXPIRED_EVENT, ownerExpired);
    window.removeEventListener(ADMIN_SESSION_EXPIRED_EVENT, adminExpired);
  });

  test("sorts the unpaged Users table and shows shared status/actions", async () => {
    const user = userEvent.setup();
    setup("/admin", (path) =>
      path === "/api/admin/directory"
        ? json({
            items: [
              ...users.items,
              {
                ...users.items[0],
                id: "E".repeat(32),
                username: "alpine",
                state: "disabled",
                email: "alpine@example.test",
              },
              {
                id: "F".repeat(32),
                kind: "invitation",
                username: null,
                fullName: null,
                email: "invited@example.test",
                state: "invited",
              },
            ],
          })
        : undefined,
    );
    await screen.findByRole("cell", { name: "alpine" });
    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(4);
    expect(within(table).getAllByRole("row")[1]).toHaveTextContent("alpine");
    await user.click(screen.getByRole("button", { name: "Username" }));
    expect(within(table).getAllByRole("row")[1]).toHaveTextContent("trailrunner");
    expect(screen.getByRole("cell", { name: "Disabled" }).firstChild).toHaveClass(
      "admin-user-status--disabled",
    );
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "User pages" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Invitations" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Actions for alpine" }));
    expect(screen.getByRole("menuitem", { name: "Enable user" })).not.toHaveAttribute(
      "data-disabled",
    );
    expect(screen.getByRole("menuitem", { name: "Delete user" })).not.toHaveAttribute(
      "data-disabled",
    );
  });

  test("admin 1-4 shortcuts respect dialogs, editing, modifiers and native menus", async () => {
    const user = userEvent.setup();
    setup();
    await screen.findByRole("cell", { name: "trailrunner" });
    for (const [key, label] of [
      ["2", "OSM Maps"],
      ["3", "Operations"],
      ["4", "Settings"],
      ["1", "Accounts"],
    ]) {
      fireEvent.keyDown(document.body, { key });
      expect(
        within(screen.getByRole("navigation", { name: "Administration" })).getByRole("link", {
          name: label,
        }),
      ).toHaveAttribute("aria-current", "page");
      expect(document.activeElement).toHaveAttribute("data-app-content");
      if (label === "OSM Maps") {
        const search = screen.getByRole("searchbox");
        search.focus();
        fireEvent.keyDown(search, { key: "3" });
        expect(window.location.pathname).toContain("/osm/");
        screen.getByRole("heading", { name: "Regions" }).focus();
      }
    }
    fireEvent.keyDown(document.body, { key: "4", ctrlKey: true });
    expect(window.location.pathname).toContain("/accounts/");
    await user.click(screen.getByRole("button", { name: "Invite a user" }));
    fireEvent.keyDown(screen.getByLabelText("Enter e-mail address"), { key: "4" });
    fireEvent.keyDown(screen.getByRole("button", { name: "Cancel" }), { key: "2" });
    expect(window.location.pathname).toContain("/accounts/");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Actions for trailrunner" }));
    fireEvent.keyDown(document.body, { key: "4" });
    expect(window.location.pathname).toContain("/accounts/");
  });

  test("Delete user confirms the target, uses admin CSRF and retains the row as Deleting", async () => {
    const user = userEvent.setup();
    let deleting = false;
    let release!: () => void;
    const { requests } = setup("/admin", (path, init) => {
      if (path === "/api/admin/directory")
        return json({ items: [{ ...users.items[0], state: deleting ? "deleting" : "active" }] });
      if (init?.method === "DELETE" && path.startsWith("/api/admin/users/"))
        return new Promise<Response>((resolve) => {
          release = () => {
            deleting = true;
            resolve(json({ jobId: "D".repeat(32), phase: "draining", rowsPurged: 0 }, 202));
          };
        });
      return undefined;
    });
    const cell = await screen.findByRole("cell", { name: "trailrunner" }),
      row = cell.closest("tr");
    await user.click(screen.getByRole("button", { name: "Actions for trailrunner" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete user" }));
    const dialog = screen.getByRole("dialog", { name: "Delete user?" });
    expect(dialog).toHaveTextContent("@trailrunner");
    expect(dialog).toHaveTextContent("This cannot be undone");
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();
    const confirmation = within(dialog).getByRole("textbox", { name: "Type DELETE to confirm." });
    expect(confirmation).toHaveAttribute("placeholder", "DELETE");
    const yes = within(dialog).getByRole("button", { name: "Yes" });
    expect(yes).toBeDisabled();
    for (const value of ["delete", "Delete", " DELETE "]) {
      await user.clear(confirmation);
      await user.type(confirmation, value);
      expect(yes).toBeDisabled();
    }
    await user.clear(confirmation);
    await user.type(confirmation, "DELETE");
    expect(yes).toBeEnabled();
    await user.click(within(dialog).getByRole("button", { name: "Yes" }));
    await user.click(within(dialog).getByRole("button", { name: "Yes" }));
    expect(requests.mock.calls.filter(([, init]) => init?.method === "DELETE")).toHaveLength(1);
    await act(async () => release());
    await screen.findByText("Deleting", { selector: ".admin-user-status" });
    expect(screen.getByRole("cell", { name: "trailrunner" }).closest("tr")).toBe(row);
    expect(screen.getByText("Deleting", { selector: ".admin-user-status" })).toHaveClass(
      "admin-user-status--deleting",
    );
    const [, init] = requests.mock.calls.find(([, init]) => init?.method === "DELETE")!;
    expect(new Headers(init?.headers).get("X-CSRF-Token")).toBe(admin.csrfToken);
  });

  test("canceling a typed user deletion clears confirmation before reopening", async () => {
    const user = userEvent.setup();
    const { requests } = setup("/admin");
    const open = async () => {
      await user.click(await screen.findByRole("button", { name: "Actions for trailrunner" }));
      await user.click(screen.getByRole("menuitem", { name: "Delete user" }));
      return screen.getByRole("dialog", { name: "Delete user?" });
    };
    let dialog = await open();
    await user.type(
      within(dialog).getByRole("textbox", { name: "Type DELETE to confirm." }),
      "DELETE",
    );
    expect(within(dialog).getByRole("button", { name: "Yes" })).toBeEnabled();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    dialog = await open();
    expect(within(dialog).getByRole("textbox", { name: "Type DELETE to confirm." })).toHaveValue(
      "",
    );
    expect(within(dialog).getByRole("button", { name: "Yes" })).toBeDisabled();
    expect(requests.mock.calls.filter(([, init]) => init?.method === "DELETE")).toHaveLength(0);
  });

  test("compatible deletion polls keep rows in place and remove them only after an authoritative refresh", async () => {
    let release!: (response: Response) => void;
    let refreshing = false;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(["admin-session"], admin);
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      refreshing
        ? new Promise<Response>((resolve) => {
            release = resolve;
          })
        : json({ items: [{ ...users.items[0], state: "deleting" }] }),
    );
    render(
      <QueryClientProvider client={client}>
        <AdminUsers
          session={{ ...admin, identity: { ...admin.identity, role: "administrator" } }}
          polling={30}
          headingId="users-heading"
        />
      </QueryClientProvider>,
    );
    const cell = await screen.findByRole("cell", { name: "trailrunner" }),
      row = cell.closest("tr");
    refreshing = true;
    let poll!: Promise<void>;
    act(() => {
      poll = client.refetchQueries({ queryKey: ["admin-directory"], exact: true });
    });
    await waitFor(() => expect(release).toBeTypeOf("function"));
    expect(screen.getByRole("cell", { name: "trailrunner" }).closest("tr")).toBe(row);
    expect(screen.queryByText("Loading users...")).not.toBeInTheDocument();
    await act(async () => {
      release(json({ items: [] }));
      await poll;
    });
    await waitFor(() =>
      expect(screen.queryByRole("cell", { name: "trailrunner" })).not.toBeInTheDocument(),
    );
    expect(screen.getByText("No users to display.")).toBeInTheDocument();
  });

  test("deletion failures keep the selected account and inactive late acknowledgements do not reopen dialogs", async () => {
    const user = userEvent.setup();
    let release!: (response: Response) => void;
    setup("/admin", (path, init) =>
      init?.method === "DELETE" && path.startsWith("/api/admin/users/")
        ? new Promise<Response>((resolve) => {
            release = resolve;
          })
        : undefined,
    );
    await user.click(await screen.findByRole("button", { name: "Actions for trailrunner" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete user" }));
    await user.type(screen.getByRole("textbox", { name: "Type DELETE to confirm." }), "DELETE");
    await user.click(screen.getByRole("button", { name: "Yes" }));
    await act(async () =>
      release(json({ title: "Unavailable", detail: "private diagnostics" }, 503)),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("could not be started");
    expect(screen.getByRole("alert")).not.toHaveTextContent("private diagnostics");
    await user.click(screen.getByRole("button", { name: "Yes" }));
    act(() => {
      history.pushState(null, "", "/admin/osm/regions");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await act(async () =>
      release(json({ jobId: "D".repeat(32), phase: "draining", rowsPurged: 0 }, 202)),
    );
    expect(location.pathname).toBe("/admin/osm/regions");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("retries deletion lock contention in the same pending confirmation", async () => {
    const user = userEvent.setup();
    let attempts = 0;
    let release!: (response: Response) => void;
    setup("/admin", (path, init) => {
      if (path.startsWith("/api/admin/users/") && init?.method === "DELETE") {
        attempts++;
        if (attempts === 1)
          return json(
            { type: "https://workouts-explorer.invalid/problems/account-deletion-busy" },
            503,
          );
        return new Promise<Response>((resolve) => {
          release = resolve;
        });
      }
      return undefined;
    });
    await user.click(await screen.findByRole("button", { name: "Actions for trailrunner" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete user" }));
    const dialog = screen.getByRole("dialog", { name: "Delete user?" });
    await user.type(
      within(dialog).getByRole("textbox", { name: "Type DELETE to confirm." }),
      "DELETE",
    );
    await user.click(within(dialog).getByRole("button", { name: "Yes" }));
    expect(await within(dialog).findByRole("status")).toHaveTextContent("retry automatically");
    expect(within(dialog).getByRole("button", { name: "Yes" })).toBeDisabled();
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
    await waitFor(() => expect(attempts).toBe(2), { timeout: 3000 });
    await act(async () =>
      release(json({ jobId: "D".repeat(32), phase: "draining", rowsPurged: 0 }, 202)),
    );
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(attempts).toBe(2);
  });

  test("stops a scheduled deletion retry after leaving administration", async () => {
    const user = userEvent.setup();
    let attempts = 0;
    setup("/admin", (path, init) => {
      if (path.startsWith("/api/admin/users/") && init?.method === "DELETE") {
        attempts++;
        return json(
          { type: "https://workouts-explorer.invalid/problems/account-deletion-busy" },
          503,
        );
      }
      return undefined;
    });
    await user.click(await screen.findByRole("button", { name: "Actions for trailrunner" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete user" }));
    await user.type(screen.getByRole("textbox", { name: "Type DELETE to confirm." }), "DELETE");
    await user.click(screen.getByRole("button", { name: "Yes" }));
    await screen.findByText(/Deletion will retry automatically/);
    act(() => {
      history.pushState(null, "", "/admin/osm/regions");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 1100)));
    expect(attempts).toBe(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("disables and enables the selected user with confirmation and administrator CSRF", async () => {
    const user = userEvent.setup();
    let enabled = true;
    let release!: () => void;
    const { requests } = setup("/admin", (path, init) => {
      if (path === "/api/admin/directory")
        return json({ items: [{ ...users.items[0], state: enabled ? "active" : "disabled" }] });
      if (path.endsWith("/access") && init?.method === "PUT")
        return new Promise<Response>((resolve) => {
          release = () => {
            enabled = JSON.parse(String(init.body)).enabled;
            resolve(json({ enabled }));
          };
        });
      return undefined;
    });
    await user.click(await screen.findByRole("button", { name: "Actions for trailrunner" }));
    await user.click(screen.getByRole("menuitem", { name: "Disable user" }));
    let dialog = screen.getByRole("dialog", { name: "Disable user" });
    expect(dialog).toHaveTextContent("@trailrunner");
    expect(dialog).toHaveTextContent("data and settings are retained");
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();
    await user.click(within(dialog).getByRole("button", { name: "Disable" }));
    await user.click(within(dialog).getByRole("button", { name: "Disable" }));
    expect(requests.mock.calls.filter(([path]) => String(path).endsWith("/access"))).toHaveLength(
      1,
    );
    expect(screen.getByText("Active", { selector: ".admin-user-status" })).toBeInTheDocument();
    await act(async () => release());
    expect(await screen.findByRole("cell", { name: "Disabled" })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Actions for trailrunner" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Actions for trailrunner" }));
    await user.click(screen.getByRole("menuitem", { name: "Enable user" }));
    dialog = screen.getByRole("dialog", { name: "Enable user" });
    expect(dialog).toHaveTextContent(
      "Enable @trailrunner? The user will be able to sign in again and automatic sync will resume on schedule. Revoked sessions and canceled jobs will not be restored.",
    );
    await user.click(within(dialog).getByRole("button", { name: "Enable" }));
    await act(async () => release());
    expect(await screen.findByRole("cell", { name: "Active" })).toBeInTheDocument();
    const calls = requests.mock.calls.filter(([path]) => String(path).endsWith("/access"));
    expect(calls.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([
      { enabled: false },
      { enabled: true },
    ]);
    for (const [, init] of calls)
      expect(new Headers(init?.headers).get("X-CSRF-Token")).toBe(admin.csrfToken);
  });

  test("access conflicts preserve the row and a late command cannot reopen an inactive dialog", async () => {
    const user = userEvent.setup();
    let release!: (response: Response) => void;
    setup("/admin", (path) =>
      path.endsWith("/access")
        ? new Promise<Response>((resolve) => {
            release = resolve;
          })
        : undefined,
    );
    await user.click(await screen.findByRole("button", { name: "Actions for trailrunner" }));
    await user.click(screen.getByRole("menuitem", { name: "Disable user" }));
    await user.click(screen.getByRole("button", { name: "Disable" }));
    await act(async () => release(json({ title: "Conflict" }, 409)));
    expect(await screen.findByRole("alert")).toHaveTextContent("account is being deleted");
    expect(screen.getByText("Active", { selector: ".admin-user-status" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Disable" }));
    act(() => {
      history.pushState(null, "", "/admin/osm/regions");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await act(async () => release(json({ enabled: false })));
    expect(location.pathname).toBe("/admin/osm/regions");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test.each([
    ["active", null],
    ["active", "2025-01-01T00:00:00Z"],
    ["disabled", "2099-01-01T00:00:00Z"],
    ["deleting", "2099-01-01T00:00:00Z"],
  ])(
    "shows disabled Revoke sessions only for active users with no valid sessions: %s / %s",
    async (state, activeSessionExpiresAt) => {
      const user = userEvent.setup();
      const { requests } = setup("/admin", (path) =>
        path === "/api/admin/directory"
          ? json({ items: [{ ...users.items[0], state, activeSessionExpiresAt }] })
          : undefined,
      );
      await user.click(await screen.findByRole("button", { name: "Actions for trailrunner" }));
      await waitFor(() =>
        expect(
          requests.mock.calls.filter(([path]) => path === "/api/admin/directory"),
        ).toHaveLength(2),
      );
      const revoke = screen.queryByRole("menuitem", { name: "Revoke sessions" });
      if (state === "active") {
        expect(revoke).toHaveAttribute("data-disabled");
        await user.click(revoke!);
        expect(
          requests.mock.calls.some(
            ([path, init]) => String(path).endsWith("/sessions") && init?.method === "DELETE",
          ),
        ).toBe(false);
      } else expect(revoke).not.toBeInTheDocument();
    },
  );

  test("refreshes session availability on menu open and revokes with administrator CSRF", async () => {
    const user = userEvent.setup();
    let activeSessionExpiresAt: string | null = null;
    let release!: () => void;
    const { requests } = setup("/admin", (path, init) => {
      if (path === "/api/admin/directory")
        return json({ items: [{ ...users.items[0], activeSessionExpiresAt }] });
      if (path.endsWith("/sessions") && init?.method === "DELETE")
        return new Promise<Response>((resolve) => {
          release = () => {
            activeSessionExpiresAt = null;
            resolve(new Response(null, { status: 204 }));
          };
        });
      return undefined;
    });
    const trigger = await screen.findByRole("button", { name: "Actions for trailrunner" });
    activeSessionExpiresAt = new Date(Date.now() + 3600000).toISOString();
    await user.click(trigger);
    const revoke = await screen.findByRole("menuitem", { name: "Revoke sessions" });
    await waitFor(() => expect(revoke).not.toHaveAttribute("data-disabled"));
    expect(revoke).not.toHaveClass("danger-item");
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "View usage",
      "Revoke sessions",
      "Disable user",
      "Delete user",
    ]);
    await user.click(revoke);
    expect(trigger).toBeDisabled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const calls = requests.mock.calls.filter(([path]) => String(path).endsWith("/sessions"));
    expect(calls).toHaveLength(1);
    expect(calls[0][1]?.method).toBe("DELETE");
    expect(new Headers(calls[0][1]?.headers).get("X-CSRF-Token")).toBe(admin.csrfToken);
    await act(async () => release());
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(screen.getByText("Active", { selector: ".admin-user-status" })).toBeInTheDocument();
    await user.click(trigger);
    await screen.findByRole("menuitem", { name: "View usage" });
    expect(screen.getByRole("menuitem", { name: "Revoke sessions" })).toHaveAttribute(
      "data-disabled",
    );
  });

  test("keeps Revoke sessions visible and disabled while refresh finds sessions revoked elsewhere", async () => {
    const user = userEvent.setup();
    let expires: string | null = "2099-01-01T00:00:00Z";
    let release!: (response: Response) => void;
    let reads = 0;
    setup("/admin", (path) => {
      if (path !== "/api/admin/directory") return undefined;
      if (++reads === 1)
        return json({ items: [{ ...users.items[0], activeSessionExpiresAt: expires }] });
      return new Promise<Response>((resolve) => {
        release = resolve;
      });
    });
    const trigger = await screen.findByRole("button", { name: "Actions for trailrunner" });
    expires = null;
    await user.click(trigger);
    const revoke = screen.getByRole("menuitem", { name: "Revoke sessions" });
    expect(revoke).toHaveAttribute("data-disabled");
    await act(async () =>
      release(json({ items: [{ ...users.items[0], activeSessionExpiresAt: expires }] })),
    );
    expect(screen.getByRole("menuitem", { name: "Revoke sessions" })).toBe(revoke);
    expect(revoke).toHaveAttribute("data-disabled");
  });

  test("disables Revoke sessions in place when the last session expires with the menu open", async () => {
    const user = userEvent.setup();
    let expires: string | null = null;
    setup("/admin", (path) =>
      path === "/api/admin/directory"
        ? json({ items: [{ ...users.items[0], activeSessionExpiresAt: expires }] })
        : undefined,
    );
    const trigger = await screen.findByRole("button", { name: "Actions for trailrunner" });
    expires = new Date(Date.now() + 1000).toISOString();
    await user.click(trigger);
    const revoke = await screen.findByRole("menuitem", { name: "Revoke sessions" });
    await waitFor(() => expect(revoke).not.toHaveAttribute("data-disabled"));
    await waitFor(() => expect(revoke).toHaveAttribute("data-disabled"), { timeout: 2500 });
    expect(screen.getByRole("menuitem", { name: "Revoke sessions" })).toBe(revoke);
    expect(screen.getByRole("menuitem", { name: "View usage" })).toBeInTheDocument();
  });

  test("failed session revocation keeps the user and hides raw diagnostics", async () => {
    const user = userEvent.setup();
    setup("/admin", (path, init) => {
      if (path === "/api/admin/directory")
        return json({
          items: [{ ...users.items[0], activeSessionExpiresAt: "2099-01-01T00:00:00Z" }],
        });
      if (path.endsWith("/sessions") && init?.method === "DELETE")
        return json({ detail: "private-sql-canary" }, 503);
      return undefined;
    });
    const trigger = await screen.findByRole("button", { name: "Actions for trailrunner" });
    await user.click(trigger);
    const revoke = await screen.findByRole("menuitem", { name: "Revoke sessions" });
    await waitFor(() => expect(revoke).not.toHaveAttribute("data-disabled"));
    await user.click(revoke);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "User sessions could not be revoked",
    );
    expect(screen.getByRole("alert")).not.toHaveTextContent("private-sql-canary");
    await waitFor(() => expect(trigger).toHaveFocus());
    await user.click(trigger);
    expect(await screen.findByRole("menuitem", { name: "Revoke sessions" })).toBeInTheDocument();
  });

  test("signout retains its label and appearance while preventing duplicate requests", async () => {
    const user = userEvent.setup();
    let release!: (response: Response) => void;
    const { requests } = setup("/admin", (path, init) =>
      path === "/api/admin/session" && init?.method === "DELETE"
        ? new Promise<Response>((resolve) => {
            release = resolve;
          })
        : undefined,
    );
    await screen.findByRole("cell", { name: "trailrunner" });
    await user.click(screen.getByRole("button", { name: "Open account menu for Administrator" }));
    await user.click(screen.getByRole("menuitem", { name: "Sign out" }));
    await user.click(screen.getByRole("button", { name: "Open account menu for Administrator" }));
    const button = screen.getByRole("menuitem", { name: "Signing out..." });
    expect(button).toHaveAttribute("data-disabled");
    expect(
      requests.mock.calls.filter(
        ([url, init]) => url === "/api/admin/session" && init?.method === "DELETE",
      ),
    ).toHaveLength(1);
    await act(async () => release(new Response(null, { status: 204 })));
  });

  test("invitation email validation rejects malformed addresses", () => {
    for (const email of [
      "",
      "a",
      "a@",
      "a..b@example.test",
      ".a@example.test",
      "a@%65xample.test",
      "a@example.test/path",
      "a@-example.test",
      "a b@example.test",
    ])
      expect(validInvitationEmail(email)).toBe(false);
    expect(validInvitationEmail(" invitee+tag@example.test ")).toBe(true);
  });

  test("Registered dates and View usage expose only the requested summary", async () => {
    const user = userEvent.setup();
    setup("/admin", (path) =>
      path.includes("/usage?")
        ? json({
            fullName: "Avery Stone",
            lastLoginAt: "2026-10-20T20:25:00Z",
            workoutCount: 245,
            routeCount: 145,
            lastWorkoutDate: "2026-10-18",
          })
        : undefined,
    );
    await screen.findByRole("cell", { name: "trailrunner" });
    expect(screen.getByRole("cell", { name: "Oct 16, 2025" })).toBeInTheDocument();
    expect(
      screen.getAllByRole("columnheader").map((cell) => cell.textContent?.replace(/ /g, "")),
    ).toEqual(["Username", "Name", "Email", "Registered", "Status", "Actions"]);
    const trigger = screen.getByRole("button", { name: "Actions for trailrunner" });
    await user.click(trigger);
    expect(screen.getAllByRole("menuitem")[0]).toHaveTextContent("View usage");
    expect(screen.getByRole("menuitem", { name: "Delete user" })).toHaveClass("danger-item");
    expect(screen.getByRole("menuitem", { name: "Delete user" })).not.toHaveAttribute(
      "aria-disabled",
    );
    expect(
      screen.getByRole("menuitem", { name: "Delete user" }).previousElementSibling,
    ).toHaveAttribute("role", "separator");
    await user.click(screen.getByRole("menuitem", { name: "View usage" }));
    const dialog = await screen.findByRole("dialog", { name: "Usage by Avery Stone" });
    expect(within(dialog).getByText("Last sign-in")).toBeInTheDocument();
    expect(within(dialog).queryByText("Last login")).not.toBeInTheDocument();
    expect(await within(dialog).findByText("245 (145 routes)")).toBeInTheDocument();
    expect(within(dialog).getByText("Oct 18, 2026")).toBeInTheDocument();
    expect(within(dialog).getByText(/Oct 20, 2026, 1:25 PM/)).toBeInTheDocument();
    expect(within(dialog).getAllByRole("button")).toHaveLength(1);
    expect(within(dialog).getByRole("button", { name: "Close usage" })).toHaveTextContent("\u00d7");
    await user.click(within(dialog).getByRole("button", { name: "Close usage" }));
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  test("user row cells and the keyboard username action open usage and restore focus", async () => {
    const user = userEvent.setup();
    const { requests } = setup("/admin", (path) =>
      path.includes("/usage?")
        ? json({
            fullName: "Avery Stone",
            lastLoginAt: null,
            workoutCount: 245,
            routeCount: 145,
            lastWorkoutDate: null,
          })
        : undefined,
    );
    const row = (await screen.findByRole("cell", { name: "trailrunner" })).closest("tr")!;
    const username = within(row).getByRole("button", { name: "trailrunner" });
    expect(row).toHaveClass("admin-user-row");
    for (const cell of [
      row,
      within(row).getByText("Avery Stone"),
      within(row).getByText("Active"),
    ]) {
      await user.click(cell);
      const dialog = await screen.findByRole("dialog", { name: "Usage by Avery Stone" });
      expect(await within(dialog).findByText("245 (145 routes)")).toBeInTheDocument();
      await user.click(within(dialog).getByRole("button", { name: "Close usage" }));
      await waitFor(() => expect(username).toHaveFocus());
    }
    for (const key of ["{Enter}", " "]) {
      await user.keyboard(key);
      const dialog = await screen.findByRole("dialog", { name: "Usage by Avery Stone" });
      await user.click(within(dialog).getByRole("button", { name: "Close usage" }));
      await waitFor(() => expect(username).toHaveFocus());
    }
    await user.click(within(row).getByRole("button", { name: "Actions for trailrunner" }));
    expect(screen.getByRole("menuitem", { name: "View usage" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(requests.mock.calls.filter(([path]) => String(path).includes("/usage?"))).toHaveLength(
      5,
    );
  });

  test("invitation rows do not open user usage", async () => {
    const user = userEvent.setup();
    const { requests } = setup("/admin", (path) =>
      path === "/api/admin/directory"
        ? json({
            items: [{ ...users.items[0], kind: "invitation", username: null, fullName: null }],
          })
        : undefined,
    );
    const row = (await screen.findByRole("cell", { name: "avery@example.test" })).closest("tr")!;
    expect(row).not.toHaveClass("admin-user-row");
    await user.click(row);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(requests.mock.calls.some(([path]) => String(path).includes("/usage?"))).toBe(false);
  });

  test.each(["invited", "expired"])(
    "%s status describes the latest invitation send and refreshes after resend",
    async (state) => {
      const user = userEvent.setup();
      const id = "E".repeat(32);
      let sentAt = new Date(2026, 10, 27, 9, 10).toISOString();
      const { requests } = setup("/admin/accounts/users", (path) => {
        if (path === "/api/admin/directory")
          return json({
            items: [
              ...users.items,
              {
                id,
                kind: "invitation",
                username: null,
                fullName: null,
                email: "invited@example.test",
                registeredAt: null,
                activeSessionExpiresAt: null,
                state,
                invitationSentAt: sentAt,
              },
            ],
          });
        if (path === `/api/admin/invitations/${id}/resend`) {
          sentAt = new Date(2026, 10, 28, 13, 42).toISOString();
          return json({ id, email: "invited@example.test" });
        }
        return undefined;
      });
      const status = await screen.findByText(state === "invited" ? "Invited" : "Expired", {
        selector: ".admin-user-status",
      });
      expect(status).toHaveClass("tooltip-trigger");
      expect(status).toHaveAttribute("tabindex", "0");
      expect(status).not.toHaveAttribute("title");
      expect(status).toHaveAccessibleDescription("Invitation sent on Nov 27, 2026 at 9:10 AM");
      await user.click(screen.getByRole("button", { name: "Actions for invited@example.test" }));
      await user.click(screen.getByRole("menuitem", { name: "Resend invitation" }));
      await waitFor(() =>
        expect(status).toHaveAccessibleDescription("Invitation sent on Nov 28, 2026 at 1:42 PM"),
      );
      expect(requests.mock.calls.some(([path]) => String(path).includes("/usage?"))).toBe(false);
      expect(screen.getByText("Active", { selector: ".admin-user-status" })).not.toHaveAttribute(
        "aria-describedby",
      );
    },
  );

  test.each([null, "not-a-timestamp"])(
    "does not invent an invitation send time for %s",
    async (invitationSentAt) => {
      setup("/admin", (path) =>
        path === "/api/admin/directory"
          ? json({
              items: [
                {
                  ...users.items[0],
                  kind: "invitation",
                  username: null,
                  fullName: null,
                  registeredAt: null,
                  state: "invited",
                  invitationSentAt,
                },
              ],
            })
          : undefined,
      );
      const status = await screen.findByText("Invited", { selector: ".admin-user-status" });
      expect(status).not.toHaveAttribute("aria-describedby");
      expect(status).not.toHaveClass("tooltip-trigger");
    },
  );

  test("resends and revokes invitations without danger styling, and permits reinviting", async () => {
    const user = userEvent.setup();
    const id = "E".repeat(32);
    let present = true;
    const { requests } = setup("/admin", (path, init) => {
      if (path === "/api/admin/directory")
        return json({
          items: [
            ...users.items,
            ...(present
              ? [
                  {
                    id,
                    kind: "invitation",
                    username: null,
                    fullName: null,
                    email: "invited@example.test",
                    registeredAt: null,
                    state: "expired",
                  },
                ]
              : []),
          ],
        });
      if (path === `/api/admin/invitations/${id}/resend`)
        return json({ id, email: "invited@example.test" });
      if (path === `/api/admin/invitations/${id}` && init?.method === "DELETE") {
        present = false;
        return new Response(null, { status: 204 });
      }
      if (path === "/api/admin/invitations" && init?.method === "POST") {
        present = true;
        return json({ id, email: "invited@example.test" }, 201);
      }
      return undefined;
    });
    await user.click(
      await screen.findByRole("button", { name: "Actions for invited@example.test" }),
    );
    expect(screen.getByRole("menuitem", { name: "Revoke invitation" })).not.toHaveClass(
      "danger-item",
    );
    expect(screen.queryByRole("separator")).not.toBeInTheDocument();
    expect(screen.queryByText("Account actions are planned next.")).not.toBeInTheDocument();
    await user.click(screen.getByRole("menuitem", { name: "Resend invitation" }));
    await waitFor(() =>
      expect(
        requests.mock.calls.some(
          ([path, init]) => path === `/api/admin/invitations/${id}/resend` && init?.body === "{}",
        ),
      ).toBe(true),
    );
    await user.click(
      await screen.findByRole("button", { name: "Actions for invited@example.test" }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Revoke invitation" }));
    await waitFor(() =>
      expect(screen.queryByRole("cell", { name: "invited@example.test" })).not.toBeInTheDocument(),
    );
    await user.click(screen.getByRole("button", { name: "Invite a user" }));
    await user.type(screen.getByLabelText("Enter e-mail address"), "invited@example.test");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("cell", { name: "invited@example.test" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
