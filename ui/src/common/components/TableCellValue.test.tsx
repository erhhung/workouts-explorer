import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { LONG_PRESS_DELAY } from "../interaction";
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

describe("actionable value touch help", () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(100);
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(200);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
      new DOMRect(80, 80, 200, 60),
    );
    const original = document.createRange.bind(document);
    vi.spyOn(document, "createRange").mockImplementation(() => {
      const range = original();
      range.getClientRects = () => [new DOMRect(100, 100, 50, 18)] as unknown as DOMRectList;
      return range;
    });
  });
  afterEach(() => document.getSelection()?.removeAllRanges());

  function setup() {
    const action = vi.fn(),
      buttonAction = vi.fn(),
      rowAction = vi.fn();
    const tree = (key = "path:one", text = "Trail", actionable = true) => (
      <table>
        <tbody>
          <tr onClick={rowAction}>
            <td>
              <button onClick={buttonAction}>
                <TableCellValue
                  text={text}
                  touchAction={actionable ? { key, onActivate: () => action(key) } : undefined}
                />
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    );
    const view = render(tree());
    const user = userEvent.setup();
    const value = () => view.container.querySelector<HTMLElement>(".table-cell-value")!;
    const press = () =>
      user.pointer({ keys: "[TouchA>]", target: value(), coords: { clientX: 110, clientY: 110 } });
    const release = () => user.pointer("[/TouchA]");
    const tap = async () => {
      await press();
      await release();
    };
    const help = () => screen.getByRole("tooltip");
    return {
      ...view,
      action,
      buttonAction,
      rowAction,
      tree,
      user,
      value,
      press,
      release,
      tap,
      help,
    };
  }

  test.each(["light", "dark"].flatMap((theme) => [0, 10_000].map((delay) => ({ theme, delay }))))(
    "first tap pins; another completed tap after $delay ms in $theme closes help and activates once without bubbling",
    async ({ theme, delay }) => {
      document.documentElement.dataset.theme = theme;
      let elapsed = 0;
      const started = performance.now(),
        epoch = Date.now();
      vi.spyOn(performance, "now").mockImplementation(() => started + elapsed);
      vi.spyOn(Date, "now").mockImplementation(() => epoch + elapsed);
      const view = setup();
      await view.tap();
      expect(view.help()).toHaveClass("is-open", "is-pinned");
      expect(view.action).not.toHaveBeenCalled();
      elapsed += delay;
      await view.press();
      expect(view.action).not.toHaveBeenCalled();
      await view.release();
      expect(view.help()).not.toHaveClass("is-open", "is-pinned");
      expect(view.action).toHaveBeenCalledExactlyOnceWith("path:one");
      expect(view.buttonAction).not.toHaveBeenCalled();
      expect(view.rowAction).not.toHaveBeenCalled();
      await view.tap();
      expect(view.help()).toHaveClass("is-pinned");
      expect(view.action).toHaveBeenCalledOnce();
    },
  );

  test("passive values keep their tap-to-toggle behavior", async () => {
    const view = setup();
    view.rerender(view.tree("path:one", "Trail", false));
    await view.tap();
    expect(view.help()).toHaveClass("is-open", "is-pinned");
    await view.tap();
    expect(view.help()).not.toHaveClass("is-open");
    expect(view.action).not.toHaveBeenCalled();
    expect(view.buttonAction).not.toHaveBeenCalled();
    expect(view.rowAction).not.toHaveBeenCalled();
  });

  test("fitting names and alternate-name help preserve their distinct single/two-tap actions", async () => {
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(100);
    const view = setup();
    await view.tap();
    expect(view.buttonAction).toHaveBeenCalledOnce();
    expect(view.action).not.toHaveBeenCalled();
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    view.rerender(
      <table>
        <tbody>
          <tr onClick={view.rowAction}>
            <td>
              <button onClick={view.buttonAction}>
                <TableCellValue
                  text="Trail"
                  alternateText="Alternate trail name"
                  touchAction={{ key: "path:one", onActivate: view.action }}
                />
              </button>
            </td>
          </tr>
        </tbody>
      </table>,
    );
    await view.tap();
    expect(view.help()).toHaveClass("is-pinned");
    expect(view.action).not.toHaveBeenCalled();
    await view.tap();
    expect(view.action).toHaveBeenCalledOnce();
    expect(view.buttonAction).toHaveBeenCalledOnce();
  });

  test("genuine mouse and keyboard activation retain the owning button's action", async () => {
    const view = setup();
    await view.tap();
    await view.user.click(screen.getByRole("button"));
    expect(view.buttonAction).toHaveBeenCalledOnce();
    expect(view.help()).not.toHaveClass("is-pinned");
    await view.tap();
    act(() => screen.getByRole("button").focus());
    await view.user.keyboard("{Enter} ");
    expect(view.buttonAction).toHaveBeenCalledTimes(3);
    expect(view.action).not.toHaveBeenCalled();
  });

  test("transferring help ownership requires a fresh first tap, while same-key rerenders stay armed", async () => {
    const view = setup();
    render(
      <table>
        <tbody>
          <tr>
            <td>
              <TableCellValue text="Other trail" />
            </td>
          </tr>
        </tbody>
      </table>,
    );
    await view.tap();
    await view.user.pointer({
      keys: "[TouchA]",
      target: screen.getByText("Other trail", { selector: ".table-cell-value" }),
      coords: { clientX: 110, clientY: 110 },
    });
    expect(screen.getByRole("tooltip", { name: "Trail" })).not.toHaveClass("is-pinned");
    expect(screen.getByRole("tooltip", { name: "Other trail" })).toHaveClass("is-pinned");
    await view.tap();
    expect(view.action).not.toHaveBeenCalled();
    view.rerender(view.tree());
    await view.tap();
    expect(view.action).toHaveBeenCalledExactlyOnceWith("path:one");
    expect(view.buttonAction).not.toHaveBeenCalled();
    expect(view.rowAction).not.toHaveBeenCalled();
  });

  test("a compatibility click without a completed second press cannot activate", async () => {
    const view = setup();
    await view.tap();
    await view.press();
    fireEvent.click(view.value(), { clientX: 110, clientY: 110, detail: 2 });
    expect(view.action).not.toHaveBeenCalled();
    expect(view.buttonAction).not.toHaveBeenCalled();
    expect(view.rowAction).not.toHaveBeenCalled();
    expect(view.help()).not.toHaveClass("is-pinned");
  });

  test("replacing the owning button consumes a compatibility click retargeted into its replacement", async () => {
    const view = setup();
    await view.tap();
    await view.press();
    view.rerender(
      <section>
        <button onClick={view.buttonAction}>Replacement action</button>
      </section>,
    );
    await view.user.pointer({ keys: "[/TouchA]", target: screen.getByRole("button") });
    expect(view.action).not.toHaveBeenCalled();
    expect(view.buttonAction).not.toHaveBeenCalled();
    expect(view.rowAction).not.toHaveBeenCalled();
    expect(document.querySelector(".is-pinned")).not.toBeInTheDocument();
  });

  test.each(["hold", "context menu", "selection", "drag", "scroll", "pinch", "cancel"])(
    "%s during the second press preserves native behavior and cannot activate",
    async (reason) => {
      const view = setup();
      await view.tap();
      const down = vi.fn((event: Event) => expect(event.defaultPrevented).toBe(false));
      const up = vi.fn((event: Event) => expect(event.defaultPrevented).toBe(false));
      view.value().addEventListener("pointerdown", down);
      view.value().addEventListener("pointerup", up);
      await view.press();
      if (reason === "hold") {
        const started = performance.now();
        vi.spyOn(performance, "now").mockReturnValue(started + LONG_PRESS_DELAY);
      } else if (reason === "context menu") expect(fireEvent.contextMenu(view.value())).toBe(true);
      else if (reason === "selection") {
        const range = document.createRange();
        range.selectNodeContents(view.value());
        document.getSelection()!.removeAllRanges();
        document.getSelection()!.addRange(range);
        fireEvent(document, new Event("selectionchange"));
        expect(document.getSelection()!.toString()).toBe("Trail");
      } else if (reason === "drag")
        await view.user.pointer({
          pointerName: "TouchA",
          target: view.value(),
          coords: { clientX: 140, clientY: 110 },
        });
      else if (reason === "scroll") fireEvent.scroll(window);
      else if (reason === "pinch")
        await view.user.pointer({ keys: "[TouchB>]", target: view.value() });
      else fireEvent.pointerCancel(view.value());
      await view.release();
      if (reason === "pinch") await view.user.pointer("[/TouchB]");
      expect(down).toHaveBeenCalled();
      expect(up).toHaveBeenCalled();
      expect(view.help()).not.toHaveClass("is-pinned");
      expect(view.action).not.toHaveBeenCalled();
      expect(view.buttonAction).not.toHaveBeenCalled();
      expect(view.rowAction).not.toHaveBeenCalled();
    },
  );

  test.each(["identity", "content", "unhelped"])(
    "a recycled %s during the second press cannot act or rearm help",
    async (change) => {
      const view = setup();
      await view.tap();
      await view.press();
      if (change === "unhelped") {
        vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(100);
        view.rerender(view.tree("path:two", "New trail"));
      } else
        view.rerender(
          change === "identity" ? view.tree("path:two") : view.tree("path:one", "New trail"),
        );
      await view.release();
      expect(view.action).not.toHaveBeenCalled();
      expect(view.buttonAction).not.toHaveBeenCalled();
      expect(view.rowAction).not.toHaveBeenCalled();
      expect(document.querySelector(".is-pinned")).not.toBeInTheDocument();
      if (change !== "unhelped") {
        await view.tap();
        expect(view.help()).toHaveClass("is-pinned");
        expect(view.action).not.toHaveBeenCalled();
        await view.tap();
        expect(view.action).toHaveBeenCalledExactlyOnceWith(
          change === "identity" ? "path:two" : "path:one",
        );
      }
    },
  );

  test.each(["disabled", "aria-disabled", "inert", "hidden", "aria-hidden", "display"])(
    "a value made %s during the second press cannot activate",
    async (state) => {
      const view = setup();
      await view.tap();
      await view.press();
      const button = screen.getByRole("button");
      if (state === "display") button.style.display = "none";
      else button.setAttribute(state, state.startsWith("aria-") ? "true" : "");
      await view.release();
      // Native disabled buttons emit no compatibility click to dismiss their help.
      if (state !== "disabled") expect(view.help()).not.toHaveClass("is-pinned");
      expect(view.action).not.toHaveBeenCalled();
      expect(view.buttonAction).not.toHaveBeenCalled();
      expect(view.rowAction).not.toHaveBeenCalled();
    },
  );
});
