import assert from "node:assert/strict";
import { expect } from "@playwright/test";

export async function checkScrollHold(page, owner) {
  const session = await page.context().newCDPSession(page);
  const result = { emulatedWebKitFeature: true, cutoffMs: 250 };
  const box = await owner.boundingBox();
  assert.ok(box && box.height > 300);
  const x = box.x + box.width * 0.75,
    y = Math.min(box.y + box.height - 60, box.y + box.height * 0.75);
  const send = (type, clientY = y) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints:
        type === "touchEnd" || type === "touchCancel"
          ? []
          : [{ x, y: clientY, id: 1, radiusX: 3, radiusY: 3, force: 1 }],
    });
  const observe = () =>
    owner.evaluate((node) => {
      window.__scrollHoldObservation?.observer.disconnect();
      window.__scrollHoldObservation?.stop?.();
      const entries = [];
      const events = [];
      const record = (event) =>
        events.push({
          type: event.type,
          time: performance.now(),
          eventTime: event.timeStamp,
          pointer: event.pointerType,
          target: event.target?.tagName,
          cls: event.target?.className,
          points: [...(event.touches ?? [])].map((p) => [p.clientX, p.clientY]),
          selection: document.getSelection()?.isCollapsed,
          top: node.scrollTop,
          prevented: event.defaultPrevented,
        });
      const types = [
        "pointerdown",
        "touchstart",
        "touchmove",
        "touchend",
        "touchcancel",
        "contextmenu",
        "resize",
      ];
      types.forEach((type) =>
        window.addEventListener(type, record, { capture: true, passive: true }),
      );
      const observer = new MutationObserver(() =>
        entries.push({
          overflow: node.style.overflowY,
          top: node.scrollTop,
        }),
      );
      observer.observe(node, { attributes: true, attributeFilter: ["style"] });
      window.__scrollHoldObservation = {
        entries,
        events,
        observer,
        stop: () => types.forEach((type) => window.removeEventListener(type, record, true)),
      };
    });
  const position = () => owner.evaluate((node) => node.scrollTop);
  const reset = async () => {
    await send("touchStart");
    await send("touchCancel");
    await owner.evaluate((node) => {
      node.scrollTop = Math.min(500, (node.scrollHeight - node.clientHeight) / 3);
    });
    await page.waitForTimeout(50);
  };
  const drag = async () => {
    await send("touchStart");
    for (let step = 1; step <= 6; step++) {
      await send("touchMove", y - step * 24);
      await page.waitForTimeout(16);
    }
  };
  try {
    await reset();
    await observe();
    const initial = await position();
    await drag();
    await send("touchEnd");
    await expect
      .poll(() =>
        page.evaluate(() =>
          window.__scrollHoldObservation.events.some((event) => event.type === "touchend"),
        ),
      )
      .toBe(true);
    const released = await page.evaluate(
      () =>
        window.__scrollHoldObservation.events.findLast((event) => event.type === "touchend").top,
    );
    await page.waitForTimeout(140);
    const coast = await position();
    assert.ok(released > initial + 20, JSON.stringify({ initial, released }));
    assert.ok(
      coast > released + 3,
      JSON.stringify({
        released,
        coast,
        owner: await owner.evaluate((node) => ({
          extent: node.scrollHeight,
          height: node.clientHeight,
          box: node.getBoundingClientRect().toJSON(),
        })),
        events: await page.evaluate(() => window.__scrollHoldObservation.events),
      }),
    );
    assert.equal(
      await page.evaluate(() =>
        window.__scrollHoldObservation.entries.some((e) => e.overflow === "hidden"),
      ),
      false,
    );
    result.flick = { initial, released, coast };

    await reset();
    await observe();
    await drag();
    await page.waitForTimeout(300);
    await send("touchEnd");
    const held = await position();
    await page.waitForTimeout(300);
    const settled = await position();
    const entries = await page.evaluate(() => window.__scrollHoldObservation.entries);
    assert.ok(
      entries.some((entry) => entry.overflow === "hidden"),
      JSON.stringify({
        entries,
        events: await page.evaluate(() => window.__scrollHoldObservation.events),
      }),
    );
    await expect(owner).not.toHaveCSS("overflow-y", "hidden");
    assert.ok(Math.abs(settled - held) < 1.5, JSON.stringify({ held, settled }));
    result.held = { held, settled, observedBrake: true };
    return result;
  } finally {
    await page.evaluate(() => {
      window.__scrollHoldObservation?.observer.disconnect();
      window.__scrollHoldObservation?.stop?.();
      delete window.__scrollHoldObservation;
    });
    await session.detach();
  }
}

export async function checkArtifactChevrons(task) {
  const geometry = await task.locator(".artifact-trigger").evaluateAll((nodes) =>
    nodes.map((node) => {
      const svg = node.querySelector("svg"),
        rect = svg?.getBoundingClientRect(),
        heading = node.getBoundingClientRect(),
        marker = document.createElement("span");
      marker.style.color = "var(--accent)";
      node.append(marker);
      const accent = getComputedStyle(marker).color;
      marker.remove();
      return {
        label: node.innerText,
        width: rect?.width,
        height: rect?.height,
        headerHeight: heading.height,
        rightInset: rect && heading.right - rect.right,
        color: svg && getComputedStyle(svg).color,
        accent,
        open: svg?.classList.contains("is-open"),
        expanded: node.getAttribute("aria-expanded") === "true",
        path: svg?.querySelector("path")?.getAttribute("d"),
        ariaHidden: svg?.getAttribute("aria-hidden"),
      };
    }),
  );
  assert.equal(geometry.length, 3);
  for (const item of geometry) {
    assert.equal(item.width, 24);
    assert.equal(item.height, 24);
    assert.equal(item.headerHeight, 48);
    assert.equal(item.rightInset, 8);
    assert.equal(item.color, item.accent);
    assert.equal(item.open, item.expanded);
    assert.equal(item.path, "m5 9 7 7 7-7");
    assert.equal(item.ariaHidden, "true");
    assert.ok(!/[+-]/.test(item.label));
  }
  return geometry;
}
