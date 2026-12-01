import { useRef } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { useTableRowDividers } from "./useTableRowDividers";

function Fixture({
  capacity = 600,
  height = 120,
  rendered = 2,
  visible = 2,
  padding = 0,
}: {
  capacity?: number;
  height?: number;
  rendered?: number;
  visible?: number;
  padding?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useTableRowDividers(ref);
  return (
    <div
      ref={(node) => {
        ref.current = node;
        if (node)
          Object.defineProperty(node, "clientHeight", { configurable: true, value: capacity });
      }}
      style={{ paddingTop: padding, paddingBottom: padding }}
    >
      <table
        className="workout-table"
        style={{ height }}
        ref={(node) => {
          if (node)
            Object.defineProperty(node, "offsetHeight", { configurable: true, value: height });
        }}
      >
        <tbody>
          {Array.from({ length: rendered }, (_, i) => (
            <tr key={i} hidden={i >= visible}>
              <td>Row {i + 1}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

test("initial short results retain their divider independently of a larger hidden row pool", () => {
  const { rerender } = render(<Fixture />);
  let table = screen.getByRole("table");
  expect(table).not.toHaveAttribute("data-table-fills-frame");
  rerender(<Fixture height={1000} rendered={25} visible={25} />);
  table = screen.getByRole("table");
  expect(table).toHaveAttribute("data-table-fills-frame");
  rerender(<Fixture rendered={25} visible={2} />);
  table = screen.getByRole("table");
  expect(table).not.toHaveAttribute("data-table-fills-frame");
  expect(table.querySelectorAll("tr")).toHaveLength(25);
  expect(table.querySelectorAll("tr:not([hidden])")).toHaveLength(2);
});
test("fitted and overflowing tables use a single frame edge, accounting for viewport padding", () => {
  const { rerender } = render(<Fixture capacity={128} height={120} padding={4} />);
  expect(screen.getByRole("table")).toHaveAttribute("data-table-fills-frame");
  rerender(<Fixture capacity={130} height={120} padding={4} />);
  expect(screen.getByRole("table")).not.toHaveAttribute("data-table-fills-frame");
  rerender(<Fixture capacity={128} height={600} padding={4} />);
  expect(screen.getByRole("table")).toHaveAttribute("data-table-fills-frame");
});
test("resize and DOM-only visibility changes update the shared edge marker", async () => {
  render(<Fixture capacity={120} height={120} />);
  const table = screen.getByRole("table"),
    viewport = table.parentElement!;
  expect(table).toHaveAttribute("data-table-fills-frame");
  Object.defineProperty(viewport, "clientHeight", { configurable: true, value: 500 });
  fireEvent.resize(window);
  expect(table).not.toHaveAttribute("data-table-fills-frame");
  Object.defineProperty(viewport, "clientHeight", { configurable: true, value: 120 });
  await act(async () => {
    table.querySelector("tr")!.hidden = true;
  });
  expect(table).toHaveAttribute("data-table-fills-frame");
});
