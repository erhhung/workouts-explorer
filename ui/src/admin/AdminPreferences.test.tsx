import { render, screen } from "@testing-library/react";
import { expect, expectTypeOf, test } from "vitest";
import type { AccountPreferences, AdminPreferences, ResolvedAdminPreferences } from "../common/api";
import {
  AdminPreferencesProvider,
  adminPreferenceShape,
  pickAdminPreferences,
  useAdminPreferences,
} from "./AdminPreferences";

const account: AdminPreferences = {
  theme: "light",
  units: "metric",
  timezone: "UTC",
  clockFormat: "24h",
  dateFormat: "yyyy/mm/dd",
  initialized: true,
};

test("administrator account selection excludes browser rows and owner fields", () => {
  const display = { ...account, pageSize: 50, maxConcurrentUploads: 4 };
  expect(pickAdminPreferences(display)).toEqual(account);
  expectTypeOf<ReturnType<typeof pickAdminPreferences>>().not.toHaveProperty("pageSize");
});

test("the shared administrator form receives an account DTO without resolved browser rows", () => {
  const value = adminPreferenceShape({ ...account, pageSize: 100 } as ResolvedAdminPreferences);
  expect(value).toMatchObject(account);
  expect(value).not.toHaveProperty("pageSize");
  expectTypeOf(value).toEqualTypeOf<AccountPreferences>();
});

test("administrator consumers receive resolved browser rows and retain other presentation fields", () => {
  function Consumer() {
    const display = useAdminPreferences();
    return <output>{`${display.pageSize}:${display.units}:${display.timezone}`}</output>;
  }
  const view = render(
    <AdminPreferencesProvider value={{ ...account, pageSize: 75 }}>
      <Consumer />
    </AdminPreferencesProvider>,
  );
  expect(screen.getByRole("status")).toHaveTextContent("75:metric:UTC");
  view.rerender(
    <AdminPreferencesProvider value={{ ...account, pageSize: 10 }}>
      <Consumer />
    </AdminPreferencesProvider>,
  );
  expect(screen.getByRole("status")).toHaveTextContent("10:metric:UTC");
});
