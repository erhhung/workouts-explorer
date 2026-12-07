import { act, fireEvent, render, screen } from "@testing-library/react";
import { lazy, useEffect } from "react";
import { expect, test, vi } from "vitest";
import { LazyWorkspace } from "./LazyWorkspace";
import { RetainedTab } from "./RetainedTab";
import { buildInfo } from "../buildInfo";

function pendingWorkspace() {
  let resolve!: (module: { default: () => React.JSX.Element }) => void;
  let reject!: (error: Error) => void;
  const disposed = vi.fn();
  function Content() {
    useEffect(() => disposed, []);
    return (
      <main data-app-content tabIndex={-1}>
        <input aria-label="Retained field" defaultValue="original" />
      </main>
    );
  }
  const load = vi.fn(
    () =>
      new Promise<{ default: () => React.JSX.Element }>((accept, fail) => {
        resolve = accept;
        reject = fail;
      }),
  );
  return {
    Content: lazy(load),
    load,
    disposed,
    resolve: () => resolve({ default: Content }),
    reject: (error = new Error("private module diagnostics")) => reject(error),
  };
}

test("unvisited code stays unloaded; delayed reveal hands off focus and retains the workspace", async () => {
  const pending = pendingWorkspace();
  const workspace = (active: boolean) => (
    <>
      <header>Existing navigation</header>
      <RetainedTab id="/stats" active={active}>
        <LazyWorkspace>
          <pending.Content />
        </LazyWorkspace>
      </RetainedTab>
    </>
  );
  const view = render(workspace(false));
  expect(pending.load).not.toHaveBeenCalled();
  view.rerender(workspace(true));
  expect(screen.getByText("Existing navigation")).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent("Loading application components...");
  view.rerender(workspace(false));
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
  view.rerender(workspace(true));
  const fallback = view.container.querySelector<HTMLElement>("main[aria-busy]")!;
  act(() => fallback.focus());
  await act(async () => pending.resolve());
  const field = await screen.findByRole("textbox", { name: "Retained field" });
  expect(field.closest("main")).toHaveFocus();
  fireEvent.change(field, { target: { value: "retained" } });
  view.rerender(workspace(false));
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  view.rerender(workspace(true));
  expect(screen.getByRole("textbox")).toBe(field);
  expect(field).toHaveValue("retained");
  expect(pending.load).toHaveBeenCalledOnce();
  expect(pending.disposed).not.toHaveBeenCalled();
});

test("a module arriving behind an opened dialog cannot steal modal focus", async () => {
  const pending = pendingWorkspace();
  const view = render(
    <>
      <RetainedTab id="/stats" active>
        <LazyWorkspace>
          <pending.Content />
        </LazyWorkspace>
      </RetainedTab>
      <div role="dialog" aria-label="Current dialog">
        <button>Keep focus here</button>
      </div>
    </>,
  );
  act(() => view.container.querySelector<HTMLElement>("main[aria-busy]")!.focus());
  const button = screen.getByRole("button", { name: "Keep focus here" });
  act(() => button.focus());
  await act(async () => pending.resolve());
  await screen.findByRole("textbox");
  expect(button).toHaveFocus();
});

test("feature loading changes only text within the same viewport-centered brand composition", () => {
  const pending = pendingWorkspace();
  const workspace = (label?: string, active = true) => (
    <RetainedTab id="/map" active={active}>
      <LazyWorkspace label={label}>
        <pending.Content />
      </LazyWorkspace>
    </RetainedTab>
  );
  const view = render(workspace());
  const message = screen.getByRole("status");
  const overlay = message.closest(".application-loading-message");
  const brand = overlay?.querySelector(".application-loading-brand");
  expect(message).toHaveTextContent("Loading application components...");
  expect(brand).not.toBeNull();
  expect(view.container.contains(overlay)).toBe(false);
  view.rerender(workspace("Preparing to display your map..."));
  expect(screen.getByRole("status")).toBe(message);
  expect(message).toHaveTextContent("Preparing to display your map...");
  expect(message.closest(".application-loading-message")).toBe(overlay);
  expect(overlay?.querySelector(".application-loading-brand")).toBe(brand);
  view.rerender(workspace("Preparing to display your map...", false));
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});

test("a rejected feature keeps navigation mounted and offers explicit recovery", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const pending = pendingWorkspace();
  render(
    <>
      <header>Existing navigation</header>
      <LazyWorkspace>
        <pending.Content />
      </LazyWorkspace>
    </>,
  );
  await act(async () => pending.reject());
  expect(await screen.findByRole("alert")).toHaveTextContent("Check your connection");
  expect(screen.getByText("Existing navigation")).toBeVisible();
  expect(screen.getByRole("button", { name: "Reload application" })).toBeVisible();
  expect(screen.queryByText("private module diagnostics")).not.toBeInTheDocument();
});

test("a stale feature chunk explains a confirmed newer build without reloading the workspace", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(
      JSON.stringify({
        version: buildInfo.version,
        builtAt: new Date(Date.parse(buildInfo.builtAt) + 60_000).toISOString(),
      }),
      { headers: { "Content-Type": "application/json" } },
    ),
  );
  const pending = pendingWorkspace();
  render(
    <>
      <header>Existing navigation</header>
      <LazyWorkspace>
        <pending.Content />
      </LazyWorkspace>
    </>,
  );
  await act(async () =>
    pending.reject(
      new TypeError("Failed to fetch dynamically imported module: /assets/private.js"),
    ),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "The application has been updated. Please reload your browser to use the new version.",
  );
  expect(screen.getByText("Existing navigation")).toBeVisible();
  expect(screen.getByRole("heading")).toHaveClass("module-load-error-heading");
  expect(screen.getByRole("button", { name: "Reload application" })).toBeVisible();
  expect(screen.queryByText(/private\.js/)).not.toBeInTheDocument();
  expect(fetch).toHaveBeenCalledWith(
    "/build-info.json",
    expect.objectContaining({ cache: "no-store", credentials: "same-origin" }),
  );
});
