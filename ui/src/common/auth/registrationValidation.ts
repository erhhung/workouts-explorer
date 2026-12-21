import { useState } from "react";
import { passwordPolicyError } from "./passwordResetValidation";
import { trimRecoveryIdentifier, validRecoveryIdentifier } from "./recoveryIdentifier";

type Field = "fullName" | "username" | "password" | "passwordConfirmation";
type Entries = Record<Field, string>;

function validUsernameFormat(value: string) {
  return !value.includes("@") && validRecoveryIdentifier(value);
}

export function registrationFieldErrors(entries: Entries, minimum: number) {
  const name = trimRecoveryIdentifier(entries.fullName),
    username = trimRecoveryIdentifier(entries.username);
  return {
    fullName: !name
      ? "Full name is required"
      : Array.from(name).length > 200
        ? "Use no more than 200 characters"
        : name.includes("\0")
          ? "Full name contains an unsupported character"
          : undefined,
    username: !username
      ? "Username is required"
      : !validUsernameFormat(username)
        ? "Invalid username format"
        : username.normalize("NFKC").toLowerCase() === "admin"
          ? "This username is reserved"
          : undefined,
    password: !entries.password
      ? "Password is required"
      : passwordPolicyError(entries.password, minimum),
    passwordConfirmation:
      entries.passwordConfirmation !== entries.password
        ? "Passwords do not match"
        : !entries.passwordConfirmation
          ? "Required"
          : undefined,
  };
}

export function useRegistrationValidation(minimum: number) {
  const [entries, setEntries] = useState<Entries>({
    fullName: "",
    username: "",
    password: "",
    passwordConfirmation: "",
  });
  const [visited, setVisited] = useState<Partial<Record<Field, boolean>>>({});
  const [serverErrors, setServerErrors] = useState<Partial<Record<Field, string>>>({});
  const clientErrors = registrationFieldErrors(entries, minimum);
  const errors = Object.fromEntries(
    Object.keys(entries).map((key) => {
      const field = key as Field;
      return [field, clientErrors[field] ?? serverErrors[field]];
    }),
  ) as Record<Field, string | undefined>;
  const valid = Object.values(errors).every((error) => !error);
  function edit(field: Field, value: string) {
    setEntries((previous) => ({ ...previous, [field]: value }));
    setServerErrors((previous) => ({
      ...previous,
      [field]: undefined,
      ...(field === "password" ? { passwordConfirmation: undefined } : {}),
    }));
  }
  return {
    entries,
    valid,
    edit,
    setServerErrors,
    visit: (field: Field) => setVisited((previous) => ({ ...previous, [field]: true })),
    visitAll: () =>
      setVisited({ fullName: true, username: true, password: true, passwordConfirmation: true }),
    invalid: (field: Field) => Boolean((visited[field] || serverErrors[field]) && errors[field]),
    error: (field: Field) => {
      if (field === "username" && !validUsernameFormat(entries.username)) return undefined;
      const hasInput =
        field === "fullName" || field === "username"
          ? Boolean(trimRecoveryIdentifier(entries[field]))
          : Boolean(entries[field]);
      return hasInput && (visited[field] || serverErrors[field]) ? errors[field] : undefined;
    },
  };
}
