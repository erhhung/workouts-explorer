import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "./browser-fixture.mjs";
import ts from "typescript";
import { chromium, expect } from "@playwright/test";
const root = fileURLToPath(new URL("../../", import.meta.url)),
  output =
    process.env.UI_ACCEPTANCE_OUTPUT ?? path.join(root, "test-results/coverage-overlay-header");
await mkdir(output, { recursive: true });
const source = await readFile(path.join(root, "src/user/map/MapPage.test.tsx"), "utf8"),
  fixture = new Function(
    ts.transpileModule(
      source.slice(source.indexOf("const baseMaps"), source.indexOf("beforeEach(")) +
        ";return {diagnostic};",
      { compilerOptions: { target: ts.ScriptTarget.ES2022 } },
    ).outputText,
  )();
const assets = await readdir(path.join(root, "dist/assets")),
  styles = ["index", "UserApp"].map((prefix) =>
    assets.find((name) => new RegExp("^" + prefix + "-.*\\.css$").test(name)),
  );
const bundle = await build({
  stdin: {
    resolveDir: root,
    loader: "tsx",
    contents: `import React,{useRef,useState}from'react';import{createRoot}from'react-dom/client';import{CoverageOverviewCard,DiagnosticReviewCard}from'./src/user/map/MapPage';function Fixture(){const[diagnostics,set]=useState(false),ref=useRef(null);window.showOverlay=set;return <div className="map-stage" style={{height:'100dvh'}}>{diagnostics?<DiagnosticReviewCard run={${JSON.stringify(fixture.diagnostic)}} pending={false} error="" savePending={false} saveError="" onRetry={()=>{}} onFit={()=>{}} onCopyFocus={()=>{}} onOverallLabel={()=>{}} onSegmentLabel={()=>{}}/>:<CoverageOverviewCard cardRef={ref} fitDisabled={false} onFit={()=>{}} onOpen={()=>{}}/>}</div>};createRoot(document.getElementById('root')).render(<Fixture/>);`,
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
      name: "overlay-fixture",
      setup(plugin) {
        plugin.onLoad({ filter: /\/MapPage\.tsx$/ }, async ({ path: source }) => ({
          contents:
            (await readFile(source, "utf8")) +
            "\nexport {CoverageOverviewCard,DiagnosticReviewCard};",
          loader: "tsx",
          resolveDir: path.dirname(source),
        }));
      },
    },
  ],
});
const browser = await chromium.launch(),
  results = [];
