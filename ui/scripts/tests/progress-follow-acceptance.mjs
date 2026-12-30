import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const output = process.env.UI_ACCEPTANCE_OUTPUT ?? "/tmp/opencode/progress-follow-browser";
assert.ok(process.env.PLAYWRIGHT_WS, "Use the designated Playwright server");
await mkdir(output, { recursive: true });
const bundle = await build({
  stdin: {
    contents: `
    import React, {useRef,useState} from 'react';
    import {createRoot} from 'react-dom/client';
    import {useOSMProgressFollow} from './src/admin/osm/osmProgressFollow';
    import {createUploadProgressFollow} from './src/user/data-sync/uploadProgressFollow';
    function Region(){const ref=useRef(null);const[current,setCurrent]=useState(25);
      window.advanceRegion=setCurrent;useOSMProgressFollow(ref,'fixture',current,58,'processing');
      return React.createElement('div',{id:'region',ref,tabIndex:0},React.createElement('table',{},
        React.createElement('thead',{},React.createElement('tr',{},React.createElement('th',{},'Region steps'))),
        React.createElement('tbody',{},Array.from({length:58},(_,i)=>React.createElement('tr',{'data-task-order':i+1,key:i},React.createElement('td',{},'Step '+(i+1)))))));}
    createRoot(document.getElementById('regions')).render(React.createElement(Region));
    const viewport=document.getElementById('upload');
    const upload=createUploadProgressFollow(viewport,58);upload.update(24,0.5);
    window.advanceUpload=index=>upload.update(index,0.5);
    window.ready=true;
  `,
    resolveDir: root,
    loader: "jsx",
  },
  bundle: true,
  write: false,
  format: "iife",
  define: { "process.env.NODE_ENV": '"production"' },
});
const browser = await chromium.connect(process.env.PLAYWRIGHT_WS);
const results = [];
try {
  for (const width of [834, 1440])
    for (const theme of ["light", "dark"]) {
      const context = await browser.newContext({
        viewport: { width, height: 1124 },
        colorScheme: theme,
        reducedMotion: "reduce",
        hasTouch: width === 834,
      });
      const page = await context.newPage();
      await page.clock.install();
      await page.route("**/*", (route) =>
        route.fulfill({
          contentType: "text/html",
          body: `<!doctype html><html style="color-scheme:${theme}"><head><style>
      body{margin:24px;background:${theme === "dark" ? "#18222a" : "#f2f0e8"};color:${theme === "dark" ? "#f2f0e8" : "#18222a"}}
      #upload,#region{height:640px;overflow:auto;border:1px solid;padding:0;box-sizing:content-box}
      .fixture{display:grid;grid-template-columns:1fr 1fr;gap:24px}.table-viewport{--table-viewport-fitted-rows:20;--table-viewport-row-height:30px}
      table{border-collapse:collapse;width:100%}th{position:sticky;top:0;height:40px;background:${theme === "dark" ? "#18222a" : "#f2f0e8"}}
      td{height:30px;padding:0 8px;box-sizing:border-box}h1{font-size:24px}
      </style></head><body><h1>Progress following</h1><div class="fixture"><div class="table-viewport"><div id="upload" tabindex="0"><table><thead><tr><th>Upload files</th></tr></thead><tbody>
      ${Array.from({ length: 58 }, (_, i) => `<tr><td>File ${i + 1}</td></tr>`).join("")}
      </tbody></table></div></div><div id="regions"></div></div></body></html>`,
        }),
      );
      await page.goto("https://progress-follow.example.test");
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
      await page.waitForFunction(() => window.ready && document.querySelector("#region"));
      await page.clock.runFor(100);
      const now = await page.evaluate(() => Date.now());
      await page.clock.pauseAt(now + 60_000);
      for (const [id, advance, target] of [
        ["upload", "advanceUpload", 44],
        ["region", "advanceRegion", 45],
      ]) {
        await page.locator("#" + id).evaluate((node) => {
          node.dispatchEvent(new WheelEvent("wheel", { deltaY: -100 }));
          node.scrollTop = 10;
          node.dispatchEvent(new Event("scroll"));
        });
        await page.evaluate(({ advance, target }) => window[advance](target), { advance, target });
        await page.clock.runFor(9000);
        assert.equal(await page.locator("#" + id).evaluate((node) => node.scrollTop), 10);
        await page.locator("#" + id).evaluate((node) => {
          node.dispatchEvent(new KeyboardEvent("keydown", { key: "PageUp" }));
          node.dispatchEvent(new Event("scroll"));
        });
        await page.clock.runFor(9999);
        assert.equal(await page.locator("#" + id).evaluate((node) => node.scrollTop), 10);
        await page.clock.runFor(101);
        assert.ok(
          (await page.locator("#" + id).evaluate((node) => node.scrollTop)) > 500,
          id + " must resume without another status update",
        );
      }
      await page.screenshot({ path: path.join(output, `${width}-${theme}.png`) });
      results.push({ width, theme, uploadResume: true, regionResume: true });
      await context.close();
    }
} finally {
  await browser.close();
}
await writeFile(path.join(output, "results.json"), JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));
