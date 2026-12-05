export function Mark({ compact = false }: { compact?: boolean }) {
  return (
    <div className={compact ? "mark mark--compact" : "mark"} aria-hidden="true">
      <span />
      <span />
      <span />
    </div>
  );
}
