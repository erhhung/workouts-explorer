export type TableColumnPins = { left?: readonly number[]; right?: readonly number[] };
export type TableColumnOptions = {
  pinnedColumns?: TableColumnPins;
  fitContentColumns?: boolean | readonly number[];
  fixedColumnWidths?:
    | Readonly<Record<number, number | string>>
    | ((context: TableColumnSizingContext) => Readonly<Record<number, number | string>>);
};

export type TableColumnSizingContext = {
  availableWidth: number;
  frameWidth: number;
  rootFontSize: number;
  minimumWidths?: readonly number[];
};

export function fitColumnWidths(
  available: number,
  preferred: readonly number[],
  minimum: readonly number[],
  fixed: ReadonlySet<number> = new Set(),
) {
  const widths = preferred.map((value, index) => Math.max(value, minimum[index] ?? 0));
  const floor = minimum.reduce((sum, value) => sum + value, 0);
  const target = Math.max(available, floor);
  const total = widths.reduce((sum, value) => sum + value, 0);
  if (total > target) {
    const room = widths.map((value, index) => (fixed.has(index) ? 0 : value - minimum[index]));
    const capacity = room.reduce((sum, value) => sum + value, 0);
    const reduction = Math.min(total - target, capacity);
    if (capacity)
      widths.forEach((value, index) => {
        widths[index] = value - (reduction * room[index]) / capacity;
      });
  } else if (total < target) {
    const flex = widths.map((_, index) => index).filter((index) => !fixed.has(index));
    if (flex.length) for (const index of flex) widths[index] += (target - total) / flex.length;
  }
  return widths;
}

export function pinnedColumnOffsets(widths: readonly number[], pins: TableColumnPins) {
  const left = [...new Set(pins.left ?? [])]
    .filter((index) => index >= 0 && index < widths.length)
    .sort((a, b) => a - b);
  const right = [...new Set(pins.right ?? [])]
    .filter((index) => index >= 0 && index < widths.length && !left.includes(index))
    .sort((a, b) => b - a);
  const result = new Map<number, { side: "left" | "right"; offset: number; edge: boolean }>();
  for (const [side, indices] of [
    ["left", left],
    ["right", right],
  ] as const) {
    let offset = 0;
    indices.forEach((index, position) => {
      result.set(index, { side, offset, edge: position === indices.length - 1 });
      offset += widths[index];
    });
  }
  return result;
}
