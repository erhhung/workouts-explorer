import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "./browser-fixture.mjs";
import { chromium, expect } from "@playwright/test";
const root = fileURLToPath(new URL("../../", import.meta.url)),
  output = process.env.UI_ACCEPTANCE_OUTPUT ?? path.join(root, "test-results/dialog-accessory");
await mkdir(output, { recursive: true });
const assets = await readdir(path.join(root, "dist/assets")),
  styles = ["index", "UserApp"].map((prefix) =>
    assets.find((name) => new RegExp("^" + prefix + "-.*\\.css$").test(name)),
  );
const bundle = await build({
  stdin: {
    resolveDir: root,
    loader: "tsx",
    contents: `import React from'react';import{createRoot}from'react-dom/client';import{CustomDateRangeDialog}from'./src/user/components/CustomDateRangeDialog';createRoot(document.getElementById('root')).render(<CustomDateRangeDialog open onOpenChange={()=>{}} range="2026-01-01/2026-02-01" onApply={()=>{}}/>);`,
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
    for (const viewport of [
      { width: 1032, height: 1290 },
      { width: 1376, height: 1080 },
      { width: 1920, height: 1200 },
    ]) {
      const context = await browser.newContext({ viewport, hasTouch: true, deviceScaleFactor: 2 }),
        page = await context.newPage(),
        errors = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      await context.route("**/*", async (route) => {
        const u = new URL(route.request().url());
        assert.equal(u.origin, "https://dialog-accessory.example.test");
        assert.equal(route.request().method(), "GET");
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
      await page.goto("https://dialog-accessory.example.test/");
      const dialog = page.getByRole("dialog", { name: "Custom date range", exact: true });
      await expect(dialog).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(180);
      const measure = () =>
        page.evaluate(() => {
          const d = document.querySelector(".custom-range-dialog"),
            p = document.querySelector("[data-date-calendar]"),
            r = (n) => {
              const b = n.getBoundingClientRect();
              return {
                top: b.top,
                left: b.left,
                width: b.width,
                height: b.height,
                bottom: b.bottom,
              };
            };
          return {
            dialog: r(d),
            popup: p && r(p),
            side: p?.dataset.side,
            focus: document.activeElement?.getAttribute("name"),
            visual: visualViewport.height,
          };
        });
      const resize = (height) =>
        page.evaluate((height) => {
          Object.defineProperty(visualViewport, "height", {
            configurable: true,
            get: () => height,
          });
          visualViewport.dispatchEvent(new Event("resize"));
        }, height);
      const initial = await measure();
      for (const index of [0, 1]) {
        await dialog.getByRole("button", { name: "Show calendar picker" }).nth(index).click();
        await expect(page.locator("[data-date-calendar]")).toBeVisible();
        await page.waitForTimeout(180);
        const opened = await measure();
        assert.deepEqual(opened.dialog, initial.dialog);
        const steps = [];
        for (const height of [viewport.height - 66, viewport.height - 71]) {
          assert.ok(opened.popup.bottom < height - 8, JSON.stringify({ opened, height }));
          await resize(height);
          await page.waitForTimeout(80);
          const current = await measure();
          assert.deepEqual(current.dialog, initial.dialog);
          assert.deepEqual(current.popup, opened.popup);
          assert.equal(current.side, opened.side);
          steps.push(current);
        }
        await page.keyboard.press("Escape");
        await resize(viewport.height);
        await page.waitForTimeout(50);
        results.push({ theme, viewport, index, initial, opened, steps, passed: true });
      }
      const cramped = initial.dialog.bottom + 8;
      await resize(cramped);
      await page.waitForTimeout(80);
      const moved = await measure();
      assert.ok(
        Math.abs(moved.dialog.bottom - (cramped - 16)) < 1,
        JSON.stringify({ cramped, moved }),
      );
      assert.deepEqual(errors, []);
      await context.close();
      console.log(
        `${viewport.width}-${theme}: two accessory steps stable; genuine clipping still constrained`,
      );
    }
} finally {
  await browser.close();
  await writeFile(path.join(output, "results.json"), JSON.stringify(results, null, 2) + "\n");
}
