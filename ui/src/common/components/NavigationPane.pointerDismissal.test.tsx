import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { DateRangePicker } from "../../user/components/DateRangePicker";
import { LabeledDropdown, LabeledDropdownEditor, LabeledDropdownItem } from "./LabeledDropdown";
import { NavigationPane } from "./NavigationPane";
import { RetainedTab } from "./RetainedTab";

const paneBounds = new DOMRect(8, 96, 336, 784);
const popupBounds = new DOMRect(24, 260, 304, 280);
const key = "workouts:navigation-pane:collapsed";
afterEach(() => vi.unstubAllGlobals());

function pointer(
  target: HTMLElement,
  type: string,
  point = { x: 180, y: 740 },
  pointerType = "touch",
) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    clientX: point.x,
    clientY: point.y,
  });
  Object.defineProperties(event, {
    pointerType: { value: pointerType },
    pointerId: { value: 1 },
    isPrimary: { value: true },
  });
  fireEvent(target, event);
  return event;
}

async function setupPane(menuLabel = "Base map", automatic = true, portalBounds = popupBounds) {
  const geometry = { pane: paneBounds };
  localStorage.setItem(key, "true");
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: automatic ? query.includes("reduced-motion") : true,
    addEventListener() {},
    removeEventListener() {},
  }));
  const sizing = document.createElement("style");
  sizing.textContent = ".navigation-pane-content{width:335px}";
  document.head.append(sizing);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this.classList.contains("map-host")) return 440;
    return this.classList.contains("navigation-pane") ? 320 : 0;
  });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this.classList.contains("navigation-pane"))
      return this.dataset.surfaceOpen === "true"
        ? geometry.pane
        : new DOMRect(geometry.pane.left, geometry.pane.top, 44, geometry.pane.height);
    if (this.classList.contains("labeled-dropdown-content")) return portalBounds;
    if (this.classList.contains("labeled-dropdown-trigger"))
      return new DOMRect(24, menuLabel === "Base map" ? 196 : 140, 304, 44);
    if (this.tagName === "H3") return new DOMRect(24, 104, 304, 18);
    if (this.textContent === "Pane action") return new DOMRect(24, 718, 304, 44);
    return new DOMRect();
  });
  const selected = vi.fn();
  const custom = vi.fn();
  const action = vi.fn();
  const outsideAction = vi.fn();
  const fetch = vi.spyOn(globalThis, "fetch");
  function Fixture({ active }: { active: boolean }) {
    const [family, setFamily] = useState("Road");
    const [query, setQuery] = useState("Retained query");
    return (
      <>
        <header>
          <button onClick={outsideAction}>Header target</button>
        </header>
        <RetainedTab id="map" active={active}>
          <main className="map-host">
            <NavigationPane
              title="Workout Routes"
              autoCollapseCanvasWidth={automatic ? 696 : undefined}
            >
              <h3>Workout routes</h3>
              <DateRangePicker
                range="last-30-days"
                recent={[]}
                onSelect={selected}
                onCustom={custom}
              />
              <LabeledDropdown label="Base map" value={family} ariaLabel="Select base map">
                {["Automatic", "Road"].map((name) => (
                  <LabeledDropdownItem
                    key={name}
                    current={name === family}
                    onSelect={() => {
                      selected(name);
                      setFamily(name);
                    }}
                  >
                    {name}
                  </LabeledDropdownItem>
                ))}
                <LabeledDropdownEditor>
                  <input
                    aria-label="Popup query"
                    value={query}
                    onChange={(event) => setQuery(event.currentTarget.value)}
                  />
                </LabeledDropdownEditor>
              </LabeledDropdown>
              <button onClick={action}>Pane action</button>
              <input aria-label="Pane editor" defaultValue="Retained native draft" />
              <label>
                <input type="checkbox" defaultChecked />
                Checked route
              </label>
            </NavigationPane>
            <button onClick={outsideAction}>Map target</button>
          </main>
        </RetainedTab>
      </>
    );
  }
  const view = render(<Fixture active />);
  const pane = view.container.querySelector<HTMLElement>(".navigation-pane")!;
  const trigger = within(pane).getByRole("button", {
    name: `Select ${menuLabel.toLowerCase()}`,
    hidden: true,
  });
  const actionTarget = within(pane).getByRole("button", { name: "Pane action", hidden: true });
  const mapTarget = screen.getByRole("button", { name: "Map target" });
  const headerTarget = screen.getByRole("button", { name: "Header target" });
  const show = async () => {
    fireEvent.click(
      await screen.findByRole("button", { name: "Preview Workout Routes navigation" }),
    );
    await waitFor(() => expect(pane).toHaveAttribute("data-surface-open", "true"));
  };
  await show();
  const open = async () => {
    pointer(trigger, "pointerdown", { x: 180, y: 160 });
    pointer(trigger, "pointerup", { x: 180, y: 160 });
    fireEvent.click(trigger, { detail: 1 });
    const popup = screen.getByRole("menu", { name: menuLabel });
    // Allow the primitive's delayed document listener to attach, as in a real gesture.
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(document.body.style.pointerEvents).toBe("none");
    return popup;
  };
  const popup = await open();
  return {
    pane,
    trigger,
    actionTarget,
    mapTarget,
    headerTarget,
    popup,
    geometry,
    selected,
    custom,
    action,
    outsideAction,
    fetch,
    show,
    open,
    activity: (active: boolean) => view.rerender(<Fixture active={active} />),
    cleanup: () => {
      view.unmount();
      sizing.remove();
    },
  };
}

