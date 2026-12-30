import {
  cloneElement,
  isValidElement,
  useEffect,
  useId,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  type Ref,
} from "react";
import { createPortal } from "react-dom";
import { dateTimeFormatter } from "../formatters";
import { allowsHover, beginsHover, HOVER_INPUT_CHANGE } from "../hoverInput";
import { isShortcutElementVisible } from "../keyboardShortcuts";
import { isTouchPointer, touchesTooltipValue, useTableTooltipTouch } from "./useTableTooltipTouch";

let activePortalTooltip: { id: string; close: () => void } | undefined;

export function dismissActivePortalTooltip() {
  if (!activePortalTooltip) return false;
  activePortalTooltip?.close();
  return true;
}

export function cursorTooltipGap(kind: "shared" | "map" = "shared") {
  const style = getComputedStyle(document.documentElement);
  const value = style
    .getPropertyValue(kind === "map" ? "--map-cursor-tooltip-gap" : "--cursor-tooltip-gap")
    .trim();
  return (
    (parseFloat(value) || (kind === "map" ? 1 : 1.5)) *
    (value.endsWith("px") ? 1 : parseFloat(style.fontSize) || 16)
  );
}

export const AUTO_HIDE_TOOLTIP_MS = 5000;

// The key identifies the owning action/snapshot, not the callback's render-time identity.
export type TooltipTouchAction = { key: string; onActivate: () => void };

