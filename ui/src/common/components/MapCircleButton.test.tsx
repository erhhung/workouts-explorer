import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef, StrictMode } from "react";
import { beforeEach, expect, test, vi } from "vitest";
import { MapCircleButton } from "./MapCircleButton";

const buttonBounds = new DOMRect(100, 80, 44, 44),
  center = { clientX: 122, clientY: 102 };

beforeEach(() => {
  vi.spyOn(HTMLButtonElement.prototype, "getBoundingClientRect").mockReturnValue(buttonBounds);
  vi.spyOn(document, "elementFromPoint").mockImplementation(
    (x, y) =>
      [...document.querySelectorAll(".map-circle-button")].find((node) => {
        const bounds = node.getBoundingClientRect();
        return x >= bounds.left && x < bounds.right && y >= bounds.top && y < bounds.bottom;
      }) ?? null,
  );
});

function clickButton(target: HTMLElement, user = userEvent.setup()) {
  return user.pointer({ target, keys: "[MouseLeft]", coords: center });
}

function pointer(
  target: Element | Window | Document,
  type: string,
  values: Record<string, unknown> = {},
) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  for (const [key, value] of Object.entries({
    pointerId: 1,
    pointerType: "touch",
    button: 0,
    isPrimary: true,
    ...center,
    ...values,
  }))
    Object.defineProperty(event, key, { value });
  fireEvent(target, event);
  return event;
}

function performanceClock() {
  let now = 100;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  return { advance: (elapsed: number) => (now += elapsed) };
}

test("mouse and touch holds start immediately and restore on release, cancellation and lost capture", () => {
  const held = vi.fn(),
    view = render(<MapCircleButton symbol="route" aria-label="Isolate" onHoldChange={held} />),
    button = screen.getByRole("button");
  pointer(button, "pointerover", { pointerType: "mouse" });
  expect(button).toHaveAttribute("data-hovered", "true");
  pointer(button, "pointerdown", { pointerId: 1, pointerType: "mouse", button: 0 });
  expect(button).toHaveAttribute("data-pressed", "true");
  expect(held).toHaveBeenLastCalledWith(true);
  pointer(window, "pointerup", { pointerId: 1, pointerType: "mouse" });
  expect(button).toHaveAttribute("data-pressed", "false");
  expect(held).toHaveBeenLastCalledWith(false);
  pointer(button, "pointerdown", { pointerId: 2, pointerType: "touch", button: 0 });
  expect(button).toHaveAttribute("data-hovered", "false");
  expect(button).toHaveAttribute("data-pressed", "true");
  pointer(window, "pointercancel", { pointerId: 2 });
  expect(held).toHaveBeenLastCalledWith(false);
  pointer(button, "pointerdown", { pointerId: 3, pointerType: "touch", button: 0 });
  pointer(button, "lostpointercapture", { pointerId: 3 });
  expect(held).toHaveBeenLastCalledWith(false);
  pointer(button, "pointerdown", { pointerId: 4, pointerType: "touch", button: 0 });
  act(() => window.dispatchEvent(new Event("blur")));
  expect(held).toHaveBeenLastCalledWith(false);
  pointer(button, "pointerdown", { pointerId: 5, pointerType: "touch", button: 0 });
  view.unmount();
  expect(held).toHaveBeenLastCalledWith(false);
});
test("keyboard holds and disabling release ownership without changing zoom click semantics", () => {
  const held = vi.fn(),
    clicked = vi.fn(),
    view = render(<MapCircleButton symbol="route" aria-label="Isolate" onHoldChange={held} />),
    button = screen.getByRole("button");
  fireEvent.keyDown(button, { key: " " });
  expect(held).toHaveBeenLastCalledWith(true);
  fireEvent.keyUp(button, { key: " " });
  expect(held).toHaveBeenLastCalledWith(false);
  pointer(button, "pointerdown", { pointerId: 7, pointerType: "mouse", button: 0 });
  view.rerender(
    <MapCircleButton symbol="route" disabled aria-label="Isolate" onHoldChange={held} />,
  );
  expect(held).toHaveBeenLastCalledWith(false);
  view.rerender(<MapCircleButton symbol="zoom-in" aria-label="Zoom in" onClick={clicked} />);
  fireEvent.click(screen.getByRole("button"));
  expect(clicked).toHaveBeenCalledOnce();
});

