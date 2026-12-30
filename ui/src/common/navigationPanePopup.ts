import { createContext, useCallback, useContext, useLayoutEffect, useRef } from "react";

export const NavigationPanePopupContext = createContext<{
  visible: boolean;
  registerPopup: (node: HTMLElement) => () => void;
  onPopupPointerDownOutside: (event: PointerEvent) => void;
} | null>(null);

// Popup lifetime follows the pane's logical visibility, not its closing animation.
// Dialogs keep their independent lifetime and do not subscribe to this context.
export function useNavigationPanePopup<T extends HTMLElement>(onHidden: () => void) {
  const pane = useContext(NavigationPanePopupContext);
  const visible = pane?.visible ?? true;
  const visibility = useRef(visible);
  visibility.current = visible;
  // Primitive close-focus callbacks can outlive the render that hid their portal.
  const isVisible = useCallback(() => visibility.current, []);
  const hidden = useRef(onHidden);
  hidden.current = onHidden;
  useLayoutEffect(() => {
    if (!visible) hidden.current();
  }, [visible]);
  const unregister = useRef<(() => void) | undefined>(undefined);
  const register = pane?.registerPopup;
  const popupRef = useCallback(
    (node: T | null) => {
      unregister.current?.();
      unregister.current = node ? register?.(node) : undefined;
    },
    [register],
  );
  return {
    visible,
    isVisible,
    popupRef,
    onPopupPointerDownOutside: pane?.onPopupPointerDownOutside,
  };
}
