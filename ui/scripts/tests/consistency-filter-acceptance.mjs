import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "./browser-fixture.mjs";
import ts from "typescript";
import { chromium, expect } from "@playwright/test";
import { checkCheckboxPickerTouch } from "./checkbox-picker-touch.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const output =
  process.env.UI_ACCEPTANCE_OUTPUT ?? path.join(root, "test-results/consistency-filters");
await mkdir(output, { recursive: true });
const source = await readFile(path.join(root, "src/user/stats/ConsistencyReport.test.tsx"), "utf8");
const fixture = new Function(
  ts.transpileModule(
    source.slice(source.indexOf("const preferences:"), source.indexOf("function emptyBucket(")) +
      ";return {preferences,report};",
    { compilerOptions: { target: ts.ScriptTarget.ES2022 } },
  ).outputText,
)();
const assets = await readdir(path.join(root, "dist/assets"));
const styles = ["index", "UserApp"].map((prefix) =>
  assets.find((name) => new RegExp("^" + prefix + "-.*\\.css$").test(name)),
);
const bundle = await build({
  stdin: {
    resolveDir: root,
    loader: "tsx",
    contents: `
    import React,{useState} from 'react';import{createRoot}from'react-dom/client';import{QueryClient,QueryClientProvider}from'@tanstack/react-query';
    import{StatsPage}from'./src/user/stats/StatsPage';import{DEFAULT_STATS_STATE}from'./src/user/stats/statsState';
    import{CheckboxPickerHeading,CheckboxPickerHeadingAction,CheckboxPickerOptions,CheckboxPickerActions}from'./src/common/components/CheckboxPicker';
    const client=new QueryClient({defaultOptions:{queries:{retry:false,refetchOnWindowFocus:false}}});
    function BalancedFixture(){const[height,setHeight]=useState(600),[checked,setChecked]=useState([]);const options=Array.from({length:16},(_,i)=>({id:String(i+1),displayName:'Type '+String(i+1).padStart(2,'0')}));function rows(count){const body=document.querySelector('.checkbox-picker-columns'),menu=body.parentElement;const rowHeight=parseFloat(getComputedStyle(body.querySelector('label')).height);const chrome=[...menu.children].filter(n=>n!==body).reduce((v,n)=>v+n.getBoundingClientRect().height,2);setHeight(chrome+rowHeight*(count+.5));}return <><div style={{position:'fixed',bottom:0}}>{[4,6,8].map(n=><button key={n} onClick={()=>rows(n)}>{n} rows</button>)}</div><div data-radix-popper-content-wrapper style={{position:'fixed',top:16,left:16,'--radix-popover-content-available-height':height+'px','--radix-popover-content-available-width':'calc(100vw - 32px)'}}><div role="dialog" aria-label="Balanced types" className="menu-content checkbox-picker checkbox-picker--fit-content"><CheckboxPickerHeading action={<CheckboxPickerHeadingAction label="All" help="Select all" onClick={()=>setChecked(options.map(o=>o.id))}/>}>Workout types</CheckboxPickerHeading><CheckboxPickerOptions options={options} checked={checked} onChange={setChecked} adaptive/><CheckboxPickerActions><button>Cancel</button><button disabled={!checked.length}>Apply</button></CheckboxPickerActions></div></div></>}
    function Fixture(){const[state,setState]=useState(DEFAULT_STATS_STATE),[range,setRange]=useState('all-time');return <QueryClientProvider client={client}><div style={{height:'100dvh',display:'flex',flexDirection:'column'}}><button style={{flexShrink:0}} onClick={()=>setRange('last-7-days')}>Change range</button><main data-app-scroll className="tab-workspace" style={{minHeight:0,flex:'1 1 0'}}><StatsPage accountKey="fixture" preferences={${JSON.stringify(fixture.preferences)}} dateRange={range} csrfToken="fixture" onDateRangeSelected={()=>{}} onRecentDateRangesSaved={()=>{}} pollingIntervalSeconds={60} state={state} onStateChange={setState}/></main></div></QueryClientProvider>};createRoot(document.getElementById('root')).render(location.search.includes('balanced')?<BalancedFixture/>:<Fixture/>);`,
  },
  bundle: true,
  write: false,
  format: "iife",
  platform: "browser",
  jsx: "automatic",
  loader: { ".css": "empty" },
  define: { "process.env.NODE_ENV": '"production"' },
});
const browser = await chromium.launch(),
  results = [];
