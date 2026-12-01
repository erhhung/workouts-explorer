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
function setup(status = 200) {
  const request = vi.fn(
    async () =>
      new Response(
        JSON.stringify(status === 200 ? helmConfigurationFixture : { title: "Unavailable" }),
        { status, headers: { "Content-Type": "application/json" } },
      ),
  );
  vi.stubGlobal("fetch", request);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AdminHelmConfiguration polling={30} />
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
  Object.defineProperty(viewport, "offsetWidth", { configurable: true, value: 640 });
  Object.defineProperty(viewport, "clientWidth", { configurable: true, value: 625 });
  fireEvent.resize(window);
  expect(tree.style.getPropertyValue("--helm-scrollbar-width")).toBe("15px");
  Object.defineProperty(viewport, "clientWidth", { configurable: true, value: 640 });
  fireEvent.resize(window);
  expect(tree.style.getPropertyValue("--helm-scrollbar-width")).toBe("0px");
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
  expect(screen.getByRole("searchbox").closest(".osm-regions-search")).toBeInTheDocument();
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
