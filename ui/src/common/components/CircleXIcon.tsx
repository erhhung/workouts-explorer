import type { ComponentPropsWithoutRef } from "react";

export function CircleXIcon({
  color,
  className = "",
  ...props
}: Omit<ComponentPropsWithoutRef<"svg">, "children" | "viewBox" | "color"> & { color: string }) {
  return (
    <svg
      {...props}
      className={`circle-x-icon${className ? ` ${className}` : ""}`}
      viewBox="0 0 16 16"
      width="16"
      height="16"
      focusable="false"
    >
      <circle cx="8" cy="8" r="8" fill={color} />
      <path
        d="M5.53 4.47a.75.75 0 0 0-1.06 1.06L6.94 8l-2.47 2.47a.75.75 0 1 0 1.06 1.06L8 9.06l2.47 2.47a.75.75 0 1 0 1.06-1.06L9.06 8l2.47-2.47a.75.75 0 0 0-1.06-1.06L8 6.94Z"
        fill="#fff"
      />
    </svg>
  );
}
