import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "./browser-fixture.mjs";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const output = process.env.UI_ACCEPTANCE_OUTPUT ?? path.join(root, "test-results/main-tables");
await mkdir(output, { recursive: true });
const assets = await readdir(path.join(root, "dist/assets"));
const styles = ["index", "UserApp", "AdminApp"].map((prefix) =>
  assets.find((name) => new RegExp("^" + prefix + "-.*\\.css$").test(name)),
);
assert.ok(styles.every(Boolean), "Build the UI first.");
const bundle = await build({
  stdin: {
    resolveDir: root,
    loader: "tsx",
    contents: `
import React,{useState}from'react';import{createRoot}from'react-dom/client';import{QueryClient,QueryClientProvider}from'@tanstack/react-query';
import{Summary}from'./src/user/summary/Summary';import{AdminOSMRegions}from'./src/admin/osm/AdminOSMRegions';import{AdminAnnouncements}from'./src/admin/announcements/AdminAnnouncements';import{AdminPreferencesProvider}from'./src/admin/AdminPreferences';import{RetainedTab}from'./src/common/components/RetainedTab';import{NavigationPane}from'./src/common/components/NavigationPane';
import{StatsPage}from'./src/user/stats/StatsPage';import{DEFAULT_STATS_STATE}from'./src/user/stats/statsState';
import{fitColumnWidths}from'./src/common/tableColumns';window.fixtureColumnFit=fitColumnWidths;
const noop=()=>{},session={id:'fixture',csrfToken:'fixture'},baseMaps={families:[],fallbackFamilyId:'streets',workoutTypeMappings:[]};
function Fixture(){
  const[tab,setTab]=useState('Summary'),[pageSize,setSize]=useState(25),[stats,setStats]=useState({...DEFAULT_STATS_STATE,activeReport:'new-coverage'});
  window.setTablePageSize=size=>{setSize(size);setStats(old=>({...old,newCoverage:{...old.newCoverage,page:1}}))};
  const prefs={theme:'dark',units:'metric',timezone:'UTC',dateFormat:'mm/dd/yyyy',clockFormat:'24h',firstWeekday:'monday',pageSize,customDateRangeLimit:3,recentCustomDateRanges:[],initialized:true,coverageDiagnosticsEnabled:false,dateRange:'last-30-days',workoutColumns:['date','type','distance','duration']};
  return <QueryClientProvider client={client}><AdminPreferencesProvider value={prefs as any}><div style={{height:'100dvh',display:'flex',flexDirection:'column'}}>
    <header data-fixture-tabs style={{height:76,flexShrink:0,display:'flex',gap:16}}>{['Summary','New Coverage','Regions','Announcements'].map(name=><button key={name} onClick={()=>setTab(name)}>{name}</button>)}</header>
    <RetainedTab id="/summary" active={tab==='Summary'}><Summary preferences={prefs as any} csrfToken="fixture" onDateRangeSaved={noop}/></RetainedTab>
    <RetainedTab id="/stats" active={tab==='New Coverage'}><StatsPage accountKey="fixture" preferences={prefs as any} csrfToken="fixture" dateRange="all-time" onDateRangeSelected={noop} onRecentDateRangesSaved={noop} state={stats as any} onStateChange={setStats} pollingIntervalSeconds={60}/></RetainedTab>
    {['Regions','Announcements'].map(name=><RetainedTab key={name} id={'/admin/'+name} active={tab===name}><main className="stats-page admin-page admin-page--table-caption"><NavigationPane title={name==='Regions'?'OSM Maps':'Operations'}><button aria-current="page">{name}</button></NavigationPane><section className="stats-report-viewport"><section className="stats-report admin-content" data-app-content><RetainedTab id={'/admin/'+name+'/table'} active={tab===name}>{name==='Regions'?<AdminOSMRegions session={session as any} baseMaps={baseMaps as any} polling={60} headingId="regions-heading"/>:<AdminAnnouncements session={session as any} polling={60} headingId="announcements-heading"/>}</RetainedTab></section></section></main></RetainedTab>)}
  </div></AdminPreferencesProvider></QueryClientProvider>;
};const client=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity}}});createRoot(document.getElementById('root')!).render(<Fixture/>);`,
  },
  bundle: true,
  write: false,
  format: "iife",
  platform: "browser",
  jsx: "automatic",
  loader: { ".css": "empty" },
  plugins: [
    {
      name: "contract",
      setup(plugin) {
        plugin.onResolve({ filter: /^virtual:osm-rebuild-contract$/ }, () => ({
          path: "contract",
          namespace: "contract",
        }));
        plugin.onLoad({ filter: /.*/, namespace: "contract" }, async () => ({
          contents: await readFile(path.join(root, "../docs/osm-resumable-rebuild.md"), "utf8"),
          loader: "text",
        }));
      },
    },
  ],
  define: {
    "process.env.NODE_ENV": '"production"',
    __APP_BUILD_INFO__: JSON.stringify({ version: "fixture", builtAt: "2026-12-10T00:00:00Z" }),
  },
});
const range = { startDate: "2026-11-11", endDate: "2026-12-10", timezone: "UTC" },
  type = { id: "A".repeat(32), key: "running", displayName: "Running" };
