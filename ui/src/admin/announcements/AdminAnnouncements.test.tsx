import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { Session } from "../../common/api";
import { AdminPreferencesProvider } from "../AdminPreferences";
import { AdminAnnouncements } from "./AdminAnnouncements";
import { AnnouncementDialog } from "./AnnouncementDialog";
import type { Announcement, AudienceUser } from "./announcements";

const session = {
  id: "F".repeat(32),
  csrfToken: "announcement-csrf",
  expiresAt: "2099-01-01T00:00:00Z",
  identity: {
    id: "E".repeat(32),
    role: "administrator",
    username: "admin",
    fullName: "Administrator",
  },
} as Session;
const prefs = {
  theme: "dark",
  units: "imperial",
  timezone: "UTC",
  clockFormat: "12h",
  dateFormat: "mm/dd/yyyy",
  pageSize: 25,
  initialized: true,
} as const;
const users: AudienceUser[] = Array.from({ length: 12 }, (_, i) => ({
  id: String(i + 1).padStart(32, "0"),
  username: `person${i + 1}`,
  fullName: `Person ${String(i + 1).padStart(2, "0")}`,
}));
const record: Announcement = {
  id: "A".repeat(32),
  revision: 1,
  delivery: "banner",
  audience: "all",
  audienceIds: [],
  audienceUsernames: [],
  importance: "informational",
  frequency: "every-signin",
  expiresAt: "2099-01-01T00:00:00Z",
  subject: "",
  message: "Service notice",
  status: "posted",
  createdAt: "2026-12-01T13:05:00Z",
  storedAt: "2026-11-30T13:05:00Z",
  mailState: "idle",
  mailError: false,
  recipientCount: 0,
  sentCount: 0,
};
const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });

test("announcement actions consume Create dismissal and let the next independent gesture open a draft", async () => {
  const { saves, deletions } = setup([record]);
  const user = userEvent.setup();
  const trigger = await screen.findByRole("button", { name: /^Actions for announcement/ });
  const create = screen.getByRole("button", { name: "Create an announcement" });
  const pointer = (type: string, id = 1) => {
    const event = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: 50,
      clientY: 50,
    });
    Object.defineProperties(event, {
      pointerType: { value: "pen" },
      pointerId: { value: id },
      isPrimary: { value: true },
    });
    fireEvent(create, event);
    return event;
  };
  await user.click(trigger);
  expect(pointer("pointerdown").defaultPrevented).toBe(true);
  pointer("pointerup");
  fireEvent.click(trigger, { detail: 1 });
  expect(screen.queryByRole("menu")).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(saves).toHaveLength(0);
  expect(deletions).toHaveLength(0);
  pointer("pointerdown", 2);
  pointer("pointerup", 2);
  fireEvent.click(create, { detail: 1 });
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  const message = screen.getByRole("textbox", { name: "Message" });
  await user.type(message, "Draft survives dismissal");
  expect(message).toHaveValue("Draft survives dismissal");
});
function setup(
  initial: Announcement[] = [],
  editor?: { initial?: Announcement; editing: boolean },
) {
  let rows = [...initial],
    failure = false;
  let saveWait: Promise<void> | undefined, releaseSave: (() => void) | undefined;
  let deleteWait: Promise<void> | undefined,
    releaseDelete: (() => void) | undefined,
    deleteFailure = false;
  const saves: Array<{ id: string; body: Record<string, unknown>; csrf: string | null }> = [],
    close = vi.fn(),
    saved = vi.fn();
  const paths: string[] = [];
  const deletions: Array<{ id: string; csrf: string | null }> = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(String(input), "http://test"),
      path = url.pathname,
      method = init?.method ?? "GET";
    paths.push(url.pathname + url.search);
    if (path === "/api/admin/announcements/audience") return json({ items: users });
    if (path === "/api/admin/announcements") {
      const items = rows.filter((row) =>
        JSON.stringify(row)
          .toLowerCase()
          .includes((url.searchParams.get("search") ?? "").trim().toLowerCase()),
      );
      return json({
        items,
        pagination: {
          page: 1,
          pageSize: 25,
          totalItems: items.length,
          totalPages: items.length ? 1 : 0,
        },
      });
    }
    const id = path.split("/")[4];
    if (method === "PUT") {
      const body = JSON.parse(String(init?.body));
      saves.push({ id, body, csrf: new Headers(init?.headers).get("X-CSRF-Token") });
      if (saveWait) {
        await saveWait;
        saveWait = undefined;
      }
      if (failure)
        return json(
          { title: "Unavailable", detail: "Publishing is temporarily unavailable." },
          503,
        );
      const item = {
        ...record,
        ...body,
        id,
        revision: body.revision + 1,
        status: body.action === "draft" ? "draft" : body.delivery === "banner" ? "posted" : "draft",
        mailState: body.delivery === "email" && body.action === "publish" ? "pending" : "idle",
        createdAt: new Date().toISOString(),
        audienceUsernames: users
          .filter((user) => body.audienceIds.includes(user.id))
          .map((user) => user.username),
      } as Announcement;
      rows = [item, ...rows.filter((row) => row.id !== id)];
      return json(item);
    }
    if (method === "DELETE") {
      deletions.push({ id, csrf: new Headers(init?.headers).get("X-CSRF-Token") });
      if (deleteWait) {
        await deleteWait;
        deleteWait = undefined;
      }
      if (deleteFailure)
        return json({ title: "Unavailable", detail: "Deletion is temporarily unavailable." }, 503);
      rows = rows.filter((row) => row.id !== id);
      return new Response(null, { status: 204 });
    }
    if (method === "POST") {
      rows = rows.map((row) =>
        row.id === id ? { ...row, status: "rescinded", revision: row.revision + 1 } : row,
      );
      return json(rows.find((row) => row.id === id));
    }
    return json(rows.find((row) => row.id === id) ?? record);
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <AdminPreferencesProvider value={prefs}>
        {editor ? (
          <AnnouncementDialog
            id={record.id}
            {...editor}
            csrfToken={session.csrfToken}
            onClose={close}
            onSaved={saved}
            onReturnFocus={vi.fn()}
          />
        ) : (
          <AdminAnnouncements session={session} polling={30} headingId="announcements-heading" />
        )}
      </AdminPreferencesProvider>
    </QueryClientProvider>,
  );
  return {
    client,
    paths,
    deletions,
    saves,
    close,
    saved,
    fail: () => {
      failure = true;
    },
    holdSave: () => {
      saveWait = new Promise<void>((resolve) => {
        releaseSave = resolve;
      });
      return () => releaseSave?.();
    },
    failDelete: (value = true) => {
      deleteFailure = value;
    },
    holdDelete: () => {
      deleteWait = new Promise<void>((resolve) => (releaseDelete = resolve));
      return () => releaseDelete?.();
    },
    sent: (partial = false) => {
      rows = rows.map((row) => ({
        ...row,
        status: "sent",
        mailState: "sent",
        mailError: partial,
        recipientCount: partial ? 2 : row.recipientCount,
        sentCount: partial ? 1 : row.recipientCount,
      }));
    },
    mailIssue: () => {
      rows = rows.map((row) => ({ ...row, mailError: true }));
    },
    deliveryFailed: () => {
      rows = rows.map((row) => ({
        ...row,
        status: "draft",
        mailState: "failed",
        mailError: true,
        sentCount: 0,
      }));
    },
  };
}
async function choose(label: string, value: string) {
  const user = userEvent.setup();
  await user.click(screen.getByRole("combobox", { name: label }));
  await user.click(screen.getByRole("option", { name: value }));
}
async function pendingAction(label: "Post" | "Send") {
  const button = screen.getByRole("button", { name: label });
  await waitFor(() => expect(button).toBeDisabled());
  expect(button).toHaveTextContent(label);
  expect(button.closest(".combo-button")).toHaveAttribute("aria-busy", "true");
  expect(screen.getByRole("button", { name: "Announcement save options" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Discard" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Close announcement" })).toBeDisabled();
  expect(screen.queryByText(/^(Sending|Posting)\.\.\.$/)).toBeNull();
  return button;
}
async function attemptPendingDismissal(close: ReturnType<typeof vi.fn>) {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Discard" }));
  await user.click(screen.getByRole("button", { name: "Close announcement" }));
  await user.keyboard("{Escape}");
  await user.click(document.querySelector<HTMLElement>(".dialog-overlay")!);
  expect(close).not.toHaveBeenCalled();
  expect(screen.getByRole("dialog")).toBeInTheDocument();
}
test("uses Regions composition and Created descending with fixed row slots", async () => {
  setup([record]);
  expect(
    (await screen.findByRole("heading", { name: "Announcements" })).closest(".table-caption"),
  ).toBeInTheDocument();
  expect(screen.getByPlaceholderText("Search announcements")).toBeInTheDocument();
  expect(screen.getByRole("columnheader", { name: /Created/ })).toHaveAttribute(
    "aria-sort",
    "descending",
  );
  await screen.findByText("Posted");
  expect(document.querySelectorAll(".announcements-table tbody tr")).toHaveLength(1);
  expect(document.querySelector(".table-viewport")).toHaveStyle("--table-viewport-rows: 25");
  expect(screen.getByRole("button", { name: "Create an announcement" })).toBeInTheDocument();
  expect(screen.getByText("All users").closest(".tooltip")).toBeNull();
});
test.each([
  [24 * 60 * 60 * 1000 + 1, undefined],
  [24 * 60 * 60 * 1000, "soon"],
  [1, "soon"],
  [0, "expired"],
  [-1, "expired"],
] as const)("expiry offset %d uses %s state", async (offset, state) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    const now = Date.parse("2026-12-05T12:00:00Z");
    vi.setSystemTime(now);
    setup([{ ...record, expiresAt: new Date(now + offset).toISOString() }]);
    const row = (await screen.findByRole("button", { name: /Actions for announcement/ })).closest(
      "tr",
    )!;
    const cell = row.cells[4];
    if (state) expect(cell).toHaveClass(`announcement-expires--${state}`);
    else
      expect(cell).not.toHaveClass("announcement-expires--soon", "announcement-expires--expired");
  } finally {
    vi.useRealTimers();
  }
});
test("polling an unchanged record updates expiry colors without replacing the table row or cell", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    const now = Date.parse("2026-12-05T12:00:00Z"),
      expires = now + 24 * 60 * 60 * 1000 + 1000;
    vi.setSystemTime(now);
    const view = setup([{ ...record, expiresAt: new Date(expires).toISOString() }]);
    const trigger = await screen.findByRole("button", { name: /Actions for announcement/ }),
      row = trigger.closest("tr")!,
      cell = row.cells[4],
      table = row.closest("table")!,
      viewport = table.closest<HTMLElement>("[data-table-scroll]")!;
    viewport.scrollTop = 100;
    viewport.scrollLeft = 50;
    expect(cell).not.toHaveClass("announcement-expires--soon", "announcement-expires--expired");
    vi.setSystemTime(now + 2000);
    await act(async () => {
      await view.client.invalidateQueries({ queryKey: ["admin-announcements"] });
    });
    await waitFor(() => expect(cell).toHaveClass("announcement-expires--soon"));
    vi.setSystemTime(expires);
    await act(async () => {
      await view.client.invalidateQueries({ queryKey: ["admin-announcements"] });
    });
    await waitFor(() => expect(cell).toHaveClass("announcement-expires--expired"));
    expect(cell).not.toHaveClass("announcement-expires--soon");
    expect(trigger.closest("tr")).toBe(row);
    expect(row.cells[4]).toBe(cell);
    expect(row.closest("table")).toBe(table);
    expect(viewport.scrollTop).toBe(100);
    expect(viewport.scrollLeft).toBe(50);
    expect(document.querySelector(".table-viewport-message")).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});
