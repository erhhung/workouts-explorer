import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import * as Popover from "@radix-ui/react-popover";
import { useEffect, useId, useRef, useState } from "react";
import type {
  Preferences,
  WorkoutColumn,
  WorkoutComparison,
  WorkoutList,
  WorkoutType,
} from "../../common/api";
import {
  CheckboxPickerActions,
  CheckboxPickerHeading,
  CheckboxPickerHeadingAction,
  CheckboxPickerOptions,
} from "../../common/components/CheckboxPicker";
import { FilterIcon } from "../../common/components/FilterIcon";
import { useTabActive } from "../../common/components/RetainedTab";
import { SortIndicator } from "../../common/components/SortIndicator";
import { Tooltip } from "../../common/components/Tooltip";
import {
  PopupPointerOwnerContext,
  popupHasForeignFocus,
  usePopupOutsidePointer,
} from "../../common/usePopupOutsidePointer";
import { LONG_PRESS_DELAY } from "../../common/interaction";
import {
  columnFilterEnabled,
  numericFilterScale,
  WORKOUT_COLUMN_LABELS,
  type ColumnFilters,
  type NumericFilter,
} from "./workoutFilters";

const HEADER_HELP =
  "Click to sort or toggle sort direction; click\nand hold to apply custom filter (use space\nand down keys in keyboard mode)";
const COMPARISONS: Record<WorkoutComparison, string> = { gt: ">", gte: "≥", lt: "<", lte: "≤" };
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function ComparisonSelect({
  value,
  onChange,
  disabled,
  pace,
  collisionBoundary,
  onOutsidePointer,
}: {
  value: WorkoutComparison;
  onChange: (value: WorkoutComparison) => void;
  disabled: boolean;
  pace: boolean;
  collisionBoundary: HTMLElement | null;
  onOutsidePointer: (event: globalThis.PointerEvent) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null),
    content = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const pointerOwner = usePopupOutsidePointer({
    open,
    trigger,
    content,
    onOutsidePointer,
    onDismiss: () => setOpen(false),
  });
  const choices: WorkoutComparison[] = pace
    ? ["lt", "lte", "gt", "gte"]
    : ["gt", "gte", "lt", "lte"];
  return (
    <PopupPointerOwnerContext.Provider value={pointerOwner}>
      <DropdownMenu.Root modal={false} open={open} onOpenChange={setOpen}>
        <DropdownMenu.Trigger
          ref={trigger}
          className="range-trigger workout-filter-operator"
          disabled={disabled}
          aria-label="Comparison operator"
        >
          <span>{COMPARISONS[value]}</span>
          <span aria-hidden="true">v</span>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            ref={content}
            className="menu-content history-filter-menu workout-comparison-menu"
            align="start"
            sideOffset={4}
            collisionPadding={16}
            collisionBoundary={collisionBoundary}
            onCloseAutoFocus={(event) => {
              if (popupHasForeignFocus(pointerOwner)) event.preventDefault();
            }}
          >
            <DropdownMenu.RadioGroup
              value={value}
              onValueChange={(next) => onChange(next as WorkoutComparison)}
            >
              {choices.map((operator) => (
                <DropdownMenu.RadioItem
                  key={operator}
                  value={operator}
                  className="history-filter-option"
                >
                  {COMPARISONS[operator]}
                  <DropdownMenu.ItemIndicator aria-hidden="true">
                    &#10003;
                  </DropdownMenu.ItemIndicator>
                </DropdownMenu.RadioItem>
              ))}
            </DropdownMenu.RadioGroup>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </PopupPointerOwnerContext.Provider>
  );
}

