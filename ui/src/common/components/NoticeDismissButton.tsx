import { CircledIcon } from "./CircledIcon";

export function NoticeDismissButton({
  label = "Dismiss",
  pending = false,
  circled = false,
  onDismiss,
}: {
  label?: string;
  pending?: boolean;
  circled?: boolean;
  onDismiss: () => void;
}) {
  return (
    <button
      type="button"
      className="notice-dismiss"
      aria-label={pending ? "Dismissing..." : label}
      aria-busy={pending || undefined}
      disabled={pending}
      onClick={onDismiss}
    >
      {circled ? (
        <CircledIcon kind="dismiss" className="notice-dismiss-icon" aria-hidden="true" />
      ) : (
        <span className="notice-dismiss-glyph" aria-hidden="true">
          &times;
        </span>
      )}
    </button>
  );
}
