import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { chromium, expect as baseExpect } from "@playwright/test";
const expect = baseExpect.configure({ timeout: 15000 }),
  root = fileURLToPath(new URL("../../", import.meta.url)),
  base = process.env.UI_BASE_URL ?? "https://upload-preference.example.test",
  output = process.env.UI_ACCEPTANCE_OUTPUT ?? path.join(root, "test-results/upload-preference"),
  local = process.env.UI_DIST_FIXTURE !== "0";
const source = await readFile(path.join(root, "src/App.test.tsx"), "utf8");
const app = new Function(
  ts.transpileModule(
    source.slice(source.indexOf("const session ="), source.indexOf("function json(")) +
      ";return {session,profile,preferences,publicConfig,emptySummary,workoutsWithOne};",
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } },
  ).outputText,
)();
assert.ok(process.env.PLAYWRIGHT_WS, "Use the designated Playwright server");
await mkdir(output, { recursive: true });
const browser = await chromium.connect(process.env.PLAYWRIGHT_WS),
  results = [];
try {
  for (const viewport of [
    { width: 834, height: 1124 },
    { width: 1124, height: 834 },
    { width: 1440, height: 1000 },
  ])
    for (const theme of ["light", "dark"]) {
      const name = `${viewport.width}x${viewport.height}-${theme}`,
        context = await browser.newContext({
          viewport,
          hasTouch: viewport.width !== 1440,
          isMobile: viewport.width !== 1440,
          colorScheme: theme,
          reducedMotion: "reduce",
          ignoreHTTPSErrors: process.env.UI_ACCEPTANCE_IGNORE_HTTPS_ERRORS === "1",
        }),
        page = await context.newPage(),
        errors = [],
        patches = [];
      await context.addInitScript(
        (theme) => localStorage.setItem("workouts-explorer.theme", theme),
        theme,
      );
      page.on("pageerror", (error) => errors.push(String(error)));
      let preferences = { ...app.preferences, theme, maxConcurrentUploads: 2 };
      await context.route("**/*", async (route) => {
        const request = route.request(),
          p = new URL(request.url()).pathname;
        const json = (value, status = 200) =>
          route.fulfill({ status, contentType: "application/json", body: JSON.stringify(value) });
        if (p.startsWith("/api/")) {
          if (request.method() === "PATCH") {
            assert.ok(p === "/api/me" || p === "/api/me/preferences");
            assert.equal(request.headers()["x-csrf-token"], app.session.csrfToken);
            if (p === "/api/me") return json({ ...app.profile, ...request.postDataJSON() });
            const patch = request.postDataJSON();
            patches.push(patch);
            preferences = { ...preferences, ...patch };
            return json(preferences);
          }
          assert.equal(request.method(), "GET");
          if (p.endsWith("/avatar")) return route.fulfill({ status: 204 });
          if (p === "/api/config") return json(app.publicConfig);
          if (p === "/api/session") return json(app.session);
          if (p === "/api/admin/session") return json({}, 401);
          if (p === "/api/me") return json(app.profile);
          if (p === "/api/me/preferences") return json(preferences);
          if (p === "/api/announcements") return json({ items: [] });
          if (p === "/api/summary") return json(app.emptySummary);
          if (p === "/api/workouts")
            return json({
              ...app.workoutsWithOne,
              items: [],
              pagination: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 },
            });
          throw Error("Unhandled " + p);
        }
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
        await page.goto(base + "/");
        const open = async () => {
          await page.getByRole("button", { name: /Open account menu/ }).click();
          await page.getByRole("menuitem", { name: "Preferences", exact: true }).click();
        };
        await open();
        const dialog = page.getByRole("dialog", { name: "Preferences", exact: true }),
          field = dialog.getByRole("combobox", { name: "Max concurrent uploads", exact: true });
        await expect(field).toContainText("2");
        const order = await dialog
          .locator(".preferences-body > fieldset > legend")
          .allTextContents();
        assert.equal(order[order.indexOf("Display") + 1], "Performance");
        assert.equal(order[order.indexOf("Performance") + 1], "Diagnostics");
        await field.scrollIntoViewIfNeeded();
        const geometry = await field.evaluate((node) => {
          const field = node.closest(".field"),
            grid = field.parentElement,
            r = node.getBoundingClientRect(),
            dialog = node.closest("[role=dialog]").getBoundingClientRect(),
            footer = node.closest("[role=dialog]").querySelector("footer").getBoundingClientRect();
          return {
            fieldWidth: r.width,
            gridWidth: grid.getBoundingClientRect().width,
            gap: parseFloat(getComputedStyle(grid).columnGap),
            dialog: dialog.toJSON(),
            footer: footer.toJSON(),
            viewport: [innerWidth, innerHeight],
          };
        });
        assert.ok(
          Math.abs(geometry.fieldWidth - (geometry.gridWidth - geometry.gap) / 2) < 1,
          JSON.stringify(geometry),
        );
        assert.ok(
          geometry.dialog.top >= 15 && geometry.dialog.bottom <= viewport.height - 15,
          JSON.stringify(geometry),
        );
        assert.ok(geometry.footer.bottom <= geometry.dialog.bottom, JSON.stringify(geometry));
        await field.click();
        await expect(page.getByRole("option")).toHaveCount(5);
        assert.deepEqual(
          (await page.getByRole("option").allTextContents()).map((value) =>
            value.replace(/\u2713/g, ""),
          ),
          ["1", "2", "3", "4", "5"],
        );
        await page.getByRole("option", { name: "5", exact: true }).click();
        await page.screenshot({ path: path.join(output, name + ".png") });
        await dialog.getByRole("button", { name: "Save", exact: true }).click();
        await expect(dialog).toBeHidden();
        assert.equal(patches.at(-1).maxConcurrentUploads, 5);
        await page.reload();
        await open();
        await expect(field).toContainText("5");
        await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
        assert.deepEqual(errors, []);
        results.push({ name, geometry, savedValue: 5, preservedAfterReload: true });
        console.log(name + " passed");
      } finally {
        await context.close();
        await writeFile(path.join(output, "results.json"), JSON.stringify(results, null, 2) + "\n");
      }
    }
} finally {
  await browser.close();
}
