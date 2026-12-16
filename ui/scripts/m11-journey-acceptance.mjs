import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";
import ts from "typescript";
import { checkArtifactChevrons, checkScrollHold } from "./scroll-hold-acceptance.mjs";
import { checkInfoTipPlacement } from "./info-tip-acceptance.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const base = process.env.UI_BASE_URL ?? "https://journey-fixture.example.test";
const output = process.env.UI_ACCEPTANCE_OUTPUT ?? path.join(root, "test-results/m11-journeys");
const localAssets = process.env.UI_DIST_FIXTURE !== "0";
async function extract(file, start, end, names) {
  const source = await readFile(path.join(root, file), "utf8");
  return new Function(
    ts.transpileModule(
      source.slice(source.indexOf(start), source.indexOf(end)) + `;return {${names}};`,
      { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } },
    ).outputText,
  )();
}
const app = await extract(
  "src/App.test.tsx",
  "const session =",
  "function json(",
  "session,profile,preferences,publicConfig,emptySummary,workoutsWithOne",
);
const sync = await extract(
  "src/user/data-sync/DataSync.test.tsx",
  "const SOURCE_A =",
  "async function advanceSyncTimers(",
  "snapshot,detail,sourceRun,JOB_ID",
);
sync.JOB_ID = "D".repeat(32);
sync.detail.id = sync.JOB_ID;
const map = await extract(
  "src/user/map/MapPage.test.tsx",
  "const baseMaps:",
  "beforeEach(",
  "config,selection,rawRoutePoints",
);
const admin = await extract(
  "src/admin/AdminApp.test.tsx",
  "const admin =",
  "function json(",
  "admin,config,users,applicationSettings",
);
const announcements = await extract(
  "src/admin/announcements/AdminAnnouncements.test.tsx",
  "const session =",
  "const json =",
  "record,users",
);
const consistency = await extract(
  "src/user/stats/ConsistencyReport.test.tsx",
  "const preferences:",
  "function emptyBucket(",
  "report",
);
const source = {
  id: sync.snapshot.sources[0].id,
  displayName: "Existing iCloud",
  type: "health-auto-export-icloud",
  status: "connected",
  generation: 7,
  autoSyncEnabled: true,
  autoSyncTime: "07:15",
  config: { version: 1, path: "Health/Exports", clientId: "fixture-provider-identity" },
};
const entity = {
  entityId: "9".repeat(32),
  entityKind: "path",
  name: "Journey Road",
  localityName: "Fixture city",
  place: "Fixture city",
  regionId: "fixture",
  regionName: "Fixture region",
  broadClass: "road",
  rangeWorkoutCount: 2,
  allTimeWorkoutCount: 3,
  rangeFirstDate: "2026-08-01",
  rangeLatestDate: "2026-08-08",
  allTimeFirstDate: "2025-01-01",
  allTimeLatestDate: "2026-08-08",
  rangeFirstWorkoutId: map.selection.workouts[0].id,
  rangeLatestWorkoutId: map.selection.workouts[0].id,
  allTimeFirstWorkoutId: map.selection.workouts[0].id,
  allTimeLatestWorkoutId: map.selection.workouts[0].id,
  bounds: map.selection.bounds,
};
const shapes = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      properties: {
        entity_id: entity.entityId,
        entity_kind: "path",
        name: entity.name,
      },
      geometry: {
        type: "LineString",
        coordinates: [
          [-105.28, 39.91],
          [-105.18, 40.01],
        ],
      },
    },
  ],
};
const assets = await readdir(path.join(root, "dist/assets"));
const mapAsset = assets.find((name) => /^maplibre-gl-.*\.js$/.test(name));
assert.ok(mapAsset, "Build the UI before running the journeys");
const profiles = [
  { name: "mini", width: 744, height: 1133 },
  { name: "ipad", width: 834, height: 1124 },
  { name: "large", width: 1032, height: 1290 },
  { name: "desktop", width: 1440, height: 1000 },
].filter((p) => !process.env.UI_M11_PROFILE || p.name === process.env.UI_M11_PROFILE);
await mkdir(output, { recursive: true });
const browser = await chromium.launch();
const results = [];

