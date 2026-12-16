import { useQuery } from "@tanstack/react-query";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { api } from "../../common/api";
import { useTabActive } from "../../common/components/RetainedTab";
import { SearchField } from "../../common/components/SearchField";
import { SegmentedField } from "../../common/components/SegmentedField";
import { dismissActivePortalTooltip, Tooltip } from "../../common/components/Tooltip";
import { useKeyboardShortcut } from "../../common/keyboardShortcuts";
import { allowsHover, HOVER_INPUT_CHANGE } from "../../common/hoverInput";
import { tableEmptyMessage } from "../../common/tableMessages";
import { createHelmTouchScroll, needsHelmTouchScrolling } from "./helmTouchScroll";
import {
  helmColumnWidths,
  helmStateNames as stateNames,
  measureHelmColumnContent,
  type HelmValueMeasurements,
} from "./helmColumns";

export type HelmNode = {
  key: string;
  path: string;
  kind: "object" | "array" | "scalar";
  value: string;
  defaultValue?: string;
  state: "changed" | "explicit" | "default";
  help?: string;
  redacted: boolean;
  children: HelmNode[];
};
export type HelmConfiguration = {
  formatVersion: 1;
  releaseName: string;
  namespace: string;
  revision: number;
  chartVersion: string;
  collectedAt: string;
  merged: HelmNode[];
  overridden: HelmNode[];
};
type View = "overridden" | "merged";
type Expansion = Partial<Record<View, Set<string>>>;
function valueType(node: HelmNode) {
  if (node.kind !== "scalar") return node.kind;
  if (node.value === "null") return "null";
  if (node.value === "true" || node.value === "false") return "boolean";
  return node.value.startsWith('"') ? "string" : "number";
}

export function branchPaths(nodes: HelmNode[]): string[] {
  return nodes.flatMap((node) =>
    node.children.length ? [node.path, ...branchPaths(node.children)] : [],
  );
}
function filterNodes(nodes: HelmNode[], text: string): HelmNode[] {
  const query = text.trim().toLowerCase();
  if (!query) return nodes;
  return nodes.flatMap((node) => {
    if (`${node.path} ${node.value}`.toLowerCase().includes(query)) return [node];
    const children = filterNodes(node.children, query);
    return children.length ? [{ ...node, children }] : [];
  });
}
function counts(nodes: HelmNode[]): Record<HelmNode["state"], number> {
  const result = { changed: 0, explicit: 0, default: 0 };
  for (const node of nodes) {
    if (node.kind === "scalar" || !node.children.length) result[node.state]++;
    else {
      const child = counts(node.children);
      for (const state of Object.keys(result) as HelmNode["state"][]) result[state] += child[state];
    }
  }
  return result;
}

