import assert from "node:assert/strict";
import { readFile, mkdir, writeFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { build } from "./browser-fixture.mjs";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const output =
  process.env.UI_ACCEPTANCE_OUTPUT ?? path.join(root, "test-results/road-coverage-layout");
await mkdir(output, { recursive: true });
const touchMode = process.env.UI_TOUCH === "1";
const assets = await readdir(path.join(root, "dist/assets"));
const common = assets.find((name) => /^index-.*\.css$/.test(name)),
  user = assets.find((name) => /^UserApp-.*\.css$/.test(name));
// Exercise the real dialog without WebGL, a map selection write or private route data.
const bundle = await build({
  stdin: {
    resolveDir: root,
    loader: "tsx",
    contents: `import React,{useState} from 'react';import{createRoot}from'react-dom/client';import{RoadCoverageDialog}from'./src/user/map/MapPage';
      const noop=()=>{},selection={id:'A'.repeat(32),range:{startDate:'2026-01-01',endDate:'2026-12-31'},dataGeneration:17,coverageDisplayPolicy:'fixture',coverageDisplayRevision:1};function Fixture(){const[size,setSize]=useState(10),[open,setOpen]=useState(false);window.setFixturePageSize=setSize;return <><button className="secondary coverage-rankings-button" style={{position:'fixed',left:'1rem',top:'50vh',width:'calc(100% - 2rem)'}} onClick={()=>setOpen(true)}>Coverage by road...</button><RoadCoverageDialog open={open} pageSize={size} selection={selection as any} onOpenChange={setOpen} onReturnFocus={noop} onSelectionUnavailable={noop} onShowEntity={noop} onShowWorkout={noop}/></>}createRoot(document.getElementById('root')!).render(<Fixture/>);`,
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
      name: "isolated-road-dialog",
      setup(builder) {
        builder.onLoad({ filter: /\/MapPage\.tsx$/ }, async ({ path: source }) => ({
          contents: (await readFile(source, "utf8")) + "\nexport {RoadCoverageDialog};",
          loader: "tsx",
          resolveDir: path.dirname(source),
        }));
      },
    },
  ],
});
const entities = Array.from({ length: 60 }, (_, index) => ({
  entityId: (index + 1).toString(16).padStart(32, "0").toUpperCase(),
  entityKind: "path",
  name: `Synthetic road ${String(index).padStart(2, "0")} with a long name`,
  localityName: "Synthetic city with a long name",
  regionId: "geofabrik:fixture",
  regionName: "Synthetic Region",
  broadClass: "road",
  rangeWorkoutCount: index + 1,
  rangeFirstDate: "2026-01-01",
  rangeFirstWorkoutId: "B".repeat(32),
  rangeLatestDate: "2026-12-01",
  rangeLatestWorkoutId: "C".repeat(32),
  allTimeWorkoutCount: index + 2,
  allTimeFirstDate: "2025-01-01",
  allTimeFirstWorkoutId: "D".repeat(32),
  allTimeLatestDate: "2026-12-01",
  allTimeLatestWorkoutId: "E".repeat(32),
  bounds: { minimumLongitude: 0, minimumLatitude: 0, maximumLongitude: 1, maximumLatitude: 1 },
}));
const browser = await chromium.launch(),
  results = [];
