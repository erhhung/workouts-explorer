import * as Select from "@radix-ui/react-select";
import { type ReactNode, useCallback, useLayoutEffect, useRef, useState } from "react";
import { HeaderBrandLink } from "./HeaderBrandLink";
import { TriangleIcon } from "./TriangleIcon";
import { popupHasForeignFocus, usePopupOutsidePointer } from "../usePopupOutsidePointer";

type HeaderTab = {
  href: string;
  label: string;
  current: boolean;
  onNavigate: () => void;
};

function pointerInBox(
  pointer: { clientX: number; clientY: number },
  box: {
    left: number;
    right: number;
    top: number;
    bottom: number;
  },
) {
  return (
    Number.isFinite(pointer.clientX) &&
    Number.isFinite(pointer.clientY) &&
    pointer.clientX >= box.left &&
    pointer.clientX < box.right &&
    pointer.clientY >= box.top &&
    pointer.clientY < box.bottom
  );
}

export function ResponsiveHeader({
  home,
  onBrandNavigate,
  brand,
  navigationLabel,
  tabs,
  account,
}: {
  home: string;
  onBrandNavigate: () => void;
  brand: ReactNode;
  navigationLabel: string;
  tabs: HeaderTab[];
  account: ReactNode;
}) {
  const header = useRef<HTMLElement>(null);
  const links = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const selected = useRef<string | null>(null);
  const returnToTabs = useRef(false);
  const menuOpen = useRef(false);
  const dismissedActivation = useRef<(() => void) | null>(null);
  const clearDismissedActivation = useCallback(() => {
    dismissedActivation.current?.();
    dismissedActivation.current = null;
  }, []);
  const [fit, setFit] = useState(0);
  const [open, setOpen] = useState(false);
  const dropdown = fit >= 3;
  const active = tabs.find((tab) => tab.current) ?? tabs[0];
  const updateTriggerHitArea = useCallback(() => {
    const element = header.current;
    const button = trigger.current;
    if (
      !element ||
      !button?.isConnected ||
      button.disabled ||
      button.getAttribute("aria-hidden") === "true" ||
      button.closest("[hidden], [inert]") ||
      Number(element.dataset.headerFit) < 3
    )
      return;
    const box = button.getBoundingClientRect();
    const style = getComputedStyle(button);
    if (
      !(box.width > 0 && box.height > 0) ||
      style.display === "none" ||
      style.visibility === "hidden" ||
      style.visibility === "collapse"
    )
      return;
    // Only the iOS policy supplies nonzero maxima. Absolute hit padding never
    // participates in the intrinsic label width or the header's fit calculation.
    const inline = Math.max(
      0,
      parseFloat(style.getPropertyValue("--header-trigger-hit-inline")) || 0,
    );
    const block = Math.max(
      0,
      parseFloat(style.getPropertyValue("--header-trigger-hit-block")) || 0,
    );
    const frame = element.getBoundingClientRect();
    let left = frame.left;
    let right = frame.right;
    const neighbors = [
      ...element.querySelectorAll<HTMLElement>(":scope > .wordmark, :scope > .header-account"),
    ];
    for (const neighbor of neighbors) {
      const bounds = neighbor.getBoundingClientRect();
      if (!(bounds.width > 0 && bounds.height > 0)) continue;
      if (bounds.left + bounds.width / 2 < box.left + box.width / 2)
        left = Math.max(left, bounds.right);
      else right = Math.min(right, bounds.left);
    }
    const insets = {
      left: Math.max(0, Math.min(inline, box.left - left)),
      right: Math.max(0, Math.min(inline, right - box.right)),
      top: Math.max(0, Math.min(block, box.top - frame.top)),
      bottom: Math.max(0, Math.min(block, frame.bottom - box.bottom)),
    };
    for (const [side, value] of Object.entries(insets))
      button.style.setProperty(`--header-trigger-hit-${side}`, `${value}px`);
    return {
      button,
      box,
      neighbors,
      hit: {
        left: box.left - insets.left,
        right: box.right + insets.right,
        top: box.top - insets.top,
        bottom: box.bottom + insets.bottom,
      },
    };
  }, []);
  const isTabTriggerPointer = (pointer: PointerEvent) => {
    const area = updateTriggerHitArea();
    if (!area) return false;
    const { button, box, hit, neighbors } = area;
    const contact = pointer.pointerType === "touch" || pointer.pointerType === "pen";
    const neighborTarget =
      pointer.target instanceof Node &&
      neighbors.some((neighbor) => neighbor.contains(pointer.target as Node));
    const contained = pointer.target instanceof Node && button.contains(pointer.target);
    return (
      !neighborTarget &&
      (pointerInBox(pointer, contact ? hit : box) ||
        (contained && (!Number.isFinite(pointer.clientX) || !Number.isFinite(pointer.clientY))))
    );
  };
  const pointerOwner = usePopupOutsidePointer({
    open: dropdown && open,
    content: popup,
    trigger,
    triggerBehavior: "keep-open",
    isTriggerPointer: isTabTriggerPointer,
    onDismiss: () => {
      clearDismissedActivation();
      menuOpen.current = false;
      setOpen(false);
    },
  });
  useLayoutEffect(() => {
    updateTriggerHitArea();
  }, [open, fit, updateTriggerHitArea]);
  useLayoutEffect(() => clearDismissedActivation, [clearDismissedActivation]);
  const prepareCurrentSelection = (href: string) => {
    selected.current = href;
    // Select suppresses onValueChange for the current value. Still activate that
    // tab's navigation hook, but only if the primitive accepts and closes it.
    queueMicrotask(() => {
      if (menuOpen.current && selected.current === href) selected.current = null;
    });
  };

  useLayoutEffect(() => {
    const element = header.current!;
    let alive = true;
    const measure = () => {
      if (!alive) return;
      const style = getComputedStyle(element);
      const available =
        element.getBoundingClientRect().width -
        (parseFloat(style.paddingLeft) || 0) -
        (parseFloat(style.paddingRight) || 0) -
        (parseFloat(style.borderLeftWidth) || 0) -
        (parseFloat(style.borderRightWidth) || 0);
      if (available <= 0) return;
      const gap = parseFloat(style.columnGap) || 0;
      const previous = Number(element.dataset.headerFit ?? 0);
      const focused = document.activeElement;
      let next = 0;
      // Try the real compositions, in priority order, with the actual loaded font.
      // Equal side budgets keep navigation at the page midpoint, even for long names.
      for (; next < 5; next++) {
        element.dataset.headerFit = String(next);
        const left = element.querySelector<HTMLElement>(".wordmark")!;
        const right = element.querySelector<HTMLElement>(".header-account")!;
        const center = next < 3 ? links.current! : trigger.current!;
        const side = Math.max(
          left.getBoundingClientRect().width,
          right.getBoundingClientRect().width,
        );
        if (center.getBoundingClientRect().width + 2 * (side + gap) <= available) break;
      }
      element.dataset.headerFit = String(next);
      updateTriggerHitArea();
      setFit((current) => (current === next ? current : next));
      if (
        focused &&
        ((next >= 3 && focused === trigger.current) ||
          (previous < 3 && next >= 3 && links.current?.contains(focused)) ||
          (next >= 4 && element.querySelector(".wordmark")?.contains(focused)) ||
          (next === 5 && element.querySelector(".header-account")?.contains(focused)))
      )
        trigger.current?.focus({ preventScroll: true });
      if (previous >= 3 && next < 3) {
        menuOpen.current = false;
        setOpen(false);
        if (focused && popup.current?.contains(focused)) returnToTabs.current = true;
        else if (focused === trigger.current)
          links.current
            ?.querySelector<HTMLElement>('[aria-current="page"]')
            ?.focus({ preventScroll: true });
      }
    };
    measure();
    const observer =
      typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
    observer?.observe(element);
    for (const child of element.querySelectorAll<HTMLElement>(
      ".wordmark, .header-account, .header-tabs, .header-tab-trigger",
    ))
      observer?.observe(child);
    window.addEventListener("resize", measure);
    document.fonts?.addEventListener("loadingdone", measure);
    void document.fonts?.ready.then(measure);
    return () => {
      alive = false;
      observer?.disconnect();
      window.removeEventListener("resize", measure);
      document.fonts?.removeEventListener("loadingdone", measure);
    };
  }, [tabs, brand, account, updateTriggerHitArea]);

  return (
    <header className="app-header" ref={header} data-header-fit={fit}>
      <HeaderBrandLink home={home} onNavigate={onBrandNavigate}>
        {brand}
      </HeaderBrandLink>
      <nav className="header-navigation" aria-label={navigationLabel}>
        <div className="header-tabs" ref={links} aria-hidden={dropdown || undefined}>
          {tabs.map((tab) => (
            <a
              key={tab.href}
              href={tab.href}
              aria-current={tab.current ? "page" : undefined}
              tabIndex={dropdown ? -1 : undefined}
              onClick={(event) => {
                event.preventDefault();
                tab.onNavigate();
              }}
            >
              {tab.label}
            </a>
          ))}
        </div>
        <Select.Root
          value={active.href}
          open={dropdown && open}
          onOpenChange={(next) => {
            if (next) clearDismissedActivation();
            menuOpen.current = next;
            setOpen(next);
          }}
          onValueChange={(href) => {
            clearDismissedActivation();
            selected.current = href;
          }}
        >
          <Select.Trigger
            ref={trigger}
            className="header-tab-trigger"
            aria-label={`${navigationLabel} navigation: ${active.label}`}
            aria-hidden={!dropdown || undefined}
            tabIndex={dropdown ? 0 : -1}
            onPointerDown={clearDismissedActivation}
            onKeyDown={clearDismissedActivation}
            onClick={(event) => {
              // Consume only a retargeted activation from the outside gesture
              // that just dismissed this popup. Fresh pointer/keyboard input resets it.
              if (dismissedActivation.current && event.detail > 0) event.preventDefault();
              clearDismissedActivation();
            }}
          >
            <span className="header-tab-content">
              <span className="header-tab-width-samples" aria-hidden="true">
                {tabs.map((tab) => (
                  <span className="header-tab-face" key={tab.href}>
                    <span>{tab.label}</span>
                    <span className="preference-select-icon">v</span>
                  </span>
                ))}
              </span>
              <span className="header-tab-face header-tab-current">
                <Select.Value />
                <Select.Icon className="preference-select-icon" aria-hidden="true">
                  v
                </Select.Icon>
              </span>
            </span>
          </Select.Trigger>
          <Select.Portal>
            <Select.Content
              ref={popup}
              className="preference-select-content header-tab-options"
              position="popper"
              align="center"
              sideOffset={8}
              collisionPadding={12}
              aria-label={`${navigationLabel} navigation`}
              onPointerDownOutside={(event) => {
                clearDismissedActivation();
                const pointer = event.detail.originalEvent;
                const contact = pointer.pointerType === "touch" || pointer.pointerType === "pen";
                if (isTabTriggerPointer(pointer)) {
                  event.preventDefault();
                  return;
                }
                if (contact) {
                  // No document event is canceled. The next physical gesture anywhere
                  // retires this token before it can affect a legitimate trigger click.
                  const document = trigger.current?.ownerDocument;
                  if (!document) return;
                  document.addEventListener("pointerdown", clearDismissedActivation, {
                    capture: true,
                    once: true,
                  });
                  dismissedActivation.current = () =>
                    document.removeEventListener("pointerdown", clearDismissedActivation, true);
                }
              }}
              onCloseAutoFocus={(event) => {
                const href = selected.current;
                selected.current = null;
                if (!href && popupHasForeignFocus(pointerOwner)) {
                  event.preventDefault();
                  returnToTabs.current = false;
                  return;
                }
                if (href) {
                  event.preventDefault();
                  // Activate after the popup releases its focus trap, so the role's
                  // existing navigation hook can hand focus to its retained content.
                  const link = [
                    ...(links.current?.querySelectorAll<HTMLAnchorElement>("a") ?? []),
                  ].find((item) => item.getAttribute("href") === href);
                  const target =
                    Number(header.current?.dataset.headerFit) >= 3 ? trigger.current : link;
                  target?.focus({ preventScroll: true });
                  link?.click();
                } else if (Number(header.current?.dataset.headerFit) < 3) {
                  event.preventDefault();
                  if (returnToTabs.current)
                    links.current
                      ?.querySelector<HTMLElement>('[aria-current="page"]')
                      ?.focus({ preventScroll: true });
                }
                returnToTabs.current = false;
              }}
            >
              <Select.ScrollUpButton
                className="preference-select-scroll"
                aria-label="Scroll tabs up"
              >
                <TriangleIcon direction="up" />
              </Select.ScrollUpButton>
              <Select.Viewport className="preference-select-options">
                {tabs.map((tab) => (
                  <Select.Item
                    key={tab.href}
                    value={tab.href}
                    className="preference-select-option"
                    aria-current={tab.current ? "page" : undefined}
                    onPointerUp={() => {
                      if (tab.current) prepareCurrentSelection(tab.href);
                    }}
                    onClick={() => {
                      if (tab.current) prepareCurrentSelection(tab.href);
                    }}
                    onKeyDown={(event) => {
                      if (tab.current && (event.key === "Enter" || event.key === " "))
                        prepareCurrentSelection(tab.href);
                    }}
                  >
                    <Select.ItemText>{tab.label}</Select.ItemText>
                    <span className="header-tab-check-slot" aria-hidden="true">
                      <Select.ItemIndicator>&#10003;</Select.ItemIndicator>
                    </span>
                  </Select.Item>
                ))}
              </Select.Viewport>
              <Select.ScrollDownButton
                className="preference-select-scroll"
                aria-label="Scroll tabs down"
              >
                <TriangleIcon direction="down" />
              </Select.ScrollDownButton>
            </Select.Content>
          </Select.Portal>
        </Select.Root>
      </nav>
      <div className="header-account">{account}</div>
    </header>
  );
}
