import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentPropsWithRef,
  type KeyboardEvent,
} from "react";
import { allowsHover, HOVER_INPUT_CHANGE } from "../hoverInput";

type LongPress = { started: number; node: HTMLButtonElement } & (
  { kind: "pointer"; id: number; x: number; y: number } | { kind: "key"; key: string }
);

export function MapCircleButton({
  symbol,
  onHoldChange,
  onLongPress,
  longPressDelay = 2000,
  disabled,
  className = "",
  ...props
}: Omit<ComponentPropsWithRef<"button">, "children"> & {
  symbol: "zoom-in" | "zoom-out" | "route" | "location";
  onHoldChange?: (held: boolean) => void;
  onLongPress?: () => void;
  longPressDelay?: number;
}) {
  const [pressed, setPressed] = useState(false),
    [hovered, setHovered] = useState(false);
  const button = useRef<HTMLButtonElement>(null),
    pointer = useRef<number | undefined>(undefined),
    key = useRef(false),
    active = useRef(false),
    gesture = useRef<LongPress | undefined>(undefined),
    consumed = useRef<LongPress["kind"] | undefined>(undefined),
    pointers = useRef(new Set<number>()),
    keys = useRef(new Set<string>()),
    current = useRef({ onHoldChange, onLongPress, longPressDelay, disabled });
  current.current = { onHoldChange, onLongPress, longPressDelay, disabled };
  useImperativeHandle(props.ref, () => button.current!, []);
  const sync = (paint = true) => {
    const next = pointer.current !== undefined || key.current;
    if (next !== active.current) {
      active.current = next;
      if (paint) setPressed(next);
      current.current.onHoldChange?.(next);
    }
  };
  const release = (paint = true) => {
    const previous = gesture.current;
    if (previous) consumed.current = previous.kind;
    gesture.current = undefined;
    pointer.current = undefined;
    key.current = false;
    keys.current.clear();
    sync(paint);
    if (previous?.kind === "pointer") {
      try {
        previous.node.releasePointerCapture(previous.id);
      } catch {}
    }
  };
  const moved = (press: Extract<LongPress, { kind: "pointer" }>, event: PointerEvent) =>
    Math.hypot(event.clientX - press.x, event.clientY - press.y) > 8;
  const canComplete = (press: LongPress) =>
    !!current.current.onLongPress &&
    !current.current.disabled &&
    !press.node.disabled &&
    press.node.isConnected &&
    !press.node.closest("[hidden], [inert]") &&
    !document.hidden;
  const releasedOverButton = (node: HTMLButtonElement, event: PointerEvent) => {
    const bounds = node.getBoundingClientRect();
    if (
      !(bounds.width > 0 && bounds.height > 0) ||
      !(event.clientX >= bounds.left && event.clientX < bounds.right) ||
      !(event.clientY >= bounds.top && event.clientY < bounds.bottom)
    )
      return false;
    const style = node.ownerDocument.defaultView?.getComputedStyle(node);
    if (
      style?.display === "none" ||
      style?.visibility === "hidden" ||
      style?.visibility === "collapse"
    )
      return false;
    // Pointer capture retargets pointerup; only a physical hit can rule out an overlay.
    if (typeof node.ownerDocument.elementFromPoint !== "function") return true;
    return node.contains(node.ownerDocument.elementFromPoint(event.clientX, event.clientY));
  };
  const endPointer = (event: PointerEvent) => {
    if (event.pointerId !== pointer.current) return;
    const press = gesture.current;
    let complete = false;
    if (press?.kind === "pointer") {
      if (
        !canComplete(press) ||
        moved(press, event) ||
        !releasedOverButton(press.node, event) ||
        event.isPrimary === false ||
        (event.button !== undefined && event.button !== 0)
      ) {
        release();
        return;
      }
      complete = performance.now() - press.started >= current.current.longPressDelay;
      if (complete) consumed.current = "pointer";
      gesture.current = undefined;
    }
    pointer.current = undefined;
    sync();
    // Clear ownership before capture is lost or the release callback changes the tree.
    try {
      press?.node.releasePointerCapture(event.pointerId);
    } catch {}
    if (complete && press && canComplete(press)) current.current.onLongPress?.();
  };
  const optedIn = !!onLongPress;
  useLayoutEffect(() => {
    if (disabled) {
      release();
      setHovered(false);
    }
    if (!optedIn && gesture.current) release();
  }, [disabled, optedIn]);
  useEffect(() => {
    const hoverChanged = () => {
      if (!allowsHover()) setHovered(false);
    };
    const end = (event: PointerEvent) => {
      endPointer(event);
    };
    const start = (event: PointerEvent) => {
      // A fresh physical gesture retires stale compatibility-click suppression, even outside us.
      if (!pointers.current.size && !keys.current.size) consumed.current = undefined;
      pointers.current.add(event.pointerId);
      const press = gesture.current;
      if (press && (press.kind === "key" || press.id !== event.pointerId || event.button !== 0))
        release();
    };
    const move = (event: PointerEvent) => {
      const press = gesture.current;
      if (
        press?.kind === "pointer" &&
        press.id === event.pointerId &&
        (moved(press, event) ||
          event.isPrimary === false ||
          (event.buttons !== undefined && event.buttons !== 1))
      )
        release();
    };
    const capturedEnd = (event: PointerEvent) => {
      pointers.current.delete(event.pointerId);
      if (gesture.current?.kind === "pointer") endPointer(event);
    };
    const cancel = (event: PointerEvent) => {
      pointers.current.delete(event.pointerId);
      if (gesture.current?.kind === "pointer" && event.pointerId === pointer.current) release();
    };
    const freshKey = (event: globalThis.KeyboardEvent) => {
      if (!event.repeat && !keys.current.size && !pointers.current.size)
        consumed.current = undefined;
    };
    const releasedKey = (event: globalThis.KeyboardEvent) => {
      keys.current.delete(event.key);
      const press = gesture.current;
      if (press?.kind === "key" && press.key === event.key && event.target !== press.node)
        release();
    };
    const blur = () => {
      pointers.current.clear();
      release();
    };
    const visibility = () => {
      if (document.hidden) blur();
    };
    window.addEventListener("pointerdown", start, true);
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", capturedEnd, true);
    window.addEventListener("pointercancel", cancel, true);
    window.addEventListener("keydown", freshKey, true);
    window.addEventListener("keyup", releasedKey, true);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    document.addEventListener(HOVER_INPUT_CHANGE, hoverChanged);
    window.addEventListener("blur", blur);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("pointerdown", start, true);
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", capturedEnd, true);
      window.removeEventListener("pointercancel", cancel, true);
      window.removeEventListener("keydown", freshKey, true);
      window.removeEventListener("keyup", releasedKey, true);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      document.removeEventListener(HOVER_INPUT_CHANGE, hoverChanged);
      window.removeEventListener("blur", blur);
      document.removeEventListener("visibilitychange", visibility);
      release(false);
    };
  }, []);
  useEffect(() => {
    if (!optedIn) return;
    const removal = new MutationObserver((records) => {
      const press = gesture.current;
      if (
        press &&
        (!canComplete(press) ||
          records.some((record) =>
            [...record.removedNodes].some((node) => node.contains(press.node)),
          ))
      )
        release();
    });
    removal.observe(document.documentElement, { childList: true, subtree: true });
    return () => removal.disconnect();
  }, [optedIn]);
  const keyboard = (event: KeyboardEvent<HTMLButtonElement>, held: boolean) => {
    if (![" ", "Enter"].includes(event.key) || disabled) return;
    if (onLongPress) {
      if (held) {
        if (event.repeat || keys.current.has(event.key)) {
          event.preventDefault();
          return;
        }
        keys.current.add(event.key);
        if (keys.current.size > 1 || pointers.current.size) {
          release();
          consumed.current = "key";
          event.preventDefault();
          return;
        }
        consumed.current = undefined;
        gesture.current = {
          kind: "key",
          key: event.key,
          started: performance.now(),
          node: event.currentTarget,
        };
        key.current = true;
        // Enter normally clicks on keydown. Defer it to release only for the opted-in action.
        if (event.key === "Enter" || onHoldChange) event.preventDefault();
        sync();
      } else {
        keys.current.delete(event.key);
        const press = gesture.current;
        if (press?.kind !== "key" || press.key !== event.key) {
          event.preventDefault();
          return;
        }
        if (!canComplete(press)) {
          release();
          event.preventDefault();
          return;
        }
        const complete = performance.now() - press.started >= current.current.longPressDelay;
        gesture.current = undefined;
        key.current = false;
        if (complete) consumed.current = "key";
        sync();
        if (complete) {
          event.preventDefault();
          if (canComplete(press)) current.current.onLongPress?.();
        } else if (event.key === "Enter" && !onHoldChange) {
          event.preventDefault();
          event.currentTarget.click();
        } else if (onHoldChange) event.preventDefault();
      }
      return;
    }
    keys.current.delete(event.key);
    if (!held && consumed.current === "key") {
      event.preventDefault();
      return;
    }
    if (onHoldChange) event.preventDefault();
    key.current = held;
    sync();
  };
  return (
    <button
      {...props}
      ref={button}
      type="button"
      disabled={disabled}
      className={`map-circle-button${className ? " " + className : ""}`}
      data-pressed={pressed ? "true" : "false"}
      data-hovered={hovered ? "true" : "false"}
      aria-pressed={onHoldChange ? pressed : undefined}
      onClickCapture={(event) => {
        if (consumed.current === "key" || (consumed.current === "pointer" && event.detail !== 0)) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        props.onClickCapture?.(event);
      }}
      onContextMenu={(event) => {
        if (onLongPress && gesture.current) event.preventDefault();
        props.onContextMenu?.(event);
      }}
      onPointerEnter={(event) => {
        if (allowsHover(event) && event.pointerType === "mouse" && !disabled) setHovered(true);
      }}
      onPointerMove={(event) => {
        props.onPointerMove?.(event);
        if (allowsHover(event) && event.pointerType === "mouse" && !disabled) setHovered(true);
      }}
      onPointerLeave={() => setHovered(false)}
      onPointerDown={(event) => {
        if (disabled || event.button !== 0 || pointer.current !== undefined) return;
        if (onLongPress) {
          if (
            event.isPrimary === false ||
            (event.buttons !== undefined && event.buttons !== 1) ||
            pointers.current.size > 1 ||
            keys.current.size
          ) {
            release();
            consumed.current = "pointer";
            return;
          }
          if (document.hidden) return;
          gesture.current = {
            kind: "pointer",
            id: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            started: performance.now(),
            node: event.currentTarget,
          };
        }
        if (event.pointerType !== "mouse") setHovered(false);
        else if (allowsHover(event)) setHovered(true);
        pointer.current = event.pointerId;
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {}
        sync();
      }}
      onPointerUp={(event) => {
        if (pointer.current !== event.pointerId) return;
        endPointer(event.nativeEvent);
        try {
          event.currentTarget.releasePointerCapture(event.pointerId);
        } catch {}
      }}
      onPointerCancel={(event) => {
        if (!onLongPress || event.pointerId === pointer.current) release();
      }}
      onLostPointerCapture={(event) => {
        if (!onLongPress) {
          pointer.current = undefined;
          sync();
        } else if (event.pointerId === pointer.current) release();
      }}
      onBlur={() => release()}
      onKeyDown={(event) => keyboard(event, true)}
      onKeyUp={(event) => keyboard(event, false)}
    >
      <svg viewBox="0 0 44 44" aria-hidden="true" focusable="false">
        <circle className="map-circle-outline" cx="22" cy="22" r="21.5" />
        <circle className="map-circle-pressed" cx="22" cy="22" r="17.5" />
        {symbol === "location" ? (
          <g
            className="map-circle-symbol map-current-location-symbol"
            transform="translate(10 10) scale(0.5)"
          >
            {/* Denali Design, MIT: svgrepo.com/svg/445860/location-current. */}
            <path d="M44,22H39.9A16.1,16.1,0,0,0,26,8.1h0V4a2,2,0,0,0-4,0V8h0A16.1,16.1,0,0,0,8.1,22H4a2,2,0,0,0,0,4H8.1A16.1,16.1,0,0,0,22,39.9h0v4a2,2,0,0,0,4,0V40h0A16.1,16.1,0,0,0,39.9,26H44a2,2,0,0,0,0-4ZM24,36A12,12,0,1,1,36,24,12,12,0,0,1,24,36Z" />
            <circle cx="24" cy="24" r="7" />
          </g>
        ) : symbol === "route" ? (
          <g
            className="map-circle-symbol"
            transform="translate(22 22) scale(0.75) translate(-22 -22)"
          >
            <path
              d="M13 12H27a5 5 0 0 1 0 10H17a5 5 0 0 0 0 10h14"
              vectorEffect="non-scaling-stroke"
            />
            <circle cx="13" cy="12" r="2.3" className="map-route-endpoint" />
            <circle cx="31" cy="32" r="2.3" className="map-route-endpoint" />
          </g>
        ) : (
          <path
            className="map-circle-symbol"
            d={symbol === "zoom-in" ? "M15 22h14M22 15v14" : "M15 22h14"}
          />
        )}
      </svg>
    </button>
  );
}
