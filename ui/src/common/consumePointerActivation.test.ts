import { afterEach, expect, test, vi } from "vitest";
import { consumePointerActivation } from "./consumePointerActivation";

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
  document.body.innerHTML = "";
  vi.useRealTimers();
});
function pointer(target: Element, type: string, id = 1, pointerType = "touch") {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: 100,
    clientY: 100,
  });
  Object.defineProperties(event, {
    pointerId: { value: id },
    pointerType: { value: pointerType },
    isPrimary: { value: true },
  });
  target.dispatchEvent(event);
  return event;
}
function start(button: HTMLElement) {
  const gate = (event: PointerEvent) => {
    dispose = consumePointerActivation(event);
  };
  document.addEventListener("pointerdown", gate, { capture: true, once: true });
  return pointer(button, "pointerdown");
}
test("consumes the owned pointer, touch and compatibility click even after the pane is gone", () => {
  const button = document.createElement("button"),
    action = vi.fn();
  button.onclick = action;
  document.body.append(button);
  expect(start(button).defaultPrevented).toBe(true);
  const touch = new Event("touchstart", { bubbles: true, cancelable: true });
  button.dispatchEvent(touch);
  expect(touch.defaultPrevented).toBe(true);
  expect(pointer(button, "pointerup").defaultPrevented).toBe(true);
  const click = new MouseEvent("click", {
    bubbles: true,
    cancelable: true,
    detail: 1,
    clientX: 500,
    clientY: 500,
  });
  button.dispatchEvent(click);
  expect(click.defaultPrevented).toBe(true);
  expect(action).not.toHaveBeenCalled();
  pointer(button, "pointerdown", 2);
  pointer(button, "pointerup", 2);
  button.click();
  expect(action).toHaveBeenCalledOnce();
});
test("a new real gesture immediately releases an unused compatibility-click guard", () => {
  const button = document.createElement("button"),
    action = vi.fn();
  button.onclick = action;
  document.body.append(button);
  start(button);
  pointer(button, "pointerup");
  expect(pointer(button, "pointerdown", 2).defaultPrevented).toBe(false);
  button.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
  expect(action).toHaveBeenCalledOnce();
});
test("element blur during pane focus handoff must not release the owned outside touch", () => {
  const field = document.createElement("input"),
    button = document.createElement("button"),
    action = vi.fn();
  button.onclick = action;
  document.body.append(field, button);
  field.focus();
  start(button);
  field.blur();
  pointer(button, "pointerup");
  button.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
  expect(action).not.toHaveBeenCalled();
});
test("keyboard/assistive activation is not swallowed", () => {
  const button = document.createElement("button"),
    action = vi.fn();
  button.onclick = action;
  document.body.append(button);
  start(button);
  pointer(button, "pointerup");
  button.click();
  expect(action).toHaveBeenCalledOnce();
});
