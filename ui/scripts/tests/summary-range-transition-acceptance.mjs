import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { chromium, expect } from "@playwright/test";
import { build } from "./browser-fixture.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url)),
  output =
    process.env.UI_ACCEPTANCE_OUTPUT ?? path.join(root, "test-results/summary-range-transition"),
  base = "https://summary-range-fixture.example.test";
await mkdir(output, { recursive: true });
const source = await readFile(path.join(root, "src/user/summary/Summary.test.tsx"), "utf8");
const fixture = new Function(
  ts.transpileModule(
    source.slice(source.indexOf("const preferences:"), source.indexOf("function json(")) +
      ";return {preferences,summary,workout};",
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } },
  ).outputText,
)();
const bundle = await build({
  stdin: {
    resolveDir: root,
    loader: "tsx",
    contents: `
import React,{useState}from'react';import{createRoot}from'react-dom/client';import{QueryClient,QueryClientProvider}from'@tanstack/react-query';import{Summary}from'./src/user/summary/Summary';import{RetainedTab}from'./src/common/components/RetainedTab';
const client=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});
function Fixture(){const[tab,setTab]=useState('summary'),[range,setRange]=useState('all-time'),[prefs,setPrefs]=useState({...${JSON.stringify(fixture.preferences)},dateRange:'all-time'});return <QueryClientProvider client={client}><div style={{height:'100dvh',display:'flex',flexDirection:'column'}}><nav aria-label="Fixture navigation" style={{display:'flex',gap:16,padding:16}}><button onClick={()=>setTab('summary')}>Summary tab</button><button onClick={()=>setTab('sync')}>Data Sync tab</button><button onClick={()=>setRange('2023-08-01/2023-11-01')}>Select deletion range</button></nav><RetainedTab id="summary" active={tab==='summary'}><Summary preferences={prefs as any} csrfToken="fixture" selectedDateRange={range as any} onDateRangeSelected={setRange as any} onDateRangeSaved={dateRange=>setPrefs(current=>({...current,dateRange}))}/></RetainedTab><RetainedTab id="sync" active={tab==='sync'}><section>Deletion job completed successfully.</section></RetainedTab></div></QueryClientProvider>};createRoot(document.getElementById('root')).render(<Fixture/>);`,
  },
  bundle: true,
  write: false,
  format: "iife",
  platform: "browser",
  jsx: "automatic",
  loader: { ".css": "empty" },
  define: {
    "process.env.NODE_ENV": '"production"',
    __APP_BUILD_INFO__: JSON.stringify({ version: "fixture", builtAt: "2026-12-24T00:00:00Z" }),
  },
});
const assets = await readdir(path.join(root, "dist/assets")),
  styles = ["index", "UserApp"].map((prefix) =>
    assets.find((name) => new RegExp("^" + prefix + "-.*\\.css$").test(name)),
  );
assert.ok(styles.every(Boolean));
const profiles = [
  { width: 390, height: 844 },
  { width: 834, height: 1124 },
  { width: 1124, height: 834 },
  { width: 1440, height: 1000 },
].filter(
  (view) =>
    !process.env.UI_RANGE_VIEWPORT ||
    process.env.UI_RANGE_VIEWPORT.split(",").includes(`${view.width}x${view.height}`),
);
const browser = process.env.PLAYWRIGHT_WS
  ? await chromium.connect(process.env.PLAYWRIGHT_WS)
  : await chromium.launch();