test.each(["mouse", "touch"] as const)(
  "the location action activates once on a completed %s press rather than on hold",
  async (input) => {
    const clicked = vi.fn();
    render(
      <MapCircleButton
        symbol="location"
        aria-label="Center on current location"
        onClick={clicked}
      />,
    );
    const button = screen.getByRole("button", { name: "Center on current location" });
    const user = userEvent.setup();
    await user.pointer({
      target: button,
      keys: input === "touch" ? "[TouchA>]" : "[MouseLeft>]",
      coords: center,
    });
    expect(button).toHaveAttribute("data-pressed", "true");
    expect(clicked).not.toHaveBeenCalled();
    await user.pointer({
      target: button,
      keys: input === "touch" ? "[/TouchA]" : "[/MouseLeft]",
      coords: center,
    });
    expect(button).toHaveAttribute("data-pressed", "false");
    expect(button).not.toHaveAttribute("aria-pressed");
    expect(clicked).toHaveBeenCalledOnce();
    expect(button.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(button.querySelector("svg")).toHaveAttribute("focusable", "false");
  },
);

test("the location action has one keyboard stop, native Enter/Space activation and disabled semantics", async () => {
  const clicked = vi.fn();
  const content = (disabled = false) => (
    <>
      <MapCircleButton
        symbol="location"
        aria-label="Center on current location"
        disabled={disabled}
        onClick={clicked}
      />
      <button>Next map action</button>
    </>
  );
  const view = render(content());
  const button = screen.getByRole("button", { name: "Center on current location" });
  const user = userEvent.setup();
  await user.tab();
  expect(button).toHaveFocus();
  await user.keyboard("{Enter}");
  expect(clicked).toHaveBeenCalledOnce();
  await user.keyboard(" ");
  expect(clicked).toHaveBeenCalledTimes(2);
  expect(button).toHaveAttribute("data-pressed", "false");
  await user.tab();
  expect(screen.getByRole("button", { name: "Next map action" })).toHaveFocus();
  view.rerender(content(true));
  await clickButton(button, user);
  expect(button).toBeDisabled();
  expect(clicked).toHaveBeenCalledTimes(2);
  await user.tab({ shift: true });
  expect(button).not.toHaveFocus();
});

test.each(
  ["mouse", "touch", "pen"].flatMap((input) =>
    [1999, 2000, 7000].map((duration) => ({ input, duration })),
  ),
)("$input press held for $duration ms acts only on release", async ({ input, duration }) => {
  const clock = performanceClock(),
    clicked = vi.fn(),
    copied = vi.fn();
  render(<MapCircleButton symbol="location" onClick={clicked} onLongPress={copied} />);
  const button = screen.getByRole("button"),
    user = userEvent.setup(),
    keys = input === "mouse" ? "MouseLeft" : "TouchA";
  if (input === "pen") pointer(button, "pointerdown", { pointerType: "pen" });
  else await user.pointer({ target: button, keys: `[${keys}>]`, coords: center });
  clock.advance(duration);
  expect(copied).not.toHaveBeenCalled();
  expect(clicked).not.toHaveBeenCalled();
  expect(button).toHaveAttribute("data-pressed", "true");
  if (input === "pen") {
    pointer(button, "pointerup", { pointerType: "pen" });
    fireEvent.click(button, { detail: 1 });
  } else await user.pointer({ target: button, keys: `[/${keys}]`, coords: center });
  expect(button).toHaveAttribute("data-pressed", "false");
  expect(button).not.toHaveAttribute("aria-pressed");
  expect(copied).toHaveBeenCalledTimes(duration >= 2000 ? 1 : 0);
  expect(clicked).toHaveBeenCalledTimes(duration < 2000 ? 1 : 0);
});

test("long press runs synchronously on the captured release, never a timer, and consumes compatibility clicks", () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const clock = performanceClock(),
    clicked = vi.fn(),
    bubble = vi.fn(),
    parentClick = vi.fn();
  let releasing = false;
  const copied = vi.fn(() => {
    expect(releasing).toBe(true);
    expect(bubble).not.toHaveBeenCalled();
  });
  render(
    <div onClick={parentClick}>
      <MapCircleButton symbol="location" onClick={clicked} onLongPress={copied} />
    </div>,
  );
  const button = screen.getByRole("button"),
    capture = vi.spyOn(button, "setPointerCapture"),
    release = vi.spyOn(button, "releasePointerCapture").mockImplementation((id) => {
      pointer(button, "lostpointercapture", { pointerId: id });
    });
  pointer(button.querySelector("path")!, "pointerdown");
  expect(capture).toHaveBeenCalledWith(1);
  clock.advance(10000);
  act(() => vi.advanceTimersByTime(10000));
  expect(copied).not.toHaveBeenCalled();
  window.addEventListener("pointerup", bubble, { once: true });
  releasing = true;
  pointer(window, "pointerup");
  releasing = false;
  expect(release).toHaveBeenCalledWith(1);
  expect(copied).toHaveBeenCalledOnce();
  pointer(window, "pointerup");
  pointer(button, "lostpointercapture");
  expect(fireEvent.click(button, { detail: 1 })).toBe(false);
  expect(fireEvent.click(button, { detail: 1 })).toBe(false);
  expect(clicked).not.toHaveBeenCalled();
  expect(parentClick).not.toHaveBeenCalled();
  expect(copied).toHaveBeenCalledOnce();
  // Assistive/programmatic detail-zero clicks are independent of pointer compatibility clicks.
  fireEvent.click(button, { detail: 0 });
  expect(clicked).toHaveBeenCalledOnce();
});

