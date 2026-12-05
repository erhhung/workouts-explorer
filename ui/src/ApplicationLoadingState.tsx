import type { ReactNode } from "react";

export function ApplicationLoadingState({ children }: { children?: ReactNode }) {
  return (
    <main className="center-state" aria-busy="true">
      {children}
      <p className="content-state-message" role="status">
        Loading application components...
      </p>
    </main>
  );
}
