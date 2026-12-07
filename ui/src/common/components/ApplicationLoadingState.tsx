import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTabActive } from "./RetainedTab";

export function ApplicationLoadingMessage({
  children,
  label = "Loading application components...",
}: {
  children?: ReactNode;
  label?: string;
}) {
  const active = useTabActive();
  if (!active) return null;
  return createPortal(
    <div className="application-loading-message">
      <div className="application-loading-anchor">
        {children && <div className="application-loading-brand">{children}</div>}
        <p className="content-state-message" role="status">
          {label}
        </p>
      </div>
    </div>,
    document.body,
  );
}

export function ApplicationLoadingState({ children }: { children?: ReactNode }) {
  return (
    <main className="center-state" aria-busy="true">
      <ApplicationLoadingMessage>{children}</ApplicationLoadingMessage>
    </main>
  );
}
