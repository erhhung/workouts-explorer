import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type {
  AccountPreferences,
  Preferences,
  Profile,
  PublicConfig,
  Session,
} from "../common/api";
import type { OwnerInitialization } from "../common/auth/sessionInitialization";
import { BROWSER_TABLE_PAGE_SIZE_KEY } from "../common/browserTablePreferences";
import UserApp from "./UserApp";

vi.mock("./summary/Summary", () => ({
  Summary: ({ preferences }: { preferences: Preferences }) => (
    <div data-testid="summary-size">{preferences.pageSize}</div>
  ),
}));
vi.mock("./map/MapPage", () => ({
  default: ({ preferences }: { preferences: Preferences }) => (
    <div data-testid="map-size">{preferences.pageSize}</div>
  ),
}));
vi.mock("./stats/StatsPage", () => ({
  StatsPage: ({ preferences }: { preferences: Preferences }) => (
    <div data-testid="stats-size">{preferences.pageSize}</div>
  ),
}));
vi.mock("./data-sync/DataSync", () => ({
  DataSync: ({ preferences }: { preferences: Preferences }) => (
    <div data-testid="sync-size">{preferences.pageSize}</div>
  ),
}));
vi.mock("./AnnouncementBanners", () => ({ AnnouncementBanners: () => null }));
vi.mock("./sources/DataSourcesDialog", () => ({
  DataSourcesDialog: ({ preferences }: { preferences: Preferences }) => (
    <div data-testid="sources-size">{preferences.pageSize}</div>
  ),
}));