export function Tooltip({
  id,
  content,
  children,
  className = "",
  focusable = true,
  label,
  portal = true,
  enabled = true,
  singleLine = false,
  multiline = false,
  keyboardFocusOnly = false,
  dismissOnPointerDown = false,
  dismissOnPointerLeave = false,
  followPointer = false,
  pinned = false,
  suppressed = false,
  asChild = false,
  bubbleClassName = "",
  bubbleAriaLive,
  rootRef,
  onBlur,
  onDismiss,
  touchTableValue = true,
  touchValue = false,
  touchAction,
  anchorOrigin = "edge",
}: {
  id?: string;
  content: string;
  children: ReactNode;
  className?: string;
  focusable?: boolean;
  label?: string;
  portal?: boolean;
  enabled?: boolean;
  singleLine?: boolean;
  multiline?: boolean;
  keyboardFocusOnly?: boolean;
  dismissOnPointerDown?: boolean;
  dismissOnPointerLeave?: boolean;
  followPointer?: boolean;
  pinned?: boolean;
  suppressed?: boolean;
  asChild?: boolean;
  bubbleClassName?: string;
  bubbleAriaLive?: "off" | "polite" | "assertive";
  rootRef?: Ref<HTMLSpanElement>;
  onBlur?: (event: FocusEvent<HTMLSpanElement>) => void;
  onDismiss?: () => void;
  touchTableValue?: boolean;
  touchValue?: boolean;
  touchAction?: TooltipTouchAction;
  anchorOrigin?: "edge" | "center";
}) {
  const generatedId = useId();
  const tooltipId = id ?? generatedId;
  const triggerRef = useRef<HTMLSpanElement>(null);
  const bubbleRef = useRef<HTMLSpanElement>(null);
  const interaction = useRef<{
    hovered: boolean;
    focused: boolean;
    focusedElement?: EventTarget | null;
    pointerDismissed: boolean;
    pointer?: { x: number; y: number };
    placementPointer?: { x: number; y: number };
  }>({ hovered: false, focused: false, pointerDismissed: false });
  const [open, setOpen] = useState(false);
  const [touchPinned, setTouchPinned] = useState(false);
  const touchPin = useRef(false);
  const touchOwner = useRef({ content, label, actionKey: touchAction?.key });
  const isPinned = pinned || touchPinned;
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const pointerFrame = useRef<number | undefined>(undefined);
  const placedAnchor = useRef<DOMRect | undefined>(undefined);
  const tableTouch = useTableTooltipTouch({
    enabled:
      portal &&
      enabled &&
      !suppressed &&
      (touchTableValue || touchValue) &&
      Boolean(content.trim()),
    standalone: touchValue,
    trigger: triggerRef,
    identity: JSON.stringify([content, label, touchAction?.key]),
    onTap: (point) => {
      if (touchPin.current) {
        const trigger = triggerRef.current;
        const activate =
          activePortalTooltip?.id === tooltipId &&
          touchOwner.current.content === content &&
          touchOwner.current.label === label &&
          touchOwner.current.actionKey === touchAction?.key &&
          trigger &&
          isShortcutElementVisible(trigger) &&
          !trigger.closest(":disabled, [aria-disabled='true']");
        close();
        // Only a second completed tap on the same pinned value may run its owning action.
        if (activate) touchAction?.onActivate();
        return;
      }
      touchPin.current = true;
      touchOwner.current = { content, label, actionKey: touchAction?.key };
      setTouchPinned(true);
      interaction.current.hovered = false;
      interaction.current.focused = false;
      interaction.current.pointerDismissed = false;
      interaction.current.pointer = point;
      interaction.current.placementPointer = point;
      place(true);
    },
    onCancel: () => close(),
  });

  useEffect(() => {
    const changed = () => {
      if (allowsHover()) return;
      interaction.current.hovered = false;
      if (!interaction.current.focused && !touchPin.current && !pinned) close();
    };
    document.addEventListener(HOVER_INPUT_CHANGE, changed);
    return () => document.removeEventListener(HOVER_INPUT_CHANGE, changed);
  }, [pinned]);

  function close() {
    if (touchPin.current) {
      touchPin.current = false;
      setTouchPinned(false);
      interaction.current.hovered = false;
      interaction.current.focused = false;
      interaction.current.pointerDismissed = true;
    }
    if (pointerFrame.current !== undefined) cancelAnimationFrame(pointerFrame.current);
    pointerFrame.current = undefined;
    if (activePortalTooltip?.id === tooltipId) activePortalTooltip = undefined;
    setOpen(false);
    if (pinned) onDismiss?.();
  }

  function rememberPointer(event: { clientX: number; clientY: number }) {
    if (Number.isFinite(event.clientX) && Number.isFinite(event.clientY))
      interaction.current.pointer = { x: event.clientX, y: event.clientY };
  }

  function pointerInside() {
    const pointer = interaction.current.pointer;
    if (!pointer) return interaction.current.hovered;
    const hit = document.elementFromPoint(pointer.x, pointer.y);
    return Boolean(hit && triggerRef.current?.contains(hit));
  }

  function acceptsFocus(target: EventTarget | null) {
    if (!keyboardFocusOnly) return true;
    const modality = document.documentElement.dataset.inputModality;
    if (modality) return modality === "keyboard";
    return target instanceof Element && target.matches(":focus-visible");
  }

  function place(activate = false) {
    const pinnedNow = pinned || touchPin.current;
    if (!enabled || suppressed || (interaction.current.pointerDismissed && !pinnedNow)) return;
    if (!activate && activePortalTooltip?.id !== tooltipId) {
      setOpen(false);
      return;
    }
    if (!interaction.current.hovered && !interaction.current.focused && !pinnedNow) {
      close();
      return;
    }
    const trigger = triggerRef.current;
    if (!trigger || !bubbleRef.current) return;
    const anchor = trigger.getBoundingClientRect();
    const bubble = bubbleRef.current.getBoundingClientRect();
    let left = 0,
      top = 0,
      right = window.innerWidth,
      bottom = window.innerHeight;
    // A portal must not outlive its anchor's visible portion in a scrolling list.
    for (let parent = trigger.parentElement; parent; parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      const clipX = /auto|scroll|hidden|clip/.test(style.overflowX || style.overflow);
      const clipY = /auto|scroll|hidden|clip/.test(style.overflowY || style.overflow);
      if (!clipX && !clipY) continue;
      const bounds = parent.getBoundingClientRect();
      if (clipX) {
        left = Math.max(left, bounds.left);
        right = Math.min(right, bounds.right);
      }
      if (clipY) {
        top = Math.max(top, bounds.top);
        bottom = Math.min(bottom, bounds.bottom);
      }
    }
    if (
      anchor.right <= left ||
      anchor.left >= right ||
      anchor.bottom <= top ||
      anchor.top >= bottom
    ) {
      close();
      return;
    }
    if (activePortalTooltip?.id !== tooltipId) activePortalTooltip?.close();
    placedAnchor.current = anchor;
    activePortalTooltip = { id: tooltipId, close };
    const hovering = interaction.current.hovered && interaction.current.pointer;
    // Fixed help follows through the reveal delay, then retains that cursor position.
    if (
      hovering &&
      (followPointer ||
        !interaction.current.placementPointer ||
        !open ||
        getComputedStyle(bubbleRef.current).visibility !== "visible")
    )
      interaction.current.placementPointer = interaction.current.pointer;
    const pointer =
      (hovering || pinnedNow) && (anchorOrigin !== "center" || (Boolean(hovering) && allowsHover()))
        ? interaction.current.placementPointer
        : undefined;
    const gap = cursorTooltipGap();
    const center = pointer?.x ?? anchor.left + anchor.width / 2;
    const anchorY = anchorOrigin === "center" ? anchor.top + anchor.height / 2 : undefined;
    const above = (pointer?.y ?? anchorY ?? anchor.top) - bubble.height - gap;
    const below = (pointer?.y ?? anchorY ?? anchor.bottom) + gap;
    const next = {
      left: Math.max(8, Math.min(center - bubble.width / 2, window.innerWidth - bubble.width - 8)),
      top: Math.max(
        8,
        Math.min(above >= 8 ? above : below, window.innerHeight - bubble.height - 8),
      ),
    };
    setPosition((previous) =>
      previous.left === next.left && previous.top === next.top ? previous : next,
    );
    setOpen(true);
  }
  const latestPlace = useRef(place);
  latestPlace.current = place;

  useEffect(() => {
    if (
      touchPin.current &&
      (touchOwner.current.content !== content ||
        touchOwner.current.label !== label ||
        touchOwner.current.actionKey !== touchAction?.key)
    ) {
      close();
      return;
    }
    if (
      interaction.current.focused &&
      (!acceptsFocus(document.activeElement) ||
        (interaction.current.focusedElement instanceof Node &&
          !triggerRef.current?.contains(interaction.current.focusedElement)))
    ) {
      interaction.current.focused = false;
      if (!interaction.current.hovered) close();
    }
    if (!enabled || suppressed) close();
    else if (portal && (interaction.current.hovered || interaction.current.focused || isPinned)) {
      if (interaction.current.hovered) interaction.current.hovered = pointerInside();
      if (isPinned || !activePortalTooltip || activePortalTooltip.id === tooltipId)
        place(isPinned || !activePortalTooltip);
    } else if (portal) close();
  }, [
    enabled,
    portal,
    content,
    label,
    touchAction?.key,
    singleLine,
    multiline,
    tooltipId,
    keyboardFocusOnly,
    followPointer,
    pinned,
    touchPinned,
    suppressed,
    anchorOrigin,
  ]);

  useEffect(
    () => () => {
      if (activePortalTooltip?.id === tooltipId) activePortalTooltip = undefined;
      if (pointerFrame.current !== undefined) cancelAnimationFrame(pointerFrame.current);
    },
    [tooltipId],
  );

  useEffect(() => {
    if (!portal || !enabled || !open) return;
    function escape(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape" || (touchPin.current && event.key === "Tab")) {
        interaction.current.focused = false;
        interaction.current.hovered = false;
        interaction.current.pointerDismissed = true;
        close();
      }
    }
    function follow() {
      if (touchPin.current) {
        close();
        return;
      }
      // Wheel scrolling can move disabled controls without a reliable pointerleave.
      if (interaction.current.hovered) interaction.current.hovered = pointerInside();
      place();
    }
    function pointerDown(event: globalThis.PointerEvent) {
      if (touchPin.current) {
        const trigger = triggerRef.current;
        if (
          isTouchPointer(event) &&
          trigger &&
          touchesTooltipValue(trigger, event.target, event.clientX, event.clientY, touchValue)
        )
          return;
        close();
        return;
      }
      interaction.current.focused = false;
      if (!(event.target instanceof Node && triggerRef.current?.contains(event.target)))
        interaction.current.hovered = false;
      if (!interaction.current.hovered) {
        interaction.current.pointerDismissed = true;
        close();
      }
    }
    function blur() {
      interaction.current.hovered = false;
      interaction.current.focused = false;
      close();
    }
    function selection() {
      if (touchPin.current && document.getSelection()?.isCollapsed === false) close();
    }
    function visibility() {
      if (document.hidden) blur();
    }
    const trigger = triggerRef.current,
      initialBounds = trigger?.getBoundingClientRect();
    let layoutFrame = 0,
      lastBounds = placedAnchor.current ?? initialBounds;
    const followLayout = () => {
      if (!trigger || activePortalTooltip?.id !== tooltipId) return;
      const bounds = trigger.getBoundingClientRect();
      if (
        !lastBounds ||
        bounds.left !== lastBounds.left ||
        bounds.top !== lastBounds.top ||
        bounds.width !== lastBounds.width ||
        bounds.height !== lastBounds.height
      ) {
        lastBounds = bounds;
        follow();
      }
      layoutFrame = requestAnimationFrame(followLayout);
    };
    const observer =
      trigger && typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            const bounds = trigger.getBoundingClientRect();
            if (bounds.width !== initialBounds?.width || bounds.height !== initialBounds?.height)
              follow();
          })
        : undefined;
    if (trigger) observer?.observe(trigger);
    layoutFrame = requestAnimationFrame(followLayout);
    window.addEventListener("scroll", follow, true);
    window.addEventListener("resize", follow);
    window.addEventListener("keydown", escape);
    window.addEventListener("pointerdown", pointerDown, true);
    window.addEventListener("blur", blur);
    document.addEventListener("selectionchange", selection);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("scroll", follow, true);
      window.removeEventListener("resize", follow);
      window.removeEventListener("keydown", escape);
      window.removeEventListener("pointerdown", pointerDown, true);
      window.removeEventListener("blur", blur);
      document.removeEventListener("selectionchange", selection);
      document.removeEventListener("visibilitychange", visibility);
      observer?.disconnect();
      cancelAnimationFrame(layoutFrame);
    };
  }, [
    portal,
    enabled,
    open,
    keyboardFocusOnly,
    followPointer,
    pinned,
    touchPinned,
    suppressed,
    anchorOrigin,
  ]);

  const bubble = (
    <span
      ref={portal ? bubbleRef : undefined}
      className={`tooltip-content${portal ? " tooltip-content--portal" : ""}${singleLine ? " tooltip-content--single-line" : ""}${multiline ? " tooltip-content--multiline" : ""}${portal && open ? " is-open" : ""}${isPinned ? " is-pinned" : ""}${interaction.current.focused ? " is-focused" : ""}${bubbleClassName ? ` ${bubbleClassName}` : ""}`}
      style={portal ? position : undefined}
      id={tooltipId}
      role="tooltip"
      aria-live={bubbleAriaLive}
    >
      {content}
    </span>
  );
  const triggerProps = {
    className: "tooltip-trigger",
    tabIndex: focusable && enabled ? 0 : undefined,
    "aria-describedby": enabled ? tooltipId : undefined,
    "aria-label": label,
    ref: portal ? triggerRef : undefined,
    ...(portal
      ? {
          onPointerEnter: (event: ReactPointerEvent<HTMLSpanElement>) => {
            if (!allowsHover(event)) return;
            rememberPointer(event);
            interaction.current.placementPointer = undefined;
            interaction.current.hovered = true;
            interaction.current.pointerDismissed = dismissOnPointerDown && Boolean(event.buttons);
            place(true);
          },
          onPointerDownCapture: () => {
            if (tableTouch.active()) {
              interaction.current.hovered = false;
              interaction.current.focused = false;
              interaction.current.pointerDismissed = true;
              if (!touchPin.current) close();
              return;
            }
            if (!dismissOnPointerDown) return;
            // Cancel the CSS reveal delay and stay dismissed for this hover.
            interaction.current.pointerDismissed = true;
            interaction.current.focused = false;
            close();
          },
          onPointerMove: (event: ReactPointerEvent<HTMLSpanElement>) => {
            if (!allowsHover(event)) return;
            rememberPointer(event);
            if (!interaction.current.hovered && beginsHover(event)) {
              interaction.current.hovered = true;
              interaction.current.placementPointer = undefined;
              interaction.current.pointerDismissed = dismissOnPointerDown && Boolean(event.buttons);
              place(true);
              return;
            }
            if (
              (!followPointer &&
                bubbleRef.current &&
                getComputedStyle(bubbleRef.current).visibility === "visible") ||
              !interaction.current.hovered ||
              activePortalTooltip?.id !== tooltipId
            )
              return;
            if (!followPointer) interaction.current.placementPointer = interaction.current.pointer;
            if (pointerFrame.current !== undefined) return;
            pointerFrame.current = requestAnimationFrame(() => {
              pointerFrame.current = undefined;
              latestPlace.current();
            });
          },
          onPointerLeave: (event: ReactPointerEvent<HTMLSpanElement>) => {
            if (!allowsHover(event)) return;
            interaction.current.hovered = false;
            if (dismissOnPointerLeave) interaction.current.focused = false;
            if (!interaction.current.focused && !isPinned) close();
            else if (followPointer) place();
          },
          onFocus: (event: FocusEvent<HTMLSpanElement>) => {
            if (tableTouch.active()) return;
            if (!interaction.current.hovered) interaction.current.placementPointer = undefined;
            interaction.current.focused = acceptsFocus(event.target);
            interaction.current.focusedElement = event.target;
            if (interaction.current.focused) interaction.current.pointerDismissed = false;
            if (interaction.current.focused || interaction.current.hovered) place(true);
            else close();
          },
          onBlur: (event: FocusEvent<HTMLSpanElement>) => {
            if (event.currentTarget.contains(event.relatedTarget)) return;
            interaction.current.focused = false;
            if (!interaction.current.hovered && !isPinned) close();
          },
        }
      : {}),
  };
  return (
    <span ref={rootRef} onBlur={onBlur} className={`tooltip ${className}`.trim()}>
      {asChild && isValidElement(children) ? (
        cloneElement(children as ReactElement<Record<string, unknown>>, {
          ...triggerProps,
          className: [(children.props as { className?: string }).className, triggerProps.className]
            .filter(Boolean)
            .join(" "),
        })
      ) : (
        <span {...triggerProps}>{children}</span>
      )}
      {enabled && (portal ? createPortal(bubble, document.body) : bubble)}
    </span>
  );
}

