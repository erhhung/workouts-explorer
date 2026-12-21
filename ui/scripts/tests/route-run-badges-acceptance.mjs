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
const id = "D".repeat(32);
const job = {
  ...sync.detail,
  id,
  operation: "coverage_update",
  trigger: "manual",
  status: "partially_succeeded",
  children: ["succeeded", "running", "failed"].map((status, index) => ({
    ...sync.detail,
    id: String(index + 1).repeat(32),
    status,
    operation: "coverage_update",
    trigger: "system",
    cancelRequested: index === 1,
    children: [],
    coverageRoute: {
      workoutId: String(index + 5).repeat(32),
      startedAt: "2026-12-17T08:00:00Z",
      localStartDate: "2026-12-17",
      workoutType: ["Outdoor Run", "Outdoor Cycling", "Walking"][index],
      resultOutcome: status === "succeeded" ? "applied" : undefined,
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
    for (const theme of ["light", "dark"]) {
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
        if (p.endsWith("/files") && process.env.UI_UPLOAD_FILES_INVENTORY === "1") {
          const files = Array.from({ length: 22 }, (_, i) => ({
            id: String(i + 1).padStart(32, "0"),
            jobId: id,
            uploadOrdinal: i + 1,
            source: { displayName: "Browser uploads", sourceType: "browser-upload" },
            basename: `HealthAutoExport-2022-07-${String(i + 1).padStart(2, "0")}.json`,
            state: [10, 11].includes(i) ? "upload_failed" : "succeeded",
            sizeBytes: 1024,
            createdAt: selectedJob.createdAt,
            updatedAt: selectedJob.updatedAt,
          }));
          const failures = url.searchParams.get("failuresOnly") === "true",
            items = failures ? files.filter((file) => file.state === "upload_failed") : files;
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
              generations = header.querySelector(".coverage-generation-list"),
              css = getComputedStyle(badge),
              range = document.createRange();
            range.selectNodeContents(badge);
            return {
              badge: badge.getBoundingClientRect().toJSON(),
              title: title.getBoundingClientRect().toJSON(),
              header: header.getBoundingClientRect().toJSON(),
              generations: generations.getBoundingClientRect().toJSON(),
              row: header.closest(".coverage-route-run").getBoundingClientRect().toJSON(),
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
          if (viewport.width >= 712)
            assert.ok(
              Math.abs(
                item.generations.top +
                  item.generations.height / 2 -
                  item.title.top -
                  item.title.height / 2 +
                  1,
              ) < 0.15,
              JSON.stringify(item),
            );
          else assert.ok(item.generations.top >= item.title.bottom, JSON.stringify(item));
        }
        await page.screenshot({ path: path.join(output, name + ".png"), fullPage: true });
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
        if (process.env.UI_IMPORT_COMPLETION === "1") {
          for (const [operation, trigger, created, updated, copy] of [
            ["manual_upload", "manual", 1, 0, "Upload and import completed successfully."],
            ["manual_upload", "manual", 0, 0, "Upload completed, but no new data were imported."],
            ["data_sync", "manual", 1, 0, "Manual sync completed successfully."],
            ["data_sync", "manual", 0, 0, "Manual sync completed, but no new data were imported."],
            ["data_sync", "scheduled", 0, 1, "Automated sync completed successfully."],
            [
              "data_sync",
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
            operation: "data_sync",
            trigger: "manual",
            status: "succeeded",
            results,
            children: [
              {
                ...sync.detail,
                id: "E".repeat(32),
                parentJobId: id,
                status: "succeeded",
                operation: "data_sync",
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
            page.locator(".sync-workout-count").evaluateAll((values) =>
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
          for (const value of values) {
            assert.equal(value.cell.display, "flex");
            assert.equal(value.cell.lineHeight, "24px");
            assert.equal(value.number.lineHeight, value.suffix.lineHeight);
            assert.equal(value.suffix.margin, "0px");
            assert.ok(
              Math.abs(value.number.baseline - value.suffix.baseline - 1) < 0.15,
              JSON.stringify(value),
            );
          }
          const textOffsets = values.map(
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
          const pairs = page.locator(".sync-workout-count");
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
            Math.abs(summaries[0].progressGap - 16) < 0.15 &&
              Math.abs(summaries[0].messageGap - 16) < 0.15,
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
            operation: "manual_upload",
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
          assert.equal(uploadValues.length, 2);
          for (const value of uploadValues)
            assert.ok(
              Math.abs(value.number.baseline - value.suffix.baseline - 1) < 0.15,
              JSON.stringify(value),
            );
          for (let index = 0; index < 2; index++)
            await page
              .locator(".sync-workout-count")
              .nth(index)
              .screenshot({ path: path.join(output, name + `-upload-count-${index}.png`) });
        }
        if (process.env.UI_UPLOAD_FILES_INVENTORY === "1") {
          selectedJob = {
            ...sync.detail,
            id,
            operation: "manual_upload",
            status: "partially_succeeded",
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
        if (process.env.UI_HISTORICAL_NOTICE_SPACING === "1") {
          selectedJob = {
            ...job,
            displayStatus: "superseded",
            failureSummary: "A route could not be processed in this historical attempt.",
            retryEligibility: {
              ...job.retryEligibility,
              canRetry: false,
              reason: "already_current",
              currentCoverageJobIds: [],
            },
          };
          await page.reload();
          const region = page.getByRole("region", { name: "Selected run" });
          await expect(region.getByText("Historical run issue:", { exact: true })).toBeVisible();
          await expect(region.getByRole("note", { name: "Retry availability" })).toContainText(
            "No retry needed.",
          );
          const spacing = await region.evaluate((node) => {
            const issue = node.querySelector(".job-detail-card > .failure-copy"),
              style = getComputedStyle(issue);
            return {
              top: parseFloat(style.marginTop),
              bottom: parseFloat(style.marginBottom),
              topGap:
                issue.getBoundingClientRect().top -
                issue.previousElementSibling.getBoundingClientRect().bottom,
              bottomGap:
                issue.nextElementSibling.getBoundingClientRect().top -
                issue.getBoundingClientRect().bottom,
            };
          });
          assert.equal(spacing.top, spacing.bottom);
          assert.ok(spacing.bottomGap >= 15.5, JSON.stringify(spacing));
          assert.ok(Math.abs(spacing.topGap - spacing.bottomGap) < 1.1, JSON.stringify(spacing));
          await region.scrollIntoViewIfNeeded();
          await page.screenshot({ path: path.join(output, name + "-historical-notices.png") });
          await writeFile(
            path.join(output, name + "-historical-notices.json"),
            JSON.stringify(spacing, null, 2),
          );
        }
        if (process.env.UI_NONTERMINAL_POLLING === "1") {
          selectedJob = {
            ...sync.detail,
            id,
            operation: "data_sync",
            status: "succeeded",
            children: [],
            cancelRequested: false,
          };
          historyJob = {
            ...selectedJob,
            id: "F".repeat(32),
            operation: "manual_upload",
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
          await expect(cloud.getByText("Stale", { exact: true })).toHaveCount(0);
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
            operation: "data_sync",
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
              operation: "data_sync",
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
            ["partially_succeeded", 75, 5, 5, 80, 80, "Partially succeeded"],
            ["partially_succeeded", 7, 5, 4, 12, 26, "Partially succeeded"],
            ["canceled", 4, 0, 0, 4, 80, "Abandoned", "abandoned"],
          ]) {
            selectedJob = {
              ...sync.detail,
              id,
              operation: "manual_upload",
              status,
              displayStatus,
              cancelRequested: status !== "partially_succeeded",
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
