import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type {
  DateRangePreference,
  NewCoverageBucket,
  NewCoverageVisit,
  Preferences,
  StatsReportScope,
} from "../../common/api";
import type { DateFormat } from "../../common/date";
import { LONG_PRESS_DELAY } from "../../common/interaction";
import { StatsPage, statsBucketLabel, type StatsMapTarget } from "./StatsPage";
import { DEFAULT_STATS_STATE, type StatsViewState } from "./statsState";

const preferences: Preferences = {
  theme: "dark",
  units: "imperial",
  timezone: "America/Denver",
  firstWeekday: "monday",
  clockFormat: "12h",
  workoutColumns: ["date", "distance"],
  pageSize: 25,
  customDateRangeLimit: 3,
  recentCustomDateRanges: ["2025-01-01/2025-12-31"],
  initialized: true,
  coverageDiagnosticsEnabled: false,
  dateRange: "last-30-days",
};
const initialRange = "2024-03-25/2026-11-30";
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": status >= 400 ? "application/problem+json" : "application/json" },
  });

function mockReports(
  intercept?: (url: URL, init?: RequestInit) => Response | Promise<Response> | undefined,
) {
  const scopes = new Map<string, StatsReportScope>();
  let sequence = 0;
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(String(input), "https://example.test");
    const override = intercept?.(url, init);
    if (override) return override;
    if (url.pathname === "/api/me/preferences") {
      const { dateRange } = JSON.parse(String(init?.body));
      return json({ ...preferences, dateRange, recentCustomDateRanges: [dateRange] });
    }
    if (url.pathname === "/api/stats/report-scopes") {
      const body = JSON.parse(String(init?.body));
      const id = String(++sequence).padStart(32, "0");
      const scope: StatsReportScope = {
        id,
        dataGeneration: sequence,
        expiresAt: new Date(Date.now() + 1800000).toISOString(),
        range: {
          startDate: body.startDate ?? "2025-01-01",
          endDate: body.endDate ?? "2025-12-31",
          timezone: preferences.timezone,
        },
        coverageDisplayRevision: 1,
        coverageDisplayPolicy: "coverage-display-identity-v1",
      };
      scopes.set(id, scope);
      return json(scope, 201);
    }
    if (init?.method === "DELETE") return new Response(null, { status: 204 });
    const scope = scopes.get(url.pathname.split("/")[4]);
    if (!scope) throw new Error(`Unexpected Stats request ${url}`);
    const group = url.searchParams.get("groupBy") ?? "month";
    const page = Number(url.searchParams.get("page") ?? 1);
    const size = Number(url.searchParams.get("pageSize") ?? 25);
    if (url.pathname.endsWith("/visits")) {
      const metric = url.searchParams.get("metric");
      const visits = [
        {
          entityId: "A".repeat(32),
          entityKind: "path",
          name: "Return Road",
          place: "Fixture Town",
          newVisit: "2026-11-10",
          previousVisit: "2024-11-09",
          newVisitWorkoutId: "C".repeat(32),
          previousVisitWorkoutId: "D".repeat(32),
        },
        {
          entityId: "B".repeat(32),
          entityKind: "park",
          name: "First Park",
          place: "Fixture County",
          newVisit: "2026-11-03",
          previousVisit: null,
          newVisitWorkoutId: "E".repeat(32),
          previousVisitWorkoutId: null,
        },
      ].filter((visit) => metric !== "all-time" || visit.previousVisit === null);
      const search = url.searchParams.get("search")?.toLowerCase() ?? "";
      const filtered = visits.filter((visit) =>
        `${visit.name} ${visit.place}`.toLowerCase().includes(search),
      );
      return json({
        scope,
        groupBy: group,
        bucketStart: url.searchParams.get("bucketStart"),
        metric,
        totalVisits: visits.length,
        items: filtered.slice((page - 1) * size, page * size),
        pagination: {
          page,
          pageSize: size,
          totalItems: filtered.length,
          totalPages: Math.ceil(filtered.length / size),
        },
      });
    }
    const items: NewCoverageBucket[] = [];
    const first = new Date(
      `${scope.range.startDate.slice(0, group === "month" ? 7 : 4)}${group === "month" ? "-01" : "-01-01"}T00:00:00Z`,
    );
    while (first.toISOString().slice(0, 10) <= scope.range.endDate) {
      const bucketStart = first.toISOString().slice(0, 10);
      const nonzero = bucketStart === (group === "month" ? "2026-11-01" : "2026-01-01");
      items.unshift({ bucketStart, allTime: nonzero ? 1 : 0, pastYear: nonzero ? 2 : 0 });
      if (group === "month") first.setUTCMonth(first.getUTCMonth() + 1);
      else first.setUTCFullYear(first.getUTCFullYear() + 1);
    }
    return json({
      scope,
      groupBy: group,
      items: items.slice((page - 1) * size, page * size),
      pagination: {
        page,
        pageSize: size,
        totalItems: items.length,
        totalPages: Math.ceil(items.length / size),
      },
    });
  });
  return { fetch, scopes };
}

function Harness({
  pageSize = 25,
  onShowOnMap,
  startingRange = initialRange,
  dateFormat,
  accountKey = "account-session",
  deletionRevision = 0,
  preferEnglish = false,
}: {
  pageSize?: number;
  onShowOnMap?: (target: StatsMapTarget) => void;
  startingRange?: DateRangePreference;
  dateFormat?: DateFormat;
  accountKey?: string;
  deletionRevision?: number;
  preferEnglish?: boolean;
}) {
  const [range, setRange] = useState<DateRangePreference>(startingRange);
  const [state, setState] = useState<StatsViewState>({
    ...DEFAULT_STATS_STATE,
    activeReport: "new-coverage",
  });
  const [visible, setVisible] = useState(true);
  const [recent, setRecent] = useState(preferences.recentCustomDateRanges);
  return (
    <>
      <button onClick={() => setVisible((old) => !old)}>
        {visible ? "Switch to Map" : "Return to Stats"}
      </button>
      <button onClick={() => setRange("2025-01-01/2025-12-31")}>External range change</button>
      {visible && (
        <StatsPage
          accountKey={accountKey}
          preferences={{
            ...preferences,
            pageSize,
            dateFormat,
            recentCustomDateRanges: recent,
            preferEnglishMapLabels: preferEnglish,
          }}
          csrfToken="csrf"
          dateRange={range}
          onDateRangeSelected={setRange}
          onRecentDateRangesSaved={setRecent}
          state={state}
          onStateChange={setState}
          pollingIntervalSeconds={30}
          deletionRevision={deletionRevision}
          onShowOnMap={onShowOnMap}
        />
      )}
    </>
  );
}

