import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, test, vi } from "vitest";
import type { AccountPreferences, Session } from "../api";
import { BROWSER_TABLE_PAGE_SIZE_KEY } from "../browserTablePreferences";
import { adminPreferencesQuery, useOwnerInitialization } from "./sessionInitialization";

const session: Session = {
  id: "A".repeat(32),
  csrfToken: "session-csrf",
  expiresAt: "2030-01-01T00:00:00Z",
  identity: { id: "B".repeat(32), username: "owner", fullName: "Owner", role: "user" },
};
const preferences: AccountPreferences = {
  theme: "light",
  units: "metric",
  timezone: "UTC",
  firstWeekday: "sunday",
  clockFormat: "24h",
  dateFormat: "yyyy/mm/dd",
  workoutColumns: ["pace"],
  customDateRangeLimit: 2,
  recentCustomDateRanges: [],
  coverageDiagnosticsEnabled: false,
  preferEnglishMapLabels: true,
  maxConcurrentUploads: 4,
  initialized: false,
};
function json(value: unknown) {
  return new Response(JSON.stringify(value), { headers: { "Content-Type": "application/json" } });
}

test.each([false, true])(
  "owner bootstrap preserves server preferences and initialization (%s)",
  async (initialized) => {
    localStorage.setItem(BROWSER_TABLE_PAGE_SIZE_KEY, "10");
    const stored = { ...preferences, initialized };
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async (path, init) => {
      if (String(path) === "/api/me") return json({ id: session.identity.id, username: "owner" });
      if (init?.method !== "PATCH") return json(stored);
      return json({ ...stored, ...JSON.parse(String(init.body)), initialized: true });
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useOwnerInitialization(session), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.preferences).toMatchObject({
      initialized: true,
      theme: "light",
      units: "metric",
      workoutColumns: ["pace"],
      maxConcurrentUploads: 4,
      preferEnglishMapLabels: true,
      customDateRangeLimit: 2,
    });
    expect(result.current.data?.preferences).not.toHaveProperty("pageSize");
    const patches = fetch.mock.calls.filter(([, init]) => init?.method === "PATCH");
    expect(patches).toHaveLength(initialized ? 0 : 1);
    if (!initialized) {
      expect(patches[0][0]).toBe("/api/me/preferences?initializeOnly=true");
      expect(JSON.parse(String(patches[0][1]?.body))).not.toHaveProperty("pageSize");
      expect(new Headers(patches[0][1]?.headers).get("X-CSRF-Token")).toBe(session.csrfToken);
    }
    expect(localStorage.getItem(BROWSER_TABLE_PAGE_SIZE_KEY)).toBe("10");
    client.clear();
  },
);

test("administrator bootstrap sends only its browser timezone without account pageSize", async () => {
  localStorage.setItem(BROWSER_TABLE_PAGE_SIZE_KEY, "10");
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (_path, init) =>
      json({ ...preferences, initialized: init?.method === "PATCH" }),
    );
  const client = new QueryClient();
  const value = await client.fetchQuery(
    adminPreferencesQuery({ ...session, identity: { ...session.identity, role: "administrator" } }),
  );
  expect(value).not.toHaveProperty("pageSize");
  expect(value.initialized).toBe(true);
  const patch = fetch.mock.calls.find(([, init]) => init?.method === "PATCH")!;
  expect(patch[0]).toBe("/api/admin/me/preferences?initializeOnly=true");
  expect(JSON.parse(String(patch[1]?.body))).toEqual({ timezone: expect.any(String) });
  expect(localStorage.getItem(BROWSER_TABLE_PAGE_SIZE_KEY)).toBe("10");
  client.clear();
});

test.each([false, true])(
  "owner initialization strips legacy pageSize from account replies (%s)",
  async (initialized) => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (path, init) => {
      if (String(path) === "/api/me") return json({ id: session.identity.id, username: "owner" });
      return json({
        ...preferences,
        pageSize: 100,
        initialized: initialized || init?.method === "PATCH",
      });
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useOwnerInitialization(session), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.preferences).not.toHaveProperty("pageSize");
    expect(result.current.data?.preferences.maxConcurrentUploads).toBe(4);
    client.clear();
  },
);
