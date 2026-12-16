import { fireEvent } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { allowsHover, beginsHover, installHoverInput } from "./hoverInput";

function pointer(type: string, pointerType: string, touchGenerated = false) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    pointerType: { value: pointerType },
    sourceCapabilities: { value: { firesTouchEvents: touchGenerated } },
  });
  document.dispatchEvent(event);
  return event;
}

test("touch disables hover and compatibility mouse events cannot restore it", () => {
  const dispose = installHoverInput();
  try {
    pointer("pointermove", "mouse");
    expect(allowsHover()).toBe(true);
    pointer("pointerdown", "touch");
    expect(allowsHover()).toBe(false);
    for (const type of ["mouseover", "mousemove", "mousedown", "mouseup", "click"])
      fireEvent(document, new MouseEvent(type, { bubbles: true }));
    pointer("pointerover", "mouse");
    pointer("pointermove", "mouse", true);
    expect(allowsHover()).toBe(false);
    pointer("pointermove", "mouse");
    expect(allowsHover()).toBe(true);
  } finally {
    dispose();
  }
});

test("a tablet's real mouse or trackpad works even when capability media report touch-only", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  const dispose = installHoverInput();
  try {
    expect(allowsHover()).toBe(false);
    pointer("pointermove", "mouse");
    expect(allowsHover()).toBe(true);
    pointer("pointerdown", "pen");
    expect(allowsHover()).toBe(false);
    pointer("pointerdown", "mouse");
    expect(allowsHover()).toBe(true);
  } finally {
    dispose();
    vi.unstubAllGlobals();
  }
});

test("the first real mouse motion can enter a hover target once, without reopening dismissed help on every move", () => {
  const dispose = installHoverInput(),
    entries: boolean[] = [];
  const observe = (event: Event) => entries.push(beginsHover(event));
  document.addEventListener("pointermove", observe);
  try {
    pointer("pointerdown", "touch");
    pointer("pointermove", "mouse");
    pointer("pointermove", "mouse");
    expect(entries).toEqual([true, false]);
  } finally {
    document.removeEventListener("pointermove", observe);
    dispose();
  }
});

test("hover tracking never consumes touch activation or keyboard navigation", () => {
  const dispose = installHoverInput(),
    action = vi.fn();
  const button = document.createElement("button");
  button.addEventListener("click", action);
  document.body.append(button);
  try {
    expect(pointer("pointerdown", "touch").defaultPrevented).toBe(false);
    button.click();
    fireEvent.keyDown(button, { key: "Tab" });
    expect(action).toHaveBeenCalledOnce();
    expect(allowsHover()).toBe(false);
  } finally {
    button.remove();
    dispose();
  }
});

test("window blur clears passive hover and disposal restores the previous state", () => {
  const previous = document.documentElement.dataset.hoverInput;
  const dispose = installHoverInput();
  pointer("pointermove", "mouse");
  fireEvent(window, new Event("blur"));
  expect(allowsHover()).toBe(false);
  dispose();
  expect(document.documentElement.dataset.hoverInput).toBe(previous);
  pointer("pointermove", "mouse");
  expect(document.documentElement.dataset.hoverInput).toBe(previous);
});
