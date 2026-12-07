import type { ComponentPropsWithoutRef } from "react";

export function CircledIcon({
  kind,
  className = "",
  ...props
}: Omit<ComponentPropsWithoutRef<"svg">, "children" | "viewBox" | "strokeWidth"> & {
  kind: "info" | "attention" | "dismiss" | "unavailable";
}) {
  return (
    <svg
      {...props}
      className={`circled-icon${className ? ` ${className}` : ""}`}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="10.5" />
      {kind === "unavailable" ? (
        <path d="m4.6 4.6 14.8 14.8" />
      ) : kind === "dismiss" ? (
        <path d="m8.5 8.5 7 7m0-7-7 7" />
      ) : kind === "attention" ? (
        <>
          <path d="M12 6v7" />
          <circle cx="12" cy="17" r="0.9" fill="currentColor" stroke="none" />
        </>
      ) : (
        <>
          <circle cx="12" cy="7" r="0.9" fill="currentColor" stroke="none" />
          <path d="M12 11v6" />
        </>
      )}
    </svg>
  );
}
