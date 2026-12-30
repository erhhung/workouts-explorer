import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import type { ReactNode } from "react";
import { ForgotPassword, Login, Registration, ResetPassword } from "./AuthViews";

function form(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{children}</QueryClientProvider>);
}

function expectCredential(label: string, name: string, type: string, autoComplete: string) {
  const input = screen.getByLabelText(label, { exact: true });
  expect(input).toHaveAttribute("autocapitalize", "none");
  expect(input).toHaveAttribute("autocorrect", "off");
  expect(input).toHaveAttribute("spellcheck", "false");
  expect(input).toHaveAttribute("name", name);
  expect(input).toHaveAttribute("id", name);
  expect(input).toHaveAttribute("type", type);
  expect(input).toHaveAttribute("autocomplete", autoComplete);
  return input;
}

test("login username and password are keyboard-safe and retain raw typed values", () => {
  form(<Login />);
  const username = expectCredential("Username", "username", "text", "username");
  const password = expectCredential("Password", "password", "password", "current-password");
  fireEvent.change(username, { target: { value: " Mixed.Case " } });
  fireEvent.change(password, { target: { value: " Synthetic password! " } });
  expect(username).toHaveValue(" Mixed.Case ");
  expect(password).toHaveValue(" Synthetic password! ");
});

test("signup username, password and confirmation are keyboard-safe without changing full-name defaults", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(JSON.stringify({ email: "invitee@example.test" }), { status: 200 }),
  );
  form(<Registration path="/invitations/synthetic-token" passwordMinimumLength={12} />);
  await screen.findByLabelText("Username");
  expectCredential("Username", "username", "text", "username");
  expectCredential("Password", "password", "password", "new-password");
  expectCredential("Confirm password", "passwordConfirmation", "password", "new-password");
  const fullName = screen.getByLabelText("Full name");
  expect(fullName).toHaveAttribute("autocomplete", "name");
  expect(fullName).not.toHaveAttribute("autocapitalize");
  expect(fullName).not.toHaveAttribute("autocorrect");
  expect(fullName).not.toHaveAttribute("spellcheck");
});

test("forgot-password username or e-mail uses credential keyboard attributes", () => {
  form(<ForgotPassword />);
  expectCredential("Username or e-mail", "username", "text", "username");
});

test("public password reset protects both shared password fields", async () => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    if (String(input) === "/api/password-resets/identity")
      return new Response(JSON.stringify({ username: "synthetic-user" }), { status: 200 });
    if (["/api/session", "/api/admin/session"].includes(String(input)))
      return new Response(null, { status: 401 });
    throw new Error(`Unexpected request: ${String(input)}`);
  });
  form(
    <ResetPassword
      path="/password-resets/synthetic-token"
      passwordMinimumLength={12}
      onComplete={() => {}}
    />,
  );
  await screen.findByText("Enter a new password for user @synthetic-user.");
  expectCredential("New password", "password", "password", "new-password");
  expectCredential("Confirm password", "passwordConfirmation", "password", "new-password");
});
