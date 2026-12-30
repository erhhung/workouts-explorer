import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useState } from "react";
import { NavigationPane } from "./NavigationPane";
import { RetainedTab } from "./RetainedTab";
import * as Popover from "@radix-ui/react-popover";
import { useNavigationPanePopup } from "../navigationPanePopup";
import { LabeledDropdown, LabeledDropdownItem } from "./LabeledDropdown";

const key = "workouts:navigation-pane:collapsed";
afterEach(() => vi.unstubAllGlobals());
beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("min-width"),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});
function Pane({ title = "Reports" }: { title?: string }) {
  return (
    <NavigationPane title={title} controls={<button>Select date range</button>}>
      <button aria-current="page">Consistency</button>
      <button>New coverage</button>
    </NavigationPane>
  );
}
function collapse(title = "Reports") {
  fireEvent.click(screen.getByRole("button", { name: `Collapse ${title} navigation` }));
  act(() => vi.advanceTimersByTime(300));
}
function phoneWidth(initialWide = false) {
  let wide = initialWide;
  const listeners = new Set<() => void>();
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() {
      return query.includes("min-width") ? wide : query.includes("reduced-motion");
    },
    addEventListener(_type: string, listener: () => void) {
      if (query.includes("min-width")) listeners.add(listener);
    },
    removeEventListener(_type: string, listener: () => void) {
      listeners.delete(listener);
    },
  }));
  return (next: boolean) => {
    wide = next;
    listeners.forEach((listener) => listener());
  };
}
function SectionPane({ onSelect = vi.fn() }: { onSelect?: (value: string) => void }) {
  const [value, setValue] = useState("consistency");
  return (
    <NavigationPane
      title="Reports"
      label="Reports"
      controls={<button>Select date range</button>}
      value={value}
      items={[
        { value: "consistency", label: "Consistency" },
        { value: "unavailable", label: "Unavailable", disabled: true },
        { value: "coverage", label: "New coverage" },
      ]}
      onSelect={(next) => {
        onSelect(next);
        setValue(next);
      }}
    />
  );
}

