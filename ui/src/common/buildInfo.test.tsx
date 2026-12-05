import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { createRef } from "react";
import { expect, test } from "vitest";
import { buildInfo } from "./buildInfo";
import { AboutDialog } from "./components/AccountMenu";

test("application build metadata uses VERSION and an immutable build timestamp", () => {
  expect(buildInfo.version).toBe(readFileSync("../VERSION", "utf8").trim());
  expect(new Date(buildInfo.builtAt).toISOString()).toBe(buildInfo.builtAt);
});
test("the shared About footer uses the selected date order", () => {
  render(
    <AboutDialog
      open
      onOpenChange={() => {}}
      returnFocus={createRef()}
      preferences={{ timezone: "UTC", dateFormat: "dd/mm/yyyy" }}
    />,
  );
  const date = new Date(buildInfo.builtAt);
  const day = date.getUTCDate(),
    year = date.getUTCFullYear(),
    month = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" }).format(date);
  expect(
    screen.getByText(`Version ${buildInfo.version} | ${day} ${month} ${year}`),
  ).toBeInTheDocument();
  expect(screen.queryByText(/Milestone 6/)).not.toBeInTheDocument();
});
