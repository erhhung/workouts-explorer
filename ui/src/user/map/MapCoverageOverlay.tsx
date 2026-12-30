import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";
import { consumePointerActivation } from "../../common/consumePointerActivation";
import { useTabActive } from "../../common/components/RetainedTab";

/** Shares the automatic navigation pane's actual width decision, including embedded workspaces. */
export function MapCoverageOverlay({
  title,
  label,
  className,
  cardRef,
  children,
}: {
  title: string;
  label: string;
  className: string;
  cardRef?: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const root = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const dismissActivation = useRef<(() => void) | undefined>(undefined);
  const focusContent = useRef(false);
  const restoreFocus = useRef(false);
  const active = useTabActive();
  const id = useId();
  const [compact, setCompact] = useState(false);
  const [preview, setPreview] = useState(false);
  const open = !compact || (active && preview);
  const [surfaceOpen, setSurfaceOpen] = useState(open);
  const [visible, setVisible] = useState(open);

  useLayoutEffect(() => {
    const node = root.current;
    const pane = node?.closest(".map-page")?.querySelector(":scope > .navigation-pane-slot");
    if (!pane) return;
    const measure = () => setCompact(pane.getAttribute("data-pinned") === "false");
    measure();
    const observer = new MutationObserver(measure);
    observer.observe(pane, { attributes: true, attributeFilter: ["data-pinned"] });
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    setPreview(false);
    focusContent.current = false;
    if (!active) restoreFocus.current = false;
  }, [compact, active]);

  useLayoutEffect(() => {
    const node = root.current;
    const body = content.current;
    const stage = node?.closest<HTMLElement>(".map-stage");
    if (!node || !body || !stage) return;
    const measure = () => {
      const style = getComputedStyle(node);
      const inset = parseFloat(style.left) || 0;
      if (stage.clientWidth)
        node.style.setProperty(
          "--map-coverage-available-width",
          `${Math.max(0, stage.clientWidth - 2 * inset)}px`,
        );
      const gap = style.getPropertyValue("--map-coverage-height-gap").trim();
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const offset = (parseFloat(gap) || 0) * (gap.endsWith("rem") ? rem : 1);
      if (stage.clientHeight)
        node.style.setProperty(
          "--map-coverage-available-height",
          `${Math.max(0, stage.clientHeight - offset)}px`,
        );
      node.style.setProperty("--map-coverage-expanded-height", `${body.scrollHeight + 2}px`);
    };
    measure();
    const observer =
      typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
    observer?.observe(stage);
    observer?.observe(body);
    window.addEventListener("resize", measure);
    document.fonts?.addEventListener("loadingdone", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
      document.fonts?.removeEventListener("loadingdone", measure);
    };
  }, [active]);

  useLayoutEffect(() => {
    if (!open) {
      setSurfaceOpen(false);
      if (
        active &&
        (content.current?.contains(document.activeElement) ||
          document.activeElement === root.current)
      ) {
        restoreFocus.current = true;
        root.current?.focus({ preventScroll: true });
      }
      const finish = () => setVisible(false);
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
        finish();
        return;
      }
      const node = root.current;
      const measured = () => {
        const zoom = node
          ?.closest(".map-page")
          ?.querySelector('[aria-label="Zoom in"]')
          ?.getBoundingClientRect();
        const size =
          zoom?.width ||
          (node ? parseFloat(getComputedStyle(node).getPropertyValue("--map-control-size")) : 0);
        const bounds = node?.getBoundingClientRect();
        if (size > 0 && bounds && bounds.width <= size + 0.75 && bounds.height <= size + 0.75)
          finish();
      };
      const observer =
        typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measured);
      if (node) observer?.observe(node);
      const transition = (event: TransitionEvent) => {
        if (event.target === node && ["width", "height"].includes(event.propertyName)) measured();
      };
      node?.addEventListener("transitionend", transition);
      const timer = setTimeout(finish, 300);
      return () => {
        clearTimeout(timer);
        observer?.disconnect();
        node?.removeEventListener("transitionend", transition);
      };
    }
    restoreFocus.current = false;
    setVisible(true);
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setSurfaceOpen(true));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [open, active]);

  useLayoutEffect(() => {
    if (!active || !compact || visible || !restoreFocus.current) return;
    restoreFocus.current = false;
    if (document.activeElement === root.current || document.activeElement === document.body)
      trigger.current?.focus({ preventScroll: true });
  }, [active, compact, visible]);

  useEffect(() => {
    if (!open || !surfaceOpen || !focusContent.current || !active) return;
    const timer = setTimeout(
      () => {
        focusContent.current = false;
        (
          content.current?.querySelector<HTMLElement>(
            'button:not(:disabled),input:not(:disabled),[tabindex="0"]',
          ) ?? root.current
        )?.focus({ preventScroll: true });
      },
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? 0 : 300,
    );
    return () => clearTimeout(timer);
  }, [open, surfaceOpen, active]);

  useEffect(() => () => dismissActivation.current?.(), []);
  useEffect(() => {
    if (!active) dismissActivation.current?.();
    if (!compact || !open || !active) return;
    const owns = (target: Node) =>
      Boolean(
        root.current?.contains(target) ||
        [...(root.current?.querySelectorAll("[aria-controls]") ?? [])].some((node) =>
          document.getElementById(node.getAttribute("aria-controls")!)?.contains(target),
        ),
      );
    const dismiss = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || owns(event.target)) return;
      if (
        (event.pointerType === "touch" || event.pointerType === "pen") &&
        event.isPrimary !== false &&
        !(
          event.target instanceof Element &&
          event.target.closest('[role="dialog"],[role="alertdialog"],[role="menu"]')
        )
      )
        dismissActivation.current = consumePointerActivation(event);
      setPreview(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        (event.target instanceof Element &&
          event.target.closest('[role="dialog"],[role="alertdialog"],[role="menu"]'))
      )
        return;
      event.preventDefault();
      setPreview(false);
    };
    const blur = () => setPreview(false);
    const hidden = () => {
      if (document.visibilityState === "hidden") setPreview(false);
    };
    document.addEventListener("pointerdown", dismiss, true);
    window.addEventListener("keydown", escape);
    window.addEventListener("blur", blur);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      document.removeEventListener("pointerdown", dismiss, true);
      window.removeEventListener("keydown", escape);
      window.removeEventListener("blur", blur);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [compact, open, active]);

  return (
    <section
      ref={(node) => {
        root.current = node;
        if (cardRef) cardRef.current = node;
      }}
      className={`${className} map-coverage-overlay`}
      aria-label={label}
      tabIndex={-1}
      data-compact={compact}
      data-open={open}
      data-surface-open={surfaceOpen}
      onClickCapture={(event) => {
        if (!active || !compact || !(event.target instanceof Element)) return;
        const fit = event.target.closest<HTMLButtonElement>("button[data-map-coverage-fit]");
        if (!fit || fit.disabled || fit.closest(".map-coverage-overlay") !== event.currentTarget)
          return;
        // Start closing before Fit runs, including a no-op or already-fitted camera.
        focusContent.current = false;
        flushSync(() => {
          setPreview(false);
          setSurfaceOpen(false);
        });
      }}
    >
      <div
        ref={content}
        id={id}
        className="map-coverage-overlay-content"
        data-visible={visible}
        inert={!open}
        aria-hidden={!open || undefined}
      >
        {children}
      </div>
      <button
        ref={trigger}
        type="button"
        className="map-coverage-overlay-trigger"
        hidden={!compact || open || visible}
        aria-label={`Show ${title}`}
        aria-controls={id}
        aria-expanded={open}
        onClick={(event) => {
          focusContent.current = event.detail === 0;
          setPreview(true);
        }}
      >
        <svg viewBox="0 0 18 16" aria-hidden="true">
          <path d="m3 3 6 4 6-4M3 9l6 4 6-4" fill="none" stroke="currentColor" strokeWidth="2" />
        </svg>
      </button>
    </section>
  );
}
