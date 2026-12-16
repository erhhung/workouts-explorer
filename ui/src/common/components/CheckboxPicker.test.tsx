import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { CheckboxPickerOptions } from "./CheckboxPicker";

const options = [
  { id: "climb", displayName: "Climbing" },
  { id: "strength", displayName: "Functional Strength Training" },
  { id: "hike", displayName: "Hiking" },
];
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function setup() {
  const changed = vi.fn();
  function Picker() {
    const [checked, setChecked] = useState<string[]>([]);
    return (
      <CheckboxPickerOptions
        options={options}
        checked={checked}
        onChange={(next) => {
          changed(next);
          setChecked(next);
        }}
      />
    );
  }
  const view = render(<Picker />);
  const inputs = screen.getAllByRole<HTMLInputElement>("checkbox");
  inputs.forEach((input, index) => {
    vi.spyOn(input.closest("label")!, "getBoundingClientRect").mockReturnValue({
      x: 89,
      y: 618 + index * 44,
      width: 256,
      height: 44,
      left: 89,
      right: 345,
      top: 618 + index * 44,
      bottom: 662 + index * 44,
      toJSON: () => {},
    });
  });
  const point = (target: Element, type: string, index: number, extra: object = {}) => {
    const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
      pointerId: index + 1,
      pointerType: "touch",
      isPrimary: true,
      clientX: 285,
      clientY: 640 + index * 44,
      ...extra,
    });
    fireEvent(target, event);
    return event;
  };
  const tap = (index: number, extra: object = {}) => {
    point(inputs[index], "pointerdown", index, extra);
    point(inputs[index], "pointerup", index, extra);
  };
  return { ...view, inputs, changed, point, tap };
}

describe("checkbox picker touch ownership", () => {
  test.each(["touch", "pen"])(
    "rapid %s taps ignore a click retargeted to the previous option",
    (pointerType) => {
      const { inputs, changed, tap } = setup();
      tap(0, { pointerType });
      fireEvent.click(inputs[0], { detail: 1, clientX: 285, clientY: 640 });
      expect(inputs[0]).toBeChecked();
      tap(1, { pointerType });
      fireEvent.click(inputs[0], { detail: 2, clientX: 285, clientY: 640 });
      expect(inputs[0]).toBeChecked();
      expect(inputs[1]).toBeChecked();
      expect(changed.mock.calls.map(([ids]) => ids)).toEqual([["climb"], ["climb", "strength"]]);
      tap(1, { pointerType });
      fireEvent.click(inputs[1], { detail: 2 });
      expect(inputs[1]).not.toBeChecked();
      expect(changed).toHaveBeenCalledTimes(3);
    },
  );

  test.each(["move", "release", "cancel", "second pointer", "blur", "context menu"])(
    "%s cancels touch activation without taking over native scrolling",
    (kind) => {
      const { inputs, changed, point } = setup();
      expect(point(inputs[0], "pointerdown", 0).defaultPrevented).toBe(false);
      if (kind === "move")
        expect(point(inputs[0], "pointermove", 0, { clientX: 310 }).defaultPrevented).toBe(false);
      if (kind === "cancel") point(inputs[0], "pointercancel", 0);
      if (kind === "second pointer") point(inputs[1], "pointerdown", 1, { isPrimary: false });
      if (kind === "blur") fireEvent(window, new Event("blur"));
      if (kind === "context menu") fireEvent.contextMenu(inputs[0]);
      point(inputs[0], "pointerup", 0, kind === "release" ? { clientY: 700 } : {});
      fireEvent.click(inputs[0], { detail: 1 });
      expect(inputs[0]).not.toBeChecked();
      expect(changed).not.toHaveBeenCalled();
    },
  );

  test("element blur does not cancel the next option's press; keyboard and real mouse remain native", async () => {
    const { inputs, point, tap } = setup();
    tap(0);
    point(inputs[1], "pointerdown", 1);
    fireEvent.blur(inputs[0]);
    point(inputs[1], "pointerup", 1);
    fireEvent.click(inputs[0], { detail: 2 });
    expect(inputs[0]).toBeChecked();
    expect(inputs[1]).toBeChecked();
    inputs[1].focus();
    await userEvent.keyboard(" ");
    expect(inputs[1]).not.toBeChecked();
    await userEvent.click(inputs[2]);
    expect(inputs[2]).toBeChecked();
    await userEvent.dblClick(inputs[2]);
    expect(inputs[2]).toBeChecked();
  });

  test("a gap touch cannot activate an old option, and detached options cannot complete a press", () => {
    const { inputs, changed, point, container, unmount } = setup();
    point(container.querySelector(".checkbox-picker-options")!, "pointerdown", 0);
    point(container.querySelector(".checkbox-picker-options")!, "pointerup", 0);
    fireEvent.click(inputs[0], { detail: 2 });
    expect(changed).not.toHaveBeenCalled();
    point(inputs[0], "pointerdown", 0);
    act(() => inputs[0].closest("label")!.remove());
    point(window.document.body, "pointerup", 0);
    expect(changed).not.toHaveBeenCalled();
    unmount();
  });
});