try {
  for (const theme of ["light", "dark"])
    for (const width of [390, 744, 1032, 1376, 1920]) {
      const context = await browser.newContext({
          viewport: { width, height: 1290 },
          deviceScaleFactor: 2,
          hasTouch: width < 1440,
        }),
        page = await context.newPage();
      await context.route("**/*", async (route) => {
        const u = new URL(route.request().url());
        assert.equal(u.origin, "https://overlay-header.example.test");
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
      await page.goto("https://overlay-header.example.test/");
      await page.evaluate(() => document.fonts.ready);
      for (const diagnostics of [false, true]) {
        await page.evaluate((value) => window.showOverlay(value), diagnostics);
        await expect(
          page.getByRole("heading", {
            name: diagnostics ? "Coverage diagnostics | v7" : "Road coverage",
            exact: true,
          }),
        ).toBeVisible();
        const card = page.locator(
          diagnostics ? ".coverage-diagnostic-card" : ".coverage-overview-card",
        );
        await expect(card.locator("h2")).toHaveCount(1);
        await expect(page.getByText("Checked routes", { exact: true })).toHaveCount(0);
        const value = await card.evaluate((card) => {
          const h = card.querySelector("h2").getBoundingClientRect(),
            fit = card.querySelector(".coverage-diagnostic-fit").getBoundingClientRect(),
            c = card.getBoundingClientRect(),
            bar = card.querySelector(".coverage-swatch-pair")?.getBoundingClientRect();
          return {
            headingCenter: h.top + h.height / 2,
            fitCenter: fit.top + fit.height / 2,
            top: fit.top - c.top - parseFloat(getComputedStyle(card).borderTopWidth),
            bottom: bar && bar.top - fit.bottom,
            legendMargin:
              card.querySelector(".coverage-legend") &&
              parseFloat(getComputedStyle(card.querySelector(".coverage-legend")).marginTop),
            barOffset:
              bar && bar.top - card.querySelector(".coverage-legend").getBoundingClientRect().top,
            padding: parseFloat(getComputedStyle(card).paddingTop),
            font: getComputedStyle(card.querySelector("h2")).fontSize,
            cardWidth: c.width,
            legendGap:
              card.querySelector(".coverage-legend") &&
              getComputedStyle(card.querySelector(".coverage-legend")).columnGap,
            transform: getComputedStyle(card.querySelector("h2")).textTransform,
          };
        });
        assert.ok(Math.abs(value.headingCenter - value.fitCenter) < 0.5, JSON.stringify(value));
        assert.ok(Math.abs(value.top - value.padding) < 0.5, JSON.stringify(value));
        if (!diagnostics)
          assert.ok(
            Math.abs(value.bottom - value.legendMargin - value.barOffset) < 0.5,
            JSON.stringify(value),
          );
        if (!diagnostics) {
          const labels = await card
            .locator(".coverage-legend >div >span:last-child")
            .evaluateAll((nodes) =>
              nodes.map((node) => {
                const r = document.createRange();
                r.selectNodeContents(node);
                return {
                  wrap: getComputedStyle(node).whiteSpace,
                  rectangles: r.getClientRects().length,
                };
              }),
            );
          assert.ok(
            labels.length > 0 &&
              labels.every((label) => label.wrap === "nowrap" && label.rectangles === 1),
          );
        }
        if (!diagnostics) {
          const fonts = await card.locator(".coverage-rankings-button").evaluate((button) => {
            const sample = document.createElement("button");
            sample.className = "secondary map-fit-button";
            sample.textContent = "Fit routes";
            sample.style.cssText = "position:fixed;left:-20000px";
            document.body.append(sample);
            const style = (node) => {
              const s = getComputedStyle(node);
              return { family: s.fontFamily, size: s.fontSize, weight: s.fontWeight };
            };
            const result = { rankings: style(button), fit: style(sample) };
            sample.remove();
            return result;
          });
          assert.deepEqual(fonts.rankings, fonts.fit);
        }
        assert.equal(value.transform, "uppercase");
        if (!diagnostics) {
          assert.equal(value.cardWidth, 269);
          assert.equal(value.legendGap, "23px");
          const fit = await card.evaluate((card) => {
            const right =
              card.getBoundingClientRect().right -
              parseFloat(getComputedStyle(card).paddingRight) -
              1;
            return [...card.querySelectorAll(".coverage-legend >div")].every(
              (row) => row.lastElementChild.getBoundingClientRect().right <= right + 0.5,
            );
          });
          assert.equal(fit, true);
        }
        const selection = await card.evaluate((card) =>
          [
            ...card.querySelectorAll(
              "h2,button,.coverage-legend span,.coverage-diagnostic-counts dt,.coverage-diagnostic-counts dd",
            ),
          ].map((node) => ({
            tag: node.tagName,
            selection: getComputedStyle(node).webkitUserSelect,
          })),
        );
        assert.ok(
          selection.length > 0 && selection.every((node) => node.selection === "none"),
          JSON.stringify(selection),
        );
        if (width === 1032) {
          const title = await card.locator("h2").boundingBox();
          await page.evaluate(() => getSelection().removeAllRanges());
          await page.mouse.move(title.x + 2, title.y + title.height / 2);
          await page.mouse.down();
          await page.mouse.move(title.x + title.width - 2, title.y + title.height / 2, {
            steps: 8,
          });
          await page.mouse.up();
          assert.equal(await page.evaluate(() => getSelection().toString()), "");
        }
        await page.screenshot({
          path: path.join(
            output,
            `${width}-${theme}-${diagnostics ? "diagnostic" : "overview"}.png`,
          ),
        });
        results.push({ theme, width, diagnostics, ...value, passed: true });
      }
      await context.close();
      console.log(`${width}-${theme}: both compact headers and Fit/legend spacing passed`);
    }
} finally {
  await browser.close();
  await writeFile(path.join(output, "results.json"), JSON.stringify(results, null, 2) + "\n");
}