const workout = (index) => ({
  id: (index + 1).toString(16).padStart(32, "0").toUpperCase(),
  sourceId: "C".repeat(32),
  type,
  startedAt: "2026-12-09T12:00:00Z",
  endedAt: "2026-12-09T13:00:00Z",
  localStartDate: "2026-12-09",
  displayTimezone: "UTC",
  originalStartOffsetMinutes: 0,
  originalEndOffsetMinutes: 0,
  timezone: "UTC",
  duration: "3600",
  indoor: false,
  location: "Synthetic location",
  distance: { value: "10", unit: "km" },
  pace: { value: "6", unit: "min/km" },
  calories: { value: "400", unit: "kcal" },
  activeCalories: { value: "350", unit: "kcal" },
  heartRate: null,
  maximumHeartRate: null,
  elevationGain: null,
  minimumElevation: null,
  maximumElevation: null,
  routePointCount: 10,
  routeAvailable: true,
});
const regions = Array.from({ length: 300 }, (_, index) => ({
  id: "geofabrik:fixture-" + index,
  provider: "geofabrik",
  providerId: "fixture/" + index,
  name: "Region " + String(index).padStart(3, "0"),
  parentId: "fixture",
  available: true,
  status: "ready",
  areaM2: 100,
  generation: 3,
  buildId: 42,
  workoutCount: 100,
  coverageRouteCount: 100,
  pbfBytes: 1e9,
  pbfModifiedAt: "2026-12-09T12:00:00Z",
  downloadedAt: "2026-12-09T12:00:00Z",
  downloadedBytes: 1e9,
  databaseBytes: 2e9,
  promotedAt: "2026-12-09T12:00:00Z",
}));
const totals = {
  count: 300,
  duration: "1080000",
  distance: { value: "3000", unit: "km" },
  distanceCount: 300,
  energy: { value: "120000", unit: "kcal" },
  energyCount: 300,
  routeCount: 300,
  routedDistance: { value: "3000", unit: "km" },
};
const profiles = [
  [744, 1133],
  [1133, 744],
  [768, 1024],
  [1024, 768],
  [820, 1180],
  [1180, 820],
  [834, 1194],
  [1194, 834],
  [834, 1210],
  [834, 1124],
  [1210, 834],
  [1210, 748],
  [1024, 1366],
  [1366, 1024],
  [1032, 1376],
  [1376, 1032],
  [1376, 946],
  [1440, 800],
  [1440, 600],
  [1440, 500],
  [1440, 2200],
].map(([width, height]) => ({ width, height }));
async function measure(page, kind) {
  return page.locator(".table-viewport--page-fit:visible").evaluate((frame) => {
    const scroll = frame.querySelector("[data-table-scroll]"),
      scope = frame.closest("[data-paging-region]"),
      footer = scope.querySelector(".table-footer"),
      header = scroll.querySelector("thead").getBoundingClientRect(),
      rows = [...scroll.querySelectorAll("tbody tr:not([hidden]):not(.table-loading-row)")].map(
        (row) => row.getBoundingClientRect(),
      ),
      s = scroll.getBoundingClientRect(),
      bottom = s.top + scroll.clientTop + scroll.clientHeight,
      full = rows.filter((row) => row.top >= header.bottom - 0.6 && row.bottom <= bottom + 0.6),
      buttons = [...footer.querySelectorAll(".pagination-button")].map((e) => {
        const r = e.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      }),
      main = scope.closest(".summary-page") ?? scope.closest(".stats-report"),
      inset = parseFloat(getComputedStyle(main).paddingBottom),
      box = footer.getBoundingClientRect();
    return {
      viewport: { width: innerWidth, height: innerHeight },
      footer: { top: box.top, bottom: box.bottom, height: box.height },
      buttons,
      inset,
      rows: rows.length,
      full: full.length,
      frameHeight: frame.getBoundingClientRect().height,
      bodyRoom: scroll.clientHeight - header.height,
      minRow: Math.min(...rows.map((row) => row.height)),
      scrollHeight: scroll.scrollHeight,
      clientHeight: scroll.clientHeight,
      scrollTop: scroll.scrollTop,
      ownerScroll: main.closest("[data-app-scroll]")?.scrollTop ?? main.scrollTop,
      lastVisible: Boolean(
        rows.at(-1) && rows.at(-1).bottom <= bottom + 0.6 && rows.at(-1).top >= header.bottom - 0.6,
      ),
    };
  });
}
function fitted(value, size) {
  assert.equal(value.buttons.length, 6);
  assert.ok(
    value.footer.bottom <= value.viewport.height - value.inset + 1,
    `Pager and bottom inset must remain visible: ${JSON.stringify(value)}`,
  );
  for (const b of value.buttons)
    assert.ok(
      b.top >= 0 &&
        b.bottom <= value.viewport.height - value.inset + 1 &&
        b.right <= value.viewport.width + 1,
      JSON.stringify(value),
    );
  assert.ok(
    value.full <= Math.min(size, 25),
    `Only 25 full rows may be visible: ${JSON.stringify(value)}`,
  );
  assert.ok(value.bodyRoom <= Math.min(size, 25) * value.minRow + 1.1, JSON.stringify(value));
}
const browser = await chromium.launch(),
  results = [];