test.each(
  ["Base map", "Date range"].flatMap((menu) =>
    ["touch", "pen", "mouse"].flatMap((kind) =>
      [
        { area: "heading", x: 180, y: 112 },
        { area: "background", x: 200, y: 850 },
        { area: "control", x: 180, y: 740 },
        { area: "scrollbar", x: 343.75, y: 620 },
      ].map((point) => ({ menu, kind, ...point })),
    ),
  ),
)(
  "$menu: retargeted $kind on pane $area closes only the menu and consumes the compatibility action once",
  async ({ menu, kind, x, y }) => {
    const view = await setupPane(menu);
    try {
      // A prior hover can have left the pane while its modal menu held it open.
      pointer(document.body, "pointermove", { x: 400, y: 700 }, "mouse");
      expect(view.pane).toHaveAttribute("data-open", "true");
      const down = pointer(document.body, "pointerdown", { x, y }, kind);
      expect(view.trigger).toHaveAttribute("aria-expanded", "false");
      expect(down.defaultPrevented).toBe(true);
      expect(view.pane).toHaveAttribute("data-open", "true");
      pointer(document.body, "pointerup", { x, y }, kind);
      // Model compatibility retargeting after modal pointer blocking has been released.
      fireEvent.click(view.actionTarget, { clientX: x, clientY: y, detail: 1 });
      await waitFor(() => expect(view.trigger).toHaveFocus());
      expect(view.action).not.toHaveBeenCalled();
      expect(view.popup.isConnected).toBe(false);
      expect(view.pane.parentElement).toHaveAttribute("data-pinned", "false");
      expect(within(view.pane).getByLabelText("Pane editor")).toHaveValue("Retained native draft");
      expect(within(view.pane).getByRole("checkbox", { name: "Checked route" })).toBeChecked();
      expect(view.selected).not.toHaveBeenCalled();
      expect(view.trigger).toHaveTextContent(menu === "Base map" ? "Road" : "Last 30 days");
      expect(view.custom).not.toHaveBeenCalled();
      expect(view.fetch).not.toHaveBeenCalled();
      pointer(view.actionTarget, "pointerdown", { x: 180, y: 740 }, kind);
      pointer(view.actionTarget, "pointerup", { x: 180, y: 740 }, kind);
      fireEvent.click(view.actionTarget, { detail: 1 });
      expect(view.action).toHaveBeenCalledOnce();
      expect(view.pane).toHaveAttribute("data-open", "true");
      await view.open();
      await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
      expect(screen.getByRole("menu", { name: menu })).toBeInTheDocument();
      expect(view.trigger).toHaveAttribute("aria-expanded", "true");
    } finally {
      view.cleanup();
    }
  },
);

test.each([
  { x: 8, y: 700, inside: true, edge: "left" },
  { x: 180, y: 96, inside: true, edge: "top" },
  { x: 343.99, y: 879.99, inside: true, edge: "inner bottom/right" },
  { x: 7.99, y: 700, inside: false, edge: "before left" },
  { x: 344, y: 700, inside: false, edge: "right/map" },
  { x: 180, y: 880, inside: false, edge: "bottom" },
  { x: 180, y: 95.99, inside: false, edge: "above/header" },
])(
  "the pane border box classifies $edge, not its inner client width or reserved rail",
  async ({ x, y, inside }) => {
    const view = await setupPane();
    try {
      pointer(document.documentElement, "pointerdown", { x, y });
      pointer(document.documentElement, "pointerup", { x, y });
      fireEvent.click(document.documentElement, { clientX: x, clientY: y, detail: 1 });
      expect(view.pane).toHaveAttribute("data-open", String(inside));
      await waitFor(() => expect(view.popup.isConnected).toBe(false));
      expect(view.selected).not.toHaveBeenCalled();
    } finally {
      view.cleanup();
    }
  },
);