const results = [];
try {
  for (const viewport of profiles)
    for (const theme of ["light", "dark"])
      for (const outcome of ["empty", "populated", "error"]) {
        const context = await browser.newContext({
            viewport,
            colorScheme: theme,
            reducedMotion: "reduce",
          }),
          page = await context.newPage();
        let deleted = false,
          hold = false,
          release;
        const failures = [];
        page.on("pageerror", (error) => {
          failures.push(String(error));
          console.error(String(error));
        });
        const removed = Array.from({ length: 25 }, (_, index) => ({
          ...fixture.workout,
          id: index.toString(16).padStart(32, "0"),
          localStartDate: "2023-09-01",
          startedAt: "2023-09-01T13:30:00Z",
          endedAt: "2023-09-01T14:35:00Z",
          type: { ...fixture.workout.type, displayName: "Deleted run" },
        }));
        const remaining = {
          ...fixture.workout,
          id: "E".repeat(32),
          localStartDate: "2024-01-01",
          type: {
            ...fixture.workout.type,
            id: "F".repeat(32),
            key: "walking",
            displayName: "Remaining walk",
          },
        };
        await context.route("**/*", async (route) => {
          const request = route.request(),
            url = new URL(request.url());
          assert.equal(url.origin, base);
          const allTime = url.searchParams.get("dateRangeEnum") === "all-time";
          const range = {
            startDate: allTime ? "2023-01-01" : "2023-08-01",
            endDate: allTime ? "2024-12-31" : "2023-11-01",
            timezone: fixture.preferences.timezone,
          };
          if (url.pathname === "/api/me/preferences")
            return route.fulfill({
              json: { ...fixture.preferences, dateRange: request.postDataJSON().dateRange },
            });
          if (url.pathname === "/api/workouts" && request.method() === "DELETE") {
            deleted = true;
            return route.fulfill({
              status: 202,
              json: { jobId: "D".repeat(32), status: "queued", targetCount: 96, reused: false },
            });
          }
          if (url.pathname === "/api/summary") {
            const count = deleted ? (allTime && outcome === "populated" ? 1 : 0) : 96;
            return route.fulfill({
              json: {
                ...fixture.summary,
                range,
                totals: { ...fixture.summary.totals, count, routeCount: count },
                byType: [],
              },
            });
          }
          if (url.pathname === "/api/workouts") {
            if (allTime && deleted && hold) {
              await new Promise((resolve) => {
                release = resolve;
              });
              if (outcome === "error")
                return route.fulfill({ status: 503, json: { title: "Unavailable" } });
            }
            const items = deleted
                ? allTime && outcome === "populated"
                  ? [remaining]
                  : []
                : removed,
              totalItems = deleted ? items.length : 96;
            return route.fulfill({
              json: {
                range,
                items,
                pagination: {
                  page: 1,
                  pageSize: 25,
                  totalItems,
                  totalPages: Math.ceil(totalItems / 25),
                },
              },
            });
          }
          if (url.pathname === "/fixture.js")
            return route.fulfill({
              contentType: "application/javascript",
              body: Buffer.from(bundle.outputFiles[0].contents),
            });
          if (url.pathname.startsWith("/assets/"))
            return route.fulfill({ path: path.join(root, "dist", url.pathname.slice(1)) });
          if (url.pathname === "/")
            return route.fulfill({
              contentType: "text/html",
              body: `<!doctype html><html data-theme="${theme}"><head>${styles.map((name) => `<link rel="stylesheet" href="/assets/${name}">`).join("")}</head><body><div id="root"></div><script src="/fixture.js"></script></body></html>`,
            });
          return route.fulfill({ status: 404, body: "Missing fixture" });
        });
        await page.goto(base, { waitUntil: "domcontentloaded" });
        await expect(page.locator(".workout-cell--type").first()).toHaveText("Deleted run");
        await page.getByRole("button", { name: "Select deletion range", exact: true }).click();
        await expect(
          page.getByRole("button", { name: "Delete workouts in this range", exact: true }),
        ).toBeVisible();
        await page
          .getByRole("button", { name: "Delete workouts in this range", exact: true })
          .click();
        const dialog = page.getByRole("dialog");
        await dialog.getByRole("textbox").fill("DELETE");
        await dialog.getByRole("button", { name: "Yes", exact: true }).click();
        await expect(
          page.getByText("No workouts in this date range.", { exact: true }),
        ).toBeVisible();
        await expect(page.locator(".workout-results")).toHaveAttribute("aria-busy", "false");
        await page.getByRole("button", { name: "Data Sync tab", exact: true }).click();
        await page.getByRole("button", { name: "Summary tab", exact: true }).click();
        await expect(
          page.getByText("No workouts in this date range.", { exact: true }),
        ).toBeVisible();
        hold = true;
        await page.evaluate(() => {
          const samples = [];
          function sample() {
            const viewport = document.querySelector(".workout-results"),
              empty = [
                ...document.querySelectorAll(".table-message,.table-state-message,[role='status']"),
              ].some(
                (node) =>
                  node.textContent === "No workouts in this date range." &&
                  node.getClientRects().length > 0,
              );
            samples.push({
              cells: document.querySelectorAll(".workout-cell").length,
              empty,
              text: viewport?.textContent ?? "",
            });
          }
          const observer = new MutationObserver(sample);
          observer.observe(document.querySelector(".workouts-section"), {
            subtree: true,
            childList: true,
            attributes: true,
            characterData: true,
          });
          sample();
          window.__rangeTransitionSamples = samples;
          window.__stopRangeTransitionObserver = () => observer.disconnect();
        });
        await page.getByRole("button", { name: "Select date range", exact: true }).click();
        await page.getByRole("menuitem", { name: "All time", exact: true }).click();
        await expect.poll(() => typeof release).toBe("function");
        await page.waitForTimeout(1250);
        await expect(
          page.getByText("No workouts in this date range.", { exact: true }),
        ).toBeVisible();
        assert.equal(await page.locator(".workout-cell").count(), 0);
        const pending = await page.evaluate(() => window.__rangeTransitionSamples);
        assert.ok(
          pending.every(
            (sample) =>
              sample.cells === 0 && sample.empty && !sample.text.includes("Loading workouts..."),
          ),
          JSON.stringify({ viewport, theme, outcome, pending }),
        );
        const name = `${viewport.width}x${viewport.height}-${theme}-${outcome}`;
        await page.screenshot({ path: path.join(output, name + "-pending.png") });
        release();
        if (outcome === "populated") {
          await expect(page.locator(".workout-cell--type").first()).toHaveText("Remaining walk");
          await expect(
            page.getByText("No workouts in this date range.", { exact: true }),
          ).toHaveCount(0);
        } else if (outcome === "error") {
          await expect(page.getByText("Workouts are unavailable.", { exact: true })).toBeVisible();
          await expect(
            page.getByText("No workouts in this date range.", { exact: true }),
          ).toBeVisible();
        } else await expect(page.locator(".workout-results")).toHaveAttribute("aria-busy", "false");
        await expect(page.getByText("Deleted run", { exact: true })).toHaveCount(0);
        const samples = await page.evaluate(() => {
          window.__stopRangeTransitionObserver();
          return window.__rangeTransitionSamples;
        });
        assert.ok(
          samples.every((sample) => sample.empty || sample.cells > 0),
          "Workout surface disappeared during range replacement",
        );
        assert.equal(failures.length, 0, failures.join("\n"));
        await page.screenshot({ path: path.join(output, name + "-ready.png") });
        results.push({
          viewport,
          theme,
          outcome,
          pendingSamples: pending.length,
          totalSamples: samples.length,
          staleRowsRevealed: false,
        });
        console.log(name + " passed");
        await context.close();
      }
} finally {
  await browser.close();
}
await writeFile(path.join(output, "results.json"), JSON.stringify(results, null, 2));
