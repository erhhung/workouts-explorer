import type { QueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import type { Session } from "./api";
import { rememberResetPage } from "./auth/passwordResetNavigation";
export function usePathname() {
  const [pathname, setPathname] = useState(window.location.pathname + window.location.search);
  useEffect(() => {
    const update = () => setPathname(window.location.pathname + window.location.search);
    window.addEventListener("popstate", update);
    return () => window.removeEventListener("popstate", update);
  }, []);
  return pathname;
}

export function navigate(to: string, replace = false) {
  history[replace ? "replaceState" : "pushState"]({}, "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export async function acceptResetSession(client: QueryClient, session: Session, target: string) {
  await client.cancelQueries({ predicate: (query) => query.queryKey[0] !== "public-config" });
  client.removeQueries({
    predicate: (query) => !["public-config", "session"].includes(String(query.queryKey[0])),
  });
  client.setQueryData(["session"], session.identity.role === "user" ? session : null);
  rememberResetPage(session, target);
  navigate(target, true);
}

export function AppLink({
  to,
  children,
  className,
  current,
  onNavigate,
}: {
  to: string;
  children: ReactNode;
  className?: string;
  current?: boolean;
  onNavigate?: () => void;
}) {
  return (
    <a
      className={className}
      href={to}
      aria-current={current ? "page" : undefined}
      onClick={(event) => {
        event.preventDefault();
        onNavigate?.();
        navigate(to);
      }}
    >
      {children}
    </a>
  );
}

export function isPublicPath(path: string) {
  const pathname = path.split("?")[0];
  return (
    pathname === "/login" ||
    pathname === "/forgot-password" ||
    pathname === "/reset-password" ||
    pathname === "/register" ||
    pathname.startsWith("/password-resets/") ||
    pathname.startsWith("/invitations/")
  );
}

export function protectedReturnPath(path: string) {
  const pathname = path.split("?")[0];
  if (pathname === "/login") {
    const candidate = new URLSearchParams(path.split("?")[1] ?? "").get("returnTo") ?? "";
    return candidate.startsWith("/") &&
      !candidate.startsWith("//") &&
      !candidate.includes("\\") &&
      !isPublicPath(candidate)
      ? candidate
      : "/";
  }
  return path.startsWith("/") &&
    !path.startsWith("//") &&
    !path.includes("\\") &&
    !isPublicPath(path)
    ? path
    : "/";
}

export function isAdminPath(path: string) {
  const pathname = path.split("?")[0];
  return pathname === "/admin" || pathname.startsWith("/admin/");
}
