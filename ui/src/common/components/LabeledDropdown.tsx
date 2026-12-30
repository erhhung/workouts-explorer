import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  createContext,
  useContext,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type Ref,
  type RefObject,
} from "react";
import { FIELD_POPUP_OFFSET } from "../popupGeometry";
import { useNavigationPanePopup } from "../navigationPanePopup";
import { useTabActive } from "./RetainedTab";
import {
  PopupPointerOwnerContext,
  popupHasForeignFocus,
  usePopupOutsidePointer,
} from "../usePopupOutsidePointer";

type Anchor = { contextElement?: Element; getBoundingClientRect: () => DOMRect };
const Actions = createContext<((action?: () => void) => void) | null>(null);

export function LabeledDropdown({
  label,
  value,
  children,
  ariaLabel,
  menuLabel = label,
  triggerRef,
  triggerClassName = "",
  contentClassName = "",
  disabled = false,
  modal = true,
  avoidCollisions = false,
  anchorRef,
  onReturnFocus,
  focusCurrentOnPointer = false,
  loop = false,
}: {
  label: string;
  value: ReactNode;
  children: ReactNode;
  ariaLabel?: string;
  menuLabel?: string;
  triggerRef?: Ref<HTMLButtonElement>;
  triggerClassName?: string;
  contentClassName?: string;
  disabled?: boolean;
  modal?: boolean;
  avoidCollisions?: boolean;
  anchorRef?: RefObject<Anchor>;
  onReturnFocus?: () => void;
  focusCurrentOnPointer?: boolean;
  loop?: boolean;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const active = useTabActive();
  const [open, setOpen] = useState(false);
  const [openSession, setOpenSession] = useState(0);
  const latestSession = useRef(0);
  const { visible, popupRef, onPopupPointerDownOutside } = useNavigationPanePopup<HTMLDivElement>(
    () => setOpen(false),
  );
  const enabled = active && visible && !disabled;
  const [anchor, setAnchor] = useState({
    inline: 0,
    block: 0,
    width: undefined as number | undefined,
  });
  const keyboard = useRef(false);
  const entering = useRef(false);
  const interrupted = useRef(false);
  const pending = useRef<(() => void) | undefined>(undefined);
  const mounted = useRef(false);
  const current = useRef({ enabled, onReturnFocus });
  current.current = { enabled, onReturnFocus };
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useImperativeHandle(triggerRef, () => trigger.current!, [triggerRef]);
  const measureAnchor = () => {
    if (!anchorRef?.current || !trigger.current) return;
    const row = anchorRef.current.getBoundingClientRect();
    const button = trigger.current.getBoundingClientRect();
    const next = {
      inline: row.left - button.left,
      block: row.bottom - button.bottom,
      width: row.width,
    };
    setAnchor((old) =>
      old.inline === next.inline && old.block === next.block && old.width === next.width
        ? old
        : next,
    );
  };
  const changeOpen = (next: boolean) => {
    entering.current = next;
    if (next) {
      setOpenSession(++latestSession.current);
      interrupted.current = false;
      pending.current = undefined;
      measureAnchor();
    }
    setOpen(next);
  };
  const revealFocusedChoice = () => {
    const menu = content.current;
    const choice = menu?.querySelector<HTMLElement>(
      '[data-framed-current="true"]:not([data-disabled]):not([aria-disabled="true"])',
    );
    if (!menu || !choice || choice !== menu.ownerDocument.activeElement) return;
    const frame = menu.getBoundingClientRect(),
      item = choice.getBoundingClientRect();
    if (item.top < frame.top) menu.scrollTop -= frame.top - item.top;
    else if (item.bottom > frame.bottom) menu.scrollTop += item.bottom - frame.bottom;
  };
  const pointerOwner = usePopupOutsidePointer({
    open: enabled && open,
    content,
    trigger,
    onOutsidePointer: onPopupPointerDownOutside,
    onDismiss: () => changeOpen(false),
  });
  useLayoutEffect(() => {
    if (!enabled) {
      interrupted.current = true;
      pending.current = undefined;
      entering.current = false;
      setOpen(false);
    }
  }, [enabled]);
  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      measureAnchor();
      revealFocusedChoice();
    };
    update();
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(update);
    if (anchorRef?.current.contextElement) observer?.observe(anchorRef.current.contextElement);
    if (anchorRef && trigger.current) observer?.observe(trigger.current);
    if (content.current) observer?.observe(content.current);
    window.addEventListener("resize", update);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [open, anchorRef]);

  return (
    <PopupPointerOwnerContext.Provider value={pointerOwner}>
      <Actions.Provider
        value={(action) => {
          pending.current = action;
        }}
      >
        <DropdownMenu.Root modal={modal} open={enabled && open} onOpenChange={changeOpen}>
          <DropdownMenu.Trigger
            ref={trigger}
            className={`range-trigger labeled-dropdown-trigger${triggerClassName ? ` ${triggerClassName}` : ""}`}
            disabled={disabled}
            aria-label={ariaLabel}
            aria-labelledby={ariaLabel ? undefined : `${id}-label ${id}-value`}
            onPointerDown={() => {
              keyboard.current = false;
            }}
            onKeyDown={(event) => {
              keyboard.current = true;
              if (event.key === "ArrowUp" && enabled) {
                event.preventDefault();
                changeOpen(true);
              }
            }}
          >
            <span id={`${id}-label`} className="labeled-dropdown-label">
              {label}
            </span>
            <strong id={`${id}-value`}>{value}</strong>
            <span className="preference-select-icon" aria-hidden="true">
              v
            </span>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              ref={(node) => {
                content.current = node;
                popupRef(node);
              }}
              className={`menu-content labeled-dropdown-content${contentClassName ? ` ${contentClassName}` : ""}`}
              aria-label={menuLabel}
              aria-labelledby={undefined}
              align="start"
              alignOffset={anchor.inline}
              sideOffset={FIELD_POPUP_OFFSET + anchor.block}
              avoidCollisions={avoidCollisions}
              collisionPadding={12}
              loop={loop}
              style={
                {
                  "--labeled-dropdown-anchor-width":
                    anchor.width === undefined ? undefined : `${anchor.width}px`,
                } as CSSProperties
              }
              onFocus={(event) => {
                if (event.target !== event.currentTarget || !entering.current) return;
                entering.current = false;
                if (!keyboard.current && !focusCurrentOnPointer) return;
                const choice = content.current?.querySelector<HTMLElement>(
                  '[data-framed-current="true"]:not([data-disabled]):not([aria-disabled="true"])',
                );
                if (choice) {
                  event.preventDefault();
                  choice.focus({ preventScroll: true });
                  revealFocusedChoice();
                }
              }}
              onPointerDownOutside={(event) => {
                if (modal) onPopupPointerDownOutside?.(event.detail.originalEvent);
              }}
              onCloseAutoFocus={(event) => {
                // A new popup can open before the old primitive releases its focus scope.
                if (openSession !== latestSession.current) {
                  event.preventDefault();
                  return;
                }
                const action = pending.current;
                pending.current = undefined;
                if (!action && popupHasForeignFocus(pointerOwner)) {
                  event.preventDefault();
                  return;
                }
                if (interrupted.current || !current.current.enabled) {
                  event.preventDefault();
                  return;
                }
                if (!mounted.current) {
                  event.preventDefault();
                  current.current.onReturnFocus?.();
                  return;
                }
                // Finish the primitive's focus-trap lifecycle before routing or opening
                // a nested dialog. Section adapters can restore into a wider pane/rail.
                if (action || current.current.onReturnFocus) {
                  event.preventDefault();
                  if (current.current.onReturnFocus) current.current.onReturnFocus();
                  else trigger.current?.focus({ preventScroll: true });
                  action?.();
                }
              }}
            >
              {children}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </Actions.Provider>
    </PopupPointerOwnerContext.Provider>
  );
}

