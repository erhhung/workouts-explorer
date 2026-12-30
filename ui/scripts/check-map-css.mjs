import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import postcss from "postcss";
import { readApplicationStyles } from "./ui-source.mjs";

const css = readApplicationStyles().replace(/\s+/g, " ");
const mapHost = /\.map-stage\s*>\s*\.map-canvas\.maplibregl-map\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";

if (
  !/\.table-cell-help\.tooltip,\s*\.table-cell-help > \.tooltip-trigger\s*\{[^}]*display:\s*block[^}]*width:\s*100%[^}]*min-width:\s*0[^}]*max-width:\s*100%/.test(
    css,
  ) ||
  !/\.tooltip-content--single-line\s*\{[^}]*max-width:\s*none[^}]*white-space:\s*nowrap/.test(css)
)
  throw new Error(
    "Truncated Road Coverage values need bounded triggers and full single-line tooltips",
  );

if (
  !/\.table-cell-value\s*\{[^}]*display:\s*block[^}]*width:\s*100%[^}]*min-width:\s*0[^}]*max-width:\s*100%[^}]*overflow:\s*hidden[^}]*text-overflow:\s*ellipsis[^}]*white-space:\s*nowrap/.test(
    css,
  ) ||
  !/\.table-cell-link\s*\{[^}]*display:\s*block[^}]*width:\s*100%[^}]*min-width:\s*0[^}]*max-width:\s*100%[^}]*padding:\s*var\(--space-3\)/.test(
    css,
  ) ||
  !/\.data-table td\.table-action-cell\s*\{[^}]*padding:\s*0/.test(css)
)
  throw new Error("Road Coverage values must truncate within the padded column content area");

for (const declaration of ["position: absolute", "inset: 0", "width: 100%", "height: 100%"])
  if (!mapHost.includes(declaration))
    throw new Error(`Map host must declare ${declaration} with greater specificity than MapLibre`);

if (!/\.map-stage\s*\{[^}]*position:\s*relative/.test(css))
  throw new Error("Map overlays must be positioned relative to the map stage");
for (const [, declarations] of css.matchAll(
  /(?:\.map-stage|\.map-stage\s*>\s*\.map-canvas\.maplibregl-map)\s*\{([^}]*)\}/g,
))
  if (
    /(?:^|;)\s*z-index:\s*(?!auto\s*(?:;|$))/.test(declarations) ||
    /(?:^|;)\s*(?:isolation|transform|translate|rotate|scale|filter|backdrop-filter|perspective|contain|will-change|opacity):/.test(
      declarations,
    )
  )
    throw new Error(
      "Map stage and canvas host must not trap popup stacking below sibling overlays",
    );

if (
  !/\.map-page\s*\{[^}]*height:\s*calc\(100dvh\s*-\s*4\.75rem\)[^}]*min-height:\s*0[^}]*overflow:\s*hidden/.test(
    css,
  )
)
  throw new Error(
    "Desktop Map must stay viewport-bound so the route sidebar scrolls independently",
  );
if (!/\.map-stage\s*\{[^}]*height:\s*100%[^}]*min-height:\s*0/.test(css))
  throw new Error("Desktop map stage must fill the viewport-bound Map row");
if (
  !/\.primary:disabled,\s*\.secondary:disabled\s*\{[^}]*background:\s*var\(--surface-soft\)[^}]*cursor:\s*not-allowed/.test(
    css,
  )
)
  throw new Error(
    "Shared disabled buttons must use the neutral destructive-confirmation treatment",
  );
if (/\.coverage-button/.test(css))
  throw new Error("Unimplemented Coverage controls must not ship in Map CSS");
if (!/\.coverage-route-status\s*\{[^}]*border-radius:\s*50%/.test(css))
  throw new Error("Every Coverage readiness indicator must share a circular frame");
if (
  !/\.tooltip-content--portal\s*\{[^}]*position:\s*fixed[^}]*z-index:\s*\d+[^}]*bottom:\s*auto/.test(
    css,
  ) ||
  !/\.tooltip-content--portal\.is-open\s*\{[^}]*visibility:\s*visible[^}]*transition-delay:\s*750ms/.test(
    css,
  )
)
  throw new Error("Portaled readiness tooltips must escape list clipping and retain their delay");
