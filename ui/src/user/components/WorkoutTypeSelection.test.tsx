import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import * as Dialog from "../../common/components/Dialog";
import { NavigationPane } from "../../common/components/NavigationPane";
import { RetainedTab } from "../../common/components/RetainedTab";
import { installFocusVisibility } from "../../common/focusVisibility";
import { WorkoutTypeSelection } from "./WorkoutTypeSelection";

const workouts = [
  { id: "run-1", type: { id: "run", key: "outdoor-run", name: "Outdoor run" } },
  { id: "run-2", type: { id: "run", key: "outdoor-run", name: "Outdoor run" } },
  { id: "walk-1", type: { id: "walk", key: "outdoor-walk", name: "Outdoor walk" } },
];

function setup(initial?: string[]) {
  const onApply = vi.fn();
  const onToggle = vi.fn();
  function Harness() {
    const [ids, setIds] = useState(initial);
    const allSelected = ids === undefined || ids.length === workouts.length;
    return (
      <WorkoutTypeSelection
        workouts={workouts}
        selectedIds={ids}
        allSelected={allSelected}
        onToggleAll={() => {
          onToggle();
          setIds(allSelected ? [] : undefined);
        }}
        onApply={(next) => {
          onApply(next);
          setIds(next);
        }}
      />
    );
  }
  const view = render(<Harness />);
  const user = userEvent.setup();
  const checkbox = screen.getByRole("checkbox", { name: "Select all workout routes" });
  return { ...view, user, checkbox, onApply, onToggle };
}

function setupTooltipInteraction() {
  const view = setup();
  const disposeFocus = installFocusVisibility();
  const originalHitTest = Object.getOwnPropertyDescriptor(document, "elementFromPoint");
  let hit: Element | null = view.checkbox;
  Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => hit });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.classList.contains("tooltip-content")
      ? new DOMRect(0, 0, 320, 80)
      : new DOMRect(40, 200, 16, 16);
  });
  return {
    ...view,
    pointAt(element: Element | null) {
      hit = element;
    },
    dispose() {
      disposeFocus();
      if (originalHitTest) Object.defineProperty(document, "elementFromPoint", originalHitTest);
      else Reflect.deleteProperty(document, "elementFromPoint");
    },
  };
}