const session: Session = {
  id: "A".repeat(32),
  csrfToken: "owner-csrf",
  expiresAt: "2030-01-01T00:00:00Z",
  identity: { id: "B".repeat(32), username: "owner", fullName: "Owner", role: "user" },
};
const profile: Profile = {
  id: session.identity.id,
  username: "owner",
  fullName: "Owner",
  email: "owner@example.test",
};
const preferences: AccountPreferences = {
  theme: "dark",
  units: "metric",
  timezone: "UTC",
  firstWeekday: "monday",
  clockFormat: "24h",
  workoutColumns: ["date"],
  customDateRangeLimit: 3,
  recentCustomDateRanges: [],
  maxConcurrentUploads: 4,
  coverageDiagnosticsEnabled: false,
  initialized: true,
};
const config: PublicConfig = {
  productName: "Workouts Explorer",
  pollingIntervalSeconds: 30,
  mapFitPaddingPixels: 48,
  baseMaps: { families: [], fallbackFamilyId: "", workoutTypeMappings: [] },
  passwordMinimumLength: 12,
  pageSizeMaximum: 100,
  defaultTableRowsPerPage: 75,
  features: { coverageMatcherDiagnostics: false },
};
function json(value: unknown) {
  return new Response(JSON.stringify(value), { headers: { "Content-Type": "application/json" } });
}
function setup() {
  const requests = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    if (String(input) === "/api/session") return new Response(null, { status: 204 });
    if (String(input) === "/api/me") return json(profile);
    if (String(input) === "/api/me/preferences")
      return json({ ...preferences, ...JSON.parse(String(init?.body ?? "{}")) });
    throw new Error(`Unexpected request ${input}`);
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["session"], session);
  const app = (path = "/", activeSession = session, stored = preferences) => (
    <QueryClientProvider client={client}>
      <UserApp
        key={activeSession.id}
        session={activeSession}
        config={config}
        path={path}
        initialization={
          {
            data: {
              profile: { ...profile, fullName: activeSession.identity.fullName },
              preferences: stored,
            },
          } as OwnerInitialization
        }
      />
    </QueryClientProvider>
  );
  return { requests, client, app };
}
async function openPreferences() {
  await userEvent.click(screen.getByRole("button", { name: /Open account menu/ }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Preferences" }));
  return screen.getByRole("dialog", { name: "Preferences" });
}

test("every owner view and dialog resolves browser rows from an account DTO without pageSize", async () => {
  const { app } = setup();
  const view = render(app());
  expect(await screen.findByTestId("summary-size")).toHaveTextContent("75");
  for (const [path, id] of [
    ["/map", "map-size"],
    ["/stats", "stats-size"],
    ["/data-sync", "sync-size"],
  ]) {
    view.rerender(app(path));
    expect(await screen.findByTestId(id)).toHaveTextContent("75");
  }
  await userEvent.click(screen.getByRole("button", { name: /Open account menu/ }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Data Sources" }));
  expect(screen.getByTestId("sources-size")).toHaveTextContent("75");
  act(() => {
    localStorage.setItem(BROWSER_TABLE_PAGE_SIZE_KEY, "10");
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: BROWSER_TABLE_PAGE_SIZE_KEY,
        newValue: "10",
        storageArea: localStorage,
      }),
    );
  });
  expect(screen.getByTestId("sources-size")).toHaveTextContent("10");
  expect(screen.getByTestId("sync-size")).toHaveTextContent("10");
  for (const [path, id] of [
    ["/", "summary-size"],
    ["/map", "map-size"],
    ["/stats", "stats-size"],
  ]) {
    view.rerender(app(path));
    expect(screen.getByTestId(id)).toHaveTextContent("10");
  }
});

test("saving browser rows preserves account/upload values and theme partial saves cannot restore the server pageSize", async () => {
  const { app, requests } = setup();
  render(app());
  const dialog = await openPreferences();
  expect(within(dialog).getByRole("combobox", { name: "Table rows per page" })).toHaveTextContent(
    "75",
  );
  await userEvent.click(within(dialog).getByRole("combobox", { name: "Table rows per page" }));
  await userEvent.click(screen.getByRole("option", { name: "10" }));
  await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByTestId("summary-size")).toHaveTextContent("10");
  const patch = requests.mock.calls.find(
    ([path, init]) => path === "/api/me/preferences" && init?.method === "PATCH",
  )!;
  expect(JSON.parse(String(patch[1]?.body))).toMatchObject({
    maxConcurrentUploads: 4,
    units: "metric",
  });
  expect(JSON.parse(String(patch[1]?.body))).not.toHaveProperty("pageSize");
  await userEvent.click(screen.getByRole("button", { name: /Open account menu/ }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Switch to light theme" }));
  await waitFor(() => expect(document.documentElement.dataset.theme).toBe("light"));
  const themePatch = requests.mock.calls.filter(([path]) => path === "/api/me/preferences").at(-1)!;
  expect(JSON.parse(String(themePatch[1]?.body))).toEqual({ theme: "light" });
  expect(screen.getByTestId("summary-size")).toHaveTextContent("10");
});

test("account switching, logout and remount retain browser rows without retaining account presentation", async () => {
  localStorage.setItem(BROWSER_TABLE_PAGE_SIZE_KEY, "50");
  const { app, client } = setup();
  const view = render(app());
  expect(await screen.findByTestId("summary-size")).toHaveTextContent("50");
  const replacement = {
    ...session,
    id: "C".repeat(32),
    identity: { ...session.identity, id: "D".repeat(32), fullName: "Next Owner" },
  };
  client.setQueryData(["session"], replacement);
  view.rerender(app("/", replacement, { ...preferences, theme: "light" }));
  expect(screen.getByTestId("summary-size")).toHaveTextContent("50");
  expect(document.documentElement.dataset.theme).toBe("light");
  expect(
    screen.getByRole("button", { name: "Open account menu for Next Owner" }),
  ).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: /Open account menu/ }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));
  await waitFor(() => expect(client.getQueryData(["session"])).toBeNull());
  expect(localStorage.getItem(BROWSER_TABLE_PAGE_SIZE_KEY)).toBe("50");
  view.unmount();
  render(app());
  expect(await screen.findByTestId("summary-size")).toHaveTextContent("50");
});

test("cross-tab updates reach an open Preferences control without replacing its focus", async () => {
  const { app } = setup();
  render(app());
  const dialog = await openPreferences();
  const control = within(dialog).getByRole("combobox", { name: "Table rows per page" });
  act(() => {
    control.focus();
    localStorage.setItem(BROWSER_TABLE_PAGE_SIZE_KEY, "50");
    fireEvent(
      window,
      new StorageEvent("storage", {
        key: BROWSER_TABLE_PAGE_SIZE_KEY,
        newValue: "50",
        storageArea: localStorage,
      }),
    );
  });
  expect(control).toHaveTextContent("50");
  expect(control).toHaveFocus();
  expect(screen.getByTestId("summary-size")).toHaveTextContent("50");
});
