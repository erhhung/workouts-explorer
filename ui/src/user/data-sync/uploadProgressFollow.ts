import { useLayoutEffect, useRef, type RefObject } from "react";

export const UPLOAD_SCROLL_DURATION = 500;

export function uploadScrollTarget(
  index: number,
  total: number,
  visibleRows: number,
  rowHeight: number,
  maximum: number,
) {
  if (index < visibleRows) return 0;
  if (index === total - 1) return maximum;
  return Math.min(maximum, Math.max(0, (index - visibleRows + 1) * rowHeight));
}

export function createUploadProgressFollow(viewport: HTMLElement, total: number) {
  let index = -1,
    fraction = 0,
    interrupted = false,
    disposed = false;
  let animation: number | undefined,
    destination: number | undefined,
    snappedIndex = -1;
  const motion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  const stop = () => {
    if (animation !== undefined) cancelAnimationFrame(animation);
    animation = undefined;
    destination = undefined;
  };
  const target = () => {
    const frame = viewport.closest<HTMLElement>(".table-viewport");
    if (!frame) return undefined;
    const css = getComputedStyle(frame);
    const count = Number(css.getPropertyValue("--table-viewport-fitted-rows"));
    const height = parseFloat(css.getPropertyValue("--table-viewport-row-height"));
    if (!count || !height || index < 0) return undefined;
    return uploadScrollTarget(
      index,
      total,
      count,
      height,
      Math.max(0, viewport.scrollHeight - viewport.clientHeight),
    );
  };
  const follow = () => {
    if (disposed || interrupted) return;
    const next = target();
    if (next === undefined) return;
    if (motion?.matches || fraction >= 0.25 || snappedIndex === index) {
      stop();
      viewport.scrollTop = next;
      if (fraction >= 0.25) snappedIndex = index;
      return;
    }
    if (destination === next || Math.abs(viewport.scrollTop - next) < 0.5) return;
    stop();
    destination = next;
    const start = viewport.scrollTop,
      began = performance.now();
    const update = (now: number) => {
      if (disposed || interrupted) return;
      const progress = Math.min(1, Math.max(0, (now - began) / UPLOAD_SCROLL_DURATION));
      const eased = progress < 0.5 ? 2 * progress * progress : 1 - (-2 * progress + 2) ** 2 / 2;
      viewport.scrollTop = start + (next - start) * eased;
      if (progress < 1) animation = requestAnimationFrame(update);
      else {
        animation = undefined;
        destination = undefined;
      }
    };
    animation = requestAnimationFrame(update);
  };
  const interrupt = (event: Event) => {
    // Opening status help is not a manual scroll; swipes still interrupt on touchmove.
    if (
      ["pointerdown", "touchstart"].includes(event.type) &&
      event.target instanceof Element &&
      event.target.closest(".upload-file-status-help")
    )
      return;
    if (
      event instanceof KeyboardEvent &&
      !["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(event.key)
    )
      return;
    interrupted = true;
    stop();
  };
  for (const type of ["wheel", "touchstart", "touchmove", "pointerdown", "keydown"])
    viewport.addEventListener(type, interrupt, { passive: true });
  const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(follow);
  observer?.observe(viewport);
  if (viewport.firstElementChild) observer?.observe(viewport.firstElementChild);
  motion?.addEventListener?.("change", follow);
  return {
    update(nextIndex: number, nextFraction: number) {
      if (nextIndex !== index) {
        stop();
        snappedIndex = -1;
      }
      index = nextIndex;
      fraction = nextFraction;
      follow();
    },
    dispose() {
      disposed = true;
      stop();
      observer?.disconnect();
      motion?.removeEventListener?.("change", follow);
      for (const type of ["wheel", "touchstart", "touchmove", "pointerdown", "keydown"])
        viewport.removeEventListener(type, interrupt);
    },
  };
}

export function useUploadProgressFollow(
  scroll: RefObject<HTMLDivElement | null>,
  index: number,
  fraction: number,
  total: number,
) {
  const controller = useRef<ReturnType<typeof createUploadProgressFollow> | null>(null);
  const attached = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    // Portal content can mount after this component's initial layout effect.
    if (attached.current !== scroll.current) {
      controller.current?.dispose();
      attached.current = scroll.current;
      controller.current = scroll.current
        ? createUploadProgressFollow(scroll.current, total)
        : null;
    }
    controller.current?.update(index, fraction);
  });
  useLayoutEffect(
    () => () => {
      controller.current?.dispose();
      controller.current = null;
      attached.current = null;
    },
    [],
  );
}
