import type { BaseMapFamily, BaseMapsConfig, Preferences } from "../../common/api";

type MapAppearance = Preferences["theme"];

const RANGE_COLORS = ["#d95d0b", "#ed7d0c", "#f59e0b", "#f7b928", "#f9d64a", "#fff176"] as const;
const FOCUS_COLORS = ["#ff008c", "#ff5fb4", "#ff8bc8", "#ffaad2", "#ffc9e1", "#ffd8f0"] as const;
const PALETTES = {
  dark: { range: RANGE_COLORS, focused: FOCUS_COLORS },
  light: { range: [...RANGE_COLORS].reverse(), focused: [...FOCUS_COLORS].reverse() },
} as const;

export function coveragePalette(appearance: MapAppearance) {
  return PALETTES[appearance];
}

export function resolveBaseMapAppearance(
  family: BaseMapFamily | undefined,
  baseMaps: BaseMapsConfig,
  theme: MapAppearance,
): MapAppearance {
  if (!family) return theme;
  const selectedURL = family.styles[theme];
  // Fixed-style families can reuse either variant of a theme-following family.
  const appearances = new Set<MapAppearance>();
  for (const candidate of baseMaps.families) {
    if (candidate.styles.light === candidate.styles.dark) continue;
    for (const appearance of ["light", "dark"] as const)
      if (candidate.styles[appearance] === selectedURL) appearances.add(appearance);
  }
  if (appearances.size === 1) return appearances.values().next().value!;

  // Standalone fixed provider styles have no distinct configured variant to compare.
  let url: URL;
  try {
    url = new URL(selectedURL);
  } catch {
    return theme;
  }
  if (
    url.hostname === "api.maptiler.com" &&
    /^\/maps\/(outdoor|streets)-v\d+(-dark)?\/style\.json$/.test(url.pathname)
  )
    return /-dark\/style\.json$/.test(url.pathname) ? "dark" : "light";
  if (
    url.hostname === "tiles.stadiamaps.com" &&
    /^\/styles\/alidade_smooth(_dark)?\.json$/.test(url.pathname)
  )
    return url.pathname.endsWith("_dark.json") ? "dark" : "light";
  return theme;
}

export function coverageColorExpression(colors: readonly string[]) {
  return [
    "match",
    ["get", "countBucket"],
    1,
    colors[0],
    2,
    colors[1],
    3,
    colors[2],
    4,
    colors[3],
    5,
    colors[4],
    6,
    colors[5],
    colors[0],
  ] as never;
}
