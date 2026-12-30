export function hasPanePointerCoordinates(event: PointerEvent) {
  return (
    ["mouse", "touch", "pen"].includes(event.pointerType) &&
    Number.isFinite(event.clientX) &&
    Number.isFinite(event.clientY)
  );
}

export function isRetargetedPointerInsidePane(pane: HTMLElement, event: PointerEvent) {
  const document = pane.ownerDocument;
  if (
    (event.target !== document.body && event.target !== document.documentElement) ||
    document.body.style.pointerEvents !== "none" ||
    !hasPanePointerCoordinates(event)
  )
    return false;
  // Use the visible border box, including scrollbar/border pixels, rather than the
  // full-width measurement content or the narrower reserved rail column.
  const box = pane.getBoundingClientRect();
  return (
    box.width > 0 &&
    box.height > 0 &&
    event.clientX >= box.left &&
    event.clientX < box.right &&
    event.clientY >= box.top &&
    event.clientY < box.bottom
  );
}
