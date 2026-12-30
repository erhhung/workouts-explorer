import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { expect, test, vi } from "vitest";
import * as Dialog from "./components/Dialog";
import {
  TableActionMenuContent,
  TableActionMenuRoot,
  TableActionMenuTrigger,
} from "./components/TableActionMenuContent";
import {
  PopupPointerOwnerContext,
  usePopupOutsidePointer,
  usePopupPointerBranch,
} from "./usePopupOutsidePointer";

function Popup({
  name = "Old popup",
  children,
  siblings,
  onDismiss = () => {},
}: {
  name?: string;
  children?: ReactNode;
  siblings?: ReactNode;
  onDismiss?: () => void;
}) {
  const [open, setOpen] = useState(true);
  const trigger = useRef<HTMLButtonElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const owner = usePopupOutsidePointer({
    open,
    trigger,
    content,
    onDismiss: () => {
      onDismiss();
      setOpen(false);
    },
  });
  return (
    <PopupPointerOwnerContext.Provider value={owner}>
      <button ref={trigger} aria-expanded={open} onClick={() => setOpen(true)}>
        {name} trigger
      </button>
      {open && (
        <section ref={content} role="dialog" aria-label={name}>
          {children}
        </section>
      )}
      {siblings}
    </PopupPointerOwnerContext.Provider>
  );
}

function pointer(target: HTMLElement, type: string, kind = "touch") {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    clientX: 100,
    clientY: 100,
  });
  Object.defineProperties(event, {
    pointerType: { value: kind },
    pointerId: { value: 1 },
    isPrimary: { value: true },
  });
  fireEvent(target, event);
  return event;
}

test.each(["input", "number", "textarea", "contenteditable", "select", "label"])(
  "outside %s editing retires the popup without consuming native pointer, focus or selection defaults",
  async (kind) => {
    const dismissed = vi.fn();
    const applied = vi.fn();
    const down = vi.fn();
    render(
      <>
        <Popup onDismiss={dismissed}>
          <button onClick={applied}>Apply draft</button>
        </Popup>
        {kind === "textarea" ? (
          <textarea aria-label="Editor" defaultValue="Native text" onPointerDown={down} />
        ) : kind === "contenteditable" ? (
          <div
            aria-label="Editor"
            contentEditable
            suppressContentEditableWarning
            tabIndex={0}
            onPointerDown={down}
          >
            Native text
          </div>
        ) : kind === "select" ? (
          <select aria-label="Editor" defaultValue="a" onPointerDown={down}>
            <option value="a">Alpha</option>
            <option value="b">Beta</option>
          </select>
        ) : (
          <>
            <label htmlFor="editor">Editor label</label>
            <input
              id="editor"
              aria-label="Editor"
              type={kind === "number" ? "number" : "text"}
              defaultValue={kind === "number" ? "12" : "Native text"}
              onPointerDown={down}
            />
          </>
        )}
      </>,
    );
    const user = userEvent.setup();
    const editor = screen.getByLabelText("Editor");
    await user.click(kind === "label" ? screen.getByText("Editor label") : editor);
    expect(screen.queryByRole("dialog", { name: "Old popup" })).toBeNull();
    expect(dismissed).toHaveBeenCalledOnce();
    expect(editor).toHaveFocus();
    if (kind !== "label") expect(down).toHaveBeenCalledOnce();
    expect(applied).not.toHaveBeenCalled();
    expect(fireEvent.scroll(editor)).toBe(true);
    expect(fireEvent.copy(editor)).toBe(true);
    if (kind === "input" || kind === "textarea" || kind === "label") {
      (editor as HTMLInputElement).setSelectionRange(0, 6);
      expect((editor as HTMLInputElement).selectionEnd).toBe(6);
      await user.keyboard("Edited");
      expect(editor).toHaveValue("Edited text");
    }
  },
);

