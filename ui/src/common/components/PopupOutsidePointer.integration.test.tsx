import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { createPortal } from "react-dom";
import { afterEach, expect, test, vi } from "vitest";
import type { Preferences, Workout } from "../api";
import { LONG_PRESS_DELAY } from "../interaction";
import { installHoverInput } from "../hoverInput";
import { usePopupPointerBranch } from "../usePopupOutsidePointer";
import { Summary } from "../../user/summary/Summary";
import { LabeledDropdown, LabeledDropdownEditor, LabeledDropdownItem } from "./LabeledDropdown";
import { PreferenceSelect } from "./PreferenceSelect";
import { ComboButton } from "./ComboButton";
import * as Dialog from "./Dialog";

afterEach(() => vi.unstubAllGlobals());

function pointer(target: HTMLElement, type: string, kind = "touch", id = 1) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    clientX: 400,
    clientY: 600,
  });
  Object.defineProperties(event, {
    pointerType: { value: kind },
    pointerId: { value: id },
    isPrimary: { value: true },
  });
  fireEvent(target, event);
  return event;
}

test.each(
  ["labeled", "select", "combo"].flatMap((widget) =>
    ["mouse", "touch", "pen"].map((kind) => ({ widget, kind })),
  ),
)(
  "$widget dismisses before the underlying $kind pointerdown, hold, or retargeted click; the next press works",
  async ({ widget, kind }) => {
    const pressed = vi.fn();
    const held = vi.fn();
    const selected = vi.fn();
    let hold: number | undefined;
    function Fixture() {
      const [expanded, setExpanded] = useState(false);
      return (
        <>
          {widget === "labeled" ? (
            <LabeledDropdown label="Date range" value="Current">
              <LabeledDropdownItem onSelect={selected}>Last week</LabeledDropdownItem>
            </LabeledDropdown>
          ) : widget === "select" ? (
            <PreferenceSelect
              label="Theme"
              id="theme"
              name="theme"
              defaultValue="dark"
              options={[
                { label: "Dark", value: "dark" },
                { label: "Light", value: "light" },
              ]}
              onValueChange={selected}
            />
          ) : (
            <ComboButton
              label="Start sync"
              value="sync"
              menuLabel="More actions"
              alternatives={[{ label: "Upload", value: "upload" }]}
              onAction={selected}
            />
          )}
          <button
            aria-expanded={expanded}
            onPointerDown={() => {
              pressed();
              hold = window.setTimeout(held, LONG_PRESS_DELAY);
            }}
            onPointerUp={() => clearTimeout(hold)}
            onClick={() => setExpanded((old) => !old)}
          >
            Workout card
          </button>
        </>
      );
    }
    render(<Fixture />);
    const card = screen.getByRole("button", { name: "Workout card" });
    const trigger = screen.getByRole(widget === "select" ? "combobox" : "button", {
      name:
        widget === "select" ? "Theme" : widget === "combo" ? "More actions" : "Date range Current",
    });
    await userEvent.click(trigger);
    expect(screen.getByRole(widget === "select" ? "listbox" : "menu")).toBeInTheDocument();
    vi.useFakeTimers();
    pointer(card, "pointerdown", kind);
    act(() => vi.advanceTimersByTime(LONG_PRESS_DELAY + 1));
    expect(pressed).not.toHaveBeenCalled();
    expect(held).not.toHaveBeenCalled();
    pointer(card, "pointerup", kind);
    fireEvent.click(trigger, { detail: 1 });
    fireEvent.click(card, { detail: 0 });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(card).toHaveAttribute("aria-expanded", "true");
    expect(selected).not.toHaveBeenCalled();
    // Missing compatibility clicks cannot block a fresh independent press.
    pointer(card, "pointerdown", kind, 2);
    pointer(card, "pointerup", kind, 2);
    fireEvent.click(card, { detail: 1 });
    expect(pressed).toHaveBeenCalledOnce();
    expect(card).toHaveAttribute("aria-expanded", "false");
    clearTimeout(hold);
  },
);

