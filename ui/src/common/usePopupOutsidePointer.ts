import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  type RefObject,
} from "react";
import { consumePointerActivation } from "./consumePointerActivation";

export const POPUP_POINTER_OUTSIDE = "popuppointeroutside";
export type PopupPointerOutsideEvent = CustomEvent<{ originalEvent: PointerEvent }>;

type Options = {
  open: boolean;
  content: RefObject<HTMLElement | null>;
  trigger: RefObject<HTMLElement | null>;
  labels?: readonly RefObject<HTMLElement | null>[];
  triggerBehavior?: "toggle" | "keep-open";
  isTriggerPointer?: (event: PointerEvent) => boolean;
  onOutsidePointer?: (event: PointerEvent) => void;
  onDismiss: () => void;
};
type Owner = {
  parent: Owner | null;
  branches: Set<HTMLElement>;
  current: Options;
  document?: Document;
  layersAtOpen?: Set<HTMLElement>;
  yielded?: boolean;
};
export const PopupPointerOwnerContext = createContext<Owner | null>(null);
const registries = new WeakMap<Window, Set<Owner>>();
const nativePointers = new WeakSet<PointerEvent>();
const layerSelector =
  '[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [aria-modal="true"], dialog[open]';

function nativeEditor(target: Node | null): boolean {
  if (!(target instanceof Element)) return false;
  const label = target.closest("label");
  const element =
    label instanceof HTMLLabelElement && label.control
      ? label.control
      : target.closest("input, textarea, select, [contenteditable]");
  if (!element || element.closest("[hidden], [inert]") || element.matches(":disabled"))
    return false;
  if (element instanceof HTMLInputElement) {
    // Read-only audience/chooser inputs are activation targets, not native editors.
    return (
      !element.readOnly &&
      ![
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
      ].includes(element.type)
    );
  }
  if (element instanceof HTMLTextAreaElement) return !element.readOnly;
  if (element instanceof HTMLSelectElement) return true;
  return (
    element.hasAttribute("contenteditable") &&
    element.getAttribute("contenteditable") !== "false" &&
    element.getAttribute("aria-readonly") !== "true"
  );
}

export function popupPointerAllowsNativeInteraction(
  event: PointerEvent,
  view?: HTMLElement | null,
) {
  return (
    nativePointers.has(event) ||
    nativeEditor(event.target instanceof Node ? event.target : null) ||
    !!(
      view &&
      activeLayers(view.ownerDocument).some(
        (layer) => modalLayer(layer) && !layer.contains(view) && !view.contains(layer),
      )
    )
  );
}

function activeLayer(element: HTMLElement) {
  if (!element.isConnected || element.closest('[hidden], [inert], [data-state="closed"]'))
    return false;
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (
      style.display === "none" ||
      style.visibility === "hidden" ||
      style.visibility === "collapse"
    )
      return false;
  }
  return true;
}

function activeLayers(document: Document) {
  return [...document.querySelectorAll<HTMLElement>(layerSelector)].filter(activeLayer);
}

function modalLayer(layer: HTMLElement) {
  // role="dialog" alone also describes non-modal popovers.
  return layer.matches(
    'dialog[open], [aria-modal="true"], [role="alertdialog"], [data-dialog-pixel-aligned]',
  );
}

function containingLayer(owner: Owner, layer: HTMLElement) {
  const { trigger, content } = owner.current;
  return !!(
    (trigger.current && layer.contains(trigger.current)) ||
    (content.current && layer.contains(content.current))
  );
}

function newerLayers(owner: Owner, document: Document) {
  return activeLayers(document).filter(
    (layer) => !owner.layersAtOpen?.has(layer) && !containingLayer(owner, layer),
  );
}

function retire(owner: Owner) {
  if (owner.yielded) return;
  owner.yielded = true;
  owner.current.onDismiss();
}

function isDescendant(owner: Owner, parent: Owner) {
  for (let current = owner.parent; current; current = current.parent)
    if (current === parent) {
      const { trigger, content } = owner.current;
      return !!(
        (trigger.current && containsOwnedTarget(parent, trigger.current)) ||
        (content.current && containsOwnedTarget(parent, content.current))
      );
    }
  return false;
}

function containsOwnedTarget(owner: Owner, target: Node) {
  const roots = [owner.current.content.current, ...owner.branches];
  const visited = new Set<HTMLElement>();
  for (let index = 0; index < roots.length; index++) {
    const root = roots[index];
    if (!root || visited.has(root)) continue;
    if (root.contains(target)) return true;
    visited.add(root);
    // Radix action submenus are sibling portals linked by their real trigger IDs.
    for (const control of root.querySelectorAll("[aria-controls]")) {
      for (const id of control.getAttribute("aria-controls")!.split(/\s+/)) {
        const linked = root.ownerDocument.getElementById(id);
        if (linked) roots.push(linked);
      }
    }
  }
  return false;
}

function triggerOwnsPointer(owner: Owner, event: PointerEvent) {
  const options = owner.current;
  if (options.isTriggerPointer) return options.isTriggerPointer(event);
  const document = options.trigger.current?.ownerDocument;
  for (const ref of [options.trigger, ...(options.labels ?? [])]) {
    const element = ref.current;
    if (!element || element.closest("[hidden], [inert]") || element.matches(":disabled")) continue;
    if (event.target instanceof Node && element.contains(event.target)) return true;
    if (
      document?.body.style.pointerEvents !== "none" ||
      (event.target !== document.body && event.target !== document.documentElement)
    )
      continue;
    const box = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    if (
      box.width > 0 &&
      box.height > 0 &&
      style.display !== "none" &&
      style.visibility !== "hidden" &&
      event.clientX >= box.left &&
      event.clientX < box.right &&
      event.clientY >= box.top &&
      event.clientY < box.bottom
    )
      return true;
  }
  return false;
}