test("read-only audience comboboxes remain activation targets, not native editor exceptions", async () => {
  const activated = vi.fn();
  render(
    <>
      <Popup />
      <input readOnly role="combobox" aria-label="Audience" value="All users" onClick={activated} />
    </>,
  );
  const user = userEvent.setup();
  const audience = screen.getByRole("combobox", { name: "Audience" });
  await user.click(audience);
  expect(activated).not.toHaveBeenCalled();
  expect(screen.queryByRole("dialog", { name: "Old popup" })).toBeNull();
  await user.click(audience);
  expect(activated).toHaveBeenCalledOnce();
});

test.each(["dialog", "menu", "listbox"])(
  "an older %s surface does not get a blanket role-based exemption",
  async (role) => {
    const layer = document.createElement("div");
    layer.setAttribute("role", role);
    const target = document.createElement("button");
    const activated = vi.fn();
    target.onclick = activated;
    layer.append(target);
    document.body.append(layer);
    try {
      render(<Popup />);
      expect(pointer(target, "pointerdown").defaultPrevented).toBe(true);
      pointer(target, "pointerup");
      fireEvent.click(target, { detail: 1 });
      expect(activated).not.toHaveBeenCalled();
      pointer(target, "pointerdown");
      pointer(target, "pointerup");
      fireEvent.click(target, { detail: 1 });
      expect(activated).toHaveBeenCalledOnce();
    } finally {
      layer.remove();
    }
  },
);

test("a hidden older layer becomes newer when it is activated after the popup", async () => {
  const layer = document.createElement("div");
  layer.setAttribute("role", "dialog");
  const target = document.createElement("button");
  target.textContent = "New layer action";
  const activated = vi.fn();
  target.onclick = activated;
  layer.append(target);
  document.body.append(layer);
  try {
    render(<Popup />);
    await act(async () => {
      layer.hidden = true;
    });
    layer.hidden = false;
    await userEvent.click(target);
    expect(activated).toHaveBeenCalledOnce();
    expect(target).toHaveFocus();
    expect(screen.queryByRole("dialog", { name: "Old popup" })).toBeNull();
  } finally {
    layer.remove();
  }
});

test("provider nesting alone cannot let an old popup retain an independent newer sibling", async () => {
  const dismissed = vi.fn();
  const activated = vi.fn();
  const tree = (newer: boolean) => (
    <Popup
      onDismiss={dismissed}
      siblings={
        newer && (
          <Popup name="New popup">
            <button onClick={activated}>New action</button>
          </Popup>
        )
      }
    />
  );
  const view = render(tree(false));
  view.rerender(tree(true));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Old popup" })).toBeNull());
  await userEvent.click(screen.getByRole("button", { name: "New action" }));
  expect(activated).toHaveBeenCalledOnce();
  expect(dismissed).toHaveBeenCalledOnce();
  expect(screen.getByRole("dialog", { name: "New popup" })).toBeInTheDocument();
});

test("late-attaching portal branch refs preserve a real nested popup's parent", async () => {
  const dismissed = vi.fn();
  const activated = vi.fn();
  function Branch() {
    const branch = usePopupPointerBranch<HTMLDivElement>();
    return createPortal(
      <div ref={branch}>
        <Popup name="Nested popup" />
      </div>,
      document.body,
    );
  }
  render(
    <Popup onDismiss={dismissed}>
      <button onClick={activated}>Parent action</button>
      <Branch />
    </Popup>,
  );
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Parent action" }));
  expect(screen.queryByRole("dialog", { name: "Nested popup" })).toBeNull();
  expect(screen.getByRole("dialog", { name: "Old popup" })).toBeInTheDocument();
  expect(dismissed).not.toHaveBeenCalled();
  expect(activated).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Parent action" }));
  expect(activated).toHaveBeenCalledOnce();
});

