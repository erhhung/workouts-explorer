import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { AdminHelmConfiguration } from "./AdminHelmConfiguration";
import { helmConfigurationFixture } from "./helmConfiguration.testFixtures";
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
function setup(status = 200, withReport = false, configuration = helmConfigurationFixture) {
  const request = vi.fn(
    async () =>
      new Response(JSON.stringify(status === 200 ? configuration : { title: "Unavailable" }), {
        status,
        headers: { "Content-Type": "application/json" },
      }),
  );
  vi.stubGlobal("fetch", request);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      {withReport ? (
        <section
          className="stats-report admin-content admin-content--helm"
          style={{ paddingBottom: 16 }}
        >
          <AdminHelmConfiguration polling={30} />
        </section>
      ) : (
        <AdminHelmConfiguration polling={30} />
      )}
    </QueryClientProvider>,
  );
  return { request, client };
}
test("defaults to supplied values including equal defaults, and switches to merged without losing expansion", async () => {
  setup();
  const user = userEvent.setup();
  const tree = await screen.findByRole("treegrid", { name: "Overridden Helm values" });
  expect(screen.getByRole("button", { name: "Overridden" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(within(tree).getByText("sessionLifetime")).toBeInTheDocument();
  expect(within(tree).queryByText("pageSizeMaximum")).not.toBeInTheDocument();
  expect(within(tree).getByRole("img", { name: "Redacted" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Close all keys" }));
  expect(within(tree).queryByText("sessionLifetime")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Merged" }));
  expect(await screen.findByText("pageSizeMaximum")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Overridden" }));
  expect(screen.queryByText("sessionLifetime")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Open all keys" }));
  expect(screen.getByText("sessionLifetime")).toBeInTheDocument();
});
test("search reveals matching ancestry and retains the ordinary expansion when cleared", async () => {
  setup();
  const user = userEvent.setup();
  await screen.findByRole("treegrid");
  await user.click(screen.getByRole("button", { name: "Close all keys" }));
  await user.type(screen.getByRole("searchbox"), "sessionLifetime");
  expect(screen.getByText("sessionLifetime")).toBeInTheDocument();
  expect(screen.queryByText("passwordMinimumLength")).not.toBeInTheDocument();
  await user.clear(screen.getByRole("searchbox"));
  expect(screen.queryByText("sessionLifetime")).not.toBeInTheDocument();
});

test("only expanded/search-visible values contribute to the sheet width", async () => {
  const configuration = structuredClone(helmConfigurationFixture);
  configuration.overridden[0].children.push({
    key: "nested",
    path: "api.nested",
    kind: "object",
    value: "1 key",
    state: "default",
    redacted: false,
    children: [
      {
        key: "wide",
        path: "api.nested.wide",
        kind: "scalar",
        value: "WIDE-NESTED-VALUE",
        state: "default",
        redacted: false,
        children: [],
      },
    ],
  });
  configuration.overridden[0].value = "4 keys";
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.classList.contains("helm-tree-viewport") ? 640 : 0;
  });
  const original = HTMLElement.prototype.getBoundingClientRect;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this.classList.contains("helm-column-width-probe"))
      return new DOMRect(0, 0, this.textContent?.includes("WIDE-NESTED-VALUE") ? 1200 : 120, 34);
    return original.call(this);
  });
  setup(200, false, configuration);
  const tree = await screen.findByRole("treegrid"),
    user = userEvent.setup();
  expect(parseFloat(tree.style.getPropertyValue("--helm-sheet-width"))).toBeCloseTo(640);
  await user.click(screen.getByRole("button", { name: "Open api.nested" }));
  expect(parseFloat(tree.style.getPropertyValue("--helm-sheet-width"))).toBeGreaterThan(1200);
  await user.click(screen.getByRole("button", { name: "Close api.nested" }));
  expect(parseFloat(tree.style.getPropertyValue("--helm-sheet-width"))).toBeCloseTo(640);
  await user.type(screen.getByRole("searchbox"), "WIDE-NESTED");
  expect(parseFloat(tree.style.getPropertyValue("--helm-sheet-width"))).toBeGreaterThan(1200);
  await user.clear(screen.getByRole("searchbox"));
  expect(parseFloat(tree.style.getPropertyValue("--helm-sheet-width"))).toBeCloseTo(640);
});
test("uses shared tooltips with help on keys and chart defaults on changed values", async () => {
  setup();
  await screen.findByRole("treegrid");
  const key = screen.getByText("passwordMinimumLength").closest(".tooltip-trigger")!;
  expect(document.getElementById(key.getAttribute("aria-describedby")!)).toHaveTextContent(
    "Help for passwordMinimumLength",
  );
  const value = screen.getByText("20").closest(".tooltip-trigger")!;
  expect(document.getElementById(value.getAttribute("aria-describedby")!)).toHaveTextContent(
    "Chart default: 12",
  );
  const summary = screen.getByText("3 keys");
  expect(summary.parentElement).toHaveClass("helm-value--summary");
  expect(summary.closest(".tooltip-trigger")).toBeNull();
  const branch = screen.getByRole("button", { name: "Close api" });
  expect(document.getElementById(branch.getAttribute("aria-describedby")!)).toHaveTextContent(
    "HTTP API and authentication settings.",
  );
});
test("supports arrow-key mode switching and branch navigation", async () => {
  setup();
  const user = userEvent.setup();
  await screen.findByRole("treegrid");
  screen.getByRole("button", { name: "Overridden" }).focus();
  await user.keyboard("{ArrowRight}");
  expect(screen.getByRole("button", { name: "Merged" })).toHaveFocus();
  const branch = screen.getByRole("button", { name: "Close api" });
  branch.focus();
  await user.keyboard("{ArrowLeft}");
  expect(screen.getByRole("button", { name: "Open api" })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
});
test("unavailable snapshot has bounded retry feedback", async () => {
  const { request } = setup(503);
  const user = userEvent.setup();
  await screen.findByRole("alert");
  await user.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
});

test("column headers stay outside the clipped body scrollport with aligned scrollbar compensation", async () => {
  setup();
  const tree = await screen.findByRole("treegrid");
  const header = screen.getByRole("columnheader", { name: "Key" }).parentElement!;
  const viewport = tree.querySelector<HTMLElement>(".helm-tree-viewport")!;
  expect(viewport).not.toContainElement(header);
  expect(tree).toContainElement(header);
  expect(viewport).toContainElement(screen.getByRole("rowgroup"));
  expect(screen.getByRole("columnheader", { name: "Key" })).toHaveAttribute(
    "data-table-pin",
    "left",
  );
  expect(tree.querySelector(".helm-key-cell")).toHaveAttribute("data-table-pin", "left");
  Object.defineProperty(viewport, "offsetWidth", { configurable: true, value: 640 });
  Object.defineProperty(viewport, "clientWidth", { configurable: true, value: 625 });
  fireEvent.resize(window);
  expect(tree.style.getPropertyValue("--helm-scrollbar-width")).toBe("15px");
  Object.defineProperty(viewport, "clientWidth", { configurable: true, value: 640 });
  fireEvent.resize(window);
  expect(tree.style.getPropertyValue("--helm-scrollbar-width")).toBe("0px");
});

test("synchronizes horizontal header scrolling and retains each mode's two scroll positions", async () => {
  setup();
  const user = userEvent.setup();
  const tree = await screen.findByRole("treegrid"),
    viewport = tree.querySelector<HTMLElement>(".helm-tree-viewport")!,
    header = tree.querySelector<HTMLElement>(".helm-tree-header-viewport")!;
  viewport.scrollLeft = 140;
  fireEvent.scroll(viewport);
  expect(header.scrollLeft).toBe(140);
  fireEvent.pointerDown(header);
  header.scrollLeft = 90;
  fireEvent.scroll(header);
  expect(viewport.scrollLeft).toBe(90);
  viewport.scrollLeft = 140;
  fireEvent.scroll(viewport);
  expect(viewport.scrollLeft).toBe(90);
  expect(header.scrollLeft).toBe(90);
  viewport.scrollTop = 120;
  await user.click(screen.getByRole("button", { name: "Merged" }));
  await waitFor(() => expect(viewport.scrollLeft).toBe(0));
  expect(viewport.scrollTop).toBe(0);
  expect(header.scrollLeft).toBe(0);
  fireEvent.pointerDown(viewport);
  viewport.scrollLeft = 200;
  viewport.scrollTop = 50;
  fireEvent.scroll(viewport);
  await user.click(screen.getByRole("button", { name: "Overridden" }));
  await waitFor(() => expect(viewport.scrollLeft).toBe(90));
  expect(viewport.scrollTop).toBe(120);
  expect(header.scrollLeft).toBe(90);
});

test("fits short and visually clipped report heights without growing during outer scrolling", async () => {
  const visual = Object.assign(new EventTarget(), { height: 748, offsetTop: 0 });
  vi.stubGlobal("visualViewport", visual);
  setup(200, true);
  const tree = await screen.findByRole("treegrid"),
    viewport = tree.querySelector<HTMLElement>(".helm-tree-viewport")!,
    report = viewport.closest<HTMLElement>(".stats-report")!,
    inspector = viewport.closest<HTMLElement>(".helm-inspector")!;
  let reportHeight = 672;
  vi.spyOn(report, "clientHeight", "get").mockImplementation(() => reportHeight);
  vi.spyOn(report, "getBoundingClientRect").mockImplementation(
    () => new DOMRect(0, 76, 640, reportHeight),
  );
  vi.spyOn(viewport, "clientWidth", "get").mockReturnValue(640);
  vi.spyOn(viewport, "getBoundingClientRect").mockImplementation(
    () => new DOMRect(0, 385.5 - report.scrollTop, 640, 329.5),
  );
  viewport.style.marginBottom = "16px";
  inspector.style.borderBottom = "1px solid";
  fireEvent.resize(window);
  expect(viewport.style.getPropertyValue("--helm-viewport-height")).toBe("329.5px");
  report.scrollTop = 100;
  fireEvent.resize(window);
  expect(viewport.style.getPropertyValue("--helm-viewport-height")).toBe("329.5px");
  visual.height = 600;
  visual.dispatchEvent(new Event("resize"));
  expect(viewport.style.getPropertyValue("--helm-viewport-height")).toBe("181.5px");
  visual.height = 550;
  visual.offsetTop = 50;
  visual.dispatchEvent(new Event("scroll"));
  expect(viewport.style.getPropertyValue("--helm-viewport-height")).toBe("181.5px");
  visual.height = 250;
  visual.offsetTop = 0;
  visual.dispatchEvent(new Event("resize"));
  expect(viewport.style.getPropertyValue("--helm-viewport-height")).toBe("0px");
  reportHeight = 1048;
  visual.height = 1124;
  fireEvent.resize(window);
  expect(viewport.style.getPropertyValue("--helm-viewport-height")).toBe("705.5px");
});

test("branch rows toggle exactly once from the key, changed value and empty source cell", async () => {
  setup();
  const user = userEvent.setup();
  await screen.findByRole("treegrid");
  let row = screen
    .getByRole("button", { name: "Close api" })
    .closest<HTMLElement>(".helm-tree-row")!;
  await user.click(within(row).getByText("3 keys"));
  expect(screen.getByRole("button", { name: "Open api" })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  row = screen.getByRole("button", { name: "Open api" }).closest<HTMLElement>(".helm-tree-row")!;
  await user.click(row.querySelector(".helm-source")!);
  await user.click(screen.getByRole("button", { name: "Close api" }));
  expect(screen.getByRole("button", { name: "Open api" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Open api" }));
  const leaf = screen.getByText("20").closest(".helm-tree-row")!;
  await user.click(leaf);
  expect(screen.getByRole("button", { name: "Close api" })).toBeInTheDocument();
});

test("hovered row path clears on leave and redaction copy and categories use requested labels", async () => {
  setup();
  const user = userEvent.setup();
  await screen.findByRole("treegrid");
  const path = screen.getByLabelText("Hovered key path");
  expect(path).toBeEmptyDOMElement();
  const row = screen.getByText("20").closest(".helm-tree-row")!;
  vi.spyOn(document, "elementFromPoint").mockReturnValue(row);
  await user.hover(row);
  expect(path).toHaveTextContent("api.passwordMinimumLength");
  await user.unhover(row);
  expect(path).toBeEmptyDOMElement();
  const legend = screen.getByLabelText("Value comparison legend");
  expect(legend).toHaveTextContent("Override");
  expect(legend).toHaveTextContent("Override=default");
  expect(legend).toHaveTextContent("Chart default");
  const redacted = screen.getByRole("img", { name: "Redacted" }).closest(".tooltip-trigger")!;
  expect(document.getElementById(redacted.getAttribute("aria-describedby")!)).toHaveTextContent(
    /^Sensitive value redacted$/,
  );
  expect(screen.queryByText("Explicitly supplied chart values")).not.toBeInTheDocument();
  expect(screen.queryByText("Sensitive values are redacted")).not.toBeInTheDocument();
  expect(screen.getByText("Show chart values")).toBeInTheDocument();
  expect(screen.getByRole("searchbox")).toHaveAttribute("placeholder", "Search key or value");
  expect(screen.getByRole("searchbox").closest(".search-field")).toBeInTheDocument();
});

function pointerEvent(element: Element, type: string, pointerType: string) {
  const event = new Event(type, { bubbles: true });
  Object.defineProperty(event, "pointerType", { value: pointerType });
  fireEvent(element, event);
}

test("touch highlights and paths stay paired for leaf keys/values and opening/closing branch keys/values", async () => {
  setup();
  await screen.findByRole("treegrid");
  const path = screen.getByLabelText("Hovered key path"),
    key = screen.getByText("passwordMinimumLength"),
    leaf = key.closest(".helm-tree-row")!,
    branch = screen.getByRole("button", { name: "Close api" }).closest(".helm-tree-row")!;
  pointerEvent(key, "pointerdown", "touch");
  pointerEvent(key, "pointerout", "touch");
  expect(path).toHaveTextContent("api.passwordMinimumLength");
  expect(leaf).toHaveAttribute("data-highlighted", "true");
  pointerEvent(screen.getByText('"6h"'), "pointerdown", "touch");
  expect(path).toHaveTextContent("api.sessionLifetime");
  expect(leaf).not.toHaveAttribute("data-highlighted");
  const summary = screen.getByText("3 keys");
  pointerEvent(summary, "pointerdown", "touch");
  fireEvent.click(summary);
  await waitFor(() => expect(screen.getByRole("button", { name: "Open api" })).toBeVisible());
  expect(path).toHaveTextContent(/^api$/);
  expect(branch).toHaveAttribute("data-highlighted", "true");
  const open = screen.getByRole("button", { name: "Open api" });
  pointerEvent(open, "pointerdown", "touch");
  fireEvent.click(open);
  await waitFor(() => expect(screen.getByText("passwordMinimumLength")).toBeVisible());
  expect(path).toHaveTextContent(/^api$/);
  expect(branch).toHaveAttribute("data-highlighted", "true");
  expect(document.querySelectorAll('[data-highlighted="true"]')).toHaveLength(1);
});

test("touch/pen highlights survive native scrolling cancellation and clear on outside press or removed rows", async () => {
  setup();
  await screen.findByRole("treegrid");
  const path = screen.getByLabelText("Hovered key path"),
    value = screen.getByText("20"),
    row = value.closest(".helm-tree-row")!;
  pointerEvent(value, "pointerdown", "pen");
  expect(path).toHaveTextContent("api.passwordMinimumLength");
  pointerEvent(value, "pointercancel", "pen");
  expect(path).toHaveTextContent("api.passwordMinimumLength");
  expect(row).toHaveAttribute("data-highlighted", "true");
  pointerEvent(value, "pointerdown", "touch");
  pointerEvent(screen.getByRole("searchbox"), "pointerdown", "touch");
  expect(path).toBeEmptyDOMElement();
  pointerEvent(value, "pointerdown", "touch");
  fireEvent.click(screen.getByRole("button", { name: "Close all keys" }));
  await waitFor(() => expect(path).toBeEmptyDOMElement());
  expect(document.querySelector('[data-highlighted="true"]')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Open all keys" }));
  const restored = screen.getByText("20").closest(".helm-tree-row")!;
  vi.spyOn(document, "elementFromPoint").mockReturnValue(restored);
  await userEvent.setup().hover(restored);
  expect(path).toHaveTextContent("api.passwordMinimumLength");
  expect(restored).toHaveAttribute("data-highlighted", "true");
});

test("scrolling keeps the pressed row identity instead of the row under stationary hover coordinates", async () => {
  setup();
  const tree = await screen.findByRole("treegrid"),
    viewport = tree.querySelector<HTMLElement>(".helm-tree-viewport")!,
    value = screen.getByText("20"),
    row = value.closest<HTMLElement>(".helm-tree-row")!,
    other = screen.getByText('"6h"').closest<HTMLElement>(".helm-tree-row")!,
    path = screen.getByLabelText("Hovered key path");
  let top = 120;
  vi.spyOn(viewport, "clientHeight", "get").mockReturnValue(100);
  vi.spyOn(viewport, "getBoundingClientRect").mockImplementation(
    () => new DOMRect(0, 100, 640, 100),
  );
  vi.spyOn(row, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, top, 640, 34));
  vi.spyOn(document, "elementFromPoint").mockReturnValue(other);
  pointerEvent(value, "pointerdown", "touch");
  pointerEvent(value, "pointercancel", "touch");
  pointerEvent(other, "pointerover", "mouse");
  pointerEvent(other, "pointermove", "mouse");
  viewport.scrollLeft = 60;
  fireEvent.scroll(viewport);
  expect(path).toHaveTextContent("api.passwordMinimumLength");
  expect(row).toHaveAttribute("data-highlighted", "true");
  expect(other).not.toHaveAttribute("data-highlighted");
  top = 60;
  fireEvent.scroll(viewport);
  expect(path).toBeEmptyDOMElement();
  pointerEvent(other, "pointerover", "mouse");
  pointerEvent(other, "pointermove", "mouse");
  expect(other).not.toHaveAttribute("data-highlighted");
  top = 120;
  fireEvent.scroll(viewport);
  expect(row).toHaveAttribute("data-highlighted", "true");
  expect(path).toHaveTextContent("api.passwordMinimumLength");
  pointerEvent(other, "pointerdown", "mouse");
  expect(path).toHaveTextContent("api.sessionLifetime");
  expect(other).toHaveAttribute("data-highlighted", "true");
});

test("touchstart hands off to the newly hit row during momentum without a pointerdown", async () => {
  setup();
  const tree = await screen.findByRole("treegrid"),
    viewport = tree.querySelector<HTMLElement>(".helm-tree-viewport")!,
    oldValue = screen.getByText("20"),
    oldRow = oldValue.closest(".helm-tree-row")!,
    newValue = screen.getByText('"6h"'),
    newRow = newValue.closest(".helm-tree-row")!,
    path = screen.getByLabelText("Hovered key path");
  pointerEvent(oldValue, "pointerdown", "touch");
  const hit = vi.spyOn(document, "elementFromPoint").mockReturnValue(newValue);
  const start = (target: Element) => {
    const event = new Event("touchstart", { bubbles: true });
    Object.defineProperty(event, "touches", {
      value: [{ identifier: 2, clientX: 100, clientY: 160 }],
    });
    fireEvent(target, event);
  };
  start(viewport);
  expect(newRow).toHaveAttribute("data-highlighted", "true");
  expect(oldRow).not.toHaveAttribute("data-highlighted");
  expect(path).toHaveTextContent("api.sessionLifetime");
  hit.mockReturnValue(oldValue);
  fireEvent.scroll(viewport);
  expect(newRow).toHaveAttribute("data-highlighted", "true");
  hit.mockReturnValue(screen.getByRole("searchbox"));
  pointerEvent(screen.getByRole("searchbox"), "pointerdown", "touch");
  start(document.body);
  expect(path).toBeEmptyDOMElement();
});

test("touchstart preserves its row target when a tooltip appears over the contact point", async () => {
  setup();
  await screen.findByRole("treegrid");
  const value = screen.getByText("20"),
    row = value.closest(".helm-tree-row")!;
  pointerEvent(value, "pointerdown", "touch");
  vi.spyOn(document, "elementFromPoint").mockReturnValue(document.body);
  const event = new Event("touchstart", { bubbles: true });
  Object.defineProperty(event, "touches", {
    value: [{ identifier: 1, clientX: 100, clientY: 160 }],
  });
  fireEvent(value, event);
  expect(row).toHaveAttribute("data-highlighted", "true");
  expect(screen.getByLabelText("Hovered key path")).toHaveTextContent("api.passwordMinimumLength");
});

test("O and M switch views while respecting search entry, modifiers, composition and overlays", async () => {
  setup();
  const user = userEvent.setup();
  await screen.findByRole("treegrid");
  const branch = screen.getByRole("button", { name: "Close api" });
  branch.focus();
  await user.keyboard("m");
  expect(screen.getByRole("button", { name: "Merged" })).toHaveAttribute("aria-pressed", "true");
  await user.keyboard("O");
  expect(screen.getByRole("button", { name: "Overridden" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  for (const flags of [
    { ctrlKey: true },
    { altKey: true },
    { metaKey: true },
    { isComposing: true },
    { keyCode: 229 },
  ])
    fireEvent.keyDown(branch, { key: "m", ...flags });
  expect(screen.getByRole("button", { name: "Overridden" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await user.click(screen.getByRole("searchbox"));
  await user.keyboard("om");
  expect(screen.getByRole("searchbox")).toHaveValue("om");
  expect(screen.getByRole("button", { name: "Overridden" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await user.clear(screen.getByRole("searchbox"));
  screen.getByRole("button", { name: "Overridden" }).focus();
  const menu = document.createElement("div");
  menu.setAttribute("role", "menu");
  document.body.append(menu);
  try {
    fireEvent.keyDown(document.activeElement!, { key: "m" });
    expect(screen.getByRole("button", { name: "Overridden" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  } finally {
    menu.remove();
  }
  const dialog = document.createElement("div");
  dialog.setAttribute("role", "dialog");
  document.body.append(dialog);
  try {
    fireEvent.keyDown(document.activeElement!, { key: "m" });
    expect(screen.getByRole("button", { name: "Overridden" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  } finally {
    dialog.remove();
  }
});
