import {
  forwardRef,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from "react";
import { Tooltip } from "./Tooltip";
import { checkboxColumns } from "../checkboxPicker";
import { installCheckboxPickerTouch } from "../checkboxPickerTouch";

export const CheckboxPickerOptionList = forwardRef<HTMLDivElement, ComponentPropsWithoutRef<"div">>(
  function CheckboxPickerOptionList({ className = "", ...props }, ref) {
    const list = useRef<HTMLDivElement>(null);
    useImperativeHandle(ref, () => list.current!, []);
    useLayoutEffect(() => {
      if (list.current) return installCheckboxPickerTouch(list.current);
    }, []);
    return (
      <div
        {...props}
        ref={list}
        className={`checkbox-picker-options${className ? ` ${className}` : ""}`}
      />
    );
  },
);

export function CheckboxPickerOptions({
  options,
  checked,
  onChange,
  adaptive = false,
}: {
  options: readonly { id: string; displayName: string }[];
  checked: string[];
  onChange: (ids: string[]) => void;
  adaptive?: boolean;
}) {
  const list = useRef<HTMLDivElement>(null),
    heightProbe = useRef<HTMLSpanElement>(null);
  const [maxRows, setMaxRows] = useState(8);
  const capacity = useRef(8);
  const focus = useRef<{ id: string; node: HTMLInputElement } | undefined>(undefined);
  const optionKey = options.map((item) => `${item.id}:${item.displayName}`).join("|");
  useLayoutEffect(() => {
    const target = list.current,
      menu = target?.closest<HTMLElement>(".checkbox-picker");
    if (!adaptive || !target || !menu) return;
    let frame = 0;
    const height = (node: Element) => {
      const style = getComputedStyle(node);
      return (
        (parseFloat(style.height) || 0) +
        (parseFloat(style.marginTop) || 0) +
        (parseFloat(style.marginBottom) || 0)
      );
    };
    const measure = () => {
      const row = target.querySelector(".checkbox-picker-option");
      if (!row || !heightProbe.current) return;
      const rowHeight = height(row),
        optionsLimit = height(heightProbe.current),
        style = getComputedStyle(menu);
      const menuLimit = parseFloat(style.maxHeight);
      if (!(rowHeight > 0 && optionsLimit > 0 && menuLimit > 0)) return;
      const chrome =
        [...menu.children]
          .filter((child) => child !== target)
          .reduce((total, child) => total + height(child), 0) +
        (parseFloat(style.paddingTop) || 0) +
        (parseFloat(style.paddingBottom) || 0) +
        (parseFloat(style.borderTopWidth) || 0) +
        (parseFloat(style.borderBottomWidth) || 0);
      const listStyle = getComputedStyle(target);
      const scrollbar = Math.max(
        0,
        target.offsetHeight -
          target.clientHeight -
          (parseFloat(listStyle.borderTopWidth) || 0) -
          (parseFloat(listStyle.borderBottomWidth) || 0),
      );
      // Use the potential height budget so extra columns can disappear when space returns.
      const rows = Math.max(
        1,
        Math.min(
          8,
          Math.floor((Math.min(optionsLimit, menuLimit - chrome) - scrollbar) / rowHeight),
        ),
      );
      if (rows === capacity.current) return;
      const active = document.activeElement;
      if (active instanceof HTMLInputElement && target.contains(active) && active.dataset.optionId)
        focus.current = { id: active.dataset.optionId, node: active };
      capacity.current = rows;
      setMaxRows(rows);
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    const resize = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(schedule);
    resize?.observe(target);
    resize?.observe(menu);
    for (const child of menu.children) if (child !== target) resize?.observe(child);
    const wrapper = menu.closest("[data-radix-popper-content-wrapper]");
    const mutation = new MutationObserver(schedule);
    if (wrapper) mutation.observe(wrapper, { attributes: true, attributeFilter: ["style"] });
    window.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("resize", schedule);
    document.fonts?.addEventListener("loadingdone", schedule);
    measure();
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      resize?.disconnect();
      mutation.disconnect();
      window.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
      document.fonts?.removeEventListener("loadingdone", schedule);
    };
  }, [adaptive, optionKey]);
  useLayoutEffect(() => {
    const previous = focus.current;
    focus.current = undefined;
    if (
      previous &&
      (document.activeElement === previous.node || document.activeElement === document.body)
    )
      [...(list.current?.querySelectorAll<HTMLInputElement>("input[data-option-id]") ?? [])]
        .find((input) => input.dataset.optionId === previous.id)
        ?.focus({ preventScroll: true });
  }, [maxRows]);
  return (
    <CheckboxPickerOptionList ref={list} className="checkbox-picker-columns">
      {adaptive && (
        <span className="checkbox-picker-height-probe" aria-hidden="true">
          <span ref={heightProbe} />
        </span>
      )}
      {checkboxColumns(options, adaptive ? maxRows : 8).map((items, index) => (
        <div className="checkbox-picker-column" key={index}>
          {items.map((item) => (
            <label className="checkbox-picker-option" key={item.id}>
              <input
                type="checkbox"
                data-option-id={item.id}
                checked={checked.includes(item.id)}
                onChange={(event) =>
                  onChange(
                    event.currentTarget.checked
                      ? [...checked, item.id]
                      : checked.filter((id) => id !== item.id),
                  )
                }
              />
              <span>{item.displayName}</span>
              <span className="checkbox-picker-checkmark" aria-hidden="true">
                {checked.includes(item.id) && <>&#10003;</>}
              </span>
            </label>
          ))}
        </div>
      ))}
      {!options.length && (
        <p className="checkbox-picker-no-options">No workout types in this range.</p>
      )}
    </CheckboxPickerOptionList>
  );
}

export function CheckboxPickerHeading({
  className = "",
  action,
  children,
  ...props
}: ComponentPropsWithoutRef<"div"> & { action?: ReactNode }) {
  return (
    <div
      {...props}
      className={`checkbox-picker-heading${action ? " checkbox-picker-heading--with-action" : ""}${className ? ` ${className}` : ""}`}
    >
      {children}
      {action}
    </div>
  );
}

export function CheckboxPickerHeadingAction({
  label,
  help,
  onClick,
}: {
  label: string;
  help: string;
  onClick: () => void;
}) {
  return (
    <Tooltip
      content={help}
      portal
      focusable={false}
      keyboardFocusOnly
      dismissOnPointerDown
      dismissOnPointerLeave
    >
      <button type="button" className="text-action" onClick={onClick}>
        {label}
      </button>
    </Tooltip>
  );
}

export function CheckboxPickerActions({
  className = "",
  ...props
}: ComponentPropsWithoutRef<"div">) {
  return (
    <div {...props} className={`checkbox-picker-actions${className ? ` ${className}` : ""}`} />
  );
}
