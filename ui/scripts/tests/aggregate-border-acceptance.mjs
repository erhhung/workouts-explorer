import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "./browser-fixture.mjs";
import { chromium, expect } from "@playwright/test";
const root = fileURLToPath(new URL("../../", import.meta.url)),
  output = process.env.UI_ACCEPTANCE_OUTPUT ?? path.join(root, "test-results/aggregate-border");
await mkdir(output, { recursive: true });
const source = await readFile(path.join(root, "scripts/tests/main-table-acceptance.mjs"), "utf8");
const data = new Function(
  source.slice(source.indexOf("const range ="), source.indexOf("const profiles =")) +
    ";return {range,type,workout,totals};",
)();
const byType = Array.from({ length: 72 }, (_, index) => ({
  type: {
    ...data.type,
    id: (index + 1).toString(16).padStart(32, "0"),
    displayName:
      ["Running", "Walking", "Cycling", "Climbing", "Swimming", "Hiking"][index % 6] +
      " " +
      (index + 1),
  },
  totals: { ...data.totals, count: 50 },
}));
const assets = await readdir(path.join(root, "dist/assets")),
  styles = ["index", "UserApp"].map((prefix) =>
    assets.find((name) => new RegExp("^" + prefix + "-.*\\.css$").test(name)),
  );
const bundle = await build({
  stdin: {
    resolveDir: root,
    loader: "tsx",
    contents: `import React from'react';import{createRoot}from'react-dom/client';import{QueryClient,QueryClientProvider}from'@tanstack/react-query';import{Summary}from'./src/user/summary/Summary';const prefs={theme:'dark',units:'metric',timezone:'UTC',dateFormat:'mm/dd/yyyy',clockFormat:'24h',firstWeekday:'monday',pageSize:25,recentCustomDateRanges:[],customDateRangeLimit:3,initialized:true,coverageDiagnosticsEnabled:false,dateRange:'last-30-days',workoutColumns:['date','type','duration','distance']};const client=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity}}});createRoot(document.getElementById('root')).render(<QueryClientProvider client={client}><div className="tab-workspace" style={{height:'100dvh'}}><Summary preferences={prefs as any} csrfToken="fixture" onDateRangeSaved={()=>{}}/></div></QueryClientProvider>);`,
  },
  bundle: true,
  write: false,
  format: "iife",
  platform: "browser",
  jsx: "automatic",
  loader: { ".css": "empty" },
  define: { "process.env.NODE_ENV": '"production"' },
});
const browser = await chromium.launch(),
  results = [];
