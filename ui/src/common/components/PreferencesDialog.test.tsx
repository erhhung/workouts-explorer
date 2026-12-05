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
  await userEvent.click(checkbox);
  await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(saved).toHaveBeenCalled());
  expect(patch?.preferEnglishMapLabels).toBe(true);
  expect(saved.mock.calls[0][1].preferEnglishMapLabels).toBe(true);
});
