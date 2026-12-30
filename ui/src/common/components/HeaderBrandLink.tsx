import type { ReactNode } from "react";

export function HeaderBrandLink({
  home,
  onNavigate,
  children,
}: {
  home: string;
  onNavigate: () => void;
  children: ReactNode;
}) {
  return (
    <a
      className="wordmark"
      aria-label="Workouts Explorer"
      href={home}
      onClick={(event) => {
        if (event.shiftKey && event.button === 0) {
          event.preventDefault();
          window.open("/swagger", "_blank", "noopener,noreferrer");
          return;
        }
        if (event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey) return;
        event.preventDefault();
        onNavigate();
      }}
    >
      {children}
    </a>
  );
}
