import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
import { expect, test, vi } from "vitest";
import { RetainedTab } from "./RetainedTab";
import { SectionNavigationSelect } from "./SectionNavigationSelect";

function Picker({ onSelect = vi.fn() }: { onSelect?: (value: string) => void }) {
  const [value, setValue] = useState("consistency");
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <SectionNavigationSelect
      title="Reports"
      value={value}
      items={[
        { value: "consistency", label: "Consistency", group: "Workouts" },
        { value: "disabled", label: "Unavailable", disabled: true, group: "Workouts" },
        { value: "coverage", label: "New coverage", group: "Coverage" },
      ]}
      triggerRef={trigger}
      onReturnFocus={() => trigger.current?.focus()}
      onSelect={(next) => {
        onSelect(next);
        setValue(next);
      }}
    />
  );
}

test("labels selection, retains groups and disabled choices, and activates current selections once", async () => {
  const onSelect = vi.fn();
  render(<Picker onSelect={onSelect} />);
  const user = userEvent.setup();
  const trigger = screen.getByRole("button", { name: "Reports Consistency" });
  expect(trigger).toHaveClass("labeled-dropdown-trigger", "section-navigation-trigger");
  await user.click(trigger);
  const list = screen.getByRole("menu", { name: "Reports" });
  expect(within(list).getByRole("group", { name: "Workouts" })).toBeInTheDocument();
  expect(within(list).getByRole("group", { name: "Coverage" })).toBeInTheDocument();
  expect(within(list).getByRole("menuitem", { name: "Consistency" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const unavailable = within(list).getByRole("menuitem", { name: "Unavailable" });
  expect(unavailable).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(unavailable);
  expect(onSelect).not.toHaveBeenCalled();
  await user.click(within(list).getByRole("menuitem", { name: "New coverage" }));
  await waitFor(() => expect(trigger).toHaveAccessibleName("Reports New coverage"));
  expect(onSelect).toHaveBeenCalledExactlyOnceWith("coverage");
  expect(trigger).toHaveFocus();
  await user.click(trigger);
  await user.click(screen.getByRole("menuitem", { name: "New coverage" }));
  await waitFor(() => expect(onSelect).toHaveBeenCalledTimes(2));
});

test("uses native option arrows/typeahead, Escape focus return and rejects a canceled typeahead Space", async () => {
  const onSelect = vi.fn();
  render(<Picker onSelect={onSelect} />);
  const user = userEvent.setup();
  const trigger = screen.getByRole("button", { name: /Reports/ });
  trigger.focus();
  await user.keyboard("{ArrowDown}{ArrowDown}{Enter}");
  await waitFor(() => expect(onSelect).toHaveBeenCalledExactlyOnceWith("coverage"));
  expect(trigger).toHaveFocus();
  await user.keyboard("{ArrowDown}c {Escape}");
  await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
  expect(onSelect).toHaveBeenCalledOnce();
  expect(trigger).toHaveFocus();
  await user.keyboard("{ArrowDown}c{Enter}");
  await waitFor(() => expect(onSelect).toHaveBeenLastCalledWith("consistency"));
});

test("an inactive retained section closes its popup without taking focus or replaying navigation", async () => {
  const selected = vi.fn();
  const tree = (active: boolean) => (
    <>
      <RetainedTab id="stats" active={active}>
        <Picker onSelect={selected} />
      </RetainedTab>
      <button>Other workspace</button>
    </>
  );
  const view = render(tree(true));
  const outside = screen.getByRole("button", { name: "Other workspace" });
  await userEvent.click(screen.getByRole("button", { name: /Reports/ }));
  view.rerender(tree(false));
  outside.focus();
  await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
  expect(outside).toHaveFocus();
  expect(selected).not.toHaveBeenCalled();
  view.rerender(tree(true));
  expect(screen.getByRole("button", { name: /Reports/ })).toHaveAccessibleName(
    "Reports Consistency",
  );
});
