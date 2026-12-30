import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { DisclosureChevron } from "./DisclosureChevron";
import { popupHasForeignFocus, usePopupOutsidePointer } from "../usePopupOutsidePointer";

export function ComboButton<Value extends string>({
  label,
  value,
  alternatives,
  onAction,
  type = "button",
  disabled = false,
  primaryDisabled = false,
  menuDisabled = false,
  busy = false,
  menuLabel,
  className = "",
}: {
  label: string;
  value: Value;
  alternatives: readonly { label: string; value: Value; disabled?: boolean }[];
  onAction: (value: Value) => void;
  type?: "button" | "submit";
  disabled?: boolean;
  primaryDisabled?: boolean;
  menuDisabled?: boolean;
  busy?: boolean;
  menuLabel: string;
  className?: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const pointerOwner = usePopupOutsidePointer({
    open,
    content,
    trigger,
    onDismiss: () => setOpen(false),
  });
  const [width, setWidth] = useState(0);
  const [minimumWidth, setMinimumWidth] = useState(0);
  const [menu, setMenu] = useState<HTMLDivElement | null>(null);
  const setContent = useCallback((node: HTMLDivElement | null) => {
    content.current = node;
    setMenu(node);
  }, []);
  useLayoutEffect(() => {
    const button = root.current;
    if (!menu || !button) return;
    const primary = button.querySelector<HTMLButtonElement>(":scope > .primary");
    if (!primary) return;
    const previous = button.previousElementSibling;
    const neighbor = previous instanceof HTMLButtonElement ? previous : undefined;
    const measure = () => {
      if (!menu.isConnected || !button.isConnected) return;
      // The portal cannot inherit typography from the primary action's context.
      const primaryStyle = getComputedStyle(primary);
      menu.style.font = primaryStyle.font;
      menu.style.letterSpacing = primaryStyle.letterSpacing;
      const css = getComputedStyle(menu),
        number = (value: string) => parseFloat(value) || 0;
      const menuScale = menu.offsetWidth
        ? menu.getBoundingClientRect().width / menu.offsetWidth
        : 1;
      let contentWidth = 0;
      for (const item of menu.querySelectorAll<HTMLElement>('[role="menuitem"]')) {
        const range = document.createRange();
        range.selectNodeContents(item);
        const style = getComputedStyle(item);
        contentWidth = Math.max(
          contentWidth,
          (range.getBoundingClientRect?.().width ?? item.scrollWidth) / (menuScale || 1) +
            number(style.paddingLeft) +
            number(style.paddingRight) +
            number(style.marginLeft) +
            number(style.marginRight) +
            number(style.borderLeftWidth) +
            number(style.borderRightWidth),
        );
      }
      const minimum = Math.ceil(
        contentWidth +
          number(css.paddingLeft) +
          number(css.paddingRight) +
          number(css.borderLeftWidth) +
          number(css.borderRightWidth),
      );
      const box = button.getBoundingClientRect(),
        left = neighbor?.getBoundingClientRect();
      const neighborWidth =
        left && left.right <= box.left + 1 && left.bottom > box.top && left.top < box.bottom
          ? box.right - left.left
          : 0;
      if (!neighborWidth) {
        const labelRange = document.createRange();
        labelRange.selectNodeContents(primary);
        const labelWidth = labelRange.getBoundingClientRect?.().width ?? primary.scrollWidth;
        const naturalWidth =
          labelWidth +
          number(primaryStyle.paddingLeft) +
          number(primaryStyle.paddingRight) +
          number(primaryStyle.borderLeftWidth) +
          number(primaryStyle.borderRightWidth) +
          (button.querySelector(".combo-button-caret")?.getBoundingClientRect().width ?? 0);
        setMinimumWidth(Math.ceil(Math.max(naturalWidth, minimum)));
      } else {
        setMinimumWidth(0);
      }
      setWidth(
        box.width >= minimum ? box.width : neighborWidth >= minimum ? neighborWidth : minimum,
      );
    };
    measure();
    const observer =
      typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
    observer?.observe(button);
    observer?.observe(menu);
    if (neighbor) observer?.observe(neighbor);
    window.addEventListener("resize", measure);
    document.fonts?.addEventListener("loadingdone", measure);
    void document.fonts?.ready.then(() => {
      if (menu.isConnected) measure();
    });
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
      document.fonts?.removeEventListener("loadingdone", measure);
    };
  }, [menu, alternatives, label]);
  return (
    <div
      ref={root}
      className={`combo-button${className ? ` ${className}` : ""}`}
      style={{ minWidth: minimumWidth || undefined }}
      aria-busy={busy || undefined}
    >
      <button
        type={type}
        className="primary"
        value={value}
        disabled={disabled || busy || primaryDisabled}
        onClick={() => onAction(value)}
      >
        {label}
      </button>
      {alternatives.length > 0 && (
        <DropdownMenu.Root
          open={open}
          onOpenChange={(open) => {
            setOpen(open);
            if (open) setWidth(0);
          }}
        >
          <DropdownMenu.Trigger
            ref={trigger}
            type="button"
            className="primary combo-button-caret"
            aria-label={menuLabel}
            disabled={disabled || busy || menuDisabled}
          >
            <DisclosureChevron open size="compact" />
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              ref={setContent}
              className="menu-content dialog-menu-content combo-button-menu"
              style={{ width: width || undefined }}
              align="end"
              sideOffset={8}
              onCloseAutoFocus={(event) => {
                if (popupHasForeignFocus(pointerOwner)) event.preventDefault();
              }}
            >
              {alternatives.map((option) => (
                <DropdownMenu.Item
                  key={option.value}
                  disabled={option.disabled}
                  onSelect={() => onAction(option.value)}
                >
                  {option.label}
                </DropdownMenu.Item>
              ))}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      )}
    </div>
  );
}
