import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
import { expect, test, vi } from "vitest";
import { ConsistencyTypeFilter, type ConsistencyOpenPicker } from "./ConsistencyTypeFilter";

const options = [
  { id: "run", key: "run", displayName: "Running" },
  { id: "walk", key: "walk", displayName: "Walking" },
];

function setup() {
  const apply = vi.fn(),
    toggle = vi.fn(),
    action = vi.fn(),
    press = vi.fn(),
    hold = vi.fn();
  let timer: number | undefined;
  function Harness({ active = true, contextKey = "first", available = options }) {
    const [expanded, setExpanded] = useState(true),
      [selected, setSelected] = useState<string[]>();
    const activePicker = useRef<ConsistencyOpenPicker | undefined>(undefined);
    return (
      <>
        <ConsistencyTypeFilter
          id="distance"
          title="Distance"
          expanded={expanded}
          active={active}
          contextKey={contextKey}
          options={available}
          selected={selected}
          activePicker={activePicker}
          onToggle={() => {
            toggle();
            setExpanded((old) => !old);
          }}
          onApply={(ids) => {
            apply(ids);
            setSelected(ids);
          }}
        />
        <button
          onPointerDown={() => {
            press();
            timer = window.setTimeout(hold, 500);
          }}
          onPointerUp={() => window.clearTimeout(timer)}
          onClick={action}
        >
          Underlying card
        </button>
        <input aria-label="Outside editor" defaultValue="Native text" />
      </>
    );
  }
  const view = render(<Harness />);
  const header = screen.getByRole("button", { name: /^Distance/ });
  return {
    ...view,
    header,
    apply,
    toggle,
    action,
    press,
    hold,
    change: (props: Parameters<typeof Harness>[0]) => view.rerender(<Harness {...props} />),
    clear: () => window.clearTimeout(timer),
  };
}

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
  "the %s dismissal owns the underlying press/hold/click and discards the draft",
  async (kind) => {
    const view = setup();
    fireEvent.keyDown(view.header, { key: "ArrowDown" });
    const popup = screen.getByRole("dialog", { name: "Aggregate by workout types" });
    await userEvent.click(within(popup).getByRole("checkbox", { name: "Running" }));
    const target = screen.getByRole("button", { name: "Underlying card" });
    vi.useFakeTimers();
    try {
      expect(pointer(target, "pointerdown", kind).defaultPrevented).toBe(true);
      act(() => vi.advanceTimersByTime(501));
      pointer(target, "pointerup", kind);
      fireEvent.mouseDown(view.header);
      fireEvent.mouseUp(view.header);
      fireEvent.click(view.header, { detail: 1 });
      expect(view.press).not.toHaveBeenCalled();
      expect(view.hold).not.toHaveBeenCalled();
      expect(view.action).not.toHaveBeenCalled();
      expect(view.toggle).not.toHaveBeenCalled();
      expect(view.apply).not.toHaveBeenCalled();
      expect(view.header).toHaveAttribute("aria-expanded", "true");
      expect(screen.queryByRole("dialog")).toBeNull();
      pointer(target, "pointerdown", kind, 2);
      pointer(target, "pointerup", kind, 2);
      fireEvent.click(target, { detail: 1 });
      expect(view.press).toHaveBeenCalledOnce();
      expect(view.action).toHaveBeenCalledOnce();
    } finally {
      view.clear();
      vi.useRealTimers();
    }
    fireEvent.keyDown(view.header, { key: "ArrowDown" });
    expect(screen.getByRole("checkbox", { name: "Running" })).toBeChecked();
    expect(view.apply).not.toHaveBeenCalled();
  },
);

test("owned options, scrolling, keyboard Apply and Cancel remain transactional", async () => {
  const view = setup();
  view.header.focus();
  await userEvent.keyboard("{ArrowDown}");
  let popup = screen.getByRole("dialog");
  expect(fireEvent.scroll(popup)).toBe(true);
  expect(fireEvent.contextMenu(popup)).toBe(true);
  await userEvent.click(within(popup).getByRole("checkbox", { name: "Walking" }));
  expect(view.apply).not.toHaveBeenCalled();
  await userEvent.click(within(popup).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(view.header).toHaveFocus());
  await userEvent.keyboard("{ArrowDown}");
  popup = screen.getByRole("dialog");
  expect(within(popup).getByRole("checkbox", { name: "Walking" })).toBeChecked();
  await userEvent.click(within(popup).getByRole("checkbox", { name: "Walking" }));
  const apply = within(popup).getByRole("button", { name: "Apply" });
  apply.focus();
  await userEvent.keyboard("{Enter}");
  expect(view.apply).toHaveBeenCalledExactlyOnceWith(["run"]);
  expect(view.toggle).not.toHaveBeenCalled();
});

test("context/option changes retire the picker without applying or stealing later editor focus", async () => {
  const view = setup();
  fireEvent.keyDown(view.header, { key: "ArrowDown" });
  await userEvent.click(screen.getByRole("checkbox", { name: "Running" }));
  const editor = screen.getByRole("textbox", { name: "Outside editor" });
  view.change({ active: false, contextKey: "second", available: [options[1]] });
  editor.focus();
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(editor).toHaveFocus();
  expect(view.apply).not.toHaveBeenCalled();
  view.change({ contextKey: "second", available: [options[1]] });
  fireEvent.keyDown(view.header, { key: "ArrowDown" });
  expect(screen.queryByRole("checkbox", { name: "Running" })).toBeNull();
  expect(screen.getByRole("checkbox", { name: "Walking" })).toBeChecked();
  await userEvent.keyboard("{Escape}");
  expect(view.apply).not.toHaveBeenCalled();
});

test("coordinate-free dismissal never consumes a later keyboard activation", async () => {
  const view = setup();
  fireEvent.keyDown(view.header, { key: "ArrowDown" });
  const editor = screen.getByRole("textbox", { name: "Outside editor" });
  await act(async () => editor.focus());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  const target = screen.getByRole("button", { name: "Underlying card" });
  fireEvent.click(target, { detail: 0 });
  expect(view.action).toHaveBeenCalledOnce();
  expect(editor).toHaveFocus();
});
