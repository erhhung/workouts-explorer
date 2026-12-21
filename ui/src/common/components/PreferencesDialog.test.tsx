import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { Preferences, Profile } from "../api";
import { PreferencesDialog } from "./PreferencesDialog";

test("the map-label checkbox follows Workout columns, has no subtext and saves its choice", async () => {
  const profile: Profile = {
    id: "A".repeat(32),
    username: "walker",
    fullName: "Walker",
    email: "walker@example.test",
  };
  const preferences: Preferences = {
    theme: "dark",
    units: "metric",
    timezone: "UTC",
    firstWeekday: "monday",
    clockFormat: "24h",
    dateFormat: "mm/dd/yyyy",
    workoutColumns: ["date", "type"],
    pageSize: 25,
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
  expect(patch?.pageSize).toBe(10);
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
          pageSize: 25,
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
