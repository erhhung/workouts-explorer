import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useNavigationPaneCollapsed } from "../navigationPane";
import { allowsHover, beginsHover } from "../hoverInput";
import { consumePointerActivation } from "../consumePointerActivation";
import { useTabActive } from "./RetainedTab";
import { SidebarNavigation } from "./SidebarNavigation";

function Chevrons({ right = false }: { right?: boolean }) {
  return (
    <svg viewBox="0 0 18 16" aria-hidden="true" className={right ? "points-right" : undefined}>
      <path d="M8 3 3 8l5 5M15 3l-5 5 5 5" fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

export function NavigationPane({
  title,
  label = `${title} sections`,
  controls,
  children,
  autoCollapseCanvasWidth,
  headingSelector,
  keepOpen = false,
  paneLabel,
}: {
  title: string;
  label?: string;
  controls?: ReactNode;
  children: ReactNode;
  autoCollapseCanvasWidth?: number;
  headingSelector?: string;
  keepOpen?: boolean;
  paneLabel?: string;
}) {
  const [savedCollapsed, setCollapsed] = useNavigationPaneCollapsed();
  const automatic = autoCollapseCanvasWidth !== undefined;
  const [autoCollapsed, setAutoCollapsed] = useState(false);
  const collapsed = automatic ? autoCollapsed : savedCollapsed;
  const [preview, setPreview] = useState(false);
  const [wide, setWide] = useState(
    () => window.matchMedia?.("(min-width: 46.5rem)").matches ?? true,
  );
  const open = (!automatic && !wide) || !collapsed || preview;
  const [surfaceOpen, setSurfaceOpen] = useState(open);
  useLayoutEffect(() => {
    let first = 0,
      second = 0;
    if (!open) setSurfaceOpen(false);
    else
      first = requestAnimationFrame(() => {
        second = requestAnimationFrame(() => setSurfaceOpen(true));
      });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [open]);
  const [contentVisible, setContentVisible] = useState(open);
  const root = useRef<HTMLElement>(null),
    content = useRef<HTMLDivElement>(null),
    heading = useRef<HTMLHeadingElement>(null),
    toggle = useRef<HTMLButtonElement>(null),
    rail = useRef<HTMLButtonElement>(null),
    hoverArmed = useRef(true),
    pointerInside = useRef(false),
    touchPreview = useRef(false),
    keyboardFocus = useRef(false),
    focusRail = useRef(false),
    focusToggle = useRef(false);
  const focusContent = useRef(false);
  const dismissActivation = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => dismissActivation.current?.(), []);
  const id = useId();
  const active = useTabActive();
  const closeIfIdle = useRef(() => {});
  closeIfIdle.current = () => {
    if (automatic) {
      if (
        !pointerInside.current &&
        !keepOpen &&
        !content.current?.querySelector('[aria-haspopup][aria-expanded="true"]')
      )
        setPreview(false);
      return;
    }
    if (
      !pointerInside.current &&
      !touchPreview.current &&
      !(keyboardFocus.current && content.current?.contains(document.activeElement)) &&
      !content.current?.querySelector("[aria-haspopup][aria-expanded='true']")
    )
      setPreview(false);
  };
  useLayoutEffect(() => {
    const host = root.current?.parentElement?.parentElement;
    if (!automatic || !host || !content.current) return;
    const measure = () => {
      if (!host.clientWidth) return;
      const width = parseFloat(getComputedStyle(content.current!).width) + 1;
      setAutoCollapsed(host.clientWidth - width <= autoCollapseCanvasWidth! + 0.5);
    };
    measure();
    const observer =
      typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
    observer?.observe(host);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [automatic, autoCollapseCanvasWidth]);
  useLayoutEffect(() => {
    if (automatic && keepOpen) {
      pointerInside.current = true;
      setPreview(true);
    }
  }, [automatic, keepOpen]);
  useLayoutEffect(() => {
    if (!automatic) return;
    pointerInside.current = keepOpen;
    touchPreview.current = false;
    setPreview(keepOpen);
  }, [automatic, autoCollapsed]);
  useEffect(() => {
    const query = window.matchMedia?.("(min-width: 46.5rem)");
    if (!query) return;
    const update = () => setWide(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  useLayoutEffect(() => {
    if (active) return;
    pointerInside.current = false;
    touchPreview.current = false;
    setPreview(false);
  }, [active]);
  useLayoutEffect(() => {
    if (open) {
      setContentVisible(true);
      return;
    }
    if (content.current?.contains(document.activeElement)) {
      root.current?.focus({ preventScroll: true });
      focusRail.current = true;
    }
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setContentVisible(false);
      return;
    }
    const node = root.current;
    const finish = () => setContentVisible(false);
    const measured = () => {
      if (
        node &&
        node.getBoundingClientRect().width <=
          (node.parentElement?.getBoundingClientRect().width ?? 0) + 0.75
      )
        finish();
    };
    const transition = (event: TransitionEvent) => {
      if (event.target === node && event.propertyName === "width") finish();
    };
    const observer =
      typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measured);
    observer?.observe(node!);
    node?.addEventListener("transitionend", transition);
    const timer = window.setTimeout(finish, 300);
    return () => {
      clearTimeout(timer);
      observer?.disconnect();
      node?.removeEventListener("transitionend", transition);
    };
  }, [open]);
  useLayoutEffect(() => {
    if (!open || !contentVisible || !surfaceOpen || (!focusContent.current && !focusToggle.current))
      return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion:reduce)").matches;
    const timer = setTimeout(
      () => {
        if (focusToggle.current) {
          focusToggle.current = false;
          toggle.current?.focus({ preventScroll: true });
        } else if (focusContent.current) {
          focusContent.current = false;
          content.current
            ?.querySelector<HTMLElement>(
              'button:not([disabled]),input:not([disabled]),[tabindex="0"]',
            )
            ?.focus({ preventScroll: true });
        }
      },
      reduced ? 0 : 300,
    );
    return () => clearTimeout(timer);
  }, [open, contentVisible, surfaceOpen]);
  useLayoutEffect(() => {
    if (!contentVisible && focusRail.current) {
      focusRail.current = false;
      if (
        document.activeElement === root.current ||
        document.activeElement === document.body ||
        content.current?.contains(document.activeElement)
      )
        rail.current?.focus({ preventScroll: true });
    }
  }, [contentVisible]);
  useLayoutEffect(() => {
    const node = root.current,
      titleNode = headingSelector
        ? node?.querySelector<HTMLElement>(headingSelector)
        : heading.current;
    if (!node || !titleNode || !active) return;
    const measure = () => {
      const box = titleNode.getBoundingClientRect();
      if (!box.height) return;
      const railHeadingHeight = automatic
        ? heading.current?.getBoundingClientRect().height || box.height
        : box.height;
      node
        .closest<HTMLElement>(".stats-page")
        ?.style.setProperty("--navigation-heading-height", `${box.height}px`);
      if (automatic)
        node.parentElement?.parentElement?.style.setProperty(
          "--navigation-heading-height",
          `${railHeadingHeight}px`,
        );
      node.style.setProperty(
        "--navigation-heading-top",
        `${box.top - node.getBoundingClientRect().top + (box.height - railHeadingHeight) / 2}px`,
      );
    };
    const observer =
      typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
    observer?.observe(content.current!);
    observer?.observe(titleNode);
    const popups = new MutationObserver(() => closeIfIdle.current());
    popups.observe(node, { subtree: true, attributes: true, attributeFilter: ["aria-expanded"] });
    document.fonts?.addEventListener("loadingdone", measure);
    measure();
    return () => {
      observer?.disconnect();
      popups.disconnect();
      document.fonts?.removeEventListener("loadingdone", measure);
    };
  }, [active, wide, automatic, headingSelector]);
  useEffect(() => {
    if (!collapsed || !preview || !active) return;
    const dismiss = (event: PointerEvent) => {
      const node = root.current,
        target = event.target;
      if (!(target instanceof Node) || !node || node.contains(target)) return;
      if (automatic && keepOpen) return;
      // Date-range menus are portaled; they still belong to their pane trigger.
      const ownsPopup = [...node.querySelectorAll("[aria-controls]")].some((trigger) =>
        document.getElementById(trigger.getAttribute("aria-controls")!)?.contains(target),
      );
      if (ownsPopup) return;
      if (
        (event.pointerType === "touch" || event.pointerType === "pen") &&
        event.isPrimary !== false &&
        !(
          target instanceof Element &&
          target.closest('[role="dialog"], [role="alertdialog"], [role="menu"]')
        )
      )
        dismissActivation.current = consumePointerActivation(event);
      touchPreview.current = false;
      setPreview(false);
    };
    const trackPointer = (event: PointerEvent) => {
      if (!allowsHover(event) || !root.current) return;
      const box = root.current.getBoundingClientRect();
      pointerInside.current =
        event.clientX >= box.left &&
        event.clientX < box.right &&
        event.clientY >= box.top &&
        event.clientY < box.bottom;
      const target = event.target;
      if (
        target instanceof Node &&
        [...root.current.querySelectorAll("[aria-controls]")].some((trigger) =>
          document.getElementById(trigger.getAttribute("aria-controls")!)?.contains(target),
        )
      )
        pointerInside.current = true;
      closeIfIdle.current();
    };
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("pointermove", trackPointer, { passive: true });
    return () => {
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("pointermove", trackPointer);
    };
  }, [collapsed, preview, active, automatic, keepOpen]);
  function showPreview(focus: boolean) {
    if (automatic) pointerInside.current = true;
    touchPreview.current = true;
    focusToggle.current = !automatic && focus;
    focusContent.current = automatic && focus;
    setPreview(true);
  }
  return (
    <div className="navigation-pane-slot" data-pinned={!collapsed}>
      <aside
        ref={root}
        className={`stats-sidebar navigation-pane${automatic ? " navigation-pane--automatic" : ""}`}
        aria-label={paneLabel ?? `${title} navigation pane`}
        tabIndex={-1}
        data-open={open}
        data-surface-open={surfaceOpen}
        data-pinned={!collapsed}
        onPointerEnter={(event) => {
          if (!allowsHover(event) || !root.current?.contains(event.target as Node)) return;
          pointerInside.current = true;
          if (collapsed && hoverArmed.current) setPreview(true);
        }}
        onPointerMove={(event) => {
          if (
            !allowsHover(event) ||
            !beginsHover(event) ||
            !root.current?.contains(event.target as Node)
          )
            return;
          pointerInside.current = true;
          if (collapsed && hoverArmed.current) setPreview(true);
        }}
        onPointerLeave={(event) => {
          if (event.pointerType === "touch" || event.pointerType === "pen") return;
          hoverArmed.current = true;
          if (!allowsHover(event)) return;
          pointerInside.current = false;
          closeIfIdle.current();
        }}
        onFocusCapture={(event) => {
          if (keyboardFocus.current && content.current?.contains(event.target) && collapsed)
            setPreview(true);
        }}
        onPointerDownCapture={() => {
          keyboardFocus.current = false;
          if (automatic) pointerInside.current = true;
        }}
        onKeyDownCapture={(event) => {
          if (event.key === "Tab") keyboardFocus.current = true;
        }}
        onBlurCapture={() => {
          if (!automatic) queueMicrotask(() => closeIfIdle.current());
        }}
        onKeyDown={(event) => {
          if (automatic || event.key !== "Escape" || !collapsed || !preview) return;
          if (content.current?.querySelector("[aria-haspopup][aria-expanded='true']")) return;
          event.preventDefault();
          touchPreview.current = false;
          focusRail.current = true;
          setPreview(false);
        }}
      >
        <div
          ref={content}
          id={id}
          className="navigation-pane-content"
          data-visible={contentVisible}
          data-app-scroll
          inert={!open}
          aria-hidden={!open || undefined}
        >
          {automatic ? (
            <>
              <div className="stats-report-nav navigation-pane-size-sample" aria-hidden="true">
                <div className="navigation-pane-heading">
                  <h2 ref={heading}>{title}</h2>
                </div>
              </div>
              {children}
            </>
          ) : (
            <>
              {controls}
              <SidebarNavigation
                className="stats-report-nav"
                aria-label={label}
                shortcutScope={root}
                collapsed={!open}
              >
                <div className="navigation-pane-heading">
                  <h2 ref={heading}>{title}</h2>
                  <button
                    ref={toggle}
                    type="button"
                    className="navigation-pane-toggle"
                    hidden={!wide}
                    aria-label={
                      collapsed ? `Keep ${title} navigation open` : `Collapse ${title} navigation`
                    }
                    aria-controls={id}
                    aria-expanded={open}
                    onClick={() => {
                      hoverArmed.current = false;
                      touchPreview.current = false;
                      setPreview(false);
                      setCollapsed(!collapsed);
                    }}
                  >
                    <Chevrons right={collapsed} />
                  </button>
                </div>
                {children}
              </SidebarNavigation>
            </>
          )}
        </div>
        <button
          ref={rail}
          className="navigation-pane-rail"
          type="button"
          hidden={open || contentVisible}
          aria-label={`Preview ${title} navigation`}
          aria-controls={id}
          aria-expanded={false}
          onClick={() => showPreview(true)}
        >
          <span className="navigation-pane-rail-chevron">
            <Chevrons right />
          </span>
          <span className="navigation-pane-rail-title">{title}</span>
        </button>
      </aside>
    </div>
  );
}
