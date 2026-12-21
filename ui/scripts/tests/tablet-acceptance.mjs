import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";
import { checkCheckboxPickerTouch } from "./checkbox-picker-touch.mjs";
import ts from "typescript";

const root = fileURLToPath(new URL("../../", import.meta.url));
const base = process.env.UI_BASE_URL ?? "https://tablet-fixture.example.test";
const output = process.env.UI_ACCEPTANCE_OUTPUT ?? path.join(root, "test-results/tablet");
const localAssets = process.env.UI_DIST_FIXTURE !== "0";
const ignoreHTTPSErrors = process.env.UI_ACCEPTANCE_IGNORE_HTTPS_ERRORS === "1";
const browserChromeHeight = Number(process.env.UI_TABLET_BROWSER_CHROME_HEIGHT ?? 0);
assert.ok(Number.isFinite(browserChromeHeight) && browserChromeHeight >= 0);
const profiles = [
  { name: "ipad-mini-8-3", width: 744, height: 1133 },
  { name: "ipad-9", width: 768, height: 1024 },
  { name: "ipad-air-11", width: 820, height: 1180 },
  { name: "ipad-pro-11-2018", width: 834, height: 1194 },
  { name: "ipad-pro-11-m4", width: 834, height: 1210 },
  { name: "ipad-pro-12-9", width: 1024, height: 1366 },
  { name: "ipad-pro-13-m4", width: 1032, height: 1376 },
  { name: "desktop", width: 1440, height: 1000 },
].filter(
  (profile) => !process.env.UI_TABLET_PROFILE || profile.name === process.env.UI_TABLET_PROFILE,
);
if (process.env.UI_AUTH_VIEWPORT) {
  assert.equal(process.env.UI_AUTH_ONLY, "1");
  const match = /^(\d+)x(\d+)$/.exec(process.env.UI_AUTH_VIEWPORT);
  assert.ok(match);
  profiles.splice(0, profiles.length, {
    name: "auth-custom",
    width: Number(match[1]),
    height: Number(match[2]),
  });
}
function extract(source, start, end, names) {
  return new Function(
    ts.transpileModule(
      source.slice(source.indexOf(start), source.indexOf(end)) + `;return {${names}};`,
      { compilerOptions: { target: ts.ScriptTarget.ES2022 } },
    ).outputText,
  )();
}
const fixture = extract(
  await readFile(path.join(root, "src/App.test.tsx"), "utf8"),
  "const session =",
  "function json(",
  "session,profile,preferences,publicConfig,emptySummary,workoutsWithOne,dataSync,emptyJobs",
);
const runningWorkout = fixture.workoutsWithOne.items[0];
const walkingWorkout = {
  ...runningWorkout,
  id: "D".repeat(32),
  type: { id: "E".repeat(32), key: "walking", displayName: "Walking" },
  duration: "1800",
  distance: { value: "5", unit: "km" },
  calories: { value: "250", unit: "kcal" },
  routeAvailable: false,
  routePointCount: 0,
};
const totals = {
  count: 2,
  duration: "5400",
  distance: { value: "15", unit: "km" },
  distanceCount: 2,
  energy: { value: "750", unit: "kcal" },
  energyCount: 2,
  routeCount: 1,
  routedDistance: { value: "10", unit: "km" },
};
const typeTotals = (workout) => ({
  count: 1,
  duration: workout.duration,
  distance: workout.distance,
  distanceCount: 1,
  energy: workout.calories,
  energyCount: 1,
  routeCount: workout.routeAvailable ? 1 : 0,
  routedDistance: { value: workout.routeAvailable ? workout.distance.value : "0", unit: "km" },
});
const syncSources = [
  {
    id: "A".repeat(32),
    displayName: "Phone exports",
    type: "health-auto-export-icloud",
    status: "connected",
    autoSyncEnabled: true,
    freshness: {},
  },
  {
    id: "B".repeat(32),
    displayName:
      "A deliberately long archive name that should wrap without widening the source frames",
    type: "health-auto-export-local",
    status: "connected",
    autoSyncEnabled: false,
    freshness: { staleSince: "2026-08-01" },
  },
];
const { report } = extract(
  await readFile(path.join(root, "src/user/stats/ConsistencyReport.test.tsx"), "utf8"),
  "const preferences:",
  "function emptyBucket(",
  "report",
);
await mkdir(output, { recursive: true });
const browser = process.env.PLAYWRIGHT_WS
  ? await chromium.connect(process.env.PLAYWRIGHT_WS, {
      headers: { "x-playwright-browser": "chromium" },
    })
  : await chromium.launch();
const results = [];
const json = (route, body, status = 200) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

async function geometry(page) {
  await page.evaluate(() => document.fonts.ready);
  return page.evaluate((viewport) => {
    const rect = (node) => {
      const { x, y, width, height } = node.getBoundingClientRect();
      return { x, y, width, height };
    };
    const header = document.querySelector(".app-header");
    return {
      viewport,
      width: innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      header: header && rect(header),
      headerChildren: header && [...header.children].map(rect),
      dialogs: [...document.querySelectorAll(".dialog-content")]
        .filter(
          (node) =>
            node.getBoundingClientRect().width &&
            !node.getAnimations().some((a) => a.playState === "running"),
        )
        .map(rect),
      visualTop: visualViewport?.offsetTop || 0,
      visualHeight: visualViewport?.height || innerHeight,
    };
  }, page.viewportSize());
}
function contained(value) {
  for (const dialog of value.dialogs ?? [])
    assert.ok(
      dialog.y >= value.visualTop + 15.5 &&
        dialog.y + dialog.height <= value.visualTop + value.visualHeight - 15.5,
      JSON.stringify({ dialog, value }),
    );
  assert.ok(
    value.width <= value.viewport.width + 1,
    `Viewport expansion: ${JSON.stringify(value)}`,
  );
  assert.ok(value.documentWidth <= value.width + 1, `Document overflow: ${JSON.stringify(value)}`);
  for (const box of value.headerChildren ?? []) {
    if (!box.width || !box.height) continue;
    assert.ok(box.x >= -1 && box.x + box.width <= value.width + 1, JSON.stringify(value));
  }
  const boxes = (value.headerChildren ?? []).filter((box) => box.width && box.height);
  for (let i = 1; i < boxes.length; i++)
    assert.ok(boxes[i - 1].x + boxes[i - 1].width <= boxes[i].x + 1, JSON.stringify(value));
}

