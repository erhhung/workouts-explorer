import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "./browser-fixture.mjs";
import { chromium, expect } from "@playwright/test";
const root = fileURLToPath(new URL("../../", import.meta.url)),
  output = process.env.UI_ACCEPTANCE_OUTPUT ?? path.join(root, "test-results/pane-motion");
await mkdir(output, { recursive: true });
const assets = await readdir(path.join(root, "dist/assets")),
  styles = ["index", "UserApp", "AdminApp"].map((prefix) =>
    assets.find((name) => new RegExp("^" + prefix + "-.*\\.css$").test(name)),
  );
const bundle = await build({
  stdin: {
    resolveDir: root,
    loader: "tsx",
    contents: `import React from'react';import{createRoot}from'react-dom/client';import{NavigationPane}from'./src/common/components/NavigationPane';const mode=new URL(location.href).searchParams.get('mode'),automatic=mode==='Map';createRoot(document.getElementById('root')).render(<main className={automatic?'map-page':'stats-page admin-page'} style={{height:'100dvh'}}><NavigationPane title={automatic?'Workout Routes':mode} {...(automatic?{autoCollapseCanvasWidth:696,headingSelector:'legend'}:{})}>{automatic?<div className="map-controls"><button>Select date range</button><button>Select base map</button><fieldset><legend>Workout Routes</legend>{Array.from({length:60},(_,i)=><button key={i}>Route {i+1}</button>)}</fieldset></div>:<>{Array.from({length:30},(_,i)=><button key={i}>Section {i+1}</button>)}</>}</NavigationPane><section className="stats-report-viewport map-stage" data-content><div>Retained content</div></section></main>);`,
  },
  bundle: true,
  write: false,
  format: "iife",
  platform: "browser",
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
});
const browser = await chromium.launch(),
  results = [];
try {
  for (const theme of ["light", "dark"])
    for (const mode of ["Stats", "Accounts", "Settings", "Map"]) {
      const context = await browser.newContext({
          viewport: { width: 1032, height: 1290 },
          deviceScaleFactor: 2,
          hasTouch: true,
        }),
        page = await context.newPage();
      await page.addInitScript(() =>
        localStorage.setItem("workouts:navigation-pane:collapsed", "true"),
      );
      await context.route("**/*", async (route) => {
        const u = new URL(route.request().url());
        assert.equal(u.origin, "https://pane-motion.example.test");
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
      await page.goto(`https://pane-motion.example.test/?mode=${mode}`);
      await page.mouse.move(1000, 1000);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(350);
      const pane = page.locator(".navigation-pane"),
        rail = pane.locator(".navigation-pane-rail");
      await expect(rail).toBeVisible();
      const track = () =>
        page.evaluate(() => {
          const pane = document.querySelector(".navigation-pane"),
            content = document.querySelector("[data-content]"),
            samples = [],
            start = performance.now();
          window.paneMotion = { samples, done: false };
          function frame() {
            const p = pane.getBoundingClientRect(),
              c = content.getBoundingClientRect();
            samples.push({
              ms: performance.now() - start,
              width: p.width,
              contentX: c.x,
              contentWidth: c.width,
              railVisible: !pane.querySelector(".navigation-pane-rail").hidden,
              contentVisible: pane.querySelector(".navigation-pane-content").dataset.visible,
            });
            if (performance.now() - start < 650) requestAnimationFrame(frame);
            else window.paneMotion.done = true;
          }
          requestAnimationFrame(frame);
        });
      await track();
      await rail.tap();
      await page.waitForFunction(() => window.paneMotion.done);
      const opening = await page.evaluate(() => window.paneMotion.samples);
      await track();
      await page.mouse.click(1000, 1000);
      await page.waitForFunction(() => window.paneMotion.done);
      const closing = await page.evaluate(() => window.paneMotion.samples);
      const closedWidth = Math.min(...closing.map((s) => s.width)),
        finished = closing.find((s) => s.width <= closedWidth + 0.75),
        railReady = closing.find((s) => s.railVisible);
      assert.ok(finished && railReady && railReady.ms <= finished.ms + 35, JSON.stringify(closing));
      for (const samples of [opening, closing]) {
        const widths = samples.map((s) => s.width),
          minimum = Math.min(...widths),
          maximum = Math.max(...widths);
        assert.ok(maximum - minimum > 250, JSON.stringify(samples));
        assert.ok(
          samples.filter((s) => s.width > minimum + 1 && s.width < maximum - 1).length >= 3,
          JSON.stringify(samples),
        );
        assert.ok(
          samples.every(
            (s) =>
              Math.abs(s.contentX - samples[0].contentX) < 0.1 &&
              Math.abs(s.contentWidth - samples[0].contentWidth) < 0.1,
          ),
          JSON.stringify(samples),
        );
      }
      results.push({ theme, mode, opening, closing, passed: true });
      await context.close();
      console.log(`${mode}-${theme}: prepared-content 300ms open/close interpolation passed`);
    }
} finally {
  await browser.close();
  await writeFile(path.join(output, "results.json"), JSON.stringify(results, null, 2) + "\n");
}