export function popupHasForeignFocus(owner: Owner) {
  if (owner.yielded) return true;
  const trigger = owner.current.trigger.current;
  const document =
    trigger?.ownerDocument ?? owner.current.content.current?.ownerDocument ?? owner.document;
  const focused = document?.activeElement;
  // A parent focus scope can briefly focus its container while a child unmounts.
  return (
    !!focused &&
    focused !== document?.body &&
    focused !== document?.documentElement &&
    !trigger?.contains(focused) &&
    !(trigger && focused.contains(trigger)) &&
    !containsOwnedTarget(owner, focused)
  );
}

function register(owner: Owner, document: Document) {
  owner.document = document;
  owner.yielded = false;
  owner.layersAtOpen = new Set(activeLayers(document));
  const view = document.defaultView!;
  let owners = registries.get(view);
  if (!owners) {
    owners = new Set();
    registries.set(view, owners);
  }
  const entries = owners;
  let live = true;
  const handle = (event: PointerEvent) => {
    if (
      !live ||
      !["touch", "pen", "mouse"].includes(event.pointerType) ||
      !Number.isFinite(event.clientX) ||
      !Number.isFinite(event.clientY) ||
      event.button !== 0 ||
      event.ctrlKey ||
      event.isPrimary === false ||
      !(event.target instanceof Node)
    )
      return;
    let top: Owner | undefined;
    for (const candidate of entries)
      if (!candidate.yielded)
        if (!top || isDescendant(candidate, top) || !isDescendant(top, candidate)) top = candidate;
    if (top !== owner) return;
    const allLayers = activeLayers(document);
    const layers = allLayers.filter(
      (layer) => !owner.layersAtOpen?.has(layer) && !containingLayer(owner, layer),
    );
    const foreignLayer = layers.some(
      (layer) =>
        !containsOwnedTarget(owner, layer) &&
        (layer.contains(event.target as Node) || modalLayer(layer)),
    );
    if (
      !foreignLayer &&
      allLayers.some(
        (layer) =>
          modalLayer(layer) && !containingLayer(owner, layer) && containsOwnedTarget(owner, layer),
      )
    )
      return;
    if (!foreignLayer && containsOwnedTarget(owner, event.target)) return;
    // Real native label hits retain their completed-click toggle and label policy.
    if (
      !foreignLayer &&
      owner.current.labels?.some((ref) => ref.current?.contains(event.target as Node))
    )
      return;
    const trigger = triggerOwnsPointer(owner, event);
    if (!foreignLayer && trigger && owner.current.triggerBehavior === "keep-open") return;
    const allowNative = foreignLayer || (!trigger && nativeEditor(event.target));
    if (allowNative) {
      nativePointers.add(event);
      owner.yielded = true;
    }
    if (!trigger || foreignLayer) {
      // Enclosing panes classify the original press before propagation is consumed.
      document.dispatchEvent(
        new CustomEvent(POPUP_POINTER_OUTSIDE, { detail: { originalEvent: event } }),
      );
    }
    owner.current.onOutsidePointer?.(event);
    if (allowNative) {
      owner.current.onDismiss();
      return;
    }
    // Pointer ownership is decided before any target/card hold or deferred Radix click.
    // Its token outlives popup teardown; fresh pointerdown/keyboard input releases it.
    consumePointerActivation(event);
    owner.current.onDismiss();
  };
  const previousOwners = [...entries];
  entries.add(owner);
  queueMicrotask(() => {
    if (!live || !entries.has(owner) || owner.yielded || !owner.current.open) return;
    // Portal branch refs attach after descendant layout effects. Resolve ancestry
    // only once that commit is complete, rather than trusting provider nesting alone.
    for (const previous of previousOwners)
      if (entries.has(previous) && !isDescendant(owner, previous) && !isDescendant(previous, owner))
        retire(previous);
  });
  const layersChanged = new MutationObserver(() => {
    if (!live) return;
    for (const layer of owner.layersAtOpen ?? [])
      if (!activeLayer(layer)) owner.layersAtOpen?.delete(layer);
    // Pending async menus have no content/focus scope to retire themselves.
    if (
      owner.current.open &&
      !owner.yielded &&
      !owner.current.content.current &&
      newerLayers(owner, document).some((layer) => !containsOwnedTarget(owner, layer))
    )
      retire(owner);
  });
  layersChanged.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["role", "aria-modal", "hidden", "inert", "data-state", "style"],
  });
  view.addEventListener("pointerdown", handle, { capture: true, passive: false });
  return () => {
    live = false;
    layersChanged.disconnect();
    owner.layersAtOpen?.clear();
    entries.delete(owner);
    view.removeEventListener("pointerdown", handle, true);
  };
}

export function usePopupOutsidePointer(options: Options) {
  const parent = useContext(PopupPointerOwnerContext);
  const owner = useRef<Owner>({ parent, branches: new Set(), current: options });
  owner.current.parent = parent;
  owner.current.current = options;
  useLayoutEffect(() => {
    if (!options.open) return;
    const document =
      options.trigger.current?.ownerDocument ?? options.content.current?.ownerDocument;
    if (document) return register(owner.current, document);
  }, [options.open, options.trigger, options.content]);
  return owner.current;
}

// Custom portals without an aria-controls link register under the owning popup's provider.
export function usePopupPointerBranch<T extends HTMLElement>() {
  const owner = useContext(PopupPointerOwnerContext);
  const previous = useRef<T | null>(null);
  return useCallback(
    (node: T | null) => {
      if (previous.current) owner?.branches.delete(previous.current);
      previous.current = node;
      if (node) owner?.branches.add(node);
    },
    [owner],
  );
}
