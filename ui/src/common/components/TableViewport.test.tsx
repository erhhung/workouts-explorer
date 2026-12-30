import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ReactNode, useRef } from "react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import * as pageLayout from "../pageTableLayout";
import { TableViewport } from "./TableViewport";

function Table({
  fallback,
  rowSlots = 25,
  heights = Array<number>(50).fill(32.2),
  message,
  messageAction,
  busy = false,
}: {
  fallback?: { minimumRows: number; rowSlots: number };
  rowSlots?: number;
  heights?: number[];
  message?: string;
  messageAction?: ReactNode;
  busy?: boolean;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  return (
    <TableViewport
      className="data-table-scroll"
      scrollRef={scroll}
      rowSlots={rowSlots}
      rowSample="Sample"
      fitPageRows
      pageFitFallback={fallback}
      busy={busy}
      message={message}
      messageAction={messageAction}
    >
      <table>
        <thead style={{ height: "40.4px" }}>
          <tr>
            <th>Date</th>
          </tr>
        </thead>
        <tbody>
          {heights.map((height, index) => (
            <tr key={index} style={{ height }}>
              <td>{index}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableViewport>
  );
}

describe("table viewport messages", () => {
  test.each(["Loading records...", "No records found.", "Records could not be loaded."])(
    "keeps the existing plain status composition for %s",
    (message) => {
      render(<Table heights={[]} message={message} />);
      const status = screen.getByRole("status");
      expect(status).toHaveClass("table-viewport-message", "content-state-message");
      expect(status.children).toHaveLength(1);
      expect(status.firstElementChild?.tagName).toBe("SPAN");
      expect(status).toHaveTextContent(message);
      expect(within(status).queryByRole("button")).toBeNull();
      expect(status.querySelector(".table-message-action")).toBeNull();
    },
  );

  test("offers an optional keyboard action beneath the status without replacing the reserved frame", async () => {
    const retry = vi.fn();
    const view = render(
      <Table
        heights={[]}
        message="Records could not be loaded."
        messageAction={<button onClick={retry}>Retry</button>}
      />,
    );
    const status = screen.getByRole("status"),
      frame = status.closest(".table-viewport")!,
      action = within(status).getByRole("button", { name: "Retry" }),
      content = status.querySelector(".table-message-content")!;
    expect(content.firstElementChild?.textContent).toBe("Records could not be loaded.");
    expect(content.lastElementChild).toHaveClass("table-message-action");
    expect(content.lastElementChild).toContainElement(action);
    action.focus();
    await userEvent.keyboard("{Enter}");
    expect(retry).toHaveBeenCalledOnce();
    view.rerender(<Table heights={[]} message="Loading records..." busy />);
    expect(screen.getByRole("status").closest(".table-viewport")).toBe(frame);
    expect(frame.querySelector("[data-table-scroll]")).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    expect(screen.getByRole("status").firstElementChild?.tagName).toBe("SPAN");
    view.rerender(<Table heights={[32.2]} />);
    expect(document.querySelector(".table-viewport")).toBe(frame);
    expect(screen.queryByRole("status")).toBeNull();
    expect(frame.querySelector("[data-table-scroll]")).toHaveAttribute("aria-busy", "false");
  });

  test("does not expose an orphan action when there is no message", () => {
    render(<Table messageAction={<button>Retry</button>} />);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
  });
});

describe("page-table minimum-row opt-in", () => {
  let available: number;
  const frame = () => document.querySelector<HTMLElement>(".table-viewport")!;
  const height = () => parseFloat(frame().style.getPropertyValue("--table-viewport-height"));
  beforeEach(() => {
    available = 100;
    vi.spyOn(pageLayout, "pageTableMaximumHeight").mockImplementation(() => available);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.matches("tr") ? 32.2 : 0;
    });
  });

  test("other tables keep their existing clipped fit unless explicitly opted in", () => {
    const view = render(<Table />);
    expect(height()).toBe(100);
    expect(frame()).not.toHaveAttribute("data-page-fit-fallback");
    view.rerender(<Table fallback={{ minimumRows: 5, rowSlots: 50 }} />);
    expect(frame()).toHaveAttribute("data-page-fit-fallback");
    expect(height()).toBeCloseTo(40.4 + 50 * 32.2);
    view.rerender(<Table />);
    expect(frame()).not.toHaveAttribute("data-page-fit-fallback");
    expect(height()).toBe(100);
  });

  test("fractional full-row equality fits and restores without rounding away a row", async () => {
    available = 40.4 + 5 * 32.2;
    render(<Table fallback={{ minimumRows: 5, rowSlots: 50 }} />);
    expect(frame()).not.toHaveAttribute("data-page-fit-fallback");
    expect(height()).toBeCloseTo(available);
    available -= 0.001;
    fireEvent.resize(window);
    await waitFor(() => expect(frame()).toHaveAttribute("data-page-fit-fallback"));
    available += 0.001;
    fireEvent.resize(window);
    await waitFor(() => expect(frame()).not.toHaveAttribute("data-page-fit-fallback"));
    expect(height()).toBeCloseTo(available);
  });

  test("the normal cap also reserves complete measured rows rather than only the minimum row height", () => {
    const heights = [200, ...Array<number>(9).fill(32.2)];
    available = 40.4 + 200 + 4 * 32.2;
    render(<Table rowSlots={10} heights={heights} fallback={{ minimumRows: 5, rowSlots: 10 }} />);
    expect(frame()).not.toHaveAttribute("data-page-fit-fallback");
    expect(height()).toBeCloseTo(available);
  });
});
