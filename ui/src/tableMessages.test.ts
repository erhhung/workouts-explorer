import { expect, test } from "vitest";
import { tableEmptyMessage } from "./tableMessages";

test.each([undefined, "", "   "])(
  "blank search %s describes an empty result without claiming a search",
  (search) => {
    expect(tableEmptyMessage("announcements", { search })).toBe("No announcements to display.");
  },
);
test("search and active filters have distinct empty wording", () => {
  expect(tableEmptyMessage("regions", { search: "NorCal" })).toBe("No regions match this search.");
  expect(tableEmptyMessage("tasks", { filtered: true })).toBe("No tasks match these filters.");
  expect(tableEmptyMessage("tasks", { search: " ", filtered: true })).toBe(
    "No tasks match these filters.",
  );
});
