import { expect, test } from "vitest";
import type { ConsistencyBucket } from "../../common/api";
import {
  CONSISTENCY_CHARTS,
  consistencyChartSlots,
  consistencyTitle,
  isPerfectConsistencyMonth,
} from "./consistency";
import { createConsistencyScrollGroup } from "./consistencyTimeline";

function pane(max = 1000) {
  const el = document.createElement("div");
  Object.defineProperties(el, {
    clientWidth: { value: 600, configurable: true },
    scrollWidth: { value: 600 + max, configurable: true },
  });
  return el;
}
test("locks wheel/drag/keyboard offsets without programmatic-scroll feedback and restores reopened charts", () => {
  const group = createConsistencyScrollGroup(),
    a = pane(),
    b = pane(),
    c = pane();
  group.register(a);
  group.register(b);
  const remove = group.register(c);
  group.reconcile();
  expect([a.scrollLeft, b.scrollLeft, c.scrollLeft]).toEqual([1000, 1000, 1000]);
  group.synchronize(a);
  group.synchronize(b);
  group.synchronize(c);
  a.scrollLeft = 350;
  group.synchronize(a);
  expect([a.scrollLeft, b.scrollLeft, c.scrollLeft]).toEqual([350, 350, 350]);
  group.synchronize(b);
  group.synchronize(c);
  expect(a.scrollLeft).toBe(350);
  remove();
  c.scrollLeft = 0;
  b.scrollLeft = 200;
  group.synchronize(b);
  group.register(c);
  group.reconcile();
  expect([a.scrollLeft, b.scrollLeft, c.scrollLeft]).toEqual([200, 200, 200]);
});
test("alignment padding preserves variable axis/grid origins and a shared end offset", () => {
  for (const count of [2, 156])
    for (const scroll of [0, 200, 1000]) {
      const axes = [19, 48, 82.5],
        maximum = Math.max(...axes),
        width = 1400,
        label = 56,
        positions = [];
      for (const axis of axes) {
        const lead = maximum - axis,
          slots = consistencyChartSlots(count, label, width - axis, scroll, lead);
        positions.push(axis + lead + slots.slot - scroll);
        const nativeMax = Math.max(
          0,
          Math.ceil((count - 1) * slots.slot + label + maximum - width),
        );
        expect(nativeMax).toBe(Math.max(0, Math.ceil((count - 1) * 68 + 56 + maximum - width)));
      }
      expect(new Set(positions).size).toBe(1);
    }
});
test("duplicate programmed scroll events cannot take ownership from native touch movement", () => {
  const group = createConsistencyScrollGroup(),
    a = pane(),
    b = pane(),
    c = pane();
  for (const element of [a, b, c]) group.register(element);
  group.reconcile();
  a.scrollLeft = 800;
  group.synchronize(a);
  group.synchronize(b);
  a.scrollLeft = 760;
  group.synchronize(b);
  group.synchronize(c);
  group.synchronize(c);
  expect(a.scrollLeft).toBe(760);
  group.synchronize(a);
  expect([a.scrollLeft, b.scrollLeft, c.scrollLeft]).toEqual([760, 760, 760]);
});
test("Safari elastic overscroll clamps peers without writing into the native source", () => {
  const group = createConsistencyScrollGroup(),
    a = pane(),
    b = pane();
  group.register(a);
  group.register(b);
  group.reconcile();
  a.scrollLeft = -35;
  group.synchronize(a);
  expect(a.scrollLeft).toBe(-35);
  expect(b.scrollLeft).toBe(0);
  group.synchronize(b);
  group.synchronize(b);
  expect(a.scrollLeft).toBe(-35);
  a.scrollLeft = 1040;
  group.synchronize(a);
  expect(a.scrollLeft).toBe(1040);
  expect(b.scrollLeft).toBe(1000);
  a.scrollLeft = 1000;
  group.synchronize(a);
  expect([a.scrollLeft, b.scrollLeft]).toEqual([1000, 1000]);
});
test("controlled panning prepares every visible viewport before exposing its new offset", () => {
  const events: string[] = [];
  const group = createConsistencyScrollGroup((update) => {
    events.push("batch");
    update();
  });
  const a = pane(),
    b = pane(),
    hidden = pane();
  Object.defineProperty(hidden, "clientWidth", { value: 0 });
  for (const [name, element] of [
    ["a", a],
    ["b", b],
    ["hidden", hidden],
  ] as const)
    group.register(element, (left) => () => {
      expect([a.scrollLeft, b.scrollLeft]).toEqual([1000, 1000]);
      expect(left).toBe(200);
      events.push(name);
    });
  group.reconcile();
  group.pan(a, 200);
  expect(events).toEqual(["batch", "a", "b"]);
  expect([a.scrollLeft, b.scrollLeft, hidden.scrollLeft]).toEqual([200, 200, 0]);
});
test("bar virtualization keeps a bounded viewport of runway on either side", () => {
  for (const width of [320, 600, 1000]) {
    const layout = consistencyChartSlots(1000, 64, width, 5000);
    const visible = Math.ceil(width / layout.slot);
    expect(layout.first).toBeLessThanOrEqual(Math.floor(5000 / layout.slot) - visible);
    expect(layout.last).toBeGreaterThanOrEqual(Math.ceil((5000 + width) / layout.slot) + visible);
    expect(layout.last - layout.first).toBeLessThanOrEqual(3 * visible + 3);
  }
});
test("drag updates reuse measured pane bounds instead of reading layout on every input", () => {
  const group = createConsistencyScrollGroup(),
    a = pane(),
    b = pane();
  let reads = 0;
  for (const element of [a, b])
    Object.defineProperties(element, {
      clientWidth: {
        configurable: true,
        get: () => {
          reads++;
          return 600;
        },
      },
      scrollWidth: {
        configurable: true,
        get: () => {
          reads++;
          return 1600;
        },
      },
    });
  group.register(a);
  group.register(b);
  group.reconcile();
  reads = 0;
  for (const left of [900, 800, 700, 600]) group.pan(a, left);
  group.synchronize(b);
  expect(reads).toBe(0);
  expect([a.scrollLeft, b.scrollLeft]).toEqual([600, 600]);
  group.reconcile();
  expect(reads).toBeGreaterThan(0);
});
test("awards only completed calendar months with leap and century rules", () => {
  for (const [date, days] of [
    ["2024-02-01", 29],
    ["2025-02-01", 28],
    ["2000-02-01", 29],
    ["2100-02-01", 28],
    ["2026-04-01", 30],
    ["2026-01-01", 31],
  ] as const) {
    const bucket = { bucketStart: date, activeDays: days } as ConsistencyBucket;
    expect(isPerfectConsistencyMonth(bucket, "month", CONSISTENCY_CHARTS[0])).toBe(true);
    expect(
      isPerfectConsistencyMonth(
        { ...bucket, activeDays: days - 1 },
        "month",
        CONSISTENCY_CHARTS[0],
      ),
    ).toBe(false);
    expect(isPerfectConsistencyMonth(bucket, "week", CONSISTENCY_CHARTS[0])).toBe(false);
    expect(isPerfectConsistencyMonth(bucket, "month", CONSISTENCY_CHARTS[1])).toBe(false);
  }
  expect(consistencyTitle(CONSISTENCY_CHARTS[4], "week")).toBe(
    "Longest duration per workout per week",
  );
});
