import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, expect as playwrightExpect } from "@playwright/test";
import ts from "typescript";
import { build } from "./browser-fixture.mjs";
const expect = playwrightExpect.configure({ timeout: 15000 });

const root = fileURLToPath(new URL("../../", import.meta.url)),
  base = process.env.UI_BASE_URL ?? "https://ftux.example.test",
  output = process.env.UI_ACCEPTANCE_OUTPUT ?? path.join(root, "test-results/ftux"),
  local = process.env.UI_DIST_FIXTURE !== "0";
async function fixture(file, start, end, names) {
  const text = await readFile(path.join(root, file), "utf8");
  return new Function(
    ts.transpileModule(text.slice(text.indexOf(start), text.indexOf(end)) + `;return {${names}};`, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText,
  )();
}
const app = await fixture(
    "src/App.test.tsx",
    "const session =",
    "function json(",
    "session,profile,preferences,publicConfig,emptySummary,workoutsWithOne",
  ),
  sync = await fixture(
    "src/user/data-sync/DataSync.test.tsx",
    "const SOURCE_A =",
    "async function advanceSyncTimers(",
    "snapshot",
  );
const built = await build({
  stdin: {
    resolveDir: root,
    loader: "tsx",
    contents: `
import React from 'react'; import {createRoot} from 'react-dom/client';
import {ComboButton} from './src/common/components/ComboButton'; import './src/common/styles.css';
document.documentElement.dataset.theme=localStorage.getItem('workouts-explorer.theme')||'dark';
createRoot(document.getElementById('root')).render(<main style={{padding:'40px'}}>
{[['Synchronize this account','Upload files',false],['Post','Save as draft',true],['Go','An intentionally much longer action label',true],['Post','Save as draft',false]].map(([label,alternate,neighbor],index)=><div key={index} data-case={index} style={{display:'flex',justifyContent:'center',gap:'16px',margin:'50px 0',fontSize:index===3?'22px':undefined}}>
{neighbor&&<button className="secondary" style={{width:'112px'}}>Discard</button>}
<ComboButton label={label} value="main" menuLabel={'Options '+index} alternatives={[{label:alternate,value:'alternate'}]} onAction={()=>{}} />
</div>)}</main>);`,
  },
  bundle: true,
  write: false,
  platform: "browser",
  format: "iife",
  jsx: "automatic",
  loader: { ".woff2": "dataurl" },
  outdir: "fixture",
  logLevel: "silent",
});
const comboJS = built.outputFiles.find((f) => f.path.endsWith(".js")).text,
  comboCSS = built.outputFiles.find((f) => f.path.endsWith(".css")).text;
const comboHTML = `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>${comboCSS}</style><div id="root"></div><script>${comboJS.replace(/<\/script/gi, "<\\/script")}</script>`;
assert.ok(process.env.PLAYWRIGHT_WS, "Use the designated Playwright server");
await mkdir(output, { recursive: true });
const browser = await chromium.connect(process.env.PLAYWRIGHT_WS),
  results = [];
const today = new Date().toISOString().slice(0, 10),
  month = today.slice(0, 7) + "-01";
try {
  for (const viewport of [
    { width: 834, height: 1124 },
    { width: 1124, height: 834 },
    { width: 1440, height: 2200 },
  ]) {
    if (
      process.env.UI_FTUX_VIEWPORT &&
      process.env.UI_FTUX_VIEWPORT !== `${viewport.width}x${viewport.height}`
    )
      continue;
    for (const theme of ["light", "dark"].filter(
      (value) => !process.env.UI_FTUX_THEME || value === process.env.UI_FTUX_THEME,
    ))
      for (const pageSize of [10, 25].filter(
        (value) =>
          !process.env.UI_FTUX_PAGE_SIZE || String(value) === process.env.UI_FTUX_PAGE_SIZE,
      )) {
        const name = `${viewport.width}x${viewport.height}-${theme}-${pageSize}`,
          context = await browser.newContext({
            viewport,
            hasTouch: viewport.width !== 1440,
            isMobile: viewport.width !== 1440,
            colorScheme: theme,
            deviceScaleFactor: Number(process.env.UI_ACCEPTANCE_DPR ?? 1),
            reducedMotion: "reduce",
            ignoreHTTPSErrors: process.env.UI_ACCEPTANCE_IGNORE_HTTPS_ERRORS === "1",
          }),
          page = await context.newPage(),
          errors = [],
          writes = [];
        page.on("pageerror", (e) => errors.push(String(e)));
        const assetFailures = [];
        page.on("console", (message) => {
          if (message.type() === "error") assetFailures.push({ console: message.text() });
        });
        const diagnostics = await context.newCDPSession(page);
        await diagnostics.send("Network.enable");
        diagnostics.on("Network.loadingFailed", (event) => assetFailures.push({ network: event }));
        page.on("requestfailed", (request) =>
          assetFailures.push({ url: request.url(), error: request.failure()?.errorText }),
        );
        page.on("response", (response) => {
          if (response.status() >= 400 && !new URL(response.url()).pathname.startsWith("/api/"))
            assetFailures.push({ url: response.url(), status: response.status() });
        });
        await context.addInitScript((theme) => {
          localStorage.setItem("workouts-explorer.theme", theme);
          localStorage.setItem("workouts:navigation-pane:collapsed", "false");
          const send = XMLHttpRequest.prototype.send;
          XMLHttpRequest.prototype.send = function (body) {
            if (body instanceof File) {
              const upload = this.upload;
              setTimeout(
                () =>
                  upload.dispatchEvent(
                    new ProgressEvent("progress", {
                      lengthComputable: true,
                      loaded: body.size / 2,
                      total: body.size,
                    }),
                  ),
                30,
              );
            }
            return send.call(this, body);
          };
        }, theme);
        let connected = false,
          count = 0,
          uploads = true,
          scopeSequence = 0;
        let uploadSession,
          activeTransfers = 0,
          peakTransfers = 0,
          holdTransfers = false,
          holdFrom = 0;
        let networkLost = false;
        let storageBusy = process.env.UI_UPLOAD_ISOLATED_ERROR === "1";
        let geometryCapacityBusy = process.env.UI_UPLOAD_ROW_GEOMETRY === "1";
        const uploadAttempts = new Map();
        const retryReservations = new Map();
        let sessionExpired = false;
        const registrationBodies = [];
        let cancelFailuresLeft = 0,
          cancelCalls = 0;
        const admissionReads = new Map();
        let manifestReads = 0;
        const scopes = new Map();
        await context.route("**/*", async (route) => {
          const req = route.request(),
            url = new URL(req.url()),
            p = url.pathname;
          const json = (body, status = 200) =>
            route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
          if (p.startsWith("/api/")) {
            if (networkLost) return route.abort("internetdisconnected");
            if (p.startsWith("/api/uploads")) {
              if (p.endsWith("/heartbeat") && sessionExpired)
                return json(
                  {
                    detail:
                      process.env.UI_UPLOAD_INVALID_SESSION === "1"
                        ? "requestId already belongs to a different upload manifest"
                        : "Upload session expired",
                  },
                  409,
                );
              if (req.method() === "GET" && p.includes("/files/")) {
                const file = uploadSession.files.find((file) => p.endsWith(file.id));
                admissionReads.set(file.ordinal, (admissionReads.get(file.ordinal) ?? 0) + 1);
                return json(file);
              }
              if (req.method() === "GET") manifestReads++;
              if (req.method() !== "GET")
                assert.equal(req.headers()["x-csrf-token"], app.session.csrfToken);
              if (p === "/api/uploads") {
                if (process.env.UI_UPLOAD_START_RETRY === "1") {
                  registrationBodies.push(req.postDataJSON());
                  if (registrationBodies.length <= 2)
                    return json(
                      {
                        detail:
                          registrationBodies.length === 1
                            ? "invalid upload manifest"
                            : "requestId already belongs to a different upload manifest",
                      },
                      400,
                    );
                  await new Promise((resolve) => setTimeout(resolve, 500));
                }
                uploadAttempts.clear();
                retryReservations.clear();
                admissionReads.clear();
                manifestReads = 0;
                const manifest = req.postDataJSON();
                uploadSession = {
                  id: "A".repeat(32),
                  state: "receiving",
                  maxConcurrentUploads:
                    process.env.UI_UPLOAD_SESSION_EXPIRED === "1" ||
                    process.env.UI_UPLOAD_ROW_GEOMETRY === "1"
                      ? 3
                      : process.env.UI_UPLOAD_ISOLATED_ERROR === "1" ||
                          process.env.UI_UPLOAD_RETRY_WAVE === "1"
                        ? 5
                        : 2,
                  maxRetriesPerFile: 1,
                  ...(process.env.UI_UPLOAD_OFFLINE_EXPIRY === "1"
                    ? {
                        abandonedTTLSeconds: 8,
                        serverTime: new Date().toISOString(),
                        expiresAt: new Date(Date.now() + 8000).toISOString(),
                      }
                    : {}),
                  files: manifest.files.map((file, index) => ({
                    id: (index + 1).toString(16).toUpperCase().padStart(32, "0"),
                    batchId: "B".repeat(32),
                    ordinal: index + 1,
                    name: file.name,
                    bytes: file.bytes,
                    format: "health-auto-export-json",
                    receivedBytes: 0,
                    transferState: "pending",
                    processingState: "pending",
                  })),
                };
                return json(uploadSession, 201);
              }
              if (req.method() === "PUT") {
                assert.equal(req.headers()["content-type"], "application/octet-stream");
                const file = uploadSession.files.find((file) => p.endsWith("/" + file.id));
                uploadAttempts.set(file.ordinal, (uploadAttempts.get(file.ordinal) ?? 0) + 1);
                if (
                  (storageBusy && file.ordinal === 8) ||
                  (process.env.UI_UPLOAD_SESSION_EXPIRED === "1" && file.ordinal === 4) ||
                  (geometryCapacityBusy && file.ordinal === 4)
                )
                  return json(
                    {
                      title: "Too Many Requests",
                      detail: "scratch storage is busy; waiting for processing to free space",
                    },
                    429,
                  );
                if (retryReservations.has(file.ordinal))
                  assert.equal(
                    req.headers()["x-upload-retry-id"],
                    retryReservations.get(file.ordinal),
                  );
                file.transferState = "receiving";
                activeTransfers++;
                peakTransfers = Math.max(peakTransfers, activeTransfers);
                try {
                  if (
                    (process.env.UI_UPLOAD_ISOLATED_ERROR === "1" &&
                      file.ordinal === 1 &&
                      (uploadAttempts.get(1) === 1 ||
                        process.env.UI_UPLOAD_RETRY_EXHAUSTED === "1")) ||
                    (process.env.UI_UPLOAD_ROW_GEOMETRY === "1" && file.ordinal === 2)
                  ) {
                    file.transferState = retryReservations.has(file.ordinal) ? "failed" : "pending";
                    file.retryAvailable = !retryReservations.has(file.ordinal);
                    file.failure = "A single file connection was interrupted.";
                    if (
                      process.env.UI_UPLOAD_ADMISSION_STALL === "1" &&
                      !retryReservations.has(file.ordinal)
                    ) {
                      while (!retryReservations.has(file.ordinal))
                        await new Promise((resolve) => setTimeout(resolve, 50));
                    }
                    return await route.abort("connectionreset");
                  }
                  while (
                    holdTransfers &&
                    file.ordinal >= holdFrom &&
                    !networkLost &&
                    uploadSession.state === "receiving"
                  )
                    await new Promise((resolve) => setTimeout(resolve, 50));
                  if (networkLost) {
                    file.transferState = retryReservations.has(file.ordinal) ? "failed" : "pending";
                    file.retryAvailable = !retryReservations.has(file.ordinal);
                    file.failure =
                      process.env.UI_UPLOAD_RETRY_WAVE === "1"
                        ? "The file could not be transferred. Upload it again to retry."
                        : "The file transfer was interrupted by a lost connection.";
                    try {
                      return await route.abort("internetdisconnected");
                    } catch {
                      return;
                    }
                  }
                  await new Promise((resolve) => setTimeout(resolve, 180));
                  file.transferState = uploadSession.state === "canceled" ? "canceled" : "accepted";
                  file.receivedBytes = file.bytes;
                  if (
                    uploadSession.files.every((file) =>
                      ["accepted", "failed", "canceled"].includes(file.transferState),
                    )
                  )
                    uploadSession.state = "finished";
                  try {
                    return await json(file);
                  } catch {
                    return;
                  }
                } finally {
                  activeTransfers--;
                }
              }
              if (p.endsWith("/interruption")) {
                const file = uploadSession.files.find((file) => p.includes(file.id));
                if (file.transferState === "pending") {
                  file.retryAvailable = !retryReservations.has(file.ordinal);
                  if (!req.postDataJSON().allowRetry || !file.retryAvailable)
                    file.transferState = "failed";
                }
                return json(file);
              }
              if (p.endsWith("/retry")) {
                const file = uploadSession.files.find((file) => p.includes(file.id));
                const id = req.postDataJSON().requestId;
                if (retryReservations.has(file.ordinal))
                  assert.equal(id, retryReservations.get(file.ordinal));
                retryReservations.set(file.ordinal, id);
                file.retryAvailable = false;
                return json(file);
              }
              if (p.endsWith("/cancellation")) {
                cancelCalls++;
                if (cancelFailuresLeft > 0) {
                  cancelFailuresLeft--;
                  return json(
                    { detail: "requestId already belongs to a different upload manifest" },
                    503,
                  );
                }
                uploadSession.state = "canceled";
                await new Promise((resolve) => setTimeout(resolve, 150));
                return json(uploadSession);
              }
              return json(uploadSession);
            }
            if (req.method() !== "GET") {
              writes.push(p);
              assert.ok(
                (req.method() === "POST" && p === "/api/stats/report-scopes") ||
                  (req.method() === "DELETE" && p.startsWith("/api/stats/report-scopes/")),
                `Unexpected mutation ${req.method()} ${p}`,
              );
              if (req.method() === "DELETE") return route.fulfill({ status: 204 });
              const scope = {
                id: String(++scopeSequence).padStart(32, "0"),
                dataGeneration: 7,
                coverageDisplayPolicy: "coverage-display-identity-v1",
                coverageDisplayRevision: 1,
                expiresAt: new Date(Date.now() + 1800000).toISOString(),
                range: { startDate: today.slice(0, 7) + "-01", endDate: today, timezone: "UTC" },
              };
              scopes.set(scope.id, scope);
              return json(scope, 201);
            }
            if (p.endsWith("/avatar")) return route.fulfill({ status: 204 });
            if (p === "/api/config")
              return json({
                ...app.publicConfig,
                features: { ...app.publicConfig.features, fileUploads: uploads },
              });
            if (p === "/api/session") return json(app.session);
            if (p === "/api/admin/session") return json({}, 401);
            if (p === "/api/me") return json({ ...app.profile, fullName: "demo user" });
            if (p === "/api/me/preferences")
              return json({ ...app.preferences, theme, pageSize, dateRange: "last-30-days" });
            if (p === "/api/announcements") return json({ items: [] });
            if (p === "/api/summary") {
              const totals = count
                ? {
                    ...app.emptySummary.totals,
                    count,
                    distance: { value: "6", unit: "km" },
                    distanceCount: 2,
                    energy: { value: "600", unit: "kcal" },
                    energyCount: 2,
                  }
                : app.emptySummary.totals;
              return json({
                ...app.emptySummary,
                totals,
                byType: count ? [{ type: app.workoutsWithOne.items[0].type, totals }] : [],
              });
            }
            if (p === "/api/workouts")
              return json({
                ...app.workoutsWithOne,
                items: Array.from({ length: count }, (_, i) => ({
                  ...app.workoutsWithOne.items[0],
                  id: String(i + 1).padStart(32, "A"),
                  calories: i < 2 ? { value: String((i + 1) * 200), unit: "kcal" } : null,
                  distance: i < 2 ? { value: "3", unit: "km" } : null,
                })),
                pagination: { page: 1, pageSize, totalItems: count, totalPages: count ? 1 : 0 },
              });
            if (p === "/api/data-sync")
              return json({
                ...sync.snapshot,
                schedule: {
                  ...sync.snapshot.schedule,
                  enabled: false,
                  sourceCount: 0,
                  nextRunAt: null,
                },
                sources: connected
                  ? [
                      {
                        ...sync.snapshot.sources[1],
                        freshness: { lastNewExportDate: "2026-12-13", staleSince: "2026-12-16" },
                      },
                    ]
                  : [],
                notifications: connected
                  ? [{ ...sync.snapshot.notifications[0], sourceId: sync.snapshot.sources[1].id }]
                  : [],
              });
            if (p === "/api/sources") return json({ items: [] });
            if (p === "/api/jobs")
              return json({
                items: [],
                pagination: { page: 1, pageSize, totalItems: 0, totalPages: 0 },
              });
            if (p === "/api/stats/consistency")
              return json({
                range: app.emptySummary.range,
                groupBy: "week",
                firstWeekday: "monday",
                undatedWorkoutCount: 0,
                buckets: [],
              });
            if (p.endsWith("/new-coverage")) {
              await new Promise((resolve) => setTimeout(resolve, 250));
              return json({
                scope: scopes.get(p.split("/")[4]),
                groupBy: url.searchParams.get("groupBy") ?? "month",
                items: [
                  {
                    bucketStart: month,
                    allTime: 0,
                    pastYear: 0,
                  },
                ],
                pagination: { page: 1, pageSize, totalItems: 1, totalPages: 1 },
              });
            }
            throw Error(`Unhandled ${req.method()} ${p}`);
          }
          if (p === "/combo.html")
            return route.fulfill({ contentType: "text/html", body: comboHTML });
          if (!local) return route.fulfill({ response: await route.fetch() });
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
        const result = { name, checks: [] };
        const summaryFrame = async () => {
          await page.evaluate(() => document.fonts.ready);
          await expect(page.locator(".workout-log-viewport .table-viewport")).toBeVisible();
          await expect
            .poll(() =>
              page
                .locator(".workout-log-viewport .table-viewport")
                .evaluate((e) => parseFloat(e.style.getPropertyValue("--table-viewport-height"))),
            )
            .toBeGreaterThan(50);
          return page.locator(".workout-log-viewport .table-viewport").evaluate((node) => {
            const rect = node.getBoundingClientRect(),
              message = node
                .querySelector(".table-viewport-message > span")
                ?.getBoundingClientRect(),
              top = parseFloat(node.style.getPropertyValue("--table-viewport-header")),
              bottom = parseFloat(node.style.getPropertyValue("--table-viewport-bottom"));
            const pager = [
              ...document.querySelectorAll('nav[aria-label="Workout pages"]'),
            ][0]?.getBoundingClientRect();
            return {
              height: rect.height,
              preferred: Number(node.style.getPropertyValue("--table-viewport-rows")),
              row: parseFloat(node.style.getPropertyValue("--table-viewport-row-height")),
              header: top,
              bottom,
              centerGap: message
                ? message.y + message.height / 2 - (rect.y + top + (rect.height - top - bottom) / 2)
                : null,
              pagerBottom: pager?.bottom,
              viewport: document.documentElement.clientHeight,
            };
          });
        };
        const picker = async (button) => {
          const event = page.waitForEvent("filechooser");
          await button.click();
          const chooser = await event;
          assert.equal(chooser.isMultiple(), true);
          await chooser.setFiles([
            {
              name: "HealthAutoExport-2026-12-16.json",
              mimeType: "application/json",
              buffer: Buffer.from("{}"),
            },
            { name: "other.json", mimeType: "application/json", buffer: Buffer.from("{}") },
          ]);
          assert.equal(writes.filter((p) => !p.startsWith("/api/stats/report-scopes")).length, 0);
          await expect(page.locator("input[type=file]")).toHaveValue("");
          await expect(page.getByRole("alert")).toContainText(
            "One or more upload files do not have a recognized filename pattern.",
          );
        };
        try {
          await page.goto(base + "/");
          await expect(page.locator(".workout-log-viewport")).toContainText(
            "No workouts in this date range.",
          );
          const empty = await summaryFrame();
          assert.equal(empty.preferred, pageSize === 10 ? 10 : 25);
          assert.ok(Math.abs(empty.centerGap) < 1, JSON.stringify(empty));
          assert.ok(
            empty.pagerBottom && empty.pagerBottom <= empty.viewport - 8,
            JSON.stringify(empty),
          );
          if (viewport.height === 2200)
            assert.ok(
              Math.abs(empty.height - (empty.header + empty.row * empty.preferred + empty.bottom)) <
                3,
              JSON.stringify(empty),
            );
          await expect(page.locator(".avatar-visual > span")).toHaveText("D");
          const distance = page.getByRole("button", { name: /Distance.*By workout type/ }),
            energy = page.getByRole("button", { name: /Energy.*By workout type/ });
          for (const heading of ["Range totals", "Range averages"]) {
            await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
            await expect(distance.locator("strong")).toHaveText("0 mi");
            await expect(energy.locator("strong")).toHaveText("0 kcal");
            await distance.click();
          }
          result.checks.push({ label: "empty-range totals and averages retain zero measurements" });
          await page.screenshot({ path: path.join(output, name + "-empty.png") });
          count = 3;
          await page.reload();
          await expect(
            page.locator(".workout-log-viewport [data-table-scroll] tbody tr"),
          ).toHaveCount(3);
          const small = await summaryFrame();
          await expect(energy.locator("strong")).toHaveText("600 kcal");
          await energy.click();
          await expect(
            page.getByRole("heading", { name: "Range averages", exact: true }),
          ).toBeVisible();
          await expect(energy.locator("strong")).toHaveText("300 kcal");
          result.checks.push({
            label: "mixed recorded/missing energy averages 200 and 400 to 300 kcal",
          });
          assert.ok(Math.abs(small.height - empty.height) < 2, JSON.stringify({ empty, small }));
          result.checks.push({
            label: "empty/small Workout log reservation and centered feedback",
            empty,
            small,
          });
          await page.getByRole("link", { name: "Stats", exact: true }).click();
          await page.getByRole("heading", { name: "Consistency", exact: true }).waitFor();
          await expect(page.locator(".consistency-report")).toContainText(
            "No workouts in this date range.",
          );
          await page.getByRole("button", { name: "New coverage", exact: true }).click();
          await expect(page.locator(".new-coverage-report .table-viewport-message")).toContainText(
            "Loading new coverage...",
          );
          assert.equal(await page.locator(".new-coverage-report .table-state-row").count(), 0);
          await expect(page.locator(".stats-table tbody")).toContainText(
            new Intl.DateTimeFormat("en-US", {
              month: "long",
              year: "numeric",
              timeZone: "UTC",
            }).format(new Date(month + "T00:00:00Z")),
          );
          result.checks.push({
            label: "Consistency empty copy and standard New Coverage loading overlay",
          });
          await page.getByRole("link", { name: "Data Sync", exact: true }).click();
          const manual = page.getByRole("region", { name: "Start a sync", exact: true });
          await expect(manual).toContainText("Configure a data source or upload files directly.");
          const guidanceSpacing = await manual.evaluate((panel) => {
            const frame = panel.querySelector(".sync-source-guidance").getBoundingClientRect(),
              heading = panel.querySelector(".sync-card-heading").getBoundingClientRect(),
              button = panel.querySelector("form > .primary").getBoundingClientRect(),
              box = panel.getBoundingClientRect(),
              style = getComputedStyle(panel);
            return {
              expected: parseFloat(style.paddingBottom),
              top: frame.top - heading.bottom,
              bottom: button.top - frame.bottom,
              panelBottom: box.bottom - parseFloat(style.borderBottomWidth) - button.bottom,
            };
          });
          for (const key of ["top", "bottom", "panelBottom"])
            assert.ok(
              Math.abs(guidanceSpacing[key] - guidanceSpacing.expected) < 1,
              JSON.stringify(guidanceSpacing),
            );
          result.checks.push({
            label: "guidance uses standard panel spacing",
            geometry: guidanceSpacing,
          });
          await expect(manual.getByRole("group", { name: "Sources", exact: true })).toHaveCount(0);
          const cards = await page
            .locator(".sync-operational-grid > .sync-card")
            .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()));
          if (Math.abs(cards[0].top - cards[1].top) < 1) {
            assert.ok(Math.abs(cards[0].width - cards[1].width) < 1, JSON.stringify(cards));
            assert.ok(Math.abs(cards[0].bottom - cards[1].bottom) < 1, JSON.stringify(cards));
          }
          result.checks.push({
            label: "empty side-by-side panels share width and bottom edge",
            cards,
          });
          await expect(manual.getByRole("group", { name: "Scope", exact: true })).toHaveCount(0);
          await manual.getByRole("button", { name: "data source", exact: true }).click();
          const sources = page.getByRole("dialog", { name: "Data Sources", exact: true });
          await expect(sources).toBeVisible();
          await expect(sources).toContainText("No data sources configured.");
          await sources.getByRole("button", { name: "Close Data Sources" }).click();
          await picker(manual.getByRole("button", { name: "Upload files", exact: true }));
          await expect(page.getByText("No tasks have been run.", { exact: true })).toBeVisible();
          await page.getByRole("button", { name: "Filter by status" }).click();
          await page.getByRole("menuitemradio", { name: "Failed", exact: true }).click();
          await expect(
            page.getByText("No tasks match your filters.", { exact: true }),
          ).toBeVisible();
          result.checks.push({
            label: "source guidance, real file chooser, no mutations/results and task filter copy",
          });
          connected = true;
          await page.reload();
          await expect(manual.getByRole("group", { name: "Scope", exact: true })).toBeVisible();
          const freshness = page.locator(".freshness-list article");
          await expect(freshness.getByText("Stale", { exact: true })).toBeVisible();
          await expect(freshness.locator("dl")).toContainText("Dec 13, 2026");
          await expect(freshness.locator("p")).toHaveCount(0);
          await expect(
            page.getByText(
              "No new export has been discovered for Watch archive since Dec 13, 2026.",
              { exact: true },
            ),
          ).toBeVisible();
          await expect(page.locator(".sync-notification strong")).toHaveText(
            "No recent workout data.",
          );
          await expect(
            page.getByText("Reminded until a later review.", { exact: true }),
          ).toHaveCount(0);
          await page.screenshot({ path: path.join(output, name + "-stale-source.png") });
          result.checks.push({
            label: "stale source retains date and top notice without redundant panel prose",
          });
          const comboHeight = await manual.locator(".combo-button").evaluate((node) => ({
            root: node.getBoundingClientRect().height,
            parts: [...node.querySelectorAll("button")].map(
              (button) => button.getBoundingClientRect().height,
            ),
          }));
          assert.ok(
            Math.abs(comboHeight.root - 48) < 1 &&
              comboHeight.parts.every((value) => Math.abs(value - 48) < 1),
            JSON.stringify(comboHeight),
          );
          await manual.getByRole("button", { name: "Manual sync options" }).click();
          await picker(page.getByRole("menuitem", { name: "Upload files", exact: true }));
          await expect(
            manual.getByRole("button", { name: "Start sync", exact: true }),
          ).toBeVisible();
          if (process.env.UI_UPLOAD_ISOLATED_ERROR === "1") {
            holdTransfers = true;
            holdFrom = 2;
            await manual.getByRole("button", { name: "Manual sync options" }).click();
            const choice = page.waitForEvent("filechooser");
            await page.getByRole("menuitem", { name: "Upload files", exact: true }).click();
            await (
              await choice
            ).setFiles(
              Array.from({ length: 8 }, (_, i) => ({
                name: `HealthAutoExport-2026-12-${String(17 - i).padStart(2, "0")}.json`,
                mimeType: "application/json",
                buffer: Buffer.from('{"data":{"workouts":[]}}'),
              })),
            );
            const dialog = page.getByRole("dialog", { name: "Upload workout data" });
            await expect(dialog).toBeVisible();
            const exhausted = process.env.UI_UPLOAD_RETRY_EXHAUSTED === "1";
            if (process.env.UI_UPLOAD_ADMISSION_STALL === "1") {
              const admitting = dialog.locator('[data-upload-row="0"] .upload-file-status-help');
              await expect(admitting.getByRole("img")).toHaveAccessibleName(
                "Waiting for transfer admission",
              );
              await expect(dialog.locator('[data-upload-row="0"] .upload-file-bar')).toHaveCount(0);
              await admitting.hover();
              await expect(page.getByRole("tooltip")).toHaveText(
                "Waiting for server to admit transfer",
              );
              await page.screenshot({ path: path.join(output, name + "-admission-wait.png") });
              await expect.poll(() => uploadAttempts.get(1), { timeout: 40_000 }).toBe(2);
              assert.ok(
                admissionReads.get(1) <= 18,
                JSON.stringify(Object.fromEntries(admissionReads)),
              );
              assert.equal(manifestReads, 0);
            }
            await expect(dialog.locator(".upload-file-row .upload-state-icon--failed")).toHaveCount(
              exhausted ? 1 : 0,
            );
            await expect.poll(() => activeTransfers).toBe(5);
            await expect(
              dialog.locator(".upload-file-row .upload-state-icon--running"),
            ).toHaveCount(5);
            await expect(
              dialog.locator(".upload-file-row .upload-state-icon--interrupted"),
            ).toHaveCount(0);
            await expect.poll(() => uploadAttempts.get(1)).toBe(2);
            await page.screenshot({ path: path.join(output, name + "-isolated-error-peers.png") });
            holdTransfers = false;
            await expect(
              dialog.getByText(
                "Waiting for temporary processing storage to become available on the server...",
              ),
            ).toBeVisible();
            await expect(
              dialog.locator('.upload-file-row[data-upload-row="7"] .upload-file-bar'),
            ).toHaveCount(0);
            const storageWait = dialog.locator('[data-upload-row="7"] .upload-file-status-help');
            await expect(storageWait.locator(".upload-state-icon--waiting")).toHaveCount(1);
            assert.equal(
              await storageWait.evaluate((node) => getComputedStyle(node).cursor),
              "help",
            );
            assert.equal(
              await storageWait
                .locator(".upload-state-icon")
                .evaluate((node) => getComputedStyle(node).animationName),
              "upload-status-spin",
            );
            await storageWait.hover();
            await expect(page.getByRole("tooltip")).toHaveText(
              "Waiting for storage to become available",
            );
            await page.screenshot({ path: path.join(output, name + "-capacity-wait.png") });
            storageBusy = false;
            await expect(dialog.getByRole("button", { name: "Done", exact: true })).toBeEnabled({
              timeout: 15_000,
            });
            await expect(dialog.getByRole("status")).toContainText(
              `${exhausted ? 7 : 8} of 8 files transferred`,
            );
            await expect(dialog.locator(".upload-file-row .upload-state-icon--failed")).toHaveCount(
              exhausted ? 1 : 0,
            );
            for (const [ordinal, count] of uploadAttempts)
              if (ordinal !== 8) assert.equal(count, ordinal === 1 ? 2 : 1);
            assert.equal(retryReservations.size, 1);
            await dialog.getByRole("button", { name: "Done", exact: true }).click();
            result.checks.push({
              label:
                "Single transfer error preserves healthy concurrent peers; storage rejection stays a capacity wait",
              uploadAttempts: Object.fromEntries(uploadAttempts),
              admissionReads: Object.fromEntries(admissionReads),
              manifestReads,
            });
          }
          if (process.env.UI_UPLOAD_NETWORK_RECOVERY === "1") {
            holdTransfers = true;
            holdFrom = 2;
            await manual.getByRole("button", { name: "Manual sync options" }).click();
            const choice = page.waitForEvent("filechooser");
            await page.getByRole("menuitem", { name: "Upload files", exact: true }).click();
            await (
              await choice
            ).setFiles(
              Array.from({ length: 6 }, (_, i) => ({
                name: `HealthAutoExport-2026-12-${String(17 - i).padStart(2, "0")}.json`,
                mimeType: "application/json",
                buffer: Buffer.from('{"data":{"workouts":[]}}'),
              })),
            );
            const dialog = page.getByRole("dialog", { name: "Upload workout data" });
            await expect(dialog).toBeVisible();
            await expect.poll(() => activeTransfers).toBe(2);
            await expect(dialog.getByRole("status")).toContainText("1 of 6 files transferred");
            if (process.env.UI_UPLOAD_SESSION_EXPIRED === "1") {
              await expect(
                dialog.locator('[data-upload-row="3"] .upload-state-icon--waiting'),
              ).toHaveCount(1);
              await expect(
                dialog.getByText(
                  "Waiting for temporary processing storage to become available on the server...",
                ),
              ).toBeVisible();
            }
            networkLost = true;
            await context.setOffline(true);
            await expect(
              dialog.getByText(
                "Network connection lost. Uploads are paused while the app tries to reconnect...",
              ),
            ).toBeVisible();
            const pausedHelp = dialog.locator('[data-upload-row="1"] .upload-file-status-help');
            await pausedHelp.hover();
            await expect(page.getByRole("tooltip")).toHaveText(
              "Transfer interrupted | Waiting to reconnect",
            );
            const noticeSpacing = await dialog.evaluate((node) => {
              const progress = node
                .querySelector(".upload-transfer-progress")
                .getBoundingClientRect();
              const notice = node
                .querySelector(".upload-dialog-body > .sync-feedback")
                .getBoundingClientRect();
              const table = node.querySelector(".table-viewport").getBoundingClientRect();
              return { top: notice.top - progress.bottom, bottom: table.top - notice.bottom };
            });
            assert.ok(
              Math.abs(noticeSpacing.top - noticeSpacing.bottom) < 1,
              JSON.stringify(noticeSpacing),
            );
            assert.ok(Math.abs(noticeSpacing.top - 16) < 1, JSON.stringify(noticeSpacing));
            await expect(
              dialog.getByRole("img", { name: "Transferring", exact: true }),
            ).toHaveCount(0);
            await page.screenshot({ path: path.join(output, name + "-upload-offline.png") });
            const outageMs = Number(process.env.UI_UPLOAD_OUTAGE_MS ?? 2000);
            await new Promise((resolve) => setTimeout(resolve, outageMs));
            await expect(
              dialog.getByRole("img", { name: "Transferring", exact: true }),
            ).toHaveCount(0);
            assert.equal(
              uploadAttempts.size,
              process.env.UI_UPLOAD_SESSION_EXPIRED === "1" ? 4 : 3,
            );
            if (process.env.UI_UPLOAD_OFFLINE_EXPIRY === "1") {
              await expect(dialog.getByRole("alert")).toHaveText(
                "Upload session expired. Select the files again to start a new upload.",
              );
              await expect(dialog.getByRole("button", { name: "Done", exact: true })).toBeEnabled();
              await expect(
                dialog.locator(".upload-file-row .upload-state-icon--failed"),
              ).toHaveCount(process.env.UI_UPLOAD_SESSION_EXPIRED === "1" ? 3 : 2);
              await expect(dialog.getByText(/Network connection lost/)).toHaveCount(0);
              await page.screenshot({
                path: path.join(output, name + "-offline-estimated-expiry.png"),
              });
            }
            sessionExpired = process.env.UI_UPLOAD_SESSION_EXPIRED === "1";
            if (sessionExpired) {
              uploadSession.state =
                process.env.UI_UPLOAD_INVALID_SESSION === "1" ? "canceled" : "abandoned";
              uploadSession.serverTime = new Date().toISOString();
              for (const file of uploadSession.files)
                if (file.transferState !== "accepted") file.transferState = "canceled";
            } else if (process.env.UI_UPLOAD_OFFLINE_EXPIRY === "1") {
              uploadSession.abandonedTTLSeconds = 60;
              uploadSession.serverTime = new Date().toISOString();
              uploadSession.expiresAt = new Date(Date.now() + 60_000).toISOString();
            }
            networkLost = false;
            holdTransfers = false;
            await context.setOffline(false);
            if (sessionExpired) {
              const notice = dialog.getByRole("alert");
              await expect(notice).toHaveText(
                process.env.UI_UPLOAD_INVALID_SESSION === "1"
                  ? "Invalid upload session. Select the files again to start a new upload."
                  : "Upload session expired. Select the files again to start a new upload.",
              );
              await expect(notice).toHaveClass(/upload-terminal-error/);
              const frame = await notice.evaluate((node) => {
                const sample = document.createElement("span");
                sample.style.color = "var(--error)";
                node.append(sample);
                const style = getComputedStyle(node),
                  error = getComputedStyle(sample).color;
                const result = {
                  border: style.borderTopColor,
                  error,
                  top: parseFloat(style.borderTopWidth),
                  left: parseFloat(style.borderLeftWidth),
                };
                sample.remove();
                return result;
              });
              assert.equal(frame.border, frame.error);
              assert.equal(frame.top, 1);
              assert.equal(frame.left, 4);
              await expect(
                dialog.locator(".upload-file-row .upload-state-icon--failed"),
              ).toHaveCount(3);
              await expect(
                dialog.locator(".upload-file-row .upload-state-icon--completed"),
              ).toHaveCount(1);
              await expect(
                dialog.locator(
                  ".upload-state-icon--interrupted,.upload-state-icon--waiting,.upload-state-icon--running,.upload-state-icon--admitting,.upload-file-bar",
                ),
              ).toHaveCount(0);
              for (const index of [1, 2, 3]) {
                const help = dialog.locator(
                  `[data-upload-row="${index}"] .upload-file-status-help`,
                );
                assert.equal(await help.evaluate((node) => getComputedStyle(node).cursor), "help");
                await help.hover();
                await expect(page.getByRole("tooltip")).toHaveText("Transfer interrupted");
                await expect(help.locator(".upload-state-icon--failed path")).toHaveAttribute(
                  "fill",
                  "#fff",
                );
              }
              assert.equal(retryReservations.size, 0);
              await page.screenshot({ path: path.join(output, name + "-upload-expired.png") });
              await dialog.getByRole("button", { name: "Done", exact: true }).click();
              result.checks.push({
                label:
                  "Server-confirmed terminal expiry uses a red frame and failed interrupted/storage-waiting rows",
                frame,
              });
            } else {
              await expect(dialog.getByRole("button", { name: "Done", exact: true })).toBeEnabled({
                timeout: 20_000,
              });
              await expect(dialog.getByRole("status")).toContainText("6 of 6 files transferred");
              await expect(
                dialog.locator(".upload-file-row .upload-state-icon--failed"),
              ).toHaveCount(0);
              assert.equal(uploadAttempts.size, 6);
              for (const [ordinal, count] of uploadAttempts)
                assert.equal(count, ordinal === 2 || ordinal === 3 ? 2 : 1);
              assert.equal(retryReservations.size, 2);
              await page.screenshot({ path: path.join(output, name + "-upload-recovered.png") });
              await dialog.getByRole("button", { name: "Done", exact: true }).click();
              result.checks.push({
                label:
                  "Interrupted transfers reconcile and queued files continue after network recovery",
                noticeSpacing,
                outageMs,
                uploadAttempts: Object.fromEntries(uploadAttempts),
              });
            }
          }
          if (process.env.UI_UPLOAD_START_RETRY === "1") {
            const select = async () => {
              await manual.getByRole("button", { name: "Manual sync options" }).click();
              const chooser = page.waitForEvent("filechooser");
              await page.getByRole("menuitem", { name: "Upload files", exact: true }).click();
              await (
                await chooser
              ).setFiles(
                Array.from({ length: 3 }, (_, i) => ({
                  name: `HealthAutoExport-2026-12-${17 - i}.json`,
                  mimeType: "application/json",
                  buffer: Buffer.from('{"data":{"workouts":[]}}'),
                })),
              );
            };
            networkLost = true;
            await context.setOffline(true);
            await select();
            let dialog = page.getByRole("dialog", { name: "Upload workout data" });
            const failed = async () => {
              const notice = dialog.getByRole("alert");
              await expect(notice).toHaveText("Upload could not be started. Please try again.");
              await expect(notice).toHaveClass(/sync-feedback/);
              await expect(
                dialog.getByRole("button", { name: "Cancel", exact: true }),
              ).not.toHaveClass(/danger-button/);
              await expect(
                dialog.getByRole("button", { name: "Retry", exact: true }),
              ).toBeEnabled();
              const widths = await dialog
                .locator(".dialog-actions button")
                .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().width));
              assert.equal(widths.length, 2);
              assert.ok(Math.abs(widths[0] - widths[1]) < 0.5, JSON.stringify(widths));
              await expect(
                dialog.getByText(
                  /invalid upload manifest|requestId already|Network connection lost/,
                ),
              ).toHaveCount(0);
            };
            await failed();
            assert.equal(registrationBodies.length, 0);
            await dialog.getByRole("button", { name: "Retry", exact: true }).click();
            await failed();
            assert.equal(registrationBodies.length, 0);
            await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
            await expect(dialog).toHaveCount(0);
            assert.equal(cancelCalls, 0);
            networkLost = false;
            await context.setOffline(false);
            holdTransfers = true;
            holdFrom = 1;
            await select();
            dialog = page.getByRole("dialog", { name: "Upload workout data" });
            await failed();
            await dialog.getByRole("button", { name: "Retry", exact: true }).click();
            await failed();
            assert.equal(registrationBodies.length, 2);
            await page.screenshot({ path: path.join(output, name + "-registration-retry.png") });
            await dialog.getByRole("button", { name: "Retry", exact: true }).click();
            await expect(dialog.getByRole("button", { name: "Retry", exact: true })).toBeDisabled();
            await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toHaveClass(
              /danger-button/,
            );
            await expect.poll(() => activeTransfers).toBe(2);
            assert.equal(registrationBodies.length, 3);
            assert.ok(
              registrationBodies.every(
                (body) => JSON.stringify(body) === JSON.stringify(registrationBodies[0]),
              ),
            );
            cancelFailuresLeft = 2;
            await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
            await expect(dialog.getByRole("alert")).toHaveText(
              "Cancellation was not acknowledged. Please try again.",
            );
            await expect(dialog.getByRole("alert")).toHaveClass(/sync-feedback/);
            await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeEnabled();
            await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
            await expect(dialog.getByRole("button", { name: "Done", exact: true })).toBeEnabled();
            await expect(dialog.getByRole("alert")).toHaveText(
              "Cancellation was not acknowledged. Please try again.",
            );
            await expect(dialog.getByRole("alert")).toHaveClass(/upload-terminal-error/);
            assert.equal(cancelCalls, 2);
            await page.screenshot({
              path: path.join(output, name + "-cancel-retries-exhausted.png"),
            });
            await dialog.getByRole("button", { name: "Done", exact: true }).click();
            await expect(dialog).toHaveCount(0);
            holdTransfers = false;
            uploadSession.state = "canceled";
            await expect.poll(() => activeTransfers).toBe(0);
            result.checks.push({
              label:
                "Offline startup is locally dismissible; technical registration errors stay friendly; equal-width Retry uses the same manifest; cancellation stops after two attempts",
              registrations: registrationBodies.length,
              cancelCalls,
            });
          }
          if (process.env.UI_UPLOAD_RETRY_WAVE === "1") {
            holdTransfers = true;
            holdFrom = 11;
            await manual.getByRole("button", { name: "Manual sync options" }).click();
            const chooser = page.waitForEvent("filechooser");
            await page.getByRole("menuitem", { name: "Upload files", exact: true }).click();
            await (
              await chooser
            ).setFiles(
              Array.from({ length: 25 }, (_, i) => ({
                name: `HealthAutoExport-${new Date(Date.UTC(2026, 11, 17 - i)).toISOString().slice(0, 10)}.json`,
                mimeType: "application/json",
                buffer: Buffer.from('{"data":{"workouts":[]}}'),
              })),
            );
            const dialog = page.getByRole("dialog", { name: "Upload workout data" });
            await expect(dialog.getByRole("status")).toContainText("10 of 25 files transferred");
            await expect(
              dialog.locator(".upload-file-row .upload-state-icon--running"),
            ).toHaveCount(5);
            for (let outage = 0; outage < 2; outage++) {
              networkLost = true;
              await context.setOffline(true);
              await expect(
                dialog.locator(".upload-file-row .upload-state-icon--interrupted"),
              ).toHaveCount(5);
              await page.waitForTimeout(250);
              if (outage === 1) {
                const help = dialog.locator('[data-upload-row="14"] .upload-file-status-help');
                await help.click();
                await expect(page.getByRole("tooltip")).toHaveText(
                  "Transfer interrupted | Waiting to reconnect",
                );
              }
              networkLost = false;
              await context.setOffline(false);
              if (outage === 0) {
                await expect
                  .poll(() => Array.from({ length: 5 }, (_, i) => uploadAttempts.get(i + 11)))
                  .toEqual([2, 2, 2, 2, 2]);
                await expect(
                  dialog.locator(".upload-file-row .upload-state-icon--running"),
                ).toHaveCount(5);
              }
            }
            await expect(dialog.locator(".upload-file-row .upload-state-icon--failed")).toHaveCount(
              5,
            );
            await expect(
              dialog.locator('[data-upload-row="19"] .upload-state-icon--running'),
            ).toHaveCount(1);
            await page.waitForTimeout(700);
            const followed = await dialog.evaluate((node) => {
              const scroll = node.querySelector("[data-table-scroll]"),
                frame = node.querySelector(".table-viewport"),
                row = node.querySelector('[data-upload-row="19"]');
              return {
                scrollTop: scroll.scrollTop,
                highest: 20,
                row: row.getBoundingClientRect().toJSON(),
                bottom: scroll.getBoundingClientRect().top + scroll.clientTop + scroll.clientHeight,
                preview: parseFloat(
                  getComputedStyle(frame).getPropertyValue("--table-viewport-preview-height"),
                ),
                states: [...node.querySelectorAll(".upload-file-row")]
                  .slice(10, 20)
                  .map((row) => row.querySelector(".upload-state-icon")?.className),
              };
            });
            assert.ok(
              followed.row.bottom <= followed.bottom - followed.preview + 1,
              JSON.stringify(followed),
            );
            await dialog.locator('[data-upload-row="10"] .upload-file-status-help').hover();
            await expect(page.getByRole("tooltip")).toHaveText(
              "Transfer failed | Upload again to retry",
            );
            await page.screenshot({ path: path.join(output, name + "-retry-wave-follow.png") });
            result.checks.push({
              label:
                "Two brief outages exhaust five retries, then tooltip activation preserves whole-row following of the highest next-wave ordinal",
              followed,
            });
            holdTransfers = false;
            await expect(dialog.getByRole("button", { name: "Done", exact: true })).toBeEnabled();
            await expect(dialog.getByRole("status")).toContainText("20 of 25 files transferred");
            await dialog.getByRole("button", { name: "Done", exact: true }).click();
          }
          if (process.env.UI_UPLOAD_ROW_GEOMETRY === "1") {
            holdTransfers = true;
            holdFrom = 11;
            await manual.getByRole("button", { name: "Manual sync options" }).click();
            const chooser = page.waitForEvent("filechooser");
            await page.getByRole("menuitem", { name: "Upload files", exact: true }).click();
            await (
              await chooser
            ).setFiles(
              Array.from({ length: 14 }, (_, i) => ({
                name: `HealthAutoExport-${new Date(Date.UTC(2026, 11, 17 - i)).toISOString().slice(0, 10)}.json`,
                mimeType: "application/json",
                buffer: Buffer.from('{"data":{"workouts":[]}}'),
              })),
            );
            const dialog = page.getByRole("dialog", { name: "Upload workout data" });
            await expect(dialog.getByRole("status")).toContainText("8 of 14 files transferred");
            await expect(
              dialog.locator(".upload-file-row .upload-state-icon--running"),
            ).toHaveCount(2);
            const measure = async (label) => {
              await page.waitForTimeout(700);
              const geometry = await dialog.evaluate((node) => {
                const frame = node.querySelector(".table-viewport"),
                  scroll = frame.querySelector("[data-table-scroll]");
                const rows = [...node.querySelectorAll(".upload-file-table tbody tr")].map(
                  (row) => {
                    const box = row.getBoundingClientRect(),
                      icon = row.querySelector(".upload-state-icon"),
                      glyph = icon.getBoundingClientRect();
                    return {
                      ordinal: Number(row.dataset.uploadRow) + 1,
                      state: icon.className,
                      height: box.height,
                      top: box.top,
                      bottom: box.bottom,
                      centerOffset: (glyph.top + glyph.bottom - box.top - box.bottom) / 2,
                      iconLayoutHeight: parseFloat(getComputedStyle(icon).height),
                      tooltipHeight: row
                        .querySelector(".upload-file-status-help")
                        ?.parentElement.getBoundingClientRect().height,
                    };
                  },
                );
                const highest = rows
                  .filter((row) => /--(running|admitting|waiting|interrupted)/.test(row.state))
                  .at(-1);
                return {
                  rows,
                  highest,
                  fitted: Number(
                    getComputedStyle(frame).getPropertyValue("--table-viewport-fitted-rows"),
                  ),
                  rowHeight: parseFloat(
                    getComputedStyle(frame).getPropertyValue("--table-viewport-row-height"),
                  ),
                  preview: parseFloat(
                    getComputedStyle(frame).getPropertyValue("--table-viewport-preview-height"),
                  ),
                  scrollTop: scroll.scrollTop,
                  bottom:
                    scroll.getBoundingClientRect().top + scroll.clientTop + scroll.clientHeight,
                };
              });
              const baseline = geometry.rows.find((row) => row.state.includes("--completed"));
              assert.ok(
                geometry.rows.every((row) => Math.abs(row.height - baseline.height) < 0.5),
                JSON.stringify(geometry),
              );
              assert.ok(
                geometry.rows.every((row) => Math.abs(row.centerOffset) < 1),
                JSON.stringify(geometry),
              );
              assert.ok(
                Math.abs(geometry.rowHeight - baseline.height) < 0.5,
                JSON.stringify(geometry),
              );
              assert.equal(geometry.highest.ordinal, 12);
              assert.ok(
                geometry.highest.bottom <= geometry.bottom - geometry.preview + 1,
                JSON.stringify(geometry),
              );
              result.checks.push({ label, geometry });
            };
            await measure(
              "Mixed completed, failed, receiving, capacity-waiting and pending rows retain standard geometry and whole-row auto-follow",
            );
            await page.screenshot({
              path: path.join(output, name + "-upload-mixed-status-rows.png"),
            });
            networkLost = true;
            await context.setOffline(true);
            await expect(
              dialog.locator(".upload-file-row .upload-state-icon--interrupted"),
            ).toHaveCount(2);
            await measure(
              "Paused help icons retain standard geometry and keep the highest started row wholly visible",
            );
            await page.screenshot({
              path: path.join(output, name + "-upload-paused-status-rows.png"),
            });
            const reconnectFeedback = [];
            await dialog.evaluate((node) => {
              window.uploadFeedback = [];
              window.uploadFeedbackObserver = new MutationObserver(() =>
                window.uploadFeedback.push(
                  [...node.querySelectorAll(".upload-dialog-body > .sync-feedback")].map((notice) =>
                    notice.textContent.trim(),
                  ),
                ),
              );
              window.uploadFeedbackObserver.observe(node.querySelector(".upload-dialog-body"), {
                subtree: true,
                childList: true,
                characterData: true,
              });
            });
            networkLost = false;
            holdTransfers = false;
            geometryCapacityBusy = false;
            await context.setOffline(false);
            await expect(dialog.getByRole("button", { name: "Done", exact: true })).toBeEnabled();
            await expect(dialog.getByRole("status")).toContainText("13 of 14 files transferred");
            reconnectFeedback.push(
              ...(await page.evaluate(() => {
                window.uploadFeedbackObserver.disconnect();
                return window.uploadFeedback;
              })),
            );
            assert.ok(
              reconnectFeedback.every(
                (notices) =>
                  notices.length <= 1 &&
                  !notices.some((text) => text.includes("Checking the connection")),
              ),
              JSON.stringify(reconnectFeedback),
            );
            result.checks.push({
              label: "Reconnect feedback never stacks or flashes an internal receipt-check notice",
              reconnectFeedback,
            });
            await page.screenshot({ path: path.join(output, name + "-upload-row-geometry.png") });
            await dialog.getByRole("button", { name: "Done", exact: true }).click();
          }
          if (process.env.UI_UPLOAD_ACCEPTANCE === "1") {
            const selectValid = async (count = 3) => {
              await manual.getByRole("button", { name: "Manual sync options" }).click();
              const chooser = page.waitForEvent("filechooser");
              await page.getByRole("menuitem", { name: "Upload files", exact: true }).click();
              await (
                await chooser
              ).setFiles(
                Array.from({ length: count }, (_, index) =>
                  new Date(Date.UTC(2026, 11, 17 - index)).toISOString().slice(0, 10),
                ).map((date, index) => ({
                  name: `HealthAutoExport-${date}.json`,
                  mimeType: "application/json",
                  buffer: Buffer.from(
                    '{"data":{"workouts":[]}}'.padEnd([24, 2048, 999][index % 3], " "),
                  ),
                })),
              );
            };
            holdTransfers = true;
            peakTransfers = 0;
            await selectValid();
            const dialog = page.getByRole("dialog", { name: "Upload workout data" });
            await expect(dialog).toBeVisible();
            await expect.poll(() => activeTransfers).toBe(2);
            await expect(dialog.locator(".dialog-heading button")).toHaveCount(0);
            await expect(
              dialog.getByRole("columnheader", { name: "File", exact: true }),
            ).toBeVisible();
            await expect(dialog.locator(".upload-file-table tbody tr")).toHaveCount(3);
            await expect(dialog.locator(".upload-file-bar")).toHaveCount(2);
            await expect(dialog.locator('[data-upload-row="2"] svg')).toHaveCount(0);
            assert.deepEqual(await dialog.getByRole("columnheader").allTextContents(), [
              "File",
              "Name",
              "Size",
              "Format",
            ]);
            const cancelWidth = await dialog
              .getByRole("button", { name: "Cancel", exact: true })
              .evaluate((node) => node.getBoundingClientRect().width);
            const actionInsets = await dialog.evaluate((node) => {
              const actions = node.querySelector(".dialog-actions"),
                button = actions.querySelector("button"),
                a = actions.getBoundingClientRect(),
                b = button.getBoundingClientRect(),
                style = getComputedStyle(actions);
              return {
                top: b.top - a.top - parseFloat(style.borderTopWidth),
                bottom: a.bottom - b.bottom,
                right: a.right - b.right,
              };
            });
            assert.ok(
              Math.abs(actionInsets.top - actionInsets.right) < 1 &&
                actionInsets.bottom >= actionInsets.right - 1,
              JSON.stringify(actionInsets),
            );
            const geometry = await dialog.evaluate((node) => {
              const table = node.querySelector(".upload-file-table"),
                row = table.querySelector("tbody tr"),
                cells = [...row.cells],
                heads = [...table.querySelectorAll("th")];
              const frame = node.querySelector(".table-viewport"),
                name = cells[1].querySelector(".upload-file-name"),
                bar = cells[1].querySelector(".upload-file-bar");
              const n = name.getBoundingClientRect(),
                b = bar.getBoundingClientRect();
              const textBox = (element) => {
                const range = document.createRange();
                range.selectNodeContents(element);
                return range.getBoundingClientRect().toJSON();
              };
              return {
                width: node.getBoundingClientRect().width,
                rem: parseFloat(getComputedStyle(document.documentElement).fontSize),
                viewport: innerWidth,
                outlined: getComputedStyle(frame, "::after").borderTopWidth,
                headers: heads.map((head, i) => ({
                  align: getComputedStyle(head).textAlign,
                  padding: getComputedStyle(head).paddingLeft,
                  cellPadding: getComputedStyle(cells[i]).paddingLeft,
                  header: head.getBoundingClientRect().toJSON(),
                  cell: cells[i].getBoundingClientRect().toJSON(),
                })),
                sizeAlign: getComputedStyle(cells[2]).textAlign,
                sizeHeaderAlign: getComputedStyle(heads[2]).textAlign,
                fileAlign: getComputedStyle(cells[0]).textAlign,
                gap: getComputedStyle(cells[0].querySelector(".upload-file-ordinal")).columnGap,
                progressInName: bar.closest("td") === cells[1],
                sizeBars: cells[2].querySelectorAll(".upload-file-bar").length,
                barColor: getComputedStyle(bar.firstElementChild).backgroundColor,
                barBorder: getComputedStyle(bar).borderTopColor,
                barHeight: b.height,
                rowHeight: row.getBoundingClientRect().height,
                margins: [n.left - b.left, n.top - b.top, b.bottom - n.bottom],
                baseline: [
                  textBox(name).bottom,
                  textBox(cells[2].querySelector(".upload-size-value")).bottom,
                  textBox(cells[3]).bottom,
                ],
                sizes: [...table.querySelectorAll("tbody tr")].map((row) => ({
                  lane: row.cells[2]
                    .querySelector(".table-value-lane")
                    .getBoundingClientRect()
                    .toJSON(),
                  value: textBox(row.cells[2].querySelector(".upload-size-value")),
                })),
                sizeInset:
                  cells[2].querySelector(".table-value-lane").getBoundingClientRect().left -
                  cells[2].getBoundingClientRect().left,
                widths: cells.map((cell) => cell.getBoundingClientRect().width),
                nameInset: n.left - cells[1].getBoundingClientRect().left,
                ellipsized: name.scrollWidth > name.clientWidth,
                tooltipEnabled:
                  name.closest(".tooltip-trigger")?.hasAttribute("aria-describedby") ?? false,
              };
            });
            assert.ok(
              Math.abs(geometry.width - Math.min(40 * geometry.rem, geometry.viewport - 32)) < 1,
              JSON.stringify(geometry),
            );
            assert.equal(geometry.outlined, "1px");
            assert.equal(geometry.sizeAlign, "left");
            assert.equal(geometry.sizeHeaderAlign, "left");
            assert.equal(geometry.fileAlign, "left");
            assert.equal(geometry.gap, "8px");
            assert.equal(geometry.barColor, "rgb(72, 61, 139)");
            assert.equal(geometry.barBorder, geometry.barColor);
            assert.ok(geometry.progressInName && geometry.sizeBars === 0);
            assert.ok(geometry.barHeight < geometry.rowHeight - 2, JSON.stringify(geometry));
            assert.ok(
              Math.abs(geometry.margins[0] - 8) < 1 &&
                Math.abs(geometry.margins[1] - 4) < 1 &&
                Math.abs(geometry.margins[2] - 4) < 1,
              JSON.stringify(geometry),
            );
            for (const [index, pair] of geometry.headers.entries()) {
              assert.equal(pair.align, "left");
              assert.equal(
                parseFloat(pair.padding),
                parseFloat(pair.cellPadding) + (index === 1 ? 4 : 0),
              );
              assert.ok(Math.abs(pair.header.left - pair.cell.left) < 1);
            }
            assert.ok(
              Math.max(...geometry.baseline) - Math.min(...geometry.baseline) < 1.1,
              JSON.stringify(geometry),
            );
            assert.ok(
              Math.max(...geometry.sizes.map((size) => size.value.right)) -
                Math.min(...geometry.sizes.map((size) => size.value.right)) <
                1,
              JSON.stringify(geometry),
            );
            assert.ok(Math.abs(geometry.sizeInset - 12) < 1, JSON.stringify(geometry));
            assert.ok(Math.abs(geometry.nameInset - 16) < 1, JSON.stringify(geometry));
            for (const [index, rem] of [
              [0, 5],
              [2, 5.5],
              [3, 11],
            ])
              assert.ok(
                Math.abs(geometry.widths[index] - rem * geometry.rem) < 1,
                JSON.stringify(geometry),
              );
            assert.equal(geometry.tooltipEnabled, geometry.ellipsized, JSON.stringify(geometry));
            result.checks.push({
              label:
                "upload refinement: 40rem frame, left-anchored right-aligned value lanes, exact tracks, filename baseline/inset and overflow-only help",
              geometry,
            });
            await page.keyboard.press("Escape");
            await expect(dialog).toBeVisible();
            await page.screenshot({ path: path.join(output, name + "-upload-progress.png") });
            holdTransfers = false;
            await expect(dialog.getByRole("button", { name: "Done", exact: true })).toBeVisible();
            await expect(dialog.getByRole("status")).toContainText("3 of 3 files transferred");
            const doneWidth = await dialog
              .getByRole("button", { name: "Done", exact: true })
              .evaluate((node) => node.getBoundingClientRect().width);
            assert.ok(
              Math.abs(cancelWidth - doneWidth) < 1,
              JSON.stringify({ cancelWidth, doneWidth }),
            );
            assert.ok(
              (
                await dialog
                  .locator(".upload-state-icon--completed path")
                  .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("stroke")))
              ).every((stroke) => stroke === "#fff"),
            );
            await page.screenshot({ path: path.join(output, name + "-upload-done.png") });
            await page.setViewportSize({ width: 390, height: 844 });
            const filename = dialog.locator(".table-cell-value.upload-file-name").first();
            await expect
              .poll(() => filename.evaluate((node) => node.scrollWidth > node.clientWidth))
              .toBe(true);
            await expect
              .poll(() =>
                filename.evaluate(
                  (node) =>
                    node.closest(".tooltip-trigger")?.hasAttribute("aria-describedby") ?? false,
                ),
              )
              .toBe(true);
            await filename.hover();
            await expect(
              page
                .locator(".tooltip-content--portal.is-open")
                .filter({ hasText: "HealthAutoExport-2026-12-17.json" }),
            ).toBeVisible();
            await page.mouse.move(0, 0);
            await page.setViewportSize(viewport);
            result.checks.push({
              label:
                "filename help enables only for actual ellipsis and follows responsive resizing",
            });
            assert.equal(peakTransfers, 2);
            await dialog.getByRole("button", { name: "Done", exact: true }).click();
            await expect(dialog).toHaveCount(0);
            holdTransfers = true;
            await selectValid();
            await expect(dialog).toBeVisible();
            await expect.poll(() => activeTransfers).toBe(2);
            await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
            await expect(dialog).toHaveCount(0);
            assert.equal(uploadSession.state, "canceled");
            await expect.poll(() => activeTransfers).toBe(0);
            await selectValid(14);
            await expect(dialog).toBeVisible();
            await expect.poll(() => activeTransfers).toBe(2);
            const rowFit = async () =>
              dialog.evaluate((node) => {
                const frame = node.querySelector(".table-viewport"),
                  scroll = frame.querySelector("[data-table-scroll]"),
                  rows = [...node.querySelectorAll(".upload-file-table tbody tr")];
                const fitted = Number(
                  getComputedStyle(frame).getPropertyValue("--table-viewport-fitted-rows"),
                );
                const bottom =
                  scroll.getBoundingClientRect().top + scroll.clientTop + scroll.clientHeight;
                const partial = rows[fitted],
                  range = document.createRange();
                range.selectNodeContents(partial.querySelector(".table-cell-value"));
                return {
                  fitted,
                  preview: parseFloat(
                    getComputedStyle(frame).getPropertyValue("--table-viewport-preview-height"),
                  ),
                  peek: bottom - partial.getBoundingClientRect().top,
                  textTop: range.getBoundingClientRect().top,
                  iconTop: partial.querySelector(".upload-state-icon").getBoundingClientRect().top,
                  bottom,
                  footerBottom: node.querySelector(".dialog-actions").getBoundingClientRect()
                    .bottom,
                  dialogBottom: node.getBoundingClientRect().bottom,
                  viewport: innerHeight,
                };
              });
            await expect.poll(async () => (await rowFit()).fitted).toBe(10);
            const tall = await rowFit();
            assert.ok(
              Math.abs(tall.preview - 8) < 0.1 && Math.abs(tall.peek - 8) < 1.5,
              JSON.stringify(tall),
            );
            assert.ok(
              tall.textTop >= tall.bottom && tall.iconTop >= tall.bottom,
              JSON.stringify(tall),
            );
            await page.setViewportSize({ width: viewport.width, height: 420 });
            await expect.poll(async () => (await rowFit()).fitted < 10).toBe(true);
            const short = await rowFit();
            assert.ok(
              Number.isInteger(short.fitted) &&
                short.fitted >= 1 &&
                short.footerBottom <= short.viewport &&
                short.footerBottom <= short.dialogBottom,
              JSON.stringify(short),
            );
            assert.ok(
              Math.abs(short.peek - 8) < 1.5 &&
                short.textTop >= short.bottom &&
                short.iconTop >= short.bottom,
              JSON.stringify(short),
            );
            await page.setViewportSize(viewport);
            result.checks.push({
              label:
                "ten whole upload rows plus text/icon-hidden next-row preview; short viewports fit whole rows and preserve footer",
              tall,
              short,
            });
            await expect.poll(async () => (await rowFit()).fitted).toBe(10);
            holdFrom = 11;
            await expect(dialog.locator('[data-upload-row="11"] .upload-file-bar')).toBeVisible();
            await expect
              .poll(() =>
                dialog
                  .locator('[data-upload-row="11"] .upload-file-bar > span')
                  .evaluate((node) => parseFloat(node.style.width)),
              )
              .toBeGreaterThanOrEqual(25);
            const snap = await dialog.evaluate((node) => {
              const frame = node.querySelector(".table-viewport"),
                scroll = frame.querySelector("[data-table-scroll]"),
                row = node.querySelector('[data-upload-row="11"]'),
                next = node.querySelector('[data-upload-row="12"]');
              const height = parseFloat(
                getComputedStyle(frame).getPropertyValue("--table-viewport-row-height"),
              );
              return {
                scroll: scroll.scrollTop,
                height,
                multiple: scroll.scrollTop / height,
                bottom: scroll.getBoundingClientRect().top + scroll.clientTop + scroll.clientHeight,
                rowBottom: row.getBoundingClientRect().bottom,
                nextTop: next.getBoundingClientRect().top,
              };
            });
            assert.ok(
              Math.abs(snap.multiple - Math.round(snap.multiple)) < 0.025 &&
                snap.rowBottom <= snap.bottom &&
                snap.nextTop < snap.bottom,
              JSON.stringify(snap),
            );
            result.checks.push({
              label:
                "25% fast-transfer threshold snaps the highest started row to a whole-row boundary with the following-row preview",
              snap,
            });
            holdFrom = 0;
            await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
            await expect(dialog).toHaveCount(0);
            holdTransfers = false;
            result.checks.push({
              label:
                "upload dialog, real XHR concurrency, durable receipts, Escape prevention, Done and acknowledged Cancel",
            });
          }
          uploads = false;
          await page.reload();
          await expect(
            manual.getByRole("button", { name: "Start sync", exact: true }),
          ).toBeVisible();
          await expect(manual.getByRole("button", { name: "Manual sync options" })).toHaveCount(0);
          result.checks.push({ label: "connected combo and disabled scratch gate" });
          await page.goto(base + "/combo.html");
          await page.evaluate(() => document.fonts.ready);
          for (let index = 0; index < 4; index++) {
            const initialWidth = await page
              .locator(`[data-case="${index}"] .combo-button`)
              .evaluate((node) => node.getBoundingClientRect().width);
            await page.getByRole("button", { name: "Options " + index, exact: true }).click();
            const menu = page.locator(".combo-button-menu");
            await expect(menu).toBeVisible();
            const g = await menu.evaluate((node, index) => {
              const row = document.querySelector('[data-case="' + index + '"]'),
                root = row.querySelector(".combo-button"),
                main = root.querySelector(".primary"),
                caret = root.querySelector(".combo-button-caret"),
                box = root.getBoundingClientRect(),
                m = node.getBoundingClientRect(),
                c = caret.getBoundingClientRect(),
                neighbor = root.previousElementSibling?.getBoundingClientRect(),
                range = document.createRange();
              range.selectNodeContents(main);
              const label = range.getBoundingClientRect(),
                css = getComputedStyle(main),
                option = getComputedStyle(node.querySelector('[role="menuitem"]'));
              return {
                root: box.toJSON(),
                menu: m.toJSON(),
                caret: c.toJSON(),
                neighbor: neighbor?.toJSON(),
                labelWidth: label.width,
                mainWidth: main.getBoundingClientRect().width,
                padding: parseFloat(css.paddingLeft) + parseFloat(css.paddingRight),
                primaryFont: [
                  css.fontFamily,
                  css.fontSize,
                  css.fontWeight,
                  css.fontStyle,
                  css.lineHeight,
                  css.letterSpacing,
                ],
                menuFont: [
                  option.fontFamily,
                  option.fontSize,
                  option.fontWeight,
                  option.fontStyle,
                  option.lineHeight,
                  option.letterSpacing,
                ],
                itemFits: [...node.querySelectorAll('[role="menuitem"]')].map((item) => {
                  const range = document.createRange();
                  range.selectNodeContents(item);
                  const style = getComputedStyle(item),
                    box = item.getBoundingClientRect(),
                    scale = node.offsetWidth
                      ? node.getBoundingClientRect().width / node.offsetWidth
                      : 1;
                  return (
                    range.getBoundingClientRect().width +
                      (parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)) * scale <=
                    box.width + 1
                  );
                }),
                lines: [...node.querySelectorAll("[role=menuitem]")].map((item) => {
                  const r = document.createRange();
                  r.selectNodeContents(item);
                  return r.getClientRects().length;
                }),
              };
            }, index);
            assert.ok(Math.abs(g.caret.width - 32) < 1);
            assert.ok(g.labelWidth + g.padding <= g.mainWidth + 1);
            assert.ok(Math.abs(g.menu.right - g.caret.right) < 1, JSON.stringify(g));
            assert.ok(Math.abs(g.menu.top - g.caret.bottom - 8) < 1, JSON.stringify(g));
            assert.ok(g.lines.every((n) => n === 1));
            assert.deepEqual(g.menuFont, g.primaryFont, JSON.stringify(g));
            assert.ok(g.itemFits.every(Boolean), JSON.stringify(g));
            if (index === 0) assert.ok(Math.abs(g.menu.left - g.root.left) < 1, JSON.stringify(g));
            if (index === 1)
              assert.ok(Math.abs(g.menu.left - g.neighbor.left) < 1, JSON.stringify(g));
            if (index === 2) assert.ok(g.menu.left < g.neighbor.left - 1, JSON.stringify(g));
            if (index === 3) {
              assert.ok(g.root.width > initialWidth + 1, JSON.stringify({ initialWidth, ...g }));
              assert.ok(
                Math.abs(g.menu.width - g.root.width) < 1 &&
                  Math.abs(g.menu.left - g.root.left) < 1,
                JSON.stringify(g),
              );
            }
            result.checks.push({ label: "combo alignment " + index, geometry: g });
            if (index === 3)
              await page.screenshot({ path: path.join(output, name + "-combo-expanded.png") });
            await page.keyboard.press("Escape");
            if (index === 3) {
              assert.ok(
                Math.abs(
                  (await page
                    .locator('[data-case="3"] .combo-button')
                    .evaluate((node) => node.getBoundingClientRect().width)) - g.root.width,
                ) < 1,
                "widened combo must not snap smaller on menu dismissal",
              );
            }
          }
          assert.deepEqual(errors, []);
          results.push(result);
          console.log(name + " passed");
        } catch (error) {
          await writeFile(
            path.join(output, name + "-asset-failures.json"),
            JSON.stringify({ assetFailures, errors }, null, 2),
          );
          await page.screenshot({ path: path.join(output, name + "-failure.png"), fullPage: true });
          await writeFile(
            path.join(output, name + "-failure.txt"),
            await page.locator("body").innerText(),
          );
          throw error;
        } finally {
          await context.close();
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
assert.ok(results.length > 0, "No matching FTUX viewport was selected");
