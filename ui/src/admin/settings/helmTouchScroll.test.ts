import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createHelmTouchScroll } from "./helmTouchScroll";

describe("interruptible Helm touch scrolling", () => {
  let element: HTMLDivElement,
    scroll: ReturnType<typeof createHelmTouchScroll>,
    now = 0,
    next = 0;
  const frames = new Map<number, FrameRequestCallback>(),
    claim = vi.fn();
  const pointer = (type: string, x: number, y: number, id = 1, primary = true) => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(event, {
      pointerType: "touch",
      pointerId: id,
      isPrimary: primary,
      button: 0,
      clientX: x,
      clientY: y,
    });
    element.dispatchEvent(event);
    return event;
  };
  const advance = (milliseconds = 16) => {
    now += milliseconds;
    const pending = [...frames.values()];
    frames.clear();
    for (const frame of pending) frame(now);
  };
  beforeEach(() => {
    now = next = 0;
    frames.clear();
    claim.mockReset();
    vi.spyOn(performance, "now").mockImplementation(() => now);
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      frames.set(++next, callback);
      return next;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
    element = document.createElement("div");
    document.body.append(element);
    // jsdom omits touch-action; browser/native checks cover its CSS behavior.
    let policy = "",
      priority = "";
    const style = element.style,
      get = style.getPropertyValue.bind(style),
      set = style.setProperty.bind(style),
      remove = style.removeProperty.bind(style),
      getPriority = style.getPropertyPriority.bind(style);
    vi.spyOn(style, "getPropertyValue").mockImplementation((name) =>
      name === "touch-action" ? policy : get(name),
    );
    vi.spyOn(style, "getPropertyPriority").mockImplementation((name) =>
      name === "touch-action" ? priority : getPriority(name),
    );
    vi.spyOn(style, "setProperty").mockImplementation((name, value, importance) => {
      if (name === "touch-action") {
        policy = String(value);
        priority = importance ?? "";
      } else set(name, value, importance);
    });
    vi.spyOn(style, "removeProperty").mockImplementation((name) => {
      if (name !== "touch-action") return remove(name);
      const previous = policy;
      policy = priority = "";
      return previous;
    });
    Object.defineProperties(element, {
      clientWidth: { value: 200 },
      clientHeight: { value: 200 },
      scrollWidth: { value: 1000 },
      scrollHeight: { value: 2000 },
    });
    scroll = createHelmTouchScroll(element, claim);
  });
  afterEach(() => {
    scroll.dispose();
    element.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  test("a fresh contact stops momentum immediately and continues from its current position", () => {
    expect(pointer("pointerdown", 100, 180).defaultPrevented).toBe(false);
    now += 16;
    expect(pointer("pointermove", 100, 120).defaultPrevented).toBe(true);
    expect(element.scrollTop).toBe(60);
    pointer("pointerup", 100, 120);
    advance();
    expect(element.scrollTop).toBeGreaterThan(60);
    const stopped = element.scrollTop;
    pointer("pointerdown", 100, 150, 2);
    advance(100);
    expect(element.scrollTop).toBe(stopped);
    now += 16;
    pointer("pointermove", 100, 130, 2);
    expect(element.scrollTop).toBeCloseTo(stopped + 20);
    expect(claim).toHaveBeenCalledTimes(2);
  });

  test("locks the dominant horizontal axis and bounds the glide", () => {
    pointer("pointerdown", 150, 100);
    now += 16;
    pointer("pointermove", 70, 105);
    expect(element.scrollLeft).toBe(80);
    expect(element.scrollTop).toBe(0);
    pointer("pointerup", 70, 105);
    for (let i = 0; i < 150 && frames.size; i++) advance();
    expect(element.scrollLeft).toBe(800);
    expect(frames.size).toBe(0);
  });

  test("taps and small jitter retain their native click behavior", () => {
    pointer("pointerdown", 100, 100);
    now += 16;
    expect(pointer("pointermove", 103, 101).defaultPrevented).toBe(false);
    pointer("pointerup", 103, 101);
    expect(frames.size).toBe(0);
    expect(element.dispatchEvent(new MouseEvent("click", { detail: 1, cancelable: true }))).toBe(
      true,
    );
  });

  test("suppresses compatibility clicks after a drag but permits keyboard activation", () => {
    pointer("pointerdown", 100, 100);
    now += 16;
    pointer("pointermove", 100, 60);
    pointer("pointerup", 100, 60);
    expect(element.dispatchEvent(new MouseEvent("click", { detail: 1, cancelable: true }))).toBe(
      false,
    );
    expect(element.dispatchEvent(new MouseEvent("click", { detail: 0, cancelable: true }))).toBe(
      true,
    );
    now += 600;
    expect(element.dispatchEvent(new MouseEvent("click", { detail: 1, cancelable: true }))).toBe(
      true,
    );
  });

  test("pinch takeover and text selection do not get prevented", () => {
    expect(element.style.getPropertyValue("touch-action")).toBe("pinch-zoom");
    pointer("pointerdown", 100, 100);
    now += 16;
    pointer("pointermove", 100, 60);
    expect(pointer("pointerdown", 140, 100, 2, false).defaultPrevented).toBe(false);
    expect(pointer("pointermove", 100, 40).defaultPrevented).toBe(false);
    pointer("pointerdown", 100, 100, 3);
    vi.spyOn(document, "getSelection").mockReturnValue({ isCollapsed: false } as Selection);
    expect(pointer("pointermove", 100, 50, 3).defaultPrevented).toBe(false);
    expect(frames.size).toBe(0);
  });

  test("wheel, resize and disposal stop the glide and restore touch policy", () => {
    scroll.dispose();
    element.style.setProperty("touch-action", "pan-y", "important");
    scroll = createHelmTouchScroll(element, claim);
    pointer("pointerdown", 100, 150);
    now += 16;
    pointer("pointermove", 100, 80);
    pointer("pointerup", 100, 80);
    element.dispatchEvent(new Event("wheel"));
    expect(frames.size).toBe(0);
    pointer("pointerdown", 100, 150, 2);
    now += 16;
    pointer("pointermove", 100, 80, 2);
    pointer("pointerup", 100, 80, 2);
    window.dispatchEvent(new Event("resize"));
    expect(frames.size).toBe(0);
    scroll.dispose();
    expect(element.style.getPropertyValue("touch-action")).toBe("pan-y");
    expect(element.style.getPropertyPriority("touch-action")).toBe("important");
  });

  test("reduced motion has direct dragging without a kinetic tail", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    pointer("pointerdown", 100, 150);
    now += 16;
    pointer("pointermove", 100, 80);
    pointer("pointerup", 100, 80);
    expect(element.scrollTop).toBe(70);
    expect(frames.size).toBe(0);
  });

  test("holding still before release does not produce stale velocity", () => {
    pointer("pointerdown", 100, 150);
    now += 16;
    pointer("pointermove", 100, 80);
    now += 120;
    pointer("pointerup", 100, 80);
    expect(frames.size).toBe(0);
  });

  test("existing selected text does not freeze a later scrolling gesture", () => {
    vi.spyOn(document, "getSelection").mockReturnValue({ isCollapsed: false } as Selection);
    pointer("pointerdown", 100, 150);
    now += 16;
    pointer("pointermove", 100, 80);
    expect(element.scrollTop).toBe(70);
    pointer("pointerup", 100, 80);
    expect(frames.size).toBe(1);
  });
});
