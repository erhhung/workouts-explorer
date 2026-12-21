import { useQuery } from "@tanstack/react-query";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import {
  api,
  ApiError,
  type DateRangePreference,
  type Preferences,
  type WorkoutType,
  type ConsistencyReport as ReportData,
} from "../../common/api";
import { useDateFormat } from "../../common/components/DateFormat";
import { CircledIcon } from "../../common/components/CircledIcon";
import { useTabActive } from "../../common/components/RetainedTab";
import { SegmentedField } from "../../common/components/SegmentedField";
import { dismissActivePortalTooltip, Tooltip } from "../../common/components/Tooltip";
import { cancelTooltipValueTap } from "../../common/components/useTableTooltipTouch";
import { useKeyboardShortcut } from "../../common/keyboardShortcuts";
import { dateRangeRequest } from "../dateRanges";
import {
  CONSISTENCY_BAR_GAP,
  CONSISTENCY_CHARTS,
  consistencyBucketLabel,
  consistencyChartSlots,
  consistencyCount,
  consistencyPlottedBuckets,
  consistencyScale,
  consistencyTickLabels,
  consistencyTitle,
  consistencyTooltipLabel,
  consistencyValue,
  formatConsistencyValue,
  isPerfectConsistencyMonth,
  type ConsistencyChart,
} from "./consistency";
import { type ConsistencyViewState } from "./consistencyState";
import { createConsistencyScrollGroup } from "./consistencyTimeline";
import { PerfectMonthStar } from "./PerfectMonthStar";
import { ConsistencyTypeFilter, type ConsistencyOpenPicker } from "./ConsistencyTypeFilter";

async function readConsistency(
  groupBy: ReportData["groupBy"],
  preferences: Preferences,
  dateRange: DateRangePreference,
  signal: AbortSignal,
  typeIds?: string[],
) {
  const params = new URLSearchParams({ groupBy, firstWeekday: preferences.firstWeekday });
  for (const [key, value] of Object.entries(dateRangeRequest(dateRange, preferences.timezone)))
    if (value !== undefined) params.set(key, value);
  if (typeIds !== undefined) params.set("typeIds", JSON.stringify(typeIds));
  const result = await api<ReportData>(`/api/stats/consistency?${params}`, { signal });
  if (result.groupBy !== groupBy || result.firstWeekday !== preferences.firstWeekday)
    throw new Error("Consistency context changed");
  return result;
}

const NO_TYPES: WorkoutType[] = [];

function FilteredChart({
  data,
  chart,
  preferences,
  active,
  scope,
  group,
  dateRange,
  selected,
  pollingIntervalSeconds,
  unavailable,
}: {
  data?: ReportData;
  chart: ConsistencyChart;
  preferences: Preferences;
  active: boolean;
  scope: string;
  group: ReportData["groupBy"];
  dateRange: DateRangePreference;
  selected?: string[];
  pollingIntervalSeconds: number;
  unavailable: boolean;
}) {
  const query = useQuery<ReportData>({
    queryKey: ["consistency", scope, group, selected],
    enabled: active && selected !== undefined && !!data,
    queryFn: ({ signal }) => readConsistency(group, preferences, dateRange, signal, selected),
    refetchInterval:
      active && selected !== undefined
        ? Math.max(10, Math.min(60, pollingIntervalSeconds)) * 1000
        : false,
    retry: false,
  });
  const filtered = selected === undefined ? data : query.data;
  const aligned = useMemo(() => {
    if (!filtered || !data) return undefined;
    if (filtered === data) return data;
    const buckets = new Map(filtered.buckets.map((bucket) => [bucket.bucketStart, bucket]));
    return {
      ...filtered,
      buckets: data.buckets.map(
        (bucket) =>
          buckets.get(bucket.bucketStart) ?? {
            ...bucket,
            workoutCount: 0,
            activeDays: 0,
            duration: "0",
            distance: { value: "0", unit: "km" },
            calories: { value: "0", unit: "kcal" },
            longestDuration: null,
            longestDistance: null,
            highestCalories: null,
          },
      ),
    };
  }, [filtered, data]);
  return (
    <>
      {selected !== undefined && query.isError && (
        <div className="stats-report-feedback" role="alert">
          Filtered chart could not be loaded.{" "}
          <button className="text-action" onClick={() => void query.refetch()}>
            Retry
          </button>
        </div>
      )}
      {aligned?.buckets.length ? (
        <BarChart data={aligned} chart={chart} preferences={preferences} active={active} />
      ) : (
        <div className="consistency-chart consistency-placeholder content-state-message">
          {aligned
            ? "No workouts in this date range."
            : query.isError || unavailable
              ? "Report unavailable."
              : "Loading chart..."}
        </div>
      )}
    </>
  );
}

