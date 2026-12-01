import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { RecoveryRequest } from "./RecoveryViews";
afterEach(() => vi.unstubAllGlobals());

test("recovery requires a well-formed identifier and guards invalid/programmatic and duplicate submits", async () => {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const fetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
    await pending;
    return new Response(JSON.stringify({ status: "accepted" }), {
      status: 202,
      headers: { "Content-Type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetch);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <RecoveryRequest onSignIn={() => {}} />
    </QueryClientProvider>,
  );
  const user = userEvent.setup(),
    input = screen.getByLabelText("Username or e-mail"),
    send = screen.getByRole("button", { name: "Send reset link" });
  expect(send).toBeDisabled();
  for (const value of ["ab", "bad name", "@", "someone@", "a..b@example.com"]) {
    await user.clear(input);
    await user.type(input, value);
    expect(send).toBeDisabled();
    fireEvent.submit(input.closest("form")!);
  }
  expect(fetch).not.toHaveBeenCalled();
  await user.clear(input);
  await user.type(input, "admin");
  expect(send).toBeEnabled();
  await user.clear(input);
  expect(send).toBeDisabled();
  await user.type(input, "  unknown+recovery@example.test  ");
  expect(send).toBeEnabled();
  await user.click(send);
  expect(screen.getByRole("button", { name: "Sending..." })).toBeDisabled();
  fireEvent.submit(input.closest("form")!);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toEqual({
    username: "unknown+recovery@example.test",
  });
  release();
  await screen.findByRole("heading", { name: "Check your inbox" });
});
