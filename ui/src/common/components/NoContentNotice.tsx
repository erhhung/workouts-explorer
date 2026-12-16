import type { ReactNode } from "react";

export function NoContentNotice({
  children,
  tone = "info",
}: {
  children: ReactNode;
  tone?: "info" | "error";
}) {
  return (
    <div
      className={`sync-feedback no-content-notice content-state-message page-centered${tone === "error" ? " no-content-notice--error" : ""}`}
      role={tone === "error" ? "alert" : "note"}
    >
      {children}
    </div>
  );
}
