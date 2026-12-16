import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { installMapTouch } from "./mapTouch";

let canvas: HTMLCanvasElement;
let controller: ReturnType<typeof installMapTouch>;
const actions = { tap: vi.fn(), hold: vi.fn(), dismiss: vi.fn() };
function pointer(type: string, x = 100, y = 100, id = 1, pointerType = "touch", primary = true) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    clientX: x,
    clientY: y,
  });
  Object.defineProperties(event, {
    pointerId: { value: id },
    pointerType: { value: pointerType },
    isPrimary: { value: primary },
  });
  canvas.dispatchEvent(event);
  return event;
}
beforeEach(() => {
  vi.useFakeTimers();
  canvas = document.createElement("canvas");
  document.body.append(canvas);
  vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(new DOMRect(20, 30, 400, 300));
  Object.values(actions).forEach((callback) => callback.mockReset());
  controller = installMapTouch(canvas, actions);
});
afterEach(() => {
  controller.dispose();
  canvas.remove();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

test("a quick touch previews at canvas-relative coordinates and cannot become a compatibility click", () => {
  pointer("pointerdown");
  vi.advanceTimersByTime(499);
  pointer("pointerup");
  expect(actions.tap).toHaveBeenCalledExactlyOnceWith({ x: 80, y: 70 });
  expect(actions.hold).not.toHaveBeenCalled();
  expect(controller.blocksClick()).toBe(true);
  pointer("pointerdown", 100, 100, 2, "mouse");
  expect(controller.blocksClick()).toBe(false);
});
test("a 500ms hold focuses once and never also previews on release", () => {
  pointer("pointerdown");
  vi.advanceTimersByTime(500);
  expect(actions.hold).toHaveBeenCalledExactlyOnceWith({ x: 80, y: 70 });
  vi.advanceTimersByTime(1000);
  pointer("pointerup");
  expect(actions.hold).toHaveBeenCalledOnce();
  expect(actions.tap).not.toHaveBeenCalled();
});
test("release still recognizes a hold if layout delayed the timer callback", () => {
  pointer("pointerdown");
  const started = performance.now();
  vi.spyOn(performance, "now").mockReturnValue(started + 600);
  pointer("pointerup");
  expect(actions.hold).toHaveBeenCalledOnce();
  expect(actions.tap).not.toHaveBeenCalled();
});
test.each(["movement", "cancel", "camera", "keyboard", "pinch"])(
  "%s cancels a pending touch without blocking native input",
  (reason) => {
    const down = pointer("pointerdown");
    expect(down.defaultPrevented).toBe(false);
    if (reason === "movement")
      expect(pointer("pointermove", 120, 100).defaultPrevented).toBe(false);
    if (reason === "cancel") pointer("pointercancel");
    if (reason === "camera") controller.cancel();
    if (reason === "keyboard")
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    if (reason === "pinch") pointer("pointerdown", 120, 120, 2, "touch", false);
    vi.advanceTimersByTime(600);
    pointer("pointerup");
    expect(actions.hold).not.toHaveBeenCalled();
    expect(actions.tap).not.toHaveBeenCalled();
  },
);
test("the owned touch hold suppresses native context menus, while real mouse input remains native", () => {
  pointer("pointerdown");
  vi.advanceTimersByTime(500);
  const context = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
  canvas.dispatchEvent(context);
  expect(context.defaultPrevented).toBe(true);
  pointer("pointerup");
  pointer("pointerdown", 100, 100, 2, "mouse");
  const mouse = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
  canvas.dispatchEvent(mouse);
  expect(mouse.defaultPrevented).toBe(false);
});
test("disposing cancels timers and detaches all gesture listeners", () => {
  pointer("pointerdown");
  controller.dispose();
  vi.advanceTimersByTime(1000);
  pointer("pointerup");
  expect(actions.hold).not.toHaveBeenCalled();
  expect(actions.tap).not.toHaveBeenCalled();
});
