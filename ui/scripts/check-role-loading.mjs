import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gzipSync, brotliCompressSync } from "node:zlib";
import ts from "typescript";
import { build } from "vite";
import { sourceFiles, sourceRoot } from "./ui-source.mjs";

const root = path.resolve(sourceRoot, "..");
const roleOf = (file) => path.relative(sourceRoot, file).split(path.sep)[0];

for (const file of sourceFiles().filter(
  (file) => /\.tsx?$/.test(file) && !/\.(test|testFixtures|d)\./.test(file),
)) {
  const role = roleOf(file);
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  function visit(node) {
    if (ts.isStringLiteralLike(node) && node.text.startsWith(".")) {
      const targetRole = roleOf(path.resolve(path.dirname(file), node.text));
      if (role === "common")
        assert.ok(
          !["user", "admin"].includes(targetRole),
          `${file} imports role code: ${node.text}`,
        );
      if (["user", "admin"].includes(role))
        assert.ok(
          targetRole !== (role === "user" ? "admin" : "user"),
          `${file} imports the other role: ${node.text}`,
        );
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
}

const result = await build({ root, logLevel: "error", build: { write: false } });
const output = Array.isArray(result) ? result.flatMap((item) => item.output) : result.output;
const files = new Map(output.map((item) => [item.fileName, item]));
const entry = output.find((item) => item.type === "chunk" && item.isEntry);
assert.ok(entry);
const chunkFor = (name) => {
  const chunk = output.find(
    (item) =>
      item.type === "chunk" &&
      (item.facadeModuleId === path.join(sourceRoot, name) ||
        Object.hasOwn(item.modules, path.join(sourceRoot, name))),
  );
  assert.ok(
    chunk,
    `Missing lazy entry ${name}; emitted entries: ${output
      .filter((item) => item.type === "chunk")
      .map((item) => item.facadeModuleId)
      .join(", ")}`,
  );
  return chunk;
};
function closure(...entries) {
  const found = new Set();
  function collect(name) {
    if (found.has(name)) return;
    found.add(name);
    for (const child of files.get(name)?.imports ?? []) collect(child);
  }
  entries.forEach((item) => collect(item.fileName));
  return [...found].map((name) => files.get(name));
}
const modules = (chunks) => chunks.flatMap((chunk) => Object.keys(chunk.modules ?? {}));
const styles = (chunks) =>
  [...new Set(chunks.flatMap((chunk) => [...(chunk.viteMetadata?.importedCss ?? [])]))].map(
    (file) => files.get(file),
  );
const size = (value) => {
  const buffer = Buffer.from(value);
  return {
    bytes: buffer.length,
    gzip: gzipSync(buffer).length,
    brotli: brotliCompressSync(buffer).length,
  };
};
function sum(items) {
  return items.reduce(
    (total, item) => {
      const sizes = size(item.type === "chunk" ? item.code : item.source);
      for (const key of Object.keys(total)) total[key] += sizes[key];
      return total;
    },
    { bytes: 0, gzip: 0, brotli: 0 },
  );
}
const user = chunkFor("user/UserApp.tsx"),
  admin = chunkFor("admin/AdminApp.tsx");
const scenarios = {
  public: closure(entry),
  userShell: closure(entry, user),
  adminShell: closure(entry, admin),
  summary: closure(entry, user, chunkFor("user/summary/Summary.tsx")),
  stats: closure(entry, user, chunkFor("user/stats/StatsPage.tsx")),
  dataSync: closure(entry, user, chunkFor("user/data-sync/DataSync.tsx")),
  accounts: closure(entry, admin, chunkFor("admin/accounts/AdminUsers.tsx")),
  regions: closure(entry, admin, chunkFor("admin/osm/AdminOSMRegions.tsx")),
};
const report = {};
for (const [name, chunks] of Object.entries(scenarios)) {
  const ids = modules(chunks),
    css = styles(chunks);
  const prohibited =
    name === "public"
      ? /\/src\/(?:user|admin)\//
      : ["userShell", "summary", "stats", "dataSync"].includes(name)
        ? /\/src\/admin\//
        : /\/src\/user\//;
  assert.ok(
    !ids.some((id) => prohibited.test(id)),
    `${name} eagerly includes the other role: ${ids.filter((id) => prohibited.test(id))}`,
  );
  assert.ok(
    !ids.some((id) => id.includes("/node_modules/maplibre-gl/")),
    `${name} eagerly includes MapLibre`,
  );
  assert.ok(
    !css.some((asset) => String(asset.source).includes(".maplibregl-canvas-container")),
    `${name} eagerly includes MapLibre CSS`,
  );
  if (name !== "regions")
    assert.ok(
      !ids.some((id) => id.includes("\0osm-rebuild-contract")),
      `${name} eagerly includes OSM rebuild documentation`,
    );
  if (name === "userShell")
    assert.ok(
      !ids.some((id) => /\/(?:Summary|StatsPage|DataSync|MapPage)\.tsx$/.test(id)),
      "User shell eagerly includes tab implementations",
    );
  if (name === "adminShell")
    assert.ok(
      !ids.some((id) =>
        /\/(?:AdminUsers|AdminOSMRegions|AdminOSMStorage|AdminAnnouncements|AdminApplicationSettings|AdminHelmConfiguration)\.tsx$/.test(
          id,
        ),
      ),
      "Admin shell eagerly includes section implementations",
    );
  report[name] = {
    javascript: sum(chunks),
    css: sum(css),
    chunks: chunks.map((chunk) => chunk.fileName),
    styles: css.map((asset) => asset.fileName),
  };
}
assert.equal(styles(scenarios.public).length, 1, "Bootstrap must load only common CSS");
const publicCss = styles(scenarios.public).map((asset) => asset.fileName);
assert.ok(
  !modules(scenarios.public).some(
    (id) =>
      id.includes("/node_modules/@radix-ui/") ||
      /\/(?:AccountMenu|PreferencesDialog|DateInput|DataTable)\.tsx$/.test(id),
  ),
  "Public authentication must not eagerly include workspace-only widgets",
);
const userCss = styles(scenarios.userShell)
  .map((asset) => asset.fileName)
  .filter((file) => !publicCss.includes(file));
const adminCss = styles(scenarios.adminShell)
  .map((asset) => asset.fileName)
  .filter((file) => !publicCss.includes(file));
assert.equal(userCss.length, 1, "User entry must load its own stylesheet");
assert.equal(adminCss.length, 1, "Admin entry must load its own stylesheet");
assert.ok(
  !userCss.some((file) => adminCss.includes(file)),
  "Role stylesheets must remain separate",
);
const outputIndex = process.argv.indexOf("--report");
if (outputIndex !== -1)
  writeFileSync(process.argv[outputIndex + 1], JSON.stringify(report, null, 2) + "\n");
console.log(
  "Role source and browser-loading boundaries verified: " +
    JSON.stringify(
      Object.fromEntries(
        Object.entries(report).map(([name, item]) => [
          name,
          { javascript: item.javascript, css: item.css },
        ]),
      ),
    ),
);
