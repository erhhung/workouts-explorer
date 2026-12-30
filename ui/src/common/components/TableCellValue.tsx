import { useEffect, useRef, useState } from "react";
import { Tooltip, type TooltipTouchAction } from "./Tooltip";

export function TableCellValue({
  text,
  alternateText,
  className,
  dir,
  touchAction,
}: {
  text: string;
  alternateText?: string | null;
  className?: string;
  dir?: "ltr" | "rtl" | "auto";
  touchAction?: TooltipTouchAction;
}) {
  const other = alternateText?.trim();
  const alternate = other && other !== text.trim() ? other : undefined;
  const ref = useRef<HTMLSpanElement>(null);
  const [truncated, setTruncated] = useState(false);
  useEffect(() => {
    const element = ref.current!;
    let active = true;
    const measure = () => {
      if (active)
        setTruncated(element.clientWidth > 0 && element.scrollWidth > element.clientWidth);
    };
    measure();
    const observer =
      typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
    observer?.observe(element);
    window.addEventListener("resize", measure);
    document.fonts?.addEventListener("loadingdone", measure);
    void document.fonts?.ready.then(measure);
    return () => {
      active = false;
      observer?.disconnect();
      window.removeEventListener("resize", measure);
      document.fonts?.removeEventListener("loadingdone", measure);
    };
  }, [text]);
  return (
    <Tooltip
      content={alternate ? (truncated ? `${text}\n${alternate}` : alternate) : text}
      className="table-cell-help"
      enabled={truncated || Boolean(alternate)}
      focusable={false}
      portal
      singleLine={!alternate}
      multiline={Boolean(alternate)}
      touchAction={touchAction}
    >
      <span ref={ref} className={`table-cell-value${className ? ` ${className}` : ""}`} dir={dir}>
        {text}
      </span>
    </Tooltip>
  );
}
