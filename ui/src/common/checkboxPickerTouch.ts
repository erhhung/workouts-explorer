type OptionPress = {
  input: HTMLInputElement;
  label: HTMLElement;
  pointerId: number;
  x: number;
  y: number;
};

export function installCheckboxPickerTouch(list: HTMLElement) {
  const view = list.ownerDocument.defaultView;
  if (!view) return () => {};
  let touch = false;
  let press: OptionPress | undefined;
  const inside = (label: HTMLElement, event: PointerEvent) => {
    const box = label.getBoundingClientRect();
    return (
      event.clientX >= box.left &&
      event.clientX <= box.right &&
      event.clientY >= box.top &&
      event.clientY <= box.bottom
    );
  };
  const down = (event: PointerEvent) => {
    touch = event.pointerType === "touch" || event.pointerType === "pen";
    press = undefined;
    if (!touch || event.isPrimary === false || !(event.target instanceof Element)) return;
    const label = event.target.closest<HTMLElement>(".checkbox-picker-option");
    const input = label?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    if (!label || !input || !list.contains(input) || input.disabled || !inside(label, event))
      return;
    press = { input, label, pointerId: event.pointerId, x: event.clientX, y: event.clientY };
  };
  const move = (event: PointerEvent) => {
    if (
      press &&
      event.pointerId === press.pointerId &&
      Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10
    )
      press = undefined;
  };
  const up = (event: PointerEvent) => {
    const current = press;
    press = undefined;
    if (
      !current ||
      event.pointerId !== current.pointerId ||
      !current.input.isConnected ||
      Math.hypot(event.clientX - current.x, event.clientY - current.y) > 10 ||
      !inside(current.label, event)
    )
      return;
    current.input.focus({ preventScroll: true });
    // Use native checkbox/change semantics on the physical press owner, not Safari's adjusted click.
    current.input.click();
  };
  const cancel = () => {
    press = undefined;
  };
  const context = () => {
    if (touch) cancel();
  };
  const click = (event: MouseEvent) => {
    if (!touch || event.detail === 0) return;
    // Rapid iOS taps can click the previous option with its old coordinates and detail 2.
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  view.addEventListener("pointerdown", down, true);
  view.addEventListener("pointermove", move, true);
  view.addEventListener("pointerup", up, true);
  view.addEventListener("pointercancel", cancel, true);
  view.addEventListener("blur", cancel);
  list.addEventListener("contextmenu", context);
  list.addEventListener("click", click, true);
  return () => {
    press = undefined;
    view.removeEventListener("pointerdown", down, true);
    view.removeEventListener("pointermove", move, true);
    view.removeEventListener("pointerup", up, true);
    view.removeEventListener("pointercancel", cancel, true);
    view.removeEventListener("blur", cancel);
    list.removeEventListener("contextmenu", context);
    list.removeEventListener("click", click, true);
  };
}