async function containment(page) {
  await page.evaluate(() => document.fonts.ready);
  await expect
    .poll(() =>
      page.evaluate(() =>
        [...document.querySelectorAll(".dialog-content")]
          .filter((d) => d.getClientRects().length)
          .every((d) => {
            const b = d.getBoundingClientRect();
            return (
              b.left >= 7.5 &&
              b.right <= innerWidth - 7.5 &&
              b.top >= 15 &&
              b.bottom <= innerHeight - 15
            );
          }),
      ),
    )
    .toBe(true);
  const value = await page.evaluate(() => ({
    width: innerWidth,
    documentWidth: document.documentElement.scrollWidth,
    dialogs: [...document.querySelectorAll('[role="dialog"]')]
      .filter((d) => d.getClientRects().length)
      .map((d) => ({
        box: d.getBoundingClientRect().toJSON(),
        label: d.getAttribute("aria-labelledby"),
        actions: [...d.querySelectorAll(".dialog-actions button,.preferences-actions button")]
          .filter((b) => b.getClientRects().length)
          .map((b) => b.getBoundingClientRect().toJSON()),
      })),
    height: innerHeight,
  }));
  assert.ok(value.documentWidth <= value.width + 1, JSON.stringify(value));
  for (const { box, actions } of value.dialogs) {
    assert.ok(box.left >= 7.5 && box.right <= value.width - 7.5, JSON.stringify(value));
    assert.ok(box.top >= 15 && box.bottom <= value.height - 15, JSON.stringify(value));
    for (const action of actions)
      assert.ok(
        action.left >= box.left &&
          action.right <= box.right + 1 &&
          action.top >= box.top &&
          action.bottom <= box.bottom + 1,
        JSON.stringify(value),
      );
  }
  return value;
}

