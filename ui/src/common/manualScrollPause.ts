export const MANUAL_SCROLL_IDLE_MS = 10_000;

export function createManualScrollPause(
  viewport: HTMLElement,
  interrupt: () => void,
  resume: () => void,
  ignoreStart?: (event: Event) => boolean,
) {
  let paused = false,
    pointerHeld = false,
    touchHeld = false,
    disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const clear = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const schedule = () => {
    clear();
    if (disposed || pointerHeld || touchHeld) return;
    timer = setTimeout(() => {
      timer = undefined;
      paused = false;
      resume();
    }, MANUAL_SCROLL_IDLE_MS);
  };
  const input = (event: Event) => {
    if (
      event instanceof KeyboardEvent &&
      !["ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown", " "].includes(event.key)
    )
      return;
    if (["pointerdown", "touchstart"].includes(event.type) && ignoreStart?.(event)) return;
    if (event.type === "pointerdown") pointerHeld = true;
    if (event.type === "touchstart" || event.type === "touchmove") touchHeld = true;
    paused = true;
    interrupt();
    schedule();
  };
  const scroll = () => {
    // Only extend an existing manual pause; automatic animation also emits scroll events.
    if (paused) schedule();
  };
  const release = (event: Event) => {
    if (event.type.startsWith("pointer")) {
      if (!pointerHeld) return;
      pointerHeld = false;
    } else {
      if (!touchHeld || (event as TouchEvent).touches?.length) return;
      touchHeld = false;
    }
    if (paused) schedule();
  };
  const inputs = ["wheel", "touchstart", "touchmove", "pointerdown", "keydown"];
  const releases = ["pointerup", "pointercancel", "touchend", "touchcancel"];
  for (const type of inputs) viewport.addEventListener(type, input, { passive: true });
  viewport.addEventListener("scroll", scroll, { passive: true });
  for (const type of releases) document.addEventListener(type, release, true);
  return {
    get paused() {
      return paused;
    },
    dispose() {
      disposed = true;
      clear();
      for (const type of inputs) viewport.removeEventListener(type, input);
      viewport.removeEventListener("scroll", scroll);
      for (const type of releases) document.removeEventListener(type, release, true);
    },
  };
}
