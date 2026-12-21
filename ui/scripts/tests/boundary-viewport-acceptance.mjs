import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "./browser-fixture.mjs";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const output =
  process.env.UI_ACCEPTANCE_OUTPUT ?? path.join(root, "test-results/boundary-viewport");
await mkdir(output, { recursive: true });
const assets = await readdir(path.join(root, "dist/assets"));
const styles = [
  assets.find((name) => /^index-.*\.css$/.test(name)),
  assets.find((name) => /^AdminApp-.*\.css$/.test(name)),
];
assert.ok(styles.every(Boolean), "Build the UI before running boundary viewport acceptance.");
const bundle = await build({
  stdin: {
    resolveDir: root,
    loader: "tsx",
    contents: `import React,{useState}from'react';import{createRoot}from'react-dom/client';
      import{QueryClient,QueryClientProvider}from'@tanstack/react-query';
      import library from'maplibre-gl';import{OSMRegionBoundaryDialog}from'./src/admin/osm/OSMRegionBoundaryDialog';
      const OriginalMap=library.Map;library.Map=class extends OriginalMap{constructor(options){super(options);window.boundaryMap=this;}};
      const noop=()=>{},region={id:'fixture:oregon',name:'Oregon'},baseMaps={families:[{id:'streets',label:'Streets',styles:{light:'/style-light.json',dark:'/style-dark.json'},attribution:{text:'Synthetic map',links:[]}}]};
      function Fixture(){const[open,setOpen]=useState(false);return <><button ref={node=>window.boundaryOpener=node} onClick={()=>setOpen(true)}>View boundaries</button><OSMRegionBoundaryDialog region={open?region:undefined} baseMaps={baseMaps as any} onClose={()=>setOpen(false)} onReturnFocus={()=>window.boundaryOpener.focus()} onModuleFailure={async()=>false} onReload={noop}/></>}
      createRoot(document.getElementById('root')!).render(<QueryClientProvider client={new QueryClient()}><Fixture/></QueryClientProvider>);`,
  },
  bundle: true,
  write: false,
  format: "iife",
  platform: "browser",
  jsx: "automatic",
  loader: { ".css": "empty" },
  define: { "process.env.NODE_ENV": '"production"' },
});
// Public, simplified Oregon outline: no workout/GPS data or live API calls.
const geometry = {
  type: "Polygon",
  coordinates: [
    [
      [-124.566, 42],
      [-117.026, 42],
      [-116.463, 45.6],
      [-117.1, 46.001],
      [-123.5, 46.292],
      [-124.1, 46.0],
      [-124.566, 42],
    ],
  ],
};
const profiles = [
  [744, 1133],
  [768, 1024],
  [820, 1180],
  [834, 1194],
  [834, 1210],
  [1024, 1366],
  [1032, 1376],
].flatMap(([width, height]) => [
  { width, height },
  { width: height, height: width },
]);
profiles.push(
  { width: 1376, height: 946 },
  { width: 1440, height: 1000 },
  { width: 1920, height: 1440 },
  { width: 1280, height: 720 },
);
const browser = await chromium.launch();
const results = [];
async function measure(page) {
  return page.evaluate((coordinates) => {
    const map = window.boundaryMap,
      dialog = document.querySelector(".osm-regions-boundary-dialog"),
      heading = dialog.querySelector(".dialog-heading"),
      host = dialog.querySelector(".osm-regions-boundary-host"),
      rect = (node) => {
        const { x, y, width, height, bottom, right } = node.getBoundingClientRect();
        return { x, y, width, height, bottom, right };
      };
    return {
      viewport: { width: innerWidth, height: innerHeight },
      dialog: rect(dialog),
      heading: rect(heading),
      host: rect(host),
      canvas: rect(map.getCanvas()),
      scrollHeight: dialog.scrollHeight,
      clientHeight: dialog.clientHeight,
      points: coordinates.map((coordinate) => {
        const { x, y } = map.project(coordinate);
        return { x, y };
      }),
    };
  }, geometry.coordinates[0]);
}
function fitted(value) {
  const { dialog, heading, host, canvas, viewport } = value;
  assert.ok(dialog.y >= 15 && dialog.bottom <= viewport.height - 15, JSON.stringify(value));
  assert.ok(host.y >= heading.bottom - 1 && host.bottom <= dialog.bottom, JSON.stringify(value));
  assert.ok(value.scrollHeight <= value.clientHeight + 1, JSON.stringify(value));
  assert.ok(Math.abs(canvas.width - host.width) < 1, JSON.stringify(value));
  assert.ok(Math.abs(canvas.height - host.height) < 1, JSON.stringify(value));
  for (const point of value.points) {
    assert.ok(point.x >= 39 && point.x <= host.width - 39, JSON.stringify(value));
    assert.ok(point.y >= 39 && point.y <= host.height - 39, JSON.stringify(value));
  }
}
try {
  for (const theme of ["light", "dark"]) {
    for (const viewport of profiles) {
      if (
        process.env.UI_BOUNDARY_VIEWPORT &&
        process.env.UI_BOUNDARY_VIEWPORT !== `${viewport.width}x${viewport.height}`
      )
        continue;
      console.log(`${viewport.width}x${viewport.height}-${theme}: starting`);
      const context = await browser.newContext({
        viewport,
        deviceScaleFactor: viewport.width >= 1440 ? 1 : 2,
        reducedMotion: "reduce",
        hasTouch: true,
      });
      const page = await context.newPage(),
        errors = [];
      page.setDefaultTimeout(15000);
      page.on("pageerror", (error) => errors.push(String(error)));
      await context.route("**/*", async (route) => {
        const request = route.request(),
          url = new URL(request.url());
        assert.equal(url.origin, "https://boundary-fixture.example.test");
        assert.equal(request.method(), "GET");
        if (url.pathname === "/api/admin/osm/region-boundary")
          return route.fulfill({ json: { id: "fixture:oregon", geometry } });
        if (url.pathname.startsWith("/style-"))
          return route.fulfill({
            json: {
              version: 8,
              sources: {},
              layers: [
                {
                  id: "background",
                  type: "background",
                  paint: {
                    "background-color": url.pathname.includes("dark") ? "#19252b" : "#e8eee8",
                  },
                },
              ],
            },
          });
        if (url.pathname === "/fixture.js")
          return route.fulfill({
            contentType: "application/javascript",
            body: Buffer.from(bundle.outputFiles[0].contents),
          });
        if (url.pathname === "/maplibre.css")
          return route.fulfill({
            contentType: "text/css",
            body: await readFile(path.join(root, "node_modules/maplibre-gl/dist/maplibre-gl.css")),
          });
        if (url.pathname.startsWith("/assets/"))
          return route.fulfill({
            body: await readFile(path.join(root, "dist", url.pathname.slice(1))),
            contentType: url.pathname.endsWith(".css") ? "text/css" : "font/woff2",
          });
        assert.equal(url.pathname, "/");
        return route.fulfill({
          contentType: "text/html",
          body: `<!doctype html><html data-theme="${theme}"><head><meta name="viewport" content="width=device-width,initial-scale=1">${styles.map((name) => `<link rel="stylesheet" href="/assets/${name}">`).join("")}<link rel="stylesheet" href="/maplibre.css"></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>`,
        });
      });
      try {
        await page.goto("https://boundary-fixture.example.test/");
        const opener = page.getByRole("button", { name: "View boundaries", exact: true });
        await opener.tap();
        await expect(page.getByRole("region", { name: "Oregon boundary map" })).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        await expect(async () => fitted(await measure(page))).toPass({ timeout: 5000 });
        const initial = await measure(page);
        await page.evaluate(() => {
          window.retainedBoundaryCanvas = window.boundaryMap.getCanvas();
          window.boundaryMap.jumpTo({ center: [-120, 44], zoom: 8 });
          document.documentElement.dataset.theme =
            document.documentElement.dataset.theme === "light" ? "dark" : "light";
        });
        await page.waitForFunction(
          (color) =>
            window.boundaryMap.isStyleLoaded() &&
            window.boundaryMap.getStyle().layers[0].paint["background-color"] === color,
          theme === "light" ? "#19252b" : "#e8eee8",
        );
        await expect(page.getByRole("region", { name: "Oregon boundary map" })).toBeVisible();
        assert.equal(await page.evaluate(() => window.boundaryMap.getZoom()), 8);
        await page.setViewportSize(
          viewport.width >= 1440
            ? { width: 1280, height: 720 }
            : { width: viewport.height, height: viewport.width },
        );
        await expect(async () => fitted(await measure(page))).toPass({ timeout: 5000 });
        const rotated = await measure(page);
        await page.setViewportSize(viewport);
        await expect(async () => fitted(await measure(page))).toPass({ timeout: 5000 });
        await page.evaluate(() => window.boundaryMap.jumpTo({ center: [-120, 44], zoom: 8 }));
        await page.getByRole("button", { name: "Close region boundaries" }).tap();
        await expect(opener).toBeFocused();
        await opener.tap();
        await expect(page.getByRole("region", { name: "Oregon boundary map" })).toBeVisible();
        await expect(async () => fitted(await measure(page))).toPass({ timeout: 5000 });
        assert.equal(
          await page.evaluate(
            () => window.retainedBoundaryCanvas === window.boundaryMap.getCanvas(),
          ),
          true,
        );
        assert.deepEqual(errors, []);
        await page.screenshot({
          path: path.join(output, `${viewport.width}x${viewport.height}-${theme}.png`),
          timeout: 15000,
        });
        results.push({
          viewport,
          theme,
          initial,
          rotated,
          retainedCanvas: true,
          errors,
          status: "passed",
        });
        console.log(`${viewport.width}x${viewport.height}-${theme}: passed`);
      } finally {
        await context.close();
      }
    }
  }
} finally {
  await writeFile(path.join(output, "results.json"), JSON.stringify(results, null, 2) + "\n");
  await browser.close();
}
