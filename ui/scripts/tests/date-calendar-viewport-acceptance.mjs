import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "./browser-fixture.mjs";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const output =
  process.env.UI_ACCEPTANCE_OUTPUT ?? path.join(root, "test-results/date-calendar-viewport");
await mkdir(output, { recursive: true });
const assets = await readdir(path.join(root, "dist/assets"));
const stylesheet = assets.find((name) => /^index-.*\.css$/.test(name));
assert.ok(stylesheet, "Build the UI first.");
const bundle = await build({
  stdin: {
    resolveDir: root,
    loader: "tsx",
    contents: `import React,{useState}from'react';import{createRoot}from'react-dom/client';import{DateInput}from'./src/common/components/DateInput';
      function Fixture(){const[range,setRange]=useState(false);return <>
        <label><input type="radio" name="range" onChange={()=>setRange(true)}/>Specific date range</label>
        {range&&<div id="fixture-fields" style={{position:'absolute',top:'440.78125px',left:'69px',display:'flex',gap:'20px'}}>
          {['Start date','End date'].map((label,i)=><label key={label} style={{display:'block',width:'356.8125px'}}>{label}<DateInput id={'fixture-date-'+i} aria-label={label}/></label>)}
        </div>}
      </>};createRoot(document.getElementById('root')).render(<Fixture/>);`,
  },
  bundle: true,
  write: false,
  format: "iife",
  platform: "browser",
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: process.env.UI_CALENDAR_BASELINE
    ? [
        {
          name: "baseline-padding",
          setup(build) {
            build.onLoad({ filter: /\/DateInput\.tsx$/ }, async (args) => ({
              contents: (await readFile(args.path, "utf8")).replace(
                "collisionPadding={8}",
                "collisionPadding={12}",
              ),
              loader: "tsx",
            }));
          },
        },
      ]
    : [],
});
const html = (theme) =>
  `<!doctype html><html data-theme="${theme}"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/assets/${stylesheet}"><style>*,*::before,*::after{animation:none!important;transition:none!important}</style></head><body><div id="root"></div><script src="/date-calendar-fixture.js"></script></body></html>`;
await writeFile(path.join(output, "fixture.js"), bundle.outputFiles[0].contents);
await writeFile(path.join(output, "fixture.html"), html("dark"));
const results = [],
  browser = await chromium.launch();
try {
  for (const theme of ["light", "dark"])
    for (const viewport of [
      { width: 1376, height: 946 },
      { width: 1024, height: 1366 },
    ]) {
      const context = await browser.newContext({ viewport, deviceScaleFactor: 2, hasTouch: true }),
        page = await context.newPage(),
        errors = [];
      page.on("pageerror", (error) => errors.push(String(error)));
      await context.route("**/*", async (route) => {
        const req = route.request(),
          url = new URL(req.url());
        assert.equal(url.origin, "https://date-calendar-fixture.example.test");
        assert.equal(req.method(), "GET");
        if (url.pathname === "/fixture")
          return route.fulfill({ contentType: "text/html", body: html(theme) });
        if (url.pathname === "/date-calendar-fixture.js")
          return route.fulfill({
            contentType: "application/javascript",
            body: Buffer.from(bundle.outputFiles[0].contents),
          });
        if (url.pathname.startsWith("/assets/"))
          return route.fulfill({
            contentType: url.pathname.endsWith(".css") ? "text/css" : "font/woff2",
            body: await readFile(path.join(root, "dist", url.pathname)),
          });
        throw new Error(`Unexpected fixture request ${url.pathname}`);
      });
      await page.goto("https://date-calendar-fixture.example.test/fixture");
      await page.getByRole("radio", { name: "Specific date range" }).check();
      await page.evaluate(() => document.fonts.ready);
      const measure = () =>
        page.evaluate(() => {
          const c = document.querySelector("[data-date-calendar]"),
            a = document.activeElement.closest(".date-input-control");
          return {
            side: c.dataset.side,
            popup: c.getBoundingClientRect().toJSON(),
            anchor: a.getBoundingClientRect().toJSON(),
            available: parseFloat(getComputedStyle(c).maxHeight),
            visual: visualViewport.height,
            scroll: scrollY,
          };
        });
      for (const [index, label] of ["Start date", "End date"].entries()) {
        await page.getByRole("button", { name: "Show calendar picker" }).nth(index).click();
        await expect(page.locator("[data-date-calendar]")).toHaveAttribute("data-side", "bottom");
        const initial = await measure(),
          height = viewport.height - 71;
        await page.evaluate(
          ({ height, popupHeight, anchorHeight, anchorTop }) => {
            const fields = document.getElementById("fixture-fields");
            fields.style.top =
              parseFloat(fields.style.top) +
              height -
              9.65625 -
              12 -
              anchorHeight -
              popupHeight -
              anchorTop +
              "px";
            dispatchEvent(new Event("resize"));
          },
          {
            height,
            popupHeight: initial.popup.height,
            anchorHeight: initial.anchor.height,
            anchorTop: initial.anchor.top,
          },
        );
        await expect
          .poll(async () => Math.abs((await measure()).popup.bottom - (height - 9.65625)))
          .toBeLessThan(1);
        await page.evaluate((height) => {
          Object.defineProperty(visualViewport, "height", {
            configurable: true,
            get: () => height,
          });
          visualViewport.dispatchEvent(new Event("resize"));
        }, height);
        await page.waitForFunction(() => {
          const c = document.querySelector("[data-date-calendar]");
          return (
            c.dataset.side === "top" ||
            c.getBoundingClientRect().bottom +
              parseFloat(getComputedStyle(c).maxHeight) -
              c.getBoundingClientRect().height <
              visualViewport.height
          );
        });
        const accessory = await measure();
        assert.equal(accessory.side, "bottom", JSON.stringify(accessory));
        assert.ok(
          accessory.popup.bottom <= height - 8 && accessory.popup.bottom >= height - 11,
          JSON.stringify(accessory),
        );
        assert.ok(Math.abs(accessory.popup.top - accessory.anchor.bottom - 12) < 1);
        assert.ok(Math.abs(accessory.popup.right - accessory.anchor.right) < 1);
        const cramped = height - 40;
        await page.evaluate((height) => {
          Object.defineProperty(visualViewport, "height", {
            configurable: true,
            get: () => height,
          });
          visualViewport.dispatchEvent(new Event("resize"));
        }, cramped);
        await expect(page.locator("[data-date-calendar]")).toHaveAttribute("data-side", "top");
        await expect(page.getByRole("combobox", { name: label })).toBeFocused();
        await page.keyboard.press("Escape");
        await page.evaluate((height) => {
          Object.defineProperty(visualViewport, "height", {
            configurable: true,
            get: () => height,
          });
          visualViewport.dispatchEvent(new Event("resize"));
        }, viewport.height);
        results.push({ theme, viewport, label, initial, accessory, passed: true });
      }
      assert.deepEqual(errors, []);
      await context.close();
      console.log(`${viewport.width}x${viewport.height}-${theme}: both fields passed`);
    }
} finally {
  await browser.close();
  await writeFile(path.join(output, "results.json"), JSON.stringify(results, null, 2) + "\n");
}
