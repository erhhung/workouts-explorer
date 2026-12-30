import { act, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import postcss from "postcss";
import { StrictMode } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { NavigationPane } from "./NavigationPane";
import { RetainedTab } from "./RetainedTab";

const key = "workouts:navigation-pane:collapsed";
const styles = postcss.parse(readFileSync("src/common/styles.css", "utf8"));
const navigationStyles = styles.nodes
  .filter((node) => node.type === "rule" && node.selector.includes("navigation-pane"))
  .join("\n");
afterEach(() => vi.unstubAllGlobals());

function setupLayout({
  hostWidth = 440,
  viewportWidth = 1440,
  contentWidth = 335,
}: {
  hostWidth?: number;
  viewportWidth?: number;
  contentWidth?: number;
} = {}) {
  const layout = { hostWidth, contentWidth };
  vi.stubGlobal("innerWidth", viewportWidth);
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("min-width") && viewportWidth >= 744,
    addEventListener() {},
    removeEventListener() {},
  }));
  const frames = new Map<number, FrameRequestCallback>();
  let nextFrame = 0;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.set(++nextFrame, callback);
    return nextFrame;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  const observers = new Set<{ callback: () => void; targets: Set<Element> }>();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      record;
      constructor(callback: () => void) {
        this.record = { callback, targets: new Set<Element>() };
        observers.add(this.record);
      }
      observe(target: Element) {
        this.record.targets.add(target);
      }
      disconnect() {
        observers.delete(this.record);
      }
    },
  );
  const sizing = document.createElement("style");
  const applyContentWidth = () => {
    sizing.textContent = `${navigationStyles}\n.frame .navigation-pane-content { width: ${layout.contentWidth}px; }`;
  };
  applyContentWidth();
  document.head.append(sizing);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.classList.contains("frame") && !this.closest("[hidden]") ? layout.hostWidth : 0;
  });
  const snapshot = (pane: HTMLElement) => ({
    pinned: pane.dataset.pinned,
    open: pane.dataset.open,
    surface: pane.dataset.surfaceOpen,
    content: pane.querySelector<HTMLElement>(".navigation-pane-content")!.dataset.visible,
    inert: pane.querySelector(".navigation-pane-content")!.hasAttribute("inert"),
    railHidden: pane.querySelector<HTMLButtonElement>(".navigation-pane-rail")!.hidden,
    transition: getComputedStyle(pane).transition,
  });
  const barriers: ReturnType<typeof snapshot>[] = [];
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this.classList.contains("navigation-pane") && this.dataset.initializing === "true")
      barriers.push(snapshot(this));
    return new DOMRect();
  });
  const tree = (active = true, canvasWidth = 696) => (
    <StrictMode>
      <RetainedTab id="map" active={active}>
        <main className="frame">
          <NavigationPane title="Workout Routes" autoCollapseCanvasWidth={canvasWidth}>
            <input aria-label="Retained pane editor" defaultValue="Current selection" />
          </NavigationPane>
          <button>Map target</button>
        </main>
      </RetainedTab>
    </StrictMode>
  );
  const view = render(tree());
  const pane = view.container.querySelector<HTMLElement>(".navigation-pane")!;
  const host = view.container.querySelector<HTMLElement>(".frame")!;
  const content = pane.querySelector<HTMLElement>(".navigation-pane-content")!;
  return {
    ...view,
    pane,
    host,
    content,
    layout,
    barriers,
    snapshot: () => snapshot(pane),
    paint: () => {
      const before = snapshot(pane);
      act(() => {
        const callbacks = [...frames.values()];
        frames.clear();
        callbacks.forEach((callback) => callback(performance.now()));
      });
      return before;
    },
    notify: (target = host) => {
      applyContentWidth();
      act(() => {
        for (const observer of [...observers])
          if (observer.targets.has(target)) observer.callback();
      });
    },
    activity: (active: boolean) => view.rerender(tree(active)),
    threshold: (canvasWidth: number) => view.rerender(tree(true, canvasWidth)),
    cleanup: () => {
      view.unmount();
      sizing.remove();
    },
  };
}