test("phone sections replace the old heading and choices, keep controls mounted and restore the selected desktop pane", async () => {
  const resize = phoneWidth();
  const selected = vi.fn();
  render(<SectionPane onSelect={selected} />);
  const controls = screen.getByRole("button", { name: "Select date range" });
  const trigger = screen.getByRole("button", { name: "Reports Consistency" });
  expect(screen.queryByRole("heading", { name: "Reports" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Consistency" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Collapse Reports/ })).not.toBeInTheDocument();
  await userEvent.click(trigger);
  await userEvent.click(screen.getByRole("menuitem", { name: "New coverage" }));
  await waitFor(() => expect(selected).toHaveBeenCalledExactlyOnceWith("coverage"));
  expect(screen.getByRole("button", { name: /Reports New coverage/ })).toHaveAccessibleName(
    "Reports New coverage",
  );
  act(() => resize(true));
  const current = screen.getByRole("button", { name: "New coverage" });
  expect(current).toHaveAttribute("aria-current", "page");
  expect(current).toHaveFocus();
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Select date range" })).toBe(controls);
  act(() => resize(false));
  expect(screen.getByRole("button", { name: /Reports New coverage/ })).toHaveFocus();
  expect(screen.getByRole("button", { name: /Reports New coverage/ })).toHaveAccessibleName(
    "Reports New coverage",
  );
  expect(screen.getByRole("button", { name: "Select date range" })).toBe(controls);
});

test("phone shortcuts use explicit enabled sections and preserve the saved collapsed rail through a popup resize", async () => {
  const resize = phoneWidth();
  localStorage.setItem(key, "true");
  const selected = vi.fn();
  render(<SectionPane onSelect={selected} />);
  fireEvent.keyDown(document, { key: "ArrowDown", shiftKey: true });
  expect(selected).toHaveBeenCalledExactlyOnceWith("coverage");
  const trigger = screen.getByRole("button", { name: "Reports New coverage" });
  await userEvent.click(trigger);
  fireEvent.keyDown(document, { key: "ArrowUp", shiftKey: true });
  expect(selected).toHaveBeenCalledOnce();
  act(() => resize(true));
  await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
  const rail = await screen.findByRole("button", { name: "Preview Reports navigation" });
  await waitFor(() => expect(rail).toHaveFocus());
  expect(screen.getByRole("complementary")).toHaveAttribute("data-open", "false");
  expect(localStorage.getItem(key)).toBe("true");
  act(() => resize(false));
  expect(screen.getByRole("button", { name: "Reports New coverage" })).toHaveFocus();
  expect(localStorage.getItem(key)).toBe("true");
});

test("automatic Map panes never become section pickers at phone widths", () => {
  phoneWidth();
  render(
    <NavigationPane title="Workout Routes" autoCollapseCanvasWidth={696}>
      <fieldset>
        <legend>Workout routes</legend>
        <button>Map control</button>
      </fieldset>
    </NavigationPane>,
  );
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Map control" })).toBeInTheDocument();
  expect(screen.getByRole("complementary")).toHaveClass("navigation-pane--automatic");
});
test("defaults open and hides every original control only after the closing animation", () => {
  vi.useFakeTimers();
  render(<Pane />);
  const content = screen.getByRole("button", { name: "Select date range" }).parentElement!;
  expect(screen.getByRole("complementary")).toHaveAttribute("data-open", "true");
  fireEvent.click(screen.getByRole("button", { name: "Collapse Reports navigation" }));
  expect(content).toHaveAttribute("inert");
  expect(content).toHaveAttribute("data-visible", "true");
  act(() => vi.advanceTimersByTime(299));
  expect(content).toHaveAttribute("data-visible", "true");
  act(() => vi.advanceTimersByTime(1));
  expect(content).toHaveAttribute("data-visible", "false");
  expect(screen.queryByRole("button", { name: "Select date range" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Preview Reports navigation" })).toBeVisible();
  expect(localStorage.getItem(key)).toBe("true");
});

test("automatic canvas mode follows width without a manual pin or storage mutation and owns portaled controls", () => {
  vi.useFakeTimers();
  localStorage.setItem(key, "true");
  const style = document.createElement("style");
  style.textContent = ".navigation-pane--automatic .navigation-pane-content{width:335px}";
  document.head.append(style);
  let width = 1032;
  const client = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.classList.contains("map-page") ? width : 0;
  });
  const tree = (keepOpen = false) => (
    <>
      <main className="map-page">
        <NavigationPane
          title="Workout Routes"
          paneLabel="Map controls"
          autoCollapseCanvasWidth={696}
          headingSelector="legend"
          keepOpen={keepOpen}
        >
          <fieldset>
            <legend>Workout routes</legend>
            <button>Pane control</button>
          </fieldset>
        </NavigationPane>
      </main>
      <button>Outside</button>
    </>
  );
  const view = render(tree());
  act(() => vi.advanceTimersByTime(300));
  const pane = screen.getByRole("complementary", { name: "Map controls" });
  expect(pane).toHaveAttribute("data-open", "false");
  expect(screen.queryByRole("button", { name: /Collapse Workout Routes/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Preview Workout Routes navigation" }));
  expect(pane).toHaveAttribute("data-open", "true");
  view.rerender(tree(true));
  fireEvent.pointerDown(screen.getByRole("button", { name: "Outside" }));
  expect(pane).toHaveAttribute("data-open", "true");
  view.rerender(tree(false));
  expect(pane).toHaveAttribute("data-open", "true");
  fireEvent.pointerDown(screen.getByRole("button", { name: "Outside" }));
  expect(pane).toHaveAttribute("data-open", "false");
  width = 1376;
  fireEvent(window, new Event("resize"));
  expect(pane).toHaveAttribute("data-open", "true");
  expect(pane).toHaveAttribute("data-pinned", "true");
  width = 1032;
  fireEvent(window, new Event("resize"));
  expect(pane).toHaveAttribute("data-open", "false");
  expect(localStorage.getItem(key)).toBe("true");
  view.unmount();
  style.remove();
  client.mockRestore();
});
test("hover preview is temporary and right chevrons pin it open globally", () => {
  vi.useFakeTimers();
  render(
    <>
      <Pane />
      <Pane title="Accounts" />
    </>,
  );
  collapse();
  const pane = screen.getByRole("complementary", { name: "Reports navigation pane" });
  fireEvent.pointerLeave(pane, { pointerType: "mouse" });
  fireEvent.pointerEnter(pane, { pointerType: "mouse" });
  expect(pane).toHaveAttribute("data-open", "true");
  expect(localStorage.getItem(key)).toBe("true");
  expect(within(pane).getByRole("button", { name: "Consistency" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  fireEvent.pointerLeave(pane, { pointerType: "mouse" });
  expect(pane).toHaveAttribute("data-open", "false");
  act(() => vi.advanceTimersByTime(300));
  fireEvent.click(within(pane).getByRole("button", { name: "Preview Reports navigation" }));
  fireEvent.click(within(pane).getByRole("button", { name: "Keep Reports navigation open" }));
  expect(screen.getByRole("complementary", { name: "Accounts navigation pane" })).toHaveAttribute(
    "data-open",
    "true",
  );
  expect(localStorage.getItem(key)).toBe("false");
});
test("touch and keyboard can preview, Escape/outside dismiss, and stored collapse survives remount", () => {
  vi.useFakeTimers();
  render(
    <>
      <Pane />
      <button>Outside</button>
    </>,
  );
  collapse();
  cleanup();
  render(
    <>
      <Pane title="OSM Maps" />
      <button>Outside</button>
    </>,
  );
  const pane = screen.getByRole("complementary");
  expect(pane).toHaveAttribute("data-open", "false");
  fireEvent.click(screen.getByRole("button", { name: "Preview OSM Maps navigation" }));
  act(() => vi.advanceTimersByTime(40));
  act(() => vi.advanceTimersByTime(300));
  expect(screen.getByRole("button", { name: "Keep OSM Maps navigation open" })).toHaveFocus();
  fireEvent.keyDown(pane, { key: "Escape" });
  act(() => vi.advanceTimersByTime(300));
  expect(screen.getByRole("button", { name: "Preview OSM Maps navigation" })).toHaveFocus();
  fireEvent.click(screen.getByRole("button", { name: "Preview OSM Maps navigation" }));
  fireEvent.pointerDown(screen.getByRole("button", { name: "Outside" }));
  expect(pane).toHaveAttribute("data-open", "false");
  expect(localStorage.getItem(key)).toBe("true");
});

test.each(["touch", "mouse"])(
  "outside %s dismisses an unpinned pane with input-appropriate action ownership",
  (pointerType) => {
    vi.useFakeTimers();
    const action = vi.fn();
    render(
      <>
        <Pane />
        <button onClick={action}>Content action</button>
      </>,
    );
    collapse();
    fireEvent.click(screen.getByRole("button", { name: "Preview Reports navigation" }));
    const button = screen.getByRole("button", { name: "Content action" });
    const send = (type: string, id = 1) => {
      const event = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: 100,
        clientY: 100,
      });
      Object.defineProperties(event, {
        pointerType: { value: pointerType },
        pointerId: { value: id },
        isPrimary: { value: true },
      });
      fireEvent(button, event);
    };
    send("pointerdown");
    send("pointerup");
    fireEvent(button, new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
    expect(screen.getByRole("complementary")).toHaveAttribute("data-open", "false");
    expect(action).toHaveBeenCalledTimes(pointerType === "touch" ? 0 : 1);
    send("pointerdown", 2);
    send("pointerup", 2);
    fireEvent.click(button);
    expect(action).toHaveBeenCalledTimes(pointerType === "touch" ? 1 : 2);
  },
);
test("retained tabs share pinned state and never retain a transient preview on return", () => {
  vi.useFakeTimers();
  const tree = (active: boolean) => (
    <>
      <RetainedTab id="accounts" active={active}>
        <Pane title="Accounts" />
      </RetainedTab>
      <RetainedTab id="osm" active={!active}>
        <Pane title="OSM Maps" />
      </RetainedTab>
    </>
  );
  const view = render(tree(true));
  collapse("Accounts");
  fireEvent.click(screen.getByRole("button", { name: "Preview Accounts navigation" }));
  view.rerender(tree(false));
  expect(screen.getByRole("complementary")).toHaveAttribute("data-open", "false");
  view.rerender(tree(true));
  expect(screen.getByRole("complementary")).toHaveAttribute("data-open", "false");
});
test("cross-window storage updates apply without remounting or changing menu selection", () => {
  render(<Pane />);
  act(() => {
    localStorage.setItem(key, "true");
    window.dispatchEvent(new StorageEvent("storage", { key, newValue: "true" }));
  });
  expect(screen.getByRole("complementary")).toHaveAttribute("data-open", "false");
  act(() => {
    localStorage.removeItem(key);
    window.dispatchEvent(new StorageEvent("storage", { key, newValue: null }));
  });
  expect(screen.getByRole("button", { name: "Consistency" })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("manual collapse closes a framed portal and invalidates a selected action awaiting focus release", async () => {
  phoneWidth(true);
  const selected = vi.fn();
  render(
    <>
      <NavigationPane title="Reports">
        <LabeledDropdown label="Period" value="Current" onReturnFocus={selected}>
          <LabeledDropdownItem onSelect={selected}>Open editor</LabeledDropdownItem>
        </LabeledDropdown>
      </NavigationPane>
      <input aria-label="Outside editor" />
    </>,
  );
  const trigger = screen.getByRole("button", { name: "Period Current" });
  await userEvent.click(trigger);
  fireEvent.click(screen.getByRole("menuitem", { name: "Open editor" }));
  fireEvent.click(screen.getByRole("button", { name: "Collapse Reports navigation" }));
  // Reveal before Radix's deferred close handoff: the old action/focus lease stays invalid.
  fireEvent.click(screen.getByRole("button", { name: "Preview Reports navigation" }));
  const outside = screen.getByRole("textbox", { name: "Outside editor" });
  outside.focus();
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  expect(selected).not.toHaveBeenCalled();
  expect(outside).toHaveFocus();
  expect(trigger).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  await userEvent.click(trigger);
  await userEvent.click(screen.getByRole("menuitem", { name: "Open editor" }));
  await waitFor(() => expect(selected).toHaveBeenCalledTimes(2));
});

test("registered non-framed portals own editor interaction and close on pane hiding without closing independent dialogs", async () => {
  phoneWidth(true);
  function Popup() {
    const [open, setOpen] = useState(false);
    const { visible, isVisible, popupRef } = useNavigationPanePopup<HTMLDivElement>(() =>
      setOpen(false),
    );
    return (
      <Popover.Root open={visible && open} onOpenChange={setOpen}>
        <Popover.Trigger>Search choices</Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            ref={popupRef}
            aria-label="Choice search"
            onCloseAutoFocus={(event) => {
              if (!isVisible()) event.preventDefault();
            }}
          >
            <input aria-label="Choice query" />
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    );
  }
  render(
    <>
      <NavigationPane title="Reports">
        <Popup />
      </NavigationPane>
      <div role="dialog" aria-label="Independent editor">
        <input aria-label="Dialog query" />
      </div>
    </>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Collapse Reports navigation" }));
  fireEvent.click(await screen.findByRole("button", { name: "Preview Reports navigation" }));
  const trigger = screen.getByRole("button", { name: "Search choices" });
  await userEvent.click(trigger);
  // Registration, rather than an aria-controls lookup, owns this portaled editor.
  trigger.removeAttribute("aria-controls");
  const query = screen.getByRole("textbox", { name: "Choice query" });
  await userEvent.type(query, "retained query");
  expect(screen.getByRole("complementary")).toHaveAttribute("data-open", "true");
  const dialogQuery = screen.getByRole("textbox", { name: "Dialog query" });
  fireEvent.pointerDown(dialogQuery, { pointerType: "mouse" });
  dialogQuery.focus();
  expect(screen.getByRole("complementary")).toHaveAttribute("data-open", "false");
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Choice search" })).toBeNull());
  expect(dialogQuery).toHaveFocus();
  expect(screen.getByRole("dialog", { name: "Independent editor" })).toBeInTheDocument();
  await userEvent.type(dialogQuery, "native editing");
  expect(dialogQuery).toHaveValue("native editing");
  fireEvent.click(await screen.findByRole("button", { name: "Preview Reports navigation" }));
  expect(screen.queryByRole("dialog", { name: "Choice search" })).toBeNull();
});

test.each([false, true])(
  "a superseded framed dropdown cannot reclaim a fresh popup's focus or action (select new: %s)",
  async (selectNew) => {
    phoneWidth(true);
    const selected = vi.fn();
    const restored = vi.fn();
    render(
      <NavigationPane title="Reports">
        <LabeledDropdown label="Period" value="Current" onReturnFocus={restored}>
          <LabeledDropdownItem current onSelect={selected}>
            Current
          </LabeledDropdownItem>
          <LabeledDropdownItem onSelect={selected}>Open editor</LabeledDropdownItem>
        </LabeledDropdown>
      </NavigationPane>,
    );
    const trigger = screen.getByRole("button", { name: "Period Current" });
    await userEvent.click(trigger);
    fireEvent.click(screen.getByRole("menuitem", { name: "Open editor" }));
    fireEvent.click(screen.getByRole("button", { name: "Collapse Reports navigation" }));
    fireEvent.click(screen.getByRole("button", { name: "Preview Reports navigation" }));
    fireEvent.keyDown(trigger, { key: "ArrowUp" });
    const current = screen.getByRole("menuitem", { name: "Current" });
    current.focus();
    if (selectNew) fireEvent.click(current);
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    if (selectNew) {
      expect(selected).toHaveBeenCalledOnce();
      expect(restored).toHaveBeenCalledOnce();
      expect(trigger).toHaveAttribute("aria-expanded", "false");
    } else {
      expect(current).toHaveFocus();
      expect(trigger).toHaveAttribute("aria-expanded", "true");
      expect(selected).not.toHaveBeenCalled();
      expect(restored).not.toHaveBeenCalled();
    }
  },
);

test("collapsed section shortcuts retain active-tab, editor and modal ownership without opening the pane", () => {
  vi.useFakeTimers();
  const changed = vi.fn();
  function Sections({ title }: { title: string }) {
    const [selected, setSelected] = useState(0);
    return (
      <NavigationPane title={title}>
        {["First", "Second", "Third"].map((label, index) => (
          <button
            key={label}
            aria-current={selected === index ? "page" : undefined}
            onClick={() => {
              setSelected(index);
              changed(title, index);
            }}
          >
            {label}
          </button>
        ))}
      </NavigationPane>
    );
  }
  render(
    <>
      <RetainedTab id="reports" active>
        <Sections title="Reports" />
      </RetainedTab>
      <RetainedTab id="accounts" active={false}>
        <Sections title="Accounts" />
      </RetainedTab>
      <input aria-label="Editor" />
    </>,
  );
  collapse();
  const pane = screen.getByRole("complementary");
  fireEvent.keyDown(document, { key: "ArrowDown", shiftKey: true });
  fireEvent.keyDown(document, { key: "ArrowDown", shiftKey: true });
  fireEvent.keyDown(document, { key: "ArrowUp", shiftKey: true });
  expect(changed.mock.calls).toEqual([
    ["Reports", 1],
    ["Reports", 2],
    ["Reports", 1],
  ]);
  expect(pane).toHaveAttribute("data-open", "false");
  expect(pane.querySelector(".navigation-pane-content")).toHaveAttribute("inert");
  const editor = screen.getByRole("textbox");
  editor.focus();
  expect(fireEvent.keyDown(editor, { key: "ArrowDown", shiftKey: true })).toBe(true);
  editor.blur();
  const modal = document.createElement("div");
  modal.setAttribute("role", "dialog");
  document.body.append(modal);
  expect(fireEvent.keyDown(document, { key: "ArrowDown", shiftKey: true })).toBe(true);
  modal.remove();
  expect(changed).toHaveBeenCalledTimes(3);
  expect(localStorage.getItem(key)).toBe("true");
});
