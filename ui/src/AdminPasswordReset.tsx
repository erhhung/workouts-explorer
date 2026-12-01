import type { Session } from "./api";
import { PasswordResetForm } from "./RecoveryViews";

export function adminResetReturnTo(path: string) {
  const fallback = "/admin/settings/application";
  const candidate = new URLSearchParams(path.split("?")[1] ?? "").get("returnTo");
  if (!candidate) return fallback;
  try {
    const target = new URL(candidate, window.location.origin);
    if (
      target.origin !== window.location.origin ||
      !(target.pathname === "/admin" || target.pathname.startsWith("/admin/")) ||
      target.pathname === "/admin/reset-password" ||
      target.pathname === "/admin/settings/access"
    )
      return fallback;
    return target.pathname + target.search + target.hash;
  } catch {
    return fallback;
  }
}

export function AdminPasswordReset({
  session,
  minimum,
  onComplete,
  onBack,
  isCurrent,
}: {
  session: Session;
  minimum: number;
  onComplete: (session: Session) => void;
  onBack: () => void;
  isCurrent: () => boolean;
}) {
  return (
    <PasswordResetForm
      session={session}
      username={session.identity.username}
      minimum={minimum}
      className="admin-password-reset"
      endpoint="/api/admin/me/password"
      onComplete={onComplete}
      onBack={onBack}
      isCurrent={isCurrent}
      backLabel="Back to console"
    />
  );
}
