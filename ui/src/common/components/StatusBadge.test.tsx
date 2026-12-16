import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { StatusBadge } from "./StatusBadge";

test.each([
  "neutral",
  "success",
  "info",
  "warning",
  "running",
  "partial",
  "error",
  "stale",
] as const)("shares badge layout with %s palette", (tone) => {
  render(
    <StatusBadge tone={tone} size="compact" className="fixture-status">
      Example status
    </StatusBadge>,
  );
  expect(screen.getByText("Example status")).toHaveClass(
    "status-badge",
    "status-badge--compact",
    `status-badge--${tone}`,
    "fixture-status",
  );
});
test("retains semantic attributes and the regular badge default", () => {
  render(
    <StatusBadge role="status" aria-live="polite">
      Queued
    </StatusBadge>,
  );
  expect(screen.getByRole("status")).toHaveClass("status-badge--regular", "status-badge--neutral");
  expect(screen.getByRole("status")).toHaveAttribute("aria-live", "polite");
});
