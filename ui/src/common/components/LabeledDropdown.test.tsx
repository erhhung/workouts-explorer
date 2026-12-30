import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import postcss from "postcss";
import { createRef, useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { installHoverInput } from "../hoverInput";
import { LabeledDropdown, LabeledDropdownEditor, LabeledDropdownItem } from "./LabeledDropdown";
import { PreferenceSelect } from "./PreferenceSelect";

function pointer(target: HTMLElement, type: string, pointerType: string) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    clientX: 180,
    clientY: 35,
  });
  Object.defineProperties(event, {
    pointerType: { value: pointerType },
    pointerId: { value: 1 },
    isPrimary: { value: true },
  });
  fireEvent(target, event);
}
function Frame({
  onSelect = vi.fn(),
  disabled = false,
}: {
  onSelect?: (value: string) => void;
  disabled?: boolean;
}) {
  const [value, setValue] = useState("Reports");
  return (
    <LabeledDropdown label="Category" value={value} disabled={disabled}>
      {["Reports", "Settings"].map((label) => (
        <LabeledDropdownItem
          key={label}
          textValue={label}
          current={label === value}
          onSelect={() => {
            onSelect(label);
            setValue(label);
          }}
        >
          {label}
        </LabeledDropdownItem>
      ))}
      <LabeledDropdownItem disabled onSelect={() => onSelect("Disabled")}>
        Disabled
      </LabeledDropdownItem>
    </LabeledDropdown>
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.hoverInput;
  delete document.documentElement.dataset.inputModality;
});

test.each(["touch", "pen", "mouse"])(
  "repeat %s trigger presses toggle closed once, including retargeted compatibility clicks",
  async (type) => {
    const selected = vi.fn();
    render(<Frame onSelect={selected} />);
    const user = userEvent.setup();
    const trigger = screen.getByRole("button", { name: "Category Reports" });
    for (const bodyTarget of [false, true]) {
      await user.click(trigger);
      const menu = screen.getByRole("menu", { name: "Category" });
      const changes: MutationRecord[] = [];
      const observer = new MutationObserver((records) => changes.push(...records));
      observer.observe(trigger, {
        attributes: true,
        attributeFilter: ["aria-expanded"],
        attributeOldValue: true,
      });
      try {
        const target = bodyTarget ? document.body : trigger.querySelector("strong")!;
        pointer(target, "pointerdown", type);
        expect(trigger).toHaveAttribute("aria-expanded", "false");
        pointer(target, "pointerup", type);
        fireEvent.click(trigger, { clientX: 180, clientY: 35, detail: 1 });
        await waitFor(() => expect(trigger).toHaveFocus());
        await act(async () => {
          await Promise.resolve();
        });
        changes.push(...observer.takeRecords());
        expect(changes.map((record) => record.oldValue)).toEqual(["true"]);
        expect(screen.queryByRole("menu")).not.toBeInTheDocument();
        expect(menu.isConnected).toBe(false);
        expect(selected).not.toHaveBeenCalled();
      } finally {
        observer.disconnect();
      }
    }
  },
);

