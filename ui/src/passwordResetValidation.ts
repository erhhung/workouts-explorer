import { useState } from "react";

export function passwordPolicyError(value: string, minimum: number): string | undefined {
  const length = Array.from(value).length;
  if (length < minimum) return `Must be at least ${minimum} characters`;
  if (length > 128 || new TextEncoder().encode(value).length > 512)
    return "Use no more than 128 characters";
  if (value.includes("\0")) return "Password contains an unsupported character";
}

export function usePasswordResetValidation(minimum: number) {
  const [entries, setEntries] = useState({ password: "", passwordConfirmation: "" });
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const passwordError = entries.password
    ? (passwordPolicyError(entries.password, minimum) ?? serverErrors.password)
        ?.trim()
        .replace(/\.+$/, "")
    : undefined;
  const confirmationError = entries.passwordConfirmation
    ? entries.passwordConfirmation !== entries.password
      ? "Passwords do not match"
      : serverErrors.passwordConfirmation
        ? "Passwords do not match"
        : undefined
    : undefined;
  const valid = Boolean(
    entries.password && entries.passwordConfirmation && !passwordError && !confirmationError,
  );
  function edit(field: "password" | "passwordConfirmation", value: string) {
    setEntries((previous) => ({ ...previous, [field]: value }));
    setServerErrors((previous) =>
      field === "password" ? {} : { ...previous, passwordConfirmation: "" },
    );
  }
  function clear() {
    setEntries({ password: "", passwordConfirmation: "" });
    setServerErrors({});
  }
  return { entries, passwordError, confirmationError, valid, edit, clear, setServerErrors };
}
