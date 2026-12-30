import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, expectTypeOf, test, vi } from "vitest";
import type {
  AccountPreferences,
  AdminPreferences,
  ResolvedPreferences,
  ResolvedAdminPreferences,
} from "./api";
import {
  BROWSER_TABLE_PAGE_SIZE_KEY,
  accountPreferencesOnly,
  saveBrowserTablePageSize,
  tablePageSizeChoices,
  useBrowserTablePageSize,
} from "./browserTablePreferences";

const config = { pageSizeMaximum: 100, defaultTableRowsPerPage: 75 };

afterEach(() => {
  vi.restoreAllMocks();
  act(() => {
    saveBrowserTablePageSize(null, 100);
  });
});

function storageChange(value: string | null, key: string | null = BROWSER_TABLE_PAGE_SIZE_KEY) {
  if (key === null) localStorage.clear();
  else if (value === null) localStorage.removeItem(key);
  else localStorage.setItem(key, value);
  window.dispatchEvent(
    new StorageEvent("storage", { key, newValue: value, storageArea: localStorage }),
  );
}

test.each([null, "", " ", "0", "15", "25.5", "025", "1e2", "NaN", '"50"', "{}", "-10", "101"])(
  "missing/invalid browser value %j uses the configured new-account default",
  (value) => {
    if (value !== null) localStorage.setItem(BROWSER_TABLE_PAGE_SIZE_KEY, value);
    const { result } = renderHook(() => useBrowserTablePageSize(config));
    expect(result.current).toEqual({ pageSize: 75, selection: "75", defaultPageSize: 75 });
    expect(localStorage.getItem(BROWSER_TABLE_PAGE_SIZE_KEY)).toBe(value);
  },
);

test.each([10, 25, 50, 75, 100])(
  "an implicit Helm default of %i is numeric and never persisted on mount",
  (defaultTableRowsPerPage) => {
    const set = vi.spyOn(Storage.prototype, "setItem");
    const { result } = renderHook(() =>
      useBrowserTablePageSize({ ...config, defaultTableRowsPerPage }),
    );
    expect(result.current.pageSize).toBe(defaultTableRowsPerPage);
    expect(result.current.selection).toBe(String(defaultTableRowsPerPage));
    expect(localStorage.getItem(BROWSER_TABLE_PAGE_SIZE_KEY)).toBeNull();
    expect(set).not.toHaveBeenCalled();
  },
);

test("account DTOs exclude pageSize while display preferences require it", () => {
  expectTypeOf<AccountPreferences>().not.toHaveProperty("pageSize");
  expectTypeOf<AdminPreferences>().not.toHaveProperty("pageSize");
  expectTypeOf<ResolvedPreferences>().toHaveProperty("pageSize").toEqualTypeOf<number>();
  expectTypeOf<ResolvedAdminPreferences>().toHaveProperty("pageSize").toEqualTypeOf<number>();
  const stored = { theme: "light", maxConcurrentUploads: 4, initialized: true, pageSize: 100 };
  expect(accountPreferencesOnly(stored)).toEqual({
    theme: "light",
    maxConcurrentUploads: 4,
    initialized: true,
  });
  expect(stored.pageSize).toBe(100);
});

test.each([10, 25, 50, 75, 100])(
  "accepts and persists only the existing allowed size %i",
  (size) => {
    const first = renderHook(() => useBrowserTablePageSize(config));
    const second = renderHook(() => useBrowserTablePageSize(config));
    act(() => {
      expect(saveBrowserTablePageSize(size, 100)).toBe(true);
    });
    expect(first.result.current.pageSize).toBe(size);
    expect(second.result.current.pageSize).toBe(size);
    expect(localStorage.getItem(BROWSER_TABLE_PAGE_SIZE_KEY)).toBe(String(size));
    first.unmount();
    const reloaded = renderHook(() => useBrowserTablePageSize(config));
    expect(reloaded.result.current.pageSize).toBe(size);
  },
);

test("respects the API ceiling without discarding a previously stored choice", () => {
  localStorage.setItem(BROWSER_TABLE_PAGE_SIZE_KEY, "100");
  const { result, rerender } = renderHook((settings) => useBrowserTablePageSize(settings), {
    initialProps: { pageSizeMaximum: 50, defaultTableRowsPerPage: 10 },
  });
  expect(tablePageSizeChoices(50)).toEqual([10, 25, 50]);
  expect(result.current.pageSize).toBe(10);
  act(() => {
    expect(saveBrowserTablePageSize(75, 50)).toBe(false);
    expect(saveBrowserTablePageSize(15, 50)).toBe(false);
    expect(saveBrowserTablePageSize(NaN, 50)).toBe(false);
  });
  expect(localStorage.getItem(BROWSER_TABLE_PAGE_SIZE_KEY)).toBe("100");
  rerender(config);
  expect(result.current.pageSize).toBe(100);
});

