import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import postcss from "postcss";
import { createRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { expect, test, vi } from "vitest";
import { usePopupPointerBranch } from "../usePopupOutsidePointer";
import {
  TableActionMenuContent,
  TableActionMenuRoot,
  TableActionMenuTrigger,
  type TableActionMenuSurface,
} from "./TableActionMenuContent";

function MenuRoot({
  defaultOpen = false,
  children,
}: {
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <TableActionMenuRoot open={open} onOpenChange={setOpen}>
      {children}
    </TableActionMenuRoot>
  );
}

function pointer(target: HTMLElement, type: string, pointerType = "touch", pointerId = 1) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    clientX: 400,
    clientY: 600,
  });
  Object.defineProperties(event, {
    pointerType: { value: pointerType },
    pointerId: { value: pointerId },
    isPrimary: { value: true },
  });
  fireEvent(target, event);
  return event;
}

const menuRules = postcss
  .parse(readFileSync("src/common/styles.css", "utf8"))
  .nodes.filter((node) => node.type === "rule" && node.selector.startsWith(".table-action-menu"));
function menuDeclarations(menu: HTMLElement) {
  const declarations: Record<string, string> = {};
  // jsdom has no layout engine; resolve the real source rules against the mounted menu.
  for (const rule of menuRules)
    if (rule.type === "rule" && menu.matches(rule.selector))
      rule.walkDecls((declaration) => {
        declarations[declaration.prop] = declaration.value;
      });
  return declarations;
}

test.each([
  [undefined, "bottom", "table", "-1px 5px"],
  [undefined, "top", "table", "-1px -5px"],
  ["table", "bottom", "table", "-1px 5px"],
  ["table", "top", "table", "-1px -5px"],
  ["card", "bottom", "card", "0 5px"],
  ["card", "top", "card", "0 -5px"],
] as const)(
  "%s surface on %s uses its initial semantic anchor and preserves the vertical shift",
  async (surface, side, expectedSurface, translate) => {
    const ref = createRef<HTMLDivElement>();
    render(
      <MenuRoot defaultOpen>
        <TableActionMenuTrigger>Actions</TableActionMenuTrigger>
        <DropdownMenu.Portal>
          <TableActionMenuContent
            ref={ref}
            surface={surface}
            side={side}
            avoidCollisions={false}
            className="caller-menu"
          >
            <DropdownMenu.Item>View detail</DropdownMenu.Item>
          </TableActionMenuContent>
        </DropdownMenu.Portal>
      </MenuRoot>,
    );
    const menu = await screen.findByRole("menu");
    expect(menu).toBe(ref.current);
    expect(menu).toHaveAttribute("data-menu-surface", expectedSurface);
    expect(menu).not.toHaveAttribute("surface");
    expect(menu).toHaveClass("menu-content", "table-action-menu", "caller-menu");
    await waitFor(() => expect(menu).toHaveAttribute("data-side", side));
    expect(menu).toHaveAttribute("data-align", "end");
    expect(menuDeclarations(menu).translate).toBe(translate);
    expect(menuDeclarations(menu)["min-width"]).toBe("12rem");
  },
);