export function AdminHelmConfiguration({ polling }: { polling: number }) {
  const active = useTabActive();
  const root = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>("overridden");
  const [search, setSearch] = useState("");
  const [opened, setOpened] = useState<Expansion>({});
  const [searchOpened, setSearchOpened] = useState<Expansion>({});
  const [hoveredPath, setHoveredPath] = useState("");
  const pressedRowPath = useRef<string | undefined>(undefined);
  const rowElements = useRef(new Map<string, HTMLDivElement>());
  const pointer = useRef<{ x: number; y: number } | undefined>(undefined);
  const scrollPositions = useRef<Record<View, { top: number; left: number }>>({
    overridden: { top: 0, left: 0 },
    merged: { top: 0, left: 0 },
  });
  const panel = useRef<HTMLDivElement>(null);
  const headingViewport = useRef<HTMLDivElement>(null);
  const horizontalOwner = useRef<HTMLElement | null>(null);
  const valueMeasurements = useRef<HelmValueMeasurements>(new WeakMap());
  const cancelTouchScroll = useRef<(() => void) | undefined>(undefined);
  const grid = useRef<HTMLDivElement>(null);
  const query = useQuery({
    queryKey: ["admin-helm-configuration"],
    queryFn: ({ signal }) => api<HelmConfiguration>("/api/admin/helm-config", { signal }),
    enabled: active,
    refetchInterval: active ? polling * 1000 : false,
  });
  useEffect(() => {
    if (!active) {
      dismissActivePortalTooltip();
      pressedRowPath.current = undefined;
      pointer.current = undefined;
      setHoveredPath("");
    }
  }, [active]);
  function pressRowAtPoint(x: number, y: number, target: EventTarget) {
    const viewport = panel.current;
    if (!viewport) return;
    horizontalOwner.current = viewport;
    const hit = Number.isFinite(x) && Number.isFinite(y) ? document.elementFromPoint?.(x, y) : null,
      targetRow =
        target instanceof Element ? target.closest<HTMLElement>("[data-helm-path]") : null,
      element =
        targetRow && viewport.contains(targetRow)
          ? targetRow
          : hit && viewport.contains(hit)
            ? hit
            : null,
      row = element?.closest<HTMLElement>("[data-helm-path]"),
      path = row && viewport.contains(row) ? row.dataset.helmPath : undefined;
    pointer.current = undefined;
    pressedRowPath.current = path;
    setHoveredPath(path ?? "");
  }
  function refreshHoveredPath() {
    if (pressedRowPath.current) {
      const viewport = panel.current,
        selected = rowElements.current.get(pressedRowPath.current),
        rowBox = selected?.getBoundingClientRect(),
        panelBox = viewport?.getBoundingClientRect();
      if (
        !selected ||
        (viewport?.clientHeight &&
          rowBox &&
          panelBox &&
          (rowBox.bottom <= panelBox.top || rowBox.top >= panelBox.bottom))
      ) {
        setHoveredPath("");
        if (!selected) pressedRowPath.current = undefined;
      } else setHoveredPath(pressedRowPath.current);
      return;
    }
    if (!pointer.current || !document.elementFromPoint) return;
    const row = document
      .elementFromPoint(pointer.current.x, pointer.current.y)
      ?.closest<HTMLElement>("[data-helm-path]");
    setHoveredPath(row && panel.current?.contains(row) ? (row.dataset.helmPath ?? "") : "");
  }
  function syncHorizontalScroll(source: HTMLElement) {
    const owner = horizontalOwner.current;
    // Old scroll echoes or momentum must not drive a newly selected scroll surface.
    if (owner && owner !== source) {
      if (source.scrollLeft !== owner.scrollLeft) source.scrollLeft = owner.scrollLeft;
      return;
    }
    horizontalOwner.current = source;
    const target = source === panel.current ? headingViewport.current : panel.current;
    if (target && target.scrollLeft !== source.scrollLeft) target.scrollLeft = source.scrollLeft;
  }
  useEffect(() => {
    const clear = () => {
      cancelTouchScroll.current?.();
      pressedRowPath.current = undefined;
      pointer.current = undefined;
      setHoveredPath("");
    };
    const outside = (event: PointerEvent) => {
      if (
        pressedRowPath.current &&
        event.target instanceof Node &&
        !panel.current?.contains(event.target)
      )
        clear();
    };
    const touchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) return;
      const viewport = panel.current,
        touch = event.touches[0],
        hit = document.elementFromPoint?.(touch.clientX, touch.clientY);
      if (
        viewport &&
        ((event.target instanceof Node && viewport.contains(event.target)) ||
          (hit && viewport.contains(hit)))
      )
        pressRowAtPoint(touch.clientX, touch.clientY, event.target ?? viewport);
    };
    const hoverChanged = () => {
      if (!allowsHover() && pointer.current && !pressedRowPath.current) {
        pointer.current = undefined;
        setHoveredPath("");
      }
    };
    window.addEventListener("blur", clear);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("touchstart", touchStart, { capture: true, passive: true });
    document.addEventListener(HOVER_INPUT_CHANGE, hoverChanged);
    return () => {
      window.removeEventListener("blur", clear);
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("touchstart", touchStart, true);
      document.removeEventListener(HOVER_INPUT_CHANGE, hoverChanged);
    };
  }, []);
  useEffect(() => {
    const frame = requestAnimationFrame(refreshHoveredPath);
    return () => cancelAnimationFrame(frame);
  }, [view, search, opened, searchOpened, query.data]);
  const nodes = useMemo(
    () => filterNodes(query.data?.[view] ?? [], search),
    [query.data, view, search],
  );
  const branches = useMemo(() => branchPaths(nodes), [nodes]);
  const expanded = useMemo(
    () =>
      (search.trim() ? searchOpened[view] : opened[view]) ??
      new Set(
        search.trim()
          ? branches
          : nodes.filter((node) => node.children.length).map((node) => node.path),
      ),
    [search, searchOpened, opened, view, branches, nodes],
  );
  const allOpen = branches.length > 0 && branches.every((path) => expanded.has(path));
  const totals = counts(nodes);
  const visible = useMemo(() => {
    const rows: { node: HelmNode; depth: number }[] = [];
    function flatten(nodes: HelmNode[], depth: number) {
      for (const node of nodes) {
        rows.push({ node, depth });
        if (expanded.has(node.path)) flatten(node.children, depth + 1);
      }
    }
    flatten(nodes, 0);
    return rows;
  }, [nodes, expanded]);
  const visibleNodes = useMemo(() => visible.map((row) => row.node), [visible]);
  useLayoutEffect(() => {
    const viewport = panel.current,
      report = viewport?.closest<HTMLElement>(".stats-report");
    if (!active || !viewport || !report) return;
    let disposed = false;
    const measure = () => {
      if (disposed || !viewport.clientWidth || !report.clientHeight) return;
      // Include the outer scroll offset so page scrolling cannot grow the table viewport.
      const reportCSS = getComputedStyle(report),
        inspector = viewport.closest<HTMLElement>(".helm-inspector")!,
        reportBox = report.getBoundingClientRect(),
        visual = window.visualViewport,
        visibleBottom = (visual?.offsetTop || 0) + (visual?.height || window.innerHeight),
        availableHeight = Math.min(
          report.clientHeight,
          Math.max(0, visibleBottom - reportBox.top - report.clientTop),
        ),
        top =
          viewport.getBoundingClientRect().top -
          reportBox.top +
          report.scrollTop -
          report.clientTop,
        bottom =
          (parseFloat(reportCSS.paddingBottom) || 0) +
          (parseFloat(getComputedStyle(viewport).marginBottom) || 0) +
          (parseFloat(getComputedStyle(inspector).borderBottomWidth) || 0),
        value = `${Math.max(0, availableHeight - top - bottom)}px`;
      if (viewport.style.getPropertyValue("--helm-viewport-height") !== value)
        viewport.style.setProperty("--helm-viewport-height", value);
    };
    const observer =
      typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
    observer?.observe(report);
    observer?.observe(root.current!);
    root.current
      ?.querySelectorAll<HTMLElement>(
        ".consistency-controls, .helm-inspector-toolbar, .helm-inspector-summary, .helm-tree-heading",
      )
      .forEach((element) => observer?.observe(element));
    window.addEventListener("resize", measure);
    window.visualViewport?.addEventListener("resize", measure);
    window.visualViewport?.addEventListener("scroll", measure);
    document.fonts?.addEventListener("loadingdone", measure);
    void document.fonts?.ready.then(measure);
    measure();
    return () => {
      disposed = true;
      observer?.disconnect();
      window.removeEventListener("resize", measure);
      window.visualViewport?.removeEventListener("resize", measure);
      window.visualViewport?.removeEventListener("scroll", measure);
      document.fonts?.removeEventListener("loadingdone", measure);
    };
  }, [active, query.data]);
  useLayoutEffect(() => {
    const viewport = panel.current,
      table = grid.current;
    if (!viewport || !table) return;
    let disposed = false;
    const update = () => {
      if (disposed || !viewport.clientWidth) return;
      const css = getComputedStyle(viewport);
      const gutter = Math.max(
        0,
        viewport.offsetWidth -
          viewport.clientWidth -
          (parseFloat(css.borderLeftWidth) || 0) -
          (parseFloat(css.borderRightWidth) || 0),
      );
      const value = `${gutter}px`;
      if (table.style.getPropertyValue("--helm-scrollbar-width") !== value)
        table.style.setProperty("--helm-scrollbar-width", value);
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16,
        keyHeading = table.querySelector<HTMLElement>(".helm-key-heading")!,
        inset = parseFloat(getComputedStyle(keyHeading).paddingLeft) || 1.25 * rem,
        content = measureHelmColumnContent(table, visibleNodes, valueMeasurements.current),
        valueLabel = table.querySelector<HTMLElement>(".helm-value-heading-label")!,
        valueHeader = valueLabel.parentElement!,
        headerMinimum =
          (valueLabel.getBoundingClientRect().width || 4 * rem) +
          (parseFloat(getComputedStyle(valueHeader).paddingLeft) || 0) +
          (parseFloat(getComputedStyle(valueHeader).paddingRight) || 0),
        widths = helmColumnWidths(
          viewport.clientWidth,
          rem,
          inset,
          Math.max(content.value, headerMinimum),
          content.source || undefined,
        );
      for (const [index, name] of ["key", "value", "source"].entries()) {
        const width = `${widths[index]}px`;
        if (table.style.getPropertyValue(`--helm-${name}-width`) !== width)
          table.style.setProperty(`--helm-${name}-width`, width);
      }
      const sheet = `${widths.reduce((sum, width) => sum + width, 0)}px`;
      if (table.style.getPropertyValue("--helm-sheet-width") !== sheet)
        table.style.setProperty("--helm-sheet-width", sheet);
      const visibleWidth = `${viewport.clientWidth}px`;
      if (table.style.getPropertyValue("--helm-visible-width") !== visibleWidth)
        table.style.setProperty("--helm-visible-width", visibleWidth);
      if (!horizontalOwner.current?.isConnected) horizontalOwner.current = viewport;
      syncHorizontalScroll(horizontalOwner.current);
    };
    update();
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(update);
    observer?.observe(viewport);
    window.addEventListener("resize", update);
    const fontsChanged = () => {
      valueMeasurements.current = new WeakMap();
      update();
    };
    document.fonts?.addEventListener("loadingdone", fontsChanged);
    return () => {
      disposed = true;
      observer?.disconnect();
      window.removeEventListener("resize", update);
      document.fonts?.removeEventListener("loadingdone", fontsChanged);
    };
  }, [active, query.data, view, visibleNodes]);
  useLayoutEffect(() => {
    const viewport = panel.current,
      heading = headingViewport.current;
    if (!active || !viewport || !heading || !needsHelmTouchScrolling()) return;
    const controllers: ReturnType<typeof createHelmTouchScroll>[] = [];
    const cancel = () => controllers.forEach((controller) => controller.cancel());
    for (const element of [viewport, heading])
      controllers.push(
        createHelmTouchScroll(
          element,
          () => {
            cancel();
            horizontalOwner.current = element;
          },
          element === heading,
        ),
      );
    cancelTouchScroll.current = cancel;
    return () => {
      if (cancelTouchScroll.current === cancel) cancelTouchScroll.current = undefined;
      controllers.forEach((controller) => controller.dispose());
    };
  }, [active, query.data !== undefined]);
  function changeExpansion(next: Set<string>) {
    cancelTouchScroll.current?.();
    dismissActivePortalTooltip();
    (search.trim() ? setSearchOpened : setOpened)((old) => ({ ...old, [view]: next }));
  }
  function toggle(path: string) {
    const next = new Set(expanded);
    if (!next.delete(path)) next.add(path);
    changeExpansion(next);
  }
  function select(next: View) {
    if (next === view) return;
    cancelTouchScroll.current?.();
    dismissActivePortalTooltip();
    pressedRowPath.current = undefined;
    pointer.current = undefined;
    setHoveredPath("");
    horizontalOwner.current = panel.current;
    scrollPositions.current[view] = {
      top: panel.current?.scrollTop ?? 0,
      left: panel.current?.scrollLeft ?? 0,
    };
    setView(next);
    requestAnimationFrame(() => {
      if (panel.current) {
        panel.current.scrollTop = scrollPositions.current[next].top;
        panel.current.scrollLeft = scrollPositions.current[next].left;
        syncHorizontalScroll(panel.current);
      }
    });
  }
  useKeyboardShortcut("helm-config", root, (shortcut) => {
    if (!active || shortcut.kind !== "helm-config") return false;
    select(shortcut.view);
    return true;
  });
  function keydown(event: KeyboardEvent, index: number) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
    cancelTouchScroll.current?.();
    pressedRowPath.current = undefined;
    pointer.current = undefined;
    setHoveredPath("");
    horizontalOwner.current = panel.current;
    const row = visible[index];
    let next = index;
    if (event.key === "ArrowDown") next = Math.min(visible.length - 1, index + 1);
    else if (event.key === "ArrowUp") next = Math.max(0, index - 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = visible.length - 1;
    else if (event.key === "ArrowRight" && row.node.children.length) {
      if (!expanded.has(row.node.path)) toggle(row.node.path);
      else next = Math.min(index + 1, visible.length - 1);
    } else if (event.key === "ArrowLeft") {
      if (expanded.has(row.node.path)) toggle(row.node.path);
      else {
        while (next > 0 && visible[next].depth >= row.depth) next--;
      }
    } else return;
    event.preventDefault();
    event.stopPropagation();
    const key = root.current?.querySelectorAll<HTMLElement>("[data-helm-key]")[next],
      viewport = panel.current;
    key?.focus({ preventScroll: true });
    if (key && viewport) {
      const row = key.closest<HTMLElement>(".helm-tree-row")!.getBoundingClientRect(),
        box = viewport.getBoundingClientRect();
      if (row.top < box.top) viewport.scrollTop += row.top - box.top;
      else if (row.bottom > box.top + viewport.clientHeight)
        viewport.scrollTop += row.bottom - box.top - viewport.clientHeight;
    }
  }

  return (
    <div
      className="helm-configuration consistency-report page-centered"
      ref={root}
      aria-busy={query.isFetching}
    >
      <div className="consistency-controls">
        <SegmentedField label="Show chart values" className="consistency-grouping">
          {(["overridden", "merged"] as const).map((mode) => (
            <button
              type="button"
              key={mode}
              data-helm-view={mode}
              aria-pressed={mode === view}
              aria-keyshortcuts={mode === "merged" ? "M" : "O"}
              onClick={() => select(mode)}
              onKeyDown={(event) => {
                if (
                  event.altKey ||
                  event.ctrlKey ||
                  event.metaKey ||
                  event.nativeEvent.isComposing ||
                  !["ArrowLeft", "ArrowRight"].includes(event.key)
                )
                  return;
                event.preventDefault();
                event.stopPropagation();
                const next = mode === "merged" ? "overridden" : "merged";
                select(next);
                root.current
                  ?.querySelector<HTMLButtonElement>(`[data-helm-view="${next}"]`)
                  ?.focus();
              }}
            >
              {mode === "merged" ? "Merged" : "Overridden"}
            </button>
          ))}
        </SegmentedField>
        <button
          type="button"
          className="text-action-link consistency-toggle-all"
          disabled={!branches.length}
          onClick={() => changeExpansion(allOpen ? new Set() : new Set(branches))}
        >
          {allOpen ? "Close all keys" : "Open all keys"}
        </button>
      </div>
      {query.isPending && (
        <p className="content-state-message content-state-message--centered" role="status">
          Loading Helm configuration...
        </p>
      )}
      {query.isError && (
        <div className="map-banner stats-report-feedback" role="alert">
          <span>Helm configuration is not available yet.</span>
          <button type="button" className="secondary" onClick={() => void query.refetch()}>
            Retry
          </button>
        </div>
      )}
      {query.data && (
        <div className="helm-inspector">
          <div className="helm-inspector-toolbar">
            <div className="helm-release">
              <span className="helm-document-icon" aria-hidden="true">
                {"{ }"}
              </span>
              <div>
                <strong>{query.data.releaseName}</strong>
                <span>
                  Chart {query.data.chartVersion} <span aria-hidden="true">|</span> Release{" "}
                  {query.data.revision}
                </span>
              </div>
            </div>
            <SearchField
              label="Search key or value"
              wrapperClassName="helm-search"
              data-unfocused-shortcuts
              value={search}
              placeholder="Search key or value"
              onChange={(event) => {
                dismissActivePortalTooltip();
                cancelTouchScroll.current?.();
                setSearch(event.target.value);
                setSearchOpened({});
              }}
            />
          </div>
          <div className="helm-inspector-summary">
            <code className="helm-current-path" aria-label="Hovered key path">
              {hoveredPath}
            </code>
            <div className="helm-legend" aria-label="Value comparison legend">
              {(["changed", "explicit", "default"] as const).map((state) => (
                <span key={state} className={`helm-state helm-state--${state}`}>
                  <i aria-hidden="true" />
                  {stateNames[state]} <b>{totals[state]}</b>
                </span>
              ))}
            </div>
          </div>
          <div
            className="helm-tree"
            ref={grid}
            role="treegrid"
            aria-label={`${view === "merged" ? "Merged" : "Overridden"} Helm values`}
            aria-readonly="true"
          >
            <div
              className="helm-tree-header-viewport"
              ref={headingViewport}
              onFocusCapture={(event) => {
                horizontalOwner.current = event.currentTarget;
              }}
              onPointerDownCapture={(event) => {
                if (event.pointerType !== "touch" && event.pointerType !== "pen")
                  cancelTouchScroll.current?.();
                horizontalOwner.current = event.currentTarget;
              }}
              onWheel={(event) => {
                cancelTouchScroll.current?.();
                horizontalOwner.current = event.currentTarget;
              }}
              onScroll={(event) => syncHorizontalScroll(event.currentTarget)}
            >
              <div className="helm-tree-heading" role="row">
                <span className="helm-key-heading" role="columnheader" data-table-pin="left">
                  Key
                </span>
                <span role="columnheader">
                  <span className="helm-value-heading-label">Value</span>
                </span>
                <span role="columnheader" data-table-pin="right">
                  Source
                </span>
              </div>
            </div>
            <div
              className="helm-tree-viewport"
              ref={panel}
              data-app-scroll
              onFocusCapture={(event) => {
                horizontalOwner.current = event.currentTarget;
              }}
              onScroll={(event) => {
                syncHorizontalScroll(event.currentTarget);
                refreshHoveredPath();
              }}
              onWheel={(event) => {
                cancelTouchScroll.current?.();
                horizontalOwner.current = event.currentTarget;
              }}
              onPointerDownCapture={(event) => {
                if (event.pointerType !== "touch" && event.pointerType !== "pen")
                  cancelTouchScroll.current?.();
                horizontalOwner.current = event.currentTarget;
                const row = (event.target as Element).closest<HTMLElement>("[data-helm-path]");
                const path = row && panel.current?.contains(row) ? row.dataset.helmPath : undefined;
                if (event.pointerType === "touch" || event.pointerType === "pen") {
                  if (event.isPrimary === false) return;
                  pressRowAtPoint(event.clientX, event.clientY, event.target);
                } else {
                  pressedRowPath.current = undefined;
                  pointer.current = { x: event.clientX, y: event.clientY };
                  setHoveredPath(path ?? "");
                }
              }}
              onPointerMove={(event) => {
                if (!allowsHover(event)) return;
                if (pressedRowPath.current) return;
                horizontalOwner.current = event.currentTarget;
                pointer.current = { x: event.clientX, y: event.clientY };
                const row = (event.target as Element).closest<HTMLElement>("[data-helm-path]");
                setHoveredPath(
                  row && panel.current?.contains(row) ? (row.dataset.helmPath ?? "") : "",
                );
              }}
              onPointerLeave={(event) => {
                if (!allowsHover(event)) return;
                if (pressedRowPath.current) return;
                pointer.current = undefined;
                setHoveredPath("");
              }}
            >
              <div className="helm-tree-rows" role="rowgroup">
                {visible.map(({ node, depth }, index) => (
                  <div
                    key={node.path}
                    ref={(element) => {
                      if (element) rowElements.current.set(node.path, element);
                      else rowElements.current.delete(node.path);
                    }}
                    className={`helm-tree-row helm-tree-row--${node.state}${node.kind !== "scalar" ? " helm-tree-row--branch" : ""}${node.children.length ? " helm-tree-row--expandable" : ""}`}
                    role="row"
                    aria-level={depth + 1}
                    aria-expanded={node.children.length ? expanded.has(node.path) : undefined}
                    data-helm-path={node.path}
                    data-highlighted={hoveredPath === node.path || undefined}
                    style={{ "--helm-depth": depth } as CSSProperties}
                    onPointerEnter={(event) => {
                      if (!allowsHover(event)) return;
                      if (pressedRowPath.current) return;
                      pointer.current = { x: event.clientX, y: event.clientY };
                      setHoveredPath(node.path);
                    }}
                    onPointerLeave={(event) => {
                      if (allowsHover(event) && !pressedRowPath.current) setHoveredPath("");
                    }}
                    onClick={
                      node.children.length
                        ? (event) => {
                            const selection = window.getSelection();
                            if (
                              selection &&
                              !selection.isCollapsed &&
                              event.currentTarget.contains(selection.anchorNode)
                            )
                              return;
                            toggle(node.path);
                          }
                        : undefined
                    }
                    onKeyDown={
                      node.children.length
                        ? (event) => {
                            if (
                              (event.key === "Enter" || event.key === " ") &&
                              !(event.target as Element).closest("button")
                            ) {
                              event.preventDefault();
                              event.stopPropagation();
                              toggle(node.path);
                            }
                          }
                        : undefined
                    }
                  >
                    <div className="helm-key-cell" role="gridcell" data-table-pin="left">
                      <Tooltip
                        content={node.help ?? "No chart help is provided for this key."}
                        asChild
                        label={
                          node.children.length
                            ? `${expanded.has(node.path) ? "Close" : "Open"} ${node.path}`
                            : node.path
                        }
                        keyboardFocusOnly
                        dismissOnPointerDown
                      >
                        {node.children.length ? (
                          <button
                            type="button"
                            className="helm-key"
                            data-helm-key=""
                            aria-label={`${expanded.has(node.path) ? "Close" : "Open"} ${node.path}`}
                            aria-expanded={expanded.has(node.path)}
                            onKeyDown={(event) => keydown(event, index)}
                          >
                            <svg
                              className={expanded.has(node.path) ? "is-open" : ""}
                              viewBox="0 0 16 16"
                              fill="none"
                              stroke="currentColor"
                              aria-hidden="true"
                            >
                              <path d="m6 3 5 5-5 5" />
                            </svg>
                            <code>{node.key}</code>
                          </button>
                        ) : (
                          <span
                            className="helm-key helm-key--leaf"
                            data-helm-key=""
                            tabIndex={0}
                            onKeyDown={(event) => keydown(event, index)}
                          >
                            <code>{node.key}</code>
                          </span>
                        )}
                      </Tooltip>
                    </div>
                    <div
                      className="helm-value-cell"
                      role="gridcell"
                      aria-label={
                        !node.redacted && node.kind !== "scalar"
                          ? node.value
                          : `${node.redacted ? "Redacted" : node.value}. ${stateNames[node.state]}`
                      }
                    >
                      {!node.redacted && node.kind !== "scalar" ? (
                        <span className={`helm-value helm-value--${node.kind} helm-value--summary`}>
                          <code>{node.value}</code>
                        </span>
                      ) : (
                        <Tooltip
                          enabled={node.redacted || node.state === "changed"}
                          content={
                            node.redacted
                              ? "Sensitive value redacted"
                              : node.defaultValue === undefined
                                ? "Chart default not defined"
                                : `Chart default: ${node.defaultValue}`
                          }
                          multiline
                          keyboardFocusOnly
                          dismissOnPointerDown={node.children.length > 0}
                        >
                          <span
                            className={`helm-value helm-value--${valueType(node)}${node.redacted ? " helm-redacted" : ""}`}
                          >
                            {node.redacted ? (
                              <svg
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.75"
                                role="img"
                                aria-label="Redacted"
                              >
                                <circle cx="12" cy="12" r="9" />
                                <path d="m5.6 18.4 12.8-12.8" />
                              </svg>
                            ) : (
                              <code>{node.value}</code>
                            )}
                          </span>
                        </Tooltip>
                      )}
                    </div>
                    <span
                      className={`helm-source helm-state--${node.state}`}
                      role="gridcell"
                      data-table-pin="right"
                    >
                      {node.kind === "scalar" || !node.children.length
                        ? stateNames[node.state]
                        : ""}
                    </span>
                  </div>
                ))}
              </div>
              {!visible.length && (
                <div className="helm-empty-sheet">
                  <p className="content-state-message content-state-message--centered">
                    {search.trim()
                      ? tableEmptyMessage("chart keys or values", { search })
                      : tableEmptyMessage(
                          view === "overridden" ? "override values" : "chart keys or values",
                        )}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