test("email cells use standard n/a and the shared action/status styling", async () => {
  setup([{ ...record, delivery: "email", frequency: null, expiresAt: null, status: "sent" }]);
  const row = await screen.findByText("Sent");
  expect(row).toHaveClass("table-status");
  const tr = row.closest("tr")!;
  expect(within(tr).getAllByText("n/a")).toHaveLength(2);
  for (const cell of within(tr).getAllByText("n/a")) expect(cell).toHaveClass("data-table-na");
  expect(tr.lastElementChild).toHaveClass("data-table-actions-cell");
});
test("specific usernames have individual full-name help and full-name search finds their record", async () => {
  const audienceUsers = [
    { ...users[0], fullName: "Avery Example" },
    { ...users[1], fullName: "Morgan Sample" },
  ];
  const view = setup([
    {
      ...record,
      audience: "specific",
      audienceIds: audienceUsers.map((user) => user.id),
      audienceUsernames: audienceUsers.map((user) => user.username),
      audienceUsers,
    },
  ]);
  for (const user of audienceUsers) {
    const name = await screen.findByText(`@${user.username}`);
    const trigger = name.closest(".tooltip-trigger")!;
    expect(document.getElementById(trigger.getAttribute("aria-describedby")!)).toHaveTextContent(
      user.fullName,
    );
  }
  fireEvent.change(screen.getByRole("searchbox", { name: "Search announcements" }), {
    target: { value: "avery example" },
  });
  await waitFor(() =>
    expect(
      view.paths.some(
        (path) =>
          new URL(path, "https://example.test").searchParams.get("search") === "avery example",
      ),
    ).toBe(true),
  );
  await waitFor(() =>
    expect(document.querySelector("[data-table-scroll]")).toHaveAttribute("aria-busy", "false"),
  );
  expect(screen.getByText("Posted")).toBeInTheDocument();
  expect(screen.getByText("@person1")).toBeInTheDocument();
});
test("empty announcements distinguish blank, whitespace and real search terms", async () => {
  setup();
  await screen.findByText("No announcements to display.");
  const input = screen.getByRole("searchbox", { name: "Search announcements" });
  fireEvent.change(input, { target: { value: "   " } });
  await screen.findByText("No announcements to display.");
  expect(screen.queryByText("No announcements match this search.")).not.toBeInTheDocument();
  fireEvent.change(input, { target: { value: "missing" } });
  await screen.findByText("No announcements match this search.");
  fireEvent.change(input, { target: { value: "" } });
  await screen.findByText("No announcements to display.");
});
test("posts a banner using Importance/Frequency and the administrator CSRF", async () => {
  const view = setup([], { editing: false });
  const user = userEvent.setup();
  expect(screen.getByRole("combobox", { name: "Delivery" })).toHaveTextContent("Banner");
  expect(screen.getByRole("combobox", { name: "Importance" })).toHaveTextContent("Informational");
  expect(screen.getByRole("combobox", { name: "Frequency" })).toHaveTextContent("Every sign-in");
  expect(screen.queryByLabelText("Subject")).toBeNull();
  await choose("Importance", "Attention!");
  await user.type(screen.getByLabelText("Message"), "Service notice\nSecond line");
  await user.click(screen.getByRole("button", { name: "Post" }));
  await waitFor(() => expect(view.saved).toHaveBeenCalledOnce());
  expect(view.saves[0].body).toMatchObject({
    action: "publish",
    delivery: "banner",
    importance: "attention",
    frequency: "every-signin",
    message: "Service notice\nSecond line",
  });
  expect(view.saves[0].csrf).toBe(session.csrfToken);
  expect(view.close).toHaveBeenCalledOnce();
});
test("audience popup drafts are transactional and only Save commits CSV users", async () => {
  setup([], { editing: false });
  const user = userEvent.setup();
  await choose("Audience", "Specific users");
  const field = screen.getByRole("combobox", { name: "Selected users" });
  await waitFor(() => expect(field).toBeEnabled());
  expect(field).not.toHaveAttribute("aria-invalid");
  await user.click(field);
  let popup = screen.getByRole("dialog", { name: "Select users" });
  expect(field).not.toHaveAttribute("aria-invalid");
  expect(within(popup).getAllByRole("checkbox")).toHaveLength(12);
  await user.click(within(popup).getByRole("button", { name: "All" }));
  expect(field).toHaveValue("");
  await user.click(within(popup).getByRole("button", { name: "Cancel" }));
  expect(field).toHaveValue("");
  expect(field).toHaveAttribute("aria-invalid", "true");
  await user.click(field);
  popup = screen.getByRole("dialog", { name: "Select users" });
  await user.click(within(popup).getByRole("checkbox", { name: /Person 01/ }));
  await user.click(within(popup).getByRole("checkbox", { name: /Person 07/ }));
  await user.click(within(popup).getByRole("button", { name: "Save" }));
  expect(field).toHaveValue("@person1, @person7");
  expect(field).not.toHaveAttribute("aria-invalid");
});
test("an untouched empty audience is validated on Post", async () => {
  const view = setup([], { editing: false });
  await choose("Audience", "Specific users");
  const field = screen.getByRole("combobox", { name: "Selected users" });
  expect(field).not.toHaveAttribute("aria-invalid");
  await userEvent.type(screen.getByLabelText("Message"), "Test notice");
  await userEvent.click(screen.getByRole("button", { name: "Post" }));
  expect(field).toHaveAttribute("aria-invalid", "true");
  expect(screen.getByRole("alert")).toHaveTextContent("Select at least one active user.");
  expect(view.saves).toHaveLength(0);
});
test("the error area is absent until there is an error to show", async () => {
  setup([], { editing: false });
  expect(document.querySelector(".announcement-error")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Post" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Enter an announcement message.");
  expect(document.querySelector(".announcement-error")).toBeInTheDocument();
});
test("red validation frames disable both save controls until every marked field is corrected", async () => {
  const view = setup([], { editing: false });
  const user = userEvent.setup();
  const message = screen.getByLabelText("Message");
  message.focus();
  await user.tab();
  expect(message).toHaveAttribute("aria-invalid", "true");
  const post = screen.getByRole("button", { name: "Post" }),
    draft = screen.getByRole("button", { name: "Announcement save options" });
  expect(post).toBeDisabled();
  expect(draft).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Expires", { exact: true }), {
    target: { value: "2020-01-01" },
  });
  expect(screen.getByLabelText("Expires", { exact: true })).toHaveAttribute("aria-invalid", "true");
  expect(screen.getByRole("combobox", { name: "Hours" })).not.toHaveAttribute("aria-invalid");
  await user.click(post);
  expect(view.saves).toHaveLength(0);
  fireEvent.change(message, { target: { value: "Ready" } });
  expect(post).toBeDisabled();
  expect(draft).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Expires", { exact: true }), {
    target: { value: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10) },
  });
  expect(post).toBeEnabled();
  expect(draft).toBeEnabled();
  await user.click(draft);
  await user.click(screen.getByRole("menuitem", { name: "Save as draft" }));
  await waitFor(() => expect(view.saves).toHaveLength(1));
  expect(view.saves[0].body.action).toBe("draft");
});
test("untouched unfinished content can still be saved as a draft before any red validation frame", async () => {
  const view = setup([], { editing: false });
  await userEvent.click(screen.getByRole("button", { name: "Announcement save options" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Save as draft" }));
  await waitFor(() => expect(view.saves).toHaveLength(1));
  expect(view.saves[0].body).toMatchObject({ action: "draft", message: "" });
});
test("an invalid e-mail subject disables both save controls and correcting it restores them", async () => {
  setup([], { editing: false });
  await choose("Delivery", "E-mail");
  const subject = screen.getByLabelText("Subject"),
    post = screen.getByRole("button", { name: "Send" }),
    draft = screen.getByRole("button", { name: "Announcement save options" });
  fireEvent.change(subject, { target: { value: "" } });
  fireEvent.blur(subject);
  expect(subject).toHaveAttribute("aria-invalid", "true");
  expect(post).toBeDisabled();
  expect(draft).toBeDisabled();
  fireEvent.change(subject, { target: { value: "   " } });
  expect(post).toBeDisabled();
  expect(draft).toBeDisabled();
  fireEvent.change(subject, { target: { value: "A subject" } });
  expect(post).toBeEnabled();
  expect(draft).toBeEnabled();
});
test("a pending banner request keeps Post unchanged and prevents duplicate submission", async () => {
  const view = setup([], { editing: false }),
    release = view.holdSave();
  fireEvent.change(screen.getByLabelText("Message"), { target: { value: "A notice" } });
  await userEvent.click(screen.getByRole("button", { name: "Post" }));
  const button = await pendingAction("Post");
  await attemptPendingDismissal(view.close);
  fireEvent.submit(button.closest("form")!);
  expect(view.saves).toHaveLength(1);
  await act(async () => {
    release();
  });
  await waitFor(() => expect(view.close).toHaveBeenCalledOnce());
});
test("e-mail waits for the first success but closes successfully despite other recipient errors", async () => {
  const view = setup([], { editing: false });
  const user = userEvent.setup();
  await choose("Delivery", "E-mail");
  expect(screen.getByLabelText("Subject")).toHaveValue("Workouts Explorer announcement");
  expect(screen.getByRole("combobox", { name: "Importance" })).toBeInTheDocument();
  expect(screen.queryByRole("combobox", { name: "Frequency" })).toBeNull();
  expect(screen.queryByLabelText("Expires")).toBeNull();
  await user.type(screen.getByLabelText("Message"), "E-mail text");
  await user.click(screen.getByRole("button", { name: "Send" }));
  await pendingAction("Send");
  await attemptPendingDismissal(view.close);
  expect(view.close).not.toHaveBeenCalled();
  view.mailIssue();
  await act(async () => {
    await view.client.invalidateQueries({ queryKey: ["admin-announcement-delivery"] });
  });
  expect(screen.queryByRole("alert")).toBeNull();
  expect(view.close).not.toHaveBeenCalled();
  view.sent(true);
  await act(async () => {
    await view.client.invalidateQueries({ queryKey: ["admin-announcement-delivery"] });
  });
  await waitFor(() => expect(view.close).toHaveBeenCalledOnce());
});
test("keeps a failed Post open with text preserved and error above its footer", async () => {
  const view = setup([], { editing: false });
  view.fail();
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Message"), "Retain this text");
  await user.click(screen.getByRole("button", { name: "Post" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Publishing is temporarily unavailable",
  );
  expect(screen.getByLabelText("Message")).toHaveValue("Retain this text");
  expect(screen.getByRole("button", { name: "Discard" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Close announcement" })).toBeEnabled();
  expect(view.close).not.toHaveBeenCalled();
});
test("a zero-success failure can be corrected and resent without replaying stale failure status", async () => {
  const view = setup([], { editing: false });
  await choose("Delivery", "E-mail");
  fireEvent.change(screen.getByLabelText("Message"), { target: { value: "First attempt" } });
  await userEvent.click(screen.getByRole("button", { name: "Send" }));
  await pendingAction("Send");
  view.deliveryFailed();
  await act(async () => {
    await view.client.invalidateQueries({ queryKey: ["admin-announcement-delivery"] });
  });
  expect(await screen.findByRole("alert")).toHaveTextContent("No e-mails could be sent");
  expect(screen.getByRole("button", { name: "Discard" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Close announcement" })).toBeEnabled();
  expect(screen.getByLabelText("Message")).toBeEnabled();
  expect(screen.getByRole("combobox", { name: "Delivery" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Corrected attempt" } });
  await userEvent.click(screen.getByRole("button", { name: "Send" }));
  await pendingAction("Send");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(view.close).not.toHaveBeenCalled();
  view.sent(true);
  await act(async () => {
    await view.client.invalidateQueries({ queryKey: ["admin-announcement-delivery"] });
  });
  await waitFor(() => expect(view.close).toHaveBeenCalledOnce());
});
test("moves Message focus to its end but preserves a pointer-selected caret", async () => {
  setup([], { editing: true, initial: record });
  const message = screen.getByLabelText("Message") as HTMLTextAreaElement;
  message.focus();
  expect(message.selectionStart).toBe(record.message.length);
  message.blur();
  message.setSelectionRange(2, 2);
  fireEvent.pointerDown(message);
  message.focus();
  expect(message.selectionStart).toBe(2);
  fireEvent.pointerUp(message);
});
test("sent e-mail shows disabled Edit, omits Rescind, and Copy opens Create", async () => {
  setup([
    {
      ...record,
      delivery: "email",
      subject: "Saved subject",
      frequency: null,
      expiresAt: null,
      status: "sent",
      mailState: "sent",
    },
  ]);
  const user = userEvent.setup();
  await screen.findByText("Sent");
  await user.click(screen.getByRole("button", { name: /Actions for announcement/ }));
  const edit = screen.getByRole("menuitem", { name: "Edit announcement" });
  expect(edit).toHaveAttribute("data-disabled");
  expect(edit).not.toHaveAttribute("aria-describedby");
  expect(screen.getByRole("menu").querySelector('.tooltip,[role="tooltip"],[title]')).toBeNull();
  expect(screen.getByRole("menuitem", { name: "Copy announcement" })).not.toHaveAttribute(
    "data-disabled",
  );
  expect(screen.getByRole("menuitem", { name: "Delete announcement" })).not.toHaveAttribute(
    "data-disabled",
  );
  expect(screen.queryByRole("menuitem", { name: "Rescind announcement" })).toBeNull();
  await user.click(screen.getByRole("menuitem", { name: "Copy announcement" }));
  expect(screen.getByRole("dialog", { name: "Create announcement" })).toBeInTheDocument();
  expect(screen.getByLabelText("Subject")).toHaveValue("Saved subject");
  expect(screen.getByLabelText("Message")).toHaveValue("Service notice");
  expect(screen.getByRole("combobox", { name: "Delivery" })).toBeEnabled();
});
test("deletion confirmation has only the question title and Cancel/Yes actions", async () => {
  const view = setup([record]),
    user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: /Actions for announcement/ }));
  await user.click(screen.getByRole("menuitem", { name: "Delete announcement" }));
  const dialog = screen.getByRole("dialog", { name: "Delete announcement?" });
  expect(dialog).not.toHaveAttribute("aria-describedby");
  expect(dialog.querySelector("p")).toBeNull();
  expect(
    within(dialog)
      .getAllByRole("button")
      .map((button) => button.textContent?.trim()),
  ).toEqual(["Cancel", "Yes"]);
  expect(within(dialog).getByRole("button", { name: "Yes" })).toHaveClass("danger-action");
  expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();
  await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(view.deletions).toHaveLength(0);
  expect(screen.queryByRole("dialog", { name: "Delete announcement?" })).toBeNull();
  expect(screen.getByText("Posted")).toBeInTheDocument();
});
test("deletion retains failure feedback, blocks pending dismissal and removes the record only after Yes succeeds", async () => {
  const view = setup([record]),
    user = userEvent.setup();
  view.failDelete();
  await user.click(await screen.findByRole("button", { name: /Actions for announcement/ }));
  await user.click(screen.getByRole("menuitem", { name: "Delete announcement" }));
  const dialog = screen.getByRole("dialog", { name: "Delete announcement?" }),
    yes = within(dialog).getByRole("button", { name: "Yes" }),
    cancel = within(dialog).getByRole("button", { name: "Cancel" });
  await user.click(yes);
  expect(await within(dialog).findByRole("alert")).toHaveTextContent(
    "Deletion is temporarily unavailable.",
  );
  expect(screen.getByText("Posted")).toBeInTheDocument();
  view.failDelete(false);
  const release = view.holdDelete();
  await user.click(yes);
  await waitFor(() => expect(yes).toBeDisabled());
  expect(cancel).toBeDisabled();
  await user.click(cancel);
  await user.keyboard("{Escape}");
  await user.click(document.querySelector<HTMLElement>(".dialog-overlay")!);
  expect(screen.getByRole("dialog", { name: "Delete announcement?" })).toBeInTheDocument();
  expect(view.deletions).toHaveLength(2);
  await act(async () => release());
  await screen.findByText("No announcements to display.");
  expect(screen.queryByRole("dialog", { name: "Delete announcement?" })).toBeNull();
  expect(view.deletions[1]).toEqual({ id: record.id, csrf: session.csrfToken });
});
test.each([
  ["posted", "banner", "2099-01-01T00:00:00Z", true],
  ["draft", "banner", "2099-01-01T00:00:00Z", false],
  ["expired", "banner", "2020-01-01T00:00:00Z", false],
  ["rescinded", "banner", "2099-01-01T00:00:00Z", false],
  ["posted", "banner", "2020-01-01T00:00:00Z", false],
  ["posted", "banner", null, false],
  ["draft", "email", null, false],
  ["sent", "email", null, false],
] as const)(
  "Rescind availability for %s %s expiring %s is %s",
  async (status, delivery, expiresAt, eligible) => {
    setup([{ ...record, status, delivery, expiresAt }]);
    await userEvent.click(await screen.findByRole("button", { name: /Actions for announcement/ }));
    const action = screen.queryByRole("menuitem", { name: "Rescind announcement" });
    if (delivery === "email") expect(action).toBeNull();
    else if (eligible) expect(action).toBeEnabled();
    else expect(action).toHaveAttribute("data-disabled");
  },
);
test("opening a menu rechecks a Posted banner that expired after the table rendered", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    const now = Date.parse("2026-12-04T12:00:00Z");
    vi.setSystemTime(now);
    setup([{ ...record, expiresAt: new Date(now + 1000).toISOString() }]);
    const trigger = await screen.findByRole("button", { name: /Actions for announcement/ });
    vi.setSystemTime(now + 2000);
    await userEvent.click(trigger);
    expect(screen.getByRole("menuitem", { name: "Rescind announcement" })).toHaveAttribute(
      "data-disabled",
    );
  } finally {
    vi.useRealTimers();
  }
});
test("an open-menu action does not submit after the banner expires", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    const now = Date.parse("2026-12-04T12:00:00Z");
    vi.setSystemTime(now);
    const view = setup([{ ...record, expiresAt: new Date(now + 1000).toISOString() }]);
    await userEvent.click(await screen.findByRole("button", { name: /Actions for announcement/ }));
    const action = screen.getByRole("menuitem", { name: "Rescind announcement" });
    vi.setSystemTime(now + 2000);
    await userEvent.click(action);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Only a posted, unexpired banner can be rescinded.",
    );
    expect(view.paths.some((path) => path.endsWith("/commands"))).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});
test.each(["banner", "email"] as const)(
  "Delivery is locked when editing an existing %s announcement",
  (delivery) => {
    const initial = {
      ...record,
      delivery,
      frequency: delivery === "banner" ? record.frequency : null,
      expiresAt: delivery === "banner" ? record.expiresAt : null,
    };
    setup([], { editing: true, initial });
    expect(screen.getByRole("combobox", { name: "Delivery" })).toBeDisabled();
    expect(screen.getByLabelText("Message")).toBeEnabled();
  },
);
test("an unsent e-mail draft offers Edit and saves changes to its existing ID", async () => {
  const initial = {
    ...record,
    delivery: "email" as const,
    frequency: null,
    expiresAt: null,
    subject: "Unsent subject",
    status: "draft" as const,
    mailState: "idle" as const,
  };
  const view = setup([initial]);
  await screen.findByText("Draft");
  await userEvent.click(screen.getByRole("button", { name: /Actions for announcement/ }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Edit announcement" }));
  expect(screen.getByRole("dialog", { name: "Edit announcement" })).toBeInTheDocument();
  expect(screen.getByRole("combobox", { name: "Delivery" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "Edited subject" } });
  fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Edited body" } });
  await userEvent.click(screen.getByRole("button", { name: "Announcement save options" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Save as draft" }));
  await waitFor(() => expect(view.saves).toHaveLength(1));
  expect(view.saves[0]).toMatchObject({
    id: record.id,
    body: {
      delivery: "email",
      revision: record.revision,
      subject: "Edited subject",
      message: "Edited body",
      action: "draft",
    },
  });
});
test.each(["pending", "sent"] as const)(
  "a draft whose e-mail delivery is %s exposes Edit as disabled",
  async (mailState) => {
    setup([
      {
        ...record,
        delivery: "email",
        frequency: null,
        expiresAt: null,
        status: "draft",
        mailState,
      },
    ]);
    await screen.findByText("Draft");
    await userEvent.click(screen.getByRole("button", { name: /Actions for announcement/ }));
    expect(screen.getByRole("menuitem", { name: "Edit announcement" })).toHaveAttribute(
      "data-disabled",
    );
  },
);
test("a failed draft with no successful recipients can be edited again", async () => {
  const initial = {
    ...record,
    delivery: "email" as const,
    frequency: null,
    expiresAt: null,
    status: "draft" as const,
    mailState: "failed" as const,
    sentCount: 0,
  };
  setup([initial]);
  await screen.findByText("Draft");
  await userEvent.click(screen.getByRole("button", { name: /Actions for announcement/ }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Edit announcement" }));
  expect(screen.getByLabelText("Message")).toBeEnabled();
  expect(screen.getByLabelText("Subject")).toBeEnabled();
  expect(screen.getByRole("combobox", { name: "Delivery" })).toBeDisabled();
});
