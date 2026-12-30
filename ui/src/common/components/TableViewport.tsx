import { type CSSProperties, type ReactNode, type RefObject, useLayoutEffect, useRef } from "react";
import { DIALOG_PIXEL_ALIGNMENT_EVENT } from "../dialogPixelAlignment";
import { fitTableRowSlots } from "../tableLayout";
import { pageTableContext, pageTableMaximumHeight } from "../pageTableLayout";
import { createPageTableViewport } from "../pageTableViewport";
import { useTableRowDividers } from "../useTableRowDividers";
import { DataTable } from "./DataTable";

export function TableMessageContent({
  children,
  action,
}: {
  children: ReactNode;
  action?: ReactNode;
}) {
  return action ? (
    <span className="table-message-content">
      <span>{children}</span>
      <span className="table-message-action">{action}</span>
    </span>
  ) : (
    <span>{children}</span>
  );
}

export function TableViewport({
  className,
  rowSlots,
  scrollRef,
  rowSample,
  rowClassName,
  message,
  messageAction,
  busy,
  stickyHeader = false,
  fitDialogRows = false,
  fitPageRows = false,
  pageFitFallback,
  previewPixels = 0,
  flush = false,
  scrollLabel,
  style,
  children,
}: {
  className: string;
  rowSlots: number;
  scrollRef: RefObject<HTMLDivElement | null>;
  rowSample: ReactNode;
  rowClassName?: string;
  message?: string;
  /** Optional recovery controls; the rest of the message overlay stays pointer-transparent. */
  messageAction?: ReactNode;
  busy: boolean;
  stickyHeader?: boolean;
  fitDialogRows?: boolean;
  fitPageRows?: boolean;
  /** Let the page scroll at the fallback capacity when the minimum complete rows cannot fit. */
  pageFitFallback?: { minimumRows: number; rowSlots: number };
  previewPixels?: number;
  flush?: boolean;
  scrollLabel?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const sample = useRef<HTMLTableRowElement>(null);
  const minimumPageRows = pageFitFallback?.minimumRows,
    fallbackRowSlots = pageFitFallback?.rowSlots;
  useLayoutEffect(() => {
    const root = frame.current,
      scroll = scrollRef.current,
      row = sample.current;
    const header = scroll?.querySelector("thead");
    if (!root || !scroll || !row || !header) return;
    const dialog = root.closest<HTMLElement>('[role="dialog"]');
    let active = true;
    let waitingForAnimation = false;
    let scheduled: number | undefined;
    const update = () => {
      if (!active) return;
      // Use real rows for exact fits; sample baselines can differ slightly between engines.
      // Computed heights also avoid scaling reserved dimensions during dialog entry.
      const actualRows =
          fitDialogRows || fitPageRows
            ? scroll.querySelectorAll<HTMLElement>(
                "tbody tr:not([hidden]):not(.table-state-row):not(.table-page-spacer):not(.table-loading-row)",
              )
            : null,
        measuredRow = actualRows?.[0] ?? row,
        headerHeight = parseFloat(getComputedStyle(header).height) || header.offsetHeight,
        sampleHeight = parseFloat(getComputedStyle(row).height) || row.offsetHeight,
        pageHeights =
          fitPageRows && actualRows
            ? [...actualRows]
                .map(
                  (element) => parseFloat(getComputedStyle(element).height) || element.offsetHeight,
                )
                .filter((height) => height > 0)
            : [],
        rowHeight = pageHeights.length
          ? Math.min(sampleHeight || Infinity, ...pageHeights)
          : measuredRow === row
            ? sampleHeight
            : parseFloat(getComputedStyle(measuredRow).height) || measuredRow.offsetHeight;
      if (!headerHeight || !rowHeight) return;
      const css = getComputedStyle(scroll),
        px = (name: string) => parseFloat(css.getPropertyValue(name)) || 0,
        frameCSS = getComputedStyle(root),
        frameTop = parseFloat(frameCSS.paddingTop) || 0,
        frameBottom = parseFloat(frameCSS.paddingBottom) || 0;
      const top = frameTop + px("border-top-width") + px("padding-top"),
        bottom = frameBottom + px("border-bottom-width") + px("padding-bottom");
      let fittedRows = fitPageRows ? Math.min(25, rowSlots) : rowSlots,
        scrollbarHeight = 0,
        previewHeight = 0;
      if (fitPageRows || fitDialogRows)
        scrollbarHeight = Math.max(
          0,
          scroll.offsetHeight -
            scroll.clientHeight -
            px("border-top-width") -
            px("border-bottom-width"),
        );
      if (fitDialogRows && dialog) {
        const dialogCSS = getComputedStyle(dialog),
          number = (value: string) => parseFloat(value) || 0,
          maximum = parseFloat(dialogCSS.maxHeight);
        let chrome =
            number(dialogCSS.paddingTop) +
            number(dialogCSS.paddingBottom) +
            number(dialogCSS.borderTopWidth) +
            number(dialogCSS.borderBottomWidth) +
            number(frameCSS.marginTop) +
            number(frameCSS.marginBottom),
          inFlow = 1;
        // Sum unscaled sibling boxes: a capped dialog's own height can hide overflowing chrome.
        for (const child of dialog.children) {
          if (child === root || !(child instanceof HTMLElement)) continue;
          const style = getComputedStyle(child);
          if (
            style.display === "none" ||
            style.position === "absolute" ||
            style.position === "fixed"
          )
            continue;
          const resolved = parseFloat(style.height);
          let height = Number.isFinite(resolved) ? resolved : child.offsetHeight;
          if (Number.isFinite(resolved) && style.boxSizing !== "border-box")
            height +=
              number(style.paddingTop) +
              number(style.paddingBottom) +
              number(style.borderTopWidth) +
              number(style.borderBottomWidth);
          chrome += height + number(style.marginTop) + number(style.marginBottom);
          inFlow++;
        }
        chrome += (inFlow - 1) * number(dialogCSS.rowGap);
        const available = Number.isFinite(maximum) ? maximum - chrome : Infinity,
          nonRowHeight = headerHeight + top + bottom + scrollbarHeight;
        fittedRows = fitTableRowSlots(rowSlots, available, nonRowHeight, rowHeight);
        if (previewPixels > 0 && actualRows && actualRows.length > fittedRows) {
          previewHeight = Math.min(previewPixels, rowHeight);
          fittedRows = fitTableRowSlots(
            rowSlots,
            available,
            nonRowHeight + previewHeight,
            rowHeight,
          );
        }
      }
      const pageMaximum = fitPageRows
        ? (pageViewport?.maximum() ?? pageTableMaximumHeight(root))
        : undefined;
      const rowsHeight = (slots: number) =>
        pageHeights.slice(0, slots).reduce((height, next) => height + next, 0) +
        Math.max(0, slots - pageHeights.length) * rowHeight;
      const nonRowHeight = headerHeight + top + bottom + scrollbarHeight,
        pageFitDisabled =
          pageMaximum !== undefined &&
          minimumPageRows !== undefined &&
          pageMaximum + 0.000001 < nonRowHeight + rowsHeight(minimumPageRows);
      if (pageFitDisabled) fittedRows = fallbackRowSlots ?? rowSlots;
      const maximum = pageFitDisabled ? undefined : pageMaximum,
        naturalHeight =
          nonRowHeight +
          (minimumPageRows !== undefined ? rowsHeight(fittedRows) : fittedRows * rowHeight) +
          previewHeight;
      root.toggleAttribute("data-page-fit-fallback", pageFitDisabled);
      if (pageMaximum !== undefined) {
        const scope = pageTableContext(root)?.scope;
        // Keep retained busy wrappers bounded to the current mode without feeding their height
        // back into the available-space measurement.
        const next = `${pageFitDisabled ? naturalHeight : pageMaximum}px`;
        if (scope?.style.getPropertyValue("--page-table-max-height") !== next)
          scope?.style.setProperty("--page-table-max-height", next);
      }
      const values: Record<string, number> = {
        "--table-viewport-height":
          maximum === undefined ? naturalHeight : Math.min(naturalHeight, maximum),
        "--table-viewport-header": headerHeight + top,
        "--table-viewport-left": px("border-left-width"),
        "--table-viewport-right": scroll.offsetWidth - scroll.clientWidth - px("border-left-width"),
        "--table-viewport-bottom":
          frameBottom + scroll.offsetHeight - scroll.clientHeight - px("border-top-width"),
      };
      if (fitDialogRows || fitPageRows) {
        values["--table-viewport-fitted-rows"] = fittedRows;
        values["--table-viewport-row-height"] = rowHeight;
        values["--table-viewport-preview-height"] = previewHeight;
      }
      for (const [name, value] of Object.entries(values)) {
        const next = name === "--table-viewport-fitted-rows" ? String(value) : `${value}px`;
        if (root.style.getPropertyValue(name) !== next) root.style.setProperty(name, next);
      }
      if (stickyHeader) {
        const animations = dialog
          ?.getAnimations?.()
          .filter((animation) => animation.playState === "running");
        if (animations?.length) {
          if (!waitingForAnimation) {
            waitingForAnimation = true;
            void Promise.all(
              animations.map((animation) => animation.finished.catch(() => {})),
            ).then(() => {
              waitingForAnimation = false;
              schedule();
            });
          }
          return;
        }
        // The shared dialog aligns its own layer; only correct the table's residual offset.
        const scale = window.devicePixelRatio || 1;
        const previous =
            parseFloat(root.style.getPropertyValue("--table-viewport-pixel-offset-y")) || 0,
          unsnapped = root.getBoundingClientRect().top - previous,
          offset = Math.round(unsnapped * scale) / scale - unsnapped;
        const next = `${offset}px`;
        if (root.style.getPropertyValue("--table-viewport-pixel-offset-y") !== next)
          root.style.setProperty("--table-viewport-pixel-offset-y", next);
      }
    };
    const schedule = () => {
      if (!active || scheduled !== undefined) return;
      scheduled = requestAnimationFrame(() => {
        scheduled = undefined;
        update();
      });
    };
    const pageViewport = fitPageRows ? createPageTableViewport(root, schedule) : undefined;
    update();
    const observer =
      typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(schedule);
    observer?.observe(header);
    observer?.observe(row);
    observer?.observe(scroll);
    if ((fitDialogRows || fitPageRows) && scroll.querySelector("table"))
      observer?.observe(scroll.querySelector("table")!);
    const chromeNodes = new Set<Element>();
    const observeChrome = () => {
      if (!active || !observer) return;
      const next = new Set<Element>();
      if (fitDialogRows && dialog)
        for (const child of dialog.children) if (child !== root) next.add(child);
      if (fitPageRows) {
        const owner = pageTableContext(root)?.owner;
        for (
          let parent = owner ? root.parentElement : null;
          parent;
          parent = parent.parentElement
        ) {
          next.add(parent);
          for (const child of parent.children) if (child !== root) next.add(child);
          if (parent === owner) break;
        }
      }
      for (const child of chromeNodes)
        if (!next.has(child)) {
          observer.unobserve(child);
          chromeNodes.delete(child);
        }
      for (const child of next)
        if (!chromeNodes.has(child)) {
          observer.observe(child);
          chromeNodes.add(child);
        }
    };
    if (fitDialogRows && dialog) observer?.observe(dialog);
    observeChrome();
    const mutations =
      ((fitDialogRows && dialog) || fitPageRows) && typeof MutationObserver !== "undefined"
        ? new MutationObserver(() => {
            observeChrome();
            schedule();
          })
        : undefined;
    if (dialog) mutations?.observe(dialog, { childList: true });
    if (fitPageRows) {
      const context = pageTableContext(root);
      if (context) {
        mutations?.observe(context.scope, { childList: true, subtree: true });
        for (let parent = context.scope.parentElement; parent; parent = parent.parentElement) {
          mutations?.observe(parent, { childList: true });
          if (parent === context.owner) break;
        }
      }
    }
    window.addEventListener("resize", schedule);
    dialog?.addEventListener(DIALOG_PIXEL_ALIGNMENT_EVENT, schedule);
    void document.fonts?.ready.then(update);
    if (fitDialogRows || fitPageRows) {
      document.fonts?.addEventListener("loadingdone", schedule);
      window.visualViewport?.addEventListener("resize", schedule);
    }
    return () => {
      active = false;
      pageViewport?.dispose();
      if (scheduled !== undefined) cancelAnimationFrame(scheduled);
      observer?.disconnect();
      mutations?.disconnect();
      window.removeEventListener("resize", schedule);
      dialog?.removeEventListener(DIALOG_PIXEL_ALIGNMENT_EVENT, schedule);
      if (fitDialogRows || fitPageRows) {
        document.fonts?.removeEventListener("loadingdone", schedule);
        window.visualViewport?.removeEventListener("resize", schedule);
      }
    };
  }, [
    rowSlots,
    rowClassName,
    scrollRef,
    stickyHeader,
    fitDialogRows,
    fitPageRows,
    minimumPageRows,
    fallbackRowSlots,
    previewPixels,
  ]);
  useTableRowDividers(scrollRef);
  return (
    <div
      ref={frame}
      className={`table-viewport${stickyHeader ? " table-viewport--sticky" : ""}${flush ? " table-viewport--flush" : ""}${fitPageRows ? " table-viewport--page-fit" : ""}`}
      style={{ "--table-viewport-rows": rowSlots } as CSSProperties}
    >
      <div
        ref={scrollRef}
        data-table-scroll=""
        className={className}
        aria-busy={busy}
        role={scrollLabel ? "region" : undefined}
        aria-label={scrollLabel}
        tabIndex={scrollLabel ? 0 : undefined}
        style={style}
      >
        {children}
      </div>
      <DataTable className="table-viewport-measure" aria-hidden="true" inert>
        <tbody>
          <tr ref={sample} className={rowClassName}>
            <td>{rowSample}</td>
          </tr>
        </tbody>
      </DataTable>
      {message && (
        <div className="table-viewport-message content-state-message" role="status">
          <TableMessageContent action={messageAction}>{message}</TableMessageContent>
        </div>
      )}
    </div>
  );
}
