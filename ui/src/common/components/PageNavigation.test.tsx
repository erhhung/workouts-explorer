import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { TableFooter } from "./DataTable";
import { PageNavigation } from "./PageNavigation";

afterEach(() => vi.unstubAllGlobals());

function measurements(initialWidth: number) {
  let width = initialWidth;
  const observers = new Set<() => void>();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        observers.add(callback);
      }
      observe() {}
      disconnect() {}
    },
  );
  const computed = window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation((element) =>
    element.classList.contains("pagination-controls")
      ? ({ columnGap: "16px" } as CSSStyleDeclaration)
      : computed(element),
  );
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    const size = this.classList.contains("pagination-group")
      ? 151
      : this.classList.contains("pagination-position")
        ? 56 + 12 * (this.dataset.widthSample?.match(/\d+/)?.[0].length ?? 1)
        : this.classList.contains("pagination-controls")
          ? Math.min(
              width,
              parseFloat(this.style.getPropertyValue("--pagination-inline-width")) || 500,
            )
          : width;
    return new DOMRect(0, 0, size, 30);
  });
  return (next: number) => {
    width = next;
    observers.forEach((notify) => notify());
  };
}

describe("PageNavigation", () => {
  test("responds to its own width, restores inline geometry and keeps the same controls and children", () => {
    const resize = measurements(600);
    render(
      <PageNavigation label="Pages" value={{ page: 12, totalPages: 58 }} onPage={vi.fn()}>
        <label>
          <input type="checkbox" />
          Only failures
        </label>
      </PageNavigation>,
    );
    const controls = screen.getByRole("navigation").querySelector(".pagination-controls")!;
    const buttons = screen.getAllByRole("button");
    const child = screen.getByRole("checkbox");
    for (const [width, layout] of [
      [600, null],
      [400, "stacked"],
      [330, "compact"],
      [100, "caption-row"],
      [400, "stacked"],
      [600, null],
    ] as const) {
      act(() => resize(width));
      if (layout) expect(controls).toHaveAttribute("data-layout", layout);
      else expect(controls).not.toHaveAttribute("data-layout");
      expect(screen.getAllByRole("button")).toEqual(
        layout ? [...buttons.slice(0, 3).reverse(), ...buttons.slice(3)] : buttons,
      );
      expect(screen.getByRole("checkbox")).toBe(child);
      expect(screen.getByRole("navigation")).toHaveTextContent("Page 12 of 58");
    }
  });

  test("uses the reserved caption width for collision detection and preserves pending and keyboard activation", async () => {
    measurements(400);
    const onPage = vi.fn();
    const props = {
      label: "Pages",
      value: { page: 12, totalPages: 58 },
      onPage,
      keyboardDefault: true,
    };
    const view = render(<PageNavigation {...props} />);
    const controls = screen.getByRole("navigation").querySelector(".pagination-controls")!;
    expect(controls).toHaveAttribute("data-layout", "stacked");
    view.rerender(<PageNavigation {...props} reserveTotalPages={10000} busy />);
    expect(controls).toHaveAttribute("data-layout", "compact");
    for (const button of screen.getAllByRole("button")) expect(button).toBeEnabled();
    fireEvent.keyDown(document, { key: "ArrowRight" });
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(onPage).not.toHaveBeenCalled();
    view.rerender(<PageNavigation {...props} reserveTotalPages={10000} />);
    fireEvent.keyDown(document, { key: "ArrowRight" });
    expect(onPage).toHaveBeenCalledExactlyOnceWith(13);
    view.rerender(<PageNavigation {...props} value={{ page: 13, totalPages: 58 }} />);
    expect(controls).toHaveAttribute("data-layout", "stacked");
  });

  test("keeps the caption beside the previous group below the centered layout's collision floor", () => {
    const resize = measurements(400);
    render(<PageNavigation label="Pages" value={{ page: 12, totalPages: 58 }} onPage={vi.fn()} />);
    const nav = screen.getByRole("navigation"),
      controls = nav.querySelector(".pagination-controls")!,
      previous = screen.getByRole("button", { name: "Previous" });
    previous.focus();
    for (const [width, layout] of [
      [400, "stacked"],
      [262, "compact"],
      [247, "compact"],
      [246, "caption-row"],
      [317, "compact"],
      [600, null],
    ] as const) {
      act(() => resize(width));
      if (layout) expect(controls).toHaveAttribute("data-layout", layout);
      else expect(controls).not.toHaveAttribute("data-layout");
      expect(screen.getByRole("button", { name: "Previous" })).toBe(previous);
      expect(previous).toHaveFocus();
      expect(nav).toHaveTextContent("Page 12 of 58");
    }
  });

  test("keeps the pager together below an optional footer checkbox", () => {
    const resize = measurements(262);
    const footer = (checkbox: boolean) => (
      <TableFooter fullWidthNavigation>
        {checkbox && (
          <label>
            <input type="checkbox" />
            Include unnamed entries
          </label>
        )}
        <PageNavigation label="Pages" value={{ page: 1, totalPages: 1 }} onPage={vi.fn()} />
      </TableFooter>
    );
    const view = render(footer(false)),
      navigation = screen.getByRole("navigation"),
      controls = navigation.querySelector(".pagination-controls")!;
    for (const checkbox of [true, false, true]) {
      view.rerender(footer(checkbox));
      expect(screen.getByRole("navigation")).toBe(navigation);
      expect(navigation.parentElement).toHaveClass("table-footer--full-navigation");
      expect(navigation.parentElement!.lastElementChild).toBe(navigation);
      if (checkbox)
        expect(screen.getByRole("checkbox").closest("label")!.nextElementSibling).toBe(navigation);
      else expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
      act(() => resize(262));
      expect(controls).toHaveAttribute("data-layout", "compact");
      act(() => resize(334));
      expect(controls).toHaveAttribute("data-layout", "stacked");
    }
  });

  test("reserves a dialog caption width without changing the announced page or destinations", async () => {
    const onPage = vi.fn();
    const view = render(
      <PageNavigation
        label="Dialog pages"
        value={{ page: 1, totalPages: 1 }}
        reserveTotalPages={58}
        onPage={onPage}
      />,
    );
    const nav = screen.getByRole("navigation");
    expect(nav).toHaveTextContent("Page 1 of 1");
    expect(nav).not.toHaveTextContent("58");
    expect(nav.querySelector(".pagination-position")).toHaveAttribute(
      "data-width-sample",
      "Page 58 of 58",
    );
    for (const button of screen.getAllByRole("button")) expect(button).toBeDisabled();
    view.rerender(
      <PageNavigation
        label="Dialog pages"
        value={{ page: 3, totalPages: 3 }}
        reserveTotalPages={58}
        onPage={onPage}
      />,
    );
    expect(nav).toHaveTextContent("Page 3 of 3");
    expect(nav).not.toHaveTextContent("58");
    await userEvent.click(screen.getByRole("button", { name: "Previous" }));
    expect(onPage).toHaveBeenCalledExactlyOnceWith(2);
  });

  test("resizes to the total's digits and keeps the reservation stable within that total", () => {
    const onPage = vi.fn();
    const view = render(
      <PageNavigation label="Pages" value={{ page: 1, totalPages: 1 }} onPage={onPage} />,
    );
    const nav = screen.getByRole("navigation"),
      position = nav.querySelector(".pagination-position")!;
    for (const totalPages of [2, 12, 123, 23, 1, 2]) {
      for (let page = 1; page <= totalPages; page++) {
        view.rerender(
          <PageNavigation label="Pages" value={{ page, totalPages }} onPage={onPage} />,
        );
        expect(position).toHaveAttribute(
          "data-width-sample",
          `Page ${totalPages} of ${totalPages}`,
        );
        expect(position).toHaveTextContent(`Page ${page} of ${totalPages}`);
      }
    }
  });

  test.each([
    [1234, undefined, 1234],
    [1, 4567, 4567],
    [4567, 1234, 4567],
  ])(
    "reserves the larger actual or unfiltered total (%i, %s)",
    (totalPages, reserveTotalPages, reserved) => {
      render(
        <PageNavigation
          label="Pages"
          value={{ page: 1, totalPages }}
          reserveTotalPages={reserveTotalPages}
          onPage={vi.fn()}
        />,
      );
      expect(screen.getByRole("navigation").querySelector(".pagination-position")).toHaveAttribute(
        "data-width-sample",
        `Page ${reserved} of ${reserved}`,
      );
      expect(screen.getByRole("navigation")).toHaveTextContent(`Page 1 of ${totalPages}`);
    },
  );

  test("supports repeated direct jumps, individual steps and first/last navigation", async () => {
    const onPage = vi.fn();
    function Pager() {
      const [page, setPage] = useState(12);
      return (
        <PageNavigation
          label="Fixture pages"
          value={{ page, totalPages: 58 }}
          onPage={(next) => {
            onPage(next);
            setPage(next);
          }}
        />
      );
    }
    render(<Pager />);
    const user = userEvent.setup();
    for (const [name, destination] of [
      ["Forward 5 pages", 17],
      ["Forward 5 pages", 22],
      ["Previous", 21],
      ["Next", 22],
      ["Back 5 pages", 17],
      ["Last page", 58],
      ["First page", 1],
    ] as const) {
      await user.click(screen.getByRole("button", { name }));
      expect(onPage).toHaveBeenLastCalledWith(destination);
      expect(screen.getByRole("navigation")).toHaveTextContent(`Page ${destination} of 58`);
    }
  });

  test.each([
    [3, "Back 5 pages", 1],
    [56, "Forward 5 pages", 58],
  ])("clamps a jump from page %i to the boundary", async (page, name, target) => {
    const onPage = vi.fn();
    render(<PageNavigation label="Pages" value={{ page, totalPages: 58 }} onPage={onPage} />);
    await userEvent.click(screen.getByRole("button", { name }));
    expect(onPage).toHaveBeenCalledExactlyOnceWith(target);
  });

  test.each([1, 58])("disables all three buttons towards the boundary at page %i", async (page) => {
    const onPage = vi.fn();
    render(<PageNavigation label="Pages" value={{ page, totalPages: 58 }} onPage={onPage} />);
    const buttons = screen.getAllByRole("button");
    const disabled = page === 1 ? buttons.slice(0, 3) : buttons.slice(3);
    const enabled = page === 1 ? buttons.slice(3) : buttons.slice(0, 3);
    for (const button of disabled) {
      expect(button).toBeDisabled();
      await userEvent.click(button);
    }
    for (const button of enabled) expect(button).toBeEnabled();
    expect(onPage).not.toHaveBeenCalled();
  });

  test.each([0, 1])(
    "keeps an empty/single-page result at page one (%i total pages)",
    (totalPages) => {
      render(<PageNavigation label="Pages" value={{ page: 1, totalPages }} onPage={vi.fn()} />);
      expect(screen.getByRole("navigation")).toHaveTextContent("Page 1 of 1");
      for (const button of screen.getAllByRole("button")) expect(button).toBeDisabled();
    },
  );

  test("ignores navigation while busy without changing the displayed enabled states", async () => {
    const onPage = vi.fn();
    render(
      <PageNavigation label="Pages" value={{ page: 12, totalPages: 58 }} busy onPage={onPage} />,
    );
    for (const button of screen.getAllByRole("button")) {
      expect(button).toBeEnabled();
      await userEvent.click(button);
    }
    expect(onPage).not.toHaveBeenCalled();
  });

  test("fences immediate repeat clicks before the owner can render a pending request", () => {
    const onPage = vi.fn();
    render(<PageNavigation label="Pages" value={{ page: 12, totalPages: 58 }} onPage={onPage} />);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "Forward 5 pages" }));
    fireEvent.click(screen.getByRole("button", { name: "Last page" }));
    expect(onPage).toHaveBeenCalledExactlyOnceWith(13);
  });

  test("keeps boundary states stable through same-page refresh and resumes after it settles", async () => {
    const onPage = vi.fn();
    const props = { label: "Pages", value: { page: 1, totalPages: 58 }, onPage };
    const view = render(<PageNavigation {...props} />);
    const states = () =>
      screen.getAllByRole("button").map((button) => button.hasAttribute("disabled"));
    const before = states();
    view.rerender(<PageNavigation {...props} busy />);
    expect(states()).toEqual(before);
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(onPage).not.toHaveBeenCalled();
    view.rerender(<PageNavigation {...props} />);
    expect(states()).toEqual(before);
    await userEvent.click(screen.getByRole("button", { name: "Last page" }));
    expect(onPage).toHaveBeenCalledExactlyOnceWith(58);
    view.rerender(<PageNavigation {...props} busy />);
    expect(states()).toEqual(before);
    view.rerender(<PageNavigation {...props} value={{ page: 58, totalPages: 58 }} />);
    expect(states()).toEqual([false, false, false, true, true, true]);
    await userEvent.click(screen.getByRole("button", { name: "First page" }));
    expect(onPage).toHaveBeenLastCalledWith(1);
  });

  test("still disables navigation when the displayed result is unavailable", () => {
    render(
      <PageNavigation
        label="Pages"
        value={{ page: 12, totalPages: 58 }}
        unavailable
        onPage={vi.fn()}
      />,
    );
    for (const button of screen.getAllByRole("button")) expect(button).toBeDisabled();
  });
});