test("uses the current callback and custom delay without cancelling a held gesture on rerender", () => {
  const clock = performanceClock(),
    first = vi.fn(),
    latest = vi.fn(),
    clicked = vi.fn(),
    ref = createRef<HTMLButtonElement>(),
    view = render(
      <MapCircleButton symbol="location" ref={ref} onClick={clicked} onLongPress={first} />,
    ),
    button = screen.getByRole("button");
  expect(ref.current).toBe(button);
  pointer(button, "pointerdown");
  clock.advance(499);
  view.rerender(
    <MapCircleButton
      symbol="location"
      ref={ref}
      onClick={clicked}
      onLongPress={latest}
      longPressDelay={500}
    />,
  );
  pointer(button, "pointerup");
  fireEvent.click(button, { detail: 1 });
  expect(clicked).toHaveBeenCalledOnce();
  pointer(button, "pointerdown");
  clock.advance(500);
  pointer(button, "pointerup");
  fireEvent.click(button, { detail: 1 });
  expect(first).not.toHaveBeenCalled();
  expect(latest).toHaveBeenCalledOnce();
  expect(clicked).toHaveBeenCalledOnce();
  view.unmount();
  expect(ref.current).toBeNull();
});

test.each(
  [100, 3000].flatMap((duration) =>
    [
      "movement",
      "release displacement",
      "pointercancel",
      "lost capture",
      "element blur",
      "window blur",
      "hidden document",
      "disabled",
      "removed callback",
    ].map((cancel) => ({ duration, cancel })),
  ),
)("$cancel cancels both tap and long press at $duration ms", async ({ duration, cancel }) => {
  const clock = performanceClock(),
    clicked = vi.fn(),
    copied = vi.fn();
  const content = (disabled = false, enabled = true) => (
    <MapCircleButton
      symbol="location"
      disabled={disabled}
      onClick={clicked}
      onLongPress={enabled ? copied : undefined}
    />
  );
  const view = render(content()),
    button = screen.getByRole("button");
  pointer(button, "pointerdown");
  clock.advance(duration);
  if (cancel === "movement") {
    pointer(window, "pointermove", { clientX: center.clientX + 9 });
    pointer(window, "pointermove", center);
  } else if (cancel === "release displacement") {
    pointer(window, "pointerup", { clientY: center.clientY + 9 });
  } else if (cancel === "pointercancel") pointer(window, "pointercancel");
  else if (cancel === "lost capture") pointer(button, "lostpointercapture");
  else if (cancel === "element blur") fireEvent.blur(button);
  else if (cancel === "window blur") fireEvent.blur(window);
  else if (cancel === "hidden document") {
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    fireEvent(document, new Event("visibilitychange"));
    hidden.mockReturnValue(false);
  } else if (cancel === "disabled") {
    view.rerender(content(true));
    view.rerender(content());
  } else {
    view.rerender(content(false, false));
    view.rerender(content());
  }
  pointer(window, "pointerup");
  fireEvent.click(button, { detail: 1 });
  expect(copied).not.toHaveBeenCalled();
  expect(clicked).not.toHaveBeenCalled();
  expect(button).toHaveAttribute("data-pressed", "false");
  await clickButton(button);
  expect(clicked).toHaveBeenCalledOnce();
  expect(copied).not.toHaveBeenCalled();
});

test("allows eight CSS pixels of drift inside the button, rejects release farther outside, and ignores unrelated capture loss", () => {
  const clock = performanceClock(),
    copied = vi.fn(),
    clicked = vi.fn();
  render(<MapCircleButton symbol="location" onClick={clicked} onLongPress={copied} />);
  const button = screen.getByRole("button");
  pointer(button, "pointerdown");
  pointer(button, "lostpointercapture", { pointerId: 99 });
  pointer(window, "pointermove", { clientX: center.clientX + 8 });
  clock.advance(2000);
  pointer(window, "pointerup", { clientX: center.clientX + 8 });
  expect(copied).toHaveBeenCalledOnce();
  pointer(button, "pointerdown");
  clock.advance(2000);
  pointer(window, "pointerup", { clientX: buttonBounds.right + 20 });
  fireEvent.click(button, { detail: 1 });
  expect(copied).toHaveBeenCalledOnce();
  expect(clicked).not.toHaveBeenCalled();
});

