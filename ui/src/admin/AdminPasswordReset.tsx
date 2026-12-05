import type { Session } from "../common/api";
import { PasswordResetForm } from "../common/auth/RecoveryViews";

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
