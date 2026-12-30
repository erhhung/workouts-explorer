import { useLayoutEffect, useRef, useState } from "react";
import { useTabActive } from "../../common/components/RetainedTab";

export function mapControlHideCount({
  routeCount,
  rowHeight,
  rowGap,
  availableHeight,
  controlHeights,
  controlGap,
}: {
  routeCount: number;
  rowHeight: number;
  rowGap: number;
  availableHeight: number;
  controlHeights: readonly number[];
  controlGap: number;
}) {
  const rows = Math.min(5, routeCount);
  if (!rows || rowHeight <= 0) return 0;
  const required = rows * rowHeight + (rows - 1) * rowGap;
  let hidden = 0;
  while (availableHeight < required && hidden < controlHeights.length) {
    availableHeight += controlHeights[hidden] + controlGap;
    hidden++;
  }
  return hidden;
}

const CONTROL_ORDER = ["fit", "base-map", "date-range"] as const;
const pixels = (value: string) => parseFloat(value) || 0;

export function useMapControlCapacity(routeCount: number, loading: boolean, customOpen: boolean) {
  const controlsRef = useRef<HTMLDivElement>(null);
  const active = useTabActive();
  const [hiddenCount, setHiddenCount] = useState(0);
  const hiddenRef = useRef(hiddenCount);
  const customWasOpen = useRef(customOpen);
  hiddenRef.current = hiddenCount;

  useLayoutEffect(() => {
    const controls = controlsRef.current;
    if (!active || !controls) return;
    const customJustClosed = customWasOpen.current && !customOpen;
    customWasOpen.current = customOpen;
    let live = true;
    let frame = 0;
    const optional = CONTROL_ORDER.map((name) =>
      controls.querySelector<HTMLElement>(`[data-map-height-control="${name}"]`)!,
    );
    const filter = controls.querySelector<HTMLElement>(".map-workout-filter")!;
    const viewport = controls.querySelector<HTMLElement>(".map-filter-options")!;

    const apply = (next: number) => {
      if (next === hiddenRef.current) return;
      const focused = document.activeElement;
      if (optional.slice(0, next).some((control) => focused && control.contains(focused))) {
        const pane = controls.closest<HTMLElement>(".navigation-pane");
        const target =
          pane?.getAttribute("data-open") === "false"
            ? pane.querySelector<HTMLElement>(".navigation-pane-rail:not([hidden])")
            : controls.querySelector<HTMLElement>(".map-route-toolbar button:not(:disabled)");
        target?.focus({ preventScroll: true });
      }
      hiddenRef.current = next;
      setHiddenCount(next);
    };
    const measure = () => {
      if (!live) return;
      if (!routeCount || loading) {
        apply(0);
        return;
      }
      const bounds = controls.getBoundingClientRect();
      const list = viewport.querySelector<HTMLElement>(".map-route-list");
      const rows = [...(list?.querySelectorAll<HTMLElement>("li") ?? [])].slice(0, 5);
      const heights = rows.map((row) => row.getBoundingClientRect().height);
      if (!bounds.width || !bounds.height || !heights.length || heights.some((height) => !height))
        return;
      const controlHeights = optional.map((control) => control.getBoundingClientRect().height);
      if (controlHeights.some((height) => !height)) return;
      const style = getComputedStyle(controls);
      const filterStyle = getComputedStyle(filter);
      const viewportStyle = getComputedStyle(viewport);
      const listStyle = getComputedStyle(list!);
      const controlGap = pixels(style.rowGap);
      const visibleAbove = optional
        .slice(1)
        .reduce(
          (height, control, index) =>
            height +
            (control.dataset.heightHidden === "true" ? 0 : controlHeights[index + 1] + controlGap),
          0,
        );
      // Reconstruct the all-visible budget from the fixed pane and measured list insets.
      // Hidden controls stay measurable off-grid; their removal never changes this baseline.
      const listTop = viewport.getBoundingClientRect().top - bounds.top - visibleAbove;
      const listBottom =
        pixels(filterStyle.paddingBottom) +
        pixels(filterStyle.borderBottomWidth) +
        pixels(viewportStyle.marginBottom) +
        pixels(style.paddingBottom);
      const listInsets =
        pixels(viewportStyle.borderTopWidth) +
        pixels(viewportStyle.borderBottomWidth) +
        pixels(viewportStyle.paddingTop) +
        pixels(viewportStyle.paddingBottom) +
        pixels(listStyle.marginTop) +
        pixels(listStyle.marginBottom);
      const allVisible =
        bounds.height -
        listTop -
        listBottom -
        listInsets -
        controlHeights.reduce((height, control) => height + control + controlGap, 0);
      let next = mapControlHideCount({
        routeCount,
        rowHeight: Math.max(...heights),
        rowGap: pixels(listStyle.rowGap),
        availableHeight: allVisible,
        controlHeights,
        controlGap,
      });
      // Keep an open popup's trigger until its normal dismissal/focus lifecycle completes.
      optional.forEach((control, index) => {
        if (control.querySelector('[aria-haspopup][aria-expanded="true"]'))
          next = Math.min(next, index);
      });
      if (customOpen) next = Math.min(next, 2);
      apply(next);
    };
    const schedule = () => {
      if (live && !frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          measure();
        });
    };
    if (customJustClosed) schedule();
    else measure();
    const observer =
      typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(schedule);
    for (const node of [controls, filter, viewport, ...optional]) observer?.observe(node);
    const list = viewport.querySelector(".map-route-list");
    if (list) observer?.observe(list);
    const changed = new MutationObserver(schedule);
    changed.observe(controls, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-expanded"],
    });
    window.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("resize", schedule);
    document.fonts?.addEventListener("loadingdone", schedule);
    void document.fonts?.ready.then(schedule);
    return () => {
      live = false;
      cancelAnimationFrame(frame);
      observer?.disconnect();
      changed.disconnect();
      window.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
      document.fonts?.removeEventListener("loadingdone", schedule);
    };
  }, [active, routeCount, loading, customOpen]);

  return { controlsRef, hiddenCount };
}