const TimelineContext = createContext<{
  axisWidth: number;
  labelWidth: number;
  measure: (id: string, axis: number, label: number) => void;
  scroll: ReturnType<typeof createConsistencyScrollGroup>;
} | null>(null);

function ConsistencyTimeline({ children }: { children: ReactNode }) {
  const [sizes, setSizes] = useState<Record<string, { axis: number; label: number }>>({});
  const scroll = useMemo(() => createConsistencyScrollGroup(flushSync), []);
  const measure = useCallback((id: string, axis: number, label: number) => {
    if (!label) return;
    setSizes((old) =>
      old[id]?.axis === axis && old[id]?.label === label ? old : { ...old, [id]: { axis, label } },
    );
  }, []);
  const axisWidth = Math.max(0, ...Object.values(sizes).map((size) => size.axis)),
    labelWidth = Math.max(0, ...Object.values(sizes).map((size) => size.label)) || 64;
  const value = useMemo(
    () => ({ axisWidth, labelWidth, measure, scroll }),
    [axisWidth, labelWidth, measure, scroll],
  );
  return <TimelineContext.Provider value={value}>{children}</TimelineContext.Provider>;
}

function BarChart({
  data,
  chart,
  preferences,
  active,
}: {
  data: ReportData;
  chart: ConsistencyChart;
  preferences: Preferences;
  active: boolean;
}) {
  const dateFormat = useDateFormat();
  const scroll = useRef<HTMLDivElement>(null),
    measureLabel = useRef<HTMLSpanElement>(null);
  const axis = useRef<HTMLDivElement>(null),
    chartRoot = useRef<HTMLDivElement>(null),
    timeline = useContext(TimelineContext)!;
  const [layout, setLayout] = useState({
    width: 600,
    labelWidth: 64,
    left: Math.max(0, consistencyChartSlots(data.buckets.length, 64, 600, 0).width - 600),
    scrollbar: 0,
    axisWidth: 0,
    chartWidth: 600,
  });
  const renderedLayout = useRef(layout);
  renderedLayout.current = layout;
  const [selected, setSelected] = useState(Math.max(0, data.buckets.length - 1));
  const drag = useRef<
    | {
        pointerId: number;
        x: number;
        y: number;
        left: number;
        moved: boolean;
        touchId?: number;
        anchorIndex?: number;
      }
    | undefined
  >(undefined);
  const suppressClick = useRef(false);
  const stride = useRef(64 + CONSISTENCY_BAR_GAP);
  const plotWidth = useRef(600);
  const [pan, setPan] = useState<"idle" | "pressed" | "dragging">("idle");
  const labels = useMemo(
    () =>
      data.buckets.map((bucket) =>
        consistencyBucketLabel(bucket.bucketStart, data.groupBy, dateFormat),
      ),
    [data.buckets, data.groupBy, dateFormat],
  );
  const values = useMemo(
    () => data.buckets.map((bucket) => consistencyValue(bucket, chart, preferences.units)),
    [data.buckets, chart, preferences.units],
  );
  const scale = useMemo(
    () => consistencyScale(values, chart, data.groupBy),
    [values, chart, data.groupBy],
  );
  const ticks = consistencyTickLabels(scale.ticks, chart, preferences.units);
  const labelWidth = timeline.labelWidth,
    leading = Math.max(0, timeline.axisWidth - layout.axisWidth);
  stride.current = labelWidth + CONSISTENCY_BAR_GAP;
  plotWidth.current = Math.max(stride.current, layout.chartWidth - timeline.axisWidth);
  const slots = consistencyChartSlots(
    data.buckets.length,
    labelWidth,
    layout.width,
    layout.left,
    leading,
  );
  const contentWidth =
    layout.width +
    Math.max(
      0,
      Math.ceil(
        (data.buckets.length ? (data.buckets.length - 1) * slots.slot + labelWidth : 0) +
          timeline.axisWidth -
          layout.chartWidth,
      ),
    );
  const indices = Array.from(
    { length: slots.last - slots.first },
    (_, index) => slots.first + index,
  );
  const selectedIndex = Math.min(selected, Math.max(0, data.buckets.length - 1));
  if (data.buckets.length && !indices.includes(selectedIndex)) indices.push(selectedIndex);
  const anchorIndex = drag.current?.anchorIndex;
  if (
    anchorIndex !== undefined &&
    anchorIndex < data.buckets.length &&
    !indices.includes(anchorIndex)
  )
    indices.push(anchorIndex);
  useLayoutEffect(() => {
    if (!active) return;
    const element = scroll.current;
    if (!element) return;
    let frame = 0,
      idleFrame = 0,
      disposed = false;
    const update = () => {
      if (disposed) return;
      timeline.scroll.reconcile();
      if (!element.clientWidth) return;
      const labelWidth = Math.ceil(measureLabel.current?.getBoundingClientRect().width || 64);
      const width = element.clientWidth,
        left = Math.floor(element.scrollLeft / stride.current) * stride.current;
      const scrollbar = element.offsetHeight - element.clientHeight;
      const axisWidth = axis.current?.getBoundingClientRect().width ?? 0,
        chartWidth = chartRoot.current?.getBoundingClientRect().width || width;
      timeline.measure(chart.id, axisWidth, labelWidth);
      setLayout((old) =>
        old.width === width &&
        old.labelWidth === labelWidth &&
        old.left === left &&
        old.scrollbar === scrollbar &&
        old.axisWidth === axisWidth &&
        old.chartWidth === chartWidth
          ? old
          : { width, labelWidth, left, scrollbar, axisWidth, chartWidth },
      );
    };
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        update();
      });
    };
    const observer =
      typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(schedule);
    observer?.observe(element);
    if (measureLabel.current) observer?.observe(measureLabel.current);
    if (axis.current) observer?.observe(axis.current);
    const unregister = timeline.scroll.register(element, (position, force) => {
      const left = Math.floor(position / stride.current) * stride.current;
      if (
        renderedLayout.current.left === left ||
        (!force && Math.abs(renderedLayout.current.left - left) < plotWidth.current * 0.8)
      )
        return;
      return () => setLayout((old) => (old.left === left ? old : { ...old, left }));
    });
    const onScroll = () => {
      timeline.scroll.synchronize(element);
    };
    const touchStart = (event: globalThis.TouchEvent) => {
      if (event.touches.length !== 1 || element.scrollWidth <= element.clientWidth) {
        finishPan();
        return;
      }
      const touch = event.touches[0];
      const slot =
        event.target instanceof Element
          ? event.target.closest<HTMLElement>("[data-consistency-index]")
          : null;
      drag.current = {
        pointerId: -1,
        touchId: touch.identifier,
        x: touch.clientX,
        y: touch.clientY,
        left: element.scrollLeft,
        moved: false,
        anchorIndex: slot ? Number(slot.dataset.consistencyIndex) : undefined,
      };
      suppressClick.current = false;
      setPan("pressed");
    };
    const touchMove = (event: globalThis.TouchEvent) => {
      const gesture = drag.current;
      if (gesture?.touchId === undefined) return;
      if (event.touches.length !== 1) {
        finishPan();
        return;
      }
      const touch = Array.from(event.touches).find((point) => point.identifier === gesture.touchId);
      if (!touch) {
        finishPan();
        return;
      }
      const dx = touch.clientX - gesture.x,
        dy = touch.clientY - gesture.y;
      if (!gesture.moved) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 4) {
          // Safari needs the first horizontal move claimed, before the drag threshold.
          if (Math.abs(dx) > Math.abs(dy) && event.cancelable) event.preventDefault();
          return;
        }
        cancelTooltipValueTap();
        if (Math.abs(dy) > Math.abs(dx)) {
          finishPan();
          return;
        }
        gesture.moved = true;
        suppressClick.current = true;
        setPan("dragging");
      }
      if (!event.cancelable) {
        finishPan();
        return;
      }
      event.preventDefault();
      timeline.scroll.pan(element, gesture.left - dx);
    };
    const touchEnd = () => {
      if (drag.current?.touchId !== undefined) {
        finishPan();
        cancelAnimationFrame(idleFrame);
        idleFrame = requestAnimationFrame(() => {
          idleFrame = 0;
          if (!disposed && !drag.current) timeline.scroll.refreshViews();
        });
      }
    };
    const wheel = (event: globalThis.WheelEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || !event.cancelable) return;
      const delta = event.shiftKey && event.deltaX === 0 ? event.deltaY : event.deltaX;
      if (!delta || (!event.shiftKey && Math.abs(event.deltaY) > Math.abs(delta))) return;
      const unit =
        event.deltaMode === 1
          ? parseFloat(getComputedStyle(element).lineHeight) || 16
          : event.deltaMode === 2
            ? element.clientWidth
            : 1;
      event.preventDefault();
      dismissActivePortalTooltip();
      timeline.scroll.pan(element, element.scrollLeft + delta * unit);
    };
    element.addEventListener("scroll", onScroll, { passive: true });
    element.addEventListener("touchstart", touchStart, { passive: true });
    element.addEventListener("touchmove", touchMove, { passive: false });
    element.addEventListener("touchend", touchEnd, { passive: true });
    element.addEventListener("touchcancel", touchEnd, { passive: true });
    element.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("resize", schedule);
    void document.fonts?.ready.then(() => {
      if (!disposed) {
        schedule();
      }
    });
    update();
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      cancelAnimationFrame(idleFrame);
      observer?.disconnect();
      element.removeEventListener("scroll", onScroll);
      element.removeEventListener("touchstart", touchStart);
      element.removeEventListener("touchmove", touchMove);
      element.removeEventListener("touchend", touchEnd);
      element.removeEventListener("touchcancel", touchEnd);
      element.removeEventListener("wheel", wheel);
      finishPan();
      unregister();
      window.removeEventListener("resize", schedule);
    };
  }, [active, data.groupBy]);
  useLayoutEffect(() => {
    const element = scroll.current;
    if (!active || !element?.clientWidth) return;
    timeline.scroll.reconcile();
    const left = Math.floor(element.scrollLeft / slots.slot) * slots.slot;
    setLayout((old) => (old.left === left ? old : { ...old, left }));
  }, [active, layout.width, labelWidth, leading, contentWidth, slots.slot, timeline.scroll]);
  function finishPan() {
    const pointer = drag.current;
    if (!pointer) return;
    drag.current = undefined;
    setPan("idle");
    const element = scroll.current;
    if (pointer.touchId === undefined && element?.hasPointerCapture?.(pointer.pointerId))
      element.releasePointerCapture(pointer.pointerId);
  }
  useEffect(() => {
    if (!active) finishPan();
    const cancel = () => finishPan();
    const visibility = () => {
      if (document.visibilityState === "hidden") cancel();
    };
    window.addEventListener("blur", cancel);
    window.addEventListener("resize", cancel);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      cancel();
      window.removeEventListener("blur", cancel);
      window.removeEventListener("resize", cancel);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [active]);
  function focusBar(index: number) {
    setSelected(index);
    const element = scroll.current;
    if (element) {
      const left = leading + index * slots.slot,
        right = left + labelWidth;
      if (left < element.scrollLeft) timeline.scroll.pan(element, left);
      else if (right > element.scrollLeft + element.clientWidth)
        timeline.scroll.pan(element, right - element.clientWidth);
    }
    requestAnimationFrame(() =>
      scroll.current
        ?.querySelector<HTMLElement>(`[data-consistency-index="${index}"] .consistency-bar-key`)
        ?.focus({ preventScroll: true }),
    );
  }
  return (
    <>
      <div
        className="consistency-chart"
        ref={chartRoot}
        role="group"
        aria-label={consistencyTitle(chart, data.groupBy)}
        style={{ "--consistency-scrollbar-height": `${layout.scrollbar}px` } as CSSProperties}
      >
        <div className="consistency-y-axis" aria-hidden="true" ref={axis}>
          <span className="consistency-axis-width">
            {ticks.reduce(
              (longest, label) => (label.length > longest.length ? label : longest),
              "",
            )}
          </span>
          <div className="consistency-axis-plot">
            {scale.ticks.map((tick, index) => (
              <span key={index} style={{ bottom: `${(tick / scale.max) * 100}%` }}>
                {ticks[index]}
              </span>
            ))}
          </div>
        </div>
        <div
          className={`consistency-chart-scroll${pan === "dragging" ? " is-dragging" : ""}`}
          ref={scroll}
          onPointerDown={(event) => {
            if (event.pointerType === "touch") return;
            const element = event.currentTarget;
            if (
              !active ||
              event.button !== 0 ||
              event.isPrimary === false ||
              event.altKey ||
              event.ctrlKey ||
              event.metaKey ||
              element.scrollWidth <= element.clientWidth
            )
              return;
            suppressClick.current = false;
            drag.current = {
              pointerId: event.pointerId,
              x: event.clientX,
              y: event.clientY,
              left: element.scrollLeft,
              moved: false,
            };
            setPan("pressed");
            event.preventDefault();
            element.setPointerCapture?.(event.pointerId);
          }}
          onPointerMove={(event) => {
            const pointer = drag.current;
            if (!pointer || pointer.pointerId !== event.pointerId) return;
            const dx = event.clientX - pointer.x,
              dy = event.clientY - pointer.y;
            if (!pointer.moved) {
              if (
                Math.abs(dx) < 4 ||
                (event.pointerType === "touch" && Math.abs(dy) > Math.abs(dx))
              )
                return;
              pointer.moved = true;
              cancelTooltipValueTap();
              suppressClick.current = true;
              setPan("dragging");
            }
            event.preventDefault();
            timeline.scroll.pan(event.currentTarget, pointer.left - dx);
          }}
          onPointerUp={(event) => {
            if (drag.current?.pointerId === event.pointerId) finishPan();
          }}
          onPointerCancel={(event) => {
            if (drag.current?.pointerId === event.pointerId) finishPan();
          }}
          onLostPointerCapture={(event) => {
            if (drag.current?.pointerId === event.pointerId) finishPan();
          }}
          onClickCapture={(event) => {
            if (suppressClick.current) {
              event.preventDefault();
              event.stopPropagation();
              suppressClick.current = false;
            }
          }}
        >
          <span className="consistency-date-measure" ref={measureLabel} aria-hidden="true">
            <span>May 0000</span>
            <span>12/31/00</span>
          </span>
          <div className="consistency-chart-canvas" style={{ width: contentWidth }}>
            <div className="consistency-plot-lines" aria-hidden="true">
              {[0, ...scale.ticks].map((tick) => (
                <span key={tick} style={{ bottom: `${(tick / scale.max) * 100}%` }} />
              ))}
            </div>
            {indices
              .sort((a, b) => a - b)
              .map((index) => {
                const empty = data.buckets[index].workoutCount === 0;
                const value = values[index],
                  capped = value !== null && value > scale.max;
                const ratio = value === null ? 0 : Math.max(0, Math.min(1, value / scale.max));
                const formatted = formatConsistencyValue(value, chart, preferences.units, true);
                const period = consistencyTooltipLabel(
                  data.buckets[index].bucketStart,
                  data.groupBy,
                  dateFormat,
                );
                const description = empty
                  ? `${period} — No workouts`
                  : `${period} \u00a0━\u00a0 ${formatted}`;
                const perfect =
                  !empty && isPerfectConsistencyMonth(data.buckets[index], data.groupBy, chart);
                return (
                  <div
                    className="consistency-bar-slot"
                    key={data.buckets[index].bucketStart}
                    data-consistency-index={index}
                    style={{ left: leading + index * slots.slot, width: labelWidth }}
                  >
                    <div
                      className={`consistency-bar-target${empty ? " is-empty" : value === null ? " is-missing" : ""}`}
                      style={
                        {
                          height: empty
                            ? `${(scale.ticks[0] / scale.max) * 100}%`
                            : capped
                              ? "calc(100% + 0.5rem)"
                              : `${ratio * 100}%`,
                          "--consistency-cap": capped ? "0.5rem" : "0px",
                        } as CSSProperties
                      }
                    >
                      <Tooltip
                        content={description}
                        portal
                        focusable={false}
                        keyboardFocusOnly
                        dismissOnPointerDown
                        dismissOnPointerLeave
                        followPointer
                        touchValue
                        enabled={active && pan !== "dragging"}
                        className="consistency-bar-help"
                      >
                        <span
                          className="consistency-bar-key"
                          tabIndex={selectedIndex === index ? 0 : -1}
                          role="img"
                          aria-label={description + (perfect ? ", perfect month" : "")}
                          onFocus={() => setSelected(index)}
                          onKeyDown={(event) => {
                            if (event.altKey || event.ctrlKey || event.metaKey) return;
                            const next =
                              event.key === "ArrowLeft"
                                ? Math.max(0, index - 1)
                                : event.key === "ArrowRight"
                                  ? Math.min(labels.length - 1, index + 1)
                                  : event.key === "Home"
                                    ? 0
                                    : event.key === "End"
                                      ? labels.length - 1
                                      : undefined;
                            if (next !== undefined) {
                              event.preventDefault();
                              event.stopPropagation();
                              focusBar(next);
                            }
                          }}
                        >
                          {empty ? (
                            <CircledIcon
                              kind="unavailable"
                              className="consistency-empty-marker"
                              aria-hidden="true"
                            />
                          ) : (
                            <>
                              <span className="consistency-bar-fill" aria-hidden="true" />
                              {capped && (
                                <span className="consistency-bar-cap" aria-hidden="true" />
                              )}
                            </>
                          )}
                          {perfect && (
                            <PerfectMonthStar
                              className="consistency-perfect-star"
                              aria-hidden="true"
                              style={{
                                left: (labelWidth * 0.75 - 22) / 2,
                                top: (labelWidth * 0.75 - 22) / 2,
                              }}
                            />
                          )}
                        </span>
                      </Tooltip>
                    </div>
                    <span className="consistency-x-label" aria-hidden="true">
                      {labels[index]}
                    </span>
                  </div>
                );
              })}
          </div>
        </div>
      </div>
    </>
  );
}