test("current semantics, arrows, typeahead, same-current activation, outside and Escape are shared", async () => {
  const selected = vi.fn();
  render(<Frame onSelect={selected} />);
  const user = userEvent.setup();
  const trigger = screen.getByRole("button", { name: "Category Reports" });
  trigger.focus();
  await user.keyboard("{ArrowUp}");
  const current = screen.getByRole("menuitem", { name: "Reports" });
  expect(current).toHaveAttribute("aria-current", "true");
  expect(current).toHaveAttribute("data-state", "checked");
  expect(current).toHaveFocus();
  expect(screen.getByRole("menuitem", { name: "Disabled" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await user.keyboard("{Enter}");
  await waitFor(() => expect(selected).toHaveBeenCalledExactlyOnceWith("Reports"));
  expect(trigger).toHaveFocus();
  await user.keyboard("{ArrowDown}s{Enter}");
  await waitFor(() => expect(trigger).toHaveAccessibleName("Category Settings"));
  await user.keyboard("{ArrowDown}");
  expect(screen.getByRole("menuitem", { name: "Settings" })).toHaveFocus();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(trigger).toHaveFocus());
  await user.click(trigger);
  pointer(document.body, "pointerdown", "touch");
  pointer(document.body, "pointerup", "touch");
  fireEvent.click(document.body);
  await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
  expect(selected.mock.calls.map(([value]) => value)).toEqual(["Reports", "Settings"]);
});

test("busy changes close the menu and leave new outside focus alone", async () => {
  const selected = vi.fn();
  const tree = (disabled: boolean) => (
    <>
      <Frame disabled={disabled} onSelect={selected} />
      <button>Other control</button>
    </>
  );
  const view = render(tree(false));
  const outside = screen.getByRole("button", { name: "Other control" });
  await userEvent.click(screen.getByRole("button", { name: "Category Reports" }));
  view.rerender(tree(true));
  outside.focus();
  await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
  expect(outside).toHaveFocus();
  expect(selected).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Category Reports" })).toBeDisabled();
});

test("radio filters retain checked semantics and their explicit wrapping keyboard contract", async () => {
  const selected = vi.fn();
  render(
    <LabeledDropdown label="Operation" value="All" loop focusCurrentOnPointer>
      <DropdownMenu.RadioGroup value="all">
        <LabeledDropdownItem current radioValue="all" onSelect={() => selected("all")}>
          All
        </LabeledDropdownItem>
        <LabeledDropdownItem radioValue="manual" onSelect={() => selected("manual")}>
          Manual
        </LabeledDropdownItem>
      </DropdownMenu.RadioGroup>
    </LabeledDropdown>,
  );
  const user = userEvent.setup();
  const trigger = screen.getByRole("button", { name: "Operation All" });
  trigger.focus();
  await user.keyboard("{ArrowDown}");
  const all = screen.getByRole("menuitemradio", { name: "All" });
  expect(all).toHaveAttribute("aria-checked", "true");
  expect(all).toHaveFocus();
  await user.keyboard("{End}{ArrowDown}");
  expect(all).toHaveFocus();
  await user.keyboard("{ArrowUp}{Enter}");
  await waitFor(() => expect(selected).toHaveBeenCalledExactlyOnceWith("manual"));
  expect(trigger).toHaveFocus();
});

test("actions execute after close/focus restoration and can hand focus to a native editor", async () => {
  const restored = vi.fn();
  function Fixture() {
    const [editing, setEditing] = useState(false);
    const trigger = createRef<HTMLButtonElement>();
    return (
      <>
        <LabeledDropdown label="Date range" value="Custom" triggerRef={trigger}>
          <LabeledDropdownItem
            onSelect={() => {
              restored(document.activeElement === trigger.current);
              setEditing(true);
            }}
          >
            Custom...
          </LabeledDropdownItem>
        </LabeledDropdown>
        {editing && (
          <div role="dialog" aria-label="Custom range">
            <input autoFocus aria-label="Start date" />
          </div>
        )}
      </>
    );
  }
  render(<Fixture />);
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Date range Custom" }));
  await user.click(screen.getByRole("menuitem", { name: "Custom..." }));
  await screen.findByRole("dialog");
  expect(restored).toHaveBeenCalledExactlyOnceWith(true);
  const editor = screen.getByRole("textbox", { name: "Start date" });
  expect(editor).toHaveFocus();
  await user.type(editor, "2026-01-01");
  expect(editor).toHaveValue("2026-01-01");
});

test("teardown before the close handoff cancels a pending action", async () => {
  const selected = vi.fn();
  const view = render(<Frame onSelect={selected} />);
  await userEvent.click(screen.getByRole("button", { name: "Category Reports" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Settings" }));
  view.unmount();
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(selected).not.toHaveBeenCalled();
});

test("embedded searches keep native text/caret handling and local key handlers", async () => {
  const keyed = vi.fn();
  render(
    <LabeledDropdown label="Searchable" value="Reports">
      <LabeledDropdownEditor>
        <input aria-label="Search choices" onKeyDown={keyed} />
      </LabeledDropdownEditor>
      <LabeledDropdownItem current>Reports</LabeledDropdownItem>
    </LabeledDropdown>,
  );
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Searchable Reports" }));
  const search = screen.getByRole("textbox", { name: "Search choices" });
  await user.type(search, "r ");
  await user.keyboard("{ArrowLeft}{Home}{End}");
  expect(search).toHaveValue("r ");
  expect(search).toHaveFocus();
  expect(keyed).toHaveBeenCalled();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
});

test("a common-row anchor preserves its origin/width and follows resize without moving its trigger", async () => {
  let row = new DOMRect(32, 78, 400, 50);
  const triggerBox = new DOMRect(240, 80, 192, 44);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.classList.contains("labeled-dropdown-trigger") ? triggerBox : new DOMRect();
  });
  const anchor = { current: { getBoundingClientRect: () => row } };
  render(
    <LabeledDropdown label="Operation" value="All operations" anchorRef={anchor} modal={false}>
      <LabeledDropdownItem current>All operations</LabeledDropdownItem>
    </LabeledDropdown>,
  );
  const trigger = screen.getByRole("button", { name: "Operation All operations" });
  await userEvent.click(trigger);
  const menu = screen.getByRole("menu", { name: "Operation" });
  expect(menu.style.getPropertyValue("--labeled-dropdown-anchor-width")).toBe("400px");
  await waitFor(() => expect(menu.parentElement!.style.transform).toBe("translate(32px, 140px)"));
  row = new DOMRect(40, 70, 480, 56);
  fireEvent(window, new Event("resize"));
  await waitFor(() =>
    expect(menu.style.getPropertyValue("--labeled-dropdown-anchor-width")).toBe("480px"),
  );
  await waitFor(() => expect(menu.parentElement!.style.transform).toBe("translate(40px, 138px)"));
  expect(trigger.getBoundingClientRect()).toEqual(triggerBox);
});

test("keyboard entry reveals a clipped current choice by scrolling only its popup", async () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this.classList.contains("labeled-dropdown-content")) return new DOMRect(10, 60, 200, 100);
    if (this.dataset.framedCurrent === "true")
      return new DOMRect(
        10,
        240 - (this.closest<HTMLElement>(".labeled-dropdown-content")?.scrollTop ?? 0),
        200,
        44,
      );
    return new DOMRect();
  });
  render(
    <LabeledDropdown label="Category" value="Last">
      <LabeledDropdownItem>First</LabeledDropdownItem>
      <LabeledDropdownItem current>Last</LabeledDropdownItem>
    </LabeledDropdown>,
  );
  screen.getByRole("button", { name: "Category Last" }).focus();
  await userEvent.keyboard("{ArrowDown}");
  const menu = screen.getByRole("menu", { name: "Category" });
  expect(screen.getByRole("menuitem", { name: "Last" })).toHaveFocus();
  expect(menu.scrollTop).toBe(124);
  expect(document.documentElement.scrollTop).toBe(0);
  expect(window.scrollY).toBe(0);
});

