import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  type Preferences,
  type Workout,
  type WorkoutList,
  type WorkoutProvenance,
} from "../../common/api";
import { RetainedTab } from "../../common/components/RetainedTab";
import { installHoverInput } from "../../common/hoverInput";
import { LONG_PRESS_DELAY } from "../../common/interaction";
import { Summary } from "./Summary";
import * as summaryReveal from "./summaryReveal";
import { formatAggregateDuration, formatDuration } from "./workoutMetrics";

const preferences: Preferences = {
  theme: "dark",
  units: "imperial",
  timezone: "America/Denver",
  firstWeekday: "monday",
  clockFormat: "12h",
  workoutColumns: ["date", "type", "distance", "duration"],
  pageSize: 25,
  customDateRangeLimit: 3,
  recentCustomDateRanges: [],
  initialized: true,
  coverageDiagnosticsEnabled: false,
  dateRange: "last-30-days",
};
const range = { startDate: "2026-07-07", endDate: "2026-08-05", timezone: "America/Denver" };
const totals = {
  count: 2,
  duration: "3900.5",
  distance: { value: "10.5", unit: "km" },
  distanceCount: 2,
  energy: { value: "450.25", unit: "kcal" },
  energyCount: 2,
  routeCount: 2,
  routedDistance: { value: "10.5", unit: "km" },
};
const running = { id: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", key: "running", displayName: "Running" };
const summary = { range, totals, byType: [{ type: running, totals }] };
const workout: Workout = {
  id: "BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB",
  sourceId: "CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC",
  type: running,
  startedAt: "2026-08-05T13:30:00Z",
  endedAt: "2026-08-05T14:35:00Z",
  duration: "3900.5",
  localStartDate: "2026-08-05",
  displayTimezone: "America/Denver",
  originalStartOffsetMinutes: -360,
  originalEndOffsetMinutes: -360,
  timezone: "America/Denver",
  indoor: false,
  location: "Boulder",
  distance: { value: "10.5", unit: "km" },
  pace: { value: "5.25", unit: "min/km" },
  splitPaces: {
    kilometer: { fastestSeconds: "280", slowestSeconds: "390" },
    mile: { fastestSeconds: "480", slowestSeconds: "660" },
  },
  calories: { value: "450.25", unit: "kcal" },
  activeCalories: { value: "400.1", unit: "kcal" },
  heartRate: null,
  maximumHeartRate: null,
  elevationGain: { value: "100", unit: "m" },
  minimumElevation: { value: "1500", unit: "m" },
  maximumElevation: { value: "1800", unit: "m" },
  routePointCount: 42,
  routeAvailable: true,
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": status >= 400 ? "application/problem+json" : "application/json" },
  });
}

function workoutPage(page = 1, items = [workout], pageSize = 25) {
  return {
    range,
    pagination: { page, pageSize, totalItems: 26, totalPages: 2 },
    columnExtents: {
      duration: "32482.873821020126",
      distance: { value: "29.20321750640869", unit: "km" },
      pace: { value: "18.538139", unit: "min/km" },
      calories: { value: "2502.151788711548", unit: "kcal" },
      heartRate: { value: "121", unit: "count/min" },
      elevationGain: { value: "914.05", unit: "m" },
    },
    items,
  };
}

function renderSummary(
  overrides: Partial<Preferences> = {},
  onDateRangeSaved = vi.fn(),
  onShowOnMap?: (workoutId: string) => void,
  onWorkoutsDeleted?: React.ComponentProps<typeof Summary>["onWorkoutsDeleted"],
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  let current = { ...preferences, ...overrides };
  const view = (next: Preferences) => (
    <QueryClientProvider client={client}>
      <Summary
        preferences={next}
        csrfToken="csrf-summary"
        onShowOnMap={onShowOnMap}
        onWorkoutsDeleted={onWorkoutsDeleted}
        onDateRangeSaved={onDateRangeSaved}
      />
    </QueryClientProvider>
  );
  const result = render(view(current));
  return {
    ...result,
    client,
    onDateRangeSaved,
    rerenderPreferences(next: Partial<Preferences>) {
      current = { ...current, ...next };
      result.rerender(view(current));
    },
  };
}

function aggregatePointerTargets(card: HTMLElement) {
  const panel = document.getElementById(card.getAttribute("aria-controls")!)!;
  vi.spyOn(card, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 100, 200, 120));
  vi.spyOn(panel, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 220, 200, 200));
  return {
    panel,
    row: panel.querySelector(".aggregate-breakdown-list > span")!,
    header: { target: card, coords: { clientX: 150, clientY: 150 } },
    breakdown: {
      target: panel.querySelector(".aggregate-breakdown-list > span")!,
      coords: { clientX: 150, clientY: 250 },
    },
    outside: { target: document.body, coords: { clientX: 400, clientY: 500 } },
  };
}

function touchPointer(target: HTMLElement, type: string, options: Partial<PointerEvent> = {}) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    clientX: 150,
    clientY: 150,
  });
  Object.defineProperties(event, {
    pointerId: { value: 1 },
    pointerType: { value: "touch" },
    isPrimary: { value: true },
    ...Object.fromEntries(Object.entries(options).map(([key, value]) => [key, { value }])),
  });
  fireEvent(target, event);
  return event;
}