export function ConsistencyReport({
  accountKey,
  preferences,
  dateRange,
  deletionRevision,
  pollingIntervalSeconds,
  active,
  state,
  onChange,
}: {
  accountKey: string;
  preferences: Preferences;
  dateRange: DateRangePreference;
  deletionRevision: number;
  pollingIntervalSeconds: number;
  active: boolean;
  state: ConsistencyViewState;
  onChange: (state: ConsistencyViewState) => void;
}) {
  const tabActive = useTabActive(),
    root = useRef<HTMLDivElement>(null),
    id = useId();
  const activeTypePicker = useRef<ConsistencyOpenPicker | undefined>(undefined);
  const enabled = tabActive && active;
  const scope = `${accountKey}:${dateRange}:${preferences.timezone}:${preferences.firstWeekday}:${deletionRevision}`;
  const query = useQuery<ReportData>({
    queryKey: ["consistency", scope, state.groupBy],
    enabled,
    queryFn: ({ signal }) => readConsistency(state.groupBy, preferences, dateRange, signal),
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === scope ? previous : undefined,
    refetchInterval: enabled ? Math.max(10, Math.min(60, pollingIntervalSeconds)) * 1000 : false,
    retry: false,
  });
  const accepted = useRef<{ scope: string; data: ReportData } | undefined>(undefined);
  if (query.isSuccess && !query.isPlaceholderData) accepted.current = { scope, data: query.data };
  const data =
    query.data ??
    (query.isError && accepted.current?.scope === scope ? accepted.current.data : undefined);
  const plottedData = useMemo(
    () => (data ? { ...data, buckets: consistencyPlottedBuckets(data.buckets) } : undefined),
    [data],
  );
  const group = data?.groupBy ?? state.groupBy;
  const closed = new Set(state.closed);
  const typeFilterScope = `${accountKey}:${dateRange}`;
  const typeFilters = state.typeFilterScope === typeFilterScope ? (state.typeFilters ?? {}) : {};
  useEffect(() => {
    if (state.typeFilterScope && state.typeFilterScope !== typeFilterScope)
      onChange({ ...state, typeFilterScope, typeFilters: {} });
  }, [typeFilterScope, state, onChange]);
  useEffect(() => {
    if (!enabled) dismissActivePortalTooltip();
  }, [enabled]);
  function selectGroup(groupBy: ConsistencyViewState["groupBy"]) {
    if (state.groupBy === groupBy) return;
    if (document.activeElement?.closest(".consistency-chart"))
      root.current
        ?.querySelector<HTMLButtonElement>(`[data-consistency-group="${groupBy}"]`)
        ?.focus({ preventScroll: true });
    onChange({ ...state, groupBy });
  }
  useKeyboardShortcut("stats", root, (shortcut) => {
    if (!enabled || shortcut.kind !== "stats" || shortcut.group === "year") return false;
    selectGroup(shortcut.group);
    return true;
  });
  return (
    <div className="consistency-report page-centered" ref={root} aria-busy={query.isFetching}>
      <div className="consistency-controls">
        <SegmentedField label="Show aggregate stats by" className="consistency-grouping">
          {(["week", "month"] as const).map((value) => (
            <button
              type="button"
              key={value}
              data-consistency-group={value}
              aria-pressed={state.groupBy === value}
              onClick={() => selectGroup(value)}
              onKeyDown={(event) => {
                if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing)
                  return;
                if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                event.preventDefault();
                event.stopPropagation();
                const next = value === "week" ? "month" : "week";
                selectGroup(next);
                root.current
                  ?.querySelector<HTMLButtonElement>(`[data-consistency-group="${next}"]`)
                  ?.focus();
              }}
            >
              {value === "week" ? "Week" : "Month"}
            </button>
          ))}
        </SegmentedField>
        <button
          type="button"
          className="text-action-link consistency-toggle-all"
          onClick={() =>
            onChange({
              ...state,
              closed:
                closed.size === CONSISTENCY_CHARTS.length
                  ? []
                  : CONSISTENCY_CHARTS.map((chart) => chart.id),
            })
          }
        >
          {closed.size === CONSISTENCY_CHARTS.length ? "Open all sections" : "Close all sections"}
        </button>
      </div>
      {query.isFetching && (
        <span className="visually-hidden" role="status">
          {data ? "Updating Consistency..." : "Loading Consistency..."}
        </span>
      )}
      {query.isError && (
        <div className="map-banner stats-report-feedback" role="alert">
          <span>
            {query.error instanceof ApiError && query.error.status === 422
              ? "This range is too large to chart. Choose a shorter range or Month grouping."
              : "Consistency could not be loaded. Please try again."}
          </span>
          <button className="secondary" onClick={() => void query.refetch()}>
            Retry
          </button>
        </div>
      )}
      {data && data.undatedWorkoutCount > 0 && (
        <p className="consistency-undated">
          {consistencyCount(data.undatedWorkoutCount)} workouts without a recorded local date are
          excluded.
        </p>
      )}
      <ConsistencyTimeline key={`${scope}:${group}`}>
        <div className="consistency-sections">
          {CONSISTENCY_CHARTS.map((chart) => {
            const open = !closed.has(chart.id),
              title = consistencyTitle(chart, group);
            const options =
              (chart.kind === "distance"
                ? data?.filterOptions?.distanceTypes
                : data?.filterOptions?.types) ?? NO_TYPES;
            const saved = typeFilters[chart.id];
            const selected =
              saved === undefined || options.every((item) => saved.includes(item.id))
                ? undefined
                : options
                    .filter((item) => saved.includes(item.id))
                    .map((item) => item.id)
                    .sort();
            return (
              <section
                className="sync-card consistency-section"
                key={chart.id}
                aria-labelledby={`${id}-${chart.id}-heading`}
              >
                <div className="sync-card-heading">
                  <h2 id={`${id}-${chart.id}-heading`}>
                    <ConsistencyTypeFilter
                      id={`${id}-${chart.id}`}
                      title={title}
                      expanded={open}
                      active={enabled}
                      contextKey={`${scope}:${group}`}
                      options={options}
                      activePicker={activeTypePicker}
                      selected={selected}
                      onApply={(ids) => {
                        const next = { ...typeFilters };
                        if (ids === undefined) delete next[chart.id];
                        else next[chart.id] = ids;
                        onChange({ ...state, typeFilterScope, typeFilters: next });
                      }}
                      onToggle={() =>
                        onChange({
                          ...state,
                          closed: open
                            ? [...closed, chart.id]
                            : state.closed.filter((value) => value !== chart.id),
                        })
                      }
                    />
                  </h2>
                </div>
                <div
                  id={`${id}-${chart.id}-body`}
                  hidden={!open}
                  inert={!open}
                  className="consistency-section-body"
                >
                  <FilteredChart
                    key={`${scope}:${group}`}
                    data={plottedData}
                    chart={chart}
                    preferences={preferences}
                    active={enabled && open}
                    scope={scope}
                    group={group}
                    dateRange={dateRange}
                    selected={selected}
                    pollingIntervalSeconds={pollingIntervalSeconds}
                    unavailable={query.isError}
                  />
                </div>
              </section>
            );
          })}
        </div>
      </ConsistencyTimeline>
    </div>
  );
}
