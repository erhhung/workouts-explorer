import * as Popover from "@radix-ui/react-popover";
import { useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import {
  CheckboxPickerActions,
  CheckboxPickerHeading,
} from "../../common/components/CheckboxPicker";
import { TextAction } from "../../common/components/TextAction";
import { Tooltip } from "../../common/components/Tooltip";
import { FIELD_POPUP_OFFSET } from "../../common/popupGeometry";
import {
  PopupPointerOwnerContext,
  popupHasForeignFocus,
  usePopupOutsidePointer,
} from "../../common/usePopupOutsidePointer";
import type { AudienceUser } from "./announcements";

export function AnnouncementAudiencePicker({
  users,
  value,
  onChange,
  disabled,
  fallback,
  validate = false,
  onInvalidChange,
}: {
  users: AudienceUser[];
  value: string[];
  onChange: (value: string[]) => void;
  disabled: boolean;
  fallback: Map<string, string>;
  validate?: boolean;
  onInvalidChange?: (invalid: boolean) => void;
}) {
  const id = useId(),
    field = useRef<HTMLInputElement>(null),
    skipFocus = useRef(false),
    outside = useRef(false);
  const popup = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false),
    [draft, setDraft] = useState<string[]>([]),
    [touched, setTouched] = useState(false);
  const columns = users.length > 5 ? 2 : 1,
    rows = Math.max(1, Math.ceil(users.length / columns));
  const all = users.length > 0 && users.every((user) => draft.includes(user.id));
  const invalid =
    !open &&
    (touched || validate) &&
    (!value.length || value.some((id) => !users.some((user) => user.id === id)));
  const names = new Map([...fallback, ...users.map((user) => [user.id, user.username] as const)]);
  useLayoutEffect(() => onInvalidChange?.(invalid), [invalid, onInvalidChange]);
  function show() {
    if (disabled) return;
    setDraft(value.filter((id) => users.some((user) => user.id === id)));
    outside.current = false;
    setOpen(true);
  }
  const pointerOwner = usePopupOutsidePointer({
    open,
    content: popup,
    trigger: field,
    onOutsidePointer: () => {
      outside.current = true;
    },
    onDismiss: () => setOpen(false),
  });
  return (
    <PopupPointerOwnerContext.Provider value={pointerOwner}>
      <Popover.Root
        open={open}
        onOpenChange={(next) => {
          if (next) show();
          else setOpen(false);
        }}
      >
        <div className="field field--wide">
          <label htmlFor={id}>Selected users</label>
          <Popover.Anchor asChild>
            <span className="select-control">
              <input
                id={id}
                ref={field}
                readOnly
                value={value.map((id) => `@${names.get(id) ?? "unavailable"}`).join(", ")}
                role="combobox"
                aria-label="Selected users"
                aria-haspopup="dialog"
                aria-expanded={open}
                aria-invalid={invalid || undefined}
                disabled={disabled}
                className="announcement-audience-trigger"
                placeholder="Select users"
                onBlur={() => setTouched(true)}
                onFocus={() => {
                  if (skipFocus.current) {
                    skipFocus.current = false;
                    return;
                  }
                  show();
                }}
                onClick={() => {
                  if (!open) show();
                }}
                onKeyDown={(event) => {
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    show();
                  }
                }}
              />
            </span>
          </Popover.Anchor>
        </div>
        {open && (
          <Popover.Portal>
            <Popover.Content
              ref={popup}
              className="menu-content checkbox-picker announcement-audience-menu"
              style={{ "--audience-columns": columns } as CSSProperties}
              align="start"
              sideOffset={FIELD_POPUP_OFFSET}
              collisionPadding={12}
              aria-labelledby={`${id}-heading`}
              onInteractOutside={() => {
                outside.current = true;
              }}
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                if (!outside.current && !popupHasForeignFocus(pointerOwner)) {
                  skipFocus.current = true;
                  field.current?.focus({ preventScroll: true });
                }
              }}
            >
              <CheckboxPickerHeading>
                <span id={`${id}-heading`}>Select users</span>
                <Tooltip
                  content={all ? "Deselect all" : "Select all"}
                  portal
                  focusable={false}
                  keyboardFocusOnly
                  dismissOnPointerDown
                  dismissOnPointerLeave
                >
                  <TextAction
                    disabled={!users.length}
                    onClick={() => setDraft(all ? [] : users.map((user) => user.id))}
                  >
                    {all ? "None" : "All"}
                  </TextAction>
                </Tooltip>
              </CheckboxPickerHeading>
              <div
                className="announcement-audience-options"
                style={{ "--audience-columns": columns, "--audience-rows": rows } as CSSProperties}
              >
                {users.map((user) => (
                  <label className="checkbox-picker-option" key={user.id}>
                    <input
                      type="checkbox"
                      checked={draft.includes(user.id)}
                      onChange={(event) =>
                        setDraft((current) =>
                          event.target.checked
                            ? [...current, user.id]
                            : current.filter((id) => id !== user.id),
                        )
                      }
                    />
                    <Tooltip
                      content={`${user.fullName}\n@${user.username}`}
                      multiline
                      portal
                      focusable={false}
                      className="announcement-audience-name"
                    >
                      <span>{user.fullName}</span>
                    </Tooltip>
                    <span className="checkbox-picker-checkmark" aria-hidden="true">
                      {draft.includes(user.id) ? "\u2713" : ""}
                    </span>
                  </label>
                ))}
              </div>
              {!users.length && <p className="content-state-message">No active users</p>}
              <CheckboxPickerActions>
                <button type="button" className="secondary" onClick={() => setOpen(false)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    onChange(
                      users.filter((user) => draft.includes(user.id)).map((user) => user.id),
                    );
                    setOpen(false);
                  }}
                >
                  Save
                </button>
              </CheckboxPickerActions>
            </Popover.Content>
          </Popover.Portal>
        )}
      </Popover.Root>
    </PopupPointerOwnerContext.Provider>
  );
}
