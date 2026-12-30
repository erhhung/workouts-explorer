import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { AccountPreferences, Profile } from "../api";
import { BROWSER_TABLE_PAGE_SIZE_KEY } from "../browserTablePreferences";
import { PreferencesDialog } from "./PreferencesDialog";

test("the map-label checkbox follows Workout columns, has no subtext and saves its choice", async () => {
  const profile: Profile = {
    id: "A".repeat(32),
    username: "walker",
    fullName: "Walker",
    email: "walker@example.test",
  };
  const preferences: AccountPreferences = {
    theme: "dark",
    units: "metric",
    timezone: "UTC",
    firstWeekday: "monday",
    clockFormat: "24h",
    dateFormat: "mm/dd/yyyy",
    workoutColumns: ["date", "type"],
    customDateRangeLimit: 5,
    recentCustomDateRanges: [],
    coverageDiagnosticsEnabled: false,
    preferEnglishMapLabels: false,
    initialized: true,
  };
  let patch: Record<string, unknown> | undefined;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    if (String(input).includes("/avatar")) return new Response(null, { status: 204 });
    if (String(input) === "/api/me/preferences") {
      patch = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ ...preferences, ...patch }), {
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(JSON.stringify(profile), {
      headers: { "Content-Type": "application/json" },
    });
  });
  const saved = vi.fn();
  render(
    <PreferencesDialog
      open
      onOpenChange={vi.fn()}
      onCloseFocus={vi.fn()}
      profile={profile}
      preferences={preferences}
      csrfToken="csrf-language"
      pageSizeMaximum={100}
      onSaved={saved}
    />,
  );
  const dialog = screen.getByRole("dialog");
  const checkbox = within(dialog).getByRole("checkbox", { name: "Prefer map labels in English" });
  const field = checkbox.closest(".field")!;
  const columns = within(dialog).getByRole("group", { name: "Workout columns" }).closest(".field");
  expect(field.previousElementSibling).toBe(columns);
  expect(field.querySelector(".field-hint")).toBeNull();
  expect(checkbox).not.toBeChecked();
  const performance = within(dialog).getByRole("group", { name: "Performance" });
  expect(performance.previousElementSibling).toBe(
    within(dialog).getByRole("group", { name: "Display" }),
  );
  expect(performance.nextElementSibling).toBe(
    within(dialog).getByRole("group", { name: "Diagnostics" }),
  );
  const concurrent = within(performance).getByRole("combobox", { name: "Max concurrent uploads" });
  expect(concurrent).toHaveTextContent("2");
  expect(dialog.querySelector('[name="maxConcurrentUploads"]')).toHaveValue("2");
  await userEvent.click(concurrent);
  expect(
    screen.getAllByRole("option").map((option) => option.textContent?.replace(/\u2713/g, "")),
  ).toEqual(["1", "2", "3", "4", "5"]);
  await userEvent.click(screen.getByRole("option", { name: "4" }));
  await userEvent.click(within(dialog).getByRole("combobox", { name: "Table rows per page" }));
  expect(
    screen.getAllByRole("option").map((option) => option.textContent?.replace(/\u2713/g, "")),
  ).toEqual(["10", "25", "50", "75", "100"]);
  await userEvent.click(screen.getByRole("option", { name: "10" }));
  await userEvent.click(checkbox);
  await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(saved).toHaveBeenCalled());
  expect(patch?.preferEnglishMapLabels).toBe(true);
  expect(patch).not.toHaveProperty("pageSize");
  expect(localStorage.getItem(BROWSER_TABLE_PAGE_SIZE_KEY)).toBe("10");
  expect(patch?.maxConcurrentUploads).toBe(4);
  expect(saved.mock.calls[0][1].preferEnglishMapLabels).toBe(true);
});