describe("Summary", () => {
  test("an empty workout failure keeps its headers through orange Retry and does not move later editor focus", async () => {
    let reads = 0,
      finish!: (response: Response) => void;
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      if (String(input).startsWith("/api/summary?")) return Promise.resolve(json(summary));
      reads++;
      return reads === 1
        ? Promise.resolve(json({ title: "Unavailable" }, 503))
        : new Promise<Response>((resolve) => {
            finish = resolve;
          });
    });
    renderSummary();
    const message = await screen.findByText("Workouts are unavailable."),
      status = message.closest<HTMLElement>('[role="status"]')!;
    const retry = within(status).getByRole("button", { name: "Retry" }),
      frame = status.closest(".table-viewport")!,
      table = frame.querySelector(".data-table")!;
    expect(retry).toHaveClass("primary", "table-retry-action");
    expect(screen.queryByRole("alert")).toBeNull();
    act(() => {
      retry.focus();
      fireEvent.click(retry);
      fireEvent.click(retry);
    });
    expect(reads).toBe(2);
    expect(document.querySelector(".workout-log-viewport .table-viewport")).toBe(frame);
    expect(frame.querySelector(".data-table")).toBe(table);
    expect(screen.getByRole("region", { name: "Workout log rows" })).toHaveFocus();
    const range = screen.getByRole("button", { name: "Select date range" });
    act(() => range.focus());
    await act(async () => finish(json(workoutPage())));
    expect(document.querySelector(".workout-log-viewport .table-viewport")).toBe(frame);
    expect(frame.querySelector(".data-table")).toBe(table);
    await waitFor(() => expect(table.querySelector("tbody tr")).toHaveTextContent("Running"));
    expect(range).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    expect(reads).toBe(2);
  });

  test("holds the reveal until scheduled and cancels it when the retained tab is hidden", async () => {
    const scheduled: (() => void)[] = [],
      cancelled: ReturnType<typeof vi.fn>[] = [];
    vi.spyOn(summaryReveal, "scheduleSummaryReveal").mockImplementation((reveal) => {
      scheduled.push(reveal);
      const cancel = vi.fn();
      cancelled.push(cancel);
      return cancel;
    });
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      Promise.resolve(json(String(input).startsWith("/api/summary?") ? summary : workoutPage())),
    );
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    const view = (active: boolean) => (
      <QueryClientProvider client={client}>
        <RetainedTab id="/" active={active}>
          <Summary preferences={preferences} csrfToken="csrf" onDateRangeSaved={vi.fn()} />
        </RetainedTab>
      </QueryClientProvider>
    );
    const rendered = render(view(true));
    await waitFor(() => expect(scheduled).toHaveLength(1));
    const grid = document.querySelector(".aggregate-grid")!;
    const card = grid.querySelector(".aggregate-card")!;
    expect(grid).toHaveClass("is-reveal-pending");
    expect(grid).not.toHaveClass("is-revealing");
    rendered.rerender(view(false));
    expect(cancelled[0]).toHaveBeenCalledOnce();
    expect(grid).not.toHaveClass("is-reveal-pending", "is-revealing");
    rendered.rerender(view(true));
    expect(scheduled).toHaveLength(2);
    expect(grid).toHaveClass("is-reveal-pending");
    const button = card.querySelector("button")!;
    button.focus();
    act(() => scheduled[1]());
    expect(grid).toHaveClass("is-revealing");
    expect(grid).not.toHaveClass("is-reveal-pending");
    expect(grid.querySelector(".aggregate-card")).toBe(card);
    expect(button).toHaveFocus();
  });

  test("reduced motion skips the pending and animated reveal", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)",
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    try {
      const schedule = vi.spyOn(summaryReveal, "scheduleSummaryReveal");
      vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
        Promise.resolve(json(String(input).startsWith("/api/summary?") ? summary : workoutPage())),
      );
      renderSummary();
      await screen.findByRole("button", { name: /Workouts.*By workout type/ });
      expect(document.querySelector(".aggregate-grid")).not.toHaveClass(
        "is-reveal-pending",
        "is-revealing",
      );
      expect(schedule).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test("reveals totals only after first visible load, and again when a retained tab returns", async () => {
    let release!: (response: Response) => void;
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      String(input).startsWith("/api/summary?")
        ? new Promise<Response>((resolve) => {
            release = resolve;
          })
        : Promise.resolve(json(workoutPage())),
    );
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    const view = (active: boolean) => (
      <QueryClientProvider client={client}>
        <RetainedTab id="/" active={active}>
          <Summary preferences={preferences} csrfToken="csrf" onDateRangeSaved={vi.fn()} />
        </RetainedTab>
      </QueryClientProvider>
    );
    const rendered = render(view(false));
    expect(globalThis.fetch).not.toHaveBeenCalled();
    rendered.rerender(view(true));
    await screen.findByText("Loading range totals...");
    expect(document.querySelector(".aggregate-grid")).toBeNull();
    await act(async () => release(json(summary)));
    await waitFor(() =>
      expect(document.querySelector(".aggregate-grid")).toHaveClass("is-revealing"),
    );
    const grid = document.querySelector(".aggregate-grid")!;
    const card = grid.querySelector(".aggregate-card")!;
    rendered.rerender(view(false));
    expect(grid).not.toHaveClass("is-revealing");
    act(() =>
      client.setQueryData(
        ["summary", "last-30-days", preferences.timezone, preferences.firstWeekday],
        {
          ...summary,
          totals: { ...totals, count: 3 },
        },
      ),
    );
    expect(grid).not.toHaveClass("is-revealing");
    rendered.rerender(view(true));
    await waitFor(() => expect(grid).toHaveClass("is-revealing"));
    expect(document.querySelector(".aggregate-grid")).toBe(grid);
    expect(grid.querySelector(".aggregate-card")).toBe(card);
    expect(card.querySelector("strong")).toHaveTextContent("3");
  });

  test("replays the totals reveal after a successful refresh without remounting focused cards", async () => {
    let release!: (response: Response) => void;
    let requests = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      if (!String(input).startsWith("/api/summary?")) return Promise.resolve(json(workoutPage()));
      if (++requests === 1) return Promise.resolve(json(summary));
      return new Promise<Response>((resolve) => {
        release = resolve;
      });
    });
    const { client } = renderSummary();
    await waitFor(() =>
      expect(document.querySelector(".aggregate-grid")).toHaveClass("is-revealing"),
    );
    const grid = document.querySelector(".aggregate-grid")!;
    const button = grid.querySelector<HTMLButtonElement>(".aggregate-card > button")!;
    button.focus();
    act(() => {
      void client.invalidateQueries({ queryKey: ["summary"] });
    });
    await waitFor(() => expect(grid).toHaveAttribute("aria-busy", "true"));
    expect(grid).not.toHaveClass("is-revealing");
    expect(grid).toHaveClass("is-refetching");
    await act(async () => release(json({ ...summary, totals: { ...totals, count: 4 } })));
    await waitFor(() => expect(grid).toHaveAttribute("aria-busy", "false"));
    await waitFor(() => expect(grid).toHaveClass("is-revealing"));
    expect(document.querySelector(".aggregate-grid")).toBe(grid);
    expect(grid.querySelector(".aggregate-card > button")).toBe(button);
    expect(button).toHaveFocus();
    expect(button.querySelector("strong")).toHaveTextContent("4");
  });

  test("a superseded column popup cannot restore focus over its replacement", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      Promise.resolve(json(String(input).startsWith("/api/summary?") ? summary : workoutPage())),
    );
    renderSummary();
    await screen.findByRole("navigation", { name: "Workout pages" });
    fireEvent.keyDown(screen.getByRole("button", { name: "Date" }), { key: "ArrowDown" });
    expect(screen.getByRole("dialog", { name: "Show days of week" })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("button", { name: "Type" }), { key: "ArrowDown" });
    await waitFor(() =>
      expect(screen.getByRole("dialog", { name: "Show workout types" })).toBeInTheDocument(),
    );
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Type" })).toHaveFocus();
  });

  test.each(
    ["Type", "Date", "Distance"].flatMap((column) =>
      ["mouse", "touch", "pen"].map((pointerType) => ({ column, pointerType })),
    ),
  )(
    "$column filter dismissal owns the first $pointerType activation over workout and Range totals cards",
    async ({ column, pointerType }) => {
      vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
        Promise.resolve(
          json(
            String(input).startsWith("/api/summary?")
              ? summary
              : { ...workoutPage(), filterOptions: { totalItems: 26, types: [running] } },
          ),
        ),
      );
      renderSummary();
      await screen.findByRole("navigation", { name: "Workout pages" });
      const header = screen.getByRole("button", { name: column }),
        workoutCard = document.querySelector<HTMLButtonElement>(
          ".mobile-workout-summary > button",
        )!,
        totalCard = screen.getByRole("button", { name: /^Duration.*By workout type/ }),
        workoutAction = vi.fn(),
        totalAction = vi.fn(),
        totalPress = vi.fn();
      workoutCard.addEventListener("click", workoutAction);
      totalCard.addEventListener("click", totalAction);
      totalCard.addEventListener("pointerdown", totalPress);
      const activate = (target: HTMLElement, pointerId: number) => {
        const down = touchPointer(target, "pointerdown", { pointerType, pointerId });
        touchPointer(target, "pointerup", { pointerType, pointerId });
        fireEvent.mouseDown(target, { button: 0, clientX: 150, clientY: 150 });
        fireEvent.mouseUp(target, { button: 0, clientX: 150, clientY: 150 });
        fireEvent.click(target, { detail: 1, clientX: 150, clientY: 150 });
        return down;
      };
      fireEvent.keyDown(header, { key: "ArrowDown" });
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      expect(activate(workoutCard, 1).defaultPrevented).toBe(true);
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(workoutAction).not.toHaveBeenCalled();
      expect(workoutCard).toHaveAttribute("aria-expanded", "false");
      expect(activate(workoutCard, 2).defaultPrevented).toBe(false);
      expect(workoutAction).toHaveBeenCalledOnce();
      expect(workoutCard).toHaveAttribute("aria-expanded", "true");
      fireEvent.keyDown(header, { key: "ArrowDown" });
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      vi.useFakeTimers();
      try {
        touchPointer(totalCard, "pointerdown", { pointerType, pointerId: 3 });
        act(() => vi.advanceTimersByTime(LONG_PRESS_DELAY + 1));
        touchPointer(totalCard, "pointerup", { pointerType, pointerId: 3 });
        fireEvent.mouseDown(totalCard, { button: 0 });
        fireEvent.mouseUp(totalCard, { button: 0 });
        fireEvent.click(totalCard, { detail: 1, clientX: 150, clientY: 150 });
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(totalAction).not.toHaveBeenCalled();
        expect(totalPress).not.toHaveBeenCalled();
        expect(totalCard).toHaveAttribute("aria-expanded", "false");
        expect(totalCard).toHaveAttribute("aria-pressed", "false");
        expect(screen.getByRole("heading", { name: "Range totals" })).toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }
      activate(totalCard, 4);
      expect(totalAction).toHaveBeenCalledOnce();
      expect(totalPress).toHaveBeenCalledOnce();
      if (pointerType === "mouse") {
        expect(totalCard).toHaveAttribute("aria-pressed", "true");
        expect(screen.getByRole("heading", { name: "Range averages" })).toBeInTheDocument();
      } else {
        expect(totalCard).toHaveAttribute("aria-expanded", "true");
        expect(totalCard).toHaveAttribute("aria-pressed", "false");
      }
      expect(workoutCard).toHaveAttribute("aria-expanded", "true");
    },
  );

  test("filters across pages only on Apply, combines columns and clears without changing sort", async () => {
    const requests: URL[] = [];
    let release!: (response: Response) => void;
    let held = false;
    const response = (url: URL) => {
      const filters = JSON.parse(url.searchParams.get("filters") ?? "{}");
      const active = Object.keys(filters).length > 0;
      return {
        ...workoutPage(Number(url.searchParams.get("page") ?? 1), [
          {
            ...workout,
            type: { ...running, displayName: active ? "Filtered running" : "All running" },
          },
        ]),
        filterOptions: {
          totalItems: 26,
          types: [running, { ...running, id: "D".repeat(32), displayName: "Walking" }],
        },
        pagination: {
          page: Number(url.searchParams.get("page") ?? 1),
          pageSize: 25,
          totalItems: active ? 1 : 26,
          totalPages: active ? 1 : 2,
        },
      };
    };
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = new URL(String(input), "https://test");
      if (url.pathname === "/api/summary") return Promise.resolve(json(summary));
      requests.push(url);
      if (held)
        return new Promise<Response>((resolve) => {
          release = resolve;
        });
      return Promise.resolve(json(response(url)));
    });
    renderSummary();
    const user = userEvent.setup();
    const nav = await screen.findByRole("navigation", { name: "Workout pages" });
    expect(nav.querySelector(".workout-filtered-count")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Distance" }));
    await waitFor(() => expect(requests.at(-1)?.searchParams.get("sort")).toBe("distance:desc"));
    await user.click(within(nav).getByRole("button", { name: "Next" }));
    await waitFor(() => expect(nav).toHaveTextContent("Page 2 of 2"));
    const table = document.querySelector(".workout-log-viewport .data-table")!;
    const row = table.querySelector("tbody tr");
    const count = requests.length;
    fireEvent.keyDown(screen.getByRole("button", { name: "Date" }), { key: "ArrowDown" });
    await user.click(screen.getByRole("checkbox", { name: "Tuesday" }));
    expect(requests).toHaveLength(count);
    held = true;
    await user.click(screen.getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(requests).toHaveLength(count + 1));
    expect(requests.at(-1)?.searchParams.get("page")).toBe("1");
    expect(JSON.parse(requests.at(-1)!.searchParams.get("filters")!).weekdays).toEqual([
      1, 3, 4, 5, 6, 0,
    ]);
    expect(table.querySelector("tbody tr")).toBe(row);
    expect(row).toHaveTextContent("All running");
    expect(nav.querySelector(".workout-filtered-count")).toBeNull();
    expect(table.querySelector("tbody")).toHaveAttribute("inert");
    expect(table.closest(".table-viewport")).toHaveStyle({ "--table-viewport-rows": "25" });
    held = false;
    release(json(response(requests.at(-1)!)));
    await waitFor(() => expect(row).toHaveTextContent("Filtered running"));
    expect(nav.querySelector(".workout-filtered-count")).toHaveTextContent("1 filtered workout");
    expect(nav.querySelector(".workout-filtered-count strong")).toHaveTextContent("1");
    expect(table.querySelector("tbody tr")).toBe(row);
    fireEvent.keyDown(screen.getByRole("button", { name: "Type" }), { key: " " });
    await user.click(screen.getByRole("checkbox", { name: "Walking" }));
    await user.click(screen.getByRole("button", { name: "Apply" }));
    await waitFor(() =>
      expect(JSON.parse(requests.at(-1)!.searchParams.get("filters")!).typeIds).toEqual([
        running.id,
      ]),
    );
    expect(JSON.parse(requests.at(-1)!.searchParams.get("filters")!).weekdays).not.toContain(2);
    expect(document.querySelectorAll("th .workout-filter-indicator")).toHaveLength(2);
    expect(document.querySelector(".aggregate-grid")).toHaveTextContent("2");
    await user.click(screen.getByRole("button", { name: "Clear all filters" }));
    await waitFor(() => expect(requests.at(-1)?.searchParams.has("filters")).toBe(false));
    expect(requests.at(-1)?.searchParams.get("sort")).toBe("distance:desc");
    expect(screen.getByRole("button", { name: "Clear all filters" })).toBeDisabled();
    expect(nav.querySelector(".workout-filtered-count")).toBeNull();
  });

  test("retains headers and the unfiltered table capacity after a no-match filter", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = new URL(String(input), "https://test");
      if (url.pathname === "/api/summary") return Promise.resolve(json(summary));
      const active = url.searchParams.has("filters");
      return Promise.resolve(
        json({
          ...workoutPage(1, active ? [] : [workout]),
          filterOptions: { totalItems: 26, types: [running] },
          pagination: {
            page: 1,
            pageSize: 25,
            totalItems: active ? 0 : 26,
            totalPages: active ? 0 : 2,
          },
        }),
      );
    });
    renderSummary();
    await screen.findByRole("navigation", { name: "Workout pages" });
    const table = document.querySelector(".workout-log-viewport .data-table")!;
    fireEvent.keyDown(screen.getByRole("button", { name: "Date" }), { key: "ArrowDown" });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "None" }));
    await user.click(screen.getByRole("button", { name: "Apply" }));
    expect(await screen.findByText("No workouts match these filters.")).toBeInTheDocument();
    expect(document.querySelector(".workout-log-viewport .data-table")).toBe(table);
    expect(table.querySelectorAll("tbody tr")).toHaveLength(0);
    expect(table.querySelectorAll("thead tr")).toHaveLength(1);
    expect(table.closest(".table-viewport")).toHaveStyle({ "--table-viewport-rows": "25" });
    expect(screen.getByRole("navigation", { name: "Workout pages" })).toHaveTextContent(
      "0 filtered workouts",
    );
    await user.click(screen.getByRole("button", { name: "Clear all filters" }));
    await waitFor(() => expect(table.querySelectorAll("tbody tr")).toHaveLength(1));
  });

  test("preserves compatible rows read-only after a filter request fails and recovers on Retry", async () => {
    let fail = true;
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = new URL(String(input), "https://test");
      if (url.pathname === "/api/summary") return Promise.resolve(json(summary));
      if (url.searchParams.has("filters") && fail)
        return Promise.resolve(json({ title: "Unavailable", status: 503 }, 503));
      return Promise.resolve(json(workoutPage()));
    });
    renderSummary();
    await screen.findByRole("navigation", { name: "Workout pages" });
    const row = document.querySelector(".workout-log-viewport tbody tr");
    fireEvent.keyDown(screen.getByRole("button", { name: "Date" }), { key: "ArrowDown" });
    const user = userEvent.setup();
    await user.click(screen.getByRole("checkbox", { name: "Monday" }));
    await user.click(screen.getByRole("button", { name: "Apply" }));
    await screen.findByText("Workouts are unavailable.");
    expect(document.querySelector(".workout-log-viewport tbody tr")).toBe(row);
    expect(row?.parentElement).toHaveAttribute("inert");
    fail = false;
    await user.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(row?.parentElement).not.toHaveAttribute("inert"));
  });

  test("reuses page cells while closing actions for a replaced workout identity", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      Promise.resolve(json(String(input).startsWith("/api/summary?") ? summary : workoutPage())),
    );
    const showOnMap = vi.fn();
    const { client } = renderSummary({}, vi.fn(), showOnMap);
    const trigger = (
      await screen.findAllByRole("button", { name: "Actions for Running on 2026-08-05" })
    )[0];
    const row = trigger.closest("tr");
    const user = userEvent.setup();
    await user.click(trigger);
    expect(screen.getByRole("menuitem", { name: "View on map" })).toBeVisible();
    const replacement: Workout = {
      ...workout,
      id: "C".repeat(32),
      type: { ...running, key: "walking", displayName: "Walking" },
    };
    act(() =>
      client.setQueriesData<WorkoutList>({ queryKey: ["workouts"] }, (current) =>
        current ? { ...current, items: [replacement] } : current,
      ),
    );
    await waitFor(() =>
      expect(screen.queryByRole("menuitem", { name: "View on map" })).not.toBeInTheDocument(),
    );
    const nextTrigger = screen.getAllByRole("button", {
      name: "Actions for Walking on 2026-08-05",
    })[0];
    expect(nextTrigger.closest("tr")).toBe(row);
    expect(trigger).not.toBeInTheDocument();
    await user.click(nextTrigger);
    await user.click(screen.getByRole("menuitem", { name: "View on map" }));
    expect(showOnMap).toHaveBeenCalledExactlyOnceWith(replacement.id);
  });

  test.each(["table", "card"] as const)(
    "%s workout action menus consume dismissal over the real workout card before its next expansion",
    async (surface) => {
      vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
        Promise.resolve(json(String(input).startsWith("/api/summary?") ? summary : workoutPage())),
      );
      const onMap = vi.fn();
      renderSummary({}, vi.fn(), onMap);
      const triggers = await screen.findAllByRole("button", {
        name: "Actions for Running on 2026-08-05",
      });
      const trigger = triggers.find(
        (node) => Boolean(node.closest(".mobile-workout")) === (surface === "card"),
      )!;
      const card = document.querySelector<HTMLButtonElement>(".mobile-workout-summary > button")!;
      const user = userEvent.setup();
      await user.click(trigger);
      expect(screen.getByRole("menu")).toHaveAttribute("data-menu-surface", surface);
      expect(touchPointer(card, "pointerdown").defaultPrevented).toBe(true);
      touchPointer(card, "pointerup");
      fireEvent.click(trigger, { detail: 1 });
      expect(card).toHaveAttribute("aria-expanded", "false");
      expect(screen.queryByRole("menu")).toBeNull();
      expect(onMap).not.toHaveBeenCalled();
      touchPointer(card, "pointerdown", { pointerId: 2 });
      touchPointer(card, "pointerup", { pointerId: 2 });
      fireEvent.click(card, { detail: 1 });
      expect(card).toHaveAttribute("aria-expanded", "true");
      await user.click(trigger);
      await user.click(screen.getByRole("menuitem", { name: "View on map" }));
      expect(onMap).toHaveBeenCalledExactlyOnceWith(workout.id);
    },
  );

  test("jumps directly to a distant workout page while retaining loaded rows and blocking extra jumps", async () => {
    const requests: number[] = [];
    let resolveJump!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => {
      resolveJump = resolve;
    });
    const response = (page: number) => ({
      ...workoutPage(page, [
        { ...workout, type: { ...running, displayName: `Workout page ${page}` } },
      ]),
      pagination: { page, pageSize: 25, totalItems: 1450, totalPages: 58 },
    });
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = new URL(String(input), "https://test");
      if (url.pathname === "/api/summary") return Promise.resolve(json(summary));
      const page = Number(url.searchParams.get("page") ?? 1);
      requests.push(page);
      return page === 6 ? pending : Promise.resolve(json(response(page)));
    });
    renderSummary();
    const nav = await screen.findByRole("navigation", { name: "Workout pages" });
    await screen.findAllByText("Workout page 1");
    const user = userEvent.setup();
    await user.click(within(nav).getByRole("button", { name: "Forward 5 pages" }));
    await waitFor(() => expect(requests).toEqual([1, 6]));
    expect(screen.getAllByText("Workout page 1").length).toBeGreaterThan(0);
    expect(nav).toHaveTextContent("Page 1 of 58");
    expect(within(nav).getByRole("button", { name: "Previous" })).toBeDisabled();
    expect(within(nav).getByRole("button", { name: "Next" })).toBeEnabled();
    await user.click(within(nav).getByRole("button", { name: "Last page" }));
    expect(requests).toEqual([1, 6]);
    resolveJump(json(response(6)));
    await waitFor(() => expect(nav).toHaveTextContent("Page 6 of 58"));
    await user.click(within(nav).getByRole("button", { name: "Last page" }));
    await waitFor(() => expect(nav).toHaveTextContent("Page 58 of 58"));
    expect(requests).toEqual([1, 6, 58]);
    await user.click(within(nav).getByRole("button", { name: "First page" }));
    await waitFor(() => expect(nav).toHaveTextContent("Page 1 of 58"));
    expect(screen.queryByText("Workout page 58")).not.toBeInTheDocument();
  });

  test("shows recent custom ranges directly after Custom, keeps its checkmark, and skips reapplying the current range", async () => {
    const a = "2022-01-01/2026-11-01";
    const b = "2024-02-29/2024-03-03";
    const patches: unknown[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      if (String(input) === "/api/me/preferences" && init?.method === "PATCH") {
        patches.push(JSON.parse(String(init.body)));
        return Promise.resolve(
          json({ ...preferences, dateRange: b, recentCustomDateRanges: [b, a] }),
        );
      }
      return Promise.resolve(
        json(String(input).startsWith("/api/summary?") ? summary : workoutPage()),
      );
    });
    renderSummary({
      dateRange: a,
      customDateRangeLimit: 2,
      recentCustomDateRanges: [a, b, "2026-01-01/2026-01-31"],
    });
    const user = userEvent.setup();
    const trigger = screen.getByRole("button", { name: "Select date range" });
    await user.click(trigger);
    const custom = screen.getByRole("menuitem", { name: /Custom/ });
    expect(custom).toContainElement(screen.getByLabelText("selected"));
    expect(custom.nextElementSibling).toHaveTextContent("Jan 1, 2022 to Nov 1, 2026");
    expect(custom.nextElementSibling?.nextElementSibling).toHaveTextContent(
      "Feb 29, 2024 to Mar 3, 2024",
    );
    expect(
      screen.queryByRole("menuitem", { name: "Jan 1, 2026 to Jan 31, 2026" }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("menuitem", { name: "Jan 1, 2022 to Nov 1, 2026" }));
    expect(patches).toEqual([]);
    await user.click(trigger);
    await user.click(screen.getByRole("menuitem", { name: "Feb 29, 2024 to Mar 3, 2024" }));
    await waitFor(() => expect(patches).toEqual([{ dateRange: b }]));
    expect(trigger).toHaveTextContent("Feb 29, 2024 to Mar 3, 2024");
    await user.click(trigger);
    const updatedCustom = screen.getByRole("menuitem", { name: /Custom/ });
    expect(updatedCustom).toContainElement(screen.getByLabelText("selected"));
    expect(updatedCustom.nextElementSibling).toHaveTextContent("Feb 29, 2024 to Mar 3, 2024");
    expect(screen.getAllByLabelText("selected")).toHaveLength(1);
  });

  test("starts with the date picker, omits the former hero, and uses one summary inset token", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      String(input).startsWith("/api/summary?")
        ? Promise.resolve(json(summary))
        : Promise.resolve(json(workoutPage())),
    );
    const { container } = renderSummary();
    const main = container.querySelector("main.summary-page")!;
    expect(main.querySelector("h1, .eyebrow")).toBeNull();
    expect(screen.queryByText("Movement, in measure.")).not.toBeInTheDocument();
    expect(main.querySelector("header.summary-heading")?.querySelector(":scope > *")).toBe(
      screen.getByRole("button", { name: "Select date range" }),
    );
    await screen.findByText("Range totals");
    expect(
      screen.queryByRole("button", { name: "Delete workouts in this range" }),
    ).not.toBeInTheDocument();
    expect(main).toHaveStyle("--summary-inset: var(--space-5)");
    expect(main.querySelector("header.summary-heading")?.nextElementSibling).toHaveClass(
      "aggregate-section",
    );
    expect(main.querySelector(".aggregate-section")?.nextElementSibling).toHaveClass(
      "workouts-section",
    );
  });

  test.each([
    { units: "imperial" as const, distance: "0 mi" },
    { units: "metric" as const, distance: "0 km" },
  ])("keeps empty-range totals and averages at zero in $units units", async (example) => {
    const empty = {
      range,
      totals: {
        count: 0,
        duration: "0",
        distance: { value: "0", unit: "km" },
        distanceCount: 0,
        energy: { value: "0", unit: "kcal" },
        energyCount: 0,
        routeCount: 0,
        routedDistance: null,
      },
      byType: [],
    };
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      Promise.resolve(
        json(
          String(input).startsWith("/api/summary?")
            ? empty
            : {
                range,
                items: [],
                pagination: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 },
              },
        ),
      ),
    );
    renderSummary({ units: example.units });
    const distance = await screen.findByRole("button", { name: /Distance.*By workout type/ });
    const energy = screen.getByRole("button", { name: /Energy.*By workout type/ });
    const expectZeros = () => {
      expect(distance.querySelector("strong")).toHaveTextContent(example.distance);
      expect(energy.querySelector("strong")).toHaveTextContent("0 kcal");
      expect(distance).not.toHaveTextContent("Unavailable");
      expect(energy).not.toHaveTextContent("Unavailable");
    };
    expectZeros();
    await userEvent.click(distance);
    expect(screen.getByRole("heading", { name: "Range averages" })).toBeInTheDocument();
    expectZeros();
    await userEvent.click(energy);
    expect(screen.getByRole("heading", { name: "Range totals" })).toBeInTheDocument();
    expectZeros();
  });

  test("keeps missing measurements unavailable in nonempty-range averages", async () => {
    const missing = {
      ...summary,
      totals: { ...totals, distance: null, distanceCount: 0, energy: null, energyCount: 0 },
      byType: [],
    };
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      Promise.resolve(json(String(input).startsWith("/api/summary?") ? missing : workoutPage())),
    );
    renderSummary();
    const distance = await screen.findByRole("button", { name: /Distance.*By workout type/ });
    await userEvent.click(distance);
    expect(screen.getByRole("heading", { name: "Range averages" })).toBeInTheDocument();
    expect(distance).toHaveTextContent("Unavailable");
    expect(screen.getByRole("button", { name: /Energy.*By workout type/ })).toHaveTextContent(
      "Unavailable",
    );
  });

  test.each([
    { count: 14, routes: 5, measured: 9, expected: ["14", "5"] },
    { count: 6, routes: 0, measured: 3, expected: ["6", "0"] },
    { count: 0, routes: 0, measured: 0, expected: ["0", "0"] },
    { count: 1275, routes: 1100, measured: 1002, expected: ["1,275", "1,100"] },
  ])("shows $routes routed workouts beside the $count workout total", async (example) => {
    const counts = {
      ...summary,
      totals: {
        ...totals,
        count: example.count,
        routeCount: example.routes,
        distanceCount: example.measured,
      },
      byType: [],
    };
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      Promise.resolve(json(String(input).startsWith("/api/summary?") ? counts : workoutPage())),
    );
    renderSummary();
    const card = await screen.findByRole("button", { name: /Workouts.*By workout type/ });
    const values = () => Array.from(card.querySelectorAll("strong"), (value) => value.textContent);
    expect(values()).toEqual(example.expected);
    expect(card.closest("article")).toHaveClass("aggregate-card-with-routes");
    const routedValue = card.querySelector(".aggregate-routed-count")!;
    const routedLabel = card.querySelector("small.aggregate-routed-label")!;
    expect(routedLabel).toHaveTextContent("With routes");
    expect(routedValue).toHaveAttribute("aria-describedby", routedLabel.id);
    expect(Array.from(card.querySelectorAll("small"), (label) => label.textContent)).toEqual([
      "By workout type",
      "With routes",
    ]);
    expect(screen.getAllByText("With routes")).toHaveLength(1);
    await userEvent.click(card);
    expect(screen.getByText("Range averages")).toBeInTheDocument();
    expect(values()).toEqual(example.expected);
  });

  test("formats resolved dates without commas and shows the current PDT range-zone badge", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-15T12:00:00Z"));
    const pacificSummary = {
      ...summary,
      range: { startDate: "2026-01-01", endDate: "2026-12-31", timezone: "America/Los_Angeles" },
    };
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      String(input).startsWith("/api/summary?")
        ? Promise.resolve(json(pacificSummary))
        : Promise.resolve(json(workoutPage())),
    );
    renderSummary();
    await vi.runAllTimersAsync();
    expect(screen.getByText("Jan 1, 2026 to Dec 31, 2026")).toBeInTheDocument();
    const metadata = screen.getByText("Jan 1, 2026 to Dec 31, 2026").closest(".range-metadata")!;
    const badge = within(metadata as HTMLElement).getByLabelText("America/Los_Angeles (UTC-7:00)");
    expect(badge).toHaveTextContent("PDT");
    expect(document.getElementById(badge.getAttribute("aria-describedby")!)).toHaveTextContent(
      "America/Los_Angeles (UTC-7:00)",
    );
    vi.useRealTimers();
  });

  test("omits redundant unfiltered workout counts from the pager", async () => {
    let singular = false;
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      if (String(input).startsWith("/api/summary?")) return Promise.resolve(json(summary));
      return Promise.resolve(
        json(
          singular
            ? {
                ...workoutPage(),
                pagination: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
              }
            : workoutPage(),
        ),
      );
    });
    const view = renderSummary();
    const nav = await screen.findByRole("navigation", { name: "Workout pages" });
    expect(nav.querySelector(".workout-filtered-count")).toBeNull();
    expect(nav).not.toHaveTextContent("sessions");
    expect(screen.getByRole("button", { name: "Clear all filters" })).toBeDisabled();
    expect(document.querySelector(".workout-log-actions")).not.toHaveTextContent("sessions");
    singular = true;
    view.rerenderPreferences({ dateRange: "this-month" });
    await screen.findByText("Page 1 of 1");
    const updatedNav = screen.getByRole("navigation", { name: "Workout pages" });
    expect(updatedNav.querySelector(".workout-filtered-count")).toBeNull();
    expect(updatedNav).not.toHaveTextContent("session");
  });

  test("rounds duration displays to the nearest whole minute", () => {
    expect(formatDuration("29.9")).toBe("0m");
    expect(formatDuration("30")).toBe("1m");
    expect(formatDuration("65.25")).toBe("1m");
    expect(formatDuration("3599.9")).toBe("1h 00m");
    expect(formatDuration("3900.5")).toBe("1h 05m");
  });

  test("rolls aggregate duration into unbounded days", () => {
    expect(formatAggregateDuration("86399")).toBe("1d 0h 00m");
    expect(formatAggregateDuration("405780")).toBe("4d 16h 43m");
    expect(formatAggregateDuration(String(123 * 86400 + 7 * 3600 + 5 * 60))).toBe("123d 7h 05m");
  });

  test("rounds aggregate distance at 100 displayed units without changing workout rows", async () => {
    const longTotals = { ...totals, distance: { value: "442.232", unit: "km" } };
    const longSummary = {
      ...summary,
      totals: longTotals,
      byType: [{ type: running, totals: longTotals }],
    };
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      String(input).startsWith("/api/summary?")
        ? Promise.resolve(json(longSummary))
        : Promise.resolve(json(workoutPage())),
    );
    renderSummary();
    const distanceCard = await screen.findByRole("button", { name: /Distance.*By workout type/ });
    expect(distanceCard).toHaveTextContent("275 mi");
    await userEvent.hover(distanceCard);
    expect(document.getElementById(distanceCard.getAttribute("aria-controls")!)).toHaveTextContent(
      "275 mi",
    );
    expect(await within(screen.getByRole("table")).findByText("6.52 mi")).toBeInTheDocument();
  });

  test("queries both resources with the stored shortcut, timezone, paging, sort, and AbortSignals", async () => {
    const requests: Array<{ path: string; signal?: AbortSignal | null }> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const path = String(input);
      requests.push({ path, signal: init?.signal });
      if (path.startsWith("/api/summary?")) return Promise.resolve(json(summary));
      if (path.startsWith("/api/workouts?")) return Promise.resolve(json(workoutPage()));
      throw new Error(`Unhandled ${path}`);
    });
    renderSummary({ dateRange: "this-month" });
    expect(await screen.findByText("Range totals")).toBeInTheDocument();
    await screen.findAllByText("Running");
    const summaryRequest = requests.find(({ path }) => path.startsWith("/api/summary?"))!;
    const workoutRequest = requests.find(({ path }) => path.startsWith("/api/workouts?"))!;
    const summaryParams = new URL(summaryRequest.path, "https://test").searchParams;
    const workoutParams = new URL(workoutRequest.path, "https://test").searchParams;
    expect(Object.fromEntries(summaryParams)).toEqual({
      dateRangeEnum: "this-month",
      tz: "America/Denver",
    });
    expect(Object.fromEntries(workoutParams)).toEqual({
      dateRangeEnum: "this-month",
      tz: "America/Denver",
      page: "1",
      pageSize: "25",
      sort: "date:desc",
    });
    expect(summaryRequest.signal).toBeInstanceOf(AbortSignal);
    expect(workoutRequest.signal).toBeInstanceOf(AbortSignal);
  });

  test("renders weekday, exact local date, IANA abbreviation, tooltip, and 12/24-hour time", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      String(input).startsWith("/api/summary?")
        ? Promise.resolve(json(summary))
        : Promise.resolve(json(workoutPage())),
    );
    const view = renderSummary();
    let table = await screen.findByRole("table");
    let date = within(within(table).getAllByRole("row")[1])
      .getByText("Wed", { selector: ".weekday-badge .date-badge-text" })
      .closest<HTMLElement>(".workout-date")!;
    expect(date).toHaveTextContent("WedAug 5, 2026, 7:30 AMMDT");
    const badge = within(date).getByLabelText("UTC-6:00 recorded");
    expect(badge).toHaveTextContent("MDT");
    expect(badge).not.toHaveAttribute("title");
    expect(badge).toHaveAttribute("tabindex", "0");
    expect(document.getElementById(badge.getAttribute("aria-describedby")!)).toHaveAttribute(
      "role",
      "tooltip",
    );
    expect(date.querySelector(".tooltip-trigger")?.textContent).toBe("MDT");

    view.rerenderPreferences({ clockFormat: "24h" });
    table = await screen.findByRole("table");
    date = within(within(table).getAllByRole("row")[1])
      .getByText("Wed", { selector: ".weekday-badge .date-badge-text" })
      .closest<HTMLElement>(".workout-date")!;
    expect(date).toHaveTextContent("Aug 5, 2026, 07:30");
    expect(date).not.toHaveTextContent("AM");
  });

  test("never infers a preference zone but trusts resolved IANA zones over conflicting export offsets", async () => {
    const offsetOnly = { ...workout, id: "11111111111111111111111111111111", timezone: null };
    const invalidZone = {
      ...workout,
      id: "22222222222222222222222222222222",
      timezone: "Also/Invalid",
      originalStartOffsetMinutes: -420,
    };
    const mismatchedZone = {
      ...workout,
      id: "66666666666666666666666666666666",
      timezone: "America/Los_Angeles",
      originalStartOffsetMinutes: -360,
    };
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      String(input).startsWith("/api/summary?")
        ? Promise.resolve(json(summary))
        : Promise.resolve(json(workoutPage(1, [offsetOnly, invalidZone, mismatchedZone]))),
    );
    renderSummary();
    const rows = within(await screen.findByRole("table"))
      .getAllByRole("row")
      .slice(1);

    const offsetOnlyBadge = rows[0].querySelector<HTMLElement>(".timezone-badge .tooltip-trigger")!;
    expect(offsetOnlyBadge).toHaveTextContent("UTC-6");
    expect(offsetOnlyBadge).not.toHaveAttribute("title");
    expect(
      document.getElementById(offsetOnlyBadge.getAttribute("aria-describedby")!),
    ).toHaveTextContent("UTC-6:00 recorded | time zone unavailable");
    expect(rows[0]).not.toHaveTextContent("MDT");

    const offsetBadge = rows[1].querySelector<HTMLElement>(".timezone-badge .tooltip-trigger")!;
    expect(offsetBadge).toHaveTextContent("UTC-7");
    expect(offsetBadge).not.toHaveAttribute("title");
    expect(
      document.getElementById(offsetBadge.getAttribute("aria-describedby")!),
    ).toHaveTextContent("UTC-7:00 recorded | time zone unavailable");
    expect(rows[1]).not.toHaveTextContent("America/Denver");
    expect(rows[1].querySelector(".tooltip-trigger")?.textContent).toBe("UTC-7");

    const mismatchBadge = rows[2].querySelector<HTMLElement>(".timezone-badge .tooltip-trigger")!;
    expect(mismatchBadge).toHaveTextContent("PDT");
    expect(mismatchBadge).not.toHaveAttribute("title");
    expect(rows[2]).toHaveTextContent("6:30 AM");
    expect(
      document.getElementById(mismatchBadge.getAttribute("aria-describedby")!),
    ).toHaveTextContent("America/Los_Angeles | UTC-7:00 at workout | UTC-6:00 recorded");
  });

  test("GPS-resolved New York dates and duration times stay local despite Pacific export offsets", async () => {
    const walk = {
      ...workout,
      id: "7".repeat(32),
      startedAt: "2024-05-12T14:40:09Z",
      endedAt: "2024-05-12T15:40:09Z",
      timezone: "America/New_York",
      originalStartOffsetMinutes: -420,
      originalEndOffsetMinutes: -420,
      localStartDate: "2024-05-12",
    };
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      String(input).startsWith("/api/summary?")
        ? Promise.resolve(json(summary))
        : Promise.resolve(json(workoutPage(1, [walk]))),
    );
    renderSummary();
    const row = within(await screen.findByRole("table")).getAllByRole("row")[1];
    expect(row).toHaveTextContent("May 12, 2024, 10:40 AMEDT");
    expect(row).not.toHaveTextContent("PDT");
    const tooltip = row.querySelector(".timezone-badge .tooltip-trigger")!;
    expect(document.getElementById(tooltip.getAttribute("aria-describedby")!)).toHaveTextContent(
      "America/New_York | UTC-4:00 at workout | UTC-7:00 recorded",
    );
    expect(within(row).getByLabelText(/Duration/)).toHaveAccessibleName(/10:40a - 11:40a/);
  });

  test("derives DST and half-hour zone badges at each workout instant", async () => {
    const winter = {
      ...workout,
      id: "33333333333333333333333333333333",
      startedAt: "2026-01-15T20:00:00Z",
      timezone: "America/Los_Angeles",
      originalStartOffsetMinutes: -480,
    };
    const summer = {
      ...workout,
      id: "44444444444444444444444444444444",
      timezone: "America/Los_Angeles",
      originalStartOffsetMinutes: -420,
    };
    const halfHour = {
      ...workout,
      id: "55555555555555555555555555555555",
      timezone: "Asia/Kolkata",
      originalStartOffsetMinutes: 330,
    };
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      String(input).startsWith("/api/summary?")
        ? Promise.resolve(json(summary))
        : Promise.resolve(json(workoutPage(1, [winter, summer, halfHour]))),
    );
    renderSummary();
    const badges = Array.from(
      (await screen.findByRole("table")).querySelectorAll<HTMLElement>(
        "tbody .timezone-badge .tooltip-trigger",
      ),
    );
    expect(badges.map((badge) => badge.textContent)).toEqual(["PST", "PDT", "GMT+5:30"]);
    expect(
      badges.map(
        (badge) => document.getElementById(badge.getAttribute("aria-describedby")!)?.textContent,
      ),
    ).toEqual(["UTC-8:00 recorded", "UTC-7:00 recorded", "UTC+5:30 recorded"]);
  });

  test("keeps the main duration plain while retaining exact tooltips in breakdowns and workout rows", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      String(input).startsWith("/api/summary?")
        ? Promise.resolve(json(summary))
        : Promise.resolve(json(workoutPage())),
    );
    renderSummary();
    const total = await screen.findByRole("button", { name: /Duration.*By workout type/ });
    expect(total).toHaveTextContent("1h 05m");
    expect(total).not.toHaveAttribute("title");
    expect(total).not.toHaveAttribute("aria-describedby");
    expect(total.querySelector(".duration-value, .tooltip-trigger")).toBeNull();
    fireEvent.pointerEnter(total, { pointerType: "mouse" });
    const breakdown = document.getElementById(total.getAttribute("aria-controls")!)!;
    const byTypeDuration = breakdown.querySelector<HTMLElement>(".duration-value")!;
    const byTypeTrigger = byTypeDuration.querySelector<HTMLElement>(".tooltip-trigger")!;
    expect(byTypeTrigger).not.toHaveAttribute("title");
    expect(byTypeTrigger).not.toHaveAttribute("tabindex");
    expect(byTypeTrigger).toHaveAccessibleName(
      "Duration 1h 05m; rounded to nearest second 1h 05m 01s",
    );
    expect(
      document.getElementById(byTypeTrigger.getAttribute("aria-describedby")!),
    ).toHaveAttribute("role", "tooltip");

    const rowDuration = (await screen.findByRole("table")).querySelector<HTMLElement>(
      "tbody .duration-value",
    )!;
    expect(rowDuration).toHaveTextContent("1h 05m");
    const rowDurationTrigger = rowDuration.querySelector<HTMLElement>(".tooltip-trigger")!;
    expect(rowDurationTrigger).not.toHaveAttribute("title");
    expect(
      document.getElementById(rowDurationTrigger.getAttribute("aria-describedby")!),
    ).toHaveTextContent("7:30a - 8:35a | 1:05:00 timespan | 1:05:00 active");
    const mobileRow = document.querySelector<HTMLButtonElement>(
      ".mobile-workout-summary > button:first-child",
    )!;
    expect(mobileRow).toHaveAttribute("title", "7:30a - 8:35a | 1:05:00 timespan | 1:05:00 active");
    expect(mobileRow.querySelector(".duration-value")).toHaveTextContent("1h 05m");
    expect(mobileRow.querySelector("[tabindex]")).toBeNull();
    fireEvent.click(mobileRow);
    const details = document.getElementById(mobileRow.getAttribute("aria-controls")!)!;
    const detailDuration = within(details).getByText("Duration").closest("div")!;
    expect(detailDuration).toHaveTextContent("Duration1h 05m");
    const detailTrigger = detailDuration.querySelector<HTMLElement>(
      ".duration-value .tooltip-trigger",
    )!;
    expect(detailTrigger).toHaveAttribute("tabindex", "0");
    expect(
      document.getElementById(detailTrigger.getAttribute("aria-describedby")!),
    ).toHaveTextContent("7:30a - 8:35a | 1:05:00 timespan | 1:05:00 active");
  });

  test("caps row and mobile active duration before the nearest-minute rounding boundary", async () => {
    const overreported = {
      ...workout,
      duration: "5010",
      startedAt: "2026-11-24T05:37:00.000Z",
      endedAt: "2026-11-24T07:00:29.400Z",
      timezone: "America/Los_Angeles",
      localStartDate: "2026-11-23",
    };
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      Promise.resolve(
        json(String(input).startsWith("/api/summary?") ? summary : workoutPage(1, [overreported])),
      ),
    );
    renderSummary();
    const table = await screen.findByRole("table");
    const value = table.querySelector<HTMLElement>("tbody .duration-value .tooltip-trigger")!;
    expect(value).toHaveTextContent("1h 23m");
    const detail = "9:37p - 11:00p | 1:23:29 timespan | 1:23:29 active";
    expect(document.getElementById(value.getAttribute("aria-describedby")!)).toHaveTextContent(
      detail,
    );
    const mobile = document.querySelector<HTMLButtonElement>(
      ".mobile-workout-summary > button:first-child",
    )!;
    expect(mobile.querySelector(".duration-value")).toHaveTextContent("1h 23m");
    expect(mobile).toHaveAttribute("title", detail);
    fireEvent.click(mobile);
    const expanded = document.getElementById(mobile.getAttribute("aria-controls")!)!;
    expect(expanded.querySelector(".duration-value")).toHaveTextContent("1h 23m");
    expect(overreported.duration).toBe("5010");
  });

  test("persists shortcut and validated custom selections with CSRF while retaining a failed selection", async () => {
    const patches: Array<{ body: unknown; csrf: string | null }> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const path = String(input);
      if (path.startsWith("/api/summary?")) return Promise.resolve(json(summary));
      if (path.startsWith("/api/workouts?")) return Promise.resolve(json(workoutPage()));
      if (path === "/api/me/preferences" && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body));
        patches.push({ body, csrf: new Headers(init.headers).get("X-CSRF-Token") });
        return Promise.resolve(
          body.dateRange === "last-7-days"
            ? json({ title: "Unavailable" }, 503)
            : json({ ...preferences, dateRange: body.dateRange }),
        );
      }
      throw new Error(`Unhandled ${path}`);
    });
    const { onDateRangeSaved } = renderSummary();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Select date range" }));
    expect(screen.queryByText("Quick ranges")).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("menuitem", { name: /Last 30 days/ })).getByLabelText("selected"),
    ).toHaveTextContent("✓");
    await user.click(screen.getByRole("menuitem", { name: "Last 7 days" }));
    expect(await screen.findByRole("status")).toHaveTextContent("continue using your selection");
    expect(screen.getByRole("button", { name: "Select date range" })).toHaveTextContent(
      "Last 7 days",
    );
    const warning = screen.getByRole("status");
    const dismiss = within(warning).getByRole("button", { name: "Dismiss date range warning" });
    expect(dismiss).toHaveTextContent("×");
    expect(dismiss).toHaveClass("notice-dismiss");
    const requestCount = vi.mocked(fetch).mock.calls.length;
    dismiss.focus();
    await user.keyboard("{Enter}");
    expect(warning).not.toBeInTheDocument();
    expect(vi.mocked(fetch).mock.calls).toHaveLength(requestCount);
    expect(onDateRangeSaved).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Select date range" })).toHaveTextContent(
      "Last 7 days",
    );

    await user.click(screen.getByRole("button", { name: "Select date range" }));
    await user.click(screen.getByRole("menuitem", { name: "Last 7 days selected" }));
    expect(await screen.findByRole("status")).toHaveTextContent("continue using your selection");

    await user.click(screen.getByRole("button", { name: "Select date range" }));
    await user.click(screen.getByRole("menuitem", { name: /^Custom/ }));
    const startDate = await screen.findByLabelText("Start date");
    const endDate = screen.getByLabelText("End date");
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveClass("range-dialog-action");
    expect(screen.getByRole("button", { name: "Apply" })).toHaveClass("range-dialog-action");
    await user.type(startDate, "2026-08-05");
    await user.tab();
    expect(
      endDate.closest(".date-input-control")!.querySelector("[data-date-canonical]"),
    ).toHaveValue("2026-08-05");
    await user.clear(endDate);
    await user.type(endDate, "2026-08-01");
    await user.click(screen.getByRole("button", { name: "Apply" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("on or before");
    expect(within(alert).queryByRole("button", { name: /Dismiss/ })).not.toBeInTheDocument();
    await waitFor(() => expect(alert).toHaveFocus());
    expect(screen.getByLabelText("Start date")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("End date")).toHaveAccessibleDescription(
      "Start date must be on or before end date.",
    );
    await user.clear(screen.getByLabelText("End date"));
    await user.type(screen.getByLabelText("End date"), "2026-08-06");
    await user.click(screen.getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(patches).toHaveLength(3));
    await waitFor(() => expect(onDateRangeSaved).toHaveBeenCalledWith("2026-08-05/2026-08-06"));
    expect(screen.getByRole("button", { name: "Select date range" })).toHaveTextContent(
      "Aug 5, 2026 to Aug 6, 2026",
    );
    expect(patches).toEqual([
      { body: { dateRange: "last-7-days" }, csrf: "csrf-summary" },
      { body: { dateRange: "last-7-days" }, csrf: "csrf-summary" },
      { body: { dateRange: "2026-08-05/2026-08-06" }, csrf: "csrf-summary" },
    ]);
    await waitFor(() => {
      const customRead = vi
        .mocked(fetch)
        .mock.calls.map(([input]) => String(input))
        .find((path) => path.includes("startDate=2026-08-05"));
      expect(customRead).toContain("endDate=2026-08-06");
      expect(customRead).not.toContain("tz=");
    });
  });

  test.each([
    ["2023-04-01", "2022-03-01", "2023-04-01"],
    ["2022-02-15", "2022-03-01", "2022-03-01"],
    ["2022-03-01", "2022-03-01", "2022-03-01"],
    ["2023-04-01", "", "2023-04-01"],
    ["", "2022-03-01", "2022-03-01"],
    ["", "", ""],
  ])(
    "completes the Summary range only on start blur: %s / %s -> %s",
    async (start, end, expected) => {
      vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
        String(input).startsWith("/api/summary?")
          ? Promise.resolve(json(summary))
          : Promise.resolve(json(workoutPage())),
      );
      renderSummary({ dateRange: "2022-02-01/2022-03-01" });
      const user = userEvent.setup();
      await user.click(await screen.findByRole("button", { name: "Select date range" }));
      await user.click(screen.getByRole("menuitem", { name: /^Custom/ }));
      const startDate = await screen.findByLabelText("Start date");
      const endDate = screen.getByLabelText("End date");
      fireEvent.change(endDate, { target: { value: end } });
      await user.click(startDate);
      fireEvent.change(startDate, { target: { value: start } });
      expect(startDate).toHaveFocus();
      expect(endDate).toHaveValue(end);
      await user.tab();
      expect(endDate).toHaveFocus();
      expect(
        endDate.closest(".date-input-control")!.querySelector("[data-date-canonical]"),
      ).toHaveValue(expected);
    },
  );

  test("keeps exactly one keyboard stop per aggregate card in both directions", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      Promise.resolve(json(String(input).startsWith("/api/summary?") ? summary : workoutPage())),
    );
    renderSummary();
    const cards = await screen.findAllByRole("button", { name: /By workout type/ });
    const user = userEvent.setup();
    cards[0].focus();
    for (const index of [1, 2, 3]) {
      await user.tab();
      expect(cards[index]).toHaveFocus();
      expect(cards[index]).toHaveAttribute("aria-expanded", "true");
      const panel = document.getElementById(cards[index].getAttribute("aria-controls")!)!;
      expect(panel).toHaveAttribute("tabindex", "-1");
      expect(panel).not.toHaveAttribute("inert");
      expect(panel.querySelectorAll('a,button,input,select,textarea,[tabindex="0"]')).toHaveLength(
        0,
      );
    }
    for (const index of [2, 1, 0]) {
      await user.tab({ shift: true });
      expect(cards[index]).toHaveFocus();
      expect(cards[index]).toHaveAttribute("aria-expanded", "true");
    }
    await user.keyboard("{Escape}");
    expect(cards[0]).toHaveFocus();
    expect(document.getElementById(cards[0].getAttribute("aria-controls")!)!).toHaveAttribute(
      "inert",
    );
  });

  test.each(["Workouts", "Duration", "Distance", "Energy"])(
    "holds %s over breakdown rows with Shift, toggles once per click, and closes on release outside the header",
    async (label) => {
      vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
        Promise.resolve(json(String(input).startsWith("/api/summary?") ? summary : workoutPage())),
      );
      renderSummary();
      const user = userEvent.setup();
      const card = await screen.findByRole("button", {
        name: new RegExp(`^${label}.*By workout type`),
      });
      const targets = aggregatePointerTargets(card);
      await user.pointer(targets.header);
      await user.keyboard("{Shift>}");
      const { panel, row } = targets;
      await user.pointer(targets.breakdown);
      expect(card).toHaveAttribute("aria-expanded", "true");
      expect(card.closest("article")).toHaveClass("is-shift-held");
      await user.click(row);
      expect(screen.getByRole("heading", { name: "Range averages" })).toBeInTheDocument();
      expect(card).toHaveAttribute("aria-expanded", "true");
      expect(card).toHaveFocus();
      await user.click(card);
      expect(screen.getByRole("heading", { name: "Range totals" })).toBeInTheDocument();
      await user.pointer(targets.breakdown);
      await user.keyboard("{/Shift}");
      expect(card).toHaveAttribute("aria-expanded", "false");
      expect(panel).toHaveAttribute("inert");
    },
  );

  test("keeps the original hover boundary without Shift and after releasing Shift inside it", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      Promise.resolve(json(String(input).startsWith("/api/summary?") ? summary : workoutPage())),
    );
    renderSummary();
    const user = userEvent.setup();
    const card = await screen.findByRole("button", { name: /^Workouts.*By workout type/ });
    const targets = aggregatePointerTargets(card);
    await user.pointer(targets.header);
    await user.pointer(targets.breakdown);
    expect(card).toHaveAttribute("aria-expanded", "false");
    await user.pointer(targets.header);
    await user.keyboard("{Shift>}");
    await user.pointer(targets.breakdown);
    expect(card).toHaveAttribute("aria-expanded", "true");
    await user.pointer(targets.header);
    await user.keyboard("{/Shift}");
    expect(card).toHaveAttribute("aria-expanded", "true");
    await user.pointer(targets.outside);
    expect(card).toHaveAttribute("aria-expanded", "false");
  });

  test("uses one preview owner across keyboard focus, pointer hover and stale blur events", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      Promise.resolve(json(String(input).startsWith("/api/summary?") ? summary : workoutPage())),
    );
    renderSummary();
    const user = userEvent.setup();
    const cards = await screen.findAllByRole("button", { name: /By workout type/ });
    act(() => cards[0].focus());
    expect(cards[0]).toHaveAttribute("aria-expanded", "true");
    await user.hover(cards[1]);
    expect(document.querySelectorAll(".aggregate-card.is-visible")).toHaveLength(1);
    expect(cards[0]).toHaveFocus();
    expect(cards[0]).toHaveAttribute("aria-expanded", "false");
    await user.tab();
    expect(cards[1]).toHaveFocus();
    expect(cards[1]).toHaveAttribute("aria-expanded", "true");
    await user.hover(cards[2]);
    expect(document.querySelectorAll(".aggregate-card.is-visible")).toHaveLength(1);
    fireEvent.blur(cards[1]);
    expect(cards[2]).toHaveAttribute("aria-expanded", "true");
  });

  test.each([
    "window blur",
    "hidden document",
    "outside focus",
    "outside pointer",
    "Escape",
    "resize",
  ])("closes a Shift-held preview on %s and does not reopen it on window focus", async (reason) => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      Promise.resolve(json(String(input).startsWith("/api/summary?") ? summary : workoutPage())),
    );
    renderSummary();
    const user = userEvent.setup();
    const card = await screen.findByRole("button", { name: /^Duration.*By workout type/ });
    const targets = aggregatePointerTargets(card);
    await user.pointer(targets.header);
    await user.keyboard("{Shift>}");
    await user.pointer(targets.breakdown);
    expect(card).toHaveAttribute("aria-expanded", "true");
    if (reason === "window blur") fireEvent(window, new Event("blur"));
    if (reason === "hidden document") {
      vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
      fireEvent(document, new Event("visibilitychange"));
    }
    if (reason === "outside focus")
      act(() => screen.getByRole("button", { name: "Select date range" }).focus());
    if (reason === "outside pointer") await user.pointer(targets.outside);
    if (reason === "Escape") await user.keyboard("{Escape}");
    if (reason === "resize") fireEvent(window, new Event("resize"));
    expect(card).toHaveAttribute("aria-expanded", "false");
    fireEvent(window, new Event("focus"));
    expect(card).toHaveAttribute("aria-expanded", "false");
    if (reason === "window blur") {
      act(() => card.focus());
      expect(card).toHaveAttribute("aria-expanded", "false");
      await user.keyboard("{/Shift}");
      await user.tab();
      await user.tab({ shift: true });
      expect(card).toHaveFocus();
      expect(card).toHaveAttribute("aria-expanded", "true");
    }
  });

  test.each(["missing leave", "stale restored enter", "missed Shift keyup", "mouse-only move"])(
    "reconciles hover over the Workout log after %s without another card boundary event",
    async (scenario) => {
      vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
        Promise.resolve(json(String(input).startsWith("/api/summary?") ? summary : workoutPage())),
      );
      renderSummary();
      const user = userEvent.setup();
      const card = await screen.findByRole("button", { name: /^Duration.*By workout type/ });
      const targets = aggregatePointerTargets(card);
      await user.pointer(targets.header);
      if (scenario === "stale restored enter") {
        fireEvent(window, new Event("blur"));
        fireEvent(window, new Event("focus"));
        const enter = new MouseEvent("pointerover", { bubbles: true, clientX: 150, clientY: 150 });
        Object.defineProperty(enter, "pointerType", { value: "mouse" });
        fireEvent(card, enter);
      }
      if (scenario === "missed Shift keyup") {
        await user.keyboard("{Shift>}");
        await user.pointer(targets.breakdown);
      }
      expect(card).toHaveAttribute("aria-expanded", "true");
      const cell = (await screen.findByRole("table")).querySelector("tbody td")!;
      const move = scenario === "mouse-only move" ? fireEvent.mouseMove : fireEvent.pointerMove;
      move(cell, { pointerType: "mouse", clientX: 400, clientY: 500, shiftKey: false });
      expect(card).toHaveAttribute("aria-expanded", "false");
      expect(targets.panel).toHaveAttribute("inert");
    },
  );

  test.each(["Alt", "Meta", "Control"])(
    "keeps a hovered preview open for %s alone while still dismissing on actual focus loss",
    async (key) => {
      vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
        Promise.resolve(json(String(input).startsWith("/api/summary?") ? summary : workoutPage())),
      );
      renderSummary();
      const card = await screen.findByRole("button", { name: /^Duration.*By workout type/ });
      await userEvent.hover(card);
      act(() => card.focus());
      const modifiers =
        key === "Alt" ? { altKey: true } : key === "Meta" ? { metaKey: true } : { ctrlKey: true };
      const event = new KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
        ...modifiers,
      });
      fireEvent(card, event);
      expect(event.defaultPrevented).toBe(false);
      expect(card).toHaveAttribute("aria-expanded", "true");
      fireEvent.keyDown(card, { key: "x", ...modifiers });
      expect(card).toHaveAttribute("aria-expanded", "true");
      fireEvent.keyUp(card, { key });
      expect(card).toHaveAttribute("aria-expanded", "true");
      fireEvent(window, new Event("blur"));
      expect(card).toHaveAttribute("aria-expanded", "false");
      fireEvent.keyDown(card, { key: "Tab", ...modifiers });
      fireEvent.focus(card);
      expect(card).toHaveAttribute("aria-expanded", "false");
    },
  );

  test("dismisses an old preview on window focus even when deactivation was not delivered", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      Promise.resolve(json(String(input).startsWith("/api/summary?") ? summary : workoutPage())),
    );
    renderSummary();
    const card = await screen.findByRole("button", { name: /^Duration.*By workout type/ });
    await userEvent.hover(card);
    fireEvent(window, new Event("focus"));
    expect(card).toHaveAttribute("aria-expanded", "false");
  });

  test("keeps keyboard-only previews open while the pointer moves elsewhere without new hover intent", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      Promise.resolve(json(String(input).startsWith("/api/summary?") ? summary : workoutPage())),
    );
    renderSummary();
    const card = await screen.findByRole("button", { name: /^Duration.*By workout type/ });
    aggregatePointerTargets(card);
    act(() => card.focus());
    fireEvent.pointerMove(document.body, { pointerType: "mouse", clientX: 400, clientY: 500 });
    expect(card).toHaveAttribute("aria-expanded", "true");
  });

  test("closes previews when a retained Summary becomes inactive", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      Promise.resolve(json(String(input).startsWith("/api/summary?") ? summary : workoutPage())),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const content = (
      <Summary preferences={preferences} csrfToken="csrf" onDateRangeSaved={vi.fn()} />
    );
    const view = render(
      <QueryClientProvider client={client}>
        <RetainedTab id="/" active>
          {content}
        </RetainedTab>
      </QueryClientProvider>,
    );
    const card = await screen.findByRole("button", { name: /^Duration.*By workout type/ });
    await userEvent.hover(card);
    expect(card).toHaveAttribute("aria-expanded", "true");
    view.rerender(
      <QueryClientProvider client={client}>
        <RetainedTab id="/" active={false}>
          {content}
        </RetainedTab>
      </QueryClientProvider>,
    );
    expect(card).toHaveAttribute("aria-expanded", "false");
  });

  test("scrolls overflowing breakdowns from the focused card without adding a focus stop", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      Promise.resolve(json(String(input).startsWith("/api/summary?") ? summary : workoutPage())),
    );
    renderSummary();
    const card = await screen.findByRole("button", { name: /Duration.*By workout type/ });
    const user = userEvent.setup();
    card.focus();
    await waitFor(() => expect(card).toHaveAttribute("aria-expanded", "true"));
    const panel = document
      .getElementById(card.getAttribute("aria-controls")!)!
      .querySelector<HTMLElement>(".aggregate-breakdown-list")!;
    panel.style.overflowY = "auto";
    let top = 0;
    Object.defineProperties(panel, {
      scrollHeight: { configurable: true, value: 480 },
      clientHeight: { configurable: true, value: 160 },
      scrollTop: {
        configurable: true,
        get: () => top,
        set: (value) => {
          top = Math.max(0, Math.min(320, value));
        },
      },
    });
    vi.spyOn(panel.firstElementChild!, "getBoundingClientRect").mockReturnValue({
      height: 32,
    } as DOMRect);
    for (const [key, target] of [
      ["ArrowDown", 32],
      ["ArrowUp", 0],
      ["PageDown", 160],
      ["End", 320],
      ["PageUp", 160],
      ["Home", 0],
    ] as const) {
      await user.keyboard(`{${key}}`);
      expect(panel.scrollTop).toBe(target);
      expect(card).toHaveFocus();
    }
    fireEvent.keyDown(card, { key: "End", ctrlKey: true });
    expect(panel.scrollTop).toBe(0);
    await user.keyboard("{Escape}{ArrowDown}");
    expect(panel.scrollTop).toBe(0);
  });

  test.each(["Workouts", "Duration", "Distance", "Energy"])(
    "taps %s to extend the breakdown without changing totals and toggles it closed on a second tap",
    async (label) => {
      vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
        Promise.resolve(json(String(input).startsWith("/api/summary?") ? summary : workoutPage())),
      );
      renderSummary();
      const card = await screen.findByRole("button", {
        name: new RegExp(`^${label}.*By workout type`),
      });
      const panel = document.getElementById(card.getAttribute("aria-controls")!)!;
      for (const expanded of [true, false]) {
        touchPointer(card, "pointerdown");
        act(() => card.focus());
        touchPointer(card, "pointerup");
        touchPointer(card, "pointerout", { relatedTarget: document.body });
        fireEvent.click(card, { detail: 1 });
        expect(card).toHaveAttribute("aria-expanded", String(expanded));
        expect(card).toHaveAttribute("aria-pressed", "false");
        if (expanded) {
          expect(card.closest("article")).toHaveClass("is-touch-expanded");
          expect(panel).toHaveTextContent("Running");
          fireEvent.blur(card, { relatedTarget: null });
          fireEvent.click(panel.querySelector(".aggregate-breakdown-list > span")!, { detail: 1 });
          expect(card).toHaveAttribute("aria-expanded", "true");
        }
        expect(screen.getByRole("heading", { name: "Range totals" })).toBeInTheDocument();
      }
    },
  );

  test.each(["touch", "pen"])(
    "ignores a Safari-retargeted %s gap click while retaining real card and keyboard activation",
    async (pointerType) => {
      vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
        Promise.resolve(json(String(input).startsWith("/api/summary?") ? summary : workoutPage())),
      );
      const release = installHoverInput();
      try {
        renderSummary();
        const card = await screen.findByRole("button", { name: /^Duration.*By workout type/ });
        const grid = card.closest<HTMLElement>(".aggregate-grid")!;
        touchPointer(grid, "pointerdown", { pointerType, clientX: 418, clientY: 288.5 });
        touchPointer(grid, "pointerup", { pointerType, clientX: 418, clientY: 288.5 });
        // Safari adjusts the compatibility click's target and coordinates into the nearby card.
        fireEvent.click(card, { detail: 1, clientX: 408, clientY: 279 });
        expect(card).toHaveAttribute("aria-pressed", "false");
        expect(card).toHaveAttribute("aria-expanded", "false");
        touchPointer(card, "pointerdown", { pointerType });
        touchPointer(card, "pointerup", { pointerType });
        fireEvent.click(card, { detail: 1 });
        expect(card).toHaveAttribute("aria-expanded", "true");
        expect(card).toHaveAttribute("aria-pressed", "false");
        fireEvent.click(card, { detail: 0 });
        expect(card).toHaveAttribute("aria-pressed", "true");
        touchPointer(card, "pointerdown", { pointerType: "mouse" });
        touchPointer(card, "pointerup", { pointerType: "mouse" });
        fireEvent.click(card, { detail: 1 });
        expect(card).toHaveAttribute("aria-pressed", "false");
      } finally {
        release();
      }
    },
  );

  test.each(["touch", "pen"])(
    "%s deep press toggles all cards once at 500ms and keeps the breakdown extended",
    async (pointerType) => {
      vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
        Promise.resolve(json(String(input).startsWith("/api/summary?") ? summary : workoutPage())),
      );
      renderSummary();
      const cards = await screen.findAllByRole("button", { name: /By workout type/ });
      const card = cards[1];
      vi.useFakeTimers();
      try {
        for (const averages of [true, false]) {
          touchPointer(card, "pointerdown", { pointerType });
          act(() => vi.advanceTimersByTime(LONG_PRESS_DELAY - 1));
          expect(card).toHaveAttribute("aria-pressed", String(!averages));
          act(() => vi.advanceTimersByTime(1));
          for (const item of cards) expect(item).toHaveAttribute("aria-pressed", String(averages));
          expect(card).toHaveAttribute("aria-expanded", "true");
          expect(card.closest("article")).toHaveClass("is-touch-expanded");
          act(() => vi.advanceTimersByTime(1000));
          touchPointer(card, "pointerup", { pointerType });
          fireEvent.click(card, { detail: 1 });
          expect(card).toHaveAttribute("aria-pressed", String(averages));
          expect(card).toHaveAttribute("aria-expanded", "true");
        }
        fireEvent.click(card);
        expect(card).toHaveAttribute("aria-pressed", "true");
      } finally {
        vi.useRealTimers();
      }
    },
  );

  test.each([
    "movement",
    "cancel",
    "leave",
    "scroll",
    "blur",
    "resize",
    "hidden",
    "second pointer",
  ])(
    "cancels an unfinished aggregate deep press on %s without a release-click toggle",
    async (reason) => {
      vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
        Promise.resolve(json(String(input).startsWith("/api/summary?") ? summary : workoutPage())),
      );
      renderSummary();
      const card = await screen.findByRole("button", { name: /^Duration.*By workout type/ });
      vi.useFakeTimers();
      try {
        touchPointer(card, "pointerdown");
        act(() => vi.advanceTimersByTime(250));
        if (reason === "movement") touchPointer(card, "pointermove", { clientY: 170 });
        if (reason === "cancel") touchPointer(card, "pointercancel");
        if (reason === "leave") touchPointer(card, "pointerout", { relatedTarget: document.body });
        if (reason === "scroll") fireEvent.scroll(document.querySelector(".summary-page")!);
        if (reason === "blur") fireEvent(window, new Event("blur"));
        if (reason === "resize") fireEvent(window, new Event("resize"));
        if (reason === "hidden") {
          vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
          fireEvent(document, new Event("visibilitychange"));
        }
        if (reason === "second pointer")
          touchPointer(document.body, "pointerdown", { pointerId: 2, isPrimary: false });
        act(() => vi.advanceTimersByTime(1000));
        touchPointer(card, "pointerup");
        fireEvent.click(card, { detail: 1 });
        expect(card).toHaveAttribute("aria-pressed", "false");
        expect(card).toHaveAttribute("aria-expanded", "false");
      } finally {
        vi.useRealTimers();
      }
    },
  );

  test("touch previews share one owner and dismiss on an outside tap", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      Promise.resolve(json(String(input).startsWith("/api/summary?") ? summary : workoutPage())),
    );
    renderSummary();
    const cards = await screen.findAllByRole("button", { name: /By workout type/ });
    for (const card of cards.slice(0, 2)) {
      touchPointer(card, "pointerdown");
      touchPointer(card, "pointerup");
      fireEvent.click(card, { detail: 1 });
      expect(document.querySelectorAll(".aggregate-card.is-touch-expanded")).toHaveLength(1);
      expect(card).toHaveAttribute("aria-expanded", "true");
    }
    touchPointer(document.body, "pointerdown");
    expect(document.querySelectorAll(".aggregate-card.is-visible")).toHaveLength(0);
  });

  test("renders precise converted aggregate cards and exposes type breakdowns by pointer and keyboard state", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      String(input).startsWith("/api/summary?")
        ? Promise.resolve(json(summary))
        : Promise.resolve(json(workoutPage())),
    );
    renderSummary();
    const cards = await screen.findAllByText("By workout type");
    expect(cards).toHaveLength(4);
    const distanceCard = screen.getByRole("button", { name: /Distance.*By workout type/ });
    expect(distanceCard).toHaveTextContent("6.52 mi");
    const durationCard = screen.getByRole("button", { name: /Duration.*By workout type/ });
    expect(durationCard).toHaveTextContent("1h 05m");
    expect(durationCard).not.toHaveAttribute("title");
    expect(durationCard).not.toHaveAttribute("aria-describedby");
    expect(distanceCard).toHaveAttribute("aria-expanded", "false");
    const user = userEvent.setup();
    await user.hover(distanceCard);
    expect(distanceCard).toHaveAttribute("aria-expanded", "true");
    const breakdown = document.getElementById(distanceCard.getAttribute("aria-controls")!);
    expect(breakdown).toHaveAttribute("aria-hidden", "false");
    expect(breakdown).toHaveTextContent("Running");
    expect(breakdown).toHaveTextContent("6.52 mi");
    await user.unhover(distanceCard);
    expect(distanceCard).toHaveAttribute("aria-expanded", "false");
    distanceCard.focus();
    await waitFor(() => expect(distanceCard).toHaveAttribute("aria-expanded", "true"));
    await user.keyboard("{Escape}");
    expect(distanceCard).toHaveAttribute("aria-expanded", "false");
    expect(breakdown).toHaveAttribute("aria-hidden", "true");
    fireEvent.pointerEnter(distanceCard, { pointerType: "touch" });
    expect(distanceCard).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(distanceCard);
    expect(distanceCard).toHaveAttribute("aria-expanded", "false");
    expect(distanceCard).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Range averages")).toBeInTheDocument();
    expect(screen.queryByText("+")).not.toBeInTheDocument();
  });

  test("shows a delayed cursor-positioned mode hint on every aggregate card and auto-hides it", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      String(input).startsWith("/api/summary?")
        ? Promise.resolve(json(summary))
        : Promise.resolve(json(workoutPage())),
    );
    renderSummary();
    const cards = await screen.findAllByRole("button", { name: /By workout type/ });
    vi.useFakeTimers();
    const pointer = (card: HTMLElement, type: string) => {
      const event = new MouseEvent(type, { bubbles: true, relatedTarget: document.body });
      Object.defineProperty(event, "pointerType", { value: "mouse" });
      fireEvent(card, event);
    };
    try {
      for (const [index, card] of cards.entries()) {
        pointer(card, "pointerover");
        expect(document.querySelector(".aggregate-mode-hint")).toBeNull();
        act(() => vi.advanceTimersByTime(749));
        expect(document.querySelector(".aggregate-mode-hint")).toBeNull();
        act(() => vi.advanceTimersByTime(1));
        fireEvent.pointerMove(card, { clientX: 300 + index, clientY: 400 + index });
        const hint = document.querySelector<HTMLElement>(".aggregate-mode-hint")!;
        expect(hint).toHaveTextContent("Click to view averages; press and hold shift");
        expect(hint).toHaveTextContent("key to hover over averages by workout type");
        expect(hint.querySelector("br")).not.toBeNull();
        expect(hint.style.left).not.toBe("");
        expect(hint.style.top).not.toBe("");
        if (index === 0) {
          act(() => vi.advanceTimersByTime(4999));
          expect(hint).toBeInTheDocument();
          act(() => vi.advanceTimersByTime(1));
          expect(document.querySelector(".aggregate-mode-hint")).toBeNull();
          expect(card).toHaveAttribute("aria-expanded", "true");
        }
        pointer(card, "pointerout");
        expect(document.querySelector(".aggregate-mode-hint")).toBeNull();
      }
      fireEvent.click(cards[0]);
      pointer(cards[3], "pointerover");
      act(() => vi.advanceTimersByTime(750));
      expect(document.querySelector(".aggregate-mode-hint")).toHaveTextContent(
        "Click to view totals; press and hold shift",
      );
      pointer(cards[3], "pointerout");
    } finally {
      vi.useRealTimers();
    }
  }, 10_000);

  test("toggles all cards between totals and correctly ordered per-workout averages", async () => {
    const climbing = {
      id: "11111111111111111111111111111111",
      key: "climbing",
      displayName: "Climbing",
    };
    const outdoorRun = {
      id: "22222222222222222222222222222222",
      key: "outdoor-run",
      displayName: "Outdoor Run",
    };
    const outdoorWalk = {
      id: "33333333333333333333333333333333",
      key: "outdoor-walk",
      displayName: "Outdoor Walk",
    };
    const variedSummary = {
      range,
      totals: {
        count: 14,
        duration: "40200",
        distance: { value: "62", unit: "km" },
        distanceCount: 9,
        energy: { value: "6700", unit: "kcal" },
        energyCount: 14,
        routeCount: 9,
        routedDistance: { value: "62", unit: "km" },
      },
      byType: [
        {
          type: outdoorWalk,
          totals: {
            count: 4,
            duration: "7200",
            distance: { value: "12", unit: "km" },
            distanceCount: 4,
            energy: { value: "1200", unit: "kcal" },
            energyCount: 4,
            routeCount: 4,
            routedDistance: { value: "12", unit: "km" },
          },
        },
        {
          type: outdoorRun,
          totals: {
            count: 5,
            duration: "15000",
            distance: { value: "50", unit: "km" },
            distanceCount: 5,
            energy: { value: "3000", unit: "kcal" },
            energyCount: 5,
            routeCount: 5,
            routedDistance: { value: "50", unit: "km" },
          },
        },
        {
          type: climbing,
          totals: {
            count: 5,
            duration: "18000",
            distance: null,
            distanceCount: 0,
            energy: { value: "2500", unit: "kcal" },
            energyCount: 5,
            routeCount: 0,
            routedDistance: null,
          },
        },
      ],
    };
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      String(input).startsWith("/api/summary?")
        ? Promise.resolve(json(variedSummary))
        : Promise.resolve(json(workoutPage())),
    );
    renderSummary();

    const workoutsCard = await screen.findByRole("button", { name: /Workouts.*By workout type/ });
    const durationCard = screen.getByRole("button", { name: /Duration.*By workout type/ });
    const distanceCard = screen.getByRole("button", { name: /Distance.*By workout type/ });
    const energyCard = screen.getByRole("button", { name: /Energy.*By workout type/ });
    const breakdownText = (card: HTMLElement) =>
      Array.from(
        document
          .getElementById(card.getAttribute("aria-controls")!)!
          .querySelector(".aggregate-breakdown-list")!.children,
        (row) => row.textContent,
      );

    expect(workoutsCard).toHaveTextContent("14");
    expect(durationCard).toHaveTextContent("11h 10m");
    expect(distanceCard).toHaveTextContent("38.53 mi");
    expect(energyCard).toHaveTextContent("6,700 kcal");
    expect(breakdownText(workoutsCard)).toEqual([
      "Climbing5 (36%)",
      "Outdoor Run5 (36%)",
      "Outdoor Walk4 (28%)",
    ]);
    expect(breakdownText(distanceCard)).toEqual(["Outdoor Run31.07 mi", "Outdoor Walk7.46 mi"]);
    expect(breakdownText(distanceCard).join("")).not.toContain("Climbing");

    await userEvent.click(distanceCard);
    expect(screen.getByText("Range averages")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { pressed: true })).toEqual([
      workoutsCard,
      durationCard,
      distanceCard,
      energyCard,
    ]);
    expect(workoutsCard).toHaveTextContent("14");
    expect(durationCard).toHaveTextContent("48m");
    expect(distanceCard).toHaveTextContent("4.28 mi");
    expect(energyCard).toHaveTextContent("479 kcal");
    const durationRows = Array.from(
      document
        .getElementById(durationCard.getAttribute("aria-controls")!)!
        .querySelector(".aggregate-breakdown-list")!.children,
      (row) => [
        row.querySelector("b")?.textContent,
        row.querySelector(".tooltip-trigger")?.textContent,
      ],
    );
    expect(durationRows).toEqual([
      ["Climbing", "1h 00m"],
      ["Outdoor Run", "50m"],
      ["Outdoor Walk", "30m"],
    ]);
    expect(breakdownText(distanceCard)).toEqual(["Outdoor Run6.21 mi", "Outdoor Walk1.86 mi"]);
    expect(breakdownText(distanceCard).join("")).not.toContain("Climbing");
    expect(breakdownText(energyCard)).toEqual([
      "Outdoor Run600 kcal",
      "Climbing500 kcal",
      "Outdoor Walk300 kcal",
    ]);

    await userEvent.click(workoutsCard);
    expect(screen.getByText("Range totals")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { pressed: false })).toEqual(
      expect.arrayContaining([workoutsCard, durationCard, distanceCard, energyCard]),
    );
  });

  test("shows total-calorie averages for the range and each workout type", async () => {
    const outdoorWalk = {
      id: "33333333333333333333333333333333",
      key: "outdoor-walk",
      displayName: "Outdoor Walk",
    };
    const totalCalorieSummary = {
      range,
      totals: {
        count: 2,
        duration: "7200",
        distance: { value: "10", unit: "km" },
        distanceCount: 2,
        energy: { value: "385", unit: "kcal" },
        energyCount: 2,
        routeCount: 2,
        routedDistance: { value: "10", unit: "km" },
      },
      byType: [
        {
          type: outdoorWalk,
          totals: {
            count: 2,
            duration: "7200",
            distance: { value: "10", unit: "km" },
            distanceCount: 2,
            energy: { value: "385", unit: "kcal" },
            energyCount: 2,
            routeCount: 2,
            routedDistance: { value: "10", unit: "km" },
          },
        },
      ],
    };
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      String(input).startsWith("/api/summary?")
        ? Promise.resolve(json(totalCalorieSummary))
        : Promise.resolve(json(workoutPage())),
    );
    renderSummary();
    const energyCard = await screen.findByRole("button", { name: /Energy.*By workout type/ });
    await userEvent.click(energyCard);
    expect(energyCard).toHaveTextContent("193 kcal");
    expect(document.getElementById(energyCard.getAttribute("aria-controls")!)).toHaveTextContent(
      "Outdoor Walk193 kcal",
    );
  });

  test.each([
    { count: 3, energyCount: 2, energy: "600", average: "300 kcal" },
    { count: 4, energyCount: 3, energy: "600", average: "200 kcal" },
    { count: 2, energyCount: 1, energy: "0", average: "0 kcal" },
  ])("averages energy over $energyCount measured workouts out of $count", async (example) => {
    const measuredTotals = {
      ...totals,
      count: example.count,
      energyCount: example.energyCount,
      energy: { value: example.energy, unit: "kcal" },
    };
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      Promise.resolve(
        json(
          String(input).startsWith("/api/summary?")
            ? { range, totals: measuredTotals, byType: [{ type: running, totals: measuredTotals }] }
            : workoutPage(),
        ),
      ),
    );
    renderSummary();
    const energy = await screen.findByRole("button", { name: /Energy.*By workout type/ });
    await userEvent.click(energy);
    expect(energy.querySelector("strong")).toHaveTextContent(example.average);
    expect(document.getElementById(energy.getAttribute("aria-controls")!)!).toHaveTextContent(
      `Running${example.average}`,
    );
  });

  test.each([
    {
      units: "metric" as const,
      total: "42 km",
      average: "4.67 km",
      totals: ["12 km", "10 km", "9 km", "7 km", "4 km", "0 km"],
      averages: ["12 km", "7 km", "5 km", "4.5 km", "2 km", "0 km"],
    },
    {
      units: "imperial" as const,
      total: "26.1 mi",
      average: "2.9 mi",
      totals: ["7.46 mi", "6.21 mi", "5.59 mi", "4.35 mi", "2.49 mi", "0 mi"],
      averages: ["7.46 mi", "4.35 mi", "3.11 mi", "2.8 mi", "1.24 mi", "0 mi"],
    },
  ])(
    "includes every measured-distance type in $units totals and averages without GPS",
    async (expected) => {
      const entries = [
        { name: "Indoor Run", count: 3, distance: "9", distanceCount: 2, routes: 0 },
        { name: "Indoor Walk", count: 2, distance: "4", distanceCount: 2, routes: 0 },
        { name: "Snowboarding", count: 1, distance: "12", distanceCount: 1, routes: 0 },
        { name: "Novel Provider Activity", count: 1, distance: "7", distanceCount: 1, routes: 0 },
        { name: "Zero Distance", count: 1, distance: "0", distanceCount: 1, routes: 0 },
        { name: "Missing Distance", count: 3, distance: null, distanceCount: 0, routes: 2 },
        { name: "Outdoor Run", count: 3, distance: "10", distanceCount: 2, routes: 3 },
      ];
      const measuredSummary = {
        range,
        totals: {
          count: 14,
          duration: "8400",
          distance: { value: "42", unit: "km" },
          distanceCount: 9,
          energy: null,
          energyCount: 0,
          routeCount: 5,
          routedDistance: { value: "10", unit: "km" },
        },
        byType: entries.map((entry, index) => ({
          type: {
            id: String(index + 1).padStart(32, "0"),
            key: entry.name.toLowerCase().replaceAll(" ", "-"),
            displayName: entry.name,
          },
          totals: {
            count: entry.count,
            duration: String(entry.count * 600),
            distance: entry.distance === null ? null : { value: entry.distance, unit: "km" },
            distanceCount: entry.distanceCount,
            energy: null,
            energyCount: 0,
            routeCount: entry.routes,
            routedDistance:
              entry.routes > 0 && entry.distance !== null
                ? { value: entry.distance, unit: "km" }
                : null,
          },
        })),
      };
      vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
        Promise.resolve(
          json(String(input).startsWith("/api/summary?") ? measuredSummary : workoutPage(1, [])),
        ),
      );
      renderSummary({ units: expected.units });
      const card = await screen.findByRole("button", { name: /Distance.*By workout type/ });
      const rows = () =>
        Array.from(
          document
            .getElementById(card.getAttribute("aria-controls")!)!
            .querySelector(".aggregate-breakdown-list")!.children,
        ).map((row) => row.textContent);
      expect(card).toHaveTextContent(expected.total);
      expect(rows()).toEqual(
        [
          "Snowboarding",
          "Outdoor Run",
          "Indoor Run",
          "Novel Provider Activity",
          "Indoor Walk",
          "Zero Distance",
        ].map((name, index) => name + expected.totals[index]),
      );
      expect(rows().join("")).not.toContain("Missing Distance");
      await userEvent.click(card);
      expect(card).toHaveTextContent(expected.average);
      expect(rows()).toEqual(
        [
          "Snowboarding",
          "Novel Provider Activity",
          "Outdoor Run",
          "Indoor Run",
          "Indoor Walk",
          "Zero Distance",
        ].map((name, index) => name + expected.averages[index]),
      );
      await userEvent.click(card);
      expect(card).toHaveTextContent(expected.total);
    },
  );

  test.each([
    {
      name: "measured zero",
      deletedDistance: "0",
      deletedEnergy: "0",
      energyCount: 2,
      energyAverage: "400 kcal",
      energyAfter: "800 kcal",
      distanceCount: 2,
      average: "4 km",
      after: "8 km",
    },
    {
      name: "missing distance",
      deletedDistance: null,
      deletedEnergy: null,
      energyCount: 2,
      energyAverage: "400 kcal",
      energyAfter: "400 kcal",
      distanceCount: 2,
      average: "4 km",
      after: "4 km",
    },
    {
      name: "last measured distance",
      deletedDistance: "8",
      deletedEnergy: "800",
      energyCount: 1,
      energyAverage: "800 kcal",
      energyAfter: "Unavailable",
      distanceCount: 1,
      average: "8 km",
      after: null,
    },
  ])(
    "keeps measured-distance averages consistent while deleting a $name workout",
    async (example) => {
      const indoorWalk = {
        id: "11111111111111111111111111111111",
        key: "indoor-walk",
        displayName: "Indoor Walk",
      };
      const deleting: Workout = {
        ...workout,
        type: indoorWalk,
        routeAvailable: false,
        routePointCount: 0,
        distance:
          example.deletedDistance === null ? null : { value: example.deletedDistance, unit: "km" },
        calories:
          example.deletedEnergy === null ? null : { value: example.deletedEnergy, unit: "kcal" },
      };
      const measuredTotals = {
        ...totals,
        count: 3,
        distance: { value: "8", unit: "km" },
        distanceCount: example.distanceCount,
        energy: { value: "800", unit: "kcal" },
        energyCount: example.energyCount,
        routeCount: 0,
        routedDistance: null,
      };
      let failDelete!: (response: Response) => void;
      const pendingDelete = new Promise<Response>((resolve) => {
        failDelete = resolve;
      });
      vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
        const path = String(input);
        if (path.startsWith("/api/summary?"))
          return Promise.resolve(
            json({
              range,
              totals: measuredTotals,
              byType: [{ type: indoorWalk, totals: measuredTotals }],
            }),
          );
        if (path.startsWith("/api/workouts?"))
          return Promise.resolve(json(workoutPage(1, [deleting])));
        if (path === `/api/workouts/${deleting.id}`) return pendingDelete;
        throw new Error(`Unhandled ${path}`);
      });
      renderSummary({ units: "metric" });
      const user = userEvent.setup();
      const card = await screen.findByRole("button", { name: /Distance.*By workout type/ });
      await user.click(card);
      expect(card).toHaveTextContent(example.average);
      const energy = screen.getByRole("button", { name: /Energy.*By workout type/ });
      expect(energy).toHaveTextContent(example.energyAverage);
      await user.click(
        screen.getAllByRole("button", { name: "Actions for Indoor Walk on 2026-08-05" })[0],
      );
      await user.click(screen.getByRole("menuitem", { name: "Delete workout" }));
      await user.click(
        within(screen.getByRole("dialog", { name: "Delete workout?" })).getByRole("button", {
          name: "Yes",
        }),
      );
      const breakdown = document.getElementById(card.getAttribute("aria-controls")!)!;
      if (example.after === null) {
        await waitFor(() => expect(breakdown).not.toHaveTextContent("Indoor Walk"));
        expect(card).toHaveTextContent("Unavailable");
      } else {
        await waitFor(() => expect(card).toHaveTextContent(example.after!));
        expect(breakdown).toHaveTextContent(`Indoor Walk${example.after}`);
      }
      expect(energy).toHaveTextContent(example.energyAfter);
      failDelete(json({ title: "Deletion unavailable" }, 503));
      await screen.findByRole("alert");
      await waitFor(() => expect(card).toHaveTextContent(example.average));
      expect(breakdown).toHaveTextContent(`Indoor Walk${example.average}`);
      expect(energy).toHaveTextContent(example.energyAverage);
    },
  );

  test("rounds calories everywhere while omitting kcal only from individual workout values", async () => {
    const calorieTotals = { ...totals, energy: { value: "450.75", unit: "kcal" } };
    const calorieSummary = {
      ...summary,
      totals: calorieTotals,
      byType: [{ type: running, totals: calorieTotals }],
    };
    const calorieWorkout = { ...workout, calories: { value: "450.75", unit: "kcal" } };
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      String(input).startsWith("/api/summary?")
        ? Promise.resolve(json(calorieSummary))
        : Promise.resolve(json(workoutPage(1, [calorieWorkout]))),
    );
    renderSummary({ workoutColumns: ["date", "calories"] });

    const table = await screen.findByRole("table");
    const calorieCell = within(table)
      .getAllByRole("row")[1]
      .querySelector<HTMLElement>(".workout-cell--calories")!;
    expect(calorieCell.querySelector(".tooltip-trigger")).toHaveTextContent("451");
    expect(
      document.getElementById(
        calorieCell.querySelector(".tooltip-trigger")!.getAttribute("aria-describedby")!,
      ),
    ).toHaveTextContent("451 kcal total | 400 kcal active");

    const energyCard = screen.getByRole("button", { name: /Energy.*By workout type/ });
    expect(energyCard).toHaveTextContent("451 kcal");
    fireEvent.pointerEnter(energyCard, { pointerType: "mouse" });
    expect(document.getElementById(energyCard.getAttribute("aria-controls")!)).toHaveTextContent(
      "Running451 kcal",
    );

    const mobileRow = document.querySelector<HTMLButtonElement>(
      ".mobile-workout-summary > button:first-child",
    )!;
    fireEvent.click(mobileRow);
    const calorieDetail = within(document.getElementById(mobileRow.getAttribute("aria-controls")!)!)
      .getByText("Calories")
      .closest("div")!;
    expect(calorieDetail.querySelector(".tooltip-trigger")).toHaveTextContent("451");
    expect(
      document.getElementById(
        calorieDetail.querySelector(".tooltip-trigger")!.getAttribute("aria-describedby")!,
      ),
    ).toHaveTextContent("451 kcal total | 400 kcal active");
  });

  test("shows total calories, rounded heart rate, split pace, and elevation details", async () => {
    const detailed: Workout = {
      ...workout,
      duration: "32482.873821020126",
      startedAt: "2026-08-23T14:36:26Z",
      endedAt: "2026-08-24T02:47:55Z",
      originalStartOffsetMinutes: -420,
      originalEndOffsetMinutes: -420,
      distance: { value: "17.09", unit: "km" },
      pace: { value: "18.538139", unit: "min/km" },
      splitPaces: { kilometer: null, mile: { fastestSeconds: "1145", slowestSeconds: "3320" } },
      calories: { value: "2317", unit: "kcal" },
      activeCalories: { value: "1656", unit: "kcal" },
      heartRate: { value: "116.4", unit: "count/min" },
      maximumHeartRate: { value: "154.6", unit: "count/min" },
      elevationGain: { value: "914.05", unit: "m" },
      minimumElevation: { value: "2171.0904", unit: "m" },
      maximumElevation: { value: "3304.8264", unit: "m" },
    };
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      String(input).startsWith("/api/summary?")
        ? Promise.resolve(json(summary))
        : Promise.resolve(json(workoutPage(1, [detailed]))),
    );
    renderSummary({
      workoutColumns: ["duration", "distance", "pace", "calories", "heart-rate", "elevation-gain"],
    });
    const table = await screen.findByRole("table");
    expect(within(table).getByRole("columnheader", { name: /Elev gain/ })).toBeInTheDocument();
    expect(table.querySelector(".workout-cell--duration")).toHaveTextContent("9h 01m");
    expect(table.querySelector(".workout-cell--distance .tooltip-trigger")).toHaveTextContent(
      "10.62 mi",
    );
    expect(table.querySelector(".workout-cell--pace .tooltip-trigger")).toHaveTextContent(
      "29m 50s",
    );
    expect(table.querySelector(".workout-cell--calories .tooltip-trigger")).toHaveTextContent(
      "2,317",
    );
    expect(table.querySelector(".workout-cell--heart-rate .tooltip-trigger")).toHaveTextContent(
      "116 bpm",
    );
    expect(table.querySelector(".workout-cell--elevation-gain .tooltip-trigger")).toHaveTextContent(
      "2,999 ft",
    );
    const tooltips = Array.from(
      table.querySelectorAll<HTMLElement>("tbody .tooltip-trigger"),
      (trigger) => document.getElementById(trigger.getAttribute("aria-describedby")!)?.textContent,
    );
    expect(tooltips).toEqual([
      "8:36a - 8:47p | 12:11:29 timespan | 9:01:23 active",
      "17.09 km",
      "19'05\"/mi fastest | 55'20\"/mi slowest",
      "2,317 kcal total | 1,656 kcal active",
      "116 bpm average | 155 bpm maximum",
      "7,123 ft lowest | 10,843 ft highest",
    ]);
  });

  test("sizes numeric lanes from date-range extents and right-aligns table-only n/a values", async () => {
    const shortWorkout: Workout = {
      ...workout,
      duration: "2340",
      calories: { value: "144", unit: "kcal" },
      elevationGain: { value: "52.4256", unit: "m" },
      heartRate: null,
    };
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      String(input).startsWith("/api/summary?")
        ? Promise.resolve(json(summary))
        : Promise.resolve(json(workoutPage(1, [shortWorkout]))),
    );
    renderSummary({ workoutColumns: ["duration", "calories", "heart-rate", "elevation-gain"] });
    const row = within(await screen.findByRole("table")).getAllByRole("row")[1];
    const durationLane = row.querySelector<HTMLElement>(
      ".workout-cell--duration .table-value-lane",
    )!;
    const calorieLane = row.querySelector<HTMLElement>(
      ".workout-cell--calories .table-value-lane",
    )!;
    const elevationLane = row.querySelector<HTMLElement>(
      ".workout-cell--elevation-gain .table-value-lane",
    )!;
    expect(durationLane).toHaveAttribute("data-width-sample", "9h 01m");
    expect(durationLane).toHaveTextContent("39m");
    expect(calorieLane).toHaveAttribute("data-width-sample", "2,502");
    expect(calorieLane.querySelector(".tooltip-trigger")).toHaveTextContent("144");
    expect(elevationLane).toHaveAttribute("data-width-sample", "2,999 ft");
    expect(elevationLane.querySelector(".tooltip-trigger")).toHaveTextContent("172 ft");
    const unavailable = row.querySelector<HTMLElement>(".workout-cell--heart-rate")!;
    expect(unavailable).toHaveTextContent("n/a");
    expect(unavailable).not.toHaveTextContent("Unavailable");
    expect(unavailable.querySelector(".table-value-lane")).toHaveAttribute(
      "data-width-sample",
      "121 bpm",
    );
    expect(unavailable.querySelector(".data-table-na")).toHaveTextContent("n/a");
  });

  test("uses canonical preference columns and sends one server sort while resetting the page", async () => {
    const workoutRequests: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const path = String(input);
      if (path.startsWith("/api/summary?")) return Promise.resolve(json(summary));
      if (path.startsWith("/api/workouts?")) {
        workoutRequests.push(path);
        return Promise.resolve(json(workoutPage()));
      }
      throw new Error(`Unhandled ${path}`);
    });
    renderSummary({ workoutColumns: ["duration", "date", "calories"] });
    let table = await screen.findByRole("table");
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent),
    ).toEqual(["Date", "Duration", "Calories", "Actions"]);
    await userEvent.click(within(table).getByRole("button", { name: /Duration/ }));
    await waitFor(() =>
      expect(
        workoutRequests.some(
          (path) => new URL(path, "https://test").searchParams.get("sort") === "duration:desc",
        ),
      ).toBe(true),
    );
    table = await screen.findByRole("table");
    expect(within(table).getByText("Duration").closest("th")).toHaveAttribute(
      "aria-sort",
      "descending",
    );
  });

  test("uses each column's preferred initial direction and toggles the active column", async () => {
    const workoutRequests: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const path = String(input);
      if (path.startsWith("/api/summary?")) return Promise.resolve(json(summary));
      if (path.startsWith("/api/workouts?")) {
        workoutRequests.push(path);
        return Promise.resolve(json(workoutPage()));
      }
      throw new Error(`Unhandled ${path}`);
    });
    renderSummary({
      workoutColumns: [
        "date",
        "type",
        "duration",
        "distance",
        "pace",
        "calories",
        "heart-rate",
        "elevation-gain",
      ],
    });
    const expected = [
      ["Type", "type:asc"],
      ["Duration", "duration:desc"],
      ["Distance", "distance:desc"],
      ["Pace", "pace:asc"],
      ["Calories", "calories:desc"],
      ["Heart rate", "heart-rate:desc"],
      ["Elev gain", "elevation-gain:desc"],
    ] as const;
    const latestSort = () =>
      new URL(workoutRequests.at(-1)!, "https://test").searchParams.get("sort");
    for (const [label, requestedSort] of expected) {
      await userEvent.click(await screen.findByRole("button", { name: label }));
      await waitFor(() => expect(latestSort()).toBe(requestedSort));
    }
    await userEvent.click(screen.getByRole("button", { name: "Elev gain" }));
    await waitFor(() => expect(latestSort()).toBe("elevation-gain:asc"));
    await userEvent.click(screen.getByRole("button", { name: "Date" }));
    await waitFor(() => expect(latestSort()).toBe("date:desc"));
  });

  test("uses shared sort indicators and keeps fixed weighted columns stable across sorting", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      String(input).startsWith("/api/summary?")
        ? Promise.resolve(json(summary))
        : Promise.resolve(json(workoutPage())),
    );
    renderSummary({ workoutColumns: ["calories", "duration", "date", "type"] });
    const table = await screen.findByRole("table");
    const headers = within(table).getAllByRole("columnheader");
    const indicators = headers.map(
      (header) => header.querySelector<HTMLElement>(".sort-indicator")?.dataset.direction,
    );
    const widths = Array.from(
      table.querySelectorAll<HTMLTableColElement>("col"),
      (column) => column.style.width,
    );

    expect(headers.map((header) => header.textContent)).toEqual([
      "Date",
      "Type",
      "Duration",
      "Calories",
      "Actions",
    ]);
    expect(indicators).toEqual(["desc", "none", "none", "none", undefined]);
    expect(headers.map((header) => header.getAttribute("aria-sort"))).toEqual([
      "descending",
      "none",
      "none",
      "none",
      null,
    ]);
    expect(widths).toEqual(["37.037%", "25.9259%", "18.5185%", "18.5186%", ""]);
    expect(widths.slice(0, -1).reduce((total, width) => total + Number.parseFloat(width), 0)).toBe(
      100,
    );

    await userEvent.click(within(table).getByRole("button", { name: "Type" }));
    await waitFor(() => expect(headers[1]).toHaveAttribute("aria-sort", "ascending"));
    expect(
      headers.map(
        (header) => header.querySelector<HTMLElement>(".sort-indicator")?.dataset.direction,
      ),
    ).toEqual(["none", "asc", "none", "none", undefined]);
    expect(
      Array.from(
        table.querySelectorAll<HTMLTableColElement>("col"),
        (column) => column.style.width,
      ),
    ).toEqual(widths);
  });

  test("retains the same full-opacity table during a deferred sort and swaps rows on response", async () => {
    const walking = {
      id: "DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD",
      key: "walking",
      displayName: "Walking",
    };
    const secondWorkout = {
      ...workout,
      id: "EEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEE",
      sourceId: "FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF",
      type: walking,
    };
    let resolveSort!: (response: Response) => void;
    const deferredSort = new Promise<Response>((resolve) => {
      resolveSort = resolve;
    });
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const path = String(input);
      if (path.startsWith("/api/summary?")) return Promise.resolve(json(summary));
      const sort = new URL(path, "https://test").searchParams.get("sort");
      return sort === "type:asc"
        ? deferredSort
        : Promise.resolve(json(workoutPage(1, [workout, secondWorkout])));
    });
    renderSummary({ workoutColumns: ["date", "type"] });
    const table = await screen.findByRole("table");
    const rows = within(table).getAllByRole("row").slice(1);
    expect(screen.queryByText(/^Sorted by/)).not.toBeInTheDocument();

    await userEvent.click(within(table).getByRole("button", { name: "Type" }));
    expect(screen.getByRole("table")).toBe(table);
    expect(within(table).getAllByRole("row").slice(1)).toEqual(rows);
    expect(table.closest(".workout-results")).toHaveAttribute("aria-busy", "true");
    expect(table.closest(".workout-results")).not.toHaveClass("is-refetching");
    expect(screen.queryByText("Loading workouts...")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Sorting by Type ascending...");

    resolveSort(json(workoutPage(1, [secondWorkout, workout])));
    await waitFor(() =>
      expect(
        Array.from(table.querySelectorAll("tbody .workout-cell--type"), (cell) => cell.textContent),
      ).toEqual(["Walking", "Running"]),
    );
    expect(table.closest(".workout-results")).toHaveAttribute("aria-busy", "false");
    expect(await screen.findByRole("status")).toHaveTextContent("Sorted by Type ascending.");
  });

  test("retains page 2 only while a new sort resets to a deferred page 1", async () => {
    let resolveSort!: (response: Response) => void;
    const deferredSort = new Promise<Response>((resolve) => {
      resolveSort = resolve;
    });
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const path = String(input);
      if (path.startsWith("/api/summary?")) return Promise.resolve(json(summary));
      const params = new URL(path, "https://test").searchParams;
      if (params.get("sort") === "type:asc") return deferredSort;
      return Promise.resolve(json(workoutPage(Number(params.get("page")))));
    });
    renderSummary({ workoutColumns: ["date", "type"] });
    await userEvent.click(await screen.findByRole("button", { name: "Next" }));
    const pageTwoTable = await screen.findByRole("table");
    const pageTwoRows = within(pageTwoTable).getAllByRole("row").slice(1);
    expect(screen.getByText("Page 2 of 2", { selector: ".pagination span" })).toBeInTheDocument();

    await userEvent.click(within(pageTwoTable).getByRole("button", { name: "Type" }));
    expect(screen.getByRole("table")).toBe(pageTwoTable);
    expect(within(pageTwoTable).getAllByRole("row").slice(1)).toEqual(pageTwoRows);
    expect(screen.getByText("Page 2 of 2", { selector: ".pagination span" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Sorting by Type ascending...");
    expect(screen.queryByText("Loading workouts...")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();

    resolveSort(json(workoutPage(1)));
    expect(
      await screen.findByText("Page 1 of 2", { selector: ".pagination span" }),
    ).toBeInTheDocument();
  });

  test("updates live sort progress for rapid selections and announces only the active completion", async () => {
    let resolveAscending!: (response: Response) => void;
    let resolveDescending!: (response: Response) => void;
    let ascendingSignal: AbortSignal | null | undefined;
    const ascending = new Promise<Response>((resolve) => {
      resolveAscending = resolve;
    });
    const descending = new Promise<Response>((resolve) => {
      resolveDescending = resolve;
    });
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const path = String(input);
      if (path.startsWith("/api/summary?")) return Promise.resolve(json(summary));
      const requestedSort = new URL(path, "https://test").searchParams.get("sort");
      if (requestedSort === "type:asc") {
        ascendingSignal = init?.signal;
        return ascending;
      }
      if (requestedSort === "type:desc") return descending;
      return Promise.resolve(json(workoutPage()));
    });
    renderSummary({ workoutColumns: ["date", "type"] });
    const table = await screen.findByRole("table");
    const typeSort = within(table).getByRole("button", { name: "Type" });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    await userEvent.click(typeSort);
    expect(screen.getByRole("status")).toHaveTextContent("Sorting by Type ascending...");
    await userEvent.click(typeSort);
    expect(screen.getByRole("status")).toHaveTextContent("Sorting by Type descending...");
    expect(ascendingSignal?.aborted).toBe(true);

    resolveAscending(json(workoutPage()));
    expect(screen.getByRole("status")).toHaveTextContent("Sorting by Type descending...");
    resolveDescending(json(workoutPage()));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Sorted by Type descending."),
    );
    expect(screen.queryByText("Sorted by Type ascending.")).not.toBeInTheDocument();
  });

  test.each([
    { invalidated: true, result: "empty" },
    { invalidated: true, result: "populated" },
    { invalidated: false, result: "empty" },
    { invalidated: false, result: "populated" },
    { invalidated: true, result: "error" },
    { invalidated: false, result: "error" },
  ] as const)(
    "keeps an empty range visible while $result All time data revalidates (invalidated: $invalidated)",
    async ({ invalidated, result }) => {
      const empty = {
        ...workoutPage(1, []),
        pagination: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 },
      };
      const zeroTotals = {
        ...totals,
        count: 0,
        duration: "0",
        distance: null,
        distanceCount: 0,
        energy: null,
        energyCount: 0,
        routeCount: 0,
        routedDistance: null,
      };
      let resolveAllTime!: (response: Response) => void;
      const pending = new Promise<Response>((resolve) => {
        resolveAllTime = resolve;
      });
      let resolveRetry!: (response: Response) => void;
      const retryPending = new Promise<Response>((resolve) => {
        resolveRetry = resolve;
      });
      const allTimeRequests: string[] = [];
      vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
        const path = String(input);
        if (path === "/api/me/preferences" && init?.method === "PATCH")
          return Promise.resolve(json({ ...preferences, dateRange: "all-time" }));
        if (path.startsWith("/api/summary?"))
          return Promise.resolve(json({ ...summary, totals: zeroTotals, byType: [] }));
        if (new URL(path, "https://test").searchParams.get("dateRangeEnum") === "all-time") {
          allTimeRequests.push(path);
          return allTimeRequests.length === 1 ? pending : retryPending;
        }
        return Promise.resolve(json(empty));
      });
      const view = renderSummary({ dateRange: "2023-08-01/2023-11-01" });
      await screen.findByText("No workouts in this date range.");
      expect(document.querySelectorAll(".workout-cell")).toHaveLength(0);
      const results = screen.getByRole("table").closest(".workout-results");
      const navigation = screen.getByRole("navigation", { name: "Workout pages" }),
        footer = navigation.closest("footer")!;
      await act(async () => {
        view.client.setQueryData(
          [
            "workouts",
            "all-time",
            preferences.timezone,
            preferences.firstWeekday,
            1,
            preferences.pageSize,
            "date",
            "desc",
            "{}",
          ],
          workoutPage(),
        );
        if (invalidated)
          await view.client.invalidateQueries({ queryKey: ["workouts"], refetchType: "none" });
      });
      await userEvent.click(screen.getByRole("button", { name: "Select date range" }));
      await userEvent.click(screen.getByRole("menuitem", { name: "All time" }));
      const table = screen.getByRole("table"),
        frame = table.closest<HTMLElement>(".table-viewport")!,
        header = table.querySelector("thead")!,
        rows = screen.getByRole("region", { name: "Workout log rows" });
      const expectCurrentEmptySurface = () => {
        expect(screen.getByRole("button", { name: "Select date range" })).toHaveTextContent(
          "All time",
        );
        expect(screen.getByRole("table")).toBe(table);
        expect(table.closest(".table-viewport")).toBe(frame);
        expect(table.closest(".workout-results")).toBe(results);
        expect(screen.getByRole("navigation", { name: "Workout pages" })).toBe(navigation);
        expect(navigation.closest("footer")).toBe(footer);
        expect(footer.previousElementSibling).toBe(results);
        expect(table.querySelector("thead")).toBe(header);
        expect(header).toBeVisible();
        expect(document.querySelectorAll(".workout-cell")).toHaveLength(0);
        expect(screen.queryAllByText("Running")).toHaveLength(0);
        expect(navigation).toHaveTextContent("Page 1 of 1");
        for (const button of within(navigation).getAllByRole("button"))
          expect(button).toBeDisabled();
      };
      expectCurrentEmptySurface();
      expect(allTimeRequests).toHaveLength(1);
      expect(screen.queryAllByText("Running")).toHaveLength(0);
      expect(document.querySelectorAll(".workout-cell")).toHaveLength(0);
      expect(screen.getByText("No workouts in this date range.")).toBeInTheDocument();
      expect(screen.getByRole("table").closest(".workout-results")).toBe(results);
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 1100));
      });
      expect(screen.getByText("No workouts in this date range.")).toBeInTheDocument();
      expect(screen.queryByText("Loading workouts...")).not.toBeInTheDocument();
      expectCurrentEmptySurface();
      const fresh = {
        ...workout,
        type: {
          ...workout.type,
          id: "EEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEE",
          key: "walking",
          displayName: "Walking",
        },
      };
      resolveAllTime(
        result === "error"
          ? json({ title: "Unavailable" }, 503)
          : json(result === "empty" ? empty : workoutPage(1, [fresh])),
      );
      if (result === "populated") {
        expect((await screen.findAllByText("Walking")).length).toBeGreaterThan(0);
        expect(screen.queryByText("No workouts in this date range.")).not.toBeInTheDocument();
      } else if (result === "error") {
        const message = await screen.findByText("Workouts are unavailable."),
          status = within(frame).getByRole("status"),
          retry = within(status).getByRole("button", { name: "Retry" });
        expect(status).toContainElement(message);
        expect(retry).toHaveClass("primary", "table-retry-action");
        expect(within(footer).queryByRole("button", { name: "Retry" })).toBeNull();
        expect(screen.queryByText("No workouts in this date range.")).not.toBeInTheDocument();
        expectCurrentEmptySurface();
        act(() => retry.focus());
        await userEvent.keyboard("{Enter}");
        await waitFor(() => expect(allTimeRequests).toHaveLength(2));
        expectCurrentEmptySurface();
        expect(rows).toHaveFocus();
        expect(rows).toHaveAttribute("aria-busy", "true");
        expect(within(frame).queryByRole("button", { name: "Retry" })).toBeNull();
        expect(screen.queryByText("Loading workouts...")).not.toBeInTheDocument();
        await act(async () => resolveRetry(json(empty)));
        await waitFor(() => expect(results).toHaveAttribute("aria-busy", "false"));
        expectCurrentEmptySurface();
        expect(screen.getByText("No workouts in this date range.")).toBeInTheDocument();
        expect(screen.queryByText("Workouts are unavailable.")).not.toBeInTheDocument();
        expect(rows).toHaveAttribute("aria-busy", "false");
        expect(within(frame).queryByRole("button", { name: "Retry" })).toBeNull();
        expect(allTimeRequests).toHaveLength(2);
      } else await waitFor(() => expect(results).toHaveAttribute("aria-busy", "false"));
      if (result !== "populated")
        expect(document.querySelectorAll(".workout-cell")).toHaveLength(0);
      expect(screen.queryAllByText("Running")).toHaveLength(0);
      expect(screen.getByRole("table").closest(".workout-results")).toBe(results);
    },
  );

  test("does not retain workout rows when the date range changes", async () => {
    let resolveRange!: (response: Response) => void;
    const deferredRange = new Promise<Response>((resolve) => {
      resolveRange = resolve;
    });
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const path = String(input);
      if (path === "/api/me/preferences" && init?.method === "PATCH")
        return Promise.resolve(json({ ...preferences, dateRange: "last-7-days" }));
      if (path.startsWith("/api/summary?")) return Promise.resolve(json(summary));
      if (path.includes("dateRangeEnum=last-7-days")) return deferredRange;
      return Promise.resolve(json(workoutPage()));
    });
    renderSummary();
    const user = userEvent.setup();
    await screen.findByRole("table");
    await user.click(screen.getByRole("button", { name: "Select date range" }));
    await user.click(screen.getByRole("menuitem", { name: "Last 7 days" }));

    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(await screen.findByText("Loading workouts...", {}, { timeout: 1500 })).toHaveAttribute(
      "role",
      "status",
    );
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.queryByText("No workouts in this date range.")).not.toBeInTheDocument();
    resolveRange(json(workoutPage()));
    expect(await screen.findByRole("table")).toBeInTheDocument();
  });

  test("uses server pagination and mobile rows expose expansion semantics and details", async () => {
    const pageTwoWorkout = {
      ...workout,
      id: "EEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEE",
      sourceId: "FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF",
      type: { ...workout.type, key: "walking", displayName: "Walking" },
    };
    let resolvePageTwo!: (response: Response) => void;
    const deferredPageTwo = new Promise<Response>((resolve) => {
      resolvePageTwo = resolve;
    });
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const path = String(input);
      if (path.startsWith("/api/summary?")) return Promise.resolve(json(summary));
      const requestedPage = new URL(path, "https://test").searchParams.get("page");
      return requestedPage === "2"
        ? deferredPageTwo
        : Promise.resolve(json(workoutPage(1, [workout])));
    });
    renderSummary();
    const next = await screen.findByRole("button", { name: "Next" });
    const table = screen.getByRole("table"),
      rows = within(table).getAllByRole("row").slice(1);
    const results = table.closest<HTMLElement>(".workout-results")!;
    vi.spyOn(results, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      width: 900,
      height: 500,
      top: 0,
      right: 900,
      bottom: 500,
      left: 0,
      toJSON: () => ({}),
    });
    const scrollTo = vi.spyOn(window, "scrollTo");
    await userEvent.click(next);
    expect(screen.getByRole("table")).toBe(table);
    expect(within(table).getAllByRole("row").slice(1)).toEqual(rows);
    expect(results).toHaveAttribute("aria-busy", "true");
    expect(results.style.minHeight).toBe("min(500px, var(--page-table-max-height, 500px))");
    expect(screen.queryByText("Loading workouts...")).not.toBeInTheDocument();
    resolvePageTwo(json(workoutPage(2, [pageTwoWorkout])));
    expect(
      await screen.findByText("Page 2 of 2", { selector: ".pagination span" }),
    ).toBeInTheDocument();
    await waitFor(() => expect(within(table).getByText("Walking")).toBeVisible());
    await waitFor(() => expect(scrollTo).toHaveBeenCalledWith(0, 0));
    const mobileButton = document.querySelector<HTMLButtonElement>(
      ".mobile-workout-summary > button:first-child",
    )!;
    const mobileCard = mobileButton.closest(".mobile-workout")!;
    expect(mobileButton).toHaveAttribute("aria-expanded", "false");
    expect(mobileCard).not.toHaveClass("is-expanded");
    const details = document.getElementById(mobileButton.getAttribute("aria-controls")!);
    expect(details).toHaveAttribute("hidden");
    expect(details).toBeEmptyDOMElement();
    await userEvent.click(mobileButton);
    expect(mobileButton).toHaveAttribute("aria-expanded", "true");
    expect(mobileCard).toHaveClass("is-expanded");
    expect(details).not.toHaveAttribute("hidden");
    expect(details).toHaveTextContent("Heart raten/a");
    expect(within(details!).getByText("n/a")).toHaveClass("data-table-na");
    expect(details).toHaveTextContent("Start time");
    expect(details).toHaveTextContent("End time");
    expect(details).not.toHaveTextContent("Route available");
    expect(details).not.toHaveTextContent("Route unavailable");
    expect(details!.querySelector("p")).toBeNull();
    expect(details).toHaveTextContent("8:35 AM");
    expect(within(details!).getAllByLabelText("UTC-6:00 recorded")).toHaveLength(2);
    await userEvent.click(mobileButton);
    expect(details).toHaveAttribute("hidden");
    expect(details).toBeEmptyDOMElement();
  });

  test.each(["table", "card"] as const)(
    "opens full chronological provenance from the %s action position",
    async (surface) => {
      const provenanceRequests: Array<{ path: string; signal?: AbortSignal | null }> = [];
      const provenance = {
        workoutId: workout.id,
        items: [
          {
            id: "11111111111111111111111111111111",
            kind: "created",
            jobId: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA1",
            sourceId: workout.sourceId,
            sourceName: "Archived NFS",
            sourceType: "health-auto-export-local",
            sourceFile: "2026-08-05.json",
            warnings: [],
            importedAt: "2026-08-05T15:00:00Z",
          },
          {
            id: "22222222222222222222222222222222",
            kind: "updated",
            jobId: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA2",
            sourceId: workout.sourceId,
            sourceName: "Archived NFS",
            sourceType: "health-auto-export-local",
            sourceFile: "2026-08-05.json",
            warnings: [
              { code: "invalid-optional-route-value", field: "route-speed", routePoint: 4 },
            ],
            importedAt: "2026-08-06T15:00:00Z",
          },
          {
            id: "33333333333333333333333333333333",
            kind: "matched-unchanged",
            jobId: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA3",
            sourceId: workout.sourceId,
            sourceName: "Archived NFS",
            sourceType: "health-auto-export-local",
            sourceFile: "2026-08-05.json",
            warnings: [],
            importedAt: "2026-08-07T15:00:00Z",
          },
        ],
      };
      vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
        const path = String(input);
        if (path.startsWith("/api/summary?")) return Promise.resolve(json(summary));
        if (path.startsWith("/api/workouts?")) return Promise.resolve(json(workoutPage()));
        if (path.includes("/provenance")) {
          provenanceRequests.push({ path, signal: init?.signal });
          return Promise.resolve(json(provenance));
        }
        throw new Error(`Unhandled ${path}`);
      });
      renderSummary();
      const user = userEvent.setup();
      const triggers = await screen.findAllByRole("button", {
        name: "Actions for Running on 2026-08-05",
      });
      expect(triggers).toHaveLength(2);
      expect(triggers[0].closest("td")).toHaveClass("data-table-actions-cell");
      expect(triggers[1].parentElement).toHaveClass("mobile-workout-summary");
      expect(
        triggers[1]
          .closest(".mobile-workout")
          ?.querySelector(".mobile-workout-details")
          ?.contains(triggers[1]),
      ).toBe(false);

      const trigger = triggers[surface === "card" ? 1 : 0];
      await user.click(trigger);
      expect(screen.getByRole("menu")).toHaveAttribute("data-menu-surface", surface);
      expect(
        triggers[1]
          .closest(".mobile-workout")
          ?.querySelector(".mobile-workout-summary > button:first-child"),
      ).toHaveAttribute("aria-expanded", "false");
      expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
        "View provenance",
        "Export GeoJSON",
        "Export points",
        "Delete workout",
      ]);
      await user.click(screen.getByRole("menuitem", { name: "View provenance" }));
      const dialog = await screen.findByRole("dialog", { name: "Workout provenance" });
      expect(
        within(dialog).getByText("Running on 2026-08-05. Full import history, oldest first."),
      ).toBeInTheDocument();
      expect(
        within(dialog).getByText("Workout provenance").closest(".provenance-dialog-header"),
      ).toBeInTheDocument();
      expect(
        dialog.querySelector(".provenance-timeline")?.closest(".provenance-dialog-body"),
      ).toBeInTheDocument();
      expect(
        within(dialog)
          .getAllByRole("listitem", { hidden: false })
          .filter((item) => item.parentElement?.classList.contains("provenance-timeline"))
          .map((item) => item.querySelector(".provenance-event-heading strong")?.textContent),
      ).toEqual(["Imported", "Updated", "Matched unchanged"]);
      expect(dialog).toHaveTextContent("Archived NFS");
      expect(dialog).toHaveTextContent("2026-08-05.json");
      expect(dialog).toHaveTextContent("Source typehealth-auto-export-local");
      expect(dialog).toHaveTextContent("Job IDAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA1");
      expect(dialog).toHaveTextContent("invalid optional route value: route speed, point 5");
      expect(provenanceRequests).toHaveLength(1);
      expect(provenanceRequests[0].path).toBe(`/api/workouts/${workout.id}/provenance`);
      expect(provenanceRequests[0].signal).toBeInstanceOf(AbortSignal);

      await user.click(within(dialog).getByRole("button", { name: "Close Workout provenance" }));
      await waitFor(() => expect(trigger).toHaveFocus());
    },
  );

  test("formats provenance like Workout log dates without seconds and retains the bold date class", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const path = String(input);
      if (path.startsWith("/api/summary?")) return Promise.resolve(json(summary));
      if (path.startsWith("/api/workouts?")) return Promise.resolve(json(workoutPage()));
      if (path.endsWith("/provenance"))
        return Promise.resolve(
          json({
            workoutId: workout.id,
            items: [
              {
                id: "1".repeat(32),
                kind: "created",
                jobId: "2".repeat(32),
                sourceId: workout.sourceId,
                sourceName: "Fixture source",
                sourceType: "health-auto-export-local",
                sourceFile: "fixture.json",
                warnings: [],
                importedAt: "2026-10-30T21:57:53Z",
              },
            ],
          }),
        );
      throw new Error(`Unhandled ${path}`);
    });
    const view = renderSummary({ timezone: "America/Los_Angeles" });
    const user = userEvent.setup();
    await user.click(
      (await screen.findAllByRole("button", { name: "Actions for Running on 2026-08-05" }))[0],
    );
    await user.click(screen.getByRole("menuitem", { name: "View provenance" }));
    const dialog = await screen.findByRole("dialog", { name: "Workout provenance" });
    const date = await within(dialog).findByText("Oct 30, 2026, 2:57 PM");
    expect(date).toHaveClass("local-date-time");
    expect(date).toHaveAttribute("datetime", "2026-10-30T21:57:53Z");
    expect(dialog).not.toHaveTextContent("2:57:53");
    view.rerenderPreferences({ clockFormat: "24h" });
    expect(within(dialog).getByText("Oct 30, 2026, 14:57")).toBeInTheDocument();
  });

  test.each([0, 1])(
    "labels creation, live-owner skips, and adoption accurately from action position %i",
    async (position) => {
      const provenance: WorkoutProvenance = {
        workoutId: workout.id,
        items: [
          {
            id: "11111111111111111111111111111111",
            kind: "created",
            jobId: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA1",
            sourceId: "DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD",
            sourceName: "Deleted local source",
            sourceType: "health-auto-export-local",
            sourceFile: "original.json",
            warnings: [],
            importedAt: "2026-08-05T15:00:00Z",
          },
          {
            id: "22222222222222222222222222222222",
            kind: "skipped-live-owner",
            jobId: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA2",
            sourceId: workout.sourceId,
            sourceName: "Replacement iCloud source",
            sourceType: "health-auto-export-icloud",
            sourceFile: "replacement.json",
            warnings: [],
            importedAt: "2026-08-06T15:00:00Z",
          },
          {
            id: "33333333333333333333333333333333",
            kind: "adopted",
            jobId: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA3",
            sourceId: workout.sourceId,
            sourceName: "Replacement iCloud source",
            sourceType: "health-auto-export-icloud",
            sourceFile: "replacement.json",
            warnings: [],
            importedAt: "2026-08-07T15:00:00Z",
          },
        ],
      };
      vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
        const path = String(input);
        if (path.startsWith("/api/summary?")) return Promise.resolve(json(summary));
        if (path.startsWith("/api/workouts?")) return Promise.resolve(json(workoutPage()));
        if (path === `/api/workouts/${workout.id}/provenance`)
          return Promise.resolve(json(provenance));
        throw new Error(`Unhandled ${path}`);
      });
      renderSummary();
      const user = userEvent.setup();
      const triggers = await screen.findAllByRole("button", {
        name: "Actions for Running on 2026-08-05",
      });
      await user.click(triggers[position]);
      await user.click(screen.getByRole("menuitem", { name: "View provenance" }));
      const dialog = await screen.findByRole("dialog", { name: "Workout provenance" });
      const events = within(dialog).getAllByRole("listitem");
      expect(
        events.map((event) => event.querySelector(".provenance-event-heading strong")?.textContent),
      ).toEqual(["Imported", "Skipped: owned by another source", "Adopted"]);
      for (const [index, event] of provenance.items.entries()) {
        expect(events[index]).toHaveTextContent(event.sourceName);
        expect(events[index]).toHaveTextContent(event.sourceType);
        expect(events[index]).toHaveTextContent(event.sourceFile);
        expect(events[index]).toHaveTextContent(event.jobId);
      }
      expect(within(dialog).queryByText(/unchanged/i)).not.toBeInTheDocument();
    },
  );

  test("keeps provenance errors private and closes stale workouts while refreshing Summary", async () => {
    let provenanceAttempts = 0;
    let workoutReads = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const path = String(input);
      if (path.startsWith("/api/summary?")) return Promise.resolve(json(summary));
      if (path.startsWith("/api/workouts?")) {
        workoutReads += 1;
        return Promise.resolve(json(workoutPage()));
      }
      if (path.includes("/provenance")) {
        provenanceAttempts += 1;
        return Promise.resolve(
          json(
            { title: provenanceAttempts === 1 ? "private database detail" : "Not Found" },
            provenanceAttempts === 1 ? 503 : 404,
          ),
        );
      }
      throw new Error(`Unhandled ${path}`);
    });
    renderSummary();
    const user = userEvent.setup();
    const trigger = (
      await screen.findAllByRole("button", { name: "Actions for Running on 2026-08-05" })
    )[0];
    await user.click(trigger);
    await user.click(screen.getByRole("menuitem", { name: "View provenance" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Provenance is unavailable");
    expect(alert).not.toHaveTextContent("private database detail");
    await user.click(within(alert).getByRole("button", { name: "Retry" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Workout provenance" })).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(workoutReads).toBeGreaterThan(1));
    expect(trigger).toHaveFocus();
  });

  test("puts View on map first for routed workouts and passes the compact workout ID", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      String(input).startsWith("/api/summary?")
        ? Promise.resolve(json(summary))
        : Promise.resolve(json(workoutPage())),
    );
    const showOnMap = vi.fn();
    renderSummary({}, vi.fn(), showOnMap);
    const user = userEvent.setup();
    const trigger = (
      await screen.findAllByRole("button", { name: "Actions for Running on 2026-08-05" })
    )[0];
    await user.click(trigger);
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "View on map",
      "View provenance",
      "Export GeoJSON",
      "Export points",
      "Delete workout",
    ]);
    await user.click(screen.getByRole("menuitem", { name: "View on map" }));
    expect(showOnMap).toHaveBeenCalledWith(workout.id);
  });

  test("buffers normalized points before starting the server-provided download", async () => {
    const createObjectURL = vi.fn((_blob: Blob) => "blob:workout-points");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    let clicked: { download: string; href: string } | undefined;
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked = { download: this.download, href: this.href };
    });
    const exportRequests: Array<{
      path: string;
      accept: string | null;
      credentials?: RequestCredentials;
    }> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const path = String(input);
      if (path.startsWith("/api/summary?")) return Promise.resolve(json(summary));
      if (path.startsWith("/api/workouts?")) return Promise.resolve(json(workoutPage()));
      if (path.endsWith("/route") || path.endsWith("/route/points")) {
        exportRequests.push({
          path,
          accept: new Headers(init?.headers).get("Accept"),
          credentials: init?.credentials,
        });
        const geoJSON = path.endsWith("/route");
        return Promise.resolve(
          new Response(
            JSON.stringify({
              schemaVersion: 1,
              workoutId: workout.id,
              workoutType: "Running",
              startedAt: workout.startedAt,
              endedAt: workout.endedAt,
              points: [],
            }),
            {
              status: 200,
              headers: {
                "Content-Type": geoJSON ? "application/geo+json" : "application/json",
                "Content-Disposition": `attachment; filename="2026-08-05-running.${geoJSON ? "geojson" : "json"}"`,
              },
            },
          ),
        );
      }
      throw new Error(`Unhandled ${path}`);
    });
    renderSummary();
    const user = userEvent.setup();
    const trigger = (
      await screen.findAllByRole("button", { name: "Actions for Running on 2026-08-05" })
    )[0];
    await user.click(trigger);
    await user.click(screen.getByRole("menuitem", { name: "Export GeoJSON" }));
    await waitFor(() => expect(createObjectURL).toHaveBeenCalledTimes(1));
    expect(clicked).toEqual({
      download: "2026-08-05-running.geojson",
      href: "blob:workout-points",
    });
    expect(exportRequests[0]).toEqual({
      path: `/api/workouts/${workout.id}/route`,
      accept: "application/geo+json, application/problem+json",
      credentials: "same-origin",
    });

    await user.click(trigger);
    await user.click(screen.getByRole("menuitem", { name: "Export points" }));
    await waitFor(() => expect(createObjectURL).toHaveBeenCalledTimes(2));
    expect(createObjectURL.mock.calls[1][0]).toBeInstanceOf(Blob);
    expect(clicked).toEqual({ download: "2026-08-05-running.json", href: "blob:workout-points" });
    expect(revokeObjectURL).toHaveBeenCalledTimes(2);
    expect(document.querySelector('a[download="2026-08-05-running.json"]')).toBeNull();
    expect(exportRequests[1]).toEqual({
      path: `/api/workouts/${workout.id}/route/points`,
      accept: "application/json, application/problem+json",
      credentials: "same-origin",
    });
    expect(
      screen.queryByText("Workout points could not be exported. Try again."),
    ).not.toBeInTheDocument();
  });

  test("hides route exports without points and never creates a partial failed download", async () => {
    const createObjectURL = vi.fn();
    const downloadClick = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    const unrouted = {
      ...workout,
      id: "99999999999999999999999999999999",
      routeAvailable: false,
      routePointCount: 0,
    };
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const path = String(input);
      if (path.startsWith("/api/summary?")) return Promise.resolve(json(summary));
      if (path.startsWith("/api/workouts?"))
        return Promise.resolve(json(workoutPage(1, [workout, unrouted])));
      if (path.endsWith("/route/points") || path.endsWith("/route"))
        return Promise.resolve(json({ title: "private export failure" }, 503));
      throw new Error(`Unhandled ${path}`);
    });
    renderSummary();
    const user = userEvent.setup();
    const triggers = await screen.findAllByRole("button", {
      name: "Actions for Running on 2026-08-05",
    });
    await user.click(triggers[1]);
    expect(screen.getByRole("menuitem", { name: "View provenance" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Export GeoJSON" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Export points" })).not.toBeInTheDocument();
    await user.keyboard("{Escape}");

    await user.click(triggers[0]);
    await user.click(screen.getByRole("menuitem", { name: "Export points" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Workout points could not be exported. Try again.");
    expect(alert).not.toHaveTextContent("private export failure");
    expect(createObjectURL).not.toHaveBeenCalled();
    const requestCount = vi.mocked(fetch).mock.calls.length;
    await user.click(within(alert).getByRole("button", { name: "Dismiss export error" }));
    expect(alert).not.toBeInTheDocument();
    expect(vi.mocked(fetch).mock.calls).toHaveLength(requestCount);
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(downloadClick).not.toHaveBeenCalled();
    expect(triggers[0]).toBeInTheDocument();

    await user.click(triggers[0]);
    await user.click(screen.getByRole("menuitem", { name: "Export GeoJSON" }));
    const nextAlert = await screen.findByRole("alert");
    expect(nextAlert).toHaveTextContent("Workout GeoJSON could not be exported. Try again.");
    await user.click(within(nextAlert).getByRole("button", { name: "Dismiss export error" }));
    expect(nextAlert).not.toBeInTheDocument();

    createObjectURL.mockReturnValue("blob:retry-export");
    vi.mocked(fetch).mockImplementation((input) => {
      if (String(input).endsWith("/route/points"))
        return Promise.resolve(
          new Response(JSON.stringify({ points: [] }), {
            headers: {
              "Content-Type": "application/json",
              "Content-Disposition": 'attachment; filename="retry-points.json"',
            },
          }),
        );
      throw new Error(`Unhandled ${input}`);
    });
    await user.click(triggers[0]);
    await user.click(screen.getByRole("menuitem", { name: "Export points" }));
    await waitFor(() => expect(downloadClick).toHaveBeenCalledTimes(1));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Dismiss export error" })).not.toBeInTheDocument();
  });

  test.each(["Dismiss date range warning", "Dismiss export error", "Dismiss deletion notice"])(
    "dismisses combined notices independently, starting with %s",
    async (firstDismiss) => {
      const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
        const path = String(input);
        if (path.startsWith("/api/summary?")) return Promise.resolve(json(summary));
        if (path.startsWith("/api/workouts?")) return Promise.resolve(json(workoutPage()));
        if (path === "/api/me/preferences" && init?.method === "PATCH")
          return Promise.resolve(json({ title: "Unavailable" }, 503));
        if (path.endsWith("/route/points"))
          return Promise.resolve(json({ title: "Export unavailable" }, 503));
        if (path === `/api/workouts/${workout.id}` && init?.method === "DELETE")
          return Promise.resolve(json({ title: "Not Found" }, 404));
        throw new Error(`Unhandled ${path}`);
      });
      const onWorkoutsDeleted = vi.fn();
      const onShowOnMap = vi.fn();
      const { onDateRangeSaved, container, rerenderPreferences } = renderSummary(
        {},
        undefined,
        onShowOnMap,
        onWorkoutsDeleted,
      );
      const user = userEvent.setup();
      await user.click(await screen.findByRole("button", { name: "Select date range" }));
      await user.click(screen.getByRole("menuitem", { name: "Last 7 days" }));
      await screen.findByRole("button", { name: "Dismiss date range warning" });
      await user.click(
        screen.getAllByRole("button", { name: "Actions for Running on 2026-08-05" })[0],
      );
      await user.click(screen.getByRole("menuitem", { name: "Export points" }));
      await screen.findByRole("button", { name: "Dismiss export error" });
      await user.click(
        screen.getAllByRole("button", { name: "Actions for Running on 2026-08-05" })[0],
      );
      await user.click(screen.getByRole("menuitem", { name: "Delete workout" }));
      await user.click(screen.getByRole("button", { name: "Yes" }));
      await screen.findByRole("button", { name: "Dismiss deletion notice" });
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(9));
      await screen.findAllByRole("button", { name: "Actions for Running on 2026-08-05" });
      expect(onWorkoutsDeleted).toHaveBeenCalledExactlyOnceWith({ workoutIds: [workout.id] });

      const notices = [
        "Dismiss date range warning",
        "Dismiss export error",
        "Dismiss deletion notice",
      ].map((label) => ({
        label,
        banner: screen.getByRole("button", { name: label }).parentElement!,
      }));
      const main = container.querySelector("main");
      const location = window.location.href;
      const pushState = vi.spyOn(history, "pushState");
      const replaceState = vi.spyOn(history, "replaceState");
      const downloadClick = vi
        .spyOn(HTMLAnchorElement.prototype, "click")
        .mockImplementation(() => {});
      const order = [
        firstDismiss,
        ...notices.map(({ label }) => label).filter((label) => label !== firstDismiss),
      ];
      for (const [index, label] of order.entries()) {
        const dismiss = screen.getByRole("button", { name: label });
        expect(dismiss).toHaveTextContent("×");
        expect(dismiss).toHaveClass("notice-dismiss");
        expect(dismiss).toHaveAttribute("type", "button");
        await user.click(dismiss);
        for (const notice of notices) {
          if (order.slice(0, index + 1).includes(notice.label))
            expect(notice.banner).not.toBeInTheDocument();
          else expect(notice.banner).toBeInTheDocument();
        }
        expect(fetchMock).toHaveBeenCalledTimes(9);
        expect(onWorkoutsDeleted).toHaveBeenCalledTimes(1);
        expect(onDateRangeSaved).not.toHaveBeenCalled();
        expect(onShowOnMap).not.toHaveBeenCalled();
        expect(pushState).not.toHaveBeenCalled();
        expect(replaceState).not.toHaveBeenCalled();
        expect(downloadClick).not.toHaveBeenCalled();
        expect(window.location.href).toBe(location);
        expect(container.querySelector("main")).toBe(main);
        expect(screen.getByRole("button", { name: "Select date range" })).toHaveTextContent(
          "Last 7 days",
        );
      }
      rerenderPreferences({ clockFormat: "24h" });
      expect(screen.queryByRole("button", { name: /Dismiss/ })).not.toBeInTheDocument();

      await user.click(
        screen.getAllByRole("button", { name: "Actions for Running on 2026-08-05" })[0],
      );
      await user.click(screen.getByRole("menuitem", { name: "Delete workout" }));
      await user.click(screen.getByRole("button", { name: "Yes" }));
      const nextNotice = await screen.findByRole("button", { name: "Dismiss deletion notice" });
      expect(nextNotice.parentElement).toHaveTextContent(
        "This workout is no longer available. Summary was refreshed.",
      );
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(12));
      expect(onWorkoutsDeleted).toHaveBeenCalledTimes(2);
      await user.click(nextNotice);
      expect(nextNotice).not.toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledTimes(12);
      expect(onWorkoutsDeleted).toHaveBeenCalledTimes(2);
    },
  );

  test("confirms and optimistically hides an individual workout before durable deletion is accepted", async () => {
    const onWorkoutsDeleted = vi.fn();
    let resolveDelete!: (response: Response) => void;
    const deferredDelete = new Promise<Response>((resolve) => {
      resolveDelete = resolve;
    });
    let deleted = false;
    let deletionRequest:
      | { path: string; method?: string; csrf: string | null; body: BodyInit | null | undefined }
      | undefined;
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const path = String(input);
      if (path.startsWith("/api/summary?"))
        return Promise.resolve(
          json(
            deleted
              ? {
                  ...summary,
                  totals: {
                    count: 1,
                    duration: "0",
                    distance: { value: "0", unit: "km" },
                    distanceCount: 0,
                    energy: { value: "0", unit: "kcal" },
                    energyCount: 0,
                    routeCount: 0,
                    routedDistance: { value: "0", unit: "km" },
                  },
                  byType: [],
                }
              : summary,
          ),
        );
      if (path.startsWith("/api/workouts?"))
        return Promise.resolve(
          json(
            deleted
              ? {
                  ...workoutPage(),
                  pagination: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 },
                  items: [],
                }
              : {
                  ...workoutPage(),
                  pagination: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
                },
          ),
        );
      if (path === `/api/workouts/${workout.id}`) {
        deletionRequest = {
          path,
          method: init?.method,
          csrf: new Headers(init?.headers).get("X-CSRF-Token"),
          body: init?.body,
        };
        return deferredDelete;
      }
      throw new Error(`Unhandled ${path}`);
    });
    renderSummary({}, undefined, undefined, onWorkoutsDeleted);
    const user = userEvent.setup();
    const trigger = (
      await screen.findAllByRole("button", { name: "Actions for Running on 2026-08-05" })
    )[0];
    await user.click(trigger);
    await user.click(screen.getByRole("menuitem", { name: "Delete workout" }));
    const dialog = screen.getByRole("dialog", { name: "Delete workout?" });
    expect(dialog).toHaveTextContent("Delete Running on Aug 5, 2026?");
    const message = dialog.querySelector(".deletion-confirmation-message")!;
    expect(message.firstChild).toHaveTextContent(
      "This workout will be hidden from view immediately.",
    );
    expect(message.querySelectorAll("br")).toHaveLength(1);
    expect(message).toHaveTextContent(
      "Workout data, including routes, workout-specific import and processing records, and coverage attributions, will be purged by a background task, and stats will be recalculated. Coverage job history will retain workout type and date. Cancel the task to keep workouts not yet deleted. Purged data cannot be restored.",
    );
    expect(dialog).toHaveClass("single-deletion-dialog");
    await waitFor(() =>
      expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus(),
    );
    expect(
      within(dialog)
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual(["Cancel", "Yes"]);
    await user.click(within(dialog).getByRole("button", { name: "Yes" }));
    expect(deletionRequest).toEqual({
      path: `/api/workouts/${workout.id}`,
      method: "DELETE",
      csrf: "csrf-summary",
      body: undefined,
    });
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Actions for Running on 2026-08-05" }),
      ).not.toBeInTheDocument(),
    );
    expect(document.querySelectorAll(".aggregate-card strong")[0]).toHaveTextContent("1");
    expect(document.querySelector(".aggregate-routed-count")).toHaveTextContent("1");
    expect(
      document.querySelectorAll(".aggregate-card")[1].querySelector("strong"),
    ).toHaveTextContent("0m");
    expect(onWorkoutsDeleted).not.toHaveBeenCalled();

    deleted = true;
    resolveDelete(
      json(
        {
          jobId: "DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD",
          status: "queued",
          reused: false,
          targetCount: 1,
        },
        202,
      ),
    );
    await waitFor(() => expect(document.getElementById("workouts-heading")).toHaveFocus());
    expect(onWorkoutsDeleted).toHaveBeenCalledWith({ workoutIds: [workout.id] });
    expect(
      screen.queryByText("Deletion queued. The workout is hidden now."),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "View deletion job" })).not.toBeInTheDocument();
  });

  test("rolls back an individual deletion when durable enqueue fails", async () => {
    const onWorkoutsDeleted = vi.fn();
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const path = String(input);
      if (path.startsWith("/api/summary?")) return Promise.resolve(json(summary));
      if (path.startsWith("/api/workouts?"))
        return Promise.resolve(
          json({
            ...workoutPage(),
            pagination: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
          }),
        );
      if (path === `/api/workouts/${workout.id}`)
        return Promise.resolve(json({ title: "private deletion detail" }, 503));
      throw new Error(`Unhandled ${path}`);
    });
    renderSummary({}, undefined, undefined, onWorkoutsDeleted);
    const user = userEvent.setup();
    const trigger = (
      await screen.findAllByRole("button", { name: "Actions for Running on 2026-08-05" })
    )[0];
    await user.click(trigger);
    await user.click(screen.getByRole("menuitem", { name: "Delete workout" }));
    await user.click(screen.getByRole("button", { name: "Yes" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Nothing was changed");
    expect(within(alert).queryByRole("button", { name: /Dismiss/ })).not.toBeInTheDocument();
    expect(alert).not.toHaveTextContent("private deletion detail");
    expect(onWorkoutsDeleted).not.toHaveBeenCalled();
    expect(alert).toHaveFocus();
    expect(screen.getByRole("dialog", { name: "Delete workout?" })).toBeInTheDocument();
    expect(document.querySelectorAll(".aggregate-card strong")[0]).toHaveTextContent("2");
    expect(document.querySelector(".aggregate-routed-count")).toHaveTextContent("2");
    expect(
      document.querySelectorAll(
        '.data-table-action-trigger[aria-label="Actions for Running on 2026-08-05"]',
      ),
    ).toHaveLength(2);
  });

  test("requires exact DELETE before optimistically hiding an explicit range", async () => {
    const onWorkoutsDeleted = vi.fn();
    let resolveDelete!: (response: Response) => void;
    const deferredDelete = new Promise<Response>((resolve) => {
      resolveDelete = resolve;
    });
    let deleted = false;
    let request:
      | { path: string; method?: string; csrf: string | null; body: BodyInit | null | undefined }
      | undefined;
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const path = String(input);
      if (path.startsWith("/api/summary?"))
        return Promise.resolve(
          json(
            deleted
              ? {
                  ...summary,
                  totals: {
                    count: 0,
                    duration: "0",
                    distance: { value: "0", unit: "km" },
                    distanceCount: 0,
                    energy: { value: "0", unit: "kcal" },
                    energyCount: 0,
                    routeCount: 0,
                    routedDistance: { value: "0", unit: "km" },
                  },
                  byType: [],
                }
              : summary,
          ),
        );
      if (path === "/api/workouts?startDate=2026-08-01&endDate=2026-08-31") {
        request = {
          path,
          method: init?.method,
          csrf: new Headers(init?.headers).get("X-CSRF-Token"),
          body: init?.body,
        };
        return deferredDelete;
      }
      if (path.startsWith("/api/workouts?"))
        return Promise.resolve(
          json(
            deleted
              ? {
                  ...workoutPage(),
                  pagination: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 },
                  items: [],
                }
              : {
                  ...workoutPage(),
                  pagination: { page: 1, pageSize: 25, totalItems: 2, totalPages: 1 },
                },
          ),
        );
      throw new Error(`Unhandled ${path}`);
    });
    renderSummary({ dateRange: "2026-08-01/2026-08-31" }, undefined, undefined, onWorkoutsDeleted);
    const user = userEvent.setup();
    const open = await screen.findByRole("button", { name: "Delete workouts in this range" });
    expect(open.querySelector("svg")).toBeInTheDocument();
    expect(open).not.toHaveTextContent("Delete workouts in this range");
    await user.click(open);
    const dialog = screen.getByRole("dialog", { name: "Delete workouts in this range?" });
    expect(dialog).toHaveClass("range-deletion-dialog", "single-deletion-dialog");
    expect(dialog).toHaveTextContent(
      "Delete all workouts from Aug 1, 2026 to Aug 31, 2026, inclusive?",
    );
    const message = dialog.querySelector(".deletion-confirmation-message")!;
    expect(message.firstChild).toHaveTextContent(
      "These workouts will be hidden from view immediately.",
    );
    expect(message.querySelectorAll("br")).toHaveLength(1);
    expect(message).toHaveTextContent(
      "Workout data, including routes, workout-specific import and processing records, and coverage attributions, will be purged by a background task, and stats will be recalculated. Coverage job history will retain workout type and date. Cancel the task to keep workouts not yet deleted. Purged data cannot be restored.",
    );
    expect(within(dialog).queryByText("Confirmation")).not.toBeInTheDocument();
    await waitFor(() =>
      expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus(),
    );
    const confirmation = within(dialog).getByRole("textbox", { name: "Type DELETE to confirm." });
    const submit = within(dialog).getByRole("button", { name: "Yes" });
    await user.type(confirmation, "delete");
    expect(submit).toBeDisabled();
    await user.clear(confirmation);
    await user.type(confirmation, "DELETE");
    expect(submit).toBeEnabled();
    await user.click(submit);
    await waitFor(() =>
      expect(request).toEqual({
        path: "/api/workouts?startDate=2026-08-01&endDate=2026-08-31",
        method: "DELETE",
        csrf: "csrf-summary",
        body: undefined,
      }),
    );
    await waitFor(() =>
      expect(document.querySelectorAll(".data-table-action-trigger")).toHaveLength(0),
    );
    expect(document.querySelectorAll(".aggregate-card strong")[0]).toHaveTextContent("0");
    expect(document.querySelector(".aggregate-routed-count")).toHaveTextContent("0");
    expect(onWorkoutsDeleted).not.toHaveBeenCalled();

    deleted = true;
    resolveDelete(
      json(
        {
          jobId: "EEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEE",
          status: "queued",
          reused: false,
          targetCount: 2,
        },
        202,
      ),
    );
    await waitFor(() => expect(document.getElementById("workouts-heading")).toHaveFocus());
    expect(onWorkoutsDeleted).toHaveBeenCalledWith({
      workoutIds: [workout.id],
      range: { startDate: "2026-08-01", endDate: "2026-08-31" },
    });
    expect(
      screen.queryByText("Deletion queued for 2 workouts. They are hidden now."),
    ).not.toBeInTheDocument();
  });

  test("keeps summary and workout error/empty states independent", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const path = String(input);
      if (path.startsWith("/api/summary?"))
        return Promise.resolve(json({ title: "private detail" }, 503));
      return Promise.resolve(
        json({
          range,
          pagination: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 },
          items: [],
        }),
      );
    });
    renderSummary();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Range totals are unavailable");
    expect(within(alert).getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(within(alert).queryByRole("button", { name: /Dismiss/ })).not.toBeInTheDocument();
    expect(screen.getByText("No workouts in this date range.")).toBeInTheDocument();
    expect(screen.queryByText("private detail")).not.toBeInTheDocument();
  });

  test("serializes rapid range writes and applies only the latest response with CSRF", async () => {
    let resolveFirst!: (response: Response) => void;
    const firstResponse = new Promise<Response>((resolve) => {
      resolveFirst = resolve;
    });
    const patches: Array<{ dateRange: string; csrf: string | null }> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const path = String(input);
      if (path.startsWith("/api/summary?")) return Promise.resolve(json(summary));
      if (path.startsWith("/api/workouts?")) return Promise.resolve(json(workoutPage()));
      if (path === "/api/me/preferences" && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body)) as { dateRange: string };
        patches.push({
          dateRange: body.dateRange,
          csrf: new Headers(init.headers).get("X-CSRF-Token"),
        });
        if (patches.length === 1) return firstResponse;
        return Promise.resolve(
          json({ ...preferences, units: "metric", dateRange: body.dateRange }),
        );
      }
      throw new Error(`Unhandled ${path}`);
    });
    const { onDateRangeSaved } = renderSummary();
    const user = userEvent.setup();
    const trigger = await screen.findByRole("button", { name: "Select date range" });
    await user.click(trigger);
    await user.click(screen.getByRole("menuitem", { name: "Last 7 days" }));
    await user.click(trigger);
    await user.click(screen.getByRole("menuitem", { name: "Last month" }));
    expect(trigger).toHaveTextContent("Last month");
    expect(patches).toEqual([{ dateRange: "last-7-days", csrf: "csrf-summary" }]);
    resolveFirst(json({ ...preferences, dateRange: "last-7-days" }));
    await waitFor(() => expect(patches).toHaveLength(2));
    expect(patches[1]).toEqual({ dateRange: "last-month", csrf: "csrf-summary" });
    await waitFor(() => expect(onDateRangeSaved).toHaveBeenCalledWith("last-month"));
    expect(onDateRangeSaved).toHaveBeenCalledTimes(1);
  });

  test("syncs an externally changed date preference and refetches when first weekday changes", async () => {
    const summaryRequests: string[] = [];
    const workoutRequests: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const path = String(input);
      if (path.startsWith("/api/summary?")) {
        summaryRequests.push(path);
        return Promise.resolve(json(summary));
      }
      if (path.startsWith("/api/workouts?")) {
        workoutRequests.push(path);
        return Promise.resolve(json(workoutPage()));
      }
      throw new Error(`Unhandled ${path}`);
    });
    const view = renderSummary();
    const trigger = await screen.findByRole("button", { name: "Select date range" });
    await waitFor(() => expect(summaryRequests).toHaveLength(1));
    view.rerenderPreferences({ dateRange: "this-year" });
    await waitFor(() => expect(trigger).toHaveTextContent("This year"));
    await waitFor(() =>
      expect(summaryRequests.some((path) => path.includes("dateRangeEnum=this-year"))).toBe(true),
    );
    const summaryCount = summaryRequests.length;
    const workoutCount = workoutRequests.length;
    view.rerenderPreferences({ firstWeekday: "sunday" });
    await waitFor(() => expect(summaryRequests.length).toBe(summaryCount + 1));
    expect(workoutRequests.length).toBe(workoutCount + 1);
  });

  test("resets server pagination immediately when page size changes", async () => {
    const workoutRequests: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const path = String(input);
      if (path.startsWith("/api/summary?")) return Promise.resolve(json(summary));
      const params = new URL(path, "https://test").searchParams;
      workoutRequests.push(path);
      return Promise.resolve(
        json(workoutPage(Number(params.get("page")), [workout], Number(params.get("pageSize")))),
      );
    });
    const view = renderSummary();
    await userEvent.click(await screen.findByRole("button", { name: "Next" }));
    await screen.findByText("Page 2 of 2", { selector: ".pagination span" });
    view.rerenderPreferences({ pageSize: 50 });
    await waitFor(() =>
      expect(
        workoutRequests.some((path) => {
          const params = new URL(path, "https://test").searchParams;
          return params.get("page") === "1" && params.get("pageSize") === "50";
        }),
      ).toBe(true),
    );
    const sizeChangeRequests = workoutRequests.filter(
      (path) => new URL(path, "https://test").searchParams.get("pageSize") === "50",
    );
    expect(
      sizeChangeRequests.every(
        (path) => new URL(path, "https://test").searchParams.get("page") === "1",
      ),
    ).toBe(true);
  });

  test("filters stale and duplicate columns and falls back to safe mobile-equivalent columns", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      String(input).startsWith("/api/summary?")
        ? Promise.resolve(json(summary))
        : Promise.resolve(json(workoutPage())),
    );
    const view = renderSummary({
      workoutColumns: [
        "calories",
        "stale",
        "date",
        "date",
      ] as unknown as Preferences["workoutColumns"],
    });
    let table = await screen.findByRole("table");
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent),
    ).toEqual(["Date", "Calories", "Actions"]);
    view.rerenderPreferences({
      workoutColumns: ["stale"] as unknown as Preferences["workoutColumns"],
    });
    table = await screen.findByRole("table");
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent),
    ).toEqual(["Date", "Type", "Duration", "Actions"]);
  });

  test("keeps a failed viewed range when page size changes", async () => {
    const workoutRequests: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const path = String(input);
      if (path.startsWith("/api/summary?")) return Promise.resolve(json(summary));
      if (path.startsWith("/api/workouts?")) {
        workoutRequests.push(path);
        return Promise.resolve(json(workoutPage()));
      }
      if (path === "/api/me/preferences" && init?.method === "PATCH")
        return Promise.resolve(json({ title: "Unavailable" }, 503));
      throw new Error(`Unhandled ${path}`);
    });
    const view = renderSummary();
    const user = userEvent.setup();
    const trigger = await screen.findByRole("button", { name: "Select date range" });
    await user.click(trigger);
    await user.click(screen.getByRole("menuitem", { name: "Last 7 days" }));
    await screen.findByRole("status");
    view.rerenderPreferences({ pageSize: 50 });
    expect(trigger).toHaveTextContent("Last 7 days");
    await waitFor(() =>
      expect(
        workoutRequests.some((path) => {
          const params = new URL(path, "https://test").searchParams;
          return params.get("dateRangeEnum") === "last-7-days" && params.get("pageSize") === "50";
        }),
      ).toBe(true),
    );
  });

  test("clamps an out-of-range response and resets a nonempty empty page without empty-range copy", async () => {
    const requestedPages: number[] = [];
    let secondPageVisits = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const path = String(input);
      if (path.startsWith("/api/summary?")) return Promise.resolve(json(summary));
      const page = Number(new URL(path, "https://test").searchParams.get("page"));
      requestedPages.push(page);
      if (page === 3)
        return Promise.resolve(
          json({
            range,
            pagination: { page: 3, pageSize: 25, totalItems: 26, totalPages: 2 },
            items: [],
          }),
        );
      if (page === 2) {
        secondPageVisits += 1;
        if (secondPageVisits === 1)
          return Promise.resolve(
            json({
              range,
              pagination: { page: 2, pageSize: 25, totalItems: 26, totalPages: 3 },
              items: [workout],
            }),
          );
        return Promise.resolve(
          json({
            range,
            pagination: { page: 2, pageSize: 25, totalItems: 26, totalPages: 2 },
            items: [workout],
          }),
        );
      }
      return Promise.resolve(
        json({
          range,
          pagination: { page: 1, pageSize: 25, totalItems: 26, totalPages: 3 },
          items: [workout],
        }),
      );
    });
    renderSummary();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Next" }));
    await screen.findByText("Page 2 of 3", { selector: ".pagination span" });
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.queryByText("No workouts in this date range.")).not.toBeInTheDocument();
    expect(
      await screen.findByText("Page 2 of 2", { selector: ".pagination span" }),
    ).toBeInTheDocument();
    expect(requestedPages).toEqual([1, 2, 3, 2]);
  });

  test("resets an empty page that still reports workouts", async () => {
    const requestedPages: number[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const path = String(input);
      if (path.startsWith("/api/summary?")) return Promise.resolve(json(summary));
      const page = Number(new URL(path, "https://test").searchParams.get("page"));
      requestedPages.push(page);
      if (page === 2)
        return Promise.resolve(
          json({
            range,
            pagination: { page: 2, pageSize: 25, totalItems: 26, totalPages: 3 },
            items: [],
          }),
        );
      return Promise.resolve(
        json({
          range,
          pagination: { page: 1, pageSize: 25, totalItems: 26, totalPages: 3 },
          items: [workout],
        }),
      );
    });
    renderSummary();
    await userEvent.click(await screen.findByRole("button", { name: "Next" }));
    await waitFor(() => expect(requestedPages).toEqual([1, 2, 1]));
    expect(screen.queryByText("No workouts in this date range.")).not.toBeInTheDocument();
    expect(
      await screen.findByText("Page 1 of 3", { selector: ".pagination span" }),
    ).toBeInTheDocument();
  });

  test("renders a large scrollable type breakdown", async () => {
    const byType = Array.from({ length: 40 }, (_, index) => ({
      type: {
        id: String(index).padStart(32, "A"),
        key: `type-${index}`,
        displayName: `Workout type ${index + 1}`,
      },
      totals: { ...totals, count: index + 1 },
    }));
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      String(input).startsWith("/api/summary?")
        ? Promise.resolve(json({ ...summary, byType }))
        : Promise.resolve(json(workoutPage())),
    );
    renderSummary();
    const card = await screen.findByRole("button", { name: /Workouts.*By workout type/ });
    await userEvent.hover(card);
    const panel = document.getElementById(card.getAttribute("aria-controls")!);
    expect(panel).toHaveAttribute("aria-hidden", "false");
    expect(within(panel!).getAllByText(/Workout type \d+/)).toHaveLength(40);
    expect(panel).toHaveClass("aggregate-breakdown");
  });

  test("keeps known local date and uses muted n/a for missing mobile detail values", async () => {
    const longType = `Ultramarathon-${"technical-ridgeline-".repeat(12)}`;
    const longLocation = `Remote trailhead ${"without-breaks".repeat(20)}`;
    const partialWorkout = {
      ...workout,
      type: { ...running, displayName: longType },
      timezone: null,
      displayTimezone: null,
      originalStartOffsetMinutes: null,
      originalEndOffsetMinutes: null,
      location: longLocation,
    };
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      String(input).startsWith("/api/summary?")
        ? Promise.resolve(json(summary))
        : Promise.resolve(json(workoutPage(1, [partialWorkout]))),
    );
    renderSummary();
    await screen.findAllByText(longType);
    const mobileButton = document.querySelector<HTMLButtonElement>(
      ".mobile-workout-summary > button:first-child",
    )!;
    expect(mobileButton).toHaveTextContent("2026");
    expect(mobileButton).toHaveTextContent("time unavailable");
    expect(
      within(mobileButton).getByLabelText("Recorded offset/time zone unavailable"),
    ).toHaveTextContent("TZ unavailable");
    expect(mobileButton.querySelector(".workout-date")).toHaveClass("unavailable");
    expect(within(mobileButton).getByText(longType)).toBeInTheDocument();
    fireEvent.click(mobileButton);
    const details = document.getElementById(mobileButton.getAttribute("aria-controls")!);
    expect(details).not.toHaveTextContent(longLocation);
    expect(details).toHaveTextContent("End timen/a");
    expect(details).not.toHaveTextContent("Unavailable");
    expect(
      within(details!).getAllByText("n/a", { selector: ".data-table-na" }).length,
    ).toBeGreaterThan(0);
  });
});

