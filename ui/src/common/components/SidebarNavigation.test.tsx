import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { SidebarNavigation } from "./SidebarNavigation";

function Menu({
  labels = ["Regions", "Storage usage", "Update history"],
  onSelect = () => undefined,
}: {
  labels?: string[];
  onSelect?: (label: string) => void;
}) {
  const [selected, setSelected] = useState(0);
  return (
    <SidebarNavigation aria-label="Sections">
      {labels.map((label, index) => (
        <button
          key={label}
          aria-current={index === selected ? "page" : undefined}
          onClick={() => {
            setSelected(index);
            onSelect(label);
          }}
        >
          {label}
        </button>
      ))}
    </SidebarNavigation>
  );
}

test("sidebar shortcuts cycle via ordinary menu actions in both directions with wraparound", () => {
  const onSelect = vi.fn();
  render(<Menu onSelect={onSelect} />);
  for (const expected of ["Storage usage", "Update history", "Regions"]) {
    expect(fireEvent.keyDown(document, { key: "ArrowDown", shiftKey: true })).toBe(false);
    expect(screen.getByRole("button", { name: expected })).toHaveAttribute("aria-current", "page");
  }
  fireEvent.keyDown(document, { key: "ArrowUp", shiftKey: true });
  expect(screen.getByRole("button", { name: "Update history" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  expect(onSelect.mock.calls.map(([label]) => label)).toEqual([
    "Storage usage",
    "Update history",
    "Regions",
    "Update history",
  ]);
});

test("held Shift-arrow events never repeat a sidebar switch, but a fresh arrow press does", () => {
  const onSelect = vi.fn();
  render(<Menu onSelect={onSelect} />);
  fireEvent.keyDown(document, { key: "ArrowDown", shiftKey: true });
  for (let index = 0; index < 4; index++) {
    expect(fireEvent.keyDown(document, { key: "ArrowDown", shiftKey: true, repeat: true })).toBe(
      false,
    );
  }
  expect(onSelect.mock.calls.map(([label]) => label)).toEqual(["Storage usage"]);
  fireEvent.keyUp(document, { key: "ArrowDown", shiftKey: true });
  fireEvent.keyDown(document, { key: "ArrowDown", shiftKey: true });
  expect(onSelect).toHaveBeenLastCalledWith("Update history");
  fireEvent.keyUp(document, { key: "ArrowDown", shiftKey: true });
  fireEvent.keyDown(document, { key: "ArrowUp", shiftKey: true });
  fireEvent.keyDown(document, { key: "ArrowUp", shiftKey: true, repeat: true });
  expect(onSelect.mock.calls.map(([label]) => label)).toEqual([
    "Storage usage",
    "Update history",
    "Storage usage",
  ]);
});

test("sidebar cycling permits visible unfocused editors but preserves focused editing and overlays", () => {
  const onSelect = vi.fn();
  render(
    <>
      <Menu onSelect={onSelect} />
      <input aria-label="Setting" />
    </>,
  );
  fireEvent.keyDown(document, { key: "ArrowDown", shiftKey: true });
  expect(onSelect).toHaveBeenCalledOnce();
  const input = screen.getByRole("textbox");
  input.focus();
  expect(fireEvent.keyDown(input, { key: "ArrowDown", shiftKey: true })).toBe(true);
  expect(onSelect).toHaveBeenCalledOnce();
  input.blur();
  for (const role of ["menu", "listbox", "dialog"]) {
    const overlay = document.createElement("div");
    overlay.setAttribute("role", role);
    document.body.append(overlay);
    expect(fireEvent.keyDown(document, { key: "ArrowDown", shiftKey: true })).toBe(true);
    overlay.remove();
  }
  for (const flags of [
    { ctrlKey: true },
    { metaKey: true },
    { altKey: true },
    { isComposing: true },
    { keyCode: 229 },
  ])
    expect(fireEvent.keyDown(document, { key: "ArrowDown", shiftKey: true, ...flags })).toBe(true);
  expect(fireEvent.keyDown(document, { key: "ArrowDown" })).toBe(true);
  expect(onSelect).toHaveBeenCalledOnce();
});

test("a single menu item is a no-op and an inactive menu never takes Map tilt keys", () => {
  const onSelect = vi.fn();
  const view = render(<Menu labels={["Users"]} onSelect={onSelect} />);
  expect(fireEvent.keyDown(document, { key: "ArrowUp", shiftKey: true })).toBe(false);
  expect(onSelect).not.toHaveBeenCalled();
  view.rerender(
    <>
      <div hidden>
        <Menu onSelect={onSelect} />
      </div>
      <main aria-label="Map">
        <button>Canvas</button>
      </main>
    </>,
  );
  expect(
    fireEvent.keyDown(screen.getByRole("button", { name: "Canvas" }), {
      key: "ArrowDown",
      shiftKey: true,
    }),
  ).toBe(true);
  expect(onSelect).not.toHaveBeenCalled();
});

test("rapid sidebar presses advance while a route transition has not committed", () => {
  const selected = vi.fn();
  render(
    <SidebarNavigation aria-label="Delayed navigation">
      {["Regions", "Storage usage", "Update history"].map((label, index) => (
        <button
          key={label}
          aria-current={index === 0 ? "page" : undefined}
          onClick={() => selected(label)}
        >
          {label}
        </button>
      ))}
    </SidebarNavigation>,
  );
  for (let i = 0; i < 3; i++) fireEvent.keyDown(document, { key: "ArrowDown", shiftKey: true });
  expect(selected.mock.calls.map(([label]) => label)).toEqual([
    "Storage usage",
    "Update history",
    "Regions",
  ]);
  fireEvent.click(screen.getByRole("button", { name: "Storage usage" }));
  fireEvent.keyDown(document, { key: "ArrowUp", shiftKey: true });
  expect(selected).toHaveBeenLastCalledWith("Regions");
});

test("explicit grouped phone sections keep rapid shortcut order without scraping hidden items", () => {
  const selected = vi.fn();
  render(
    <SidebarNavigation
      aria-label="Settings sections"
      pickerLabel="Settings"
      compact
      value="application"
      onNavigate={selected}
      items={[
        { value: "application", label: "Application settings", group: "Application" },
        { value: "unavailable", label: "Unavailable", group: "Application", disabled: true },
        { value: "configuration", label: "Helm configuration", group: "Deployment" },
        { value: "history", label: "History", group: "Deployment" },
      ]}
    />,
  );
  expect(screen.getByRole("button")).toHaveAccessibleName("Settings Application settings");
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  for (let i = 0; i < 3; i++) fireEvent.keyDown(document, { key: "ArrowDown", shiftKey: true });
  fireEvent.keyDown(document, { key: "ArrowUp", shiftKey: true });
  expect(selected.mock.calls.map(([value]) => value)).toEqual([
    "configuration",
    "history",
    "application",
    "history",
  ]);
});
