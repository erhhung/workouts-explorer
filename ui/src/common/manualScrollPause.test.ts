import { afterEach, expect, test, vi } from "vitest";
import { createManualScrollPause, MANUAL_SCROLL_IDLE_MS } from "./manualScrollPause";

afterEach(() => vi.useRealTimers());

test("resumes after ten seconds without input, extending the pause for momentum scrolling", () => {
  vi.useFakeTimers();
  const viewport = document.createElement("div"),
    resume = vi.fn(),
    interrupt = vi.fn();
  const pause = createManualScrollPause(viewport, interrupt, resume);
  viewport.dispatchEvent(new Event("scroll"));
  expect(pause.paused).toBe(false);
  viewport.dispatchEvent(new WheelEvent("wheel"));
  vi.advanceTimersByTime(9000);
  viewport.dispatchEvent(new Event("scroll"));
  vi.advanceTimersByTime(MANUAL_SCROLL_IDLE_MS - 1);
  expect(pause.paused).toBe(true);
  expect(resume).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(pause.paused).toBe(false);
  expect(resume).toHaveBeenCalledTimes(1);
  pause.dispose();
});

test.each(["pointer", "touch"])("never resumes during a held %s gesture", (type) => {
  vi.useFakeTimers();
  const viewport = document.createElement("div"),
    resume = vi.fn();
  const pause = createManualScrollPause(viewport, vi.fn(), resume);
  viewport.dispatchEvent(new Event(type === "pointer" ? "pointerdown" : "touchstart"));
  vi.advanceTimersByTime(20_000);
  expect(resume).not.toHaveBeenCalled();
  document.dispatchEvent(new Event(type === "pointer" ? "pointerup" : "touchend"));
  vi.advanceTimersByTime(MANUAL_SCROLL_IDLE_MS - 1);
  expect(resume).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(resume).toHaveBeenCalledOnce();
  pause.dispose();
});

test("scrolling keys extend the pause, unrelated keys do not, and disposal cancels resume", () => {
  vi.useFakeTimers();
  const viewport = document.createElement("div"),
    resume = vi.fn();
  const pause = createManualScrollPause(viewport, vi.fn(), resume);
  viewport.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
  expect(pause.paused).toBe(false);
  viewport.dispatchEvent(new KeyboardEvent("keydown", { key: "PageDown" }));
  vi.advanceTimersByTime(9000);
  viewport.dispatchEvent(new KeyboardEvent("keydown", { key: "End" }));
  vi.advanceTimersByTime(9999);
  expect(resume).not.toHaveBeenCalled();
  pause.dispose();
  vi.advanceTimersByTime(20_000);
  expect(resume).not.toHaveBeenCalled();
});