const portalTooltipLayer = Number(
  /\.tooltip-content--portal\s*\{[^}]*z-index:\s*(\d+)/.exec(css)?.[1],
);
const dialogLayer = Number(/\.dialog-content\s*\{[^}]*z-index:\s*(\d+)/.exec(css)?.[1]);
if (!(portalTooltipLayer > dialogLayer))
  throw new Error("Portaled tooltips must paint above modal dialogs, not underneath their content");
if (
  !/\.coverage-route-status--unavailable\s*\{[^}]*border:\s*0[^}]*background:\s*transparent/.test(
    css,
  ) ||
  !/\.coverage-route-status > svg\s*\{[^}]*display:\s*block[^}]*width:\s*100%[^}]*height:\s*100%/.test(
    css,
  ) ||
  /\.coverage-route-status--unavailable[^{}]*\{[^}]*(?:transform|font-size|font-weight):/.test(
    css,
  ) ||
  /\.coverage-route-status--unavailable\s*>\s*span/.test(css)
)
  throw new Error("The unavailable Coverage badge must use a full-size SVG without text offsets");
if (/\.coverage-route-status--(?:current|stale|failed)(?:\s*>\s*span|::before|::after)/.test(css))
  throw new Error("Coverage status marks must be SVG geometry rather than text or CSS hands");
if (
  !/\.coverage-route-status--pending\s*\{[^}]*background:\s*conic-gradient\([^}]*animation:\s*coverage-status-spin 1s linear infinite/.test(
    css,
  ) ||
  !/@media \(prefers-reduced-motion:\s*reduce\)\s*\{\s*\.coverage-route-status--pending\s*\{\s*animation:\s*none/.test(
    css,
  )
)
  throw new Error("Pending Coverage must use the ring spinner with a reduced-motion fallback");
if (
  !/\.coverage-diagnostic-card\s*\{[^}]*position:\s*absolute[^}]*z-index:\s*6[^}]*max-height:[^}]*overflow-y:\s*auto/.test(
    css,
  )
)
  throw new Error("Coverage diagnostic review must float and scroll within the map viewport");
if (
  /\.coverage-diagnostic-card\s*\{[^}]*border-top:/.test(css) ||
  !/\.coverage-diagnostic-card\s*\{[^}]*border:\s*1px solid var\(--border-strong\)/.test(css)
)
  throw new Error("Coverage diagnostic review must use the standard popup border on every edge");
if (
  !/\.coverage-diagnostic-actions\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*4\.25rem\)[^}]*gap:\s*var\(--space-3\)/.test(
    css,
  ) ||
  !/\.coverage-diagnostic-counts\s*\{[^}]*gap:\s*var\(--space-3\)/.test(css)
)
  throw new Error(
    "Coverage diagnostic actions and stat boxes must use equal widths and shared gutters",
  );
if (/\.coverage-diagnostic-save\s*\{[^}]*min-height:/.test(css))
  throw new Error("Idle diagnostic save status must not reserve vertical space");
if (
  !/\.coverage-diagnostic-preparing\s*\{[^}]*min-height:\s*12rem[^}]*overflow:\s*hidden/.test(
    css,
  ) ||
  !/\.coverage-diagnostic-preparing::before\s*\{[^}]*repeating-linear-gradient\(\s*135deg[^}]*animation:\s*coverage-diagnostic-drift 1\.6s linear infinite/.test(
    css,
  ) ||
  !/@media \(prefers-reduced-motion:\s*reduce\)\s*\{\s*\.coverage-diagnostic-preparing::before\s*\{\s*animation:\s*none/.test(
    css,
  )
)
  throw new Error(
    "Coverage diagnostic preparation must animate a subdued diagonal field with reduced-motion fallback",
  );
if (
  !/\.coverage-diagnostic-labels button\[aria-pressed="true"\]\s*\{[^}]*background:\s*#19c7c9/.test(
    css,
  ) ||
  !/\.coverage-diagnostic-labels button:focus-visible/.test(css)
)
  throw new Error(
    "Coverage diagnostic labels must expose visible pressed and keyboard focus states",
  );
