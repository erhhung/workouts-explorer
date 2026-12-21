import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "./browser-fixture.mjs";
import { chromium } from "@playwright/test";
const root = fileURLToPath(new URL("../../", import.meta.url)),
  output = process.env.UI_ACCEPTANCE_OUTPUT ?? path.join(root, "test-results/status-badge");
await mkdir(output, { recursive: true });
const styles = (await readdir(path.join(root, "dist/assets"))).find((name) =>
  /^index-.*\.css$/.test(name),
);
const userStyle = (await readdir(path.join(root, "dist/assets"))).find((name) =>
  /^UserApp-.*\.css$/.test(name),
);
const bundle = await build({
  stdin: {
    resolveDir: root,
    loader: "tsx",
    contents: `import React from'react';import{createRoot}from'react-dom/client';import{StatusBadge}from'./src/common/components/StatusBadge';createRoot(document.getElementById('root')).render(<>{['neutral','success','info','warning','running','partial','error','stale'].flatMap(tone=>['regular','compact'].map(size=><div key={tone+size} className="fixture-row" style={{display:'flex',alignItems:'stretch',width:300,minHeight:80,gap:8}}><strong style={{minWidth:0,flex:'1 1 0'}}>A deliberately wrapped data source name that occupies several lines</strong><StatusBadge tone={tone as any} size={size as any}>Cancellation requested</StatusBadge></div>))}</>);`,
  },
  bundle: true,
  write: false,
  format: "iife",
  platform: "browser",
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
});
const browser = await chromium.launch(),
  results = [];
try {
  for (const theme of ["light", "dark"]) {
    const context = await browser.newContext({
        viewport: { width: 1032, height: 1290 },
        deviceScaleFactor: 2,
      }),
      page = await context.newPage();
    await context.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      assert.equal(url.origin, "https://badge-fixture.example.test");
      if (url.pathname.startsWith("/assets/"))
        return route.fulfill({
          contentType: url.pathname.endsWith(".css") ? "text/css" : "font/woff2",
          body: await readFile(path.join(root, "dist", url.pathname)),
        });
      if (url.pathname === "/fixture.js")
        return route.fulfill({
          contentType: "application/javascript",
          body: Buffer.from(bundle.outputFiles[0].contents),
        });
      return route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><html data-theme="${theme}"><head><link rel="stylesheet" href="/assets/${styles}"><link rel="stylesheet" href="/assets/${userStyle}"></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>`,
      });
    });
    await page.goto("https://badge-fixture.example.test/");
    await page.evaluate(() => document.fonts.ready);
    for (const layout of ["flex", "grid"]) {
      if (layout === "grid")
        await page.locator(".fixture-row").evaluateAll((nodes) =>
          nodes.forEach((node) => {
            node.style.display = "grid";
            node.style.gridTemplateColumns = "minmax(0,1fr) max-content";
          }),
        );
      const badges = await page.locator(".status-badge").evaluateAll((nodes) =>
        nodes.map((node) => {
          const c = getComputedStyle(node),
            r = node.getBoundingClientRect(),
            parent = node.parentElement.getBoundingClientRect(),
            range = document.createRange();
          range.selectNodeContents(node);
          const expected = Math.max(
            parseFloat(c.minHeight) || 0,
            parseFloat(c.lineHeight) +
              parseFloat(c.paddingTop) +
              parseFloat(c.paddingBottom) +
              parseFloat(c.borderTopWidth) +
              parseFloat(c.borderBottomWidth),
          );
          return {
            class: node.className,
            height: r.height,
            width: r.width,
            expected,
            parentHeight: parent.height,
            center: r.top + r.height / 2,
            parentCenter: parent.top + parent.height / 2,
            lines: new Set([...range.getClientRects()].map((r) => r.top)).size,
            flex: c.flexShrink,
            wrap: c.whiteSpace,
          };
        }),
      );
      assert.equal(badges.length, 16);
      for (const badge of badges) {
        assert.equal(badge.lines, 1);
        assert.equal(badge.wrap, "nowrap");
        assert.equal(badge.flex, "0");
        assert.ok(Math.abs(badge.height - badge.expected) < 0.5, JSON.stringify(badge));
        assert.ok(badge.parentHeight > badge.height);
        assert.ok(Math.abs(badge.center - badge.parentCenter) < 0.5);
      }
      results.push({ theme, layout, badges, passed: true });
    }
    const placements = await page.evaluate(() => {
      const root = document.createElement("div");
      root.style.width = "400px";
      document.body.append(root);
      const regular = document.querySelector(".status-badge--regular"),
        compact = document.querySelector(".status-badge--compact");
      root.innerHTML =
        '<section class="sync-card"><div class="sync-card-heading"><div><p class="card-kicker">Automated</p><h2>Schedule & freshness</h2></div></div></section><section class="sync-card"><div class="sync-card-heading"><div><p class="card-kicker">Job</p><h2>Run detail</h2></div></div></section><div class="freshness-list"><article><div><strong>Example source</strong></div><dl><dt>Last successful sync</dt></dl></article><article><div><strong>Example source without a badge</strong></div><dl><dt>Last successful sync</dt></dl></article></div>';
      const headings = [...root.querySelectorAll(".sync-card-heading")];
      headings[0].append(compact.cloneNode(true));
      headings[1].append(regular.cloneNode(true));
      root.querySelector(".freshness-list article >div").append(compact.cloneNode(true));
      headings[0].querySelector(".status-badge").textContent = "Enabled";
      headings[1].querySelector(".status-badge").textContent = "Completed";
      root.querySelector(".freshness-list .status-badge").textContent = "Stale";
      const rect = (node) => node.getBoundingClientRect(),
        center = (node) => rect(node).top + rect(node).height / 2;
      const headers = headings.map((header) => {
        const badge = header.querySelector(".status-badge"),
          card = header.parentElement;
        return {
          top: rect(badge).top - rect(header).top,
          inset: rect(badge).top - rect(card).top,
          expectedInset:
            parseFloat(getComputedStyle(card).paddingTop) +
            parseFloat(getComputedStyle(card).borderTopWidth),
        };
      });
      const article = root.querySelector(".freshness-list article"),
        badge = article.querySelector(".status-badge"),
        name = article.querySelector("strong"),
        plain = root.querySelector(".freshness-list article:last-child");
      const result = {
        headers,
        top: rect(badge).top - rect(article).top,
        bottom: rect(article.querySelector("dl")).top - rect(badge).bottom,
        nameCenter: center(name),
        badgeCenter: center(badge),
        plainTop: rect(plain.querySelector("strong")).top - rect(plain).top,
        padding: parseFloat(getComputedStyle(article).paddingTop),
      };
      root.remove();
      return result;
    });
    for (const header of placements.headers) {
      assert.ok(Math.abs(header.top) < 0.5);
      assert.ok(Math.abs(header.inset - header.expectedInset) < 0.5);
    }
    assert.ok(Math.abs(placements.top - placements.padding) < 0.5, JSON.stringify(placements));
    assert.ok(Math.abs(placements.bottom - placements.padding) < 0.5, JSON.stringify(placements));
    assert.ok(
      Math.abs(placements.nameCenter - placements.badgeCenter) < 0.5,
      JSON.stringify(placements),
    );
    assert.ok(Math.abs(placements.plainTop - placements.padding) < 0.5, JSON.stringify(placements));
    results.push({ theme, placements, passed: true });
    await context.close();
    console.log(`${theme}: all tones and sizes passed flex/grid wrapping`);
  }
} finally {
  await browser.close();
  await writeFile(path.join(output, "results.json"), JSON.stringify(results, null, 2) + "\n");
}