const edges = [
  {
    edge: "left",
    start: { ...center, clientX: buttonBounds.left + 0.5 },
    outside: { ...center, clientX: buttonBounds.left - 0.5 },
    inside: { ...center, clientX: buttonBounds.left + 0.25 },
  },
  {
    edge: "right",
    start: { ...center, clientX: buttonBounds.right - 0.5 },
    outside: { ...center, clientX: buttonBounds.right + 0.5 },
    inside: { ...center, clientX: buttonBounds.right - 0.25 },
  },
  {
    edge: "top",
    start: { ...center, clientY: buttonBounds.top + 0.5 },
    outside: { ...center, clientY: buttonBounds.top - 0.5 },
    inside: { ...center, clientY: buttonBounds.top + 0.25 },
  },
  {
    edge: "bottom",
    start: { ...center, clientY: buttonBounds.bottom - 0.5 },
    outside: { ...center, clientY: buttonBounds.bottom + 0.5 },
    inside: { ...center, clientY: buttonBounds.bottom - 0.25 },
  },
];

test.each(
  ["mouse", "touch"].flatMap((input) =>
    [1999, 2000].flatMap((duration) => edges.map((edge) => ({ input, duration, ...edge }))),
  ),
)(
  "$input release just past the $edge edge after $duration ms cancels, despite capture and only one pixel of drift",
  ({ input, duration, start, outside, inside }) => {
    const clock = performanceClock(),
      copied = vi.fn(),
      clicked = vi.fn();
    render(<MapCircleButton symbol="location" onLongPress={copied} onClick={clicked} />);
    const button = screen.getByRole("button"),
      hit = vi.spyOn(document, "elementFromPoint").mockReturnValue(button);
    pointer(button, "pointerdown", { pointerType: input, ...start });
    clock.advance(duration);
    // Capture keeps the event target on the button, with no intervening pointermove.
    pointer(button, "pointerup", { pointerType: input, ...outside });
    expect(fireEvent.click(button, { detail: 1 })).toBe(false);
    expect(copied).not.toHaveBeenCalled();
    expect(clicked).not.toHaveBeenCalled();
    expect(hit).not.toHaveBeenCalled();
    expect(button).toHaveAttribute("data-pressed", "false");

    // Independent short and long presses just inside that same edge still work.
    pointer(button, "pointerdown", { pointerType: input, pointerId: 2, ...start });
    pointer(button, "pointerup", { pointerType: input, pointerId: 2, ...inside });
    fireEvent.click(button, { detail: 1 });
    expect(clicked).toHaveBeenCalledOnce();
    expect(copied).not.toHaveBeenCalled();
    pointer(button, "pointerdown", { pointerType: input, pointerId: 3, ...start });
    clock.advance(2000);
    pointer(button, "pointerup", { pointerType: input, pointerId: 3, ...inside });
    fireEvent.click(button, { detail: 1 });
    expect(copied).toHaveBeenCalledOnce();
    expect(clicked).toHaveBeenCalledOnce();
    expect(hit).toHaveBeenLastCalledWith(inside.clientX, inside.clientY);
  },
);

test.each(
  ["mouse", "touch"].flatMap((input) => [1999, 2000].map((duration) => ({ input, duration }))),
)(
  "$input release after $duration ms under a modal cannot copy or recenter",
  ({ input, duration }) => {
    const clock = performanceClock(),
      copied = vi.fn(),
      clicked = vi.fn(),
      modalAction = vi.fn();
    const content = (overlay = false) => (
      <>
        <MapCircleButton
          symbol="location"
          aria-label="Location"
          onLongPress={copied}
          onClick={clicked}
        />
        {overlay && (
          <div role="dialog">
            <button onClick={modalAction}>Modal action</button>
          </div>
        )}
      </>
    );
    const view = render(content()),
      button = screen.getByRole("button", { name: "Location" }),
      hit = vi.spyOn(document, "elementFromPoint");
    pointer(button, "pointerdown", { pointerType: input });
    clock.advance(duration);
    view.rerender(content(true));
    const modalButton = screen.getByRole("button", { name: "Modal action" });
    hit.mockReturnValue(modalButton);
    pointer(button, "pointerup", { pointerType: input });
    fireEvent.click(button, { detail: 1 });
    expect(hit).toHaveBeenCalledWith(center.clientX, center.clientY);
    expect(copied).not.toHaveBeenCalled();
    expect(clicked).not.toHaveBeenCalled();
    fireEvent.click(modalButton, { detail: 1 });
    expect(modalAction).toHaveBeenCalledOnce();

    view.rerender(content());
    hit.mockReturnValue(button.querySelector("path"));
    pointer(button, "pointerdown", { pointerType: input });
    clock.advance(2000);
    pointer(button, "pointerup", { pointerType: input });
    fireEvent.click(button, { detail: 1 });
    expect(copied).toHaveBeenCalledOnce();
    expect(clicked).not.toHaveBeenCalled();
  },
);