test("a containing modal's overlay first dismisses its popup rather than bypassing that popup", async () => {
  render(
    <Dialog.Root defaultOpen>
      <Dialog.Portal>
        <Dialog.Overlay data-testid="overlay" />
        <Dialog.Content aria-describedby={undefined}>
          <Dialog.Title>Containing modal</Dialog.Title>
          <Popup />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>,
  );
  const overlay = await screen.findByTestId("overlay");
  const user = userEvent.setup();
  await user.click(overlay);
  expect(screen.queryByRole("dialog", { name: "Old popup" })).toBeNull();
  expect(screen.getByRole("dialog", { name: "Containing modal" })).toBeInTheDocument();
  await user.click(overlay);
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Containing modal" })).toBeNull(),
  );
});

test("a newer independent modal owns its overlay while an older popup retires", async () => {
  const dismissed = vi.fn();
  function Fixture({ modal }: { modal: boolean }) {
    const [visible, setVisible] = useState(true);
    return (
      <>
        <Popup onDismiss={dismissed} />
        <Dialog.Root open={modal && visible} onOpenChange={setVisible}>
          <Dialog.Portal>
            <Dialog.Overlay data-testid="overlay" />
            <Dialog.Content
              aria-describedby={undefined}
              onOpenAutoFocus={(event) => event.preventDefault()}
            >
              <Dialog.Title>New modal</Dialog.Title>
              <button>New modal action</button>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </>
    );
  }
  const view = render(<Fixture modal={false} />);
  view.rerender(<Fixture modal />);
  await userEvent.click(screen.getByTestId("overlay"));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "New modal" })).toBeNull());
  expect(screen.queryByRole("dialog", { name: "Old popup" })).toBeNull();
  expect(dismissed).toHaveBeenCalledOnce();
});

test.each([false, true])(
  "pending menu intent is cancelled only when an independent newer modal takes over (modal %s)",
  async (modal) => {
    let finish!: () => void;
    const request = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const cancelled = vi.fn();
    const activated = vi.fn();
    function PendingMenu() {
      const [pending, setPending] = useState(true);
      const [open, setOpen] = useState(false);
      const generation = useRef(0);
      useEffect(() => {
        const started = generation.current;
        void request.then(() => {
          if (generation.current !== started) return;
          setPending(false);
          setOpen(true);
        });
      }, []);
      return (
        <TableActionMenuRoot
          open={open}
          pendingOpen={pending}
          onOpenChange={(next) => {
            if (!next) {
              generation.current++;
              setPending(false);
              cancelled();
            }
            setOpen(next);
          }}
        >
          <TableActionMenuTrigger>Prepared action</TableActionMenuTrigger>
          <DropdownMenu.Portal>
            <TableActionMenuContent>
              <DropdownMenu.Item>Prepared result</DropdownMenu.Item>
            </TableActionMenuContent>
          </DropdownMenu.Portal>
        </TableActionMenuRoot>
      );
    }
    const tree = (showModal: boolean) => (
      <>
        <PendingMenu />
        <Dialog.Root open={showModal}>
          <Dialog.Portal>
            <Dialog.Content
              aria-describedby={undefined}
              onOpenAutoFocus={(event) => event.preventDefault()}
            >
              <Dialog.Title>Independent modal</Dialog.Title>
              <button onClick={activated}>Independent action</button>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </>
    );
    const view = render(tree(false));
    if (modal) {
      view.rerender(tree(true));
      await waitFor(() => expect(cancelled).toHaveBeenCalledOnce());
    }
    await act(async () => {
      finish();
      await request;
    });
    if (modal) {
      expect(screen.queryByRole("menuitem", { name: "Prepared result" })).toBeNull();
      await userEvent.click(screen.getByRole("button", { name: "Independent action" }));
      expect(activated).toHaveBeenCalledOnce();
    } else {
      expect(await screen.findByRole("menuitem", { name: "Prepared result" })).toBeInTheDocument();
      expect(cancelled).not.toHaveBeenCalled();
    }
  },
);