if (
  !/\.coverage-diagnostic-fit:not\(:disabled\):hover,\s*\.coverage-diagnostic-rerun:not\(:disabled\):hover\s*\{[^}]*border-color:\s*var\(--accent\)/.test(
    css,
  ) ||
  !/\.coverage-diagnostic-fit:disabled\s*\{[^}]*color:\s*var\(--disabled\)[^}]*cursor:\s*not-allowed/.test(
    css,
  ) ||
  !/\.coverage-diagnostic-segment-id\s*\{[^}]*cursor:\s*pointer/.test(css)
)
  throw new Error(
    "Coverage diagnostic actions must expose accent hover borders and pointer cursors",
  );
if (
  !/\.map-mode-controls\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/.test(
    css,
  ) ||
  !/\.map-mode-controls\s*\{[^}]*width:\s*calc\(100%\s*-\s*1\.65rem\)[^}]*margin-left:\s*1\.65rem/.test(
    css,
  ) ||
  !/\.map-mode-controls\s*\{[^}]*overflow:\s*hidden[^}]*border-radius:\s*var\(--radius-sm\)/.test(
    css,
  ) ||
  !/\.map-mode-controls button \+ button\s*\{[^}]*border-left:\s*1px solid var\(--border-strong\)/.test(
    css,
  )
)
  throw new Error("Map mode controls must be equal joined segments inside one rounded frame");
if (
  !/\.map-page \.navigation-pane-content\s*\{[^}]*overflow:\s*clip/.test(css) ||
  !/\.map-stage\s*\{[^}]*--map-overlay-inset:\s*var\(--space-3\)/.test(css) ||
  !/@media \(min-width:\s*48rem\)[\s\S]*\.map-stage\s*\{[^}]*--map-overlay-inset:\s*var\(--space-4\)/.test(
    css,
  ) ||
  !/\.coverage-diagnostic-card\s*\{[^}]*top:\s*var\(--map-overlay-inset\)[^}]*left:\s*var\(--map-overlay-inset\)/.test(
    css,
  ) ||
  !/\.coverage-overview-card\s*\{[^}]*top:\s*var\(--map-overlay-inset\)[^}]*left:\s*var\(--map-overlay-inset\)/.test(
    css,
  ) ||
  !/\.map-circular-controls\s*\{[^}]*top:\s*var\(--map-overlay-inset\)[^}]*right:\s*var\(--map-overlay-inset\)/.test(
    css,
  )
)
  throw new Error(
    "Map cards and zoom controls must share responsive insets without MapLibre's inner margin",
  );
if (
  !/\.map-route-popup\s*\{[^}]*z-index:\s*8\s*;[^}]*pointer-events:\s*none/.test(css) ||
  !/\.map-route-popup \.maplibregl-popup-content\s*\{[^}]*pointer-events:\s*none/.test(css)
)
  throw new Error(
    "Route and coverage popup roots must sit above map overlays without intercepting hover",
  );
if (
  !/\.map-banner--coverage-detail\s*\{[^}]*z-index:\s*7\s*;[^}]*top:\s*auto\s*;[^}]*bottom:\s*calc\(\s*var\(--feedback-screen-bottom-offset,\s*0px\)\s*\+\s*max\(\s*var\(--coverage-detail-edge-gap,\s*var\(--feedback-anchor,\s*6rem\)\),\s*env\(safe-area-inset-bottom\)\s*\)\s*\)\s*;[^}]*transform:\s*translateX\(-50%\)/.test(
    css,
  )
)
  throw new Error(
    "Coverage detail feedback must mirror screen-edge gaps, respect the safe area and grow upward",
  );
if (
  !/\.table-retry-action\s*\{[^}]*min-height:\s*var\(--compact-action-height\)[^}]*border-radius:\s*999px[^}]*font-size:\s*0\.85rem/.test(
    css,
  ) ||
  !/\.table-retry-action::after\s*\{[^}]*inset:\s*calc\(\(var\(--compact-action-height\) - 2\.75rem\) \/ 2\) 0/.test(
    css,
  ) ||
  !/\.table-viewport-message\s*\{[^}]*pointer-events:\s*none/.test(css) ||
  !/\.table-message-content\s*\{[^}]*display:\s*grid[^}]*justify-items:\s*center[^}]*min-width:\s*0[^}]*max-width:\s*100%/.test(
    css,
  ) ||
  !/\.table-message-action\s*\{[^}]*pointer-events:\s*auto/.test(css)
)
  throw new Error(
    "Road Coverage Retry must be a compact rounded table-message action with an adequate hit area",
  );