describe("workout type selection", () => {
  function mouseInput() {
    const event = new MouseEvent("pointermove", { bubbles: true });
    Object.defineProperty(event, "pointerType", { value: "mouse" });
    fireEvent(document.body, event);
  }
  test.each([
    { initial: undefined, all: true },
    { initial: ["run-1", "run-2", "walk-1"], all: true },
    { initial: ["run-1", "walk-1"], all: false },
    { initial: [], all: false },
  ])(
    "None/All edits the draft, with matching help, until Apply ($initial)",
    async ({ initial, all }) => {
      const { user, checkbox, onApply, onToggle } = setup(initial);
      const open = async () => {
        checkbox.focus();
        await user.keyboard("{ArrowDown}");
        return screen.getByRole("dialog", { name: "Show workout types" });
      };
      let picker = await open();
      const toggle = within(picker).getByRole("button", {
        name: all ? "None" : "All",
      });
      const trigger = toggle.closest(".tooltip")!.querySelector(".tooltip-trigger")!;
      const help = document.getElementById(trigger.getAttribute("aria-describedby")!)!;
      expect(help).toHaveClass("tooltip-content--portal");
      expect(help).toHaveTextContent(all ? "Deselect all" : "Select all");
      expect(toggle).not.toHaveAttribute("title");
      await user.click(toggle);
      expect(within(picker).getByRole("button", { name: "Apply" })).toBeEnabled();
      for (const option of within(picker).getAllByRole("checkbox"))
        expect(option).toHaveProperty("checked", !all);
      expect(toggle).toHaveTextContent(all ? "All" : "None");
      expect(help).toHaveTextContent(all ? "Select all" : "Deselect all");
      expect(onApply).not.toHaveBeenCalled();
      expect(onToggle).not.toHaveBeenCalled();
      await user.click(within(picker).getByRole("button", { name: "Cancel" }));
      picker = await open();
      await user.click(within(picker).getByRole("button", { name: all ? "None" : "All" }));
      await user.click(within(picker).getByRole("button", { name: "Apply" }));
      expect(onApply).toHaveBeenCalledExactlyOnceWith(all ? [] : ["run-1", "run-2", "walk-1"]);
      expect(onToggle).not.toHaveBeenCalled();
    },
  );

  test("None appears only while every type checkbox is checked", async () => {
    const { user, checkbox } = setup();
    checkbox.focus();
    await user.keyboard("{ArrowDown}");
    const picker = screen.getByRole("dialog", { name: "Show workout types" });
    const walk = within(picker).getByRole("checkbox", { name: "Outdoor walk" });
    expect(within(picker).getByRole("button", { name: "None" })).toBeInTheDocument();
    await user.click(walk);
    expect(within(picker).getByRole("button", { name: "All" })).toBeInTheDocument();
    await user.click(walk);
    const none = within(picker).getByRole("button", { name: "None" });
    none.focus();
    await user.keyboard("{Enter}");
    for (const option of within(picker).getAllByRole("checkbox")) expect(option).not.toBeChecked();
    expect(within(picker).getByRole("button", { name: "All" })).toHaveFocus();
  });

  test.each([false, true])(
    "a pointer press cancels delayed help until a fresh hover (held=%s)",
    (held) => {
      const { checkbox, onToggle, dispose } = setupTooltipInteraction();
      try {
        vi.useFakeTimers();
        mouseInput();
        fireEvent.pointerEnter(checkbox);
        expect(screen.getByRole("tooltip")).toHaveClass("is-open");
        act(() => vi.advanceTimersByTime(600));
        fireEvent(
          checkbox,
          new MouseEvent("pointerdown", { bubbles: true, button: 0, buttons: 1 }),
        );
        if (!held) {
          fireEvent(checkbox, new MouseEvent("pointerup", { bubbles: true, button: 0 }));
          fireEvent.click(checkbox);
          expect(onToggle).toHaveBeenCalledTimes(1);
        }
        // Cross the 750ms hover delay before the 500ms hold can open the picker.
        act(() => vi.advanceTimersByTime(175));
        expect(screen.getByRole("tooltip")).not.toHaveClass("is-open");
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        fireEvent.pointerMove(checkbox);
        fireEvent.resize(window);
        expect(screen.getByRole("tooltip")).not.toHaveClass("is-open");
        if (held) {
          act(() => vi.advanceTimersByTime(325));
          expect(screen.getByRole("dialog", { name: "Show workout types" })).toBeInTheDocument();
          expect(
            screen.queryByText(/^Toggle checkboxes to show or hide all routes;/),
          ).not.toBeInTheDocument();
          expect(onToggle).not.toHaveBeenCalled();
        } else {
          act(() => vi.advanceTimersByTime(1000));
          expect(screen.getByRole("tooltip")).not.toHaveClass("is-open");
          fireEvent.pointerLeave(checkbox);
          fireEvent.pointerEnter(checkbox);
          expect(screen.getByRole("tooltip")).toHaveClass("is-open");
        }
      } finally {
        dispose();
      }
    },
  );

  test("re-entering with the mouse held does not restart delayed help", () => {
    const { checkbox, dispose } = setupTooltipInteraction();
    try {
      vi.useFakeTimers();
      mouseInput();
      fireEvent.pointerEnter(checkbox);
      fireEvent(checkbox, new MouseEvent("pointerdown", { bubbles: true, button: 0, buttons: 1 }));
      fireEvent.pointerLeave(checkbox);
      fireEvent(checkbox, new MouseEvent("pointerover", { bubbles: true, buttons: 1 }));
      act(() => vi.advanceTimersByTime(1000));
      expect(screen.getByRole("tooltip")).not.toHaveClass("is-open");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      fireEvent(checkbox, new MouseEvent("pointerup", { bubbles: true, button: 0 }));
      act(() => vi.advanceTimersByTime(1000));
      expect(screen.getByRole("tooltip")).not.toHaveClass("is-open");
      fireEvent.pointerLeave(checkbox);
      fireEvent.pointerEnter(checkbox);
      expect(screen.getByRole("tooltip")).toHaveClass("is-open");
    } finally {
      dispose();
    }
  });

  test.each(["Apply", "Cancel"])(
    "mouse %s restores checkbox focus without reopening its tooltip",
    async (action) => {
      const { user, checkbox, pointAt, dispose } = setupTooltipInteraction();
      try {
        await user.hover(checkbox);
        expect(screen.getByRole("tooltip")).toHaveClass("is-open");
        await user.pointer({ target: checkbox, keys: "[MouseLeft>]" });
        await screen.findByRole("dialog", { name: "Show workout types" });
        await user.pointer({ target: checkbox, keys: "[/MouseLeft]" });
        expect(
          screen.queryByText(/^Toggle checkboxes to show or hide all routes;/),
        ).not.toBeInTheDocument();
        await user.click(screen.getByRole("checkbox", { name: "Outdoor walk" }));
        const button = screen.getByRole("button", { name: action });
        pointAt(button);
        await user.click(button);
        await waitFor(() => expect(checkbox).toHaveFocus());
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 0));
        });
        expect(screen.getByRole("tooltip")).not.toHaveClass("is-open");
        pointAt(document.body);
        await user.hover(document.body);
        expect(screen.getByRole("tooltip")).not.toHaveClass("is-open");
        pointAt(checkbox);
        await user.hover(checkbox);
        expect(screen.getByRole("tooltip")).toHaveClass("is-open");
        await user.unhover(checkbox);
        expect(screen.getByRole("tooltip")).not.toHaveClass("is-open");
      } finally {
        dispose();
      }
    },
  );

  test("keyboard Apply restores checkbox focus and its keyboard help", async () => {
    const { user, checkbox, dispose } = setupTooltipInteraction();
    try {
      await user.tab();
      expect(checkbox).toHaveFocus();
      expect(screen.getByRole("tooltip")).toHaveClass("is-open");
      await user.keyboard("{ArrowDown}");
      await screen.findByRole("dialog", { name: "Show workout types" });
      await user.tab({ shift: true });
      expect(screen.getByRole("button", { name: "Apply" })).toHaveFocus();
      await user.keyboard("{Enter}");
      await waitFor(() => expect(checkbox).toHaveFocus());
      await waitFor(() => expect(screen.getByRole("tooltip")).toHaveClass("is-open"));
    } finally {
      dispose();
    }
  });

  test("keeps its panel inside the enclosing mobile dialog's accessible subtree", async () => {
    render(
      <Dialog.Root open>
        <Dialog.Portal>
          <Dialog.Content>
            <Dialog.Title>Map controls</Dialog.Title>
            <Dialog.Description>Filter the visible routes.</Dialog.Description>
            <WorkoutTypeSelection
              workouts={workouts}
              allSelected
              onToggleAll={vi.fn()}
              onApply={vi.fn()}
            />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>,
    );
    const parent = screen.getByRole("dialog", { name: "Map controls" });
    screen.getByRole("checkbox", { name: "Select all workout routes" }).focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(parent).toContainElement(screen.getByRole("dialog", { name: "Show workout types" }));
  });

  test.each([{ initial: undefined }, { initial: [] as string[] }])(
    "opens at exactly 500ms without toggling ($initial)",
    ({ initial }) => {
      const { checkbox, onToggle } = setup(initial);
      vi.useFakeTimers();
      fireEvent(checkbox, new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
      act(() => vi.advanceTimersByTime(499));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      act(() => vi.advanceTimersByTime(1));
      expect(screen.getByRole("dialog", { name: "Show workout types" })).toBeInTheDocument();
      expect(
        screen
          .getAllByRole("checkbox")
          .filter((item) => item !== checkbox)
          .map((item) => item.closest("label")?.textContent?.replace("\u2713", "")),
      ).toEqual(["Outdoor run", "Outdoor walk"]);
      for (const item of screen.getAllByRole("checkbox").filter((item) => item !== checkbox)) {
        expect(item).toHaveProperty("checked", initial === undefined);
      }
      fireEvent(checkbox, new MouseEvent("pointerup", { bubbles: true, button: 0 }));
      fireEvent.click(checkbox);
      expect(onToggle).not.toHaveBeenCalled();
      expect(checkbox).toHaveProperty("checked", initial === undefined);
    },
  );

  test("a short click still toggles all, and a subsequent hold does not", async () => {
    const { user, checkbox, onToggle } = setup();
    await user.click(checkbox);
    expect(checkbox).not.toBeChecked();
    expect(onToggle).toHaveBeenCalledTimes(1);
    vi.useFakeTimers();
    act(() => vi.advanceTimersByTime(2000));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent(checkbox, new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
    act(() => vi.advanceTimersByTime(500));
    fireEvent(checkbox, new MouseEvent("pointerup", { bubbles: true, button: 0 }));
    fireEvent.click(checkbox);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  test("keeps a pointer hold active across programmatic focus restoration", () => {
    const { checkbox, onToggle } = setup();
    vi.useFakeTimers();
    fireEvent(checkbox, new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
    act(() => vi.advanceTimersByTime(250));
    fireEvent.blur(checkbox);
    act(() => vi.advanceTimersByTime(250));
    expect(screen.getByRole("dialog", { name: "Show workout types" })).toBeInTheDocument();
    expect(onToggle).not.toHaveBeenCalled();
  });

  test.each(["Tab", "Escape"])("cancels an unfinished hold on %s", (key) => {
    const { checkbox } = setup();
    vi.useFakeTimers();
    fireEvent(checkbox, new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
    act(() => vi.advanceTimersByTime(250));
    fireEvent.keyDown(checkbox, { key });
    act(() => vi.advanceTimersByTime(250));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("partial types start unchecked; drafts apply atomically to every route of each type", async () => {
    const { user, checkbox, onApply, onToggle } = setup(["run-1", "walk-1"]);
    checkbox.focus();
    await user.keyboard("{ArrowDown}");
    const run = screen.getByRole("checkbox", { name: "Outdoor run" });
    const walk = screen.getByRole("checkbox", { name: "Outdoor walk" });
    expect(run).not.toBeChecked();
    expect(walk).toBeChecked();
    await user.click(run);
    await user.click(walk);
    expect(onApply).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Apply" }));
    expect(onApply).toHaveBeenCalledExactlyOnceWith(["run-1", "run-2"]);
    expect(onToggle).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("Cancel, outside click and Escape discard drafts; keyboard Space still toggles all", async () => {
    const { user, checkbox, onApply, onToggle } = setup();
    for (const dismiss of ["cancel", "outside", "escape"]) {
      checkbox.focus();
      await user.keyboard("{ArrowDown}");
      const run = screen.getByRole("checkbox", { name: "Outdoor run" });
      expect(run).toBeChecked();
      await user.click(run);
      if (dismiss === "cancel") await user.click(screen.getByRole("button", { name: "Cancel" }));
      else if (dismiss === "outside") await user.click(document.body);
      else await user.keyboard("{Escape}");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(onApply).not.toHaveBeenCalled();
      expect(checkbox).toBeChecked();
    }
    checkbox.focus();
    await user.keyboard(" ");
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(checkbox).not.toBeChecked();
  });

  test.each(["leave", "cancel", "blur", "unmount"])("cancels a pending hold on %s", (reason) => {
    const { checkbox, unmount } = setup();
    vi.useFakeTimers();
    fireEvent(checkbox, new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
    act(() => vi.advanceTimersByTime(250));
    if (reason === "leave") fireEvent.pointerLeave(checkbox);
    else if (reason === "cancel") fireEvent.pointerCancel(window);
    else if (reason === "blur") fireEvent.blur(window);
    else unmount();
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("describes the checkbox with the exact three-line styled help and hides it while filtering", async () => {
    const { user, checkbox } = setup();
    const help = screen.getByRole("tooltip");
    expect(checkbox).not.toHaveAttribute("title");
    expect(checkbox).toHaveAttribute("aria-describedby", help.id);
    expect(help).toHaveClass("tooltip-content--portal", "tooltip-content--multiline");
    expect(help.textContent).toBe(
      "Toggle checkboxes to show or hide all routes;\nclick and hold to filter routes by workout types\n(use space and down keys in keyboard mode)",
    );
    expect(checkbox.closest(".tooltip-trigger")).not.toHaveAttribute("tabindex");
    checkbox.focus();
    await user.keyboard("{ArrowDown}");
    expect(help).not.toBeInTheDocument();
    expect(checkbox).not.toHaveAttribute("aria-describedby");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("tooltip").id).toBe(help.id);
    expect(checkbox).toHaveAttribute("aria-describedby", help.id);
  });
});

describe("pane-owned workout type selection", () => {
  afterEach(() => vi.unstubAllGlobals());

  function setupPane() {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("min-width") || query.includes("reduced-motion"),
      addEventListener() {},
      removeEventListener() {},
    }));
    const onApply = vi.fn();
    const onToggle = vi.fn();
    const outsideAction = vi.fn();
    const insideAction = vi.fn(),
      outsidePress = vi.fn(),
      outsideHold = vi.fn();
    let hold: number | undefined;
    function Harness({ active }: { active: boolean }) {
      const [ids, setIds] = useState(["run-1", "walk-1"]);
      return (
        <>
          <RetainedTab id="map" active={active}>
            <NavigationPane title="Workout Routes">
              <fieldset>
                <legend>Workout routes</legend>
                <WorkoutTypeSelection
                  workouts={workouts}
                  selectedIds={ids}
                  allSelected={ids.length === workouts.length}
                  onToggleAll={() => {
                    onToggle();
                    setIds(ids.length === workouts.length ? [] : workouts.map(({ id }) => id));
                  }}
                  onApply={(next) => {
                    onApply(next);
                    setIds(next);
                  }}
                />
              </fieldset>
              <button onClick={insideAction}>Pane action</button>
            </NavigationPane>
          </RetainedTab>
          <button
            onPointerDown={() => {
              outsidePress();
              hold = window.setTimeout(outsideHold, 500);
            }}
            onPointerUp={() => window.clearTimeout(hold)}
            onClick={outsideAction}
          >
            Outside action
          </button>
          <input aria-label="Outside editor" />
        </>
      );
    }
    const view = render(<Harness active />);
    const checkbox = screen.getByRole("checkbox", { name: "Select all workout routes" });
    const openPicker = () => {
      fireEvent.keyDown(checkbox, { key: "ArrowDown" });
      return screen.getByRole("dialog", { name: "Show workout types" });
    };
    const collapse = () =>
      fireEvent.click(screen.getByRole("button", { name: "Collapse Workout Routes navigation" }));
    const preview = () =>
      fireEvent.click(screen.getByRole("button", { name: "Preview Workout Routes navigation" }));
    return {
      ...view,
      checkbox,
      openPicker,
      collapse,
      preview,
      onApply,
      onToggle,
      outsideAction,
      insideAction,
      outsidePress,
      outsideHold,
      clearHold: () => window.clearTimeout(hold),
      activity: (active: boolean) => view.rerender(<Harness active={active} />),
    };
  }

  function pointer(target: HTMLElement, type: string, pointerType = "touch", pointerId = 1) {
    const event = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: 100,
      clientY: 100,
    });
    Object.defineProperties(event, {
      pointerType: { value: pointerType },
      pointerId: { value: pointerId },
      isPrimary: { value: true },
    });
    fireEvent(target, event);
    return event;
  }

  test.each(["touch", "pen", "mouse"])(
    "owned portal interaction stays transactional; consecutive outside %s gestures dismiss once and then act normally",
    async (pointerType) => {
      const view = setupPane();
      view.collapse();
      view.preview();
      const popup = view.openPicker();
      expect(screen.getByRole("complementary")).not.toContainElement(popup);
      // The registered portal still owns its controls without a trigger ID lookup.
      view.checkbox.removeAttribute("aria-controls");
      const run = within(popup).getByRole("checkbox", { name: "Outdoor run" });
      expect(run).not.toBeChecked();
      await userEvent.click(run);
      expect(run).toBeChecked();
      expect(screen.getByRole("complementary")).toHaveAttribute("data-open", "true");
      const outside = screen.getByRole("button", { name: "Outside action" });
      vi.useFakeTimers();
      try {
        for (const id of [1, 2]) {
          const down = pointer(outside, "pointerdown", pointerType, id);
          if (id === 1) {
            expect(down.defaultPrevented).toBe(true);
            act(() => vi.advanceTimersByTime(501));
            expect(view.outsidePress).not.toHaveBeenCalled();
            expect(view.outsideHold).not.toHaveBeenCalled();
          }
          pointer(outside, "pointerup", pointerType, id);
          fireEvent.click(outside, { detail: 1 });
          expect(screen.getByRole("complementary")).toHaveAttribute("data-open", "false");
          expect(view.outsideAction).toHaveBeenCalledTimes(id - 1);
        }
      } finally {
        view.clearHold();
        vi.useRealTimers();
      }
      outside.focus();
      await waitFor(() => expect(popup.isConnected).toBe(false));
      expect(outside).toHaveFocus();
      view.preview();
      expect(view.checkbox).toHaveAttribute("aria-expanded", "false");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      const reopened = view.openPicker();
      expect(within(reopened).getByRole("checkbox", { name: "Outdoor run" })).not.toBeChecked();
      expect(within(reopened).getByRole("checkbox", { name: "Outdoor walk" })).toBeChecked();
      expect(view.onApply).not.toHaveBeenCalled();
      expect(view.onToggle).not.toHaveBeenCalled();
    },
  );

  test.each(["mouse", "touch", "pen"])(
    "an inside-pane %s dismissal leaves the pane open and the next action works",
    async (kind) => {
      const view = setupPane();
      view.collapse();
      view.preview();
      const popup = view.openPicker(),
        target = screen.getByRole("button", { name: "Pane action" });
      await userEvent.click(within(popup).getByRole("checkbox", { name: "Outdoor run" }));
      pointer(target, "pointerdown", kind);
      pointer(target, "pointerup", kind);
      fireEvent.click(target, { detail: 1 });
      expect(view.insideAction).not.toHaveBeenCalled();
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.getByRole("complementary")).toHaveAttribute("data-open", "true");
      pointer(target, "pointerdown", kind, 2);
      pointer(target, "pointerup", kind, 2);
      fireEvent.click(target, { detail: 1 });
      expect(view.insideAction).toHaveBeenCalledOnce();
      expect(view.onApply).not.toHaveBeenCalled();
      expect(view.onToggle).not.toHaveBeenCalled();
    },
  );

  test.each(["manual collapse", "tab hide"])(
    "%s discards a draft and invalidates deferred focus restoration even after immediate reveal",
    async (reason) => {
      const view = setupPane();
      const popup = view.openPicker();
      await userEvent.click(within(popup).getByRole("checkbox", { name: "Outdoor run" }));
      if (reason === "manual collapse") {
        view.collapse();
        view.preview();
      } else {
        view.activity(false);
        view.activity(true);
      }
      const outside = screen.getByRole("textbox", { name: "Outside editor" });
      outside.focus();
      await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
      expect(outside).toHaveFocus();
      expect(popup.isConnected).toBe(false);
      expect(view.checkbox).toHaveAttribute("aria-expanded", "false");
      const reopened = view.openPicker();
      expect(within(reopened).getByRole("checkbox", { name: "Outdoor run" })).not.toBeChecked();
      expect(within(reopened).getByRole("checkbox", { name: "Outdoor walk" })).toBeChecked();
      expect(view.onApply).not.toHaveBeenCalled();
      expect(view.onToggle).not.toHaveBeenCalled();
      await userEvent.click(within(reopened).getByRole("button", { name: "Apply" }));
      await waitFor(() => expect(view.checkbox).toHaveFocus());
      expect(view.onApply).toHaveBeenCalledExactlyOnceWith(["walk-1"]);
    },
  );

  test("manual collapse leaves the surviving rail in charge of focus", async () => {
    const view = setupPane();
    view.openPicker();
    view.collapse();
    const rail = screen.getByRole("button", { name: "Preview Workout Routes navigation" });
    rail.focus();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(rail).toHaveFocus();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(view.onApply).not.toHaveBeenCalled();
    expect(view.onToggle).not.toHaveBeenCalled();
  });

  test("a superseded popup cannot reclaim focus from a fresh popup after hide/reveal", async () => {
    const view = setupPane();
    view.openPicker();
    view.collapse();
    view.preview();
    const reopened = view.openPicker();
    const option = within(reopened).getByRole("checkbox", { name: "Outdoor run" });
    option.focus();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(option).toHaveFocus();
    await userEvent.click(within(reopened).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(view.checkbox).toHaveFocus());
    expect(view.onApply).not.toHaveBeenCalled();
    expect(view.onToggle).not.toHaveBeenCalled();
  });

  test.each(["manual collapse", "tab hide"])(
    "%s cancels an unfinished hold and its stale release across reveal, while a fresh hold still opens at 500ms",
    (reason) => {
      const view = setupPane();
      vi.useFakeTimers();
      pointer(view.checkbox, "pointerdown");
      act(() => vi.advanceTimersByTime(250));
      if (reason === "manual collapse") {
        view.collapse();
        view.preview();
      } else {
        view.activity(false);
        view.activity(true);
      }
      pointer(view.checkbox, "pointerup");
      fireEvent.click(view.checkbox, { detail: 1 });
      act(() => vi.advanceTimersByTime(1000));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(view.onApply).not.toHaveBeenCalled();
      expect(view.onToggle).not.toHaveBeenCalled();
      pointer(view.checkbox, "pointerdown", "touch", 2);
      act(() => vi.advanceTimersByTime(499));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      act(() => vi.advanceTimersByTime(1));
      expect(screen.getByRole("dialog", { name: "Show workout types" })).toBeInTheDocument();
      pointer(view.checkbox, "pointerup", "touch", 2);
      fireEvent.click(view.checkbox, { detail: 1 });
      expect(view.onToggle).not.toHaveBeenCalled();
    },
  );
});
