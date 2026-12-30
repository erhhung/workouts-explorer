import { useSyncExternalStore } from "react";
import type { PublicConfig } from "./api";

export const BROWSER_TABLE_PAGE_SIZE_KEY = "workouts:table-page-size";
const CHANGE_EVENT = "workouts:table-page-size-change";
const PAGE_SIZE_CHOICES = [10, 25, 50, 75, 100];
type TableConfig = Pick<PublicConfig, "pageSizeMaximum" | "defaultTableRowsPerPage">;

let lastValue: string | null = null;
let volatileValue: string | null | undefined;

export function accountPreferencesOnly<T extends object>(value: T): Omit<T, "pageSize"> {
  const { pageSize: _pageSize, ...account } = value as T & { pageSize?: unknown };
  return account;
}

export function tablePageSizeChoices(maximum: number) {
  return PAGE_SIZE_CHOICES.filter((choice) => choice <= maximum);
}

function storedPageSize(value: string | null, maximum: number) {
  return tablePageSizeChoices(maximum).find((choice) => String(choice) === value);
}

export function defaultTablePageSize(config: TableConfig) {
  const choices = tablePageSizeChoices(config.pageSizeMaximum);
  return (
    choices.find((choice) => choice === config.defaultTableRowsPerPage) ??
    choices.find((choice) => choice === 25) ??
    choices[0] ??
    25
  );
}

function snapshot() {
  if (volatileValue !== undefined) return volatileValue;
  try {
    lastValue = window.localStorage.getItem(BROWSER_TABLE_PAGE_SIZE_KEY);
  } catch {
    // Blocked storage still permits an in-memory choice across account changes.
  }
  return lastValue;
}

function subscribe(onChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== BROWSER_TABLE_PAGE_SIZE_KEY) return;
    try {
      if (event.storageArea && event.storageArea !== window.localStorage) return;
    } catch {
      if (event.storageArea) return;
    }
    volatileValue = undefined;
    lastValue = event.key === null ? null : event.newValue;
    onChange();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

export function saveBrowserTablePageSize(pageSize: number | null, maximum: number) {
  if (pageSize !== null && !tablePageSizeChoices(maximum).includes(pageSize)) return false;
  lastValue = pageSize === null ? null : String(pageSize);
  try {
    if (lastValue === null) window.localStorage.removeItem(BROWSER_TABLE_PAGE_SIZE_KEY);
    else window.localStorage.setItem(BROWSER_TABLE_PAGE_SIZE_KEY, lastValue);
    volatileValue = undefined;
  } catch {
    // A failed write must not bounce the control back to a stale, readable stored value.
    volatileValue = lastValue;
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
  return true;
}

export function useBrowserTablePageSize(config: TableConfig) {
  const value = useSyncExternalStore(subscribe, snapshot, () => null);
  const preferred = storedPageSize(value, config.pageSizeMaximum);
  const defaultPageSize = defaultTablePageSize(config);
  return {
    pageSize: preferred ?? defaultPageSize,
    selection: String(preferred ?? defaultPageSize),
    defaultPageSize,
  };
}
