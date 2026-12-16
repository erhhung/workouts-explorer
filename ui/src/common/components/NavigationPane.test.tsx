import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { useState } from "react";
import { NavigationPane } from "./NavigationPane";
import { RetainedTab } from "./RetainedTab";

const key = "workouts:navigation-pane:collapsed";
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
