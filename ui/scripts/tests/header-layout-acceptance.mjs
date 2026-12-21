import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const output = process.env.UI_ACCEPTANCE_OUTPUT ?? path.join(root, "test-results/header-layout");
await mkdir(output, { recursive: true });
const css = (await readdir(path.join(root, "dist/assets"))).find((name) =>
  /^index-.*\.css$/.test(name),
);
assert.ok(css, "Build the UI before testing header layout.");
const tablets = [
  [744, 1133],
  [768, 1024],
  [820, 1180],
  [834, 1194],
  [834, 1210],
  [1024, 1366],
  [1032, 1376],
];
const profiles = tablets.flatMap(([width, height]) => [
  { width, height },
  { width: height, height: width },
]);
profiles.push(
  { width: 1376, height: 946 },
  { width: 1440, height: 1000 },
  { width: 1920, height: 1080 },
);
const markup = (role, labels) =>
  `<header class="app-header" data-role="${role}"><a class="wordmark" href="#"><div class="mark mark--compact" aria-hidden="true"><span></span><span></span><span></span></div><span>Workouts Explorer</span></a><nav aria-label="${role}">${labels.map((label) => `<a href="#">${label}</a>`).join("")}</nav><button class="avatar-trigger"><span class="avatar"><span class="avatar-visual"><span>AB</span></span></span><span class="avatar-name">Alex Example</span><span class="menu-chevron">v</span></button></header>`;
const browser = await chromium.launch(),
  results = [];
try {
  for (const theme of ["light", "dark"])
    for (const viewport of profiles) {
      const context = await browser.newContext({
          viewport,
          deviceScaleFactor: viewport.width < 1440 ? 2 : 1,
        }),
        page = await context.newPage();
      await context.route("**/*", async (route) => {
        const url = new URL(route.request().url());
        assert.equal(url.origin, "https://header-fixture.example.test");
        if (url.pathname.startsWith("/assets/"))
          return route.fulfill({
            body: await readFile(path.join(root, "dist", url.pathname.slice(1))),
            contentType: url.pathname.endsWith(".css") ? "text/css" : "font/woff2",
          });
        return route.fulfill({
          contentType: "text/html",
          body: `<!doctype html><html data-theme="${theme}"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/assets/${css}"></head><body>${markup("owner", ["Summary", "Map", "Stats", "Data Sync"])}${markup("administrator", ["Accounts", "OSM Maps", "Operations", "Settings"])}</body></html>`,
        });
      });
      try {
        await page.goto("https://header-fixture.example.test/");
        await page.evaluate(() => document.fonts.ready);
        const samples = [];
        for (const [brand, profile] of [
          ["Workouts Explorer", "Li"],
          ["Workouts Explorer", "Alexandria Example With A Deliberately Long Profile Name"],
          ["Workouts Explorer With A Deliberately Long Brand", "Alex Example"],
        ]) {
          await page.evaluate(
            ({ brand, profile }) => {
              document
                .querySelectorAll(".wordmark > span")
                .forEach((node) => (node.textContent = brand));
              document
                .querySelectorAll(".avatar-name")
                .forEach((node) => (node.textContent = profile));
            },
            { brand, profile },
          );
          const measurements = await page.locator(".app-header").evaluateAll((headers) =>
            headers.map((header) => {
              const box = (node) => {
                  const { left, right, width, height } = node.getBoundingClientRect();
                  return { left, right, width, height };
                },
                nav = box(header.querySelector("nav")),
                logo = header.querySelector(".wordmark"),
                account = box(header.querySelector(".avatar-trigger"));
              return {
                role: header.dataset.role,
                viewport: innerWidth,
                nav,
                logo: getComputedStyle(logo).display === "none" ? null : box(logo),
                account,
                paddingLeft: getComputedStyle(header).paddingLeft,
                paddingRight: getComputedStyle(header).paddingRight,
                documentWidth: document.documentElement.scrollWidth,
              };
            }),
          );
          for (const value of measurements) {
            assert.ok(
              Math.abs((value.nav.left + value.nav.right) / 2 - viewport.width / 2) < 0.6,
              `Header tabs must be page-centered: ${JSON.stringify(value)}`,
            );
            assert.ok(value.account.left >= value.nav.right + 8, JSON.stringify(value));
            if (value.logo)
              assert.ok(value.logo.right <= value.nav.left - 8, JSON.stringify(value));
            assert.ok(value.account.width >= 44 && value.account.height >= 44);
            assert.ok(value.documentWidth <= viewport.width);
            assert.equal(value.paddingLeft, value.paddingRight);
          }
          samples.push({ brand, profile, measurements });
        }
        await page.screenshot({
          path: path.join(output, `${viewport.width}x${viewport.height}-${theme}.png`),
        });
        results.push({ viewport, theme, samples, status: "passed" });
        console.log(`${viewport.width}x${viewport.height}-${theme}: passed`);
      } finally {
        await context.close();
      }
    }
} finally {
  await writeFile(path.join(output, "results.json"), JSON.stringify(results, null, 2) + "\n");
  await browser.close();
}