try {
  for (const theme of ["light", "dark"])
    for (const viewport of [
      { width: 834, height: 1124 },
      { width: 1032, height: 1290 },
      { width: 1210, height: 748 },
      { width: 1376, height: 946 },
      { width: 1440, height: 1000 },
    ]) {
      const context = await browser.newContext({ viewport, deviceScaleFactor: 2, hasTouch: true }),
        page = await context.newPage();
      await context.route("**/*", async (route) => {
        const u = new URL(route.request().url());
        assert.equal(u.origin, "https://aggregate-border.example.test");
        assert.equal(route.request().method(), "GET");
        if (u.pathname === "/api/summary")
          return route.fulfill({ json: { range: data.range, totals: data.totals, byType } });
        if (u.pathname === "/api/workouts")
          return route.fulfill({
            json: {
              range: data.range,
              pagination: { page: 1, pageSize: 25, totalItems: 25, totalPages: 1 },
              items: Array.from({ length: 25 }, (_, i) => data.workout(i)),
            },
          });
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
          body: `<!doctype html><html data-theme="${theme}"><head><meta name="viewport" content="width=device-width,initial-scale=1">${styles.map((name) => `<link rel="stylesheet" href="/assets/${name}">`).join("")}${process.env.UI_AGGREGATE_BORDER_BASELINE ? "<style>.table-viewport{isolation:auto}.aggregate-section{z-index:auto}</style>" : ""}</head><body><div id="root"></div><script src="/fixture.js"></script></body></html>`,
        });
      });
      await page.goto("https://aggregate-border.example.test/");
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(600);
      const closed = await page.evaluate(() => {
        const owner = document.querySelector(".tab-workspace");
        return {
          height: owner.clientHeight,
          scrollHeight: owner.scrollHeight,
          panels: [...document.querySelectorAll(".aggregate-breakdown")].map((panel) => ({
            hidden: panel.getAttribute("aria-hidden"),
            height: panel.getBoundingClientRect().height,
          })),
        };
      });
      assert.ok(closed.scrollHeight <= closed.height + 1, JSON.stringify(closed));
      assert.ok(
        closed.panels.every((panel) => panel.hidden === "true" && panel.height === 0),
        JSON.stringify(closed),
      );
      for (const index of [0, 3]) {
        const button = page.locator(".aggregate-card >button").nth(index);
        await button.hover();
        const panel = page.locator(".aggregate-card").nth(index).locator(".aggregate-breakdown");
        const list = panel.locator(".aggregate-breakdown-list");
        await expect(panel).toBeVisible();
        await page.waitForTimeout(160);
        const geometry = await panel.evaluate((panel, index) => {
          const p = panel.getBoundingClientRect(),
            table = document
              .querySelector(".workout-log-viewport .table-viewport")
              .getBoundingClientRect();
          return {
            x: index === 0 ? p.left : p.right - 1,
            y: Math.max(p.top + 12, table.top + 60),
            top: p.top,
            bottom: p.bottom,
            color: getComputedStyle(panel).borderLeftColor,
            scale: devicePixelRatio,
            table,
            inset: (() => {
              const list = panel.querySelector(".aggregate-breakdown-list"),
                box = list.getBoundingClientRect(),
                css = getComputedStyle(panel),
                first = getComputedStyle(list.firstElementChild),
                last = getComputedStyle(list.lastElementChild),
                row = getComputedStyle(list.children[1]);
              return {
                top: box.top - p.top - parseFloat(css.borderTopWidth),
                bottom: p.bottom - box.bottom - parseFloat(css.borderBottomWidth),
                rowGap: parseFloat(row.paddingTop),
                first: parseFloat(first.paddingTop),
                last: parseFloat(last.paddingBottom),
              };
            })(),
          };
        }, index);
        assert.ok(geometry.bottom <= viewport.height - 16 + 0.5, JSON.stringify(geometry));
        assert.ok(Math.abs(geometry.inset.top - 12) < 0.5, JSON.stringify(geometry));
        assert.ok(Math.abs(geometry.inset.bottom - 12) < 0.5, JSON.stringify(geometry));
        assert.equal(geometry.inset.first, 0);
        assert.equal(geometry.inset.last, 0);
        const original = await button.boundingBox(),
          pageScroll = await page.locator(".tab-workspace").evaluate((node) => node.scrollTop);
        await button.focus();
        await page.keyboard.press("End");
        const scrolling = await list.evaluate((node) => ({
          top: node.scrollTop,
          height: node.clientHeight,
          content: node.scrollHeight,
          rows: node.children.length,
          visible: node.parentElement.className,
          maximum: node.parentElement.style.maxHeight,
          overflow: getComputedStyle(node).overflowY,
        }));
        assert.ok(
          scrolling.top > 0 && scrolling.content > scrolling.height,
          JSON.stringify(scrolling),
        );
        assert.equal(await panel.evaluate((node) => node.scrollTop), 0);
        assert.deepEqual(await button.boundingBox(), original);
        assert.equal(
          await page.locator(".tab-workspace").evaluate((node) => node.scrollTop),
          pageScroll,
        );
        await page.keyboard.press("Home");
        assert.ok(geometry.y + 8 < geometry.bottom, JSON.stringify(geometry));
        const png = await page.screenshot({
          path: path.join(output, `${viewport.width}-${theme}-${index}.png`),
        });
        const pixels = await page.evaluate(
          async ({ image, geometry }) => {
            const img = new Image();
            img.src = "data:image/png;base64," + image;
            await img.decode();
            const canvas = document.createElement("canvas");
            canvas.width = img.width;
            canvas.height = img.height;
            const c = canvas.getContext("2d");
            c.drawImage(img, 0, 0);
            const expected = geometry.color
              .match(/[\d.]+/g)
              .slice(0, 3)
              .map(Number);
            let count = 0;
            for (let y = 0; y < 16; y++)
              for (let dx = 0; dx < 2; dx++) {
                const sample = c.getImageData(
                  Math.round(geometry.x * geometry.scale) + dx,
                  Math.round((geometry.y + y / geometry.scale) * geometry.scale),
                  1,
                  1,
                ).data;
                if (expected.every((value, index) => Math.abs(value - sample[index]) < 15)) count++;
              }
            return {
              count,
              expected,
              imageWidth: img.width,
              sample: [
                ...c.getImageData(
                  Math.round(geometry.x * geometry.scale),
                  Math.round(geometry.y * geometry.scale),
                  1,
                  1,
                ).data,
              ],
            };
          },
          { image: png.toString("base64"), geometry },
        );
        assert.ok(pixels.count >= 16, JSON.stringify({ theme, viewport, index, geometry, pixels }));
        results.push({ theme, viewport, index, closed, geometry, pixels, passed: true });
        await page.mouse.move(1, 1);
        if ([834, 1032, 1210].includes(viewport.width) && index === 0) {
          await expect(button).toHaveAttribute("aria-expanded", "false");
          await button.tap();
          await expect(button).toHaveAttribute("aria-expanded", "true");
          const bounds = await panel.boundingBox(),
            card = await button.boundingBox();
          const session = await context.newCDPSession(page),
            x = bounds.x + bounds.width / 2,
            y = bounds.y + 80;
          await session.send("Input.dispatchTouchEvent", {
            type: "touchStart",
            touchPoints: [{ x, y }],
          });
          for (let step = 1; step <= 8; step++) {
            await session.send("Input.dispatchTouchEvent", {
              type: "touchMove",
              touchPoints: [{ x, y: y - step * 12 }],
            });
            await page.waitForTimeout(20);
          }
          await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
          await expect.poll(() => list.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
          assert.deepEqual(await button.boundingBox(), card);
          await page.getByRole("heading", { name: "Range totals" }).tap();
        }
      }
      await page.getByRole("heading", { name: "Range totals" }).tap();
      await expect(page.locator(".aggregate-card.is-visible")).toHaveCount(0);
      const footer = page.locator(".table-footer"),
        beforeFooter = await footer.boundingBox(),
        session = await context.newCDPSession(page),
        x = beforeFooter.x + beforeFooter.width * 0.2,
        y = beforeFooter.y + 8;
      await session.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x, y }],
      });
      for (let step = 1; step <= 6; step++)
        await session.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x, y: y - step * 20 }],
        });
      await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await session.detach();
      await page.waitForTimeout(160);
      const after = await page.locator(".tab-workspace").evaluate((node) => ({
        top: node.scrollTop,
        height: node.clientHeight,
        content: node.scrollHeight,
      }));
      assert.equal(after.top, 0, JSON.stringify(after));
      assert.ok(after.content <= after.height + 1, JSON.stringify(after));
      assert.deepEqual(await footer.boundingBox(), beforeFooter);
      const filters = [];
      for (const header of await page.locator(".workout-column-trigger:visible").all()) {
        await header.scrollIntoViewIfNeeded();
        const box = await header.boundingBox(),
          input = await context.newCDPSession(page),
          x = box.x + box.width / 2,
          y = box.y + box.height / 2;
        await input.send("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: [{ x, y }],
        });
        const popup = page.locator(".workout-column-menu");
        try {
          await expect(popup).toBeVisible();
        } finally {
          await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
          await input.detach();
        }
        const bounds = await popup.boundingBox();
        assert.ok(
          bounds.x >= 15.5 &&
            bounds.y >= 15.5 &&
            bounds.x + bounds.width <= viewport.width - 15.5 &&
            bounds.y + bounds.height <= viewport.height - 15.5,
          JSON.stringify({ viewport, bounds }),
        );
        filters.push(bounds);
        if (await popup.locator(".workout-filter-operator").count()) {
          await popup.getByRole("button", { name: "Enable", exact: true }).click();
          await popup.getByRole("button", { name: "Comparison operator" }).click();
          const menu = page.locator(".workout-comparison-menu"),
            sub = await menu.boundingBox();
          assert.ok(
            sub.x >= 15.5 &&
              sub.y >= 15.5 &&
              sub.x + sub.width <= viewport.width - 15.5 &&
              sub.y + sub.height <= viewport.height - 15.5,
            JSON.stringify({ viewport, sub }),
          );
          await page.keyboard.press("Escape");
        }
        await popup.getByRole("button", { name: "Cancel", exact: true }).click();
        await expect(popup).toHaveCount(0);
      }
      results.push({ theme, viewport, closed, pagerDrag: after, filters, passed: true });
      await context.close();
      console.log(`${viewport.width}-${theme}: both outer borders passed`);
    }
} finally {
  await browser.close();
  await writeFile(path.join(output, "results.json"), JSON.stringify(results, null, 2) + "\n");
}
