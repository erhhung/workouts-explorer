import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "./browser-fixture.mjs";
import ts from "typescript";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const output =
  process.env.UI_ACCEPTANCE_OUTPUT ?? path.join(root, "test-results/coverage-diagnostics");
await mkdir(output, { recursive: true });
const source = await readFile(path.join(root, "src/user/map/MapPage.test.tsx"), "utf8");
const fixture = new Function(
  ts.transpileModule(
    source.slice(source.indexOf("const baseMaps"), source.indexOf("beforeEach(")) +
      ";return {config,preferences,selection,diagnostic,rawRoutePoints};",
    { compilerOptions: { target: ts.ScriptTarget.ES2022 } },
  ).outputText,
)();
fixture.config.features.coverageMatcherDiagnostics = true;
fixture.config.baseMaps.fallbackFamilyId = "outdoor";
fixture.diagnostic.overlay.features.push({
  ...fixture.diagnostic.overlay.features[0],
  geometry: {
    type: "LineString",
    coordinates: [
      [-105.26, 39.91],
      [-105.22, 39.96],
    ],
  },
  properties: {
    ...fixture.diagnostic.overlay.features[0].properties,
    portionOrdinal: 2,
    physicalSegmentId: "9".repeat(32),
    evidenceClass: "rejected",
  },
});
for (const feature of fixture.diagnostic.overlay.features)
  feature.properties.tags = {
    surface: "concrete:plates",
    wheelchair: "yes",
    highway: "footway",
    footway: "sidewalk",
    lit: "yes",
    smoothness: "good",
    access: "yes",
    "workouts:residential_access": "shared",
    "workouts:residential_access_reason": "multiple_residential_units",
    "workouts:residential_context_evidence": JSON.stringify([
      { id: 381223007, type: "way", version: 4 },
      { id: 381223018, type: "way", version: 4 },
      { id: 381225911, type: "way", version: 4 },
    ]),
    "workouts:residential_context_version": "1",
    "workouts:residential_home_units": "3",
  };
const assets = await readdir(path.join(root, "dist/assets"));
const styles = [
  assets.find((name) => /^index-.*\.css$/.test(name)),
  assets.find((name) => /^UserApp-.*\.css$/.test(name)),
];
assert.ok(styles.every(Boolean), "Build the UI first.");
const bundle = await build({
  stdin: {
    resolveDir: root,
    loader: "tsx",
    contents: `import React from'react';import{createRoot}from'react-dom/client';import library from'maplibre-gl';import MapPage from'./src/user/map/MapPage';const Original=library.Map;library.Map=class extends Original{constructor(options){super(options);window.diagnosticMap=this;window.diagnosticErrors=[];this.on('error',event=>window.diagnosticErrors.push(String(event.error)));}};const fixture=${JSON.stringify(fixture)};fixture.preferences.theme=new URL(location.href).searchParams.get('theme');createRoot(document.getElementById('root')).render(<MapPage config={fixture.config} preferences={fixture.preferences} csrfToken="fixture" dateRange="last-30-days" onDateRangeSelected={()=>{}}/>);`,
  },
  bundle: true,
  write: false,
  format: "iife",
  platform: "browser",
  jsx: "automatic",
  loader: { ".css": "empty" },
  define: { "process.env.NODE_ENV": '"production"' },
});
const browser = process.env.PLAYWRIGHT_WS
    ? await chromium.connect(process.env.PLAYWRIGHT_WS)
    : await chromium.launch(),
  results = [];