test.each(["map", "header"])(
  "true retargeted %s taps close pane and popup, consuming only the first gesture",
  async (outside) => {
    const view = await setupPane();
    try {
      const point = outside === "map" ? { x: 400, y: 700 } : { x: 180, y: 40 };
      const target = outside === "map" ? view.mapTarget : view.headerTarget;
      pointer(document.body, "pointerdown", point);
      pointer(document.body, "pointerup", point);
      fireEvent.click(target, { clientX: point.x, clientY: point.y, detail: 1 });
      target.focus();
      await waitFor(() => expect(view.popup.isConnected).toBe(false));
      expect(view.pane).toHaveAttribute("data-open", "false");
      expect(view.outsideAction).not.toHaveBeenCalled();
      expect(target).toHaveFocus();
      pointer(target, "pointerdown", point);
      pointer(target, "pointerup", point);
      fireEvent.click(target, { detail: 1 });
      expect(view.outsideAction).toHaveBeenCalledOnce();
      expect(view.selected).not.toHaveBeenCalled();
      expect(view.fetch).not.toHaveBeenCalled();
      await view.show();
      expect(view.trigger).toHaveAttribute("aria-expanded", "false");
    } finally {
      view.cleanup();
    }
  },
);

test("owned popup content stays owned while a newer independent popup keeps its gesture", async () => {
  const view = await setupPane("Base map", true, new DOMRect(24, 260, 400, 280));
  try {
    const item = within(view.popup).getByRole("menuitem", { name: "Road" });
    // Logical portal ownership wins even when the physical popup extends beyond the pane.
    pointer(item, "pointerdown", { x: 400, y: 300 });
    expect(view.pane).toHaveAttribute("data-open", "true");
    pointer(view.popup, "pointerdown", { x: 423.75, y: 500 });
    expect(view.trigger).toHaveAttribute("aria-expanded", "true");
    expect(view.selected).not.toHaveBeenCalled();
    const unrelated = document.createElement("div");
    unrelated.setAttribute("role", "menu");
    const choice = document.createElement("button");
    choice.setAttribute("role", "menuitem");
    const choose = vi.fn();
    choice.addEventListener("click", choose);
    unrelated.append(choice);
    document.body.append(unrelated);
    try {
      const event = pointer(choice, "pointerdown", { x: 180, y: 740 });
      expect(event.defaultPrevented).toBe(false);
      expect(view.pane).toHaveAttribute("data-open", "false");
      await waitFor(() => expect(view.popup.isConnected).toBe(false));
      choice.focus();
      pointer(choice, "pointerup", { x: 180, y: 740 });
      fireEvent.click(choice, { detail: 1 });
      expect(choose).toHaveBeenCalledOnce();
      pointer(choice, "pointerdown", { x: 180, y: 740 });
      pointer(choice, "pointerup", { x: 180, y: 740 });
      fireEvent.click(choice, { detail: 1 });
      expect(choose).toHaveBeenCalledTimes(2);
      expect(choice).toHaveFocus();
    } finally {
      unrelated.remove();
    }
  } finally {
    view.cleanup();
  }
});

test.each(["inside", "outside"])(
  "a genuine %s-pane editor keeps native focus and selection when the popup retires",
  async (location) => {
    const view = await setupPane();
    const external = document.createElement("input");
    external.value = "Native outside draft";
    if (location === "outside") document.body.append(external);
    try {
      const editor =
        location === "inside"
          ? (within(view.pane).getByLabelText("Pane editor") as HTMLInputElement)
          : external;
      const point = { x: location === "inside" ? 180 : 400, y: 740 };
      expect(pointer(editor, "pointerdown", point).defaultPrevented).toBe(false);
      editor.focus();
      pointer(editor, "pointerup", point);
      fireEvent.click(editor, { detail: 1 });
      await waitFor(() => expect(view.popup.isConnected).toBe(false));
      expect(editor).toHaveFocus();
      editor.setSelectionRange(0, 6);
      expect(editor.selectionEnd).toBe(6);
      expect(fireEvent.copy(editor)).toBe(true);
      expect(view.pane).toHaveAttribute("data-open", String(location === "inside"));
      expect(view.selected).not.toHaveBeenCalled();
      expect(view.fetch).not.toHaveBeenCalled();
    } finally {
      external.remove();
      view.cleanup();
    }
  },
);

