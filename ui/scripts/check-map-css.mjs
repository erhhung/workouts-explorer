import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8").replace(
  /\s+/g,
  " ",
);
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
  !/\.coverage-diagnostic-copy\s*\{[^}]*cursor:\s*pointer/.test(css)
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
  !/@media \(min-width:\s*48rem\)[\s\S]*\.map-sidebar\s*\{[^}]*padding:\s*var\(--space-4\)/.test(
    css,
  ) ||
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
  !/\.map-canvas \.maplibregl-ctrl-top-right\s*\{[^}]*margin:\s*var\(--map-overlay-inset\)/.test(
    css,
  ) ||
  !/\.map-canvas \.maplibregl-ctrl-top-right \.maplibregl-ctrl\s*\{[^}]*margin:\s*0\s*;/.test(css)
)
  throw new Error(
    "Map cards and zoom controls must share responsive insets without MapLibre's inner margin",
  );
if (
  !/\.coverage-overview-card\s*\{[^}]*width:\s*min\(25rem,\s*calc\(100%\s*-\s*2\s*\*\s*var\(--map-overlay-inset\)\s*-\s*2\.65rem\s*-\s*var\(--space-2\)\)\)/.test(
    css,
  )
)
  throw new Error(
    "Coverage overview must reserve the zoom button column and a gutter on narrow maps",
  );
if (
  !/\.map-route-popup\s*\{[^}]*z-index:\s*8\s*;[^}]*pointer-events:\s*none/.test(css) ||
  !/\.map-route-popup \.maplibregl-popup-content\s*\{[^}]*pointer-events:\s*none/.test(css)
)
  throw new Error(
    "Route and coverage popup roots must sit above map overlays without intercepting hover",
  );
if (
  !/\.map-banner--coverage-detail\s*\{[^}]*z-index:\s*7\s*;[^}]*top:\s*auto\s*;[^}]*bottom:\s*max\(var\(--feedback-anchor,\s*6rem\),\s*env\(safe-area-inset-bottom\)\)/.test(
    css,
  )
)
  throw new Error(
    "Coverage detail feedback must remain above the legend and clear the bottom map controls",
  );
if (
  !/\.road-coverage-error-dialog\s*\{[^}]*--road-coverage-error-inset:\s*var\(--space-5\)/.test(
    css,
  ) ||
  !/\.road-coverage-error-dialog \.dialog-heading\s*\{[^}]*padding:\s*var\(--road-coverage-error-inset\)/.test(
    css,
  ) ||
  !/\.road-coverage-error-dialog \.dialog-actions\s*\{[^}]*padding-inline:\s*var\(--road-coverage-error-inset\)/.test(
    css,
  )
)
  throw new Error("Road Coverage error dialog content and actions must share one horizontal inset");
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
if (
  !/\.map-canvas \.maplibregl-ctrl-group button\s*\{[^}]*border-radius:\s*50%[^}]*color:\s*var\(--accent\)/.test(
    css,
  )
)
  throw new Error("Map zoom controls must remain circular and use the accent color");
if (!/\.map-canvas \.maplibregl-canvas:focus-visible\s*\{[^}]*outline:\s*0/.test(css))
  throw new Error("The focused map canvas must not draw a border over diagnostic geometry");
if (
  !/\.maplibregl-ctrl-group button:not\(:disabled\):hover[^}]*background-color:\s*var\(--map-control\)\s*!important/.test(
    css,
  )
)
  throw new Error("Map zoom controls must override MapLibre's lazy hover background");
if (/\.map-route-list li:hover[^}]*#c026ff/.test(css))
  throw new Error(
    "Map route highlighting must use the delayed interaction state rather than immediate CSS hover",
  );
if (!/\.avatar-trigger:hover\s*\{[^}]*background:\s*transparent/.test(css))
  throw new Error("Account menu trigger must retain its background on hover");
if (
  !/@media \(min-width:\s*48rem\)[\s\S]*\.app-header\s*\{[^}]*padding-inline:\s*max\(var\(--space-3\),\s*env\(safe-area-inset-left\)\)\s*max\(var\(--space-3\),\s*env\(safe-area-inset-right\)\)/.test(
    css,
  )
)
  throw new Error("Desktop header edge spacing must match its vertical spacing");
if (/\.app-header\s*\{[^}]*padding-inline:\s*var\(--space-(?:8|12)\)/.test(css))
  throw new Error("Wide layouts must not override the header's equal edge spacing");
const zoomSVG = /\.map-canvas \.maplibregl-ctrl-icon > svg\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
if (
  !/\.maplibregl-ctrl-group \.maplibregl-ctrl-icon\s*\{[^}]*display:\s*grid[^}]*place-items:\s*center/.test(
    css,
  ) ||
  !/display:\s*block/.test(zoomSVG) ||
  !/stroke:\s*currentColor/.test(zoomSVG) ||
  /(?:transform|font-size|font-weight):/.test(zoomSVG) ||
  /\.maplibregl-ctrl-zoom-(?:in|out)::(?:before|after)/.test(css)
)
  throw new Error("Map zoom symbols must be centered SVGs without font glyphs or manual offsets");
if (!/\.mark\s*\{[^}]*contain:\s*paint[^}]*translateZ\(0\)/.test(css))
  throw new Error("Header mark must keep a stable compositor layer over the WebGL map");

console.log("MapLibre host dimensions, overlay spacing, and popup stacking verified");