test.each(["table", "card"] as const)(
  "%s menus preserve keyboard ownership, disabled actions and caller focus callbacks",
  async (surface: TableActionMenuSurface) => {
    const selected = vi.fn();
    const closed = vi.fn();
    const escaped = vi.fn();
    render(
      <MenuRoot>
        <TableActionMenuTrigger>Actions</TableActionMenuTrigger>
        <DropdownMenu.Portal>
          <TableActionMenuContent
            surface={surface}
            onCloseAutoFocus={closed}
            onEscapeKeyDown={escaped}
          >
            <DropdownMenu.Item disabled>Unavailable</DropdownMenu.Item>
            <DropdownMenu.Item onSelect={selected}>View detail</DropdownMenu.Item>
          </TableActionMenuContent>
        </DropdownMenu.Portal>
      </MenuRoot>,
    );
    const user = userEvent.setup();
    const trigger = screen.getByRole("button", { name: "Actions" });
    trigger.focus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("menu")).toHaveAttribute("data-menu-surface", surface);
    expect(screen.getByRole("menuitem", { name: "Unavailable" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(screen.getByRole("menuitem", { name: "View detail" })).toHaveFocus();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(escaped).toHaveBeenCalledOnce();
    expect(closed).toHaveBeenCalledOnce();
    expect(selected).not.toHaveBeenCalled();
    await user.keyboard("{ArrowDown}{Enter}");
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(selected).toHaveBeenCalledOnce();
    expect(closed).toHaveBeenCalledTimes(2);
  },
);

test.each(["table", "card"] as const)(
  "%s root consumes the outside press and retargeted compatibility click before underlying actions",
  async (surface) => {
    const pressed = vi.fn(),
      activated = vi.fn(),
      selected = vi.fn();
    render(
      <>
        <MenuRoot>
          <TableActionMenuTrigger>Actions</TableActionMenuTrigger>
          <DropdownMenu.Portal>
            <TableActionMenuContent surface={surface}>
              <DropdownMenu.Item onSelect={selected}>View detail</DropdownMenu.Item>
            </TableActionMenuContent>
          </DropdownMenu.Portal>
        </MenuRoot>
        <button onPointerDown={pressed} onClick={activated}>
          Underlying {surface}
        </button>
      </>,
    );
    const user = userEvent.setup();
    const trigger = screen.getByRole("button", { name: "Actions" });
    const target = screen.getByRole("button", { name: `Underlying ${surface}` });
    for (const kind of ["mouse", "touch", "pen"]) {
      await user.click(trigger);
      expect(screen.getByRole("menu")).toHaveAttribute("data-menu-surface", surface);
      expect(pointer(target, "pointerdown", kind).defaultPrevented).toBe(true);
      pointer(target, "pointerup", kind);
      fireEvent.click(trigger, { detail: 1 });
      expect(trigger).toHaveAttribute("aria-expanded", "false");
      expect(pressed).not.toHaveBeenCalled();
      expect(activated).not.toHaveBeenCalled();
      pointer(target, "pointerdown", kind, 2);
      pointer(target, "pointerup", kind, 2);
      fireEvent.click(target, { detail: 1 });
      expect(pressed).toHaveBeenCalledOnce();
      expect(activated).toHaveBeenCalledOnce();
      pressed.mockClear();
      activated.mockClear();
    }
    expect(selected).not.toHaveBeenCalled();
  },
);

test("table root provides ownership to linked submenus and explicit portal branches", async () => {
  const selected = vi.fn();
  function PortalBranch() {
    const branch = usePopupPointerBranch<HTMLDivElement>();
    return createPortal(
      <div ref={branch}>
        <input aria-label="Export draft" defaultValue="Retained" />
      </div>,
      document.body,
    );
  }
  render(
    <MenuRoot>
      <TableActionMenuTrigger>Actions</TableActionMenuTrigger>
      <DropdownMenu.Portal>
        <TableActionMenuContent>
          <PortalBranch />
          <DropdownMenu.Sub>
            <DropdownMenu.SubTrigger>Export</DropdownMenu.SubTrigger>
            <DropdownMenu.Portal>
              <DropdownMenu.SubContent>
                <DropdownMenu.Item onSelect={selected}>Points</DropdownMenu.Item>
              </DropdownMenu.SubContent>
            </DropdownMenu.Portal>
          </DropdownMenu.Sub>
        </TableActionMenuContent>
      </DropdownMenu.Portal>
    </MenuRoot>,
  );
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Actions" }));
  const draft = screen.getByLabelText("Export draft");
  expect(pointer(draft, "pointerdown").defaultPrevented).toBe(false);
  pointer(draft, "pointerup");
  // Let Radix's deferred touch-outside listener see the completed press as well.
  fireEvent.click(draft, { detail: 1 });
  expect(screen.getByRole("menu")).toBeInTheDocument();
  expect(draft).toHaveValue("Retained");
  screen.getByRole("menuitem", { name: "Export" }).focus();
  await user.keyboard("{ArrowRight}");
  const item = await screen.findByRole("menuitem", { name: "Points" });
  expect(pointer(item, "pointerdown", "pen").defaultPrevented).toBe(false);
  pointer(item, "pointerup", "pen");
  fireEvent.click(item);
  expect(selected).toHaveBeenCalledOnce();
});
