import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { installScrollHoldStop, SCROLL_HOLD_DELAY } from "./scrollHoldStop";

let dispose: (() => void) | undefined;
const touchDescriptor = Object.getOwnPropertyDescriptor(navigator, "maxTouchPoints");
beforeEach(() => {
  vi.useFakeTimers();
  Object.defineProperty(navigator, "maxTouchPoints", { configurable: true, value: 5 });
  vi.stubGlobal("CSS", {
    supports: (name: string, value: string) => name === "-webkit-touch-callout" && value === "none",
  });
});
afterEach(() => {
  dispose?.();
  dispose = undefined;
  document.body.replaceChildren();
  document.getSelection()?.removeAllRanges();
  if (touchDescriptor) Object.defineProperty(navigator, "maxTouchPoints", touchDescriptor);
  else Reflect.deleteProperty(navigator, "maxTouchPoints");
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function owner(parent: HTMLElement = document.body, id = "/data-sync") {
  const node = document.createElement("div"),
    target = document.createElement("p");
  node.dataset.appTab = id;
  node.style.overflowY = "auto";
  Object.defineProperties(node, { clientHeight: { value: 200 }, scrollHeight: { value: 2000 } });
  target.textContent = "Scrollable task record";
  node.append(target);
  parent.append(node);
  node.scrollTop = 400;
  node.scrollLeft = 17;
  return { node, target };
}
function touch(
  target: Element,
  type: string,
  options: {
    x?: number;
    y?: number;
    id?: number;
    count?: number;
    cancelable?: boolean;
    stamp?: number;
  } = {},
) {
  const point = {
    identifier: options.id ?? 1,
    clientX: options.x ?? 120,
    clientY: options.y ?? 160,
  };
  const points = options.count === 2 ? [point, { ...point, identifier: 2 }] : [point];
  const event = Object.assign(
    new Event(type, { bubbles: true, cancelable: options.cancelable ?? true }),
    {
      touches: type === "touchend" || type === "touchcancel" ? [] : points,
      changedTouches: points,
    },
  );
  if (options.stamp !== undefined)
    Object.defineProperty(event, "timeStamp", { value: options.stamp });
  target.dispatchEvent(event);
  return event;
}
function drag(target: Element, node: HTMLElement) {
  const start = touch(target, "touchstart", { y: 220 });
  vi.advanceTimersByTime(16);
  const move = touch(target, "touchmove", { y: 160 });
  node.scrollTop = 460;
  expect(start.defaultPrevented).toBe(false);
  expect(move.defaultPrevented).toBe(false);
}

describe("global iOS held-scroll release", () => {
  test.each(["/", "/data-sync", "/stats", "/map", "/admin/accounts/users"])(
    "uses the actual native scroll owner on %s and restores offsets/styles",
    (id) => {
      const { node, target } = owner(document.body, id);
      node.style.setProperty("overflow-y", "auto", "important");
      dispose = installScrollHoldStop();
      drag(target, node);
      vi.advanceTimersByTime(SCROLL_HOLD_DELAY);
      expect(touch(target, "touchend").defaultPrevented).toBe(true);
      expect(node.style.overflowY).toBe("hidden");
      node.scrollTop = 700;
      vi.advanceTimersByTime(16);
      expect(node.scrollTop).toBe(460);
      vi.advanceTimersByTime(150);
      expect(node.style.overflowY).toBe("auto");
      expect(node.style.getPropertyPriority("overflow-y")).toBe("important");
      expect(node.scrollLeft).toBe(17);
      expect(node.scrollTop).toBe(460);
    },
  );

  test.each([0, 100, 249])("a %sms pause preserves the native quick-flick release", (idle) => {
    const { node, target } = owner();
    dispose = installScrollHoldStop();
    drag(target, node);
    vi.advanceTimersByTime(idle);
    expect(touch(target, "touchend").defaultPrevented).toBe(false);
    expect(node.style.overflowY).toBe("auto");
    node.scrollTop = 620;
    vi.advanceTimersByTime(200);
    expect(node.scrollTop).toBe(620);
  });

  test("the delay starts at the last movement, not the beginning of a long gesture", () => {
    const { node, target } = owner();
    dispose = installScrollHoldStop();
    drag(target, node);
    vi.advanceTimersByTime(800);
    touch(target, "touchmove", { y: 140 });
    vi.advanceTimersByTime(20);
    expect(touch(target, "touchend", { y: 140 }).defaultPrevented).toBe(false);
    expect(node.style.overflowY).toBe("auto");
  });

  test.each([
    { x: 120, y: 161 },
    { x: 120, y: 164.9 },
    { x: 123, y: 163 },
  ])("small stationary drift does not reset the hold (%j)", (point) => {
    const { node, target } = owner();
    dispose = installScrollHoldStop();
    drag(target, node);
    vi.advanceTimersByTime(200);
    touch(target, "touchmove", point);
    vi.advanceTimersByTime(50);
    expect(touch(target, "touchend", point).defaultPrevented).toBe(true);
  });
  test("several small movements inside the same 5px region preserve the original hold", () => {
    const { node, target } = owner();
    dispose = installScrollHoldStop();
    drag(target, node);
    for (const y of [161, 163, 164]) {
      vi.advanceTimersByTime(80);
      touch(target, "touchmove", { y });
    }
    vi.advanceTimersByTime(10);
    expect(touch(target, "touchend", { y: 164 }).defaultPrevented).toBe(true);
  });
  test.each([
    { x: 120, y: 165 },
    { x: 123, y: 164 },
  ])("5px movement restarts the 250ms clock (%j)", (point) => {
    const { node, target } = owner();
    dispose = installScrollHoldStop();
    drag(target, node);
    vi.advanceTimersByTime(200);
    touch(target, "touchmove", point);
    vi.advanceTimersByTime(50);
    expect(touch(target, "touchend", point).defaultPrevented).toBe(false);
    expect(node.style.overflowY).toBe("auto");
  });
  test("delayed touchmove delivery does not shorten the actual stationary hold", () => {
    const { node, target } = owner();
    dispose = installScrollHoldStop();
    vi.advanceTimersByTime(1000);
    touch(target, "touchstart", { y: 220, stamp: 1000 });
    vi.advanceTimersByTime(100);
    touch(target, "touchmove", { y: 160, stamp: 1050 });
    node.scrollTop = 460;
    vi.advanceTimersByTime(200);
    expect(touch(target, "touchend", { stamp: 1300 }).defaultPrevented).toBe(true);
  });

  test.each(["tap", "horizontal", "cancel", "pinch", "context menu", "zoom", "selection"])(
    "%s retains native/custom interaction ownership",
    (kind) => {
      const { node, target } = owner();
      dispose = installScrollHoldStop();
      touch(target, "touchstart", { y: 220 });
      if (kind !== "tap")
        touch(target, "touchmove", {
          y: kind === "horizontal" ? 220 : 160,
          x: kind === "horizontal" ? 200 : 120,
        });
      if (kind === "cancel") touch(target, "touchcancel");
      if (kind === "pinch") touch(target, "touchstart", { count: 2 });
      if (kind === "context menu")
        target.dispatchEvent(new Event("contextmenu", { bubbles: true }));
      if (kind === "zoom") window.dispatchEvent(new Event("resize"));
      if (kind === "selection") {
        const range = document.createRange();
        range.selectNodeContents(target);
        document.getSelection()?.addRange(range);
      }
      vi.advanceTimersByTime(500);
      expect(touch(target, "touchend").defaultPrevented).toBe(false);
      expect(node.style.overflowY).toBe("auto");
    },
  );

  test.each(["input", "textarea", "select", "editable", "slider", "map", "custom pan"])(
    "does not take over %s gestures",
    (kind) => {
      const { node } = owner();
      const target = document.createElement(
        ["input", "textarea", "select"].includes(kind) ? kind : "div",
      );
      if (kind === "editable") target.setAttribute("contenteditable", "true");
      if (kind === "slider") target.setAttribute("role", "slider");
      if (kind === "map") target.className = "maplibregl-canvas";
      if (kind === "custom pan") {
        const computed = window.getComputedStyle.bind(window);
        vi.spyOn(window, "getComputedStyle").mockImplementation((node) => {
          const style = computed(node);
          if (node === target) Object.defineProperty(style, "touchAction", { value: "pinch-zoom" });
          return style;
        });
      }
      node.append(target);
      dispose = installScrollHoldStop();
      drag(target, node);
      vi.advanceTimersByTime(500);
      expect(touch(target, "touchend").defaultPrevented).toBe(false);
      expect(node.style.overflowY).toBe("auto");
    },
  );

  test("stops the nested scroll chain, not another tab or unrelated container", () => {
    const outer = owner(),
      inner = owner(outer.node),
      other = owner();
    dispose = installScrollHoldStop();
    drag(inner.target, inner.node);
    vi.advanceTimersByTime(250);
    touch(inner.target, "touchend");
    expect(inner.node.style.overflowY).toBe("hidden");
    expect(outer.node.style.overflowY).toBe("hidden");
    expect(other.node.style.overflowY).toBe("auto");
  });

  test.each(["touchstart", "pointerdown", "wheel", "keydown", "blur", "resize", "dispose"])(
    "%s immediately releases a settling brake",
    (kind) => {
      const { node, target } = owner();
      dispose = installScrollHoldStop();
      drag(target, node);
      vi.advanceTimersByTime(250);
      touch(target, "touchend");
      expect(node.style.overflowY).toBe("hidden");
      if (kind === "dispose") dispose();
      else if (kind === "touchstart") touch(target, "touchstart");
      else window.dispatchEvent(new Event(kind));
      expect(node.style.overflowY).toBe("auto");
      node.scrollTop = 600;
      vi.advanceTimersByTime(200);
      expect(node.scrollTop).toBe(600);
    },
  );

  test("element blur does not cancel the held drag", () => {
    const { node, target } = owner();
    dispose = installScrollHoldStop();
    drag(target, node);
    target.dispatchEvent(new Event("blur", { bubbles: false }));
    vi.advanceTimersByTime(250);
    expect(touch(target, "touchend").defaultPrevented).toBe(true);
  });

  test.each(["hidden", "inert", "detached"])("ignores an owner that became %s", (kind) => {
    const { node, target } = owner();
    dispose = installScrollHoldStop();
    drag(target, node);
    if (kind === "detached") node.remove();
    else node.setAttribute(kind, "");
    vi.advanceTimersByTime(250);
    expect(touch(kind === "detached" ? document.body : target, "touchend").defaultPrevented).toBe(
      false,
    );
    expect(node.style.overflowY).toBe("auto");
  });

  test.each(["desktop", "other browser"])("does not install on %s", (kind) => {
    const { node, target } = owner();
    if (kind === "desktop")
      Object.defineProperty(navigator, "maxTouchPoints", { configurable: true, value: 0 });
    else vi.stubGlobal("CSS", { supports: () => false });
    dispose = installScrollHoldStop();
    drag(target, node);
    vi.advanceTimersByTime(250);
    expect(touch(target, "touchend").defaultPrevented).toBe(false);
    expect(node.style.overflowY).toBe("auto");
  });
});
