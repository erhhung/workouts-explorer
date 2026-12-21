import { TextField } from "../components/FormFields";
import type { usePasswordResetValidation } from "./passwordResetValidation";
import { passwordFieldHint } from "./fieldHints";

export function PasswordResetFields({
  validation,
  minimum,
  onEdit,
}: {
  validation: ReturnType<typeof usePasswordResetValidation>;
  minimum: number;
  onEdit?: () => void;
}) {
  const edit = (field: "password" | "passwordConfirmation", value: string) => {
    validation.edit(field, value);
    onEdit?.();
  };
  return (
    <div className="auth-fields">
      <TextField
        label="New password"
        name="password"
        type="password"
        autoComplete="new-password"
        placeholder={passwordFieldHint(minimum)}
        minLength={minimum}
        maxLength={512}
        value={validation.entries.password}
        onChange={(event) => edit("password", event.target.value)}
        error={validation.passwordError}
        errorPosition="label"
      />
      <TextField
        label="Confirm password"
        name="passwordConfirmation"
        type="password"
        autoComplete="new-password"
        minLength={minimum}
        maxLength={512}
        value={validation.entries.passwordConfirmation}
        onChange={(event) => edit("passwordConfirmation", event.target.value)}
        error={validation.confirmationError}
        errorPosition="label"
      />
    </div>
  );
}
export function RecoveryActions({
  pending,
  disabled,
  onBack,
  backLabel,
  primary = "Reset password",
  pendingLabel = "Resetting...",
}: {
  pending: boolean;
  disabled?: boolean;
  onBack: () => void;
  backLabel: string;
  primary?: string;
  pendingLabel?: string;
}) {
  return (
    <div className="auth-actions">
      <button type="submit" className="primary" disabled={pending || disabled}>
        {pending ? pendingLabel : primary}
      </button>
      <button type="button" className="secondary" disabled={pending} onClick={onBack}>
        {backLabel}
      </button>
    </div>
  );
}
