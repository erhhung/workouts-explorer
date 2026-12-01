import { useLayoutEffect, type RefObject } from "react";

// Keep the final data divider above reserved space, independent of pooled hidden rows.
export function useTableRowDividers(scrollRef: RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const viewport = scrollRef.current;
    if (!viewport) return;
    let table: HTMLTableElement | null = null;
    const update = () => {
      const next = viewport.querySelector<HTMLTableElement>(
        "table.workout-table:not(.dialog-table-measure)",
      );
      if (next !== table) {
        if (table) {
          observer?.unobserve(table);
          table.removeAttribute("data-table-fills-frame");
        }
        table = next;
        if (table) observer?.observe(table);
      }
      if (!table || !viewport.clientHeight || !table.offsetHeight) return;
      const css = getComputedStyle(viewport);
      const available =
        viewport.clientHeight -
        (parseFloat(css.paddingTop) || 0) -
        (parseFloat(css.paddingBottom) || 0);
      const height = parseFloat(getComputedStyle(table).height) || table.offsetHeight;
      table.toggleAttribute("data-table-fills-frame", !table.tFoot && height >= available - 1.5);
    };
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(update);
    observer?.observe(viewport);
    const changes =
      typeof MutationObserver === "undefined" ? undefined : new MutationObserver(update);
    changes?.observe(viewport, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["hidden"],
    });
    window.addEventListener("resize", update);
    update();
    return () => {
      changes?.disconnect();
      observer?.disconnect();
      window.removeEventListener("resize", update);
      table?.removeAttribute("data-table-fills-frame");
    };
  });
}
