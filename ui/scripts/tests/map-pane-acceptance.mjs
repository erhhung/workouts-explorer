import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "./browser-fixture.mjs";
import ts from "typescript";
import { chromium, expect } from "@playwright/test";
import { checkCheckboxPickerTouch } from "./checkbox-picker-touch.mjs";
const root = fileURLToPath(new URL("../../", import.meta.url)),
  output = process.env.UI_ACCEPTANCE_OUTPUT ?? path.join(root, "test-results/map-pane");
// UI_MAP_PANE_VIEWPORT=1032x1290 runs the existing touch-tablet profile in both themes.
await mkdir(output, { recursive: true });
const source = await readFile(path.join(root, "src/user/map/MapPage.test.tsx"), "utf8");
const fixture = new Function(
  ts.transpileModule(
    source.slice(source.indexOf("const baseMaps"), source.indexOf("beforeEach(")) +
      ";return {config,preferences,selection,rawRoutePoints};",
    { compilerOptions: { target: ts.ScriptTarget.ES2022 } },
  ).outputText,
)();
fixture.config.baseMaps.fallbackFamilyId = "outdoor";
fixture.preferences.coverageDiagnosticsEnabled = false;
const seedRoutes = fixture.selection.workouts;
fixture.selection.workouts = Array.from({ length: 1668 }, (_, index) => ({
  ...seedRoutes[index % seedRoutes.length],
  id: index < 2 ? seedRoutes[index].id : (index + 100).toString(16).padStart(32, "0"),
}));
for (const family of fixture.config.baseMaps.families)
  family.attribution = {
    text: "Fixture map | Public map data",
    links: [{ label: "Public map data", url: "https://example.test/map-data" }],
  };
const assets = await readdir(path.join(root, "dist/assets")),
  styles = ["index", "UserApp"].map((prefix) =>
    assets.find((name) => new RegExp("^" + prefix + "-.*\\.css$").test(name)),
  );
