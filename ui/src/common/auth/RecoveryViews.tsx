import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError, type Session } from "../api";
import { ErrorSummary, focusSummary, TextField } from "../components/FormFields";
import { PasswordResetFields, RecoveryActions } from "./PasswordResetFields";
import { passwordPolicyError, usePasswordResetValidation } from "./passwordResetValidation";
import { PublicFrame } from "./PublicFrame";
import { trimRecoveryIdentifier, validRecoveryIdentifier } from "./recoveryIdentifier";

export function RecoveryRequest({ onSignIn }: { onSignIn: () => void }) {
  const [sent, setSent] = useState(false);
  const [identifier, setIdentifier] = useState("");
  const summary = useRef<HTMLDivElement>(null);
  const mutation = useMutation({
    mutationFn: (username: string) =>
      api<void>("/api/password-reset-requests", {
        method: "POST",
        body: JSON.stringify({ username }),
      }),
    onSuccess: () => setSent(true),
    onError: () => focusSummary(summary),
  });
  return (
    <PublicFrame
      className={`password-reset-page forgot-password-page${sent ? " forgot-password-page--sent" : ""}`}
      eyebrow="Account recovery"
      title={sent ? "Check your inbox" : "Let's retrace your steps"}
      intro={
        sent
          ? ""
          : "Enter your username or e-mail address, and we will send\nan e-mail with reset instructions if an account matches."
      }
    >
      {sent ? (
        <div className="recovery-success" role="status">
          <div className="recovery-confirmation-row">
            <svg
              className="recovery-status-icon"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="10.5" />
              <path d="m7 12 3.2 3.2L17 8.5" />
            </svg>
            <p>If an account matches your details, a reset link is on its way.</p>
          </div>
          <button type="button" className="secondary" onClick={onSignIn}>
            Back to sign-in
          </button>
        </div>
      ) : (
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            const value = String(new FormData(event.currentTarget).get("username") ?? "");
            if (!mutation.isPending && validRecoveryIdentifier(value))
              mutation.mutate(trimRecoveryIdentifier(value));
          }}
          noValidate
        >
          <div className="password-reset-fields">
            <TextField
              label="Username or e-mail"
              name="username"
              autoComplete="username"
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
            />
          </div>
          <ErrorSummary
            summaryRef={summary}
            message={
              mutation.isError
                ? "Your recovery request could not be completed. Please try again."
                : undefined
            }
          />
          <RecoveryActions
            primary="Send reset link"
            pendingLabel="Sending..."
            pending={mutation.isPending}
            disabled={!validRecoveryIdentifier(identifier)}
            onBack={onSignIn}
            backLabel="Back to sign-in"
          />
        </form>
      )}
    </PublicFrame>
  );
}

export function PasswordResetForm({
  username,
  minimum,
  endpoint,
  token,
  session,
  onComplete,
  onBack,
  isCurrent = () => true,
  backLabel = "Back to sign-in",
  unavailable,
  className = "",
}: {
  username?: string;
  minimum: number;
  endpoint: string;
  token?: string;
  session?: Session;
  onComplete: (session: Session) => void;
  onBack: () => void;
  isCurrent?: () => boolean;
  backLabel?: string;
  unavailable?: string;
  className?: string;
}) {
  const summary = useRef<HTMLDivElement>(null);
  const validation = usePasswordResetValidation(minimum);
  const [error, setError] = useState("");
  const mutation = useMutation({
    mutationFn: (values: { password: string; passwordConfirmation: string }) =>
      api<Session>(
        endpoint,
        {
          method: "POST",
          body: JSON.stringify({ ...values, ...(token ? { token } : {}) }),
        },
        session?.csrfToken,
      ),
    onSuccess: (replacement) => {
      validation.clear();
      if (isCurrent()) onComplete(replacement);
    },
    onError: (failure) => {
      if (!isCurrent()) return;
      const fields: Record<string, string> = {};
      if (failure instanceof ApiError)
        for (const field of failure.problem.errors ?? []) {
          if (["password", "passwordConfirmation"].includes(field.field))
            fields[field.field] = field.message ?? "Review this field";
        }
      validation.setServerErrors(fields);
      setError(
        failure instanceof ApiError &&
          failure.problem.errors?.some((field) => field.field === "token")
          ? "This reset link is invalid or has expired."
          : "Your password could not be reset. Review the fields and try again.",
      );
      focusSummary(summary);
    },
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    if (
      mutation.isPending ||
      !isCurrent() ||
      !username ||
      unavailable ||
      !validation.valid ||
      passwordPolicyError(values.password, minimum) ||
      values.password !== values.passwordConfirmation
    )
      return;
    setError("");
    mutation.mutate({
      password: values.password,
      passwordConfirmation: values.passwordConfirmation,
    });
  }
  return (
    <PublicFrame
      className={`password-reset-page password-reset-validation ${className}`}
      eyebrow="Secure your account"
      title="Reset password"
      intro={
        username
          ? `Enter a new password for user @${username}.`
          : (unavailable ?? "Checking your reset link...")
      }
    >
      <form className="stack" onSubmit={submit} noValidate>
        <PasswordResetFields
          validation={validation}
          minimum={minimum}
          onEdit={() => setError("")}
        />
        <ErrorSummary summaryRef={summary} message={error || undefined} />
        <RecoveryActions
          pending={mutation.isPending}
          disabled={!username || Boolean(unavailable) || !validation.valid}
          onBack={onBack}
          backLabel={backLabel}
        />
      </form>
    </PublicFrame>
  );
}

export function EmailPasswordReset({
  token,
  minimum,
  onComplete,
  onSignIn,
}: {
  token: string;
  minimum: number;
  onComplete: (session: Session, previous: Session[]) => void;
  onSignIn: () => void;
}) {
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  // A server-validated session, not a remembered path alone, authorizes restoring a page.
  const previous = useQuery({
    queryKey: ["password-reset-sessions", token],
    queryFn: async ({ signal }) => {
      const sessions = await Promise.all(
        ["/api/session", "/api/admin/session"].map(async (endpoint) => {
          try {
            return await api<Session>(endpoint, { signal });
          } catch {
            return null;
          }
        }),
      );
      return sessions.filter((session): session is Session => Boolean(session));
    },
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
  });
  const identity = useQuery({
    queryKey: ["password-reset-identity", token],
    queryFn: ({ signal }) =>
      api<{ username: string }>("/api/password-resets/identity", {
        method: "POST",
        body: JSON.stringify({ token }),
        signal,
      }),
    enabled: Boolean(token),
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
  });
  return (
    <PasswordResetForm
      username={previous.isPending ? undefined : identity.data?.username}
      minimum={minimum}
      endpoint="/api/password-resets"
      token={token}
      isCurrent={() => alive.current}
      unavailable={
        !token || (identity.error instanceof ApiError && identity.error.status === 404)
          ? "This reset link is invalid or has expired."
          : identity.isError
            ? "This reset link could not be checked. Please try again."
            : undefined
      }
      onComplete={(session) => {
        if (alive.current) {
          alive.current = false;
          onComplete(session, previous.data ?? []);
        }
      }}
      onBack={onSignIn}
    />
  );
}
