import { useQuery } from "@tanstack/react-query";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type CSSProperties,
} from "react";
import { api } from "./api";
import { useTabActive } from "./RetainedTab";
import { dismissActivePortalTooltip, Tooltip } from "./Tooltip";
import { useKeyboardShortcut } from "./keyboardShortcuts";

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
const stateNames = { changed: "Override", explicit: "Override=default", default: "Chart default" };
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
  const pointer = useRef<{ x: number; y: number } | undefined>(undefined);
  const scrollPositions = useRef<Record<View, number>>({ overridden: 0, merged: 0 });
  const panel = useRef<HTMLDivElement>(null);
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
      pointer.current = undefined;
      setHoveredPath("");
    }
  }, [active]);
  function refreshHoveredPath() {
    if (!pointer.current || !document.elementFromPoint) return;
    const row = document
      .elementFromPoint(pointer.current.x, pointer.current.y)
      ?.closest<HTMLElement>("[data-helm-path]");
    setHoveredPath(row && panel.current?.contains(row) ? (row.dataset.helmPath ?? "") : "");
  }
  useEffect(() => {
    const clear = () => {
      pointer.current = undefined;
      setHoveredPath("");
    };
    window.addEventListener("blur", clear);
    return () => window.removeEventListener("blur", clear);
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
  const expanded =
    (search.trim() ? searchOpened[view] : opened[view]) ??
    new Set(
      search.trim()
        ? branches
        : nodes.filter((node) => node.children.length).map((node) => node.path),
    );
  const allOpen = branches.length > 0 && branches.every((path) => expanded.has(path));
  const totals = counts(nodes);
  const visible: { node: HelmNode; depth: number }[] = [];
  function flatten(nodes: HelmNode[], depth: number) {
    for (const node of nodes) {
      visible.push({ node, depth });
      if (expanded.has(node.path)) flatten(node.children, depth + 1);
    }
  }
  flatten(nodes, 0);
  useLayoutEffect(() => {
    const viewport = panel.current,
      table = grid.current;
    if (!viewport || !table) return;
    const update = () => {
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
    };
    update();
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(update);
    observer?.observe(viewport);
    window.addEventListener("resize", update);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [active, query.data, view, search, visible.length]);
  function changeExpansion(next: Set<string>) {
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
    dismissActivePortalTooltip();
    scrollPositions.current[view] = panel.current?.scrollTop ?? 0;
    setView(next);
    requestAnimationFrame(() => {
      if (panel.current) panel.current.scrollTop = scrollPositions.current[next];
    });
  }
  useKeyboardShortcut("helm-config", root, (shortcut) => {
    if (!active || shortcut.kind !== "helm-config") return false;
    select(shortcut.view);
    return true;
  });
  function keydown(event: KeyboardEvent, index: number) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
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
    root.current?.querySelectorAll<HTMLElement>("[data-helm-key]")[next]?.focus();
  }

  return (
    <div className="helm-configuration consistency-report" ref={root} aria-busy={query.isFetching}>
      <div className="consistency-controls">
        <fieldset className="stats-grouping consistency-grouping">
          <legend>Show chart values</legend>
          <div className="map-mode-controls stats-group-buttons">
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
          </div>
        </fieldset>
        <button
          type="button"
          className="workout-clear-filters consistency-toggle-all"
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
            <label className="osm-regions-search helm-search">
              <span className="visually-hidden">Search key or value</span>
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="m16 16 5 5" />
              </svg>
              <input
                type="search"
                data-unfocused-shortcuts
                value={search}
                placeholder="Search key or value"
                onChange={(event) => {
                  dismissActivePortalTooltip();
                  setSearch(event.target.value);
                  setSearchOpened({});
                }}
              />
            </label>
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
            <div className="helm-tree-heading" role="row">
              <span role="columnheader">Key</span>
              <span role="columnheader">Value</span>
              <span role="columnheader">Source</span>
            </div>
            <div
              className="helm-tree-viewport"
              ref={panel}
              data-app-scroll
              onScroll={refreshHoveredPath}
              onPointerMove={(event) => {
                if (event.pointerType === "touch") return;
                pointer.current = { x: event.clientX, y: event.clientY };
                const row = (event.target as Element).closest<HTMLElement>("[data-helm-path]");
                setHoveredPath(
                  row && panel.current?.contains(row) ? (row.dataset.helmPath ?? "") : "",
                );
              }}
              onPointerLeave={() => {
                pointer.current = undefined;
                setHoveredPath("");
              }}
            >
              <div className="helm-tree-rows" role="rowgroup">
                {visible.map(({ node, depth }, index) => (
                  <div
                    key={node.path}
                    className={`helm-tree-row helm-tree-row--${node.state}${node.kind !== "scalar" ? " helm-tree-row--branch" : ""}${node.children.length ? " helm-tree-row--expandable" : ""}`}
                    role="row"
                    aria-level={depth + 1}
                    aria-expanded={node.children.length ? expanded.has(node.path) : undefined}
                    data-helm-path={node.path}
                    style={{ "--helm-depth": depth } as CSSProperties}
                    onPointerEnter={(event) => {
                      if (event.pointerType === "touch") return;
                      pointer.current = { x: event.clientX, y: event.clientY };
                      setHoveredPath(node.path);
                    }}
                    onPointerLeave={() => setHoveredPath("")}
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
                    <div className="helm-key-cell" role="gridcell">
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
                    <span className={`helm-source helm-state--${node.state}`} role="gridcell">
                      {node.kind === "scalar" || !node.children.length
                        ? stateNames[node.state]
                        : ""}
                    </span>
                  </div>
                ))}
              </div>
              {!visible.length && (
                <p className="content-state-message content-state-message--centered">
                  {search
                    ? "No chart keys or values match your search."
                    : "No override values were supplied for this release."}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
