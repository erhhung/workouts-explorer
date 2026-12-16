import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const root = path.resolve("src"),
  files = [];
function collect(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) collect(file);
    else if (/\.(tsx?|css)$/.test(file)) files.push(file);
  }
}
collect(root);
const legacy =
  /\b(?:DialogTableViewport|CoverageCellValue|CoverageTableCell|dialogTableRowSlots|dialogTablePageSize)\b|\b(?:osm-regions-(?:footer|search|section|viewport|table-wrap)|road-coverage-(?:footer|table-wrap|dialog|state-row)|workout-(?:table(?:-wrap)?|actions-heading|loading-row|action-menu)|admin-users-(?:message|wrap)|coverage-cell-(?:value|tooltip)|dialog-table-(?:frame|empty|measure|height|rows))\b/;
for (const file of files) {
  const source = readFileSync(file, "utf8"),
    match = source.match(legacy);
  if (match)
    throw Error(
      `${path.relative(root, file)} retains shared UI under a domain-specific name: ${match[0]}`,
    );
  if (!/\.test\.tsx?$/.test(file)) {
    if (/[\u25b2\u25bc]|&#(?:9650|9660);|\\u25[bB][2cC]/.test(source))
      throw Error(
        `${path.relative(root, file)} must use the shared SVG TriangleIcon/SortIndicator.`,
      );
    if (
      file.endsWith(".tsx") &&
      !file.endsWith("/SortIndicator.tsx") &&
      /className=["']sort-indicator["']/.test(source)
    )
      throw Error(`${path.relative(root, file)} duplicates the shared SortIndicator markup.`);
  }
}
for (const file of [
  "common/components/DataTable.tsx",
  "common/components/SearchField.tsx",
  "common/components/TableViewport.tsx",
  "common/components/TableCellValue.tsx",
  "common/components/TableActionMenuContent.tsx",
  "common/components/SortIndicator.tsx",
  "common/components/TriangleIcon.tsx",
  "common/tableLayout.ts",
]) {
  if (!files.includes(path.join(root, file))) throw Error(`Missing shared table primitive ${file}`);
}
const uses = {};
for (const name of [
  "DataTable",
  "TableCaption",
  "TableFooter",
  "TableViewport",
  "SearchField",
  "TableCellValue",
  "SortIndicator",
]) {
  uses[name] = files.filter(
    (file) => !file.endsWith(".test.tsx") && readFileSync(file, "utf8").includes(`<${name}`),
  ).length;
}
console.log("Neutral shared table patterns verified: " + JSON.stringify(uses));
