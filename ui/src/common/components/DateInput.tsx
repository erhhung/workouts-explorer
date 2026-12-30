import * as Popover from "@radix-ui/react-popover";
import {
  forwardRef,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type InputHTMLAttributes,
} from "react";
import { formatDateEntry, parseDateEntry } from "../date";
import { FIELD_POPUP_OFFSET } from "../popupGeometry";
import {
  PopupPointerOwnerContext,
  popupHasForeignFocus,
  usePopupOutsidePointer,
} from "../usePopupOutsidePointer";
import { DateCalendar, type DateCalendarHandle } from "./DateCalendar";
import { useDateFormat } from "./DateFormat";
import { Tooltip } from "./Tooltip";

export const DateInput = forwardRef<
  HTMLInputElement,
  Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & {
    onValidityChange?: (valid: boolean) => void;
    calendarMatchField?: boolean;
  }
>(function DateInput({ onValidityChange, calendarMatchField, ...props }, forwardedRef) {
  const input = useRef<HTMLInputElement>(null);
  const canonical = useRef<HTMLInputElement>(null);
  const calendar = useRef<DateCalendarHandle>(null);
  const popup = useRef<HTMLDivElement>(null);
  const calendarButton = useRef<HTMLButtonElement>(null);
  const calendarHadFocus = useRef(false);
  const calendarId = useId();
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [activeDateId, setActiveDateId] = useState<string>();
  const order = useDateFormat();
  const [text, setText] = useState(() =>
    formatDateEntry(String(props.value ?? props.defaultValue ?? ""), order),
  );
  const [invalid, setInvalid] = useState(false);
  useImperativeHandle(forwardedRef, () => input.current!);
  const unavailable = Boolean(props.disabled || props.readOnly);
  useLayoutEffect(() => {
    if (unavailable) setCalendarOpen(false);
  }, [unavailable]);
  useLayoutEffect(() => {
    if (!canonical.current) return;
    if (props.value !== undefined) canonical.current.value = String(props.value);
    setText(formatDateEntry(canonical.current.value, order));
    setInvalid(false);
  }, [order, props.value]);
  useLayoutEffect(() => {
    const valid =
      props.disabled ||
      canonical.current?.matches(":disabled") ||
      ((!text.trim() ? !props.required : Boolean(parseDateEntry(text, order))) &&
        Boolean(canonical.current?.validity.valid));
    onValidityChange?.(Boolean(valid));
  }, [
    text,
    order,
    props.min,
    props.max,
    props.step,
    props.required,
    props.disabled,
    props.readOnly,
    onValidityChange,
  ]);
  function acceptCanonicalValue() {
    if (!canonical.current) return;
    const value = formatDateEntry(canonical.current.value, order);
    // Range completion runs during focus transfer, before React flushes state.
    if (input.current) input.current.value = value;
    setText(value);
    setInvalid(!canonical.current.validity.valid);
  }
  function openCalendar() {
    const field = input.current;
    if (!field || unavailable || field.matches(":disabled")) return;
    calendarHadFocus.current = false;
    field.focus({ preventScroll: true });
    setCalendarOpen(true);
  }
  function chooseDate(value: string) {
    const field = input.current,
      native = canonical.current;
    if (!field || !native || unavailable || field.matches(":disabled")) return;
    // Use the backing input's native setter so React observes one canonical change.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(native, value);
    native.dispatchEvent(new Event("input", { bubbles: true }));
    native.dispatchEvent(new Event("change", { bubbles: true }));
    acceptCanonicalValue();
    setCalendarOpen(false);
    field.focus({ preventScroll: true });
  }
  const pointerOwner = usePopupOutsidePointer({
    open: calendarOpen && !unavailable,
    content: popup,
    trigger: calendarButton,
    labels: [input, ...Array.from(input.current?.labels ?? [], (label) => ({ current: label }))],
    onOutsidePointer: () => {
      calendarHadFocus.current = false;
    },
    onDismiss: () => setCalendarOpen(false),
  });
  return (
    <PopupPointerOwnerContext.Provider value={pointerOwner}>
      <Popover.Root
        open={calendarOpen && !unavailable}
        onOpenChange={(open) => {
          if (open) openCalendar();
          else setCalendarOpen(false);
        }}
      >
        <Popover.Anchor asChild>
          <span className="date-input-control">
            <input
              {...props}
              type="text"
              name={undefined}
              defaultValue={undefined}
              value={text}
              inputMode="numeric"
              placeholder={order}
              autoComplete="off"
              role="combobox"
              aria-haspopup="grid"
              aria-expanded={calendarOpen && !unavailable}
              aria-controls={calendarOpen && !unavailable ? calendarId : undefined}
              aria-activedescendant={calendarOpen && !unavailable ? activeDateId : undefined}
              aria-describedby={
                [
                  props["aria-describedby"],
                  calendarOpen && !unavailable ? `${calendarId}-help` : undefined,
                ]
                  .filter(Boolean)
                  .join(" ") || undefined
              }
              data-date-entry=""
              data-date-order={order}
              data-unfocused-shortcuts=""
              aria-invalid={props["aria-invalid"] ?? (invalid || undefined)}
              ref={input}
              onFocus={(event) => {
                event.currentTarget.select();
                props.onFocus?.(event);
              }}
              onChange={(event) => {
                const value = event.currentTarget.value;
                setText(value);
                const iso = parseDateEntry(value, order);
                if (canonical.current) canonical.current.value = iso;
                setInvalid((Boolean(value.trim()) && !iso) || !canonical.current?.validity.valid);
                props.onChange?.(event);
              }}
              onBlur={(event) => {
                const iso = parseDateEntry(event.currentTarget.value, order);
                if (canonical.current) canonical.current.value = iso;
                setInvalid(
                  (Boolean(event.currentTarget.value.trim()) && !iso) ||
                    !canonical.current?.validity.valid,
                );
                if (iso) setText(formatDateEntry(iso, order));
                props.onBlur?.(event);
              }}
              onKeyDown={(event) => {
                props.onKeyDown?.(event);
                if (calendarOpen) {
                  calendar.current?.handleKeyDown(event);
                }
                if (
                  !event.defaultPrevented &&
                  event.altKey &&
                  !event.ctrlKey &&
                  !event.metaKey &&
                  event.key === "ArrowDown"
                ) {
                  event.preventDefault();
                  openCalendar();
                }
              }}
            />
            <input
              type="date"
              className="date-input-native"
              ref={canonical}
              data-date-canonical=""
              name={props.name}
              id={props.id ? `${props.id}-native` : undefined}
              defaultValue={props.defaultValue}
              value={props.value}
              min={props.min}
              max={props.max}
              step={props.step}
              required={props.required}
              disabled={props.disabled}
              readOnly={props.readOnly}
              tabIndex={-1}
              aria-hidden="true"
              onInput={acceptCanonicalValue}
              onChange={(event) => {
                acceptCanonicalValue();
                props.onChange?.(event);
                input.current?.focus({ preventScroll: true });
              }}
            />
            <Tooltip
              content="Show calendar picker"
              bubbleAriaLive="off"
              className="date-input-calendar"
              focusable={false}
              keyboardFocusOnly
              dismissOnPointerDown
              enabled={!unavailable}
            >
              <Popover.Trigger asChild>
                <button
                  ref={calendarButton}
                  type="button"
                  className="date-input-calendar-trigger"
                  aria-label="Show calendar picker"
                  aria-haspopup="grid"
                  aria-controls={calendarId}
                  tabIndex={-1}
                  disabled={unavailable}
                  onMouseDown={(event) => event.preventDefault()}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <rect x="4" y="5" width="16" height="16" rx="2" />
                    <path d="M8 3v4m8-4v4M4 10h16m-11 4h2m2 0h2m-6 3h2" />
                  </svg>
                </button>
              </Popover.Trigger>
            </Tooltip>
          </span>
        </Popover.Anchor>
        {calendarOpen && !unavailable && (
          <Popover.Portal>
            <Popover.Content
              ref={popup}
              role="presentation"
              className={`menu-content date-calendar-popover${calendarMatchField ? " date-calendar-popover--field" : ""}`}
              data-date-calendar=""
              side="bottom"
              align="end"
              sideOffset={FIELD_POPUP_OFFSET}
              collisionPadding={8}
              onOpenAutoFocus={(event) => event.preventDefault()}
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                if (calendarHadFocus.current && !popupHasForeignFocus(pointerOwner))
                  input.current?.focus({ preventScroll: true });
                calendarHadFocus.current = false;
              }}
              onFocusCapture={() => {
                calendarHadFocus.current = true;
              }}
              onInteractOutside={() => {
                calendarHadFocus.current = false;
              }}
              onMouseDown={(event) => event.preventDefault()}
              onKeyDown={(event) => calendar.current?.handleKeyDown(event)}
            >
              <DateCalendar
                ref={calendar}
                id={calendarId}
                value={parseDateEntry(text, order)}
                min={props.min}
                max={props.max}
                step={props.step}
                stepBase={String(props.value ?? props.defaultValue ?? "")}
                onChoose={chooseDate}
                onClose={() => setCalendarOpen(false)}
                onActiveChange={setActiveDateId}
              />
            </Popover.Content>
          </Popover.Portal>
        )}
      </Popover.Root>
    </PopupPointerOwnerContext.Provider>
  );
});
