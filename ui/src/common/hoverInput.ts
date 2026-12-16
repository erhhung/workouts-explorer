export const HOVER_INPUT_CHANGE = "hoverinputchange";
const entries = new WeakMap<Document, object>();

type HoverEvent = {
  type?: string;
  pointerType?: string;
  sourceCapabilities?: { firesTouchEvents?: boolean } | null;
  nativeEvent?: { type?: string; sourceCapabilities?: { firesTouchEvents?: boolean } | null };
};

export function allowsHover(event?: HoverEvent, document: Document = window.document) {
  const native = event?.nativeEvent ?? event;
  return (
    event?.pointerType !== "touch" &&
    event?.pointerType !== "pen" &&
    !native?.sourceCapabilities?.firesTouchEvents &&
    document.documentElement.dataset.hoverInput !== "none"
  );
}

export function beginsHover(
  event: object & { nativeEvent?: object },
  document: Document = window.document,
) {
  return entries.get(document) === (event.nativeEvent ?? event);
}

export function installHoverInput(document: Document = window.document) {
  const root = document.documentElement,
    previous = root.dataset.hoverInput;
  const view = document.defaultView;
  let mode = view?.matchMedia?.("(any-hover: hover) and (any-pointer: fine)").matches
    ? "mouse"
    : "none";
  root.dataset.hoverInput = mode;
  const set = (next: string) => {
    if (mode === next) return;
    mode = next;
    entries.delete(document);
    root.dataset.hoverInput = next;
    document.dispatchEvent(new Event(HOVER_INPUT_CHANGE));
  };
  const pointer = (event: PointerEvent) => {
    if (event.pointerType === "touch" || event.pointerType === "pen") set("none");
    else if (
      event.pointerType === "mouse" &&
      !(event as PointerEvent & HoverEvent).sourceCapabilities?.firesTouchEvents &&
      mode !== "mouse"
    ) {
      set("mouse");
      entries.set(document, event);
      queueMicrotask(() => {
        if (entries.get(document) === event) entries.delete(document);
      });
    }
  };
  const touch = () => set("none");
  const enter = (event: PointerEvent) => {
    if (event.pointerType === "touch" || event.pointerType === "pen") touch();
  };
  const visibility = () => {
    if (document.hidden) touch();
  };
  document.addEventListener("pointerdown", pointer, { capture: true, passive: true });
  document.addEventListener("pointerover", enter, { capture: true, passive: true });
  document.addEventListener("pointermove", pointer, { capture: true, passive: true });
  document.addEventListener("touchstart", touch, { capture: true, passive: true });
  document.addEventListener("visibilitychange", visibility);
  view?.addEventListener("blur", touch);
  return () => {
    entries.delete(document);
    document.removeEventListener("pointerdown", pointer, true);
    document.removeEventListener("pointerover", enter, true);
    document.removeEventListener("pointermove", pointer, true);
    document.removeEventListener("touchstart", touch, true);
    document.removeEventListener("visibilitychange", visibility);
    view?.removeEventListener("blur", touch);
    if (previous === undefined) delete root.dataset.hoverInput;
    else root.dataset.hoverInput = previous;
  };
}