test.each(["mouse", "touch", "pen"])(
  "a missing compatibility click after %s dismissal does not consume the next independent gesture",
  async (kind) => {
    const action = vi.fn();
    render(
      <>
        <LabeledDropdown label="Date range" value="Current">
          <LabeledDropdownItem>Last week</LabeledDropdownItem>
        </LabeledDropdown>
        <button onClick={action}>Next action</button>
      </>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Date range Current" }));
    const next = screen.getByRole("button", { name: "Next action", hidden: true });
    pointer(next, "pointerdown", kind);
    pointer(next, "pointerup", kind);
    pointer(next, "pointerdown", kind, 2);
    pointer(next, "pointerup", kind, 2);
    fireEvent.click(next, { detail: 1 });
    expect(action).toHaveBeenCalledOnce();
  },
);

test("native editors, explicit portal branches and linked action submenus remain owned", async () => {
  const selected = vi.fn();
  function PortalEditor() {
    const branch = usePopupPointerBranch<HTMLDivElement>();
    return createPortal(
      <div ref={branch}>
        <input aria-label="Owned portal editor" defaultValue="Native copy" />
      </div>,
      document.body,
    );
  }
  render(
    <LabeledDropdown label="Actions" value="Current">
      <LabeledDropdownEditor>
        <input aria-label="Local editor" defaultValue="Local draft" />
      </LabeledDropdownEditor>
      <PortalEditor />
      <DropdownMenu.Sub>
        <DropdownMenu.SubTrigger>Export</DropdownMenu.SubTrigger>
        <DropdownMenu.Portal>
          <DropdownMenu.SubContent>
            <DropdownMenu.Item onSelect={selected}>Points</DropdownMenu.Item>
          </DropdownMenu.SubContent>
        </DropdownMenu.Portal>
      </DropdownMenu.Sub>
    </LabeledDropdown>,
  );
  const user = userEvent.setup();
  const trigger = screen.getByRole("button", { name: "Actions Current" });
  await user.click(trigger);
  const local = screen.getByRole("textbox", { name: "Local editor" });
  await user.click(local);
  await user.keyboard("{Control>}a{/Control}Replacement");
  expect(local).toHaveValue("Replacement");
  expect(fireEvent.copy(local)).toBe(true);
  const portal = screen.getByLabelText("Owned portal editor");
  const event = pointer(portal, "pointerdown", "touch");
  expect(event.defaultPrevented).toBe(false);
  pointer(portal, "pointerup", "touch");
  expect(trigger).toHaveAttribute("aria-expanded", "true");
  const sub = screen.getByRole("menuitem", { name: "Export" });
  sub.focus();
  await user.keyboard("{ArrowRight}");
  const points = await screen.findByRole("menuitem", { name: "Points" });
  expect(pointer(points, "pointerdown", "pen").defaultPrevented).toBe(false);
  pointer(points, "pointerup", "pen");
  fireEvent.click(points);
  expect(selected).toHaveBeenCalledOnce();
});

test("outside dismissal closes only a nested select, leaving its existing dialog and native editor usable", async () => {
  render(
    <Dialog.Root defaultOpen>
      <Dialog.Portal>
        <Dialog.Content aria-describedby={undefined}>
          <Dialog.Title>Preferences editor</Dialog.Title>
          <PreferenceSelect
            label="Theme"
            id="theme"
            name="theme"
            defaultValue="dark"
            options={[{ label: "Dark", value: "dark" }]}
          />
          <input aria-label="Dialog notes" defaultValue="Native text" />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>,
  );
  const user = userEvent.setup();
  const trigger = screen.getByRole("combobox", { name: "Theme" });
  await user.click(trigger);
  const editor = screen.getByLabelText("Dialog notes");
  pointer(editor, "pointerdown");
  pointer(editor, "pointerup");
  fireEvent.click(editor, { detail: 1 });
  await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
  expect(screen.getByRole("dialog", { name: "Preferences editor" })).toBeInTheDocument();
  await user.click(editor);
  await user.keyboard("{Control>}a{/Control}Replacement");
  expect(editor).toHaveValue("Replacement");
  expect(fireEvent.copy(editor)).toBe(true);
});

test("a nested shared select owns its portal and outside dismissal without closing its parent menu", async () => {
  render(
    <LabeledDropdown label="Filters" value="Current">
      <LabeledDropdownEditor>
        <PreferenceSelect
          label="Theme"
          id="nested-theme"
          name="theme"
          defaultValue="dark"
          options={[{ label: "Dark", value: "dark" }]}
        />
        <input aria-label="Parent query" defaultValue="Draft query" />
      </LabeledDropdownEditor>
    </LabeledDropdown>,
  );
  const user = userEvent.setup();
  const parent = screen.getByRole("button", { name: "Filters Current" });
  await user.click(parent);
  const child = screen.getByRole("combobox", { name: "Theme" });
  await user.click(child);
  const option = screen.getByRole("option", { name: "Dark" });
  expect(pointer(option, "pointerdown", "pen").defaultPrevented).toBe(false);
  pointer(option, "pointerup", "pen");
  fireEvent.click(option, { detail: 1 });
  await waitFor(() => expect(child).toHaveAttribute("aria-expanded", "false"));
  expect(parent).toHaveAttribute("aria-expanded", "true");
  await user.click(child);
  const query = screen.getByLabelText("Parent query");
  pointer(query, "pointerdown");
  pointer(query, "pointerup");
  fireEvent.click(query, { detail: 1 });
  await waitFor(() => expect(child).toHaveAttribute("aria-expanded", "false"));
  expect(parent).toHaveAttribute("aria-expanded", "true");
  expect(query).toHaveValue("Draft query");
  await user.keyboard("{Escape}");
  expect(parent).toHaveAttribute("aria-expanded", "false");
});

test("a registered child dialog remains owned and keeps its native focus scope", async () => {
  function EditorDialog() {
    const branch = usePopupPointerBranch<HTMLDivElement>();
    return (
      <Dialog.Root>
        <Dialog.Trigger>Open editor</Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Content ref={branch} aria-describedby={undefined}>
            <Dialog.Title>Owned editor</Dialog.Title>
            <input aria-label="Owned notes" defaultValue="Native draft" />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    );
  }
  render(
    <LabeledDropdown label="Actions" value="Current">
      <LabeledDropdownEditor>
        <EditorDialog />
      </LabeledDropdownEditor>
    </LabeledDropdown>,
  );
  const user = userEvent.setup();
  const trigger = screen.getByRole("button", { name: "Actions Current" });
  await user.click(trigger);
  await user.click(screen.getByRole("button", { name: "Open editor" }));
  const editor = screen.getByRole("textbox", { name: "Owned notes" });
  expect(pointer(editor, "pointerdown", "pen").defaultPrevented).toBe(false);
  pointer(editor, "pointerup", "pen");
  editor.focus();
  await user.keyboard("{Control>}a{/Control}Replacement");
  expect(editor).toHaveValue("Replacement");
  expect(fireEvent.copy(editor)).toBe(true);
  expect(trigger).toHaveAttribute("aria-expanded", "true");
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog", { name: "Owned editor" })).toBeNull();
  expect(trigger).toHaveAttribute("aria-expanded", "true");
});

test("an owned child modal keeps its overlay dismissal without closing the parent popup", async () => {
  function EditorDialog() {
    const branch = usePopupPointerBranch<HTMLDivElement>();
    return (
      <Dialog.Root>
        <Dialog.Trigger>Open child editor</Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay data-testid="child-overlay" />
          <Dialog.Content ref={branch} aria-describedby={undefined}>
            <Dialog.Title>Child editor</Dialog.Title>
            <input aria-label="Child notes" />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    );
  }
  render(
    <LabeledDropdown label="Actions" value="Current">
      <LabeledDropdownEditor>
        <EditorDialog />
      </LabeledDropdownEditor>
    </LabeledDropdown>,
  );
  const user = userEvent.setup();
  const trigger = screen.getByRole("button", { name: "Actions Current" });
  await user.click(trigger);
  await user.click(screen.getByRole("button", { name: "Open child editor" }));
  await user.click(screen.getByTestId("child-overlay"));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Child editor" })).toBeNull());
  expect(trigger).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByRole("menu", { name: "Actions" })).toBeInTheDocument();
});