export function LabeledDropdownItem({
  children,
  current = false,
  currentPage = false,
  disabled,
  onSelect,
  indicator = true,
  indicatorLabel,
  className = "",
  radioValue,
  textValue,
}: {
  children: ReactNode;
  current?: boolean;
  currentPage?: boolean;
  disabled?: boolean;
  onSelect?: () => void;
  indicator?: boolean;
  indicatorLabel?: string;
  className?: string;
  radioValue?: string;
  textValue?: string;
}) {
  const choose = useContext(Actions);
  if (!choose) throw new Error("LabeledDropdownItem requires a LabeledDropdown");
  const props = {
    disabled,
    textValue,
    className: `labeled-dropdown-item${className ? ` ${className}` : ""}`,
    "aria-current": current ? (currentPage ? ("page" as const) : ("true" as const)) : undefined,
    "data-framed-current": current || undefined,
    onSelect: () => choose(onSelect),
  };
  const contents = (
    <>
      {children}
      {current && indicator && (
        <span aria-label={indicatorLabel} aria-hidden={indicatorLabel ? undefined : true}>
          &#10003;
        </span>
      )}
    </>
  );
  return radioValue === undefined ? (
    <DropdownMenu.Item {...props} data-state={current ? "checked" : "unchecked"}>
      {contents}
    </DropdownMenu.Item>
  ) : (
    <DropdownMenu.RadioItem {...props} value={radioValue}>
      {contents}
    </DropdownMenu.RadioItem>
  );
}

export function LabeledDropdownEditor({ children }: { children: ReactNode }) {
  return (
    <div
      onKeyDown={(event) => {
        // Let the editor handle text/caret keys before the menu's typeahead handler.
        // Escape still belongs to the popup; native defaults are never prevented.
        if (event.key !== "Escape") event.stopPropagation();
      }}
    >
      {children}
    </div>
  );
}