export function InfoTip({ id, content, label }: { id?: string; content: string; label: string }) {
  const generatedId = useId();
  const tooltipId = id ?? generatedId;
  const containerRef = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
        setDismissed(true);
      }
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  function escape(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "Escape" || !open) return;
    event.preventDefault();
    setOpen(false);
    setDismissed(true);
    containerRef.current?.querySelector("button")?.focus();
  }

  function blur(event: FocusEvent<HTMLSpanElement>) {
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))
      return;
    setOpen(false);
    setDismissed(false);
  }

  return (
    <Tooltip
      id={tooltipId}
      rootRef={containerRef}
      content={content}
      label={label}
      portal
      followPointer
      anchorOrigin="center"
      asChild
      focusable={false}
      pinned={open}
      suppressed={dismissed}
      bubbleClassName="info-tip-content"
      className={`info-tip${open ? " is-open" : ""}${dismissed ? " is-dismissed" : ""}`}
      onBlur={blur}
      onDismiss={() => setOpen(false)}
      touchTableValue={false}
    >
      <button
        type="button"
        className="tooltip-trigger"
        aria-label={label}
        aria-describedby={tooltipId}
        aria-expanded={open}
        onClick={() => {
          setOpen((value) => !value);
          setDismissed(open);
        }}
        onKeyDown={escape}
      >
        <span aria-hidden="true">?</span>
      </button>
    </Tooltip>
  );
}

