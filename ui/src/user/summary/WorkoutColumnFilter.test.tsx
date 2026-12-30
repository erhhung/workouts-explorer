import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, test, vi } from "vitest";
import type { Preferences, WorkoutColumn, WorkoutType } from "../../common/api";
import { installFocusVisibility } from "../../common/focusVisibility";
import { WorkoutColumnFilter } from "./WorkoutColumnFilter";
import {
  checkboxColumns,
  numericFilterScale,
  workoutFilterParams,
  type ColumnFilters,
} from "./workoutFilters";

const preferences = { units: "imperial", firstWeekday: "monday" } as Preferences;
const types: WorkoutType[] = Array.from({ length: 19 }, (_, index) => ({
  id: String(index),
  key: String(index),
  displayName: `Workout type ${String(index + 1).padStart(2, "0")}`,
}));
const extents = {
  duration: "8001",
  distance: { value: "32", unit: "km" },
  pace: { value: "10", unit: "min/km" },
  calories: { value: "4050", unit: "kcal" },
  heartRate: { value: "167", unit: "count/min" },
  elevationGain: { value: "3300", unit: "m" },
};
function setup(column: WorkoutColumn = "date", prefs = preferences, availableTypes = types) {
  const onSort = vi.fn(),
    onApply = vi.fn(),
    onOutside = vi.fn();
  function Harness() {
    const [open, setOpen] = useState(false);
    const [filters, setFilters] = useState<ColumnFilters>({});
    return (
      <>
        <button onClick={onOutside}>Outside</button>
        <input aria-label="Outside text" defaultValue="Editable outside text" />
        <WorkoutColumnFilter
          column={column}
          filters={filters}
          extents={extents}
          types={availableTypes}
          preferences={prefs}
          open={open}
          onOpenChange={setOpen}
          onSort={onSort}
          onApply={(next) => {
            onApply(next);
            setFilters((previous) => ({ ...previous, [column]: next }));
          }}
        />
      </>
    );
  }
  const view = render(<Harness />);
  const header = view.container.querySelector(".workout-column-trigger") as HTMLButtonElement;
  return { ...view, header, onSort, onApply, onOutside, user: userEvent.setup() };
}

function pointer(target: HTMLElement, type: string, pointerType: string, pointerId = 1) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    clientX: 100,
    clientY: 100,
  });
  Object.defineProperties(event, {
    pointerId: { value: pointerId },
    pointerType: { value: pointerType },
    isPrimary: { value: true },
  });
  fireEvent(target, event);
  return event;
}

function compatibilityClick(target: HTMLElement) {
  fireEvent.mouseDown(target, { button: 0, clientX: 100, clientY: 100 });
  fireEvent.mouseUp(target, { button: 0, clientX: 100, clientY: 100 });
  fireEvent.click(target, { detail: 1, clientX: 100, clientY: 100 });
}

