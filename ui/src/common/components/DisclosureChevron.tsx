export function DisclosureChevron({
  open,
  size = "default",
}: {
  open: boolean;
  size?: "default" | "compact";
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={`disclosure-chevron${size === "compact" ? " disclosure-chevron--compact" : ""}${open ? " is-open" : ""}`}
    >
      <path d="m5 9 7 7 7-7" fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}
