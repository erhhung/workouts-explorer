import { Fragment, type HTMLAttributes, type RefObject, useLayoutEffect, useRef } from "react";
import { isShortcutElementVisible, useKeyboardShortcut } from "../keyboardShortcuts";
import { useTabActive } from "./RetainedTab";
import {
  SectionNavigationSelect,
  sectionNavigationGroups,
  type SectionNavigationItem,
} from "./SectionNavigationSelect";

export function SidebarNavigation({
  shortcutScope,
  collapsed = false,
  items,
  value,
  onNavigate,
  pickerLabel,
  compact = false,
  onCollapsedFocus,
  children,
  ...props
}: HTMLAttributes<HTMLElement> & {
  shortcutScope?: RefObject<HTMLElement | null>;
  collapsed?: boolean;
  items?: readonly SectionNavigationItem[];
  value?: string;
  onNavigate?: (value: string) => void;
  pickerLabel?: string;
  compact?: boolean;
  onCollapsedFocus?: () => void;
}) {
  const root = useRef<HTMLElement>(null);
  const pending = useRef<HTMLElement | undefined>(undefined);
  const pendingValue = useRef<string | undefined>(undefined);
  const picker = useRef<HTMLButtonElement>(null);
  const focused = useRef(false);
  const mode = useRef(compact);
  const active = useTabActive();
  const current = useRef({ compact, collapsed, value, onCollapsedFocus });
  current.current = { compact, collapsed, value, onCollapsedFocus };
  function returnFocus() {
    const state = current.current;
    if (state.compact) picker.current?.focus({ preventScroll: true });
    else if (state.collapsed && state.onCollapsedFocus) state.onCollapsedFocus();
    else {
      const buttons = [
        ...(root.current?.querySelectorAll<HTMLElement>(
          "[data-section-value]:not(:disabled):not([aria-disabled='true'])",
        ) ?? []),
      ];
      (buttons.find((button) => button.dataset.sectionValue === state.value) ?? buttons[0])?.focus({
        preventScroll: true,
      });
    }
  }
  useLayoutEffect(() => {
    if (!active) focused.current = false;
    if (mode.current !== compact && focused.current) returnFocus();
    mode.current = compact;
  }, [compact, active]);
  useLayoutEffect(() => {
    if (!active || pending.current?.getAttribute("aria-current") === "page")
      pending.current = undefined;
    if (!active || pendingValue.current === value) pendingValue.current = undefined;
  });
  function select(next: string) {
    if (!items?.some((item) => item.value === next && !item.disabled)) return;
    pendingValue.current = next;
    onNavigate?.(next);
  }
  useKeyboardShortcut("sidebar", shortcutScope ?? root, (shortcut) => {
    if (!active || shortcut.kind !== "sidebar") return false;
    if (items) {
      const choices = items.filter((item) => !item.disabled);
      if (!choices.length) return false;
      if (choices.length === 1) return true;
      const selected = choices.findIndex((item) => item.value === (pendingValue.current ?? value));
      const next =
        selected < 0
          ? shortcut.delta > 0
            ? 0
            : choices.length - 1
          : (selected + shortcut.delta + choices.length) % choices.length;
      select(choices[next].value);
      return true;
    }
    const elements = Array.from(
      root.current?.querySelectorAll<HTMLElement>(":scope > button, :scope > a[href]") ?? [],
    ).filter(
      (item) =>
        !item.matches(":disabled, [aria-disabled='true']") &&
        (collapsed
          ? !item.matches("[hidden], [inert], [aria-hidden='true']") &&
            getComputedStyle(item).display !== "none"
          : isShortcutElementVisible(item)),
    );
    if (!elements.length) return false;
    if (elements.length === 1) return true;
    // Rapid presses can arrive before routing commits its aria-current update.
    const current =
      pending.current && elements.includes(pending.current)
        ? elements.indexOf(pending.current)
        : elements.findIndex((item) => item.getAttribute("aria-current") === "page");
    const next =
      current < 0
        ? shortcut.delta > 0
          ? 0
          : elements.length - 1
        : (current + shortcut.delta + elements.length) % elements.length;
    pending.current = elements[next];
    elements[next].click();
    return true;
  });
  return (
    <nav
      ref={root}
      {...props}
      className={
        `${props.className ?? ""}${compact ? " section-navigation" : ""}`.trim() || undefined
      }
      onFocusCapture={(event) => {
        focused.current = true;
        props.onFocusCapture?.(event);
      }}
      onBlurCapture={(event) => {
        props.onBlurCapture?.(event);
        queueMicrotask(() => {
          const target = document.activeElement;
          const ownsPopup = [...(root.current?.querySelectorAll("[aria-controls]") ?? [])].some(
            (trigger) =>
              document.getElementById(trigger.getAttribute("aria-controls")!)?.contains(target),
          );
          if (target !== document.body && !root.current?.contains(target) && !ownsPopup)
            focused.current = false;
        });
      }}
      onClickCapture={(event) => {
        props.onClickCapture?.(event);
        const item =
          event.target instanceof Element
            ? event.target.closest<HTMLElement>("button,a[href]")
            : null;
        if (!event.defaultPrevented && item?.parentElement === root.current) pending.current = item;
      }}
    >
      {compact && items ? (
        <SectionNavigationSelect
          title={pickerLabel ?? props["aria-label"] ?? "Sections"}
          items={items}
          value={value}
          onSelect={select}
          triggerRef={picker}
          onReturnFocus={returnFocus}
        />
      ) : (
        <>
          {children}
          {items &&
            sectionNavigationGroups(items).map((group, index) => {
              const buttons = group.items.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  data-section-value={item.value}
                  aria-current={item.value === value ? "page" : undefined}
                  disabled={item.disabled}
                  onClick={() => select(item.value)}
                >
                  {item.label}
                </button>
              ));
              return group.label ? (
                <div key={index} role="group" aria-label={group.label}>
                  <h3 className="section-navigation-group-label">{group.label}</h3>
                  {buttons}
                </div>
              ) : (
                <Fragment key={index}>{buttons}</Fragment>
              );
            })}
        </>
      )}
    </nav>
  );
}