test("checked menus and Select inputs use the shared touch-only accent policy with hybrid/keyboard and disabled gates", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: !query.includes("hover: hover"),
    addEventListener() {},
    removeEventListener() {},
  }));
  const release = installHoverInput();
  try {
    render(
      <>
        <Frame />
        <PreferenceSelect
          id="theme"
          name="theme"
          label="Theme"
          defaultValue="dark"
          options={[
            { value: "light", label: "Light" },
            { value: "dark", label: "Dark" },
          ]}
        />
      </>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Category Reports" }));
    expect(screen.getByRole("menuitem", { name: "Reports" })).toHaveAttribute(
      "data-state",
      "checked",
    );
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("combobox", { name: "Theme" }));
    expect(screen.getByRole("option", { name: "Dark" })).toHaveAttribute("data-state", "checked");
    pointer(document.body, "pointermove", "touch");
    expect(document.documentElement).toHaveAttribute("data-hover-input", "none");
    const source = postcss.parse(readFileSync("src/common/styles.css", "utf8"));
    let found = false;
    source.walkAtRules("media", (media) => {
      if (media.params !== "(any-hover: none) and (any-pointer: coarse)") return;
      media.walkRules((rule) => {
        if (!rule.selector.includes('[data-state="checked"]')) return;
        found = true;
        expect(rule.selector).toContain(
          ':root[data-hover-input="none"]:not([data-input-modality="keyboard"])',
        );
        expect(rule.selector).toContain("[data-disabled]");
        expect(rule.selector).toContain('[role="option"]');
        expect(rule.selector).toMatch(/\):is\(\s*\[data-state="checked"\]/);
        expect(rule.selector).toContain('[aria-disabled="true"]');
        const values: Record<string, string> = {};
        rule.walkDecls((decl) => {
          values[decl.prop] = decl.value;
        });
        expect(values).toEqual({ color: "var(--accent-ink)", background: "var(--accent)" });
      });
    });
    expect(found).toBe(true);
    pointer(document.body, "pointermove", "mouse");
    expect(document.documentElement).toHaveAttribute("data-hover-input", "mouse");
  } finally {
    release();
  }
});
