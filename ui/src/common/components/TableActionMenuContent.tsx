import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  type ComponentPropsWithRef,
  type ComponentPropsWithoutRef,
  type Ref,
} from "react";
import {
  PopupPointerOwnerContext,
  popupHasForeignFocus,
  usePopupOutsidePointer,
} from "../usePopupOutsidePointer";

const collisionPadding = { left: 1, top: 5, bottom: 5 };

// Card also covers non-table action bars, such as phone card-list bulk controls.
export type TableActionMenuSurface = "table" | "card";

const Ownership = createContext<{
  trigger: Ref<HTMLButtonElement>;
  content: Ref<HTMLDivElement>;
  hasForeignFocus: () => boolean;
} | null>(null);

function assignRef<T>(ref: Ref<T> | undefined, node: T | null) {
  if (typeof ref === "function") ref(node);
  else if (ref) ref.current = node;
}

// The controlled root owns dismissal, including the interval before async actions are ready.
export function TableActionMenuRoot({
  open,
  onOpenChange,
  pendingOpen = false,
  children,
  ...props
}: Omit<ComponentPropsWithoutRef<typeof DropdownMenu.Root>, "open" | "onOpenChange"> & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pendingOpen?: boolean;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const pointerOwner = usePopupOutsidePointer({
    open: open || pendingOpen,
    trigger,
    content,
    onDismiss: () => onOpenChange(false),
  });
  const changeOpen = useRef(onOpenChange);
  changeOpen.current = onOpenChange;
  useLayoutEffect(() => {
    if (!pendingOpen || open) return;
    // A newer dialog/editor owns its focus and gestures; discard the obsolete preparation.
    const cancelOnFocus = () => {
      if (popupHasForeignFocus(pointerOwner)) changeOpen.current(false);
    };
    const document = trigger.current?.ownerDocument;
    document?.addEventListener("focusin", cancelOnFocus);
    return () => document?.removeEventListener("focusin", cancelOnFocus);
  }, [open, pendingOpen, pointerOwner]);
  return (
    <PopupPointerOwnerContext.Provider value={pointerOwner}>
      <Ownership.Provider
        value={{ trigger, content, hasForeignFocus: () => popupHasForeignFocus(pointerOwner) }}
      >
        <DropdownMenu.Root {...props} open={open} onOpenChange={onOpenChange}>
          {children}
        </DropdownMenu.Root>
      </Ownership.Provider>
    </PopupPointerOwnerContext.Provider>
  );
}

export function TableActionMenuTrigger({
  ref,
  ...props
}: ComponentPropsWithRef<typeof DropdownMenu.Trigger>) {
  const ownership = useContext(Ownership);
  return (
    <DropdownMenu.Trigger
      {...props}
      ref={(node) => {
        assignRef(ownership?.trigger, node);
        assignRef(ref, node);
      }}
    />
  );
}

export function TableActionMenuContent({
  className = "",
  surface = "table",
  ref,
  onCloseAutoFocus,
  ...props
}: ComponentPropsWithRef<typeof DropdownMenu.Content> & { surface?: TableActionMenuSurface }) {
  const ownership = useContext(Ownership);
  return (
    <DropdownMenu.Content
      align="end"
      sideOffset={6}
      collisionPadding={collisionPadding}
      {...props}
      ref={(node) => {
        assignRef(ownership?.content, node);
        assignRef(ref, node);
      }}
      onCloseAutoFocus={(event) => {
        if (ownership?.hasForeignFocus()) event.preventDefault();
        else onCloseAutoFocus?.(event);
      }}
      data-menu-surface={surface}
      className={`menu-content table-action-menu${className ? ` ${className}` : ""}`}
    />
  );
}