test("administrator Preferences never adopts the owner portrait height policy", () => {
  const media = vi.fn((query: string) => ({
    matches: true,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.stubGlobal("matchMedia", media);
  try {
    render(
      <PreferencesDialog
        administrator
        open
        onOpenChange={vi.fn()}
        onCloseFocus={vi.fn()}
        profile={{
          id: "A".repeat(32),
          username: "administrator",
          fullName: "Administrator",
          email: "administrator@example.test",
        }}
        preferences={{
          theme: "dark",
          units: "metric",
          timezone: "UTC",
          firstWeekday: "monday",
          clockFormat: "24h",
          dateFormat: "mm/dd/yyyy",
          workoutColumns: ["date"],
          customDateRangeLimit: 3,
          recentCustomDateRanges: [],
          coverageDiagnosticsEnabled: false,
          initialized: true,
        }}
        csrfToken="fixture"
        pageSizeMaximum={100}
        onSaved={vi.fn()}
      />,
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveClass("preferences-dialog--administrator");
    expect(within(dialog).queryByRole("group", { name: "Performance" })).toBeNull();
    expect(dialog.style.getPropertyValue("--preferences-portrait-height")).toBe("");
    expect(media.mock.calls.some(([query]) => query.includes("orientation: portrait"))).toBe(false);
  } finally {
    vi.unstubAllGlobals();
  }
});

const browserProfile: Profile = {
  id: "B".repeat(32),
  username: "reader",
  fullName: "Reader",
  email: "reader@example.test",
};
const accountPreferences: AccountPreferences = {
  theme: "light",
  units: "metric",
  timezone: "UTC",
  firstWeekday: "monday",
  clockFormat: "24h",
  workoutColumns: ["date"],
  customDateRangeLimit: 3,
  recentCustomDateRanges: [],
  maxConcurrentUploads: 4,
  coverageDiagnosticsEnabled: false,
  initialized: true,
};
function browserDialog(
  administrator: boolean,
  options: {
    isCurrent?: () => boolean;
    save?: () => Response | Promise<Response>;
  } = {},
) {
  const saved = vi.fn();
  const requests = vi.spyOn(globalThis, "fetch").mockImplementation(async (path) => {
    if (String(path).endsWith("/preferences"))
      return options.save?.() ?? new Response(JSON.stringify(accountPreferences));
    return new Response(JSON.stringify(browserProfile));
  });
  render(
    <PreferencesDialog
      open
      administrator={administrator}
      onOpenChange={vi.fn()}
      onCloseFocus={vi.fn()}
      profile={browserProfile}
      preferences={accountPreferences}
      csrfToken="browser-test"
      pageSizeMaximum={100}
      defaultTableRowsPerPage={75}
      isCurrent={options.isCurrent}
      onSaved={saved}
    />,
  );
  return { saved, requests };
}

test.each([false, true])(
  "a deliberate numeric Helm-default choice persists locally, never in the account (admin %s)",
  async (administrator) => {
    localStorage.setItem(BROWSER_TABLE_PAGE_SIZE_KEY, "10");
    const { saved, requests } = browserDialog(administrator);
    const control = screen.getByRole("combobox", { name: "Table rows per page" });
    expect(control).toHaveTextContent("10");
    await userEvent.click(control);
    expect(
      screen.getAllByRole("option").map((option) => option.textContent?.replace(/\u2713/g, "")),
    ).toEqual(["10", "25", "50", "75", "100"]);
    await userEvent.click(screen.getByRole("option", { name: "75" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(saved).toHaveBeenCalled());
    expect(localStorage.getItem(BROWSER_TABLE_PAGE_SIZE_KEY)).toBe("75");
    expect(control).toHaveTextContent("75");
    const patch = requests.mock.calls.find(([path]) => String(path).endsWith("/preferences"))!;
    expect(patch[0]).toBe(administrator ? "/api/admin/me/preferences" : "/api/me/preferences");
    const payload = JSON.parse(String(patch[1]?.body));
    expect(payload).not.toHaveProperty("pageSize");
    expect(payload).not.toHaveProperty("initialized");
    expect(payload).toMatchObject({ theme: "light", units: "metric", timezone: "UTC" });
    if (administrator) expect(payload).not.toHaveProperty("maxConcurrentUploads");
    else expect(payload.maxConcurrentUploads).toBe(4);
    expect(saved.mock.calls[0][1]).not.toHaveProperty("pageSize");
  },
);

test.each([false, true])(
  "an untouched implicit numeric default stays unstored on account save (admin %s)",
  async (administrator) => {
    const { saved } = browserDialog(administrator);
    const control = screen.getByRole("combobox", { name: "Table rows per page" });
    expect(control).toHaveTextContent("75");
    expect(screen.queryByText(/Browser default/)).toBeNull();
    expect(localStorage.getItem(BROWSER_TABLE_PAGE_SIZE_KEY)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(saved).toHaveBeenCalled());
    expect(localStorage.getItem(BROWSER_TABLE_PAGE_SIZE_KEY)).toBeNull();
    expect(saved.mock.calls[0][1]).not.toHaveProperty("pageSize");
  },
);

test("legacy pageSize from a save response is stripped from the account callback", async () => {
  const { saved } = browserDialog(false, {
    save: () => new Response(JSON.stringify({ ...accountPreferences, pageSize: 100 })),
  });
  await userEvent.click(screen.getByRole("combobox", { name: "Table rows per page" }));
  await userEvent.click(screen.getByRole("option", { name: "50" }));
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(saved).toHaveBeenCalled());
  expect(saved.mock.calls[0][1]).toEqual(accountPreferences);
  expect(localStorage.getItem(BROWSER_TABLE_PAGE_SIZE_KEY)).toBe("50");
});

test("Cancel leaves a browser selection unchanged", async () => {
  localStorage.setItem(BROWSER_TABLE_PAGE_SIZE_KEY, "50");
  const { requests } = browserDialog(false);
  await userEvent.click(screen.getByRole("combobox", { name: "Table rows per page" }));
  await userEvent.click(screen.getByRole("option", { name: "10" }));
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(localStorage.getItem(BROWSER_TABLE_PAGE_SIZE_KEY)).toBe("50");
  expect(requests).not.toHaveBeenCalled();
});

test.each([false, true])(
  "failed account saves do not commit the browser draft (admin %s)",
  async (administrator) => {
    localStorage.setItem(BROWSER_TABLE_PAGE_SIZE_KEY, "50");
    const { saved } = browserDialog(administrator, {
      save: () => new Response(null, { status: 500 }),
    });
    await userEvent.click(screen.getByRole("combobox", { name: "Table rows per page" }));
    await userEvent.click(screen.getByRole("option", { name: "10" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Your changes weren't saved");
    expect(localStorage.getItem(BROWSER_TABLE_PAGE_SIZE_KEY)).toBe("50");
    expect(saved).not.toHaveBeenCalled();
  },
);

test.each([false, true])(
  "an expired/replaced session cannot commit a delayed browser draft (admin %s)",
  async (administrator) => {
    let current = true;
    let finish!: (response: Response) => void;
    const response = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    const { saved, requests } = browserDialog(administrator, {
      isCurrent: () => current,
      save: () => response,
    });
    await userEvent.click(screen.getByRole("combobox", { name: "Table rows per page" }));
    await userEvent.click(screen.getByRole("option", { name: "10" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(requests.mock.calls.some(([path]) => String(path).endsWith("/preferences"))).toBe(
        true,
      ),
    );
    current = false;
    await act(async () => {
      finish(new Response(JSON.stringify(accountPreferences)));
    });
    expect(localStorage.getItem(BROWSER_TABLE_PAGE_SIZE_KEY)).toBeNull();
    expect(saved).not.toHaveBeenCalled();
  },
);

test("an unchanged browser field does not overwrite a cross-tab change during an account save", async () => {
  let finish!: (response: Response) => void;
  const response = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  const { saved, requests } = browserDialog(false, { save: () => response });
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(requests.mock.calls.some(([path]) => String(path).endsWith("/preferences"))).toBe(true),
  );
  await act(async () => {
    localStorage.setItem(BROWSER_TABLE_PAGE_SIZE_KEY, "50");
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: BROWSER_TABLE_PAGE_SIZE_KEY,
        newValue: "50",
        storageArea: localStorage,
      }),
    );
    finish(new Response(JSON.stringify(accountPreferences)));
  });
  expect(saved).toHaveBeenCalled();
  expect(localStorage.getItem(BROWSER_TABLE_PAGE_SIZE_KEY)).toBe("50");
});
