import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { chromium, expect as baseExpect } from "@playwright/test";
const expect = baseExpect.configure({ timeout: 15000 });
const root = fileURLToPath(new URL("../../", import.meta.url));
const base = process.env.UI_BASE_URL ?? "https://route-runs.example.test";
const output = process.env.UI_ACCEPTANCE_OUTPUT ?? path.join(root, "test-results/route-run-badges");
const local = process.env.UI_DIST_FIXTURE !== "0";
async function extract(file, start, end, names) {
  const text = await readFile(path.join(root, file), "utf8");
  return new Function(
    ts.transpileModule(text.slice(text.indexOf(start), text.indexOf(end)) + `;return {${names}};`, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText,
  )();
}
async function assertActionMenuAnchor(page, trigger) {
  const surface = await trigger.evaluate((node) => (node.closest("table") ? "table" : "card"));
  const menu = page.getByRole("menu");
  await expect(menu).toHaveAttribute("data-menu-surface", surface);
  await expect(menu).toHaveAttribute("data-align", "end");
  const horizontal = surface === "card" ? 0 : -1;
  await expect
    .poll(async () => {
      const popup = await menu.boundingBox();
      const button = await trigger.boundingBox();
      return Math.abs(popup.x + popup.width - button.x - button.width - horizontal);
    })
    .toBeLessThan(0.3);
  const geometry = await menu.evaluate((node) => ({
    side: node.dataset.side,
    translate: getComputedStyle(node).translate.split(/\s+/).map(parseFloat),
  }));
  assert.deepEqual(geometry.translate, [horizontal, geometry.side === "top" ? -5 : 5]);
}
const app = await extract(
  "src/App.test.tsx",
  "const session =",
  "function json(",
  "session,profile,preferences,publicConfig",
);
const sync = await extract(
  "src/user/data-sync/DataSync.test.tsx",
  "const SOURCE_A =",
  "async function advanceSyncTimers(",
  "snapshot,detail",
);
if (process.env.UI_SYNC_FRESHNESS_FIELDS === "1") {
  app.preferences.timezone = "America/Los_Angeles";
  app.preferences.clockFormat = "12h";
  app.preferences.dateFormat = "mm/dd/yyyy";
  sync.snapshot = {
    ...sync.snapshot,
    notifications: sync.snapshot.notifications.map((notification) => ({
      ...notification,
      sourceId: "B".repeat(32),
    })),
    schedule: { ...sync.snapshot.schedule, sourceCount: 2 },
    sources: [
      {
        ...sync.snapshot.sources[0],
        displayName: "Cloud exports",
        freshness: {
          lastSyncSucceededAt: "2026-12-21T13:02:00Z",
          lastSyncStartedAt: "2026-12-21T13:00:00Z",
          lastNewExportDiscoveredAt: "2026-12-19T13:02:37Z",
          lastNewExportDate: "2026-12-15",
        },
      },
      {
        ...sync.snapshot.sources[0],
        id: "B".repeat(32),
        displayName: "Backfill archive",
        freshness: {
          lastSyncSucceededAt: "2026-12-21T13:02:00Z",
          lastSyncStartedAt: "2026-12-21T13:00:00Z",
          lastNewExportDiscoveredAt: "2026-12-01T13:02:00Z",
          lastNewExportDate: "2026-11-29",
          staleSince: "2026-12-04",
        },
      },
      { ...sync.snapshot.sources[1], id: "C".repeat(32), displayName: "New source", freshness: {} },
    ],
  };
}
if (process.env.UI_STALE_DISCOVERY_NOTICE === "1") {
  app.preferences.timezone = "America/Los_Angeles";
  sync.snapshot.sources[0].freshness = {
    ...sync.snapshot.sources[0].freshness,
    lastNewExportDate: "2026-12-15",
    lastNewExportDiscoveredAt: "2026-12-19T13:02:37Z",
    staleSince: "2026-12-22",
  };
}
const id = "D".repeat(32);
const job = {
  ...sync.detail,
  id,
  operation: "coverage-update",
  trigger: "manual",
  status: "partially-succeeded",
  children: ["succeeded", "running", "failed"].map((status, index) => ({
    ...sync.detail,
    id: String(index + 1).repeat(32),
    status,
    operation: "coverage-update",
    trigger: "system",
    cancelRequested: index === 1,
    children: [],
    coverageRoute: {
      workoutId: String(index + 5).repeat(32),
      startedAt: "2026-12-17T08:00:00Z",
      localStartDate: "2026-12-17",
      workoutType: ["Outdoor Run", "Outdoor Cycling", "Walking"][index],
      resultOutcome: status === "succeeded" ? "applied" : undefined,
      durationMilliseconds: index === 0 ? 12296 : undefined,
      targetGenerations: [
        {
          regionId: "geofabrik:example-north",
          generation: 10,
          regionalGeneration: 2,
          latest: true,
        },
        {
          regionId: "geofabrik:example-south",
          generation: 9,
          regionalGeneration: 1,
          latest: false,
        },
      ].slice(0, index === 2 ? 1 : 2),
    },
  })),
};
assert.ok(process.env.PLAYWRIGHT_WS, "Use the designated Playwright server");
if (process.env.UI_ROUTE_WRAPPED_DATE === "1")
  job.children[0].coverageRoute.workoutType = "Outdoor wheelchair walking interval workout";
await mkdir(output, { recursive: true });
const browser = await chromium.connect(process.env.PLAYWRIGHT_WS),
  results = [];
try {
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 834, height: 1124 },
    { width: 1124, height: 834 },
    { width: 1440, height: 1000 },
  ].filter(
    (viewport) =>
      (!process.env.UI_IMPORT_COMPLETION || viewport.width === 834) &&
      (!process.env.UI_BADGE_VIEWPORT ||
        `${viewport.width}x${viewport.height}` === process.env.UI_BADGE_VIEWPORT),
  )) {
    for (const theme of ["light", "dark"].filter(
      (theme) => !process.env.UI_BADGE_THEME || theme === process.env.UI_BADGE_THEME,
    )) {
      const name = `${viewport.width}x${viewport.height}-${theme}`;
      const context = await browser.newContext({
          viewport,
          deviceScaleFactor: Number(process.env.UI_BADGE_DPR || 1),
          ignoreHTTPSErrors: process.env.UI_ACCEPTANCE_IGNORE_HTTPS_ERRORS === "1",
        }),
        page = await context.newPage();
      let dismissals = 0;
      let selectedJob = job;
      let historyJob;
      const historyReads = [];
      const windowRetries = [];
      let releaseDeletionCancel;
      let deletionCancelFailure = false;
      let deletionMessages = [];
      let holdSnapshot = process.env.UI_SYNC_LOADING_LAYOUT === "1",
        releaseSnapshot;
      const errors = [];
      page.on("pageerror", (error) => errors.push(String(error)));
      await context.route("**/*", async (route) => {
        const request = route.request(),
          url = new URL(request.url()),
          p = url.pathname;
        const json = (value, status = 200) =>
          route.fulfill({ status, contentType: "application/json", body: JSON.stringify(value) });
        if (p === "/api/session") return json(app.session);
        if (p === "/api/announcements") return json({ items: [] });
        if (p === "/api/config")
          return json({ ...app.publicConfig, pollingIntervalSeconds: 30, announcements: [] });
        if (p === "/api/me" || p === "/api/me/profile")
          return json({ ...app.profile, avatarUrl: undefined });
        if (p === "/api/me/avatar") return route.fulfill({ status: 404, body: "" });
        if (p === "/api/me/preferences") return json({ ...app.preferences, theme });
        if (p === "/api/me/preferences/initialization") return json({ ...app.preferences, theme });
        if (p === "/api/data-sync") {
          if (holdSnapshot)
            await new Promise((resolve) => {
              releaseSnapshot = resolve;
            });
          return json({
            ...sync.snapshot,
            notifications: [
              ...(process.env.UI_STALE_DISCOVERY_NOTICE === "1"
                ? [
                    {
                      ...sync.snapshot.notifications[0],
                      id: "9".repeat(32),
                      type: "source-stale",
                      subjectType: "source",
                      sourceId: sync.snapshot.sources[0].id,
                      jobId: undefined,
                      title: "No recent source data",
                      message: "No new export data has been found for this source recently.",
                    },
                  ]
                : []),
              {
                ...sync.snapshot.notifications[0],
                type: "ingest-terminal",
                subjectType: "job",
                sourceId: undefined,
                title: "Workout import completed.",
                message: "The data sync completed.",
                jobId: id,
              },
            ],
          });
        }
        if (p.endsWith("/dismissal")) {
          dismissals++;
          if (dismissals === 1) await new Promise((resolve) => setTimeout(resolve, 1800));
          return json({ title: "Service Unavailable" }, 503);
        }
        if (p === "/api/jobs") {
          historyReads.push(Date.now());
          return json({
            items: [historyJob ?? selectedJob],
            pagination: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
          });
        }
        if (p === "/api/jobs/" + id) return json(selectedJob);
        if (
          process.env.UI_DELETION_AUDIT === "1" &&
          selectedJob.operation === "workout-deletion" &&
          /\/(events|logs)$/.test(p)
        ) {
          const logs = p.endsWith("/logs");
          const messages = logs ? ["Deleted 10 workouts; 40 of 54 deleted."] : deletionMessages;
          return json({
            items: messages.map((message, index) => ({
              id: index + 1,
              jobId: id,
              severity: "info",
              code: logs ? "workout-deletion-batch" : "workout-deletion-summary",
              message,
              fields: logs ? { count: 10, current: 40, total: 54, throughDate: "2023-04-18" } : {},
              createdAt: "2023-04-30T23:32:00Z",
            })),
            pagination: {
              page: 1,
              pageSize: 25,
              totalItems: messages.length,
              totalPages: messages.length ? 1 : 0,
            },
          });
        }
        if (
          process.env.UI_RESULT_SEPARATORS === "1" &&
          p.startsWith("/api/jobs/") &&
          /\/(files|events|logs)$/.test(p)
        ) {
          const kind = p.split("/").at(-1),
            createdAt = "2026-12-20T23:32:00Z";
          return json({
            items: [
              kind === "files"
                ? {
                    id: "1".repeat(32),
                    jobId: id,
                    uploadOrdinal: 1,
                    basename: "HealthAutoExport-2026-12-20.json",
                    state: "succeeded",
                    sizeBytes: 1024,
                    createdAt,
                    updatedAt: createdAt,
                  }
                : {
                    id: 1,
                    jobId: id,
                    severity: "info",
                    message: "Preparing import",
                    code: kind === "events" ? "ingest-phase-preparing" : "ingest-progress",
                    createdAt,
                    fields:
                      process.env.UI_METADATA_ENUMS === "1"
                        ? {
                            limitType: "matcher-overflow",
                            limitField: "query-incident-edges",
                            limit: 60,
                            stage: "route-read",
                            provenance: "worker",
                          }
                        : process.env.UI_METADATA_CASE === "1"
                          ? {
                              limitExcludedPoints: 0,
                              originalPoints: 3283,
                              sampledPoints: 1405,
                              segments: 36,
                              uniqueAttributions: 7,
                            }
                          : {},
                  },
            ],
            failureCount: 0,
            pagination: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
          });
        }
        if (p === "/api/jobs/" + id + "/cancellation" && process.env.UI_DELETION_CANCEL === "1") {
          await new Promise((resolve) => {
            releaseDeletionCancel = resolve;
          });
          return deletionCancelFailure
            ? json({ title: "Unavailable", detail: "Cancellation failed" }, 503)
            : json(selectedJob);
        }
        if (p === "/api/jobs/" + id + "/retry" && process.env.UI_DELETION_RETRY === "1") {
          windowRetries.push(p);
          selectedJob = {
            ...selectedJob,
            latestRetryJobId: "F".repeat(32),
            retriedByJobIds: ["F".repeat(32)],
          };
          return json({ jobId: "F".repeat(32), status: "queued", reused: false }, 202);
        }
        if (p.endsWith("/files") && process.env.UI_UPLOAD_FILES_INVENTORY === "1") {
          const files = Array.from({ length: 22 }, (_, i) => ({
            id: String(i + 1).padStart(32, "0"),
            jobId: id,
            uploadOrdinal: i + 1,
            source: { displayName: "Browser uploads", sourceType: "browser-upload" },
            basename: `HealthAutoExport-2022-07-${String(i + 1).padStart(2, "0")}.json`,
            state: [10, 11].includes(i) ? "upload-failed" : "succeeded",
            sizeBytes: 1024,
            createdAt: selectedJob.createdAt,
            updatedAt: selectedJob.updatedAt,
          }));
          const failures = url.searchParams.get("failuresOnly") === "true",
            items = failures ? files.filter((file) => file.state === "upload-failed") : files;
          return json({
            items,
            failureCount: 2,
            pagination: { page: 1, pageSize: 25, totalItems: items.length, totalPages: 1 },
          });
        }
        if (p.startsWith("/api/jobs/") && /\/(events|logs|files)$/.test(p))
          return json({
            items: [],
            pagination: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 },
          });
        if (p.startsWith("/api/")) throw Error("Unhandled " + request.method() + " " + p);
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
      try {
        await page.goto(base + "/data-sync/jobs/" + id);
        if (process.env.UI_SYNC_LOADING_LAYOUT === "1") {
          await expect(page.getByText("Retrieving sources...", { exact: true })).toBeVisible();
          await expect(page.getByText("Retrieving schedule...", { exact: true })).toBeVisible();
          const widths = await page.evaluate(() =>
            [document.querySelector(".manual-card"), document.querySelector(".schedule-card")].map(
              (node) => node.getBoundingClientRect().width,
            ),
          );
          assert.ok(Math.abs(widths[0] - widths[1]) < 1, JSON.stringify(widths));
          await page.screenshot({ path: path.join(output, name + "-balanced-loading.png") });
          holdSnapshot = false;
          releaseSnapshot();
          await expect(page.getByText("Retrieving sources...", { exact: true })).toHaveCount(0);
        }
        await expect(page.getByRole("heading", { name: "Route runs", exact: true })).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        const geometry = await page.locator(".coverage-route-run-heading").evaluateAll((headings) =>
          headings.map((header) => {
            const badge = header.querySelector(".status-badge"),
              title = header.querySelector(".coverage-route-title"),
              workoutType = title.querySelector("strong"),
              generations = header.querySelector(".coverage-generation-list"),
              date = header.querySelector(".coverage-route-reference > span"),
              css = getComputedStyle(badge),
              range = document.createRange();
            const baseline = (node) => {
              const marker = document.createElement("span");
              marker.style.cssText =
                "display:inline-block;width:0;height:0;padding:0;border:0;margin:0;vertical-align:baseline";
              node.append(marker);
              const top = marker.getBoundingClientRect().top;
              marker.remove();
              return top;
            };
            range.selectNodeContents(badge);
            return {
              badge: badge.getBoundingClientRect().toJSON(),
              title: title.getBoundingClientRect().toJSON(),
              workoutType: workoutType.getBoundingClientRect().toJSON(),
              date: date.getBoundingClientRect().toJSON(),
              dateLift: new DOMMatrixReadOnly(getComputedStyle(date).transform).m42,
              regionLift: new DOMMatrixReadOnly(
                getComputedStyle(generations.parentElement).transform,
              ).m42,
              header: header.getBoundingClientRect().toJSON(),
              generations: generations.getBoundingClientRect().toJSON(),
              dateBaseline: baseline(date),
              regionBaseline: baseline(generations.querySelector("td")),
              dateFontSize: getComputedStyle(date).fontSize,
              regionFontSize: getComputedStyle(generations.querySelector("td")).fontSize,
              row: header.closest(".coverage-route-run").getBoundingClientRect().toJSON(),
              followingTop: header.closest(".coverage-route-run").nextElementSibling
                ? header.closest(".coverage-route-run").getBoundingClientRect().bottom
                : header.closest(".source-runs").nextElementSibling.getBoundingClientRect().top,
              outcome: header
                .closest(".coverage-route-run")
                .querySelector(":scope > .sync-no-data")
                .getBoundingClientRect()
                .toJSON(),
              dividerWidth: parseFloat(
                getComputedStyle(header.closest(".coverage-route-run")).borderTopWidth,
              ),
              card: header.closest(".sync-card").getBoundingClientRect().toJSON(),
              expected:
                range.getBoundingClientRect().width +
                parseFloat(css.paddingLeft) +
                parseFloat(css.paddingRight) +
                parseFloat(css.borderLeftWidth) +
                parseFloat(css.borderRightWidth),
              gridRow: css.gridRowStart,
              wrap: css.whiteSpace,
            };
          }),
        );
        assert.equal(geometry.length, 3);
        for (const item of geometry) {
          assert.equal(item.gridRow, "1");
          assert.equal(item.wrap, "nowrap");
          assert.equal(item.dateLift, -1);
          assert.equal(item.regionLift, -1);
          assert.ok(
            Math.abs(item.workoutType.top - item.badge.top + 1) < 0.15,
            JSON.stringify(item),
          );
          if (item.date.top < item.workoutType.bottom)
            assert.ok(
              Math.abs(
                item.date.top +
                  item.date.height / 2 -
                  item.workoutType.top -
                  item.workoutType.height / 2,
              ) < 0.15,
              JSON.stringify(item),
            );
          assert.ok(
            Math.abs(
              item.workoutType.top +
                1 -
                item.row.top -
                item.dividerWidth -
                (item.followingTop - item.outcome.bottom),
            ) < 0.15,
            JSON.stringify(item),
          );
          assert.ok(Math.abs(item.badge.width - item.expected) < 1.1, JSON.stringify(item));
          assert.ok(
            item.badge.top < item.title.bottom && item.badge.bottom > item.title.top,
            JSON.stringify(item),
          );
          assert.ok(
            Math.abs(item.badge.top - item.row.top - (item.card.right - item.badge.right)) < 1.1,
            JSON.stringify(item),
          );
          assert.ok(
            item.badge.left >= item.title.right - 1 && item.badge.right <= item.header.right + 1,
            JSON.stringify(item),
          );
          if (viewport.width >= 712) {
            assert.equal(item.dateFontSize, item.regionFontSize);
            assert.ok(
              Math.abs(item.regionBaseline - item.dateBaseline) < 0.15,
              JSON.stringify(item),
            );
          } else assert.ok(item.generations.top >= item.title.bottom, JSON.stringify(item));
        }
        await page.screenshot({ path: path.join(output, name + ".png"), fullPage: true });
        if (process.env.UI_REGION_ROW_SPACING === "1" && viewport.width >= 712) {
          const samples = [];
          for (const count of [1, 2, 3, 4]) {
            selectedJob = {
              ...job,
              children: [
                {
                  ...job.children[0],
                  coverageRoute: {
                    ...job.children[0].coverageRoute,
                    workoutType: "Outdoor Walk",
                    localStartDate: "2023-07-21",
                    durationMilliseconds: 40009,
                    targetGenerations: Array.from({ length: count }, (_, index) => ({
                      regionId: "geofabrik:example-" + index,
                      generation: 1,
                      regionalGeneration: 1,
                      latest: true,
                    })),
                  },
                },
              ],
            };
            await page.reload();
            const row = page.locator(".coverage-route-run").first();
            await expect(row).toBeVisible();
            const metrics = await row.evaluate((node) => {
              const type = node
                  .querySelector(".coverage-route-title strong")
                  .getBoundingClientRect(),
                outcome = node.querySelector(":scope > .sync-no-data").getBoundingClientRect(),
                regions = node.querySelector(".coverage-generation-list").getBoundingClientRect(),
                box = node.getBoundingClientRect();
              return {
                gap: outcome.top - type.bottom,
                height: box.height,
                regionsBottom: regions.bottom,
                rowBottom: box.bottom,
              };
            });
            samples.push({ count, ...metrics });
            await row.screenshot({ path: path.join(output, `${name}-regions-${count}.png`) });
          }
          for (const item of samples.slice(0, 3)) {
            assert.ok(Math.abs(item.gap - samples[0].gap) < 0.15, JSON.stringify(samples));
            assert.ok(Math.abs(item.height - samples[0].height) < 0.15, JSON.stringify(samples));
          }
          assert.ok(samples[3].height > samples[2].height, JSON.stringify(samples));
          assert.ok(
            samples.every((item) => item.regionsBottom < item.rowBottom),
            JSON.stringify(samples),
          );
          results.push({ name: name + "-region-row-spacing", samples });
          selectedJob = job;
          await page.reload();
        }
        if (process.env.UI_RESULT_SEPARATORS === "1") {
          await page
            .locator(".source-runs")
            .screenshot({ path: path.join(output, `${name}-route-runs.png`) });
          await expect(
            page.locator(".coverage-route-run").first().locator(":scope > .sync-no-data"),
          ).toHaveText("Applied | 12,296 ms");
          selectedJob = {
            ...sync.detail,
            id,
            operation: "manual-upload",
            trigger: "manual",
            children: [],
          };
          await page.reload();
          const region = page.getByRole("region", { name: "Selected run" });
          for (const [label, metadata] of [
            ["Files", "Browser uploads | succeeded"],
            ["Events", / \| ingest-phase-preparing$/],
            ["Logs", / \| ingest-progress$/],
          ]) {
            const trigger = region.getByRole("button", { name: new RegExp("^" + label) });
            await trigger.click();
            await expect(
              region.locator(".artifact-list").last().locator("li > span").first(),
            ).toHaveText(metadata);
            if (process.env.UI_METADATA_CASE === "1" && label !== "Files") {
              await expect(
                region.locator(".artifact-list").last().locator(".safe-fields dt"),
              ).toHaveText([
                "limitExcludedPoints",
                "originalPoints",
                "sampledPoints",
                "segments",
                "uniqueAttributions",
              ]);
            }
            if (process.env.UI_METADATA_ENUMS === "1" && label !== "Files") {
              await expect(
                region.locator(".artifact-list").last().locator(".safe-fields dt"),
              ).toHaveText(["limitType", "limitField", "limit", "stage", "provenance"]);
              await expect(
                region.locator(".artifact-list").last().locator(".safe-fields"),
              ).toContainText("matcher-overflow");
              await expect(
                region.locator(".artifact-list").last().locator(".safe-fields"),
              ).toContainText("query-incident-edges");
              await expect(
                region.locator(".artifact-list").last().locator(".safe-fields"),
              ).toContainText("route-read");
            }
            const insets = await trigger.evaluate((node) => {
              const section = node.closest(".artifact-disclosure"),
                panel = section.querySelector(".artifact-panel"),
                row = section.querySelector(".artifact-list > li"),
                divider = node
                  .closest(".sync-card")
                  .querySelector(".sync-card-heading")
                  .getBoundingClientRect(),
                text = [...node.childNodes].find((child) => child.nodeType === Node.TEXT_NODE),
                range = document.createRange();
              range.selectNodeContents(text);
              return {
                dividerLeft: divider.left,
                dividerRight: divider.right,
                labelLeft: range.getBoundingClientRect().left,
                panelLeft: panel.getBoundingClientRect().left,
                panelRight: panel.getBoundingClientRect().right,
                rowLeft: row.getBoundingClientRect().left,
                rowRight: row.getBoundingClientRect().right,
              };
            });
            for (const left of [insets.labelLeft, insets.panelLeft, insets.rowLeft])
              assert.ok(Math.abs(left - insets.dividerLeft) < 0.15, JSON.stringify(insets));
            for (const right of [insets.panelRight, insets.rowRight])
              assert.ok(Math.abs(right - insets.dividerRight) < 0.15, JSON.stringify(insets));
            await region.locator(".artifact-panel").last().scrollIntoViewIfNeeded();
            await page.screenshot({
              path: path.join(output, `${name}-${label.toLowerCase()}-pipe.png`),
            });
            await trigger.click();
          }
          results.push({
            name: name + "-pipe-separators",
            routeFileEventLogSeparatorsVerified: true,
          });
        }
        if (
          process.env.UI_RESULT_ALIGNMENT !== "1" &&
          process.env.UI_HISTORY_RESULTS !== "1" &&
          process.env.UI_COVERAGE_ROUTE_ISSUES !== "1"
        ) {
          const notice = page
            .locator(".sync-notification")
            .filter({ hasText: "Workout import completed." });
          await expect(notice).toBeVisible();
          await notice.evaluate((node) => {
            window.noticeDismissTiming = {};
            node.querySelector(".notice-dismiss").addEventListener(
              "click",
              () => {
                window.noticeDismissTiming.began = performance.now();
                const observer = new MutationObserver(() => {
                  if (!node.isConnected) {
                    window.noticeDismissTiming.ended = performance.now();
                    observer.disconnect();
                  }
                });
                observer.observe(document.body, { childList: true, subtree: true });
              },
              { once: true },
            );
          });
          await notice.getByRole("button", { name: "Dismiss", exact: true }).click();
          await expect(
            notice.getByRole("button", { name: "Dismissing...", exact: true }),
          ).toBeDisabled();
          await expect(notice).toHaveCount(0, { timeout: 1400 });
          const timing = await page.evaluate(() => window.noticeDismissTiming);
          assert.ok(
            timing.ended - timing.began < 1300,
            "fallback dismissal exceeded its one-second window: " + JSON.stringify(timing),
          );
          await expect.poll(() => dismissals).toBe(2);
          await expect(
            page.getByText("The notification could not be dismissed.", { exact: true }),
          ).toHaveCount(0);
          assert.deepEqual(errors, []);
        }
        if (process.env.UI_HISTORY_RESULTS === "1") {
          for (const [operation, count, total, expected] of [
            ["coverage-update", 14, 14, "14 routes"],
            ["coverage-update", 1, 1, "1 route"],
            ["coverage-update", 1, 25, "1 of 25 routes"],
            ["coverage-update", 0, 1, "0 of 1 route"],
            ["workout-deletion", 507, 507, "507 workouts"],
            ["workout-deletion", 1, 1, "1 workout"],
            ["workout-deletion", 60, 70, "60 of 70 workouts"],
            ["workout-deletion", 1, 2, "1 of 2 workouts"],
            ["manual-upload", 1, 1, "1 file | 4 new"],
            ["manual-ingest", 363, 363, "363 files | 4 new"],
          ]) {
            selectedJob = {
              ...sync.detail,
              id,
              operation,
              trigger: "manual",
              status: count === total ? "succeeded" : "running",
              children: [],
              progress: {
                ...sync.detail.progress,
                current: count,
                total,
                filesSucceeded: count,
                workoutsCreated: 4,
              },
              routeStats:
                operation === "coverage-update"
                  ? {
                      processed: count,
                      total,
                      running: 0,
                      succeeded: count,
                      failed: 0,
                      canceled: 0,
                      superseded: 0,
                    }
                  : undefined,
            };
            await page.reload();
            await expect(
              page
                .getByRole("region", { name: "Recent activity" })
                .locator("td:visible, dd:visible")
                .filter({
                  hasText: new RegExp("^" + expected.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$"),
                }),
            ).toBeVisible();
          }
          results.push({
            name: name + "-history-results",
            compactTotals: true,
            totalBasedPlurality: true,
          });
        }
        if (process.env.UI_IMPORT_COMPLETION === "1") {
          for (const [operation, trigger, created, updated, copy] of [
            ["manual-upload", "manual", 1, 0, "Upload and import completed successfully."],
            ["manual-upload", "manual", 0, 0, "Upload completed, but no new data were imported."],
            ["data-sync", "manual", 1, 0, "Manual sync completed successfully."],
            ["data-sync", "manual", 0, 0, "Manual sync completed, but no new data were imported."],
            ["data-sync", "scheduled", 0, 1, "Automated sync completed successfully."],
            [
              "data-sync",
              "scheduled",
              0,
              0,
              "Automated sync completed, but no new data were imported.",
            ],
          ]) {
            selectedJob = {
              ...sync.detail,
              id,
              operation,
              trigger,
              status: "succeeded",
              children: [],
              results: { workoutsCreated: created, workoutsUpdated: updated },
            };
            await page.reload();
            await expect(
              page.getByRole("region", { name: "Selected run" }).getByText(copy, { exact: true }),
            ).toBeVisible();
          }
          await page.screenshot({
            path: path.join(output, name + "-import-completion.png"),
            fullPage: true,
          });
          assert.deepEqual(errors, []);
        }
        if (process.env.UI_RESULT_ALIGNMENT === "1") {
          const results = {
            filesSucceeded: 8,
            filesFailed: 0,
            workoutsCreated: 2,
            workoutsCreatedWithRoute: 1,
            workoutsUpdated: 2,
            workoutsUpdatedWithRoute: 1,
            workoutsUnchanged: 11,
          };
          selectedJob = {
            ...sync.detail,
            id,
            operation: "data-sync",
            trigger: "manual",
            status: "succeeded",
            progress: {
              ...sync.detail.progress,
              filesSkipped: 1711,
              filesSucceeded: 8,
              workoutsCreated: 2,
            },
            results,
            children: [
              {
                ...sync.detail,
                id: "E".repeat(32),
                parentJobId: id,
                status: "succeeded",
                operation: "data-sync",
                trigger: "manual",
                results,
                children: [],
                source: {
                  id: "F".repeat(32),
                  generation: 1,
                  displayName: "Phone exports",
                  sourceType: "health-auto-export-local",
                },
                results: {
                  ...results,
                  workoutsCreated: 2,
                  workoutsCreatedWithRoute: 1,
                  workoutsUpdated: 0,
                  workoutsUpdatedWithRoute: 0,
                },
              },
            ],
          };
          await page.reload();
          await expect(page.locator(".source-run .sync-workout-count")).toHaveCount(2);
          await page.evaluate(() => document.fonts.ready);
          const resultGeometry = () =>
            page.locator(".sync-workout-count, .sync-file-count").evaluateAll((values) =>
              values.map((value) => {
                const number = value.firstElementChild,
                  suffix = value.querySelector(".sync-route-count"),
                  css = getComputedStyle(value);
                const style = (node) => {
                  const css = getComputedStyle(node),
                    range = document.createRange();
                  range.selectNodeContents(node);
                  const probe = document.createElement("span");
                  probe.style.cssText = "display:inline-block;width:0;height:0;";
                  node.append(probe);
                  const baseline = probe.getBoundingClientRect().top;
                  probe.remove();
                  return {
                    baseline,
                    font: css.font,
                    fontSize: css.fontSize,
                    lineHeight: css.lineHeight,
                    margin: css.margin,
                    display: css.display,
                    alignItems: css.alignItems,
                    box: node.getBoundingClientRect().toJSON(),
                    text: range.getBoundingClientRect().toJSON(),
                  };
                };
                return {
                  source: !!value.closest(".source-run"),
                  label: value.previousElementSibling.textContent,
                  cell: style(value),
                  number: style(number),
                  suffix: style(suffix),
                  parent: style(value.parentElement),
                };
              }),
            );
          const values = await resultGeometry();
          assert.equal(values.length, 6);
          assert.equal(new Set(values.map((value) => value.number.fontSize)).size, 1);
          assert.equal(new Set(values.map((value) => value.suffix.fontSize)).size, 1);
          await expect(
            page
              .getByRole("region", { name: "Recent activity" })
              .locator("td:visible, dd:visible")
              .filter({ hasText: /^8 files \| 2 new$/ }),
          ).toBeVisible();
          for (const value of values) {
            assert.equal(value.cell.display, "flex");
            assert.equal(value.cell.lineHeight, "24px");
            assert.equal(value.number.lineHeight, value.suffix.lineHeight);
            assert.equal(value.suffix.margin, "0px");
            if (value.suffix.box.top < value.number.box.bottom - 5)
              assert.ok(
                Math.abs(value.number.baseline - value.suffix.baseline - 1) < 0.15,
                JSON.stringify(value),
              );
            else
              assert.ok(value.suffix.box.top >= value.number.box.bottom - 1, JSON.stringify(value));
          }
          const primaryBaselines = values.map(
            (value) => value.number.baseline - value.cell.box.top,
          );
          assert.ok(
            Math.max(...primaryBaselines) - Math.min(...primaryBaselines) < 0.15,
            JSON.stringify(values),
          );
          const textOffsets = values
            .filter((value) => value.suffix.box.top < value.number.box.bottom - 5)
            .map(
              (value) =>
                value.suffix.text.top +
                value.suffix.text.height / 2 -
                value.number.text.top -
                value.number.text.height / 2,
            );
          assert.ok(
            Math.max(...textOffsets) - Math.min(...textOffsets) < 0.15,
            JSON.stringify({ textOffsets, values }),
          );
          const pairs = page.locator(".sync-workout-count, .sync-file-count");
          for (let index = 0; index < (await pairs.count()); index++)
            await pairs
              .nth(index)
              .screenshot({ path: path.join(output, name + `-count-${index}.png`) });
          const summaries = await page.locator(".ingest-run-summary").evaluateAll((summaries) =>
            summaries.map((summary) => {
              const children = [...summary.children],
                progress = summary.querySelector(".sync-progress"),
                counts = summary.querySelector(".result-counts"),
                activity = summary.querySelector(".sync-no-data");
              return {
                source: !!summary.closest(".source-run"),
                panelInset: parseFloat(
                  getComputedStyle(summary.closest(".sync-card")).paddingRight,
                ),
                display: getComputedStyle(summary).display,
                gap: getComputedStyle(summary).gap,
                children: children.map((child) => ({
                  kind: child.className,
                  margin: getComputedStyle(child).margin,
                })),
                progressGap:
                  counts.getBoundingClientRect().top - progress.getBoundingClientRect().bottom,
                messageGap:
                  activity.getBoundingClientRect().top - counts.getBoundingClientRect().bottom,
                messageMargin: getComputedStyle(activity).margin,
              };
            }),
          );
          assert.equal(summaries.length, 2);
          assert.deepEqual({ ...summaries[0], source: false }, { ...summaries[1], source: false });
          assert.ok(
            Math.abs(summaries[0].progressGap - summaries[0].panelInset) < 0.15 &&
              Math.abs(summaries[0].messageGap - summaries[0].panelInset) < 0.15,
            JSON.stringify(summaries),
          );
          const messages = await page.locator(".result-counts").evaluateAll((counts) =>
            counts.map((count) => {
              const activity = count.nextElementSibling,
                p = activity?.querySelector("p");
              const css = getComputedStyle(activity),
                paragraph = p ? getComputedStyle(p) : null;
              return {
                source: !!count.closest(".source-run"),
                gap: p
                  ? p.getBoundingClientRect().top - count.getBoundingClientRect().bottom
                  : null,
                wrapperMargin: [css.marginTop, css.marginBottom],
                paragraphMargin: paragraph ? [paragraph.marginTop, paragraph.marginBottom] : null,
              };
            }),
          );
          await writeFile(
            path.join(output, name + "-result-geometry.json"),
            JSON.stringify({ values, messages, summaries }, null, 2),
          );
          await page.locator(".source-run .result-counts").scrollIntoViewIfNeeded();
          await page.screenshot({ path: path.join(output, name + "-results.png") });
          selectedJob = {
            ...selectedJob,
            operation: "manual-upload",
            trigger: "manual",
            children: [],
          };
          await page.reload();
          await expect(
            page
              .getByRole("region", { name: "Selected run" })
              .getByText("Upload and import completed successfully.", { exact: true }),
          ).toBeVisible();
          const uploadValues = await resultGeometry();
          assert.equal(uploadValues.length, 3);
          await expect(page.locator(".sync-file-count")).toHaveText("8 (1711 skipped)");
          for (const value of uploadValues)
            if (value.suffix.box.top < value.number.box.bottom - 5)
              assert.ok(
                Math.abs(value.number.baseline - value.suffix.baseline - 1) < 0.15,
                JSON.stringify(value),
              );
          for (let index = 0; index < 3; index++)
            await page
              .locator(".sync-workout-count, .sync-file-count")
              .nth(index)
              .screenshot({ path: path.join(output, name + `-upload-count-${index}.png`) });
          selectedJob = { ...selectedJob, progress: { ...selectedJob.progress, filesSkipped: 0 } };
          await page.reload();
          await expect(page.locator(".sync-file-count")).toHaveText("8 (0 skipped)");
          await expect(
            page
              .getByRole("region", { name: "Recent activity" })
              .locator("td:visible, dd:visible")
              .filter({ hasText: /^8 files \| 2 new$/ }),
          ).toBeVisible();
        }
        if (process.env.UI_UPLOAD_FILES_INVENTORY === "1") {
          selectedJob = {
            ...sync.detail,
            id,
            operation: "manual-upload",
            status: "partially-succeeded",
            children: [],
            progress: {
              ...sync.detail.progress,
              current: 22,
              total: 22,
              filesSucceeded: 20,
              filesFailed: 2,
              uploadsFailed: 2,
            },
            results: {
              filesSucceeded: 20,
              filesFailed: 2,
              workoutsCreated: 26,
              workoutsCreatedWithRoute: 24,
            },
          };
          await page.reload();
          const region = page.getByRole("region", { name: "Selected run" });
          await expect(region.getByText("22 of 22 files", { exact: true })).toBeVisible();
          const trigger = region.getByRole("button", { name: "Files", exact: true });
          await trigger.click();
          const files = trigger.locator("..");
          await expect(files.locator(".artifact-list > li")).toHaveCount(22);
          for (const label of ["Files", "Events", "Logs"]) {
            const header = region.getByRole("button", { name: label, exact: true });
            await expect(header).toHaveCSS("user-select", "none");
            await expect(header).toHaveCSS("-webkit-user-select", "none");
          }
          await expect(files.locator(".artifact-list > li").first()).not.toHaveCSS(
            "user-select",
            "none",
          );
          const selectedText = await files
            .locator(".artifact-list > li")
            .first()
            .evaluate((node) => {
              const range = document.createRange();
              range.selectNodeContents(node);
              const selection = window.getSelection();
              selection.removeAllRanges();
              selection.addRange(range);
              const text = selection.toString();
              selection.removeAllRanges();
              return text;
            });
          assert.ok(
            selectedText.includes("HealthAutoExport-"),
            "File item text must remain selectable",
          );
          await expect(
            files.getByText("Browser uploads / upload failed", { exact: true }),
          ).toHaveCount(2);
          const checkbox = files.getByRole("checkbox", { name: "Show failures only" });
          await checkbox.focus();
          await page.keyboard.press("f");
          await expect(checkbox).toBeChecked();
          await expect(files.locator(".artifact-list > li")).toHaveCount(2);
          await expect(files.getByText("No failed files recorded.", { exact: true })).toHaveCount(
            0,
          );
          await page.screenshot({ path: path.join(output, name + "-upload-failures.png") });
          await page.keyboard.press("f");
          await expect(checkbox).not.toBeChecked();
          await expect(files.locator(".artifact-list > li")).toHaveCount(22);
          await trigger.click();
          await page.keyboard.press("f");
          await expect(trigger).toHaveAttribute("aria-expanded", "false");
        }
        if (process.env.UI_COVERAGE_ROUTE_ISSUES === "1") {
          const routeErrors = [
            "Coverage matching timed out after 6 minutes. Last evaluation: candidate-read; primary window 28 (initial plan 84), attempt 1, sampled offsets [3429,3557); completed windows 27; points 15438 original/10544 sampled.",
            "Coverage matching timed out after 6 minutes. Last evaluation: candidate-read; primary window 34 (initial plan 61), attempt 1, sampled offsets [4090,4218); completed windows 33; points 10523 original/7611 sampled.",
          ];
          for (const state of ["failed", "partially-succeeded", "superseded"]) {
            selectedJob = {
              ...job,
              status: state === "superseded" ? "failed" : state,
              displayStatus: state === "superseded" ? "superseded" : undefined,
              failureSummary: routeErrors.join(" "),
              children: job.children.map((child, index) => ({
                ...child,
                failureSummary: routeErrors[index],
              })),
              retryEligibility: {
                ...job.retryEligibility,
                canRetry: state !== "superseded",
                reason: state === "superseded" ? "already-current" : "eligible",
                currentCoverageJobIds: state === "superseded" ? ["ccc79d3d" + "a".repeat(24)] : [],
              },
            };
            await page.reload();
            const region = page.getByRole("region", { name: "Selected run" });
            await expect(region.getByRole("heading", { name: "Route runs" })).toBeVisible();
            await expect(region.locator(".job-detail-card > .failure-copy")).toHaveCount(0);
            await expect(region.getByText("Historical run issue:", { exact: true })).toHaveCount(0);
            await expect(region.getByText("Run issue:", { exact: true })).toHaveCount(0);
            await expect(region.locator(".coverage-route-run > .failure-copy")).toHaveCount(2);
            for (const message of routeErrors)
              await expect(region.getByText(message, { exact: true })).toBeVisible();
            if (state === "superseded") {
              const note = region.getByRole("note", { name: "Retry availability" });
              await expect(note).toHaveText(
                "No retry needed. All failed routes in this run now have up-to-date coverage from a later, successful run: CCC79D3D",
              );
              const link = note.getByRole("link", { name: "View current Coverage run CCC79D3D" });
              await expect(link).toHaveAttribute(
                "href",
                "/data-sync/jobs/" + "ccc79d3d" + "a".repeat(24),
              );
              assert.equal(
                await link.evaluate((node) => getComputedStyle(node).color),
                theme === "dark" ? "rgb(241, 185, 104)" : "rgb(148, 71, 21)",
              );
              await expect(region.locator(".job-detail-card > .sync-no-data")).toHaveCount(0);
            }
            await region.scrollIntoViewIfNeeded();
            await page.screenshot({
              path: path.join(output, name + "-route-issues-" + state + ".png"),
            });
          }
          results.push({
            name: name + "-route-issues",
            parentAggregateHidden: true,
            individualErrorsVisible: true,
          });
        }
        if (process.env.UI_NONTERMINAL_POLLING === "1") {
          selectedJob = {
            ...sync.detail,
            id,
            operation: "data-sync",
            status: "succeeded",
            children: [],
            cancelRequested: false,
          };
          historyJob = {
            ...selectedJob,
            id: "F".repeat(32),
            operation: "manual-upload",
            status: "running",
            cancelRequested: true,
          };
          await page.reload();
          await expect(page.locator(".sync-status-text--canceling")).toHaveCount(2);
          const changedAt = Date.now();
          historyJob = { ...historyJob, status: "canceled" };
          await expect(page.locator(".sync-status-text--canceled")).toHaveCount(2, {
            timeout: 12_500,
          });
          const observedAfter = Date.now() - changedAt;
          assert.ok(observedAfter < 12_500, String(observedAfter));
          assert.equal(historyJob.id, "F".repeat(32));
          await expect(page.locator(".sync-status-text--canceling")).toHaveCount(0);
          await page.screenshot({ path: path.join(output, name + "-polled-cancellation.png") });
          await writeFile(
            path.join(output, name + "-polling.json"),
            JSON.stringify({ observedAfter, historyReads, followupJobRequired: false }, null, 2),
          );
          historyJob = undefined;
        }
        if (process.env.UI_ARTIFACT_DIVIDER_GAPS === "1") {
          const counts = {
            ...sync.detail.progress,
            current: 2,
            total: 2,
            totalKnown: true,
            filesSucceeded: 2,
            filesFailed: 0,
            uploadsFailed: 0,
            workoutsCreated: 3,
            workoutsUpdated: 0,
            workoutsUnchanged: 0,
            workoutsRejected: 0,
          };
          const clean = {
            ...sync.detail,
            id,
            operation: "data-sync",
            trigger: "manual",
            status: "succeeded",
            displayStatus: undefined,
            cancelRequested: false,
            children: [],
            progress: counts,
            results: counts,
            source: undefined,
            failureSummary: undefined,
            failureCode: undefined,
            retryEligibility: undefined,
            latestRetryJobId: undefined,
            parentJobId: undefined,
          };
          const routeStats = {
            total: 1,
            processed: 1,
            succeeded: 1,
            failed: 0,
            canceled: 0,
            superseded: 0,
            running: 0,
          };
          const route = {
            ...job.children[0],
            status: "succeeded",
            cancelRequested: false,
            failureSummary: undefined,
            coverageRoute: {
              ...job.children[0].coverageRoute,
              resultOutcome: "applied",
              durationMilliseconds: 15722,
            },
          };
          const cases = [
            ["upload-message", { ...clean, operation: "manual-upload" }],
            ["manual-message", clean],
            ["automated-message", { ...clean, trigger: "scheduled" }],
            [
              "automated-no-new-data",
              {
                ...clean,
                trigger: "scheduled",
                results: { ...counts, workoutsCreated: 0, workoutsUnchanged: 3 },
              },
            ],
            [
              "source-message",
              {
                ...clean,
                children: [
                  {
                    ...clean,
                    id: "E".repeat(32),
                    source: {
                      id: "F".repeat(32),
                      generation: 1,
                      displayName: "Phone exports",
                      sourceType: "health-auto-export-local",
                    },
                  },
                ],
              },
            ],
            [
              "deletion-progress",
              {
                ...clean,
                operation: "workout-deletion",
                progress: { ...counts, current: 507, total: 507 },
                results: undefined,
              },
            ],
            [
              "deletion-cancel",
              {
                ...clean,
                operation: "workout-deletion",
                status: "running",
                progress: { ...counts, current: 240, total: 507 },
                results: undefined,
              },
            ],
            ["ingest-cancel", { ...clean, status: "running" }],
            [
              "ingest-retry",
              {
                ...clean,
                status: "failed",
                failureSummary: "Source synchronization could not complete.",
              },
            ],
            [
              "deletion-retry",
              {
                ...clean,
                operation: "workout-deletion",
                status: "failed",
                failureSummary: "Workout deletion could not complete.",
                results: undefined,
              },
            ],
            [
              "coverage-outcome",
              { ...clean, operation: "coverage-update", routeStats, children: [route] },
            ],
            [
              "coverage-error-frame",
              {
                ...clean,
                operation: "coverage-update",
                status: "failed",
                parentJobId: "E".repeat(32),
                routeStats: { ...routeStats, succeeded: 0, failed: 1 },
                failureSummary: "Coverage matching timed out.",
              },
            ],
            [
              "coverage-retry",
              {
                ...clean,
                operation: "coverage-update",
                status: "failed",
                routeStats: { ...routeStats, succeeded: 0, failed: 1 },
                failureSummary: "Coverage matching timed out.",
                retryEligibility: {
                  canRetry: true,
                  reason: "eligible",
                  currentCoverageJobIds: [],
                  eligibleRouteCount: 1,
                },
              },
            ],
            [
              "retry-availability-frame",
              {
                ...clean,
                operation: "coverage-update",
                displayStatus: "superseded",
                routeStats,
                retryEligibility: {
                  canRetry: false,
                  reason: "already-current",
                  currentCoverageJobIds: [],
                  eligibleRouteCount: 0,
                },
              },
            ],
          ];
          const samples = [];
          for (const [variant, fixture] of cases) {
            selectedJob = fixture;
            await page.reload();
            const region = page.getByRole("region", { name: "Selected run" });
            await expect(region.locator(".artifact-group")).toBeVisible();
            await page.evaluate(() => document.fonts.ready);
            const sample = await region.locator(".job-detail-card").evaluate((card) => {
              const artifacts = card.querySelector(":scope > .artifact-group"),
                preceding = artifacts.previousElementSibling,
                box = (node) => node.getBoundingClientRect();
              let content = preceding;
              if (preceding.matches(".job-actions"))
                content = [...preceding.querySelectorAll("button")].at(-1);
              else if (preceding.matches(".source-runs")) {
                const run = preceding.querySelector(".source-run:last-child");
                content = run.lastElementChild;
                if (content.matches(".ingest-run-summary"))
                  content =
                    content.querySelector(".sync-no-data p:last-child") ?? content.lastElementChild;
              } else if (preceding.matches(".ingest-run-summary"))
                content =
                  preceding.querySelector(".sync-no-data p:last-child") ??
                  preceding.lastElementChild;
              else if (preceding.matches(".sync-progress"))
                content = preceding.querySelector("progress") ?? preceding;
              const messages = [
                ...card.querySelectorAll(
                  ".ingest-run-summary > .sync-no-data, .deletion-run-summary > .sync-no-data",
                ),
              ].map((node) => {
                const paragraph = node.matches("p") ? node : node.querySelector("p"),
                  previous = node.previousElementSibling;
                return {
                  above: previous?.matches(".result-counts,.sync-progress")
                    ? box(paragraph).top -
                      box(previous.querySelector("progress") ?? previous).bottom
                    : null,
                  topMargin: getComputedStyle(paragraph).marginTop,
                  bottomMargin: getComputedStyle(paragraph).marginBottom,
                };
              });
              return {
                inset: parseFloat(getComputedStyle(card).paddingRight),
                gap: box(artifacts).top - box(content).bottom,
                preceding: preceding.className,
                messages,
                buttons: [...card.querySelectorAll(".job-actions button")].map((button) => ({
                  text: button.textContent,
                  width: box(button).width,
                })),
              };
            });
            assert.ok(
              Math.abs(sample.gap - sample.inset) < 0.75,
              JSON.stringify({ variant, ...sample }),
            );
            for (const message of sample.messages) {
              assert.equal(message.topMargin, "0px");
              assert.equal(message.bottomMargin, "0px");
              if (message.above !== null)
                assert.ok(
                  Math.abs(message.above - sample.inset) < 0.75,
                  JSON.stringify({ variant, ...sample }),
                );
            }
            for (const button of sample.buttons)
              assert.ok(
                ["Retry", "Cancel"].includes(button.text),
                JSON.stringify({ variant, ...sample }),
              );
            if (sample.buttons.length) {
              const button = region.getByRole("button", {
                name: sample.buttons[0].text,
                exact: true,
              });
              await expect(button).toHaveCSS("margin-top", "0px");
              await expect(button).toHaveCSS("margin-bottom", "0px");
            }
            await region.locator(".artifact-group").scrollIntoViewIfNeeded();
            await page.screenshot({
              path: path.join(output, `${name}-artifact-inset-${variant}.png`),
            });
            samples.push({ variant, ...sample });
          }
          const cancelWidths = samples.flatMap((item) =>
              item.buttons
                .filter((button) => button.text === "Cancel")
                .map((button) => button.width),
            ),
            retryWidths = samples.flatMap((item) =>
              item.buttons
                .filter((button) => button.text === "Retry")
                .map((button) => button.width),
            );
          assert.ok(cancelWidths.length && retryWidths.length);
          for (const width of [...cancelWidths, ...retryWidths])
            assert.ok(
              Math.abs(width - cancelWidths[0]) < 0.15,
              JSON.stringify({ cancelWidths, retryWidths }),
            );
          await writeFile(
            path.join(output, name + "-artifact-insets.json"),
            JSON.stringify(samples, null, 2),
          );
          results.push({ name: name + "-artifact-insets", samples });
          selectedJob = job;
        }
        if (process.env.UI_PROGRESS_DETAILS_GAP === "1") {
          for (const [operation, trigger] of [
            ["manual-upload", "manual"],
            ["data-sync", "manual"],
            ["data-sync", "scheduled"],
            ["coverage-update", "manual"],
          ]) {
            const counts = { ...sync.detail.progress, filesSucceeded: 2, workoutsCreated: 3 };
            const child = {
              ...sync.detail,
              id: "E".repeat(32),
              operation,
              trigger,
              status: "succeeded",
              progress: counts,
              results: counts,
              children: [],
              source: {
                id: "F".repeat(32),
                generation: 1,
                displayName: "Phone exports",
                sourceType: "health-auto-export-local",
              },
            };
            selectedJob = {
              ...sync.detail,
              id,
              operation,
              trigger,
              status: "succeeded",
              progress: counts,
              results: counts,
              children: operation === "coverage-update" ? [] : [child],
              routeStats:
                operation === "coverage-update"
                  ? {
                      total: 4,
                      processed: 2,
                      succeeded: 1,
                      failed: 1,
                      canceled: 0,
                      superseded: 0,
                      running: 0,
                    }
                  : undefined,
            };
            await page.reload();
            const region = page.getByRole("region", { name: "Selected run" });
            await expect(
              region.locator(".sync-progress:has(progress) + .result-counts"),
            ).toHaveCount(operation === "coverage-update" ? 1 : 2);
            const gaps = await region
              .locator(".sync-progress:has(progress) + .result-counts")
              .evaluateAll((nodes) =>
                nodes.map((node) => ({
                  source: !!node.closest(".source-run"),
                  gap:
                    node.getBoundingClientRect().top -
                    node.previousElementSibling.querySelector("progress").getBoundingClientRect()
                      .bottom,
                  inset: parseFloat(getComputedStyle(node.closest(".sync-card")).paddingRight),
                })),
              );
            for (const item of gaps)
              assert.ok(
                Math.abs(item.gap - item.inset) < 1,
                JSON.stringify({ operation, trigger, item }),
              );
            if (operation !== "coverage-update")
              assert.deepEqual(
                gaps.map((item) => item.source),
                [false, true],
              );
            await region.locator(".result-counts").last().scrollIntoViewIfNeeded();
            await page.screenshot({
              path: path.join(output, `${name}-progress-divider-${operation}-${trigger}.png`),
            });
            results.push({ name: `${name}-progress-divider-${operation}-${trigger}`, gaps });
          }
        }
        if (process.env.UI_DELETION_COMPLETION_MESSAGES === "1") {
          const cases = [
            ["succeeded", 507, false, "Workout deletion completed successfully."],
            ["canceled", 250, true, "Some workouts were not deleted due to cancellation."],
            ["canceled", 0, true, "No workouts were deleted due to cancellation."],
            ["failed", 25, false, "Workout deletion could not be completed."],
            ["partially-succeeded", 25, false, "Workout deletion could not be completed."],
            ["running", 250, false, undefined],
            ["running", 250, true, undefined],
            ["queued", 0, false, undefined],
          ];
          const samples = [];
          for (const [status, current, cancelRequested, message] of cases) {
            selectedJob = {
              ...sync.detail,
              id,
              operation: "workout-deletion",
              status,
              cancelRequested,
              displayStatus: undefined,
              children: [],
              source: undefined,
              results: undefined,
              progress: { ...sync.detail.progress, current, total: 507, totalKnown: true },
              failureSummary:
                status === "failed" ? "The workout deletion could not be completed." : undefined,
            };
            await page.reload();
            const region = page.getByRole("region", { name: "Selected run" }),
              summary = region.locator(".deletion-run-summary");
            await expect(summary.getByRole("progressbar")).toBeVisible();
            if (message) {
              await expect(summary.getByRole("status")).toHaveText(message);
              const spacing = await summary.evaluate((node) => {
                const card = node.closest(".sync-card"),
                  message = node.querySelector(".sync-no-data"),
                  next = node.nextElementSibling,
                  target = next.matches(".job-actions") ? next.querySelector("button") : next;
                return {
                  above:
                    message.getBoundingClientRect().top -
                    node.querySelector("progress").getBoundingClientRect().bottom,
                  below:
                    target.getBoundingClientRect().top - message.getBoundingClientRect().bottom,
                  inset: parseFloat(getComputedStyle(card).paddingRight),
                };
              });
              assert.ok(
                Math.abs(spacing.above - spacing.inset) < 0.75 &&
                  Math.abs(spacing.below - spacing.inset) < 0.75,
                JSON.stringify({ status, current, ...spacing }),
              );
              samples.push({ status, current, ...spacing });
            } else await expect(summary.getByRole("status")).toHaveCount(0);
            await summary.scrollIntoViewIfNeeded();
            await page.screenshot({
              path: path.join(
                output,
                `${name}-deletion-completion-${status}-${current}-${cancelRequested}.png`,
              ),
            });
          }
          await writeFile(
            path.join(output, name + "-deletion-completions.json"),
            JSON.stringify(samples, null, 2),
          );
          results.push({ name: name + "-deletion-completions", samples });
          selectedJob = job;
        }
        if (process.env.UI_DELETION_PROGRESS === "1") {
          for (const [status, current] of [
            ["running", 240],
            ["running", 250],
            ["succeeded", 507],
          ]) {
            selectedJob = {
              ...sync.detail,
              id,
              operation: "workout-deletion",
              status,
              trigger: "manual",
              progress: { ...sync.detail.progress, current, total: 507, totalKnown: true },
              children: [],
              source: undefined,
              results: undefined,
              failureCode: undefined,
              failureSummary: undefined,
            };
            await page.reload();
            const region = page.getByRole("region", { name: "Selected run" }),
              bar = region.getByRole("progressbar");
            await expect(
              region.getByText(`${current} of 507 workouts`, { exact: true }),
            ).toBeVisible();
            await expect(bar).toHaveAttribute("value", String(current));
            await expect(bar).toHaveAttribute("max", "507");
            await expect(
              region.locator(".job-metadata + .deletion-run-summary .sync-progress"),
            ).toBeVisible();
            await expect(
              region
                .locator(".job-metadata dt")
                .filter({ hasText: /^Workouts$/ })
                .locator("..")
                .locator("dd"),
            ).toHaveText("507");
            await expect(region.getByRole("button", { name: "Cancel", exact: true })).toHaveCount(
              status === "running" ? 1 : 0,
            );
            const geometry = await bar.evaluate((node) => {
              const rect = node.getBoundingClientRect(),
                metadata = node
                  .closest(".job-detail-card")
                  .querySelector(".job-metadata")
                  .getBoundingClientRect();
              return {
                height: rect.height,
                width: rect.width,
                left: rect.left,
                metadataLeft: metadata.left,
                metadataWidth: metadata.width,
                metadataBottom: metadata.bottom,
                top: rect.top,
              };
            });
            assert.equal(geometry.height, 8);
            assert.ok(
              Math.abs(geometry.left - geometry.metadataLeft) < 1 &&
                Math.abs(geometry.width - geometry.metadataWidth) < 1 &&
                geometry.top > geometry.metadataBottom,
              JSON.stringify(geometry),
            );
            await bar.scrollIntoViewIfNeeded();
            await page.screenshot({
              path: path.join(output, `${name}-deletion-progress-${current}.png`),
            });
            results.push({ name: `${name}-deletion-progress-${current}`, status, geometry });
          }
        }
        if (process.env.UI_DELETION_CANCEL === "1") {
          for (const fail of [true, false]) {
            selectedJob = {
              ...sync.detail,
              id,
              operation: "workout-deletion",
              status: "running",
              trigger: "manual",
              progress: { ...sync.detail.progress, current: 240, total: 507, totalKnown: true },
              children: [],
              source: undefined,
              results: undefined,
              failureCode: undefined,
              failureSummary: undefined,
              terminalAt: undefined,
            };
            deletionCancelFailure = fail;
            await page.reload();
            const region = page.getByRole("region", { name: "Selected run" }),
              button = region.getByRole("button", { name: "Cancel", exact: true });
            await expect(button).toBeVisible();
            const gaps = await button.evaluate((node) => {
              const b = node.getBoundingClientRect(),
                card = node.closest(".job-detail-card"),
                c = card.getBoundingClientRect(),
                s = getComputedStyle(card),
                p = node.parentElement.previousElementSibling.getBoundingClientRect();
              return {
                top: b.top - p.bottom,
                right: c.right - b.right - parseFloat(s.borderRightWidth),
                bottom:
                  card.querySelector(".artifact-group").getBoundingClientRect().top - b.bottom,
              };
            });
            assert.ok(
              Math.abs(gaps.top - gaps.right) < 1 && Math.abs(gaps.bottom - gaps.right) < 1,
              JSON.stringify(gaps),
            );
            if (process.env.UI_DELETION_CANCEL_BULK === "1") {
              const trigger = page.getByRole("button", {
                name: "Task history actions",
                exact: true,
              });
              await trigger.click();
              const action = page.getByRole("menuitem", {
                name: "Cancel running/queued jobs",
                exact: true,
              });
              await expect(action).toBeEnabled();
              await assertActionMenuAnchor(page, trigger);
              await action.click();
            } else if (process.env.UI_DELETION_CANCEL_MENU === "1") {
              const cancelColor = await button.evaluate((node) => getComputedStyle(node).color);
              const row = page
                .locator(
                  ".sync-history-table tbody tr:visible,.sync-history-cards .history-job-card:visible",
                )
                .first();
              const trigger = row.getByRole("button", { name: /Actions for Workout deletion/ });
              await trigger.click();
              const item = page.getByRole("menuitem", { name: "Cancel deletion", exact: true });
              await expect(item).toBeEnabled();
              await assertActionMenuAnchor(page, trigger);
              await expect(item).toHaveClass(/danger-item/);
              assert.equal(
                await item.evaluate((node) => node.previousElementSibling?.getAttribute("role")),
                "separator",
              );
              assert.equal(
                await item.evaluate((node) => getComputedStyle(node).color),
                cancelColor,
              );
              await page.screenshot({
                path: path.join(output, `${name}-cancel-deletion-menu.png`),
              });
              await item.click();
            } else await button.click();
            await expect(button).toBeDisabled();
            await expect(button).toHaveText(/^Cancel$/);
            if (process.env.UI_DELETION_CANCEL_BULK !== "1")
              await expect(button).toHaveAttribute("aria-busy", "true");
            await expect.poll(() => typeof releaseDeletionCancel).toBe("function");
            if (!fail)
              selectedJob = {
                ...selectedJob,
                status: "canceled",
                cancelRequested: true,
                progress: { ...selectedJob.progress, current: 250 },
                terminalAt: "2026-08-06T12:05:00Z",
              };
            releaseDeletionCancel();
            releaseDeletionCancel = undefined;
            if (fail) {
              await expect(button).toBeEnabled();
              await expect(
                page.getByText(
                  process.env.UI_DELETION_CANCEL_BULK === "1"
                    ? "Cancel all: 0 accepted; 1 could not be accepted. Review the refreshed runs and try again."
                    : "Cancellation could not be completed. Deletion will resume.",
                  {
                    exact: true,
                  },
                ),
              ).toBeVisible();
            } else {
              await expect(button).toHaveCount(0);
              await expect(region.getByText("250 of 507 workouts", { exact: true })).toBeVisible();
              const terminal = await region.getByRole("progressbar").evaluate((node) => {
                const card = node.closest(".job-detail-card"),
                  c = card.getBoundingClientRect(),
                  s = getComputedStyle(card),
                  heading = card.querySelector(".sync-card-heading").getBoundingClientRect();
                return {
                  bottom:
                    card.querySelector(".artifact-group").getBoundingClientRect().top -
                    card
                      .querySelector(".deletion-run-summary > .sync-no-data")
                      .getBoundingClientRect().bottom,
                  top: heading.top - c.top - parseFloat(s.borderTopWidth),
                };
              });
              assert.ok(Math.abs(terminal.top - terminal.bottom) < 1, JSON.stringify(terminal));
            }
            await region.scrollIntoViewIfNeeded();
            await page.screenshot({
              path: path.join(
                output,
                `${name}-deletion-cancel-${fail ? "failed" : "finished"}.png`,
              ),
            });
            results.push({ name: `${name}-deletion-cancel-${fail ? "failed" : "finished"}`, gaps });
          }
        }
        if (process.env.UI_DELETION_RETRY === "1") {
          selectedJob = {
            ...sync.detail,
            id,
            operation: "workout-deletion",
            status: "failed",
            trigger: "manual",
            children: [],
            source: undefined,
            results: undefined,
            failureCode: "workout-delete-failed",
            failureSummary: "The workout deletion could not be completed.",
          };
          await page.reload();
          const region = page.getByRole("region", { name: "Selected run" }),
            retry = region.getByRole("button", { name: "Retry", exact: true });
          await expect(retry).toBeVisible();
          const geometry = await retry.evaluate((button) => {
            const card = button.closest(".job-detail-card"),
              actions = button.parentElement,
              previous = actions.previousElementSibling,
              b = button.getBoundingClientRect(),
              c = card.getBoundingClientRect(),
              s = getComputedStyle(card);
            return {
              width: b.width,
              top: b.top - previous.getBoundingClientRect().bottom,
              right: c.right - b.right - parseFloat(s.borderRightWidth),
              bottom: card.querySelector(".artifact-group").getBoundingClientRect().top - b.bottom,
              standard: 6 * parseFloat(getComputedStyle(document.documentElement).fontSize),
            };
          });
          assert.ok(
            geometry.width >= geometry.standard &&
              Math.abs(geometry.top - geometry.right) < 1 &&
              Math.abs(geometry.bottom - geometry.right) < 1,
            JSON.stringify(geometry),
          );
          const row = page
            .locator(
              ".sync-history-table tbody tr:visible,.sync-history-cards .history-job-card:visible",
            )
            .first();
          const rowTrigger = row.getByRole("button", { name: /Actions for Workout deletion/ });
          await rowTrigger.click();
          await expect(
            page.getByRole("menuitem", { name: "Retry deletion", exact: true }),
          ).toBeEnabled();
          await assertActionMenuAnchor(page, rowTrigger);
          await page.keyboard.press("Escape");
          await page.screenshot({ path: path.join(output, name + "-deletion-retry.png") });
          const bulkTrigger = page.getByRole("button", {
            name: "Task history actions",
            exact: true,
          });
          await bulkTrigger.click();
          const bulk = page.getByRole("menuitem", { name: "Retry (partially) failed jobs" });
          await expect(bulk).toBeEnabled();
          await assertActionMenuAnchor(page, bulkTrigger);
          await bulk.click();
          await expect.poll(() => windowRetries.length).toBe(1);
          results.push({
            name: name + "-deletion-retry",
            geometry,
            bulkDeletionRetryAccepted: true,
          });
        }
        if (process.env.UI_COVERAGE_DELETED_AUDIT === "1") {
          selectedJob = {
            ...job,
            status: "succeeded",
            children: [
              {
                ...job.children[0],
                status: "succeeded",
                coverageRoute: undefined,
                coverageDeletedWorkout: {
                  workoutType: "Outdoor Walk",
                  localStartDate: "2022-04-08",
                },
              },
              { ...job.children[1], status: "succeeded", coverageRoute: undefined },
            ],
          };
          await page.reload();
          const rows = page
            .getByRole("region", { name: "Selected run" })
            .locator(".coverage-route-run");
          await expect(rows).toHaveCount(2);
          await expect(rows.nth(0).getByText("Workout deleted", { exact: true })).toBeVisible();
          await expect(rows.nth(0)).toContainText("Outdoor Walk (Apr 8, 2022)");
          await expect(rows.nth(0).getByText("Completed", { exact: true })).toBeVisible();
          await expect(rows.nth(0).getByRole("link")).toHaveCount(0);
          await expect(rows.nth(0).getByRole("table")).toHaveCount(0);
          await expect(rows.nth(0).getByText("No result", { exact: true })).toHaveCount(0);
          await expect(rows.nth(1).getByText("Workout unavailable", { exact: true })).toBeVisible();
          await rows.nth(0).scrollIntoViewIfNeeded();
          await page.screenshot({ path: path.join(output, name + "-deleted-coverage-audit.png") });
          results.push({
            name: name + "-deleted-audit",
            deletedAuditRetainedWithoutMapActions: true,
          });
        }
        if (process.env.UI_DELETION_AUDIT === "1") {
          for (const [status, current, total, messages] of [
            ["running", 0, 54, ["Deleting 54 workouts between Jan 1, 2023 and Apr 30, 2023."]],
            ["succeeded", 1, 1, ["Deleted Outdoor Walk (Oct 16, 2023)."]],
            ["canceled", 40, 54, ["Deletion canceled after 40 workouts (up to Apr 18, 2023)."]],
          ]) {
            deletionMessages = messages;
            selectedJob = {
              ...sync.detail,
              id,
              operation: "workout-deletion",
              status,
              trigger: "manual",
              progress: { ...sync.detail.progress, current, total, totalKnown: true },
              children: [],
              failureSummary: undefined,
              failureCode: undefined,
            };
            await page.reload();
            const region = page.getByRole("region", { name: "Selected run" });
            await expect(region.getByRole("button", { name: /^Files/ })).toHaveCount(0);
            const events = region.getByRole("button", { name: /^Events/ });
            await events.click();
            await expect(region.locator(".artifact-list").first()).toContainText(messages[0]);
            await region.getByRole("button", { name: /^Logs/ }).click();
            await expect(region.locator(".artifact-list").last()).toContainText(
              "Deleted 10 workouts; 40 of 54 deleted.",
            );
            await region.locator(".artifact-group").scrollIntoViewIfNeeded();
            await page.screenshot({
              path: path.join(output, `${name}-deletion-audit-${status}.png`),
            });
            results.push({ name: `${name}-deletion-audit-${status}`, eventsAndLogsShown: true });
          }
        }
        if (process.env.UI_UPLOAD_PARTIAL_NOTICE === "1") {
          selectedJob = {
            ...sync.detail,
            id,
            operation: "manual-upload",
            trigger: "manual",
            status: "partially-succeeded",
            displayStatus: undefined,
            children: [],
          };
          await page.reload();
          const region = page.getByRole("region", { name: "Selected run" });
          await expect(
            region
              .locator(".job-metadata dt")
              .filter({ hasText: /^Files$/ })
              .locator("..")
              .locator("dd"),
          ).toHaveText(String(selectedJob.progress.total));
          await expect(region.locator(".sync-no-data")).toContainText(
            "Some files could not be uploaded or imported.",
          );
          await region.locator(".sync-no-data").scrollIntoViewIfNeeded();
          await page.screenshot({ path: path.join(output, name + "-partial-upload-notice.png") });
          results.push({ name: name + "-partial-upload-notice", partialCompletionExplained: true });
        }
        if (process.env.UI_SYNC_FRESHNESS_FIELDS === "1") {
          const card = page.locator(".schedule-card");
          const expected = [
            "Last successful sync",
            "Latest file import",
            "Last sync started",
            "Latest export date",
          ];
          const layouts = [];
          for (const label of ["Cloud exports", "Backfill archive", "New source"]) {
            const source = page
              .locator(".freshness-list article")
              .filter({ has: page.getByText(label, { exact: true }) });
            await expect(source.locator("dt")).toHaveText(expected);
            const boxes = await source.locator("dl > div").evaluateAll((nodes) =>
              nodes.map((node) => {
                const box = node.getBoundingClientRect();
                return { x: box.x, y: box.y, width: box.width, height: box.height };
              }),
            );
            assert.ok(
              Math.abs(boxes[0].y - boxes[1].y) < 1 &&
                Math.abs(boxes[2].y - boxes[3].y) < 1 &&
                Math.abs(boxes[0].x - boxes[2].x) < 1 &&
                Math.abs(boxes[1].x - boxes[3].x) < 1 &&
                boxes[2].y > boxes[0].y,
              JSON.stringify(boxes),
            );
            assert.ok(await source.evaluate((node) => node.scrollWidth <= node.clientWidth + 1));
            layouts.push({ source: label, boxes });
          }
          const cloud = page
            .locator(".freshness-list article")
            .filter({ has: page.getByText("Cloud exports", { exact: true }) });
          await expect(
            cloud.getByText("Latest file import", { exact: true }).locator(".."),
          ).toContainText("5:02 AM");
          await expect(
            cloud.getByText("Latest export date", { exact: true }).locator(".."),
          ).toContainText("Dec 15, 2026");
          await expect(cloud.getByText("Stale", { exact: true })).toHaveCount(
            process.env.UI_STALE_DISCOVERY_NOTICE === "1" ? 1 : 0,
          );
          if (process.env.UI_STALE_DISCOVERY_NOTICE === "1") {
            await expect(
              page.getByText(
                "No new export has been discovered for Cloud exports since Dec 19, 2026.",
                { exact: true },
              ),
            ).toBeVisible();
            await expect(
              page.getByText(
                "No new export has been discovered for Cloud exports since Dec 15, 2026.",
                { exact: true },
              ),
            ).toHaveCount(0);
          }
          await expect(
            page
              .locator(".freshness-list article")
              .filter({ has: page.getByText("Backfill archive", { exact: true }) })
              .getByText("Stale", { exact: true }),
          ).toBeVisible();
          await expect(
            page
              .locator(".freshness-list article")
              .filter({ has: page.getByText("New source", { exact: true }) })
              .locator("dd"),
          ).toHaveText(["Never", "Never", "Never", "Never"]);
          await card.screenshot({
            path: path.join(output, name + "-automated-freshness-fields.png"),
          });
          results.push({ name: name + "-freshness-fields", layouts });
        }
        if (process.env.UI_PROGRESS_BAR_MEASURE === "1") {
          const sample = Number(process.env.UI_PROGRESS_SAMPLE ?? 1);
          selectedJob = {
            ...sync.detail,
            id,
            operation: "data-sync",
            trigger: "manual",
            status: "running",
            cancelRequested: false,
            children: [],
            progress: { ...sync.detail.progress, totalKnown: true, current: sample, total: 4 },
          };
          await page.reload();
          const region = page.getByRole("region", { name: "Selected run" }),
            bar = region.locator(".sync-progress progress");
          await expect(bar).toHaveAttribute("value", String(sample));
          const measurement = await bar.evaluate((node) => {
            const rect = node.getBoundingClientRect(),
              style = getComputedStyle(node);
            const probe = document.createElement("span");
            probe.style.color = "var(--accent)";
            document.body.append(probe);
            const accent = getComputedStyle(probe).color.match(/\d+/g).slice(0, 3).map(Number);
            probe.remove();
            return {
              viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
              rootFont: getComputedStyle(document.documentElement).fontSize,
              cssHeight: style.height,
              rectHeight: rect.height,
              appearance: style.appearance,
              webkitAppearance: style.webkitAppearance,
              value: node.value,
              max: node.max,
              accent,
              hatch: style.getPropertyValue("--sync-progress-hatch").trim(),
            };
          });
          if (process.env.UI_PROGRESS_EXPECT_HEIGHT) {
            assert.equal(measurement.rectHeight, Number(process.env.UI_PROGRESS_EXPECT_HEIGHT));
            assert.equal(measurement.appearance, "none");
          }
          const png = await bar.screenshot();
          await writeFile(path.join(output, name + "-progress-track.png"), png);
          const painted = await page.evaluate(
            async ({ bytes, ratio, dpr, accent, light }) => {
              const image = new Image();
              image.src = "data:image/png;base64," + bytes;
              await image.decode();
              const canvas = document.createElement("canvas");
              canvas.width = image.width;
              canvas.height = image.height;
              const ctx = canvas.getContext("2d");
              ctx.drawImage(image, 0, 0);
              const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data,
                runs = [];
              for (let y = 0; y < canvas.height; y++) {
                const start = (y * canvas.width + Math.floor(canvas.width / 8)) * 4,
                  color = Array.from(data.slice(start, start + 4)).join(",");
                if (runs.at(-1)?.color === color) runs.at(-1).end = y;
                else runs.push({ start: y, end: y, color });
              }
              const shade = accent.map((channel) =>
                  Math.round(channel * 0.85 + (light ? 255 : 0) * 0.15),
                ),
                y = Math.floor(canvas.height / 2),
                start = Math.ceil(12 * dpr),
                period = Math.round(40 * dpr),
                count = Math.floor((canvas.width * ratio - start * 2) / period) * period;
              const horizontalRuns = [];
              let orangePixels = 0,
                hatchedPixels = 0;
              for (let x = start; x < start + count; x++) {
                const pixel = Array.from(
                  data.slice((y * canvas.width + x) * 4, (y * canvas.width + x) * 4 + 3),
                );
                const orange = pixel.every((channel, i) => Math.abs(channel - accent[i]) <= 1),
                  hatched = pixel.every((channel, i) => Math.abs(channel - shade[i]) <= 1);
                if (orange) orangePixels++;
                if (hatched) hatchedPixels++;
                const kind = orange ? "orange" : hatched ? "hatch" : "edge";
                if (horizontalRuns.at(-1)?.kind === kind) horizontalRuns.at(-1).end = x;
                else horizontalRuns.push({ kind, start: x, end: x });
              }
              const isFill = (x, y) =>
                x >= 0 &&
                x < canvas.width &&
                Array.from(
                  data.slice((y * canvas.width + x) * 4, (y * canvas.width + x) * 4 + 3),
                ).every(
                  (channel, i) =>
                    channel >= Math.min(accent[i], shade[i]) - 3 &&
                    channel <= Math.max(accent[i], shade[i]) + 3,
                );
              const paintedRows = Array.from({ length: canvas.height }, (_, y) => y).filter((y) =>
                isFill(start, y),
              );
              const rightEdge = (y) => {
                let right = -1;
                for (
                  let x = Math.max(0, Math.floor(canvas.width * ratio - 12 * dpr));
                  x < Math.min(canvas.width, Math.ceil(canvas.width * ratio + 2 * dpr));
                  x++
                )
                  if (isFill(x, y)) right = x;
                return right;
              };
              const top = paintedRows[0],
                bottom = paintedRows.at(-1),
                middle = paintedRows[Math.floor(paintedRows.length / 2)];
              const fillCap = paintedRows.length
                ? {
                    top: rightEdge(top),
                    middle: rightEdge(middle),
                    bottom: rightEdge(bottom),
                  }
                : undefined;
              return {
                pixelWidth: canvas.width,
                pixelHeight: canvas.height,
                runs,
                orangePixels,
                hatchedPixels,
                sampledPixels: count,
                expectedShade: shade,
                horizontalRuns,
                fillCap,
              };
            },
            {
              bytes: png.toString("base64"),
              ratio: measurement.value / measurement.max,
              dpr: measurement.viewport.dpr,
              accent: measurement.accent,
              light: theme === "light",
            },
          );
          if (process.env.UI_PROGRESS_EXPECT_HATCH === "1") {
            assert.ok(
              painted.orangePixels > 0 && painted.hatchedPixels > 0,
              JSON.stringify({ measurement, painted }),
            );
            assert.ok(
              painted.orangePixels / painted.hatchedPixels > 0.8 &&
                painted.orangePixels / painted.hatchedPixels < 1.25,
              JSON.stringify(painted),
            );
            const interior = painted.horizontalRuns.filter(
              (run) =>
                run.kind !== "edge" && (run.end - run.start + 1) / measurement.viewport.dpr >= 17.5,
            );
            assert.ok(
              interior.length >= 2 &&
                interior.every((run) => {
                  const width = (run.end - run.start + 1) / measurement.viewport.dpr;
                  return width >= 17.5 && width <= 21.5;
                }),
              JSON.stringify(painted),
            );
          }
          if (process.env.UI_PROGRESS_EXPECT_ROUNDED === "1" && sample === 0)
            assert.equal(painted.fillCap, undefined);
          else if (process.env.UI_PROGRESS_EXPECT_ROUNDED === "1")
            assert.ok(
              painted.fillCap.top < painted.fillCap.middle ||
                painted.fillCap.bottom < painted.fillCap.middle,
              JSON.stringify({ measurement, fillCap: painted.fillCap }),
            );
          results.push({ name: name + "-progress-measurement", measurement, painted });
        }
        if (process.env.UI_PROCESSING_PROGRESS === "1") {
          for (const trigger of ["manual", "scheduled"]) {
            selectedJob = {
              ...sync.detail,
              id,
              operation: "data-sync",
              trigger,
              status: "succeeded",
              cancelRequested: false,
              children: [],
              progress: {
                ...sync.detail.progress,
                totalKnown: true,
                current: 4,
                total: 4,
                filesDiscovered: 1709,
                filesSkipped: 1705,
                filesSucceeded: 4,
                filesFailed: 0,
              },
              results: {
                filesSucceeded: 4,
                filesFailed: 0,
                workoutsCreated: 2,
                workoutsUnchanged: 2,
              },
            };
            await page.reload();
            const region = page.getByRole("region", { name: "Selected run" });
            await expect(region.locator(".sync-progress > span")).toHaveText("4 of 4 files");
            await expect(
              region.getByText("Files Processed", { exact: true }).locator("..").locator("dd"),
            ).toHaveText("4");
            await expect(
              region.getByText("Files Failed", { exact: true }).locator("..").locator("dd"),
            ).toHaveText("0");
            await expect(region.getByText(/1709|1,709/)).toHaveCount(0);
            await region.scrollIntoViewIfNeeded();
            await page.screenshot({ path: path.join(output, name + `-${trigger}-processing.png`) });
          }
          assert.deepEqual(errors, []);
        }
        if (process.env.UI_UPLOAD_CANCELLATION === "1") {
          for (const [
            status,
            succeeded,
            failed,
            uploadsFailed,
            current,
            total,
            badge,
            displayStatus,
          ] of [
            ["running", 4, 0, 0, 4, 80, "Canceling"],
            ["canceled", 4, 0, 0, 4, 80, "Canceled"],
            ["partially-succeeded", 75, 5, 5, 80, 80, "Partially succeeded"],
            ["partially-succeeded", 7, 5, 4, 12, 26, "Partially succeeded"],
            ["canceled", 4, 0, 0, 4, 80, "Abandoned", "abandoned"],
          ]) {
            selectedJob = {
              ...sync.detail,
              id,
              operation: "manual-upload",
              status,
              displayStatus,
              cancelRequested: status !== "partially-succeeded",
              terminalAt: status === "running" ? undefined : sync.detail.terminalAt,
              children: [],
              progress: {
                ...sync.detail.progress,
                current,
                total,
                filesSucceeded: succeeded,
                filesFailed: failed,
                uploadsFailed,
              },
              results: {
                filesSucceeded: succeeded,
                filesFailed: failed,
                workoutsCreated: succeeded,
              },
            };
            if (status === "running") {
              selectedJob = { ...selectedJob, cancelRequested: false };
              await page.reload();
              const region = page.getByRole("region", { name: "Selected run" });
              await expect(
                region.getByRole("button", { name: "Cancel", exact: true }),
              ).toBeVisible();
              await expect(
                region.getByRole("button", { name: "Cancel run", exact: true }),
              ).toHaveCount(0);
              selectedJob = { ...selectedJob, cancelRequested: true };
            }
            await page.reload();
            const region = page.getByRole("region", { name: "Selected run" });
            await expect(region.locator(".sync-status")).toHaveText(badge);
            if (badge === "Abandoned" || badge === "Canceled") {
              await expect(region.locator(".sync-status")).toHaveClass(/status-badge--neutral/);
              await expect(
                page.locator(`.sync-status-text--${displayStatus ?? status}`),
              ).toHaveCount(2);
            }
            await expect(region.locator(".sync-progress > span")).toHaveText(
              `${current} of ${total} files`,
            );
            await expect(region.locator(".sync-progress progress")).toHaveAttribute(
              "value",
              String(current),
            );
            await expect(
              region.getByText("Files Processed", { exact: true }).locator("..").locator("dd"),
            ).toHaveText(String(succeeded + failed - uploadsFailed));
            await expect(
              region.getByText("Files Failed", { exact: true }).locator("..").locator("dd"),
            ).toHaveText(String(failed));
            await expect(region.getByRole("button", { name: /Cancel/ })).toHaveCount(0);
            await expect(page.locator(".sync-status-text").filter({ hasText: badge })).toHaveCount(
              2,
            );
            await region.scrollIntoViewIfNeeded();
            await page.screenshot({
              path: path.join(output, name + `-upload-${displayStatus ?? status}-${total}.png`),
            });
          }
          assert.deepEqual(errors, []);
        }
        results.push({ name, geometry, dismissals, passed: true });
        console.log(name + " passed");
      } finally {
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
  await writeFile(path.join(output, "results.json"), JSON.stringify(results, null, 2) + "\n");
}
