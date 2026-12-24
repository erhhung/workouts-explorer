import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { chromium, expect } from "@playwright/test";
import { build } from "./browser-fixture.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const output = process.env.UI_ACCEPTANCE_OUTPUT ?? path.join(root, "test-results/circle-x-status");
await mkdir(output, { recursive: true });
assert.ok(process.env.PLAYWRIGHT_WS, "Use the designated Playwright server");
const source = await readFile(path.join(root, "src/user/map/MapPage.test.tsx"), "utf8");
const fixture = new Function(
  ts.transpileModule(
    source.slice(source.indexOf("const baseMaps"), source.indexOf("beforeEach(")) +
      ";return {preferences,selection};",
    { compilerOptions: { target: ts.ScriptTarget.ES2022 } },
  ).outputText,
)();
const seed = fixture.selection.workouts[0];
const workouts = [
  {
    ...seed,
    id: "A".repeat(32),
    type: { key: "open-water-swim", name: "Open Water Swim" },
    startedAt: "2023-06-27T12:00:00Z",
    localStartDate: "2023-06-27",
    coverageBounds: null,
    coverageReadiness: {
      mapDataStatus: "ready",
      processingStatus: "completed",
      resultStatus: "no-matches",
    },
  },
  {
    ...seed,
    id: "B".repeat(32),
    coverageBounds: null,
    coverageReadiness: { mapDataStatus: "ready", processingStatus: "failed", resultStatus: "none" },
  },
];
const assets = await readdir(path.join(root, "dist/assets"));
const styles = ["index", "UserApp", "AdminApp"].map((prefix) =>
  assets.find((name) => new RegExp("^" + prefix + "-.*\\.css$").test(name)),
);
const bundle = await build({
  stdin: {
    resolveDir: root,
    loader: "tsx",
    contents: `import React from 'react';import{createRoot}from'react-dom/client';import{WorkoutRouteList}from'./src/user/map/MapPage';import{OSMTaskIcon}from'./src/admin/osm/OSMRegionProgressDialog';const preferences=${JSON.stringify(fixture.preferences)};preferences.theme=new URL(location.href).searchParams.get('theme');window.focusCalls=0;createRoot(document.getElementById('root')).render(<main style={{padding:24,maxWidth:560}}><h1>Coverage status</h1><div className="map-filter-options"><WorkoutRouteList workouts={${JSON.stringify(workouts)}} preferences={preferences} sort={{field:'date',direction:'desc'}} mode="coverage" diagnosticCoverage={false} onToggle={()=>{}} onFocus={()=>window.focusCalls++} onHover={()=>{}}/></div><h2>Region task status</h2><div data-status="admin-failed"><OSMTaskIcon state="failed"/></div><div data-status="admin-canceled"><OSMTaskIcon state="canceled"/></div></main>);`,
  },
  bundle: true,
  write: false,
  format: "iife",
  platform: "browser",
  jsx: "automatic",
  loader: { ".css": "empty" },
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [
    {
      name: "route-list-export",
      setup(plugin) {
        plugin.onResolve({ filter: /^virtual:osm-rebuild-contract$/ }, () => ({
          path: "contract",
          namespace: "osm-fixture",
        }));
        plugin.onLoad({ filter: /.*/, namespace: "osm-fixture" }, async () => ({
          contents: `export default ${JSON.stringify(await readFile(path.join(root, "../docs/osm-resumable-rebuild.md"), "utf8"))};`,
          loader: "js",
        }));
        plugin.onLoad({ filter: /\/MapPage\.tsx$/ }, async ({ path: source }) => ({
          contents: (await readFile(source, "utf8")) + "\nexport {WorkoutRouteList};",
          loader: "tsx",
          resolveDir: path.dirname(source),
        }));
      },
    },
  ],
});
const browser = await chromium.connect(process.env.PLAYWRIGHT_WS),
  results = [];
try {
  for (const theme of ["light", "dark"])
    for (const scale of [1, 1.25, 2]) {
      const context = await browser.newContext({
        viewport: { width: 834, height: 1124 },
        deviceScaleFactor: scale,
      });
      const page = await context.newPage(),
        errors = [];
      page.on("pageerror", (error) => errors.push(String(error)));
      await context.route("**/*", async (route) => {
        const u = new URL(route.request().url());
        assert.equal(u.origin, "https://circle-x.example.test");
        if (u.pathname === "/fixture.js")
          return route.fulfill({
            contentType: "application/javascript",
            body: Buffer.from(bundle.outputFiles[0].contents),
          });
        if (u.pathname.startsWith("/assets/"))
          return route.fulfill({
            contentType: u.pathname.endsWith(".css") ? "text/css" : "font/woff2",
            body: await readFile(path.join(root, "dist", u.pathname)),
          });
        return route.fulfill({
          contentType: "text/html",
          body: `<!doctype html><html data-theme="${theme}"><head>${styles.map((name) => `<link rel="stylesheet" href="/assets/${name}">`).join("")}</head><body><div id="root"></div><script src="/fixture.js"></script></body></html>`,
        });
      });
      await page.goto(`https://circle-x.example.test/?theme=${theme}`);
      await page.evaluate(() => document.fonts.ready);
      const gray = page.locator(`[data-workout-id="${"A".repeat(32)}"]`),
        red = page.locator(`[data-workout-id="${"B".repeat(32)}"]`);
      await expect(gray.locator(".map-route-focus")).toBeDisabled();
      await expect(gray.locator("input")).toBeEnabled();
      await expect(gray.locator(".coverage-route-status--unavailable .circle-x-icon")).toHaveCount(
        1,
      );
      await expect(red.locator(".coverage-route-status--failed .circle-x-icon")).toHaveCount(1);
      const icons = await page.locator(".circle-x-icon").evaluateAll((nodes) =>
        nodes.map((node) => {
          const box = node.getBoundingClientRect(),
            circle = node.querySelector("circle"),
            path = node.querySelector("path");
          return {
            width: box.width,
            height: box.height,
            color: getComputedStyle(circle).fill,
            glyph: getComputedStyle(path).fill,
            stroke: getComputedStyle(path).stroke,
            d: path.getAttribute("d"),
          };
        }),
      );
      assert.equal(icons.length, 4);
      assert.ok(
        icons.every(
          (icon) =>
            icon.width === 16 &&
            icon.height === 16 &&
            icon.stroke === "none" &&
            icon.glyph === "rgb(255, 255, 255)" &&
            icon.d === icons[0].d,
        ),
        JSON.stringify(icons),
      );
      assert.notEqual(icons[0].color, icons[1].color);
      assert.equal(icons[0].color, icons[2].color);
      assert.equal(icons[1].color, icons[3].color);
      await gray.locator(".tooltip-trigger").hover();
      await expect(page.getByRole("tooltip")).toHaveText("No map segments matched");
      assert.equal(await page.evaluate(() => window.focusCalls), 0);
      assert.deepEqual(errors, []);
      await page.screenshot({ path: path.join(output, `${theme}-dpr-${scale}.png`) });
      results.push({ theme, scale, icons, unmatchedTooltipPreserved: true });
      await context.close();
    }
} finally {
  await browser.close();
}
await writeFile(path.join(output, "results.json"), JSON.stringify(results, null, 2));
console.log(
  JSON.stringify(
    { cases: results.length, themes: ["light", "dark"], devicePixelRatios: [1, 1.25, 2] },
    null,
    2,
  ),
);
