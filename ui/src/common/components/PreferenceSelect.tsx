import * as Select from "@radix-ui/react-select";
import { useRef, useState } from "react";
import { TriangleIcon } from "./TriangleIcon";
import { popupHasForeignFocus, usePopupOutsidePointer } from "../usePopupOutsidePointer";

export function PreferenceSelect({
  label,
  id,
  name,
  defaultValue,
  options,
  value,
  onValueChange,
  disabled,
  compact = false,
}: {
  label: string;
  id: string;
  name: string;
  defaultValue: string;
  options: Array<{ value: string; label: string }>;
  value?: string;
  onValueChange?: (value: string) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const labelRef = useRef<HTMLLabelElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [height, setHeight] = useState(0);
  const changeOpen = (next: boolean) => {
    if (next) setHeight(trigger.current?.getBoundingClientRect().height ?? 0);
    setOpen(next);
  };
  const pointerOwner = usePopupOutsidePointer({
    open,
    content,
    trigger,
    labels: [labelRef],
    onDismiss: () => changeOpen(false),
  });
  return (
    <div className="field">
      <label
        ref={labelRef}
        id={`${id}-label`}
        htmlFor={id}
        className="preference-select-label"
        data-state={open ? "open" : "closed"}
        onClick={(event) => {
          // Native label forwarding would open again after the popup's outside dismissal.
          event.preventDefault();
          if (!trigger.current || trigger.current.matches(":disabled")) return;
          if (!open) trigger.current.focus({ preventScroll: true });
          changeOpen(!open);
        }}
      >
        {label}
      </label>
      <Select.Root
        name={name}
        defaultValue={defaultValue}
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        open={open}
        onOpenChange={changeOpen}
      >
        <Select.Trigger
          ref={trigger}
          id={id}
          aria-labelledby={`${id}-label`}
          className="preference-select-trigger"
        >
          <Select.Value />
          <Select.Icon
            className={`preference-select-icon${compact ? " preference-select-icon--compact" : ""}`}
            aria-hidden="true"
          >
            v
          </Select.Icon>
        </Select.Trigger>
        <Select.Portal>
          <Select.Content
            ref={content}
            className={`preference-select-content${compact ? " preference-select-content--compact" : ""}`}
            position="popper"
            side="bottom"
            align="start"
            sideOffset={-height}
            collisionPadding={12}
            avoidCollisions={false}
            aria-labelledby={`${id}-label`}
            onCloseAutoFocus={(event) => {
              if (popupHasForeignFocus(pointerOwner)) event.preventDefault();
            }}
            onPointerDownOutside={(event) => {
              // Let the label's completed click own its toggle, for mouse and touch alike.
              const target = event.detail.originalEvent.target;
              if (target instanceof Node && labelRef.current?.contains(target))
                event.preventDefault();
            }}
          >
            <Select.ScrollUpButton
              className="preference-select-scroll"
              aria-label="Scroll options up"
            >
              <TriangleIcon direction="up" />
            </Select.ScrollUpButton>
            <Select.Viewport className="preference-select-options">
              {options.map((option) => (
                <Select.Item
                  key={option.value}
                  value={option.value}
                  className="preference-select-option"
                >
                  <Select.ItemText>{option.label}</Select.ItemText>
                  {!compact && (
                    <Select.ItemIndicator aria-hidden="true">&#10003;</Select.ItemIndicator>
                  )}
                </Select.Item>
              ))}
            </Select.Viewport>
            <Select.ScrollDownButton
              className="preference-select-scroll"
              aria-label="Scroll options down"
            >
              <TriangleIcon direction="down" />
            </Select.ScrollDownButton>
          </Select.Content>
        </Select.Portal>
      </Select.Root>
    </div>
  );
}