try {
  for (const theme of ["light", "dark"])
    for (const viewport of [
      { width: 834, height: 1124 },
      { width: 1210, height: 748 },
      { width: 1920, height: 1080 },
    ]) {
      const touch = viewport.width < 1440,
        context = await browser.newContext({
          viewport,
          hasTouch: touch,
          deviceScaleFactor: touch ? 2 : 1,
        }),
        page = await context.newPage(),
        requests = [],
        errors = [];
      page.on("pageerror", (error) => errors.push(String(error)));
      await context.route("**/*", async (route) => {
        const request = route.request(),
          url = new URL(request.url());
        assert.equal(url.origin, "https://consistency-filter.example.test");
        assert.equal(request.method(), "GET");
        if (url.pathname === "/api/stats/consistency") {
          requests.push(Object.fromEntries(url.searchParams));
          const data = fixture.report(url.searchParams.get("groupBy") ?? "week");
          data.filterOptions.types = [
            ...data.filterOptions.types,
            ...Array.from({ length: 16 }, (_, i) => ({
              id: String(i + 10).padStart(32, "0"),
              key: String(i),
              displayName: `Other activity ${i + 1}`,
            })),
          ];
          if (url.searchParams.has("typeIds"))
            data.buckets = data.buckets.map((bucket) => ({
              ...bucket,
              distance: { value: "2", unit: "km" },
            }));
          return route.fulfill({ json: data });
        }
        if (url.pathname === "/fixture.js")
          return route.fulfill({
            contentType: "application/javascript",
            body: Buffer.from(bundle.outputFiles[0].contents),
          });
        if (url.pathname.startsWith("/assets/"))
          return route.fulfill({
            contentType: url.pathname.endsWith(".css") ? "text/css" : "font/woff2",
            body: await readFile(path.join(root, "dist", url.pathname)),
          });
        assert.equal(url.pathname, "/");
        return route.fulfill({
          contentType: "text/html",
          body: `<!doctype html><html data-theme="${theme}"><head><meta name="viewport" content="width=device-width,initial-scale=1">${styles.map((name) => `<link rel="stylesheet" href="/assets/${name}">`).join("")}</head><body><div id="root"></div><script src="/fixture.js"></script></body></html>`,
        });
      });
      await page.goto("https://consistency-filter.example.test/");
      const header = page.getByRole("button", { name: /^Distance covered per week/ });
      await expect(
        page.getByRole("group", { name: "Distance covered per week", exact: true }),
      ).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      if (touch) {
        const bar = page
          .getByRole("group", { name: "Distance covered per week", exact: true })
          .locator(".consistency-bar-key")
          .last();
        await bar.scrollIntoViewIfNeeded();
        const box = await bar.boundingBox();
        await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
        await expect(page.locator(".tooltip-content.is-pinned.is-open")).toBeVisible();
        assert.equal(
          await page.evaluate(() => document.documentElement.dataset.hoverInput),
          "none",
        );
        await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
        await expect(page.locator(".tooltip-content.is-pinned.is-open")).toHaveCount(0);
      }
      // Allow every title to be positioned at either viewport edge without changing chart geometry.
      await page.locator(".consistency-sections").evaluate((node) => {
        node.style.paddingBlock = "100vh";
      });
      const placements = [];
      for (const chart of await page.locator(".consistency-disclosure").all()) {
        for (const side of ["bottom", "top"]) {
          await chart.evaluate(
            (node, side) => node.scrollIntoView({ block: side === "bottom" ? "start" : "end" }),
            side,
          );
          await chart.focus();
          const expected = await chart.evaluate((node) => {
            const title = node.querySelector(".consistency-filter-title").getBoundingClientRect();
            const line = Math.min(
              ...[...node.closest("section").querySelectorAll(".consistency-axis-plot > span")].map(
                (label) => {
                  const box = label.getBoundingClientRect();
                  return box.top + box.height / 2;
                },
              ),
            );
            return {
              title: node.textContent,
              left: title.left,
              top: title.top,
              bottom: title.bottom,
              above: Math.max(0, line - title.bottom) / 2 + 6,
            };
          });
          await chart.press("ArrowDown");
          const popup = page.getByRole("dialog", { name: "Aggregate by workout types" });
          await expect(popup).toBeVisible();
          await popup.evaluate((node) =>
            Promise.all(
              node.getAnimations().map((animation) => animation.finished.catch(() => {})),
            ),
          );
          assert.equal(await popup.getAttribute("data-side"), side);
          const box = await popup.boundingBox();
          const offset =
            side === "bottom" ? box.y - expected.bottom : expected.top - box.y - box.height;
          assert.ok(
            Math.abs(offset - (side === "bottom" ? 18 : expected.above)) < 1,
            JSON.stringify({ side, expected, box, offset }),
          );
          assert.ok(Math.abs(box.x - expected.left) < 1);
          placements.push({
            chart: expected.title,
            side,
            offset,
            expectedOffset: side === "bottom" ? 18 : expected.above,
          });
          await popup.getByRole("button", { name: "Cancel", exact: true }).click();
          await expect(popup).toHaveCount(0);
        }
      }
      const section = header.locator("xpath=ancestor::section[1]"),
        title = header.locator(".consistency-filter-title");
      await title.evaluate((node) => node.scrollIntoView({ block: "start" }));
      const titleBox = await title.boundingBox(),
        headerBox = await header.boundingBox();
      await page.mouse.move(headerBox.x + headerBox.width - 10, headerBox.y + headerBox.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(550);
      await expect(page.getByRole("dialog", { name: "Aggregate by workout types" })).toHaveCount(0);
      await page.mouse.up();
      await expect(header).toHaveAttribute("aria-expanded", "false");
      assert.equal(
        await header.evaluate((node) =>
          [node, ...node.querySelectorAll("*")].every(
            (child) => getComputedStyle(child).cursor === "pointer",
          ),
        ),
        true,
      );
      await title.hover();
      await page.waitForTimeout(800);
      await expect(
        page
          .locator(".tooltip-content.is-open")
          .filter({ hasText: "Click and hold to select workout types" }),
      ).toHaveCount(0);
      await header.click();
      await expect(header).toHaveAttribute("aria-expanded", "true");
      await title.evaluate((node) => node.scrollIntoView({ block: "start" }));
      const before = await section.evaluate((node) => {
        const t = node.querySelector(".consistency-filter-title").getBoundingClientRect();
        const line = Math.min(
          ...[...node.querySelectorAll(".consistency-axis-plot > span")].map((span) => {
            const r = span.getBoundingClientRect();
            return r.top + r.height / 2;
          }),
        );
        return { left: t.left, bottom: t.bottom, gap: (line - t.bottom) / 2 };
      });
      let input;
      if (touch) {
        input = await context.newCDPSession(page);
        const box = await title.boundingBox();
        await input.send("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: [{ x: box.x + 100, y: box.y + box.height + 88 }],
        });
        await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await page.waitForTimeout(400);
        await input.send("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
        });
      } else {
        await title.hover();
        await page.mouse.down();
      }
      await page.waitForTimeout(550);
      const picker = page.getByRole("dialog", { name: "Aggregate by workout types" });
      await expect(picker).toBeVisible();
      await picker.evaluate((node) =>
        Promise.all(node.getAnimations().map((animation) => animation.finished.catch(() => {}))),
      );
      const hoverInput = await context.newCDPSession(page);
      const hoverOption = picker.locator(".checkbox-picker-option").first();
      let hoverFeedback;
      try {
        await hoverInput.send("DOM.enable");
        await hoverInput.send("CSS.enable");
        const { root } = await hoverInput.send("DOM.getDocument", { depth: 0 });
        const { nodeId } = await hoverInput.send("DOM.querySelector", {
          nodeId: root.nodeId,
          selector: '.consistency-type-menu[data-state="open"] .checkbox-picker-option',
        });
        const beforeChecked = await hoverOption.locator("input").isChecked();
        await hoverInput.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: ["hover"] });
        const hovered = await hoverOption.evaluate((node) => ({
          background: getComputedStyle(node).backgroundColor,
          active: node.matches(":active"),
        }));
        const hoverCapable = await page.evaluate(
          () => matchMedia("(hover: hover) and (pointer: fine)").matches,
        );
        assert.equal(hoverCapable, !touch);
        if (touch) {
          assert.equal(hovered.background, "rgba(0, 0, 0, 0)");
          assert.equal(hovered.active, false);
        } else assert.notEqual(hovered.background, "rgba(0, 0, 0, 0)");
        await hoverInput.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: ["active"] });
        const pressed = await hoverOption.evaluate(
          (node) => getComputedStyle(node).backgroundColor,
        );
        assert.notEqual(pressed, "rgba(0, 0, 0, 0)");
        assert.equal(await hoverOption.locator("input").isChecked(), beforeChecked);
        await hoverInput.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: [] });
        hoverFeedback = { hoverCapable, hovered, pressed, checkedUnchanged: true };
      } finally {
        await hoverInput.detach();
      }
      if (input) {
        await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await input.detach();
      } else await page.mouse.up();
      await expect(header).toHaveAttribute("aria-expanded", "true");
      const bounds = await picker.boundingBox();
      assert.equal(await picker.getAttribute("data-side"), "bottom");
      assert.ok(Math.abs(bounds.x - before.left) < 1, JSON.stringify({ before, bounds }));
      assert.ok(Math.abs(bounds.y - before.bottom - 18) < 1, JSON.stringify({ before, bounds }));
      await expect(picker.getByRole("checkbox")).toHaveCount(2);
      await expect(picker.getByRole("checkbox", { name: "Cardio dance" })).toHaveCount(0);
      await expect(picker.getByRole("button", { name: "Apply", exact: true })).toBeEnabled();
      await picker.getByRole("button", { name: "None", exact: true }).click();
      await expect(picker.getByRole("button", { name: "Apply", exact: true })).toBeDisabled();
      await picker.getByRole("button", { name: "All", exact: true }).click();
      await expect(picker.getByRole("button", { name: "Apply", exact: true })).toBeEnabled();
      assert.equal(
        await header.evaluate((node) =>
          [node, ...node.querySelectorAll("*")].every(
            (n) => getComputedStyle(n).userSelect === "none",
          ),
        ),
        true,
      );
      await picker.getByRole("checkbox", { name: "Cycling", exact: true }).click();
      if (touch) await title.tap();
      else await title.click();
      await expect(picker).toHaveCount(0);
      await expect(header).toHaveAttribute("aria-expanded", "true");
      assert.equal(
        requests.some((request) => request.typeIds),
        false,
      );
      await header.focus();
      await header.press("ArrowDown");
      await expect(picker.getByRole("checkbox", { name: "Cycling", exact: true })).toBeChecked();
      await picker.evaluate((node) =>
        Promise.all(node.getAnimations().map((animation) => animation.finished.catch(() => {}))),
      );
      await picker.getByRole("checkbox", { name: "Cycling", exact: true }).click();
      await picker.getByRole("button", { name: "Apply", exact: true }).click();
      await expect
        .poll(() =>
          requests.some((request) => request.typeIds === JSON.stringify(["A".repeat(32)])),
        )
        .toBe(true);
      const icon = header.locator(".consistency-filter-indicator");
      await expect(icon).toBeVisible();
      const indicator = await icon.evaluate((node) => ({
        width: node.getBoundingClientRect().width,
        size: parseFloat(getComputedStyle(node).fontSize),
        color: getComputedStyle(node).color,
        cursor: getComputedStyle(node).cursor,
        centerOffset: (() => {
          const icon = node.getBoundingClientRect(),
            title = node.previousElementSibling.getBoundingClientRect();
          return icon.top + icon.height / 2 - title.top - title.height / 2;
        })(),
        expected: getComputedStyle(document.documentElement)
          .getPropertyValue("--filter-active")
          .trim(),
      }));
      assert.ok(Math.abs(indicator.width - indicator.size) < 0.1);
      assert.equal(indicator.cursor, "pointer");
      assert.ok(Math.abs(indicator.centerOffset + 1) < 0.1, JSON.stringify(indicator));
      assert.equal(indicator.color, theme === "dark" ? "rgb(104, 169, 232)" : "rgb(37, 111, 181)");
      await page.getByRole("button", { name: "Month", exact: true }).click();
      await expect
        .poll(() =>
          requests.some(
            (request) =>
              request.groupBy === "month" && request.typeIds === JSON.stringify(["A".repeat(32)]),
          ),
        )
        .toBe(true);
      const monthly = page.getByRole("button", { name: /Distance covered per month/ });
      await monthly.focus();
      await monthly.press("ArrowDown");
      await expect(
        picker.getByRole("checkbox", { name: "Cycling", exact: true }),
      ).not.toBeChecked();
      await picker.getByRole("button", { name: "Cancel", exact: true }).click();
      const longest = page.getByRole("button", {
        name: "Longest distance per workout per month",
        exact: true,
      });
      await longest.evaluate((node) => node.scrollIntoView({ block: "end" }));
      await longest.focus();
      await longest.press("ArrowDown");
      await expect(picker).toBeVisible();
      await picker.evaluate((node) =>
        Promise.all(node.getAnimations().map((animation) => animation.finished.catch(() => {}))),
      );
      assert.equal(await picker.getAttribute("data-side"), "top");
      const above = await picker.boundingBox(),
        anchor = await longest.locator(".consistency-filter-title").boundingBox();
      const expectedGap = await longest.evaluate((node) => {
        const r = node.querySelector(".consistency-filter-title").getBoundingClientRect();
        const line = Math.min(
          ...[...node.closest("section").querySelectorAll(".consistency-axis-plot > span")].map(
            (s) => {
              const b = s.getBoundingClientRect();
              return b.top + b.height / 2;
            },
          ),
        );
        return (line - r.bottom) / 2;
      });
      assert.ok(
        Math.abs(above.x - anchor.x) < 1,
        JSON.stringify({ viewport, above, anchor, expectedGap }),
      );
      assert.ok(
        Math.abs(anchor.y - above.y - above.height - expectedGap - 6) < 1,
        JSON.stringify({ above, anchor, expectedGap }),
      );
      await picker.getByRole("button", { name: "Cancel", exact: true }).click();
      const calories = page.getByRole("button", { name: "Calories burned per month", exact: true });
      await calories.focus();
      await calories.press("ArrowDown");
      await expect(picker.getByRole("checkbox")).toHaveCount(19);
      await checkCheckboxPickerTouch(page, picker, touch);
      await expect
        .poll(() =>
          picker
            .locator(".checkbox-picker-columns")
            .evaluate((node) => node.scrollHeight - node.clientHeight),
        )
        .toBeLessThanOrEqual(1);
      const typeColumns = await picker
        .locator(".checkbox-picker-column")
        .evaluateAll((nodes) => nodes.map((node) => node.querySelectorAll("input").length));
      assert.ok(typeColumns.length >= 3);
      assert.equal(
        typeColumns.reduce((a, b) => a + b, 0),
        19,
      );
      assert.ok(
        Math.max(...typeColumns) - Math.min(...typeColumns) <= 1,
        JSON.stringify(typeColumns),
      );
      assert.match(
        await picker
          .locator(".checkbox-picker-columns")
          .evaluate((node) => getComputedStyle(node).maxHeight),
        /384px/,
      );
      await page.screenshot({ path: path.join(output, `${viewport.width}-${theme}-columns.png`) });
      await picker.getByRole("button", { name: "Cancel", exact: true }).click();
      await page.getByRole("button", { name: "Change range", exact: true }).click();
      await expect(page.locator(".consistency-filter-indicator")).toHaveCount(0);
      assert.ok(
        requests
          .filter((request) => request.dateRangeEnum === "last-7-days")
          .every((request) => !request.typeIds),
      );
      await page.goto("https://consistency-filter.example.test/?balanced");
      await page.evaluate(() => document.fonts.ready);
      const balanced = page.getByRole("dialog", { name: "Balanced types" });
      const columnSizes = () =>
        balanced
          .locator(".checkbox-picker-column")
          .evaluateAll((nodes) => nodes.map((node) => node.querySelectorAll("input").length));
      await expect.poll(columnSizes).toEqual([8, 8]);
      const focusedType = balanced.getByRole("checkbox", { name: "Type 12" });
      await focusedType.check();
      await focusedType.focus();
      const reflows = [];
      for (const [rows, sizes] of [
        [6, [6, 5, 5]],
        [4, [4, 4, 4, 4]],
        [8, [8, 8]],
      ]) {
        await page
          .getByRole("button", { name: rows + " rows", exact: true })
          .evaluate((node) => node.click());
        await expect.poll(columnSizes).toEqual(sizes);
        await expect(focusedType).toBeFocused();
        await expect(focusedType).toBeChecked();
        const geometry = await balanced
          .locator(".checkbox-picker-columns")
          .evaluate((node) => ({ client: node.clientHeight, scroll: node.scrollHeight }));
        assert.ok(
          geometry.scroll <= geometry.client + 1,
          JSON.stringify({ rows, sizes, geometry }),
        );
        reflows.push({ rows, sizes, geometry });
      }
      await page.screenshot({ path: path.join(output, `${viewport.width}-${theme}-balanced.png`) });
      assert.deepEqual(errors, []);
      results.push({
        theme,
        viewport,
        before,
        bounds,
        above,
        expectedGap,
        placements,
        typeColumns,
        reflows,
        hoverFeedback,
        indicator,
        requests,
        passed: true,
      });
      await context.close();
      console.log(`${viewport.width}x${viewport.height}-${theme}: Consistency filters passed`);
    }
} finally {
  await writeFile(path.join(output, "results.json"), JSON.stringify(results, null, 2) + "\n");
  await browser.close();
}