try {
  for (const theme of ["light", "dark"]) {
    const context = await browser.newContext({
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      reducedMotion: "reduce",
      hasTouch: touchMode,
      isMobile: touchMode,
    });
    const page = await context.newPage(),
      errors = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    await context.route("**/*", async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      assert.equal(url.origin, "https://road-fixture.example.test");
      if (url.pathname.startsWith("/api/")) {
        assert.equal(request.method(), "GET");
        assert.ok(url.pathname.includes("/coverage/paths"));
        return route.fulfill({
          contentType: "application/json",
          body: JSON.stringify({
            pagination: { page: 1, pageSize: 50000, totalItems: entities.length, totalPages: 1 },
            items: entities,
          }),
        });
      }
      if (url.pathname === "/fixture.js")
        return route.fulfill({
          contentType: "application/javascript",
          body: Buffer.from(bundle.outputFiles[0].contents),
        });
      if (url.pathname.startsWith("/assets/"))
        return route.fulfill({
          body: await readFile(path.join(root, "dist", url.pathname.slice(1))),
          contentType: url.pathname.endsWith(".css") ? "text/css" : "font/woff2",
        });
      return route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><html data-theme="${theme}"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/assets/${common}"><link rel="stylesheet" href="/assets/${user}"></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>`,
      });
    });
    await page.goto("https://road-fixture.example.test/");
    const opener = page.getByRole("button", { name: "Coverage by road...", exact: true });
    await opener.press("Enter");
    await page.getByRole("dialog", { name: "Road Coverage", exact: true }).waitFor();
    await page.getByRole("button", { name: /Synthetic road 59/ }).waitFor();
    const unnamed = page.getByRole("checkbox", { name: "Show unnamed roads and paths" });
    const close = page.getByRole("button", { name: "Close Road Coverage", exact: true });
    const search = page.getByRole("searchbox");
    await expect(unnamed).toHaveAttribute("aria-keyshortcuts", "U");
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.locator(".pagination-position")).toHaveText("Page 2 of 6");
    await close.focus();
    await page.keyboard.press("u");
    await expect(unnamed).toBeChecked();
    await expect(page.locator(".pagination-position")).toHaveText("Page 1 of 6");
    await page.keyboard.press("Shift+U");
    await expect(unnamed).not.toBeChecked();
    await expect(close).toBeFocused();
    await search.fill("u");
    await page.keyboard.press("u");
    await expect(search).toHaveValue("uu");
    await expect(unnamed).not.toBeChecked();
    await search.fill("");
    await page.getByRole("button", { name: /Synthetic road 59/ }).waitFor();
    await page.evaluate(() => document.fonts.ready);
    const target = page.locator(".road-coverage-table th").nth(3).getByRole("button");
    const targetBox = await target.boundingBox();
    await page.getByRole("button", { name: "Close Road Coverage", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Road Coverage", exact: true })).toBeHidden();
    await opener.evaluate(
      (node, y) => {
        node.style.top = `${y - node.getBoundingClientRect().height / 2}px`;
      },
      targetBox.y + targetBox.height / 2,
    );
    if (touchMode)
      await page.touchscreen.tap(
        targetBox.x + targetBox.width / 2,
        targetBox.y + targetBox.height / 2,
      );
    else
      await page.mouse.click(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2);
    await expect(target).toBeVisible();
    await expect(target.locator("..")).toHaveAttribute("aria-sort", "none");
    await expect(
      page.getByRole("button", { name: "Close Road Coverage", exact: true }),
    ).toBeFocused();
    const session = await context.newCDPSession(page);
    await session.send("DOM.enable");
    const { root: documentRoot } = await session.send("DOM.getDocument", { depth: 0 });
    const { nodeId } = await session.send("DOM.querySelector", {
      nodeId: documentRoot.nodeId,
      selector: ".road-coverage-table th:nth-child(4) button",
    });
    await session.send("CSS.enable");
    await session.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: ["hover"] });
    const background = await target.evaluate((node) => getComputedStyle(node).backgroundColor);
    if (touchMode) assert.equal(background, "rgba(0, 0, 0, 0)");
    else assert.notEqual(background, "rgba(0, 0, 0, 0)");
    await session.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: [] });
    await session.detach();
    if (touchMode) await target.tap();
    else await target.click();
    await expect(target.locator("..")).toHaveAttribute("aria-sort", "ascending");
    await target.press("Enter");
    await expect(target.locator("..")).toHaveAttribute("aria-sort", "descending");
    let desktop;
    for (const width of [1920, 1440, 1376, 1194, 1180, 1032, 834, 820, 744, 1920]) {
      await page.evaluate(() => window.setFixturePageSize(10));
      await expect(page.locator(".table-viewport").first()).toHaveAttribute(
        "style",
        /--table-viewport-rows: 10/,
      );
      await page.setViewportSize({ width, height: 1080 });
      const measure = () =>
        page.locator(".road-coverage-table").evaluate((table) => {
          const viewport = table.parentElement,
            headers = [...table.querySelectorAll("thead th")];
          return {
            available: viewport.clientWidth,
            width: table.getBoundingClientRect().width,
            scrollWidth: viewport.scrollWidth,
            inline: table.style.width,
            slots: table.closest(".table-viewport").style.getPropertyValue("--table-viewport-rows"),
            columns: headers.map((header) => {
              const label = header.querySelector(".column-label"),
                arrow = header.querySelector(".sort-indicator"),
                button = header.querySelector("button"),
                r = document.createRange();
              r.selectNodeContents(label);
              const text = r.getBoundingClientRect(),
                box = label.getBoundingClientRect(),
                cell = header.getBoundingClientRect(),
                a = arrow.getBoundingClientRect(),
                b = button.getBoundingClientRect();
              return {
                label: label.textContent,
                width: cell.width,
                textWidth: text.width,
                labelWidth: box.width,
                textOverflow: getComputedStyle(label).textOverflow,
                rightFits: a.right <= b.right + 1,
              };
            }),
          };
        });
      await expect
        .poll(async () => {
          const m = await measure();
          return m.columns.every(
            (column) =>
              column.textOverflow === "clip" &&
              column.textWidth <= column.labelWidth + 1 &&
              column.rightFits,
          );
        })
        .toBe(true);
      await page.waitForTimeout(60);
      const state = await measure();
      if (width === 1920) {
        assert.ok(parseFloat(state.inline) > 0);
        if (desktop)
          assert.deepEqual(
            state.columns.map((c) => c.width),
            desktop.columns.map((c) => c.width),
          );
        else desktop = state;
      }
      if (width === 1376) {
        assert.ok(state.scrollWidth <= state.available + 1, JSON.stringify(state));
      }
      for (const size of [10, 50, 100]) {
        await page.evaluate((size) => window.setFixturePageSize(size), size);
        await expect(page.locator(".table-viewport").first()).toHaveAttribute(
          "style",
          new RegExp(`--table-viewport-rows: ${size === 10 ? 10 : 25}`),
        );
        await expect(page.locator(".road-coverage-table tbody tr:not([hidden])")).toHaveCount(
          Math.min(size, entities.length),
        );
      }
      results.push({
        theme,
        touchMode,
        openingHoverBackground: background,
        viewportWidth: width,
        ...state,
      });
      if ([1920, 1376, 744].includes(width))
        await page.screenshot({ path: path.join(output, `${theme}-${width}.png`) });
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
} finally {
  await writeFile(path.join(output, "browser.json"), JSON.stringify(results, null, 2));
  await browser.close();
}
console.log(
  JSON.stringify({
    cases: results.length,
    headersUnclipped: true,
    desktopRestored: true,
    preference10AndLargerPages: true,
  }),
);
