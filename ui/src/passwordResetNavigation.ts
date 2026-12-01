import type { Session } from "./api";
import { adminResetReturnTo } from "./AdminPasswordReset";

export function ownerResetReturnTo(path: string) {
  try {
    const target = new URL(path, window.location.origin);
    if (
      target.origin !== window.location.origin ||
      !/^\/(?:map|stats|data-sync(?:\/jobs\/[0-9a-f]{32})?)?$/i.test(target.pathname)
    )
      return "/";
    return target.pathname + target.search + target.hash;
  } catch {
    return "/";
  }
}

export function rememberResetPage(session: Session, path: string) {
  const target =
    session.identity.role === "administrator"
      ? adminResetReturnTo(`?returnTo=${encodeURIComponent(path)}`)
      : ownerResetReturnTo(path);
  try {
    const key = `password-reset-page:${session.identity.role}`;
    const value = JSON.stringify({ id: session.id, principal: session.identity.id, path: target });
    sessionStorage.setItem(key, value);
    localStorage.setItem(key, value);
  } catch {
    /* Navigation still works when browser storage is unavailable. */
  }
}

export function recoveredResetPage(session: Session, previous: Session[]) {
  const fallback = session.identity.role === "administrator" ? "/admin/settings/application" : "/";
  const valid = previous.find(
    (old) =>
      old.identity.id === session.identity.id &&
      old.identity.role === session.identity.role &&
      Date.parse(old.expiresAt) > Date.now(),
  );
  if (!valid) return fallback;
  try {
    const key = `password-reset-page:${session.identity.role}`;
    // An e-mail link can open a new tab; the shared fallback still requires a live matching session.
    const saved = JSON.parse(sessionStorage.getItem(key) ?? localStorage.getItem(key) ?? "null");
    if (saved?.id !== valid.id || saved?.principal !== session.identity.id) return fallback;
    return session.identity.role === "administrator"
      ? adminResetReturnTo(`?returnTo=${encodeURIComponent(saved.path)}`)
      : ownerResetReturnTo(saved.path);
  } catch {
    return fallback;
  }
}
