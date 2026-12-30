import { afterEach, expect, test, vi } from "vitest";
import {
  createUploadProgressFollow,
  uploadScrollTarget,
  UPLOAD_SCROLL_DURATION,
} from "./uploadProgressFollow";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});
function fixture(reduce = false, total = 15) {
  const frame = document.createElement("div");
  frame.className = "table-viewport";
  frame.style.setProperty("--table-viewport-fitted-rows", "10");
  frame.style.setProperty("--table-viewport-row-height", "30px");
  const viewport = document.createElement("div");
  frame.append(viewport);
  document.body.append(frame);
  Object.defineProperties(viewport, {
    scrollHeight: { value: total * 30 + 44 },
    clientHeight: { value: 352 },
  });
  vi.stubGlobal("matchMedia", () => ({
    matches: reduce,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  const callbacks = new Map<number, FrameRequestCallback>();
  let serial = 0;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callbacks.set(++serial, callback);
    return serial;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => callbacks.delete(id));
  vi.spyOn(performance, "now").mockReturnValue(0);
  return {
    viewport,
    callbacks,
    step(time: number) {
      const next = [...callbacks.values()];
      callbacks.clear();
      next.forEach((callback) => callback(time));
    },
  };
}

test("uses a 500ms animation, then cancels and snaps at 25 percent", () => {
  const { viewport, callbacks, step } = fixture(),
    follow = createUploadProgressFollow(viewport, 15);
  expect(UPLOAD_SCROLL_DURATION).toBe(500);
  follow.update(10, 0.1);
  step(250);
  expect(viewport.scrollTop).toBe(15);
  follow.update(10, 0.25);
  expect(viewport.scrollTop).toBe(30);
  expect(callbacks.size).toBe(0);
  step(500);
  expect(viewport.scrollTop).toBe(30);
  follow.update(11, 0.5);
  expect(viewport.scrollTop).toBe(60);
  expect(viewport.scrollTop / 30).toBe(2);
  follow.update(14, 0.25);
  expect(viewport.scrollTop).toBe(142);
  follow.dispose();
});

test("finishes the smooth movement at half a second without restarting on progress updates", () => {
  const { viewport, step } = fixture(),
    follow = createUploadProgressFollow(viewport, 15);
  follow.update(10, 0.01);
  step(250);
  expect(viewport.scrollTop).toBe(15);
  follow.update(10, 0.1);
  step(500);
  expect(viewport.scrollTop).toBe(30);
  follow.dispose();
});

test("manual scrolling takes precedence over threshold snapping", () => {
  const { viewport, callbacks, step } = fixture(),
    follow = createUploadProgressFollow(viewport, 15);
  follow.update(10, 0.01);
  step(250);
  viewport.dispatchEvent(new WheelEvent("wheel"));
  viewport.scrollTop = 7;
  follow.update(11, 0.5);
  expect(viewport.scrollTop).toBe(7);
  expect(callbacks.size).toBe(0);
  follow.dispose();
});

test("idle manual scrolling resumes at the latest ordinal without another progress update", () => {
  vi.useFakeTimers();
  const { viewport } = fixture(true, 25),
    follow = createUploadProgressFollow(viewport, 25);
  follow.update(14, 0.5);
  viewport.dispatchEvent(new WheelEvent("wheel"));
  viewport.scrollTop = 7;
  follow.update(19, 0.5);
  vi.advanceTimersByTime(9999);
  expect(viewport.scrollTop).toBe(7);
  vi.advanceTimersByTime(1);
  expect(viewport.scrollTop).toBe(300);
  viewport.dispatchEvent(new Event("scroll"));
  follow.update(20, 0.5);
  expect(viewport.scrollTop).toBe(330);
  follow.dispose();
});

test("reduced motion reveals the row immediately", () => {
  const { viewport, callbacks } = fixture(true),
    follow = createUploadProgressFollow(viewport, 15);
  follow.update(10, 0.01);
  expect(viewport.scrollTop).toBe(30);
  expect(callbacks.size).toBe(0);
  follow.dispose();
});

test("status-help taps preserve following across a five-file replacement wave", () => {
  const { viewport, step } = fixture(false, 25),
    follow = createUploadProgressFollow(viewport, 25);
  follow.update(14, 0.5);
  expect(viewport.scrollTop).toBe(150);
  const help = document.createElement("span");
  help.className = "upload-file-status-help";
  viewport.append(help);
  help.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  help.dispatchEvent(new Event("touchstart", { bubbles: true }));
  for (let index = 15; index < 20; index++) follow.update(index, 0.1);
  step(UPLOAD_SCROLL_DURATION);
  expect(viewport.scrollTop).toBe(300);
  expect(viewport.scrollTop / 30).toBe(10);
  follow.dispose();
});

test("a swipe starting on status help still interrupts following", () => {
  const { viewport, step, callbacks } = fixture(false, 25),
    follow = createUploadProgressFollow(viewport, 25);
  const help = document.createElement("span");
  help.className = "upload-file-status-help";
  viewport.append(help);
  follow.update(14, 0.5);
  help.dispatchEvent(new Event("touchstart", { bubbles: true }));
  help.dispatchEvent(new Event("touchmove", { bubbles: true }));
  viewport.scrollTop = 80;
  follow.update(19, 0.5);
  step(UPLOAD_SCROLL_DURATION);
  expect(viewport.scrollTop).toBe(80);
  expect(callbacks.size).toBe(0);
  follow.dispose();
});

test("short viewports use their fitted row count and final inputs clamp to the end", () => {
  expect(uploadScrollTarget(2, 15, 3, 30, 352)).toBe(0);
  expect(uploadScrollTarget(3, 15, 3, 30, 352)).toBe(30);
  expect(uploadScrollTarget(13, 15, 3, 30, 352)).toBe(330);
  expect(uploadScrollTarget(14, 15, 3, 30, 352)).toBe(352);
});
