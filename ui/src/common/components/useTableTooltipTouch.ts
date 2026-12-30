import { useLayoutEffect, useRef, type RefObject } from "react";
import { LONG_PRESS_DELAY } from "../interaction";
import { POINTER_ACTIVATION_CONSUMED } from "../consumePointerActivation";
import { isShortcutElementVisible } from "../keyboardShortcuts";

const CELL = "td, [role='gridcell'], [role='cell']";
const CONTROL = "button, a, input, select, textarea, [role='button'], [contenteditable='true']";

export function isTouchPointer(event: { pointerType: string }) {
  return event.pointerType === "touch" || event.pointerType === "pen";
}

export function isTableValue(trigger: HTMLElement | null) {
  return Boolean(trigger?.closest(CELL));
}

function touchDistance(
  trigger: HTMLElement,
  target: EventTarget | null,
  x: number,
  y: number,
  standalone = false,
) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !(target instanceof Element)) return;
  const cell = trigger.closest(CELL);
  if (
    cell
      ? target.closest(CELL) !== cell
      : !standalone ||
        !trigger.contains(target) ||
        Boolean(trigger.closest(CONTROL) || trigger.querySelector(CONTROL))
  )
    return;
  const nearest = target.closest(".tooltip-trigger"),
    control = target.closest(CONTROL);
  if (
    (nearest && nearest !== trigger) ||
    (control && !control.contains(trigger) && !trigger.contains(control))
  )
    return;
  const bounds = trigger.getBoundingClientRect(),
    cellBounds = cell?.getBoundingClientRect() ?? bounds;
  let distance: number | undefined;
  const consider = (rect: DOMRect) => {
    const left = Math.max(rect.left, bounds.left, cellBounds.left),
      right = Math.min(rect.right, bounds.right, cellBounds.right),
      top = Math.max(rect.top, bounds.top, cellBounds.top),
      bottom = Math.min(rect.bottom, bounds.bottom, cellBounds.bottom);
    if (
      right <= left ||
      bottom <= top ||
      x < Math.max(cellBounds.left, left - 4) ||
      x > Math.min(cellBounds.right, right + 12) ||
      y < Math.max(cellBounds.top, top - 12) ||
      y > Math.min(cellBounds.bottom, bottom + 12)
    )
      return;
    const next = Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));
    distance = distance === undefined ? next : Math.min(distance, next);
  };
  // Expand visible glyphs, not the entire width of a block-sized tooltip wrapper.
  const texts = document.createTreeWalker(trigger, NodeFilter.SHOW_TEXT),
    range = document.createRange();
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    if (!node.textContent?.trim()) continue;
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) consider(rect);
  }
  for (const icon of trigger.querySelectorAll("svg, img, [role='img']"))
    consider(icon.getBoundingClientRect());
  return distance;
}

export function touchesTooltipValue(
  trigger: HTMLElement,
  target: EventTarget | null,
  x: number,
  y: number,
  standalone = false,
) {
  return touchDistance(trigger, target, x, y, standalone) !== undefined;
}

type Owner = {
  trigger: HTMLElement;
  standalone: boolean;
  identity?: string;
  tap: (point: { x: number; y: number }) => void;
  cancel: () => void;
};
const owners = new Map<HTMLElement, Owner>();
let gesture:
  | {
      owner: Owner;
      id: number;
      x: number;
      y: number;
      started: number;
      cancelled: boolean;
      ended: boolean;
    }
  | undefined;
let expiry: ReturnType<typeof setTimeout> | undefined;
let listening = false;