export function offsetLabel(offset: number, compact = false) {
  const sign = offset < 0 ? "-" : "+";
  const absolute = Math.abs(offset);
  const hours = Math.floor(absolute / 60);
  const minutes = absolute % 60;
  return `UTC${sign}${hours}${compact && minutes === 0 ? "" : `:${String(minutes).padStart(2, "0")}`}`;
}

export function zoneOffsetAt(timeZone: string, instant: Date) {
  try {
    const name = dateTimeFormatter("en-US", { timeZone, timeZoneName: "longOffset" })
      .formatToParts(instant)
      .find((part) => part.type === "timeZoneName")?.value;
    const match = /^(?:GMT|UTC)(?:([+-])(\d{1,2})(?::?(\d{2}))?)?$/.exec(name ?? "");
    if (!match) return null;
    if (!match[1]) return 0;
    const minutes = Number(match[2]) * 60 + Number(match[3] ?? 0);
    return match[1] === "-" ? -minutes : minutes;
  } catch {
    return null;
  }
}

export function instantZone(timeZone: string, instant: Date) {
  const offset = zoneOffsetAt(timeZone, instant);
  if (offset == null) return { label: "TZ unavailable", title: `${timeZone} (offset unavailable)` };
  return {
    label: zoneAbbreviation(timeZone, instant),
    title: `${timeZone} (${offsetLabel(offset)})`,
  };
}

export function zoneAbbreviation(timeZone: string, instant: Date) {
  return (
    dateTimeFormatter("en-US", { timeZone, timeZoneName: "short" })
      .formatToParts(instant)
      .find((part) => part.type === "timeZoneName")?.value ?? timeZone
  );
}

export function ZoneBadge({
  label,
  title,
  focusable = true,
}: {
  label: string;
  title: string;
  focusable?: boolean;
}) {
  return (
    <Tooltip content={title} className="timezone-badge" focusable={focusable} label={title}>
      <span className="date-badge-text">{label}</span>
    </Tooltip>
  );
}
