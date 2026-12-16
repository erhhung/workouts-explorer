import assert from "node:assert/strict";
import { expect } from "@playwright/test";

export async function checkCheckboxPickerTouch(page, picker, touch) {
  const boxes = picker.getByRole("checkbox");
  const states = () => boxes.evaluateAll((nodes) => nodes.map((node) => node.checked));
  const initial = await states();
  assert.ok(initial.length >= 2);
  const expected = [...initial],
    count = Math.min(initial.length, 3);
  let previous = 0;
  for (const index of [...Array(count).keys(), ...Array(count).keys()]) {
    await picker.evaluate(
      (node, { index, previous }) => {
        const inputs = node.querySelectorAll('input[type="checkbox"]'),
          input = inputs[index],
          box = input.closest("label").getBoundingClientRect(),
          old = inputs[previous],
          oldBox = old.closest("label").getBoundingClientRect();
        for (const type of ["pointerdown", "pointerup"])
          input.dispatchEvent(
            new PointerEvent(type, {
              bubbles: true,
              cancelable: true,
              pointerId: index + 20,
              pointerType: "touch",
              isPrimary: true,
              clientX: box.x + box.width / 2,
              clientY: box.y + box.height / 2,
            }),
          );
        // Native Simulator capture: Safari sends the second click to the preceding option/coordinates.
        old.dispatchEvent(
          new MouseEvent("click", {
            bubbles: true,
            cancelable: true,
            detail: 2,
            clientX: oldBox.x + oldBox.width / 2,
            clientY: oldBox.y + oldBox.height / 2,
          }),
        );
      },
      { index, previous },
    );
    expected[index] = !expected[index];
    await expect.poll(states).toEqual(expected);
    previous = index;
  }
  const first = boxes.first();
  await first.click();
  expected[0] = !expected[0];
  await expect.poll(states).toEqual(expected);
  await first.press("Space");
  expected[0] = !expected[0];
  await expect.poll(states).toEqual(expected);
  if (touch) {
    await first.tap();
    expected[0] = !expected[0];
    await expect.poll(states).toEqual(expected);
    await first.tap();
    expected[0] = !expected[0];
    await expect.poll(states).toEqual(expected);
  }
  assert.deepEqual(await states(), initial, "The exercise restores the initial draft selections");
}
