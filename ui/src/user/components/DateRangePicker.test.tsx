import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import type { DateRangePreference } from "../../common/api";
import { DateRangePicker } from "./DateRangePicker";

test("Date range shares frame toggling and keeps current shortcuts actionable", async () => {
  const selected = vi.fn();
  render(
    <DateRangePicker range="last-30-days" recent={[]} onSelect={selected} onCustom={vi.fn()} />,
  );
  const user = userEvent.setup();
  const trigger = screen.getByRole("button", { name: "Select date range" });
  expect(trigger).toHaveClass("labeled-dropdown-trigger");
  await user.click(trigger);
  const current = screen.getByRole("menuitem", { name: "Last 30 days selected" });
  expect(current).toHaveAttribute("aria-current", "true");
  expect(current).toHaveAttribute("data-state", "checked");
  await user.click(current);
  await waitFor(() => expect(selected).toHaveBeenCalledExactlyOnceWith("last-30-days"));
  expect(trigger).toHaveFocus();
  await user.click(trigger);
  const press = new MouseEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 });
  Object.defineProperty(press, "pointerType", { value: "touch" });
  fireEvent(trigger, press);
  fireEvent.click(trigger, { detail: 1 });
  expect(trigger).toHaveAttribute("aria-expanded", "false");
  expect(selected).toHaveBeenCalledOnce();
});

test("custom mode keeps its one checkmark, recent current ranges skip reapplication, and custom actions run after closing", async () => {
  const a = "2026-01-01/2026-01-31";
  const b = "2026-02-01/2026-02-28";
  const selected = vi.fn();
  const custom = vi.fn();
  function Fixture() {
    const [range, setRange] = useState<DateRangePreference>(a);
    return (
      <DateRangePicker
        range={range}
        recent={[a, "invalid", b]}
        onSelect={(next) => {
          selected(next);
          setRange(next);
        }}
        onCustom={() => {
          custom(screen.queryByRole("menu"));
        }}
      />
    );
  }
  render(<Fixture />);
  const user = userEvent.setup();
  const trigger = screen.getByRole("button", { name: "Select date range" });
  await user.click(trigger);
  expect(screen.getAllByLabelText("selected")).toHaveLength(1);
  const recent = screen.getByRole("menuitem", { name: "Jan 1, 2026 to Jan 31, 2026" });
  expect(recent).toHaveAttribute("aria-current", "true");
  expect(recent).toHaveAttribute("data-state", "checked");
  await user.click(recent);
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(selected).not.toHaveBeenCalled();
  await user.click(trigger);
  await user.click(screen.getByRole("menuitem", { name: "Feb 1, 2026 to Feb 28, 2026" }));
  await waitFor(() => expect(selected).toHaveBeenCalledExactlyOnceWith(b));
  expect(trigger).toHaveTextContent("Feb 1, 2026 to Feb 28, 2026");
  await user.click(trigger);
  await user.click(screen.getByRole("menuitem", { name: /^Custom/ }));
  await waitFor(() => expect(custom).toHaveBeenCalledExactlyOnceWith(null));
});
