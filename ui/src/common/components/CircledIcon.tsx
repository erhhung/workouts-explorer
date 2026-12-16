import type { ComponentPropsWithoutRef } from "react";

export function CircledIcon({
  kind,
  className = "",
  ...props
}: Omit<ComponentPropsWithoutRef<"svg">, "children" | "viewBox" | "strokeWidth"> & {
  kind: "info" | "attention" | "dismiss" | "unavailable" | "question";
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
      ) : kind === "question" ? (
        <>
          <path d="M9.1 8.8a3 3 0 0 1 5.8 1c0 2-2.9 2.4-2.9 4.2" />
          <circle cx="12" cy="17" r="0.9" fill="currentColor" stroke="none" />
        </>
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
