import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { describe, expect, test, vi } from "vitest";
import { DateFormatProvider } from "./DateFormat";
import { DateInput } from "./DateInput";
import * as Dialog from "./Dialog";
const pickerInput = (input: HTMLElement) =>
  input.closest(".date-input-control")!.querySelector<HTMLInputElement>("[data-date-canonical]")!;

describe("shared date input", () => {
  function pointer(target: HTMLElement, type: string, kind: string, id = 1) {
    const event = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: 100,
      clientY: 100,
    });
    Object.defineProperties(event, {
      pointerType: { value: kind },
      pointerId: { value: id },
      isPrimary: { value: true },
    });
    fireEvent(target, event);
    return event;
  }

  test.each(["mouse", "touch", "pen"])(
    "outside %s dismissal blocks the underlying hold, submit and retargeted click, then allows a fresh press",
    async (kind) => {
      const submit = vi.fn((event) => event.preventDefault()),
        pressed = vi.fn(),
        held = vi.fn(),
        changed = vi.fn();
      let timer: number | undefined;
      render(
        <form onSubmit={submit}>
          <DateInput aria-label="Date" defaultValue="2026-11-27" onChange={changed} />
          <button
            type="submit"
            onPointerDown={() => {
              pressed();
              timer = window.setTimeout(held, 500);
            }}
            onPointerUp={() => window.clearTimeout(timer)}
          >
            Save date
          </button>
        </form>,
      );
      const field = screen.getByRole("combobox", { name: "Date" }),
        trigger = screen.getByRole("button", { name: "Show calendar picker" }),
        save = screen.getByRole("button", { name: "Save date" });
      await userEvent.click(trigger);
      vi.useFakeTimers();
      try {
        expect(pointer(save, "pointerdown", kind).defaultPrevented).toBe(true);
        act(() => vi.advanceTimersByTime(501));
        pointer(save, "pointerup", kind);
        fireEvent.mouseDown(trigger);
        fireEvent.mouseUp(trigger);
        fireEvent.click(trigger, { detail: 1 });
        expect(screen.queryByRole("grid")).toBeNull();
        expect(pressed).not.toHaveBeenCalled();
        expect(held).not.toHaveBeenCalled();
        expect(submit).not.toHaveBeenCalled();
        expect(changed).not.toHaveBeenCalled();
        expect(field).toHaveValue("11/27/2026");
        expect(pointer(save, "pointerdown", kind, 2).defaultPrevented).toBe(false);
        pointer(save, "pointerup", kind, 2);
        fireEvent.click(save, { detail: 1 });
        expect(pressed).toHaveBeenCalledOnce();
        expect(submit).toHaveBeenCalledOnce();
        expect(held).not.toHaveBeenCalled();
      } finally {
        window.clearTimeout(timer);
        vi.useRealTimers();
      }
    },
  );

  test("the open calendar leaves its native date text and external label editable and selectable", async () => {
    render(
      <>
        <label htmlFor="date">Date</label>
        <DateInput id="date" defaultValue="2026-11-27" />
      </>,
    );
    const field = screen.getByRole("combobox", { name: "Date" }) as HTMLInputElement;
    await userEvent.click(screen.getByRole("button", { name: "Show calendar picker" }));
    expect(pointer(field, "pointerdown", "touch").defaultPrevented).toBe(false);
    pointer(field, "pointerup", "touch");
    await userEvent.click(screen.getByText("Date", { selector: "label" }));
    expect(field).toHaveFocus();
    field.setSelectionRange(0, 2);
    expect(field.selectionStart).toBe(0);
    expect(field.selectionEnd).toBe(2);
    expect(fireEvent.copy(field)).toBe(true);
    await userEvent.keyboard("{Control>}a{/Control}11/28/2026");
    expect(field).toHaveValue("11/28/2026");
    expect(pickerInput(field)).toHaveValue("2026-11-28");
  });

  test("a true outside editor retains its native focus and selection while dismissing the calendar", async () => {
    render(
      <>
        <DateInput aria-label="Date" />
        <input aria-label="Notes" defaultValue="Native notes" />
      </>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Show calendar picker" }));
    const notes = screen.getByRole("textbox", { name: "Notes" }) as HTMLInputElement;
    await userEvent.click(notes);
    expect(screen.queryByRole("grid")).toBeNull();
    expect(notes).toHaveFocus();
    notes.setSelectionRange(0, 6);
    expect(notes.selectionStart).toBe(0);
    expect(notes.selectionEnd).toBe(6);
    await userEvent.keyboard("Edited");
    expect(notes).toHaveValue("Edited notes");
  });

  test("an independent newer modal owns its controls rather than the older calendar", async () => {
    const action = vi.fn();
    const tree = (modal: boolean) => (
      <>
        <DateInput aria-label="Date" />
        <Dialog.Root open={modal}>
          <Dialog.Portal>
            <Dialog.Overlay />
            <Dialog.Content
              aria-describedby={undefined}
              onOpenAutoFocus={(event) => event.preventDefault()}
            >
              <Dialog.Title>Independent editor</Dialog.Title>
              <button onClick={action}>Independent action</button>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </>
    );
    const view = render(tree(false));
    await userEvent.click(screen.getByRole("button", { name: "Show calendar picker" }));
    view.rerender(tree(true));
    const target = screen.getByRole("button", { name: "Independent action" });
    expect(pointer(target, "pointerdown", "pen").defaultPrevented).toBe(false);
    pointer(target, "pointerup", "pen");
    fireEvent.click(target, { detail: 1 });
    await waitFor(() => expect(action).toHaveBeenCalledOnce());
    expect(screen.getByRole("dialog", { name: "Independent editor" })).toBeInTheDocument();
  });

  test.each([
    [
      "monday",
      ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
      "Monday, October 26, 2026",
      "Monday, November 23, 2026",
      "Sunday, November 29, 2026",
    ],
    [
      "sunday",
      ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
      "Sunday, November 1, 2026",
      "Sunday, November 22, 2026",
      "Saturday, November 28, 2026",
    ],
  ] as const)(
    "uses the preferred %s week for headers, grid alignment and Home/End",
    async (firstWeekday, headers, firstDay, home, end) => {
      render(
        <DateFormatProvider firstWeekday={firstWeekday}>
          <DateInput aria-label="Date" defaultValue="2026-11-27" />
        </DateFormatProvider>,
      );
      const field = screen.getByLabelText("Date");
      field.focus();
      await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
      expect(
        screen.getAllByRole("columnheader").map((node) => node.getAttribute("aria-label")),
      ).toEqual(headers);
      expect(screen.getAllByRole("gridcell")[0]).toHaveAttribute("aria-label", firstDay);
      await userEvent.keyboard("{Home}");
      expect(document.getElementById(field.getAttribute("aria-activedescendant")!)).toHaveAttribute(
        "aria-label",
        home,
      );
      await userEvent.keyboard("{End}");
      expect(document.getElementById(field.getAttribute("aria-activedescendant")!)).toHaveAttribute(
        "aria-label",
        end,
      );
    },
  );
  test("updates an open calendar when the first-weekday preference changes", async () => {
    const view = render(
      <DateFormatProvider firstWeekday="monday">
        <DateInput aria-label="Date" defaultValue="2026-11-27" />
      </DateFormatProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Show calendar picker" }));
    view.rerender(
      <DateFormatProvider firstWeekday="sunday">
        <DateInput aria-label="Date" defaultValue="2026-11-27" />
      </DateFormatProvider>,
    );
    expect(screen.getAllByRole("columnheader")[0]).toHaveAccessibleName("Sunday");
    expect(screen.getAllByRole("gridcell")[0]).toHaveAccessibleName("Sunday, November 1, 2026");
    expect(screen.getByRole("gridcell", { name: "Friday, November 27, 2026" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
  test("reports invalid drafts immediately and clears invalid styling after a valid correction", () => {
    const validity = vi.fn();
    render(
      <DateInput
        aria-label="Date"
        defaultValue="2026-05-13"
        required
        onValidityChange={validity}
      />,
    );
    const field = screen.getByLabelText("Date");
    field.focus();
    expect(validity).toHaveBeenLastCalledWith(true);
    fireEvent.change(field, { target: { value: "13/5/2026" } });
    expect(validity).toHaveBeenLastCalledWith(false);
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveFocus();
    fireEvent.blur(field);
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(pickerInput(field)).toHaveValue("");
    fireEvent.change(field, { target: { value: "5/13/2026" } });
    expect(validity).toHaveBeenLastCalledWith(true);
    expect(field).not.toHaveAttribute("aria-invalid", "true");
    pickerInput(field).value = "";
    fireEvent.input(pickerInput(field));
    expect(validity).toHaveBeenLastCalledWith(false);
    expect(field).toHaveAttribute("aria-invalid", "true");
    fireEvent.change(field, { target: { value: "" } });
    expect(validity).toHaveBeenLastCalledWith(false);
    expect(field).toHaveAttribute("aria-invalid", "true");
    pickerInput(field).value = "2026-05-14";
    fireEvent.input(pickerInput(field));
    expect(validity).toHaveBeenLastCalledWith(true);
    expect(field).not.toHaveAttribute("aria-invalid", "true");
  });
  test("preserves native input attributes, labels, form values and forwarded refs", () => {
    const ref = createRef<HTMLInputElement>();
    render(
      <form aria-label="Range">
        <label htmlFor="start">Start date</label>
        <DateInput
          ref={ref}
          id="start"
          name="startDate"
          defaultValue="2026-11-27"
          min="2026-01-01"
          max="2026-12-31"
          required
          aria-invalid="true"
          aria-describedby="problem"
        />
      </form>,
    );
    const input = screen.getByLabelText("Start date");
    expect(input).toBe(ref.current);
    expect(input).toHaveAttribute("type", "text");
    expect(input).toHaveValue("11/27/2026");
    expect(input).toHaveAttribute("placeholder", "mm/dd/yyyy");
    expect(input).toHaveAttribute("min", "2026-01-01");
    expect(input).toHaveAttribute("max", "2026-12-31");
    expect(input).toBeRequired();
    expect(input).toHaveAttribute("aria-describedby", "problem");
    expect(new FormData(screen.getByRole("form") as HTMLFormElement).get("startDate")).toBe(
      "2026-11-27",
    );
    const button = screen.getByRole("button", { name: "Show calendar picker" });
    expect(button).toHaveAttribute("type", "button");
    expect(button).toHaveAttribute("aria-haspopup", "grid");
    expect(button).not.toHaveAttribute("title");
  });
  test("opens the shared calendar without submitting or modifying the date", async () => {
    const submit = vi.fn((event) => event.preventDefault());
    render(
      <form onSubmit={submit}>
        <DateInput id="start" aria-label="Start date" defaultValue="2026-11-27" />
      </form>,
    );
    const input = screen.getByLabelText("Start date") as HTMLInputElement;
    await userEvent.click(screen.getByRole("button", { name: "Show calendar picker" }));
    expect(screen.getByRole("grid")).toBeInTheDocument();
    expect(input).toHaveAttribute("aria-controls", screen.getByRole("grid").id);
    expect(input).toHaveAttribute("aria-expanded", "true");
    expect(input).toHaveFocus();
    expect(input).toHaveValue("11/27/2026");
    expect(submit).not.toHaveBeenCalled();
  });
  test("keeps one Tab stop per field and supports Alt+Down calendar activation", async () => {
    render(
      <>
        <DateInput aria-label="Date" />
        <button>Next control</button>
      </>,
    );
    const input = screen.getByLabelText("Date");
    await userEvent.tab();
    expect(input).toHaveFocus();
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
    expect(screen.getByRole("grid")).toBeInTheDocument();
    expect(input).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Next control" })).toHaveFocus();
    expect(screen.queryByRole("grid")).toBeNull();
  });
  test.each(["disabled", "readOnly"] as const)(
    "does not offer an active picker for %s fields",
    async (property) => {
      render(<DateInput aria-label="Date" {...{ [property]: true }} />);
      await userEvent.click(screen.getByRole("button", { name: "Show calendar picker" }));
      expect(screen.queryByRole("grid")).toBeNull();
      expect(screen.getByRole("button", { name: "Show calendar picker" })).toBeDisabled();
    },
  );
  test("keeps the calendar and text entry independent of browser picker availability", async () => {
    render(<DateInput aria-label="Date" />);
    const input = screen.getByLabelText("Date"),
      picker = vi.fn(() => {
        throw new DOMException("Unavailable", "NotAllowedError");
      });
    Object.defineProperty(pickerInput(input), "showPicker", { value: picker });
    fireEvent.click(screen.getByRole("button", { name: "Show calendar picker" }));
    expect(screen.getByRole("grid")).toBeInTheDocument();
    expect(picker).not.toHaveBeenCalled();
    await userEvent.keyboard("{Escape}");
    expect(input).toHaveFocus();
    fireEvent.change(input, { target: { value: "2026-11-28" } });
    expect(input).toHaveValue("2026-11-28");
  });
  test.each([
    ["mm/dd/yyyy", "11/28/2026"],
    ["dd/mm/yyyy", "28/11/2026"],
    ["yyyy/mm/dd", "2026/11/28"],
  ] as const)(
    "chooses a calendar date in %s while emitting one ISO change",
    async (order, display) => {
      const changes: string[] = [];
      render(
        <DateFormatProvider value={order}>
          <form aria-label="Range">
            <DateInput
              aria-label="Date"
              name="date"
              defaultValue="2026-11-27"
              onChange={(event) => changes.push(event.currentTarget.value)}
            />
          </form>
        </DateFormatProvider>,
      );
      const field = screen.getByLabelText("Date");
      await userEvent.click(screen.getByRole("button", { name: "Show calendar picker" }));
      await userEvent.click(screen.getByRole("gridcell", { name: "Saturday, November 28, 2026" }));
      expect(field).toHaveValue(display);
      expect(field).toHaveFocus();
      expect(changes).toEqual(["2026-11-28"]);
      expect(new FormData(screen.getByRole("form") as HTMLFormElement).get("date")).toBe(
        "2026-11-28",
      );
      expect(screen.queryByRole("grid")).toBeNull();
    },
  );
  test("uses keyboard navigation across leap days and month/year boundaries", async () => {
    render(<DateInput aria-label="Date" defaultValue="2024-01-31" />);
    const field = screen.getByLabelText("Date");
    field.focus();
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}{PageDown}");
    expect(document.getElementById(field.getAttribute("aria-activedescendant")!)).toHaveAttribute(
      "aria-label",
      "Thursday, February 29, 2024",
    );
    await userEvent.keyboard("{Shift>}{PageDown}{/Shift}");
    expect(document.getElementById(field.getAttribute("aria-activedescendant")!)).toHaveAttribute(
      "aria-label",
      "Friday, February 28, 2025",
    );
    await userEvent.keyboard("{ArrowRight}{Enter}");
    expect(field).toHaveValue("3/1/2025");
    expect(screen.queryByRole("grid")).toBeNull();
  });
  test("respects min/max/step constraints and preserves required validation after Clear", async () => {
    const validity = vi.fn();
    render(
      <DateInput
        aria-label="Date"
        defaultValue="2026-11-27"
        min="2026-11-27"
        max="2026-11-30"
        step={2}
        required
        onValidityChange={validity}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Show calendar picker" }));
    expect(screen.getByRole("gridcell", { name: "Saturday, November 28, 2026" })).toBeDisabled();
    expect(screen.getByRole("gridcell", { name: "Sunday, November 29, 2026" })).toBeEnabled();
    expect(screen.getByRole("gridcell", { name: "Tuesday, December 1, 2026" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Previous month" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Next month" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "11/28/2026" } });
    expect(validity).toHaveBeenLastCalledWith(false);
    expect(pickerInput(screen.getByLabelText("Date")).validity.stepMismatch).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.getByLabelText("Date")).toHaveValue("");
    expect(validity).toHaveBeenLastCalledWith(false);
    expect(screen.getByLabelText("Date")).toHaveAttribute("aria-invalid", "true");
  });
  test.each(["0001-01-01", "9999-12-31"])(
    "keeps supported year boundary %s within the calendar",
    async (value) => {
      render(<DateInput aria-label="Date" defaultValue={value} />);
      await userEvent.click(screen.getByRole("button", { name: "Show calendar picker" }));
      const cells = screen.getAllByRole("gridcell");
      expect(cells.filter((cell) => cell.getAttribute("aria-selected") === "true")).toHaveLength(1);
      expect(
        screen.getByRole("button", {
          name: value.startsWith("0001") ? "Previous month" : "Next month",
        }),
      ).toBeDisabled();
      await userEvent.keyboard("{Escape}");
      expect(screen.queryByRole("grid")).toBeNull();
    },
  );
  test.each([
    ["mm/dd/yyyy", "10/5/2026", "10/6/2026"],
    ["dd/mm/yyyy", "5/10/2026", "6/10/2026"],
    ["yyyy/mm/dd", "2026/10/5", "2026/10/6"],
  ] as const)(
    "edits %s ordering while submitting ISO dates and accepting native picker changes",
    (format, initial, next) => {
      render(
        <DateFormatProvider value={format}>
          <form aria-label="Range">
            <DateInput aria-label="Date" name="startDate" defaultValue="2026-10-05" />
          </form>
        </DateFormatProvider>,
      );
      const input = screen.getByLabelText("Date"),
        native = pickerInput(input);
      expect(input).toHaveValue(initial);
      expect(input).toHaveAttribute("placeholder", format);
      fireEvent.change(input, { target: { value: next } });
      fireEvent.blur(input);
      expect(new FormData(screen.getByRole("form") as HTMLFormElement).get("startDate")).toBe(
        "2026-10-06",
      );
      native.value = "2026-10-05";
      fireEvent.input(native);
      expect(input).toHaveValue(initial);
    },
  );
});