test.each([
  { hostWidth: 440, viewportWidth: 1440, contentWidth: 335, collapsed: true },
  { hostWidth: 1440, viewportWidth: 440, contentWidth: 335, collapsed: false },
  { hostWidth: 1032.5, viewportWidth: 1440, contentWidth: 335, collapsed: true },
  { hostWidth: 1033, viewportWidth: 1440, contentWidth: 335, collapsed: false },
  { hostWidth: 1100, viewportWidth: 1440, contentWidth: 415, collapsed: true },
  { hostWidth: 1113, viewportWidth: 440, contentWidth: 415, collapsed: false },
])(
  "first frames use the measured host $hostWidth and full content $contentWidth, not viewport $viewportWidth",
  (initial) => {
    localStorage.setItem(key, String(!initial.collapsed));
    const view = setupLayout(initial);
    try {
      const expected = {
        pinned: String(!initial.collapsed),
        open: String(!initial.collapsed),
        surface: String(!initial.collapsed),
        content: String(!initial.collapsed),
        inert: initial.collapsed,
        railHidden: !initial.collapsed,
      };
      expect(view.barriers).toContainEqual({ ...expected, transition: "none" });
      expect(view.pane).not.toHaveAttribute("data-initializing");
      for (let frame = 0; frame < 4; frame++) {
        expect(view.paint()).toMatchObject(expected);
        expect(view.snapshot().transition).toBe("width 0.3s ease");
      }
      expect(getComputedStyle(view.content).width).toBe(`${initial.contentWidth}px`);
      expect(view.pane.parentElement).toHaveAttribute("data-pinned", String(!initial.collapsed));
      expect(screen.getByRole("button", { name: "Map target" })).toBeVisible();
      expect(localStorage.getItem(key)).toBe(String(!initial.collapsed));
    } finally {
      view.cleanup();
    }
  },
);

test.each([440, 1440])(
  "a zero-width host waits for a valid measurement, then settles its first %spx frame without a closing animation",
  (width) => {
    const view = setupLayout({ hostWidth: 0 });
    try {
      expect(view.pane).toHaveAttribute("data-initializing", "true");
      expect(view.barriers).toHaveLength(0);
      view.layout.hostWidth = width;
      view.notify();
      const collapsed = width === 440;
      expect(view.paint()).toMatchObject({
        pinned: String(!collapsed),
        surface: String(!collapsed),
        content: String(!collapsed),
        railHidden: !collapsed,
      });
      expect(view.pane).not.toHaveAttribute("data-initializing");
      expect(view.barriers.at(-1)).toMatchObject({ transition: "none", railHidden: !collapsed });
    } finally {
      view.cleanup();
    }
  },
);

test.each([0, Number.NaN])(
  "an unmeasurable full content width %s cannot finalize automatic sizing",
  (contentWidth) => {
    const view = setupLayout({ contentWidth });
    try {
      expect(view.pane).toHaveAttribute("data-initializing", "true");
      expect(view.barriers).toHaveLength(0);
      view.layout.contentWidth = 335;
      view.notify(view.content);
      expect(view.paint()).toMatchObject({ pinned: "false", surface: "false", railHidden: false });
      expect(view.pane).not.toHaveAttribute("data-initializing");
    } finally {
      view.cleanup();
    }
  },
);

test("preview motion resumes after initialization without changing the reserved column or remounting content", () => {
  const view = setupLayout();
  try {
    const editor = view.content.querySelector("input")!;
    editor.value = "Retained draft";
    fireEvent.click(screen.getByRole("button", { name: "Preview Workout Routes navigation" }));
    expect(view.snapshot()).toMatchObject({ pinned: "false", open: "true", surface: "false" });
    view.paint();
    view.paint();
    expect(view.snapshot()).toMatchObject({ pinned: "false", surface: "true", content: "true" });
    expect(view.pane.parentElement).toHaveAttribute("data-pinned", "false");
    const target = screen.getByRole("button", { name: "Map target" });
    fireEvent.pointerDown(target, { pointerType: "mouse" });
    target.focus();
    expect(view.snapshot()).toMatchObject({ open: "false", surface: "false", content: "true" });
    const transition = new Event("transitionend", { bubbles: true });
    Object.defineProperty(transition, "propertyName", { value: "width" });
    fireEvent(view.pane, transition);
    expect(view.snapshot()).toMatchObject({ content: "false", railHidden: false });
    expect(target).toHaveFocus();
    expect(view.content.querySelector("input")).toBe(editor);
    expect(editor).toHaveValue("Retained draft");
  } finally {
    view.cleanup();
  }
});