const bundle = await build({
  stdin: {
    resolveDir: root,
    loader: "tsx",
    contents: `import React from'react';import{createRoot}from'react-dom/client';import library from'maplibre-gl';import MapPage from'./src/user/map/MapPage';import{NavigationPane}from'./src/common/components/NavigationPane';const Original=library.Map;library.Map=class extends Original{constructor(options){super(options);window.paneMap=this;}resize(...args){window.paneResizeCount=(window.paneResizeCount||0)+1;return super.resize(...args)}};const fixture=${JSON.stringify(fixture)};fixture.preferences.theme=new URL(location.href).searchParams.get('theme');createRoot(document.getElementById('root')).render(<><div style={{height:'100dvh'}}><MapPage config={fixture.config} preferences={fixture.preferences} csrfToken="fixture" dateRange="last-30-days" onDateRangeSelected={()=>{}}/></div><main className="stats-page" style={{position:'fixed',left:'-20000px',width:1000,height:500}} aria-hidden="true"><NavigationPane title="Reports"><button>Sample</button></NavigationPane></main></>);`,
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
    for (const profile of [
      { width: 1032, height: 1290, touch: true },
      { width: 1376, height: 946, touch: true },
      { width: 900, height: 1100, touch: false },
      { width: 744, height: 1133, touch: true },
      { width: 390, height: 844, touch: true },
      { width: 1920, height: 1080, touch: false },
    ]) {
      if (
        process.env.UI_MAP_PANE_VIEWPORT &&
        process.env.UI_MAP_PANE_VIEWPORT !== `${profile.width}x${profile.height}`
      )
        continue;
      const { touch, ...viewport } = profile,
        context = await browser.newContext({ viewport, hasTouch: touch, deviceScaleFactor: 2 }),
        page = await context.newPage(),
        errors = [];
      let selectionRequests = 0;
      page.on("pageerror", (error) => errors.push(String(error)));
      await page.addInitScript(() =>
        localStorage.setItem("workouts:navigation-pane:collapsed", "true"),
      );
      await context.route("**/*", async (route) => {
        const req = route.request(),
          u = new URL(req.url());
        assert.ok(
          ["https://map-pane.example.test", "https://tiles.example.test"].includes(u.origin),
        );
        if (u.pathname === "/api/maps" && req.method() === "POST") {
          selectionRequests++;
          return route.fulfill({ json: fixture.selection });
        }
        if (u.pathname.startsWith("/api/maps/") && req.method() === "DELETE")
          return route.fulfill({ status: 204 });
        assert.equal(req.method(), "GET");
        if (u.pathname.endsWith("/route/points"))
          return route.fulfill({ json: fixture.rawRoutePoints });
        if (u.pathname.includes("/coverage-focus/"))
          return route.fulfill({ json: { type: "FeatureCollection", features: [] } });
        if (u.pathname.includes("/coverage/path/") && u.pathname.endsWith("/stats"))
          return route.fulfill({
            json: {
              entityId: u.pathname.split("/").at(-2),
              entityKind: "path",
              name: u.pathname.includes("D".repeat(32)) ? "Other Touch Road" : "Touch Road",
              localityName: "Fixture city",
              regionId: "fixture",
              regionName: "Fixture region",
              broadClass: "road",
              rangeWorkoutCount: 1,
              allTimeWorkoutCount: 2,
              rangeFirstDate: "2026-08-08",
              rangeLatestDate: "2026-08-08",
              allTimeFirstDate: "2026-01-01",
              allTimeLatestDate: "2026-08-08",
              rangeFirstWorkoutId: fixture.selection.workouts[0].id,
              rangeLatestWorkoutId: fixture.selection.workouts[0].id,
              allTimeFirstWorkoutId: fixture.selection.workouts[0].id,
              allTimeLatestWorkoutId: fixture.selection.workouts[0].id,
              bounds: fixture.selection.bounds,
            },
          });
        if (u.pathname.endsWith(".pbf")) return route.fulfill({ status: 204 });
        if (u.origin === "https://tiles.example.test")
          return route.fulfill({
            json: {
              version: 8,
              sources: {},
              layers: [
                {
                  id: "background-" + u.pathname,
                  type: "background",
                  paint: { "background-color": theme === "dark" ? "#12251c" : "#e1e9df" },
                },
              ],
            },
          });
        if (u.pathname === "/fixture.js")
          return route.fulfill({
            contentType: "application/javascript",
            body: Buffer.from(bundle.outputFiles[0].contents),
          });
        if (u.pathname === "/maplibre.css")
          return route.fulfill({
            contentType: "text/css",
            body: await readFile(path.join(root, "node_modules/maplibre-gl/dist/maplibre-gl.css")),
          });
        if (u.pathname.startsWith("/assets/"))
          return route.fulfill({
            contentType: u.pathname.endsWith(".css") ? "text/css" : "font/woff2",
            body: await readFile(path.join(root, "dist", u.pathname)),
          });
        return route.fulfill({
          contentType: "text/html",
          body: `<!doctype html><html data-theme="${theme}"><head><meta name="viewport" content="width=device-width,initial-scale=1">${styles.map((name) => `<link rel="stylesheet" href="/assets/${name}">`).join("")}<link rel="stylesheet" href="/maplibre.css"></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>`,
        });
      });
      await page.goto(
        `https://map-pane.example.test/?theme=${theme}&workoutId=${fixture.selection.workouts[0].id}`,
      );
      await page.mouse.move(profile.width - 10, 10);
      await page.evaluate(() => document.fonts.ready);
      const pane = page.getByRole("complementary", { name: "Map controls" }),
        rail = pane.getByRole("button", { name: "Preview Workout Routes navigation" });
      const measure = () =>
        page.evaluate(() => {
          const root = document.querySelector(".map-page"),
            pane = root.querySelector(".navigation-pane"),
            stage = root.querySelector(".map-stage"),
            legend = pane.querySelector("legend"),
            chevron = pane.querySelector(".navigation-pane-rail-chevron");
          const rect = (n) => {
            const r = n.getBoundingClientRect();
            return { x: r.x, y: r.y, width: r.width, height: r.height };
          };
          return {
            page: rect(root),
            pane: rect(pane),
            stage: rect(stage),
            legend: rect(legend),
            chevron: rect(chevron),
            rail: rect(pane.querySelector(".navigation-pane-rail")),
            railTitle: rect(pane.querySelector(".navigation-pane-rail-title")),
            paneScrollLeft: pane.scrollLeft,
            contentScrollLeft: pane.querySelector(".navigation-pane-content").scrollLeft,
            open: pane.dataset.open,
            pinned: pane.dataset.pinned,
            railWidth: parseFloat(
              getComputedStyle(root).getPropertyValue("--navigation-rail-width"),
            ),
            referenceWidth: document
              .querySelector(".stats-page .navigation-pane")
              .getBoundingClientRect().width,
            rootRem: parseFloat(getComputedStyle(document.documentElement).fontSize),
            resize: window.paneResizeCount,
            camera: window.paneMap && {
              center: window.paneMap.getCenter().toArray(),
              zoom: window.paneMap.getZoom(),
            },
            canvases: document.querySelectorAll(".maplibregl-canvas").length,
            renderedRows: pane.querySelectorAll(".map-route-list li").length,
          };
        });
      await expect(pane).toHaveAttribute("data-open", profile.width <= 1032 ? "false" : "true");
      await page.waitForTimeout(350);
      assert.equal(
        await pane.getByRole("button", { name: /Collapse .*navigation|Keep .*navigation/ }).count(),
        0,
      );
      if (profile.width > 1032) await page.setViewportSize({ width: 1032, height: 1290 });
      await expect(pane).toHaveAttribute("data-open", "false");
      await expect(rail).toBeVisible();
      await page.waitForTimeout(80);
      const closed = await measure();
      assert.ok(closed.renderedRows < 80, JSON.stringify(closed));
      const overlaySelection = await page.locator(".map-stage").evaluate((stage) => {
        const nodes = [
          ...stage.querySelectorAll(".map-circle-button,.map-attribution,.map-attribution a"),
        ];
        const input = document.createElement("input");
        stage.append(input);
        const editable = getComputedStyle(input).webkitUserSelect;
        input.remove();
        return {
          nodes: nodes.map((node) => ({
            tag: node.tagName,
            selection: getComputedStyle(node).webkitUserSelect,
          })),
          links: [...stage.querySelectorAll(".map-attribution a")].map((node) => ({
            href: node.getAttribute("href"),
            target: node.getAttribute("target"),
            contextAllowed: node.dispatchEvent(
              new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
            ),
          })),
          editable,
        };
      });
      assert.ok(
        overlaySelection.nodes.length > 0 &&
          overlaySelection.nodes.every((node) => node.selection === "none"),
        JSON.stringify(overlaySelection),
      );
      assert.equal(overlaySelection.editable, "text");
      assert.ok(
        overlaySelection.links.some(
          (link) =>
            link.href === "https://example.test/map-data" &&
            link.target === "_blank" &&
            link.contextAllowed,
        ),
      );
      assert.equal(closed.paneScrollLeft, 0);
      assert.equal(closed.contentScrollLeft, 0);
      assert.ok(
        closed.rail.x >= closed.pane.x &&
          closed.railTitle.x >= closed.pane.x &&
          closed.railTitle.x + closed.railTitle.width <= closed.pane.x + closed.pane.width,
        JSON.stringify(closed),
      );
      assert.equal(
        await pane.evaluate((node) => {
          node.scrollLeft = 29;
          return node.scrollLeft;
        }),
        0,
      );
      if (profile.width >= 744)
        assert.ok(
          Math.abs(closed.pane.width + 0.5 * closed.rootRem - closed.referenceWidth) < 1,
          JSON.stringify(closed),
        );
      assert.ok(
        Math.abs(
          closed.railTitle.x +
            closed.railTitle.width / 2 -
            (closed.rail.x + closed.rail.width / 2) +
            0.5,
        ) < 0.5,
        JSON.stringify(closed),
      );
      assert.ok(
        Math.abs(
          closed.chevron.y + closed.chevron.height / 2 - closed.legend.y - closed.legend.height / 2,
        ) < 0.5,
        JSON.stringify(closed),
      );
      assert.ok(closed.stage.width > closed.page.width - 60, JSON.stringify(closed));
      if (touch) await rail.tap();
      else await rail.hover();
      await expect(pane).toHaveAttribute("data-open", "true");
      await page.waitForTimeout(350);
      const opened = await measure();
      await pane.locator(".map-filter-options").evaluate((node) => {
        node.scrollTop = node.scrollHeight;
      });
      await expect
        .poll(() => pane.locator(".map-route-list li").last().getAttribute("aria-posinset"))
        .toBe("1668");
      assert.ok((await measure()).renderedRows < 80);
      assert.equal((await measure()).paneScrollLeft, 0);
      await pane.locator(".map-filter-options").evaluate((node) => {
        node.scrollTop = 0;
      });
      assert.deepEqual(opened.stage, closed.stage);
      assert.equal(opened.resize, closed.resize);
      assert.deepEqual(opened.camera, closed.camera);
      await pane.getByRole("button", { name: "Select date range" }).click();
      await page.getByRole("menuitem", { name: /Custom/ }).click();
      const custom = page.getByRole("dialog", { name: "Custom date range", exact: true });
      await expect(custom).toBeVisible();
      await custom.getByLabel("Start date", { exact: true }).fill("2026-01-01");
      await custom.getByLabel("End date", { exact: true }).fill("2026-02-01");
      assert.equal((await measure()).open, "true");
      await custom.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(pane).toHaveAttribute("data-open", "true");
      const types = pane.getByRole("checkbox", { name: "Select all workout routes" });
      await types.focus();
      await types.press("ArrowDown");
      const picker = page.getByRole("dialog", { name: "Show workout types" });
      await expect(picker).toBeVisible();
      await checkCheckboxPickerTouch(page, picker, touch);
      await expect(picker).toBeVisible();
      await picker.evaluate((node) =>
        Promise.all(node.getAnimations().map((animation) => animation.finished.catch(() => {}))),
      );
      const pickerBounds = await picker.boundingBox(),
        listBounds = await pane.locator(".map-filter-options").boundingBox();
      assert.ok(
        Math.abs(pickerBounds.y - listBounds.y - 2) < 0.5,
        JSON.stringify({ pickerBounds, listBounds }),
      );
      const all = picker.getByRole("button", { name: "All", exact: true });
      if (await all.count()) await all.click();
      const none = picker.getByRole("button", { name: "None", exact: true });
      await expect(none).toBeVisible();
      const headingAction = await none.evaluate((node) => {
        const style = getComputedStyle(node),
          heading = node.closest(".checkbox-picker-heading"),
          title = heading.querySelector(":scope > span"),
          trigger = node.closest(".tooltip").querySelector(".tooltip-trigger"),
          help = document.getElementById(trigger.getAttribute("aria-describedby"));
        return {
          size: style.fontSize,
          weight: style.fontWeight,
          align: style.textAlign,
          width: node.getBoundingClientRect().width,
          right: node.getBoundingClientRect().right,
          titleRight: title.getBoundingClientRect().right,
          help: help.textContent,
          portal: help.classList.contains("tooltip-content--portal"),
        };
      });
      assert.equal(headingAction.size, "13.6px");
      assert.equal(headingAction.weight, "560");
      assert.equal(headingAction.align, "right");
      assert.equal(headingAction.width, 48);
      assert.ok(headingAction.right > headingAction.titleRight + 32);
      assert.equal(headingAction.help, "Deselect all");
      assert.equal(headingAction.portal, true);
      await none.click();
      await expect(picker.getByRole("checkbox", { checked: true })).toHaveCount(0);
      await picker.getByRole("button", { name: "All", exact: true }).click();
      await expect(picker.getByRole("checkbox", { checked: false })).toHaveCount(0);
      await picker.getByRole("checkbox").first().click();
      await expect(picker.getByRole("button", { name: "All", exact: true })).toBeVisible();
      await expect(pane).toHaveAttribute("data-open", "true");
      await picker.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(pane).toHaveAttribute("data-open", "true");
      await page.mouse.click((await measure()).page.width - 20, 700);
      await expect(pane).toHaveAttribute("data-open", "false");
      await page.waitForTimeout(350);
      assert.deepEqual((await measure()).stage, closed.stage);
      await rail.hover();
      await expect(pane).toHaveAttribute("data-open", "true");
      await page.mouse.move((await measure()).page.width - 20, 700);
      await expect(pane).toHaveAttribute("data-open", "false");
      await page.setViewportSize({ width: 1033, height: 1290 });
      await expect(pane).toHaveAttribute("data-open", "true");
      assert.equal((await measure()).pinned, "true");
      await page.setViewportSize({ width: 1032, height: 1290 });
      await expect(pane).toHaveAttribute("data-open", "false");
      assert.equal(
        await page.evaluate(() => localStorage.getItem("workouts:navigation-pane:collapsed")),
        "true",
      );
      assert.equal((await measure()).canvases, 1);
      const buttons = page.locator(".map-circular-controls .map-circle-button");
      await expect(buttons).toHaveCount(3);
      const buttonGeometry = await buttons.evaluateAll((nodes) =>
        nodes.map((node) => {
          const r = node.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, width: r.width, height: r.height };
        }),
      );
      assert.ok(buttonGeometry.every((b) => b.width === 44 && b.height === 44));
      assert.ok(
        Math.abs(
          buttonGeometry[2].top -
            buttonGeometry[1].bottom -
            3 * (buttonGeometry[1].top - buttonGeometry[0].bottom),
        ) < 0.5,
      );
      const routeHold = page.getByRole("button", { name: "Hold to isolate selected route" });
      const opacity = (layer) =>
        page.evaluate((layer) => window.paneMap.getPaintProperty(layer, "line-opacity"), layer);
      const down = async () => {
        await routeHold.hover();
        await page.mouse.down();
      };
      await down();
      await expect(routeHold).toHaveAttribute("data-pressed", "true");
      await expect.poll(() => opacity("private-workout-routes")).toBe(0);
      await page.keyboard.down("Space");
      await page.mouse.up();
      assert.equal(await opacity("private-workout-routes"), 0);
      await page.keyboard.up("Space");
      await expect.poll(() => opacity("private-workout-routes")).toBeGreaterThan(0);
      const paint = await routeHold.evaluate((node) => ({
        outer: node.querySelector(".map-circle-outline").getAttribute("r"),
        inner: node.querySelector(".map-circle-pressed").getAttribute("r"),
        routeScale:
          node.querySelector("g.map-circle-symbol").getCTM().a /
          node.querySelector("svg").getCTM().a,
      }));
      assert.equal(Number(paint.outer) - Number(paint.inner), 4);
      assert.equal(paint.routeScale, 0.75);
      await routeHold.focus();
      await page.keyboard.down(" ");
      await expect.poll(() => opacity("private-workout-routes")).toBe(0);
      await page.keyboard.up(" ");
      await expect.poll(() => opacity("private-workout-routes")).toBeGreaterThan(0);
      const touchSession = await context.newCDPSession(page),
        holdRect = await routeHold.boundingBox(),
        point = { x: holdRect.x + 22, y: holdRect.y + 22 };
      await touchSession.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [point],
      });
      await expect(routeHold).toHaveAttribute("data-pressed", "true");
      await expect(routeHold).toHaveAttribute("data-hovered", "false");
      await expect.poll(() => opacity("private-workout-routes")).toBe(0);
      await touchSession.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
      await expect.poll(() => opacity("private-workout-routes")).toBeGreaterThan(0);
      if ((await pane.getAttribute("data-open")) === "false") {
        if (touch) await rail.tap();
        else {
          await page.mouse.move(page.viewportSize().width - 2, 2);
          await rail.hover();
        }
      }
      await expect(pane).toHaveAttribute("data-open", "true");
      await pane.getByRole("button", { name: "Coverage", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Road coverage", exact: true })).toBeVisible();
      await down();
      await expect.poll(() => opacity("private-workout-coverage")).toBe(0);
      assert.equal(
        await routeHold
          .locator(".map-circle-pressed")
          .evaluate((node) => getComputedStyle(node).fill),
        await page
          .locator(".coverage-overview-card .coverage-diagnostic-fit")
          .evaluate((node) => getComputedStyle(node).backgroundColor),
      );
      await expect(routeHold.locator(".map-circle-pressed")).toHaveCSS("opacity", "1");
      if (profile.width === 1032)
        await page.screenshot({ path: path.join(output, `controls-pressed-${theme}.png`) });
      await page.mouse.up();
      await expect.poll(() => opacity("private-workout-coverage")).toBeGreaterThan(0);
      const zoomBefore = await page.evaluate(() => window.paneMap.getZoom());
      await page.getByRole("button", { name: "Zoom in", exact: true }).click();
      await expect
        .poll(() => page.evaluate(() => window.paneMap.getZoom()))
        .toBeGreaterThan(zoomBefore + 0.9);
      await page.waitForTimeout(350);
      await page.getByRole("button", { name: "Zoom out", exact: true }).click();
      await expect
        .poll(() => page.evaluate(() => window.paneMap.getZoom()))
        .toBeLessThan(zoomBefore + 0.1);
      await page.goto(`https://map-pane.example.test/?theme=${theme}`);
      await page.waitForTimeout(100);
      await expect(
        page.getByRole("button", { name: "Hold to isolate selected route" }),
      ).toHaveCount(0);
      let touchGestures;
      if (touch && profile.width === 1032) {
        await expect
          .poll(() =>
            page.evaluate(() => Boolean(window.paneMap?.getLayer("private-workout-routes"))),
          )
          .toBe(true);
        const routeID = await pane
          .locator("[data-workout-id]")
          .first()
          .getAttribute("data-workout-id");
        const firstWorkout = fixture.selection.workouts.find(({ id }) => id === routeID),
          otherWorkout = seedRoutes.find(({ type }) => type.key !== firstWorkout.type.key),
          routeIDs = [routeID, otherWorkout.id],
          coordinates = [
            [-105.2895, 39.9005],
            [-105.286, 39.899],
          ],
          popup = page.locator(".map-route-popup");
        const install = async (coverage = false) => {
          await page.evaluate(
            ({ coverage, routeIDs, coordinates }) => {
              const map = window.paneMap,
                layer = coverage ? "private-workout-coverage" : "private-workout-routes",
                source = "fixture-touch-" + (coverage ? "coverage" : "raw");
              if (map.getLayer(layer)) map.removeLayer(layer);
              if (!map.getSource(source))
                map.addSource(source, {
                  type: "geojson",
                  data: {
                    type: "FeatureCollection",
                    features: coordinates.map(([lng, lat], index) => ({
                      type: "Feature",
                      properties: coverage
                        ? {
                            entityId: (index ? "D" : "E").repeat(32),
                            entityKind: "path",
                            sourceEntityId: (index ? "D" : "E").repeat(32),
                            sourceEntityKind: "path",
                            name: index ? "Other Touch Road" : "Touch Road",
                          }
                        : { workoutId: routeIDs[index], sortOrder: index + 1 },
                      geometry: {
                        type: "LineString",
                        coordinates: [
                          [lng - 0.0005, lat - 0.0005],
                          [lng, lat],
                          [lng + 0.0005, lat + 0.0005],
                        ],
                      },
                    })),
                  },
                });
              map.addLayer({
                id: layer,
                type: "line",
                source,
                paint: { "line-width": 10, "line-color": "#228855", "line-opacity": 1 },
              });
              map.jumpTo({ center: [-105.2895, 39.9005], zoom: 15.5 });
            },
            { coverage, routeIDs, coordinates },
          );
          const layer = coverage ? "private-workout-coverage" : "private-workout-routes";
          await expect
            .poll(() =>
              page.evaluate(
                ({ layer, coordinates }) => {
                  const map = window.paneMap;
                  return (
                    !map.isMoving() &&
                    coordinates.every(
                      (coordinate) =>
                        map.queryRenderedFeatures(map.project(coordinate), { layers: [layer] })
                          .length > 0,
                    )
                  );
                },
                { layer, coordinates },
              ),
            )
            .toBe(true);
          return page.evaluate((coordinates) => {
            const map = window.paneMap,
              box = map.getCanvas().getBoundingClientRect();
            return coordinates.map((coordinate) => {
              const point = map.project(coordinate);
              return { x: box.left + point.x, y: box.top + point.y };
            });
          }, coordinates);
        };
        const [rawPoint, otherRawPoint] = await install();
        const camera = () =>
          page.evaluate(() => ({
            center: window.paneMap.getCenter().toArray(),
            zoom: window.paneMap.getZoom(),
          }));
        const tapState = async () => ({
          camera: await camera(),
          focus: await page.evaluate(() => new URL(location.href).searchParams.get("workoutId")),
          allRoutesChecked: await pane
            .locator('input[aria-label="Select all workout routes"]')
            .isChecked(),
          selectionRequests,
        });
        const persist = async () => {
          await expect(popup).toHaveCount(1);
          await expect(popup).toBeVisible();
          const original = await popup.elementHandle(),
            started = await page.evaluate(() => performance.now());
          // Real elapsed time and original-node identity catch expiry even if help is later reopened.
          await page.waitForTimeout(10_500);
          const elapsed = await page.evaluate((started) => performance.now() - started, started);
          assert.ok(elapsed > 10_000, `Only ${elapsed} ms elapsed`);
          assert.equal(await original.evaluate((node) => node.isConnected), true);
          await expect(popup).toHaveCount(1);
          await expect(popup).toBeVisible();
          return elapsed;
        };
        const replace = async (point, text) => {
          const original = await popup.elementHandle(),
            before = await popup.boundingBox();
          await page.touchscreen.tap(point.x, point.y);
          await expect(popup).toHaveCount(1);
          await expect(popup).toContainText(text);
          assert.equal(await original.evaluate((node) => node.isConnected), false);
          const after = await popup.boundingBox();
          assert.ok(Math.abs(after.x - before.x) > 100, JSON.stringify({ before, after }));
          assert.ok(Math.abs(after.y - before.y) > 50, JSON.stringify({ before, after }));
          assert.ok(Math.abs(after.x + after.width / 2 - point.x) < 2);
          assert.ok(Math.abs(after.y + after.height - (point.y - 16)) < 2);
        };
        const outsidePoint = await page.locator(".maplibregl-canvas").evaluate((node) => {
          const box = node.getBoundingClientRect();
          return { x: box.x + box.width * 0.8, y: box.y + box.height * 0.75 };
        });
        const pan = async () => {
          const before = await camera(),
            gesture = await context.newCDPSession(page);
          await gesture.send("Input.dispatchTouchEvent", {
            type: "touchStart",
            touchPoints: [outsidePoint],
          });
          for (let step = 1; step <= 6; step++) {
            await gesture.send("Input.dispatchTouchEvent", {
              type: "touchMove",
              touchPoints: [{ x: outsidePoint.x - step * 12, y: outsidePoint.y - step * 4 }],
            });
            await page.waitForTimeout(30);
          }
          await gesture.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
          await gesture.detach();
          await expect(popup).toHaveCount(0);
          await expect.poll(camera).not.toEqual(before);
          await expect.poll(() => page.evaluate(() => window.paneMap.isMoving())).toBe(false);
        };
        const mousePreview = async (point, text) => {
          await page.mouse.move(outsidePoint.x, outsidePoint.y);
          await page.mouse.move(point.x, point.y);
          await expect(popup).toContainText(text);
          await expect(popup).toHaveCount(1);
          await page.mouse.move(page.viewportSize().width + 10, page.viewportSize().height + 10);
          await expect(popup).toHaveCount(0);
          await expect(pane).toHaveAttribute("data-open", "false");
        };
        await mousePreview(rawPoint, firstWorkout.type.name);
        const beforeTap = await tapState();
        await page.touchscreen.tap(rawPoint.x, rawPoint.y);
        await expect(popup).toContainText(firstWorkout.type.name);
        assert.equal(
          await page.evaluate(() => new URL(location.href).searchParams.has("workoutId")),
          false,
        );
        assert.deepEqual(await tapState(), beforeTap);
        await expect(pane.locator(`[data-workout-id="${routeID}"]`)).toHaveClass(/is-hovered/);
        await expect
          .poll(() =>
            page.evaluate(
              () =>
                window.paneMap.getPaintProperty("private-workout-route-focus", "line-opacity") ?? 0,
            ),
          )
          .toBeGreaterThan(0);
        assert.equal(
          await page.evaluate(() =>
            window.paneMap.getPaintProperty("private-workout-route-focus", "line-color"),
          ),
          "#c026ff",
        );
        const rawPersistenceMs = await persist();
        assert.deepEqual(await tapState(), beforeTap);
        await replace(otherRawPoint, otherWorkout.type.name);
        const rawReplacementPersistenceMs = await persist();
        assert.deepEqual(await tapState(), beforeTap);
        await expect(pane.locator(`[data-workout-id="${routeID}"]`)).not.toHaveClass(/is-hovered/);
        await page.touchscreen.tap(outsidePoint.x, outsidePoint.y);
        await expect(popup).toHaveCount(0);
        assert.deepEqual(await tapState(), beforeTap);
        await page.touchscreen.tap(rawPoint.x, rawPoint.y);
        await expect(popup).toBeVisible();
        await pan();
        const [holdPoint] = await install();
        const gesture = await context.newCDPSession(page);
        await gesture.send("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: [holdPoint],
        });
        await expect
          .poll(() => page.evaluate(() => new URL(location.href).searchParams.get("workoutId")))
          .toBe(routeID);
        await gesture.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await gesture.detach();
        await expect(
          page.getByRole("button", { name: "Hold to isolate selected route" }),
        ).toBeVisible();
        await expect.poll(() => page.evaluate(() => window.paneMap.isMoving())).toBe(false);
        await rail.tap();
        await pane.getByRole("button", { name: "Coverage", exact: true }).tap();
        const [roadPoint, otherRoadPoint] = await install(true);
        const beforeCoverageTap = await tapState();
        await page.touchscreen.tap(roadPoint.x, roadPoint.y);
        await expect(pane).toHaveAttribute("data-open", "false");
        await expect(page.locator(".map-route-popup")).toHaveCount(0);
        await expect(pane.locator(".navigation-pane-content")).toHaveAttribute(
          "data-visible",
          "false",
        );
        assert.deepEqual(await tapState(), beforeCoverageTap);
        await mousePreview(roadPoint, "Touch Road");
        await page.touchscreen.tap(roadPoint.x, roadPoint.y);
        await expect(page.locator(".map-coverage-popup")).toContainText("Touch Road");
        const coveragePersistenceMs = await persist();
        assert.deepEqual(await tapState(), beforeCoverageTap);
        await replace(otherRoadPoint, "Other Touch Road");
        const coverageReplacementPersistenceMs = await persist();
        assert.deepEqual(await tapState(), beforeCoverageTap);
        await page.touchscreen.tap(outsidePoint.x, outsidePoint.y);
        await expect(popup).toHaveCount(0);
        assert.deepEqual(await tapState(), beforeCoverageTap);
        await page.touchscreen.tap(roadPoint.x, roadPoint.y);
        await expect(page.locator(".map-coverage-popup")).toContainText("Touch Road");
        await pan();
        touchGestures = {
          quickTapPreview: true,
          quickTapDidNotFit: true,
          rawPersistenceMs,
          rawReplacementPersistenceMs,
          coveragePersistenceMs,
          coverageReplacementPersistenceMs,
          replacementsRepositioned: true,
          outsideTapsDismissed: true,
          pansDismissed: true,
          mousePreviewsDismissedOnLeave: true,
          longHoldFocused: true,
          paneDismissTapConsumed: true,
          secondTapRoadInfo: true,
        };
      }
      assert.deepEqual(errors, []);
      await page.screenshot({ path: path.join(output, `${profile.width}-${theme}.png`) });
      results.push({ theme, profile, closed, opened, touchGestures, passed: true });
      await context.close();
      console.log(`${profile.width}-${theme}: pane geometry, ownership and canvas passed`);
    }
} finally {
  await browser.close();
  await writeFile(path.join(output, "results.json"), JSON.stringify(results, null, 2) + "\n");
}