try {
  for (const theme of ["light", "dark"])
    for (const viewport of profiles) {
      if (
        process.env.UI_TABLE_VIEWPORT &&
        process.env.UI_TABLE_VIEWPORT !== `${viewport.width}x${viewport.height}`
      )
        continue;
      const context = await browser.newContext({
          viewport,
          deviceScaleFactor: viewport.width < 1440 ? 2 : 1,
          hasTouch: viewport.width < 1440,
          reducedMotion: "reduce",
        }),
        page = await context.newPage();
      page.setDefaultTimeout(10000);
      const errors = [];
      let holdPage = 0,
        releasePending,
        holdCoveragePage = 0,
        releaseCoverage;
      page.on("pageerror", (e) => errors.push(String(e)));
      await context.route("**/*", async (route) => {
        const u = new URL(route.request().url());
        assert.equal(u.origin, "https://main-tables.example.test");
        const reportScope = {
          id: "F".repeat(32),
          dataGeneration: 1,
          expiresAt: new Date(Date.now() + 1800000).toISOString(),
          range: { startDate: "2000-01-01", endDate: "2026-12-10", timezone: "UTC" },
          coverageDisplayRevision: 1,
          coverageDisplayPolicy: "coverage-display-identity-v1",
        };
        if (u.pathname === "/api/stats/report-scopes") {
          assert.equal(route.request().method(), "POST");
          return route.fulfill({ status: 201, json: reportScope });
        }
        if (u.pathname === `/api/stats/report-scopes/${reportScope.id}`) {
          assert.equal(route.request().method(), "DELETE");
          return route.fulfill({ status: 204 });
        }
        assert.equal(route.request().method(), "GET");
        if (u.pathname === "/fixture.js")
          return route.fulfill({
            contentType: "application/javascript",
            body: Buffer.from(bundle.outputFiles[0].contents),
          });
        if (u.pathname.startsWith("/assets/"))
          return route.fulfill({
            body: await readFile(path.join(root, "dist", u.pathname.slice(1))),
            contentType: u.pathname.endsWith(".css") ? "text/css" : "font/woff2",
          });
        const size = Number(u.searchParams.get("pageSize") ?? 25),
          number = Number(u.searchParams.get("page") ?? 1),
          pagination = {
            page: number,
            pageSize: size,
            totalItems: 300,
            totalPages: Math.ceil(300 / size),
          };
        if (u.pathname === "/api/summary")
          return route.fulfill({ json: { range, totals, byType: [{ type, totals }] } });
        if (u.pathname === "/api/workouts") {
          if (number === holdPage)
            await new Promise((resolve) => {
              releasePending = resolve;
            });
          return route.fulfill({
            json: {
              range,
              pagination,
              items: Array.from({ length: size }, (_, i) => workout((number - 1) * size + i)),
            },
          });
        }
        if (u.pathname === "/api/admin/osm/regions")
          return route.fulfill({
            json: {
              providers: [],
              regions,
              updatesEnabled: false,
              refreshEnabled: false,
              refresh: null,
            },
          });
        if (u.pathname === "/api/admin/announcements")
          return route.fulfill({
            json: {
              pagination,
              items: Array.from({ length: size }, (_, i) => ({
                id: ((number - 1) * size + i + 1).toString(16).padStart(32, "0").toUpperCase(),
                revision: 1,
                delivery: "banner",
                audience: "all",
                audienceIds: [],
                audienceUsernames: [],
                importance: "informational",
                frequency: "every-signin",
                expiresAt: null,
                subject: "Synthetic notice",
                message: "Synthetic fixture.",
                status: "posted",
                createdAt: "2026-12-09T12:00:00Z",
                storedAt: "2026-12-09T12:00:00Z",
                mailState: "idle",
                mailError: false,
                recipientCount: 0,
                sentCount: 0,
              })),
            },
          });
        if (u.pathname === `/api/stats/report-scopes/${reportScope.id}/new-coverage`) {
          if (number === holdCoveragePage)
            await new Promise((resolve) => {
              releaseCoverage = resolve;
            });
          return route.fulfill({
            json: {
              scope: reportScope,
              groupBy: u.searchParams.get("groupBy"),
              pagination: { ...pagination, totalItems: 310, totalPages: Math.ceil(310 / size) },
              items: Array.from(
                { length: Math.max(0, Math.min(size, 310 - (number - 1) * size)) },
                (_, index) => ({
                  bucketStart: new Date(Date.UTC(2026, 10 - (number - 1) * size - index, 1))
                    .toISOString()
                    .slice(0, 10),
                  allTime: index + 1,
                  pastYear: index + 2,
                }),
              ),
            },
          });
        }
        if (u.pathname === `/api/stats/report-scopes/${reportScope.id}/new-coverage/visits`) {
          const bucket = u.searchParams.get("bucketStart");
          return route.fulfill({
            json: {
              scope: reportScope,
              groupBy: u.searchParams.get("groupBy"),
              bucketStart: bucket,
              metric: u.searchParams.get("metric"),
              totalVisits: 10,
              pagination: { page: 1, pageSize: size, totalItems: 10, totalPages: 1 },
              items: Array.from({ length: 10 }, (_, index) => ({
                entityId: (index + 1).toString(16).padStart(32, "0"),
                entityKind: "path",
                name: `Synthetic path ${index + 1}`,
                englishName: `Alternative path ${index + 1}`,
                place: "Fixture town",
                newVisit: bucket,
                previousVisit: null,
                newVisitWorkoutId: "C".repeat(32),
                previousVisitWorkoutId: null,
              })),
            },
          });
        }
        assert.equal(u.pathname, "/");
        return route.fulfill({
          contentType: "text/html",
          body: `<!doctype html><html data-theme="${theme}"><head><meta name="viewport" content="width=device-width,initial-scale=1">${styles.map((name) => `<link rel="stylesheet" href="/assets/${name}">`).join("")}</head><body><div id="root"></div><script src="/fixture.js"></script></body></html>`,
        });
      });
      try {
        await page.goto("https://main-tables.example.test/");
        await page.evaluate(() => document.fonts.ready);
        for (const kind of ["Summary", "New Coverage", "Regions", "Announcements"]) {
          await page
            .locator("[data-fixture-tabs]")
            .getByRole("button", { name: kind, exact: true })
            .click();
          if (kind === "Summary" && viewport.width < 768) {
            results.push({ viewport, theme, kind, responsiveCards: true });
            continue;
          }
          for (const size of [10, 25, 50, 75, 100]) {
            await page.evaluate((size) => window.setTablePageSize(size), size);
            const frame = page.locator(".table-viewport--page-fit:visible");
            await expect(
              frame.locator("[data-table-scroll] tbody tr:not([hidden]):not(.table-loading-row)"),
            ).toHaveCount(size);
            await expect(async () => fitted(await measure(page, kind), size)).toPass({
              timeout: 4000,
            });
            const top = await measure(page, kind);
            if (viewport.height >= 2000) assert.equal(top.full, Math.min(size, 25));
            const scroll = frame.locator("[data-table-scroll]");
            await scroll.focus();
            await scroll.press("End");
            await expect(async () => fitted(await measure(page, kind), size)).toPass({
              timeout: 3000,
            });
            if (top.bodyRoom >= top.minRow)
              await expect(async () =>
                assert.equal((await measure(page, kind)).lastVisible, true),
              ).toPass({ timeout: 3000 });
            const bottom = await measure(page, kind);
            assert.ok(size <= 25 || bottom.scrollHeight > bottom.clientHeight);
            const next = page
              .locator("[data-paging-region]:visible .table-footer")
              .getByRole("button", { name: "Next", exact: true });
            await next.click();
            await expect(
              page.locator("[data-paging-region]:visible .pagination-position"),
            ).toContainText("Page 2 of");
            await expect(async () => fitted(await measure(page, kind), size)).toPass({
              timeout: 3000,
            });
            results.push({ viewport, theme, kind, size, top, bottom, status: "passed" });
            if (
              size === 25 &&
              ((viewport.width === 1210 && viewport.height === 748) ||
                (viewport.width === 834 && viewport.height === 1124))
            ) {
              const bounce = await page.evaluate(async () => {
                const frame = document
                  .querySelector(".table-viewport--page-fit:not([hidden]) [data-table-scroll]")
                  ?.closest(".table-viewport");
                const visibleFrame = [
                  ...document.querySelectorAll(".table-viewport--page-fit"),
                ].find((node) => node.getClientRects().length);
                const root = visibleFrame ?? frame,
                  scroll = root.querySelector("[data-table-scroll]");
                const original = Object.getOwnPropertyDescriptor(window, "visualViewport"),
                  inner = Object.getOwnPropertyDescriptor(window, "innerHeight"),
                  rootScroll = Object.getOwnPropertyDescriptor(window, "scrollY");
                let owner = root.parentElement;
                while (owner && !/(auto|scroll|overlay)/.test(getComputedStyle(owner).overflowY))
                  owner = owner.parentElement;
                const rootBox = Object.getOwnPropertyDescriptor(root, "getBoundingClientRect"),
                  ownerBox = Object.getOwnPropertyDescriptor(owner, "getBoundingClientRect"),
                  ownerScroll = Object.getOwnPropertyDescriptor(owner, "scrollTop"),
                  initialOwnerScroll = owner.scrollTop,
                  measureRoot = root.getBoundingClientRect.bind(root),
                  measureOwner = owner.getBoundingClientRect.bind(owner);
                let pagePan = 0,
                  contentPan = initialOwnerScroll;
                Object.defineProperty(owner, "scrollTop", {
                  configurable: true,
                  get: () => contentPan,
                  set: (value) => {
                    contentPan = value;
                  },
                });
                for (const [node, measure] of [
                  [root, measureRoot],
                  [owner, measureOwner],
                ])
                  Object.defineProperty(node, "getBoundingClientRect", {
                    configurable: true,
                    value: () => {
                      const box = measure();
                      return new DOMRect(
                        box.x,
                        box.y - pagePan - (node === root ? contentPan - initialOwnerScroll : 0),
                        box.width,
                        box.height,
                      );
                    },
                  });
                Object.defineProperty(window, "scrollY", {
                  configurable: true,
                  get: () => pagePan,
                });
                const native = window.visualViewport,
                  height = native.height,
                  layoutSize = [
                    document.documentElement.clientWidth,
                    document.documentElement.clientHeight,
                  ];
                const fake = Object.assign(new EventTarget(), {
                  height,
                  width: native.width,
                  offsetTop: 0,
                  offsetLeft: 0,
                  scale: 1,
                  pageTop: 0,
                  pageLeft: 0,
                });
                const tick = () =>
                  new Promise((resolve) =>
                    requestAnimationFrame(() => requestAnimationFrame(resolve)),
                  );
                const resize = async (value, pan = 0) => {
                  pagePan = pan;
                  fake.height = height - (748 - value);
                  fake.offsetTop = pan;
                  fake.pageTop = pan;
                  Object.defineProperty(window, "innerHeight", {
                    configurable: true,
                    value: fake.height,
                  });
                  window.dispatchEvent(new Event("resize"));
                  await tick();
                  return root.getBoundingClientRect().height;
                };
                const initial = root.getBoundingClientRect().height,
                  samples = [],
                  contentSamples = [];
                const editor = document.createElement("input");
                editor.setAttribute("aria-label", "Synthetic keyboard fit probe");
                editor.style.cssText = "position:fixed;left:-10000px;top:0";
                try {
                  Object.defineProperty(window, "visualViewport", {
                    configurable: true,
                    value: fake,
                  });
                  scroll.scrollTop = 0;
                  for (const value of [739, 661, 643, 619, 618]) samples.push(await resize(value));
                  for (const value of [697, 741, 747, 748]) samples.push(await resize(value));
                  for (const [value, pan] of [
                    [748, 68],
                    [738, 0],
                    [748, 15],
                    [748, 2],
                    [748, 0],
                  ])
                    samples.push(await resize(value, pan));
                  {
                    const layout = [
                      document.documentElement.clientWidth,
                      document.documentElement.clientHeight,
                    ];
                    if (layout[0] !== layoutSize[0] || layout[1] !== layoutSize[1])
                      throw new Error("Replay changed the layout viewport");
                  }
                  for (const pan of [-24, -80, -110, -15, 0]) {
                    contentPan = pan;
                    contentSamples.push(await resize(748));
                  }
                  owner.append(editor);
                  editor.focus({ preventScroll: true });
                  const keyboard = await resize(611);
                  editor.blur();
                  editor.remove();
                  fake.scale = 2;
                  const zoom = await resize(611);
                  fake.scale = 1;
                  const restored = await resize(748);
                  return {
                    initial,
                    samples,
                    contentSamples,
                    keyboard,
                    zoom,
                    restored,
                    gestureRequired: false,
                  };
                } finally {
                  editor.remove();
                  for (const [node, descriptor] of [
                    [root, rootBox],
                    [owner, ownerBox],
                  ]) {
                    if (descriptor)
                      Object.defineProperty(node, "getBoundingClientRect", descriptor);
                    else delete node.getBoundingClientRect;
                  }
                  if (ownerScroll) Object.defineProperty(owner, "scrollTop", ownerScroll);
                  else delete owner.scrollTop;
                  if (rootScroll) Object.defineProperty(window, "scrollY", rootScroll);
                  else delete window.scrollY;
                  if (original) Object.defineProperty(window, "visualViewport", original);
                  else delete window.visualViewport;
                  if (inner) Object.defineProperty(window, "innerHeight", inner);
                  else delete window.innerHeight;
                  window.dispatchEvent(new Event("resize"));
                  await tick();
                }
              });
              assert.ok(
                bounce.samples.every((height) => Math.abs(height - bounce.initial) < 0.1),
                JSON.stringify(bounce),
              );
              assert.ok(
                bounce.contentSamples.every((height) => Math.abs(height - bounce.initial) < 0.1),
                JSON.stringify(bounce),
              );
              assert.ok(bounce.keyboard < bounce.initial - 50, JSON.stringify(bounce));
              assert.ok(bounce.zoom < bounce.initial - 50, JSON.stringify(bounce));
              assert.ok(Math.abs(bounce.restored - bounce.initial) < 0.1, JSON.stringify(bounce));
              results.push({ viewport, theme, kind, bounce, status: "passed" });
            }
          }
          if (kind === "Summary" && viewport.width === 1440 && viewport.height === 800) {
            holdPage = 3;
            await page
              .locator("[data-paging-region]:visible .table-footer")
              .getByRole("button", { name: "Next", exact: true })
              .click();
            await expect(page.locator(".workout-results")).toHaveAttribute("aria-busy", "true");
            await page.setViewportSize({ width: 1440, height: 600 });
            await expect(async () => fitted(await measure(page, kind), 100)).toPass({
              timeout: 3000,
            });
            releasePending();
            holdPage = 0;
            await expect(
              page.locator("[data-paging-region]:visible .pagination-position"),
            ).toContainText("Page 3 of");
            await page.setViewportSize(viewport);
            await expect(async () => fitted(await measure(page, kind), 100)).toPass({
              timeout: 3000,
            });
          }
          if (kind === "New Coverage" && viewport.width === 1440 && viewport.height === 800) {
            holdCoveragePage = 3;
            await page
              .locator("[data-paging-region]:visible .table-footer")
              .getByRole("button", { name: "Next", exact: true })
              .click();
            await expect(
              page.getByRole("region", { name: "New Coverage results" }),
            ).toHaveAttribute("aria-busy", "true");
            for (const resized of [
              { width: 1440, height: 600 },
              { width: 834, height: 1124 },
              { width: 1210, height: 748 },
            ]) {
              await page.setViewportSize(resized);
              await expect(async () => fitted(await measure(page, kind), 100)).toPass({
                timeout: 3000,
              });
              await expect(
                page.locator(".stats-table tbody tr:not(.table-page-spacer)"),
              ).toHaveCount(100);
            }
            releaseCoverage();
            holdCoveragePage = 0;
            await expect(
              page.locator("[data-paging-region]:visible .pagination-position"),
            ).toContainText("Page 3 of");
            await page.setViewportSize(viewport);
            await expect(async () => fitted(await measure(page, kind), 100)).toPass({
              timeout: 3000,
            });
          }
          if (kind !== "Summary") {
            const title =
              kind === "New Coverage" ? "Reports" : kind === "Regions" ? "OSM Maps" : "Operations";
            await page.getByRole("button", { name: `Collapse ${title} navigation` }).click();
            const rail = page.getByRole("button", { name: `Preview ${title} navigation` });
            await expect(rail).toBeVisible();
            await expect(async () => fitted(await measure(page, kind), 100)).toPass({
              timeout: 3000,
            });
            await rail.focus();
            await rail.press("Enter");
            await page.getByRole("button", { name: `Keep ${title} navigation open` }).click();
            await expect(async () => fitted(await measure(page, kind), 100)).toPass({
              timeout: 3000,
            });
          }
          if (kind === "New Coverage") {
            const beforeLast = await measure(page, kind);
            const pages = page.getByRole("navigation", { name: "New Coverage pages" });
            await pages.getByRole("button", { name: "Last page", exact: true }).click();
            await expect(pages).toContainText("Page 4 of 4");
            const scroll = page.getByRole("region", { name: "New Coverage results" });
            await expect(scroll.locator("tbody tr")).toHaveCount(10);
            await scroll.focus();
            await scroll.press("End");
            await expect(async () => {
              const value = await measure(page, kind);
              fitted(value, 100);
              assert.equal(value.lastVisible, true, JSON.stringify(value));
              assert.ok(
                Math.abs(value.frameHeight - beforeLast.frameHeight) < 0.6,
                JSON.stringify({ beforeLast, value }),
              );
            }).toPass({ timeout: 3000 });
            const widths = await scroll.evaluate((node) => {
              const frame = node.closest("[data-paging-region]"),
                parent = frame.parentElement;
              const currentTable = node.querySelector("table"),
                current = [...currentTable.tHead.rows[0].cells].map(
                  (cell) => cell.getBoundingClientRect().width,
                );
              const bucket = currentTable.tHead.rows[0].cells[0],
                originalIndicator = bucket.querySelector(".sort-indicator"),
                paired = currentTable
                  .querySelector('th[aria-sort="none"] .sort-indicator')
                  .cloneNode(true);
              originalIndicator.replaceWith(paired);
              const glyphs = [...paired.querySelectorAll("svg path")].map((path) => ({
                right: path.getBoundingClientRect().right,
                edge: bucket.getBoundingClientRect().right,
              }));
              paired.replaceWith(originalIndicator);
              const reference = document.createElement("div");
              reference.setAttribute("aria-hidden", "true");
              reference.inert = true;
              reference.style.cssText =
                "position:absolute;left:-10000px;top:0;visibility:hidden;pointer-events:none";
              reference.style.width = matchMedia("(min-width:48rem)").matches
                ? "min(100%, calc(var(--summary-section-max-width) / 2))"
                : "100%";
              const content = document.createElement("div");
              content.style.width = `${node.clientWidth + 16}px`;
              const oldTable = currentTable.cloneNode(true);
              oldTable.querySelector("colgroup")?.remove();
              for (const cell of oldTable.tHead.rows[0].cells) {
                cell.style.width = "auto";
                cell.style.minWidth = "0";
              }
              const bucketButton = oldTable.tHead.rows[0].cells[0].querySelector("button");
              bucketButton.style.paddingInline = "var(--space-3)";
              oldTable.tHead.rows[0].cells[0].querySelector(".sort-indicator").style.marginRight =
                "0";
              for (const body of [...oldTable.tBodies]) body.remove();
              oldTable.style.width = "max-content";
              oldTable.style.minWidth = "0";
              oldTable.style.maxWidth = "none";
              oldTable.style.tableLayout = "auto";
              content.append(oldTable);
              reference.append(content);
              parent.append(reference);
              try {
                const minimum = [...oldTable.tHead.rows[0].cells].map((cell) =>
                  Math.ceil(cell.getBoundingClientRect().width),
                );
                oldTable.style.width = "100%";
                oldTable.style.minWidth = "37.5rem";
                oldTable.style.tableLayout = "fixed";
                oldTable.tHead.rows[0].cells[0].style.width = "38%";
                const preferred = [...oldTable.tHead.rows[0].cells].map(
                  (cell) => cell.getBoundingClientRect().width,
                );
                const previous = window.fixtureColumnFit(node.clientWidth + 16, preferred, minimum);
                return {
                  current,
                  leftInsets: [
                    getComputedStyle(currentTable.tHead.rows[0].cells[0].querySelector("button"))
                      .paddingLeft,
                    getComputedStyle(currentTable.tBodies[0].rows[0].cells[0]).paddingLeft,
                  ],
                  glyphs,
                  previous,
                  reduction: 16,
                  frameReduction:
                    reference.getBoundingClientRect().width - frame.getBoundingClientRect().width,
                  tableReduction:
                    previous.reduce((total, width) => total + width, 0) -
                    currentTable.getBoundingClientRect().width,
                };
              } finally {
                reference.remove();
              }
            });
            assert.ok(Math.abs(widths.frameReduction - 16) < 0.6, JSON.stringify(widths));
            assert.deepEqual(widths.leftInsets, ["12px", "12px"]);
            assert.ok(
              widths.glyphs.every((glyph) => glyph.right <= glyph.edge + 0.1),
              JSON.stringify(widths),
            );
            assert.ok(
              Math.abs(widths.tableReduction - widths.reduction) < 0.6,
              JSON.stringify(widths),
            );
            assert.ok(
              Math.abs(widths.previous[0] - widths.current[0] - widths.reduction) < 0.6,
              JSON.stringify(widths),
            );
            for (const index of [1, 2])
              assert.ok(
                Math.abs(widths.previous[index] - widths.current[index]) < 0.6,
                JSON.stringify(widths),
              );
            results.push({
              viewport,
              theme,
              kind,
              widths,
              shortFinalPage: await measure(page, kind),
              status: "passed",
            });
            if (viewport.width < 1440) {
              await scroll
                .locator("tbody tr")
                .last()
                .locator("button.table-cell-link")
                .first()
                .tap();
              const dialog = page.locator(".stats-visits-dialog");
              await expect(dialog).toBeVisible();
              await expect(
                dialog.locator("[data-table-scroll] tbody tr:not(.table-loading-row)"),
              ).toHaveCount(10);
              await dialog.evaluate((node) =>
                Promise.all(
                  node.getAnimations().map((animation) => animation.finished.catch(() => {})),
                ),
              );
              assert.equal(
                await page.evaluate(() => document.documentElement.dataset.hoverInput),
                "none",
              );
              const row = dialog.locator("tbody tr").first(),
                cell = row.locator("td").first();
              const base = await cell.evaluate((node) => getComputedStyle(node).backgroundColor);
              const inspector = await context.newCDPSession(page);
              await inspector.send("DOM.enable");
              await inspector.send("CSS.enable");
              const { root } = await inspector.send("DOM.getDocument", { depth: 0 });
              const { nodeId } = await inspector.send("DOM.querySelector", {
                nodeId: root.nodeId,
                selector: ".stats-visits-dialog tbody tr",
              });
              try {
                await inspector.send("CSS.forcePseudoState", {
                  nodeId,
                  forcedPseudoClasses: ["hover"],
                });
                assert.equal(
                  await cell.evaluate((node) => getComputedStyle(node).backgroundColor),
                  base,
                );
                await cell.dispatchEvent("mouseover");
                await cell.dispatchEvent("mousemove");
                assert.equal(
                  await page.evaluate(() => document.documentElement.dataset.hoverInput),
                  "none",
                );
                const value = dialog.locator("tbody .tooltip-trigger").first();
                const point = await value.evaluate((node) => {
                  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
                  let text;
                  while ((text = walker.nextNode())) if (text.textContent.trim()) break;
                  const range = document.createRange();
                  range.selectNodeContents(text);
                  const box = range.getBoundingClientRect();
                  return { x: box.left + Math.min(20, box.width / 2), y: box.top + box.height / 2 };
                });
                const help = page.locator(`[id="${await value.getAttribute("aria-describedby")}"]`);
                await page.touchscreen.tap(point.x, point.y);
                await expect(help).toHaveClass(/is-pinned/);
                await expect(help).toBeVisible();
                assert.equal(
                  await page.evaluate(() => document.documentElement.dataset.hoverInput),
                  "none",
                );
                await page.touchscreen.tap(point.x, point.y);
                await page.mouse.move(5, 5);
                assert.equal(
                  await page.evaluate(() => document.documentElement.dataset.hoverInput),
                  "mouse",
                );
                assert.notEqual(
                  await cell.evaluate((node) => getComputedStyle(node).backgroundColor),
                  base,
                );
                await dialog.getByRole("heading").first().tap();
                assert.equal(
                  await cell.evaluate((node) => getComputedStyle(node).backgroundColor),
                  base,
                );
                await inspector.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: [] });
              } finally {
                await inspector.detach();
              }
              await page.keyboard.press("Escape");
              await expect(dialog).toHaveCount(0);
              results.push({
                viewport,
                theme,
                kind,
                touchHoverSuppressed: true,
                tapTooltipPreserved: true,
                tabletMouseRestored: true,
                status: "passed",
              });
            }
          }
          await page.screenshot({
            path: path.join(output, `${viewport.width}x${viewport.height}-${theme}-${kind}.png`),
          });
        }
        if (viewport.width >= 768 && viewport.width < 1440) {
          await page
            .locator("[data-fixture-tabs]")
            .getByRole("button", { name: "Summary", exact: true })
            .click();
          const value = page
            .locator(
              ".summary-page:visible [data-table-scroll] tbody .duration-value .tooltip-trigger",
            )
            .last();
          await value.scrollIntoViewIfNeeded();
          const point = await value.evaluate((node) => {
            const range = document.createRange();
            range.selectNodeContents(node);
            const box = range.getBoundingClientRect();
            return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
          });
          const help = page.locator(`[id="${await value.getAttribute("aria-describedby")}"]`);
          await page.touchscreen.tap(point.x, point.y);
          await expect(help).toHaveClass(/is-pinned/);
          await expect(help).toBeVisible();
          assert.equal(
            await page.evaluate(() => document.documentElement.dataset.hoverInput),
            "none",
          );
          await page.touchscreen.tap(point.x, point.y);
          results.push({
            viewport,
            theme,
            kind: "Summary",
            tapTooltipPreserved: true,
            status: "passed",
          });
        }
        assert.deepEqual(errors, []);
        console.log(`${viewport.width}x${viewport.height}-${theme}: passed`);
      } finally {
        releasePending?.();
        await context.close();
      }
    }
} finally {
  await writeFile(path.join(output, "results.json"), JSON.stringify(results, null, 2) + "\n");
  await browser.close();
}
