import { LONG_PRESS_DELAY } from "../../common/interaction";

export function installMapTouch(
  canvas: HTMLElement,
  actions: {
    tap: (point: { x: number; y: number }) => void;
    hold: (point: { x: number; y: number }) => void;
    dismiss: () => void;
  },
) {
  let gesture: { id: number; x: number; y: number; started: number; held: boolean } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let touchInput = false,
    keyboardInput = false;
  const cancel = () => {
    clearTimeout(timer);
    timer = undefined;
    gesture = undefined;
  };
  const point = (event: PointerEvent) => {
    const box = canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  const outside = (event: PointerEvent) => {
    keyboardInput = false;
    touchInput = event.pointerType === "touch" || event.pointerType === "pen";
    if (!touchInput) {
      cancel();
      actions.dismiss();
      return;
    }
    if (!canvas.contains(event.target as Node)) {
      cancel();
      actions.dismiss();
    } else if (event.isPrimary === false || (gesture && gesture.id !== event.pointerId)) cancel();
  };
  const down = (event: PointerEvent) => {
    if (!touchInput || event.isPrimary === false || event.button !== 0) return;
    cancel();
    actions.dismiss();
    const location = point(event);
    gesture = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      started: performance.now(),
      held: false,
    };
    timer = setTimeout(() => {
      if (!gesture) return;
      gesture.held = true;
      actions.hold(location);
    }, LONG_PRESS_DELAY);
  };
  const move = (event: PointerEvent) => {
    if (
      gesture?.id === event.pointerId &&
      Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 10
    )
      cancel();
  };
  const up = (event: PointerEvent) => {
    const current = gesture;
    if (!current || current.id !== event.pointerId) return;
    const stationary = Math.hypot(event.clientX - current.x, event.clientY - current.y) <= 10;
    const elapsed = performance.now() - current.started;
    const lateHold = !current.held && stationary && elapsed >= LONG_PRESS_DELAY;
    const tap = !current.held && elapsed < LONG_PRESS_DELAY && stationary;
    cancel();
    if (lateHold) actions.hold(point(event));
    else if (tap) actions.tap(point(event));
  };
  const cancelled = (event: PointerEvent) => {
    if (gesture?.id === event.pointerId) cancel();
  };
  const context = (event: Event) => {
    if (touchInput && !keyboardInput) event.preventDefault();
  };
  const keyboard = (event: KeyboardEvent) => {
    keyboardInput = true;
    cancel();
    if (event.key === "Escape") actions.dismiss();
  };
  const blur = () => {
    cancel();
    actions.dismiss();
  };
  window.addEventListener("pointerdown", outside, true);
  canvas.addEventListener("pointerdown", down, { passive: true });
  window.addEventListener("pointermove", move, { capture: true, passive: true });
  window.addEventListener("pointerup", up, true);
  window.addEventListener("pointercancel", cancelled, true);
  canvas.addEventListener("contextmenu", context);
  window.addEventListener("blur", blur);
  window.addEventListener("keydown", keyboard);
  return {
    cancel,
    blocksClick: () => touchInput,
    dispose: () => {
      cancel();
      window.removeEventListener("pointerdown", outside, true);
      canvas.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", cancelled, true);
      canvas.removeEventListener("contextmenu", context);
      window.removeEventListener("blur", blur);
      window.removeEventListener("keydown", keyboard);
    },
  };
}
