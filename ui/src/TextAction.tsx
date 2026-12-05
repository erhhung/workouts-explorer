import type { ComponentPropsWithRef } from "react";

export function TextAction({ className = "", ...props }: ComponentPropsWithRef<"button">) {
  return (
    <button
      type="button"
      {...props}
      className={`text-action-link${className ? ` ${className}` : ""}`}
    />
  );
}
