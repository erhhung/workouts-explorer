import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import postcss from "postcss";
import { build } from "./browser-fixture.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const output = process.env.UI_ACCEPTANCE_OUTPUT ?? path.join(root, "test-results/header-layout");
await mkdir(output, { recursive: true });
const css = (await readdir(path.join(root, "dist/assets"))).find((name) =>
  /^index-.*\.css$/.test(name),
);
assert.ok(css, "Build the UI before testing header layout.");
// Chromium can exercise the complete pending iOS policy, rather than a subset
// of its hit-area rules. Native Safari still owns loupe/callout confirmation.
let iosPreview = "";
if (process.env.UI_HEADER_IOS_PREVIEW === "1") {
  const policies = [];
  postcss
    .parse(await readFile(path.join(root, "src/common/styles.css"), "utf8"))
    .walkAtRules("supports", (rule) => {
      if (rule.params === "(-webkit-touch-callout: none)") policies.push(rule);
    });
  assert.equal(policies.length, 1, "Keep the complete iOS preview policy together.");
  iosPreview = policies[0].nodes.map((node) => node.toString()).join("\n");
}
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
async function assertOpenTriggerTaps(page, role) {
  const points = await page.evaluate((role) => {
    const trigger = document.querySelector(`[data-role="${role}"] .header-tab-trigger`);
    const popup = document.querySelector(".header-tab-options");
    const records = [];
    const pointers = [];
    const observer = new MutationObserver((mutations) => records.push(...mutations));
    observer.observe(trigger, {
      attributes: true,
      attributeFilter: ["aria-expanded"],
      attributeOldValue: true,
    });
    const recordPointer = (event) =>
      pointers.push({
        type: event.pointerType,
        target: event.target.tagName,
        contained: trigger.contains(event.target),
      });
    document.addEventListener("pointerdown", recordPointer, true);
    window.headerTapProbe = {
      trigger,
      popup,
      options: [...popup.querySelectorAll('[role="option"]')],
      records,
      pointers,
      observer,
      recordPointer,
      navigations: window.headerNavigations.length,
    };
    const points = [
      trigger.querySelector(".header-tab-current > span:first-child"),
      trigger.querySelector(".header-tab-current > span:last-child"),
      trigger.querySelector(".header-tab-current > span:first-child"),
    ].map((node) => {
      const box = node.getBoundingClientRect();
      if (box.width <= 0 || box.height <= 0) throw new Error("Trigger tap target must be visible");
      return {
        kind: "label-or-indicator",
        x: box.left + box.width / 2,
        y: box.top + box.height / 2,
      };
    });
    const box = trigger.getBoundingClientRect();
    const style = getComputedStyle(trigger);
    const left = parseFloat(style.getPropertyValue("--header-trigger-hit-left")) || 0;
    const right = parseFloat(style.getPropertyValue("--header-trigger-hit-right")) || 0;
    const top = parseFloat(style.getPropertyValue("--header-trigger-hit-top")) || 0;
    points.push({ kind: "visual-left-inside", x: box.left + 0.5, y: box.top + box.height / 2 });
    points.push({ kind: "visual-right-inside", x: box.right - 0.5, y: box.top + box.height / 2 });
    for (const offset of [1, 8, 16]) {
      if (left > offset)
        points.push({
          kind: `left-cushion-${offset}`,
          x: box.left - offset,
          y: box.top + box.height / 2,
        });
      if (right > offset)
        points.push({
          kind: `right-cushion-${offset}`,
          x: box.right + offset,
          y: box.top + box.height / 2,
        });
    }
    if (top > 4 && left > 4) points.push({ kind: "above-left", x: box.left - 4, y: box.top - 4 });
    if (top > 4 && right > 4)
      points.push({ kind: "above-right", x: box.right + 4, y: box.top - 4 });
    window.headerTapProbe.width = box.width;
    return points;
  }, role);
  const samples = [];
  try {
    for (const point of points) {
      const { x, y } = point;
      // Element tap/click waits for pointer-events ownership that a modal may block.
      // Coordinates exercise the native hit target and compatibility click instead.
      await page.touchscreen.tap(x, y);
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      );
      const state = await page.evaluate(() => {
        const probe = window.headerTapProbe;
        probe.records.push(...probe.observer.takeRecords());
        const options = [...probe.popup.querySelectorAll('[role="option"]')];
        return {
          expanded: probe.trigger.getAttribute("aria-expanded"),
          connected: probe.popup.isConnected,
          samePopup: document.querySelector(".header-tab-options") === probe.popup,
          sameOptions:
            options.length === probe.options.length &&
            options.every((node, index) => node === probe.options[index]),
          changes: probe.records.length,
          width: probe.trigger.getBoundingClientRect().width,
          navigations: window.headerNavigations.length - probe.navigations,
          pointers: probe.pointers,
        };
      });
      assert.equal(state.expanded, "true", `${role} trigger tap closed its popup`);
      assert.ok(
        state.connected && state.samePopup && state.sameOptions,
        `${role} popup was recreated`,
      );
      assert.equal(state.changes, 0, `${role} trigger tap caused an intermediate closed state`);
      assert.equal(state.navigations, 0, `${role} trigger tap navigated`);
      assert.equal(state.width, await page.evaluate(() => window.headerTapProbe.width));
      assert.ok(
        state.pointers.length > samples.length &&
          state.pointers.every((pointer) => pointer.type === "touch"),
      );
      samples.push({ point, ...state });
    }
  } finally {
    await page.evaluate(() => {
      const probe = window.headerTapProbe;
      probe.observer.disconnect();
      document.removeEventListener("pointerdown", probe.recordPointer, true);
      delete window.headerTapProbe;
    });
  }
  return { role, samples };
}
async function assertOutsideTriggerEdges(page, role, viewport) {
  const trigger = page.locator(`[data-role="${role}"] .header-tab-trigger`);
  const samples = [];
  for (const kind of [
    "left-outside",
    "right-outside",
    "above-outside",
    "far-outside",
    "mouse-edge",
  ]) {
    await trigger.click();
    await page.locator(".header-tab-options").waitFor();
    const point = await page.evaluate(
      ({ role, kind, height }) => {
        const trigger = document.querySelector(`[data-role="${role}"] .header-tab-trigger`);
        const box = trigger.getBoundingClientRect();
        const style = getComputedStyle(trigger);
        const inset = (side) =>
          parseFloat(style.getPropertyValue(`--header-trigger-hit-${side}`)) || 0;
        const records = [];
        const observer = new MutationObserver((items) => records.push(...items));
        observer.observe(trigger, {
          attributes: true,
          attributeFilter: ["aria-expanded"],
          attributeOldValue: true,
        });
        window.headerOutsideProbe = {
          trigger,
          records,
          observer,
          navigations: window.headerNavigations.length,
        };
        const y = box.top + box.height / 2;
        if (kind === "left-outside") return { x: box.left - inset("left") - 1, y };
        if (kind === "right-outside") return { x: box.right + inset("right") + 1, y };
        if (kind === "above-outside")
          return { x: box.left + box.width / 2, y: Math.max(0.5, box.top - inset("top") - 1) };
        if (kind === "mouse-edge") return { x: box.left - 1, y };
        return { x: 12, y: height - 12 };
      },
      { role, kind, height: viewport.height },
    );
    try {
      if (kind === "mouse-edge") await page.mouse.click(point.x, point.y);
      else await page.touchscreen.tap(point.x, point.y);
      await page.locator(".header-tab-options").waitFor({ state: "hidden" });
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      );
      const state = await page.evaluate(() => {
        const probe = window.headerOutsideProbe;
        probe.records.push(...probe.observer.takeRecords());
        return {
          expanded: probe.trigger.getAttribute("aria-expanded"),
          changes: probe.records.map((record) => record.oldValue),
          navigations: window.headerNavigations.length - probe.navigations,
        };
      });
      assert.equal(state.expanded, "false", `${role} outside activation reopened the popup`);
      assert.deepEqual(
        state.changes,
        ["true"],
        `${role} outside activation must dismiss exactly once`,
      );
      assert.equal(state.navigations, 0);
      samples.push({ kind, point, ...state });
    } finally {
      await page.evaluate(() => {
        window.headerOutsideProbe.observer.disconnect();
        delete window.headerOutsideProbe;
      });
    }
  }
  return { role, samples };
}
profiles.push(
  { width: 180, height: 956 },
  { width: 240, height: 956 },
  { width: 320, height: 956 },
  { width: 440, height: 956 },
  { width: 440, height: 796 },
  { width: 1376, height: 946 },
  { width: 1440, height: 1000 },
  { width: 1920, height: 1080 },
);
const bundle = await build({
  stdin: {
    resolveDir: root,
    loader: "tsx",
    contents: `
      import React, { useState } from 'react';
      import { createRoot } from 'react-dom/client';
      import { ResponsiveHeader } from './src/common/components/ResponsiveHeader';
      import { Mark } from './src/common/components/Mark';
      window.headerNavigations = [];
      function Fixture() {
        const [text, setText] = useState({ brand: 'Workouts Explorer', profile: 'Alex Example' });
        const [selected, setSelected] = useState({ owner: 0, administrator: 0 });
        window.setHeaderText = setText;
        return <>{[
          ['owner', ['Summary', 'Map', 'Stats', 'Data Sync']],
          ['administrator', ['Accounts', 'OSM Maps', 'Operations', 'Settings']],
        ].map(([role, labels]) => <section key={role} data-role={role}>
          <ResponsiveHeader home='/' onBrandNavigate={() => {}}
            brand={<><Mark compact /><span>{text.brand}</span></>}
            navigationLabel={role}
            tabs={labels.map((label, index) => ({
              href: '/' + role + '/' + index, label, current: selected[role] === index,
              onNavigate: () => {
                window.headerNavigations.push({ role, index });
                setSelected(old => ({ ...old, [role]: index }));
              },
            }))}
            account={<button className='avatar-trigger' aria-label='Account'>
              <span className='avatar'><span className='avatar-visual'><span>A</span></span></span>
              <span className='avatar-name'>{text.profile}</span>
              <span className='menu-chevron' aria-hidden='true'>v</span>
            </button>}
          />
        </section>)}</>;
      }
      createRoot(document.getElementById('root')).render(<Fixture />);
    `,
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
  for (const theme of ["light", "dark"])
    for (const viewport of profiles) {
      const context = await browser.newContext({
          viewport,
          deviceScaleFactor: viewport.width < 1440 ? 2 : 1,
          hasTouch: viewport.width === 440,
        }),
        page = await context.newPage();
      await context.route("**/*", async (route) => {
        const url = new URL(route.request().url());
        assert.equal(url.origin, "https://header-fixture.example.test");
        if (url.pathname === "/fixture.js")
          return route.fulfill({
            contentType: "application/javascript",
            body: Buffer.from(bundle.outputFiles[0].contents),
          });
        if (url.pathname.startsWith("/assets/"))
          return route.fulfill({
            body: await readFile(path.join(root, "dist", url.pathname.slice(1))),
            contentType: url.pathname.endsWith(".css") ? "text/css" : "font/woff2",
          });
        return route.fulfill({
          contentType: "text/html",
          body: `<!doctype html><html data-theme="${theme}"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/assets/${css}"><style>${iosPreview}</style></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>`,
        });
      });
      try {
        await page.goto("https://header-fixture.example.test/");
        await page.locator(".app-header").first().waitFor();
        await page.evaluate(() => document.fonts.ready);
        const samples = [];
        for (const [brand, profile] of [
          ["Workouts Explorer", "Li"],
          ["Workouts Explorer", "Alexandria Example With A Deliberately Long Profile Name"],
          ["Workouts Explorer With A Deliberately Long Brand", "Alex Example"],
        ]) {
          await page.evaluate(({ brand, profile }) => window.setHeaderText({ brand, profile }), {
            brand,
            profile,
          });
          await page.waitForFunction(
            (profile) => document.querySelector(".avatar-name")?.textContent === profile,
            profile,
          );
          const measurements = await page.locator(".app-header").evaluateAll((headers) =>
            headers.map((header) => {
              const box = (node) => {
                  const { left, right, width, height } = node.getBoundingClientRect();
                  return { left, right, width, height };
                },
                nav = box(header.querySelector("nav")),
                logo = header.querySelector(".wordmark"),
                accountNode = header.querySelector(".header-account"),
                account =
                  getComputedStyle(accountNode).display === "none" ? null : box(accountNode);
              return {
                role: header.closest("[data-role]").dataset.role,
                fit: Number(header.dataset.headerFit),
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
            if (value.account) {
              assert.ok(value.account.left >= value.nav.right + 8, JSON.stringify(value));
              assert.ok(value.account.width >= 44 && value.account.height >= 44);
            }
            if (value.logo)
              assert.ok(value.logo.right <= value.nav.left - 8, JSON.stringify(value));
            if (viewport.width === 440) {
              assert.equal(value.fit, 3, JSON.stringify(value));
              assert.ok(value.logo && value.account, JSON.stringify(value));
            }
            assert.ok(value.documentWidth <= viewport.width);
            assert.equal(value.paddingLeft, value.paddingRight);
          }
          samples.push({ brand, profile, measurements });
        }
        const triggerTapOwnership = [];
        const outsideTriggerEdges = [];
        if (viewport.width === 440) {
          for (const [role, labels] of [
            ["owner", ["Summary", "Map", "Stats", "Data Sync"]],
            ["administrator", ["Accounts", "OSM Maps", "Operations", "Settings"]],
          ]) {
            const navigation = page.getByRole("navigation", { name: role, exact: true });
            const trigger = navigation.getByRole("combobox");
            const width = (await trigger.boundingBox()).width;
            let menuWidth;
            for (const label of labels) {
              await trigger.click();
              await page.getByRole("option", { name: label, exact: true }).click();
              await page.waitForFunction(
                ({ role, label }) =>
                  document.querySelector(
                    `[aria-label="${role}"] .header-tab-current > span:first-child`,
                  )?.textContent === label,
                { role, label },
              );
              assert.ok(
                Math.abs((await trigger.boundingBox()).width - width) < 0.2,
                `${role} dropdown width changed for ${label}`,
              );
              await trigger.click();
              const menu = await page.locator(".header-tab-options").evaluate((content) => ({
                width: content.getBoundingClientRect().width,
                rows: [...content.querySelectorAll('[role="option"]')].map((item) => {
                  const text = item.querySelector(":scope > [id]");
                  const slot = item.querySelector(".header-tab-check-slot");
                  return {
                    labelRight: text.getBoundingClientRect().right,
                    slotLeft: slot.getBoundingClientRect().left,
                    slotRight: slot.getBoundingClientRect().right,
                    rowRight: item.getBoundingClientRect().right,
                    gap: parseFloat(getComputedStyle(item).columnGap),
                  };
                }),
              }));
              menuWidth ??= menu.width;
              assert.ok(Math.abs(menu.width - menuWidth) < 0.2, `${role} open menu resized`);
              assert.ok(
                Math.max(...menu.rows.map((row) => row.labelRight + row.gap)) <=
                  Math.min(...menu.rows.map((row) => row.slotLeft)) + 0.2,
                `${role} checkmark lane overlaps the widest label: ${JSON.stringify(menu)}`,
              );
              assert.ok(menu.rows.every((row) => row.slotRight < row.rowRight));
              if (label === labels[0])
                triggerTapOwnership.push(await assertOpenTriggerTaps(page, role));
              await page.keyboard.press("Escape");
              assert.ok(await trigger.evaluate((node) => document.activeElement === node));
            }
            outsideTriggerEdges.push(await assertOutsideTriggerEdges(page, role, viewport));
            const button = page.locator(`[data-role="${role}"] .header-tab-trigger`);
            const before = await page.evaluate(() => window.headerNavigations.length);
            await trigger.click();
            await page.touchscreen.tap(12, viewport.height - 12);
            await page.locator(".header-tab-options").waitFor({ state: "hidden" });
            assert.equal(await button.getAttribute("aria-expanded"), "false");
            assert.equal(await page.evaluate(() => window.headerNavigations.length), before);
            const bounds = await button.boundingBox();
            await page.touchscreen.tap(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
            const option = page.getByRole("option", { name: labels[0], exact: true });
            await option.waitFor();
            const choice = await option.boundingBox();
            await page.touchscreen.tap(choice.x + choice.width / 2, choice.y + choice.height / 2);
            await page.waitForFunction(
              ({ role, label }) =>
                document.querySelector(
                  `[data-role="${role}"] .header-tab-current > span:first-child`,
                )?.textContent === label,
              { role, label: labels[0] },
            );
            await page.locator(".header-tab-options").waitFor({ state: "hidden" });
            assert.equal(await page.evaluate(() => window.headerNavigations.length), before + 1);
          }
          const navigation = page.getByRole("navigation", { name: "owner", exact: true });
          const trigger = navigation.getByRole("combobox");
          await trigger.focus();
          await page.keyboard.press("ArrowDown");
          await page.getByRole("option", { name: "Stats", exact: true }).click();
          await page.waitForFunction(
            () =>
              document.querySelector('[aria-label="owner"] .header-tab-current > span:first-child')
                ?.textContent === "Stats",
          );
          await trigger.focus();
          await page.keyboard.press("ArrowDown");
          await page.keyboard.press("Escape");
          assert.ok(await trigger.evaluate((node) => document.activeElement === node));
          await page.setViewportSize({ width: 1920, height: 956 });
          await navigation.getByRole("link", { name: "Stats", exact: true }).waitFor();
          await page.setViewportSize(viewport);
          await trigger.waitFor();
        }
        await page.screenshot({
          path: path.join(output, `${viewport.width}x${viewport.height}-${theme}.png`),
        });
        results.push({
          viewport,
          theme,
          iosPreview: Boolean(iosPreview),
          samples,
          triggerTapOwnership,
          outsideTriggerEdges,
          status: "passed",
        });
        console.log(`${viewport.width}x${viewport.height}-${theme}: passed`);
      } finally {
        await context.close();
      }
    }
} finally {
  await writeFile(path.join(output, "results.json"), JSON.stringify(results, null, 2) + "\n");
  await browser.close();
}