test.each(
  ["mouse", "touch"].flatMap((input) => [1999, 2000].map((duration) => ({ input, duration }))),
)(
  "$input release after $duration ms with a null hit cancels despite valid bounds and capture",
  async ({ input, duration }) => {
    const clock = performanceClock(),
      copied = vi.fn(),
      clicked = vi.fn();
    render(<MapCircleButton symbol="location" onLongPress={copied} onClick={clicked} />);
    const button = screen.getByRole("button"),
      hit = vi.spyOn(document, "elementFromPoint").mockReturnValue(null);
    pointer(button, "pointerdown", { pointerType: input });
    clock.advance(duration);
    pointer(button, "pointerup", { pointerType: input });
    expect(hit).toHaveBeenCalledWith(center.clientX, center.clientY);
    expect(fireEvent.click(button, { detail: 1 })).toBe(false);
    expect(button).toHaveAttribute("data-pressed", "false");
    expect(copied).not.toHaveBeenCalled();
    expect(clicked).not.toHaveBeenCalled();

    hit.mockReturnValue(button.querySelector("path"));
    pointer(button, "pointerup", { pointerType: input });
    expect(fireEvent.click(button, { detail: 1 })).toBe(false);
    expect(copied).not.toHaveBeenCalled();
    await userEvent.setup().pointer({
      target: button,
      keys: input === "touch" ? "[TouchA]" : "[MouseLeft]",
      coords: center,
    });
    expect(clicked).toHaveBeenCalledOnce();
    pointer(button, "pointerdown", { pointerType: input, pointerId: 3 });
    clock.advance(2000);
    pointer(button, "pointerup", { pointerType: input, pointerId: 3 });
    fireEvent.click(button, { detail: 1 });
    expect(copied).toHaveBeenCalledOnce();
    expect(clicked).toHaveBeenCalledOnce();
  },
);

test("only an absent hit-test method permits geometry fallback, still rejecting an outside release", () => {
  const clock = performanceClock(),
    copied = vi.fn(),
    clicked = vi.fn();
  render(<MapCircleButton symbol="location" onLongPress={copied} onClick={clicked} />);
  const button = screen.getByRole("button"),
    descriptor = Object.getOwnPropertyDescriptor(document, "elementFromPoint")!;
  Object.defineProperty(document, "elementFromPoint", { ...descriptor, value: undefined });
  try {
    pointer(button, "pointerdown");
    clock.advance(2000);
    pointer(button, "pointerup");
    fireEvent.click(button, { detail: 1 });
    expect(copied).toHaveBeenCalledOnce();
    expect(clicked).not.toHaveBeenCalled();

    pointer(button, "pointerdown", { clientX: buttonBounds.right - 0.5 });
    clock.advance(2000);
    pointer(button, "pointerup", { clientX: buttonBounds.right + 0.5 });
    expect(fireEvent.click(button, { detail: 1 })).toBe(false);
    expect(copied).toHaveBeenCalledOnce();
    expect(clicked).not.toHaveBeenCalled();
  } finally {
    Object.defineProperty(document, "elementFromPoint", descriptor);
  }
});

test.each(["relocated", "zero area", "hidden", "inert", "display none", "visibility hidden"])(
  "%s button cannot complete a stationary release, and its next visible tap works",
  async (change) => {
    const clock = performanceClock(),
      copied = vi.fn(),
      clicked = vi.fn();
    render(<MapCircleButton symbol="location" onLongPress={copied} onClick={clicked} />);
    const button = screen.getByRole("button"),
      bounds = vi.spyOn(button, "getBoundingClientRect");
    pointer(button, "pointerdown");
    clock.advance(2000);
    if (change === "relocated") bounds.mockReturnValue(new DOMRect(200, 80, 44, 44));
    else if (change === "zero area") bounds.mockReturnValue(new DOMRect());
    else if (change === "hidden") button.hidden = true;
    else if (change === "inert") button.setAttribute("inert", "");
    else if (change === "display none") button.style.display = "none";
    else button.style.visibility = "hidden";
    pointer(button, "pointerup");
    fireEvent.click(button, { detail: 1 });
    expect(copied).not.toHaveBeenCalled();
    expect(clicked).not.toHaveBeenCalled();
    bounds.mockReturnValue(buttonBounds);
    button.hidden = false;
    button.removeAttribute("inert");
    button.style.display = "";
    button.style.visibility = "";
    await clickButton(button);
    expect(clicked).toHaveBeenCalledOnce();
    expect(copied).not.toHaveBeenCalled();
  },
);

