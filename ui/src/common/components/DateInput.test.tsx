import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { describe, expect, test, vi } from "vitest";
import { DateFormatProvider } from "./DateFormat";
import { DateInput } from "./DateInput";
const pickerInput = (input: HTMLElement) =>
  input.closest(".date-input-control")!.querySelector<HTMLInputElement>("[data-date-canonical]")!;

describe("shared date input", () => {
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
