import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { TableCellValue } from "./TableCellValue";

afterEach(cleanup);

test("available alternate names expose help even when the preferred name fits", () => {
  const { container, rerender } = render(
    <TableCellValue text="中正路" alternateText="Zhongzheng Road" />,
  );
  expect(screen.getByRole("tooltip")).toHaveTextContent("Zhongzheng Road");
  expect(container.querySelector(".tooltip-trigger")).toHaveAttribute("aria-describedby");
  rerender(<TableCellValue text="Zhongzheng Road" alternateText="中正路" />);
  expect(screen.getByRole("tooltip")).toHaveTextContent("中正路");
  expect(container.querySelector(".table-cell-value")).toHaveTextContent("Zhongzheng Road");
});

test("identical or unavailable alternatives keep the existing truncation-only help", () => {
  const { container, rerender } = render(
    <TableCellValue text="Main Street" alternateText=" Main Street " />,
  );
  expect(container.querySelector(".tooltip-trigger")).not.toHaveAttribute("aria-describedby");
  rerender(<TableCellValue text="Main Street" />);
  expect(container.querySelector(".tooltip-trigger")).not.toHaveAttribute("aria-describedby");
  expect(container.querySelector(".tooltip-trigger")).not.toHaveAttribute("tabindex");
});
