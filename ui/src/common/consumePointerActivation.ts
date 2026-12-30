let pending: (() => void) | undefined;
const sources = new WeakMap<PointerEvent, () => void>();
export const POINTER_ACTIVATION_CONSUMED = "pointeractivationconsumed";

export function consumePointerActivation(event: PointerEvent) {
  const existing = sources.get(event);
  if (existing) return existing;
  pending?.();
  const view = (event.target as Node | null)?.ownerDocument?.defaultView ?? window;
  let active = true;
  const remove: (() => void)[] = [];
  const swallow = (next: Event) => {
    if (next.cancelable) next.preventDefault();
    next.stopImmediatePropagation();
  };
  const dispose = () => {
    if (!active) return;
    active = false;
    clearTimeout(timer);
    remove.forEach((cleanup) => cleanup());
    if (pending === dispose) pending = undefined;
  };
  const listen = <K extends keyof WindowEventMap>(
    type: K,
    callback: (event: WindowEventMap[K]) => void,
  ) => {
    view.addEventListener(type, callback, { capture: true, passive: false });
    remove.push(() => view.removeEventListener(type, callback, true));
  };
  let timer = setTimeout(dispose, 10000);
  pending = dispose;
  sources.set(event, dispose);
  swallow(event);
  view.dispatchEvent(new Event(POINTER_ACTIVATION_CONSUMED));
  // These window-capture listeners outlive the pane and precede document-level value-tap owners.
  listen("pointerdown", dispose);
  listen("pointermove", (next: PointerEvent) => {
    if (next.pointerId !== event.pointerId) return;
    swallow(next);
  });
  listen("pointerup", (next: PointerEvent) => {
    if (next.pointerId !== event.pointerId) return;
    swallow(next);
    clearTimeout(timer);
    timer = setTimeout(dispose, 800);
  });
  listen("pointercancel", (next: PointerEvent) => {
    if (next.pointerId === event.pointerId) {
      swallow(next);
      dispose();
    }
  });
  for (const type of ["touchstart", "touchmove", "touchend", "touchcancel"] as const)
    listen(type, swallow);
  for (const type of ["mousedown", "mouseup", "contextmenu"] as const) listen(type, swallow);
  listen("click", (next: MouseEvent) => {
    if (next.detail !== 0) swallow(next);
    dispose();
  });
  listen("keydown", dispose);
  listen("blur", (next) => {
    // Captured element blur is normal when the closing pane hands focus back to its rail.
    if (next.target === view) dispose();
  });
  return dispose;
}
