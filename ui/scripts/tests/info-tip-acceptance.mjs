import assert from "node:assert/strict";
import { expect } from "@playwright/test";

export async function checkInfoTipPlacement(page, button, touch, dialog) {
  await button.scrollIntoViewIfNeeded();
  if (touch) await button.tap();
  else {
    await button.hover();
    await expect(
      page.locator(`[id="${await button.getAttribute("aria-describedby")}"]`),
    ).toBeVisible();
    await button.click();
  }
  await expect(button).toHaveAttribute("aria-expanded", "true");
  const bubble = page.locator(`[id="${await button.getAttribute("aria-describedby")}"]`);
  await expect(bubble).toBeVisible();
  const measure = () =>
    button.evaluate((node) => {
      const anchor = node.getBoundingClientRect(),
        tooltip = document.getElementById(node.getAttribute("aria-describedby")),
        box = tooltip.getBoundingClientRect(),
        root = getComputedStyle(document.documentElement),
        value = root.getPropertyValue("--cursor-tooltip-gap").trim(),
        gap = (parseFloat(value) || 1.5) * (value.endsWith("px") ? 1 : parseFloat(root.fontSize)),
        middle = anchor.top + anchor.height / 2;
      return {
        anchor: anchor.toJSON(),
        bubble: box.toJSON(),
        expectedGap: gap,
        gap: box.bottom <= middle ? middle - box.bottom : box.top - middle,
        width: innerWidth,
        height: innerHeight,
      };
    });
  await expect
    .poll(async () => Math.abs((await measure()).gap - (await measure()).expectedGap))
    .toBeLessThan(1);
  const initial = await measure();
  assert.ok(initial.bubble.left >= 7.5 && initial.bubble.right <= initial.width - 7.5);
  assert.ok(initial.bubble.top >= 7.5 && initial.bubble.bottom <= initial.height - 7.5);
  let translated;
  if (dialog) {
    const original = await dialog.evaluate((node) => ({
      value: node.style.getPropertyValue("translate"),
      priority: node.style.getPropertyPriority("translate"),
    }));
    await dialog.evaluate((node) => node.style.setProperty("translate", "0 29px"));
    try {
      await expect
        .poll(async () => Math.abs((await measure()).bubble.top - initial.bubble.top - 29))
        .toBeLessThan(1);
      translated = await measure();
      assert.ok(Math.abs(translated.gap - translated.expectedGap) < 1);
    } finally {
      await dialog.evaluate((node, original) => {
        if (original.value) node.style.setProperty("translate", original.value, original.priority);
        else node.style.removeProperty("translate");
      }, original);
    }
    await expect
      .poll(async () => Math.abs((await measure()).bubble.top - initial.bubble.top))
      .toBeLessThan(1);
  }
  await button.press("Escape");
  await expect(bubble).not.toBeVisible();
  return { input: touch ? "touch" : "mouse", initial, translated };
}
