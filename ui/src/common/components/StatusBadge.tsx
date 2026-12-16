import type { ComponentPropsWithRef } from "react";

export type StatusBadgeTone =
  "neutral" | "success" | "info" | "warning" | "running" | "partial" | "error" | "stale";

export function StatusBadge({
  tone = "neutral",
  size = "regular",
  className = "",
  ...props
}: Omit<ComponentPropsWithRef<"span">, "children"> & {
  children: string;
  tone?: StatusBadgeTone;
  size?: "regular" | "compact";
}) {
  return (
    <span
      {...props}
      className={`status-badge status-badge--${size} status-badge--${tone}${className ? " " + className : ""}`}
    />
  );
}
