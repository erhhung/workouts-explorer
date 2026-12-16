import { useId, type ReactNode } from "react";

export function SegmentedField({
  label,
  className = "",
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div className={`stats-grouping ${className}`} role="group" aria-labelledby={id}>
      <span id={id} className="stats-group-label">
        {label}
      </span>
      <div className="map-mode-controls stats-group-buttons">{children}</div>
    </div>
  );
}
