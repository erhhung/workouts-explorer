import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { scheduleSummaryReveal } from "./summaryReveal";

describe("Summary reveal scheduling", () => {
  let now = 0,
    stamp = 0,
    next = 0;
  const frames = new Map<number, FrameRequestCallback>();
  const idles = new Map<number, IdleRequestCallback>();
  const advance = (delay = 16) => {
    now += delay;
    stamp += 16;
    const callbacks = [...frames.values()];
    frames.clear();
    for (const callback of callbacks) callback(stamp);
  };
  const settle = () => {
    for (let i = 0; i < 5; i++) advance();
  };
  beforeEach(() => {
    now = stamp = next = 0;
    frames.clear();
    idles.clear();
    vi.spyOn(performance, "now").mockImplementation(() => now);
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      frames.set(++next, callback);
      return next;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
    vi.stubGlobal("requestIdleCallback", undefined);
    vi.stubGlobal("cancelIdleCallback", (id: number) => idles.delete(id));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  test("waits for four responsive intervals and resets after delayed callback delivery", () => {
    const reveal = vi.fn();
    scheduleSummaryReveal(reveal);
    for (let i = 0; i < 4; i++) advance();
    expect(reveal).not.toHaveBeenCalled();
    advance(170);
    for (let i = 0; i < 3; i++) advance();
    expect(reveal).not.toHaveBeenCalled();
    advance();
    expect(reveal).toHaveBeenCalledOnce();
    expect(frames.size).toBe(0);
  });

  test("accepts a steady 30fps rendering cadence without an idle callback API", () => {
    const reveal = vi.fn();
    scheduleSummaryReveal(reveal);
    for (let i = 0; i < 5; i++) advance(33);
    expect(reveal).toHaveBeenCalledOnce();
  });

  test("requires available idle budget where the browser supports it", () => {
    vi.stubGlobal("requestIdleCallback", (callback: IdleRequestCallback) => {
      idles.set(++next, callback);
      return next;
    });
    const runIdle = (budget: number) => {
      const callbacks = [...idles.values()];
      idles.clear();
      for (const callback of callbacks)
        callback({ didTimeout: false, timeRemaining: () => budget });
    };
    const reveal = vi.fn();
    scheduleSummaryReveal(reveal);
    settle();
    expect(reveal).not.toHaveBeenCalled();
    runIdle(0);
    expect(reveal).not.toHaveBeenCalled();
    settle();
    runIdle(8);
    expect(reveal).toHaveBeenCalledOnce();
  });

  test("does not consume the reveal while the document is hidden", () => {
    const visible = vi.spyOn(document, "visibilityState", "get");
    visible.mockReturnValue("hidden");
    const reveal = vi.fn();
    scheduleSummaryReveal(reveal);
    settle();
    expect(reveal).not.toHaveBeenCalled();
    visible.mockReturnValue("visible");
    for (let i = 0; i < 4; i++) advance();
    expect(reveal).toHaveBeenCalledOnce();
  });

  test("cancels queued frames and ignores an already dispatched callback", () => {
    const reveal = vi.fn();
    const cancel = scheduleSummaryReveal(reveal);
    const stale = [...frames.values()][0];
    cancel();
    stale(16);
    expect(frames.size).toBe(0);
    expect(reveal).not.toHaveBeenCalled();
  });

  test("cancels pending idle work when the result is superseded", () => {
    vi.stubGlobal("requestIdleCallback", (callback: IdleRequestCallback) => {
      idles.set(++next, callback);
      return next;
    });
    const reveal = vi.fn();
    const cancel = scheduleSummaryReveal(reveal);
    settle();
    const stale = [...idles.values()][0];
    cancel();
    stale({ didTimeout: false, timeRemaining: () => 10 });
    expect(idles.size).toBe(0);
    expect(reveal).not.toHaveBeenCalled();
  });
});
