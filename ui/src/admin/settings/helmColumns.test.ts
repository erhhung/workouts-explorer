import { expect, test, vi } from "vitest";
import { helmColumnWidths, measureHelmColumnContent } from "./helmColumns";
import type { HelmNode } from "./AdminHelmConfiguration";

test("wide Helm columns retain their existing flexible ratio and source width", () => {
  for (const available of [604, 749, 1125, 1800]) {
    const widths = helmColumnWidths(available, 16, 20);
    expect(widths.reduce((sum, width) => sum + width, 0)).toBeCloseTo(available);
    expect(widths[0]).toBeCloseTo(Math.max(256, (available - 40 - 116) / 2.15) + 20);
    expect(widths[2]).toBe(136);
  }
});

test("content measurement uses only flattened visible rows and caches each expanded set", () => {
  const tree = document.createElement("div");
  document.body.append(tree);
  const nodes: HelmNode[] = [
    {
      key: "group",
      path: "group",
      kind: "object",
      value: "2 keys",
      state: "default",
      redacted: false,
      children: [
        {
          key: "long",
          path: "group.long",
          kind: "scalar",
          value: "long-unwrapped-value",
          state: "default",
          redacted: false,
          children: [],
        },
        {
          key: "secret",
          path: "group.secret",
          kind: "scalar",
          value: "must-not-measure",
          state: "changed",
          redacted: true,
          children: [],
        },
      ],
    },
  ];
  const cache = new WeakMap(),
    samples: string[][] = [];
  const measure = vi
    .spyOn(HTMLElement.prototype, "getBoundingClientRect")
    .mockImplementation(function (this: HTMLElement) {
      const values = [...this.querySelectorAll("code")].map((node) => node.textContent ?? "");
      samples.push(values);
      return new DOMRect(
        0,
        0,
        values.includes("long-unwrapped-value") ? 600 : values.length ? 90 : 96,
        34,
      );
    });
  try {
    expect(measureHelmColumnContent(tree, nodes, cache)).toMatchObject({ value: 92, source: 96 });
    expect(samples[0]).toEqual(["2 keys"]);
    expect(tree.querySelector(".helm-column-width-probe")).toBeNull();
    expect(measureHelmColumnContent(tree, nodes, cache)).toMatchObject({ value: 92, source: 96 });
    expect(measure).toHaveBeenCalledTimes(2);
    const expanded = [nodes[0], ...nodes[0].children];
    expect(measureHelmColumnContent(tree, expanded, cache)).toMatchObject({
      value: 602,
      source: 96,
    });
    expect(samples[2]).toEqual(["2 keys", "long-unwrapped-value"]);
    expect(measureHelmColumnContent(tree, nodes, cache)).toMatchObject({ value: 92, source: 96 });
    expect(measure).toHaveBeenCalledTimes(4);
  } finally {
    measure.mockRestore();
    tree.remove();
  }
});

test("constrained Helm widths leave usable value space between the fixed columns", () => {
  for (const available of [220, 305, 374, 432, 560]) {
    const widths = helmColumnWidths(available, 16, 20);
    expect(widths[0]).toBeLessThanOrEqual(available / 2);
    expect(widths[1]).toBeGreaterThanOrEqual(192);
    expect(widths[2]).toBe(136);
    expect(available - widths[0]).toBeGreaterThanOrEqual(widths[2]);
    expect(available - widths[0] - widths[2]).toBeGreaterThan(0);
    expect(widths.reduce((sum, width) => sum + width, 0)).toBeGreaterThanOrEqual(available);
  }
});

test("Helm sizing respects root font size and measured cell insets", () => {
  const widths = helmColumnWidths(680, 20, 25);
  expect(widths).toEqual([255, 255, 170]);
});

test("long values create real overflow while both fixed columns leave a usable value viewport", () => {
  const widths = helmColumnWidths(749, 16, 20, 820, 112);
  expect(widths[0]).toBeCloseTo(276);
  expect(widths[1]).toBe(820);
  expect(widths[2]).toBe(112);
  expect(widths.reduce((sum, width) => sum + width, 0)).toBeCloseTo(1208);
  expect(749 - widths[0] - widths[2]).toBeCloseTo(361);
  const wide = helmColumnWidths(1800, 16, 20, 820, 112);
  expect(wide.reduce((sum, width) => sum + width, 0)).toBeCloseTo(1800);
  expect(wide[1]).toBeGreaterThanOrEqual(820);
  expect(wide[2]).toBe(112);
});

test("measured short values do not retain the fallback width or create an empty scroll tail", () => {
  const widths = helmColumnWidths(449, 16, 20, 90, 123);
  expect(widths.reduce((sum, width) => sum + width, 0)).toBeCloseTo(449);
  expect(widths[1]).toBeLessThan(192);
  expect(widths[1]).toBeGreaterThanOrEqual(90);
});
