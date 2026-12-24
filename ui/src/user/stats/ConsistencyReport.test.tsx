import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, test, vi } from "vitest";
import type {
  ConsistencyGrouping,
  ConsistencyReport,
  Preferences,
  WorkoutType,
} from "../../common/api";
import { RetainedTab } from "../../common/components/RetainedTab";
import { StatsPage } from "./StatsPage";
import { DEFAULT_STATS_STATE, type StatsViewState } from "./statsState";

const preferences: Preferences = {
  theme: "dark",
  units: "imperial",
  timezone: "America/Denver",
  firstWeekday: "monday",
  clockFormat: "12h",
  workoutColumns: ["date", "duration"],
  pageSize: 25,
  customDateRangeLimit: 3,
  recentCustomDateRanges: [],
  coverageDiagnosticsEnabled: false,
  initialized: true,
};
const workoutTypes: WorkoutType[] = [
  { id: "A".repeat(32), key: "running", displayName: "Running" },
  { id: "B".repeat(32), key: "cycling", displayName: "Cycling" },
  { id: "C".repeat(32), key: "cardio_dance", displayName: "Cardio dance" },
];
function report(group: ConsistencyGrouping = "week"): ConsistencyReport {
  return {
    range: { startDate: "2024-01-01", endDate: "2026-12-31", timezone: preferences.timezone },
    groupBy: group,
    firstWeekday: "monday",
    undatedWorkoutCount: 0,
    filterOptions: { types: workoutTypes, distanceTypes: workoutTypes.slice(0, 2) },
    buckets: Array.from({ length: group === "week" ? 156 : 36 }, (_, index) => {
      const date = new Date("2024-01-01T00:00:00Z");
      if (group === "week") date.setUTCDate(1 + index * 7);
      else date.setUTCMonth(index);
      return {
        bucketStart: date.toISOString().slice(0, 10),
        workoutCount: 3,
        activeDays: group === "week" ? index % 8 : (index % 29) + 1,
        duration: index === 2 ? "10000000" : "3600",
        distance: { value: String(10 + (index % 5)), unit: "km" },
        calories: { value: "500", unit: "kcal" },
        longestDuration: "1800",
        longestDistance: { value: "5", unit: "km" },
        highestCalories: { value: "250", unit: "kcal" },
      };
    }),
  };
}

function emptyBucket(bucket: ConsistencyReport["buckets"][number]) {
  return {
    ...bucket,
    workoutCount: 0,
    activeDays: 0,
    duration: "0",
    distance: { value: "0", unit: "km" },
    calories: { value: "0", unit: "kcal" },
    longestDuration: null,
    longestDistance: null,
    highestCalories: null,
  };
}

function gappedReport(group: ConsistencyGrouping): ConsistencyReport {
  const data = report(group);
  const dates =
    group === "week"
      ? ["2026-08-10", "2026-08-17", "2026-08-24", "2026-08-31", "2026-09-07", "2026-09-14"]
      : ["2026-04-01", "2026-05-01", "2026-06-01", "2026-07-01", "2026-08-01", "2026-09-01"];
  data.buckets = dates.map((bucketStart, index) => {
    const bucket = {
      ...data.buckets[index],
      bucketStart,
      activeDays: group === "month" && index === 0 ? 30 : 2,
    };
    if (index % 2) return emptyBucket(bucket);
    if (index === 4)
      return {
        ...bucket,
        duration: "0",
        distance: { value: "0", unit: "km" },
        calories: null,
        highestCalories: null,
      };
    return bucket;
  });
  return data;
}
function setup(intercept?: (url: URL) => Promise<Response> | Response | undefined) {
  const requests: URL[] = [];
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
    const url = new URL(String(input), "https://test");
    requests.push(url);
    const custom = intercept?.(url);
    if (custom) return Promise.resolve(custom);
    if (url.pathname === "/api/stats/consistency")
      return Promise.resolve(
        Response.json(report((url.searchParams.get("groupBy") ?? "week") as ConsistencyGrouping)),
      );
    if (url.pathname === "/api/stats/report-scopes")
      return Promise.resolve(
        Response.json(
          {
            id: "A".repeat(32),
            dataGeneration: 1,
            coverageDisplayRevision: 1,
            coverageDisplayPolicy: "test",
            expiresAt: new Date(Date.now() + 3600000).toISOString(),
            range: report().range,
          },
          { status: 201 },
        ),
      );
    if (url.pathname.endsWith("/new-coverage"))
      return Promise.resolve(
        Response.json({
          scope: {
            id: "A".repeat(32),
            dataGeneration: 1,
            coverageDisplayRevision: 1,
            coverageDisplayPolicy: "test",
            expiresAt: new Date(Date.now() + 3600000).toISOString(),
            range: report().range,
          },
          groupBy: "month",
          items: [],
          pagination: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 },
        }),
      );
    if (url.pathname.includes("/report-scopes/"))
      return Promise.resolve(new Response(null, { status: 204 }));
    throw new Error("Unexpected " + url.pathname);
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity, refetchOnWindowFocus: false } },
  });
  function Harness() {
    const [state, setState] = useState<StatsViewState>(DEFAULT_STATS_STATE);
    const [active, setActive] = useState(true);
    const [range, setRange] = useState<"all-time" | "last-7-days">("all-time");
    return (
      <QueryClientProvider client={client}>
        <button onClick={() => setActive(!active)}>
          {active ? "Leave Stats" : "Return to Stats"}
        </button>
        <button onClick={() => setRange("last-7-days")}>Change range</button>
        <RetainedTab id="/stats" active={active}>
          <StatsPage
            accountKey="fixture-session"
            preferences={preferences}
            csrfToken="test"
            dateRange={range}
            onDateRangeSelected={() => undefined}
            onRecentDateRangesSaved={() => undefined}
            state={state}
            onStateChange={setState}
            pollingIntervalSeconds={30}
          />
        </RetainedTab>
      </QueryClientProvider>
    );
  }
  const view = render(<Harness />);
  return { ...view, requests, fetch, client, user: userEvent.setup() };
}

