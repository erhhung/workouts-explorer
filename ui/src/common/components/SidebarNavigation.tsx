import { type HTMLAttributes, type RefObject, useLayoutEffect, useRef } from "react";
import { isShortcutElementVisible, useKeyboardShortcut } from "../keyboardShortcuts";
import { useTabActive } from "./RetainedTab";

export function SidebarNavigation({
  shortcutScope,
  collapsed = false,
  ...props
}: HTMLAttributes<HTMLElement> & {
  shortcutScope?: RefObject<HTMLElement | null>;
  collapsed?: boolean;
}) {
  const root = useRef<HTMLElement>(null);
  const pending = useRef<HTMLElement | undefined>(undefined);
  const active = useTabActive();
  useLayoutEffect(() => {
    if (!active || pending.current?.getAttribute("aria-current") === "page")
      pending.current = undefined;
  });
  useKeyboardShortcut("sidebar", shortcutScope ?? root, (shortcut) => {
    if (!active || shortcut.kind !== "sidebar") return false;
    const items = Array.from(
      root.current?.querySelectorAll<HTMLElement>(":scope > button, :scope > a[href]") ?? [],
    ).filter(
      (item) =>
        !item.matches(":disabled, [aria-disabled='true']") &&
        (collapsed
          ? !item.matches("[hidden], [inert], [aria-hidden='true']") &&
            getComputedStyle(item).display !== "none"
          : isShortcutElementVisible(item)),
    );
    if (!items.length) return false;
    if (items.length === 1) return true;
    // Rapid presses can arrive before routing commits its aria-current update.
    const current =
      pending.current && items.includes(pending.current)
        ? items.indexOf(pending.current)
        : items.findIndex((item) => item.getAttribute("aria-current") === "page");
    const next =
      current < 0
        ? shortcut.delta > 0
          ? 0
          : items.length - 1
        : (current + shortcut.delta + items.length) % items.length;
    pending.current = items[next];
    items[next].click();
    return true;
  });
  return (
    <nav
      ref={root}
      {...props}
      onClickCapture={(event) => {
        props.onClickCapture?.(event);
        const item =
          event.target instanceof Element
            ? event.target.closest<HTMLElement>("button,a[href]")
            : null;
        if (!event.defaultPrevented && item?.parentElement === root.current) pending.current = item;
      }}
    />
  );
}