describe("Workout column filters", () => {
  test.each(["mouse", "touch", "pen"])(
    "the nested comparison %s portal owns choices and outside-parent controls stay untouched",
    async (kind) => {
      const { header, user, onApply, onSort } = setup("duration");
      fireEvent.keyDown(header, { key: "ArrowDown" });
      const parent = screen.getByRole("dialog");
      await user.click(within(parent).getByRole("button", { name: "Enable" }));
      const operator = within(parent).getByRole("button", { name: "Comparison operator" });
      await user.click(operator);
      const choice = screen.getByRole("menuitemradio", { name: "\u2265" });
      expect(pointer(choice, "pointerdown", kind).defaultPrevented).toBe(false);
      pointer(choice, "pointerup", kind);
      compatibilityClick(choice);
      expect(operator).toHaveTextContent("\u2265");
      expect(parent).toBeInTheDocument();
      expect(screen.queryByRole("menu")).toBeNull();
      expect(onApply).not.toHaveBeenCalled();
      await user.click(operator);
      const apply = within(parent).getByRole("button", { name: "Apply" });
      pointer(apply, "pointerdown", kind);
      pointer(apply, "pointerup", kind);
      compatibilityClick(apply);
      expect(screen.queryByRole("menu")).toBeNull();
      expect(parent).toBeInTheDocument();
      expect(onApply).not.toHaveBeenCalled();
      expect(onSort).not.toHaveBeenCalled();
      pointer(apply, "pointerdown", kind, 2);
      pointer(apply, "pointerup", kind, 2);
      compatibilityClick(apply);
      expect(onApply).toHaveBeenCalledOnce();
      expect(onApply.mock.calls[0][0]).toMatchObject({ enabled: true, operator: "gte" });
      expect(screen.queryByRole("dialog")).toBeNull();
    },
  );

  test.each(["mouse", "touch", "pen"])(
    "outside-all %s dismissal closes comparison and filter without stranding either owner",
    async (kind) => {
      const { header, user, onApply, onSort, onOutside } = setup("duration");
      fireEvent.keyDown(header, { key: "ArrowDown" });
      await user.click(screen.getByRole("button", { name: "Enable" }));
      await user.click(screen.getByRole("button", { name: "Comparison operator" }));
      expect(screen.getByRole("menu")).toBeInTheDocument();
      const target = screen.getByRole("button", { name: "Outside" });
      pointer(target, "pointerdown", kind);
      pointer(target, "pointerup", kind);
      compatibilityClick(header);
      expect(screen.queryByRole("menu")).toBeNull();
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(onSort).not.toHaveBeenCalled();
      expect(onApply).not.toHaveBeenCalled();
      expect(onOutside).not.toHaveBeenCalled();
      pointer(target, "pointerdown", kind, 2);
      pointer(target, "pointerup", kind, 2);
      compatibilityClick(target);
      expect(onOutside).toHaveBeenCalledOnce();
      fireEvent.keyDown(header, { key: "ArrowDown" });
      expect(screen.getByRole("button", { name: "Enable" })).toBeInTheDocument();
    },
  );

  test("Escape closes only the comparison menu and restores its trigger before the parent filter", async () => {
    const { header, user, onApply } = setup("duration");
    fireEvent.keyDown(header, { key: "ArrowDown" });
    await user.click(screen.getByRole("button", { name: "Enable" }));
    const operator = screen.getByRole("button", { name: "Comparison operator" });
    operator.focus();
    await user.keyboard("{ArrowDown}{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await waitFor(() => expect(operator).toHaveFocus());
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onApply).not.toHaveBeenCalled();
  });

  test.each(["mouse", "touch", "pen"])(
    "consumes only the outside %s activation, including a retargeted compatibility click",
    async (pointerType) => {
      const { header, onSort, onApply, onOutside } = setup("type");
      fireEvent.keyDown(header, { key: "ArrowDown" });
      const dialog = screen.getByRole("dialog");
      fireEvent.click(within(dialog).getByRole("checkbox", { name: "Workout type 01" }));
      const outside = screen.getByRole("button", { name: "Outside" });
      expect(pointer(outside, "pointerdown", pointerType).defaultPrevented).toBe(true);
      expect(screen.queryByRole("dialog")).toBeNull();
      pointer(outside, "pointerup", pointerType);
      // A compatibility click may be retargeted to the filter header after its popup disappears.
      compatibilityClick(header);
      expect(onOutside).not.toHaveBeenCalled();
      expect(onSort).not.toHaveBeenCalled();
      expect(onApply).not.toHaveBeenCalled();
      expect(pointer(header, "pointerdown", pointerType, 2).defaultPrevented).toBe(false);
      pointer(header, "pointerup", pointerType, 2);
      compatibilityClick(header);
      expect(onSort).toHaveBeenCalledOnce();
      fireEvent.keyDown(header, { key: "ArrowDown" });
      expect(screen.getByRole("checkbox", { name: "Workout type 01" })).toBeChecked();
    },
  );

  test.each(["mouse", "touch", "pen"])(
    "an unused %s dismissal guard releases on the next independent gesture immediately",
    (pointerType) => {
      const { header, onOutside, onSort } = setup();
      fireEvent.keyDown(header, { key: "ArrowDown" });
      const outside = screen.getByRole("button", { name: "Outside" });
      pointer(document.body, "pointerdown", pointerType);
      pointer(document.body, "pointerup", pointerType);
      // There is no compatibility click for the dismissing gesture; mouse IDs may be reused.
      expect(pointer(outside, "pointerdown", pointerType).defaultPrevented).toBe(false);
      pointer(outside, "pointerup", pointerType);
      compatibilityClick(outside);
      expect(onOutside).toHaveBeenCalledOnce();
      pointer(header, "pointerdown", pointerType);
      pointer(header, "pointerup", pointerType);
      compatibilityClick(header);
      expect(onSort).toHaveBeenCalledOnce();
    },
  );

  test("outside editing and focus dismissal preserve selection and coordinate-free keyboard activation", async () => {
    const release = installFocusVisibility();
    try {
      const { header, onOutside, onSort, user } = setup();
      await act(async () => {
        fireEvent.keyDown(header, { key: "ArrowDown" });
      });
      const field = screen.getByRole("textbox", { name: "Outside text" }) as HTMLInputElement;
      await user.click(field);
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(field).toHaveFocus();
      await act(async () => field.setSelectionRange(0, 8));
      expect(field.selectionStart).toBe(0);
      expect(field.selectionEnd).toBe(8);
      await user.keyboard("Changed");
      expect(field).toHaveValue("Changed outside text");
      await act(async () => {
        fireEvent.keyDown(header, { key: "ArrowDown" });
      });
      await waitFor(() => expect(screen.getByRole("button", { name: "None" })).toHaveFocus());
      const outside = screen.getByRole("button", { name: "Outside" });
      await act(async () => outside.focus());
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(outside).toHaveFocus();
      fireEvent.click(outside, { detail: 0 });
      expect(onOutside).toHaveBeenCalledOnce();
      fireEvent.click(header, { detail: 0 });
      expect(onSort).toHaveBeenCalledOnce();
    } finally {
      release();
    }
  });

  test("a dismissal without a compatibility click cannot swallow coordinate-free keyboard activation", () => {
    const { header, onOutside, onSort } = setup();
    fireEvent.keyDown(header, { key: "ArrowDown" });
    const outside = screen.getByRole("button", { name: "Outside" });
    pointer(outside, "pointerdown", "touch");
    pointer(outside, "pointerup", "touch");
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(outside, { detail: 0 });
    expect(onOutside).toHaveBeenCalledOnce();
    fireEvent.click(header, { detail: 0 });
    expect(onSort).toHaveBeenCalledOnce();
  });

  test("inside pointer/scroll/selection defaults remain native and Escape restores the header", async () => {
    const { header, onApply, user } = setup("duration");
    fireEvent.keyDown(header, { key: "ArrowDown" });
    await user.click(screen.getByRole("button", { name: "Enable" }));
    await user.tab();
    expect(screen.getByRole("button", { name: "Comparison operator" })).toHaveFocus();
    const slider = screen.getByRole("slider");
    expect(pointer(slider, "pointerdown", "touch").defaultPrevented).toBe(false);
    expect(pointer(slider, "pointermove", "touch").defaultPrevented).toBe(false);
    expect(pointer(slider, "pointerup", "touch").defaultPrevented).toBe(false);
    expect(fireEvent.scroll(screen.getByRole("dialog"))).toBe(true);
    expect(fireEvent.contextMenu(slider)).toBe(true);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    const selection = document.getSelection()!,
      range = document.createRange();
    range.selectNodeContents(screen.getByText("Show duration range"));
    selection.removeAllRanges();
    selection.addRange(range);
    fireEvent(document, new Event("selectionchange"));
    expect(selection.toString()).toBe("Show duration range");
    selection.removeAllRanges();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(header).toHaveFocus());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onApply).not.toHaveBeenCalled();
  });

  test("dismissal cannot leave sort or the next long-press filter blocked", async () => {
    const { header, onSort, onApply, user } = setup();
    fireEvent.keyDown(header, { key: "ArrowDown" });
    pointer(document.body, "pointerdown", "touch");
    pointer(document.body, "pointerup", "touch");
    vi.useFakeTimers();
    try {
      pointer(header, "pointerdown", "touch", 2);
      act(() => vi.advanceTimersByTime(500));
      expect(screen.getByRole("dialog", { name: "Show days of week" })).toBeInTheDocument();
      pointer(header, "pointerup", "touch", 2);
      compatibilityClick(header);
      expect(onSort).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(header).toHaveFocus());
    await user.keyboard("{Enter}");
    expect(onSort).toHaveBeenCalledOnce();
    expect(onApply).not.toHaveBeenCalled();
  });

  test("newer independent menu and dialog controls retain their activation and focus ownership", async () => {
    const { header, user, onSort } = setup();
    for (const role of ["menu", "dialog", "alertdialog"]) {
      const layer = document.createElement("div"),
        action = document.createElement("button"),
        activate = vi.fn();
      layer.setAttribute("role", role);
      action.textContent = "Other layer action";
      action.addEventListener("click", activate);
      layer.append(action);
      fireEvent.keyDown(header, { key: "ArrowDown" });
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      document.body.append(layer);
      try {
        await user.click(action);
        expect(activate).toHaveBeenCalledOnce();
        expect(action).toHaveFocus();
        expect(onSort).not.toHaveBeenCalled();
      } finally {
        layer.remove();
      }
    }
  });

  test("a newer modal retains its outside-overlay dismissal", () => {
    const { header } = setup();
    fireEvent.keyDown(header, { key: "ArrowDown" });
    const modal = document.createElement("div"),
      overlay = document.createElement("div"),
      dismissModal = vi.fn();
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    overlay.addEventListener("pointerdown", dismissModal);
    document.body.append(overlay, modal);
    try {
      expect(pointer(overlay, "pointerdown", "touch").defaultPrevented).toBe(false);
      pointer(overlay, "pointerup", "touch");
      compatibilityClick(overlay);
      expect(dismissModal).toHaveBeenCalledOnce();
    } finally {
      overlay.remove();
      modal.remove();
    }
  });

  test("type Apply requires a selected type after None or unchecking the last option", async () => {
    const { header, user, onApply } = setup("type");
    header.focus();
    await user.keyboard("{ArrowDown}");
    const picker = screen.getByRole("dialog", { name: "Show workout types" });
    const apply = within(picker).getByRole("button", { name: "Apply" });
    expect(apply).toBeEnabled();
    await user.click(within(picker).getByRole("button", { name: "None" }));
    expect(apply).toBeDisabled();
    await user.click(apply);
    expect(onApply).not.toHaveBeenCalled();
    expect(picker).toBeInTheDocument();
    const type = within(picker).getByRole("checkbox", { name: "Workout type 01" });
    await user.click(type);
    expect(apply).toBeEnabled();
    await user.click(type);
    expect(apply).toBeDisabled();
    await user.click(within(picker).getByRole("button", { name: "All" }));
    expect(apply).toBeEnabled();
    await user.click(within(picker).getByRole("button", { name: "None" }));
    await user.click(type);
    await user.click(apply);
    expect(onApply).toHaveBeenCalledExactlyOnceWith(["0"]);
  });

  test("type Apply stays disabled when no types are available", async () => {
    const { header, user, onApply } = setup("type", preferences, []);
    header.focus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onApply).not.toHaveBeenCalled();
  });

  test.each(["date", "duration"] as const)(
    "%s link help dismisses on pointer exit despite popup autofocus",
    async (column) => {
      const previous = document.documentElement.dataset.inputModality;
      document.documentElement.dataset.inputModality = "pointer";
      try {
        vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
          new DOMRect(100, 100, 120, 30),
        );
        const { header, user } = setup(column);
        fireEvent.keyDown(header, { key: "ArrowDown" });
        const dialog = screen.getByRole("dialog");
        const link = within(dialog).getByRole("button", {
          name: column === "date" ? "None" : "Enable",
        });
        await waitFor(() => expect(link).toHaveFocus());
        const wrapper = link.closest(".tooltip")!.querySelector(".tooltip-trigger")!;
        const help = document.getElementById(wrapper.getAttribute("aria-describedby")!)!;
        expect(help).not.toHaveClass("is-open");
        await user.hover(link);
        expect(help).toHaveClass("is-open");
        await user.unhover(link);
        expect(link).toHaveFocus();
        expect(help).not.toHaveClass("is-open");
        await user.click(link);
        expect(link).toHaveTextContent(column === "date" ? "All" : "Disable");
        await user.unhover(link);
        await user.hover(link);
        expect(help).toHaveClass("is-open");
        await user.unhover(link);
        expect(help).not.toHaveClass("is-open");
        document.documentElement.dataset.inputModality = "keyboard";
        fireEvent.focus(link);
        expect(help).toHaveClass("is-open");
        await user.hover(link);
        await user.unhover(link);
        expect(link).toHaveFocus();
        expect(help).not.toHaveClass("is-open");
      } finally {
        if (previous === undefined) delete document.documentElement.dataset.inputModality;
        else document.documentElement.dataset.inputModality = previous;
      }
    },
  );

  test("holds for the shared 500ms and suppresses sort; a short click and Enter still sort", async () => {
    const { header, onSort, user } = setup();
    await user.click(header);
    expect(onSort).toHaveBeenCalledTimes(1);
    vi.useFakeTimers();
    fireEvent(header, new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
    act(() => vi.advanceTimersByTime(499));
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByRole("dialog", { name: "Show days of week" })).toBeInTheDocument();
    const compatibilityPress = new MouseEvent("mousedown", {
      bubbles: true,
      cancelable: true,
      button: 0,
    });
    fireEvent(header, compatibilityPress);
    expect(compatibilityPress.defaultPrevented).toBe(true);
    fireEvent(header, new MouseEvent("pointerup", { bubbles: true, button: 0 }));
    fireEvent.click(header);
    expect(onSort).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    header.focus();
    await user.keyboard("{Enter}");
    expect(onSort).toHaveBeenCalledTimes(2);
  });

  test.each(["pointerleave", "pointercancel", "blur", "scroll"])(
    "cancels an unfinished press on %s",
    (event) => {
      const { header } = setup();
      vi.useFakeTimers();
      fireEvent(header, new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
      act(() => vi.advanceTimersByTime(250));
      if (event === "pointerleave") fireEvent.pointerLeave(header);
      else fireEvent(window, new Event(event, { bubbles: true }));
      act(() => vi.advanceTimersByTime(500));
      expect(screen.queryByRole("dialog")).toBeNull();
    },
  );

  test.each(["monday", "sunday"] as const)(
    "orders weekdays from %s and commits only Apply",
    async (firstWeekday) => {
      const { header, user, onApply, onSort } = setup("date", { ...preferences, firstWeekday });
      header.focus();
      await user.keyboard(" ");
      const dialog = screen.getByRole("dialog", { name: "Show days of week" });
      expect(within(dialog).getAllByRole("checkbox")[0]).toHaveAccessibleName(
        firstWeekday === "monday" ? "Monday" : "Sunday",
      );
      expect(within(dialog).getAllByRole("checkbox")).toHaveLength(7);
      await user.click(within(dialog).getByRole("button", { name: "None" }));
      expect(onApply).not.toHaveBeenCalled();
      await user.click(screen.getByRole("button", { name: "Outside" }));
      expect(onApply).not.toHaveBeenCalled();
      header.focus();
      await user.keyboard("{ArrowDown}");
      expect(
        screen.getAllByRole("checkbox").every((item) => (item as HTMLInputElement).checked),
      ).toBe(true);
      await user.click(screen.getByRole("checkbox", { name: "Tuesday" }));
      await user.click(screen.getByRole("button", { name: "Apply" }));
      expect(onApply).toHaveBeenCalledTimes(1);
      expect(onApply.mock.calls[0][0]).not.toContain("2");
      expect(header.querySelector(".workout-filter-indicator")).toBeInTheDocument();
      header.focus();
      await user.keyboard("{ArrowDown}");
      expect(screen.getByRole("checkbox", { name: "Tuesday" })).not.toBeChecked();
      await user.click(screen.getByRole("button", { name: "All" }));
      await user.click(screen.getByRole("button", { name: "Apply" }));
      expect(onApply).toHaveBeenLastCalledWith(undefined);
      expect(header.querySelector(".workout-filter-indicator")).toBeNull();
      expect(onSort).not.toHaveBeenCalled();
    },
  );

  test("distributes type choices into 7,6,6 and keeps the complete unfiltered list", async () => {
    const { header, user } = setup("type");
    header.focus();
    await user.keyboard("{ArrowDown}");
    const columns = document.querySelectorAll(".checkbox-picker-column");
    expect([...columns].map((column) => column.querySelectorAll("input").length)).toEqual([
      7, 6, 6,
    ]);
    expect(screen.getAllByRole("checkbox")).toHaveLength(19);
    await user.click(screen.getByRole("button", { name: "None" }));
    await user.click(screen.getByRole("checkbox", { name: "Workout type 19" }));
    await user.click(screen.getByRole("button", { name: "Apply" }));
    header.focus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getAllByRole("checkbox")).toHaveLength(19);
    expect(screen.getByRole("checkbox", { name: "Workout type 19" })).toBeChecked();
  });

  test.each([
    ["duration", "0", "8100", "900", "0m", [">", "≥", "<", "≤"]],
    ["distance", "0", "20", "0.5", "0 mi", [">", "≥", "<", "≤"]],
    ["pace", "60", "990", "30", "16m 30s", ["<", "≤", ">", "≥"]],
    ["calories", "0", "4100", "100", "0 kcal", [">", "≥", "<", "≤"]],
    ["heart-rate", "0", "170", "10", "0 bpm", [">", "≥", "<", "≤"]],
    ["elevation-gain", "0", "10900", "100", "0 ft", [">", "≥", "<", "≤"]],
  ] as const)(
    "%s uses its required range, step, default and operator order",
    async (column, min, max, step, defaultValue, operators) => {
      const { header, user, onApply } = setup(column);
      header.focus();
      await user.keyboard("{ArrowDown}");
      const slider = screen.getByRole("slider");
      expect(slider).toHaveAttribute("min", min);
      expect(slider).toHaveAttribute("max", max);
      expect(slider).toHaveAttribute("step", step);
      expect(slider).toHaveAttribute("aria-valuetext", defaultValue);
      expect(slider).toBeDisabled();
      await user.click(screen.getByRole("button", { name: "Enable" }));
      expect(slider).toBeEnabled();
      await user.click(screen.getByRole("button", { name: "Comparison operator" }));
      expect(
        screen.getAllByRole("menuitemradio").map((item) => item.textContent?.replace("\u2713", "")),
      ).toEqual(operators);
      await user.click(screen.getByRole("menuitemradio", { name: operators[1] }));
      fireEvent.change(slider, { target: { value: column === "pace" ? "600" : step } });
      expect(onApply).not.toHaveBeenCalled();
      await user.click(screen.getByRole("button", { name: "Apply" }));
      expect(onApply).toHaveBeenCalledTimes(1);
      expect(onApply.mock.calls[0][0].operator).toBe(column === "pace" ? "lte" : "gte");
      if (column === "pace")
        expect(workoutFilterParams({ pace: onApply.mock.calls[0][0] })).toEqual({
          pace: { operator: "lte", value: "600", unit: "s/mi" },
        });
      expect(header.querySelector(".workout-filter-indicator")).toBeInTheDocument();
      header.focus();
      await user.keyboard("{ArrowDown}");
      await user.click(screen.getByRole("button", { name: "Disable" }));
      await user.keyboard("{Escape}");
      expect(onApply).toHaveBeenCalledTimes(1);
      expect(header.querySelector(".workout-filter-indicator")).toBeInTheDocument();
    },
  );

  test("uses exact physical conversions, metric steps and only the specified caps", () => {
    expect(numericFilterScale("duration", { ...extents, duration: "200000" }, "imperial").max).toBe(
      86400,
    );
    expect(
      numericFilterScale(
        "pace",
        { ...extents, pace: { value: "1000", unit: "min/km" } },
        "imperial",
      ).max,
    ).toBe(3600);
    expect(numericFilterScale("distance", extents, "imperial").toCanonical(0.5)).toBe("0.804672");
    expect(numericFilterScale("distance", extents, "metric").max).toBe(32);
    expect(numericFilterScale("distance", extents, "metric").step).toBe(0.5);
    expect(numericFilterScale("elevation-gain", extents, "imperial").toCanonical(100)).toBe(
      "30.48",
    );
    expect(numericFilterScale("elevation-gain", extents, "metric").step).toBe(25);
    expect(numericFilterScale("elevation-gain", extents, "metric").max).toBe(3300);
    expect(checkboxColumns(Array.from({ length: 12 })).map((items) => items.length)).toEqual([
      6, 6,
    ]);
    expect(checkboxColumns(Array.from({ length: 16 })).map((items) => items.length)).toEqual([
      8, 8,
    ]);
  });
});
