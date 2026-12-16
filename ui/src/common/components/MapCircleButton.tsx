import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentPropsWithRef,
  type KeyboardEvent,
} from "react";
import { allowsHover, HOVER_INPUT_CHANGE } from "../hoverInput";

export function MapCircleButton({
  symbol,
  onHoldChange,
  disabled,
  className = "",
  ...props
}: Omit<ComponentPropsWithRef<"button">, "children"> & {
  symbol: "zoom-in" | "zoom-out" | "route";
  onHoldChange?: (held: boolean) => void;
}) {
  const [pressed, setPressed] = useState(false),
    [hovered, setHovered] = useState(false);
  const pointer = useRef<number | undefined>(undefined),
    key = useRef(false),
    active = useRef(false),
    callback = useRef(onHoldChange);
  callback.current = onHoldChange;
  const sync = () => {
    const next = pointer.current !== undefined || key.current;
    if (next !== active.current) {
      active.current = next;
      setPressed(next);
      callback.current?.(next);
    }
  };
  const release = () => {
    pointer.current = undefined;
    key.current = false;
    sync();
  };
  useLayoutEffect(() => {
    if (disabled) {
      release();
      setHovered(false);
    }
  }, [disabled]);
  useEffect(() => {
    const hoverChanged = () => {
      if (!allowsHover()) setHovered(false);
    };
    const end = (event: PointerEvent) => {
      if (event.pointerId === pointer.current) {
        pointer.current = undefined;
        sync();
      }
    };
    const visibility = () => {
      if (document.hidden) release();
    };
    window.addEventListener("pointerup", end);
    document.addEventListener(HOVER_INPUT_CHANGE, hoverChanged);
    window.addEventListener("pointercancel", end);
    window.addEventListener("blur", release);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("pointerup", end);
      document.removeEventListener(HOVER_INPUT_CHANGE, hoverChanged);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("blur", release);
      document.removeEventListener("visibilitychange", visibility);
      release();
    };
  }, []);
  const keyboard = (event: KeyboardEvent<HTMLButtonElement>, held: boolean) => {
    if (![" ", "Enter"].includes(event.key) || disabled) return;
    if (onHoldChange) event.preventDefault();
    key.current = held;
    sync();
  };
  return (
    <button
      {...props}
      type="button"
      disabled={disabled}
      className={`map-circle-button${className ? " " + className : ""}`}
      data-pressed={pressed ? "true" : "false"}
      data-hovered={hovered ? "true" : "false"}
      aria-pressed={onHoldChange ? pressed : undefined}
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
        pointer.current = undefined;
        sync();
        try {
          event.currentTarget.releasePointerCapture(event.pointerId);
        } catch {}
      }}
      onPointerCancel={release}
      onLostPointerCapture={() => {
        pointer.current = undefined;
        sync();
      }}
      onBlur={release}
      onKeyDown={(event) => keyboard(event, true)}
      onKeyUp={(event) => keyboard(event, false)}
    >
      <svg viewBox="0 0 44 44" aria-hidden="true" focusable="false">
        <circle className="map-circle-outline" cx="22" cy="22" r="21.5" />
        <circle className="map-circle-pressed" cx="22" cy="22" r="17.5" />
        {symbol === "route" ? (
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
