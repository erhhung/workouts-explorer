import { pageTableMaximumHeight } from "./pageTableLayout";

function editing() {
  const element = document.activeElement;
  if (element instanceof HTMLTextAreaElement) return !element.readOnly && !element.disabled;
  if (element instanceof HTMLInputElement) {
    if (element.readOnly || element.disabled) return false;
    return ![
      "button",
      "checkbox",
      "color",
      "file",
      "hidden",
      "image",
      "radio",
      "range",
      "reset",
      "submit",
    ].includes(element.type);
  }
  return (
    element instanceof HTMLElement &&
    (element.isContentEditable ||
      element.matches('[contenteditable]:not([contenteditable="false"])'))
  );
}

export function createPageTableViewport(frame: HTMLElement, requestLayout: () => void) {
  let disposed = false;
  const useVisualViewport = () => editing() || (window.visualViewport?.scale ?? 1) !== 1;
  const focus = () => {
    if (!disposed) requestLayout();
  };
  const pan = () => {
    if (!disposed && useVisualViewport()) requestLayout();
  };
  document.addEventListener("focusin", focus);
  document.addEventListener("focusout", focus);
  const visual = window.visualViewport;
  visual?.addEventListener("scroll", pan, { passive: true });
  return {
    maximum: () => {
      if (disposed || useVisualViewport()) return undefined;
      // Elastic visual-viewport changes do not change the layout's available space.
      return pageTableMaximumHeight(frame, "layout");
    },
    dispose: () => {
      disposed = true;
      document.removeEventListener("focusin", focus);
      document.removeEventListener("focusout", focus);
      visual?.removeEventListener("scroll", pan);
    },
  };
}