test("older or malformed public defaults use 25, never an account preference", () => {
  const { result, rerender } = renderHook((settings) => useBrowserTablePageSize(settings), {
    initialProps: {
      pageSizeMaximum: 100,
      defaultTableRowsPerPage: undefined as number | undefined,
    },
  });
  expect(result.current.pageSize).toBe(25);
  rerender({ pageSizeMaximum: 50, defaultTableRowsPerPage: 75 });
  expect(result.current.pageSize).toBe(25);
  rerender({ pageSizeMaximum: 100, defaultTableRowsPerPage: 15 });
  expect(result.current.pageSize).toBe(25);
});

test("reset removes the override and follows subsequent configured defaults", () => {
  localStorage.setItem(BROWSER_TABLE_PAGE_SIZE_KEY, "10");
  const { result, rerender } = renderHook((settings) => useBrowserTablePageSize(settings), {
    initialProps: config,
  });
  act(() => {
    saveBrowserTablePageSize(null, 100);
  });
  expect(localStorage.getItem(BROWSER_TABLE_PAGE_SIZE_KEY)).toBeNull();
  expect(result.current.pageSize).toBe(75);
  rerender({ ...config, defaultTableRowsPerPage: 50 });
  expect(result.current.pageSize).toBe(50);
});

test("cross-tab changes, invalidation, removal and clear propagate to every subscriber", () => {
  const first = renderHook(() => useBrowserTablePageSize(config));
  const second = renderHook(() => useBrowserTablePageSize(config));
  for (const [value, expected] of [
    ["50", 50],
    ["invalid", 75],
    [null, 75],
    ["10", 10],
  ] as const) {
    act(() => storageChange(value));
    expect(first.result.current.pageSize).toBe(expected);
    expect(second.result.current.pageSize).toBe(expected);
  }
  act(() => storageChange(null, null));
  expect(first.result.current.pageSize).toBe(75);
  expect(second.result.current.pageSize).toBe(75);
});

test("unrelated and sessionStorage events cannot change the browser choice", () => {
  localStorage.setItem(BROWSER_TABLE_PAGE_SIZE_KEY, "10");
  const { result } = renderHook(() => useBrowserTablePageSize(config));
  act(() => {
    storageChange("100", "unrelated");
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: BROWSER_TABLE_PAGE_SIZE_KEY,
        newValue: "100",
        storageArea: sessionStorage,
      }),
    );
  });
  expect(result.current.pageSize).toBe(10);
});

test("normal viewport resizing never chooses or clears a page size", () => {
  localStorage.setItem(BROWSER_TABLE_PAGE_SIZE_KEY, "100");
  const { result } = renderHook(() => useBrowserTablePageSize(config));
  act(() => window.dispatchEvent(new Event("resize")));
  expect(result.current.pageSize).toBe(100);
  expect(localStorage.getItem(BROWSER_TABLE_PAGE_SIZE_KEY)).toBe("100");
});

test("a blocked storage getter permits a transient choice across unmounts and a reset", () => {
  act(() => {
    saveBrowserTablePageSize(null, 100);
  });
  vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
    throw new DOMException("Blocked", "SecurityError");
  });
  const first = renderHook(() => useBrowserTablePageSize(config));
  expect(first.result.current.pageSize).toBe(75);
  act(() => {
    saveBrowserTablePageSize(50, 100);
  });
  expect(first.result.current.pageSize).toBe(50);
  first.unmount();
  const nextAccount = renderHook(() => useBrowserTablePageSize(config));
  expect(nextAccount.result.current.pageSize).toBe(50);
  act(() => {
    saveBrowserTablePageSize(null, 100);
  });
  expect(nextAccount.result.current.pageSize).toBe(75);
});

test("quota and removal failures do not resurrect stale readable storage", () => {
  localStorage.setItem(BROWSER_TABLE_PAGE_SIZE_KEY, "10");
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("Full", "QuotaExceededError");
  });
  vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
    throw new Error("Blocked");
  });
  const first = renderHook(() => useBrowserTablePageSize(config));
  act(() => {
    saveBrowserTablePageSize(50, 100);
  });
  expect(first.result.current.pageSize).toBe(50);
  expect(localStorage.getItem(BROWSER_TABLE_PAGE_SIZE_KEY)).toBe("10");
  first.unmount();
  const second = renderHook(() => useBrowserTablePageSize(config));
  expect(second.result.current.pageSize).toBe(50);
  act(() => {
    saveBrowserTablePageSize(null, 100);
  });
  expect(second.result.current.pageSize).toBe(75);
  vi.restoreAllMocks();
  act(() => storageChange("100"));
  expect(second.result.current.pageSize).toBe(100);
});