test.each([false, true])(
  "a retired popup cannot make the pane swallow an independent modal overlay (modal %s)",
  async (modal) => {
    const view = await setupPane();
    const layer = document.createElement("div");
    layer.setAttribute("role", "dialog");
    if (modal) layer.setAttribute("aria-modal", "true");
    const overlay = document.createElement("div");
    const dismissed = vi.fn();
    overlay.addEventListener("pointerdown", dismissed);
    try {
      fireEvent.keyDown(view.popup, { key: "Escape" });
      await waitFor(() => expect(view.popup.isConnected).toBe(false));
      expect(view.pane).toHaveAttribute("data-open", "true");
      document.body.append(overlay, layer);
      const event = pointer(overlay, "pointerdown", { x: 400, y: 740 });
      pointer(overlay, "pointerup", { x: 400, y: 740 });
      fireEvent.click(overlay, { detail: 1 });
      expect(event.defaultPrevented).toBe(!modal);
      expect(dismissed).toHaveBeenCalledTimes(modal ? 1 : 0);
      expect(view.pane).toHaveAttribute("data-open", "false");
      expect(view.selected).not.toHaveBeenCalled();
    } finally {
      overlay.remove();
      layer.remove();
      view.cleanup();
    }
  },
);

test("Escape retains pane and query ownership; coordinate-free outside events do not inherit the previous physical hit", async () => {
  const view = await setupPane();
  try {
    const query = within(view.popup).getByRole("textbox", { name: "Popup query" });
    fireEvent.change(query, { target: { value: "New native draft" } });
    query.focus();
    view.actionTarget.focus();
    expect(view.popup.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(query, { key: "Escape" });
    await waitFor(() => expect(view.trigger).toHaveFocus());
    expect(view.pane).toHaveAttribute("data-open", "true");
    const popup = await view.open();
    expect(within(popup).getByRole("textbox", { name: "Popup query" })).toHaveValue(
      "New native draft",
    );
    fireEvent(document.body, new Event("pointerdown", { bubbles: true, cancelable: true }));
    expect(view.pane).toHaveAttribute("data-open", "false");
    await waitFor(() => expect(popup.isConnected).toBe(false));
    expect(view.selected).not.toHaveBeenCalled();
  } finally {
    view.cleanup();
  }
});

test("manual Stats/admin previews share the inside-menu dismissal boundary without changing saved pin state", async () => {
  const view = await setupPane("Date range", false);
  try {
    pointer(document.body, "pointerdown", { x: 180, y: 740 });
    pointer(document.body, "pointerup", { x: 180, y: 740 });
    fireEvent.click(view.actionTarget, { detail: 1 });
    await waitFor(() => expect(view.trigger).toHaveFocus());
    expect(view.pane).toHaveAttribute("data-open", "true");
    expect(localStorage.getItem(key)).toBe("true");
    expect(view.action).not.toHaveBeenCalled();
    expect(view.selected).not.toHaveBeenCalled();
  } finally {
    view.cleanup();
  }
});

test.each(["touch", "mouse"])(
  "a real inside-pane %s target also dismisses without click-through",
  async (kind) => {
    const view = await setupPane();
    try {
      pointer(view.actionTarget, "pointerdown", { x: 180, y: 740 }, kind);
      pointer(view.actionTarget, "pointerup", { x: 180, y: 740 }, kind);
      fireEvent.click(view.actionTarget, { detail: 1 });
      await waitFor(() => expect(view.trigger).toHaveFocus());
      expect(view.action).not.toHaveBeenCalled();
      expect(view.pane).toHaveAttribute("data-open", "true");
      expect(view.selected).not.toHaveBeenCalled();
    } finally {
      view.cleanup();
    }
  },
);

test("the visible pane surface, not clipped full-width content, defines a retargeted hit", async () => {
  const view = await setupPane();
  try {
    view.geometry.pane = new DOMRect(8, 96, 120, 784);
    pointer(document.body, "pointerdown", { x: 180, y: 740 });
    pointer(document.body, "pointerup", { x: 180, y: 740 });
    fireEvent.click(view.actionTarget, { detail: 1 });
    expect(view.pane).toHaveAttribute("data-open", "false");
    await waitFor(() => expect(view.popup.isConnected).toBe(false));
    expect(view.action).not.toHaveBeenCalled();
    expect(view.selected).not.toHaveBeenCalled();
  } finally {
    view.cleanup();
  }
});

test.each(["no pointer type", "invalid coordinates"])(
  "%s cannot turn a blocked body event into a pane hit",
  async (missing) => {
    const view = await setupPane();
    try {
      view.geometry.pane = new DOMRect(0, 0, 336, 784);
      if (missing === "no pointer type")
        fireEvent(
          document.body,
          new MouseEvent("pointerdown", { bubbles: true, cancelable: true }),
        );
      else {
        const event = new Event("pointerdown", { bubbles: true, cancelable: true });
        Object.defineProperties(event, {
          pointerType: { value: "touch" },
          clientX: { value: Number.NaN },
          clientY: { value: 740 },
        });
        fireEvent(document.body, event);
      }
      expect(view.pane).toHaveAttribute("data-open", "false");
      await waitFor(() => expect(view.popup.isConnected).toBe(false));
    } finally {
      view.cleanup();
    }
  },
);

test("a genuine contact at the pane's zero-coordinate corner is still a physical inside hit", async () => {
  const view = await setupPane();
  try {
    view.geometry.pane = new DOMRect(0, 0, 336, 784);
    pointer(document.body, "pointerdown", { x: 0, y: 0 });
    pointer(document.body, "pointerup", { x: 0, y: 0 });
    fireEvent.click(view.actionTarget, { detail: 1 });
    await waitFor(() => expect(view.popup.isConnected).toBe(false));
    expect(view.pane).toHaveAttribute("data-open", "true");
    expect(view.action).not.toHaveBeenCalled();
  } finally {
    view.cleanup();
  }
});

test("true outside dismissal invalidates a selected deferred action and focus handoff, then a fresh action works", async () => {
  const view = await setupPane("Date range");
  try {
    fireEvent.click(within(view.popup).getByRole("menuitem", { name: "Custom..." }));
    pointer(view.mapTarget, "pointerdown", { x: 400, y: 700 });
    pointer(view.mapTarget, "pointerup", { x: 400, y: 700 });
    fireEvent.click(view.mapTarget, { detail: 1 });
    view.mapTarget.focus();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(view.custom).not.toHaveBeenCalled();
    expect(view.mapTarget).toHaveFocus();
    await view.show();
    const fresh = await view.open();
    fireEvent.click(within(fresh).getByRole("menuitem", { name: "Custom..." }));
    await waitFor(() => expect(view.custom).toHaveBeenCalledOnce());
    expect(view.trigger).toHaveFocus();
    expect(view.pane).toHaveAttribute("data-open", "true");
    expect(view.selected).not.toHaveBeenCalled();
  } finally {
    view.cleanup();
  }
});

test("hiding the retained tab after an inside dismissal cannot return focus to a hidden trigger", async () => {
  const view = await setupPane();
  try {
    pointer(document.body, "pointerdown", { x: 180, y: 740 });
    pointer(document.body, "pointerup", { x: 180, y: 740 });
    fireEvent.click(view.actionTarget, { detail: 1 });
    view.activity(false);
    view.headerTarget.focus();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(view.headerTarget).toHaveFocus();
    expect(view.popup.isConnected).toBe(false);
    view.activity(true);
    expect(view.trigger).toHaveAttribute("aria-expanded", "false");
    expect(view.selected).not.toHaveBeenCalled();
    expect(view.fetch).not.toHaveBeenCalled();
  } finally {
    view.cleanup();
  }
});

test.each(["Base map", "Date range"])(
  "a retargeted repeat %s trigger dismisses only its popup after the prior hover left the pane",
  async (menu) => {
    const view = await setupPane(menu);
    try {
      pointer(document.body, "pointermove", { x: 400, y: 700 }, "mouse");
      const point = { x: 180, y: menu === "Base map" ? 220 : 160 };
      pointer(document.body, "pointerdown", point);
      pointer(document.body, "pointerup", point);
      fireEvent.click(view.trigger, { clientX: point.x, clientY: point.y, detail: 1 });
      await waitFor(() => expect(view.trigger).toHaveFocus());
      expect(view.trigger).toHaveAttribute("aria-expanded", "false");
      expect(view.pane).toHaveAttribute("data-open", "true");
      expect(view.selected).not.toHaveBeenCalled();
      expect(view.fetch).not.toHaveBeenCalled();
    } finally {
      view.cleanup();
    }
  },
);
