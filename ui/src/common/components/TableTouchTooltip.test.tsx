import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { Tooltip } from "./Tooltip";
import { installFocusVisibility } from "../focusVisibility";
import { cancelTooltipValueTap } from "./useTableTooltipTouch";
import { consumePointerActivation } from "../consumePointerActivation";

const bounds = (x: number, y: number, width: number, height: number) =>
  ({
    x,
    y,
    left: x,
    top: y,
    width,
    height,
    right: x + width,
    bottom: y + height,
    toJSON() {},
  }) as DOMRect;

beforeEach(() => {
  document.getSelection()?.removeAllRanges();
  vi.useFakeTimers();
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.classList.contains("tooltip-content")
      ? bounds(0, 0, 100, 30)
      : bounds(80, 80, 200, 60);
  });
  const original = document.createRange.bind(document);
  vi.spyOn(document, "createRange").mockImplementation(() => {
    const range = original();
    range.getClientRects = () => [bounds(100, 100, 50, 18)] as unknown as DOMRectList;
    return range;
  });
});

function point(
  target: Element,
  type: string,
  x = 110,
  y = 110,
  pointerId = 1,
  pointerType = "touch",
) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
  Object.defineProperties(event, {
    pointerId: { value: pointerId },
    pointerType: { value: pointerType },
    isPrimary: { value: pointerId === 1 },
  });
  fireEvent(target, event);
  return event;
}
function click(target: Element, x = 110, detail = 1, y = 110) {
  fireEvent(
    target,
    new MouseEvent("click", { bubbles: true, cancelable: true, clientX: x, clientY: y, detail }),
  );
}
function tap(target: Element, x = 110, y = 110) {
  point(target, "pointerdown", x, y);
  point(target, "pointerup", x, y);
  click(target, x, 1, y);
}
function setup() {
  const rowAction = vi.fn(),
    buttonAction = vi.fn();
  render(
    <>
      <button>Outside</button>
      <table>
        <tbody>
          <tr
            onClick={(event) => {
              if (!(event.target as Element).closest("button")) rowAction();
            }}
          >
            <td>
              <Tooltip content="Alpha help" focusable={false}>
                <span>Alpha</span>
              </Tooltip>
              <button onClick={buttonAction}>Plain action</button>
            </td>
            <td>
              <Tooltip content="Beta help" focusable={false}>
                <span>Beta</span>
              </Tooltip>
            </td>
            <td>
              <Tooltip content="Unused help" enabled={false}>
                <span>Disabled help</span>
              </Tooltip>
            </td>
            <td>
              <span>Plain value</span>
            </td>
            <td>
              <Tooltip content="Button help" asChild>
                <button onClick={buttonAction}>Value button</button>
              </Tooltip>
            </td>
          </tr>
        </tbody>
      </table>
    </>,
  );
  return { rowAction, buttonAction };
}
function help(text: string) {
  return screen.getByRole("tooltip", { name: text });
}

test("touch taps toggle immediate pinned cell help without triggering row or child actions", () => {
  const { rowAction, buttonAction } = setup();
  const alpha = screen.getByText("Alpha"),
    button = screen.getByRole("button", { name: "Value button" });
  tap(alpha);
  expect(help("Alpha help")).toHaveClass("is-open", "is-pinned");
  point(alpha, "pointerout");
  expect(help("Alpha help")).toHaveClass("is-open");
  tap(alpha);
  expect(help("Alpha help")).not.toHaveClass("is-open");
  tap(button);
  expect(help("Button help")).toHaveClass("is-open", "is-pinned");
  expect(rowAction).not.toHaveBeenCalled();
  expect(buttonAction).not.toHaveBeenCalled();
});

test("the global hover policy preserves tap-pinned help and ignores stale enter on another value", () => {
  const dispose = installFocusVisibility();
  try {
    const { rowAction, buttonAction } = setup();
    tap(screen.getByText("Alpha"));
    expect(document.documentElement.dataset.hoverInput).toBe("none");
    expect(help("Alpha help")).toHaveClass("is-open", "is-pinned");
    point(screen.getByText("Beta"), "pointerover", 110, 110, 1, "mouse");
    expect(help("Beta help")).not.toHaveClass("is-open");
    expect(help("Alpha help")).toHaveClass("is-pinned");
    tap(screen.getByText("Beta"));
    expect(help("Beta help")).toHaveClass("is-open", "is-pinned");
    expect(rowAction).not.toHaveBeenCalled();
    expect(buttonAction).not.toHaveBeenCalled();
  } finally {
    dispose();
  }
});

test("real mouse movement after touch restores hover help without needing a second enter", () => {
  const dispose = installFocusVisibility();
  try {
    setup();
    tap(screen.getByText("Alpha"));
    const beta = screen.getByText("Beta");
    point(beta, "pointerover", 110, 110, 1, "mouse");
    expect(help("Beta help")).not.toHaveClass("is-open");
    point(beta, "pointermove", 110, 110, 1, "mouse");
    expect(document.documentElement.dataset.hoverInput).toBe("mouse");
    expect(help("Beta help")).toHaveClass("is-open");
    expect(help("Alpha help")).not.toHaveClass("is-pinned");
    fireEvent.keyDown(window, { key: "Escape" });
    point(beta, "pointermove", 111, 110, 1, "mouse");
    expect(help("Beta help")).not.toHaveClass("is-open");
  } finally {
    dispose();
  }
});

