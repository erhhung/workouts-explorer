import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { pageTableMaximumHeight } from "./pageTableLayout";
import { createPageTableViewport } from "./pageTableViewport";

describe("page-table viewport geometry", () => {
  let guard: ReturnType<typeof createPageTableViewport>;
  let owner: HTMLElement, frame: HTMLElement, scroll: HTMLElement;
  let viewport: EventTarget & {
    width: number;
    height: number;
    scale: number;
    offsetTop: number;
    offsetLeft: number;
  };
  let layoutWidth: number,
    layoutHeight: number,
    ownerHeight: number,
    frameTop: number,
    pagePan: number;
  const requestLayout = vi.fn();
  const maximum = () => guard.maximum() ?? pageTableMaximumHeight(frame);
  const resizeVisual = (height: number, offsetTop = 0, pan = offsetTop) => {
    viewport.height = height;
    viewport.offsetTop = offsetTop;
    pagePan = pan;
    vi.stubGlobal("innerHeight", height);
    vi.stubGlobal("scrollY", pan);
    window.dispatchEvent(new Event("resize"));
    viewport.dispatchEvent(new Event("resize"));
  };
  beforeEach(() => {
    document.body.innerHTML =
      '<main style="overflow-y:auto"><section data-paging-region><div id="frame"><div data-table-scroll></div></div><footer class="table-footer"></footer></section></main>';
    owner = document.querySelector("main")!;
    frame = document.getElementById("frame")!;
    scroll = document.querySelector("[data-table-scroll]")!;
    layoutWidth = 1210;
    layoutHeight = 748;
    ownerHeight = 672;
    frameTop = 422.59375;
    pagePan = 0;
    vi.spyOn(document.documentElement, "clientWidth", "get").mockImplementation(() => layoutWidth);
    vi.spyOn(document.documentElement, "clientHeight", "get").mockImplementation(
      () => layoutHeight,
    );
    vi.spyOn(owner, "clientWidth", "get").mockImplementation(() => layoutWidth);
    vi.spyOn(owner, "clientHeight", "get").mockImplementation(() => ownerHeight);
    vi.spyOn(owner, "getBoundingClientRect").mockImplementation(
      () => new DOMRect(0, 76 - pagePan, layoutWidth, ownerHeight),
    );
    vi.spyOn(frame, "getBoundingClientRect").mockImplementation(
      () => new DOMRect(0, frameTop - pagePan - owner.scrollTop, layoutWidth, 253.40625),
    );
    vi.spyOn(document.querySelector("footer")!, "getBoundingClientRect").mockImplementation(
      () => new DOMRect(0, 0, layoutWidth, 72),
    );
    viewport = Object.assign(new EventTarget(), {
      width: layoutWidth,
      height: layoutHeight,
      scale: 1,
      offsetTop: 0,
      offsetLeft: 0,
    });
    vi.stubGlobal("visualViewport", viewport);
    vi.stubGlobal("innerHeight", layoutHeight);
    vi.stubGlobal("scrollY", 0);
    requestLayout.mockReset();
    guard = createPageTableViewport(frame, requestLayout);
  });
  afterEach(() => {
    guard.dispose();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  test("visual viewport changes alone cannot refit the table, without any preceding gesture", () => {
    expect(maximum()).toBe(253.40625);
    for (const height of [739, 661, 643, 619, 618, 697, 741, 747, 748]) {
      resizeVisual(height);
      expect(maximum()).toBe(253.40625);
    }
  });

  test("replays the captured portrait height contraction and panned rebound", () => {
    layoutWidth = 834;
    layoutHeight = 1124;
    ownerHeight = 1048;
    for (const [height, pan] of [
      [1124, 0],
      [1006, 0],
      [1107, 0],
      [1122, 0],
      [1124, 0],
      [1087, 0],
      [1124, 55],
      [1124, 68],
      [1113, 0],
      [1114, 0],
      [1124, 15],
      [1124, 2],
      [1124, 0],
    ]) {
      resizeVisual(height, pan);
      expect(maximum()).toBe(629.40625);
    }
  });

  test("normalizes root-page movement in both directions and keeps logical owner scrolling independent", () => {
    for (const pan of [-80, -20, 20, 68]) {
      resizeVisual(618, Math.max(0, pan), pan);
      for (const contentScroll of [-80, -20, 0, 40]) {
        owner.scrollTop = contentScroll;
        scroll.scrollTop = contentScroll;
        expect(maximum()).toBe(253.40625);
      }
    }
  });

  test.each(["table", "owner", "document"])(
    "touch origin %s has no bearing on viewport fitting",
    (origin) => {
      const target = origin === "table" ? scroll : origin === "owner" ? owner : document;
      for (const type of ["touchstart", "touchmove", "touchend", "touchcancel"])
        target.dispatchEvent(new Event(type, { bubbles: true }));
      resizeVisual(611);
      expect(maximum()).toBe(253.40625);
      expect(requestLayout).not.toHaveBeenCalled();
    },
  );

  test("real layout/container resizing and changed flow chrome recompute immediately", () => {
    ownerHeight = 600;
    expect(maximum()).toBe(181.40625);
    ownerHeight = 672;
    frameTop += 30;
    expect(maximum()).toBe(223.40625);
    frameTop -= 30;
    layoutHeight = 700;
    expect(maximum()).toBe(205.40625);
  });

  test("real rotation fits the new screen/container dimensions", () => {
    layoutWidth = 834;
    layoutHeight = 1124;
    ownerHeight = 1048;
    resizeVisual(1124);
    expect(maximum()).toBe(629.40625);
  });

  test.each(["input", "textarea", "contenteditable"])(
    "%s keyboard editing retains visual-viewport fitting",
    (kind) => {
      const element = document.createElement(
        kind === "textarea" ? "textarea" : kind === "input" ? "input" : "div",
      );
      if (kind === "contenteditable") {
        element.setAttribute("contenteditable", "true");
        element.tabIndex = 0;
      }
      owner.append(element);
      element.focus();
      resizeVisual(650);
      expect(guard.maximum()).toBeUndefined();
      expect(maximum()).toBe(155.40625);
      element.blur();
      expect(maximum()).toBe(253.40625);
      expect(requestLayout).toHaveBeenCalled();
    },
  );

  test.each(["checkbox", "radio", "range", "button"])(
    "%s focus does not imply a virtual keyboard",
    (type) => {
      const input = document.createElement("input");
      input.type = type;
      owner.append(input);
      input.focus();
      resizeVisual(611);
      expect(maximum()).toBe(253.40625);
    },
  );

  test("pinch zoom preserves visual clipping and pan updates", () => {
    viewport.scale = 2;
    resizeVisual(650);
    expect(guard.maximum()).toBeUndefined();
    expect(maximum()).toBe(155.40625);
    requestLayout.mockClear();
    viewport.dispatchEvent(new Event("scroll"));
    expect(requestLayout).toHaveBeenCalledOnce();
    viewport.scale = 1;
    expect(maximum()).toBe(253.40625);
  });

  test.each(["input", "textarea"])(
    "read-only %s focus does not imply a virtual keyboard",
    (tag) => {
      const element = document.createElement(tag) as HTMLInputElement | HTMLTextAreaElement;
      element.readOnly = true;
      owner.append(element);
      element.focus();
      resizeVisual(611);
      expect(maximum()).toBe(253.40625);
    },
  );

  test("unfocused visual panning does not schedule extra layout work", () => {
    viewport.dispatchEvent(new Event("scroll"));
    expect(requestLayout).not.toHaveBeenCalled();
  });

  test("disposing removes focus and pan listeners", () => {
    guard.dispose();
    const input = document.createElement("input");
    owner.append(input);
    input.focus();
    viewport.dispatchEvent(new Event("scroll"));
    expect(requestLayout).not.toHaveBeenCalled();
    expect(guard.maximum()).toBeUndefined();
  });
});
