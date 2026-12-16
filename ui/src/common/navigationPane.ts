import { useSyncExternalStore } from "react";

const key = "workouts:navigation-pane:collapsed";
const change = "navigationpanechange";
let fallback = false;

function snapshot() {
  try {
    return localStorage.getItem(key) === "true";
  } catch {
    return fallback;
  }
}

function subscribe(notify: () => void) {
  const storage = (event: StorageEvent) => {
    if (event.key === key || event.key === null) notify();
  };
  window.addEventListener(change, notify);
  window.addEventListener("storage", storage);
  return () => {
    window.removeEventListener(change, notify);
    window.removeEventListener("storage", storage);
  };
}

export function useNavigationPaneCollapsed() {
  const collapsed = useSyncExternalStore(subscribe, snapshot);
  return [
    collapsed,
    (value: boolean) => {
      fallback = value;
      try {
        localStorage.setItem(key, String(value));
      } catch {
        // The current page still shares the preference when browser storage is unavailable.
      }
      window.dispatchEvent(new Event(change));
    },
  ] as const;
}
