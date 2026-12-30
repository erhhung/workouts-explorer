import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { Session } from "../../common/api";
import { RetainedTab } from "../../common/components/RetainedTab";
import { AdminPreferencesProvider } from "../AdminPreferences";
import { AdminUsers, type DirectoryEntry } from "./AdminUsers";

const session: Session = {
  id: "A".repeat(32),
  csrfToken: "admin-csrf",
  expiresAt: "2099-01-01T00:00:00Z",
  identity: {
    id: "B".repeat(32),
    username: "admin",
    fullName: "Administrator",
    role: "administrator",
  },
};
const entry: DirectoryEntry = {
  id: "C".repeat(32),
  kind: "user",
  username: "owner",
  fullName: "Owner",
  email: "owner@example.test",
  registeredAt: "2026-01-01T00:00:00Z",
  activeSessionExpiresAt: "2099-01-01T00:00:00Z",
  state: "active",
};
const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200 });

function setup(refresh?: () => Promise<Response>) {
  let reads = 0;
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const path = new URL(String(input), "https://test").pathname;
    if (path === "/api/admin/directory") {
      if (++reads > 1 && refresh) return refresh();
      return json({ items: [entry] });
    }
    if (path === `/api/admin/users/${entry.id}/usage`)
      return json({
        fullName: "Owner",
        lastLoginAt: null,
        workoutCount: 12,
        routeCount: 4,
        lastWorkoutDate: null,
      });
    throw new Error(`Unexpected request ${path}`);
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  client.setQueryData(["admin-session"], session);
  const tree = (active: boolean) => (
    <QueryClientProvider client={client}>
      <AdminPreferencesProvider
        value={{
          theme: "dark",
          units: "metric",
          timezone: "UTC",
          clockFormat: "24h",
          dateFormat: "mm/dd/yyyy",
          pageSize: 25,
          initialized: true,
        }}
      >
        <RetainedTab id="/admin/users" active={active}>
          <AdminUsers session={session} polling={30} headingId="users-heading" />
        </RetainedTab>
      </AdminPreferencesProvider>
    </QueryClientProvider>
  );
  const view = render(tree(true));
  return { fetch, client, active: (value: boolean) => view.rerender(tree(value)) };
}

function pointer(target: HTMLElement, type: string, pointerType: string, pointerId = 1) {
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
}

test.each(
  ["row", "invite"].flatMap((target) =>
    ["mouse", "touch", "pen"].map((kind) => ({ target, kind })),
  ),
)(
  "user action menu consumes outside $kind dismissal over $target and allows the next gesture",
  async ({ target, kind }) => {
    const { fetch } = setup();
    const user = userEvent.setup();
    const trigger = await screen.findByRole("button", { name: "Actions for owner" });
    const underlying =
      target === "row"
        ? trigger.closest("tr")!
        : screen.getByRole("button", { name: "Invite a user" });
    await user.click(trigger);
    expect(pointer(underlying, "pointerdown", kind).defaultPrevented).toBe(true);
    pointer(underlying, "pointerup", kind);
    fireEvent.click(trigger, { detail: 1 });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(fetch.mock.calls.some(([path]) => String(path).includes("/usage"))).toBe(false);
    pointer(underlying, "pointerdown", kind, 2);
    pointer(underlying, "pointerup", kind, 2);
    fireEvent.click(underlying, { detail: 1 });
    const dialog = await screen.findByRole("dialog");
    if (target === "row") {
      expect(dialog).toHaveAccessibleName("Usage by Owner");
      await screen.findByText("12 (4 routes)");
    } else {
      const email = screen.getByRole("textbox", { name: "Enter e-mail address" });
      await user.type(email, "draft@example.test");
      expect(email).toHaveValue("draft@example.test");
    }
    expect(
      fetch.mock.calls.filter(([, init]) => init?.method === "POST" || init?.method === "DELETE"),
    ).toHaveLength(0);
  },
);

test("dismissal during session refresh preserves the authoritative revoke guard and keyboard modal handoff", async () => {
  let release!: (response: Response) => void;
  const { fetch } = setup(
    () =>
      new Promise<Response>((resolve) => {
        release = resolve;
      }),
  );
  const user = userEvent.setup();
  const trigger = await screen.findByRole("button", { name: "Actions for owner" });
  await user.click(trigger);
  expect(screen.getByRole("menuitem", { name: "Revoke sessions" })).toHaveAttribute(
    "data-disabled",
  );
  const invite = screen.getByRole("button", { name: "Invite a user", hidden: true });
  pointer(invite, "pointerdown", "touch");
  pointer(invite, "pointerup", "touch");
  fireEvent.click(invite, { detail: 1 });
  await act(async () => release(json({ items: [{ ...entry, activeSessionExpiresAt: null }] })));
  expect(screen.queryByRole("menu")).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
  trigger.focus();
  await user.keyboard("{ArrowDown}");
  expect(screen.getByRole("menuitem", { name: "Revoke sessions" })).toHaveAttribute(
    "data-disabled",
  );
  await act(async () => release(json({ items: [{ ...entry, activeSessionExpiresAt: null }] })));
  expect(screen.getByRole("menuitem", { name: "Revoke sessions" })).toHaveAttribute(
    "data-disabled",
  );
  screen.getByRole("menuitem", { name: "View usage" }).focus();
  await user.keyboard("{Enter}");
  const close = await screen.findByRole("button", { name: "Close usage" });
  await waitFor(() => expect(close).toHaveFocus());
  expect(fetch.mock.calls.filter(([, init]) => init?.method === "DELETE")).toHaveLength(0);
});

test("hiding the users workspace releases menu ownership and leaves it closed on return", async () => {
  const view = setup();
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Actions for owner" }));
  view.active(false);
  expect(screen.queryByRole("menu")).toBeNull();
  view.active(true);
  const invite = screen.getByRole("button", { name: "Invite a user" });
  expect(pointer(invite, "pointerdown", "pen").defaultPrevented).toBe(false);
  pointer(invite, "pointerup", "pen");
  fireEvent.click(invite, { detail: 1 });
  expect(screen.getByRole("dialog")).toBeInTheDocument();
});