test("explicit non-table values use tap-pinned help, while dragging and long holds remain canceled", () => {
  const dispose = installFocusVisibility();
  try {
    render(
      <Tooltip content="Bar details" touchValue keyboardFocusOnly>
        <span role="img" aria-label="Chart bar">
          Bar
        </span>
      </Tooltip>,
    );
    const bar = screen.getByRole("img", { name: "Chart bar" });
    tap(bar);
    expect(help("Bar details")).toHaveClass("is-open", "is-pinned");
    tap(bar);
    expect(help("Bar details")).not.toHaveClass("is-open");
    point(bar, "pointerdown");
    point(bar, "pointermove", 140, 110);
    point(bar, "pointerup", 140, 110);
    click(bar, 140);
    expect(help("Bar details")).not.toHaveClass("is-open");
    point(bar, "pointerdown");
    point(bar, "pointermove", 115, 110);
    act(() => cancelTooltipValueTap());
    point(bar, "pointerup", 115, 110);
    click(bar, 115);
    expect(help("Bar details")).not.toHaveClass("is-open");
    point(bar, "pointerdown");
    act(() => vi.advanceTimersByTime(500));
    point(bar, "pointerup");
    click(bar);
    expect(help("Bar details")).not.toHaveClass("is-open");
  } finally {
    dispose();
  }
});

test("non-table touch help cannot swallow an action control's click", () => {
  const action = vi.fn();
  render(
    <Tooltip content="Action help" touchValue>
      <button onClick={action}>Action</button>
    </Tooltip>,
  );
  tap(screen.getByRole("button", { name: "Action" }));
  expect(action).toHaveBeenCalledOnce();
  expect(help("Action help")).not.toHaveClass("is-pinned");
});

test("a pane-owned throwaway activation clears the pending value tap without breaking later keyboard help", () => {
  setup();
  const alpha = screen.getByText("Alpha");
  let release: (() => void) | undefined;
  const consume = (event: PointerEvent) => {
    release = consumePointerActivation(event);
  };
  document.addEventListener("pointerdown", consume, { capture: true, once: true });
  try {
    point(alpha, "pointerdown");
    point(alpha, "pointerup");
    click(alpha);
    expect(help("Alpha help")).not.toHaveClass("is-pinned");
    const trigger = alpha.closest<HTMLElement>(".tooltip-trigger")!;
    trigger.tabIndex = 0;
    fireEvent.focus(trigger);
    expect(help("Alpha help")).toHaveClass("is-open");
  } finally {
    release?.();
    document.removeEventListener("pointerdown", consume, true);
  }
});

test("focusing a tooltip value after another control does not cancel the touch tap", () => {
  setup();
  screen.getByRole("button", { name: "Outside" }).focus();
  const value = screen.getByRole("button", { name: "Value button" });
  point(value, "pointerdown");
  value.focus();
  point(value, "pointerup");
  click(value);
  expect(help("Button help")).toHaveClass("is-open", "is-pinned");
});

test("only one cell tooltip stays pinned and plain/disabled values preserve the row action", () => {
  const { rowAction } = setup();
  tap(screen.getByText("Alpha"));
  tap(screen.getByText("Beta"));
  expect(help("Alpha help")).not.toHaveClass("is-open");
  expect(help("Beta help")).toHaveClass("is-open", "is-pinned");
  tap(screen.getByText("Plain value"));
  expect(rowAction).toHaveBeenCalledTimes(1);
  expect(help("Beta help")).not.toHaveClass("is-open");
  tap(screen.getByText("Disabled help"));
  expect(rowAction).toHaveBeenCalledTimes(2);
});

test("empty space inside a full-width trigger remains available to the default action", () => {
  const { rowAction, buttonAction } = setup();
  tap(screen.getByText("Alpha"), 220);
  tap(screen.getByRole("button", { name: "Value button" }), 220);
  expect(rowAction).toHaveBeenCalledTimes(1);
  expect(buttonAction).toHaveBeenCalledTimes(1);
  expect(document.querySelector(".is-pinned")).not.toBeInTheDocument();
});

test("cell padding above, below and right of the glyphs toggles help without taking the whole cell", () => {
  const { rowAction } = setup(),
    cell = screen.getByText("Alpha").closest("td")!;
  for (const [x, y] of [
    [110, 90],
    [110, 128],
    [160, 110],
    [160, 128],
  ]) {
    tap(cell, x, y);
    expect(help("Alpha help")).toHaveClass("is-open", "is-pinned");
    tap(cell, x, y);
    expect(help("Alpha help")).not.toHaveClass("is-open");
  }
  expect(rowAction).not.toHaveBeenCalled();
  tap(cell, 220, 128);
  expect(rowAction).toHaveBeenCalledTimes(1);
});