function clearGesture() {
  clearTimeout(expiry);
  gesture = undefined;
  if (!owners.size) listen(false);
}
function cancelGesture() {
  if (!gesture || gesture.cancelled) return;
  gesture.cancelled = true;
  gesture.owner.cancel();
}
export function cancelTooltipValueTap() {
  cancelGesture();
}
function pointerDown(event: PointerEvent) {
  if (!isTouchPointer(event)) {
    clearGesture();
    return;
  }
  if (event.isPrimary === false || (gesture && !gesture.ended && event.pointerId !== gesture.id)) {
    cancelGesture();
    return;
  }
  clearGesture();
  if (!(event.target instanceof Element)) return;
  const cell = event.target.closest(CELL);
  const nearest = event.target.closest<HTMLElement>(".tooltip-trigger");
  const candidates = cell
    ? [cell, ...cell.querySelectorAll<HTMLElement>(".tooltip-trigger")]
    : nearest
      ? [nearest]
      : [];
  let owner: Owner | undefined,
    closest = Infinity;
  // Only inspect help registered in the touched cell, regardless of the table's row count.
  for (const trigger of candidates) {
    const candidate = owners.get(trigger as HTMLElement);
    if (!candidate) continue;
    const distance = touchDistance(
      candidate.trigger,
      event.target,
      event.clientX,
      event.clientY,
      candidate.standalone,
    );
    if (distance !== undefined && distance < closest) {
      closest = distance;
      owner = candidate;
    }
  }
  if (owner)
    gesture = {
      owner,
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      started: performance.now(),
      cancelled: false,
      ended: false,
    };
}
function pointerMove(event: PointerEvent) {
  if (
    gesture &&
    event.pointerId === gesture.id &&
    Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 10
  )
    cancelGesture();
}
function finishGesture() {
  if (!gesture) return;
  gesture.ended = true;
  clearTimeout(expiry);
  expiry = setTimeout(clearGesture, 800);
}
function pointerUp(event: PointerEvent) {
  if (!gesture || event.pointerId !== gesture.id) return;
  if (performance.now() - gesture.started >= LONG_PRESS_DELAY) cancelGesture();
  finishGesture();
}
function pointerCancel() {
  cancelGesture();
  finishGesture();
}
function selection() {
  if (document.getSelection()?.isCollapsed === false) cancelGesture();
}
function visibility() {
  if (document.hidden) cancelGesture();
}
function consumedActivation() {
  cancelGesture();
  clearGesture();
}
function click(event: MouseEvent) {
  const current = gesture;
  if (!current) return;
  clearGesture();
  if (event.detail === 0) return;
  event.preventDefault();
  event.stopPropagation();
  if (
    current.cancelled ||
    !current.ended ||
    performance.now() - current.started >= LONG_PRESS_DELAY ||
    document.getSelection()?.isCollapsed === false ||
    !isShortcutElementVisible(current.owner.trigger) ||
    owners.get(current.owner.trigger) !== current.owner
  ) {
    current.owner.cancel();
    return;
  }
  current.owner.tap({ x: current.x, y: current.y });
}
function listen(enabled: boolean) {
  if (listening === enabled) return;
  listening = enabled;
  const events = [
    [document, "pointerdown", pointerDown],
    [document, "pointermove", pointerMove],
    [document, "pointerup", pointerUp],
    [document, "pointercancel", pointerCancel],
    [document, "click", click],
    [document, "contextmenu", cancelGesture],
    [document, "selectionchange", selection],
    [document, "visibilitychange", visibility],
    [window, "scroll", cancelGesture],
    [window, "blur", cancelGesture],
    [window, POINTER_ACTIVATION_CONSUMED, consumedActivation],
  ] as const;
  for (const [target, name, handler] of events) {
    const capture = name !== "blur";
    if (enabled) target.addEventListener(name, handler as EventListener, capture);
    else target.removeEventListener(name, handler as EventListener, capture);
  }
}

function unregister(owner: Owner) {
  if (owners.get(owner.trigger) === owner) owners.delete(owner.trigger);
  if (gesture?.owner === owner) {
    cancelGesture();
    // A removed/recycled value must still consume its pending compatibility click.
    finishGesture();
  }
  if (!owners.size && !gesture) listen(false);
}

export function useTableTooltipTouch({
  enabled,
  standalone = false,
  trigger,
  identity,
  onTap,
  onCancel,
}: {
  enabled: boolean;
  standalone?: boolean;
  trigger: RefObject<HTMLElement | null>;
  identity?: string;
  onTap: (point: { x: number; y: number }) => void;
  onCancel: () => void;
}) {
  const latest = useRef({ onTap, onCancel }),
    owner = useRef<Owner | undefined>(undefined);
  latest.current = { onTap, onCancel };
  useLayoutEffect(() => {
    const element = trigger.current;
    if (
      owner.current &&
      (!enabled ||
        owner.current.trigger !== element ||
        owner.current.standalone !== standalone ||
        (!standalone && !isTableValue(element)))
    ) {
      unregister(owner.current);
      owner.current = undefined;
    }
    if (!enabled || !element || (!standalone && !isTableValue(element))) return;
    if (owner.current) {
      if (owner.current.identity !== identity) {
        if (gesture?.owner === owner.current) cancelGesture();
        owner.current.identity = identity;
      }
      return;
    }
    const registered: Owner = {
      trigger: element,
      standalone,
      identity,
      tap: (point) => latest.current.onTap(point),
      cancel: () => latest.current.onCancel(),
    };
    owner.current = registered;
    owners.set(element, registered);
    listen(true);
  });
  useLayoutEffect(
    () => () => {
      if (owner.current) unregister(owner.current);
      owner.current = undefined;
    },
    [],
  );
  return { active: () => Boolean(owner.current && gesture?.owner === owner.current) };
}
