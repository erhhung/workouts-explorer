import type { ComponentPropsWithoutRef } from "react";

export function CheckboxPickerHeading({
  className = "",
  ...props
}: ComponentPropsWithoutRef<"div">) {
  return (
    <div {...props} className={`checkbox-picker-heading${className ? ` ${className}` : ""}`} />
  );
}

export function CheckboxPickerActions({
  className = "",
  ...props
}: ComponentPropsWithoutRef<"div">) {
  return (
    <div {...props} className={`checkbox-picker-actions${className ? ` ${className}` : ""}`} />
  );
}
