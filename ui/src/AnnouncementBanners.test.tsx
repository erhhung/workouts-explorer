import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { AnnouncementBanners } from "./AnnouncementBanners";

afterEach(() => {
  vi.useRealTimers();
  sessionStorage.removeItem("workouts:announcement-dismissals");
});
test("shows ordinary-user text safely, preserves line breaks and removes withdrawn banners", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const items = [
    {
      id: "A",
      revision: 1,
      importance: "attention",
      message: "First line\n<script>plain text</script>",
      expiresAt: new Date(Date.now() + 60000).toISOString(),
    },
  ];
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(JSON.stringify({ items }), { headers: { "Content-Type": "application/json" } }),
  );
  render(
    <QueryClientProvider client={client}>
      <AnnouncementBanners sessionId="session" polling={30} enabled />
    </QueryClientProvider>,
  );
  expect(await screen.findByRole("alert")).toHaveTextContent("First line");
  const area = document.querySelector(".owner-announcements")!;
  expect(area).not.toHaveAttribute("style");
  expect(area.querySelector("canvas")).toBeNull();
  expect(area.querySelector("[style]")).toBeNull();
  expect(screen.getByRole("img", { name: "Attention!" })).toBeInTheDocument();
  expect(document.querySelector(".owner-announcement script")).toBeNull();
  expect(screen.getByRole("alert").textContent).toContain("\n<script>plain text</script>");
  await act(async () => {
    client.setQueryData(["owner-announcements", "session"], { items: [] });
  });
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
});
test("removes a banner at expiration without waiting for its next poll", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  client.setQueryData(["owner-announcements", "session"], {
    items: [
      {
        id: "expiry",
        revision: 1,
        importance: "informational",
        message: "Expires soon",
        expiresAt: new Date(Date.now() + 1000).toISOString(),
      },
    ],
  });
  render(
    <QueryClientProvider client={client}>
      <AnnouncementBanners sessionId="session" polling={30} enabled />
    </QueryClientProvider>,
  );
  expect(screen.getByRole("status")).toHaveTextContent("Expires soon");
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1002);
  });
  expect(screen.queryByRole("status")).toBeNull();
});
test("does not read or render announcements when its authenticated shell is disabled", () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <AnnouncementBanners sessionId="session" polling={30} enabled={false} />
    </QueryClientProvider>,
  );
  expect(fetch).not.toHaveBeenCalled();
  expect(document.querySelector(".owner-announcement")).toBeNull();
});
test("dismissal survives polling and remounts but is scoped to the publication revision and sign-in session", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  const item = {
    id: "A",
    revision: 1,
    importance: "informational",
    message: "First announcement",
    expiresAt: new Date(Date.now() + 60000).toISOString(),
  };
  const other = { ...item, id: "B", message: "Second announcement" };
  client.setQueryData(["owner-announcements", "session"], { items: [item, other] });
  const content = (sessionId: string) => (
    <QueryClientProvider client={client}>
      <AnnouncementBanners sessionId={sessionId} polling={30} enabled />
    </QueryClientProvider>
  );
  const first = render(content("session"));
  await userEvent.click(screen.getAllByRole("button", { name: "Dismiss announcement" })[0]);
  expect(screen.queryByText(item.message)).not.toBeInTheDocument();
  expect(screen.getByText(other.message)).toBeInTheDocument();
  expect(JSON.parse(sessionStorage.getItem("workouts:announcement-dismissals")!)).toEqual({
    sessionId: "session",
    keys: ["A:1"],
  });
  await act(async () => {
    client.setQueryData(["owner-announcements", "session"], { items: [{ ...item }, { ...other }] });
  });
  expect(screen.queryByText(item.message)).not.toBeInTheDocument();
  first.unmount();
  const second = render(content("session"));
  expect(screen.queryByText(item.message)).not.toBeInTheDocument();
  await act(async () => {
    client.setQueryData(["owner-announcements", "session"], {
      items: [{ ...item, revision: 2 }, other],
    });
  });
  expect(await screen.findByText(item.message)).toBeInTheDocument();
  client.setQueryData(["owner-announcements", "another-session"], { items: [item, other] });
  second.rerender(content("another-session"));
  expect(await screen.findByText(item.message)).toBeInTheDocument();
});
test("dismissal still works for the mounted session if browser storage is unavailable", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  const item = {
    id: "A",
    revision: 1,
    importance: "informational",
    message: "Dismiss locally",
    expiresAt: new Date(Date.now() + 60000).toISOString(),
  };
  client.setQueryData(["owner-announcements", "session"], { items: [item] });
  const storage = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("storage unavailable");
  });
  try {
    render(
      <QueryClientProvider client={client}>
        <AnnouncementBanners sessionId="session" polling={30} enabled />
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Dismiss announcement" }));
    await act(async () => {
      client.setQueryData(["owner-announcements", "session"], { items: [{ ...item }] });
    });
    expect(screen.queryByText(item.message)).not.toBeInTheDocument();
  } finally {
    storage.mockRestore();
  }
});
