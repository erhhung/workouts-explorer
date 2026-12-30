import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { Session } from "../common/api";
import { adminResetReturnTo } from "../common/auth/passwordResetNavigation";
import { passwordPolicyError } from "../common/auth/passwordResetValidation";
import { AdminPasswordReset } from "./AdminPasswordReset";

const session: Session = {
  id: "A".repeat(32),
  csrfToken: "csrf",
  expiresAt: "2099-01-01T00:00:00Z",
  identity: {
    id: "B".repeat(32),
    username: "admin",
    fullName: "Administrator",
    role: "administrator",
  },
};
function form(minimum = 12) {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}
    >
      <AdminPasswordReset
        session={session}
        minimum={minimum}
        onComplete={() => {}}
        onBack={() => {}}
        isCurrent={() => true}
      />
    </QueryClientProvider>,
  );
}

test("administrator reset keeps both password entries keyboard-safe", () => {
  form();
  for (const label of ["New password", "Confirm password"]) {
    const input = screen.getByLabelText(label);
    expect(input).toHaveAttribute("autocapitalize", "none");
    expect(input).toHaveAttribute("autocorrect", "off");
    expect(input).toHaveAttribute("spellcheck", "false");
    expect(input).toHaveAttribute("type", "password");
    expect(input).toHaveAttribute("autocomplete", "new-password");
  }
});

test("live password policy and matching confirmation gate Reset without marking empty fields", async () => {
  const user = userEvent.setup();
  form();
  const first = screen.getByLabelText("New password"),
    confirm = screen.getByLabelText("Confirm password"),
    button = screen.getByRole("button", { name: "Reset password" });
  expect(button).toBeDisabled();
  expect(first).toHaveAttribute("aria-invalid", "false");
  expect(confirm).toHaveAttribute("aria-invalid", "false");
  await user.type(first, "short");
  const minimumError = screen.getByText("Must be at least 12 characters");
  expect(minimumError.closest(".field-label-row")).toContainElement(
    screen.getByText("New password"),
  );
  expect(first).toHaveAccessibleDescription("Must be at least 12 characters");
  expect(first.nextElementSibling).toBeNull();
  expect(first).toHaveFocus();
  expect(first).toHaveAttribute("aria-invalid", "true");
  expect(confirm).toHaveAttribute("aria-invalid", "false");
  expect(button).toBeDisabled();
  await user.type(confirm, "short");
  expect(confirm).toHaveAttribute("aria-invalid", "false");
  expect(button).toBeDisabled();
  await user.clear(first);
  expect(first).toHaveAttribute("aria-invalid", "false");
  expect(confirm).toHaveAttribute("aria-invalid", "true");
  await user.clear(confirm);
  expect(confirm).toHaveAttribute("aria-invalid", "false");
  await user.type(first, "long enough password");
  expect(first).toHaveAttribute("aria-invalid", "false");
  expect(button).toBeDisabled();
  await user.type(confirm, "mismatched password");
  const mismatch = screen.getByText("Passwords do not match");
  expect(mismatch.closest(".field-label-row")).toContainElement(
    screen.getByText("Confirm password"),
  );
  expect(confirm).toHaveAccessibleDescription("Passwords do not match");
  expect(confirm.nextElementSibling).toBeNull();
  expect(confirm).toHaveFocus();
  expect(confirm).toHaveAttribute("aria-invalid", "true");
  expect(button).toBeDisabled();
  await user.clear(confirm);
  expect(confirm).toHaveAttribute("aria-invalid", "false");
  expect(button).toBeDisabled();
  await user.type(confirm, "long enough password");
  expect(confirm).toHaveAttribute("aria-invalid", "false");
  expect(button).toBeEnabled();
  await user.type(first, "x");
  expect(first).toHaveAttribute("aria-invalid", "false");
  expect(confirm).toHaveAttribute("aria-invalid", "true");
  expect(button).toBeDisabled();
  await user.type(confirm, "x");
  expect(button).toBeEnabled();
});

test("server policy errors require a corrected entry while transient errors allow retry", async () => {
  const user = userEvent.setup();
  let attempts = 0;
  const fetch = vi.fn(async () => {
    attempts++;
    return new Response(
      JSON.stringify(
        attempts === 1
          ? {
              title: "Bad Request",
              errors: [
                { field: "password", code: "policy", message: "Password does not meet policy." },
              ],
            }
          : { title: "Unavailable" },
      ),
      {
        status: attempts === 1 ? 400 : 503,
        headers: { "Content-Type": "application/problem+json" },
      },
    );
  });
  vi.stubGlobal("fetch", fetch);
  form();
  const first = screen.getByLabelText("New password"),
    confirm = screen.getByLabelText("Confirm password"),
    button = screen.getByRole("button", { name: "Reset password" });
  await user.type(first, "long enough password");
  await user.type(confirm, "long enough password");
  await user.click(button);
  await screen.findByText("Password does not meet policy");
  expect(button).toBeDisabled();
  await user.type(first, "x");
  await user.type(confirm, "x");
  expect(button).toBeEnabled();
  await user.click(button);
  await screen.findByText("Your password could not be reset. Review the fields and try again.");
  await waitFor(() => expect(button).toBeEnabled());
  expect(attempts).toBe(2);
});

test("password criteria match Unicode minimum length, backend size and NUL limits", () => {
  expect(passwordPolicyError("x".repeat(11), 12)).toBeDefined();
  expect(passwordPolicyError("x".repeat(12), 12)).toBeUndefined();
  expect(passwordPolicyError(String.fromCodePoint(0x1f600).repeat(12), 12)).toBeUndefined();
  expect(passwordPolicyError("x".repeat(129), 12)).toBeDefined();
  expect(passwordPolicyError("valid password\0", 12)).toBeDefined();
  expect(passwordPolicyError("x".repeat(12), 16)).toBeDefined();
});

test.each([
  ["/admin/osm/storage?filter=active", "/admin/osm/storage?filter=active"],
  ["/admin/accounts/users", "/admin/accounts/users"],
  ["https://outside.example.com/admin", "/admin/settings/application"],
  ["//outside.example.com/admin", "/admin/settings/application"],
  ["/data-sync", "/admin/settings/application"],
  ["/admin/../login", "/admin/settings/application"],
  ["/admin/reset-password", "/admin/settings/application"],
  ["/admin/settings/access", "/admin/settings/application"],
])("reset return path %s stays inside the console", (candidate, want) => {
  expect(
    adminResetReturnTo(`/admin/reset-password?returnTo=${encodeURIComponent(candidate)}`),
  ).toBe(want);
});
test("a directly opened reset form falls back to Application settings", () => {
  expect(adminResetReturnTo("/admin/reset-password")).toBe("/admin/settings/application");
});