test.each(["same button", "other control", "stopped outside control"])(
  "a second pointer on %s cancels ownership without consuming that control's action",
  (origin) => {
    const clock = performanceClock(),
      clicked = vi.fn(),
      copied = vi.fn(),
      other = vi.fn();
    render(
      <>
        <MapCircleButton
          symbol="location"
          aria-label="Location"
          onClick={clicked}
          onLongPress={copied}
        />
        <button
          onClick={other}
          onPointerDown={(event) => {
            if (origin === "stopped outside control") event.stopPropagation();
          }}
        >
          Other
        </button>
      </>,
    );
    const button = screen.getByRole("button", { name: "Location" }),
      outside = screen.getByRole("button", { name: "Other" });
    pointer(button, "pointerdown");
    clock.advance(3000);
    pointer(origin === "same button" ? button : outside, "pointerdown", {
      pointerId: 2,
      isPrimary: false,
    });
    pointer(window, "pointerup", { pointerId: 2, isPrimary: false });
    pointer(button, "pointerup");
    fireEvent.click(button, { detail: 1 });
    expect(copied).not.toHaveBeenCalled();
    expect(clicked).not.toHaveBeenCalled();
    fireEvent.click(outside, { detail: 1 });
    expect(other).toHaveBeenCalledOnce();
    pointer(button, "pointerdown", { pointerId: 3 });
    pointer(button, "pointerup", { pointerId: 3 });
    fireEvent.click(button, { detail: 1 });
    expect(clicked).toHaveBeenCalledOnce();
  },
);

test("rejects secondary pointers, nonprimary mouse buttons and presses that originate outside", () => {
  const clock = performanceClock(),
    copied = vi.fn();
  render(<MapCircleButton symbol="location" onLongPress={copied} />);
  const button = screen.getByRole("button");
  pointer(button, "pointerdown", { isPrimary: false });
  clock.advance(2000);
  pointer(button, "pointerup", { isPrimary: false });
  pointer(button, "pointerdown", { pointerType: "mouse", button: 2 });
  clock.advance(2000);
  pointer(button, "pointerup", { pointerType: "mouse", button: 2 });
  pointer(document.body, "pointerdown");
  clock.advance(2000);
  pointer(button, "pointerup");
  expect(copied).not.toHaveBeenCalled();
  expect(button).toHaveAttribute("data-pressed", "false");
});

test.each(["move", "release"])(
  "additional mouse buttons on %s cancel a pending primary press",
  (cancel) => {
    const clock = performanceClock(),
      copied = vi.fn(),
      clicked = vi.fn();
    render(<MapCircleButton symbol="location" onLongPress={copied} onClick={clicked} />);
    const button = screen.getByRole("button");
    pointer(button, "pointerdown", { pointerType: "mouse", buttons: 1 });
    clock.advance(3000);
    if (cancel === "move") {
      pointer(window, "pointermove", { pointerType: "mouse", buttons: 3 });
      pointer(button, "pointerup", { pointerType: "mouse", button: 0, buttons: 0 });
    } else pointer(button, "pointerup", { pointerType: "mouse", button: 2, buttons: 0 });
    fireEvent.click(button, { detail: 1 });
    expect(copied).not.toHaveBeenCalled();
    expect(clicked).not.toHaveBeenCalled();
  },
);

test.each(["remove and reattach", "unmount"])(
  "%s cancels without invoking the release action",
  async (cancel) => {
    const clock = performanceClock(),
      copied = vi.fn(),
      held = vi.fn(),
      view = render(
        <StrictMode>
          <MapCircleButton symbol="location" onHoldChange={held} onLongPress={copied} />
        </StrictMode>,
      ),
      button = screen.getByRole("button");
    pointer(button, "pointerdown");
    clock.advance(3000);
    if (cancel === "unmount") view.unmount();
    else {
      await act(async () => {
        button.remove();
        view.container.append(button);
      });
    }
    expect(held.mock.calls).toEqual([[true], [false]]);
    pointer(window, "pointerup");
    expect(copied).not.toHaveBeenCalled();
  },
);