try {
  for (const theme of ["light", "dark"])
    for (const viewport of [
      { width: 820, height: 1180 },
      { width: 1376, height: 946 },
      { width: 1440, height: 1000 },
    ]) {
      const context = await browser.newContext({
          viewport,
          deviceScaleFactor: 2,
          hasTouch: true,
          reducedMotion: "reduce",
        }),
        page = await context.newPage(),
        errors = [];
      page.on("pageerror", (error) => errors.push(String(error)));
      page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
      });
      await context.route("**/*", async (route) => {
        const request = route.request(),
          url = new URL(request.url());
        assert.ok(
          ["https://diagnostic-fixture.example.test", "https://tiles.example.test"].includes(
            url.origin,
          ),
        );
        if (url.pathname === "/api/maps" && request.method() === "POST")
          return route.fulfill({ json: fixture.selection });
        if (url.pathname.endsWith("/coverage-diagnostic-runs")) {
          assert.equal(url.searchParams.get("includeRejected"), "true");
          return route.fulfill({ status: 201, json: fixture.diagnostic });
        }
        if (url.pathname.endsWith("/route/points"))
          return route.fulfill({ json: fixture.rawRoutePoints });
        if (url.pathname.endsWith(".pbf")) return route.fulfill({ status: 204 });
        if (url.pathname.startsWith("/api/maps/") && request.method() === "DELETE")
          return route.fulfill({ status: 204 });
        if (url.pathname.endsWith(".json") && url.origin === "https://tiles.example.test")
          return route.fulfill({
            json: {
              version: 8,
              sources: { roads: { type: "geojson", data: fixture.diagnostic.overlay } },
              layers: [
                {
                  id: "background",
                  type: "background",
                  paint: { "background-color": theme === "dark" ? "#19251f" : "#e4ece5" },
                },
                {
                  id: "base-roads",
                  type: "line",
                  source: "roads",
                  paint: {
                    "line-color": theme === "dark" ? "#34443b" : "#7f8b82",
                    "line-width": 3,
                  },
                },
              ],
            },
          });
        if (url.pathname === "/fixture.js")
          return route.fulfill({
            contentType: "application/javascript",
            body: Buffer.from(bundle.outputFiles[0].contents),
          });
        if (url.pathname === "/maplibre.css")
          return route.fulfill({
            contentType: "text/css",
            body: await readFile(path.join(root, "node_modules/maplibre-gl/dist/maplibre-gl.css")),
          });
        if (url.pathname.startsWith("/assets/"))
          return route.fulfill({
            contentType: url.pathname.endsWith(".css") ? "text/css" : "font/woff2",
            body: await readFile(path.join(root, "dist", url.pathname)),
          });
        if (url.pathname === "/fixture")
          return route.fulfill({
            contentType: "text/html",
            body: `<!doctype html><html data-theme="${theme}"><head>${styles.map((name) => `<link rel="stylesheet" href="/assets/${name}">`).join("")}<link rel="stylesheet" href="/maplibre.css"><style>#root{height:100dvh}.map-page{height:100%}</style></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>`,
          });
        throw new Error(`Unexpected fixture request: ${request.method()} ${url.pathname}`);
      });
      await page.goto(`https://diagnostic-fixture.example.test/fixture?theme=${theme}`);
      const mapPane = page.getByRole("complementary", { name: "Map controls" });
      if ((await mapPane.getAttribute("data-open")) === "false")
        await mapPane.getByRole("button", { name: "Preview Workout Routes navigation" }).click();
      await page.getByRole("button", { name: /Running.*8\/8\/2026/ }).click();
      await page.getByRole("button", { name: "Coverage", exact: true }).click();
      await page
        .waitForFunction(
          () =>
            window.diagnosticMap?.getLayer("coverage-diagnostic-rejected") &&
            window.diagnosticMap.isSourceLoaded("coverage-diagnostic-overlay") &&
            !window.diagnosticMap.isMoving(),
        )
        .catch(async (error) => {
          await writeFile(
            path.join(output, "failure.json"),
            JSON.stringify(
              {
                errors,
                state: await page.evaluate(() => ({
                  map: !!window.diagnosticMap,
                  body: document.body.innerText,
                  layers: window.diagnosticMap?.getStyle()?.layers.map((l) => l.id),
                  mapErrors: window.diagnosticErrors,
                  loaded: window.diagnosticMap?.isStyleLoaded(),
                  moving: window.diagnosticMap?.isMoving(),
                  sources: window.diagnosticMap?.getStyle()?.sources,
                  canvas: window.diagnosticMap?.getCanvas().getBoundingClientRect().toJSON(),
                })),
              },
              null,
              2,
            ),
          );
          throw error;
        });
      await page.evaluate(() => {
        const map = window.diagnosticMap;
        map.jumpTo({ center: [-105.24, 39.935], zoom: 13 });
        map.panBy([-(map.getCanvas().clientWidth / 2 - 32), 0], { duration: 0 });
      });
      await page.waitForFunction(
        () =>
          window.diagnosticMap.queryRenderedFeatures(
            window.diagnosticMap.project([-105.24, 39.935]),
            { layers: ["coverage-diagnostic-rejected"] },
          ).length > 0,
      );
      const point = await page.evaluate(() => {
        const map = window.diagnosticMap,
          p = map.project([-105.24, 39.935]),
          r = map.getCanvas().getBoundingClientRect();
        return { x: r.x + p.x, y: r.y + p.y };
      });
      await expect(
        page.getByText("Select a traversal on the map to see details and give feedback.", {
          exact: true,
        }),
      ).toBeVisible();
      const noticeSpacing = () =>
        page.evaluate(() => {
          const notice = document.querySelector(".coverage-diagnostic-notice"),
            card = notice.closest(".coverage-diagnostic-card"),
            portion = notice.parentElement;
          const icon = notice.querySelector("svg").getBoundingClientRect(),
            text = notice.querySelector("span").getBoundingClientRect();
          return {
            top:
              Math.min(icon.top, text.top) -
              portion.getBoundingClientRect().top -
              parseFloat(getComputedStyle(portion).borderTopWidth),
            bottom:
              card.getBoundingClientRect().bottom -
              parseFloat(getComputedStyle(card).borderBottomWidth) -
              Math.max(icon.bottom, text.bottom),
            iconHeight: icon.height,
            textHeight: text.height,
          };
        });
      const notice = await noticeSpacing();
      assert.ok(
        Math.abs(notice.top - notice.bottom) < 0.5 && Math.abs(notice.top - 12) < 0.5,
        JSON.stringify(notice),
      );
      await page.locator(".coverage-diagnostic-notice svg").evaluate((node) => {
        node.style.height = "48px";
      });
      const tallNotice = await noticeSpacing();
      assert.ok(tallNotice.iconHeight > tallNotice.textHeight);
      assert.ok(
        Math.abs(tallNotice.top - tallNotice.bottom) < 0.5 && Math.abs(tallNotice.top - 12) < 0.5,
        JSON.stringify(tallNotice),
      );
      await page.locator(".coverage-diagnostic-notice svg").evaluate((node) => {
        node.style.height = "";
      });
      await page.mouse.click(point.x, point.y);
      await expect(page.getByText("Traversal 3", { exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Coverage review", exact: true })).toHaveCount(
        0,
      );
      await expect(
        page.getByRole("heading", { name: "Coverage diagnostics | v7", exact: true }),
      ).toBeVisible();
      const layout = () =>
        page.evaluate(() => {
          const card = document.querySelector(".coverage-diagnostic-card"),
            counts = card.querySelector(".coverage-diagnostic-counts");
          const overall = counts.nextElementSibling.querySelector("legend"),
            details = card.querySelector(".coverage-diagnostic-details");
          const status = details.querySelector("p"),
            tags = details.querySelector(".coverage-diagnostic-tags"),
            segment = details.querySelector(".coverage-diagnostic-segment"),
            expected = details.querySelector("legend");
          const rect = (node) => node.getBoundingClientRect(),
            gap = (a, b) => rect(b).top - rect(a).bottom;
          const items = [...tags.children].map((item) => ({
            text: item.querySelector(".coverage-diagnostic-tag-label").textContent,
            top: item.offsetTop,
            separator: getComputedStyle(item.querySelector(".coverage-diagnostic-tag-separator"))
              .visibility,
            valueColor: getComputedStyle(item.querySelector(".coverage-diagnostic-emphasis")).color,
            height: rect(item).height,
            width: rect(item).width,
            keyClient: item.querySelector(".coverage-diagnostic-tag-key").clientWidth,
            keyScroll: item.querySelector(".coverage-diagnostic-tag-key").scrollWidth,
            valueClient: item.querySelector(".coverage-diagnostic-tag-value").clientWidth,
            valueScroll: item.querySelector(".coverage-diagnostic-tag-value").scrollWidth,
            ellipsis: getComputedStyle(item.querySelector(".coverage-diagnostic-tag-value"))
              .textOverflow,
            overflow: getComputedStyle(item.querySelector(".coverage-diagnostic-tag-value"))
              .overflowX,
          }));
          return {
            countGaps: [gap(card.querySelector("header"), counts), gap(counts, overall)],
            detailGaps: [gap(status, tags), gap(tags, segment), gap(segment, expected)],
            items,
            foreground: getComputedStyle(card).color,
            emphasis: [...details.querySelectorAll(".coverage-diagnostic-emphasis")].map(
              (node) => ({ text: node.textContent, color: getComputedStyle(node).color }),
            ),
            lineHeight:
              parseFloat(getComputedStyle(tags).lineHeight) || rect(tags.children[0]).height,
            status: status.textContent,
            tagsWidth: rect(tags).width,
            tagsScroll: tags.scrollWidth,
            cardWidth: card.clientWidth,
            rightInset: rect(card).right - rect(tags).right,
            leftInset: rect(tags).left - rect(card).left,
            overallButtons: [
              ...card
                .querySelector(".coverage-diagnostic-counts")
                .nextElementSibling.querySelectorAll("button"),
            ].map((node) => rect(node).width),
            expectedButtons: [...details.querySelector("fieldset").querySelectorAll("button")].map(
              (node) => rect(node).width,
            ),
          };
        });
      const checkLayout = async (symmetric = true) => {
        const value = await layout();
        for (const gap of [...value.countGaps, ...value.detailGaps])
          assert.ok(Math.abs(gap - 12) < 0.5, JSON.stringify(value));
        assert.deepEqual(
          value.items.map((item) => item.text.split(" = ")[0]),
          Object.keys(fixture.diagnostic.overlay.features[0].properties.tags).sort(),
        );
        let top;
        for (const item of value.items) {
          assert.equal(
            item.separator,
            item.top === top ? "visible" : "hidden",
            JSON.stringify(value),
          );
          assert.equal(item.valueColor, value.foreground);
          assert.ok(item.keyScroll <= item.keyClient + 1, JSON.stringify(item));
          assert.ok(Math.abs(item.height - value.lineHeight) < 1, JSON.stringify(value));
          top = item.top;
        }
        assert.ok(
          value.items.some((item, index) => index && item.top !== value.items[index - 1].top),
        );
        assert.ok(value.emphasis.every((item) => item.color === value.foreground));
        assert.ok(value.tagsScroll <= value.tagsWidth + 1, JSON.stringify(value));
        if (symmetric)
          assert.ok(Math.abs(value.rightInset - value.leftInset) < 1, JSON.stringify(value));
        for (let index = 0; index < 3; index++)
          assert.ok(
            Math.abs(value.overallButtons[index] - value.expectedButtons[index]) < 1,
            JSON.stringify(value),
          );
        const oversized = value.items.filter((item) => item.valueScroll > item.valueClient + 1);
        assert.ok(oversized.length > 0, JSON.stringify(value));
        for (const item of oversized) {
          assert.equal(item.ellipsis, "ellipsis");
          assert.equal(item.overflow, "hidden");
          assert.equal(
            value.items.filter((peer) => peer.top === item.top).length,
            1,
            JSON.stringify(value),
          );
        }
        assert.ok(value.status.includes(" | rejected | forward"));
        return value;
      };
      await page.waitForFunction(() => {
        const items = [...document.querySelectorAll(".coverage-diagnostic-tag")];
        return items.every(
          (item, index) =>
            item.hasAttribute("data-line-start") ===
            (index === 0 || item.offsetTop !== items[index - 1].offsetTop),
        );
      });
      const tagLayout = await checkLayout();
      await page.locator(".coverage-diagnostic-tags").evaluate((node) => {
        node.style.maxWidth = "280px";
      });
      await page.waitForFunction(() => {
        const items = [...document.querySelectorAll(".coverage-diagnostic-tag")];
        return items.every(
          (item, index) =>
            item.hasAttribute("data-line-start") ===
            (index === 0 || item.offsetTop !== items[index - 1].offsetTop),
        );
      });
      const narrowTagLayout = await checkLayout(false);
      await page.locator(".coverage-diagnostic-tags").evaluate((node) => {
        node.style.maxWidth = "";
      });
      const copy = page.getByRole("button", { name: "Copy segment ID", exact: true });
      await expect(copy).toHaveText("9".repeat(32));
      await expect(copy).toHaveCSS("cursor", "pointer");
      await expect(copy).toHaveCSS("font-weight", "700");
      await expect(copy).not.toHaveAttribute("title");
      await expect(page.locator(".coverage-diagnostic-copy")).toHaveCount(0);
      const linkColor = await page.evaluate(() => {
        const node = document.createElement("span");
        node.style.cssText = "color:var(--link);visibility:hidden;position:absolute";
        document.body.append(node);
        const color = getComputedStyle(node).color;
        node.remove();
        return color;
      });
      await expect(copy).toHaveCSS("color", linkColor);
      const feedback = page.getByRole("group", { name: "Expected result" });
      await expect(feedback.getByRole("button", { name: "Expected", exact: true })).toBeEnabled();
      await expect(
        feedback.getByRole("button", { name: "Unexpected", exact: true }),
      ).toBeDisabled();
      await expect(feedback.getByRole("button", { name: "Unexpected", exact: true })).toHaveCSS(
        "cursor",
        "not-allowed",
      );
      const inspect = () =>
        page.evaluate(() => {
          const map = window.diagnosticMap,
            point = map.project([-105.24, 39.935]);
          return {
            red: map.getLayoutProperty("coverage-diagnostic-rejected", "visibility"),
            hit: map.getLayoutProperty("coverage-diagnostic-rejected-hit-target", "visibility"),
            raw: map.getPaintProperty("coverage-diagnostic-raw-route", "line-opacity"),
            redFeatures: map.queryRenderedFeatures(point, {
              layers: ["coverage-diagnostic-rejected"],
            }).length,
            selected: map
              .queryRenderedFeatures(point, {
                layers: ["coverage-diagnostic-selected", "coverage-diagnostic-rejected-selected"],
              })
              .map((f) => f.properties.evidenceClass),
            order: map.getStyle().layers.map((layer) => layer.id),
            opacity: map.getPaintProperty("coverage-diagnostic-rejected", "line-opacity"),
          };
        });
      const visible = await inspect();
      assert.equal(visible.opacity, 0.75);
      assert.equal(
        await page.evaluate(() =>
          window.diagnosticMap.getPaintProperty("coverage-diagnostic-rejected", "line-color"),
        ),
        "#FF0000",
      );
      assert.ok(visible.redFeatures > 0);
      assert.ok(
        visible.order.indexOf("coverage-diagnostic-rejected") <
          visible.order.indexOf("coverage-diagnostic-matched"),
      );
      await page.keyboard.down("Space");
      await expect.poll(async () => (await inspect()).raw).toBe(0);
      assert.equal((await inspect()).red, "visible");
      await page.keyboard.down("Shift");
      await expect.poll(async () => (await inspect()).opacity).toBe(0);
      const hidden = await inspect();
      assert.equal(hidden.hit, "none");
      assert.equal(hidden.red, "visible");
      await page.mouse.move(point.x + 10, point.y + 10);
      await page.mouse.click(point.x, point.y);
      await page.waitForTimeout(300);
      assert.equal(
        await page.locator(".maplibregl-canvas").evaluate((node) => node.style.cursor),
        "",
      );
      await page.keyboard.up("Shift");
      await expect.poll(async () => (await inspect()).red).toBe("visible");
      assert.equal((await inspect()).raw, 0);
      await page.keyboard.up("Space");
      await expect.poll(async () => (await inspect()).raw).toBeGreaterThan(0);
      const routeButton = page.getByRole("button", { name: "Hold to isolate selected route" });
      await routeButton.hover();
      await page.mouse.down();
      await expect.poll(async () => (await inspect()).raw).toBe(0);
      assert.equal((await inspect()).opacity, 0.75);
      await page.mouse.up();
      await expect.poll(async () => (await inspect()).raw).toBeGreaterThan(0);
      await page.waitForTimeout(450);
      await page.bringToFront();
      await page.locator(".maplibregl-canvas").focus();
      const startFade = () =>
        page.evaluate(() => {
          const map = window.diagnosticMap,
            start = performance.now(),
            samples = [];
          window.diagnosticFade = { samples, done: false };
          const frame = () => {
            const opacity = (id) => map.getLayer(id).paint.get("line-opacity").value.value;
            samples.push({
              ms: performance.now() - start,
              raw: opacity("coverage-diagnostic-raw-route"),
              red: opacity("coverage-diagnostic-rejected"),
              gray: opacity("coverage-diagnostic-rejected-selected"),
            });
            if (performance.now() - start < 900) requestAnimationFrame(frame);
            else window.diagnosticFade.done = true;
          };
          requestAnimationFrame(frame);
        });
      const finishFade = async () => {
        await page.waitForFunction(() => window.diagnosticFade.done);
        return page.evaluate(() => window.diagnosticFade.samples);
      };
      await startFade();
      await page.keyboard.down("Shift");
      await page.keyboard.down("Space");
      const fadeOut = await finishFade();
      assert.equal((await inspect()).opacity, 0);
      await startFade();
      await page.keyboard.up("Space");
      await page.keyboard.up("Shift");
      const fadeIn = await finishFade();
      for (const samples of [fadeOut, fadeIn]) {
        assert.ok(
          samples.some((sample) => sample.red > 0.000001 && sample.red < 0.749999),
          JSON.stringify(samples),
        );
        for (const sample of samples) {
          assert.ok(Math.abs(sample.raw / 0.9 - sample.red / 0.75) < 0.06, JSON.stringify(sample));
          assert.ok(Math.abs(sample.gray / 0.9 - sample.red / 0.75) < 0.06, JSON.stringify(sample));
        }
      }
      await page.screenshot({
        path: path.join(output, `${viewport.width}x${viewport.height}-${theme}.png`),
      });
      assert.deepEqual(errors, []);
      results.push({
        theme,
        viewport,
        visible,
        hidden,
        tagLayout,
        narrowTagLayout,
        notice,
        tallNotice,
        fadeOut,
        fadeIn,
        passed: true,
      });
      await context.close();
      console.log(`${viewport.width}x${viewport.height}-${theme}: passed`);
    }
} finally {
  await browser.close();
  await writeFile(path.join(output, "results.json"), JSON.stringify(results, null, 2) + "\n");
}