describe("Consistency report", () => {
  async function openTypes(user: ReturnType<typeof userEvent.setup>, label: RegExp) {
    const header = await screen.findByRole("button", { name: label });
    header.focus();
    await user.keyboard("{ArrowDown}");
    return screen.getByRole("dialog", { name: "Aggregate by workout types" });
  }

  test("chart Apply requires at least one current type and cannot send an empty selection", async () => {
    const { user, requests } = setup();
    const picker = await openTypes(user, /^Distance covered per week/);
    const apply = within(picker).getByRole("button", { name: "Apply" });
    expect(apply).toBeEnabled();
    await user.click(within(picker).getByRole("button", { name: "None" }));
    expect(apply).toBeDisabled();
    await user.click(apply);
    expect(picker).toBeInTheDocument();
    expect(requests.filter((url) => url.searchParams.has("typeIds"))).toHaveLength(0);
    const running = within(picker).getByRole("checkbox", { name: "Running" });
    await user.click(running);
    expect(apply).toBeEnabled();
    await user.click(running);
    expect(apply).toBeDisabled();
    await user.click(within(picker).getByRole("button", { name: "All" }));
    expect(apply).toBeEnabled();
    await user.click(within(picker).getByRole("checkbox", { name: "Cycling" }));
    await user.click(apply);
    await waitFor(() =>
      expect(
        requests.some(
          (url) => url.searchParams.get("typeIds") === JSON.stringify([workoutTypes[0].id]),
        ),
      ).toBe(true),
    );
    expect(requests.some((url) => url.searchParams.get("typeIds") === "[]")).toBe(false);
  });

  test("a chart without available types cannot apply an empty draft", async () => {
    const empty = report();
    empty.buckets = [];
    empty.filterOptions = { types: [], distanceTypes: [] };
    const { user, requests } = setup(() => Response.json(empty));
    const picker = await openTypes(user, /^Distance covered per week/);
    expect(within(picker).getByRole("button", { name: "Apply" })).toBeDisabled();
    await user.click(within(picker).getByRole("button", { name: "Cancel" }));
    expect(requests.some((url) => url.searchParams.has("typeIds"))).toBe(false);
  });

  test("distance choices use eligible types while other charts include every in-range type", async () => {
    const { user, requests } = setup();
    let picker = await openTypes(user, /^Distance covered per week/);
    expect(
      within(picker)
        .getAllByRole("checkbox")
        .map((node) => node.closest("label")?.textContent?.replace("\u2713", "")),
    ).toEqual(["Running", "Cycling"]);
    expect(
      within(picker).queryByRole("checkbox", { name: "Cardio dance" }),
    ).not.toBeInTheDocument();
    await user.click(within(picker).getByRole("button", { name: "Cancel" }));
    picker = await openTypes(user, /^Calories burned per week/);
    expect(within(picker).getByRole("checkbox", { name: "Cardio dance" })).toBeChecked();
    expect(within(picker).getByRole("button", { name: "None" })).toBeInTheDocument();
    await user.click(within(picker).getByRole("checkbox", { name: "Running" }));
    await user.click(within(picker).getByRole("button", { name: "Cancel" }));
    expect(requests.filter((url) => url.searchParams.has("typeIds"))).toHaveLength(0);
  });

  test("per-chart selections survive grouping, collapse and retained tabs, and reset with the date range", async () => {
    const { user, requests } = setup();
    let picker = await openTypes(user, /^Distance covered per week/);
    await user.click(within(picker).getByRole("checkbox", { name: "Cycling" }));
    await user.click(within(picker).getByRole("button", { name: "Apply" }));
    await waitFor(() =>
      expect(
        requests.some(
          (url) => url.searchParams.get("typeIds") === JSON.stringify([workoutTypes[0].id]),
        ),
      ).toBe(true),
    );
    picker = await openTypes(user, /^Calories burned per week/);
    await user.click(within(picker).getByRole("button", { name: "None" }));
    await user.click(within(picker).getByRole("checkbox", { name: "Cardio dance" }));
    await user.click(within(picker).getByRole("button", { name: "Apply" }));
    await waitFor(() =>
      expect(
        requests.some(
          (url) => url.searchParams.get("typeIds") === JSON.stringify([workoutTypes[2].id]),
        ),
      ).toBe(true),
    );
    expect(document.querySelectorAll(".consistency-filter-indicator")).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Month" }));
    for (const item of [workoutTypes[0], workoutTypes[2]])
      await waitFor(() =>
        expect(
          requests.some(
            (url) =>
              url.searchParams.get("groupBy") === "month" &&
              url.searchParams.get("typeIds") === JSON.stringify([item.id]),
          ),
        ).toBe(true),
      );
    await user.click(screen.getByRole("button", { name: /^Distance covered per month/ }));
    await user.click(screen.getByRole("button", { name: /^Distance covered per month/ }));
    await user.click(screen.getByRole("button", { name: "Leave Stats" }));
    await user.click(screen.getByRole("button", { name: "Return to Stats" }));
    picker = await openTypes(user, /^Distance covered per month/);
    expect(within(picker).getByRole("checkbox", { name: "Running" })).toBeChecked();
    expect(within(picker).getByRole("checkbox", { name: "Cycling" })).not.toBeChecked();
    await user.click(within(picker).getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Change range" }));
    await waitFor(() =>
      expect(document.querySelectorAll(".consistency-filter-indicator")).toHaveLength(0),
    );
    picker = await openTypes(user, /^Distance covered per month/);
    for (const checkbox of within(picker).getAllByRole("checkbox")) expect(checkbox).toBeChecked();
    expect(
      requests
        .filter((url) => url.searchParams.get("dateRangeEnum") === "last-7-days")
        .every((url) => !url.searchParams.has("typeIds")),
    ).toBe(true);
  });

  test("only title text owns the shared hold, and a closed section has neither help nor a hold action", async () => {
    const { user } = setup();
    const header = await screen.findByRole("button", { name: "Distance covered per week" });
    const title = header.querySelector(".consistency-filter-title")!;
    vi.useFakeTimers();
    fireEvent(header, new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
    act(() => vi.advanceTimersByTime(500));
    expect(
      screen.queryByRole("dialog", { name: "Aggregate by workout types" }),
    ).not.toBeInTheDocument();
    fireEvent(title, new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
    act(() => vi.advanceTimersByTime(499));
    expect(
      screen.queryByRole("dialog", { name: "Aggregate by workout types" }),
    ).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByRole("dialog", { name: "Aggregate by workout types" })).toBeInTheDocument();
    fireEvent.mouseDown(header);
    fireEvent.click(header);
    expect(header).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(header);
    expect(header).toHaveAttribute("aria-expanded", "false");
    expect(title.closest(".tooltip")?.querySelector(".tooltip-trigger")).not.toHaveAttribute(
      "aria-describedby",
    );
    fireEvent(title, new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
    act(() => vi.advanceTimersByTime(750));
    expect(
      screen.queryByRole("dialog", { name: "Aggregate by workout types" }),
    ).not.toBeInTheDocument();
    vi.useRealTimers();
    await user.click(header);
    const picker = await openTypes(user, /^Distance covered per week/);
    expect(picker).toBeInTheDocument();
  });

  test("restoring All omits the filter and a late filtered reply cannot replace unfiltered values", async () => {
    let resolve!: (response: Response) => void;
    const pending = new Promise<Response>((done) => {
      resolve = done;
    });
    const { user } = setup((url) => (url.searchParams.has("typeIds") ? pending : undefined));
    let picker = await openTypes(user, /^Distance covered per week/);
    await user.click(within(picker).getByRole("checkbox", { name: "Cycling" }));
    await user.click(within(picker).getByRole("button", { name: "Apply" }));
    picker = await openTypes(user, /^Distance covered per week/);
    await user.click(within(picker).getByRole("button", { name: "All" }));
    await user.click(within(picker).getByRole("button", { name: "Apply" }));
    const filtered = report();
    filtered.buckets = filtered.buckets.map((bucket) => ({
      ...bucket,
      distance: { value: "9999", unit: "km" },
    }));
    await act(async () => resolve(Response.json(filtered)));
    expect(
      screen
        .getByRole("button", { name: "Distance covered per week" })
        .querySelector(".filter-icon"),
    ).toBeNull();
    expect(
      screen.getByRole("group", { name: "Distance covered per week" }).textContent,
    ).not.toContain("6,213");
  });

  test.each(["title", "empty header", "chevron", "another chart"])(
    "clicking %s dismisses a picker without toggling a section or applying its draft",
    async (target) => {
      const { user, requests } = setup();
      const picker = await openTypes(user, /^Distance covered per week/);
      const header = screen.getByRole("button", { name: "Distance covered per week" });
      const other = screen.getByRole("button", { name: "Calories burned per week" });
      await user.click(within(picker).getByRole("checkbox", { name: "Cycling" }));
      const clickTarget =
        target === "title"
          ? header.querySelector(".consistency-filter-title")!
          : target === "chevron"
            ? header.querySelector(".disclosure-chevron path")!
            : target === "another chart"
              ? other
              : header;
      await user.click(clickTarget);
      expect(
        screen.queryByRole("dialog", { name: "Aggregate by workout types" }),
      ).not.toBeInTheDocument();
      expect(header).toHaveAttribute("aria-expanded", "true");
      expect(other).toHaveAttribute("aria-expanded", "true");
      expect(requests.filter((url) => url.searchParams.has("typeIds"))).toHaveLength(0);
      const reopened = await openTypes(user, /^Distance covered per week/);
      expect(within(reopened).getByRole("checkbox", { name: "Cycling" })).toBeChecked();
      await user.click(within(reopened).getByRole("button", { name: "Cancel" }));
      await user.click(clickTarget);
      expect(target === "another chart" ? other : header).toHaveAttribute("aria-expanded", "false");
    },
  );

  function mockChartLayout() {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains("consistency-chart-scroll") ? 600 : 0;
    });
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains("consistency-chart-scroll")
        ? Number.parseFloat(
            (this.querySelector(".consistency-chart-canvas") as HTMLElement)?.style.width || "600",
          )
        : 0;
    });
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      return new DOMRect(0, 0, this.classList.contains("consistency-date-measure") ? 64 : 0, 0);
    });
  }
  function pointer(element: Element, type: string, x: number, pointerType = "mouse", y = 100) {
    const event = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      button: 0,
      buttons: type === "pointerup" ? 0 : 1,
      clientX: x,
      clientY: y,
    });
    Object.defineProperties(event, {
      pointerId: { value: 1 },
      pointerType: { value: pointerType },
    });
    fireEvent(element, event);
    return event;
  }
  function touch(
    element: Element,
    type: string,
    points: { identifier: number; clientX: number; clientY: number }[],
  ) {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "touches", { value: points });
    fireEvent(element, event);
    return event;
  }
  test.each(["week", "month"] as const)(
    "aligns all %s charts at the last workout and replaces internal gaps with markers",
    async (group) => {
      mockChartLayout();
      const responses: ConsistencyReport[] = [];
      const { user } = setup((url) => {
        if (url.pathname !== "/api/stats/consistency") return;
        const data = gappedReport(
          (url.searchParams.get("groupBy") ?? "week") as ConsistencyGrouping,
        );
        responses.push(data);
        return Response.json(data);
      });
      await screen.findByRole("group", { name: "Active days per week" });
      if (group === "month") await user.click(screen.getByRole("button", { name: "Month" }));
      await screen.findByRole("group", { name: `Active days per ${group}` });
      const period = group === "week" ? "Week of 8/31/2026" : "July 2026";
      for (const chart of document.querySelectorAll<HTMLElement>(".consistency-chart")) {
        expect(
          [...chart.querySelectorAll(".consistency-bar-slot")].map((node) =>
            node.getAttribute("data-consistency-index"),
          ),
        ).toEqual(["0", "1", "2", "3", "4"]);
        expect(chart.querySelectorAll(".consistency-empty-marker")).toHaveLength(2);
        const target = chart.querySelector<HTMLElement>(
          "[data-consistency-index='3'] .consistency-bar-target",
        )!;
        expect(target).toHaveClass("is-empty");
        expect(
          target.querySelector(".consistency-bar-fill, .consistency-bar-cap"),
        ).not.toBeInTheDocument();
        expect(
          within(target).getByRole("img", { name: `${period} — No workouts` }),
        ).toBeInTheDocument();
        expect(
          chart.querySelector("[data-consistency-index='4'] .consistency-bar-target"),
        ).not.toHaveClass("is-empty");
        expect(chart.querySelector("[data-consistency-index='5']")).not.toBeInTheDocument();
      }
      const calories = screen.getByRole("group", { name: `Calories burned per ${group}` });
      expect(
        calories.querySelector("[data-consistency-index='4'] .consistency-bar-target"),
      ).toHaveClass("is-missing");
      expect(
        calories.querySelector("[data-consistency-index='4'] .consistency-bar-key"),
      ).toHaveAccessibleName(/n\/a$/);
      expect(document.querySelectorAll(".consistency-perfect-star")).toHaveLength(
        group === "month" ? 1 : 0,
      );
      expect(responses.every((data) => data.buckets.length === 6)).toBe(true);
    },
  );
  test("the week containing the final imported workout is the final slot in every chart", async () => {
    mockChartLayout();
    setup((url) => {
      if (url.pathname !== "/api/stats/consistency") return;
      const data = gappedReport("week");
      data.buckets = data.buckets.map((bucket, index) =>
        index > 2 ? emptyBucket(bucket) : bucket,
      );
      return Response.json(data);
    });
    await screen.findByRole("group", { name: "Active days per week" });
    for (const chart of document.querySelectorAll(".consistency-chart")) {
      const labels = [...chart.querySelectorAll(".consistency-x-label")].map(
        (node) => node.textContent,
      );
      expect(labels).toEqual(["8/10/26", "8/17/26", "8/24/26"]);
    }
    const chart = screen.getByRole("group", { name: "Active days per week" });
    const empty = within(chart).getByRole("img", { name: "Week of 8/17/2026 — No workouts" });
    fireEvent.focus(empty);
    fireEvent.keyDown(empty, { key: "ArrowRight" });
    await waitFor(() =>
      expect(
        chart.querySelector("[data-consistency-index='2'] .consistency-bar-key"),
      ).toHaveFocus(),
    );
    fireEvent.keyDown(document.activeElement!, { key: "Home" });
    await waitFor(() =>
      expect(
        chart.querySelector("[data-consistency-index='0'] .consistency-bar-key"),
      ).toHaveFocus(),
    );
    fireEvent.keyDown(document.activeElement!, { key: "End" });
    await waitFor(() =>
      expect(
        chart.querySelector("[data-consistency-index='2'] .consistency-bar-key"),
      ).toHaveFocus(),
    );
  });
  test("a wholly empty range has no chart slivers or markers and retains the undated-workout notice", async () => {
    setup((url) => {
      if (url.pathname !== "/api/stats/consistency") return;
      const data = report();
      data.buckets = data.buckets.map(emptyBucket);
      data.undatedWorkoutCount = 2;
      return Response.json(data);
    });
    expect(await screen.findAllByText("No workouts in this date range.")).toHaveLength(7);
    expect(
      document.querySelector(".consistency-bar-slot, .consistency-empty-marker"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText("2 workouts without a recorded local date are excluded."),
    ).toBeVisible();
  });
  test("starts every chart at the final period and returns there after changing grouping", async () => {
    mockChartLayout();
    const { user } = setup();
    await screen.findByRole("group", { name: "Active days per week" });
    await waitFor(() => {
      for (const node of document.querySelectorAll<HTMLElement>(".consistency-chart-scroll"))
        expect(node.scrollLeft).toBe(node.scrollWidth - node.clientWidth);
    });
    const pane = document.querySelector<HTMLElement>(".consistency-chart-scroll")!;
    pane.scrollLeft = 500;
    fireEvent.scroll(pane);
    await user.click(screen.getByRole("button", { name: "Month" }));
    await screen.findByRole("group", { name: "Active days per month" });
    await waitFor(() => {
      for (const node of document.querySelectorAll<HTMLElement>(".consistency-chart-scroll"))
        expect(node.scrollLeft).toBe(node.scrollWidth - node.clientWidth);
    });
  });
  test("locks horizontal positions across charts and awards only perfect-month active-day bars", async () => {
    mockChartLayout();
    const { user } = setup((url) => {
      if (url.pathname !== "/api/stats/consistency") return;
      const result = report((url.searchParams.get("groupBy") ?? "week") as ConsistencyGrouping);
      if (result.groupBy === "month") {
        result.buckets[0].activeDays = 31;
        result.buckets[1].activeDays = 29;
        result.buckets[2].activeDays = 30;
        result.buckets[3].activeDays = 30;
      }
      return Response.json(result);
    });
    await screen.findByRole("group", { name: "Active days per week" });
    const panes = [...document.querySelectorAll<HTMLElement>(".consistency-chart-scroll")];
    panes[2].scrollLeft = 500;
    fireEvent.scroll(panes[2]);
    await waitFor(() => expect(panes.every((pane) => pane.scrollLeft === 500)).toBe(true));
    expect(document.querySelector(".consistency-perfect-star")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Month" }));
    await screen.findByRole("group", { name: "Active days per month" });
    const monthPanes = [...document.querySelectorAll<HTMLElement>(".consistency-chart-scroll")];
    monthPanes[0].scrollLeft = 0;
    fireEvent.scroll(monthPanes[0]);
    await waitFor(() =>
      expect(document.querySelectorAll(".consistency-perfect-star")).toHaveLength(3),
    );
    const gradients = new Set<string>();
    for (const star of document.querySelectorAll(".consistency-perfect-star")) {
      expect(star.tagName.toLowerCase()).toBe("svg");
      expect(star).toHaveAttribute("aria-hidden", "true");
      expect(star).toHaveAttribute("focusable", "false");
      expect(star.textContent).toBe("");
      const gradient = star.querySelector("linearGradient")!;
      gradients.add(gradient.id);
      expect(star.querySelector("path")).toHaveAttribute("fill", `url(#${gradient.id})`);
      expect(
        new Set(
          [...gradient.querySelectorAll("stop")].map((stop) => stop.getAttribute("stop-color")),
        ).size,
      ).toBeGreaterThan(2);
    }
    expect(gradients.size).toBe(3);
    expect(
      document.querySelectorAll(".consistency-section:not(:first-child) .consistency-perfect-star"),
    ).toHaveLength(0);
  });
  test("drags the timeline, cancels on blur and retains a user's pan across tab returns", async () => {
    mockChartLayout();
    const { user } = setup();
    await screen.findByRole("group", { name: "Active days per week" });
    const pane = document.querySelector<HTMLElement>(".consistency-chart-scroll")!;
    await waitFor(() => expect(pane.scrollLeft).toBeGreaterThan(0));
    const end = pane.scrollLeft;
    pointer(pane, "pointerdown", 200);
    pointer(pane, "pointermove", 280);
    expect(pane.scrollLeft).toBe(end - 80);
    expect(pane).toHaveClass("is-dragging");
    pointer(pane, "pointerup", 280);
    expect(pane).not.toHaveClass("is-dragging");
    pointer(pane, "pointerdown", 200);
    pointer(pane, "pointermove", 240);
    fireEvent(window, new Event("blur"));
    expect(pane).not.toHaveClass("is-dragging");
    const saved = pane.scrollLeft;
    await user.click(screen.getByRole("button", { name: "Leave Stats" }));
    await user.click(screen.getByRole("button", { name: "Return to Stats" }));
    expect(pane.scrollLeft).toBe(saved);
  });
  test("claims horizontal touch movement and advances every chart in the same event, leaving vertical/pinch gestures native", async () => {
    mockChartLayout();
    setup();
    await screen.findByRole("group", { name: "Active days per week" });
    const panes = [...document.querySelectorAll<HTMLElement>(".consistency-chart-scroll")];
    const pane = panes[0];
    await waitFor(() => expect(pane.scrollLeft).toBeGreaterThan(0));
    const end = pane.scrollLeft;
    Object.defineProperty(pane, "setPointerCapture", { value: vi.fn(), configurable: true });
    const start = pointer(pane, "pointerdown", 200, "touch");
    expect(start.defaultPrevented).toBe(false);
    expect(pane.setPointerCapture).not.toHaveBeenCalled();
    expect(
      touch(pane, "touchstart", [{ identifier: 1, clientX: 200, clientY: 100 }]).defaultPrevented,
    ).toBe(false);
    const move = touch(pane, "touchmove", [{ identifier: 1, clientX: 280, clientY: 100 }]);
    expect(move.defaultPrevented).toBe(true);
    expect(panes.every((node) => node.scrollLeft === end - 80)).toBe(true);
    touch(pane, "touchend", []);
    expect(pane).not.toHaveClass("is-dragging");
    const next = panes[2];
    touch(next, "touchstart", [{ identifier: 1, clientX: 200, clientY: 100 }]);
    expect(
      touch(next, "touchmove", [{ identifier: 1, clientX: 202, clientY: 150 }]).defaultPrevented,
    ).toBe(false);
    expect(panes.every((node) => node.scrollLeft === end - 80)).toBe(true);
    touch(next, "touchstart", [{ identifier: 1, clientX: 200, clientY: 100 }]);
    expect(
      touch(next, "touchmove", [
        { identifier: 1, clientX: 240, clientY: 100 },
        { identifier: 2, clientX: 300, clientY: 100 },
      ]).defaultPrevented,
    ).toBe(false);
    expect(panes.every((node) => node.scrollLeft === end - 80)).toBe(true);
  });
  test.each(["week", "month"] as const)(
    "claims the first subthreshold horizontal move when switching %s chart sources",
    async (group) => {
      mockChartLayout();
      const { user } = setup();
      await screen.findByRole("group", { name: "Active days per week" });
      if (group === "month") {
        await user.click(screen.getByRole("button", { name: "Month" }));
        await screen.findByRole("group", { name: "Active days per month" });
      }
      const panes = [...document.querySelectorAll<HTMLElement>(".consistency-chart-scroll")];
      await waitFor(() => expect(panes[0].scrollLeft).toBeGreaterThan(500));
      panes[0].scrollLeft -= 500;
      fireEvent.scroll(panes[0]);
      for (const [index, source] of [0, 1, 2, 0, 6, 4].entries()) {
        const pane = panes[source],
          before = pane.scrollLeft,
          direction = index % 2 ? 1 : -1;
        touch(pane, "touchstart", [{ identifier: index, clientX: 200, clientY: 100 }]);
        const first = touch(pane, "touchmove", [
          { identifier: index, clientX: 200 + direction * 3, clientY: 100.5 },
        ]);
        expect(first.defaultPrevented).toBe(true);
        expect(pane).not.toHaveClass("is-dragging");
        expect(panes.every((node) => node.scrollLeft === before)).toBe(true);
        touch(pane, "touchmove", [
          { identifier: index, clientX: 200 + direction * 80, clientY: 102 },
        ]);
        expect(panes.every((node) => node.scrollLeft === before - direction * 80)).toBe(true);
        expect(pane).toHaveClass("is-dragging");
        touch(pane, "touchend", []);
        expect(pane).not.toHaveClass("is-dragging");
      }
    },
  );
  test("leaves initial vertical jitter native and does not turn tiny horizontal jitter into a drag", async () => {
    mockChartLayout();
    setup();
    await screen.findByRole("group", { name: "Active days per week" });
    const pane = document.querySelector<HTMLElement>(".consistency-chart-scroll")!;
    await waitFor(() => expect(pane.scrollLeft).toBeGreaterThan(0));
    const before = pane.scrollLeft;
    touch(pane, "touchstart", [{ identifier: 1, clientX: 200, clientY: 100 }]);
    for (const y of [103, 150]) {
      expect(
        touch(pane, "touchmove", [{ identifier: 1, clientX: 200.5, clientY: y }]).defaultPrevented,
      ).toBe(false);
    }
    touch(pane, "touchend", []);
    touch(pane, "touchstart", [{ identifier: 2, clientX: 200, clientY: 100 }]);
    touch(pane, "touchmove", [{ identifier: 2, clientX: 203, clientY: 100 }]);
    expect(pane.scrollLeft).toBe(before);
    expect(pane).not.toHaveClass("is-dragging");
    touch(pane, "touchend", []);
    expect(fireEvent.click(pane)).toBe(true);
  });
  test("keeps the touch-start bar mounted through virtualization until the gesture ends", async () => {
    mockChartLayout();
    setup();
    await screen.findByRole("group", { name: "Active days per week" });
    const pane = document.querySelector<HTMLElement>(".consistency-chart-scroll")!;
    await waitFor(() => expect(pane.scrollLeft).toBeGreaterThan(0));
    const bar = pane.querySelector<HTMLElement>(
      '[data-consistency-index="154"] .consistency-bar-key',
    )!;
    expect(bar).toBeInTheDocument();
    touch(bar, "touchstart", [{ identifier: 1, clientX: 200, clientY: 100 }]);
    touch(bar, "touchmove", [{ identifier: 1, clientX: 1600, clientY: 100 }]);
    expect(bar).toBeInTheDocument();
    touch(bar, "touchend", []);
    await waitFor(() => expect(bar).not.toBeInTheDocument());
  });
  test("short drags reuse the pre-rendered runway instead of rebuilding it at each bar boundary", async () => {
    mockChartLayout();
    setup();
    await screen.findByRole("group", { name: "Active days per week" });
    const pane = document.querySelector<HTMLElement>(".consistency-chart-scroll")!;
    await waitFor(() => expect(pane.scrollLeft).toBeGreaterThan(0));
    const nodes = [...pane.querySelectorAll(".consistency-bar-slot")];
    const before = pane.scrollLeft;
    touch(pane, "touchstart", [{ identifier: 1, clientX: 200, clientY: 100 }]);
    touch(pane, "touchmove", [{ identifier: 1, clientX: 400, clientY: 100 }]);
    expect(pane.scrollLeft).toBe(before - 200);
    const after = [...pane.querySelectorAll(".consistency-bar-slot")];
    expect(after.length).toBe(nodes.length);
    expect(after.every((node, index) => node === nodes[index])).toBe(true);
    touch(pane, "touchend", []);
  });
  test("moves horizontal wheel/trackpad input as one sheet without taking vertical scrolling or browser zoom", async () => {
    mockChartLayout();
    setup();
    await screen.findByRole("group", { name: "Active days per week" });
    const panes = [...document.querySelectorAll<HTMLElement>(".consistency-chart-scroll")],
      pane = panes[0];
    await waitFor(() => expect(pane.scrollLeft).toBeGreaterThan(0));
    const end = pane.scrollLeft;
    const horizontal = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaX: -120 });
    fireEvent(pane, horizontal);
    expect(horizontal.defaultPrevented).toBe(true);
    expect(panes.every((node) => node.scrollLeft === end - 120)).toBe(true);
    for (const options of [{ deltaY: 80 }, { deltaX: -80, ctrlKey: true }]) {
      const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, ...options });
      fireEvent(pane, event);
      expect(event.defaultPrevented).toBe(false);
      expect(panes.every((node) => node.scrollLeft === end - 120)).toBe(true);
    }
  });
  test("is the first/default report and opens seven sections without preparing Coverage", async () => {
    const { requests } = setup();
    await screen.findByRole("group", { name: "Active days per week" });
    const navigation = screen.getByRole("navigation", { name: "Reports" }),
      links = within(navigation)
        .getAllByRole("button")
        .filter((button) => button.parentElement === navigation);
    expect(links.map((link) => link.textContent)).toEqual(["Consistency", "New coverage"]);
    expect(links[0]).toHaveAttribute("aria-current", "page");
    expect(
      within(document.querySelector(".consistency-report") as HTMLElement).getAllByRole("button", {
        expanded: true,
      }),
    ).toHaveLength(7);
    expect(screen.getByRole("button", { name: "Week", pressed: true })).toBeInTheDocument();
    expect(requests.filter((url) => url.pathname === "/api/stats/report-scopes")).toHaveLength(0);
    expect(document.querySelectorAll(".consistency-chart")).toHaveLength(7);
    expect(document.querySelectorAll(".consistency-bar-slot").length).toBeLessThan(250);
    expect(
      [
        ...document
          .querySelectorAll(".consistency-chart")[0]
          .querySelectorAll(".consistency-axis-plot > span"),
      ].map((node) => node.textContent),
    ).toEqual(["2", "4", "6"]);
    expect(
      document.querySelector(".consistency-chart [data-consistency-index='155']"),
    ).toBeInTheDocument();
  });
  test("collapses independently, uses Open all only when all closed, and retains chart nodes", async () => {
    const { user } = setup();
    await screen.findByRole("group", { name: "Active days per week" });
    const chart = document.querySelector(".consistency-chart");
    await user.click(screen.getByRole("button", { name: "Active days per week" }));
    expect(chart).not.toBeVisible();
    expect(screen.getByRole("button", { name: "Close all sections" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close all sections" }));
    expect(
      within(document.querySelector(".consistency-report") as HTMLElement).getAllByRole("button", {
        expanded: false,
      }),
    ).toHaveLength(7);
    await user.click(screen.getByRole("button", { name: "Open all sections" }));
    expect(chart).toBeVisible();
    expect(document.querySelector(".consistency-chart")).toBe(chart);
  });
  test("W/M switch grouping, preserve collapsed sections and obey editing/modifier guards", async () => {
    const { user, requests } = setup();
    await screen.findByRole("group", { name: "Active days per week" });
    await user.click(screen.getByRole("button", { name: "Distance covered per week" }));
    fireEvent.keyDown(document, { key: "M" });
    await screen.findByRole("group", { name: "Active days per month" });
    expect(screen.getByRole("button", { name: "Month", pressed: true })).toBeInTheDocument();
    const monthButton = screen.getByRole("button", { name: "Month", pressed: true });
    const browserBack = new KeyboardEvent("keydown", {
      key: "ArrowLeft",
      altKey: true,
      bubbles: true,
      cancelable: true,
    });
    fireEvent(monthButton, browserBack);
    expect(browserBack.defaultPrevented).toBe(false);
    expect(monthButton).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Distance covered per month" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(
      [
        ...document
          .querySelectorAll(".consistency-chart")[0]
          .querySelectorAll(".consistency-axis-plot > span"),
      ].map((node) => node.textContent),
    ).toEqual(["7", "14", "21", "28"]);
    const count = requests.length;
    fireEvent.keyDown(document, { key: "w", ctrlKey: true });
    expect(requests).toHaveLength(count);
    const input = document.createElement("input");
    document.body.append(input);
    input.focus();
    fireEvent.keyDown(input, { key: "w" });
    expect(screen.getByRole("button", { name: "Month", pressed: true })).toBeInTheDocument();
    input.remove();
    fireEvent.keyDown(document, { key: "w" });
    await screen.findByRole("group", { name: "Active days per week" });
  });
  test("retains prior grouping at full opacity until a compatible replacement arrives", async () => {
    let release!: (response: Response) => void;
    const { user } = setup((url) =>
      url.searchParams.get("groupBy") === "month"
        ? new Promise<Response>((resolve) => (release = resolve))
        : undefined,
    );
    await screen.findByRole("group", { name: "Active days per week" });
    const chart = document.querySelector(".consistency-chart"),
      bar = document.querySelector(".consistency-bar-slot");
    await user.click(screen.getByRole("button", { name: "Month" }));
    expect(screen.getByRole("group", { name: "Active days per week" })).toBeInTheDocument();
    expect(document.querySelector(".consistency-chart")).toBe(chart);
    expect(document.querySelector(".consistency-bar-slot")).toBe(bar);
    await act(async () => release(Response.json(report("month"))));
    await screen.findByRole("group", { name: "Active days per month" });
  });
  test("clears incompatible range pixels and ignores an aborted old response", async () => {
    let release!: (response: Response) => void;
    const { user } = setup((url) =>
      url.searchParams.get("dateRangeEnum") === "last-7-days"
        ? new Promise<Response>((resolve) => (release = resolve))
        : undefined,
    );
    await screen.findByRole("group", { name: "Active days per week" });
    await user.click(screen.getByRole("button", { name: "Change range" }));
    expect(document.querySelectorAll(".consistency-bar-slot")).toHaveLength(0);
    expect(screen.getAllByText("Loading chart...")).toHaveLength(7);
    await act(async () => release(Response.json(report())));
    await screen.findByRole("group", { name: "Active days per week" });
  });
  test("uses one keyboard stop per chart and can explore the complete virtual timeline", async () => {
    setup();
    const chart = await screen.findByRole("group", { name: "Active days per week" });
    const first = within(chart).getAllByRole("img")[0];
    first.focus();
    fireEvent.keyDown(first, { key: "End" });
    await waitFor(() =>
      expect(document.activeElement?.closest("[data-consistency-index]")).toHaveAttribute(
        "data-consistency-index",
        "155",
      ),
    );
    expect(chart.querySelectorAll(".consistency-bar-key[tabindex='0']")).toHaveLength(1);
    expect(chart.querySelectorAll(".consistency-bar-slot").length).toBeLessThan(20);
  });
  test("preserves report selection, grouping and collapse state across retained tab returns", async () => {
    const { user } = setup();
    await screen.findByRole("group", { name: "Active days per week" });
    await user.click(screen.getByRole("button", { name: "Month" }));
    await screen.findByRole("group", { name: "Active days per month" });
    await user.click(screen.getByRole("button", { name: "Active days per month" }));
    await user.click(screen.getByRole("button", { name: "Leave Stats" }));
    await user.click(screen.getByRole("button", { name: "Return to Stats" }));
    expect(screen.getByRole("button", { name: "Month", pressed: true })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Active days per month" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });
});