export function WorkoutColumnFilter({
  column,
  filters,
  extents,
  types,
  preferences,
  direction,
  open,
  onOpenChange,
  onSort,
  onApply,
  mobile = false,
  canRestoreFocus = true,
}: {
  column: WorkoutColumn;
  filters: ColumnFilters;
  extents?: WorkoutList["columnExtents"];
  types: WorkoutType[];
  preferences: Preferences;
  direction?: "asc" | "desc";
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSort: () => void;
  onApply: (filter: string[] | NumericFilter | undefined) => void;
  mobile?: boolean;
  canRestoreFocus?: boolean;
}) {
  const tabActive = useTabActive();
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const pointerSource = useRef<globalThis.PointerEvent | undefined>(undefined);
  const [anchorOffset, setAnchorOffset] = useState(11.2);
  const collisionBoundary =
    trigger.current?.closest<HTMLElement>("[data-app-scroll], .tab-workspace") ?? null;
  const outside = useRef(false);
  const focusPolicy = useRef({ tabActive, canRestoreFocus });
  focusPolicy.current = { tabActive, canRestoreFocus };
  const suppressClick = useRef(false);
  const pressTimer = useRef<number | undefined>(undefined);
  const firstDay = preferences.firstWeekday === "sunday" ? 0 : 1;
  const options =
    column === "date"
      ? Array.from({ length: 7 }, (_, index) => ({
          id: String((index + firstDay) % 7),
          displayName: WEEKDAYS[(index + firstDay) % 7],
        }))
      : types;
  const selection = column === "date" || column === "type";
  const scale = selection ? undefined : numericFilterScale(column, extents, preferences.units);
  const [checked, setChecked] = useState<string[]>([]);
  const [numeric, setNumeric] = useState<NumericFilter>({
    enabled: false,
    operator: "gt",
    value: "0",
  });
  const current = useRef({ filters, options, scale });
  current.current = { filters, options, scale };
  const allChecked = options.every((item) => checked.includes(item.id));
  const title =
    column === "date"
      ? "Show days of week"
      : column === "type"
        ? "Show workout types"
        : `Show ${column === "calories" ? "calorie" : column === "heart-rate" ? "heart rate" : column === "elevation-gain" ? "elevation gain" : column} range`;
  function cancelPress() {
    window.clearTimeout(pressTimer.current);
    pressTimer.current = undefined;
  }
  function openPicker() {
    cancelPress();
    setAnchorOffset((parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) * 0.7);
    outside.current = false;
    const { filters: saved, options: available, scale: limits } = current.current;
    if (column === "date" || column === "type")
      setChecked(saved[column] ?? available.map((item) => item.id));
    else if (limits) {
      const filter = saved[column];
      const sliderValue = filter ? limits.toSlider(filter.value) : limits.defaultValue;
      const pace =
        column === "pace"
          ? {
              value: String(sliderValue),
              unit: preferences.units === "imperial" ? ("s/mi" as const) : ("s/km" as const),
            }
          : undefined;
      setNumeric(
        filter
          ? { ...filter, value: limits.toCanonical(sliderValue), pace }
          : {
              enabled: false,
              operator: column === "pace" ? "lt" : "gt",
              value: limits.toCanonical(limits.defaultValue),
              pace,
            },
      );
    }
    onOpenChange(true);
  }
  const openPickerRef = useRef(openPicker);
  openPickerRef.current = openPicker;
  useEffect(() => {
    const cancel = () => cancelPress();
    window.addEventListener("pointerup", cancel, true);
    window.addEventListener("pointercancel", cancel, true);
    window.addEventListener("blur", cancel);
    window.addEventListener("scroll", cancel, true);
    return () => {
      cancel();
      window.removeEventListener("pointerup", cancel, true);
      window.removeEventListener("pointercancel", cancel, true);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("scroll", cancel, true);
    };
  }, []);
  useEffect(() => {
    if (!tabActive) cancelPress();
  }, [tabActive]);
  const outsidePointer = (event: globalThis.PointerEvent) => {
    pointerSource.current = event;
    outside.current = true;
    cancelPress();
  };
  const pointerOwner = usePopupOutsidePointer({
    open: open && tabActive,
    trigger,
    content: popup,
    onOutsidePointer: outsidePointer,
    onDismiss: () => onOpenChange(false),
  });
  useEffect(() => {
    if (!open || !tabActive) return;
    pointerSource.current = undefined;
    // Observe identity only; the shared hook exclusively owns outside dismissal/consumption.
    const remember = (event: globalThis.PointerEvent) => {
      pointerSource.current = event;
    };
    window.addEventListener("pointerdown", remember, true);
    return () => window.removeEventListener("pointerdown", remember, true);
  }, [open, tabActive]);
  return (
    <PopupPointerOwnerContext.Provider value={pointerOwner}>
      <Popover.Root open={open} onOpenChange={onOpenChange}>
        <Tooltip
          id={`${id}-help`}
          content={HEADER_HELP}
          portal
          multiline
          keyboardFocusOnly
          dismissOnPointerDown
          focusable={false}
          enabled={!open && tabActive}
          className="workout-column-help"
        >
          <Popover.Anchor asChild>
            <button
              ref={trigger}
              type="button"
              className="workout-column-trigger"
              aria-haspopup="dialog"
              aria-expanded={open}
              aria-controls={open ? `${id}-panel` : undefined}
              aria-describedby={open ? undefined : `${id}-help`}
              aria-label={`${WORKOUT_COLUMN_LABELS[column]}${mobile ? " column" : ""}`}
              aria-description={columnFilterEnabled(filters, column) ? "Filter enabled" : undefined}
              onPointerDown={(event) => {
                if (event.button !== 0) return;
                cancelPress();
                suppressClick.current = false;
                event.currentTarget.focus({ preventScroll: true });
                pressTimer.current = window.setTimeout(() => {
                  suppressClick.current = true;
                  openPickerRef.current();
                }, LONG_PRESS_DELAY);
              }}
              onPointerLeave={cancelPress}
              onMouseDown={(event) => {
                if (suppressClick.current) event.preventDefault();
              }}
              onContextMenu={(event) => {
                if (open || pressTimer.current !== undefined) event.preventDefault();
              }}
              onClick={() => {
                if (!suppressClick.current) onSort();
                suppressClick.current = false;
              }}
              onKeyDown={(event) => {
                if (event.altKey || event.ctrlKey || event.metaKey) return;
                if (event.key === " " || event.key === "ArrowDown") {
                  event.preventDefault();
                  suppressClick.current = false;
                  if (!event.repeat) openPicker();
                } else if (event.key === "Tab" || event.key === "Escape" || event.key === "Enter") {
                  cancelPress();
                  suppressClick.current = false;
                }
              }}
            >
              {columnFilterEnabled(filters, column) && (
                <FilterIcon className="workout-filter-indicator" />
              )}
              <span className="column-label">{WORKOUT_COLUMN_LABELS[column]}</span>
              {columnFilterEnabled(filters, column) && (
                <span className="visually-hidden"> (filtered)</span>
              )}
              <SortIndicator direction={direction} />
            </button>
          </Popover.Anchor>
        </Tooltip>
        <Popover.Portal>
          <Popover.Content
            ref={popup}
            id={`${id}-panel`}
            aria-labelledby={`${id}-heading`}
            className={`menu-content checkbox-picker workout-column-menu${selection ? "" : " workout-numeric-menu"}`}
            align="start"
            side="bottom"
            alignOffset={anchorOffset}
            sideOffset={4 + anchorOffset}
            collisionPadding={16}
            collisionBoundary={collisionBoundary}
            onInteractOutside={(event) => {
              const source = event.detail.originalEvent;
              if (source.type === "pointerdown" && source !== pointerSource.current) {
                event.preventDefault();
                return;
              }
              outside.current = true;
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              if (
                !outside.current &&
                focusPolicy.current.tabActive &&
                focusPolicy.current.canRestoreFocus &&
                !popupHasForeignFocus(pointerOwner)
              )
                trigger.current?.focus({ preventScroll: true });
            }}
          >
            <CheckboxPickerHeading
              action={
                <CheckboxPickerHeadingAction
                  help={
                    selection
                      ? allChecked
                        ? "Deselect all"
                        : "Select all"
                      : numeric.enabled
                        ? "Disable filter"
                        : "Enable filter"
                  }
                  label={
                    selection
                      ? allChecked
                        ? "None"
                        : "All"
                      : numeric.enabled
                        ? "Disable"
                        : "Enable"
                  }
                  onClick={() => {
                    if (selection) setChecked(allChecked ? [] : options.map((item) => item.id));
                    else setNumeric((previous) => ({ ...previous, enabled: !previous.enabled }));
                  }}
                />
              }
            >
              <span id={`${id}-heading`}>{title}</span>
            </CheckboxPickerHeading>
            {selection ? (
              <CheckboxPickerOptions
                options={options}
                checked={checked}
                onChange={setChecked}
                adaptive={column === "type"}
              />
            ) : (
              scale && (
                <div className="workout-numeric-controls">
                  <ComparisonSelect
                    collisionBoundary={collisionBoundary}
                    onOutsidePointer={(event) => {
                      if (event.target instanceof Node && !popup.current?.contains(event.target)) {
                        outsidePointer(event);
                        onOpenChange(false);
                      }
                    }}
                    value={numeric.operator}
                    pace={column === "pace"}
                    disabled={!numeric.enabled}
                    onChange={(operator) => setNumeric((previous) => ({ ...previous, operator }))}
                  />
                  <span className="workout-slider-bound">{scale.format(scale.min)}</span>
                  <label className="workout-filter-slider">
                    <span>{scale.format(Number(numeric.value) * scale.factor)}</span>
                    <input
                      type="range"
                      min={scale.min}
                      max={scale.max}
                      step={scale.step}
                      value={Number(numeric.value) * scale.factor}
                      disabled={!numeric.enabled}
                      aria-label={`${WORKOUT_COLUMN_LABELS[column]} threshold`}
                      aria-valuetext={scale.format(Number(numeric.value) * scale.factor)}
                      onChange={(event) => {
                        const sliderValue = Number(event.currentTarget.value);
                        const value = scale.toCanonical(sliderValue);
                        const pace =
                          column === "pace"
                            ? {
                                value: String(sliderValue),
                                unit:
                                  preferences.units === "imperial"
                                    ? ("s/mi" as const)
                                    : ("s/km" as const),
                              }
                            : undefined;
                        setNumeric((previous) => ({ ...previous, value, pace }));
                      }}
                    />
                  </label>
                  <span className="workout-slider-bound">{scale.format(scale.max)}</span>
                </div>
              )
            )}
            <CheckboxPickerActions>
              <button type="button" className="secondary" onClick={() => onOpenChange(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="primary"
                disabled={column === "type" && !options.some((item) => checked.includes(item.id))}
                onClick={() => {
                  onApply(
                    selection
                      ? allChecked
                        ? undefined
                        : checked.filter((id) => options.some((item) => item.id === id))
                      : numeric,
                  );
                  onOpenChange(false);
                }}
              >
                Apply
              </button>
            </CheckboxPickerActions>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </PopupPointerOwnerContext.Provider>
  );
}