try {
  for (const profile of profiles) {
    for (const theme of ["light", "dark"]) {
      const orientations = profile.name === "desktop" ? ["landscape"] : ["portrait", "landscape"];
      for (const orientation of orientations) {
        const viewport =
          orientation === "landscape" && profile.name !== "desktop"
            ? { width: profile.height, height: profile.width }
            : { width: profile.width, height: profile.height };
        if (profile.name !== "desktop") viewport.height -= browserChromeHeight;
        const name = `${profile.name}-${orientation}-${theme}`;
        const context = await browser.newContext({
          ignoreHTTPSErrors,
          viewport,
          deviceScaleFactor: profile.name === "desktop" ? 1 : 2,
          hasTouch: profile.name !== "desktop",
          isMobile: profile.name !== "desktop",
          reducedMotion: "reduce",
        });
        const page = await context.newPage();
        page.setDefaultTimeout(10000);
        const result = { name, viewport, checks: [], errors: [], mutations: [], unexpected: [] };
        let authenticated = false;
        page.on("pageerror", (error) => result.errors.push(String(error)));
        await context.addInitScript((theme) => {
          localStorage.setItem("workouts-explorer.theme", theme);
        }, theme);
        await context.route("**/*", async (route) => {
          const request = route.request();
          const url = new URL(request.url());
          const p = url.pathname;
          if (url.origin !== new URL(base).origin) return route.abort();
          if (p.startsWith("/api/")) {
            if (request.method() !== "GET") {
              result.mutations.push(`${request.method()} ${p}`);
              return json(route, {}, 405);
            }
            if (p.endsWith("/avatar")) return route.fulfill({ status: 204 });
            if (p === "/api/session")
              return json(route, authenticated ? fixture.session : {}, authenticated ? 200 : 401);
            if (p === "/api/admin/session") return json(route, {}, 401);
            const bodies = {
              "/api/config": fixture.publicConfig,
              "/api/me": { ...fixture.profile, fullName: "Alexandria Montgomery-Sutherland" },
              "/api/me/preferences": {
                ...fixture.preferences,
                theme,
                ...(process.env.UI_TEST_CLOCK_FORMAT
                  ? { clockFormat: process.env.UI_TEST_CLOCK_FORMAT }
                  : {}),
                ...(process.env.UI_TEST_TIMEZONE ? { timezone: process.env.UI_TEST_TIMEZONE } : {}),
              },
              "/api/summary": {
                ...fixture.emptySummary,
                totals,
                byType: [runningWorkout, walkingWorkout].map((workout) => ({
                  type: workout.type,
                  totals: typeTotals(workout),
                })),
              },
              "/api/workouts": {
                ...fixture.workoutsWithOne,
                columnExtents: { duration: "3600" },
                pagination: { ...fixture.workoutsWithOne.pagination, totalItems: 2 },
                items: [runningWorkout, walkingWorkout],
              },
              "/api/data-sync": {
                ...fixture.dataSync,
                sources:
                  process.env.UI_SYNC_SINGLE_SOURCE === "1" ? syncSources.slice(0, 1) : syncSources,
                schedule: {
                  ...fixture.dataSync.schedule,
                  sourceCount: 1,
                  nextRunAt: "2026-12-12T02:00:00Z",
                },
              },
              "/api/jobs": fixture.emptyJobs,
              "/api/announcements": { items: [] },
            };
            if (p === "/api/stats/consistency") {
              const data = report(url.searchParams.get("groupBy") ?? "week");
              if (data.groupBy === "month")
                for (const bucket of [data.buckets[0], data.buckets.at(-1)]) {
                  bucket.activeDays = 31;
                  bucket.workoutCount = 31;
                }
              return json(route, data);
            }
            if (p in bodies) return json(route, bodies[p]);
            result.unexpected.push(p);
            return json(route, {}, 404);
          }
          if (!localAssets) return route.continue();
          const file = p.startsWith("/assets/")
            ? p.slice(1)
            : p === "/build-info.json"
              ? "build-info.json"
              : "index.html";
          return route.fulfill({
            contentType: file.endsWith(".js")
              ? "application/javascript"
              : file.endsWith(".css")
                ? "text/css"
                : file.endsWith(".woff2")
                  ? "font/woff2"
                  : file.endsWith(".json")
                    ? "application/json"
                    : "text/html",
            body: await readFile(path.join(root, "dist", file)),
          });
        });
        const activate = (locator) =>
          profile.name === "desktop" ? locator.click() : locator.tap();
        async function check(label, action) {
          try {
            const details = await action();
            result.checks.push({ label, passed: true, details });
          } catch (error) {
            result.checks.push({ label, passed: false, error: String(error) });
            if (label === "touch navigation and retained report selection") {
              result.failureGeometry = await geometry(page);
              result.failureURL = page.url();
              await page.screenshot({ path: path.join(output, `${name}-navigation-failure.png`) });
            }
          }
        }
        try {
          await page.goto(new URL("/login", base).href);
          await page.getByRole("button", { name: "Sign in", exact: true }).waitFor();
          await check("sign-in containment", async () => {
            await page.evaluate(() => document.fonts.ready);
            const value = await geometry(page);
            const auth = await page.evaluate(() => {
              const story = document.querySelector(".public-story"),
                wide = getComputedStyle(story).display !== "none",
                brand = document.querySelector(wide ? ".public-brand" : ".mobile-brand"),
                mark = brand.querySelector(".mark"),
                name = brand.querySelector(wide ? ":scope > span" : "strong"),
                panel = document.querySelector(".auth-panel"),
                foot = document.querySelector(".auth-foot"),
                p = panel.getBoundingClientRect(),
                f = foot.getBoundingClientRect(),
                m = mark.getBoundingClientRect(),
                n = name.getBoundingClientRect(),
                range = document.createRange();
              range.selectNodeContents(name);
              const contours = document.querySelector(".contours"),
                s = getComputedStyle(contours),
                matrix = new DOMMatrixReadOnly(s.transform === "none" ? undefined : s.transform);
              const footStyle = getComputedStyle(foot),
                metrics = document.createElement("canvas").getContext("2d");
              metrics.font =
                footStyle.fontStyle +
                " " +
                footStyle.fontWeight +
                " " +
                footStyle.fontSize +
                " " +
                footStyle.fontFamily;
              const glyph = metrics.measureText(foot.textContent),
                footRange = document.createRange();
              footRange.selectNodeContents(foot);
              const lines = [...footRange.getClientRects()].filter((line) => line.width > 0),
                last = lines.at(-1);
              return {
                wide,
                name: name.textContent,
                lines: range.getClientRects().length,
                centreDifference: (m.top + m.bottom - n.top - n.bottom) / 2,
                brandRight: brand.getBoundingClientRect().right,
                nameRight: n.right,
                footLeft: f.left - p.left,
                footBottom: p.bottom - f.bottom,
                footInkLeft: lines[0].left - glyph.actualBoundingBoxLeft - p.left,
                footInkBottom:
                  p.bottom -
                  (last.top + glyph.fontBoundingBoxAscent + glyph.actualBoundingBoxDescent),
                background: s.backgroundImage,
                scaleX: Math.hypot(matrix.a, matrix.b),
                scaleY: Math.hypot(matrix.c, matrix.d),
                storyAlignment: wide
                  ? [...document.querySelectorAll(".story-copy>p")].map((node) => ({
                      left: node.getBoundingClientRect().left,
                      markLeft: m.left,
                      textAlign: getComputedStyle(node).textAlign,
                    }))
                  : [],
              };
            });
            assert.equal(auth.name, "Workouts Explorer");
            assert.equal(auth.lines, 1);
            assert.ok(Math.abs(auth.centreDifference) < 0.6, JSON.stringify(auth));
            assert.ok(auth.nameRight <= auth.brandRight + 0.6, JSON.stringify(auth));
            assert.ok(
              Math.abs(auth.footLeft - 24) < 0.6 && Math.abs(auth.footBottom - 20) < 0.6,
              JSON.stringify(auth),
            );
            assert.ok(
              Math.abs(auth.footInkBottom + 4 - auth.footInkLeft) < 1,
              JSON.stringify(auth),
            );
            if (auth.wide) {
              assert.ok(auth.background.includes("circle"), JSON.stringify(auth));
              assert.ok(Math.abs(auth.scaleX - auth.scaleY) < 0.001, JSON.stringify(auth));
              assert.ok(
                auth.storyAlignment.every(
                  (item) =>
                    Math.abs(item.left - item.markLeft - 2) < 0.6 && item.textAlign === "left",
                ),
                JSON.stringify(auth),
              );
            }
            result.authGeometry = auth;
            await page.screenshot({ path: path.join(output, `${name}-signin.png`) });
            contained(value);
            return value;
          });
          if (process.env.UI_AUTH_ONLY === "1") {
            assert.deepEqual(result.errors, []);
            assert.deepEqual(result.mutations, []);
            assert.deepEqual(result.unexpected, []);
            continue;
          }
          authenticated = true;
          await page.goto(base);
          await page.getByRole("heading", { name: "Workout log", exact: true }).waitFor();
          await check("shell containment with long account name", async () => {
            const value = await geometry(page);
            await page.screenshot({ path: path.join(output, `${name}-summary.png`) });
            contained(value);
            const summaryZone = await page
              .locator(".summary-page .timezone-badge")
              .first()
              .evaluate((node) => ({
                transform: getComputedStyle(node).transform,
                glyph: getComputedStyle(node.querySelector(".date-badge-text")).top,
              }));
            assert.deepEqual(summaryZone, { transform: "none", glyph: "1px" });
            const navigation = page.getByRole("navigation", { name: "Primary", exact: true });
            for (const name of ["Summary", "Map", "Stats", "Data Sync"]) {
              const link = navigation.getByRole("link", { name, exact: true });
              await expect(link).toBeVisible();
              const box = await link.boundingBox();
              assert.ok(
                box.width >= 44 && box.height >= 44,
                `Navigation target: ${name} ${JSON.stringify(box)}`,
              );
            }
            return value;
          });
          await check("shared SVG sort triangles have balanced bounds", async () => {
            const indicators = await page
              .locator(".workout-column-trigger:visible .sort-indicator")
              .evaluateAll((nodes) =>
                nodes.map((node) => {
                  const rect = node.getBoundingClientRect();
                  return {
                    direction: node.dataset.direction,
                    width: rect.width,
                    fontSize: parseFloat(getComputedStyle(node).fontSize),
                    center: rect.top + rect.height / 2,
                    paths: [...node.querySelectorAll("svg.triangle-icon path")].map((path) => {
                      const box = path.getBoundingClientRect();
                      return { center: box.top + box.height / 2, height: box.height };
                    }),
                  };
                }),
              );
            assert.ok(indicators.length > 1);
            for (const indicator of indicators) {
              assert.ok(["asc", "desc", "none"].includes(indicator.direction));
              assert.equal(indicator.paths.length, indicator.direction === "none" ? 2 : 1);
              assert.ok(Math.abs(indicator.width - 2.5 * indicator.fontSize) < 0.1);
              for (const path of indicator.paths) {
                assert.ok(Math.abs(path.center - indicator.center) < 0.1);
                assert.ok(Math.abs(path.height - 0.75 * indicator.fontSize) < 0.1);
              }
            }
            return indicators;
          });
          await check(
            "header long press opens its filter without native text selection",
            async () => {
              const header = page.locator(".workout-column-trigger:visible").first();
              await header.scrollIntoViewIfNeeded();
              const indicator = await header
                .locator(".sort-indicator")
                .getAttribute("data-direction");
              const dialog = page.getByRole("dialog", { name: "Show days of week", exact: true });
              for (const selector of [".column-label", ".sort-indicator"]) {
                const target = header.locator(selector);
                assert.equal(
                  await target.evaluate((node) => getComputedStyle(node).userSelect),
                  "none",
                );
                const box = await target.boundingBox();
                let input;
                try {
                  if (profile.name === "desktop") {
                    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
                    await page.mouse.down();
                  } else {
                    input = await context.newCDPSession(page);
                    await input.send("Input.dispatchTouchEvent", {
                      type: "touchStart",
                      touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
                    });
                  }
                  await expect(dialog).toBeVisible();
                } finally {
                  if (input) {
                    await input.send("Input.dispatchTouchEvent", {
                      type: "touchEnd",
                      touchPoints: [],
                    });
                    await input.detach();
                  } else await page.mouse.up();
                }
                try {
                  assert.equal(
                    await page.evaluate(() => window.getSelection()?.toString() ?? ""),
                    "",
                  );
                  await expect(dialog.getByRole("checkbox")).toHaveCount(7);
                  const bounds = await dialog.boundingBox();
                  const area = await header.evaluate((node) => {
                    const owner = node.closest("[data-app-scroll],.tab-workspace"),
                      r = owner.getBoundingClientRect();
                    return {
                      left: r.left,
                      top: r.top,
                      right: r.right,
                      bottom: Math.min(
                        r.bottom,
                        (visualViewport?.offsetTop ?? 0) + (visualViewport?.height ?? innerHeight),
                      ),
                    };
                  });
                  assert.ok(
                    bounds.x >= area.left + 15.5 &&
                      bounds.y >= area.top + 15.5 &&
                      bounds.x + bounds.width <= area.right - 15.5 &&
                      bounds.y + bounds.height <= area.bottom - 15.5,
                    JSON.stringify({ bounds, area }),
                  );
                  assert.equal(
                    await dialog.evaluate(
                      (node) => node.closest(".workout-column-trigger") === null,
                    ),
                    true,
                  );
                } finally {
                  await activate(dialog.getByRole("button", { name: "Cancel", exact: true }));
                  await expect(dialog).toBeHidden();
                  await expect(header).toBeFocused();
                }
                assert.equal(
                  await header.locator(".sort-indicator").getAttribute("data-direction"),
                  indicator,
                );
              }
              const cell = page.locator(".workout-log-viewport:visible td").first();
              if (await cell.count())
                assert.notEqual(
                  await cell.evaluate((node) => getComputedStyle(node).userSelect),
                  "none",
                );
            },
          );
          await check("workout type Apply requires at least one selected type", async () => {
            const header = page
              .locator(".workout-log-viewport:visible")
              .getByRole("button", { name: "Type", exact: true });
            if (!(await header.count())) return { visibleTypeColumn: false };
            await header.focus();
            await header.press("ArrowDown");
            const picker = page.getByRole("dialog", { name: "Show workout types", exact: true });
            await expect(picker).toBeVisible();
            await checkCheckboxPickerTouch(page, picker, profile.name !== "desktop");
            await expect(picker).toBeVisible();
            const apply = picker.getByRole("button", { name: "Apply", exact: true });
            if (await picker.getByRole("checkbox").count()) {
              await expect(apply).toBeEnabled();
              await activate(picker.getByRole("button", { name: "None", exact: true }));
              await expect(apply).toBeDisabled();
              await activate(picker.getByRole("checkbox").first());
              await expect(apply).toBeEnabled();
              await activate(picker.getByRole("checkbox").first());
              await expect(apply).toBeDisabled();
              await activate(picker.getByRole("button", { name: "All", exact: true }));
              await expect(apply).toBeEnabled();
            } else await expect(apply).toBeDisabled();
            await activate(picker.getByRole("button", { name: "Cancel", exact: true }));
          });
          await check("numeric slider grips outside the visible handle", async () => {
            const header = page
              .locator(".workout-column-trigger:visible")
              .filter({ hasText: "Duration" });
            await header.press("ArrowDown");
            const dialog = page.getByRole("dialog", { name: "Show duration range", exact: true });
            await activate(dialog.getByRole("button", { name: "Enable", exact: true }));
            const slider = dialog.getByRole("slider");
            const operator = dialog.getByRole("button", {
              name: "Comparison operator",
              exact: true,
            });
            try {
              const control = await operator.boundingBox(),
                range = await slider.boundingBox();
              assert.ok(Math.abs(control.height - range.height) < 0.5);
              const limits = await slider.evaluate((node) => ({
                min: Number(node.min),
                max: Number(node.max),
                step: Number(node.step),
              }));
              const mid =
                limits.min + Math.floor((limits.max - limits.min) / 2 / limits.step) * limits.step;
              const edge = control.height / 2 - 2;
              for (const offset of [
                { x: edge, y: 0 },
                { x: -edge, y: 0 },
                { x: 0, y: edge },
                { x: 0, y: -edge },
              ]) {
                await slider.evaluate((node, value) => {
                  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(
                    node,
                    String(value),
                  );
                  node.dispatchEvent(new Event("input", { bubbles: true }));
                }, mid);
                await expect(slider).toHaveValue(String(mid));
                const box = await slider.boundingBox();
                const x =
                  box.x +
                  control.height / 2 +
                  ((mid - limits.min) / (limits.max - limits.min)) * (box.width - control.height) +
                  offset.x;
                const y = box.y + box.height / 2 + offset.y;
                const distance = Math.max(
                  36,
                  (((box.width - control.height) * limits.step) / (limits.max - limits.min)) * 1.1 +
                    edge,
                );
                if (profile.name === "desktop") {
                  await page.mouse.move(x, y);
                  await page.mouse.down();
                  assert.equal(Number(await slider.inputValue()), mid);
                  await page.mouse.move(x + distance, y, { steps: 5 });
                  await page.mouse.up();
                } else {
                  const input = await context.newCDPSession(page);
                  try {
                    await input.send("Input.dispatchTouchEvent", {
                      type: "touchStart",
                      touchPoints: [{ x, y }],
                    });
                    for (let step = 1; step <= 5; step++) {
                      await input.send("Input.dispatchTouchEvent", {
                        type: "touchMove",
                        touchPoints: [{ x: x + (distance * step) / 5, y }],
                      });
                      await page.waitForTimeout(16);
                    }
                    await input.send("Input.dispatchTouchEvent", {
                      type: "touchEnd",
                      touchPoints: [],
                    });
                  } finally {
                    await input.detach();
                  }
                }
                assert.ok(
                  Number(await slider.inputValue()) > mid,
                  `halo drag failed at ${JSON.stringify(offset)}`,
                );
              }
              await page.screenshot({ path: path.join(output, `${name}-slider-target.png`) });
            } finally {
              await activate(dialog.getByRole("button", { name: "Cancel", exact: true }));
              await expect(dialog).toBeHidden();
              await expect(header).toBeFocused();
            }
          });
          await check("aggregate breakdowns and totals/averages gestures", async () => {
            const cards = page.locator(".aggregate-card > button");
            const logTop = () =>
              page
                .getByRole("heading", { name: "Workout log", exact: true })
                .evaluate(
                  (node) =>
                    node.getBoundingClientRect().top -
                    node.closest(".summary-page").getBoundingClientRect().top,
                );
            const originalLogTop = await logTop();
            const gaps = await cards.evaluateAll((buttons) => {
              const gaps = [];
              for (let index = 0; index < buttons.length; index++) {
                const a = buttons[index].getBoundingClientRect();
                for (const button of buttons.slice(index + 1)) {
                  const b = button.getBoundingClientRect();
                  if (a.top === b.top && b.left > a.right)
                    gaps.push({ x: (a.right + b.left) / 2, y: a.top + a.height / 2, index });
                  if (a.left === b.left && b.top > a.bottom)
                    gaps.push({ x: a.left + a.width / 2, y: (a.bottom + b.top) / 2, index });
                }
              }
              return gaps.filter((point) =>
                document.elementFromPoint(point.x, point.y)?.classList.contains("aggregate-grid"),
              );
            });
            assert.ok(gaps.length > 0, "Exercise real inter-card whitespace");
            for (const point of gaps) {
              if (profile.name === "desktop") await page.mouse.click(point.x, point.y);
              else {
                await page.touchscreen.tap(point.x, point.y);
                // Replay Safari's native-captured gap touch followed by an adjusted button click.
                await page.evaluate(({ x, y, index }) => {
                  const grid = document.querySelector(".aggregate-grid"),
                    button = grid.querySelectorAll(".aggregate-card > button")[index],
                    box = button.getBoundingClientRect();
                  for (const type of ["pointerdown", "pointerup"])
                    grid.dispatchEvent(
                      new PointerEvent(type, {
                        bubbles: true,
                        pointerType: "touch",
                        pointerId: 900,
                        isPrimary: true,
                        clientX: x,
                        clientY: y,
                      }),
                    );
                  button.dispatchEvent(
                    new MouseEvent("click", {
                      bubbles: true,
                      detail: 1,
                      clientX: box.x + box.width / 2,
                      clientY: box.y + box.height / 2,
                    }),
                  );
                }, point);
              }
              for (const card of await cards.all()) {
                await expect(card).toHaveAttribute("aria-pressed", "false");
                await expect(card).toHaveAttribute("aria-expanded", "false");
              }
            }
            if (profile.name === "desktop") {
              const duration = cards.nth(1);
              await duration.hover();
              await expect(duration).toHaveAttribute("aria-expanded", "true");
              await duration.click();
              await expect(duration).toHaveAttribute("aria-pressed", "true");
              await duration.press("Enter");
              await expect(duration).toHaveAttribute("aria-pressed", "false");
              await page.mouse.move(0, 0);
              await expect(duration).toHaveAttribute("aria-expanded", "false");
              return;
            }
            for (let index = 0; index < 4; index++) {
              const card = cards.nth(index);
              await card.tap();
              await expect(card).toHaveAttribute("aria-expanded", "true");
              await expect(card).toHaveAttribute("aria-pressed", "false");
              const panel = page.locator(`[id="${await card.getAttribute("aria-controls")}"]`);
              await expect(panel).toContainText("Running");
              await expect(panel).toContainText("Walking");
              assert.equal(
                await panel.evaluate((node) => getComputedStyle(node).position),
                "absolute",
              );
              const borders = await panel.locator(":scope > span").evaluateAll((rows) =>
                rows.map((row) => ({
                  top: parseFloat(getComputedStyle(row).borderTopWidth),
                  bottom: parseFloat(getComputedStyle(row).borderBottomWidth),
                })),
              );
              for (const [row, border] of borders.entries()) {
                assert.equal(border.top, row === 0 ? 0 : 1);
                assert.equal(border.bottom, 0, "Trailing workout-type divider");
              }
              assert.ok(
                Math.abs((await logTop()) - originalLogTop) <= 1,
                "Aggregate preview moved the Workout log",
              );
              await panel.getByText("Running", { exact: true }).tap();
              await expect(card).toHaveAttribute("aria-expanded", "true");
              await card.tap();
              await expect(card).toHaveAttribute("aria-expanded", "false");
            }
            await cards.nth(0).tap();
            await expect(cards.nth(0)).toHaveAttribute("aria-expanded", "true");
            await cards.nth(1).tap();
            await expect(cards.nth(0)).toHaveAttribute("aria-expanded", "false");
            await expect(cards.nth(1)).toHaveAttribute("aria-expanded", "true");
            await cards.nth(1).tap();
            await expect(cards.nth(1)).toHaveAttribute("aria-expanded", "false");
            const duration = cards.nth(1);
            const session = await context.newCDPSession(page);
            try {
              for (const averages of [true, false]) {
                await duration.scrollIntoViewIfNeeded();
                const box = await duration.boundingBox();
                await session.send("Input.dispatchTouchEvent", {
                  type: "touchStart",
                  touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
                });
                await expect(duration).toHaveAttribute("aria-pressed", String(averages));
                await session.send("Input.dispatchTouchEvent", {
                  type: "touchEnd",
                  touchPoints: [],
                });
                for (let index = 0; index < 4; index++)
                  await expect(cards.nth(index)).toHaveAttribute("aria-pressed", String(averages));
                await expect(duration).toHaveAttribute("aria-expanded", "true");
                await expect(duration).toContainText(averages ? "45m" : "1h 30m");
              }
            } finally {
              await session.detach();
            }
            await page.screenshot({ path: path.join(output, `${name}-aggregate-touch.png`) });
            await page.locator(".aggregate-section h2").tap();
            await expect(duration).toHaveAttribute("aria-expanded", "false");
          });
          await check("Preferences draft and focus survive rotation", async () => {
            await activate(page.getByRole("button", { name: /^Open account menu/ }));
            await activate(page.getByRole("menuitem", { name: "Preferences", exact: true }));
            const dialog = page.getByRole("dialog", { name: "Preferences", exact: true });
            await dialog.waitFor();
            await page.waitForTimeout(180);
            const preferenceHeight = await dialog.evaluate((node) => {
              const body = node.querySelector(".preferences-body"),
                field = node.querySelector('[name="preferEnglishMapLabels"]').closest(".field"),
                rect = node.getBoundingClientRect(),
                b = body.getBoundingClientRect();
              return {
                height: rect.height,
                boundary: field.getBoundingClientRect().top - b.bottom,
                scrollTop: body.scrollTop,
                target: parseFloat(
                  getComputedStyle(node).getPropertyValue("--preferences-portrait-height"),
                ),
                portrait: matchMedia(
                  "(orientation: portrait) and (any-pointer: coarse) and (min-width: 46.5rem)",
                ).matches,
                viewport: innerHeight,
              };
            });
            if (
              preferenceHeight.portrait &&
              preferenceHeight.target <= preferenceHeight.viewport - 32
            )
              assert.ok(
                Math.abs(preferenceHeight.boundary + preferenceHeight.scrollTop) < 1,
                JSON.stringify(preferenceHeight),
              );
            result.preferenceHeight = preferenceHeight;
            await dialog
              .getByRole("textbox", { name: "Full name", exact: true })
              .fill("Tablet draft");
            await page.setViewportSize({ width: viewport.height, height: viewport.width });
            await expect(
              dialog.getByRole("textbox", { name: "Full name", exact: true }),
            ).toHaveValue("Tablet draft");
            await expect(
              dialog.getByRole("textbox", { name: "Full name", exact: true }),
            ).toBeFocused();
            await expect
              .poll(async () => {
                const box = await dialog.boundingBox();
                return (
                  box &&
                  box.x >= -1 &&
                  box.y >= -1 &&
                  box.x + box.width <= viewport.height + 1 &&
                  box.y + box.height <= viewport.width + 1
                );
              })
              .toBe(true);
            await page.screenshot({ path: path.join(output, `${name}-preferences-rotated.png`) });
            await activate(dialog.getByRole("button", { name: "Cancel", exact: true }));
            await expect(dialog).toBeHidden();
            await expect(page.locator('[data-app-tab="/"] [data-app-content]')).toBeFocused();
            await page.setViewportSize(viewport);
          });
          await check("touch navigation and retained report selection", async () => {
            await activate(page.getByRole("link", { name: "Stats", exact: true }));
            await page.getByRole("heading", { name: "Consistency", exact: true }).waitFor();
            const calories = page.getByRole("button", {
              name: "Calories burned per week",
              exact: true,
            });
            await calories.focus();
            await calories.press("ArrowDown");
            const types = page.getByRole("dialog", {
              name: "Aggregate by workout types",
              exact: true,
            });
            await expect(types).toBeVisible();
            await checkCheckboxPickerTouch(page, types, profile.name !== "desktop");
            await types.getByRole("button", { name: "Cancel", exact: true }).click();
            const grouping = await page
              .getByRole("group", { name: "Show aggregate stats by", exact: true })
              .evaluate((node) => {
                const label = node.querySelector(".stats-group-label").getBoundingClientRect();
                const buttons = node.querySelector(".stats-group-buttons").getBoundingClientRect();
                return {
                  gap: buttons.x - label.right,
                  centerDifference: label.y + label.height / 2 - buttons.y - buttons.height / 2,
                };
              });
            assert.ok(Math.abs(grouping.gap - 16) < 1, JSON.stringify(grouping));
            assert.ok(Math.abs(grouping.centerDifference) < 1, JSON.stringify(grouping));
            const month = page.getByRole("button", { name: "Month", exact: true });
            await activate(month);
            await expect(month).toHaveAttribute("aria-pressed", "true");
            const stars = page.locator("svg.consistency-perfect-star");
            await expect(stars.last()).toBeVisible();
            assert.ok((await stars.count()) <= 2);
            const icon = await stars.last().evaluate((node) => {
              const box = node.getBoundingClientRect();
              const gradient = node.querySelector("linearGradient");
              return {
                width: box.width,
                height: box.height,
                text: node.textContent,
                fill: node.querySelector("path").getAttribute("fill"),
                gradient: gradient.id,
                colors: [...gradient.querySelectorAll("stop")].map((stop) =>
                  stop.getAttribute("stop-color"),
                ),
              };
            });
            assert.equal(icon.width, 22);
            assert.equal(icon.height, 22);
            assert.equal(icon.text, "");
            assert.equal(icon.fill, `url(#${icon.gradient})`);
            assert.ok(new Set(icon.colors).size >= 3);
            await page.screenshot({ path: path.join(output, `${name}-consistency-star.png`) });
            const timelines = page.locator(".consistency-chart-scroll");
            const timeline = timelines.first();
            const beforePan = await timeline.evaluate((node) => node.scrollLeft);
            if (process.env.UI_SCROLL_METRICS === "1")
              await timeline.evaluate((node) => {
                const state = { added: 0, removed: 0, handlers: [] },
                  starts = new WeakMap();
                const capture = (event) => starts.set(event, performance.now());
                const after = (event) =>
                  state.handlers.push(performance.now() - (starts.get(event) ?? performance.now()));
                window.addEventListener("touchmove", capture, { capture: true, passive: true });
                node.addEventListener("touchmove", after, { passive: true });
                const observer = new MutationObserver((records) => {
                  for (const record of records) {
                    for (const key of ["addedNodes", "removedNodes"])
                      for (const item of record[key])
                        if (item instanceof Element) {
                          const count =
                            Number(item.matches(".consistency-bar-slot")) +
                            item.querySelectorAll(".consistency-bar-slot").length;
                          state[key === "addedNodes" ? "added" : "removed"] += count;
                        }
                  }
                });
                observer.observe(node.closest(".consistency-report"), {
                  childList: true,
                  subtree: true,
                });
                window.__stopScrollMetrics = () => {
                  observer.disconnect();
                  window.removeEventListener("touchmove", capture, true);
                  node.removeEventListener("touchmove", after);
                  return state;
                };
                window.__readScrollMetrics = () => ({ ...state, handlers: [...state.handlers] });
              });
            const plot = await timeline.boundingBox();
            const x = plot.x + plot.width * 0.2,
              y = plot.y + Math.min(80, plot.height * 0.5);
            const distance = Math.min(300, Math.floor(plot.width * 0.65));
            if (profile.name === "desktop") {
              await page.mouse.move(x, y);
              await page.mouse.down();
              await page.mouse.move(x + distance, y, { steps: 8 });
              await page.mouse.up();
              const wheelStart = await timeline.evaluate((node) => node.scrollLeft);
              await page.mouse.wheel(-80, 0);
              await expect
                .poll(async () => wheelStart - (await timeline.evaluate((node) => node.scrollLeft)))
                .toBeGreaterThan(40);
            } else {
              assert.equal(
                await timeline.evaluate((node) => getComputedStyle(node).touchAction),
                "pan-y pinch-zoom",
              );
              await timeline.evaluate((node) => {
                node.dataset.touchPanClaimed = "false";
                node.dataset.touchPanAligned = "true";
                node.dataset.touchPanTrusted = "false";
                node.dataset.touchBarsReady = "true";
                node.addEventListener(
                  "touchmove",
                  (event) => {
                    node.dataset.touchPanClaimed = String(event.defaultPrevented);
                    node.dataset.touchPanTrusted = String(event.isTrusted);
                    const panes = [
                      ...document.querySelectorAll(".consistency-chart-scroll"),
                    ].filter((pane) => pane.clientWidth);
                    const left = node.scrollLeft;
                    node.dataset.touchPanAligned = String(
                      node.dataset.touchPanAligned === "true" &&
                        panes.every((pane) => Math.abs(pane.scrollLeft - left) < 1),
                    );
                    const covered = panes.every((pane) => {
                      const slots = [...pane.querySelectorAll("[data-consistency-index]")];
                      if (slots.length < 2) return false;
                      const first = slots[0],
                        second = slots[1];
                      const i = Number(first.dataset.consistencyIndex),
                        j = Number(second.dataset.consistencyIndex);
                      const stride =
                        (parseFloat(second.style.left) - parseFloat(first.style.left)) / (j - i);
                      const leading = parseFloat(first.style.left) - i * stride;
                      const width = parseFloat(first.style.width),
                        rendered = new Set(
                          slots.map((slot) => Number(slot.dataset.consistencyIndex)),
                        );
                      for (let bucket = 0; bucket < 36; bucket++) {
                        const x = leading + bucket * stride;
                        if (
                          x + width > pane.scrollLeft &&
                          x < pane.scrollLeft + pane.clientWidth &&
                          !rendered.has(bucket)
                        )
                          return false;
                      }
                      return true;
                    });
                    node.dataset.touchBarsReady = String(
                      node.dataset.touchBarsReady === "true" && covered,
                    );
                  },
                  { passive: true },
                );
              });
              const nativePan = await context.newCDPSession(page);
              try {
                await nativePan.send("Input.dispatchTouchEvent", {
                  type: "touchStart",
                  touchPoints: [{ x, y }],
                });
                for (let step = 1; step <= 10; step++) {
                  await nativePan.send("Input.dispatchTouchEvent", {
                    type: "touchMove",
                    touchPoints: [{ x: x + (distance * step) / 10, y }],
                  });
                  await page.waitForTimeout(16);
                }
                await expect
                  .poll(
                    async () => beforePan - (await timeline.evaluate((node) => node.scrollLeft)),
                  )
                  .toBeGreaterThan(20);
                await expect
                  .poll(async () =>
                    timelines.evaluateAll((nodes) => {
                      const left = nodes[0].scrollLeft;
                      return nodes.every((node) => Math.abs(node.scrollLeft - left) < 1);
                    }),
                  )
                  .toBe(true);
                if (process.env.UI_SCROLL_METRICS === "1")
                  result.scrollPerformanceDuringDrag = await page.evaluate(() =>
                    window.__readScrollMetrics(),
                  );
                await nativePan.send("Input.dispatchTouchEvent", {
                  type: "touchEnd",
                  touchPoints: [],
                });
                await expect(timeline).toHaveAttribute("data-touch-pan-claimed", "true");
                await expect(timeline).toHaveAttribute("data-touch-pan-aligned", "true");
                await expect(timeline).toHaveAttribute("data-touch-pan-trusted", "true");
                await expect(timeline).toHaveAttribute("data-touch-bars-ready", "true");
                await page.screenshot({ path: path.join(output, `${name}-consistency-pan.png`) });
                result.consistencySourceSwitches = [];
                for (const [gesture, source] of [1, 2, 0, 3, 1, 2].entries()) {
                  const active = timelines.nth(source);
                  await active.scrollIntoViewIfNeeded();
                  const box = await active.boundingBox();
                  const delta = gesture % 2 ? -100 : 100,
                    startX = box.x + box.width * (delta < 0 ? 0.7 : 0.2),
                    startY = box.y + Math.min(80, box.height * 0.5),
                    before = await active.evaluate((node) => node.scrollLeft);
                  await nativePan.send("Input.dispatchTouchEvent", {
                    type: "touchStart",
                    touchPoints: [{ x: startX, y: startY }],
                  });
                  try {
                    for (const fraction of [0.03, 0.12, 0.4, 0.7, 1]) {
                      await nativePan.send("Input.dispatchTouchEvent", {
                        type: "touchMove",
                        touchPoints: [{ x: startX + delta * fraction, y: startY }],
                      });
                      await page.waitForTimeout(16);
                    }
                    await expect
                      .poll(async () =>
                        Math.abs(
                          before - delta - (await active.evaluate((node) => node.scrollLeft)),
                        ),
                      )
                      .toBeLessThan(2);
                    await expect
                      .poll(() =>
                        timelines.evaluateAll((nodes) =>
                          nodes.every(
                            (node) => Math.abs(node.scrollLeft - nodes[0].scrollLeft) < 1,
                          ),
                        ),
                      )
                      .toBe(true);
                  } finally {
                    await nativePan.send("Input.dispatchTouchEvent", {
                      type: "touchEnd",
                      touchPoints: [],
                    });
                  }
                  result.consistencySourceSwitches.push({ source, delta });
                }
              } finally {
                await nativePan.detach();
              }
            }
            await expect
              .poll(async () => beforePan - (await timeline.evaluate((node) => node.scrollLeft)))
              .toBeGreaterThan(20);
            await expect
              .poll(async () =>
                timelines.evaluateAll((nodes) => {
                  const left = nodes[0].scrollLeft;
                  return nodes.every((node) => Math.abs(node.scrollLeft - left) < 1);
                }),
              )
              .toBe(true);
            await expect
              .poll(async () => {
                const first = await timeline.evaluate((node) => node.scrollLeft);
                await page.waitForTimeout(120);
                return Math.abs(first - (await timeline.evaluate((node) => node.scrollLeft))) < 0.5;
              })
              .toBe(true);
            if (process.env.UI_SCROLL_METRICS === "1")
              result.scrollPerformance = await page.evaluate(() => window.__stopScrollMetrics?.());
            const summary = await page.locator(".summary-page").elementHandle();
            await activate(page.getByRole("link", { name: "Data Sync", exact: true }));
            await page.getByRole("heading", { name: "Start a sync", exact: true }).waitFor();
            contained(await geometry(page));
            const syncLayout = await page.locator(".data-sync-page").evaluate((page) => {
              const box = (node) => {
                const r = node.getBoundingClientRect();
                return { left: r.left, right: r.right, width: r.width, height: r.height };
              };
              const badges = [...page.querySelectorAll(".stale-flag")].map((node) => {
                const style = getComputedStyle(node),
                  range = document.createRange();
                range.selectNodeContents(node);
                return {
                  ...box(node),
                  expected:
                    parseFloat(style.lineHeight) +
                    parseFloat(style.paddingTop) +
                    parseFloat(style.paddingBottom) +
                    parseFloat(style.borderTopWidth) +
                    parseFloat(style.borderBottomWidth),
                  lines: new Set([...range.getClientRects()].map((r) => r.top)).size,
                  parentHeight: node.parentElement.getBoundingClientRect().height,
                };
              });
              return {
                viewport: innerWidth,
                pageWidth: box(page).width,
                padding: getComputedStyle(page).paddingInlineStart,
                sections: [
                  ...page.querySelectorAll(
                    ":scope > .sync-operational-grid,:scope > .history-section,:scope > .detail-region",
                  ),
                ]
                  .filter((node) => node.getBoundingClientRect().width > 0)
                  .map(box),
                badges,
              };
            });
            assert.equal(syncLayout.padding, "16px");
            for (const section of syncLayout.sections)
              assert.ok(
                Math.abs(section.width - Math.min(1440, syncLayout.pageWidth - 32)) < 2,
                JSON.stringify(syncLayout),
              );
            if (process.env.UI_SYNC_SINGLE_SOURCE === "1")
              assert.equal(syncLayout.badges.length, 0);
            else assert.ok(syncLayout.badges.length > 0);
            const nextRun = await page.locator(".next-run-value").evaluate((node) => {
              const date = node.querySelector(".next-run-time-text"),
                badge = node.querySelector(".timezone-badge"),
                d = date.getBoundingClientRect(),
                b = badge.getBoundingClientRect(),
                field = node.parentElement.getBoundingClientRect();
              return {
                dateTop: d.top,
                badgeTop: b.top,
                badgeLeft: b.left,
                dateRight: d.right,
                right: b.right,
                fieldRight: field.right,
                transform: getComputedStyle(badge).transform,
                glyphTop: getComputedStyle(badge.querySelector(".date-badge-text")).top,
                timeText: date.textContent,
                badgeHeight: b.height,
                dateHeight: d.height,
              };
            });
            assert.ok(
              Math.abs(
                nextRun.badgeTop +
                  nextRun.badgeHeight / 2 -
                  nextRun.dateTop -
                  nextRun.dateHeight / 2 +
                  1,
              ) < 0.5,
              JSON.stringify(nextRun),
            );
            assert.ok(
              nextRun.badgeLeft >= nextRun.dateRight - 0.5 &&
                nextRun.right <= nextRun.fieldRight + 1,
              JSON.stringify(nextRun),
            );
            result.nextRun = nextRun;
            assert.equal(nextRun.transform, "matrix(1, 0, 0, 1, 0, -1)");
            assert.equal(nextRun.glyphTop, "1px");
            if (process.env.UI_TEST_CLOCK_FORMAT === "12h") assert.match(nextRun.timeText, /AM|PM/);
            for (const badge of syncLayout.badges) {
              assert.equal(badge.lines, 1);
              assert.ok(Math.abs(badge.height - badge.expected) < 0.5, JSON.stringify(syncLayout));
            }
            result.syncLayout = syncLayout;
            const widths = await page.locator(".sync-source-options").evaluate((group) => {
              const labels = [...group.querySelectorAll("label")];
              const rows = labels.map((label) => {
                const text = label.querySelector("small");
                const style = getComputedStyle(text);
                const measure = document.createElement("span");
                Object.assign(measure.style, {
                  position: "absolute",
                  visibility: "hidden",
                  whiteSpace: "pre",
                  font: style.font,
                  letterSpacing: style.letterSpacing,
                });
                measure.textContent = text.textContent;
                document.body.append(measure);
                const intrinsic = measure.getBoundingClientRect().width;
                measure.remove();
                const frame = label.getBoundingClientRect(),
                  content = text.getBoundingClientRect();
                return {
                  width: frame.width,
                  height: content.height,
                  lineHeight: parseFloat(style.lineHeight),
                  intrinsic,
                  inset: content.x - frame.x + frame.right - content.right,
                };
              });
              const scope = document.querySelector(".sync-radio-options");
              return {
                rows,
                available: group.parentElement.clientWidth,
                scopeWidths: [...scope.children].map((node) => node.getBoundingClientRect().width),
                scopeAvailable: scope.clientWidth,
                scopeGap: parseFloat(getComputedStyle(scope).columnGap),
                sourceGap: parseFloat(getComputedStyle(group).columnGap),
                scopeRows: [...scope.children].map((node) => node.getBoundingClientRect().toJSON()),
                scopeText: [...scope.children].map((label) => {
                  const small = label.querySelector("small"),
                    style = getComputedStyle(small),
                    measure = document.createElement("span");
                  measure.style.cssText = "position:absolute;visibility:hidden;white-space:pre";
                  measure.style.font = style.font;
                  measure.style.letterSpacing = style.letterSpacing;
                  measure.textContent = small.textContent;
                  document.body.append(measure);
                  const intrinsic = measure.getBoundingClientRect().width;
                  measure.remove();
                  const r = label.getBoundingClientRect(),
                    s = small.getBoundingClientRect();
                  return {
                    intrinsic,
                    inset: s.left - r.left + r.right - s.right,
                    height: s.height,
                    lineHeight: parseFloat(style.lineHeight),
                  };
                }),
                legendBottom: scope
                  .closest("fieldset")
                  .querySelector("legend")
                  .getBoundingClientRect().bottom,
                squeezed: matchMedia(
                  "(min-width:64rem) and (max-width:86rem) and (orientation:portrait) and (any-pointer:coarse)",
                ).matches,
                manual: document.querySelector(".manual-card").getBoundingClientRect().toJSON(),
                automated: document
                  .querySelector(".schedule-card")
                  .getBoundingClientRect()
                  .toJSON(),
              };
            });
            const commonWidth = widths.rows[0].width;
            const expected = Math.min(
              widths.available,
              Math.max(
                viewport.width >= 768
                  ? (widths.available - widths.sourceGap) / 2
                  : widths.available,
                ...widths.rows.map((row) => row.intrinsic + row.inset),
              ),
            );
            for (const row of widths.rows) {
              assert.ok(Math.abs(row.width - commonWidth) < 1, JSON.stringify(widths));
              assert.ok(row.height <= row.lineHeight + 1, JSON.stringify(widths));
            }
            assert.ok(Math.abs(commonWidth - expected) <= 2, JSON.stringify(widths));
            if (Math.abs(widths.manual.top - widths.automated.top) < 1)
              assert.ok(Math.abs(widths.automated.width - 496) < 1, JSON.stringify(widths));
            if (widths.squeezed) {
              assert.ok(
                Math.abs(
                  widths.scopeAvailable -
                    Math.min(
                      widths.available,
                      Math.max(
                        (widths.available - 20) / 2,
                        ...widths.scopeText.map((text) => text.intrinsic + text.inset),
                      ),
                    ),
                ) < 2,
                JSON.stringify(widths),
              );
              for (const text of widths.scopeText)
                assert.ok(text.height <= text.lineHeight + 1, JSON.stringify(widths));
              for (const width of widths.scopeWidths)
                assert.ok(Math.abs(width - widths.scopeAvailable) < 1, JSON.stringify(widths));
              assert.ok(
                Math.abs(
                  widths.scopeRows[1].top -
                    widths.scopeRows[0].bottom -
                    (widths.scopeRows[0].top - widths.legendBottom),
                ) < 1,
                JSON.stringify(widths),
              );
              assert.ok(
                Math.abs(widths.automated.width - 496) < 1 &&
                  Math.abs(widths.manual.right + 16 - widths.automated.left) < 1,
                JSON.stringify(widths),
              );
            } else if (viewport.width >= 768)
              for (const width of widths.scopeWidths)
                assert.ok(
                  Math.abs(width - (widths.scopeAvailable - widths.scopeGap) / 2) <= 1,
                  JSON.stringify(widths),
                );
            await activate(page.getByRole("radio", { name: /Specific date range/ }));
            const pairedDates = await page
              .locator(".manual-card .date-input-control")
              .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()));
            if (viewport.width >= 768) {
              assert.equal(pairedDates.length, 2);
              assert.ok(
                Math.abs(pairedDates[0].top - pairedDates[1].top) < 1,
                JSON.stringify(pairedDates),
              );
              if (widths.squeezed)
                assert.ok(
                  Math.abs(pairedDates[0].width - (widths.available - 20) / 2) < 1 &&
                    pairedDates[0].width <= widths.scopeWidths[0] + 1,
                  JSON.stringify({ pairedDates, widths }),
                );
            }
            result.manualSizing = { widths, pairedDates };
            await activate(page.getByRole("radio", { name: /New data only/ }));
            if (profile.name !== "desktop") {
              const readSync = () =>
                page.evaluate(() => {
                  const manual = document.querySelector(".manual-card"),
                    automated = document.querySelector(".schedule-card");
                  return {
                    manual: manual.getBoundingClientRect().height,
                    automated: automated.getBoundingClientRect().height,
                    source: [...manual.querySelectorAll(".sync-source-option")].map(
                      (node) => node.getBoundingClientRect().height,
                    ),
                    scope: [...manual.querySelectorAll(".sync-radio-options label")].map(
                      (node) => node.getBoundingClientRect().height,
                    ),
                    checked: [...manual.querySelectorAll("input")].map((node) => node.checked),
                  };
                });
              const sizes = [
                { width: profile.width, height: profile.height - browserChromeHeight },
                { width: profile.height, height: profile.width - browserChromeHeight },
              ];
              result.syncRotation = [];
              for (const size of sizes) {
                await page.setViewportSize(size);
                await page.evaluate(
                  () =>
                    new Promise((resolve) =>
                      requestAnimationFrame(() => requestAnimationFrame(resolve)),
                    ),
                );
                const rotated = await readSync();
                await activate(page.getByRole("link", { name: "Stats", exact: true }));
                await activate(page.getByRole("link", { name: "Data Sync", exact: true }));
                const fresh = await readSync();
                assert.ok(
                  Math.abs(rotated.manual - fresh.manual) < 1 &&
                    Math.abs(rotated.automated - fresh.automated) < 1,
                  JSON.stringify({ size, rotated, fresh }),
                );
                assert.deepEqual(rotated.source, fresh.source);
                assert.deepEqual(rotated.scope, fresh.scope);
                assert.deepEqual(rotated.checked, fresh.checked);
                result.syncRotation.push({ size, rotated, fresh });
              }
              await page.setViewportSize(viewport);
            }
            await page.screenshot({ path: path.join(output, `${name}-sync-sources.png`) });
            await page.emulateMedia({ reducedMotion: "no-preference" });
            await page.evaluate(() => {
              const grid = document.querySelector(".aggregate-grid");
              const state = { done: false, held: [], levels: [], elapsed: 0 };
              window.__summaryRevealCheck = state;
              let armed = false,
                frame = 0;
              const block = (milliseconds) => {
                state.held.push(grid.classList.contains("is-reveal-pending"));
                const end = performance.now() + milliseconds;
                while (performance.now() < end) {}
              };
              const observer = new MutationObserver(() => {
                if (armed || !grid.classList.contains("is-reveal-pending")) return;
                armed = true;
                requestAnimationFrame(() => {
                  block(90);
                  requestAnimationFrame(() => block(70));
                });
              });
              observer.observe(grid, { attributes: true, attributeFilter: ["class"] });
              const sample = () => {
                state.levels.push(Number(getComputedStyle(grid).opacity));
                frame = requestAnimationFrame(sample);
              };
              const start = (event) => {
                if (event.animationName === "aggregate-reveal") sample();
              };
              const end = (event) => {
                if (event.animationName !== "aggregate-reveal") return;
                state.levels.push(Number(getComputedStyle(grid).opacity));
                state.elapsed = event.elapsedTime;
                cancelAnimationFrame(frame);
                observer.disconnect();
                grid.removeEventListener("animationstart", start);
                grid.removeEventListener("animationend", end);
                state.done = true;
              };
              grid.addEventListener("animationstart", start);
              grid.addEventListener("animationend", end);
            });
            await activate(page.getByRole("link", { name: "Summary", exact: true }));
            await expect
              .poll(() => page.evaluate(() => window.__summaryRevealCheck.done))
              .toBe(true)
              .catch(async (error) => {
                const detail = await page.evaluate(() => {
                  const grid = document.querySelector(".aggregate-grid");
                  return {
                    state: window.__summaryRevealCheck,
                    class: grid.className,
                    busy: grid.getAttribute("aria-busy"),
                    animation: getComputedStyle(grid).animation,
                    opacity: getComputedStyle(grid).opacity,
                    visibility: document.visibilityState,
                    animations: grid
                      .getAnimations()
                      .map((a) => ({ time: a.currentTime, state: a.playState })),
                  };
                });
                throw new Error(JSON.stringify(detail) + " " + String(error));
              });
            result.summaryReveal = await page.evaluate(() => {
              const result = window.__summaryRevealCheck;
              delete window.__summaryRevealCheck;
              return result;
            });
            assert.deepEqual(result.summaryReveal.held, [true, true]);
            assert.equal(result.summaryReveal.elapsed, 0.5);
            assert.ok(result.summaryReveal.levels[0] <= 0.37);
            assert.equal(result.summaryReveal.levels.at(-1), 1);
            await page.emulateMedia({ reducedMotion: "reduce" });
            assert.equal(
              await summary.evaluate((node) => node === document.querySelector(".summary-page")),
              true,
            );
            await activate(page.getByRole("link", { name: "Stats", exact: true }));
            await expect(month).toHaveAttribute("aria-pressed", "true");
            contained(await geometry(page));
          });
          await check("isolated requests and runtime errors", async () => {
            assert.deepEqual(result.errors, []);
            assert.deepEqual(result.mutations, []);
            assert.deepEqual(result.unexpected, []);
          });
        } catch (error) {
          result.checks.push({ label: "journey setup", passed: false, error: String(error) });
        } finally {
          results.push(result);
          console.log(
            JSON.stringify({
              name,
              failed: result.checks.filter((check) => !check.passed),
              scrollPerformance: result.scrollPerformance,
              scrollPerformanceDuringDrag: result.scrollPerformanceDuringDrag,
            }),
          );
          await context.close();
          await writeFile(
            path.join(output, "browser.json"),
            JSON.stringify({ base, localAssets, ignoreHTTPSErrors, results }, null, 2),
          );
        }
      }
    }
  }
} finally {
  await writeFile(
    path.join(output, "browser.json"),
    JSON.stringify({ base, localAssets, ignoreHTTPSErrors, results }, null, 2),
  );
  await browser.close();
}
assert.ok(
  results.every((result) => result.checks.every((check) => check.passed)),
  "Tablet acceptance failed; inspect browser.json",
);