test("host and full-content resize notifications keep the original canvas threshold instead of measuring the strip", () => {
  const view = setupLayout({ hostWidth: 1100 });
  try {
    expect(view.pane).toHaveAttribute("data-pinned", "true");
    view.layout.contentWidth = 415;
    view.notify(view.content);
    expect(view.pane).toHaveAttribute("data-pinned", "false");
    view.threshold(600);
    expect(view.pane).toHaveAttribute("data-pinned", "true");
    view.layout.hostWidth = 900;
    view.notify();
    expect(view.pane).toHaveAttribute("data-pinned", "false");
    expect(getComputedStyle(view.content).width).toBe("415px");
    expect(localStorage.getItem(key)).toBeNull();
  } finally {
    view.cleanup();
  }
});

test.each([
  [1440, 440],
  [440, 1440],
])(
  "hidden retained panes remeasure %spx to %spx before the first revealed frame",
  (before, after) => {
    const view = setupLayout({ hostWidth: before });
    try {
      const editor = view.content.querySelector("input")!;
      editor.value = "Retained draft";
      view.activity(false);
      view.barriers.length = 0;
      view.layout.hostWidth = after;
      view.notify();
      expect(view.pane).toHaveAttribute("data-initializing", "true");
      view.activity(true);
      const collapsed = after === 440;
      const expected = {
        pinned: String(!collapsed),
        open: String(!collapsed),
        surface: String(!collapsed),
        content: String(!collapsed),
        railHidden: !collapsed,
      };
      expect(view.paint()).toMatchObject(expected);
      expect(view.barriers).toContainEqual({ ...expected, inert: collapsed, transition: "none" });
      expect(view.content.querySelector("input")).toBe(editor);
      expect(editor).toHaveValue("Retained draft");
    } finally {
      view.cleanup();
    }
  },
);

test.each([
  [1440, 440],
  [440, 1440],
  [1440, 1440],
  [440, 440],
])(
  "a retained pane revealed at zero width remeasures %spx to %spx before enabling motion",
  (before, width) => {
    const view = setupLayout({ hostWidth: before });
    try {
      view.activity(false);
      view.layout.hostWidth = 0;
      view.activity(true);
      expect(view.pane).toHaveAttribute("data-initializing", "true");
      view.layout.hostWidth = width;
      view.notify();
      expect(view.paint()).toMatchObject({
        pinned: String(width !== 440),
        surface: String(width !== 440),
        content: String(width !== 440),
        railHidden: width !== 440,
      });
      expect(view.pane).not.toHaveAttribute("data-initializing");
    } finally {
      view.cleanup();
    }
  },
);

test.each(["true", "false"])(
  "manual saved state %s is applied from its first frame without automatic initialization",
  (saved) => {
    localStorage.setItem(key, saved);
    const frames = vi.fn();
    vi.stubGlobal("requestAnimationFrame", frames);
    vi.stubGlobal("matchMedia", () => ({
      matches: true,
      addEventListener() {},
      removeEventListener() {},
    }));
    render(
      <NavigationPane title="Reports">
        <button aria-current="page">Selected report</button>
      </NavigationPane>,
    );
    const pane = screen.getByRole("complementary");
    expect(pane).not.toHaveAttribute("data-initializing");
    expect(pane).toHaveAttribute("data-pinned", String(saved !== "true"));
    expect(pane).toHaveAttribute("data-surface-open", String(saved !== "true"));
    expect(pane.querySelector(".navigation-pane-content")).toHaveAttribute(
      "data-visible",
      String(saved !== "true"),
    );
    expect(screen.getByRole("button", { name: "Selected report", hidden: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(frames).not.toHaveBeenCalled();
    expect(localStorage.getItem(key)).toBe(saved);
  },
);
