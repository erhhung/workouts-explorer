import { useLayoutEffect, type RefObject } from "react";
import { fitColumnWidths, pinnedColumnOffsets, type TableColumnOptions } from "./tableColumns";

export function useTableColumns(
  ref: RefObject<HTMLTableElement | null>,
  options: TableColumnOptions,
) {
  const key = JSON.stringify(options);
  useLayoutEffect(() => {
    const table = ref.current;
    if (!table) return;
    const scroll =
      table.closest<HTMLElement>("[data-table-scroll],.data-table-scroll") ?? table.parentElement;
    if (!scroll) return;
    let disposed = false,
      frame = 0;
    const original = new Map<HTMLElement, Map<string, { value: string; priority: string }>>();
    const remember = (node: HTMLElement, names: readonly string[]) => {
      let properties = original.get(node);
      if (!properties) {
        properties = new Map();
        original.set(node, properties);
      }
      for (const name of names)
        if (!properties.has(name))
          properties.set(name, {
            value: node.style.getPropertyValue(name),
            priority: node.style.getPropertyPriority(name),
          });
    };
    const restore = (node: HTMLElement) => {
      for (const [name, { value, priority }] of original.get(node) ?? []) {
        if (value) node.style.setProperty(name, value, priority);
        else node.style.removeProperty(name);
      }
    };
    const measured = new Map<string, number>();
    let fontKey = "";
    let created: HTMLTableColElement | undefined;
    const clearPins = () => {
      for (const cell of table.querySelectorAll<HTMLElement>("[data-table-pin]")) {
        delete cell.dataset.tablePin;
        delete cell.dataset.tablePinEdge;
        cell.style.removeProperty("--table-pin-offset");
      }
    };
    remember(table, ["width", "min-width"]);
    remember(scroll, ["scroll-padding-left", "scroll-padding-right"]);
    const update = () => {
      if (disposed || !scroll.clientWidth || !table.getBoundingClientRect().width) return;
      const headers = [...(table.tHead?.rows[0]?.cells ?? [])];
      if (!headers.length || headers.some((cell) => cell.colSpan !== 1)) return;
      if (typeof document.createRange().getBoundingClientRect !== "function") return;
      let group = table.querySelector<HTMLTableColElement>(":scope > colgroup");
      if (!group) {
        group = document.createElement("colgroup");
        table.insertBefore(group, table.firstChild);
        created = group;
      }
      while (group.children.length < headers.length) group.append(document.createElement("col"));
      if (created === group)
        while (group.children.length > headers.length) group.lastElementChild?.remove();
      const cols = [...group.children].slice(0, headers.length) as HTMLTableColElement[];
      restore(table);
      headers.forEach((header) => {
        remember(header, ["width", "min-width"]);
        restore(header);
      });
      cols.forEach((col) => {
        remember(col, ["width"]);
        restore(col);
      });
      const computed = getComputedStyle(table);
      const font = [
        computed.fontFamily,
        computed.fontSize,
        computed.fontWeight,
        computed.letterSpacing,
        getComputedStyle(document.documentElement).fontSize,
      ].join("|");
      if (font !== fontKey) {
        fontKey = font;
        measured.clear();
      }
      if (measured.size > 4096) measured.clear();
      const probe = document.createElement("table");
      probe.className = table.className + " data-table-width-probe";
      probe.setAttribute("aria-hidden", "true");
      probe.inert = true;
      probe.style.cssText =
        "position:fixed;left:-20000px;top:0;visibility:hidden;pointer-events:none;width:max-content!important;min-width:0!important;max-width:none!important;table-layout:auto!important";
      document.body.append(probe);
      const natural = (cell: HTMLTableCellElement, index: number) => {
        const signature = index + ":" + cell.outerHTML;
        const cached = measured.get(signature);
        if (cached !== undefined) return cached;
        const section = document.createElement(cell.tagName === "TH" ? "thead" : "tbody"),
          row = document.createElement("tr"),
          clone = cell.cloneNode(true) as HTMLTableCellElement;
        clone.removeAttribute("data-table-pin");
        clone.removeAttribute("data-table-pin-edge");
        clone.style.cssText =
          "width:auto!important;min-width:0!important;max-width:none!important;position:static!important";
        // Keep nth-child styling identical to the real column while measuring one cell.
        for (let column = 0; column < headers.length; column++) {
          if (column === index) {
            row.append(clone);
            continue;
          }
          const placeholder = document.createElement(cell.tagName.toLowerCase());
          placeholder.style.cssText =
            "width:0!important;min-width:0!important;max-width:0!important;padding:0!important;border:0!important";
          row.append(placeholder);
        }
        section.append(row);
        probe.replaceChildren(section);
        const width = Math.ceil(clone.getBoundingClientRect().width);
        measured.set(signature, width);
        return width;
      };
      const available =
        scroll.clientWidth -
        (parseFloat(getComputedStyle(scroll).paddingLeft) || 0) -
        (parseFloat(getComputedStyle(scroll).paddingRight) || 0);
      const preferred = headers.map((header) => parseFloat(getComputedStyle(header).width) || 0);
      const minimum = headers.map((header, index) => natural(header, index));
      const fit = options.fitContentColumns;
      if (fit)
        for (const body of table.tBodies)
          for (const row of body.rows) {
            if (
              row.hidden ||
              row.cells.length !== headers.length ||
              row.classList.contains("table-page-spacer") ||
              row.classList.contains("table-state-row")
            )
              continue;
            [...row.cells].forEach((cell, index) => {
              if (cell.colSpan === 1 && (fit === true || fit.includes(index)))
                minimum[index] = Math.max(minimum[index], natural(cell, index));
            });
          }
      probe.remove();
      const fixed = new Set<number>();
      const configured =
        typeof options.fixedColumnWidths === "function"
          ? options.fixedColumnWidths({
              availableWidth: available,
              frameWidth:
                scroll.closest(".data-table-section")?.getBoundingClientRect().width ??
                scroll.getBoundingClientRect().width,
              rootFontSize: parseFloat(getComputedStyle(document.documentElement).fontSize),
              minimumWidths: minimum,
            })
          : options.fixedColumnWidths;
      for (const [indexText, value] of Object.entries(configured ?? {})) {
        const index = Number(indexText);
        if (index < 0 || index >= headers.length) continue;
        const width =
          typeof value === "number"
            ? value
            : parseFloat(value) *
              (value.endsWith("rem")
                ? parseFloat(getComputedStyle(document.documentElement).fontSize)
                : value.endsWith("em")
                  ? parseFloat(getComputedStyle(table).fontSize)
                  : 1);
        preferred[index] = minimum[index] = Math.max(width, minimum[index]);
        fixed.add(index);
      }
      cols.forEach((col, index) => {
        if (col.classList.contains("data-table-actions-col")) {
          preferred[index] = minimum[index] = Math.max(52, minimum[index]);
          fixed.add(index);
        }
      });
      const widths = fitColumnWidths(available, preferred, minimum, fixed);
      // Responsive additions expand only their track, preserving other columns and pin offsets.
      headers.forEach((header, index) => {
        const extra = getComputedStyle(header)
          .getPropertyValue("--table-column-extra-width")
          .trim();
        const pixels =
          parseFloat(extra) *
          (extra.endsWith("rem")
            ? parseFloat(getComputedStyle(document.documentElement).fontSize)
            : extra.endsWith("em")
              ? parseFloat(getComputedStyle(table).fontSize)
              : 1);
        if (Number.isFinite(pixels) && pixels > 0) widths[index] += pixels;
      });
      const total = widths.reduce((sum, width) => sum + width, 0);
      table.style.width = total + "px";
      table.style.minWidth = total + "px";
      cols.forEach((col, index) => {
        col.style.width = widths[index] + "px";
      });
      headers.forEach((header, index) => {
        header.style.width = widths[index] + "px";
        header.style.minWidth = minimum[index] + "px";
      });
      const actual = headers.map((header) => parseFloat(getComputedStyle(header).width) || 0);
      const pins = pinnedColumnOffsets(actual, options.pinnedColumns ?? {});
      clearPins();
      for (const row of table.rows) {
        if (
          row.cells.length !== headers.length ||
          [...row.cells].some((cell) => cell.colSpan !== 1)
        )
          continue;
        for (const [index, pin] of pins) {
          const cell = row.cells[index];
          cell.dataset.tablePin = pin.side;
          cell.toggleAttribute("data-table-pin-edge", pin.edge);
          cell.style.setProperty("--table-pin-offset", pin.offset + "px");
        }
      }
      const sum = (side: string) =>
        [...pins]
          .filter(([, pin]) => pin.side === side)
          .reduce((sum, [index]) => sum + actual[index], 0);
      scroll.style.scrollPaddingLeft = sum("left") + "px";
      scroll.style.scrollPaddingRight = sum("right") + "px";
    };
    const schedule = () => {
      if (!disposed && !frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          update();
        });
    };
    const fontsChanged = () => {
      measured.clear();
      schedule();
    };
    update();
    const observer =
      typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(schedule);
    observer?.observe(scroll);
    observer?.observe(table);
    const mutations =
      typeof MutationObserver === "undefined" ? undefined : new MutationObserver(schedule);
    mutations?.observe(table, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["hidden"],
    });
    window.addEventListener("resize", schedule);
    document.fonts?.addEventListener("loadingdone", fontsChanged);
    void document.fonts?.ready.then(fontsChanged);
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      observer?.disconnect();
      mutations?.disconnect();
      window.removeEventListener("resize", schedule);
      document.fonts?.removeEventListener("loadingdone", fontsChanged);
      clearPins();
      for (const node of original.keys()) restore(node);
      created?.remove();
    };
  }, [
    ref,
    key,
    typeof options.fixedColumnWidths === "function" ? options.fixedColumnWidths : undefined,
  ]);
}
