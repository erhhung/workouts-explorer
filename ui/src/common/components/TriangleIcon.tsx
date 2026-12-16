export function TriangleIcon({ direction }: { direction: "up" | "down" }) {
  return (
    <svg
      className="triangle-icon"
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 16 20"
      fill="currentColor"
    >
      <path
        d="M.5 16 8 4 15.5 16Z"
        transform={direction === "down" ? "translate(0 20) scale(1 -1)" : undefined}
      />
    </svg>
  );
}
