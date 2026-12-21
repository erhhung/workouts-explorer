import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "./browser-fixture.mjs";
import { chromium } from "@playwright/test";
const root = fileURLToPath(new URL("../../", import.meta.url)),
  output = process.env.UI_ACCEPTANCE_OUTPUT ?? path.join(root, "test-results/pagination-spacing");
await mkdir(output, { recursive: true });
const assets = await readdir(path.join(root, "dist/assets")),
  styles = ["index", "UserApp", "AdminApp"].map((prefix) =>
    assets.find((name) => new RegExp("^" + prefix + "-.*\\.css$").test(name)),
  );
const bundle = await build({
  stdin: {
    resolveDir: root,
    loader: "tsx",
    contents: `import React,{useState}from'react';import{createRoot}from'react-dom/client';import{PageNavigation}from'./src/common/components/PageNavigation';import{TableFooter}from'./src/common/components/DataTable';function Fixture(){const[value,setValue]=useState({page:1,totalPages:587});window.setPager=(page,totalPages)=>setValue({page,totalPages});return <>{['Workouts Log','Task History','Road Coverage'].map(label=><section key={label} className={label==='Road Coverage'?'compact-dialog stats-path-dialog':'sync-card'} style={{margin:'16px',padding:'16px',position:'relative'}}><TableFooter className={label==='Road Coverage'?'dialog-actions':''}><PageNavigation label={label} value={value} onPage={page=>setValue({...value,page})}/></TableFooter></section>)}</>};createRoot(document.getElementById('root')).render(<Fixture/>);`,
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
    for (const width of [744, 1032, 1376, 1920]) {
      const context = await browser.newContext({
          viewport: { width, height: 1000 },
          deviceScaleFactor: 2,
          hasTouch: width < 1440,
        }),
        page = await context.newPage();
      await context.route("**/*", async (route) => {
        const u = new URL(route.request().url());
        assert.equal(u.origin, "https://pagination-fixture.example.test");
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
      await page.goto("https://pagination-fixture.example.test/");
      await page.evaluate(() => document.fonts.ready);
      for (const total of [1, 12, 587, 2000]) {
        let first;
        for (const current of [...new Set([1, total])]) {
          await page.evaluate(({ current, total }) => window.setPager(current, total), {
            current,
            total,
          });
          await page.waitForFunction(
            ({ current, total }) =>
              document.querySelector(".pagination-position>span")?.textContent ===
              "Page " + current + " of " + total,
            { current, total },
          );
          const rows = await page.locator(".pagination").evaluateAll((nodes) =>
            nodes.map((node) => {
              const slot = node.querySelector(".pagination-position"),
                previous = slot.previousElementSibling,
                next = slot.nextElementSibling,
                range = document.createRange();
              range.selectNodeContents(slot.firstElementChild);
              const s = slot.getBoundingClientRect(),
                text = range.getBoundingClientRect();
              return {
                label: node.getAttribute("aria-label"),
                width: s.width,
                left: s.left - previous.getBoundingClientRect().right,
                right: next.getBoundingClientRect().left - s.right,
                textLeft: text.left - previous.getBoundingClientRect().right,
                textRight: next.getBoundingClientRect().left - text.right,
                text: slot.textContent,
                selection: getComputedStyle(slot).webkitUserSelect,
                innerSelection: getComputedStyle(slot.firstElementChild).webkitUserSelect,
                sampleSelection: getComputedStyle(slot, "::before").webkitUserSelect,
              };
            }),
          );
          for (const row of rows) {
            assert.equal(row.selection, "none");
            assert.equal(row.innerSelection, "none");
            assert.equal(row.sampleSelection, "none");
            assert.ok(
              Math.abs(row.left - 16) < 0.2 && Math.abs(row.right - 16) < 0.2,
              JSON.stringify(row),
            );
            if (current === total)
              assert.ok(
                Math.abs(row.textLeft - 16) < 1 && Math.abs(row.textRight - 16) < 1,
                JSON.stringify(row),
              );
            if (first) assert.ok(Math.abs(row.width - first[0].width) < 0.2, JSON.stringify(rows));
          }
          assert.ok(
            rows.every((row) => Math.abs(row.width - rows[0].width) < 0.2),
            JSON.stringify(rows),
          );
          first ??= rows;
          results.push({ theme, width, total, current, rows, passed: true });
        }
      }
      await page.evaluate(() => window.setPager(200, 587));
      for (const name of ["Workouts Log", "Task History", "Road Coverage"]) {
        const nav = page.getByRole("navigation", { name });
        for (let tap = 0; tap < 8; tap++)
          await nav.getByRole("button", { name: "Next", exact: true }).click({ delay: 10 });
        const caption = nav.locator(".pagination-position"),
          r = await caption.boundingBox();
        await page.mouse.move(r.x + 3, r.y + r.height / 2);
        await page.mouse.down();
        await page.mouse.move(r.x + r.width - 3, r.y + r.height / 2, { steps: 6 });
        await page.mouse.up();
        assert.equal(await page.evaluate(() => getSelection().toString()), "");
      }
      await context.close();
      console.log(`${width}-${theme}: shared caption slots and side gaps passed`);
    }
} finally {
  await browser.close();
  await writeFile(path.join(output, "results.json"), JSON.stringify(results, null, 2) + "\n");
}