test.each(
  [" ", "Enter"].flatMap((key) => [1999, 2000, 8000].map((duration) => ({ key, duration }))),
)(
  "$key held for $duration ms activates once on keyup, ignoring autorepeat",
  async ({ key, duration }) => {
    const clock = performanceClock(),
      clicked = vi.fn(),
      copied = vi.fn();
    render(
      <>
        <MapCircleButton
          symbol="location"
          aria-label="Location"
          onClick={clicked}
          onLongPress={copied}
        />
        <button>Next</button>
      </>,
    );
    const button = screen.getByRole("button", { name: "Location" }),
      user = userEvent.setup(),
      code = key === " " ? "Space" : "Enter";
    await user.tab();
    expect(button).toHaveFocus();
    await user.keyboard(`[${code}>3]`);
    clock.advance(duration);
    fireEvent.keyDown(button, { key, repeat: true });
    expect(copied).not.toHaveBeenCalled();
    expect(clicked).not.toHaveBeenCalled();
    expect(button).toHaveAttribute("data-pressed", "true");
    await user.keyboard(`[/${code}]`);
    expect(copied).toHaveBeenCalledTimes(duration >= 2000 ? 1 : 0);
    expect(clicked).toHaveBeenCalledTimes(duration < 2000 ? 1 : 0);
    expect(button).toHaveAttribute("data-pressed", "false");
    expect(button).not.toHaveAttribute("aria-pressed");
    if (duration >= 2000) {
      fireEvent.click(button, { detail: 0 });
      expect(clicked).not.toHaveBeenCalled();
    }
    await user.keyboard(`[${code}]`);
    expect(clicked).toHaveBeenCalledTimes(duration < 2000 ? 2 : 1);
    await user.tab();
    expect(screen.getByRole("button", { name: "Next" })).toHaveFocus();
  },
);

test.each([" ", "Enter"])(
  "%s callback runs in the synchronous keyup path with the current callback",
  (key) => {
    const clock = performanceClock(),
      first = vi.fn();
    let releasing = false;
    const latest = vi.fn(() => expect(releasing).toBe(true)),
      view = render(<MapCircleButton symbol="location" onLongPress={first} />),
      button = screen.getByRole("button");
    fireEvent.keyDown(button, { key });
    clock.advance(2000);
    view.rerender(<MapCircleButton symbol="location" onLongPress={latest} />);
    releasing = true;
    fireEvent.keyUp(button, { key });
    releasing = false;
    fireEvent.keyUp(button, { key });
    expect(latest).toHaveBeenCalledOnce();
    expect(first).not.toHaveBeenCalled();
  },
);

test.each(
  [" ", "Enter"].flatMap((key) =>
    ["blur", "window blur", "visibility", "disabled", "unmount", "other key", "pointer"].map(
      (cancel) => ({ key, cancel }),
    ),
  ),
)(
  "$cancel cancels held $key and does not suppress a later independent click",
  async ({ key, cancel }) => {
    const clock = performanceClock(),
      clicked = vi.fn(),
      copied = vi.fn();
    const content = (disabled = false) => (
      <MapCircleButton
        symbol="location"
        onClick={clicked}
        onLongPress={copied}
        disabled={disabled}
      />
    );
    const view = render(content()),
      button = screen.getByRole("button");
    fireEvent.keyDown(button, { key });
    clock.advance(3000);
    if (cancel === "blur") fireEvent.blur(button);
    else if (cancel === "window blur") fireEvent.blur(window);
    else if (cancel === "visibility") {
      const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
      fireEvent(document, new Event("visibilitychange"));
      hidden.mockReturnValue(false);
    } else if (cancel === "disabled") {
      view.rerender(content(true));
      view.rerender(content());
    } else if (cancel === "unmount") view.unmount();
    else if (cancel === "other key")
      fireEvent.keyDown(button, { key: key === " " ? "Enter" : " " });
    else {
      pointer(button, "pointerdown");
      pointer(button, "pointerup");
    }
    fireEvent.keyDown(button, { key, repeat: true });
    fireEvent.keyUp(button, { key });
    fireEvent.click(button, { detail: 0 });
    expect(clicked).not.toHaveBeenCalled();
    expect(copied).not.toHaveBeenCalled();
    if (cancel !== "unmount") {
      await clickButton(button);
      expect(clicked).toHaveBeenCalledOnce();
    }
  },
);

