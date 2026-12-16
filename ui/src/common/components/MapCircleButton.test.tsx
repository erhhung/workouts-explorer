import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { MapCircleButton } from "./MapCircleButton";

function pointer(target: HTMLElement | Window, type: string, values: Record<string, unknown>) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  for (const [key, value] of Object.entries(values)) Object.defineProperty(event, key, { value });
  fireEvent(target, event);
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