test.each(["labeled", "select", "combo"])(
  "a fresh native editor gesture after %s dismissal keeps focus when the old close callback runs",
  async (widget) => {
    render(
      <>
        {widget === "labeled" ? (
          <LabeledDropdown label="Date range" value="Current">
            <LabeledDropdownItem>Last week</LabeledDropdownItem>
          </LabeledDropdown>
        ) : widget === "select" ? (
          <PreferenceSelect
            label="Theme"
            id="theme"
            name="theme"
            defaultValue="dark"
            options={[{ label: "Dark", value: "dark" }]}
          />
        ) : (
          <ComboButton
            label="Start sync"
            value="sync"
            menuLabel="More actions"
            alternatives={[{ label: "Upload", value: "upload" }]}
            onAction={vi.fn()}
          />
        )}
        <input aria-label="Native notes" defaultValue="Editable text" />
      </>,
    );
    const trigger = screen.getByRole(widget === "select" ? "combobox" : "button", {
      name:
        widget === "select" ? "Theme" : widget === "combo" ? "More actions" : "Date range Current",
    });
    await userEvent.click(trigger);
    const editor = screen.getByLabelText("Native notes");
    pointer(document.body, "pointerdown");
    pointer(document.body, "pointerup");
    pointer(editor, "pointerdown", "touch", 2);
    editor.focus();
    pointer(editor, "pointerup", "touch", 2);
    fireEvent.click(editor, { detail: 1 });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(editor).toHaveFocus();
    (editor as HTMLInputElement).select();
    expect((editor as HTMLInputElement).selectionEnd).toBe("Editable text".length);
    expect(fireEvent.copy(editor)).toBe(true);
  },
);

