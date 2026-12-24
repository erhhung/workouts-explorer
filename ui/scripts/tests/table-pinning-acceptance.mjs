import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "./browser-fixture.mjs";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url)),
  output = process.env.UI_ACCEPTANCE_OUTPUT ?? path.join(root, "test-results/table-pinning");
await mkdir(output, { recursive: true });
const fixtureSource = await readFile(
  path.join(root, "scripts/tests/main-table-acceptance.mjs"),
  "utf8",
);
const data = new Function(
  fixtureSource.slice(
    fixtureSource.indexOf("const range ="),
    fixtureSource.indexOf("const profiles ="),
  ) + ";return {range,type,workout,regions,totals};",
)();
const assets = await readdir(path.join(root, "dist/assets")),
  styles = ["index", "UserApp", "AdminApp"].map((prefix) =>
    assets.find((name) => new RegExp("^" + prefix + "-.*\\.css$").test(name)),
  );
const bundle = await build({
  stdin: {
    resolveDir: root,
    loader: "tsx",
    contents: `
import React,{useState}from'react';import{createRoot}from'react-dom/client';import{QueryClient,QueryClientProvider}from'@tanstack/react-query';
import{Summary}from'./src/user/summary/Summary';import{AdminUsers}from'./src/admin/accounts/AdminUsers';import{AdminOSMRegions}from'./src/admin/osm/AdminOSMRegions';import{AdminAnnouncements}from'./src/admin/announcements/AdminAnnouncements';import{AdminPreferencesProvider}from'./src/admin/AdminPreferences';import{NavigationPane}from'./src/common/components/NavigationPane';import{RoadCoverageDialog}from'./src/user/map/MapPage';
const noop=()=>{},session={id:'fixture',csrfToken:'fixture'},baseMaps={families:[],fallbackFamilyId:'streets',workoutTypeMappings:[]},client=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity}}});
function Fixture(){const[tab,setTab]=useState('Workouts');const prefs={theme:'dark',units:'metric',timezone:'UTC',dateFormat:'mm/dd/yyyy',clockFormat:'24h',firstWeekday:'monday',pageSize:25,recentCustomDateRanges:[],customDateRangeLimit:3,initialized:true,coverageDiagnosticsEnabled:false,dateRange:'last-30-days',workoutColumns:['date','type','duration','distance','pace','calories','activeCalories','heart-rate','elevation-gain']};return <QueryClientProvider client={client}><AdminPreferencesProvider value={prefs as any}><div style={{height:'100dvh',display:'flex',flexDirection:'column'}}><header style={{height:76,flexShrink:0,display:'flex',gap:16}}>{['Workouts','Users','Regions','Announcements','Road coverage'].map(name=><button key={name} onClick={()=>setTab(name)}>{name}</button>)}</header><div className="tab-workspace" style={{flex:'1 1 0',minHeight:0}}>{tab==='Workouts'?<Summary preferences={prefs as any} csrfToken="fixture" onDateRangeSaved={noop}/>:tab==='Road coverage'?<RoadCoverageDialog open pageSize={25} selection={{id:'A'.repeat(32),range:{startDate:'2026-01-01',endDate:'2026-12-31'},dataGeneration:17,coverageDisplayPolicy:'fixture',coverageDisplayRevision:1} as any} onOpenChange={noop} onReturnFocus={noop} onSelectionUnavailable={noop} onShowEntity={noop} onShowWorkout={noop}/>:<main className="stats-page admin-page"><NavigationPane title={tab}><button>{tab}</button></NavigationPane><section className="stats-report-viewport"><section className="stats-report admin-content">{tab==='Users'?<AdminUsers session={session as any} polling={60} headingId="users-heading"/>:tab==='Regions'?<AdminOSMRegions session={session as any} polling={60} baseMaps={baseMaps as any} headingId="regions-heading"/>:<AdminAnnouncements session={session as any} polling={60} headingId="announcements-heading"/>}</section></section></main>}</div></div></AdminPreferencesProvider></QueryClientProvider>};createRoot(document.getElementById('root')).render(<Fixture/>);`,
  },
  bundle: true,
  write: false,
  format: "iife",
  platform: "browser",
  jsx: "automatic",
  loader: { ".css": "empty" },
  define: {
    "process.env.NODE_ENV": '"production"',
    __APP_BUILD_INFO__: JSON.stringify({ version: "fixture", builtAt: "2026-12-10T00:00:00Z" }),
  },
  plugins: [
    {
      name: "fixtures",
      setup(plugin) {
        plugin.onLoad({ filter: /\/MapPage\.tsx$/ }, async ({ path: source }) => ({
          contents: (await readFile(source, "utf8")) + "\nexport {RoadCoverageDialog};",
          loader: "tsx",
          resolveDir: path.dirname(source),
        }));
        plugin.onResolve({ filter: /^virtual:osm-rebuild-contract$/ }, () => ({
          path: "contract",
          namespace: "fixture-contract",
        }));
        plugin.onLoad({ filter: /.*/, namespace: "fixture-contract" }, async () => ({
          contents: await readFile(path.join(root, "../docs/osm-resumable-rebuild.md"), "utf8"),
          loader: "text",
        }));
      },
    },
  ],
});
const browser = await chromium.launch(),
  results = [];
