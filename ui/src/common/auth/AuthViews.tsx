import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";
import { api, ApiError, type Session } from "../api";
import { browserTimeZone } from "../browserTimeZone";
import { ErrorSummary, focusSummary, TextField } from "../components/FormFields";
import { AppLink, isAdminPath, navigate } from "../navigation";
import { PublicFrame } from "./PublicFrame";
import { EmailPasswordReset, RecoveryRequest } from "./RecoveryViews";
const SAFE_ERRORS = {
  login: "Sign-in failed. Check your details and try again.",
  invitation: "This invitation is unavailable or has expired.",
  registration: "Create account failed. Review the fields and try again.",
  recovery: "Request failed. Please try again later.",
  preferences: "Your changes weren't saved. Review the fields and try again.",
};

export function Login({ returnTo = "/" }: { returnTo?: string }) {
  const passwordReset = new URLSearchParams(window.location.search).get("passwordReset") === "1";
  const queryClient = useQueryClient();
  const summaryRef = useRef<HTMLDivElement>(null);
  const mutation = useMutation({
    mutationFn: (credentials: { username: string; password: string }) =>
      api<Session>("/api/session", { method: "POST", body: JSON.stringify(credentials) }),
    onSuccess: async (session) => {
      const key = [session.identity.role === "administrator" ? "admin-session" : "session"];
      await queryClient.cancelQueries({ queryKey: key, exact: true });
      queryClient.setQueryData(key, session);
      const adminTarget = isAdminPath(returnTo);
      navigate(
        session.identity.role === "administrator"
          ? adminTarget
            ? returnTo
            : "/admin"
          : adminTarget
            ? "/"
            : returnTo,
        true,
      );
    },
    onError: () => focusSummary(summaryRef),
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    mutation.mutate({
      username: String(form.get("username")),
      password: String(form.get("password")),
    });
  }
  return (
    <PublicFrame
      className="password-reset-page login-page"
      eyebrow="Welcome back"
      title="Find your way home"
      intro={
        passwordReset
          ? "Your password has been reset. Sign in with your new password."
          : "Sign in to return to your personal atlas of movement."
      }
    >
      <form className="stack" onSubmit={submit} noValidate>
        <div className="password-reset-fields">
          <TextField
            label="Username"
            name="username"
            placeholder="Username or E-mail"
            autoComplete="username"
          />
          <TextField
            label="Password"
            name="password"
            type="password"
            autoComplete="current-password"
          />
        </div>
        <ErrorSummary
          message={
            mutation.isError
              ? mutation.error instanceof ApiError &&
                mutation.error.status === 401 &&
                mutation.error.problem.type === "urn:workouts-explorer:problem:account-disabled"
                ? "Your account has been disabled."
                : SAFE_ERRORS.login
              : undefined
          }
          summaryRef={summaryRef}
        />
        <div className="form-options">
          <AppLink to="/forgot-password" className="text-action-link">
            Forgot password
          </AppLink>
        </div>
        <button className="primary" disabled={mutation.isPending}>
          {mutation.isPending ? "Signing in..." : "Sign in"}
        </button>
      </form>
    </PublicFrame>
  );
}

export function ForgotPassword() {
  return <RecoveryRequest onSignIn={() => navigate("/login")} />;
}

function tokenFromPath(path: string, kind: "invitation" | "reset") {
  const params = new URLSearchParams(path.split("?")[1] ?? "");
  const prefix = kind === "invitation" ? "/invitations/" : "/password-resets/";
  const value = path.split("?")[0].startsWith(prefix)
    ? path.split("?")[0].slice(prefix.length)
    : (params.get("token") ?? "");
  try {
    return decodeURIComponent(value);
  } catch {
    return "";
  }
}

export function Registration({
  path,
  passwordMinimumLength,
}: {
  path: string;
  passwordMinimumLength: number;
}) {
  const token = tokenFromPath(path, "invitation");
  const summaryRef = useRef<HTMLDivElement>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const invitation = useQuery({
    queryKey: ["invitation", token],
    queryFn: () => api<{ email: string }>(`/api/invitations/${encodeURIComponent(token)}`),
    enabled: Boolean(token),
    retry: false,
  });
  const registration = useMutation({
    mutationFn: (body: Record<string, string>) =>
      api<void>("/api/registrations", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => navigate("/login?registered=1"),
    onError: (error) => {
      if (error instanceof ApiError && error.problem.errors) {
        const allowed = new Set(["username", "fullName", "password", "passwordConfirmation"]);
        setErrors(
          Object.fromEntries(
            error.problem.errors
              .filter(({ field }) => allowed.has(field))
              .map(({ field, message }) => [field, message || "This value is invalid."]),
          ),
        );
      }
      focusSummary(summaryRef);
    },
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const next: Record<string, string> = {};
    if (values.password.length < passwordMinimumLength)
      next.password = `Use at least ${passwordMinimumLength} characters.`;
    if (values.password !== values.passwordConfirmation)
      next.passwordConfirmation = "Passwords must match.";
    setErrors(next);
    if (Object.keys(next).length) {
      focusSummary(summaryRef);
      return;
    }
    registration.mutate({
      token,
      username: values.username,
      fullName: values.fullName,
      password: values.password,
      passwordConfirmation: values.passwordConfirmation,
      timezone: browserTimeZone(),
    });
  }
  return (
    <PublicFrame
      eyebrow="Your invitation"
      title="Begin your own atlas."
      intro="Create the private account connected to this invitation."
    >
      {token && invitation.isPending && (
        <p role="status" className="loading-line">
          Checking invitation...
        </p>
      )}
      {(!token || invitation.isError) && (
        <>
          <div role="alert" className="error-summary">
            {SAFE_ERRORS.invitation}
          </div>
          <AppLink to="/login" className="quiet-link">
            Return to sign in
          </AppLink>
        </>
      )}
      {invitation.data && (
        <form className="stack" onSubmit={submit} noValidate>
          <ErrorSummary
            message={
              registration.isError
                ? SAFE_ERRORS.registration
                : Object.keys(errors).length
                  ? "Review the highlighted fields."
                  : undefined
            }
            summaryRef={summaryRef}
          />
          <TextField
            label="E-mail"
            name="email"
            type="email"
            defaultValue={invitation.data.email}
            readOnly
          />
          <TextField
            label="Username"
            name="username"
            autoComplete="username"
            error={errors.username}
          />
          <TextField
            label="Full name"
            name="fullName"
            autoComplete="name"
            error={errors.fullName}
          />
          <div className="field-pair">
            <TextField
              label="Password"
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={passwordMinimumLength}
              maxLength={512}
              error={errors.password}
            />
            <TextField
              label="Confirm password"
              name="passwordConfirmation"
              type="password"
              autoComplete="new-password"
              minLength={passwordMinimumLength}
              maxLength={512}
              error={errors.passwordConfirmation}
            />
          </div>
          <p className="field-hint">
            {passwordMinimumLength}-128 characters. Spaces and symbols are welcome.
          </p>
          <button className="primary" disabled={registration.isPending}>
            {registration.isPending ? "Creating account..." : "Create account"}
            <span aria-hidden="true">&rarr;</span>
          </button>
        </form>
      )}
    </PublicFrame>
  );
}

export function ResetPassword({
  path,
  passwordMinimumLength,
  onComplete,
}: {
  path: string;
  passwordMinimumLength: number;
  onComplete: (session: Session, previous: Session[]) => void;
}) {
  const token = tokenFromPath(path, "reset");
  return (
    <EmailPasswordReset
      key={token}
      token={token}
      minimum={passwordMinimumLength}
      onComplete={onComplete}
      onSignIn={() => navigate("/login")}
    />
  );
}