test("enlarged targets cannot steal a neighboring control or a different cell", () => {
  const { rowAction, buttonAction } = setup();
  tap(screen.getByRole("button", { name: "Plain action" }), 160);
  expect(buttonAction).toHaveBeenCalledTimes(1);
  expect(document.querySelector(".is-pinned")).not.toBeInTheDocument();
  tap(screen.getByText("Beta").closest("td")!, 110, 128);
  expect(help("Beta help")).toHaveClass("is-open", "is-pinned");
  expect(help("Alpha help")).not.toHaveClass("is-open");
  tap(screen.getByText("Plain value").closest("td")!, 110, 128);
  expect(rowAction).toHaveBeenCalledTimes(1);
});

test("long press, context menu and selection keep browser defaults and do not activate help or row actions", () => {
  const { rowAction } = setup(),
    value = screen.getByText("Alpha");
  expect(point(value, "pointerdown").defaultPrevented).toBe(false);
  act(() => vi.advanceTimersByTime(550));
  expect(fireEvent.contextMenu(value)).toBe(true);
  expect(point(value, "pointerup").defaultPrevented).toBe(false);
  click(value);
  expect(help("Alpha help")).not.toHaveClass("is-open");
  expect(rowAction).not.toHaveBeenCalled();
  tap(value);
  const range = document.createRange();
  range.selectNodeContents(value);
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(range);
  fireEvent(document, new Event("selectionchange"));
  expect(help("Alpha help")).not.toHaveClass("is-open");
  expect(document.getSelection()!.toString()).toBe("Alpha");
  document.getSelection()!.removeAllRanges();
});

test("drag, cancellation, second pointer and scrolling cannot become a tooltip tap or row click", () => {
  const { rowAction } = setup(),
    value = screen.getByText("Alpha");
  for (const cancel of [
    () => point(value, "pointermove", 150),
    () => point(value, "pointercancel"),
    () => point(document.body, "pointerdown", 110, 110, 2),
    () => fireEvent.scroll(window),
  ]) {
    point(value, "pointerdown");
    cancel();
    point(value, "pointerup");
    click(value);
    expect(help("Alpha help")).not.toHaveClass("is-open");
  }
  expect(rowAction).not.toHaveBeenCalled();
});

test("mouse, keyboard and non-table tooltip activation retain their existing actions", () => {
  const { rowAction, buttonAction } = setup(),
    value = screen.getByText("Alpha"),
    button = screen.getByRole("button", { name: "Value button" });
  tap(value);
  point(value, "pointerdown", 110, 110, 1, "mouse");
  click(value);
  expect(help("Alpha help")).not.toHaveClass("is-open");
  expect(rowAction).toHaveBeenCalledTimes(1);
  click(button, 110, 0);
  expect(buttonAction).toHaveBeenCalledTimes(1);
  render(
    <Tooltip content="Outside help">
      <span>Not a table</span>
    </Tooltip>,
  );
  tap(screen.getByText("Not a table"));
  expect(help("Outside help")).not.toHaveClass("is-pinned");
});

test("pinned cell help dismisses on scroll, outside press, Escape, resize and blur", () => {
  setup();
  for (const dismiss of [
    () => fireEvent.scroll(window),
    () => point(screen.getByRole("button", { name: "Outside" }), "pointerdown"),
    () => fireEvent.keyDown(window, { key: "Escape" }),
    () => fireEvent.resize(window),
    () => fireEvent.blur(window),
  ]) {
    tap(screen.getByText("Alpha"));
    expect(help("Alpha help")).toHaveClass("is-open");
    dismiss();
    expect(help("Alpha help")).not.toHaveClass("is-open");
  }
});

test("a recycled table value cannot retain pinned help for its previous owner", () => {
  const tree = (value: string) => (
    <table>
      <tbody>
        <tr>
          <td>
            <Tooltip content={`${value} help`}>
              <span>{value}</span>
            </Tooltip>
          </td>
        </tr>
      </tbody>
    </table>
  );
  const view = render(tree("Alpha"));
  tap(screen.getByText("Alpha"));
  expect(help("Alpha help")).toHaveClass("is-open", "is-pinned");
  view.rerender(tree("Beta"));
  expect(help("Beta help")).not.toHaveClass("is-open");
  tap(screen.getByText("Beta"));
  expect(help("Beta help")).toHaveClass("is-open", "is-pinned");
});

test("touch registration follows a replaced asChild element without requiring a new tooltip", () => {
  const tree = (button: boolean) => (
    <table>
      <tbody>
        <tr>
          <td>
            <Tooltip asChild content="Value help">
              {button ? <button>Value</button> : <span>Value</span>}
            </Tooltip>
          </td>
        </tr>
      </tbody>
    </table>
  );
  const view = render(tree(true));
  tap(screen.getByText("Value"));
  expect(help("Value help")).toHaveClass("is-open");
  fireEvent.keyDown(window, { key: "Escape" });
  view.rerender(tree(false));
  tap(screen.getByText("Value").closest("td")!, 110, 128);
  expect(help("Value help")).toHaveClass("is-open", "is-pinned");
});