try {
  for (const profile of profiles)
    for (const theme of ["light", "dark"]) {
      for (const slice of ["sync", "coverage", "admin"]) {
        if (process.env.UI_M11_SLICE && process.env.UI_M11_SLICE !== slice) continue;
        const name = `${profile.name}-${theme}-${slice}`,
          touch = profile.name !== "desktop";
        const viewport = { width: profile.width, height: profile.height };
        const context = await browser.newContext({
          viewport,
          deviceScaleFactor: touch ? 2 : 1,
          hasTouch: touch,
          isMobile: touch,
          reducedMotion: "reduce",
          ignoreHTTPSErrors: process.env.UI_ACCEPTANCE_IGNORE_HTTPS_ERRORS === "1",
        });
        const page = await context.newPage();
        page.setDefaultTimeout(10000);
        const result = {
          name,
          viewport,
          checks: [],
          errors: [],
          requests: [],
          syntheticWrites: [],
        };
        results.push(result);
        page.on("pageerror", (e) => result.errors.push(String(e)));
        let sourceSaved = { ...source },
          sourceFailure = true,
          scopeSequence = 0,
          mapSequence = 0;
        const scopes = new Map();
        await context.addInitScript(
          ({ theme, mapAsset, emulateWebKitScroll }) => {
            localStorage.setItem("workouts-explorer.theme", theme);
            localStorage.setItem("workouts:navigation-pane:collapsed", "false");
            if (emulateWebKitScroll) {
              const supports = CSS.supports.bind(CSS);
              CSS.supports = (...args) =>
                args[0] === "-webkit-touch-callout" && args[1] === "none"
                  ? true
                  : supports(...args);
            }
            if (!mapAsset) return;
            // Observe the real renderer without changing camera/selection behavior.
            window.__m11MapReady = import(mapAsset).then((module) => {
              const library = Object.values(module).find((v) => v?.Map && v?.Popup);
              if (!library) throw Error("MapLibre export unavailable");
              const Original = library.Map;
              library.Map = class extends Original {
                constructor(options) {
                  super(options);
                  (window.__m11Maps ??= []).push(this);
                }
              };
            });
          },
          {
            theme,
            mapAsset: slice === "coverage" ? new URL(`/assets/${mapAsset}`, base).href : null,
            emulateWebKitScroll: touch && process.env.UI_SCROLL_HOLD_ACCEPTANCE === "1",
          },
        );
        const json = (route, body, status = 200) =>
          route.fulfill({
            status,
            contentType: "application/json",
            body: JSON.stringify(body),
          });
        await context.route("**/*", async (route) => {
          const req = route.request(),
            url = new URL(req.url()),
            p = url.pathname,
            method = req.method();
          assert.equal(url.origin, new URL(base).origin, `Unexpected origin ${url.origin}`);
          if (p.startsWith("/api/")) {
            result.requests.push(`${method} ${p}${url.search}`);
            if (method !== "GET") {
              result.syntheticWrites.push(`${method} ${p}`);
              assert.ok(
                (method === "POST" &&
                  ["/api/stats/report-scopes", "/api/map-selections"].includes(p)) ||
                  (method === "DELETE" &&
                    /^\/api\/(stats\/report-scopes|map-selections)\//.test(p)) ||
                  (method === "PATCH" && p === `/api/sources/${source.id}`),
                `Unexpected synthetic write ${method} ${p}`,
              );
              if (method === "DELETE") return route.fulfill({ status: 204 });
              if (p === "/api/stats/report-scopes") {
                const body = req.postDataJSON(),
                  scope = {
                    id: String(++scopeSequence).padStart(32, "0"),
                    dataGeneration: 7,
                    coverageDisplayPolicy: "coverage-display-identity-v1",
                    coverageDisplayRevision: 1,
                    expiresAt: new Date(Date.now() + 1800000).toISOString(),
                    range: {
                      startDate: body.startDate ?? "2026-01-01",
                      endDate: body.endDate ?? "2026-12-31",
                      timezone: "UTC",
                    },
                  };
                scopes.set(scope.id, scope);
                return json(route, scope, 201);
              }
              if (p === "/api/map-selections") {
                await page.evaluate(() => window.__m11MapReady);
                const body = req.postDataJSON();
                const id = (++mapSequence).toString(16).padStart(32, "F").toUpperCase();
                return json(route, {
                  ...map.selection,
                  id,
                  routeTileUrl: map.selection.routeTileUrl.replace(map.selection.id, id),
                  coverageTileUrl: map.selection.coverageTileUrl.replace(map.selection.id, id),
                  range: {
                    startDate: body.startDate ?? map.selection.range.startDate,
                    endDate: body.endDate ?? map.selection.range.endDate,
                  },
                  focusedWorkoutId: body.workoutId ?? null,
                });
              }
              assert.equal(req.headers()["x-csrf-token"], app.session.csrfToken);
              await new Promise((resolve) => setTimeout(resolve, 300));
              if (sourceFailure)
                return json(
                  route,
                  {
                    title: "Unavailable",
                    status: 503,
                    detail: "Synthetic connection check is temporarily unavailable.",
                  },
                  503,
                );
              sourceSaved = { ...sourceSaved, ...req.postDataJSON(), status: "connected" };
              return json(route, sourceSaved);
            }
            if (p.endsWith("/avatar")) return route.fulfill({ status: 204 });
            if (p === "/api/session")
              return json(
                route,
                slice === "admin" ? {} : app.session,
                slice === "admin" ? 401 : 200,
              );
            if (p === "/api/admin/session")
              return json(
                route,
                slice === "admin" ? admin.admin : {},
                slice === "admin" ? 200 : 401,
              );
            if (p === "/api/config")
              return json(route, {
                ...app.publicConfig,
                baseMaps: {
                  ...map.config.baseMaps,
                  families: map.config.baseMaps.families.map((family) => ({
                    ...family,
                    styles: {
                      light: `${base}/fixture-map/${family.id}.json`,
                      dark: `${base}/fixture-map/${family.id}.json`,
                    },
                    resourceOrigins: [base],
                    attribution: {
                      text: "Fixture map | Public map data",
                      links: [{ label: "Public map data", url: "https://example.test/map" }],
                    },
                  })),
                },
              });
            if (p === "/api/me") return json(route, app.profile);
            if (p === "/api/me/preferences")
              return json(route, {
                ...app.preferences,
                theme,
                timezone: "UTC",
                dateRange: "allTime",
              });
            if (p === "/api/admin/me")
              return json(route, { ...admin.admin.identity, email: "admin@example.test" });
            if (p === "/api/admin/me/preferences")
              return json(route, {
                theme,
                units: "imperial",
                timezone: "UTC",
                clockFormat: "12h",
                dateFormat: "mm/dd/yyyy",
                pageSize: 25,
                initialized: true,
              });
            if (p === "/api/admin/directory") return json(route, admin.users);
            if (p === "/api/admin/application-settings")
              return json(route, admin.applicationSettings);
            if (p === "/api/admin/announcements/audience")
              return json(route, { items: announcements.users });
            if (p === "/api/admin/announcements")
              return json(route, {
                items: [announcements.record],
                pagination: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
              });
            if (p.startsWith("/api/admin/announcements/")) return json(route, announcements.record);
            if (p === "/api/announcements") return json(route, { items: [] });
            if (p === "/api/summary") return json(route, app.emptySummary);
            if (p === "/api/stats/consistency")
              return json(route, consistency.report(url.searchParams.get("groupBy") ?? "week"));
            if (p === "/api/workouts") return json(route, app.workoutsWithOne);
            if (p === "/api/sources") return json(route, { items: [sourceSaved] });
            if (p === `/api/sources/${source.id}`) return json(route, sourceSaved);
            if (p === "/api/data-sync") return json(route, sync.snapshot);
            if (p === "/api/jobs")
              return json(route, {
                items: [{ ...sync.detail, source: sync.sourceRun().source }],
                pagination: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
              });
            if (p === `/api/jobs/${sync.JOB_ID}`)
              return json(route, { ...sync.detail, source: sync.sourceRun().source });
            if (/\/api\/jobs\/.+\/(logs|events|files)$/.test(p)) {
              const kind = p.split("/").at(-1);
              const items = Array.from({ length: 30 }, (_, i) => ({
                id: kind === "files" ? `file-${i}` : i + 1,
                jobId: sync.JOB_ID,
                severity: "info",
                code: "fixture-task",
                message: `Recorded progress event ${i + 1}`,
                fields: {},
                basename: `workout-${i + 1}.json`,
                source: sync.sourceRun().source,
                state: i === 0 ? "failed" : "succeeded",
                sizeBytes: 1024,
                createdAt: "2026-08-06T12:00:00Z",
                updatedAt: "2026-08-06T12:05:00Z",
              })).filter(
                (item) =>
                  url.searchParams.get("failuresOnly") !== "true" || item.state === "failed",
              );
              const page = Number(url.searchParams.get("page") ?? 1),
                pageSize = Number(url.searchParams.get("pageSize") ?? 25);
              return json(route, {
                items: items.slice((page - 1) * pageSize, page * pageSize),
                pagination: {
                  page,
                  pageSize,
                  totalItems: items.length,
                  totalPages: Math.ceil(items.length / pageSize),
                },
              });
            }
            if (p.includes("/retry-eligibility"))
              return json(route, {
                canRetry: true,
                reason: "eligible",
                eligibleRouteCount: 1,
                unsuccessfulRouteCount: 1,
                currentRouteCount: 0,
                currentCoverageJobIds: [],
              });
            if (/\/api\/stats\/report-scopes\/.+\/(new-coverage|visits)$/.test(p)) {
              const scope = scopes.get(p.split("/")[4]);
              assert.ok(scope);
              const groupBy = url.searchParams.get("groupBy") ?? "month";
              return json(
                route,
                p.endsWith("/visits")
                  ? {
                      scope,
                      groupBy,
                      metric: url.searchParams.get("metric"),
                      bucketStart: url.searchParams.get("bucketStart"),
                      totalVisits: 1,
                      items: [
                        {
                          ...entity,
                          newVisit: "2026-08-08",
                          previousVisit: null,
                          newVisitWorkoutId: entity.rangeLatestWorkoutId,
                          previousVisitWorkoutId: null,
                        },
                      ],
                      pagination: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
                    }
                  : {
                      scope,
                      groupBy,
                      items: [
                        {
                          bucketStart: groupBy === "month" ? "2026-08-01" : "2026-01-01",
                          allTime: 1,
                          pastYear: 1,
                        },
                      ],
                      pagination: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
                    },
              );
            }
            if (p.endsWith(".pbf")) return route.fulfill({ status: 204 });
            if (p.endsWith("/route/points")) return json(route, map.rawRoutePoints);
            if (p.endsWith("/coverage/paths"))
              return json(route, {
                items: [entity],
                pagination: { page: 1, pageSize: 50000, totalItems: 1, totalPages: 1 },
              });
            if (p.includes("/coverage-focus/") || p.endsWith("/geometry"))
              return json(route, shapes);
            if (/\/coverage\/(path|park)\/[^/]+$/.test(p))
              return json(route, {
                ...entity,
                geometry: shapes.features[0].geometry,
                fitBounds: entity.bounds,
              });
            if (p.endsWith("/stats")) return json(route, entity);
            result.errors.push(`Unhandled fixture API ${method} ${p}`);
            return json(route, { title: "Unhandled fixture request" }, 404);
          }
          if (p.startsWith("/fixture-map/"))
            return json(route, {
              version: 8,
              sources: {},
              layers: [
                {
                  id: "background",
                  type: "background",
                  paint: { "background-color": theme === "dark" ? "#12251c" : "#e1e9df" },
                },
              ],
            });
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
        const activate = (node) => (touch ? node.tap() : node.click());
        const rotate = async (field) => {
          const value = await field.inputValue();
          await field.focus();
          await page.setViewportSize({ width: viewport.height, height: viewport.width });
          await expect(field).toHaveValue(value);
          await expect(field).toBeFocused();
          const geometry = await containment(page);
          await page.screenshot({ path: path.join(output, `${name}-rotated.png`) });
          await page.setViewportSize(viewport);
          await expect(field).toHaveValue(value);
          await expect(field).toBeFocused();
          return geometry;
        };
        try {
          await page.goto(
            new URL(
              slice === "admin"
                ? "/admin/operations/announcements"
                : slice === "sync"
                  ? `/data-sync/jobs/${sync.JOB_ID}`
                  : "/stats?report=new-coverage",
              base,
            ).href,
          );
          if (slice === "sync") {
            result.checks.push({
              label: "Automated sync help aligns with the icon on touch and mouse",
              placement: await checkInfoTipPlacement(
                page,
                page.getByRole("button", { name: "About Next run", exact: true }),
                touch,
              ),
            });
            await expect(page.locator(".job-detail-card")).toBeVisible();
            await expect(page.locator(".job-detail-card")).toContainText("Partially succeeded");
            const task = page.locator(".job-detail-card");
            result.checks.push({
              label: "compact shared artifact disclosure chevrons",
              geometry: await checkArtifactChevrons(task),
            });
            await task.scrollIntoViewIfNeeded();
            await expect(task.getByRole("button", { name: /^Retry/ })).toBeEnabled();
            await expect(task.getByRole("button", { name: "Cancel run", exact: true })).toHaveCount(
              0,
            );
            await page.screenshot({ path: path.join(output, `${name}-task.png`) });
            result.checks.push({
              label: "populated selected task and retained detail",
              geometry: await containment(page),
            });
            await activate(task.getByRole("button", { name: /^Files/ }));
            await expect(task.getByText("workout-1.json", { exact: true })).toBeVisible();
            await activate(
              task
                .getByRole("navigation", { name: "Files pages" })
                .getByRole("button", { name: "Next", exact: true }),
            );
            await expect(task.getByText("workout-26.json", { exact: true })).toBeVisible();
            await activate(task.getByRole("checkbox", { name: "Show failures only", exact: true }));
            await expect(task.getByText("workout-1.json", { exact: true })).toBeVisible();
            await expect(task.locator(".artifact-list li")).toHaveCount(1);
            await activate(task.getByRole("button", { name: /^Events/ }));
            await expect(
              task.getByText("info: Recorded progress event 1", { exact: true }),
            ).toBeVisible();
            await activate(task.getByRole("button", { name: "Logs", exact: true }));
            await expect(task.locator(".artifact-panel")).toHaveCount(3);
            await checkArtifactChevrons(task);
            if (touch && process.env.UI_SCROLL_HOLD_ACCEPTANCE === "1")
              result.checks.push({
                label: "native flick preserved and held-release momentum stopped",
                scroll: await checkScrollHold(page, page.locator('[data-app-tab="/data-sync"]')),
              });
            await page.screenshot({ path: path.join(output, `${name}-records.png`) });
            result.checks.push({
              label:
                "populated file paging, failure filter, event disclosure and retry availability",
            });
            await activate(page.getByRole("link", { name: "Summary", exact: true }));
            await activate(page.getByRole("link", { name: "Data Sync", exact: true }));
            await expect(page.locator(".job-detail-card")).toBeVisible();
            await expect(
              task.getByRole("checkbox", { name: "Show failures only", exact: true }),
            ).toBeChecked();
            await activate(page.getByRole("button", { name: /^Open account menu/ }));
            await activate(page.getByRole("menuitem", { name: "Data Sources", exact: true }));
            const dialog = page.getByRole("dialog", { name: "Data Sources", exact: true });
            await activate(dialog.getByRole("button", { name: "Add a source", exact: true }));
            await activate(dialog.getByRole("combobox", { name: "Type", exact: true }));
            await activate(page.getByRole("option", { name: /iCloud Drive/ }));
            result.checks.push({
              label: "New Source help follows a 29px dialog translation",
              placement: await checkInfoTipPlacement(
                page,
                dialog.getByRole("button", { name: "About Apple ID", exact: true }),
                touch,
                dialog,
              ),
            });
            await activate(dialog.getByRole("button", { name: "Cancel", exact: true }));
            await activate(dialog.getByRole("button", { name: "Actions for Existing iCloud" }));
            await activate(page.getByRole("menuitem", { name: "Edit source", exact: true }));
            const nameField = dialog.getByRole("textbox", { name: "Name", exact: true });
            await nameField.fill("Rotated source draft");
            result.checks.push({
              label: "source editor retains field draft/focus on rotation",
              geometry: await rotate(nameField),
            });
            await expect(dialog.getByLabel("Password", { exact: true })).toHaveValue("");
            await activate(dialog.getByRole("button", { name: "Save", exact: true }));
            await expect(dialog.getByRole("alert")).toBeVisible();
            await expect(nameField).toHaveValue("Rotated source draft");
            sourceFailure = false;
            await activate(dialog.getByRole("button", { name: "Save", exact: true }));
            await expect(
              dialog.getByRole("heading", { name: "Edit source", exact: true }),
            ).toBeHidden();
            await expect(
              dialog.getByRole("cell", { name: "Rotated source draft", exact: true }),
            ).toBeVisible();
            result.checks.push({
              label: "delayed synthetic save failure retains draft; retry saves",
            });
            await activate(dialog.getByRole("button", { name: "Close Data Sources" }));
            await expect(dialog).toBeHidden();
            await expect(page.locator(".job-detail-card")).toBeVisible();
            if (touch && process.env.UI_SCROLL_HOLD_ACCEPTANCE === "1") {
              await activate(page.getByRole("link", { name: "Stats", exact: true }));
              await expect(
                page.getByRole("heading", { name: "Consistency", exact: true }),
              ).toBeVisible();
              result.checks.push({
                label: "same global hold-release behavior on Stats",
                scroll: await checkScrollHold(page, page.locator(".stats-report[data-app-scroll]")),
              });
            }
          } else if (slice === "admin") {
            await expect(
              page.getByRole("heading", { name: "Announcements", exact: true }),
            ).toBeVisible();
            await activate(
              page.getByRole("button", { name: /Create.*announcement|Create announcement/i }),
            );
            const dialog = page.getByRole("dialog", { name: "Create announcement", exact: true });
            const message = dialog.getByRole("textbox", { name: "Message", exact: true });
            await message.fill("Tablet rotation draft");
            result.checks.push({
              label: "administrator editor retains draft/focus on rotation",
              geometry: await rotate(message),
            });
            await activate(dialog.getByRole("combobox", { name: "Audience", exact: true }));
            await activate(page.getByRole("option", { name: "Specific users", exact: true }));
            await activate(dialog.getByRole("combobox", { name: "Selected users", exact: true }));
            const audience = page.getByRole("dialog", { name: "Select users", exact: true });
            const person = audience.getByRole("checkbox").first();
            await activate(person);
            await expect(person).toBeChecked();
            await rotate(person);
            await expect(person).toBeChecked();
            result.checks.push({
              label: "nested audience editor",
              geometry: await containment(page),
            });
            await page.screenshot({ path: path.join(output, `${name}-nested.png`) });
            await activate(audience.getByRole("button", { name: "Save", exact: true }));
            await expect(audience).toBeHidden();
            await expect(
              dialog.getByRole("combobox", { name: "Selected users", exact: true }),
            ).toHaveValue("@person1");
            await expect(message).toHaveValue("Tablet rotation draft");
            await activate(dialog.getByRole("button", { name: "Discard", exact: true }));
            await expect(dialog).toBeHidden();
            await expect(
              page.getByRole("button", { name: "Create an announcement", exact: true }),
            ).toBeFocused();
            await activate(page.getByRole("link", { name: "Accounts", exact: true }));
            const invite = page.getByRole("button", { name: "Invite a user", exact: true });
            await activate(invite);
            const invitation = page.getByRole("dialog", { name: "Invite a user", exact: true });
            const email = invitation.getByRole("textbox", {
              name: "Enter e-mail address",
              exact: true,
            });
            await email.fill("tablet-review@example.test");
            result.checks.push({
              label: "Accounts invitation draft/focus rotation and cancel return",
              geometry: await rotate(email),
            });
            await activate(invitation.getByRole("button", { name: "Cancel", exact: true }));
            await expect(invitation).toBeHidden();
            await expect(invite).toBeFocused();
          } else {
            await activate(page.getByRole("button", { name: "New coverage", exact: true }));
            await expect(
              page.getByRole("heading", { name: "New Coverage", exact: true }),
            ).toBeVisible();
            await activate(page.getByRole("button", { name: "Year", exact: true }));
            await activate(
              page.getByRole("button", { name: /New visits \(past year\) in 2026: 1/ }),
            );
            const visits = page.getByRole("dialog", { name: /New visits \(past year\) in 2026/ });
            const search = visits.getByRole("searchbox");
            await search.fill("Journey");
            result.checks.push({
              label: "New Coverage grouped detail/search rotation",
              geometry: await rotate(search),
            });
            await activate(visits.getByRole("button", { name: "Journey Road", exact: true }));
            await expect(page.getByRole("link", { name: "Map", exact: true })).toHaveAttribute(
              "aria-current",
              "page",
            );
            await expect(page.locator(".maplibregl-canvas")).toBeVisible();
            await expect.poll(() => page.evaluate(() => window.__m11Maps?.length ?? 0)).toBe(1);
            await expect
              .poll(() => page.evaluate(() => window.__m11Maps[0].isStyleLoaded()))
              .toBe(true);
            await expect
              .poll(() =>
                page.evaluate(() =>
                  Boolean(window.__m11Maps[0].getLayer("private-workout-coverage-highlight")),
                ),
              )
              .toBe(true);
            await expect
              .poll(() => page.evaluate(() => window.__m11Maps[0].isMoving()))
              .toBe(false);
            await page.screenshot({ path: path.join(output, `${name}-map.png`) });
            result.checks.push({
              label: "New Coverage entity handoff reaches the real Map renderer",
            });
            const controls = page.getByRole("complementary", { name: "Map controls", exact: true });
            const rail = page.getByRole("button", {
              name: "Preview Workout Routes navigation",
              exact: true,
            });
            if ((await controls.getAttribute("data-open")) === "false") await activate(rail);
            await activate(controls.getByRole("button", { name: "Routes", exact: true }));
            const routeChecks = controls.locator('.map-filter-options input[type="checkbox"]');
            await expect(routeChecks).toHaveCount(2);
            await activate(routeChecks.nth(1));
            await expect(routeChecks.nth(1)).not.toBeChecked();
            await activate(controls.locator(".map-route-focus").first());
            await expect(
              page.getByRole("button", { name: "Hold to isolate selected route", exact: true }),
            ).toBeVisible();
            await expect
              .poll(() => page.evaluate(() => window.__m11Maps[0].isMoving()))
              .toBe(false);
            await activate(controls.getByRole("button", { name: "Select base map", exact: true }));
            await activate(page.getByRole("menuitem", { name: "Road", exact: true }));
            await expect
              .poll(() => page.evaluate(() => window.__m11Maps[0].isStyleLoaded()))
              .toBe(true);
            const mapState = () =>
              page.evaluate(() => {
                const m = window.__m11Maps[0];
                return {
                  center: m.getCenter().toArray(),
                  zoom: m.getZoom(),
                  bearing: m.getBearing(),
                  pitch: m.getPitch(),
                  maps: window.__m11Maps.length,
                  checked: [
                    ...document.querySelectorAll('.map-filter-options input[type="checkbox"]'),
                  ].map((input) => input.checked),
                  mode: document.querySelector(
                    '.map-page .map-mode-controls button[aria-pressed="true"]',
                  )?.textContent,
                  baseMap: document.querySelector('[aria-label="Select base map"] strong')
                    ?.textContent,
                  focused: document
                    .querySelector(".map-route-list li.is-focused")
                    ?.getAttribute("data-workout-id"),
                };
              });
            const before = await mapState();
            assert.deepEqual(before.checked, [true, false]);
            assert.equal(before.mode, "Routes");
            assert.equal(before.baseMap, "Road");
            assert.ok(before.focused);
            if (
              touch &&
              (await controls.getAttribute("data-pinned")) === "false" &&
              (await controls.getAttribute("data-open")) === "true"
            ) {
              await activate(page.getByRole("link", { name: "Stats", exact: true }));
              await expect(page.getByRole("link", { name: "Map", exact: true })).toHaveAttribute(
                "aria-current",
                "page",
              );
              await expect(controls).toHaveAttribute("data-open", "false");
              result.checks.push({
                label: "Map preview outside tab touch dismisses without navigating",
              });
            }
            await activate(page.getByRole("link", { name: "Stats", exact: true }));
            await expect(
              page
                .getByRole("group", { name: "Show new visits by" })
                .getByRole("button", { name: "Year", exact: true }),
            ).toHaveAttribute("aria-pressed", "true");
            await activate(page.getByRole("link", { name: "Map", exact: true }));
            assert.deepEqual(await mapState(), before);
            await page.setViewportSize({ width: viewport.height, height: viewport.width });
            await page.setViewportSize(viewport);
            assert.deepEqual(await mapState(), before);
            result.checks.push({
              label:
                "Map camera, checked routes, base map and mode retained through tab return and rotation",
              camera: before,
            });
            if ((await controls.getAttribute("data-open")) === "false") await activate(rail);
            await activate(controls.getByRole("button", { name: "Coverage", exact: true }));
            if ((await controls.getAttribute("data-pinned")) === "false")
              await page.locator(".map-stage").tap({ position: { x: profile.width - 90, y: 30 } });
            await activate(page.getByRole("button", { name: "Coverage by road...", exact: true }));
            const roads = page.getByRole("dialog", { name: "Road Coverage", exact: true });
            await expect(
              roads.getByRole("button", { name: "Journey Road", exact: true }),
            ).toBeVisible();
            const roadSearch = roads.getByRole("searchbox");
            await roadSearch.fill("Journey");
            result.checks.push({
              label: "Road Coverage detail/search rotation",
              geometry: await rotate(roadSearch),
            });
            await activate(roads.getByRole("button", { name: "Journey Road", exact: true }));
            await expect(roads).toBeHidden();
            await expect(page.locator(".maplibregl-canvas")).toBeVisible();
            await expect
              .poll(() =>
                page.evaluate(() =>
                  Boolean(window.__m11Maps[0].getLayer("private-workout-coverage-highlight")),
                ),
              )
              .toBe(true);
            result.checks.push({ label: "Road Coverage selection returns to Map" });
          }
          await containment(page);
          await writeFile(
            path.join(output, `${name}-accessibility.md`),
            await page.locator("body").ariaSnapshot(),
          );
          assert.deepEqual(result.errors, []);
          result.passed = true;
        } catch (error) {
          result.passed = false;
          result.error = String(error);
          result.mapFailure = await page.evaluate(() => {
            const m = window.__m11Maps?.[0];
            return m
              ? {
                  layers: m.getStyle().layers?.map((l) => l.id),
                  sources: Object.keys(m.getStyle().sources),
                  moving: m.isMoving(),
                  status: document.querySelector('.map-stage [role="status"]')?.textContent,
                }
              : undefined;
          });
          await page.screenshot({ path: path.join(output, `${name}-failure.png`), fullPage: true });
          await writeFile(
            path.join(output, `${name}-failure.txt`),
            await page.locator("body").innerText(),
          );
          console.error(`${name}: ${error}`);
        } finally {
          await context.close();
          console.log(
            JSON.stringify({ name, passed: result.passed, checks: result.checks.length }),
          );
          await writeFile(
            path.join(output, "results.json"),
            JSON.stringify(results, null, 2) + "\n",
          );
        }
      }
    }
} finally {
  await browser.close();
}
assert.ok(results.length && results.every((r) => r.passed), `Journey failures; see ${output}`);