try {
  for (const theme of ["light", "dark"])
    for (const viewport of [
      { width: 834, height: 1124 },
      { width: 1210, height: 748 },
      { width: 1032, height: 1290 },
      { width: 1376, height: 946 },
      { width: 820, height: 1180 },
      { width: 1920, height: 1080 },
    ]) {
      const context = await browser.newContext({
          viewport,
          hasTouch: viewport.width < 1440,
          deviceScaleFactor: viewport.width < 1440 ? 2 : 1,
          reducedMotion: "reduce",
        }),
        page = await context.newPage(),
        errors = [];
      page.on("pageerror", (error) => {
        errors.push(String(error));
        console.error(String(error));
      });
      await context.route("**/*", async (route) => {
        const request = route.request(),
          url = new URL(request.url());
        assert.equal(url.origin, "https://pinned-tables.example.test");
        assert.equal(request.method(), "GET");
        const pagination = { page: 1, pageSize: 25, totalItems: 25, totalPages: 1 };
        if (url.pathname === "/api/summary")
          return route.fulfill({
            json: {
              range: data.range,
              totals: data.totals,
              byType: [{ type: data.type, totals: data.totals }],
            },
          });
        if (url.pathname === "/api/workouts")
          return route.fulfill({
            json: {
              range: data.range,
              pagination,
              items: Array.from({ length: 25 }, (_, i) => data.workout(i)),
            },
          });
        if (url.pathname === "/api/admin/directory")
          return route.fulfill({
            json: {
              pagination,
              items: Array.from({ length: 8 }, (_, i) => ({
                id: String(i).repeat(32),
                kind: "user",
                accountId: "A".repeat(32),
                username: "trailrunner" + i,
                fullName: "Example Person " + i,
                email: "example-person-" + i + "@example.test",
                registeredAt: "2026-12-09T12:00:00Z",
                state: "active",
                activeSessionExpiresAt: null,
              })),
            },
          });
        if (url.pathname === "/api/admin/osm/regions")
          return route.fulfill({
            json: {
              providers: [],
              regions: data.regions,
              updatesEnabled: false,
              refreshEnabled: false,
              refresh: null,
            },
          });
        if (url.pathname === "/api/admin/announcements")
          return route.fulfill({
            json: {
              pagination,
              items: [
                {
                  id: "B".repeat(32),
                  revision: 1,
                  delivery: "banner",
                  audience: "all",
                  audienceIds: [],
                  audienceUsernames: [],
                  importance: "informational",
                  frequency: "every-signin",
                  expiresAt: "2027-01-01T12:00:00Z",
                  subject: "Synthetic notice",
                  message: "Synthetic message",
                  status: "posted",
                  createdAt: "2026-12-09T12:00:00Z",
                  storedAt: "2026-12-09T12:00:00Z",
                },
              ],
            },
          });
        if (url.pathname.includes("/coverage/paths"))
          return route.fulfill({
            json: {
              pagination,
              items: Array.from({ length: 25 }, (_, i) => ({
                entityId: (i + 1).toString(16).padStart(32, "0"),
                entityKind: "path",
                name: "Synthetic road with a descriptive name " + i,
                localityName: "Synthetic city",
                regionId: "fixture:region",
                regionName: "Synthetic region",
                broadClass: "road",
                rangeWorkoutCount: i + 1,
                allTimeWorkoutCount: i + 2,
                rangeFirstDate: "2026-01-01",
                rangeLatestDate: "2026-12-01",
                allTimeFirstDate: "2025-01-01",
                allTimeLatestDate: "2026-12-01",
                rangeFirstWorkoutId: "B".repeat(32),
                rangeLatestWorkoutId: "C".repeat(32),
                allTimeFirstWorkoutId: "D".repeat(32),
                allTimeLatestWorkoutId: "E".repeat(32),
              })),
            },
          });
        if (url.pathname === "/fixture.js")
          return route.fulfill({
            contentType: "application/javascript",
            body: Buffer.from(bundle.outputFiles[0].contents),
          });
        if (url.pathname.startsWith("/assets/"))
          return route.fulfill({
            contentType: url.pathname.endsWith(".css") ? "text/css" : "font/woff2",
            body: await readFile(path.join(root, "dist", url.pathname)),
          });
        if (url.pathname === "/")
          return route.fulfill({
            contentType: "text/html",
            body: `<!doctype html><html data-theme="${theme}"><head><meta name="viewport" content="width=device-width,initial-scale=1">${styles.map((name) => `<link rel="stylesheet" href="/assets/${name}">`).join("")}</head><body><div id="root"></div><script src="/fixture.js"></script></body></html>`,
          });
        throw new Error(`Unexpected fixture request ${url.pathname}`);
      });
      await page.goto("https://pinned-tables.example.test/");
      await page.evaluate(() => document.fonts.ready);
      for (const [name, selector, left, right] of [
        ["Workouts", ".workout-log-viewport table:not(.table-viewport-measure)", [0, 1], [8]],
        ["Users", ".admin-users", [0], [4, 5]],
        ["Regions", ".osm-regions-table", [0], [7, 8]],
        ["Announcements", ".announcements-table", [0], [5, 6]],
        ["Road coverage", ".road-coverage-table", [0, 1, 2], []],
      ]) {
        await page.getByRole("button", { name, exact: true }).click();
        const table = page.locator(selector);
        await expect(table.locator("tbody tr:not([hidden])").first()).toBeVisible();
        await expect(table.locator('thead [data-table-pin="left"]')).toHaveCount(left.length);
        await table.evaluate(async (element) => {
          await document.fonts.ready;
          let previous = "",
            stable = 0;
          for (let frame = 0; frame < 60 && stable < 3; frame++) {
            await new Promise(requestAnimationFrame);
            const signature = JSON.stringify(
              [...element.tHead.rows[0].cells].map((cell) => cell.getBoundingClientRect().width),
            );
            stable = signature === previous ? stable + 1 : 0;
            previous = signature;
          }
          if (stable < 3) throw new Error("Table column measurements did not settle");
        });
        const inspect = () =>
          table.evaluate((element) => {
            const scroll = element.closest(".data-table-scroll"),
              r = scroll.getBoundingClientRect();
            const headers = [...element.tHead.rows[0].cells].map((cell, index) => {
              const label = cell.querySelector(".column-label"),
                arrow = cell.querySelector(".sort-indicator"),
                range = document.createRange();
              if (label) range.selectNodeContents(label);
              return {
                index,
                label: label?.textContent,
                width: cell.getBoundingClientRect().width,
                text: label ? range.getBoundingClientRect().width : 0,
                labelWidth: label?.clientWidth,
                arrowFits:
                  !arrow ||
                  arrow.getBoundingClientRect().right <=
                    cell.getBoundingClientRect().right -
                      parseFloat(getComputedStyle(cell.querySelector("button")).paddingRight) +
                      1,
                arrow: arrow && {
                  tag: arrow.tagName,
                  hidden: arrow.getAttribute("aria-hidden"),
                  icons: [...arrow.querySelectorAll("svg")].map((icon) => ({
                    hidden: icon.getAttribute("aria-hidden"),
                    focusable: icon.getAttribute("focusable"),
                    color: getComputedStyle(icon).fill,
                  })),
                  direction: arrow.dataset.direction,
                  sort: cell.getAttribute("aria-sort"),
                  width: arrow.getBoundingClientRect().width,
                  fontSize: parseFloat(getComputedStyle(arrow).fontSize),
                  headerColor: getComputedStyle(cell).color,
                  center: (() => {
                    const r = arrow.getBoundingClientRect();
                    return r.top + r.height / 2;
                  })(),
                  paths: [...arrow.querySelectorAll("path")].map((path) => {
                    const r = path.getBoundingClientRect();
                    return { center: r.top + r.height / 2, width: r.width, height: r.height };
                  }),
                },
                shadow: getComputedStyle(cell).boxShadow,
                pin: cell.dataset.tablePin,
                left: cell.getBoundingClientRect().left,
                right: cell.getBoundingClientRect().right,
              };
            });
            const body = [...element.tBodies[0].rows[0].cells].map((cell) => ({
              left: cell.getBoundingClientRect().left,
              width: cell.getBoundingClientRect().width,
              clipped: [
                ...cell.querySelectorAll(".table-cell-value,.local-date-time,.workout-cell"),
              ].some((node) => node.scrollWidth > node.clientWidth + 1),
            }));
            return {
              headers,
              body,
              scroll: {
                left: r.left,
                right: r.left + scroll.clientWidth,
                width: scroll.clientWidth,
                scrollLeft: scroll.scrollLeft,
                max: scroll.scrollWidth - scroll.clientWidth,
              },
              tableWidth: element.getBoundingClientRect().width,
              frameWidth: element.closest(".data-table-section")?.getBoundingClientRect().width,
              documentWidth: document.documentElement.scrollWidth,
              viewport: innerWidth,
            };
          });
        const before = await inspect();
        if (name === "Road coverage") {
          const column = table.locator("thead th").nth(1);
          if (viewport.height > viewport.width && viewport.width < 1440) {
            const insets = await table.evaluate((table) => {
              const scroll = table.closest(".data-table-scroll"),
                label = table.tHead.rows[0].cells[0].querySelector(".column-label"),
                field = table.closest('[role="dialog"]').querySelector(".search-field"),
                svg = field.querySelector("svg"),
                s = svg.getBoundingClientRect(),
                box = svg.getBBox(),
                stroke = parseFloat(getComputedStyle(svg).strokeWidth);
              const range = document.createRange();
              range.selectNodeContents(label);
              return {
                header: range.getBoundingClientRect().left - scroll.getBoundingClientRect().left,
                search:
                  s.left -
                  field.getBoundingClientRect().left +
                  ((box.x - stroke / 2) * s.width) / svg.viewBox.baseVal.width,
              };
            });
            assert.ok(Math.abs(insets.header - insets.search) < 0.1, JSON.stringify(insets));
            const countArrow = table.locator("thead th").first().locator("button");
            await countArrow.evaluate((node) => {
              node.style.paddingInline = "8px";
              dispatchEvent(new Event("resize"));
            });
            await expect
              .poll(async () =>
                Math.abs(
                  (await inspect()).headers[0].width - (before.headers[0].width - 4.287109375),
                ),
              )
              .toBeLessThan(1);
            await countArrow.evaluate((node) => {
              node.style.removeProperty("padding-inline");
              dispatchEvent(new Event("resize"));
            });
            await expect
              .poll(async () =>
                Math.abs((await inspect()).headers[0].width - before.headers[0].width),
              )
              .toBeLessThan(1);
            await column.evaluate((node) => {
              node.style.setProperty("--table-column-extra-width", "0px");
              dispatchEvent(new Event("resize"));
            });
            await expect
              .poll(async () =>
                Math.abs((await inspect()).headers[1].width - (before.headers[1].width - 36)),
              )
              .toBeLessThan(1);
            await column.evaluate((node) => {
              node.style.removeProperty("--table-column-extra-width");
              dispatchEvent(new Event("resize"));
            });
            await expect
              .poll(async () =>
                Math.abs((await inspect()).headers[1].width - before.headers[1].width),
              )
              .toBeLessThan(1);
          } else
            assert.equal(
              await column.evaluate((node) =>
                getComputedStyle(node).getPropertyValue("--table-column-extra-width"),
              ),
              "",
            );
        }
        assert.deepEqual(
          before.headers.filter((h) => h.pin === "left").map((h) => h.index),
          left,
          name,
        );
        assert.deepEqual(
          before.headers.filter((h) => h.pin === "right").map((h) => h.index),
          right,
          name,
        );
        for (const header of before.headers)
          if (header.label) {
            assert.ok(header.labelWidth + 1 >= header.text, JSON.stringify({ name, header }));
            assert.ok(header.arrowFits, JSON.stringify({ name, header }));
            if (header.arrow) {
              const arrow = header.arrow;
              assert.equal(arrow.tag, "SPAN");
              assert.equal(arrow.hidden, "true");
              for (const icon of arrow.icons) {
                assert.equal(icon.hidden, "true");
                assert.equal(icon.focusable, "false");
                assert.equal(icon.color, arrow.headerColor);
              }
              assert.equal(
                arrow.direction,
                { ascending: "asc", descending: "desc", none: "none" }[arrow.sort],
              );
              assert.equal(arrow.paths.length, arrow.direction === "none" ? 2 : 1);
              assert.ok(Math.abs(arrow.width - 2.5 * arrow.fontSize) < 0.1);
              for (const path of arrow.paths) {
                assert.ok(Math.abs(path.center - arrow.center) < 0.1, JSON.stringify(arrow));
                assert.ok(Math.abs(path.height - 0.75 * arrow.fontSize) < 0.1);
                assert.ok(Math.abs(path.width - (15 / 16) * arrow.fontSize) < 0.1);
              }
            }
            if (header.pin) assert.equal(header.shadow, "none");
          }
        if (name === "Regions") {
          const basis = 1280 - (before.frameWidth - before.scroll.width),
            unit = (basis * 0.94) / 107,
            wide = before.frameWidth >= 1391.5;
          const expected = wide ? 26.6 * unit + 0.1 * (basis - 95 * unit - 52) : 208;
          assert.ok(Math.abs(before.headers[0].width - expected) < 1, JSON.stringify(before));
          if (wide) {
            const status =
              basis + 112 - expected - ((14 + 14 + 14.4 + 11 + 15) * unit - 16 + 144 + 52);
            assert.ok(Math.abs(before.headers[7].width - status) < 1, JSON.stringify(before));
          }
        }
        if (name === "Workouts") {
          const spacing = await page
            .locator(".summary-page")
            .evaluate((node) => getComputedStyle(node).paddingInlineStart);
          assert.equal(spacing, "16px");
        }
        for (const fraction of [0.5, 1, 0]) {
          await table.evaluate((element, fraction) => {
            const scroll = element.closest(".data-table-scroll");
            scroll.scrollLeft = (scroll.scrollWidth - scroll.clientWidth) * fraction;
          }, fraction);
          await page.waitForTimeout(35);
          const current = await inspect();
          for (const index of [...left, ...right])
            assert.ok(
              Math.abs(current.headers[index].left - before.headers[index].left) < 1.1,
              JSON.stringify({ name, index, before, current }),
            );
          for (let index = 0; index < current.headers.length; index++)
            assert.ok(
              Math.abs(current.headers[index].left - current.body[index].left) < 1.1,
              JSON.stringify({ name, index, current }),
            );
          if (name === "Users" || name === "Regions" || name === "Workouts")
            for (let index = 0; index < current.body.length; index++) {
              if (name === "Regions" && index === 0) continue;
              assert.equal(
                current.body[index].clipped,
                false,
                JSON.stringify({ name, index, current }),
              );
            }
          assert.ok(current.documentWidth <= current.viewport, JSON.stringify(current));
        }
        if (right.length) {
          const action = table
            .locator("tbody tr:not([hidden])")
            .first()
            .locator("td")
            .last()
            .locator("button")
            .first();
          await action.click();
          await expect(page.getByRole("menu").last()).toBeVisible();
          await page.keyboard.press("Escape");
        }
        await page.screenshot({
          path: path.join(output, `${viewport.width}-${theme}-${name.replaceAll(" ", "-")}.png`),
        });
        results.push({ theme, viewport, name, ...before, passed: true });
      }
      assert.deepEqual(errors, []);
      await context.close();
      console.log(`${viewport.width}x${viewport.height}-${theme}: five tables passed`);
    }
} finally {
  await browser.close();
  await writeFile(path.join(output, "results.json"), JSON.stringify(results, null, 2) + "\n");
}
