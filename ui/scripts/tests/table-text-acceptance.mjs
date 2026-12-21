import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
const root = fileURLToPath(new URL("../../", import.meta.url)),
  output = process.env.UI_ACCEPTANCE_OUTPUT ?? path.join(root, "test-results/table-text");
await mkdir(output, { recursive: true });
const assets = await readdir(path.join(root, "dist/assets")),
  styles = ["index", "AdminApp"].map((prefix) =>
    assets.find((name) => new RegExp("^" + prefix + "-.*\\.css$").test(name)),
  );
assert.ok(styles.every(Boolean), "Build UI before checking table text.");
const browser = await chromium.launch(),
  results = [];
try {
  for (const theme of ["light", "dark"])
    for (const touch of [false, true])
      for (const width of [
        744, 768, 820, 834, 1024, 1032, 1133, 1180, 1194, 1210, 1366, 1376, 1440, 1920, 2560,
      ]) {
        if (process.env.UI_TABLE_WIDTH && width !== Number(process.env.UI_TABLE_WIDTH)) continue;
        const context = await browser.newContext({
            viewport: { width, height: 1000 },
            deviceScaleFactor: touch ? 2 : 1,
            hasTouch: touch,
          }),
          page = await context.newPage();
        await context.route("**/*", async (route) => {
          const u = new URL(route.request().url());
          assert.equal(u.origin, "https://table-text.example.test");
          assert.equal(route.request().method(), "GET");
          if (u.pathname.startsWith("/assets/"))
            return route.fulfill({
              body: await readFile(path.join(root, "dist", u.pathname.slice(1))),
              contentType: u.pathname.endsWith(".css") ? "text/css" : "font/woff2",
            });
          return route.fulfill({
            contentType: "text/html",
            body: `<!doctype html><html data-theme="${theme}"><head><meta name="viewport" content="width=device-width,initial-scale=1">${styles.map((name) => `<link rel="stylesheet" href="/assets/${name}">`).join("")}</head><body><main class="stats-page admin-page" style="height:100vh"><div class="navigation-pane-slot" data-pinned="false"><aside class="stats-sidebar navigation-pane" data-open="false"></aside></div><section class="stats-report-viewport"><section class="stats-report admin-content"><section class="data-table-section data-table-section--narrow users-table-section page-centered"><div class="section-line table-caption"><h2>Users</h2><button class="text-action">Invite a user</button></div><div class="data-table-scroll data-table-scroll--natural"><table class="data-table admin-users"><thead><tr><th aria-sort="ascending"><button><span class="column-label">Name</span></button></th><th><button><span class="column-label">E-mail</span></button></th><th><button><span class="column-label">Workouts</span></button></th></tr></thead><tbody><tr><td class="normal-value">Example person</td><td>person@example.com</td><td><span class="osm-regions-workouts--incomplete">123</span></td></tr><tr><td>Normal table text</td><td>Readable values</td><td>456</td></tr></tbody></table></div></section></section></section></main></body></html>`,
          });
        });
        try {
          await page.goto("https://table-text.example.test/");
          await page.evaluate(() => {
            const footer = document.createElement("footer");
            footer.className = "table-footer";
            footer.innerHTML =
              '<nav class="pagination"><div class="pagination-controls"><div class="pagination-group">' +
              Array.from(
                { length: 3 },
                () =>
                  '<button class="secondary pagination-button"><svg viewBox="0 0 26 18"><path d="M7 3 18 9 7 15"/></svg></button>',
              ).join("") +
              '</div><span class="pagination-position"><span>Page 1 of 12</span></span><div class="pagination-group">' +
              Array.from(
                { length: 3 },
                () =>
                  '<button class="secondary pagination-button"><svg viewBox="0 0 26 18"><path d="M7 3 18 9 7 15"/></svg></button>',
              ).join("") +
              "</div></div></nav>";
            document.querySelector(".users-table-section").append(footer);
          });
          await page.evaluate(() => document.fonts.ready);
          const value = await page.evaluate(() => {
            const table = document.querySelector(".data-table"),
              cell = table.querySelector(".normal-value"),
              header = table.querySelector("th button"),
              yellow = table.querySelector(".osm-regions-workouts--incomplete"),
              section = table.closest(".users-table-section"),
              css = (e) => {
                const c = getComputedStyle(e);
                return {
                  color: c.color,
                  weight: c.fontWeight,
                  opacity: c.opacity,
                  fill: c.webkitTextFillColor,
                  font: c.fontFamily,
                };
              };
            return {
              touch: matchMedia("(any-pointer:coarse)").matches,
              cell: css(cell),
              header: css(header),
              yellow: css(yellow),
              width: section.getBoundingClientRect().width,
              availableWidth: (() => {
                const report = section.closest(".stats-report"),
                  style = getComputedStyle(report);
                return (
                  report.clientWidth -
                  parseFloat(style.paddingLeft) -
                  parseFloat(style.paddingRight)
                );
              })(),
              fonts: [...document.fonts]
                .filter((f) => f.family === "Atkinson Hyperlegible Next")
                .map((f) => f.status),
              documentWidth: document.documentElement.scrollWidth,
              viewport: innerWidth,
              pageButtons: [
                ...document.querySelectorAll(".pagination-button, .pagination-button *"),
              ].map((node) => ({
                selection: getComputedStyle(node).userSelect,
                callout: getComputedStyle(node).webkitTouchCallout,
              })),
              captionSelection: getComputedStyle(document.querySelector(".pagination-position"))
                .userSelect,
            };
          });
          assert.equal(value.touch, touch);
          assert.equal(value.captionSelection, "none");
          for (const button of value.pageButtons) assert.equal(button.selection, "none");
          assert.equal(value.cell.weight, touch ? "450" : "400");
          assert.equal(value.header.weight, touch ? "750" : "700");
          assert.equal(value.cell.opacity, "1");
          assert.equal(value.yellow.opacity, "1");
          assert.equal(
            value.cell.color,
            theme === "dark" ? "rgb(242, 240, 230)" : "rgb(21, 35, 31)",
          );
          assert.equal(
            value.yellow.color,
            theme === "dark" ? "rgb(246, 219, 77)" : "rgb(128, 106, 0)",
          );
          assert.equal(value.cell.fill, value.cell.color);
          assert.deepEqual(value.fonts, ["loaded"]);
          assert.ok(value.width <= 1024.1);
          assert.ok(
            Math.abs(value.width - Math.min(1024, value.availableWidth)) < 1,
            JSON.stringify(value),
          );
          const layouts = [];
          for (const pinned of [true, false])
            for (const [kind, classes, preferred] of [
              [
                "users",
                "data-table-section data-table-section--narrow users-table-section page-centered",
                1024,
              ],
              [
                "announcements",
                "data-table-section data-table-section--narrow announcements-section page-centered",
                1152,
              ],
              ["wide", "data-table-section page-centered", 1392],
            ]) {
              const layout = await page.evaluate(
                ({ pinned, classes }) => {
                  document.querySelector(".navigation-pane-slot").dataset.pinned = String(pinned);
                  document.querySelector(".navigation-pane").dataset.open = String(pinned);
                  const section = document.querySelector(".stats-report .data-table-section");
                  section.className = classes;
                  const report = section.closest(".stats-report"),
                    style = getComputedStyle(report),
                    rect = section.getBoundingClientRect(),
                    r = report.getBoundingClientRect();
                  return {
                    width: rect.width,
                    available:
                      report.clientWidth -
                      parseFloat(style.paddingLeft) -
                      parseFloat(style.paddingRight),
                    left: rect.left,
                    right: rect.right,
                    allowedLeft: r.left + parseFloat(style.paddingLeft),
                    allowedRight: r.right - parseFloat(style.paddingRight),
                    documentWidth: document.documentElement.scrollWidth,
                  };
                },
                { pinned, classes },
              );
              assert.ok(
                Math.abs(layout.width - Math.min(preferred, layout.available)) < 1,
                JSON.stringify({ width, kind, pinned, layout }),
              );
              assert.ok(
                layout.left >= layout.allowedLeft - 1 && layout.right <= layout.allowedRight + 1,
                JSON.stringify(layout),
              );
              assert.ok(layout.documentWidth <= width);
              layouts.push({ kind, pinned, ...layout });
            }
          await page.evaluate(() => {
            document.querySelector(".stats-report .data-table-section").className =
              "data-table-section data-table-section--narrow users-table-section page-centered";
          });
          assert.ok(value.documentWidth <= width);
          if (touch && width === 1376) {
            const button = await page
                .locator(".pagination-group")
                .first()
                .locator("button")
                .last()
                .boundingBox(),
              session = await context.newCDPSession(page);
            await session.send("Input.dispatchTouchEvent", {
              type: "touchStart",
              touchPoints: [{ x: button.x + button.width - 2, y: button.y + button.height / 2 }],
            });
            await page.waitForTimeout(650);
            await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
            await session.detach();
            assert.equal(await page.evaluate(() => window.getSelection().toString()), "");
            await page.keyboard.press("Escape");
          }
          await page.screenshot({
            path: path.join(output, `${width}-${theme}-${touch ? "touch" : "desktop"}.png`),
          });
          results.push({ theme, width, touch, ...value, layouts, status: "passed" });
          console.log(`${width}-${theme}-${touch ? "touch" : "desktop"}: passed`);
        } finally {
          await context.close();
        }
      }
} finally {
  await writeFile(path.join(output, "results.json"), JSON.stringify(results, null, 2) + "\n");
  await browser.close();
}
