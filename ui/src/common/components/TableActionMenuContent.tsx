import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import type { ComponentPropsWithRef } from "react";

const collisionPadding = { left: 1, top: 5, bottom: 5 };

export function TableActionMenuContent({
  className = "",
  ...props
}: ComponentPropsWithRef<typeof DropdownMenu.Content>) {
  return (
    <DropdownMenu.Content
      align="end"
      sideOffset={6}
      collisionPadding={collisionPadding}
      {...props}
      className={`menu-content table-action-menu${className ? ` ${className}` : ""}`}
    />
  );
}
