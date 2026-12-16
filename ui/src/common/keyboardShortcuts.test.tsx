import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ReactNode, useRef, useState } from "react";
import { describe, expect, test, vi } from "vitest";
import { DateInput } from "./components/DateInput";
import { PageNavigation } from "./components/PageNavigation";
import { installFocusVisibility } from "./focusVisibility";
import { shortcutForKey, useKeyboardShortcut } from "./keyboardShortcuts";

function Commands({ run, children }: { run: (value: unknown) => void; children?: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  useKeyboardShortcut("tab", ref, (value) => {
    run(value);
    return true;
  });
  return (
    <main ref={ref}>
      <button>Ordinary control</button>
      {children}
    </main>
  );
}
function Pager({
  name,
  initial = 12,
  busy = false,
  primary = false,
}: {
  name: string;
  initial?: number;
  busy?: boolean;
  primary?: boolean;
}) {
  const [page, setPage] = useState(initial);
  return (
    <section data-paging-region aria-label={name}>
      <button>{name} row</button>
      <PageNavigation
        label={name + " pages"}
        value={{ page, totalPages: 58 }}
        onPage={setPage}
        busy={busy}
        keyboardDefault={primary}
      />
    </section>
  );
}

function BaseMapCommands({
  base,
  permanent,
}: {
  base: (key: string) => void;
  permanent: () => boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  useKeyboardShortcut("stats", ref, () => permanent());
  useKeyboardShortcut("map-base", ref, (shortcut) => {
    if (shortcut.kind !== "map-base") return false;
    base(shortcut.key);
    return true;
  });
  return (
    <main ref={ref}>
      <button>Map surface</button>
    </main>
  );
}

function RoadCoverageCommands({
  run,
  children,
  hidden = false,
}: {
  run: () => void;
  children?: ReactNode;
  hidden?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useKeyboardShortcut("road-coverage", ref, () => {
    run();
    return true;
  });
  return (
    <div role="dialog" hidden={hidden}>
      <button>Coverage control</button>
      <input type="search" aria-label="Coverage search" />
      <input type="checkbox" ref={ref} />
      {children}
    </div>
  );
}

describe("keyboard shortcuts", () => {
  test("Road Coverage U ignores the unfocused search, protects typing and suppresses repeats", async () => {
    const run = vi.fn();
    render(<RoadCoverageCommands run={run} />);
    const control = screen.getByRole("button"),
      search = screen.getByRole("searchbox");
    control.focus();
    for (const key of ["u", "U"]) expect(fireEvent.keyDown(control, { key })).toBe(false);
    expect(run).toHaveBeenCalledTimes(2);
    expect(fireEvent.keyDown(control, { key: "u", repeat: true })).toBe(false);
    for (const flags of [
      { ctrlKey: true },
      { metaKey: true },
      { altKey: true },
      { isComposing: true },
      { keyCode: 229 },
    ]) {
      expect(fireEvent.keyDown(control, { key: "u", ...flags })).toBe(true);
    }
    search.focus();
    await userEvent.keyboard("uU");
    expect(search).toHaveValue("uU");
    expect(run).toHaveBeenCalledTimes(2);
    expect(search).toHaveFocus();
  });

  test("Road Coverage U respects hidden scopes, menus and the topmost dialog", () => {
    const run = vi.fn();
    const view = render(<RoadCoverageCommands run={run} hidden />);
    expect(fireEvent.keyDown(document, { key: "u" })).toBe(true);
    for (const role of ["dialog", "menu", "listbox"]) {
      view.rerender(
        <RoadCoverageCommands run={run}>
          <div role={role}>
            <button>Overlay control</button>
          </div>
        </RoadCoverageCommands>,
      );
      const control = screen.getByRole("button", { name: "Overlay control" });
      control.focus();
      expect(fireEvent.keyDown(control, { key: "u" })).toBe(true);
    }
    expect(run).not.toHaveBeenCalled();
  });

  test("base-map initials are fallbacks, never overrides for assigned or reserved keys", () => {
    const base = vi.fn(),
      permanent = vi.fn(() => false);
    render(<BaseMapCommands base={base} permanent={permanent} />);
    for (const key of ["c", "r", "f"]) fireEvent.keyDown(document, { key });
    expect(base).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: "m" });
    expect(permanent).toHaveBeenCalledOnce();
    expect(base).not.toHaveBeenCalled();
    for (const key of ["a", "o", "s", "u"]) fireEvent.keyDown(document, { key });
    expect(base.mock.calls.map(([key]) => key)).toEqual(["a", "o", "s", "u"]);
    fireEvent.keyDown(document, { key: "s", repeat: true });
    expect(base).toHaveBeenCalledTimes(4);
  });

  test("slash focuses the page search without typing it, while a focused search accepts slash", async () => {
    const user = userEvent.setup();
    render(
      <Commands run={vi.fn()}>
        <input type="search" aria-label="Page search" />
        <input type="text" aria-label="Other input" />
      </Commands>,
    );
    await user.click(screen.getByRole("button"));
    await user.keyboard("/");
    const search = screen.getByRole("searchbox");
    expect(search).toHaveFocus();
    expect(search).toHaveValue("");
    await user.keyboard("oak/");
    expect(search).toHaveValue("oak/");
    await user.click(screen.getByLabelText("Other input"));
    await user.keyboard("/");
    expect(screen.getByLabelText("Other input")).toHaveValue("/");
    expect(screen.getByLabelText("Other input")).toHaveFocus();
  });
  test("slash prefers the focused paging region and ignores disabled/read-only searches", () => {
    render(
      <Commands run={vi.fn()}>
        <input type="search" aria-label="Disabled search" disabled />
        <input type="search" aria-label="Read-only search" readOnly />
        <section data-paging-region>
          <input type="search" aria-label="First search" />
        </section>
        <section data-paging-region>
          <button>Second table</button>
          <input type="search" aria-label="Second search" />
        </section>
      </Commands>,
    );
    const button = screen.getByRole("button", { name: "Second table" });
    button.focus();
    expect(fireEvent.keyDown(button, { key: "/" })).toBe(false);
    expect(screen.getByLabelText("Second search")).toHaveFocus();
  });
  test("the topmost dialog owns slash, and a dialog without search does not fall through", () => {
    const view = render(
      <Commands run={vi.fn()}>
        <input type="search" aria-label="Background search" />
        <div role="dialog">
          <button>Modal control</button>
          <input type="search" aria-label="Dialog search" />
        </div>
      </Commands>,
    );
    screen.getByRole("button", { name: "Modal control" }).focus();
    fireEvent.keyDown(document.activeElement!, { key: "/" });
    expect(screen.getByLabelText("Dialog search")).toHaveFocus();
    view.rerender(
      <Commands run={vi.fn()}>
        <input type="search" aria-label="Background search" />
        <div role="dialog">
          <button>Modal control</button>
        </div>
      </Commands>,
    );
    screen.getByRole("button", { name: "Modal control" }).focus();
    expect(fireEvent.keyDown(document.activeElement!, { key: "/" })).toBe(true);
    expect(screen.getByRole("button", { name: "Modal control" })).toHaveFocus();
  });
  test("hidden searches, open menus, modifiers and composition retain ownership", () => {
    render(
      <Commands run={vi.fn()}>
        <div hidden>
          <input type="search" aria-label="Hidden search" />
        </div>
        <input type="search" aria-label="Visible search" />
        <div role="menu">
          <button role="menuitem">Menu item</button>
        </div>
      </Commands>,
    );
    const item = screen.getByRole("menuitem");
    item.focus();
    expect(fireEvent.keyDown(item, { key: "/" })).toBe(true);
    expect(item).toHaveFocus();
    for (const flags of [
      { ctrlKey: true },
      { metaKey: true },
      { altKey: true },
      { isComposing: true },
      { keyCode: 229 },
    ]) {
      expect(fireEvent.keyDown(item, { key: "/", ...flags })).toBe(true);
    }
    expect(screen.getByLabelText("Visible search")).not.toHaveFocus();
  });
  test("holding the focus shortcut does not fill the newly focused field with slashes", () => {
    render(
      <Commands run={vi.fn()}>
        <input type="search" aria-label="Search" />
      </Commands>,
    );
    const search = screen.getByRole("searchbox");
    expect(fireEvent.keyDown(document, { key: "/", code: "Slash" })).toBe(false);
    expect(search).toHaveFocus();
    expect(fireEvent.keyDown(search, { key: "/", code: "Slash", repeat: true })).toBe(false);
    fireEvent.keyUp(search, { key: "/", code: "Slash" });
    expect(fireEvent.keyDown(search, { key: "/", code: "Slash" })).toBe(true);
  });
  test("an opted-in persistent search permits navigation only while unfocused", () => {
    const run = vi.fn();
    render(
      <Commands run={run}>
        <input type="search" data-unfocused-shortcuts aria-label="Regions search" />
      </Commands>,
    );
    const button = screen.getByRole("button"),
      search = screen.getByRole("searchbox");
    button.focus();
    expect(fireEvent.keyDown(button, { key: "2" })).toBe(false);
    expect(run).toHaveBeenCalledTimes(1);
    search.focus();
    expect(fireEvent.keyDown(search, { key: "3" })).toBe(true);
    expect(run).toHaveBeenCalledTimes(1);
  });
  test("handled shortcuts do not activate focus rings, but preserve navigation already initiated by Tab", () => {
    const dispose = installFocusVisibility(),
      run = vi.fn();
    const view = render(<Commands run={run} />);
    try {
      fireEvent.keyDown(document, { key: "2" });
      expect(run).toHaveBeenCalledTimes(1);
      expect(document.documentElement.dataset.inputModality).toBe("pointer");
      fireEvent.keyDown(document, { key: "Tab" });
      fireEvent.keyDown(document, { key: "3" });
      expect(document.documentElement.dataset.inputModality).toBe("keyboard");
      fireEvent.pointerDown(screen.getByRole("button"));
      fireEvent.keyDown(document, { key: "4" });
      expect(document.documentElement.dataset.inputModality).toBe("pointer");
    } finally {
      view.unmount();
      dispose();
    }
  });
  test.each([
    ["1", false, { kind: "tab", path: "/" }],
    ["o", false, { kind: "helm-config", view: "overridden" }],
    ["4", false, { kind: "tab", path: "/data-sync" }],
    ["ArrowLeft", false, { kind: "page", delta: -1 }],
    ["ArrowRight", true, { kind: "page", delta: 5 }],
    ["C", true, { kind: "map", action: "coverage" }],
    ["r", false, { kind: "map", action: "routes" }],
    ["f", false, { kind: "map", action: "fit" }],
    ["a", false, { kind: "osm-regions", action: "show-all" }],
    ["A", true, { kind: "osm-regions", action: "show-all" }],
    ["U", true, { kind: "road-coverage", action: "show-unnamed" }],
    ["/", false, { kind: "search" }],
    ["M", true, { kind: "stats", group: "month" }],
    ["y", false, { kind: "stats", group: "year" }],
  ])("recognizes %s with Shift=%s", (key, shiftKey, expected) => {
    expect(shortcutForKey(new KeyboardEvent("keydown", { key, shiftKey }))).toEqual(expected);
  });
  test.each([
    { ctrlKey: true },
    { metaKey: true },
    { altKey: true },
    { isComposing: true },
    { keyCode: 229 },
  ])("preserves browser/composition keys (%o)", (flags) => {
    expect(shortcutForKey(new KeyboardEvent("keydown", { key: "1", ...flags }))).toBeUndefined();
  });
  test.each(["search", "text", "email", "url", "number", "date", "time"])(
    "blocks shortcuts with a visible unfocused %s input",
    (type) => {
      const run = vi.fn();
      render(
        <Commands run={run}>
          <input type={type} />
        </Commands>,
      );
      const control = screen.getByRole("button");
      control.focus();
      expect(fireEvent.keyDown(control, { key: "2" })).toBe(true);
      expect(run).not.toHaveBeenCalled();
    },
  );
  test("ignores hidden fields and receives number keys while ordinary controls have focus", () => {
    const run = vi.fn();
    render(
      <Commands run={run}>
        <div hidden>
          <input type="search" />
        </div>
        <div style={{ display: "none" }}>
          <textarea />
        </div>
        <input type="checkbox" aria-label="Choice" />
      </Commands>,
    );
    for (const control of [screen.getByRole("button"), screen.getByRole("checkbox")]) {
      control.focus();
      expect(fireEvent.keyDown(control, { key: "3" })).toBe(false);
    }
    expect(run).toHaveBeenCalledTimes(2);
    expect(run).toHaveBeenLastCalledWith({ kind: "tab", path: "/stats" });
  });
  test("lets focused date controls and selects own their keyboard input", () => {
    const run = vi.fn();
    render(
      <Commands run={run}>
        <input type="date" aria-label="Date" />
        <select aria-label="Selection">
          <option>One</option>
        </select>
      </Commands>,
    );
    for (const control of [screen.getByLabelText("Date"), screen.getByLabelText("Selection")]) {
      control.focus();
      expect(fireEvent.keyDown(control, { key: "1" })).toBe(true);
    }
    expect(run).not.toHaveBeenCalled();
  });
  test("allows tab shortcuts around unfocused shared date fields but protects editing and open calendars", async () => {
    const run = vi.fn(),
      user = userEvent.setup();
    render(
      <Commands run={run}>
        <label>
          <input type="radio" name="range" />
          Specific date range
        </label>
        <DateInput aria-label="Start date" defaultValue="2026-11-27" />
      </Commands>,
    );
    const radio = screen.getByRole("radio");
    await user.click(radio);
    for (const key of ["1", "2", "3", "4"]) fireEvent.keyDown(radio, { key });
    expect(run.mock.calls.map(([command]) => command.path)).toEqual([
      "/",
      "/map",
      "/stats",
      "/data-sync",
    ]);
    const field = screen.getByLabelText("Start date");
    field.focus();
    for (const key of ["1", "2", "3", "4"]) fireEvent.keyDown(field, { key });
    expect(run).toHaveBeenCalledTimes(4);
    await user.keyboard("{Alt>}{ArrowDown}{/Alt}");
    const next = screen.getByRole("button", { name: "Next month" });
    next.focus();
    fireEvent.keyDown(next, { key: "2" });
    expect(run).toHaveBeenCalledTimes(4);
    await user.click(screen.getByRole("button", { name: "Ordinary control" }));
    fireEvent.keyDown(screen.getByRole("button", { name: "Ordinary control" }), { key: "3" });
    expect(run).toHaveBeenCalledTimes(5);
  });
  test("suppresses bare keys for displayed textareas and editable surfaces even when unfocused", () => {
    const run = vi.fn();
    const view = render(
      <Commands run={run}>
        <textarea aria-label="Notes" />
      </Commands>,
    );
    fireEvent.keyDown(screen.getByRole("button"), { key: "4" });
    expect(run).not.toHaveBeenCalled();
    view.rerender(
      <Commands run={run}>
        <div contentEditable role="textbox" suppressContentEditableWarning>
          Draft
        </div>
      </Commands>,
    );
    fireEvent.keyDown(screen.getByRole("button"), { key: "4" });
    expect(run).not.toHaveBeenCalled();
  });
  test("leaves visible menu typeahead and modal focus scopes alone", () => {
    const run = vi.fn();
    const view = render(
      <Commands run={run}>
        <div role="menu">
          <button role="menuitem">Item</button>
        </div>
      </Commands>,
    );
    fireEvent.keyDown(document, { key: "2" });
    expect(run).not.toHaveBeenCalled();
    view.rerender(
      <Commands run={run}>
        <div role="dialog" aria-label="Review">
          <button>Close</button>
        </div>
      </Commands>,
    );
    fireEvent.keyDown(screen.getByRole("button", { name: "Close" }), { key: "2" });
    expect(run).not.toHaveBeenCalled();
  });
  test("pages one owning table with clamped steps, using the main table by default", () => {
    render(
      <main>
        <button>Content</button>
        <Pager name="Files" />
        <Pager name="History" primary />
      </main>,
    );
    const history = screen.getByRole("navigation", { name: "History pages" }),
      files = screen.getByRole("navigation", { name: "Files pages" });
    fireEvent.keyDown(screen.getByRole("button", { name: "Content" }), {
      key: "ArrowRight",
      shiftKey: true,
    });
    expect(history).toHaveTextContent("Page 17 of 58");
    expect(files).toHaveTextContent("Page 12 of 58");
    const row = screen.getByRole("button", { name: "Files row" });
    row.focus();
    fireEvent.keyDown(row, { key: "ArrowLeft", shiftKey: true });
    expect(files).toHaveTextContent("Page 7 of 58");
    fireEvent.keyDown(row, { key: "ArrowLeft", shiftKey: true, repeat: true });
    expect(files).toHaveTextContent("Page 2 of 58");
    fireEvent.keyDown(row, { key: "ArrowLeft", shiftKey: true, repeat: true });
    expect(files).toHaveTextContent("Page 1 of 58");
    fireEvent.keyDown(row, { key: "ArrowLeft" });
    expect(files).toHaveTextContent("Page 1 of 58");
    expect(history).toHaveTextContent("Page 17 of 58");
    const content = screen.getByRole("button", { name: "Content" });
    content.focus();
    fireEvent.keyDown(content, { key: "ArrowRight" });
    expect(files).toHaveTextContent("Page 2 of 58");
  });
  test("keeps busy pager states steady while ignoring repeated keyboard activation", () => {
    render(<Pager name="Busy" busy />);
    const nav = screen.getByRole("navigation");
    for (const b of within(nav).getAllByRole("button")) expect(b).toBeEnabled();
    fireEvent.keyDown(screen.getByRole("button", { name: "Busy row" }), { key: "ArrowRight" });
    expect(nav).toHaveTextContent("Page 12 of 58");
  });
  test("chooses the deepest table region when a detail pager is nested inside another", () => {
    render(
      <section data-paging-region>
        <PageNavigation
          label="Outer"
          value={{ page: 1, totalPages: 8 }}
          onPage={vi.fn()}
          keyboardDefault
        />
        <Pager name="Nested" />
      </section>,
    );
    const row = screen.getByRole("button", { name: "Nested row" });
    row.focus();
    fireEvent.keyDown(row, { key: "ArrowRight" });
    expect(screen.getByRole("navigation", { name: "Nested pages" })).toHaveTextContent(
      "Page 13 of 58",
    );
    expect(screen.getByRole("navigation", { name: "Outer" })).toHaveTextContent("Page 1 of 8");
  });
  test("falls back to the primary table after the remembered region leaves the viewport", () => {
    render(
      <main>
        <button>Content</button>
        <Pager name="Files" />
        <Pager name="History" primary />
      </main>,
    );
    const row = screen.getByRole("button", { name: "Files row" });
    row.focus();
    fireEvent.keyDown(row, { key: "ArrowRight" });
    expect(screen.getByRole("navigation", { name: "Files pages" })).toHaveTextContent(
      "Page 13 of 58",
    );
    vi.spyOn(
      screen.getByRole("region", { name: "Files" }),
      "getBoundingClientRect",
    ).mockReturnValue({
      top: -100,
      bottom: -50,
      left: 0,
      right: 200,
      width: 200,
      height: 50,
    } as DOMRect);
    const content = screen.getByRole("button", { name: "Content" });
    content.focus();
    fireEvent.keyDown(content, { key: "ArrowRight" });
    expect(screen.getByRole("navigation", { name: "History pages" })).toHaveTextContent(
      "Page 13 of 58",
    );
    expect(screen.getByRole("navigation", { name: "Files pages" })).toHaveTextContent(
      "Page 13 of 58",
    );
  });
  test("pages only the modal outside its search field and preserves focused text editing", () => {
    const view = render(
      <>
        <Pager name="Background" primary />
        <div role="dialog" aria-label="Details">
          <Pager name="Dialog" />
        </div>
      </>,
    );
    fireEvent.keyDown(document, { key: "ArrowRight" });
    expect(screen.getByRole("navigation", { name: "Dialog pages" })).toHaveTextContent(
      "Page 13 of 58",
    );
    expect(screen.getByRole("navigation", { name: "Background pages" })).toHaveTextContent(
      "Page 12 of 58",
    );
    view.rerender(
      <>
        <Pager name="Background" primary />
        <div role="dialog" aria-label="Details">
          <input type="search" />
          <Pager name="Dialog" />
        </div>
      </>,
    );
    fireEvent.keyDown(document, { key: "ArrowRight" });
    expect(screen.getByRole("navigation", { name: "Dialog pages" })).toHaveTextContent(
      "Page 13 of 58",
    );
    expect(screen.getByRole("navigation", { name: "Background pages" })).toHaveTextContent(
      "Page 12 of 58",
    );
    const search = screen.getByRole("searchbox");
    search.focus();
    for (const shiftKey of [false, true])
      for (const key of ["ArrowLeft", "ArrowRight"]) {
        expect(fireEvent.keyDown(search, { key, shiftKey })).toBe(true);
        expect(screen.getByRole("navigation", { name: "Dialog pages" })).toHaveTextContent(
          "Page 13 of 58",
        );
      }
    const next = within(screen.getByRole("navigation", { name: "Dialog pages" })).getByRole(
      "button",
      { name: "Next" },
    );
    next.focus();
    expect(fireEvent.keyDown(next, { key: "ArrowRight", shiftKey: true })).toBe(false);
    expect(screen.getByRole("navigation", { name: "Dialog pages" })).toHaveTextContent(
      "Page 18 of 58",
    );
    expect(fireEvent.keyDown(next, { key: "ArrowLeft", shiftKey: true })).toBe(false);
    expect(screen.getByRole("navigation", { name: "Dialog pages" })).toHaveTextContent(
      "Page 13 of 58",
    );
    expect(screen.getByRole("navigation", { name: "Background pages" })).toHaveTextContent(
      "Page 12 of 58",
    );
  });
  test("removes document handlers and paging targets when their owners unmount", () => {
    const run = vi.fn();
    const view = render(<Commands run={run} />);
    fireEvent.keyDown(document, { key: "1" });
    expect(run).toHaveBeenCalledTimes(1);
    view.unmount();
    expect(fireEvent.keyDown(document, { key: "1" })).toBe(true);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
