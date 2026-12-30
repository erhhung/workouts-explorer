import * as Popover from "@radix-ui/react-popover";
import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import type { WorkoutType } from "../../common/api";
import {
  CheckboxPickerActions,
  CheckboxPickerHeading,
  CheckboxPickerHeadingAction,
  CheckboxPickerOptions,
} from "../../common/components/CheckboxPicker";
import { FilterIcon } from "../../common/components/FilterIcon";
import { DisclosureChevron } from "../../common/components/DisclosureChevron";
import { Tooltip } from "../../common/components/Tooltip";
import { LONG_PRESS_DELAY } from "../../common/interaction";
import {
  PopupPointerOwnerContext,
  popupHasForeignFocus,
  usePopupOutsidePointer,
} from "../../common/usePopupOutsidePointer";

export type ConsistencyOpenPicker = { id: string; dismiss: () => void };

export function ConsistencyTypeFilter({
  id,
  title,
  expanded,
  active,
  contextKey,
  options,
  selected,
  activePicker,
  onToggle,
  onApply,
}: {
  id: string;
  title: string;
  expanded: boolean;
  active: boolean;
  contextKey: string;
  options: WorkoutType[];
  selected?: string[];
  activePicker: RefObject<ConsistencyOpenPicker | undefined>;
  onToggle: () => void;
  onApply: (ids: string[] | undefined) => void;
}) {
  const button = useRef<HTMLButtonElement>(null),
    anchor = useRef<HTMLSpanElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const aboveOffset = useRef(14);
  const popupAnchor = useRef({
    contextElement: undefined as Element | undefined,
    getBoundingClientRect() {
      const title = anchor.current?.getBoundingClientRect() ?? new DOMRect();
      // Keep the computed upper edge, with a fixed 18px gap at the lower edge.
      return new DOMRect(
        title.left,
        title.top - aboveOffset.current,
        title.width,
        title.height + aboveOffset.current + 18,
      );
    },
  });
  const timer = useRef<number | undefined>(undefined),
    consumed = useRef(false),
    outside = useRef(false);
  const dismissHeaderClick = useRef(false);
  const [open, setOpen] = useState(false),
    [checked, setChecked] = useState<string[]>([]);
  const [availableWidth, setAvailableWidth] = useState(0);
  const current = useRef({ expanded, active, options, selected });
  current.current = { expanded, active, options, selected };
  const optionKey = options.map((item) => `${item.id}:${item.displayName}`).join("|");
  const allChecked = options.every((item) => checked.includes(item.id));
  function cancelPress() {
    window.clearTimeout(timer.current);
    timer.current = undefined;
  }
  function changeOpen(next: boolean) {
    if (next) activePicker.current = { id, dismiss: () => changeOpen(false) };
    else if (activePicker.current?.id === id) activePicker.current = undefined;
    setOpen(next);
  }
  function showPicker() {
    cancelPress();
    const value = current.current;
    if (!value.expanded || !value.active) return;
    const titleBox = anchor.current?.getBoundingClientRect();
    const boundary = button.current
      ?.closest("[data-app-scroll], .tab-workspace")
      ?.getBoundingClientRect();
    const viewportRight =
      (window.visualViewport?.offsetLeft ?? 0) + (window.visualViewport?.width ?? innerWidth);
    setAvailableWidth(
      titleBox
        ? Math.max(
            0,
            Math.min(boundary?.right ?? viewportRight, viewportRight) - titleBox.left - 16,
          )
        : innerWidth - 32,
    );
    const labels = [
      ...(button.current
        ?.closest(".consistency-section")
        ?.querySelectorAll(".consistency-axis-plot > span") ?? []),
    ];
    const topLine = Math.min(
      ...labels.map((node) => {
        const box = node.getBoundingClientRect();
        return box.top + box.height / 2;
      }),
    );
    aboveOffset.current =
      (titleBox && Number.isFinite(topLine) ? Math.max(0, topLine - titleBox.bottom) / 2 : 8) + 6;
    setChecked(value.selected ?? value.options.map((item) => item.id));
    outside.current = false;
    dismissHeaderClick.current = false;
    activePicker.current?.dismiss();
    changeOpen(true);
  }
  const show = useRef(showPicker);
  show.current = showPicker;
  useEffect(() => {
    changeOpen(false);
    cancelPress();
    consumed.current = false;
    dismissHeaderClick.current = false;
  }, [expanded, active, contextKey, optionKey]);
  useEffect(
    () => () => {
      if (activePicker.current?.id === id) activePicker.current = undefined;
    },
    [activePicker, id],
  );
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
  const pointerOwner = usePopupOutsidePointer({
    open: open && expanded && active,
    content: popup,
    trigger: button,
    onOutsidePointer: () => {
      outside.current = true;
      dismissHeaderClick.current = false;
      consumed.current = false;
      cancelPress();
    },
    onDismiss: () => changeOpen(false),
  });
  return (
    <PopupPointerOwnerContext.Provider value={pointerOwner}>
      <Popover.Root open={open && expanded && active} onOpenChange={changeOpen}>
        <Popover.Anchor virtualRef={popupAnchor} />
        <button
          ref={button}
          type="button"
          className="consistency-disclosure"
          aria-expanded={expanded}
          aria-controls={`${id}-body`}
          aria-keyshortcuts={expanded ? "ArrowDown" : undefined}
          onPointerDown={(event) => {
            dismissHeaderClick.current = activePicker.current !== undefined;
            if (dismissHeaderClick.current) {
              consumed.current = false;
              cancelPress();
              return;
            }
            if (!anchor.current?.contains(event.target as Node)) consumed.current = false;
          }}
          onMouseDown={(event) => {
            if (consumed.current) event.preventDefault();
          }}
          onClick={(event) => {
            cancelPress();
            if (consumed.current) {
              event.preventDefault();
              consumed.current = false;
              return;
            }
            if (dismissHeaderClick.current || activePicker.current) {
              event.preventDefault();
              dismissHeaderClick.current = false;
              activePicker.current?.dismiss();
              changeOpen(false);
              return;
            }
            onToggle();
          }}
          onKeyDown={(event) => {
            if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing)
              return;
            if (event.key === "ArrowDown" && expanded && active) {
              event.preventDefault();
              consumed.current = false;
              if (!event.repeat) show.current();
            } else if (["Tab", "Escape", "Enter", " "].includes(event.key)) {
              cancelPress();
              consumed.current = false;
              dismissHeaderClick.current = false;
            }
          }}
        >
          <Tooltip
            content="Click and hold to select workout types"
            portal
            focusable={false}
            keyboardFocusOnly
            dismissOnPointerDown
            enabled={expanded && active && !open}
            className="consistency-title-help"
          >
            <span
              ref={(node) => {
                anchor.current = node;
                popupAnchor.current.contextElement = node ?? undefined;
              }}
              className="consistency-filter-title"
              onPointerDown={(event) => {
                if (event.button !== 0 || !expanded || !active || activePicker.current) return;
                cancelPress();
                consumed.current = false;
                button.current?.focus({ preventScroll: true });
                timer.current = window.setTimeout(() => {
                  consumed.current = true;
                  show.current();
                }, LONG_PRESS_DELAY);
              }}
              onPointerLeave={cancelPress}
              onContextMenu={(event) => {
                if (timer.current !== undefined || open || consumed.current) event.preventDefault();
              }}
            >
              <span>{title}</span>
              {selected !== undefined && (
                <>
                  <FilterIcon className="consistency-filter-indicator" />
                  <span className="visually-hidden"> (filtered)</span>
                </>
              )}
            </span>
          </Tooltip>
          <DisclosureChevron open={expanded} />
        </button>
        <Popover.Portal>
          <Popover.Content
            ref={popup}
            id={`${id}-types`}
            className="menu-content checkbox-picker checkbox-picker--fit-content consistency-type-menu"
            style={{ "--consistency-filter-max-width": `${availableWidth}px` } as CSSProperties}
            aria-labelledby={`${id}-types-heading`}
            align="start"
            side="bottom"
            sideOffset={0}
            collisionPadding={16}
            collisionBoundary={
              button.current?.closest<HTMLElement>("[data-app-scroll], .tab-workspace") ?? undefined
            }
            onInteractOutside={() => {
              outside.current = true;
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              if (activePicker.current && activePicker.current.id !== id) return;
              if (
                !outside.current &&
                current.current.active &&
                current.current.expanded &&
                !popupHasForeignFocus(pointerOwner)
              )
                button.current?.focus({ preventScroll: true });
            }}
          >
            <CheckboxPickerHeading
              action={
                options.length ? (
                  <CheckboxPickerHeadingAction
                    label={allChecked ? "None" : "All"}
                    help={allChecked ? "Deselect all" : "Select all"}
                    onClick={() => setChecked(allChecked ? [] : options.map((item) => item.id))}
                  />
                ) : undefined
              }
            >
              <span id={`${id}-types-heading`}>Aggregate by workout types</span>
            </CheckboxPickerHeading>
            <CheckboxPickerOptions
              options={options}
              checked={checked}
              onChange={setChecked}
              adaptive
            />
            <CheckboxPickerActions>
              <button type="button" className="secondary" onClick={() => changeOpen(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="primary"
                disabled={!options.some((item) => checked.includes(item.id))}
                onClick={() => {
                  onApply(
                    allChecked
                      ? undefined
                      : options.filter((item) => checked.includes(item.id)).map((item) => item.id),
                  );
                  changeOpen(false);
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
