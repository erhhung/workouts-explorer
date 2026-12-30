import type { ChangeEventHandler, FocusEventHandler, RefObject } from "react";
import { credentialInputProps } from "../auth/credentialInput";

export function ErrorSummary({
  message,
  summaryRef,
}: {
  message?: string;
  summaryRef: RefObject<HTMLDivElement | null>;
}) {
  if (!message) return null;
  return (
    <div className="error-summary" role="alert" tabIndex={-1} ref={summaryRef}>
      <strong>Well, this is a dead end... 🙁</strong>
      <span>{message}</span>
    </div>
  );
}

export function focusSummary(summaryRef: RefObject<HTMLDivElement | null>) {
  setTimeout(() => summaryRef.current?.focus());
}

export function TextField({
  label,
  name,
  id = name,
  type = "text",
  placeholder,
  autoComplete,
  error,
  invalid,
  defaultValue,
  readOnly,
  minLength,
  maxLength,
  value,
  onChange,
  onBlur,
  errorPosition = "below",
}: {
  label: string;
  name: string;
  type?: string;
  placeholder?: string;
  autoComplete?: string;
  error?: string;
  invalid?: boolean;
  id?: string;
  defaultValue?: string;
  readOnly?: boolean;
  minLength?: number;
  maxLength?: number;
  value?: string;
  onChange?: ChangeEventHandler<HTMLInputElement>;
  onBlur?: FocusEventHandler<HTMLInputElement>;
  errorPosition?: "below" | "label";
}) {
  const errorId = error ? `${id}-error` : undefined;
  // Autocomplete keeps revealed passwords credential-safe when their type becomes text.
  const credential =
    type === "password" ||
    autoComplete
      ?.split(/\s+/)
      .some((token) => ["username", "current-password", "new-password"].includes(token));
  return (
    <div className="field">
      {errorPosition === "label" ? (
        <div className="field-label-row">
          <label htmlFor={id}>{label}</label>
          <span className="field-error field-error--label" id={errorId}>
            {error}
          </span>
        </div>
      ) : (
        <label htmlFor={id}>{label}</label>
      )}
      <input
        id={id}
        name={name}
        type={type}
        placeholder={placeholder}
        autoComplete={autoComplete}
        {...(credential ? credentialInputProps : {})}
        defaultValue={defaultValue}
        value={value}
        onChange={onChange}
        onBlur={onBlur}
        readOnly={readOnly}
        minLength={minLength}
        maxLength={maxLength}
        aria-invalid={invalid ?? Boolean(error)}
        aria-describedby={errorId}
        required={!readOnly}
      />
      {error && errorPosition === "below" && (
        <span className="field-error" id={errorId}>
          {error}
        </span>
      )}
    </div>
  );
}