const preferences: Preferences = {
  theme: "dark",
  units: "metric",
  timezone: "UTC",
  firstWeekday: "monday",
  clockFormat: "24h",
  workoutColumns: ["date", "type", "distance", "duration"],
  pageSize: 25,
  customDateRangeLimit: 3,
  recentCustomDateRanges: [],
  initialized: true,
  coverageDiagnosticsEnabled: false,
  dateRange: "last-30-days",
};
const running = { id: "RUNNING", key: "running", displayName: "Running" };
const range = { startDate: "2026-07-07", endDate: "2026-08-05", timezone: "UTC" };
const totals = {
  count: 2,
  duration: "3600",
  distance: { value: "10", unit: "km" },
  distanceCount: 2,
  energy: { value: "450", unit: "kcal" },
  energyCount: 2,
  routeCount: 1,
  routedDistance: { value: "10", unit: "km" },
};
const workout: Workout = {
  id: "WORKOUT",
  sourceId: "SOURCE",
  type: running,
  startedAt: "2026-08-05T13:30:00Z",
  endedAt: "2026-08-05T14:30:00Z",
  duration: "3600",
  localStartDate: "2026-08-05",
  displayTimezone: "UTC",
  originalStartOffsetMinutes: 0,
  originalEndOffsetMinutes: 0,
  timezone: "UTC",
  indoor: false,
  location: "Park",
  distance: { value: "10", unit: "km" },
  pace: null,
  calories: { value: "450", unit: "kcal" },
  activeCalories: null,
  heartRate: null,
  splitPaces: { kilometer: null, mile: null },
  maximumHeartRate: null,
  elevationGain: null,
  minimumElevation: null,
  maximumElevation: null,
  routePointCount: 2,
  routeAvailable: true,
};

test.each(
  ["workout", "totals"].flatMap((card) =>
    ["touch", "pen", "mouse"].map((kind) => ({ card, kind })),
  ),
)(
  "real Summary Date range dismissal cannot start the $card card's $kind hold or activation",
  async ({ card, kind }) => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("hover: hover"),
      addEventListener() {},
      removeEventListener() {},
    }));
    const release = installHoverInput();
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
      Promise.resolve(
        new Response(
          JSON.stringify(
            String(input).startsWith("/api/summary?")
              ? { range, totals, byType: [{ type: running, totals }] }
              : {
                  range,
                  pagination: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
                  items: [workout],
                },
          ),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const changed = vi.fn();
    const view = render(
      <QueryClientProvider client={client}>
        <Summary preferences={preferences} csrfToken="fixture" onDateRangeSaved={changed} />
      </QueryClientProvider>,
    );
    try {
      await screen.findByRole("table");
      await waitFor(() =>
        expect(document.querySelector(".mobile-workout-summary > button")).not.toBeNull(),
      );
      const target =
        card === "workout"
          ? document.querySelector<HTMLButtonElement>(".mobile-workout-summary > button")!
          : screen.getByRole("button", { name: /^Duration.*By workout type/ });
      const action = vi.fn();
      const down = vi.fn();
      target.addEventListener("click", action);
      target.addEventListener("pointerdown", down);
      const trigger = screen.getByRole("button", { name: "Select date range" });
      await userEvent.click(trigger);
      const requests = fetch.mock.calls.length;
      vi.useFakeTimers();
      pointer(target, "pointerdown", kind);
      act(() => vi.advanceTimersByTime(LONG_PRESS_DELAY + 1));
      expect(down).not.toHaveBeenCalled();
      pointer(target, "pointerup", kind);
      fireEvent.click(target, { detail: 1 });
      expect(action).not.toHaveBeenCalled();
      expect(target).toHaveAttribute("aria-expanded", "false");
      expect(trigger).toHaveAttribute("aria-expanded", "false");
      expect(changed).not.toHaveBeenCalled();
      expect(fetch).toHaveBeenCalledTimes(requests);
      pointer(target, "pointerdown", kind, 2);
      pointer(target, "pointerup", kind, 2);
      fireEvent.click(target, { detail: 1 });
      expect(action).toHaveBeenCalledOnce();
      if (card === "workout" || kind !== "mouse")
        expect(target).toHaveAttribute("aria-expanded", "true");
    } finally {
      view.unmount();
      client.clear();
      release();
    }
  },
);
