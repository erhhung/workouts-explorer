import { type RefObject, useLayoutEffect, useRef, useState } from "react";

export function TableRetryAction({
  onRetry,
  retryKey,
  focusRef,
  disabled = false,
}: {
  onRetry: () => unknown;
  /** A new failure can be retried even if its message has not changed. */
  retryKey?: unknown;
  focusRef?: RefObject<HTMLElement | null>;
  disabled?: boolean;
}) {
  const used = useRef(false);
  const [submitted, setSubmitted] = useState(false);
  useLayoutEffect(() => {
    used.current = false;
    setSubmitted(false);
  }, [retryKey]);
  return (
    <button
      type="button"
      className="primary table-retry-action"
      disabled={disabled || submitted}
      onClick={(event) => {
        if (used.current || disabled || !event.currentTarget.isConnected) return;
        used.current = true;
        const button = event.currentTarget,
          document = button.ownerDocument,
          focused = document.activeElement === button;
        if (onRetry() === false) {
          used.current = false;
          return;
        }
        setSubmitted(true);
        // Move only the disappearing action's focus, never an editor focused during recovery.
        if (
          focused &&
          (document.activeElement === button ||
            (!button.isConnected && document.activeElement === document.body)) &&
          focusRef?.current?.isConnected
        )
          focusRef.current.focus({ preventScroll: true });
      }}
    >
      Retry
    </button>
  );
}
