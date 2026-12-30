import { describe, expect, test } from "vitest";
import type { BaseMapFamily, BaseMapsConfig } from "../../common/api";
import {
  coverageColorExpression,
  coveragePalette,
  resolveBaseMapAppearance,
} from "./coveragePalette";

const adaptive: BaseMapFamily = {
  id: "adaptive",
  label: "Adaptive",
  styles: {
    light: "https://maps.example.test/a.json",
    dark: "https://maps.example.test/b.json",
  },
  attribution: { text: "Example map", links: [] },
  resourceOrigins: ["https://maps.example.test"],
};
const baseMaps: BaseMapsConfig = {
  families: [adaptive],
  fallbackFamilyId: adaptive.id,
  workoutTypeMappings: [],
};

describe("resolved Coverage appearance", () => {
  test.each(["light", "dark"] as const)("follows an adaptive family's %s variant", (theme) => {
    expect(resolveBaseMapAppearance(adaptive, baseMaps, theme)).toBe(theme);
  });

  test.each(["light", "dark"] as const)(
    "recognizes a fixed %s alias by URL rather than its label, ID or application chrome",
    (appearance) => {
      const fixed = {
        ...adaptive,
        id: "opaque",
        label: "Unrelated label",
        styles: { light: adaptive.styles[appearance], dark: adaptive.styles[appearance] },
      };
      const config = { ...baseMaps, families: [fixed, adaptive] };
      for (const theme of ["light", "dark"] as const)
        expect(resolveBaseMapAppearance(fixed, config, theme)).toBe(appearance);
    },
  );

  test.each([
    ["https://api.maptiler.com/maps/streets-v4/style.json?key=example", "light"],
    ["https://api.maptiler.com/maps/streets-v4-dark/style.json?key=example", "dark"],
    ["https://api.maptiler.com/maps/outdoor-v4/style.json?key=example", "light"],
    ["https://api.maptiler.com/maps/outdoor-v4-dark/style.json?key=example", "dark"],
    ["https://tiles.stadiamaps.com/styles/alidade_smooth.json", "light"],
    ["https://tiles.stadiamaps.com/styles/alidade_smooth_dark.json", "dark"],
  ] as const)("resolves standalone fixed provider style %s", (url, appearance) => {
    const fixed = { ...adaptive, styles: { light: url, dark: url } };
    const config = { ...baseMaps, families: [fixed] };
    for (const theme of ["light", "dark"] as const)
      expect(resolveBaseMapAppearance(fixed, config, theme)).toBe(appearance);
  });

  test("uses the theme for absent families and opaque fixed styles with no known variant", () => {
    const fixed = {
      ...adaptive,
      styles: { light: adaptive.styles.light, dark: adaptive.styles.light },
    };
    for (const theme of ["light", "dark"] as const) {
      expect(resolveBaseMapAppearance(undefined, baseMaps, theme)).toBe(theme);
      expect(resolveBaseMapAppearance(fixed, { ...baseMaps, families: [fixed] }, theme)).toBe(
        theme,
      );
    }
  });

  test.each(["/styles/custom.json", "opaque-style"])(
    "does not fail appearance resolution for an opaque non-absolute style %s",
    (url) => {
      const fixed = { ...adaptive, styles: { light: url, dark: url } };
      for (const theme of ["light", "dark"] as const)
        expect(resolveBaseMapAppearance(fixed, { ...baseMaps, families: [fixed] }, theme)).toBe(
          theme,
        );
    },
  );
});

describe("Coverage palette ordering", () => {
  test("reverses both existing sequences for light maps without mutating the dark palettes", () => {
    const dark = coveragePalette("dark");
    const before = structuredClone(dark);
    const light = coveragePalette("light");
    expect(dark).toEqual({
      range: ["#d95d0b", "#ed7d0c", "#f59e0b", "#f7b928", "#f9d64a", "#fff176"],
      focused: ["#ff008c", "#ff5fb4", "#ff8bc8", "#ffaad2", "#ffc9e1", "#ffd8f0"],
    });
    expect(light.range).toEqual([...before.range].reverse());
    expect(light.focused).toEqual([...before.focused].reverse());
    expect(light.range).not.toBe(dark.range);
    expect(light.focused).not.toBe(dark.focused);
    expect(coveragePalette("dark")).toEqual(before);
  });

  test.each(["light", "dark"] as const)(
    "consumes server countBucket values without recalculating thresholds on %s maps",
    (appearance) => {
      for (const colors of Object.values(coveragePalette(appearance))) {
        const expression = coverageColorExpression(colors) as unknown as unknown[];
        expect(expression.slice(0, 2)).toEqual(["match", ["get", "countBucket"]]);
        expect(expression).toHaveLength(15);
        expect(
          expression.filter((_, index) => index >= 2 && index < 14 && index % 2 === 0),
        ).toEqual([1, 2, 3, 4, 5, 6]);
        expect(expression.at(-1)).toBe(colors[0]);
      }
    },
  );
});
