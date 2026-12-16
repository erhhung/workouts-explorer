type Drag = {
  id: number;
  x: number;
  y: number;
  left: number;
  top: number;
  last: number;
  position: number;
  velocity: number;
  selectionAtStart: boolean;
  axis?: "x" | "y";
};

export function needsHelmTouchScrolling() {
  return (
    navigator.maxTouchPoints > 0 &&
    typeof CSS !== "undefined" &&
    typeof CSS.supports === "function" &&
    CSS.supports("-webkit-touch-callout", "none") &&
    CSS.supports("touch-action", "pinch-zoom")
  );
}

export function createHelmTouchScroll(
  element: HTMLElement,
  claim: () => void,
  horizontalOnly = false,
) {
  let drag: Drag | undefined,
    frame = 0,
    suppressClickUntil = 0,
    disposed = false;
  const original = element.style.getPropertyValue("touch-action"),
    priority = element.style.getPropertyPriority("touch-action");
  element.style.setProperty("touch-action", "pinch-zoom");
  const position = (axis: "x" | "y") => (axis === "x" ? element.scrollLeft : element.scrollTop);
  const moveTo = (axis: "x" | "y", value: number) => {
    const maximum =
      axis === "x"
        ? element.scrollWidth - element.clientWidth
        : element.scrollHeight - element.clientHeight;
    const bounded = Math.max(0, Math.min(Math.max(0, maximum), value));
    if (axis === "x") element.scrollLeft = bounded;
    else element.scrollTop = bounded;
    return position(axis);
  };
  const release = (id: number) => {
    try {
      if (element.hasPointerCapture?.(id)) element.releasePointerCapture(id);
    } catch {
      /* The browser may already own a pinch gesture. */
    }
  };
  const cancel = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    const previous = drag;
    drag = undefined;
    if (previous) release(previous.id);
  };
  const coast = (axis: "x" | "y", initialVelocity: number) => {
    let velocity = initialVelocity,
      previous = performance.now();
    const step = () => {
      frame = 0;
      if (disposed) return;
      const now = performance.now(),
        elapsed = Math.max(1, Math.min(32, now - previous)),
        decay = Math.exp(-elapsed / 250),
        before = position(axis);
      previous = now;
      const after = moveTo(axis, before + velocity * 250 * (1 - decay));
      velocity *= decay;
      if (after !== before && Math.abs(velocity) >= 0.02) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  };
  const down = (event: PointerEvent) => {
    if (event.pointerType !== "touch" && event.pointerType !== "pen") {
      cancel();
      suppressClickUntil = 0;
      return;
    }
    if (event.isPrimary === false || event.button !== 0) {
      cancel();
      return;
    }
    cancel();
    claim();
    suppressClickUntil = 0;
    drag = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      left: element.scrollLeft,
      top: element.scrollTop,
      last: performance.now(),
      position: 0,
      velocity: 0,
      selectionAtStart: document.getSelection()?.isCollapsed === false,
    };
  };
  const move = (event: PointerEvent) => {
    const current = drag;
    if (!current || event.pointerId !== current.id) return;
    if (
      (!current.selectionAtStart && document.getSelection()?.isCollapsed === false) ||
      (!current.axis && current.selectionAtStart && performance.now() - current.last > 350)
    ) {
      cancel();
      return;
    }
    const dx = event.clientX - current.x,
      dy = event.clientY - current.y;
    if (!current.axis) {
      if (Math.hypot(dx, dy) < 6) return;
      current.axis = horizontalOnly || Math.abs(dx) >= Math.abs(dy) ? "x" : "y";
      current.position = current.axis === "x" ? current.left : current.top;
      try {
        element.setPointerCapture?.(current.id);
      } catch {
        /* Capture is optional for an already-ended contact. */
      }
    }
    if (event.cancelable) event.preventDefault();
    const now = performance.now(),
      next = moveTo(current.axis, current.axis === "x" ? current.left - dx : current.top - dy),
      elapsed = now - current.last;
    if (elapsed > 0)
      current.velocity = Math.max(
        -8,
        Math.min(8, (0.7 * (next - current.position)) / elapsed + 0.3 * current.velocity),
      );
    current.position = next;
    current.last = now;
  };
  const up = (event: PointerEvent) => {
    const current = drag;
    if (!current || event.pointerId !== current.id) return;
    drag = undefined;
    release(current.id);
    if (!current.axis) return;
    suppressClickUntil = performance.now() + 500;
    if (
      performance.now() - current.last <= 80 &&
      Math.abs(current.velocity) >= 0.02 &&
      !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    )
      coast(current.axis, current.velocity);
  };
  const click = (event: MouseEvent) => {
    if (event.detail && performance.now() < suppressClickUntil) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  const visibility = () => {
    if (document.hidden) cancel();
  };
  const removers: (() => void)[] = [];
  const on = (
    target: EventTarget,
    name: string,
    handler: EventListener,
    passive = true,
    capture = false,
  ) => {
    target.addEventListener(name, handler, { passive, capture });
    removers.push(() => target.removeEventListener(name, handler, capture));
  };
  on(element, "pointerdown", down as EventListener);
  on(element, "pointermove", move as EventListener, false);
  on(element, "pointerup", up as EventListener);
  on(element, "pointercancel", cancel);
  on(element, "contextmenu", cancel);
  on(element, "dragstart", cancel);
  on(element, "click", click as EventListener, false, true);
  on(element, "wheel", cancel);
  on(window, "resize", cancel);
  on(window, "blur", cancel);
  on(document, "visibilitychange", visibility);
  return {
    cancel,
    dispose: () => {
      disposed = true;
      cancel();
      removers.forEach((remove) => remove());
      if (original) element.style.setProperty("touch-action", original, priority);
      else element.style.removeProperty("touch-action");
    },
  };
}
