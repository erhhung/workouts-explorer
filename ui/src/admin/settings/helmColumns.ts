import { fitColumnWidths } from "../../common/tableColumns";
import type { HelmNode } from "./AdminHelmConfiguration";

export const helmStateNames = {
  changed: "Override",
  explicit: "Override=default",
  default: "Chart default",
} as const;

export function helmColumnWidths(
  available: number,
  rem: number,
  inset: number,
  valueMinimum = 0,
  sourceMinimum = 7.25 * rem + inset,
) {
  const value = valueMinimum > 0 ? valueMinimum : 12 * rem,
    source = Math.max(0, sourceMinimum - inset),
    fullKey = 16 * rem,
    constrained = available < fullKey + value + source + 2 * inset,
    key = constrained
      ? Math.max(0, Math.min(fullKey, Math.floor((available - source - inset) / 2) - inset))
      : fullKey,
    minimum = [key + inset, value, source + inset],
    sheet = Math.max(
      available,
      minimum.reduce((sum, width) => sum + width, 0),
    ),
    pair = sheet - source - 2 * inset,
    // Preserve the existing 1fr / 1.15fr wide-layout split.
    preferredKey = Math.max(key, pair / 2.15);
  return fitColumnWidths(
    sheet,
    [preferredKey + inset, Math.max(value, pair - preferredKey), source + inset],
    minimum,
    new Set([2]),
  );
}

export type HelmValueMeasurements = WeakMap<
  HelmNode[],
  { font: string; value: number; source: number }
>;

export function measureHelmColumnContent(
  tree: HTMLElement,
  nodes: HelmNode[],
  cache: HelmValueMeasurements,
) {
  const probe = document.createElement("div");
  probe.className = "helm-tree-row helm-column-width-probe";
  probe.setAttribute("aria-hidden", "true");
  probe.inert = true;
  const cell = (text: string, summary = false) => {
    const outer = document.createElement("div"),
      value = document.createElement("span"),
      code = document.createElement("code");
    outer.className = "helm-value-cell";
    value.className = `helm-value${summary ? " helm-value--summary" : ""}`;
    code.textContent = text;
    value.append(code);
    outer.append(value);
    return outer;
  };
  probe.append(cell(""));
  const sourceProbe = probe.cloneNode(false) as HTMLDivElement;
  for (const label of Object.values(helmStateNames)) {
    const source = document.createElement("span");
    source.className = "helm-source";
    source.textContent = label;
    sourceProbe.append(source);
  }
  tree.append(probe, sourceProbe);
  try {
    const font = [
      getComputedStyle(probe).font,
      getComputedStyle(probe).letterSpacing,
      getComputedStyle(probe.firstElementChild!).padding,
      getComputedStyle(probe.firstElementChild!.firstElementChild!).padding,
      getComputedStyle(sourceProbe.firstElementChild!).font,
      getComputedStyle(sourceProbe.firstElementChild!).padding,
    ].join("|");
    const previous = cache.get(nodes);
    if (previous?.font === font) return previous;
    const samples = new Set<string>(),
      fragment = document.createDocumentFragment();
    for (const node of nodes) {
      if (node.redacted) continue;
      const signature = node.kind + ":" + node.value;
      if (!samples.has(signature)) {
        samples.add(signature);
        fragment.append(cell(node.value, node.kind !== "scalar"));
      }
    }
    probe.replaceChildren(fragment);
    const result = {
      font,
      value: Math.ceil(probe.getBoundingClientRect().width + 2),
      source: Math.ceil(sourceProbe.getBoundingClientRect().width),
    };
    cache.set(nodes, result);
    return result;
  } finally {
    probe.remove();
    sourceProbe.remove();
  }
}
