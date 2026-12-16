import { act, render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { DiagnosticSegmentTags } from "./DiagnosticSegmentTags";

test("sorts complete tag groups and hides separators at each responsive line start", () => {
  let resize = () => {};
  const disconnect = vi.fn();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe() {}
      disconnect = disconnect;
    },
  );
  const view = render(
    <DiagnosticSegmentTags
      tags={{ surface: "concrete:plates", highway: "footway", footway: "sidewalk" }}
    />,
  );
  const items = within(screen.getByRole("list", { name: "OSM segment tags" })).getAllByRole(
    "listitem",
  );
  expect(
    items.map((item) => item.querySelector(".coverage-diagnostic-tag-label")!.textContent),
  ).toEqual(["footway = sidewalk", "highway = footway", "surface = concrete:plates"]);
  items.forEach((item, index) =>
    Object.defineProperty(item, "offsetTop", {
      configurable: true,
      get: () => (index < 2 ? 0 : 20),
    }),
  );
  act(() => resize());
  expect(items[0]).toHaveAttribute("data-line-start");
  expect(items[1]).not.toHaveAttribute("data-line-start");
  expect(items[2]).toHaveAttribute("data-line-start");
  items.forEach((item) =>
    Object.defineProperty(item, "offsetTop", { configurable: true, get: () => 0 }),
  );
  act(() => resize());
  expect(items[2]).not.toHaveAttribute("data-line-start");
  view.unmount();
  expect(disconnect).toHaveBeenCalledOnce();
  vi.unstubAllGlobals();
});

test("omits an absent tag group and renders tag values as text", () => {
  const view = render(<DiagnosticSegmentTags />);
  expect(screen.queryByRole("list")).toBeNull();
  view.rerender(<DiagnosticSegmentTags tags={{ name: "<script>example</script>" }} />);
  expect(screen.getByText("<script>example</script>")).toHaveClass("coverage-diagnostic-emphasis");
  expect(view.container.querySelector("script")).toBeNull();
});
