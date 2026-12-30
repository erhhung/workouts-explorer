import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { MapCoverageOverlay } from "./MapCoverageOverlay";
import { RetainedTab } from "../../common/components/RetainedTab";

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
function advance(milliseconds = 300) {
  act(() => vi.advanceTimersByTime(milliseconds));
}
function pointer(target: Element, type: string, pointerType = "touch", pointerId = 1) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    pointerType: { value: pointerType },
    pointerId: { value: pointerId },
    isPrimary: { value: true },
  });
  fireEvent(target, event);
}
function tap(target: Element, pointerType = "touch", pointerId = 1) {
  pointer(target, "pointerdown", pointerType, pointerId);
  pointer(target, "pointerup", pointerType, pointerId);
  fireEvent(target, new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
}
function mount(narrow = true, options: { onFit?: () => unknown; disabled?: boolean } = {}) {
  const action = vi.fn(),
    fit = vi.fn(options.onFit),
    pointerDown = vi.fn();
  const tree = (compact = narrow, active = true, mounted = true) => (
    <RetainedTab id="/map" active={active}>
      <main className="map-page">
        <div className="navigation-pane-slot" data-pinned={!compact} />
        <section className="map-stage">
          <button className="map-circle-button" aria-label="Zoom in" />
          {mounted && (
            <MapCoverageOverlay
              title="Road coverage"
              label="Coverage statistics"
              className="coverage-overview-card"
            >
              <h2>Road coverage</h2>
              <button data-map-coverage-fit disabled={options.disabled} onClick={fit}>
                <span>Fit</span>
              </button>
              <button onClick={action}>Inspect</button>
              <input aria-label="Diagnostic draft" defaultValue="Keep me" />
            </MapCoverageOverlay>
          )}
          <button onPointerDown={pointerDown} onClick={action}>
            Map action
          </button>
        </section>
      </main>
    </RetainedTab>
  );
  const view = render(tree());
  advance();
  return {
    ...view,
    action,
    fit,
    pointerDown,
    tree,
    card: () => screen.getByRole("region", { name: "Coverage statistics" }),
  };
}
function open() {
  fireEvent.click(screen.getByRole("button", { name: "Show Road coverage" }));
  advance(40);
  advance();
}

test("starts compact with no pin, discloses mounted controls, and transfers keyboard focus after reveal", () => {
  const view = mount();
  expect(view.card()).toHaveAttribute("data-open", "false");
  expect(screen.queryByRole("button", { name: "Fit" })).not.toBeInTheDocument();
  const trigger = screen.getByRole("button", { name: "Show Road coverage" });
  expect(trigger).toHaveAttribute("aria-expanded", "false");
  expect(view.card().querySelector(".map-coverage-overlay-content")).toHaveAttribute("inert");
  fireEvent.click(trigger);
  expect(view.card()).toHaveAttribute("data-open", "true");
  expect(trigger).not.toBeVisible();
  expect(screen.getByRole("button", { name: "Fit" })).not.toHaveFocus();
  advance(40);
  advance();
  expect(screen.getByRole("button", { name: "Fit" })).toHaveFocus();
  fireEvent.click(screen.getByRole("button", { name: "Fit" }));
  expect(view.fit).toHaveBeenCalledOnce();
  expect(view.card()).toHaveAttribute("data-open", "false");
  expect(screen.queryByRole("button", { name: /pin/i })).not.toBeInTheDocument();
});

test.each(["mouse", "touch", "pen"])(
  "starts compact Fit collapse before its callback on %s activation, without camera events",
  (activation) => {
    let view!: ReturnType<typeof mount>;
    view = mount(true, {
      onFit: () => {
        expect(view.card()).toHaveAttribute("data-open", "false");
        expect(view.card()).toHaveAttribute("data-surface-open", "false");
        expect(view.card().querySelector(".map-coverage-overlay-content")).toHaveAttribute("inert");
      },
    });
    open();
    const start = Date.now();
    const fit = screen.getByRole("button", { name: "Fit" });
    tap(fit.querySelector("span")!, activation);
    expect(view.fit).toHaveBeenCalledOnce();
    expect(Date.now()).toBe(start);
    expect(view.card()).toHaveAttribute("data-open", "false");
    // Keep the established closing animation; its start does not wait for camera completion.
    expect(view.card().querySelector(".map-coverage-overlay-content")).toHaveAttribute(
      "data-visible",
      "true",
    );
    advance();
    expect(screen.getByRole("button", { name: "Show Road coverage" })).toBeVisible();
    expect(view.fit).toHaveBeenCalledOnce();
  },
);

test.each(["{Enter}", " "])(
  "keyboard %s collapses before Fit without waiting for movement",
  async (key) => {
    let view!: ReturnType<typeof mount>;
    view = mount(true, {
      onFit: () => {
        expect(view.card()).toHaveAttribute("data-open", "false");
        expect(view.card()).toHaveAttribute("data-surface-open", "false");
        expect(view.card().querySelector(".map-coverage-overlay-content")).toHaveAttribute("inert");
      },
    });
    open();
    vi.useRealTimers();
    screen.getByRole("button", { name: "Fit" }).focus();
    await userEvent.keyboard(key);
    expect(view.fit).toHaveBeenCalledOnce();
    expect(view.card()).toHaveAttribute("data-open", "false");
  },
);

test("a pending Fit result cannot delay closing, and repeated no-movement Fits each run only once", () => {
  let resolve!: () => void;
  const pending = new Promise<void>((done) => (resolve = done));
  const view = mount(true, { onFit: () => pending });
  open();
  fireEvent.click(screen.getByRole("button", { name: "Fit" }));
  expect(view.card()).toHaveAttribute("data-open", "false");
  expect(view.card()).toHaveAttribute("data-surface-open", "false");
  advance();
  open();
  view.fit.mockImplementation(() => undefined);
  fireEvent.click(screen.getByRole("button", { name: "Fit" }));
  expect(view.card()).toHaveAttribute("data-open", "false");
  expect(view.fit).toHaveBeenCalledTimes(2);
  resolve();
  advance(1000);
  expect(view.card()).toHaveAttribute("data-open", "false");
  expect(view.fit).toHaveBeenCalledTimes(2);
});

test("Fit cancels pending reveal focus without reclaiming the camera action's focus or losing draft state", () => {
  const view = mount(true, {
    onFit: () => screen.getByRole("button", { name: "Map action" }).focus(),
  });
  fireEvent.click(screen.getByRole("button", { name: "Show Road coverage" }));
  advance(40);
  fireEvent.change(screen.getByRole("textbox", { name: "Diagnostic draft" }), {
    target: { value: "Retained" },
  });
  tap(screen.getByRole("button", { name: "Fit" }));
  advance(1000);
  expect(screen.getByRole("button", { name: "Map action" })).toHaveFocus();
  expect(view.card()).toHaveAttribute("data-open", "false");
  open();
  expect(screen.getByRole("textbox", { name: "Diagnostic draft" })).toHaveValue("Retained");
  fireEvent.click(screen.getByRole("button", { name: "Inspect" }));
  expect(view.action).toHaveBeenCalledOnce();
  expect(view.card()).toHaveAttribute("data-open", "true");
});

test("disabled Fit cannot close a compact disclosure or call its action", () => {
  const view = mount(true, { disabled: true });
  open();
  const fit = screen.getByRole("button", { name: "Fit" });
  expect(fit).toBeDisabled();
  tap(fit);
  expect(view.fit).not.toHaveBeenCalled();
  expect(view.card()).toHaveAttribute("data-open", "true");
  expect(view.card()).toHaveAttribute("data-surface-open", "true");
});

test.each(["touch", "keyboard"])(
  "Fit retains pinned-wide disclosure behavior on %s",
  async (activation) => {
    let view!: ReturnType<typeof mount>;
    view = mount(false, {
      onFit: () => {
        expect(view.card()).toHaveAttribute("data-open", "true");
        expect(view.card()).toHaveAttribute("data-surface-open", "true");
      },
    });
    const fit = screen.getByRole("button", { name: "Fit" });
    if (activation === "touch") tap(fit);
    else {
      vi.useRealTimers();
      fit.focus();
      await userEvent.keyboard("{Enter}");
    }
    expect(view.fit).toHaveBeenCalledOnce();
    if (activation === "touch") advance(1000);
    expect(view.card()).toHaveAttribute("data-open", "true");
    expect(screen.queryByRole("button", { name: "Show Road coverage" })).not.toBeInTheDocument();
  },
);

test.each(["touch", "pen"])(
  "consumes the entire outside %s activation and allows the next gesture",
  (pointerType) => {
    const view = mount();
    open();
    fireEvent.change(screen.getByRole("textbox", { name: "Diagnostic draft" }), {
      target: { value: "Retained" },
    });
    const outside = screen.getByRole("button", { name: "Map action" });
    pointer(outside, "pointerdown", pointerType);
    expect(view.card()).toHaveAttribute("data-open", "false");
    expect(view.pointerDown).not.toHaveBeenCalled();
    expect(view.card().querySelector(".map-coverage-overlay-content")).toHaveAttribute(
      "data-visible",
      "true",
    );
    // The compatibility click arrives after the frame has collapsed and focus has moved.
    advance();
    pointer(outside, "pointerup", pointerType);
    fireEvent(outside, new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    fireEvent(outside, new MouseEvent("mouseup", { bubbles: true, cancelable: true }));
    fireEvent(outside, new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
    expect(view.action).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Show Road coverage" })).toHaveFocus();
    tap(outside, pointerType, 2);
    expect(view.action).toHaveBeenCalledOnce();
    open();
    expect(screen.getByRole("textbox", { name: "Diagnostic draft" })).toHaveValue("Retained");
  },
);

test("mouse dismissal does not consume a real control click or steal its focus", () => {
  const view = mount();
  open();
  const outside = screen.getByRole("button", { name: "Map action" });
  pointer(outside, "pointerdown", "mouse");
  outside.focus();
  fireEvent.click(outside);
  advance();
  expect(view.action).toHaveBeenCalledOnce();
  expect(outside).toHaveFocus();
  expect(view.card()).toHaveAttribute("data-open", "false");
});

test("Escape returns focus, respects nested dialog ownership and reduced motion", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const view = mount();
  open();
  const dialog = document.createElement("div");
  dialog.setAttribute("role", "dialog");
  document.body.append(dialog);
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(view.card()).toHaveAttribute("data-open", "true");
  dialog.remove();
  fireEvent.keyDown(screen.getByRole("button", { name: "Fit" }), { key: "Escape" });
  expect(view.card()).toHaveAttribute("data-open", "false");
  expect(screen.getByRole("button", { name: "Show Road coverage" })).toHaveFocus();
});

test("wide overlays stay open; changes in the actual pane decision reset only disclosure state", async () => {
  const view = mount(false);
  expect(screen.getByRole("button", { name: "Fit" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Show Road coverage" })).not.toBeInTheDocument();
  tap(screen.getByRole("button", { name: "Map action" }));
  expect(view.action).toHaveBeenCalledOnce();
  fireEvent.keyDown(window, { key: "Escape" });
  expect(view.card()).toHaveAttribute("data-open", "true");
  await act(async () => view.rerender(view.tree(true)));
  advance();
  expect(view.card()).toHaveAttribute("data-open", "false");
  open();
  await act(async () => view.rerender(view.tree(false)));
  expect(view.card()).toHaveAttribute("data-open", "true");
  await act(async () => view.rerender(view.tree(true)));
  advance();
  expect(view.card()).toHaveAttribute("data-open", "false");
});

test("workspace return and mode remount start collapsed, with no leaked dismissal consumer", async () => {
  const view = mount();
  open();
  pointer(screen.getByRole("button", { name: "Map action" }), "pointerdown");
  view.rerender(view.tree(true, false));
  view.rerender(view.tree());
  advance();
  expect(view.card()).toHaveAttribute("data-open", "false");
  tap(screen.getByRole("button", { name: "Map action" }), "touch", 2);
  expect(view.action).toHaveBeenCalledOnce();
  open();
  view.rerender(view.tree(true, true, false));
  view.rerender(view.tree());
  advance();
  expect(view.card()).toHaveAttribute("data-open", "false");
  open();
  const button = document.createElement("button");
  const action = vi.fn();
  document.body.append(button);
  button.addEventListener("pointerdown", action);
  view.unmount();
  tap(button);
  expect(action).toHaveBeenCalledOnce();
  button.remove();
});

test("finishes closing only when both dimensions reach the zoom control, not the larger strip", () => {
  const callbacks = new Set<() => void>();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private callback: () => void) {
        callbacks.add(callback);
      }
      observe() {}
      disconnect() {
        callbacks.delete(this.callback);
      }
    },
  );
  let width = 390,
    height = 880,
    bodyHeight = 240,
    closedWidth = 50,
    closedHeight = 80;
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.classList.contains("map-stage") ? width : 0;
  });
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.classList.contains("map-stage") ? height : 0;
  });
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.classList.contains("map-coverage-overlay-content") ? bodyHeight : 0;
  });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    return new DOMRect(
      0,
      0,
      this.classList.contains("map-coverage-overlay")
        ? closedWidth
        : this.classList.contains("map-circle-button")
          ? 44
          : 50,
      this.classList.contains("map-coverage-overlay")
        ? closedHeight
        : this.classList.contains("map-circle-button")
          ? 44
          : 50,
    );
  });
  const styles = document.createElement("style");
  styles.textContent =
    "html{font-size:16px}.map-coverage-overlay{left:12px;--map-coverage-height-gap:5.5rem}";
  document.head.append(styles);
  const view = mount();
  try {
    expect(view.card().style.getPropertyValue("--map-coverage-available-width")).toBe("366px");
    expect(view.card().style.getPropertyValue("--map-coverage-available-height")).toBe("792px");
    expect(view.card().style.getPropertyValue("--map-coverage-expanded-height")).toBe("242px");
    open();
    width = 300;
    height = 500;
    bodyHeight = 700;
    act(() => [...callbacks].forEach((callback) => callback()));
    expect(view.card().style.getPropertyValue("--map-coverage-available-width")).toBe("276px");
    expect(view.card().style.getPropertyValue("--map-coverage-available-height")).toBe("412px");
    expect(view.card().style.getPropertyValue("--map-coverage-expanded-height")).toBe("702px");
    fireEvent.keyDown(window, { key: "Escape" });
    act(() => [...callbacks].forEach((callback) => callback()));
    expect(view.card().querySelector(".map-coverage-overlay-content")).toHaveAttribute(
      "data-visible",
      "true",
    );
    closedHeight = 50;
    act(() => [...callbacks].forEach((callback) => callback()));
    expect(view.card().querySelector(".map-coverage-overlay-content")).toHaveAttribute(
      "data-visible",
      "true",
    );
    closedWidth = 44;
    act(() => [...callbacks].forEach((callback) => callback()));
    expect(view.card().querySelector(".map-coverage-overlay-content")).toHaveAttribute(
      "data-visible",
      "true",
    );
    closedHeight = 44;
    act(() => [...callbacks].forEach((callback) => callback()));
    expect(view.card().querySelector(".map-coverage-overlay-content")).toHaveAttribute(
      "data-visible",
      "false",
    );
    expect(screen.getByRole("button", { name: "Show Road coverage" })).toHaveFocus();
  } finally {
    view.unmount();
    styles.remove();
  }
  expect(callbacks.size).toBe(0);
});

test("removes outside, keyboard, visibility and blur listeners on unmount", () => {
  const windowAdd = vi.spyOn(window, "addEventListener"),
    windowRemove = vi.spyOn(window, "removeEventListener");
  const documentAdd = vi.spyOn(document, "addEventListener"),
    documentRemove = vi.spyOn(document, "removeEventListener");
  const view = mount();
  open();
  view.unmount();
  for (const event of ["keydown", "blur"])
    for (const [type, callback] of windowAdd.mock.calls.filter(([type]) => type === event))
      expect(
        windowRemove.mock.calls.some(
          ([removedType, removedCallback]) => removedType === type && removedCallback === callback,
        ),
      ).toBe(true);
  for (const event of ["pointerdown", "visibilitychange"])
    for (const [type, callback] of documentAdd.mock.calls.filter(([type]) => type === event))
      expect(
        documentRemove.mock.calls.some(
          ([removedType, removedCallback]) => removedType === type && removedCallback === callback,
        ),
      ).toBe(true);
});
