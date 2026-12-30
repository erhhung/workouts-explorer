import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { Session } from "../api";
import { AdminPreferencesProvider } from "../../admin/AdminPreferences";
import { AdminUsers } from "../../admin/accounts/AdminUsers";
import { AdminAnnouncements } from "../../admin/announcements/AdminAnnouncements";
import { AdminOSMRegions } from "../../admin/osm/AdminOSMRegions";
import { OSMRegionProgressDialog } from "../../admin/osm/OSMRegionProgressDialog";
import { DataSourcesDialog } from "../../user/sources/DataSourcesDialog";

const session: Session = {
  id: "A".repeat(32),
  csrfToken: "csrf",
  expiresAt: "2099-01-01T00:00:00Z",
  identity: {
    id: "B".repeat(32),
    role: "administrator",
    username: "admin",
    fullName: "Administrator",
  },
};
const owner: Session = { ...session, identity: { ...session.identity, role: "user" } };
const preferences = {
  theme: "dark",
  units: "metric",
  timezone: "UTC",
  clockFormat: "24h",
  dateFormat: "mm/dd/yyyy",
  pageSize: 25,
  initialized: true,
} as const;
const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
const cases = [
  {
    name: "Users",
    path: "/api/admin/directory",
    error: "Users are unavailable.",
    ready: "No users to display.",
    response: { items: [] },
    render: () => <AdminUsers session={session} polling={30} headingId="users-heading" />,
  },
  {
    name: "Announcements",
    path: "/api/admin/announcements",
    error: "Announcements are unavailable.",
    ready: "No announcements to display.",
    response: { items: [], pagination: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 } },
    render: () => (
      <AdminAnnouncements session={session} headingId="announcements-heading" polling={30} />
    ),
  },
  {
    name: "Regions",
    path: "/api/admin/osm/regions",
    error: "Regions are unavailable.",
    ready: "No regions to display.",
    response: { regions: [], providers: [], refresh: null, refreshEnabled: false },
    render: () => (
      <AdminOSMRegions
        session={session}
        headingId="regions-heading"
        polling={30}
        baseMaps={{ families: [], fallbackFamilyId: "", workoutTypeMappings: [] }}
      />
    ),
  },
  {
    name: "Region progress",
    path: "/api/admin/osm/region-updates/job",
    error: "Progress could not be refreshed.",
    ready: "Recovered task",
    response: {
      id: "job",
      regionId: "fixture:region",
      phase: "processing",
      operation: "update",
      state: "processing",
      currentOrder: 1,
      steps: [
        {
          order: 1,
          name: "Recovered task",
          state: "succeeded",
          batch: 1,
          batches: 1,
          repeated: false,
        },
      ],
    },
    render: () => <OSMRegionProgressDialog jobId="job" onClose={vi.fn()} onReturnFocus={vi.fn()} />,
  },
  {
    name: "Sources",
    path: "/api/sources",
    error: "Sources are unavailable.",
    ready: "No data sources configured.",
    response: { items: [] },
    render: () => (
      <DataSourcesDialog
        session={owner}
        preferences={preferences}
        onClose={vi.fn()}
        onCloseFocus={vi.fn()}
      />
    ),
  },
];

test.each(cases)(
  "$name keeps its table and uses inline primary Retry through recovery",
  async (item) => {
    let requests = 0,
      resolve!: (response: Response) => void;
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const path = new URL(String(input), "https://test").pathname;
      if (path === "/api/data-sync")
        return Promise.resolve(
          json({ schedule: { cadenceSeconds: 86400 }, sources: [], notifications: [] }),
        );
      if (path !== item.path) throw new Error(`Unexpected request ${path}`);
      requests++;
      return requests === 1
        ? Promise.resolve(json({ title: "Unavailable" }, 503))
        : new Promise<Response>((done) => {
            resolve = done;
          });
    });
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    client.setQueryData(["session"], owner);
    client.setQueryData(["admin-session"], session);
    render(
      <QueryClientProvider client={client}>
        <AdminPreferencesProvider value={preferences}>{item.render()}</AdminPreferencesProvider>
      </QueryClientProvider>,
    );
    const message = await screen.findByText(item.error),
      status = message.closest<HTMLElement>('[role="status"]')!;
    const retry = within(status).getByRole("button", { name: "Retry" }),
      table = document.querySelector("table.data-table:not(.table-viewport-measure)")!;
    expect(retry).toHaveClass("primary", "table-retry-action");
    expect(status.closest(".table-viewport, .data-table-scroll")).not.toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    act(() => {
      retry.focus();
      fireEvent.click(retry);
      fireEvent.click(retry);
    });
    await waitFor(() => expect(requests).toBe(2));
    expect(document.querySelector("table.data-table:not(.table-viewport-measure)")).toBe(table);
    expect(document.activeElement).not.toBe(document.body);
    let editor: HTMLElement | undefined;
    if (item.name === "Sources") {
      await userEvent.click(screen.getByRole("button", { name: "Add a source" }));
      editor = screen.getByRole("textbox", { name: "Name" });
      await userEvent.clear(editor);
      await userEvent.type(editor, "Draft survives recovery");
      await act(async () => resolve(json({ title: "Still unavailable" }, 503)));
      const nextRetry = await screen.findByRole("button", { name: "Retry" });
      expect(nextRetry).toBeEnabled();
      expect(editor).toHaveFocus();
      fireEvent.click(nextRetry);
      await waitFor(() => expect(requests).toBe(3));
      expect(editor).toHaveFocus();
    }
    await act(async () => resolve(json(item.response)));
    await screen.findByText(item.ready);
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    expect(document.querySelector("table.data-table:not(.table-viewport-measure)")).toBe(table);
    expect(requests).toBe(item.name === "Sources" ? 3 : 2);
    if (editor) {
      expect(editor).toHaveFocus();
      expect(editor).toHaveValue("Draft survives recovery");
    }
  },
);

test("a Sources refresh failure retains its rows and existing outside-table feedback", async () => {
  let fail = false;
  vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
    if (String(input) === "/api/data-sync")
      return Promise.resolve(json({ schedule: { cadenceSeconds: 86400 } }));
    return Promise.resolve(
      fail
        ? json({ title: "Unavailable" }, 503)
        : json({
            items: [
              {
                id: "C".repeat(32),
                displayName: "Retained source",
                type: "health-auto-export-local",
                autoSyncEnabled: false,
                status: "connected",
                generation: 1,
                config: { version: 1, path: "Exports" },
              },
            ],
          }),
    );
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["session"], owner);
  render(
    <QueryClientProvider client={client}>
      <DataSourcesDialog
        session={owner}
        preferences={preferences}
        onClose={vi.fn()}
        onCloseFocus={vi.fn()}
      />
    </QueryClientProvider>,
  );
  const row = (await screen.findByText("Retained source")).closest("tr");
  fail = true;
  await act(async () => {
    await client.refetchQueries({ queryKey: ["sources"] });
  });
  const feedback = await screen.findByRole("alert");
  expect(feedback).toHaveTextContent("Sources could not be refreshed.");
  expect(feedback.closest(".table-empty-message, .table-viewport")).toBeNull();
  expect(within(feedback).getByRole("button", { name: "Retry" })).not.toHaveClass(
    "table-retry-action",
  );
  expect(screen.getByText("Retained source").closest("tr")).toBe(row);
});
