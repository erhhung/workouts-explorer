import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef, useRef, useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { AccountMenu } from "./AccountMenu";
import * as Dialog from "./Dialog";

afterEach(cleanup);
test.each([
  ["demo user", "D"],
  ["  éloïse north", "É"],
  ["ßandra Stone", "S"],
])("fallback avatar for %s uses one uppercase character", (fullName, initial) => {
  const { container } = render(
    <AccountMenu
      profile={{ id: "owner", fullName, username: "demo", email: "demo@example.test" }}
      theme="dark"
      triggerRef={createRef()}
      onPreferences={vi.fn()}
      onSwitchTheme={vi.fn()}
      onAbout={vi.fn()}
      onSignout={vi.fn()}
      signingOut={false}
    />,
  );
  fireEvent.error(container.querySelector("img")!);
  expect(container.querySelector(".avatar-visual > span")).toHaveTextContent(initial);
  expect(Array.from(container.querySelector(".avatar-visual > span")!.textContent!)).toHaveLength(
    1,
  );
});

test.each(["mouse", "touch", "pen"])(
  "profile outside %s dismissal consumes its activation, then the next primary action works",
  async (pointerType) => {
    const primary = vi.fn(),
      pressed = vi.fn(),
      selected = vi.fn();
    const triggerRef = createRef<HTMLButtonElement>();
    render(
      <>
        <AccountMenu
          profile={{
            id: "owner",
            fullName: "Owner",
            username: "owner",
            email: "owner@example.test",
          }}
          theme="dark"
          triggerRef={triggerRef}
          onPreferences={selected}
          onDataSources={selected}
          onResetPassword={selected}
          onSwitchTheme={selected}
          onAbout={selected}
          onSignout={selected}
          signingOut={false}
        />
        <button onPointerDown={pressed} onClick={primary}>
          Start sync
        </button>
      </>,
    );
    const user = userEvent.setup();
    await user.click(triggerRef.current!);
    const target = screen.getByRole("button", { name: "Start sync", hidden: true });
    const pointer = (type: string, pointerId = 1) => {
      const event = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        clientX: 50,
        clientY: 50,
      });
      Object.defineProperties(event, {
        pointerType: { value: pointerType },
        pointerId: { value: pointerId },
        isPrimary: { value: true },
      });
      fireEvent(target, event);
      return event;
    };
    expect(pointer("pointerdown").defaultPrevented).toBe(true);
    pointer("pointerup");
    fireEvent.click(triggerRef.current!, { detail: 1 });
    expect(triggerRef.current).toHaveAttribute("aria-expanded", "false");
    expect(pressed).not.toHaveBeenCalled();
    expect(primary).not.toHaveBeenCalled();
    expect(selected).not.toHaveBeenCalled();
    pointer("pointerdown", 2);
    pointer("pointerup", 2);
    fireEvent.click(target, { detail: 1 });
    expect(pressed).toHaveBeenCalledOnce();
    expect(primary).toHaveBeenCalledOnce();
  },
);

test.each(["Preferences", "Data Sources", "Reset password", "About Workouts Explorer", "Sign out"])(
  "profile %s remains a genuine selection action",
  async (label) => {
    const selected = vi.fn();
    render(
      <AccountMenu
        profile={{ id: "owner", fullName: "Owner", username: "owner", email: "owner@example.test" }}
        theme="dark"
        triggerRef={createRef()}
        onPreferences={selected}
        onDataSources={selected}
        onResetPassword={selected}
        onSwitchTheme={vi.fn()}
        onAbout={selected}
        onSignout={selected}
        signingOut={false}
      />,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Open account menu for Owner" }));
    await user.click(screen.getByRole("menuitem", { name: label }));
    expect(selected).toHaveBeenCalledOnce();
    expect(screen.queryByRole("menu")).toBeNull();
  },
);

test("profile keyboard selection hands focus to the new editor and Escape returns to its trigger", async () => {
  function Fixture() {
    const [editing, setEditing] = useState(false);
    const trigger = useRef<HTMLButtonElement>(null);
    return (
      <>
        <AccountMenu
          profile={{
            id: "owner",
            fullName: "Owner",
            username: "owner",
            email: "owner@example.test",
          }}
          theme="dark"
          triggerRef={trigger}
          onPreferences={() => setEditing(true)}
          onSwitchTheme={vi.fn()}
          onAbout={vi.fn()}
          onSignout={vi.fn()}
          signingOut={false}
        />
        <Dialog.Root open={editing} onOpenChange={setEditing}>
          <Dialog.Portal>
            <Dialog.Content aria-describedby={undefined}>
              <Dialog.Title>Preferences editor</Dialog.Title>
              <input aria-label="Draft" defaultValue="Retained" />
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </>
    );
  }
  render(<Fixture />);
  const user = userEvent.setup();
  const trigger = screen.getByRole("button", { name: "Open account menu for Owner" });
  trigger.focus();
  await user.keyboard("{ArrowDown}{Escape}");
  await waitFor(() => expect(trigger).toHaveFocus());
  await user.keyboard("{ArrowDown}{Enter}");
  const editor = await screen.findByRole("textbox", { name: "Draft" });
  await waitFor(() => expect(editor).toHaveFocus());
  await user.type(editor, " draft");
  expect(editor).toHaveValue("Retained draft");
});