if (
  !/\.map-route-toolbar,\s*\.map-route-list\s*\{[^}]*--map-route-toggle-width:\s*2\.3rem[^}]*--map-route-checkbox-size:\s*1rem/.test(
    css,
  ) ||
  !/\.map-route-toolbar\s*\{[^}]*grid-template-columns:\s*var\(--map-route-toggle-width\) minmax\(0,\s*1fr\)[^}]*border:\s*1px solid transparent/.test(
    css,
  ) ||
  !/\.map-route-list li\s*\{[^}]*grid-template-columns:\s*var\(--map-route-toggle-width\) minmax\(0,\s*1fr\)/.test(
    css,
  )
)
  throw new Error("Bulk and individual route checkboxes must share the same horizontal track");
if (
  !/\.map-route-tooltip\s*\{[^}]*width:\s*max-content[^}]*grid-template-columns:\s*max-content max-content/.test(
    css,
  )
)
  throw new Error("Map route popups must auto-size two aligned detail columns");
if (!/\.map-circle-button\s*\{[^}]*border-radius:\s*50%[^}]*color:\s*var\(--accent\)/.test(css))
  throw new Error("Map zoom controls must remain circular and use the accent color");
if (
  !/:root\s*\{[^}]*--map-control-size:\s*44px\s*;/.test(css) ||
  !/\.map-circle-button\s*\{[^}]*width:\s*var\(--map-control-size\)[^}]*height:\s*var\(--map-control-size\)/.test(
    css,
  )
)
  throw new Error("Map circular controls must inherit the shared 44px control-size token");
if (!/\.map-canvas \.maplibregl-canvas:focus-visible\s*\{[^}]*outline:\s*0/.test(css))
  throw new Error("The focused map canvas must not draw a border over diagnostic geometry");
if (
  !/\.map-circle-button\[data-hovered="true"\]:not\(:disabled\) \.map-circle-outline\s*\{[^}]*stroke:\s*var\(--accent\)/.test(
    css,
  )
)
  throw new Error("Shared circular map controls must highlight their outline only for mouse hover");
if (/\.map-route-list li:hover[^}]*#c026ff/.test(css))
  throw new Error(
    "Map route highlighting must use the delayed interaction state rather than immediate CSS hover",
  );
if (!/\.avatar-trigger:hover\s*\{[^}]*background:\s*transparent/.test(css))
  throw new Error("Account menu trigger must retain its background on hover");
const headerTree = postcss.parse(css);
// Resolve the actual fit selectors without a browser. Media-only rules cannot
// supply the base layout or make narrow-stage navigation available.
const headerRules = headerTree.nodes.filter(
  (node) => node.type === "rule" && /\.app-header\b|\.header-/.test(node.selector),
);
const headerDOM = new JSDOM(
  '<header class="app-header"><nav class="header-navigation"><div class="header-tabs"></div><button class="header-tab-trigger"></button></nav></header>',
);
const header = headerDOM.window.document.querySelector("header");
const declarationsFor = (element) => {
  const declarations = {};
  for (const rule of headerRules)
    if (element.matches(rule.selector))
      for (const node of rule.nodes) if (node.type === "decl") declarations[node.prop] = node.value;
  return declarations;
};
const symmetricInset = (declaration) => {
  const values = postcss.list.space(declaration.value);
  const inset = "var(--header-side-inset)";
  if (declaration.prop === "padding")
    return (
      values[values.length === 1 ? 0 : 1] === inset && (values.length < 4 || values[3] === inset)
    );
  return values.every((value) => value === inset);
};
const baseHeader = declarationsFor(header);
const safeAreaInset =
  /^max\(var\(--space-3\),\s*env\(safe-area-inset-left\),\s*env\(safe-area-inset-right\)\)$/;