test("click suppression is local and a new pointer or keyboard gesture retires a missing compatibility click", async () => {
  const clock = performanceClock(),
    copied = vi.fn(),
    clicked = vi.fn(),
    zoom = vi.fn(),
    held = vi.fn();
  render(
    <>
      <MapCircleButton
        symbol="location"
        aria-label="Location"
        onLongPress={copied}
        onClick={clicked}
      />
      <MapCircleButton symbol="zoom-in" aria-label="Zoom" onClick={zoom} />
      <MapCircleButton symbol="route" aria-label="Route" onHoldChange={held} />
    </>,
  );
  const button = screen.getByRole("button", { name: "Location" }),
    zoomButton = screen.getByRole("button", { name: "Zoom" }),
    routeButton = screen.getByRole("button", { name: "Route" }),
    user = userEvent.setup();
  pointer(button, "pointerdown");
  clock.advance(2000);
  pointer(window, "pointerup");
  fireEvent.click(zoomButton, { detail: 1 });
  expect(zoom).toHaveBeenCalledOnce();
  await clickButton(button, user);
  expect(clicked).toHaveBeenCalledOnce();
  pointer(button, "pointerdown");
  clock.advance(2000);
  pointer(window, "pointerup");
  act(() => button.focus());
  await user.keyboard("{Enter}");
  expect(clicked).toHaveBeenCalledTimes(2);
  pointer(routeButton, "pointerdown");
  expect(held).toHaveBeenLastCalledWith(true);
  pointer(window, "pointermove", { clientX: center.clientX + 100 });
  expect(routeButton).toHaveAttribute("aria-pressed", "true");
  pointer(window, "pointerup", { clientX: center.clientX + 100 });
  expect(held).toHaveBeenLastCalledWith(false);
  act(() => zoomButton.focus());
  await user.keyboard("{Enter} ");
  expect(zoom).toHaveBeenCalledTimes(3);
  expect(copied).toHaveBeenCalledTimes(2);
});

test.each(["lost capture", "window pointercancel"])(
  "legacy route %s preserves an overlapping keyboard hold",
  (cancel) => {
    const first = vi.fn(),
      latest = vi.fn(),
      view = render(<MapCircleButton symbol="route" onHoldChange={first} />),
      button = screen.getByRole("button");
    expect(fireEvent.keyDown(button, { key: " " })).toBe(false);
    pointer(button, "pointerdown");
    view.rerender(<MapCircleButton symbol="route" onHoldChange={latest} />);
    if (cancel === "lost capture") pointer(button, "lostpointercapture");
    else pointer(window, "pointercancel");
    expect(first.mock.calls).toEqual([[true]]);
    expect(latest).not.toHaveBeenCalled();
    expect(button).toHaveAttribute("aria-pressed", "true");
    expect(fireEvent.keyUp(button, { key: " " })).toBe(false);
    expect(latest.mock.calls).toEqual([[false]]);
    pointer(button, "pointerdown");
    view.unmount();
    expect(latest.mock.calls).toEqual([[false], [true], [false]]);
  },
);

test("a key released outside its origin cancels and an outside gesture retires only the old click guard", async () => {
  const clock = performanceClock(),
    copied = vi.fn(),
    clicked = vi.fn(),
    outside = vi.fn();
  render(
    <>
      <MapCircleButton
        symbol="location"
        aria-label="Location"
        onLongPress={copied}
        onClick={clicked}
      />
      <button onClick={outside}>Other</button>
    </>,
  );
  const button = screen.getByRole("button", { name: "Location" }),
    other = screen.getByRole("button", { name: "Other" });
  fireEvent.keyDown(button, { key: " " });
  clock.advance(2000);
  fireEvent.keyUp(other, { key: " " });
  fireEvent.click(button, { detail: 0 });
  expect(copied).not.toHaveBeenCalled();
  expect(clicked).not.toHaveBeenCalled();
  await clickButton(other);
  expect(outside).toHaveBeenCalledOnce();
  fireEvent.click(button, { detail: 0 });
  expect(clicked).toHaveBeenCalledOnce();
});

test("only an opted-in held button prevents context menus and ordinary detail-zero clicks stay native", () => {
  const clicked = vi.fn(),
    copied = vi.fn(),
    view = render(<MapCircleButton symbol="location" onClick={clicked} onLongPress={copied} />),
    button = screen.getByRole("button");
  expect(fireEvent.contextMenu(button)).toBe(true);
  fireEvent.click(button, { detail: 0 });
  expect(clicked).toHaveBeenCalledOnce();
  pointer(button, "pointerdown");
  expect(fireEvent.contextMenu(button)).toBe(false);
  pointer(button, "pointerup");
  expect(fireEvent.contextMenu(button)).toBe(true);
  view.rerender(<MapCircleButton symbol="zoom-in" onClick={clicked} />);
  pointer(button, "pointerdown");
  expect(fireEvent.contextMenu(button)).toBe(true);
  expect(copied).not.toHaveBeenCalled();
});
