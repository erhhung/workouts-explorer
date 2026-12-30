import { readApplicationStyles } from "./ui-source.mjs";
import { readFileSync } from "node:fs";

const styles = readApplicationStyles().replace(/\s+/g, " ");
const component = readFileSync(
  new URL("../src/user/data-sync/DataSync.tsx", import.meta.url),
  "utf8",
);
const checks = [
  ["dark focus token", styles.includes("--focus: #8f744d")],
  ["light focus token", styles.includes("--focus: #6f7f77")],
  [
    "750ms hover/focus-visible delay",
    /\.tooltip-trigger:hover \+ \.tooltip-content, \.tooltip-trigger:focus-visible \+ \.tooltip-content[^}]+transition-delay: 750ms/.test(
      styles,
    ),
  ],
  [
    "immediate pinned tooltip",
    /\.tooltip-content--portal\.is-open\.is-pinned[^}]+transition-delay: 0s/.test(styles),
  ],
  ["Data Sync overflow", /\.data-sync-page\s*\{[^}]+overflow: visible/.test(styles)],
  [
    "matching Manual sync label gaps",
    /\.field\s*\{[^}]+gap: var\(--space-2\)/.test(styles) &&
      /\.manual-card legend\s*\{[^}]+margin-bottom: var\(--space-2\)/.test(styles),
  ],
  [
    "panel-inset Manual sync spacing with retained reprocess hit area",
    /\.manual-card form\s*\{[^}]+gap: var\(--sync-card-padding\)/.test(styles) &&
      /\.sync-source-options, \.sync-radio-options, \.sync-date-fields\s*\{[^}]+gap: var\(--sync-card-padding\)/.test(styles) &&
      /\.manual-reprocess\s*\{[^}]+margin-block: calc\(var\(--space-2\) - var\(--sync-card-padding\)\) 0/.test(
        styles,
      ) &&
      /\.manual-reprocess-option\s*\{[^}]+min-height: var\(--space-5\)/.test(styles) &&
      /\.manual-reprocess-option::before\s*\{[^}]+min-height: 2\.75rem/.test(styles) &&
      styles.includes("padding: var(--sync-card-padding)") &&
      styles.includes("--sync-card-padding: var(--space-4)") &&
      styles.includes("--sync-card-padding: var(--space-5)"),
  ],
  ["narrow schedule layout", styles.includes("@media (max-width: 30rem)")],
  [
    "viewport tooltip width",
    /\.info-tip-content\s*\{[^}]+max-width:\s*min\(\d+(?:\.\d+)?rem,\s*calc\(100vw - 2rem\)\)/.test(
      styles,
    ),
  ],
  [
    "compact help marker",
    /\.schedule-details dt\s*\{[^}]+gap: 0\.05rem/.test(styles) &&
      /\.info-tip > button > span\s*\{[^}]+width: 0\.85rem[^}]+height: 0\.85rem/.test(styles),
  ],
  [
    "notification panel spacing",
    /\.sync-notification\s*\{[^}]+margin-bottom: var\(--space-5\)/.test(styles),
  ],
  [
    "filled semantic statuses",
    Object.entries({
      succeeded: "success",
      failed: "error",
      "partially-succeeded": "partial",
      canceled: "neutral",
      running: "running",
    }).every(
      ([status, tone]) =>
        new RegExp(`["']?${status}["']?:\\s*"${tone}"`).test(component) &&
        styles.includes(`.status-badge--${tone}`),
    ) &&
      styles.includes("background: var(--status-badge-color)") &&
      styles.includes("--status-badge-color: var(--status-success)") &&
      styles.includes("--status-badge-color: var(--status-error)"),
  ],
  [
    "schedule state fills",
    component.includes('tone={snapshot.data.schedule.enabled ? "success" : "neutral"}') &&
      styles.includes(".status-badge--success") &&
      styles.includes(".status-badge--neutral"),
  ],
  ["forced color statuses", /\.status-badge\s*\{[^}]+forced-color-adjust: auto/.test(styles)],
  [
    "three-column results",
    /\.result-counts\s*\{[^}]+grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/.test(styles),
  ],
  [
    "panel-inset result spacing",
    /\.result-counts\s*\{[^}]+margin-block: var\(--space-4\)[^}]+padding-block: var\(--space-4\)/.test(
      styles,
    ) && !/\.source-run \.result-counts\s*\{/.test(styles),
  ],
  [
    "shared progress spacing",
    /\.sync-progress\s*\{[^}]+margin-block: var\(--space-4\)/.test(styles) &&
      !/\.source-run \.sync-progress\s*\{/.test(styles),
  ],
  [
    "panel-inset source badge and independent name/type heading",
    /\.source-run\s*\{[^}]+padding-block: var\(--sync-card-padding\)/.test(styles) &&
      /\.source-run-heading > \.status-badge\s*\{[^}]+align-self: flex-start/.test(styles) &&
      /\.source-run-heading\s*\{[^}]+align-items: center/.test(styles) &&
      /\.source-run-heading > div\s*\{[^}]+align-items: center/.test(styles),
  ],
  [
    "panel-inset artifact and activity spacing",
    /\.source-runs\s*\{[^}]+margin-top: var\(--space-6\)[^}]+margin-bottom: 0/.test(styles) &&
      /\.artifact-group\s*\{[^}]+margin-top: var\(--sync-card-padding\)/.test(styles) &&
      /\.ingest-run-summary > \.sync-no-data > p\s*\{[^}]+margin: 0/.test(styles) &&
      /\.job-actions > button\s*\{[^}]+min-width: 6rem[^}]+margin: 0/.test(styles),
  ],
  [
    "Workout log-sized history rows",
    /\.sync-history-table td\s*\{[^}]+height: 3\.25rem[^}]+padding-block: 0\.25rem/.test(styles),
  ],
  [
    "tracked history headers",
    /\.sync-history-table th\s*\{[^}]+height: 2\.75rem/.test(styles) &&
      /\.sync-history-table th,\s*\.history-action-menu-label\s*\{[^}]+font-size: 0\.68rem[^}]+font-weight: 720[^}]+letter-spacing: 0\.06em[^}]+text-transform: uppercase/.test(
        styles,
      ),
  ],
  [
    "compact orange filter trigger",
    /\.history-filter-trigger\.range-trigger\s*\{[^}]+min-height: 2\.75rem/.test(styles) &&
      /\.range-trigger > span:last-child\s*\{[^}]+color: var\(--dropdown-chevron-color, var\(--accent\)\)/.test(
        styles,
      ) &&
      styles.includes("--dropdown-chevron-color: var(--disabled)") &&
      styles.includes("--radius: 0.3rem"),
  ],
];

const failed = checks.filter(([, passed]) => !passed).map(([name]) => name);
if (failed.length) throw new Error(`Data Sync CSS checks failed: ${failed.join(", ")}`);
console.log("Data Sync tooltip and focus CSS verified");
