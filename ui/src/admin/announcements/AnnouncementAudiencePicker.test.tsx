import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { AnnouncementAudiencePicker } from "./AnnouncementAudiencePicker";

const users = [
  { id: "a", username: "alice", fullName: "Alice" },
  { id: "b", username: "bob", fullName: "Bob" },
];
function setup() {
  const changed = vi.fn(),
    invalid = vi.fn(),
    submitted = vi.fn((event) => event.preventDefault()),
    pressed = vi.fn(),
    held = vi.fn();
  let timer: number | undefined;
  function Harness({ available = users }) {
    const [value, setValue] = useState(["a"]);
    return (
      <form onSubmit={submitted}>
        <AnnouncementAudiencePicker
          users={available}
          value={value}
          disabled={false}
          fallback={new Map(users.map((user) => [user.id, user.username]))}
          onInvalidChange={invalid}
          onChange={(ids) => {
            changed(ids);
            setValue(ids);
          }}
        />
        <button
          type="submit"
          onPointerDown={() => {
            pressed();
            timer = window.setTimeout(held, 500);
          }}
          onPointerUp={() => window.clearTimeout(timer)}
        >
          Post announcement
        </button>
        <input aria-label="Message draft" defaultValue="Native message" />
      </form>
    );
  }
  const view = render(<Harness />);
  return {
    ...view,
    field: screen.getByRole("combobox", { name: "Selected users" }),
    changed,
    invalid,
    submitted,
    pressed,
    held,
    change: (available: typeof users) => view.rerender(<Harness available={available} />),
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
  "outside %s dismissal cannot post, hold or reopen its readonly trigger",
  async (kind) => {
    const view = setup();
    fireEvent.keyDown(view.field, { key: "ArrowDown" });
    const popup = screen.getByRole("dialog", { name: "Select users" });
    await userEvent.click(within(popup).getByRole("checkbox", { name: "Bob" }));
    const target = screen.getByRole("button", { name: "Post announcement" });
    vi.useFakeTimers();
    try {
      expect(pointer(target, "pointerdown", kind).defaultPrevented).toBe(true);
      act(() => vi.advanceTimersByTime(501));
      pointer(target, "pointerup", kind);
      fireEvent.mouseDown(view.field);
      fireEvent.mouseUp(view.field);
      fireEvent.click(view.field, { detail: 1 });
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(view.field).toHaveAttribute("aria-expanded", "false");
      expect(view.submitted).not.toHaveBeenCalled();
      expect(view.pressed).not.toHaveBeenCalled();
      expect(view.held).not.toHaveBeenCalled();
      expect(view.changed).not.toHaveBeenCalled();
      pointer(target, "pointerdown", kind, 2);
      pointer(target, "pointerup", kind, 2);
      fireEvent.click(target, { detail: 1 });
      expect(view.submitted).toHaveBeenCalledOnce();
      expect(view.pressed).toHaveBeenCalledOnce();
    } finally {
      view.clear();
      vi.useRealTimers();
    }
    fireEvent.keyDown(view.field, { key: "ArrowDown" });
    expect(screen.getByRole("checkbox", { name: "Alice" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Bob" })).not.toBeChecked();
  },
);

test("the readonly field is an outside-dismiss trigger, not an editable exception", async () => {
  const view = setup();
  await userEvent.click(view.field);
  expect(view.field).toHaveAttribute("readonly");
  expect(pointer(view.field, "pointerdown", "touch").defaultPrevented).toBe(true);
  pointer(view.field, "pointerup", "touch");
  fireEvent.click(view.field, { detail: 1 });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(view.changed).not.toHaveBeenCalled();
  await userEvent.click(view.field);
  expect(screen.getByRole("dialog", { name: "Select users" })).toBeInTheDocument();
});

test("Save and Cancel own drafts, and only current users can be committed after an option change", async () => {
  const view = setup();
  await userEvent.click(view.field);
  await userEvent.click(screen.getByRole("checkbox", { name: "Bob" }));
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(view.field).toHaveFocus());
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(view.changed).not.toHaveBeenCalled();
  await userEvent.keyboard("{ArrowDown}");
  expect(screen.getByRole("checkbox", { name: "Bob" })).not.toBeChecked();
  expect(fireEvent.scroll(screen.getByRole("dialog"))).toBe(true);
  expect(fireEvent.contextMenu(screen.getByRole("dialog"))).toBe(true);
  view.change([users[1]]);
  const save = screen.getByRole("button", { name: "Save" });
  save.focus();
  await userEvent.keyboard("{Enter}");
  expect(view.changed).toHaveBeenCalledExactlyOnceWith([]);
  expect(view.submitted).not.toHaveBeenCalled();
  expect(view.field).toHaveAttribute("aria-invalid", "true");
});

test("keyboard focus dismissal leaves a real editor and later coordinate-free submit usable", async () => {
  const view = setup();
  await userEvent.click(view.field);
  const editor = screen.getByRole("textbox", { name: "Message draft" }) as HTMLInputElement;
  await act(async () => editor.focus());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(editor).toHaveFocus();
  editor.setSelectionRange(0, 6);
  expect(fireEvent.copy(editor)).toBe(true);
  await userEvent.keyboard("Edited");
  expect(editor).toHaveValue("Edited message");
  fireEvent.click(screen.getByRole("button", { name: "Post announcement" }), { detail: 0 });
  expect(view.submitted).toHaveBeenCalledOnce();
  expect(view.changed).not.toHaveBeenCalled();
});
