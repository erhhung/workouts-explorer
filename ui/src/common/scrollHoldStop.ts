export const SCROLL_HOLD_DELAY = 250;
const SETTLE_MS = 120;
const MOVEMENT_TOLERANCE = 5;

type Contact = {
  id: number;
  x: number;
  y: number;
  anchorX: number;
  anchorY: number;
  last: number;
  dragged: boolean;
  owners: HTMLElement[];
};
type FrozenOwner = {
  node: HTMLElement;
  top: number;
  left: number;
  overflow: string;
  priority: string;
};

export function installScrollHoldStop(document: Document = window.document) {
  const view = document.defaultView;
  if (
    !view ||
    view.navigator.maxTouchPoints <= 0 ||
    !view.CSS?.supports?.("-webkit-touch-callout", "none")
  )
    return () => {};
  let contact: Contact | undefined;
  let brake: { items: FrozenOwner[]; until: number } | undefined;
  let frame = 0;
  const eventTime = (event: Event) => {
    const now = view.performance.now();
    // Expanded lists can delay delivery; measure the physical pause, not handler scheduling.
    return event.timeStamp > 0 && event.timeStamp <= now + 1 ? event.timeStamp : now;
  };
  const restore = () => {
    view.cancelAnimationFrame(frame);
    frame = 0;
    const current = brake;
    brake = undefined;
    if (!current) return;
    for (const item of current.items) {
      if (item.overflow) item.node.style.setProperty("overflow-y", item.overflow, item.priority);
      else item.node.style.removeProperty("overflow-y");
      if (item.node.isConnected) {
        item.node.scrollTop = item.top;
        item.node.scrollLeft = item.left;
      }
    }
  };
  const cancel = () => {
    contact = undefined;
    restore();
  };
  const stopMomentum = (owners: HTMLElement[]) => {
    restore();
    const items = owners
      .filter((node) => node.isConnected)
      .map((node) => ({
        node,
        top: node.scrollTop,
        left: node.scrollLeft,
        overflow: node.style.getPropertyValue("overflow-y"),
        priority: node.style.getPropertyPriority("overflow-y"),
      }));
    if (!items.length) return;
    brake = { items, until: view.performance.now() + SETTLE_MS };
    for (const item of items) {
      // Retire WebKit's pending native coast before restoring the same scrollport and offsets.
      item.node.style.setProperty("overflow-y", "hidden", "important");
      void item.node.offsetHeight;
      item.node.scrollTop = item.top;
    }
    const step = () => {
      if (!brake) return;
      for (const item of brake.items)
        if (item.node.isConnected) {
          item.node.scrollTop = item.top;
          item.node.scrollLeft = item.left;
        }
      if (view.performance.now() >= brake.until) restore();
      else frame = view.requestAnimationFrame(step);
    };
    frame = view.requestAnimationFrame(step);
  };
  const start = (event: TouchEvent) => {
    cancel();
    if (
      event.touches.length !== 1 ||
      !(event.target instanceof view.Element) ||
      (view.visualViewport?.scale ?? 1) !== 1 ||
      event.target.closest(
        'input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="slider"],.maplibregl-canvas',
      ) ||
      document.getSelection()?.isCollapsed === false
    )
      return;
    const owners: HTMLElement[] = [];
    for (let node: Element | null = event.target; node; node = node.parentElement) {
      if (!(node instanceof view.HTMLElement)) continue;
      const style = view.getComputedStyle(node),
        action = style.touchAction;
      // Custom Map/Helm gestures own their velocity. Native vertical page/column pans remain eligible.
      if (action && !/^(auto|manipulation)$/.test(action) && !/pan-(y|up|down)/.test(action))
        return;
      if (
        node.scrollHeight > node.clientHeight + 1 &&
        (/(auto|scroll)/.test(style.overflowY) || node === document.scrollingElement)
      )
        owners.push(node);
    }
    if (!owners.length) return;
    const point = event.touches[0];
    contact = {
      id: point.identifier,
      x: point.clientX,
      y: point.clientY,
      anchorX: point.clientX,
      anchorY: point.clientY,
      last: eventTime(event),
      dragged: false,
      owners,
    };
  };
  const move = (event: TouchEvent) => {
    const current = contact;
    if (!current) return;
    if (event.touches.length !== 1 || document.getSelection()?.isCollapsed === false) {
      cancel();
      return;
    }
    const point = Array.from(event.touches).find((item) => item.identifier === current.id);
    if (!point) {
      cancel();
      return;
    }
    const dx = Math.abs(point.clientX - current.x),
      dy = Math.abs(point.clientY - current.y);
    if (!current.dragged && Math.max(dx, dy) >= 8) {
      if (dx > dy) {
        cancel();
        return;
      }
      current.dragged = true;
    }
    if (
      Math.hypot(point.clientX - current.anchorX, point.clientY - current.anchorY) >=
      MOVEMENT_TOLERANCE
    ) {
      current.anchorX = point.clientX;
      current.anchorY = point.clientY;
      current.last = Math.max(current.last, eventTime(event));
    }
  };
  const end = (event: TouchEvent) => {
    const current = contact;
    contact = undefined;
    if (
      !current ||
      event.touches.length ||
      !current.dragged ||
      document.getSelection()?.isCollapsed === false ||
      !Array.from(event.changedTouches).some((point) => point.identifier === current.id) ||
      eventTime(event) - current.last < SCROLL_HOLD_DELAY
    )
      return;
    const owners = current.owners.filter(
      (node) => node.isConnected && !node.closest("[hidden],[inert]"),
    );
    if (!owners.length) return;
    if (event.cancelable) event.preventDefault();
    stopMomentum(owners);
  };
  const visibility = () => {
    if (document.hidden) cancel();
  };
  const removers: (() => void)[] = [];
  const on = (
    target: EventTarget,
    type: string,
    handler: EventListener,
    options: AddEventListenerOptions | boolean = true,
  ) => {
    target.addEventListener(type, handler, options);
    removers.push(() => target.removeEventListener(type, handler, options));
  };
  on(view, "touchstart", start as EventListener, { capture: true, passive: true });
  on(view, "touchmove", move as EventListener, { capture: true, passive: true });
  on(view, "touchend", end as EventListener, { capture: true, passive: false });
  on(view, "touchcancel", cancel);
  on(view, "pointerdown", cancel);
  on(view, "wheel", cancel, { capture: true, passive: true });
  on(view, "keydown", cancel);
  on(view, "resize", cancel);
  on(view, "blur", cancel, false);
  on(document, "contextmenu", cancel);
  on(document, "visibilitychange", visibility, false);
  return () => {
    cancel();
    removers.forEach((remove) => remove());
  };
}