describe("Stats New Coverage", () => {
  describe("actionable value touch help", () => {
    beforeEach(() => {
      // Reuse the shared TableCellValue touch-test geometry and completed-press sequence.
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (
        this: HTMLElement,
      ) {
        return this.classList.contains("table-cell-value") ? 100 : 0;
      });
      vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (
        this: HTMLElement,
      ) {
        return this.classList.contains("table-cell-value") ? 200 : 0;
      });
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
        new DOMRect(80, 80, 200, 60),
      );
      const original = document.createRange.bind(document);
      vi.spyOn(document, "createRange").mockImplementation(() => {
        const range = original();
        range.getClientRects = () => [new DOMRect(100, 100, 50, 18)] as unknown as DOMRectList;
        return range;
      });
    });
    afterEach(() => document.getSelection()?.removeAllRanges());

    const countLabel = (metric: "all-time" | "past-year", year = false) =>
      `New visits (${metric === "all-time" ? "all time" : "past year"}) in ${year ? "2026" : "November 2026"}: ${metric === "all-time" ? 1 : 2}`;
    const valueOf = (button: HTMLElement) =>
      button.querySelector<HTMLElement>(".table-cell-value")!;
    function touches() {
      const user = userEvent.setup();
      const press = (target: HTMLElement) =>
        user.pointer({ keys: "[TouchA>]", target, coords: { clientX: 110, clientY: 110 } });
      const release = () => user.pointer("[/TouchA]");
      const tap = async (target: HTMLElement) => {
        await press(target);
        await release();
      };
      return { user, press, release, tap };
    }
    async function openVisits(
      onShowOnMap = vi.fn(),
      startingRange: DateRangePreference = initialRange,
    ) {
      const view = render(<Harness onShowOnMap={onShowOnMap} startingRange={startingRange} />);
      fireEvent.click(await screen.findByRole("button", { name: countLabel("past-year") }));
      const dialog = screen.getByRole("dialog");
      await within(dialog).findByRole("button", { name: "Return Road" });
      return { ...view, dialog, onShowOnMap, ...touches() };
    }
    const returnVisit: NewCoverageVisit = {
      entityId: "A".repeat(32),
      entityKind: "path",
      name: "Return Road",
      place: "Fixture Town",
      newVisit: "2026-11-10",
      previousVisit: "2024-11-09",
      newVisitWorkoutId: "C".repeat(32),
      previousVisitWorkoutId: "D".repeat(32),
    };
    const visitResponse = (scope: StatsReportScope, url: URL, visit = returnVisit) =>
      json({
        scope,
        groupBy: url.searchParams.get("groupBy"),
        bucketStart: url.searchParams.get("bucketStart"),
        metric: url.searchParams.get("metric"),
        totalVisits: 2,
        items: [visit],
        pagination: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
      });

    test.each(
      (["all-time", "past-year"] as const).flatMap((metric) =>
        [false, true].flatMap((year) =>
          ["light", "dark"].map((theme) => ({ metric, year, theme })),
        ),
      ),
    )(
      "$metric count ($year year, $theme) pins then opens once and returns focus",
      async ({ metric, year, theme }) => {
        document.documentElement.dataset.theme = theme;
        const { fetch } = mockReports();
        render(<Harness />);
        await screen.findByText("November 2026");
        if (year) fireEvent.click(screen.getByRole("button", { name: "Year" }));
        const button = await screen.findByRole("button", { name: countLabel(metric, year) });
        const value = valueOf(button);
        const { user, tap, press, release } = touches();
        const reads = () =>
          fetch.mock.calls.filter(([url]) => String(url).includes("/visits?")).length;
        await tap(value);
        expect(
          screen.getByRole("tooltip", { name: metric === "all-time" ? "1" : "2" }),
        ).toHaveClass("is-pinned");
        expect(reads()).toBe(0);
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        const now = performance.now();
        vi.spyOn(performance, "now").mockReturnValue(now + 10000);
        await press(value);
        expect(reads()).toBe(0);
        await release();
        const dialog = screen.getByRole("dialog");
        await within(dialog).findByText("First Park");
        expect(reads()).toBe(1);
        expect(document.querySelector(".is-pinned")).not.toBeInTheDocument();
        await user.keyboard("{Escape}");
        await waitFor(() => expect(button).toHaveFocus());
      },
    );

    test.each(["mouse", "keyboard", "unhelped touch"] as const)(
      "%s count activation opens directly and restores the real trigger",
      async (mode) => {
        vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(100);
        mockReports();
        render(<Harness />);
        const button = await screen.findByRole("button", { name: countLabel("all-time") });
        const { user, tap } = touches();
        if (mode === "mouse") await user.click(valueOf(button));
        else if (mode === "keyboard") {
          act(() => button.focus());
          await user.keyboard("{Enter}");
        } else await tap(valueOf(button));
        await within(screen.getByRole("dialog")).findByText("First Park");
        await user.keyboard("{Escape}");
        await waitFor(() => expect(button).toHaveFocus());
      },
    );

    test.each([
      {
        metric: "all-time",
        name: "First Park",
        target: {
          kind: "entity",
          entityId: "B".repeat(32),
          entityKind: "park",
          name: "First Park",
        },
      },
      {
        metric: "all-time",
        name: "Nov 3, 2026",
        target: { kind: "workout", workoutId: "E".repeat(32) },
      },
      {
        metric: "past-year",
        name: "Return Road",
        target: {
          kind: "entity",
          entityId: "A".repeat(32),
          entityKind: "path",
          name: "Return Road",
        },
      },
      {
        metric: "past-year",
        name: "First Park",
        target: {
          kind: "entity",
          entityId: "B".repeat(32),
          entityKind: "park",
          name: "First Park",
        },
      },
      {
        metric: "past-year",
        name: "Nov 10, 2026",
        target: { kind: "workout", workoutId: "C".repeat(32) },
      },
      {
        metric: "past-year",
        name: "Nov 9, 2024",
        target: { kind: "workout", workoutId: "D".repeat(32) },
      },
    ] as const)(
      "$metric $name pins then hands off the exact Map target once",
      async ({ metric, name, target }) => {
        mockReports();
        const onShowOnMap = vi.fn();
        render(<Harness onShowOnMap={onShowOnMap} />);
        fireEvent.click(await screen.findByRole("button", { name: countLabel(metric) }));
        const dialog = screen.getByRole("dialog");
        const button = await within(dialog).findByRole("button", { name });
        const { tap, press, release } = touches();
        await tap(valueOf(button));
        expect(screen.getByRole("tooltip", { name })).toHaveClass("is-open", "is-pinned");
        expect(onShowOnMap).not.toHaveBeenCalled();
        await press(valueOf(button));
        expect(onShowOnMap).not.toHaveBeenCalled();
        await release();
        expect(onShowOnMap).toHaveBeenCalledExactlyOnceWith(target);
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        expect(document.querySelector(".is-pinned")).not.toBeInTheDocument();
      },
    );

    test.each(["Return Road", "Nov 10, 2026", "Nov 9, 2024"])(
      "unhelped %s stays a one-tap Map action",
      async (name) => {
        vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(100);
        mockReports();
        const view = await openVisits();
        await view.tap(valueOf(within(view.dialog).getByRole("button", { name })));
        expect(view.onShowOnMap).toHaveBeenCalledOnce();
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      },
    );

    test.each(
      ["Return Road", "Nov 10, 2026", "Nov 9, 2024"].flatMap((name) =>
        ["mouse", "keyboard"].map((mode) => ({ name, mode })),
      ),
    )("$mode keeps direct activation of a helped $name", async ({ name, mode }) => {
      mockReports();
      const view = await openVisits();
      const button = within(view.dialog).getByRole("button", { name });
      await view.tap(valueOf(button));
      expect(view.onShowOnMap).not.toHaveBeenCalled();
      if (mode === "mouse") await view.user.click(button);
      else {
        act(() => button.focus());
        await view.user.keyboard("{Enter}");
      }
      expect(view.onShowOnMap).toHaveBeenCalledOnce();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    test("fitting alternate names still use help before the preferred-name Map action", async () => {
      vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(100);
      const { scopes } = mockReports((url) => {
        if (url.pathname.endsWith("/visits"))
          return visitResponse([...scopes.values()][0], url, {
            ...returnVisit,
            englishName: "English Road",
          });
      });
      const view = await openVisits();
      const value = valueOf(within(view.dialog).getByRole("button", { name: "Return Road" }));
      await view.tap(value);
      expect(screen.getByRole("tooltip", { name: "English Road" })).toHaveClass("is-pinned");
      expect(view.onShowOnMap).not.toHaveBeenCalled();
      await view.tap(value);
      expect(view.onShowOnMap).toHaveBeenCalledExactlyOnceWith({
        kind: "entity",
        entityId: returnVisit.entityId,
        entityKind: "path",
        name: "Return Road",
      });
    });

    test("Month/Year, place, zero, n/a and ineligible dates remain passive", async () => {
      const { scopes } = mockReports((url) => {
        if (url.pathname.endsWith("/visits"))
          return visitResponse([...scopes.values()][0], url, {
            ...returnVisit,
            newVisitWorkoutId: "",
          });
      });
      const onShowOnMap = vi.fn();
      render(<Harness startingRange="2026-11-01/2026-11-30" onShowOnMap={onShowOnMap} />);
      const { tap } = touches();
      const month = await screen.findByText("November 2026");
      await tap(month);
      expect(screen.getByRole("tooltip", { name: "November 2026" })).toHaveClass("is-pinned");
      await tap(month);
      expect(document.querySelector(".is-pinned")).not.toBeInTheDocument();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Year" }));
      const year = await screen.findByText("2026", { selector: ".table-cell-value" });
      await tap(year);
      await tap(year);
      expect(document.querySelector(".is-pinned")).not.toBeInTheDocument();
      fireEvent.click(await screen.findByRole("button", { name: countLabel("past-year", true) }));
      const dialog = screen.getByRole("dialog");
      for (const text of ["Fixture Town", "Nov 10, 2026", "Nov 9, 2024"]) {
        const value = await within(dialog).findByText(text, { selector: ".table-cell-value" });
        expect(value.closest("button")).toBeNull();
        await tap(value);
        expect(screen.getByRole("tooltip", { name: text })).toHaveClass("is-pinned");
        await tap(value);
        expect(document.querySelector(".is-pinned")).not.toBeInTheDocument();
      }
      expect(onShowOnMap).not.toHaveBeenCalled();
      expect(dialog).toBeInTheDocument();
    });

    test("zero and unavailable values have no touch action, and missing Map callbacks keep names/dates passive", async () => {
      mockReports();
      render(<Harness />);
      const { tap } = touches();
      const row = (await screen.findByText("October 2026")).closest("tr")!;
      for (const zero of within(row).getAllByText("0")) {
        expect(zero.closest("button")).toBeNull();
        await tap(zero);
        await tap(zero);
      }
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: countLabel("past-year") }));
      const dialog = screen.getByRole("dialog");
      for (const text of ["Return Road", "Nov 10, 2026", "Nov 9, 2024"]) {
        const value = await within(dialog).findByText(text, { selector: ".table-cell-value" });
        expect(value.closest("button")).toBeNull();
        await tap(value);
        expect(screen.getByRole("tooltip", { name: text })).toHaveClass("is-pinned");
        await tap(value);
        expect(document.querySelector(".is-pinned")).not.toBeInTheDocument();
      }
      const na = within(dialog).getByText("n/a");
      expect(na.closest("button")).toBeNull();
      await tap(na);
      await tap(na);
      expect(document.querySelector(".is-pinned")).not.toBeInTheDocument();
      expect(dialog).toBeInTheDocument();
    });

    test.each(
      [
        "all-time",
        "past-year",
        "Return Road",
        "Nov 10, 2026",
        "Nov 9, 2024",
        "Fixture Town",
      ].flatMap((name) =>
        ["hold", "selection", "context menu"].map((reason) => ({ name, reason })),
      ),
    )(
      "$reason on $name keeps native selection/copy and never activates",
      async ({ name, reason }) => {
        mockReports();
        const onShowOnMap = vi.fn();
        render(<Harness onShowOnMap={onShowOnMap} />);
        const count = await screen.findByRole("button", { name: countLabel("past-year") });
        const isCount = name === "all-time" || name === "past-year";
        if (!isCount) {
          fireEvent.click(count);
          await within(screen.getByRole("dialog")).findByText("Return Road");
        }
        const value = isCount
          ? valueOf(
              screen.getByRole("button", {
                name: countLabel(name === "all-time" ? "all-time" : "past-year"),
              }),
            )
          : within(screen.getByRole("dialog")).getByText(name, { selector: ".table-cell-value" });
        const { tap, press, release } = touches();
        await tap(value);
        const down = vi.fn((event: Event) => expect(event.defaultPrevented).toBe(false));
        const up = vi.fn((event: Event) => expect(event.defaultPrevented).toBe(false));
        value.addEventListener("pointerdown", down);
        value.addEventListener("pointerup", up);
        const point = (type: string) => {
          const event = new MouseEvent(type, {
            bubbles: true,
            cancelable: true,
            clientX: 110,
            clientY: 110,
          });
          Object.defineProperties(event, {
            pointerId: { value: 1 },
            pointerType: { value: "touch" },
            isPrimary: { value: true },
          });
          fireEvent(value, event);
        };
        // user-event's emulated compatibility mouseup clears JSDOM selection itself.
        if (reason === "selection") point("pointerdown");
        else await press(value);
        if (reason === "hold") {
          const now = performance.now();
          vi.spyOn(performance, "now").mockReturnValue(now + LONG_PRESS_DELAY);
        } else if (reason === "selection") {
          const range = document.createRange();
          range.selectNodeContents(value);
          document.getSelection()!.removeAllRanges();
          document.getSelection()!.addRange(range);
          fireEvent(document, new Event("selectionchange"));
        } else expect(fireEvent.contextMenu(value)).toBe(true);
        if (reason === "selection") {
          point("pointerup");
          fireEvent.click(value, { clientX: 110, clientY: 110, detail: 2 });
        } else await release();
        expect(down).toHaveBeenCalledOnce();
        expect(up).toHaveBeenCalledOnce();
        if (reason === "selection")
          expect(document.getSelection()!.toString()).toBe(value.textContent);
        expect(document.querySelector(".is-pinned")).not.toBeInTheDocument();
        expect(onShowOnMap).not.toHaveBeenCalled();
        expect(Boolean(screen.queryByRole("dialog"))).toBe(!isCount);
      },
    );

    test.each(["all-time", "past-year"] as const)(
      "a pending or failed grouping cannot activate the retained %s count",
      async (metric) => {
        let resolve!: (response: Response) => void;
        mockReports((url) => {
          if (url.pathname.endsWith("/new-coverage") && url.searchParams.get("groupBy") === "year")
            return new Promise<Response>((release) => {
              resolve = release;
            });
        });
        render(<Harness />);
        const button = await screen.findByRole("button", { name: countLabel(metric) });
        const { tap, press, release } = touches();
        await tap(valueOf(button));
        await press(valueOf(button));
        fireEvent.click(screen.getByRole("button", { name: "Year" }));
        await waitFor(() => expect(resolve).toBeDefined());
        expect(button).toBeDisabled();
        await release();
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        await act(async () => resolve(json({}, 503)));
        expect(button).toBeDisabled();
        await tap(valueOf(button));
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      },
    );

    test.each(["all-time", "past-year"] as const)(
      "a recycled %s count requires fresh help and opens only the replacement bucket",
      async (metric) => {
        const { scopes } = mockReports((url) => {
          if (!url.pathname.endsWith("/new-coverage")) return;
          const page = Number(url.searchParams.get("page"));
          return json({
            scope: [...scopes.values()][0],
            groupBy: "month",
            items: [
              { bucketStart: page === 1 ? "2026-11-01" : "2026-10-01", allTime: 1, pastYear: 2 },
            ],
            pagination: { page, pageSize: 25, totalItems: 26, totalPages: 2 },
          });
        });
        render(<Harness />);
        const button = await screen.findByRole("button", { name: countLabel(metric) });
        const { user, tap } = touches();
        await tap(valueOf(button));
        await user.click(
          within(screen.getByRole("navigation", { name: "New Coverage pages" })).getByRole(
            "button",
            { name: "Next" },
          ),
        );
        const next = await screen.findByRole("button", {
          name: countLabel(metric).replace("November", "October"),
        });
        expect(next).toBe(button);
        await tap(valueOf(next));
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        await tap(valueOf(next));
        expect(screen.getByRole("dialog")).toHaveAccessibleName(
          `New visits (${metric === "all-time" ? "all time" : "past year"}) in October 2026`,
        );
      },
    );

    test("delegated count padding transfers ownership before opening the second metric", async () => {
      const { fetch } = mockReports();
      render(<Harness />);
      const allTime = await screen.findByRole("button", { name: countLabel("all-time") });
      const pastYear = screen.getByRole("button", { name: countLabel("past-year") });
      const { user, tap } = touches();
      await tap(valueOf(allTime));
      const paddedTap = () =>
        user.pointer({
          keys: "[TouchA]",
          target: pastYear.closest("td")!,
          coords: { clientX: 160, clientY: 128 },
        });
      await paddedTap();
      expect(screen.getByRole("tooltip", { name: "1" })).not.toHaveClass("is-pinned");
      expect(screen.getByRole("tooltip", { name: "2" })).toHaveClass("is-pinned");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      await paddedTap();
      expect(screen.getByRole("dialog")).toHaveAccessibleName(
        "New visits (past year) in November 2026",
      );
      expect(fetch.mock.calls.filter(([url]) => String(url).includes("/visits?"))).toHaveLength(1);
    });

    test.each(["Return Road", "Nov 10, 2026", "Nov 9, 2024"])(
      "a pending visit refresh cannot activate the retained %s",
      async (name) => {
        let pending = false;
        let resolve!: (response: Response) => void;
        const { scopes } = mockReports((url) => {
          if (pending && url.pathname.endsWith("/visits"))
            return new Promise<Response>((release) => {
              resolve = release;
            });
        });
        const view = await openVisits();
        const button = within(view.dialog).getByRole("button", { name });
        await view.tap(valueOf(button));
        await view.press(valueOf(button));
        pending = true;
        fireEvent.focus(window);
        await waitFor(() => expect(resolve).toBeDefined());
        expect(button).toHaveAttribute("aria-disabled", "true");
        await view.release();
        expect(view.onShowOnMap).not.toHaveBeenCalled();
        await act(async () =>
          resolve(visitResponse([...scopes.values()][0], new URL("https://test/"))),
        );
        await waitFor(() => expect(button).toHaveAttribute("aria-disabled", "false"));
        await view.tap(valueOf(button));
        expect(view.onShowOnMap).not.toHaveBeenCalled();
        await view.tap(valueOf(button));
        expect(view.onShowOnMap).toHaveBeenCalledOnce();
      },
    );

    test.each(["identity", "workout", "search", "sort", "language"] as const)(
      "a changed %s context requires fresh help before acting on recycled visits",
      async (change) => {
        let replacement = false;
        const { scopes } = mockReports((url) => {
          if (url.pathname.endsWith("/visits"))
            return visitResponse([...scopes.values()][0], url, {
              ...returnVisit,
              entityId:
                replacement && change === "identity" ? "F".repeat(32) : returnVisit.entityId,
              newVisitWorkoutId:
                replacement && change === "workout"
                  ? "9".repeat(32)
                  : returnVisit.newVisitWorkoutId,
            });
        });
        const view = await openVisits();
        const name = change === "workout" ? "Nov 10, 2026" : "Return Road";
        const button = within(view.dialog).getByRole("button", { name });
        const cell = button.closest("td");
        await view.tap(valueOf(button));
        if (change !== "sort") await view.press(valueOf(button));
        replacement = true;
        if (change === "search") {
          fireEvent.change(within(view.dialog).getByRole("searchbox"), {
            target: { value: "Return" },
          });
        } else if (change === "sort") {
          fireEvent.click(within(view.dialog).getByRole("button", { name: "Road/Path/Park" }));
        } else if (change === "language") {
          view.rerender(<Harness onShowOnMap={view.onShowOnMap} preferEnglish />);
        } else fireEvent.focus(window);
        if (change !== "sort") await view.release();
        await waitFor(() =>
          expect(within(view.dialog).getByRole("button", { name })).toHaveAttribute(
            "aria-disabled",
            "false",
          ),
        );
        const next = within(view.dialog).getByRole("button", { name });
        if (change !== "language") expect(next.closest("td")).toBe(cell);
        expect(view.onShowOnMap).not.toHaveBeenCalled();
        await view.tap(valueOf(next));
        expect(view.onShowOnMap).not.toHaveBeenCalled();
        await view.tap(valueOf(next));
        expect(view.onShowOnMap).toHaveBeenCalledExactlyOnceWith(
          change === "workout"
            ? { kind: "workout", workoutId: "9".repeat(32) }
            : {
                kind: "entity",
                entityId: change === "identity" ? "F".repeat(32) : returnVisit.entityId,
                entityKind: "path",
                name: "Return Road",
              },
        );
      },
    );

    test.each(["account", "deletion", "stale", "lease"] as const)(
      "%s scope replacement cannot run an old pinned count or reopen a dialog",
      async (context) => {
        let stale = false;
        const { fetch } = mockReports((url) => {
          if (stale && url.pathname.endsWith("/new-coverage")) {
            stale = false;
            return json({}, 404);
          }
        });
        const view = render(<Harness />);
        const button = await screen.findByRole("button", { name: countLabel("past-year") });
        const { tap, press, release } = touches();
        await tap(valueOf(button));
        await press(valueOf(button));
        if (context === "account") view.rerender(<Harness accountKey="another-session" />);
        else if (context === "deletion") view.rerender(<Harness deletionRevision={1} />);
        else {
          if (context === "stale") stale = true;
          else {
            const now = Date.now();
            vi.spyOn(Date, "now").mockReturnValue(now + 1800000);
          }
          fireEvent.focus(window);
        }
        await release();
        await waitFor(() =>
          expect(
            fetch.mock.calls.filter(
              ([url, init]) => url === "/api/stats/report-scopes" && init?.method === "POST",
            ),
          ).toHaveLength(2),
        );
        const next = await screen.findByRole("button", { name: countLabel("past-year") });
        await waitFor(() => expect(next).toBeEnabled());
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        await tap(valueOf(next));
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        await tap(valueOf(next));
        expect(screen.getByRole("dialog")).toBeInTheDocument();
      },
    );
  });

  test.each(["mm/dd/yyyy", "yyyy/mm/dd"] as const)(
    "pins and fits complete %s month labels through delayed rows, fonts and regrouping",
    async (dateFormat) => {
      let glyphWidth = 9;
      const fonts = Object.assign(new EventTarget(), { ready: Promise.resolve() });
      const originalFonts = Object.getOwnPropertyDescriptor(document, "fonts");
      const originalFontSize = document.documentElement.style.fontSize;
      Object.defineProperty(document, "fonts", { configurable: true, value: fonts });
      document.documentElement.style.fontSize = "16px";
      // JSDOM has no layout engine; supply intrinsic probe geometry, not final column widths.
      const createRange = document.createRange.bind(document);
      vi.spyOn(document, "createRange").mockImplementation(() =>
        Object.assign(createRange(), { getBoundingClientRect: () => new DOMRect() }),
      );
      const rect = HTMLElement.prototype.getBoundingClientRect;
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
        this: HTMLElement,
      ) {
        if (this.matches(".data-table-width-probe.stats-table :is(th, td)")) {
          const cell = this as HTMLTableCellElement;
          const width =
            cell.tagName === "TH"
              ? [100, 190, 200][cell.cellIndex]
              : 12 + (cell.textContent?.length ?? 0) * glyphWidth;
          return new DOMRect(0, 0, width, 40);
        }
        if (this.matches(".stats-table"))
          return new DOMRect(0, 0, parseFloat(this.style.width) || 600, 40);
        return rect.call(this);
      });
      const clientWidth = Object.getOwnPropertyDescriptor(Element.prototype, "clientWidth")!.get!;
      vi.spyOn(Element.prototype, "clientWidth", "get").mockImplementation(function (
        this: Element,
      ) {
        return this.getAttribute("aria-label") === "New Coverage results"
          ? 343
          : clientWidth.call(this);
      });
      try {
        let release!: (response: Response) => void;
        const { scopes } = mockReports((url) => {
          if (url.pathname.endsWith("/new-coverage"))
            return new Promise<Response>((resolve) => {
              release = resolve;
            });
        });
        const { unmount } = render(<Harness dateFormat={dateFormat} />);
        const scroll = screen.getByRole("region", { name: "New Coverage results" });
        const table = scroll.querySelector<HTMLTableElement>(".stats-table")!;
        const header = table.tHead!.rows[0].cells[0];
        const width = () => parseFloat(table.querySelector("col")!.style.width);
        const pinned = () => {
          for (const row of table.rows) {
            expect(row.cells[0]).toHaveAttribute("data-table-pin", "left");
            expect(row.cells[0].style.getPropertyValue("--table-pin-offset")).toBe("0px");
            expect(row.cells[1]).not.toHaveAttribute("data-table-pin");
            expect(row.cells[2]).not.toHaveAttribute("data-table-pin");
          }
          expect(parseFloat(scroll.style.scrollPaddingLeft)).toBe(width());
          expect(scroll.style.scrollPaddingRight).toBe("0px");
        };
        const resolveRows = async (group: "month" | "year") => {
          await waitFor(() => expect(release).toBeDefined());
          const resolve = release;
          release = undefined!;
          await act(async () =>
            resolve(
              json({
                scope: [...scopes.values()][0],
                groupBy: group,
                items: [
                  {
                    bucketStart: group === "month" ? "2026-09-01" : "2026-01-01",
                    allTime: 1,
                    pastYear: 2,
                  },
                ],
                pagination: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
              }),
            ),
          );
        };
        expect(scroll).toHaveAttribute("aria-busy", "true");
        pinned();
        expect(width()).toBe(100);
        await resolveRows("month");
        const month = dateFormat === "yyyy/mm/dd" ? "2026 September" : "September 2026";
        await screen.findByRole("cell", { name: month });
        await waitFor(() => expect(width()).toBe(12 + month.length * glyphWidth));
        pinned();
        const row = table.tBodies[0].rows[0];
        const firstCell = row.cells[0];
        expect(parseFloat(header.style.minWidth)).toBeGreaterThanOrEqual(width());
        expect(parseFloat(table.style.width)).toBeGreaterThan(343);
        expect(parseFloat(table.tHead!.rows[0].cells[1].style.minWidth)).toBeGreaterThanOrEqual(
          190,
        );
        expect(parseFloat(table.tHead!.rows[0].cells[2].style.minWidth)).toBeGreaterThanOrEqual(
          200,
        );
        act(() => {
          glyphWidth = 12;
          fonts.dispatchEvent(new Event("loadingdone"));
        });
        await waitFor(() => expect(width()).toBe(12 + month.length * glyphWidth));
        pinned();
        scroll.scrollLeft = 120;
        fireEvent.click(screen.getByRole("button", { name: "Year" }));
        await waitFor(() => expect(release).toBeDefined());
        expect(firstCell).toHaveTextContent(month);
        expect(header).toHaveTextContent("Month");
        expect(within(row).getByRole("button", { name: /New visits \(all time\)/ })).toBeDisabled();
        pinned();
        await resolveRows("year");
        await screen.findByRole("cell", { name: "2026" });
        await waitFor(() => expect(width()).toBe(100));
        expect(table.tBodies[0].rows[0].cells[0]).toBe(firstCell);
        expect(header).toHaveTextContent("Year");
        expect(scroll.scrollLeft).toBe(120);
        pinned();
        fireEvent.click(screen.getByRole("button", { name: "Month" }));
        await resolveRows("month");
        await screen.findByRole("cell", { name: month });
        await waitFor(() => expect(width()).toBe(12 + month.length * glyphWidth));
        expect(table.tBodies[0].rows[0].cells[0]).toBe(firstCell);
        expect(within(row).getByRole("button", { name: /New visits \(all time\)/ })).toBeEnabled();
        pinned();
        unmount();
      } finally {
        if (originalFonts) Object.defineProperty(document, "fonts", originalFonts);
        else Reflect.deleteProperty(document, "fonts");
        document.documentElement.style.fontSize = originalFontSize;
      }
    },
  );

  test("phone report picker preserves Date range, section actions and the wider selected report", async () => {
    let wide = false;
    const listeners = new Set<() => void>();
    vi.stubGlobal("matchMedia", (query: string) => ({
      get matches() {
        return query.includes("min-width") && wide;
      },
      addEventListener(_type: string, listener: () => void) {
        if (query.includes("min-width")) listeners.add(listener);
      },
      removeEventListener(_type: string, listener: () => void) {
        listeners.delete(listener);
      },
    }));
    try {
      const { fetch } = mockReports((url) =>
        url.pathname === "/api/stats/consistency"
          ? json({
              range: { startDate: "2024-03-25", endDate: "2026-11-30", timezone: "America/Denver" },
              groupBy: url.searchParams.get("groupBy"),
              firstWeekday: "monday",
              undatedWorkoutCount: 0,
              buckets: [],
            })
          : undefined,
      );
      render(
        <QueryClientProvider
          client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
        >
          <Harness />
        </QueryClientProvider>,
      );
      await screen.findByRole("button", { name: "New visits (past year) in November 2026: 2" });
      const range = screen.getByRole("button", { name: "Select date range" });
      const picker = screen.getByRole("button", { name: "Reports New coverage" });
      const scopes = () =>
        fetch.mock.calls.filter(
          ([url, init]) => String(url) === "/api/stats/report-scopes" && init?.method === "POST",
        ).length;
      const before = scopes();
      const user = userEvent.setup();
      await user.click(picker);
      await user.click(screen.getByRole("menuitem", { name: "New coverage" }));
      await waitFor(() => expect(picker).toHaveFocus());
      expect(scopes()).toBe(before);
      await user.click(picker);
      await user.click(screen.getByRole("menuitem", { name: "Consistency" }));
      await screen.findByRole("heading", { level: 1, name: "Consistency" });
      expect(picker).toHaveAccessibleName("Reports Consistency");
      expect(screen.getByRole("button", { name: "Select date range" })).toBe(range);
      act(() => {
        wide = true;
        listeners.forEach((listener) => listener());
      });
      expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
      expect(
        within(screen.getByRole("navigation", { name: "Reports" })).getByRole("button", {
          name: "Consistency",
        }),
      ).toHaveAttribute("aria-current", "page");
      expect(screen.getByRole("button", { name: "Select date range" })).toBe(range);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test.each([10, 25, 50, 75, 100])(
    "fits the frame without truncating a preferred %i-row page",
    async (pageSize) => {
      const { scopes, fetch } = mockReports((url) => {
        if (!url.pathname.endsWith("/new-coverage")) return;
        const size = Number(url.searchParams.get("pageSize"));
        return json({
          scope: [...scopes.values()][0],
          groupBy: "month",
          items: Array.from({ length: size }, (_, index) => ({
            bucketStart: new Date(Date.UTC(2026, 10 - index, 1)).toISOString().slice(0, 10),
            allTime: 0,
            pastYear: 0,
          })),
          pagination: {
            page: 1,
            pageSize: size,
            totalItems: 300,
            totalPages: Math.ceil(300 / size),
          },
        });
      });
      render(<Harness pageSize={pageSize} />);
      await screen.findByText("November 2026");
      const scroll = screen.getByRole("region", { name: "New Coverage results" });
      const frame = scroll.closest(".table-viewport--page-fit")!;
      expect(frame).toHaveStyle({ "--table-viewport-rows": String(pageSize === 10 ? 10 : 25) });
      expect(scroll).not.toHaveClass("data-table-scroll--natural");
      expect(scroll.querySelectorAll("tbody tr:not(.table-page-spacer)")).toHaveLength(pageSize);
      expect(
        frame.closest("[data-paging-region]")?.querySelector(".table-footer"),
      ).toContainElement(screen.getByRole("navigation", { name: "New Coverage pages" }));
      expect(fetch.mock.calls.some(([url]) => String(url).includes(`pageSize=${pageSize}`))).toBe(
        true,
      );
    },
  );

  test("reserves the measured pager while report preparation is pending", () => {
    mockReports((url) =>
      url.pathname === "/api/stats/report-scopes" ? new Promise<Response>(() => {}) : undefined,
    );
    render(<Harness />);
    const scroll = screen.getByRole("region", { name: "New Coverage results" });
    expect(scroll).toHaveAttribute("aria-busy", "true");
    const pages = screen.getByRole("navigation", { name: "New Coverage pages" });
    expect(pages.closest(".table-footer")).not.toBeNull();
    for (const button of within(pages).getAllByRole("button")) expect(button).toBeDisabled();
  });

  test("a short 100-row final page reserves only the visible-row ceiling", async () => {
    const { scopes } = mockReports((url) => {
      if (!url.pathname.endsWith("/new-coverage")) return;
      const page = Number(url.searchParams.get("page"));
      const offset = (page - 1) * 100;
      return json({
        scope: [...scopes.values()][0],
        groupBy: "month",
        items: Array.from({ length: page === 1 ? 100 : 10 }, (_, index) => ({
          bucketStart: new Date(Date.UTC(2026, 10 - index - offset, 1)).toISOString().slice(0, 10),
          allTime: 0,
          pastYear: 0,
        })),
        pagination: { page, pageSize: 100, totalItems: 110, totalPages: 2 },
      });
    });
    render(<Harness pageSize={100} />);
    await screen.findByText("November 2026");
    fireEvent.click(
      within(screen.getByRole("navigation", { name: "New Coverage pages" })).getByRole("button", {
        name: "Next",
      }),
    );
    await screen.findByText("Page 2 of 2");
    expect(document.querySelectorAll(".stats-table tbody tr:not(.table-page-spacer)")).toHaveLength(
      10,
    );
    expect(document.querySelector(".stats-table .table-page-spacer")).toBeNull();
    expect(
      screen.getByRole("region", { name: "New Coverage results" }).closest(".table-viewport"),
    ).toHaveStyle({ "--table-viewport-rows": "25" });
  });

  test("Shift-arrow navigation cycles report sections with wraparound", async () => {
    mockReports((url) =>
      url.pathname === "/api/stats/consistency"
        ? json({
            range: { startDate: "2024-03-25", endDate: "2026-11-30", timezone: "America/Denver" },
            groupBy: url.searchParams.get("groupBy"),
            firstWeekday: "monday",
            undatedWorkoutCount: 0,
            buckets: [],
          })
        : undefined,
    );
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <Harness />
      </QueryClientProvider>,
    );
    const navigation = await screen.findByRole("navigation", { name: "Reports" });
    const current = () => navigation.querySelector('[aria-current="page"]')?.textContent;
    expect(current()).toBe("New coverage");
    fireEvent.keyDown(document, { key: "ArrowDown", shiftKey: true });
    expect(current()).toBe("Consistency");
    fireEvent.keyDown(document, { key: "ArrowDown", shiftKey: true });
    expect(current()).toBe("New coverage");
    fireEvent.keyDown(document, { key: "ArrowUp", shiftKey: true });
    expect(current()).toBe("Consistency");
  });

  test("keyboard grouping shortcuts use the existing report transition and leave text entry alone", async () => {
    mockReports();
    render(<Harness />);
    await screen.findByRole("button", { name: "New visits (past year) in November 2026: 2" });
    fireEvent.keyDown(document, { key: "Y" });
    expect(screen.getByRole("button", { name: "Year", pressed: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await screen.findByRole("button", { name: "New visits (past year) in 2026: 2" });
    fireEvent.keyDown(document, { key: "m" });
    expect(screen.getByRole("button", { name: "Month", pressed: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await screen.findByRole("button", { name: "New visits (past year) in November 2026: 2" });
    const text = document.createElement("textarea");
    document.body.append(text);
    fireEvent.keyDown(document, { key: "y" });
    expect(screen.getByRole("button", { name: "Month", pressed: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    text.remove();
  });

  test.each([200, 503])(
    "replaces search cells in place and ignores a late obsolete search (%i)",
    async (status) => {
      const releases = new Map<string, (response: Response) => void>();
      const { scopes } = mockReports((url) => {
        const search = url.searchParams.get("search");
        if (url.pathname.endsWith("/visits") && (search === "Old" || search === "New"))
          return new Promise<Response>((resolve) => releases.set(search, resolve));
      });
      render(<Harness onShowOnMap={vi.fn()} />);
      const user = userEvent.setup();
      await user.click(
        await screen.findByRole("button", { name: "New visits (past year) in November 2026: 2" }),
      );
      const dialog = await screen.findByRole("dialog"),
        input = within(dialog).getByRole("searchbox");
      await within(dialog).findByText("Return Road");
      const row = dialog.querySelector(".stats-visits-table tbody tr"),
        cell = row?.firstElementChild;
      fireEvent.change(input, { target: { value: "Old" } });
      await waitFor(() => expect(releases.has("Old")).toBe(true));
      expect(row).toBeInTheDocument();
      expect(within(dialog).getByText("Return Road")).toBeVisible();
      expect(within(dialog).queryByText("Loading new visits...")).not.toBeInTheDocument();
      fireEvent.change(input, { target: { value: "New" } });
      await waitFor(() => expect(releases.has("New")).toBe(true));
      const response = (name: string, id: string) =>
        json({
          scope: [...scopes.values()][0],
          groupBy: "month",
          bucketStart: "2026-11-01",
          metric: "past-year",
          totalVisits: 2,
          items: [
            {
              entityId: id,
              entityKind: "path",
              name,
              place: "Fixture City",
              newVisit: "2026-11-10",
              previousVisit: null,
              newVisitWorkoutId: "C".repeat(32),
              previousVisitWorkoutId: null,
            },
          ],
          pagination: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
        });
      await act(async () => releases.get("New")!(response("New road", "9".repeat(32))));
      await within(dialog).findByText("New road");
      expect(dialog.querySelector(".stats-visits-table tbody tr")).toBe(row);
      expect(row?.firstElementChild).toBe(cell);
      expect(dialog.querySelectorAll(".stats-visits-table tbody tr[hidden]")).toHaveLength(1);
      await act(async () =>
        releases.get("Old")!(
          status === 200
            ? response("Old road", "F".repeat(32))
            : json({ title: "Service unavailable" }, 503),
        ),
      );
      expect(within(dialog).getByText("New road")).toBeVisible();
      expect(within(dialog).queryByText("Old road")).not.toBeInTheDocument();
      expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
      expect(input).toHaveValue("New");
    },
  );

  test("freezes visit capacity from totalVisits through search, empty results and deferred replacement", async () => {
    const visits = Array.from({ length: 210 }, (_, i) => ({
      entityId: (i + 1).toString(16).padStart(32, "0").toUpperCase(),
      entityKind: "path",
      name: i === 0 ? "Only Target" : "Fixture Road " + i,
      place: "Fixture City",
      newVisit: "2026-11-10",
      previousVisit: null,
      newVisitWorkoutId: "C".repeat(32),
      previousVisitWorkoutId: null,
    }));
    let resolveSearch: ((response: Response) => void) | undefined;
    const { scopes, fetch } = mockReports((url) => {
      const scope = scopes.get(url.pathname.split("/")[4]);
      if (url.pathname.endsWith("/new-coverage"))
        return json({
          scope,
          groupBy: "month",
          items: [{ bucketStart: "2026-11-01", allTime: 210, pastYear: 210 }],
          pagination: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 },
        });
      if (url.pathname.endsWith("/visits")) {
        const search = url.searchParams.get("search") ?? "",
          page = Number(url.searchParams.get("page")),
          size = Number(url.searchParams.get("pageSize"));
        const filtered = visits.filter((v) => v.name.includes(search)),
          body = {
            scope,
            groupBy: "month",
            bucketStart: "2026-11-01",
            metric: url.searchParams.get("metric"),
            totalVisits: 210,
            items: filtered.slice((page - 1) * size, page * size),
            pagination: {
              page,
              pageSize: size,
              totalItems: filtered.length,
              totalPages: Math.ceil(filtered.length / size),
            },
          };
        if (search === "Only")
          return new Promise<Response>((resolve) => {
            resolveSearch = resolve;
          }).then(() => json(body));
        return json(body);
      }
    });
    const showOnMap = vi.fn();
    render(<Harness pageSize={100} onShowOnMap={showOnMap} />);
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: "New visits (past year) in November 2026: 210" }),
    );
    const dialog = await screen.findByRole("dialog"),
      table = dialog.querySelector(".stats-visits-table")!;
    await within(dialog).findByText("Only Target");
    expect(table.querySelectorAll("tbody tr:not(.table-page-spacer)")).toHaveLength(100);
    await user.click(within(dialog).getByRole("button", { name: "Last page" }));
    await within(dialog).findByText("Page 3 of 3");
    expect(table.querySelectorAll("tbody tr[hidden]")).toHaveLength(15);
    const firstRow = table.querySelector("tbody tr"),
      firstCell = firstRow?.firstElementChild;
    const oldAction = within(dialog).getByRole("button", { name: "Fixture Road 200" });
    fireEvent.change(within(dialog).getByRole("searchbox"), { target: { value: "Only" } });
    await waitFor(() => expect(resolveSearch).toBeDefined());
    expect(table.querySelector("tbody tr")).toBe(firstRow);
    expect(firstCell).toBeInTheDocument();
    expect(table.querySelectorAll("tbody tr[hidden]")).toHaveLength(15);
    expect(within(dialog).queryByText("Loading new visits...")).not.toBeInTheDocument();
    expect(oldAction).toHaveAttribute("aria-disabled", "true");
    expect(oldAction).not.toBeDisabled();
    await user.click(oldAction);
    expect(showOnMap).not.toHaveBeenCalled();
    expect(within(dialog).getByRole("navigation")).toHaveTextContent("Page 3 of 3");
    expect(within(dialog).getByRole("button", { name: "Previous" })).toBeEnabled();
    await act(async () => resolveSearch!(json({})));
    await within(dialog).findByText("Only Target");
    expect(table.querySelector("tbody tr")).toBe(firstRow);
    expect(firstRow?.firstElementChild).toBe(firstCell);
    expect(table.querySelectorAll("tbody tr[hidden]")).toHaveLength(24);
    expect(oldAction).not.toBeInTheDocument();
    expect(dialog.querySelector(".pagination-position")).toHaveAttribute(
      "data-width-sample",
      "Page 3 of 3",
    );
    fireEvent.change(within(dialog).getByRole("searchbox"), { target: { value: "absent" } });
    await within(dialog).findByText("No visits match this search.");
    expect(table.querySelectorAll("tbody tr")).toHaveLength(0);
    expect(table.querySelectorAll("thead tr")).toHaveLength(1);
    expect(within(dialog).getByText("No visits match this search.").closest("table")).toBeNull();
    fireEvent.change(within(dialog).getByRole("searchbox"), { target: { value: "" } });
    await within(dialog).findByText("Only Target");
    expect(table.querySelector(".table-page-spacer")).toBeNull();
    expect(table.querySelectorAll("tbody tr[hidden]")).toHaveLength(0);
    expect(
      fetch.mock.calls
        .filter(([url]) => String(url).includes("/visits?"))
        .every(
          ([url]) => new URL(String(url), "https://test").searchParams.get("pageSize") === "100",
        ),
    ).toBe(true);
  });

  test("uses report navigation, Month default, chronological buckets and whole nonzero cell actions", async () => {
    const { fetch } = mockReports();
    render(<Harness />);
    expect(screen.getByRole("navigation", { name: "Reports" })).toContainElement(
      screen.getByRole("button", { name: "New coverage" }),
    );
    expect(screen.getByRole("button", { name: "New coverage" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("heading", { name: "New Coverage" })).toBeInTheDocument();
    expect(
      within(screen.getByRole("group", { name: "Show new visits by" })).getByRole("button", {
        name: "Month",
      }),
    ).toHaveAttribute("aria-pressed", "true");
    const action = await screen.findByRole("button", {
      name: "New visits (all time) in November 2026: 1",
    });
    expect(action.parentElement).toHaveClass("table-action-cell");
    expect(screen.getByRole("columnheader", { name: /Month/ })).toHaveAttribute(
      "aria-sort",
      "descending",
    );
    const zeroRow = screen.getByText("October 2026").closest("tr")!;
    expect(within(zeroRow).getAllByText("0")).toHaveLength(2);
    expect(within(zeroRow).queryByRole("button")).not.toBeInTheDocument();
    const requests = fetch.mock.calls.map(([url]) => String(url));
    expect(requests.some((url) => /maps|tile|geometry|coverage-diagnostic/.test(url))).toBe(false);
    expect(
      requests.some((url) => url.includes("sort=bucket%3Adesc") && url.includes("pageSize=25")),
    ).toBe(true);
  });

  test("shows qualifying dates and the exact muted n/a presentation, searches, and restores focus on Escape", async () => {
    mockReports();
    render(<Harness />);
    const user = userEvent.setup();
    const action = await screen.findByRole("button", {
      name: "New visits (past year) in November 2026: 2",
    });
    action.focus();
    await user.keyboard("{Enter}");
    const dialog = screen.getByRole("dialog", { name: "New visits (past year) in November 2026" });
    await within(dialog).findByText("First Park");
    expect(within(dialog).getByText("Nov 3, 2026")).toBeInTheDocument();
    expect(within(dialog).getByText("Nov 9, 2024")).toBeInTheDocument();
    expect(within(dialog).getByText("n/a")).toHaveClass("data-table-na");
    expect(within(dialog).getByRole("columnheader", { name: /New visit/ })).toHaveAttribute(
      "aria-sort",
      "descending",
    );
    expect(within(dialog).queryByRole("checkbox")).not.toBeInTheDocument();
    expect(dialog).toHaveClass("stats-visits-dialog--returns");
    dialog.querySelector<HTMLButtonElement>(".dialog-heading button")!.focus();
    await user.keyboard("/");
    expect(within(dialog).getByRole("searchbox")).toHaveFocus();
    expect(within(dialog).getByRole("searchbox")).toHaveValue("");
    await user.keyboard("return");
    await waitFor(() => {
      expect(within(dialog).queryByText("First Park")).not.toBeInTheDocument();
      expect(within(dialog).getByText("Return Road")).toBeInTheDocument();
    });
    expect(within(dialog).queryByText(/\d+ of \d+ visits/)).not.toBeInTheDocument();
    expect(within(dialog).queryByText("First Park")).not.toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(action).toHaveFocus());
  });

  test("all-time details contain only three columns and Year uses the matching dialog title", async () => {
    mockReports();
    render(<Harness />);
    const user = userEvent.setup();
    await screen.findByText("November 2026");
    await user.click(
      within(screen.getByRole("group", { name: "Show new visits by" })).getByRole("button", {
        name: "Year",
      }),
    );
    await user.click(
      await screen.findByRole("button", { name: "New visits (all time) in 2026: 1" }),
    );
    const dialog = screen.getByRole("dialog", { name: "New visits (all time) in 2026" });
    await within(dialog).findByText("First Park");
    expect(within(dialog).getAllByRole("columnheader")).toHaveLength(3);
    expect(within(dialog).queryByText("Previous visit")).not.toBeInTheDocument();
    expect(dialog).not.toHaveClass("stats-visits-dialog--returns");
    expect(within(dialog).getByText("Nov 3, 2026")).toBeInTheDocument();
  });

  test("keeps parent-owned report controls and paging across tab unmounts without changing workout sort", async () => {
    const { fetch } = mockReports();
    render(<Harness />);
    const user = userEvent.setup();
    await screen.findByText("November 2026");
    await user.click(
      within(screen.getByRole("columnheader", { name: /New visits \(all time\)/ })).getByRole(
        "button",
      ),
    );
    await user.click(
      within(screen.getByRole("navigation", { name: "New Coverage pages" })).getByRole("button", {
        name: "Next",
      }),
    );
    await screen.findByText("Page 2 of 2");
    await user.click(screen.getByRole("button", { name: "Switch to Map" }));
    await user.click(screen.getByRole("button", { name: "Return to Stats" }));
    await screen.findByText("Page 2 of 2");
    expect(screen.getByRole("columnheader", { name: /New visits \(all time\)/ })).toHaveAttribute(
      "aria-sort",
      "descending",
    );
    await user.click(
      within(screen.getByRole("group", { name: "Show new visits by" })).getByRole("button", {
        name: "Year",
      }),
    );
    await screen.findByRole("cell", { name: "2026" });
    await user.click(screen.getByRole("button", { name: "Switch to Map" }));
    await user.click(screen.getByRole("button", { name: "Return to Stats" }));
    expect(
      within(screen.getByRole("group", { name: "Show new visits by" })).getByRole("button", {
        name: "Year",
      }),
    ).toHaveAttribute("aria-pressed", "true");
    await screen.findByRole("cell", { name: "2026" });
    expect(
      fetch.mock.calls.some(
        ([url]) => String(url).includes("page=2") && String(url).includes("sort=all-time%3Adesc"),
      ),
    ).toBe(true);
  });

  test("reuses the date picker, recent ranges and saved inclusive selection", async () => {
    const { fetch } = mockReports();
    render(<Harness />);
    const user = userEvent.setup();
    await screen.findByText("November 2026");
    await user.click(screen.getByRole("button", { name: "Select date range" }));
    await user.click(screen.getByRole("menuitem", { name: "Jan 1, 2025 to Dec 31, 2025" }));
    await screen.findByText("December 2025");
    expect(screen.queryByText("November 2026")).not.toBeInTheDocument();
    expect(
      fetch.mock.calls.some(
        ([url, init]) =>
          url === "/api/me/preferences" &&
          JSON.parse(String(init?.body)).dateRange === "2025-01-01/2025-12-31",
      ),
    ).toBe(true);
    const create = fetch.mock.calls.filter(([url]) => url === "/api/stats/report-scopes").at(-1)!;
    expect(JSON.parse(String(create[1]?.body))).toEqual({
      startDate: "2025-01-01",
      endDate: "2025-12-31",
    });
  });

  test("late summary responses cannot restore an obsolete date range", async () => {
    let resolveOld!: (value: Response) => void;
    let delayed = false;
    const { scopes } = mockReports((url) => {
      if (url.pathname.endsWith("/new-coverage") && !delayed) {
        delayed = true;
        return new Promise<Response>((resolve) => {
          resolveOld = resolve;
        });
      }
    });
    render(<Harness />);
    await waitFor(() => expect(resolveOld).toBeDefined());
    fireEvent.click(screen.getByRole("button", { name: "External range change" }));
    await screen.findByText("December 2025");
    await act(async () =>
      resolveOld(
        json({
          scope: scopes.values().next().value,
          groupBy: "month",
          items: [{ bucketStart: "2026-11-01", allTime: 999, pastYear: 999 }],
          pagination: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
        }),
      ),
    );
    expect(screen.queryByText("November 2026")).not.toBeInTheDocument();
    expect(screen.queryByText("999")).not.toBeInTheDocument();
  });

  test("late detail responses cannot reopen a dismissed dialog", async () => {
    let resolveDetails!: (value: Response) => void;
    const { scopes } = mockReports((url) => {
      if (url.pathname.endsWith("/visits"))
        return new Promise<Response>((resolve) => {
          resolveDetails = resolve;
        });
    });
    render(<Harness />);
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: "New visits (past year) in November 2026: 2" }),
    );
    await waitFor(() => expect(resolveDetails).toBeDefined());
    await user.keyboard("{Escape}");
    await act(async () =>
      resolveDetails(
        json({
          scope: scopes.values().next().value,
          totalVisits: 2,
          items: [
            {
              entityId: "F".repeat(32),
              name: "Obsolete detail",
              place: "Fixture",
              newVisit: "2026-11-01",
              previousVisit: null,
            },
          ],
          pagination: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
        }),
      ),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByText("Obsolete detail")).not.toBeInTheDocument();
  });

  test("stale scopes renew with bounded retries and no automatic dialog reopen", async () => {
    let stale = true;
    const { fetch } = mockReports((url) => {
      if (url.pathname.endsWith("/new-coverage") && stale) {
        stale = false;
        return json({ title: "Not Found" }, 404);
      }
    });
    render(<Harness />);
    await screen.findByText("November 2026");
    expect(fetch.mock.calls.filter(([url]) => url === "/api/stats/report-scopes")).toHaveLength(2);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test.each(["report", "visits"])(
    "empty %s errors retry inside the table without replacing its footer",
    async (surface) => {
      let reads = 0,
        finish!: (response: Response) => void,
        requested!: URL;
      const { scopes } = mockReports((url) => {
        if (
          surface === "report"
            ? url.pathname.endsWith("/new-coverage")
            : url.pathname.endsWith("/visits")
        ) {
          requested = url;
          reads++;
          return reads === 1
            ? json({ title: "Unavailable" }, 503)
            : new Promise<Response>((resolve) => {
                finish = resolve;
              });
        }
      });
      render(<Harness />);
      if (surface === "visits")
        await userEvent.click(
          await screen.findByRole("button", { name: "New visits (all time) in November 2026: 1" }),
        );
      const retry = await screen.findByRole("button", { name: "Retry" }),
        frame = retry.closest(".table-viewport")!,
        table = frame.querySelector(".data-table")!,
        footer = frame.nextElementSibling;
      expect(retry).toHaveClass("primary", "table-retry-action");
      expect(retry.closest('[role="status"]')).not.toBeNull();
      expect(screen.queryByRole("alert")).toBeNull();
      act(() => {
        retry.focus();
        fireEvent.click(retry);
        fireEvent.click(retry);
      });
      expect(reads).toBe(2);
      expect(frame.querySelector(".data-table")).toBe(table);
      expect(frame.nextElementSibling).toBe(footer);
      if (surface === "visits")
        expect(screen.getByRole("button", { name: "Close new visits" })).toHaveFocus();
      else expect(screen.getByRole("heading", { name: "New Coverage" })).toHaveFocus();
      const scope = scopes.get(requested.pathname.split("/")[4]);
      const body =
        surface === "report"
          ? {
              scope,
              groupBy: "month",
              items: [{ bucketStart: "2026-11-01", allTime: 1, pastYear: 2 }],
              pagination: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
            }
          : {
              scope,
              groupBy: "month",
              bucketStart: "2026-11-01",
              metric: "all-time",
              totalVisits: 1,
              items: [
                {
                  entityId: "A".repeat(32),
                  entityKind: "park",
                  name: "Recovered Park",
                  place: "Fixture Town",
                  newVisit: "2026-11-03",
                  previousVisit: null,
                  newVisitWorkoutId: "C".repeat(32),
                  previousVisitWorkoutId: null,
                },
              ],
              pagination: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
            };
      await act(async () => finish(json(body)));
      expect(frame.querySelector(".data-table")).toBe(table);
      expect(frame.nextElementSibling).toBe(footer);
      expect(frame.querySelector("tbody tr")).toHaveTextContent(
        surface === "report" ? "November 2026" : "Recovered Park",
      );
      expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
      expect(reads).toBe(2);
    },
  );

  test("preparation failures show a retryable error rather than zero counts", async () => {
    let fail = true;
    mockReports((url) => {
      if (url.pathname === "/api/stats/report-scopes" && fail)
        return json({ title: "Unavailable" }, 503);
    });
    render(<Harness />);
    await screen.findByText("New Coverage could not be prepared. Please try again.");
    const retry = await screen.findByRole("button", { name: "Retry" });
    expect(retry).toHaveClass("primary", "table-retry-action");
    expect(retry.closest(".table-viewport")).not.toBeNull();
    expect(screen.queryByText("0")).not.toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByText("November 2026");
  });

  test("keeps brief refresh failures quiet and persistent feedback outside the table flow", async () => {
    let fail = false;
    mockReports((url) => {
      if (fail && url.pathname.endsWith("/new-coverage")) return json({}, 503);
    });
    render(<Harness />);
    const row = (await screen.findByText("November 2026")).closest("tr");
    const table = document.querySelector(".stats-table")!;
    vi.useFakeTimers();
    try {
      fail = true;
      await act(async () => fireEvent.focus(window));
      await act(async () => vi.advanceTimersByTimeAsync(200));
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      fail = false;
      await act(async () => fireEvent.focus(window));
      await act(async () => vi.advanceTimersByTimeAsync(500));
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      fail = true;
      await act(async () => fireEvent.focus(window));
      await act(async () => vi.advanceTimersByTimeAsync(499));
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      await act(async () => vi.advanceTimersByTimeAsync(1));
      const feedback = screen.getByRole("alert");
      expect(feedback).toHaveClass("map-banner", "stats-report-feedback");
      expect(feedback.closest(".stats-table-frame")).toBeNull();
      expect(screen.getByRole("button", { name: "Retry" })).toBeEnabled();
      expect(document.querySelector(".stats-table")).toBe(table);
      expect(screen.getByText("November 2026").closest("tr")).toBe(row);
      fail = false;
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "Retry" })));
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(screen.getByText("November 2026").closest("tr")).toBe(row);
    } finally {
      vi.useRealTimers();
    }
  });

  test("rejects response scope mismatches", async () => {
    mockReports((url) => {
      if (url.pathname.endsWith("/new-coverage"))
        return json({
          scope: { id: "foreign" },
          items: [],
          pagination: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 },
        });
    });
    render(<Harness />);
    await screen.findByText("This report could not be loaded. Please try again.");
    expect(screen.queryByText("November 2026")).not.toBeInTheDocument();
    expect(screen.queryByText("0")).not.toBeInTheDocument();
  });

  test("bucket labels preserve calendar month and four-digit year", () => {
    expect(statsBucketLabel("2026-11-01", "month")).toBe("November 2026");
    expect(statsBucketLabel("2024-01-01", "year")).toBe("2024");
    expect(statsBucketLabel("0001-03-01", "month")).toBe("March 0001");
  });

  test("replaces the explanatory copy with the exact styled two-line header help", async () => {
    mockReports();
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      () => new DOMRect(100, 100, 200, 40),
    );
    render(<Harness />);
    await screen.findByText("November 2026");
    expect(
      screen.queryByText("First visits and returns to named roads, paths and parks."),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(
        "Past-year visits include first visits and returns after more than one calendar year.",
      ),
    ).not.toBeInTheDocument();
    const header = screen.getByRole("columnheader", { name: "New visits (past year)" });
    fireEvent.pointerEnter(header.querySelector(".tooltip-trigger")!, {
      clientX: 150,
      clientY: 110,
    });
    expect(document.querySelector(".tooltip-content--portal.is-open")?.textContent).toBe(
      "Includes first visits and return\nvisits after more than one year",
    );
    expect(header.querySelector("[title]")).toBeNull();
  });

  test("keeps old report rows and page controls mounted until the next page arrives, then reserves the short final page", async () => {
    let resolvePage!: (response: Response) => void;
    const { scopes } = mockReports((url) => {
      if (url.pathname.endsWith("/new-coverage") && url.searchParams.get("page") === "2")
        return new Promise<Response>((resolve) => {
          resolvePage = resolve;
        });
    });
    render(<Harness />);
    const old = await screen.findByText("November 2026");
    const pages = screen.getByRole("navigation", { name: "New Coverage pages" });
    fireEvent.click(within(pages).getByRole("button", { name: "Next" }));
    await waitFor(() => expect(resolvePage).toBeDefined());
    expect(old).toBeInTheDocument();
    expect(within(pages).getByRole("button", { name: "Next" })).toBeEnabled();
    expect(document.querySelector(".stats-table .table-state-row")).toBeNull();
    await act(async () =>
      resolvePage(
        json({
          scope: [...scopes.values()][0],
          groupBy: "month",
          items: Array.from({ length: 8 }, (_, index) => ({
            bucketStart: `2024-${String(10 - index).padStart(2, "0")}-01`,
            allTime: 0,
            pastYear: 0,
          })),
          pagination: { page: 2, pageSize: 25, totalItems: 33, totalPages: 2 },
        }),
      ),
    );
    await screen.findByText("March 2024");
    expect(screen.getByRole("navigation", { name: "New Coverage pages" })).toBe(pages);
    expect(document.querySelector(".stats-table .table-page-spacer")).toBeNull();
    expect(
      screen.getByRole("region", { name: "New Coverage results" }).closest(".table-viewport"),
    ).toHaveStyle({ "--table-viewport-rows": "25" });
    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
  });

  test.each(["year", "month"] as const)(
    "replaces grouping with %s in place only after its data arrives",
    async (group) => {
      let delay = false;
      let resolveGroup!: (response: Response) => void;
      const { scopes, fetch } = mockReports((url) => {
        if (
          delay &&
          url.pathname.endsWith("/new-coverage") &&
          url.searchParams.get("groupBy") === group
        )
          return new Promise<Response>((resolve) => {
            resolveGroup = resolve;
          });
      });
      render(<Harness />);
      const user = userEvent.setup();
      await screen.findByText("November 2026");
      const controls = screen.getByRole("group", { name: "Show new visits by" });
      if (group === "month") {
        await user.click(within(controls).getByRole("button", { name: "Year" }));
        await screen.findByRole("cell", { name: "2026" });
      }
      const table = document.querySelector(".stats-table")!;
      const firstRow = table.querySelector("tbody tr")!;
      const previousLabel = group === "year" ? "November 2026" : "2026";
      delay = true;
      await user.click(
        within(controls).getByRole("button", { name: group === "year" ? "Year" : "Month" }),
      );
      await waitFor(() => expect(resolveGroup).toBeDefined());
      expect(firstRow).toBeInTheDocument();
      expect(within(firstRow as HTMLElement).getByText(previousLabel)).toBeInTheDocument();
      expect(table.querySelector(".table-state-row")).toBeNull();
      expect(
        screen.getByRole("columnheader", { name: group === "year" ? "Month" : "Year" }),
      ).toBeInTheDocument();
      const items =
        group === "year"
          ? [2026, 2025, 2024].map((year) => ({
              bucketStart: `${year}-01-01`,
              allTime: 0,
              pastYear: 0,
            }))
          : Array.from({ length: 25 }, (_, index) => {
              const date = new Date(Date.UTC(2026, 10 - index, 1));
              return { bucketStart: date.toISOString().slice(0, 10), allTime: 0, pastYear: 0 };
            });
      await act(async () =>
        resolveGroup(
          json({
            scope: [...scopes.values()][0],
            groupBy: group,
            items,
            pagination: {
              page: 1,
              pageSize: 25,
              totalItems: group === "year" ? 3 : 33,
              totalPages: group === "year" ? 1 : 2,
            },
          }),
        ),
      );
      await screen.findByRole("cell", { name: group === "year" ? "2026" : "November 2026" });
      expect(table.querySelector("tbody tr")).toBe(firstRow);
      expect(
        table.querySelectorAll("tbody tr:not(.table-page-spacer):not(.table-state-row)"),
      ).toHaveLength(group === "year" ? 3 : 25);
      expect(table.querySelector(".table-page-spacer")).toBeNull();
      expect(
        screen.getByRole("columnheader", { name: group === "year" ? "Year" : "Month" }),
      ).toBeInTheDocument();
      expect(fetch.mock.calls.filter(([url]) => url === "/api/stats/report-scopes")).toHaveLength(
        1,
      );
    },
  );

  test("ignores a late Year response after the user switches back to Month", async () => {
    let resolveYear!: (response: Response) => void;
    const { scopes } = mockReports((url) => {
      if (url.pathname.endsWith("/new-coverage") && url.searchParams.get("groupBy") === "year")
        return new Promise<Response>((resolve) => {
          resolveYear = resolve;
        });
    });
    render(<Harness />);
    const user = userEvent.setup();
    await screen.findByText("November 2026");
    const controls = screen.getByRole("group", { name: "Show new visits by" });
    await user.click(within(controls).getByRole("button", { name: "Year" }));
    await waitFor(() => expect(resolveYear).toBeDefined());
    await user.click(within(controls).getByRole("button", { name: "Month" }));
    await waitFor(() =>
      expect(screen.getByRole("region", { name: "New Coverage results" })).toHaveAttribute(
        "aria-busy",
        "false",
      ),
    );
    await act(async () =>
      resolveYear(
        json({
          scope: [...scopes.values()][0],
          groupBy: "year",
          items: [{ bucketStart: "2026-01-01", allTime: 999, pastYear: 999 }],
          pagination: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
        }),
      ),
    );
    expect(screen.getByText("November 2026")).toBeInTheDocument();
    expect(screen.queryByText("999")).not.toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Month" })).toBeInTheDocument();
  });

  test("keeps visit rows visible during dialog page navigation", async () => {
    let resolvePage!: (response: Response) => void;
    const { scopes } = mockReports((url) => {
      if (url.pathname.endsWith("/visits") && url.searchParams.get("page") === "2")
        return new Promise<Response>((resolve) => {
          resolvePage = resolve;
        });
    });
    render(<Harness pageSize={1} />);
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: "New visits (past year) in November 2026: 2" }),
    );
    const dialog = screen.getByRole("dialog");
    const old = await within(dialog).findByText("Return Road");
    const pages = within(dialog).getByRole("navigation", { name: "New visit pages" });
    await user.click(within(pages).getByRole("button", { name: "Next" }));
    expect(old).toBeInTheDocument();
    expect(within(dialog).queryByText("Loading new visits...")).not.toBeInTheDocument();
    expect(within(pages).getByRole("button", { name: "Next" })).toBeEnabled();
    await act(async () =>
      resolvePage(
        json({
          scope: [...scopes.values()][0],
          totalVisits: 2,
          items: [
            {
              entityId: "B".repeat(32),
              entityKind: "park",
              name: "First Park",
              place: "Fixture County",
              newVisit: "2026-11-03",
              previousVisit: null,
              newVisitWorkoutId: "E".repeat(32),
              previousVisitWorkoutId: null,
            },
          ],
          pagination: { page: 2, pageSize: 1, totalItems: 2, totalPages: 2 },
        }),
      ),
    );
    await within(dialog).findByText("First Park");
    expect(within(dialog).getByRole("navigation", { name: "New visit pages" })).toBe(pages);
    expect(within(dialog).queryByText(/of \d+ visits/)).not.toBeInTheDocument();
  });

  test.each(["name", "new", "previous"] as const)(
    "navigates an in-range %s to the matching Map target",
    async (action) => {
      mockReports();
      const onShowOnMap = vi.fn();
      render(<Harness onShowOnMap={onShowOnMap} />);
      const user = userEvent.setup();
      await user.click(
        await screen.findByRole("button", { name: "New visits (past year) in November 2026: 2" }),
      );
      const dialog = screen.getByRole("dialog");
      await within(dialog).findByText("Return Road");
      await user.click(
        within(dialog).getByRole("button", {
          name:
            action === "name" ? "Return Road" : action === "new" ? "Nov 10, 2026" : "Nov 9, 2024",
        }),
      );
      expect(onShowOnMap).toHaveBeenCalledWith(
        action === "name"
          ? { kind: "entity", entityId: "A".repeat(32), entityKind: "path", name: "Return Road" }
          : { kind: "workout", workoutId: (action === "new" ? "C" : "D").repeat(32) },
      );
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    },
  );

  test("keeps an out-of-range previous date plain despite having its workout ID", async () => {
    mockReports();
    const onShowOnMap = vi.fn();
    render(<Harness startingRange="2026-11-01/2026-11-30" onShowOnMap={onShowOnMap} />);
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: "New visits (past year) in November 2026: 2" }),
    );
    const dialog = screen.getByRole("dialog");
    const date = await within(dialog).findByText("Nov 9, 2024");
    expect(date.closest("button")).toBeNull();
    expect(within(dialog).queryByRole("button", { name: "Nov 9, 2024" })).not.toBeInTheDocument();
    await user.click(date);
    expect(onShowOnMap).not.toHaveBeenCalled();
    expect(dialog).toBeInTheDocument();
  });

  test("recovers idle scope expiry and failed renewal without a tab switch or erased rows", async () => {
    vi.useFakeTimers();
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    let preparations = 0,
      unavailable = false;
    mockReports((url, init) => {
      if (url.pathname === "/api/stats/report-scopes" && init?.method === "POST") {
        preparations++;
        if (unavailable) return json({ title: "Service Unavailable" }, 503);
      }
    });
    render(<Harness />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    const old = screen.getByText("November 2026");
    visibility.mockReturnValue("hidden");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(31 * 60000);
    });
    unavailable = true;
    visibility.mockReturnValue("visible");
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    for (let step = 0; step < 4; step++)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1100);
      });
    expect(old).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("could not be refreshed");
    expect(preparations).toBe(4);
    unavailable = false;
    await act(async () => {
      window.dispatchEvent(new Event("online"));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "New visits (all time) in November 2026: 1" }),
    ).toBeEnabled();
    expect(preparations).toBe(5);
  });

  test("stops automatic renewal after repeated stale snapshots", async () => {
    const { fetch } = mockReports((url) =>
      url.pathname.endsWith("/new-coverage") ? json({ title: "Not Found" }, 404) : undefined,
    );
    render(<Harness />);
    await waitFor(
      () =>
        expect(
          screen.getByText("Coverage is changing. Please retry the report in a moment."),
        ).toBeInTheDocument(),
      { timeout: 3000 },
    );
    expect(fetch.mock.calls.filter(([url]) => url === "/api/stats/report-scopes")).toHaveLength(4);
  });

  test("validates active reports in the background and pauses in hidden tabs", async () => {
    vi.useFakeTimers();
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const { fetch } = mockReports();
    render(<Harness />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    const reads = () =>
      fetch.mock.calls.filter(([url]) => String(url).includes("/new-coverage?")).length;
    expect(reads()).toBe(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30000);
    });
    expect(reads()).toBe(2);
    visibility.mockReturnValue("hidden");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60000);
    });
    expect(reads()).toBe(2);
    visibility.mockReturnValue("visible");
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(reads()).toBe(3);
  });
});