describe("Summary short-screen table fitting", () => {
  afterEach(() => vi.unstubAllGlobals());

  function geometry(initialAvailable: number, scrollbar = 0, rowHeights: number[] = []) {
    let available = initialAvailable;
    const callbacks = new Set<() => void>();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        notify: () => void;
        constructor(callback: ResizeObserverCallback) {
          this.notify = () => callback([], this as unknown as ResizeObserver);
          callbacks.add(this.notify);
        }
        observe() {}
        unobserve() {}
        disconnect() {
          callbacks.delete(this.notify);
        }
      },
    );
    const computedStyle = window.getComputedStyle;
    vi.spyOn(window, "getComputedStyle").mockImplementation((element) => {
      const css = computedStyle(element);
      if (element.matches("[data-app-scroll]")) css.overflowY = "auto";
      return css;
    });
    const ownerHeight = () => 320 + available + 60;
    const frameHeight = (element: HTMLElement) =>
      parseFloat(
        element
          .closest<HTMLElement>(".table-viewport")
          ?.style.getPropertyValue("--table-viewport-height") ?? "",
      ) || 500;
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this === document.documentElement) return ownerHeight();
      if (this.matches("[data-app-scroll]")) return this.hidden ? 0 : ownerHeight();
      if (this.matches("[data-table-scroll]")) return frameHeight(this) - scrollbar;
      return 0;
    });
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.matches(".table-viewport thead")) return 40;
      if (this.matches(".table-viewport tbody tr"))
        return this.closest(".table-viewport-measure")
          ? 32
          : (rowHeights[Array.from(this.parentElement!.children).indexOf(this)] ?? 32);
      if (this.matches("[data-table-scroll]")) return frameHeight(this);
      return 0;
    });
    const bounds = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.matches("[data-app-scroll]")) return new DOMRect(0, 0, 1000, ownerHeight());
      if (this.matches(".table-footer")) return new DOMRect(0, 0, 1000, 60);
      if (this.matches(".table-viewport"))
        return new DOMRect(
          0,
          320 - (this.closest<HTMLElement>("[data-app-scroll]")?.scrollTop ?? 0),
          1000,
          frameHeight(this),
        );
      if (this.matches(".workout-results"))
        return new DOMRect(0, 320, 1000, frameHeight(this.querySelector(".table-viewport")!));
      return bounds.call(this);
    });
    return {
      resize(next = available) {
        available = next;
        act(() => {
          window.dispatchEvent(new Event("resize"));
          for (const callback of callbacks) callback();
        });
      },
    };
  }

  function page(total: number, pageSize = 25, currentPage = 1): WorkoutList {
    return {
      ...workoutPage(currentPage, [], pageSize),
      pagination: {
        page: currentPage,
        pageSize,
        totalItems: total,
        totalPages: Math.ceil(total / pageSize),
      },
      items: Array.from(
        { length: Math.max(0, Math.min(pageSize, total - (currentPage - 1) * pageSize)) },
        (_, index) => ({
          ...workout,
          id: String((currentPage - 1) * pageSize + index).padStart(32, "0"),
        }),
      ),
    };
  }

  function renderViewportSummary(pageSize = 25) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const content = (active: boolean) => (
      <QueryClientProvider client={client}>
        <RetainedTab id="/" active={active}>
          <Summary
            preferences={{ ...preferences, pageSize }}
            csrfToken="csrf-summary"
            onDateRangeSaved={vi.fn()}
          />
        </RetainedTab>
      </QueryClientProvider>
    );
    const result = render(content(true));
    return {
      ...result,
      client,
      setActive: (active: boolean) => result.rerender(content(active)),
    };
  }

  const frame = () => document.querySelector<HTMLElement>(".workout-log-viewport .table-viewport")!;
  const height = () => frame().style.getPropertyValue("--table-viewport-height");

  test.each([0, 1, 2, 3, 4, 5])(
    "total %i fits at exact full-row equality and falls back immediately below it",
    async (total) => {
      // Empty feedback reserves one body slot instead of collapsing into the header.
      const threshold = 40 + Math.max(1, Math.min(5, total)) * 32;
      const layout = geometry(threshold);
      vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
        Promise.resolve(json(String(input).startsWith("/api/summary?") ? summary : page(total))),
      );
      renderViewportSummary();
      await screen.findByRole("navigation", { name: "Workout pages" });
      await waitFor(() => expect(height()).toBe(`${threshold}px`));
      expect(frame()).not.toHaveAttribute("data-page-fit-fallback");
      expect(frame()).toHaveStyle({ "--table-viewport-rows": "25" });

      layout.resize(threshold - 0.25);
      await waitFor(() => expect(frame()).toHaveAttribute("data-page-fit-fallback"));
      expect(height()).toBe(`${40 + Math.max(1, total) * 32}px`);
      expect(frame().querySelectorAll("tbody tr:not([hidden])")).toHaveLength(total + 1);
      if (total === 0) expect(screen.getByText("No workouts in this date range.")).toBeVisible();

      layout.resize(threshold);
      await waitFor(() => expect(frame()).not.toHaveAttribute("data-page-fit-fallback"));
      expect(height()).toBe(`${threshold}px`);
    },
  );

  test.each([50, 100])(
    "fallback displays preference %i rather than the 25-row visible cap without changing requests",
    async (pageSize) => {
      const layout = geometry(100);
      const fetch = vi
        .spyOn(globalThis, "fetch")
        .mockImplementation((input) =>
          Promise.resolve(
            json(String(input).startsWith("/api/summary?") ? summary : page(130, pageSize)),
          ),
        );
      renderViewportSummary(pageSize);
      const nav = await screen.findByRole("navigation", { name: "Workout pages" });
      await waitFor(() => expect(frame()).toHaveAttribute("data-page-fit-fallback"));
      expect(height()).toBe(`${40 + pageSize * 32}px`);
      expect(frame()).toHaveStyle({ "--table-viewport-fitted-rows": String(pageSize) });
      expect(
        frame().querySelectorAll(".data-table:not(.table-viewport-measure) tbody tr"),
      ).toHaveLength(pageSize);
      expect(nav).toHaveTextContent(`Page 1 of ${Math.ceil(130 / pageSize)}`);
      expect(
        fetch.mock.calls.some(([input]) => String(input).includes(`pageSize=${pageSize}`)),
      ).toBe(true);
      const requests = fetch.mock.calls.length;
      layout.resize(1000);
      await waitFor(() => expect(frame()).not.toHaveAttribute("data-page-fit-fallback"));
      expect(height()).toBe("840px");
      expect(frame()).toHaveStyle({ "--table-viewport-fitted-rows": "25" });
      expect(fetch).toHaveBeenCalledTimes(requests);
    },
  );

  test("counts complete actual row geometry and a horizontal scrollbar at the threshold", async () => {
    const layout = geometry(228, 12, [48, 32, 32, 32, 32]);
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      Promise.resolve(json(String(input).startsWith("/api/summary?") ? summary : page(8))),
    );
    renderViewportSummary();
    await screen.findByRole("navigation", { name: "Workout pages" });
    await waitFor(() => expect(height()).toBe("228px"));
    expect(frame()).not.toHaveAttribute("data-page-fit-fallback");
    layout.resize(227.75);
    await waitFor(() => expect(frame()).toHaveAttribute("data-page-fit-fallback"));
    expect(height()).toBe("324px");
  });

  test("keeps accepted rows, fixed last-page slots, selection, focus and owner scroll through paging and resizing", async () => {
    const layout = geometry(100);
    let release!: (response: Response) => void;
    const requests: URL[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = new URL(String(input), "https://test");
      if (url.pathname === "/api/summary") return Promise.resolve(json(summary));
      requests.push(url);
      return url.searchParams.get("page") === "2"
        ? new Promise<Response>((resolve) => (release = resolve))
        : Promise.resolve(json(page(80, 50)));
    });
    const rootScroll = vi.spyOn(window, "scrollTo");
    renderViewportSummary(50);
    const nav = await screen.findByRole("navigation", { name: "Workout pages" });
    await waitFor(() => expect(height()).toBe("1640px"));
    const table = frame().querySelector(".data-table")!;
    const row = table.querySelector("tbody tr")!;
    const owner = document.querySelector<HTMLElement>("[data-app-scroll]")!;
    const scroll = screen.getByRole("region", { name: "Workout log rows" });
    owner.scrollTop = 500;
    owner.scrollLeft = 21;
    scroll.scrollLeft = 60;
    fireEvent.scroll(owner);
    const next = within(nav).getByRole("button", { name: "Next" });
    next.focus();
    const selection = window.getSelection()!;
    const selected = document.createRange();
    selected.selectNodeContents(row.querySelector(".workout-cell--type")!);
    selection.removeAllRanges();
    selection.addRange(selected);
    fireEvent.click(next);
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(nav).toHaveTextContent("Page 1 of 2");
    expect(table.querySelector("tbody")).toHaveAttribute("inert");
    expect(row).toBe(table.querySelector("tbody tr"));

    layout.resize(1000);
    await waitFor(() => expect(height()).toBe("840px"));
    expect(next).toHaveFocus();
    expect(selection.toString()).toBe("Running");
    expect(owner.scrollTop).toBe(500);
    expect(scroll.scrollLeft).toBe(60);
    expect(
      document
        .querySelector<HTMLElement>("[data-paging-region]")!
        .style.getPropertyValue("--page-table-max-height"),
    ).toBe("1000px");
    layout.resize(100);
    await waitFor(() => expect(height()).toBe("1640px"));
    expect(selection.toString()).toBe("Running");
    act(() => release(json(page(80, 50, 2))));
    await waitFor(() => expect(nav).toHaveTextContent("Page 2 of 2"));
    expect(frame().querySelector(".data-table")).toBe(table);
    expect(table.querySelector("tbody tr")).toBe(row);
    expect(table.querySelectorAll("tbody tr:not([hidden])")).toHaveLength(30);
    expect(table.querySelectorAll("tbody tr[hidden]")).toHaveLength(20);
    expect(height()).toBe("1640px");
    await waitFor(() => expect(owner.scrollTop).toBe(500));
    expect(owner.scrollLeft).toBe(21);
    expect(scroll.scrollLeft).toBe(60);
    expect(rootScroll).not.toHaveBeenCalled();
    expect(
      requests.map((url) => [url.searchParams.get("page"), url.searchParams.get("pageSize")]),
    ).toEqual([
      ["1", "50"],
      ["2", "50"],
    ]);
    selection.removeAllRanges();
  });

  test("rechecks accepted totals on retained reveal and restores fitting after portrait resizing", async () => {
    const layout = geometry(100);
    let total = 80;
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      Promise.resolve(json(String(input).startsWith("/api/summary?") ? summary : page(total, 50))),
    );
    const view = renderViewportSummary(50);
    await screen.findByRole("navigation", { name: "Workout pages" });
    await waitFor(() => expect(height()).toBe("1640px"));
    const table = frame().querySelector(".data-table");
    const mobileCard = document.querySelector<HTMLButtonElement>(
      ".mobile-workout-summary > button",
    )!;
    fireEvent.click(mobileCard);
    expect(mobileCard).toHaveAttribute("aria-expanded", "true");
    view.setActive(false);
    total = 3;
    act(() => view.client.setQueriesData({ queryKey: ["workouts"] }, page(3, 50)));
    layout.resize(135);
    view.setActive(true);
    layout.resize();
    await waitFor(() => expect(frame()).toHaveAttribute("data-page-fit-fallback"));
    await waitFor(() => expect(height()).toBe("136px"));
    expect(frame().querySelector(".data-table")).toBe(table);
    expect(document.querySelectorAll(".mobile-workout")).toHaveLength(3);
    expect(mobileCard).toHaveAttribute("aria-expanded", "true");
    layout.resize(600);
    await waitFor(() => expect(frame()).not.toHaveAttribute("data-page-fit-fallback"));
    expect(height()).toBe("600px");
    expect(mobileCard).toHaveAttribute("aria-expanded", "true");
  });

  test("initial loading transitions into a usable empty fallback and recovers on resize", async () => {
    const layout = geometry(20);
    let release!: (response: Response) => void;
    vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      String(input).startsWith("/api/summary?")
        ? Promise.resolve(json(summary))
        : new Promise<Response>((resolve) => (release = resolve)),
    );
    renderViewportSummary(50);
    expect(
      await screen.findByText("Loading workouts...", {}, { timeout: 2500 }),
    ).toBeInTheDocument();
    expect(frame().querySelector("thead")).toBeInTheDocument();
    act(() => release(json(page(0, 50))));
    await screen.findByText("No workouts in this date range.");
    await waitFor(() => expect(frame()).toHaveAttribute("data-page-fit-fallback"));
    expect(height()).toBe("72px");
    expect(screen.queryByText("Loading workouts...")).toBeNull();
    layout.resize(600);
    await waitFor(() => expect(frame()).not.toHaveAttribute("data-page-fit-fallback"));
    expect(height()).toBe("600px");
  });
});