if (
  baseHeader.display !== "grid" ||
  !/^minmax\(0,\s*1fr\) auto minmax\(0,\s*1fr\)$/.test(baseHeader["grid-template-columns"] ?? "") ||
  !safeAreaInset.test(baseHeader["--header-side-inset"] ?? "") ||
  !(baseHeader.padding || baseHeader["padding-inline"])
)
  throw new Error("Header tabs require equal side tracks and safe-area-aware insets at all widths");
headerTree.walkRules((rule) => {
  if (!rule.selectors.includes(".app-header")) return;
  rule.walkDecls("--header-side-inset", (declaration) => {
    if (!safeAreaInset.test(declaration.value))
      throw new Error("Header inset overrides must account for both safe-area edges symmetrically");
  });
  rule.walkDecls(/^padding(?:-(?:inline(?:-start|-end)?|left|right))?$/, (declaration) => {
    if (!symmetricInset(declaration))
      throw new Error(
        "Header edge spacing must use the same safe-area-aware inset in every layout",
      );
  });
});
for (let fit = 0; fit <= 5; fit++) {
  header.dataset.headerFit = String(fit);
  const navigation = declarationsFor(header.querySelector("nav"));
  const tabs = declarationsFor(header.querySelector(".header-tabs"));
  const trigger = declarationsFor(header.querySelector("button"));
  const frame = declarationsFor(header);
  if (
    frame.display !== "grid" ||
    frame.visibility === "hidden" ||
    navigation.display !== "grid" ||
    navigation.visibility === "hidden" ||
    navigation["pointer-events"] === "none" ||
    navigation["justify-self"] !== "center" ||
    (fit < 3
      ? tabs.display !== "flex" || tabs.visibility === "hidden" || trigger.display !== "none"
      : tabs.visibility !== "hidden" ||
        tabs["pointer-events"] !== "none" ||
        trigger.display !== "flex" ||
        trigger.visibility === "hidden" ||
        trigger["pointer-events"] === "none") ||
    (fit === 5 && (navigation["grid-area"] !== "1 / 1" || trigger["max-width"] !== "100%"))
  )
    throw new Error(`Header fit stage ${fit} must retain centered, usable primary navigation`);
}
headerDOM.window.close();
const headerSource = readFileSync(
  new URL("../src/common/components/ResponsiveHeader.tsx", import.meta.url),
  "utf8",
);
if (
  !/const dropdown = fit >= 3;/.test(headerSource) ||
  !/<nav\b[^>]*aria-label=\{navigationLabel\}/.test(headerSource) ||
  !/<div\b[^>]*className="header-tabs"[^>]*aria-hidden=\{dropdown \|\| undefined\}/.test(
    headerSource,
  ) ||
  !/tabIndex=\{dropdown \? -1 : undefined\}/.test(headerSource) ||
  !/<Select\.Trigger\b[^>]*aria-label=\{[^}]+\}[^>]*aria-hidden=\{!dropdown \|\| undefined\}[^>]*tabIndex=\{dropdown \? 0 : -1\}/.test(
    headerSource,
  ) ||
  !/<Select\.Content\b[^>]*aria-label=\{/.test(headerSource) ||
  !/aria-current=\{tab.current \? "page" : undefined\}/.test(headerSource)
)
  throw new Error(
    "Header fit stages must preserve labeled Select navigation, current-page semantics and keyboard stops",
  );
const zoomSVG = /\.map-circle-button > svg\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
if (
  !/display:\s*block/.test(zoomSVG) ||
  !/\.map-circle-symbol\s*\{[^}]*stroke:\s*currentColor/.test(css) ||
  /(?:transform|font-size|font-weight):/.test(zoomSVG) ||
  /\.maplibregl-ctrl-zoom-(?:in|out)::(?:before|after)/.test(css)
)
  throw new Error("Map zoom symbols must be centered SVGs without font glyphs or manual offsets");
if (!/\.mark\s*\{[^}]*contain:\s*paint[^}]*translateZ\(0\)/.test(css))
  throw new Error("Header mark must keep a stable compositor layer over the WebGL map");

console.log("MapLibre host dimensions, overlay spacing, and popup stacking verified");
