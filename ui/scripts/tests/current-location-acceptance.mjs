import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { chromium, expect } from "@playwright/test";
import { build } from "./browser-fixture.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const runStarted = Date.now();
const suite = process.env.UI_CURRENT_LOCATION_SUITE ?? "matrix";
assert.ok(
  ["matrix", "recovery", "feather", "visual"].includes(suite),
  "Unknown current-location acceptance suite",
);
const output =
  process.env.UI_ACCEPTANCE_OUTPUT ??
  (suite === "matrix"
    ? "/tmp/opencode/current-location-acceptance"
    : `/tmp/opencode/current-location-${suite}-acceptance`);
const results = {
  fixture: "Actual MapPage + MapLibre WebGL; bundled source and current production CSS",
  suite,
  completeMatrix: false,
  ...(suite === "visual" ? { expectedScenes: 2, watchdogMs: 60_000 } : {}),
  scenes: [],
};
let browser;
const ownedContexts = new Set();
let visualAborted = false;
let visualWrite = Promise.resolve();
function saveReport() {
  if (suite !== "visual")
    return writeFile(path.join(output, "results.json"), JSON.stringify(results, null, 2) + "\n");
  visualWrite = visualWrite
    .catch(() => {})
    .then(() =>
      writeFile(path.join(output, "results.json"), JSON.stringify(results, null, 2) + "\n"),
    );
  return visualWrite;
}
async function abortVisual(error, timedOut = false) {
  if (visualAborted) return;
  visualAborted = true;
  const failure = {
    name: timedOut ? "visual 60s watchdog" : "visual startup failure",
    passed: false,
    error: String(error?.message ?? error),
  };
  const active = results.scenes.findLast((scene) => scene.passed === undefined);
  if (active) {
    active.checks.push(failure);
    active.passed = false;
  }
  Object.assign(results, {
    passed: false,
    timedOut,
    elapsedMs: Date.now() - runStarted,
    namedCheckCount: results.scenes.reduce((sum, scene) => sum + scene.checks.length, 0),
    failures: [
      ...results.scenes.flatMap((scene) =>
        scene.checks
          .filter((check) => !check.passed)
          .map((check) => ({ scene: scene.id, ...check })),
      ),
      ...(!active ? [failure] : []),
    ],
  });
  const hardStop = setTimeout(() => process.exit(1), 1500);
  try {
    await mkdir(output, { recursive: true });
    await saveReport();
    await Promise.allSettled([...ownedContexts].map((context) => context.close()));
    await browser?.close();
  } finally {
    console.error(`Visual smoke failed; see ${path.join(output, "results.json")}`);
    clearTimeout(hardStop);
    process.exit(1);
  }
}
const visualWatchdog =
  suite === "visual"
    ? setTimeout(() => {
        void abortVisual(new Error("Visual smoke exceeded its 60-second total budget"), true);
      }, 60_000)
    : undefined;
if (suite === "visual") {
  process.once("uncaughtException", (error) => {
    void abortVisual(error);
  });
  process.once("unhandledRejection", (error) => {
    void abortVisual(error);
  });
}
const origin = "https://current-location.example.test";
// Approved live-location recipes, kept independent of renderer source/image internals.
const design = {
  baseBlue: [38, 132, 255],
  center: [60, 144, 255],
  dark: { edge: [27, 92, 179], border: [255, 255, 255] },
  light: { edge: [114, 175, 255], border: [83, 83, 83] },
  fillDiameter: 18,
  coreDiameter: 4,
  diameter: 24,
  alphaFeather: 1,
  footprintDiameter: 26,
  border: 3,
  gradientStart: 2,
  gradientEnd: 8.5,
  nominalFillRadius: 9,
  featherWidth: 1,
  dotSprite: { width: 112, height: 112, pixelRatio: 4 },
  headingAlpha: 165,
  headingLength: 40,
  headingNeck: 18,
  headingSprite: { width: 112, height: 84, pixelRatio: 2 },
  accuracyThreshold: 12,
};
const locationLayers = [
  "current-location-accuracy",
  "current-location-heading",
  "current-location-dot",
];
const endpointDesign = {
  borderWidth: 3,
  pixelRatio: 4,
  fadeMs: 400,
  finishBitmapSha256: "3ced14e697d076343034118d14bc62cfd49db94a745546d4177df13ec065c71d",
  outline: { dark: [51, 65, 85], light: [51, 65, 85] },
  markers: [
    {
      kind: "start",
      layer: "private-workout-route-start",
      shape: "circle",
      base: [32, 164, 100],
      diameter: 24,
      alphaFeather: 1,
      footprintDiameter: 26,
      fillRadius: 9,
      gradientEnd: 8.5,
      featherWidth: 1,
      coreRadius: 3,
      lighten: 0.15,
      darken: 0.15,
      innerBorderWidth: 0,
      logicalSize: 28,
      spriteSize: 112,
      padding: 4,
    },
    {
      kind: "finish",
      layer: "private-workout-route-finish",
      shape: "square",
      cornerRadius: 3,
      base: [211, 66, 63],
      diameter: 22,
      alphaFeather: 1,
      footprintDiameter: 24,
      fillRadius: 8,
      coreRadius: 2,
      lighten: 0.25,
      darken: 0.1,
      innerBorderWidth: 1,
      logicalSize: 26,
      spriteSize: 104,
      padding: 4,
    },
  ],
};
// All coordinates are synthetic. Only the in-browser mock receives live fixes.
const fix = { longitude: -105.267891, latitude: 39.957321, accuracy: 250, heading: null };
const nextFix = { ...fix, longitude: -105.267091, latitude: 39.957921 };
const clipboardFix = { ...fix, longitude: -105.26709149, latitude: 39.95792051, accuracy: 0 };
const paddedClipboardFix = { ...fix, longitude: -105.26709, latitude: 39.95732, accuracy: 0 };
const coordinateLiterals = [fix, nextFix, clipboardFix, paddedClipboardFix].flatMap((value) => [
  String(value.longitude),
  String(value.latitude),
  value.longitude.toFixed(6),
  value.latitude.toFixed(6),
]);
await mkdir(output, { recursive: true });

const source = await readFile(path.join(root, "src/user/map/MapPage.test.tsx"), "utf8");
const fixture = new Function(
  ts.transpileModule(
    source.slice(source.indexOf("const baseMaps"), source.indexOf("beforeEach(")) +
      ";return {config,preferences,selection,rawRoutePoints};",
    { compilerOptions: { target: ts.ScriptTarget.ES2022 } },
  ).outputText,
)();
fixture.config.baseMaps.fallbackFamilyId = "outdoor";
fixture.preferences.coverageDiagnosticsEnabled = false;
for (const family of fixture.config.baseMaps.families) {
  family.styles = {
    light: `${origin}/provider/${family.id}-light.json`,
    dark: `${origin}/provider/${family.id}-dark.json`,
  };
  family.resourceOrigins = [origin];
  family.attribution = { text: "Synthetic acceptance map", links: [] };
}
const assets = await readdir(path.join(root, "dist/assets"));
const styles = ["index", "UserApp"].map((prefix) => {
  const name = assets.find((asset) => new RegExp(`^${prefix}-.*\\.css$`).test(asset));
  assert.ok(name, `Build production dist first: missing ${prefix} CSS`);
  return name;
});
const css = await Promise.all(styles.map((name) => readFile(path.join(root, "dist/assets", name))));
assert.ok(
  css.some((body) => body.includes(".map-current-location-button")),
  "Production CSS predates current-location controls; wait for the parent production build",
);
const bundle = await build({
  stdin: {
    resolveDir: root,
    loader: "tsx",
    contents: `
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import library from 'maplibre-gl';
import MapPage from './src/user/map/MapPage';
import {CurrentLocationOverlay} from './src/user/map/currentLocationOverlay';
import {RetainedTab} from './src/common/components/RetainedTab';
const fixture=${JSON.stringify(fixture)};
const observations=window.locationFixture;
observations.renderClock={now:library.now,setNow:library.setNow,restoreNow:library.restoreNow};
const overlays=new WeakSet();
const originalUpdate=CurrentLocationOverlay.prototype.update;
CurrentLocationOverlay.prototype.update=function(location,...args){
  if(!overlays.has(this)){overlays.add(this);observations.overlayCount++}
  observations.overlayIdentity=this;
  observations.publications.push({time:performance.now(),location:location&&{...location}});
  return originalUpdate.call(this,location,...args);
};
const Original=library.Map;
library.Map=class extends Original {
  constructor(options){
    super({...options,fadeDuration:0,canvasContextAttributes:{...options.canvasContextAttributes,preserveDrawingBuffer:true}});
    window.locationMap=this;
    observations.mapCount++;
    this.on('error',event=>observations.mapErrors.push(String(event.error?.message||event.error)));
    this.on('style.load',()=>observations.styleLoads.push({time:performance.now(),images:this.listImages().filter(id=>id.startsWith('current-location-'))}));
  }
  addSource(id,options){
    const result=super.addSource(id,options);
    if(id==='current-location-source'){
      const source=this.getSource(id),original=source.setData;
      const record=data=>{
        const feature=data.features?.[0];
        observations.frames.push({time:performance.now(),coordinates:feature?.geometry.coordinates,heading:feature?.properties.heading});
      };
      record(options.data);
      source.setData=function(data,...args){record(data);return original.call(this,data,...args)};
    }
    return result;
  }
  easeTo(options,...args){
    observations.cameraCalls.push({time:performance.now(),hasZoom:Object.prototype.hasOwnProperty.call(options,'zoom'),options:JSON.parse(JSON.stringify(options))});
    return super.easeTo(options,...args);
  }
};
function App(){
  const [theme,setTheme]=useState(new URL(location.href).searchParams.get('theme'));
  const [active,setActive]=useState(true);
  const recovery=new URL(location.href).searchParams.has('recovery');
  observations.theme=theme;
  observations.setTheme=next=>{document.documentElement.dataset.theme=next;setTheme(next)};
  observations.setActive=setActive;
  const content=<MapPage config={fixture.config} preferences={{...fixture.preferences,theme}} csrfToken="fixture" dateRange="last-30-days" onDateRangeSelected={()=>{}}/>;
  return <div style={{height:'100dvh',display:recovery?'flex':undefined,flexDirection:recovery?'column':undefined}}>{recovery?<RetainedTab id="/map" active={active}>{content}</RetainedTab>:content}</div>;
}
createRoot(document.getElementById('root')).render(<App/>);
`,
  },
  bundle: true,
  write: false,
  format: "iife",
  platform: "browser",
  jsx: "automatic",
  loader: { ".css": "empty" },
  define: { "process.env.NODE_ENV": '"production"' },
});

function initGeolocation({ mode, observeCompass, recovery }) {
  const watches = new Map();
  const retiredWatches = new Map();
  const probes = new Map();
  const retiredProbes = new Map();
  const permission = Object.assign(new EventTarget(), {
    state: mode === "denied" ? "denied" : "granted",
  });
  let authorize;
  const permissionResult = recovery
    ? new Promise((resolve) => {
        authorize = resolve;
      })
    : Promise.resolve(permission);
  const makePosition = (value, timestamp = Date.now()) => ({
    coords: {
      altitude: null,
      altitudeAccuracy: null,
      speed: null,
      longitude: value.longitude,
      latitude: value.latitude,
      accuracy: value.accuracy,
      heading: value.heading,
    },
    timestamp,
  });
  const state = (window.locationFixture = {
    watchCalls: 0,
    clearCalls: 0,
    activeWatches: 0,
    getCalls: 0,
    mapCount: 0,
    overlayCount: 0,
    styleLoads: [],
    frames: [],
    publications: [],
    cameraCalls: [],
    mapErrors: [],
    fixes: [],
    headingRequests: [],
    probeCalls: [],
    activeProbes: 0,
    maxActiveProbes: 0,
    authorize() {
      state.recoveryStarted = true;
      authorize?.(permission);
    },
    fix(value, reason = "sensor", suppliedTimestamp) {
      const time = performance.now();
      const timestamp = suppliedTimestamp ?? Date.now();
      // Saved application fixes include their old timestamp; a new sensor callback must not.
      const { longitude, latitude, accuracy, heading } = value;
      const coords = { longitude, latitude, accuracy, heading };
      state.lastFix = { time, timestamp, coords, reason };
      state.fixes.push({ time, timestamp, reason });
      for (const watch of watches.values())
        watch.success({
          coords: { altitude: null, altitudeAccuracy: null, speed: null, ...coords },
          timestamp,
        });
      return time;
    },
    probeIds() {
      return [...probes.keys()];
    },
    probeSuccess(id, value, timestamp = Date.now()) {
      const probe = probes.get(id);
      if (!probe) throw new Error("No pending fixture probe");
      clearTimeout(probe.timer);
      probes.delete(id);
      state.activeProbes = probes.size;
      probe.record.settled = performance.now();
      probe.record.outcome = "success";
      retiredProbes.set(id, probe);
      state.lastFix = {
        time: performance.now(),
        timestamp,
        coords: {
          longitude: value.longitude,
          latitude: value.latitude,
          accuracy: value.accuracy,
          heading: value.heading,
        },
        reason: "probe",
      };
      probe.success(makePosition(value, timestamp));
    },
    probeError(id, code = 2) {
      const probe = probes.get(id);
      if (!probe) throw new Error("No pending fixture probe");
      clearTimeout(probe.timer);
      probes.delete(id);
      state.activeProbes = probes.size;
      probe.record.settled = performance.now();
      probe.record.outcome = `error-${code}`;
      retiredProbes.set(id, probe);
      probe.error?.({ code, message: "Fixture probe error" });
    },
    replayProbe(id, value, timestamp = Date.now()) {
      const probe = probes.get(id) ?? retiredProbes.get(id);
      if (!probe) throw new Error("Unknown fixture probe generation");
      probe.success(makePosition(value, timestamp));
    },
    replayWatch(id, value, timestamp = Date.now()) {
      const watch = watches.get(id) ?? retiredWatches.get(id);
      if (!watch) throw new Error("Unknown fixture watch generation");
      watch.success(makePosition(value, timestamp));
    },
    visibility(visible) {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => (visible ? "visible" : "hidden"),
      });
      Object.defineProperty(document, "hidden", { configurable: true, get: () => !visible });
      document.dispatchEvent(new Event("visibilitychange"));
    },
    error(code = 1) {
      for (const watch of [...watches.values()]) watch.error({ code, message: "Fixture error" });
    },
    permission(next) {
      permission.state = next;
      permission.dispatchEvent(new Event("change"));
    },
  });
  if (observeCompass) {
    const orientation = window.DeviceOrientationEvent ?? class extends Event {};
    Object.defineProperty(orientation, "requestPermission", {
      configurable: true,
      value: () => {
        state.headingRequests.push({
          time: performance.now(),
          active: navigator.userActivation?.isActive,
        });
        return Promise.resolve("denied");
      },
    });
    Object.defineProperty(window, "DeviceOrientationEvent", {
      configurable: true,
      value: orientation,
    });
  }
  Object.defineProperty(navigator, "permissions", {
    configurable: true,
    value: { query: () => permissionResult },
  });
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value:
      mode === "unsupported"
        ? undefined
        : {
            watchPosition(success, error, options) {
              const id = ++state.watchCalls;
              watches.set(id, { success, error });
              state.watchOptions = options;
              state.activeWatches = watches.size;
              return id;
            },
            clearWatch(id) {
              state.clearCalls++;
              if (watches.has(id)) retiredWatches.set(id, watches.get(id));
              watches.delete(id);
              state.activeWatches = watches.size;
            },
            getCurrentPosition(success, error, options) {
              const id = ++state.getCalls;
              if (!recovery || !state.recoveryStarted) {
                queueMicrotask(() => error?.({ code: 2, message: "No one-shot fixture position" }));
                return;
              }
              const record = { id, time: performance.now(), options };
              const probe = { success, error, record };
              probes.set(id, probe);
              state.probeCalls.push(record);
              state.activeProbes = probes.size;
              state.maxActiveProbes = Math.max(state.maxActiveProbes, probes.size);
              // Model the native API timeout; late callback replay remains explicitly available.
              probe.timer = setTimeout(() => state.probeError(id, 3), options?.timeout ?? 15_000);
            },
          },
  });
  localStorage.setItem("workouts:navigation-pane:collapsed", "true");
}

Object.assign(results, { styles, design, endpointDesign });
browser = await chromium.connect(
  process.env.PLAYWRIGHT_WS ?? "ws://playwright.playwright.svc.cluster.local:3000",
  suite === "visual" ? { timeout: 8000 } : undefined,
);

const closeTo = (actual, expected, tolerance = 0.5, label = "Measurement") =>
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${label}: expected ${actual} ~= ${expected}`,
  );
const camera = (page) =>
  page.evaluate(() => {
    const map = window.locationMap;
    return {
      center: map.getCenter().toArray(),
      zoom: map.getZoom(),
      bearing: map.getBearing(),
      pitch: map.getPitch(),
      padding: map.getPadding(),
    };
  });
const position = (page) =>
  page.evaluate(() =>
    window.locationMap.getStyle().sources["current-location-source"]?.data?.features?.at(0),
  );
async function settled(page) {
  try {
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const map = window.locationMap;
            return Boolean(map?.isStyleLoaded() && !map.isMoving() && map.areTilesLoaded());
          }),
        { timeout: 15_000 },
      )
      .toBe(true);
  } catch (error) {
    const state = await page.evaluate(() => ({
      styleLoaded: window.locationMap?.isStyleLoaded(),
      moving: window.locationMap?.isMoving(),
      tilesLoaded: window.locationMap?.areTilesLoaded(),
      fixAgeMs: window.locationFixture.lastFix
        ? Date.now() - window.locationFixture.lastFix.timestamp
        : null,
    }));
    throw new Error(`Map readiness failed: ${JSON.stringify(state)}`, { cause: error });
  }
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
}
async function emit(page, value, reason = "fixture") {
  const reading = await page.evaluate(
    ({ value, reason }) => {
      const state = window.locationFixture;
      const time = state.fix(value, reason);
      return { time, timestamp: state.lastFix.timestamp };
    },
    { value, reason },
  );
  await expect
    .poll(
      async () => {
        const { feature, accepted } = await page.evaluate((reading) => {
          const state = window.locationFixture;
          const publication = state.publications.findLast(
            (entry) =>
              entry.time >= reading.time && entry.location?.timestamp === reading.timestamp,
          );
          return {
            feature: window.locationMap
              .getStyle()
              .sources["current-location-source"]?.data?.features?.at(0),
            accepted: !!publication,
          };
        }, reading);
        return (
          accepted &&
          Math.abs((feature?.geometry.coordinates[0] ?? Infinity) - value.longitude) < 1e-9 &&
          Math.abs((feature?.geometry.coordinates[1] ?? Infinity) - value.latitude) < 1e-9 &&
          (value.heading === null
            ? feature?.properties.heading === undefined
            : Math.abs((feature?.properties.heading ?? Infinity) - value.heading) < 1e-6)
        );
      },
      { timeout: 5000 },
    )
    .toBe(true);
  // Coordinate/heading completion alone cannot distinguish an accuracy-only tween.
  await page.waitForTimeout(950);
  await settled(page);
}

async function renewVisualFix(page, baseline) {
  const value = await page.evaluate(() => window.locationFixture.lastFix.coords);
  await emit(page, value, "visual-renewal");
  const current = await retainedState(page);
  assert.ok(
    current.fix.timestamp >= baseline.fix.timestamp,
    "Fresh fixture timestamp went backwards",
  );
  // Only our explicit new reading may advance time; all retained feature/identity/camera fields
  // must stay identical. Each subsequent theme/style operation still compares full timestamps.
  assert.deepEqual(current, {
    ...baseline,
    fix: { ...baseline.fix, timestamp: current.fix.timestamp },
  });
  return current;
}

function providerStyle(theme, replacement = false) {
  return {
    version: 8,
    metadata: { "fixture:replacement": replacement },
    transition: { duration: 0, delay: 0 },
    sources: {
      "fixture-label-source": {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      },
    },
    layers: [
      {
        id: "fixture-background",
        type: "background",
        paint: { "background-color": theme === "dark" ? "#12251c" : "#e1e9df" },
      },
      {
        id: "fixture-provider-labels",
        type: "symbol",
        source: "fixture-label-source",
        layout: {},
      },
    ],
  };
}

async function switchTheme(page, theme) {
  await page.evaluate((theme) => window.locationFixture.setTheme(theme), theme);
  await expect
    .poll(() =>
      page.evaluate(
        (theme) =>
          window.locationFixture.theme === theme &&
          window.locationMap.getPaintProperty("fixture-background", "background-color") ===
            (theme === "dark" ? "#12251c" : "#e1e9df"),
        theme,
      ),
    )
    .toBe(true);
  await settled(page);
}

async function retainedState(page, save = false) {
  return page.evaluate((save) => {
    const state = window.locationFixture;
    const map = window.locationMap;
    if (save) state.retained = { map, overlay: state.overlayIdentity };
    return {
      sameMap: state.retained.map === map,
      sameOverlay: state.retained.overlay === state.overlayIdentity,
      maps: state.mapCount,
      overlays: state.overlayCount,
      watches: state.watchCalls,
      cleared: state.clearCalls,
      active: state.activeWatches,
      fix: state.publications.findLast((entry) => entry.location)?.location,
      feature: map.getStyle().sources["current-location-source"].data.features[0],
      camera: {
        center: map.getCenter().toArray(),
        zoom: map.getZoom(),
        bearing: map.getBearing(),
        pitch: map.getPitch(),
        padding: map.getPadding(),
      },
    };
  }, save);
}

async function layerOrder(page) {
  const order = await page.evaluate(() => window.locationMap.getLayersOrder());
  assert.deepEqual(order.slice(-3), locationLayers);
  const endpoints = order.filter((id) => /route-(start|finish)/.test(id));
  assert.ok(endpoints.length >= 2, "Real focused route endpoint layers were not restored");
  assert.ok(endpoints.every((id) => order.indexOf(id) < order.indexOf(locationLayers[0])));
  assert.ok(order.indexOf("fixture-provider-labels") >= 0);
  assert.ok(
    endpoints.every((id) => order.indexOf("fixture-provider-labels") < order.indexOf(id)),
    "Endpoint symbols must remain above provider labels",
  );
  assert.ok(order.indexOf("fixture-provider-labels") < order.indexOf(locationLayers[0]));
  return order;
}

// Read the real WebGL drawing buffer through a separate 2D canvas. Bounds and color samples are
// measured in CSS pixels; the browser context uses a 2x backing buffer on both device profiles.
async function pixels(page, { radius = 110, accuracy = false, headingOnly = false } = {}) {
  return page.evaluate(
    async ({ radius, accuracy, headingOnly, design }) => {
      const map = window.locationMap;
      const source = map.getStyle().sources["current-location-source"].data;
      const sourcePoint = map.project(source.features[0].geometry.coordinates);
      const rendered = map
        .queryRenderedFeatures({ layers: ["current-location-dot"] })
        .find((feature) => feature.geometry.type === "Point");
      if (!rendered) throw new Error("Location pixel probe has no rendered point");
      const point = map.project(rendered.geometry.coordinates);
      const canvas = map.getCanvas();
      const ratio = canvas.width / canvas.clientWidth;
      const copy = document.createElement("canvas");
      copy.width = canvas.width;
      copy.height = canvas.height;
      const context = copy.getContext("2d", { willReadFrequently: true });
      let image;
      const visibility = map.getLayoutProperty("current-location-dot", "visibility") ?? "visible";
      const render = () =>
        new Promise((resolve) => {
          map.once("render", resolve);
          map.triggerRepaint();
        });
      try {
        if (headingOnly) {
          map.setLayoutProperty("current-location-dot", "visibility", "none");
          await render();
        }
        context.drawImage(canvas, 0, 0);
        image = context.getImageData(0, 0, copy.width, copy.height);
      } finally {
        if (headingOnly) {
          map.setLayoutProperty("current-location-dot", "visibility", visibility);
          await render();
        }
      }
      const theme = document.documentElement.dataset.theme;
      const { edge, border } = design[theme];
      const delta = edge.map((value, index) => value - design.center[index]);
      const norm = delta.reduce((sum, value) => sum + value ** 2, 0);
      const gradient = (rgb) => {
        const amount =
          rgb.reduce((sum, value, i) => sum + (value - design.center[i]) * delta[i], 0) / norm;
        return {
          amount,
          residual: Math.max(
            ...rgb.map((value, i) => Math.abs(value - design.center[i] - amount * delta[i])),
          ),
        };
      };
      const color = (x, y) => {
        const index = (Math.floor(y * ratio) * image.width + Math.floor(x * ratio)) * 4;
        return [...image.data.slice(index, index + 4)];
      };
      const bg = color(point.x + radius + 4, point.y + radius + 4);
      const groups = { fill: [], border: [], core: [], changed: [] };
      for (let y = Math.floor((point.y - radius) * ratio); y < (point.y + radius) * ratio; y++)
        for (let x = Math.floor((point.x - radius) * ratio); x < (point.x + radius) * ratio; x++) {
          if (x < 0 || y < 0 || x >= image.width || y >= image.height) continue;
          const index = (y * image.width + x) * 4;
          const rgb = [...image.data.slice(index, index + 3)];
          const p = [(x + 0.5) / ratio - point.x, (y + 0.5) / ratio - point.y];
          const distance = Math.hypot(...p);
          const shade = gradient(rgb);
          if (
            distance < design.gradientEnd + 1.5 &&
            shade.residual <= 4 &&
            shade.amount >= -0.04 &&
            shade.amount <= 1.04
          )
            groups.fill.push(p);
          if (
            distance < design.diameter / 2 + 2 &&
            rgb.every((v, i) => Math.abs(v - border[i]) <= 3)
          )
            groups.border.push(p);
          if (distance < 3.5 && rgb.every((v, i) => Math.abs(v - design.center[i]) <= 1))
            groups.core.push(p);
          if (rgb.some((v, i) => Math.abs(v - bg[i]) > (accuracy ? 8 : 2))) groups.changed.push(p);
        }
      const bounds = (points) => {
        if (!points.length) return null;
        const xs = points.map((p) => p[0]),
          ys = points.map((p) => p[1]);
        const left = Math.min(...xs),
          right = Math.max(...xs);
        const top = Math.min(...ys),
          bottom = Math.max(...ys);
        return {
          left,
          right,
          top,
          bottom,
          width: right - left + 1 / ratio,
          height: bottom - top + 1 / ratio,
          count: points.length,
        };
      };
      const sample = (dx, dy) => {
        const x = Math.round(point.x * ratio) + Math.floor(dx * ratio);
        const y = Math.round(point.y * ratio) + Math.floor(dy * ratio);
        const offset = { x: (x + 0.5) / ratio - point.x, y: (y + 0.5) / ratio - point.y };
        const rgb = color((x + 0.5) / ratio, (y + 0.5) / ratio);
        return { ...offset, radius: Math.hypot(offset.x, offset.y), color: rgb };
      };
      const sprite = map.getImage(map.getLayoutProperty("current-location-dot", "icon-image"));
      const bandAlphas = [];
      for (let y = 0; y < sprite.data.height; y++)
        for (let x = 0; x < sprite.data.width; x++) {
          const distance = Math.hypot(
            (x + 0.5 - sprite.data.width / 2) / sprite.pixelRatio,
            (y + 0.5 - sprite.data.height / 2) / sprite.pixelRatio,
          );
          if (
            distance >= design.gradientEnd &&
            distance <= design.gradientEnd + design.featherWidth
          )
            bandAlphas.push(sprite.data.data[(y * sprite.data.width + x) * 4 + 3]);
        }
      return {
        theme,
        headingOnly,
        ratio,
        point: { x: point.x, y: point.y },
        sourcePoint: { x: sourcePoint.x, y: sourcePoint.y },
        anchorDelta: { x: point.x - sourcePoint.x, y: point.y - sourcePoint.y },
        background: bg,
        fill: bounds(groups.fill),
        border: bounds(groups.border),
        core: bounds(groups.core),
        transitionMinAlpha: Math.min(255, ...bandAlphas),
        transitionPixels: bandAlphas.length,
        changed: bounds(groups.changed),
        radial: [
          ["east", 1, 0],
          ["west", -1, 0],
          ["north", 0, -1],
          ["south", 0, 1],
        ].flatMap(([direction, dx, dy]) =>
          Array.from({ length: Math.ceil((design.diameter / 2 + 1) * 2) + 1 }, (_, i) => ({
            direction,
            ...sample((dx * i) / 2, (dy * i) / 2),
          })),
        ),
        north: [14, 16, 20, 28, 36, 38, 44].map((distance) => ({
          distance,
          ...sample(0, -distance),
        })),
        east: [10, 20, 30, 38, 44].map((distance) => ({
          distance,
          ...sample(distance, 0),
        })),
        // At this row the lateral samples are outside the 22px border, exposing the truncated
        // neck where an untruncated pointed sector would still have no visible blue pixels.
        neck: [-12, -10, -9, -7, 0, 7, 9, 10, 12].map((dx) => sample(dx, -9.5)),
      };
    },
    { radius, accuracy, headingOnly, design },
  );
}

function featherFillContours(radial, edge, border, nominalRadius) {
  const delta = border.map((value, i) => value - edge[i]);
  const norm = delta.reduce((sum, value) => sum + value ** 2, 0);
  const contours = {};
  for (const direction of ["east", "west", "north", "south"]) {
    const axis = direction === "east" || direction === "west" ? "x" : "y";
    const samples = radial
      .filter(
        (point) =>
          point.direction === direction &&
          point.radius >= nominalRadius - 1.25 &&
          point.radius <= nominalRadius + 1.25,
      )
      .map((point) => ({
        coordinate: point[axis],
        blend:
          point.color.slice(0, 3).reduce((sum, value, i) => sum + (value - edge[i]) * delta[i], 0) /
          norm,
      }));
    const index = samples.findIndex(
      (point, i) => i > 0 && samples[i - 1].blend <= 0.5 && point.blend >= 0.5,
    );
    assert.ok(index > 0, "Feathered nominal fill has no 50% color-blend contour");
    const a = samples[index - 1],
      b = samples[index];
    contours[direction] =
      a.coordinate + ((b.coordinate - a.coordinate) * (0.5 - a.blend)) / (b.blend - a.blend);
  }
  return {
    ...contours,
    width: contours.east - contours.west,
    height: contours.south - contours.north,
  };
}

function assertDot(measured, theme) {
  assert.equal(measured.theme, theme);
  const { edge, border } = design[theme];
  const nominalFill = featherFillContours(measured.radial, edge, border, design.nominalFillRadius);
  for (const [group, diameter] of [
    ["fill", design.fillDiameter],
    ["border", design.diameter],
    ["core", design.coreDiameter],
  ]) {
    assert.ok(measured[group], `WebGL drawing buffer has no ${theme} ${group} pixels`);
    const bounds = group === "fill" ? nominalFill : measured[group];
    closeTo(bounds.width, diameter, group === "core" ? 0.75 : 1, `${theme} ${group} width`);
    closeTo(bounds.height, diameter, group === "core" ? 0.75 : 1, `${theme} ${group} height`);
    closeTo(bounds.width, bounds.height, 0.5);
  }
  closeTo((measured.border.width - nominalFill.width) / 2, design.border, 0.5);
  closeTo((measured.border.height - nominalFill.height) / 2, design.border, 0.5);
  assert.ok(measured.transitionPixels > 0);
  assert.equal(measured.transitionMinAlpha, 255, "Blue fill/border blending must remain opaque");
  const inGradient = (sample) =>
    sample.radius >= design.gradientStart + 0.7 && sample.radius <= design.gradientEnd - 0.75;
  const gradient = measured.radial.filter(inGradient);
  assert.ok(gradient.length >= 16);
  for (const sample of measured.radial) {
    let expected;
    if (sample.radius <= 1.65) expected = design.center;
    else if (inGradient(sample)) {
      const amount =
        (sample.radius - design.gradientStart) / (design.gradientEnd - design.gradientStart);
      expected = design.center.map((value, i) => value + (edge[i] - value) * amount);
    } else if (
      sample.radius >= design.gradientEnd &&
      sample.radius <= design.gradientEnd + design.featherWidth
    ) {
      const amount = (sample.radius - design.gradientEnd) / design.featherWidth;
      expected = edge.map((value, i) => value + (border[i] - value) * amount);
    } else if (
      sample.radius >= design.gradientEnd + design.featherWidth + 0.2 &&
      sample.radius <= design.diameter / 2 - 0.9
    )
      expected = border;
    if (expected) for (let i = 0; i < 3; i++) closeTo(sample.color[i], expected[i], 5);
  }
  // Fit gradient progress against the actual sampled pixel centers, rather than nominal offsets.
  const delta = edge.map((value, i) => value - design.center[i]);
  const norm = delta.reduce((sum, value) => sum + value ** 2, 0);
  const fitted = gradient.map((sample) => ({
    radius: sample.radius,
    amount:
      sample.color
        .slice(0, 3)
        .reduce((sum, value, i) => sum + (value - design.center[i]) * delta[i], 0) / norm,
  }));
  const meanRadius = fitted.reduce((sum, sample) => sum + sample.radius, 0) / fitted.length;
  const meanAmount = fitted.reduce((sum, sample) => sum + sample.amount, 0) / fitted.length;
  const slope =
    fitted.reduce(
      (sum, sample) => sum + (sample.radius - meanRadius) * (sample.amount - meanAmount),
      0,
    ) / fitted.reduce((sum, sample) => sum + (sample.radius - meanRadius) ** 2, 0);
  const intercept = meanAmount - slope * meanRadius;
  const start = -intercept / slope;
  const end = (1 - intercept) / slope;
  closeTo(start, design.gradientStart, 0.35);
  closeTo(end, design.gradientEnd, 0.35);
  const outer = gradient.filter((sample) => sample.radius > design.gradientEnd - 1.5);
  assert.ok(
    outer.every((sample) =>
      theme === "dark"
        ? sample.color[2] < design.baseBlue[2] - 35 && sample.color[1] < design.baseBlue[1]
        : sample.color[0] > design.baseBlue[0] + 45 && sample.color[1] > design.baseBlue[1] + 20,
    ),
  );
  return {
    gradientStartRadius: start,
    gradientEndRadius: end,
    nominalFill,
    solidBorderWidth: design.diameter / 2 - design.gradientEnd - design.featherWidth,
  };
}

function headingAlpha(sample) {
  const distance = Math.hypot(sample.x, sample.y);
  const exitY = Math.sqrt((design.diameter / 2) ** 2 - (design.headingNeck / 2) ** 2);
  const halfWidth = design.headingNeck / 2 + (-sample.y - exitY) * Math.tan(Math.PI / 6);
  const edge = Math.abs(sample.x) / halfWidth;
  if (distance >= design.headingLength || halfWidth <= 0 || edge >= 1) return 0;
  return (
    (design.headingAlpha / 255) * (1 - (distance / design.headingLength) ** 2) * (1 - edge ** 2)
  );
}

async function spriteMetadata(page, layer) {
  return page.evaluate((layer) => {
    const map = window.locationMap;
    const image = map.getImage(map.getLayoutProperty(layer, "icon-image"));
    return { width: image?.data.width, height: image?.data.height, pixelRatio: image?.pixelRatio };
  }, layer);
}

function coneSamples(measured) {
  return measured.north
    .filter((sample) => sample.distance <= 38)
    .map((sample) => {
      const delta = design.baseBlue.map((value, i) => value - measured.background[i]);
      const alpha =
        delta.reduce(
          (sum, value, i) => sum + value * (sample.color[i] - measured.background[i]),
          0,
        ) / delta.reduce((sum, value) => sum + value ** 2, 0);
      for (let i = 0; i < 3; i++)
        closeTo(sample.color[i], measured.background[i] + delta[i] * alpha, 3);
      return { distance: sample.distance, x: sample.x, y: sample.y, color: sample.color, alpha };
    });
}

function compareCones(first, second) {
  const a = coneSamples(first),
    b = coneSamples(second);
  for (let index = 0; index < a.length; index++) {
    closeTo(a[index].alpha, b[index].alpha, 0.015);
    // Different solid provider backgrounds let the two WebGL renders independently recover the
    // common foreground color and opacity, without reading either source sprite.
    const channels = design.baseBlue.map((_, channel) => {
      const alpha =
        1 -
        (a[index].color[channel] - b[index].color[channel]) /
          (first.background[channel] - second.background[channel]);
      return {
        alpha,
        color: (a[index].color[channel] - first.background[channel] * (1 - alpha)) / alpha,
      };
    });
    if (a[index].alpha > 0.2)
      channels.forEach((channel, i) => closeTo(channel.color, design.baseBlue[i], 10));
  }
  return { first: a, second: b };
}

function endpointPalette(spec, theme) {
  const center = spec.base.map((value) => Math.round(value + (255 - value) * spec.lighten));
  const edge = spec.base.map((value) => Math.round(value * (1 - spec.darken)));
  const innerBorder = spec.base.map((value, i) =>
    Math.round(value * (1 - spec.darken) * 0.6 + endpointDesign.outline[theme][i] * 0.4),
  );
  return { center, edge, innerBorder };
}

function endpointSignedDistance(x, y, spec) {
  if (spec.shape === "circle") return Math.hypot(x, y) - spec.diameter / 2;
  const radius = spec.cornerRadius ?? 0;
  const qx = Math.abs(x) - (spec.diameter / 2 - radius);
  const qy = Math.abs(y) - (spec.diameter / 2 - radius);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
}

function finishSpriteModel(spec, outline) {
  const size = spec.spriteSize;
  const data = new Uint8Array(size * size * 4);
  const center = spec.base.map((value) => value + (255 - value) * spec.lighten);
  const edge = spec.base.map((value) => value * (1 - spec.darken));
  const inner = edge.map((value, index) => value * 0.6 + outline[index] * 0.4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sum = [0, 0, 0];
      let weight = 0;
      for (let sy = 0; sy < 4; sy++) {
        for (let sx = 0; sx < 4; sx++) {
          const dx = (x + (sx + 0.5) / 4 - size / 2) / endpointDesign.pixelRatio;
          const dy = (y + (sy + 0.5) / 4 - size / 2) / endpointDesign.pixelRatio;
          const depth = -endpointSignedDistance(dx, dy, spec);
          if (depth <= -1) continue;
          const alpha = Math.min(1, 1 + depth);
          let color;
          if (depth < 2) color = outline;
          else if (depth < 3) color = inner;
          else {
            const distance = Math.max(Math.abs(dx), Math.abs(dy));
            const t = Math.max(
              0,
              Math.min(1, (distance - spec.coreRadius) / (spec.fillRadius - spec.coreRadius)),
            );
            color = center.map((value, index) => value + (edge[index] - value) * t);
          }
          weight += alpha;
          for (let channel = 0; channel < 3; channel++) sum[channel] += color[channel] * alpha;
        }
      }
      if (!weight) continue;
      const offset = (y * size + x) * 4;
      for (let channel = 0; channel < 3; channel++)
        data[offset + channel] = Math.round(sum[channel] / weight);
      data[offset + 3] = Math.round((255 * weight) / 16);
    }
  }
  return data;
}

async function endpointPixels(page, spec, theme) {
  return page.evaluate(
    async ({ spec, outline, center, edge }) => {
      const map = window.locationMap;
      const layer = map.getLayer(spec.layer).serialize();
      const feature = map
        .getStyle()
        .sources[layer.source].data.features.find((entry) => entry.properties.kind === spec.kind);
      const point = map.project(feature.geometry.coordinates);
      const canvas = map.getCanvas(),
        ratio = canvas.width / canvas.clientWidth;
      const copy = document.createElement("canvas");
      const originX = Math.round(point.x * ratio) - Math.ceil(16 * ratio);
      const originY = Math.round(point.y * ratio) - Math.ceil(16 * ratio);
      copy.width = copy.height = Math.ceil(32 * ratio);
      const context = copy.getContext("2d", { willReadFrequently: true });
      const capture = () =>
        context.drawImage(
          canvas,
          originX,
          originY,
          copy.width,
          copy.height,
          0,
          0,
          copy.width,
          copy.height,
        );
      capture();
      const image = context.getImageData(0, 0, copy.width, copy.height);
      let background;
      const repaint = () =>
        new Promise((resolve) => {
          map.once("render", resolve);
          map.triggerRepaint();
        });
      try {
        map.setLayoutProperty(spec.layer, "visibility", "none");
        await repaint();
        context.clearRect(0, 0, copy.width, copy.height);
        capture();
        background = context.getImageData(0, 0, copy.width, copy.height);
      } finally {
        map.setLayoutProperty(spec.layer, "visibility", layer.layout.visibility ?? "visible");
        await repaint();
      }
      const delta = edge.map((value, i) => value - center[i]);
      const norm = delta.reduce((sum, value) => sum + value ** 2, 0);
      const shade = (rgb) => {
        const amount =
          rgb.reduce((sum, value, i) => sum + (value - center[i]) * delta[i], 0) / norm;
        return {
          amount,
          residual: Math.max(
            ...rgb.map((value, i) => Math.abs(value - center[i] - amount * delta[i])),
          ),
        };
      };
      const sample = (dx, dy) => {
        const x = Math.round(point.x * ratio) + Math.floor(dx * ratio);
        const y = Math.round(point.y * ratio) + Math.floor(dy * ratio);
        const offset = { x: (x + 0.5) / ratio - point.x, y: (y + 0.5) / ratio - point.y };
        const index = ((y - originY) * image.width + x - originX) * 4;
        return {
          ...offset,
          radius: Math.hypot(offset.x, offset.y),
          gradientDistance:
            spec.shape === "square"
              ? Math.max(Math.abs(offset.x), Math.abs(offset.y))
              : Math.hypot(offset.x, offset.y),
          color: [...image.data.slice(index, index + 4)],
          backgroundColor: [...background.data.slice(index, index + 4)],
        };
      };
      const groups = { fill: [], border: [], core: [] };
      for (let y = originY; y < originY + copy.height; y++)
        for (let x = originX; x < originX + copy.width; x++) {
          const index = ((y - originY) * image.width + x - originX) * 4;
          const rgb = [...image.data.slice(index, index + 3)];
          const offset = [(x + 0.5) / ratio - point.x, (y + 0.5) / ratio - point.y];
          const color = shade(rgb);
          if (color.residual <= 4 && color.amount >= -0.04 && color.amount <= 1.04)
            groups.fill.push(offset);
          if (rgb.every((value, i) => Math.abs(value - outline[i]) <= 4))
            groups.border.push(offset);
          if (rgb.every((value, i) => Math.abs(value - center[i]) <= 1)) groups.core.push(offset);
        }
      const bounds = (points) => {
        if (!points.length) return null;
        const xs = points.map((p) => p[0]),
          ys = points.map((p) => p[1]);
        const left = Math.min(...xs),
          right = Math.max(...xs),
          top = Math.min(...ys),
          bottom = Math.max(...ys);
        return {
          left,
          right,
          top,
          bottom,
          width: right - left + 1 / ratio,
          height: bottom - top + 1 / ratio,
        };
      };
      const sprite = map.getImage(layer.layout["icon-image"]);
      const rgba = sprite.data.data;
      const alphaPixels = [],
        paddingAlphas = [];
      const innerBandAlphas = [];
      const featherAlphas = [];
      for (let y = 0; y < sprite.data.height; y++)
        for (let x = 0; x < sprite.data.width; x++) {
          const alpha = rgba[(y * sprite.data.width + x) * 4 + 3];
          const dx = (x + 0.5 - sprite.data.width / 2) / sprite.pixelRatio;
          const dy = (y + 0.5 - sprite.data.height / 2) / sprite.pixelRatio;
          if (
            spec.featherWidth &&
            Math.hypot(dx, dy) >= spec.gradientEnd &&
            Math.hypot(dx, dy) <= spec.gradientEnd + spec.featherWidth
          )
            featherAlphas.push(alpha);
          const radius = spec.cornerRadius ?? 0;
          const qx = Math.abs(dx) - (spec.diameter / 2 - radius);
          const qy = Math.abs(dy) - (spec.diameter / 2 - radius);
          const depth =
            radius - Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - Math.min(Math.max(qx, qy), 0);
          if (spec.innerBorderWidth && depth >= 2.2 && depth <= 2.8) innerBandAlphas.push(alpha);
          if (alpha > 0) alphaPixels.push([x, y]);
          if (
            x < spec.padding ||
            y < spec.padding ||
            x >= sprite.data.width - spec.padding ||
            y >= sprite.data.height - spec.padding
          )
            paddingAlphas.push(alpha);
        }
      const alphaXs = alphaPixels.map((p) => p[0]),
        alphaYs = alphaPixels.map((p) => p[1]);
      const cornerCenter = spec.diameter / 2 - (spec.cornerRadius ?? 0);
      return {
        ratio,
        point: { x: point.x, y: point.y },
        centerColor: sample(0, 0).color,
        fill: bounds(groups.fill),
        border: bounds(groups.border),
        core: bounds(groups.core),
        radial: [
          ["east", 1, 0],
          ["west", -1, 0],
          ["north", 0, -1],
          ["south", 0, 1],
        ].flatMap(([direction, dx, dy]) =>
          Array.from({ length: (spec.diameter / 2 + 2) * 2 + 1 }, (_, i) => ({
            direction,
            ...sample((dx * i) / 2, (dy * i) / 2),
          })),
        ),
        corners: [-1, 1].flatMap((x) =>
          [-1, 1].flatMap((y) =>
            [5.5, 8.5, spec.diameter / 2 + 0.5].map((distance) =>
              sample(x * distance, y * distance),
            ),
          ),
        ),
        shapeCorners: [-1, 1].flatMap((x) =>
          [-1, 1].map((y) => sample(x * (spec.diameter / 2 - 1), y * (spec.diameter / 2 - 1))),
        ),
        coreCorners: [-1, 1].flatMap((x) =>
          [-1, 1].map((y) => sample(x * (spec.coreRadius - 0.5), y * (spec.coreRadius - 0.5))),
        ),
        roundedCorners: spec.cornerRadius
          ? [-1, 1].flatMap((sx) =>
              [-1, 1].map((sy) => ({
                quadrant: `${sx},${sy}`,
                transparent: sample(
                  sx *
                    (cornerCenter +
                      (spec.cornerRadius + (spec.alphaFeather ?? 0) + 1) / Math.SQRT2),
                  sy *
                    (cornerCenter +
                      (spec.cornerRadius + (spec.alphaFeather ?? 0) + 1) / Math.SQRT2),
                ),
                inner: sample(sx * (cornerCenter + 0.25), sy * (cornerCenter + 0.25)),
                solid: [1.25, 1.75].map((d) =>
                  sample(sx * (cornerCenter + d), sy * (cornerCenter + d)),
                ),
                straight: [
                  sample(sx * (spec.diameter / 2 - 0.25), 0),
                  sample(0, sy * (spec.diameter / 2 - 0.25)),
                ],
                profile: Array.from({ length: 25 }, (_, index) => {
                  const radius = -1.5 + index / 4;
                  return sample(
                    sx * (cornerCenter + radius / Math.SQRT2),
                    sy * (cornerCenter + radius / Math.SQRT2),
                  );
                }),
              })),
            )
          : [],
        sprite: {
          width: sprite.data.width,
          height: sprite.data.height,
          pixelRatio: sprite.pixelRatio,
          alphaBounds: {
            left: Math.min(...alphaXs),
            top: Math.min(...alphaYs),
            width: Math.max(...alphaXs) - Math.min(...alphaXs) + 1,
            height: Math.max(...alphaYs) - Math.min(...alphaYs) + 1,
          },
          paddingPixels: paddingAlphas.length,
          paddingMaxAlpha: Math.max(0, ...paddingAlphas),
          innerBandPixels: innerBandAlphas.length,
          innerBandMinAlpha: Math.min(255, ...innerBandAlphas),
          featherPixels: featherAlphas.length,
          featherMinAlpha: Math.min(255, ...featherAlphas),
        },
        opacity: map.getPaintProperty(spec.layer, "icon-opacity"),
        transition: map.getPaintProperty(spec.layer, "icon-opacity-transition"),
      };
    },
    { spec, outline: endpointDesign.outline[theme], ...endpointPalette(spec, theme) },
  );
}

function endpointContours(measured, spec, theme) {
  const outline = endpointDesign.outline[theme];
  const { edge, innerBorder } = endpointPalette(spec, theme);
  const fraction = (color, background, foreground) => {
    const delta = foreground.map((value, i) => value - background[i]);
    const norm = delta.reduce((sum, value) => sum + value ** 2, 0);
    assert.ok(norm > 100, "Endpoint edge has insufficient contrast for coverage measurement");
    return (
      color.slice(0, 3).reduce((sum, value, i) => sum + (value - background[i]) * delta[i], 0) /
      norm
    );
  };
  const contours = { outer: {}, fill: {} };
  for (const direction of ["east", "west", "north", "south"]) {
    const axis = direction === "east" || direction === "west" ? "x" : "y";
    const samples = measured.radial.filter((sample) => sample.direction === direction);
    for (const [name, radius] of [
      ["outer", spec.diameter / 2],
      ["fill", spec.fillRadius],
    ]) {
      const profile = samples
        .filter((sample) => sample.radius >= radius - 1.5 && sample.radius <= radius + 1.5)
        .map((sample) => ({
          coordinate: sample[axis],
          coverage:
            name === "outer"
              ? fraction(sample.color, sample.backgroundColor, outline)
              : fraction(sample.color, spec.innerBorderWidth ? innerBorder : outline, edge),
        }));
      const crossing = profile.findIndex(
        (sample, i) => i > 0 && profile[i - 1].coverage >= 0.5 && sample.coverage <= 0.5,
      );
      assert.ok(crossing > 0, `${spec.kind} ${name} ${direction} has no half-coverage edge`);
      const from = profile[crossing - 1],
        to = profile[crossing];
      contours[name][direction] =
        from.coordinate +
        ((to.coordinate - from.coordinate) * (from.coverage - 0.5)) / (from.coverage - to.coverage);
      if (name === "outer" && spec.alphaFeather)
        contours[name][direction] -= (Math.sign(contours[name][direction]) * spec.alphaFeather) / 2;
    }
  }
  for (const contour of Object.values(contours)) {
    contour.width = contour.east - contour.west;
    contour.height = contour.south - contour.north;
  }
  return contours;
}

function assertRoundedEndpoint(measured, spec, theme) {
  const outline = endpointDesign.outline[theme];
  const { edge, innerBorder } = endpointPalette(spec, theme);
  const cornerCenter = spec.diameter / 2 - spec.cornerRadius;
  const coverage = (color, background, foreground) => {
    const delta = foreground.map((value, i) => value - background[i]);
    const norm = delta.reduce((sum, value) => sum + value ** 2, 0);
    assert.ok(norm > 100, "Rounded outline needs measurable color contrast");
    return (
      color.slice(0, 3).reduce((sum, value, i) => sum + (value - background[i]) * delta[i], 0) /
      norm
    );
  };
  const halfEdge = (profile, getCoverage, minimum, maximum) => {
    const samples = profile
      .filter((point) => point.cornerDistance >= minimum && point.cornerDistance <= maximum)
      .map((point) => ({ distance: point.cornerDistance, coverage: getCoverage(point) }));
    const index = samples.findIndex(
      (point, i) => i > 0 && samples[i - 1].coverage >= 0.5 && point.coverage <= 0.5,
    );
    assert.ok(index > 0, "Rounded corner has no measured half-coverage contour");
    const from = samples[index - 1],
      to = samples[index];
    return (
      from.distance +
      ((to.distance - from.distance) * (from.coverage - 0.5)) / (from.coverage - to.coverage)
    );
  };
  assert.equal(measured.roundedCorners.length, 4);
  return measured.roundedCorners.map((corner) => {
    assert.ok(
      endpointSignedDistance(corner.transparent.x, corner.transparent.y, spec) >
        (spec.alphaFeather ?? 0) + 0.2,
    );
    for (let i = 0; i < 3; i++)
      closeTo(
        corner.transparent.color[i],
        corner.transparent.backgroundColor[i],
        1,
        "Rounded corner must expose the actual underlying map",
      );
    for (const point of corner.straight) {
      assert.ok(endpointSignedDistance(point.x, point.y, spec) < 0);
      for (let i = 0; i < 3; i++)
        closeTo(point.color[i], outline[i], 3, "Straight outer edge must remain opaque");
    }
    const innerDepth = -endpointSignedDistance(corner.inner.x, corner.inner.y, spec);
    assert.ok(innerDepth > 2 && innerDepth < 3);
    for (let i = 0; i < 3; i++)
      closeTo(
        corner.inner.color[i],
        innerBorder[i],
        3,
        "Curved inner border must composite 40% outline over the red edge",
      );
    for (const point of corner.solid) {
      const depth = -endpointSignedDistance(point.x, point.y, spec);
      assert.ok(depth > 0 && depth < 2);
      for (let i = 0; i < 3; i++)
        closeTo(point.color[i], outline[i], 3, "Curved outer band must remain two solid pixels");
    }
    const unique = new Map(
      corner.profile.map((point) => [`${point.x.toFixed(6)},${point.y.toFixed(6)}`, point]),
    );
    const profile = [...unique.values()]
      // A target at the corner center can snap x/y to opposite sides of the physical pixel grid
      // in mixed-sign quadrants. Fit only the actual diagonal ray, not those off-ray samples.
      .filter(
        (point) =>
          Math.abs(Math.abs(point.x) - cornerCenter - (Math.abs(point.y) - cornerCenter)) < 1e-5,
      )
      .map((point) => {
        const qx = Math.abs(point.x) - cornerCenter,
          qy = Math.abs(point.y) - cornerCenter;
        return { ...point, cornerDistance: Math.sign(qx + qy) * Math.hypot(qx, qy) };
      })
      .sort((a, b) => a.cornerDistance - b.cornerDistance);
    const outerHalf = halfEdge(
      profile,
      (point) => coverage(point.color, point.backgroundColor, outline),
      2,
      4.5,
    );
    const outer = outerHalf - (spec.alphaFeather ?? 0) / 2;
    const solidInner = halfEdge(
      profile,
      (point) => coverage(point.color, outline, innerBorder),
      0,
      2,
    );
    const fill = halfEdge(profile, (point) => coverage(point.color, innerBorder, edge), -1, 1);
    closeTo(outer, spec.cornerRadius, 0.25, "Actual WebGL rounded-corner radius");
    closeTo(fill, 0, 0.2, "Uniform three-pixel inset retains the square fill corner");
    closeTo(outer - fill, endpointDesign.borderWidth, 0.3, "Total curved outline depth");
    closeTo(outer - solidInner, 2, 0.3, "Solid curved outer-band depth");
    closeTo(solidInner - fill, 1, 0.25, "Composited curved inner-band depth");
    return {
      quadrant: corner.quadrant,
      outerRadius: outer,
      solidInnerRadius: solidInner,
      fillRadius: fill,
    };
  });
}

function assertEndpoint(measured, spec, theme) {
  // Filtered sprite colors do not define geometric boundaries. Half coverage against the
  // underlying map measures the edge independently of the sprite's physical resolution.
  const geometry = endpointContours(measured, spec, theme);
  for (const [group, diameter] of [
    ["fill", spec.fillRadius * 2],
    ["border", spec.diameter],
    ["core", spec.coreRadius * 2],
  ]) {
    assert.ok(measured[group], `${spec.kind} has no ${group} in the actual WebGL canvas`);
    const bounds =
      group === "core" ? measured.core : geometry[group === "border" ? "outer" : "fill"];
    for (const axis of ["width", "height"])
      closeTo(
        bounds[axis],
        diameter,
        group === "core" ? 1.25 : 0.75,
        `${spec.kind} ${group} ${axis}`,
      );
    closeTo(bounds.width, bounds.height, 0.5, `${spec.kind} screen aspect ratio`);
  }
  for (const axis of ["width", "height"])
    closeTo(
      (geometry.outer[axis] - geometry.fill[axis]) / 2,
      endpointDesign.borderWidth,
      0.5,
      `${spec.kind} outline width`,
    );
  closeTo((geometry.outer.west + geometry.outer.east) / 2, 0, 0.5);
  closeTo((geometry.outer.north + geometry.outer.south) / 2, 0, 0.5);
  const { center, edge, innerBorder } = endpointPalette(spec, theme);
  const gradientEnd = spec.gradientEnd ?? spec.fillRadius;
  const delta = edge.map((value, i) => value - center[i]);
  const norm = delta.reduce((sum, value) => sum + value ** 2, 0);
  const gradient = measured.radial.filter(
    (sample) =>
      sample.gradientDistance >= spec.coreRadius + 0.7 &&
      sample.gradientDistance <= gradientEnd - (spec.featherWidth ? 0.6 : 0.9),
  );
  assert.ok(gradient.length >= 12);
  for (const sample of measured.radial) {
    let expected;
    if (sample.gradientDistance < spec.coreRadius - 0.4) expected = center;
    else if (gradient.includes(sample)) {
      const amount = (sample.gradientDistance - spec.coreRadius) / (gradientEnd - spec.coreRadius);
      expected = center.map((value, i) => value + delta[i] * amount);
    } else if (
      spec.featherWidth &&
      sample.gradientDistance >= gradientEnd &&
      sample.gradientDistance <= gradientEnd + spec.featherWidth
    ) {
      const blend = (sample.gradientDistance - gradientEnd) / spec.featherWidth;
      expected = edge.map((value, i) => value + (endpointDesign.outline[theme][i] - value) * blend);
    } else if (
      spec.innerBorderWidth &&
      sample.gradientDistance >= spec.fillRadius + 0.2 &&
      sample.gradientDistance <= spec.fillRadius + spec.innerBorderWidth - 0.2
    )
      expected = innerBorder;
    else if (
      sample.gradientDistance >=
        (spec.featherWidth
          ? gradientEnd + spec.featherWidth
          : spec.fillRadius + spec.innerBorderWidth) +
          0.3 &&
      sample.gradientDistance <= spec.diameter / 2 - 0.6
    )
      expected = endpointDesign.outline[theme];
    if (expected)
      for (let i = 0; i < 3; i++)
        closeTo(sample.color[i], expected[i], 6, `${spec.kind} gradient/core/outline channel`);
  }
  const fitted = gradient.map((sample) => ({
    radius: sample.gradientDistance,
    amount:
      sample.color.slice(0, 3).reduce((sum, value, i) => sum + (value - center[i]) * delta[i], 0) /
      norm,
  }));
  const meanR = fitted.reduce((sum, sample) => sum + sample.radius, 0) / fitted.length;
  const meanA = fitted.reduce((sum, sample) => sum + sample.amount, 0) / fitted.length;
  const slope =
    fitted.reduce((sum, sample) => sum + (sample.radius - meanR) * (sample.amount - meanA), 0) /
    fitted.reduce((sum, sample) => sum + (sample.radius - meanR) ** 2, 0);
  const intercept = meanA - slope * meanR;
  const gradientStartRadius = -intercept / slope,
    gradientEndRadius = (1 - intercept) / slope;
  closeTo(gradientStartRadius, spec.coreRadius, 0.55);
  closeTo(gradientEndRadius, gradientEnd, 0.55);
  const outerFill = measured.radial.filter(
    (sample) =>
      sample.gradientDistance > gradientEnd - (spec.featherWidth ? 0.5 : 0.6) &&
      sample.gradientDistance < gradientEnd - (spec.featherWidth ? 0.15 : 0.2),
  );
  assert.ok(
    outerFill.length >= 4 &&
      outerFill.every((sample) =>
        sample.color.slice(0, 3).every((value, i) => value < spec.base[i]),
      ),
    `${spec.kind} outer fill is not darker than its original color`,
  );
  if (spec.shape === "square") {
    const corners = measured.corners.filter(
      (sample) =>
        Math.abs(sample.x) < spec.fillRadius - 0.8 && Math.abs(sample.y) < spec.fillRadius - 0.8,
    );
    assert.equal(corners.length, 4);
    for (const sample of corners) {
      const amount = Math.min(
        1,
        Math.max(
          0,
          (sample.gradientDistance - spec.coreRadius) / (spec.fillRadius - spec.coreRadius),
        ),
      );
      for (let i = 0; i < 3; i++)
        closeTo(
          sample.color[i],
          center[i] + delta[i] * amount,
          4,
          "Square Chebyshev gradient corner",
        );
    }
    for (const sample of measured.coreCorners)
      for (let i = 0; i < 3; i++) closeTo(sample.color[i], center[i], 2, "Flat square core corner");
    assert.ok(measured.sprite.innerBandPixels > 0);
    assert.equal(
      measured.sprite.innerBandMinAlpha,
      255,
      "The composited inner border must remain fully opaque",
    );
  }
  let roundedGeometry;
  if (spec.cornerRadius) roundedGeometry = assertRoundedEndpoint(measured, spec, theme);
  else
    for (const sample of measured.shapeCorners) {
      const outline = endpointDesign.outline[theme];
      assert.ok(
        sample.color.slice(0, 3).some((value, i) => Math.abs(value - outline[i]) > 6),
        "Circular start marker unexpectedly has square outline corners",
      );
    }
  assert.equal(measured.sprite.width, spec.spriteSize);
  assert.equal(measured.sprite.height, spec.spriteSize);
  assert.equal(measured.sprite.pixelRatio, endpointDesign.pixelRatio);
  assert.equal(measured.sprite.width / measured.sprite.pixelRatio, spec.logicalSize);
  assert.equal(measured.sprite.height / measured.sprite.pixelRatio, spec.logicalSize);
  assert.deepEqual(measured.sprite.alphaBounds, {
    left: spec.padding,
    top: spec.padding,
    width: (spec.footprintDiameter ?? spec.diameter) * endpointDesign.pixelRatio,
    height: (spec.footprintDiameter ?? spec.diameter) * endpointDesign.pixelRatio,
  });
  if (spec.padding) {
    assert.ok(measured.sprite.paddingPixels > 0);
    assert.equal(
      measured.sprite.paddingMaxAlpha,
      0,
      "Finish sprite must retain one CSS pixel (four physical pixels) of transparent padding",
    );
  }
  assert.deepEqual(measured.transition, { duration: endpointDesign.fadeMs, delay: 0 });
  assert.equal(measured.opacity, 1);
  if (spec.featherWidth) {
    assert.ok(measured.sprite.featherPixels > 0);
    assert.equal(
      measured.sprite.featherMinAlpha,
      255,
      "START color feather must not become transparent",
    );
  }
  return {
    gradientStartRadius,
    gradientEndRadius,
    geometry,
    ...(roundedGeometry ? { roundedGeometry } : {}),
  };
}

async function endpointAcceptance({ page, check, scene, screenshot, theme }) {
  const saved = await retainedState(page, true);
  scene.endpoints = [];
  try {
    for (const spec of endpointDesign.markers) {
      const report = { kind: spec.kind, views: [] };
      scene.endpoints.push(report);
      await check(
        `${spec.kind} endpoint actual gradient, geometry and viewport alignment across zoom/pitch`,
        async () => {
          const layer = await page.evaluate(
            (id) => window.locationMap.getLayer(id)?.serialize(),
            spec.layer,
          );
          assert.equal(layer?.type, "symbol", `${spec.kind} must use a cached RGBA symbol`);
          assert.equal(layer.layout["symbol-placement"] ?? "point", "point");
          assert.ok(
            ["auto", "viewport"].includes(layer.layout["icon-rotation-alignment"] ?? "auto"),
          );
          assert.ok(["auto", "viewport"].includes(layer.layout["icon-pitch-alignment"] ?? "auto"));
          closeTo(layer.layout["icon-size"] ?? 1, 1, 1e-9);
          const coordinate = await page.evaluate(
            ({ source, kind }) =>
              window.locationMap
                .getStyle()
                .sources[source].data.features.find((entry) => entry.properties.kind === kind)
                .geometry.coordinates,
            { source: layer.source, kind: spec.kind },
          );
          const supplied =
            spec.kind === "start"
              ? fixture.rawRoutePoints.points[0]
              : fixture.rawRoutePoints.points.at(-1);
          assert.deepEqual(coordinate, [supplied.longitude, supplied.latitude]);
          for (const view of [
            { zoom: 14, pitch: 0 },
            { zoom: 14, pitch: 60 },
            { zoom: 18, pitch: 0 },
            { zoom: 18, pitch: 60 },
          ]) {
            await renewVisualFix(page, await retainedState(page));
            await page.evaluate(
              ({ coordinate, view }) =>
                window.locationMap.jumpTo({ center: coordinate, padding: 0, bearing: 35, ...view }),
              { coordinate, view },
            );
            await settled(page);
            const measured = await endpointPixels(page, spec, theme);
            const observation = { view, ...measured };
            report.views.push(observation);
            observation.gradient = assertEndpoint(measured, spec, theme);
            for (const axis of ["width", "height"])
              closeTo(
                observation.gradient.geometry.outer[axis],
                report.views[0].gradient.geometry.outer[axis],
                0.5,
                `${spec.kind} fixed-size ${axis}`,
              );
            observation.order = await layerOrder(page);
            await screenshot(`endpoint-${spec.kind}-z${view.zoom}-pitch${view.pitch}`);
          }
          return report;
        },
      );
      await check(
        `${spec.kind} endpoint keeps its actual 400ms route fade and restores fully`,
        async () => {
          await renewVisualFix(page, await retainedState(page));
          const layer = await page.evaluate(
            (id) => window.locationMap.getLayer(id)?.serialize(),
            spec.layer,
          );
          assert.equal(layer?.type, "symbol");
          const original = layer.paint["icon-opacity"] ?? 1;
          try {
            await page.evaluate(
              async ({ id, duration, original }) => {
                const map = window.locationMap;
                const source = map.getLayer(id).source;
                const feature = map
                  .getStyle()
                  .sources[source].data.features.find(
                    (entry) =>
                      entry.properties.kind === (id.endsWith("-start") ? "start" : "finish"),
                  );
                const point = map.project(feature.geometry.coordinates);
                const canvas = map.getCanvas(),
                  ratio = canvas.width / canvas.clientWidth;
                const copy = document.createElement("canvas");
                copy.width = copy.height = 1;
                const context = copy.getContext("2d", { willReadFrequently: true });
                const clock = window.locationFixture.renderClock;
                const state = (window.locationFixture.endpointFade = {
                  frames: [],
                  mode: "MapLibre frame-local render clock",
                  wallStarted: performance.now(),
                });
                const base = clock.now();
                const render = () =>
                  new Promise((resolve) => {
                    map.once("render", resolve);
                    map.triggerRepaint();
                  });
                const capture = async (time, stage) => {
                  clock.setNow(base + time);
                  const requested = performance.now();
                  await render();
                  const painted = performance.now();
                  context.clearRect(0, 0, 1, 1);
                  context.drawImage(
                    canvas,
                    Math.round(point.x * ratio),
                    Math.round(point.y * ratio),
                    1,
                    1,
                    0,
                    0,
                    1,
                    1,
                  );
                  const color = [...context.getImageData(0, 0, 1, 1).data];
                  state.frames.push({
                    time,
                    stage,
                    renderWaitMs: painted - requested,
                    readbackMs: performance.now() - painted,
                    color,
                  });
                };
                try {
                  // Public MapLibre clock control isolates the actual 400ms paint curve from slow
                  // readbacks. Browser timers, location health and production durations stay real.
                  await capture(0, "baseline");
                  map.setPaintProperty(id, "icon-opacity", 0);
                  for (const time of [
                    0,
                    duration / 4,
                    duration / 2,
                    (duration * 3) / 4,
                    duration,
                    duration + 50,
                  ])
                    await capture(time, "fade");
                } finally {
                  try {
                    clock.setNow(base + duration + 50);
                    map.setPaintProperty(id, "icon-opacity", original);
                    await render();
                    clock.setNow(base + 2 * duration + 100);
                    await render();
                  } finally {
                    clock.restoreNow();
                  }
                }
                state.wallDurationMs = performance.now() - state.wallStarted;
              },
              { id: spec.layer, duration: endpointDesign.fadeMs, original },
            );
            const frames = await page.evaluate(() => window.locationFixture.endpointFade.frames);
            const full = frames[0].color,
              absent = frames.at(-1).color;
            const delta = full.slice(0, 3).map((value, i) => value - absent[i]);
            const norm = delta.reduce((sum, value) => sum + value ** 2, 0);
            assert.ok(norm > 100, "Endpoint did not disappear from the actual WebGL canvas");
            const samples = frames.map((frame) => ({
              ...frame,
              opacity:
                frame.color
                  .slice(0, 3)
                  .reduce((sum, value, i) => sum + (value - absent[i]) * delta[i], 0) / norm,
            }));
            report.fade = {
              frames: samples,
              order: await layerOrder(page),
              configuredTransition: layer.paint["icon-opacity-transition"],
              wallDurationMs: await page.evaluate(
                () => window.locationFixture.endpointFade.wallDurationMs,
              ),
            };
            assert.deepEqual(report.fade.configuredTransition, {
              duration: endpointDesign.fadeMs,
              delay: 0,
            });
            assert.ok(
              samples.some(
                (frame) =>
                  frame.time > 0 &&
                  frame.time < endpointDesign.fadeMs &&
                  frame.opacity > 0.1 &&
                  frame.opacity < 0.9,
              ),
              "No intermediate endpoint fade was rendered",
            );
            closeTo(
              samples.find((frame) => frame.stage === "fade" && frame.time === 0).opacity,
              1,
              0.03,
              "Fade must begin fully visible",
            );
            closeTo(
              samples.find(
                (frame) => frame.stage === "fade" && frame.time === endpointDesign.fadeMs,
              ).opacity,
              0,
              0.03,
              "Fade must finish at 400ms render time",
            );
            return report.fade;
          } finally {
            await page.evaluate(
              ({ id, original }) => {
                const map = window.locationMap;
                window.locationFixture.renderClock.restoreNow();
                map.setPaintProperty(id, "icon-opacity", original);
              },
              { id: spec.layer, original },
            );
            await page.waitForTimeout(endpointDesign.fadeMs + 100);
            await settled(page);
            report.restored = await endpointPixels(page, spec, theme);
            report.restoredGradient = assertEndpoint(report.restored, spec, theme);
          }
        },
      );
    }
  } finally {
    await page.evaluate((camera) => {
      window.locationMap.stop();
      window.locationMap.jumpTo(camera);
    }, saved.camera);
    await settled(page);
    await renewVisualFix(page, saved);
  }
}

async function recoveryAcceptance({ page, button, check, scene, screenshot, recovery }) {
  const sample = { ...fix, accuracy: 0, heading: null };
  const healthMs = 30_000,
    timeoutMs = 15_000,
    retryMs = 5_000;
  const started = await page.evaluate(() => Date.now());
  // Delay the permission result until after style load and clock installation, so every location
  // lifecycle timer belongs to the controlled clock; MapLibre's initial load stays real-time.
  await page.clock.install({ time: started });
  await page.clock.pauseAt(started + 100);
  await page.evaluate(() => window.locationFixture.authorize());
  const effects = async () => {
    await page.clock.runFor(64);
  };
  const flush = async () => {
    await expect
      .poll(
        async () => {
          await effects();
          return page.evaluate(() => {
            const map = window.locationMap;
            return map.isStyleLoaded() && map.areTilesLoaded() && !map.isMoving();
          });
        },
        { timeout: 15_000 },
      )
      .toBe(true);
  };
  const advance = async (ms) => {
    await page.clock.fastForward(ms);
    await effects();
  };
  const snapshot = () =>
    page.evaluate(() => {
      const state = window.locationFixture,
        map = window.locationMap;
      const publication = state.publications.findLast((entry) => entry.location);
      const feature = map.getStyle().sources["current-location-source"]?.data?.features?.[0];
      return {
        now: Date.now(),
        maps: state.mapCount,
        watches: state.watchCalls,
        activeWatches: state.activeWatches,
        probes: state.probeCalls.length,
        activeProbes: state.activeProbes,
        maxActiveProbes: state.maxActiveProbes,
        timestamp: publication?.location.timestamp,
        feature,
        camera: {
          center: map.getCenter().toArray(),
          zoom: map.getZoom(),
          bearing: map.getBearing(),
          pitch: map.getPitch(),
          padding: map.getPadding(),
        },
      };
    });
  const assertPoint = async (timestamp) => {
    await flush();
    await expect(button).toBeVisible();
    const state = await snapshot();
    assert.ok(state.feature, "Retained location disappeared from actual MapLibre source");
    closeTo(state.feature.geometry.coordinates[0], sample.longitude, 1e-9);
    closeTo(state.feature.geometry.coordinates[1], sample.latitude, 1e-9);
    assert.equal(state.timestamp, timestamp, "Stationary acquisition timestamp was rewritten");
    assert.equal(state.activeWatches, 1);
    assert.equal(state.maps, 1);
    const rendered = await page.evaluate(() => {
      const map = window.locationMap;
      const feature = map.getStyle().sources["current-location-source"].data.features[0];
      return map.queryRenderedFeatures(map.project(feature.geometry.coordinates), {
        layers: ["current-location-dot"],
      }).length;
    });
    assert.ok(rendered > 0, "Retained dot is not actually rendered");
    return state;
  };
  const pending = async (delay = healthMs) => {
    let ids = await page.evaluate(() => window.locationFixture.probeIds());
    if (!ids.length) {
      await advance(delay);
      ids = await page.evaluate(() => window.locationFixture.probeIds());
    }
    assert.equal(ids.length, 1, "Recovery must have exactly one native one-shot in flight");
    return ids[0];
  };
  const succeed = async (id, timestamp) => {
    await page.evaluate(
      ({ id, sample, timestamp }) => window.locationFixture.probeSuccess(id, sample, timestamp),
      { id, sample, timestamp },
    );
    await effects();
  };
  const capture = async (name) => {
    await page.clock.resume();
    await settled(page);
    await screenshot(name);
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 100));
  };
  await effects();
  await expect.poll(() => page.evaluate(() => window.locationFixture.activeWatches)).toBe(1);
  const originalTimestamp = await page.evaluate(() => Date.now());
  scene.recovery = {
    scenario: recovery,
    healthMs,
    timeoutMs,
    retryMs,
    originalTimestamp,
    samples: [],
  };
  if (recovery === "initial-timeout") {
    await check(
      "initial watch timeout and bounded probe timeout recover without reload",
      async () => {
        await expect(button).toHaveCount(0);
        await page.evaluate(() => window.locationFixture.error(3));
        const first = await pending(retryMs);
        const record = await page.evaluate(
          (id) => window.locationFixture.probeCalls.find((entry) => entry.id === id),
          first,
        );
        assert.deepEqual(record.options, {
          enableHighAccuracy: true,
          maximumAge: 0,
          timeout: timeoutMs,
        });
        await advance(timeoutMs);
        const timedOut = await page.evaluate(
          (id) => window.locationFixture.probeCalls.find((entry) => entry.id === id),
          first,
        );
        assert.equal(timedOut.outcome, "error-3");
        await expect(button).toHaveCount(0);
        const second = await pending(retryMs);
        await succeed(second, originalTimestamp);
        const state = await assertPoint(originalTimestamp);
        assert.equal(state.maxActiveProbes, 1);
        return { timedOut, recovered: state };
      },
    );
  } else {
    await page.evaluate(
      ({ sample, timestamp }) => window.locationFixture.fix(sample, "stationary", timestamp),
      { sample, timestamp: originalTimestamp },
    );
    await effects();
    await assertPoint(originalTimestamp);
  }
  const healthy = await snapshot();
  const savedCamera = healthy.camera;
  await check(
    "stationary fix survives 30 seconds and six minutes with unchanged old timestamps and one watch",
    async () => {
      for (let step = 0; step < 12; step++) {
        const id = await pending(healthMs);
        // Check retention before responding; a quiet watch and an old acquisition time are valid.
        const before = await assertPoint(originalTimestamp);
        assert.equal(
          before.watches,
          healthy.watches,
          "A healthy quiet watch was unnecessarily replaced",
        );
        await succeed(id, originalTimestamp);
        const state = await assertPoint(originalTimestamp);
        assert.equal(state.watches, healthy.watches);
        assert.deepEqual(
          state.camera,
          savedCamera,
          "Stationary health callback changed the camera",
        );
        scene.recovery.samples.push({
          elapsedMs: state.now - originalTimestamp,
          watches: state.watches,
          activeProbes: state.activeProbes,
          timestamp: state.timestamp,
        });
      }
      assert.ok(scene.recovery.samples.at(-1).elapsedMs >= 6 * 60_000);
      await capture("stationary-six-minutes");
      return scene.recovery.samples;
    },
  );
  await check("invalid watch samples retain the last known valid stationary position", async () => {
    for (const bad of [
      { ...sample, latitude: 91 },
      { ...sample, accuracy: -1 },
    ])
      await page.evaluate(
        ({ bad, timestamp }) => window.locationFixture.fix(bad, "invalid", timestamp),
        { bad, timestamp: originalTimestamp },
      );
    await page.evaluate(
      (sample) => window.locationFixture.fix(sample, "future-invalid", Date.now() + 10_000),
      sample,
    );
    await effects();
    const state = await assertPoint(originalTimestamp);
    assert.deepEqual(state.camera, savedCamera);
    await page.evaluate(
      ({ sample, timestamp }) => window.locationFixture.fix(sample, "stationary", timestamp),
      { sample, timestamp: originalTimestamp },
    );
    await effects();
    return state;
  });
  await check(
    "transient probe errors retain the dot/button and recover without replacing a healthy watch",
    async () => {
      const before = await snapshot();
      const id = await pending();
      await page.evaluate((id) => window.locationFixture.probeError(id, 2), id);
      await effects();
      await assertPoint(originalTimestamp);
      const retry = await pending(retryMs);
      await succeed(retry, originalTimestamp);
      const state = await assertPoint(originalTimestamp);
      assert.equal(state.watches, before.watches);
      assert.deepEqual(state.camera, savedCamera);
      return state;
    },
  );
  await check(
    "transient watch errors retain the dot/button while foreground probing recovers",
    async () => {
      await page.evaluate(() => window.locationFixture.error(2));
      await effects();
      await assertPoint(originalTimestamp);
      const id = await pending(retryMs);
      await succeed(id, originalTimestamp);
      await page.evaluate(
        ({ sample, timestamp }) => window.locationFixture.fix(sample, "recovered-watch", timestamp),
        { sample, timestamp: originalTimestamp },
      );
      await effects();
      const state = await assertPoint(originalTimestamp);
      assert.deepEqual(state.camera, savedCamera);
      assert.equal(state.maxActiveProbes, 1);
      return state;
    },
  );
  await check(
    "simulated document hiding pauses work and resumes retained memory with stale callbacks ignored",
    async () => {
      const staleProbe = await pending();
      const before = await snapshot();
      const staleWatch = before.watches;
      await page.evaluate(() => window.locationFixture.visibility(false));
      await effects();
      assert.equal((await snapshot()).activeWatches, 0);
      await advance(120_000);
      assert.equal(
        (await snapshot()).probes,
        before.probes,
        "Hidden page started another foreground probe",
      );
      await page.evaluate(
        ({ id, watch, value }) => {
          window.locationFixture.replayProbe(id, value);
          window.locationFixture.replayWatch(watch, value);
        },
        { id: staleProbe, watch: staleWatch, value: nextFix },
      );
      await effects();
      await page.evaluate(() => window.locationFixture.visibility(true));
      await effects();
      const resumed = await assertPoint(originalTimestamp);
      await page.evaluate(
        ({ id, watch, value }) => {
          window.locationFixture.replayProbe(id, value);
          window.locationFixture.replayWatch(watch, value);
        },
        { id: staleProbe, watch: staleWatch, value: nextFix },
      );
      await effects();
      await assertPoint(originalTimestamp);
      const live = await pending();
      await succeed(live, originalTimestamp);
      assert.deepEqual((await snapshot()).camera, savedCamera);
      return resumed;
    },
  );
  await check(
    "inactive retained tab cancels a held copy, pauses recovery and revisits without a new fix",
    async () => {
      await page.evaluate(() => {
        window.locationFixture.policyCopies = [];
        Object.defineProperty(navigator, "clipboard", {
          configurable: true,
          value: {
            writeText(value) {
              window.locationFixture.policyCopies.push({ value, type: window.event?.type });
              return Promise.resolve();
            },
          },
        });
      });
      await button.focus();
      await page.keyboard.down("Space");
      await advance(2200);
      await page.evaluate(() => window.locationFixture.setActive(false));
      await effects();
      await page.keyboard.up("Space");
      const paused = await snapshot();
      assert.equal(paused.activeWatches, 0);
      await advance(120_000);
      assert.equal((await snapshot()).probes, paused.probes);
      assert.equal(await page.evaluate(() => window.locationFixture.policyCopies.length), 0);
      await page.evaluate(() => window.locationFixture.setActive(true));
      await effects();
      const resumed = await assertPoint(originalTimestamp);
      const live = await pending();
      await succeed(live, originalTimestamp);
      await button.focus();
      await page.keyboard.down("Space");
      await advance(2200);
      await page.keyboard.up("Space");
      const copies = await page.evaluate(() => window.locationFixture.policyCopies);
      assert.equal(copies.length, 1);
      assert.equal(copies[0].value, `${sample.latitude.toFixed(6)} ${sample.longitude.toFixed(6)}`);
      assert.equal(copies[0].type, "keyup");
      assert.deepEqual((await snapshot()).camera, savedCamera);
      return { resumed, clipboardMode: "fixture-policy-only", completedCopies: copies.length };
    },
  );
  await check(
    "permission denial clears retained state and cannot be undone by old generations",
    async () => {
      const id = await pending();
      const watch = (await snapshot()).watches;
      await page.evaluate(() => window.locationFixture.permission("denied"));
      await effects();
      await expect(button).toHaveCount(0);
      assert.equal(await position(page), undefined);
      const count = (await snapshot()).probes;
      await advance(120_000);
      await page.evaluate(
        ({ id, watch, value }) => {
          window.locationFixture.replayProbe(id, value);
          window.locationFixture.replayWatch(watch, value);
        },
        { id, watch, value: sample },
      );
      await effects();
      assert.equal((await snapshot()).activeWatches, 0);
      assert.equal((await snapshot()).probes, count);
      assert.equal(await position(page), undefined);
      await expect(button).toHaveCount(0);
    },
  );
  await check("unavailable geolocation API clears memory after foreground re-entry", async () => {
    await page.evaluate(() => window.locationFixture.permission("granted"));
    await effects();
    await page.evaluate(
      ({ sample, timestamp }) => window.locationFixture.fix(sample, "authorized-again", timestamp),
      { sample, timestamp: originalTimestamp },
    );
    await effects();
    await assertPoint(originalTimestamp);
    await page.evaluate(() => window.locationFixture.setActive(false));
    await effects();
    await page.evaluate(() => {
      Object.defineProperty(navigator, "geolocation", { configurable: true, value: undefined });
      window.locationFixture.setActive(true);
    });
    await effects();
    await expect(button).toHaveCount(0);
    assert.equal(await position(page), undefined);
    assert.equal((await snapshot()).activeWatches, 0);
  });
  scene.recovery.final = await snapshot();
  scene.recovery.probeCalls = await page.evaluate(() => window.locationFixture.probeCalls);
  await check("foreground probes stay bounded and single-in-flight", async () => {
    assert.equal(scene.recovery.final.maxActiveProbes, 1);
    for (const call of scene.recovery.probeCalls)
      assert.deepEqual(call.options, {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: timeoutMs,
      });
    assert.ok(scene.recovery.probeCalls.length > 12 && scene.recovery.probeCalls.length < 40);
    return {
      calls: scene.recovery.probeCalls.length,
      maxActive: scene.recovery.final.maxActiveProbes,
    };
  });
  await page.clock.resume();
}

function circleFeatherModel(kind, theme) {
  const blue = kind === "blue";
  const spec = endpointDesign.markers[0];
  const base = blue ? design.baseBlue : spec.base;
  const center = base.map((v) => v + (255 - v) * (blue ? 0.1 : spec.lighten));
  const edge = base.map((v) =>
    blue && theme === "light" ? v + (255 - v) * 0.35 : v * (blue ? 0.7 : 1 - spec.darken),
  );
  return {
    kind,
    layer: blue ? "current-location-dot" : spec.layer,
    center,
    edge,
    border: blue
      ? [1, 1, 1].map(() => (theme === "dark" ? 255 : 83.1))
      : endpointDesign.outline[theme],
    core: blue ? design.gradientStart : spec.coreRadius,
    pureEnd: blue ? design.gradientEnd : spec.gradientEnd,
    nominal: blue ? design.nominalFillRadius : spec.fillRadius,
    outer: blue ? design.diameter / 2 : spec.diameter / 2,
    width: blue ? design.dotSprite.width : spec.spriteSize,
    halo: blue ? design.alphaFeather : spec.alphaFeather,
    pixelRatio: 4,
  };
}

function circleFeatherColor(x, y, model) {
  const radius = Math.hypot(x, y);
  if (radius >= model.outer + model.halo) return [0, 0, 0, 0];
  if (radius > model.outer)
    return [...model.border, 255 * (1 - (radius - model.outer) / model.halo)];
  if (radius <= model.pureEnd) {
    const t = Math.max(0, (radius - model.core) / (model.pureEnd - model.core));
    return [...model.center.map((v, i) => v + (model.edge[i] - v) * t), 255];
  }
  const t = Math.min(1, radius - model.pureEnd);
  return [...model.edge.map((v, i) => v + (model.border[i] - v) * t), 255];
}

function sampledCircleFeather(x, y, model, cache) {
  const texel = (ix, iy) => {
    const key = `${ix},${iy}`;
    if (cache.has(key)) return cache.get(key);
    const sum = [0, 0, 0];
    let alphaWeight = 0;
    for (let sy = 0; sy < 4; sy++)
      for (let sx = 0; sx < 4; sx++) {
        const color = circleFeatherColor(
          (ix + (sx + 0.5) / 4 - model.width / 2) / model.pixelRatio,
          (iy + (sy + 0.5) / 4 - model.width / 2) / model.pixelRatio,
          model,
        );
        if (!color[3]) continue;
        const weight = color[3] / 255;
        alphaWeight += weight;
        for (let i = 0; i < 3; i++) sum[i] += color[i] * weight;
      }
    const straight = alphaWeight
      ? [...sum.map((v) => Math.round(v / alphaWeight)), Math.round((255 * alphaWeight) / 16)]
      : [0, 0, 0, 0];
    // MapLibre's observed upload contract: premultiply each byte-quantized straight texel once,
    // before hardware bilinear filtering. Never interpolate straight RGB and premultiply later.
    const color = [
      ...straight.slice(0, 3).map((v) => Math.round((v * straight[3]) / 255)),
      straight[3],
    ];
    cache.set(key, color);
    return color;
  };
  const u = x * model.pixelRatio + model.width / 2 - 0.5;
  const v = y * model.pixelRatio + model.width / 2 - 0.5;
  const ix = Math.floor(u),
    iy = Math.floor(v),
    fx = u - ix,
    fy = v - iy;
  const a = texel(ix, iy),
    b = texel(ix + 1, iy),
    c = texel(ix, iy + 1),
    d = texel(ix + 1, iy + 1);
  return a.map(
    (_, i) => (a[i] * (1 - fx) + b[i] * fx) * (1 - fy) + (c[i] * (1 - fx) + d[i] * fx) * fy,
  );
}

async function featherCapture(page, model, backgroundRGB) {
  return page.evaluate(
    async ({ model, backgroundRGB }) => {
      const map = window.locationMap;
      const layer = map.getLayer(model.layer).serialize();
      const sourceFeature = map
        .getStyle()
        .sources[layer.source].data.features.find(
          (feature) => model.kind === "blue" || feature.properties.kind === "start",
        );
      const projected = map.project(sourceFeature.geometry.coordinates);
      // Rendered vector-tile geometry exposes the actual quantized shader anchor independently of
      // RGB fitting. Keep both anchors so phase/placement effects remain visible in the report.
      const rendered = map
        .queryRenderedFeatures({ layers: [model.layer] })
        .find((feature) => feature.geometry.type === "Point");
      if (!rendered) throw new Error("Feather target is not rendered by MapLibre");
      const point = map.project(rendered.geometry.coordinates);
      const canvas = map.getCanvas(),
        ratio = canvas.width / canvas.clientWidth;
      const copy = document.createElement("canvas");
      copy.width = copy.height = Math.ceil(32 * ratio);
      const ox = Math.round(point.x * ratio) - Math.ceil(16 * ratio),
        oy = Math.round(point.y * ratio) - Math.ceil(16 * ratio);
      const context = copy.getContext("2d", { willReadFrequently: true });
      const capture = () => {
        context.clearRect(0, 0, copy.width, copy.height);
        context.drawImage(canvas, ox, oy, copy.width, copy.height, 0, 0, copy.width, copy.height);
        return context.getImageData(0, 0, copy.width, copy.height);
      };
      let full, background;
      const render = () =>
        new Promise((resolve) => {
          map.once("render", resolve);
          map.triggerRepaint();
        });
      const visibility = map
        .getLayersOrder()
        .map((id) => ({ id, value: map.getLayoutProperty(id, "visibility") ?? "visible" }));
      const originalBackground = map.getPaintProperty("fixture-background", "background-color");
      try {
        // Isolate the target from geographic accuracy, headings, raw paths, labels and endpoints.
        // A contrasting, known background is required to interpret alpha rather than underlay RGB.
        for (const item of visibility)
          if (item.id !== "fixture-background" && item.id !== model.layer)
            map.setLayoutProperty(item.id, "visibility", "none");
        map.setPaintProperty(
          "fixture-background",
          "background-color",
          `rgb(${backgroundRGB.join(",")})`,
        );
        await render();
        full = capture();
        map.setLayoutProperty(model.layer, "visibility", "none");
        await render();
        background = capture();
      } finally {
        for (const item of visibility) map.setLayoutProperty(item.id, "visibility", item.value);
        map.setPaintProperty("fixture-background", "background-color", originalBackground);
        await render();
      }
      const sample = (dx, dy) => {
        const px = Math.floor((point.x + dx) * ratio),
          py = Math.floor((point.y + dy) * ratio);
        const x = (px + 0.5) / ratio - point.x,
          y = (py + 0.5) / ratio - point.y;
        const index = ((py - oy) * full.width + px - ox) * 4;
        return {
          x,
          y,
          radius: Math.hypot(x, y),
          pixel: `${px},${py}`,
          color: [...full.data.slice(index, index + 4)],
          backgroundColor: [...background.data.slice(index, index + 4)],
        };
      };
      const profile = [0, 30, 45, 60, 90, 135, 180, 225, 270, 315].flatMap((angle) =>
        [
          model.pureEnd - 0.5,
          model.pureEnd,
          model.nominal,
          model.pureEnd + 1,
          model.pureEnd + 1.5,
        ].map((radius) => ({
          angle,
          targetRadius: radius,
          ...sample(
            radius * Math.cos((angle * Math.PI) / 180),
            radius * Math.sin((angle * Math.PI) / 180),
          ),
        })),
      );
      const outer = [
        ["east", 1, 0],
        ["west", -1, 0],
        ["north", 0, -1],
        ["south", 0, 1],
      ].flatMap(([direction, dx, dy]) =>
        Array.from({ length: 4 * ratio + 1 }, (_, i) => ({
          direction,
          ...sample(dx * (model.outer - 2 + i / ratio), dy * (model.outer - 2 + i / ratio)),
        })),
      );
      const haloProfile = Array.from({ length: 36 }, (_, i) => i * 10).flatMap((angle) =>
        [-1, -0.5, 0, 0.25, 0.5, 0.75, 1, 1.5].map((offset) => ({
          angle,
          targetRadius: model.outer + offset,
          ...sample(
            (model.outer + offset) * Math.cos((angle * Math.PI) / 180),
            (model.outer + offset) * Math.sin((angle * Math.PI) / 180),
          ),
        })),
      );
      const sprite = map.getImage(layer.layout["icon-image"]);
      const alphas = [];
      const active = [],
        paddingAlphas = [],
        opaqueAlphas = [];
      let maxStraightHueError = 0,
        partialHaloPixels = 0;
      for (let y = 0; y < sprite.data.height; y++)
        for (let x = 0; x < sprite.data.width; x++) {
          const radius = Math.hypot(
            (x + 0.5 - sprite.data.width / 2) / sprite.pixelRatio,
            (y + 0.5 - sprite.data.height / 2) / sprite.pixelRatio,
          );
          if (radius >= model.pureEnd && radius <= model.pureEnd + 1)
            alphas.push(sprite.data.data[(y * sprite.data.width + x) * 4 + 3]);
          const index = (y * sprite.data.width + x) * 4;
          const a = sprite.data.data[index + 3];
          if (a > 0) active.push([x, y]);
          if (x < 4 || y < 4 || x >= sprite.data.width - 4 || y >= sprite.data.height - 4)
            paddingAlphas.push(a);
          if (radius < model.outer - 0.2) opaqueAlphas.push(a);
          if (radius >= model.outer + 0.2 && a > 0 && a < 255) {
            partialHaloPixels++;
            for (let i = 0; i < 3; i++)
              maxStraightHueError = Math.max(
                maxStraightHueError,
                Math.abs(sprite.data.data[index + i] - Math.round(model.border[i])),
              );
          }
        }
      const xs = active.map((p) => p[0]),
        ys = active.map((p) => p[1]);
      return {
        backgroundRGB,
        ratio,
        projected: { x: projected.x, y: projected.y },
        rendered: { x: point.x, y: point.y },
        anchorDelta: { x: point.x - projected.x, y: point.y - projected.y },
        physicalPhase: {
          x: (((point.x * ratio) % 1) + 1) % 1,
          y: (((point.y * ratio) % 1) + 1) % 1,
        },
        profile,
        outer,
        haloProfile,
        sprite: {
          width: sprite.data.width,
          height: sprite.data.height,
          pixelRatio: sprite.pixelRatio,
          bandPixels: alphas.length,
          bandMinAlpha: Math.min(...alphas),
          paddingMaxAlpha: Math.max(...paddingAlphas),
          opaqueInteriorMinAlpha: Math.min(...opaqueAlphas),
          alphaBounds: {
            left: Math.min(...xs),
            top: Math.min(...ys),
            width: Math.max(...xs) - Math.min(...xs) + 1,
            height: Math.max(...ys) - Math.min(...ys) + 1,
          },
          partialHaloPixels,
          maxStraightHueError,
        },
      };
    },
    { model, backgroundRGB },
  );
}

function assertFeatherCapture(measured, model, dpr) {
  closeTo(measured.ratio, dpr, 1e-9);
  assert.equal(measured.sprite.width, model.width);
  assert.equal(measured.sprite.height, model.width);
  assert.equal(measured.sprite.pixelRatio, 4);
  assert.ok(measured.sprite.bandPixels > 0);
  assert.equal(measured.sprite.bandMinAlpha, 255);
  assert.equal(measured.sprite.paddingMaxAlpha, 0);
  assert.equal(measured.sprite.opaqueInteriorMinAlpha, 255);
  assert.ok(measured.sprite.partialHaloPixels > 0);
  assert.equal(
    measured.sprite.maxStraightHueError,
    0,
    "Caller data must retain straight border RGB in partially transparent texels",
  );
  assert.deepEqual(measured.sprite.alphaBounds, {
    left: 4,
    top: 4,
    width: (model.outer + model.halo) * 8,
    height: (model.outer + model.halo) * 8,
  });
  const cache = new Map(),
    mixed = new Set();
  let maxSampledError = 0,
    maxContinuousError = 0;
  for (const point of [...measured.profile, ...measured.haloProfile]) {
    const filtered = sampledCircleFeather(point.x, point.y, model, cache);
    const rgba = circleFeatherColor(point.x, point.y, model);
    const expected = [
      ...filtered.slice(0, 3).map((v, i) => v + point.backgroundColor[i] * (1 - filtered[3] / 255)),
      255,
    ];
    const continuous = [
      ...rgba
        .slice(0, 3)
        .map((v, i) => (v * rgba[3]) / 255 + point.backgroundColor[i] * (1 - rgba[3] / 255)),
      255,
    ];
    point.expectedSpriteAlpha = filtered[3] / 255;
    point.expected = expected;
    point.continuous = continuous;
    assert.equal(point.color[3], 255);
    assert.deepEqual(
      point.backgroundColor,
      [...measured.backgroundRGB, 255],
      "Geographic underlays were not fully isolated",
    );
    for (let i = 0; i < 3; i++) {
      maxSampledError = Math.max(maxSampledError, Math.abs(point.color[i] - expected[i]));
      maxContinuousError = Math.max(maxContinuousError, Math.abs(point.color[i] - continuous[i]));
      closeTo(
        point.color[i],
        expected[i],
        3,
        `${model.kind} actual DPR ${dpr} RGBA feather at ${point.angle}deg`,
      );
    }
    if (point.radius > model.pureEnd + 0.1 && point.radius < model.pureEnd + 0.9)
      mixed.add(point.pixel);
  }
  assert.ok(mixed.size >= 2, "No actual opaque mixed pixels were sampled in the transition");
  const directions = { 0: "east", 90: "south", 180: "west", 270: "north" };
  const cardinal = [
    ...new Map(
      measured.profile
        .filter((point) => directions[point.angle])
        .map((point) => [
          `${directions[point.angle]}:${point.pixel}`,
          { ...point, direction: directions[point.angle] },
        ]),
    ).values(),
  ];
  const nominalFill = featherFillContours(cardinal, model.edge, model.border, model.nominal);
  closeTo(nominalFill.width, model.nominal * 2, 0.5, "Nominal fill at 50% color blend");
  closeTo(nominalFill.height, model.nominal * 2, 0.5, "Nominal fill at 50% color blend");
  const delta = model.border.map((value, i) => value - model.edge[i]);
  const norm = delta.reduce((sum, value) => sum + value ** 2, 0);
  const interior = [
    ...new Map(
      measured.profile
        .filter((p) => p.radius > model.pureEnd + 0.15 && p.radius < model.pureEnd + 0.85)
        .map((p) => [
          p.pixel,
          {
            radius: p.radius,
            blend:
              p.color
                .slice(0, 3)
                .reduce((sum, value, i) => sum + (value - model.edge[i]) * delta[i], 0) / norm,
          },
        ]),
    ).values(),
  ];
  const radialSpan =
    Math.max(...interior.map((p) => p.radius)) - Math.min(...interior.map((p) => p.radius));
  // A phase can expose several pixels at almost the same radius, especially at DPR 1. Report
  // that sampling limitation; do not interpret an ill-conditioned slope as changed geometry.
  const bandObservation = {
    distinctPixels: interior.length,
    radialSpan,
    underResolved: radialSpan < 0.25,
  };
  if (!bandObservation.underResolved) {
    const mr = interior.reduce((sum, p) => sum + p.radius, 0) / interior.length;
    const mb = interior.reduce((sum, p) => sum + p.blend, 0) / interior.length;
    const slope =
      interior.reduce((sum, p) => sum + (p.radius - mr) * (p.blend - mb), 0) /
      interior.reduce((sum, p) => sum + (p.radius - mr) ** 2, 0);
    const intercept = mb - slope * mr;
    Object.assign(bandObservation, {
      fittedStart: -intercept / slope,
      fittedEnd: (1 - intercept) / slope,
      fittedWidth: 1 / slope,
    });
  }
  return {
    maxSampledError,
    maxContinuousError,
    uniqueMixedPixels: mixed.size,
    nominalFill,
    bandObservation,
    nominalFillDiameter: model.nominal * 2,
    nominalBorder: model.outer - model.nominal,
    solidBorder: model.outer - model.pureEnd - 1,
  };
}

function assertOutwardPair(black, white, model) {
  closeTo(black.rendered.x, white.rendered.x, 1e-7);
  closeTo(black.rendered.y, white.rendered.y, 1e-7);
  const whites = new Map([...white.haloProfile, ...white.outer].map((p) => [p.pixel, p]));
  const blacks = new Map([...black.haloProfile, ...black.outer].map((p) => [p.pixel, p]));
  const decoded = new Map(),
    cache = new Map();
  let maxAlphaError = 0,
    maxPremultipliedHueError = 0,
    opaque = 0,
    clear = 0,
    partial = 0;
  for (const [pixel, point] of blacks) {
    const other = whites.get(pixel);
    assert.ok(other, "Background pairs lost their common physical pixel");
    assert.deepEqual(point.backgroundColor, [0, 0, 0, 255]);
    assert.deepEqual(other.backgroundColor, [255, 255, 255, 255]);
    const alpha =
      1 - point.color.slice(0, 3).reduce((sum, v, i) => sum + (other.color[i] - v) / 255, 0) / 3;
    const expected = sampledCircleFeather(point.x, point.y, model, cache)[3] / 255;
    maxAlphaError = Math.max(maxAlphaError, Math.abs(alpha - expected));
    closeTo(alpha, expected, 2 / 255, "Paired-background alpha must follow the outward-only ramp");
    if (point.radius <= model.outer - 0.3) {
      closeTo(alpha, 1, 2 / 255, "Old border must not fade inward");
      opaque++;
    }
    if (point.radius > model.outer + model.halo + 0.3) {
      for (let i = 0; i < 3; i++) {
        closeTo(point.color[i], 0, 1, "Halo exceeded its filtered footprint");
        closeTo(other.color[i], 255, 1, "Halo exceeded its filtered footprint");
      }
      clear++;
    }
    if (alpha > 0.05 && alpha < 0.95 && point.radius >= model.outer - 0.2) {
      partial++;
      for (let i = 0; i < 3; i++) {
        const error = Math.abs(point.color[i] - model.border[i] * alpha);
        maxPremultipliedHueError = Math.max(maxPremultipliedHueError, error);
        closeTo(
          point.color[i],
          model.border[i] * alpha,
          2,
          "Halo hue changed or RGB was double-premultiplied",
        );
      }
    }
    decoded.set(pixel, { ...point, alpha, expectedAlpha: expected });
  }
  assert.ok(opaque >= 4 && clear >= 4 && partial >= 2);
  const alpha50 = {};
  for (const direction of ["east", "west", "north", "south"]) {
    const axis = ["east", "west"].includes(direction) ? "x" : "y";
    const samples = [
      ...new Map(
        black.outer
          .filter((p) => p.direction === direction)
          .map((p) => [p.pixel, decoded.get(p.pixel)]),
      ).values(),
    ];
    const index = samples.findIndex(
      (p, i) => i > 0 && samples[i - 1].alpha >= 0.5 && p.alpha <= 0.5,
    );
    assert.ok(index > 0, "Outward halo has no alpha-50% contour");
    const a = samples[index - 1],
      b = samples[index];
    alpha50[direction] = a[axis] + ((b[axis] - a[axis]) * (a.alpha - 0.5)) / (a.alpha - b.alpha);
  }
  alpha50.width = alpha50.east - alpha50.west;
  alpha50.height = alpha50.south - alpha50.north;
  const opaqueShape = { width: alpha50.width - model.halo, height: alpha50.height - model.halo };
  for (const axis of ["width", "height"]) {
    closeTo(
      alpha50[axis],
      2 * model.outer + model.halo,
      0.75,
      "Alpha midpoint lies half a pixel outside the old opaque edge",
    );
    closeTo(opaqueShape[axis], model.outer * 2, 0.75, "Opaque diameter must remain unchanged");
    closeTo(
      (opaqueShape[axis] - black.metrics.nominalFill[axis]) / 2,
      3,
      0.5,
      "Nominal border must not include the halo",
    );
    closeTo(
      black.metrics.nominalFill[axis],
      white.metrics.nominalFill[axis],
      1e-6,
      "Opaque inner colors changed with background",
    );
  }
  const ramp = [...decoded.values()].filter(
    (p) => p.radius > model.outer + 0.15 && p.radius < model.outer + 0.85,
  );
  const radialSpan =
    Math.max(...ramp.map((p) => p.radius)) - Math.min(...ramp.map((p) => p.radius));
  const alphaRamp = { radialSpan, underResolved: radialSpan < 0.25 };
  if (!alphaRamp.underResolved) {
    const mr = ramp.reduce((sum, p) => sum + p.radius, 0) / ramp.length;
    const ma = ramp.reduce((sum, p) => sum + p.alpha, 0) / ramp.length;
    const slope =
      ramp.reduce((sum, p) => sum + (p.radius - mr) * (p.alpha - ma), 0) /
      ramp.reduce((sum, p) => sum + (p.radius - mr) ** 2, 0);
    const intercept = ma - slope * mr;
    const start = (1 - intercept) / slope,
      end = -intercept / slope;
    closeTo(start, model.outer, 0.15, "Fitted alpha-one radius moved inward");
    closeTo(end, model.outer + model.halo, 0.15, "Fitted alpha-zero radius changed");
    Object.assign(alphaRamp, { start, end, width: end - start });
  }
  return {
    maxAlphaError,
    maxPremultipliedHueError,
    opaquePixels: opaque,
    clearPixels: clear,
    partialPixels: partial,
    alpha50,
    opaqueShape,
    faintDiameter: 2 * (model.outer + model.halo),
    alphaRamp,
    alphaProfile: [...decoded.values()].filter(
      (p) => p.radius >= model.outer - 0.3 && p.radius <= model.outer + model.halo + 0.3,
    ),
  };
}

async function featherAcceptance({ page, check, scene, screenshot, dpr }) {
  await emit(page, { ...fix, accuracy: 0, heading: null });
  scene.feather = { dpr, phases: [] };
  for (const theme of ["light", "dark"]) {
    await emit(page, { ...fix, accuracy: 0, heading: null }, "visual-renewal");
    await switchTheme(page, theme);
    if (theme === "dark")
      await check(
        `DPR ${dpr} theme/style replacement clears and restores alpha images`,
        async () => {
          const before = await retainedState(page, true);
          const cleared = await page.evaluate(
            (style) => {
              const map = window.locationMap;
              const ids = map.listImages();
              map.setStyle(style, { diff: false });
              return ids.every((id) => !map.hasImage(id));
            },
            providerStyle(theme, true),
          );
          assert.equal(cleared, true);
          await settled(page);
          assert.deepEqual(await retainedState(page), before);
          return { imagesCleared: cleared, order: await layerOrder(page) };
        },
      );
    for (const phase of [
      { x: 0, y: 0 },
      { x: 0.25, y: 0.375 },
      { x: 0.5, y: 0.5 },
    ])
      await check(
        `DPR ${dpr} ${theme} combined gradients at CSS phase ${phase.x},${phase.y}`,
        async () => {
          const record = { theme, phase, circles: [] };
          scene.feather.phases.push(record);
          for (const kind of ["blue", "start"]) {
            await emit(page, { ...fix, accuracy: 0, heading: null }, "visual-renewal");
            const model = circleFeatherModel(kind, theme);
            await page.evaluate(
              ({ model, phase }) => {
                const map = window.locationMap;
                const layer = map.getLayer(model.layer);
                const feature = map
                  .getStyle()
                  .sources[layer.source].data.features.find(
                    (f) => model.kind === "blue" || f.properties.kind === "start",
                  );
                map.jumpTo({
                  center: feature.geometry.coordinates,
                  zoom: 16,
                  pitch: 0,
                  bearing: 0,
                  padding: { left: phase.x * 2, top: phase.y * 2, right: 0, bottom: 0 },
                });
              },
              { model, phase },
            );
            await settled(page);
            const upload =
              phase.x === 0.5
                ? "updateImage"
                : theme === "dark"
                  ? "style-restored addImage"
                  : "initial addImage";
            if (phase.x === 0.5) {
              await page.evaluate((id) => {
                const map = window.locationMap;
                const imageId = map.getLayoutProperty(id, "icon-image");
                const image = map.getImage(imageId);
                map.updateImage(imageId, {
                  width: image.data.width,
                  height: image.data.height,
                  data: new Uint8Array(image.data.data),
                });
              }, model.layer);
              await settled(page);
            }
            const result = { kind, upload, backgrounds: [] };
            record.circles.push(result);
            for (const background of [
              [0, 0, 0],
              [255, 255, 255],
            ]) {
              const measured = await featherCapture(page, model, background);
              result.backgrounds.push(measured);
              measured.metrics = assertFeatherCapture(measured, model, dpr);
            }
            result.paired = assertOutwardPair(result.backgrounds[0], result.backgrounds[1], model);
          }
          await screenshot(`feather-${theme}-${phase.x}-${phase.y}`);
          return record;
        },
      );
  }
  await check(
    "END rounded-square bitmap matches the outward-feather golden and independent model",
    async () => {
      const spec = endpointDesign.markers.find((marker) => marker.kind === "finish");
      const modelDigest = createHash("sha256")
        .update(finishSpriteModel(spec, endpointDesign.outline.dark))
        .digest("hex");
      assert.equal(modelDigest, endpointDesign.finishBitmapSha256);
      const digest = await page.evaluate(async () => {
        const map = window.locationMap;
        const image = map.getImage(
          map.getLayoutProperty("private-workout-route-finish", "icon-image"),
        );
        const hash = await crypto.subtle.digest("SHA-256", image.data.data);
        return [...new Uint8Array(hash)].map((v) => v.toString(16).padStart(2, "0")).join("");
      });
      assert.equal(digest, modelDigest);
      return { sha256: digest, modelSha256: modelDigest };
    },
  );
}

async function visualSmoke({ page, button, check, scene, screenshot, dpr }) {
  const poll = (expression, timeout = 5000) =>
    expect.poll(() => page.evaluate(expression), { timeout, intervals: [100, 200] }).toBe(true);
  await check("visual bootstrap: focused MapPage sources, layers and images", async () => {
    await poll(() => {
      const map = window.locationMap;
      if (!map?.getLayer("fixture-provider-labels") || !map.getLayer("current-location-dot"))
        return false;
      for (const id of ["private-workout-route-start", "private-workout-route-finish"]) {
        const layer = map.getLayer(id);
        if (!layer || !map.hasImage(map.getLayoutProperty(id, "icon-image"))) return false;
        if ((map.getStyle().sources[layer.source]?.data?.features?.length ?? 0) < 2) return false;
      }
      return window.locationFixture.activeWatches === 1;
    }, 8000);
    return { focusedRoute: true };
  });
  if (!scene.checks.at(-1).passed) return;
  await check("visual known fix: actual WebGL and all three rendered markers", async () => {
    await page.evaluate(
      (value) => {
        window.locationFixture.fix(value, "visual-smoke");
        window.locationMap.jumpTo({
          center: [-105.245, 39.96],
          zoom: 10,
          pitch: 0,
          bearing: 0,
          padding: 0,
        });
      },
      { ...fix, accuracy: 0, heading: null },
    );
    await poll(() => {
      const map = window.locationMap;
      const ids = [
        "private-workout-route-start",
        "private-workout-route-finish",
        "current-location-dot",
      ];
      if (!ids.every((id) => map.getLayer(id))) return false;
      const rendered = new Set(
        map.queryRenderedFeatures({ layers: ids }).map((feature) => feature.layer.id),
      );
      return ids.every((id) => rendered.has(id));
    });
    await expect(button).toBeVisible({ timeout: 1000 });
    return page.evaluate((dpr) => {
      const state = window.locationFixture,
        map = window.locationMap,
        canvas = map.getCanvas();
      const gl = canvas.getContext("webgl2");
      if (!gl || !gl.drawingBufferWidth || !gl.drawingBufferHeight)
        throw new Error("No actual WebGL drawing buffer");
      if (Math.abs(canvas.width / canvas.clientWidth - dpr) > 1e-6)
        throw new Error("Unexpected canvas DPR");
      state.visualIdentity = { map, overlay: state.overlayIdentity, canvas };
      return {
        webgl: gl.getParameter(gl.VERSION),
        dpr,
        buffer: [gl.drawingBufferWidth, gl.drawingBufferHeight],
      };
    }, dpr);
  });
  if (!scene.checks.at(-1).passed) return;
  scene.visual = { themes: [] };
  for (const theme of ["light", "dark"]) {
    await check(
      `visual ${theme}: images, layer order, retained map/watch and screenshot`,
      async () => {
        await page.evaluate((theme) => {
          const state = window.locationFixture;
          state.visualTarget = theme;
          if (state.theme !== theme) state.setTheme(theme);
        }, theme);
        await poll(() => {
          const map = window.locationMap,
            state = window.locationFixture;
          const ids = [
            "private-workout-route-start",
            "private-workout-route-finish",
            "current-location-dot",
          ];
          if (!ids.every((id) => map.getLayer(id))) return false;
          if (
            map.getLayoutProperty("current-location-dot", "icon-image") !==
            `current-location-dot-${state.theme}-image`
          )
            return false;
          if (document.documentElement.dataset.theme !== state.theme) return false;
          const target = state.visualTarget;
          if (
            state.theme !== target ||
            map.getPaintProperty("fixture-background", "background-color") !==
              (target === "dark" ? "#12251c" : "#e1e9df")
          )
            return false;
          const rendered = new Set(
            map.queryRenderedFeatures({ layers: ids }).map((feature) => feature.layer.id),
          );
          return ids.every((id) => rendered.has(id));
        });
        await expect(button).toBeVisible({ timeout: 1000 });
        const state = await page.evaluate(() => {
          const state = window.locationFixture,
            map = window.locationMap;
          const image = (layer) => {
            const id = map.getLayoutProperty(layer, "icon-image"),
              sprite = map.getImage(id);
            return {
              id,
              width: sprite?.data.width,
              height: sprite?.data.height,
              pixelRatio: sprite?.pixelRatio,
            };
          };
          const heading = map.getImage("current-location-heading-image");
          return {
            sameMap: state.visualIdentity.map === map,
            sameOverlay: state.visualIdentity.overlay === state.overlayIdentity,
            sameCanvas: state.visualIdentity.canvas === map.getCanvas(),
            maps: state.mapCount,
            overlays: state.overlayCount,
            watches: state.watchCalls,
            activeWatches: state.activeWatches,
            cleared: state.clearCalls,
            positionCount: map.getStyle().sources["current-location-source"].data.features.length,
            blue: image("current-location-dot"),
            start: image("private-workout-route-start"),
            end: image("private-workout-route-finish"),
            heading: {
              width: heading?.data.width,
              height: heading?.data.height,
              pixelRatio: heading?.pixelRatio,
            },
          };
        });
        assert.equal(state.sameMap && state.sameOverlay && state.sameCanvas, true);
        assert.equal(state.maps, 1);
        assert.equal(state.overlays, 1);
        assert.equal(state.watches, 1);
        assert.equal(state.activeWatches, 1);
        assert.equal(state.cleared, 0);
        assert.equal(state.positionCount, 1);
        assert.equal(state.blue.id, `current-location-dot-${theme}-image`);
        for (const [kind, width] of [
          ["blue", 112],
          ["start", 112],
          ["end", 104],
        ]) {
          assert.equal(state[kind].width, width);
          assert.equal(state[kind].height, width);
          assert.equal(state[kind].pixelRatio, 4);
        }
        assert.deepEqual(state.heading, design.headingSprite);
        const order = await layerOrder(page);
        await screenshot(`visual-${theme}`);
        scene.visual.themes.push(theme);
        return { ...state, order };
      },
    );
    if (!scene.checks.at(-1).passed) return;
  }
}

function sceneId({
  theme,
  width,
  mode = "granted",
  empty = false,
  reduced = false,
  recovery,
  feather,
  dpr = 2,
  visual = false,
}) {
  if (visual) return `visual-${width === 440 ? "phone" : "desktop"}-dpr${dpr}`;
  if (feather) return `feather-dpr-${dpr}`;
  if (recovery) return `${width}-${theme}-recovery-${recovery}`;
  return `${width}-${theme}-${empty ? "empty" : mode}${reduced ? "-reduced" : ""}`;
}

async function clipboardAcceptance({
  context,
  page,
  button,
  check,
  scene,
  screenshot,
  touch,
  theme,
}) {
  const savedCamera = await camera(page);
  const savedFix = await page.evaluate(
    () => window.locationFixture.publications.findLast((entry) => entry.location)?.location,
  );
  const capabilities = await page.evaluate(() => ({
    write: typeof navigator.clipboard?.writeText === "function",
    read: typeof navigator.clipboard?.readText === "function",
  }));
  const native = capabilities.write;
  let nativeReadBack = native && capabilities.read;
  let permissionFallback;
  if (nativeReadBack) {
    try {
      await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
    } catch (error) {
      nativeReadBack = false;
      permissionFallback = error.name;
    }
  }
  const report = (scene.clipboard = {
    mode: native ? (nativeReadBack ? "native" : "native-write-only") : "fixture",
    capabilities,
    nativeReadBack,
    permissionFallback,
    cases: [],
  });
  await page.bringToFront();
  await page.evaluate((native) => {
    const state = window.locationFixture;
    const descriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    const original = navigator.clipboard;
    const writeNative = original?.writeText?.bind(original);
    const readNative = original?.readText?.bind(original);
    const probe = (state.clipboardProbe = {
      writes: [],
      events: [],
      rejections: [],
      failure: null,
      scenario: "setup",
      readNative,
    });
    const types = [
      "pointerdown",
      "pointermove",
      "pointerup",
      "pointercancel",
      "touchstart",
      "touchmove",
      "touchend",
      "touchcancel",
      "keydown",
      "keyup",
      "click",
      "blur",
    ];
    const describeEvent = (event) => ({
      type: event.type,
      trusted: event.isTrusted,
      key: event.key,
      repeat: event.repeat,
      pointerType: event.pointerType,
      pointerId: event.pointerId,
      clientX: event.clientX,
      clientY: event.clientY,
      targetIsButton:
        event.target instanceof Element && !!event.target.closest(".map-current-location-button"),
      time: performance.now(),
      scenario: probe.scenario,
    });
    const observe = (event) => {
      if (
        !(event.target instanceof Element) ||
        (!event.target.closest(".map-current-location-button") &&
          !probe.scenario.startsWith("pointer-outside"))
      )
        return;
      probe.events.push(describeEvent(event));
    };
    const rejection = (event) => probe.rejections.push({ name: event.reason?.name ?? "Error" });
    types.forEach((type) => document.addEventListener(type, observe, true));
    window.addEventListener("unhandledrejection", rejection);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText(value) {
          const record = {
            value,
            time: performance.now(),
            active: navigator.userActivation?.isActive ?? false,
            dispatchType: window.event?.type,
            dispatchTrusted: window.event?.isTrusted ?? false,
            // Window-capture release handlers can write before the document observer runs.
            event: window.event ? describeEvent(window.event) : probe.events.at(-1),
            scenario: probe.scenario,
            outcome: "pending",
          };
          probe.writes.push(record);
          if (probe.failure === "throw") {
            record.outcome = "threw";
            throw new DOMException("Fixture clipboard failure", "NotAllowedError");
          }
          let result;
          try {
            result =
              probe.failure === "reject"
                ? Promise.reject(new DOMException("Fixture clipboard failure", "NotAllowedError"))
                : native
                  ? writeNative(value)
                  : Promise.resolve();
          } catch (error) {
            record.outcome = "threw";
            record.errorName = error.name;
            throw error;
          }
          return result.then(
            () => {
              record.outcome = "fulfilled";
            },
            (error) => {
              record.outcome = "rejected";
              record.errorName = error.name;
              throw error;
            },
          );
        },
      },
    });
    state.restoreClipboard = () => {
      types.forEach((type) => document.removeEventListener(type, observe, true));
      window.removeEventListener("unhandledrejection", rejection);
      if (descriptor) Object.defineProperty(navigator, "clipboard", descriptor);
      else delete navigator.clipboard;
    };
  }, native);
  const session = await context.newCDPSession(page);
  let pointerDown = false;
  let nativeMouse = false;
  let point;
  let heldKey;
  const down = async ({ edge = false, cdpMouse = false } = {}) => {
    const box = await button.boundingBox();
    assert.ok(box, "Location control is unavailable for trusted input");
    point = { x: edge ? box.x + box.width - 2 : box.x + box.width / 2, y: box.y + box.height / 2 };
    nativeMouse = cdpMouse;
    if (touch)
      await session.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ ...point, id: 7 }],
      });
    else if (nativeMouse)
      await session.send("Input.dispatchMouseEvent", {
        type: "mousePressed",
        ...point,
        button: "left",
        buttons: 1,
        clickCount: 1,
      });
    else {
      await page.mouse.move(point.x, point.y);
      await page.mouse.down();
    }
    pointerDown = true;
    return {
      point: { ...point },
      bounds: { left: box.x, right: box.x + box.width, top: box.y, bottom: box.y + box.height },
    };
  };
  const move = async (next) => {
    if (touch)
      await session.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ ...next, id: 7 }],
      });
    else if (nativeMouse)
      await session.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...next, buttons: 1 });
    else await page.mouse.move(next.x, next.y);
    point = next;
  };
  const up = async (release = point) => {
    if (!pointerDown) return;
    if (touch)
      await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    else if (nativeMouse)
      await session.send("Input.dispatchMouseEvent", {
        type: "mouseReleased",
        ...release,
        button: "left",
        buttons: 0,
        clickCount: 1,
      });
    else await page.mouse.up();
    pointerDown = false;
  };
  const cancel = async () => {
    if (!pointerDown) return;
    if (touch)
      await session.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
    else {
      await page.keyboard.press("Tab");
      await move({ x: point.x - 80, y: point.y + 80 });
      await up();
    }
    pointerDown = false;
  };
  const snapshot = async () => ({
    camera: await camera(page),
    ...(await page.evaluate(() => ({
      cameraCalls: window.locationFixture.cameraCalls.length,
      headingRequests: window.locationFixture.headingRequests.length,
      writes: window.locationFixture.clipboardProbe.writes.length,
    }))),
  });
  const prepare = async (scenario, failure = null) => {
    await cancel();
    if (heldKey) {
      await page.keyboard.up(heldKey);
      heldKey = undefined;
    }
    await page.evaluate(
      ({ scenario, failure, value }) => {
        const probe = window.locationFixture.clipboardProbe;
        probe.scenario = scenario;
        probe.failure = failure;
        window.locationMap.stop();
        window.locationMap.jumpTo({
          center: [value.longitude - 0.025, value.latitude - 0.015],
          zoom: 12,
          bearing: 31,
          pitch: 40,
          padding: { left: 60, right: 10, top: 20, bottom: 5 },
        });
      },
      { scenario, failure, value: clipboardFix },
    );
    await settled(page);
    await button.focus();
    return snapshot();
  };
  const idle = async (before, copied = false) => {
    const after = await snapshot();
    assert.deepEqual(
      after.camera,
      before.camera,
      "Hold unexpectedly changed the actual map camera",
    );
    assert.equal(after.cameraCalls, before.cameraCalls, "Hold invoked recenter or zoom");
    assert.equal(
      after.headingRequests,
      before.headingRequests,
      "Hold requested compass permission",
    );
    if (!copied)
      assert.equal(
        after.writes,
        before.writes,
        "Clipboard was written before release or after cancellation",
      );
  };
  const holdUntil = async (duration, type) => {
    const elapsed = await page.evaluate((type) => {
      const probe = window.locationFixture.clipboardProbe;
      const start = probe.events.find(
        (event) => event.scenario === probe.scenario && event.type === type,
      );
      if (!start?.trusted) throw new Error("Hold did not start with a trusted browser event");
      return performance.now() - start.time;
    }, type);
    if (elapsed < duration) await page.waitForTimeout(duration - elapsed);
  };
  const copied = async (before, value, release, outcome = "fulfilled") => {
    await expect
      .poll(() =>
        page.evaluate(
          (offset) =>
            window.locationFixture.clipboardProbe.writes
              .slice(offset)
              .map((entry) => entry.outcome),
          before.writes,
        ),
      )
      .toEqual([outcome]);
    const measurement = await page.evaluate((offset) => {
      const probe = window.locationFixture.clipboardProbe;
      return {
        write: probe.writes[offset],
        events: probe.events.filter((event) => event.scenario === probe.scenario),
        rejections: probe.rejections,
      };
    }, before.writes);
    const expected = `${value.latitude.toFixed(6)} ${value.longitude.toFixed(6)}`;
    assert.equal(measurement.write.value, expected);
    assert.match(measurement.write.value, /^-?\d+\.\d{6} -?\d+\.\d{6}$/);
    assert.equal(
      measurement.write.active,
      true,
      "Clipboard call lost transient browser user activation",
    );
    assert.equal(
      measurement.write.dispatchTrusted,
      true,
      "Clipboard call escaped trusted release dispatch",
    );
    const releases = release === "pointer" ? ["pointerup", "touchend"] : ["keyup"];
    assert.ok(
      releases.includes(measurement.write.dispatchType),
      "Clipboard call did not occur inside pointer/keyboard release",
    );
    assert.ok(releases.includes(measurement.write.event?.type));
    assert.equal(measurement.write.event.trusted, true);
    const started = measurement.events.find(
      (event) => event.type === (release === "pointer" ? "pointerdown" : "keydown"),
    );
    measurement.heldMs = measurement.write.event.time - started.time;
    assert.ok(measurement.heldMs >= 2000, "Completed hold lasted less than two seconds");
    if (nativeReadBack && outcome === "fulfilled") {
      measurement.nativeReadBackMatches = await page.evaluate(
        (expected) =>
          window.locationFixture.clipboardProbe.readNative().then((text) => text === expected),
        expected,
      );
      assert.equal(
        measurement.nativeReadBackMatches,
        true,
        "Native clipboard did not contain the released fix",
      );
    }
    await page.waitForTimeout(100);
    await idle(before, true);
    assert.equal(
      (await snapshot()).writes,
      before.writes + 1,
      "Release compatibility click wrote twice",
    );
    assert.deepEqual(
      measurement.rejections,
      [],
      "Clipboard failure escaped the application rejection handler",
    );
    return measurement;
  };
  const recentered = async (before) => {
    await settled(page);
    const after = await snapshot();
    assert.equal(after.writes, before.writes, "Short independent gesture copied a location");
    assert.equal(after.cameraCalls, before.cameraCalls + 1);
    assert.equal(
      after.headingRequests,
      before.headingRequests + 1,
      "Short activation did not exercise compass permission ownership",
    );
    closeTo(after.camera.zoom, 15, 1e-8);
    for (const key of ["bearing", "pitch"]) closeTo(after.camera[key], before.camera[key], 1e-8);
    const center = await page.evaluate(() => {
      const map = window.locationMap;
      const feature = map.getStyle().sources["current-location-source"].data.features[0];
      const p = map.project(feature.geometry.coordinates);
      return {
        x: p.x - map.getCanvas().clientWidth / 2,
        y: p.y - map.getCanvas().clientHeight / 2,
      };
    });
    closeTo(center.x, 0, 0.1);
    closeTo(center.y, 0, 0.1);
    return after;
  };
  try {
    await emit(page, { ...fix, accuracy: 0 });
    for (const mode of touch ? ["move"] : ["move", "release-only"])
      await check(
        `trusted ${touch ? "touch" : "mouse"} hold released outside within 8px cancels (${mode})`,
        async () => {
          const scenario = `pointer-outside-${mode}`;
          const before = await prepare(scenario);
          const press = await down({ edge: true, cdpMouse: mode === "release-only" });
          const outside = { x: press.bounds.right + 2, y: press.point.y };
          const measurement = { name: scenario, press, outside };
          report.cases.push(measurement);
          const capture = () =>
            page.evaluate(() => {
              const probe = window.locationFixture.clipboardProbe;
              const start = probe.events.find(
                (event) => event.scenario === probe.scenario && event.type === "pointerdown",
              );
              const button = document.querySelector(".map-current-location-button");
              return {
                pointerId: start?.pointerId,
                active: !!start && button.hasPointerCapture(start.pointerId),
              };
            });
          try {
            measurement.captureAtStart = await capture();
            assert.equal(
              measurement.captureAtStart.active,
              true,
              "Near-edge press did not own pointer capture",
            );
            await holdUntil(2150, "pointerdown");
            await idle(before);
            if (mode === "move") await move(outside);
            measurement.captureBeforeRelease = await capture();
          } finally {
            // CDP mouseReleased changes the final coordinates without injecting mouseMoved. Touch
            // requires touchMove first because CDP touchEnd carries an empty touch-point list.
            await up(outside);
          }
          await page.waitForTimeout(100);
          await idle(before);
          measurement.events = await page.evaluate(() => {
            const probe = window.locationFixture.clipboardProbe;
            return probe.events.filter((event) => event.scenario === probe.scenario);
          });
          const start = measurement.events.find((event) => event.type === "pointerdown");
          const end = measurement.events.find(
            (event) => event.type === "pointerup" && event.pointerId === start?.pointerId,
          );
          assert.ok(
            start?.trusted && end?.trusted,
            "Outside release was not a trusted pointer gesture",
          );
          assert.ok(start.clientX < press.bounds.right && start.clientX >= press.bounds.left);
          assert.ok(
            end.clientX > press.bounds.right,
            "Pointer was not physically outside the button at release",
          );
          closeTo(end.clientX, outside.x, 0.75, "Outside release clientX");
          closeTo(end.clientY, outside.y, 0.75, "Outside release clientY");
          measurement.displacement = Math.hypot(
            end.clientX - start.clientX,
            end.clientY - start.clientY,
          );
          measurement.heldMs = end.time - start.time;
          measurement.movesDelivered = measurement.events.filter(
            (event) =>
              event.type === "pointermove" && event.time >= start.time && event.time <= end.time,
          ).length;
          assert.ok(
            measurement.displacement > 0 && measurement.displacement < 8,
            "Outside release accidentally exercised the 8px movement threshold",
          );
          assert.ok(measurement.heldMs >= 2000);
          if (mode === "release-only") {
            assert.equal(
              measurement.movesDelivered,
              0,
              "Release-only test unexpectedly sent a pointermove",
            );
            assert.equal(measurement.captureBeforeRelease.active, true);
            assert.equal(
              end.targetIsButton,
              true,
              "Pointer capture did not retarget the outside release onto the button",
            );
          }
          return measurement;
        },
      );
    await check(
      "trusted valid hold after outside releases copies the latest fix without camera or compass activation",
      async () => {
        const before = await prepare("pointer-latest");
        await down();
        try {
          await page.waitForTimeout(100);
          await emit(page, clipboardFix);
          await holdUntil(2150, "pointerdown");
          await idle(before);
        } finally {
          await up();
        }
        const measurement = await copied(before, clipboardFix, "pointer");
        measurement.compatibilityClicks = measurement.events.filter(
          (event) => event.type === "click" && event.trusted,
        ).length;
        if (!touch)
          assert.ok(
            measurement.compatibilityClicks > 0,
            "Mouse release did not exercise its native compatibility click",
          );
        report.cases.push({ name: "pointer-latest", ...measurement });
        await screenshot("clipboard-held-release");
        return measurement;
      },
    );
    await check(
      "subthreshold trusted pointer release still recenters and the independent gesture is not suppressed",
      async () => {
        const before = await prepare("pointer-short");
        await down();
        try {
          await page.waitForTimeout(700);
          await idle(before);
        } finally {
          await up();
        }
        const after = await recentered(before);
        const events = await page.evaluate(() =>
          window.locationFixture.clipboardProbe.events.filter(
            (event) => event.scenario === "pointer-short",
          ),
        );
        const start = events.find((event) => event.type === "pointerdown");
        const end = events.find((event) => event.type === "pointerup");
        assert.ok(start?.trusted && end?.trusted);
        const heldMs = end.time - start.time;
        assert.ok(heldMs >= 600 && heldMs < 2000);
        report.cases.push({ name: "pointer-short", heldMs, after });
        return { heldMs, after };
      },
    );
    await check(
      "trusted cancellation of a completed location hold copies nothing and leaves the control reusable",
      async () => {
        const before = await prepare("pointer-cancel");
        await down();
        try {
          await holdUntil(2150, "pointerdown");
          await idle(before);
        } finally {
          await cancel();
        }
        await page.waitForTimeout(100);
        await idle(before);
        const events = await page.evaluate(() =>
          window.locationFixture.clipboardProbe.events.filter(
            (event) => event.scenario === "pointer-cancel",
          ),
        );
        assert.ok(
          events.some(
            (event) =>
              event.trusted &&
              (touch
                ? event.type === "pointercancel" || event.type === "touchcancel"
                : event.type === "blur"),
          ),
          "No trusted cancellation event reached the location control",
        );
        const retry = await prepare("pointer-after-cancel");
        await down();
        try {
          await page.waitForTimeout(80);
        } finally {
          await up();
        }
        const afterRetry = await recentered(retry);
        report.cases.push({ name: "pointer-cancel", events, afterRetry });
        return { events, afterRetry };
      },
    );
    await emit(page, paddedClipboardFix);
    for (const key of ["Space", "Enter"])
      await check(
        `trusted held ${key} copies on key release${key === "Enter" ? " and handles clipboard failure" : " with fixed-six trailing zeroes"}`,
        async () => {
          const failure = key === "Enter" ? (theme === "light" ? "reject" : "throw") : null;
          const before = await prepare(`key-${key}`, failure);
          await page.keyboard.down(key);
          heldKey = key;
          try {
            await page.waitForTimeout(500);
            await page.keyboard.down(key);
            await holdUntil(2150, "keydown");
            await idle(before);
          } finally {
            await page.keyboard.up(key);
            heldKey = undefined;
          }
          const measurement = await copied(
            before,
            paddedClipboardFix,
            "key",
            failure === "throw" ? "threw" : failure === "reject" ? "rejected" : "fulfilled",
          );
          assert.equal(measurement.write.event.key, key === "Space" ? " " : "Enter");
          assert.ok(
            measurement.events.some((event) => event.type === "keydown" && event.repeat),
            "Held-key repeat path was not exercised",
          );
          await page.waitForTimeout(100);
          assert.deepEqual(
            await page.evaluate(() => window.locationFixture.clipboardProbe.rejections),
            [],
          );
          report.cases.push({ name: `key-${key}`, failure, ...measurement });
          return measurement;
        },
      );
    await check("independent short Enter works after a failed long copy", async () => {
      const before = await prepare("key-after-failure");
      await page.keyboard.down("Enter");
      heldKey = "Enter";
      try {
        await page.waitForTimeout(120);
        await idle(before);
      } finally {
        await page.keyboard.up("Enter");
        heldKey = undefined;
      }
      const after = await recentered(before);
      report.cases.push({ name: "key-after-failure", after });
      return after;
    });
  } finally {
    await cancel();
    if (heldKey) await page.keyboard.up(heldKey);
    report.observations = await page.evaluate(() => {
      const probe = window.locationFixture.clipboardProbe;
      return { writes: probe.writes, events: probe.events, rejections: probe.rejections };
    });
    await page.evaluate(() => window.locationFixture.restoreClipboard());
    await session?.detach();
    try {
      if (savedFix) await emit(page, savedFix);
    } finally {
      await page.evaluate((saved) => {
        window.locationMap.stop();
        window.locationMap.jumpTo(saved);
      }, savedCamera);
      await settled(page);
    }
  }
}

async function runScene({
  theme,
  width,
  height,
  mode = "granted",
  empty = false,
  reduced = false,
  recovery,
  feather = false,
  dpr = 2,
  visual = false,
}) {
  const id = sceneId({ theme, width, mode, empty, reduced, recovery, feather, dpr, visual });
  const scene = {
    id,
    theme,
    viewport: { width, height },
    mode,
    empty,
    reduced,
    recovery,
    dpr,
    checks: [],
    screenshots: [],
  };
  results.scenes.push(scene);
  const context = await browser.newContext({
    viewport: { width, height },
    hasTouch: width === 440,
    deviceScaleFactor: dpr,
    reducedMotion: reduced ? "reduce" : "no-preference",
    serviceWorkers: "block",
  });
  if (visual) ownedContexts.add(context);
  const page = await context.newPage();
  if (visual) {
    page.setDefaultTimeout(5000);
    page.setDefaultNavigationTimeout(12000);
  }
  const errors = [],
    consoleErrors = [],
    networkViolations = [];
  let requestCount = 0;
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    const text = message.text();
    if (coordinateLiterals.some((value) => text.includes(value)))
      networkViolations.push("Coordinates appeared in browser console");
    if (message.type() === "error") consoleErrors.push(text);
  });
  const clipboardDeep =
    mode === "granted" && !empty && !reduced && !recovery && !feather && !visual;
  await page.addInitScript(initGeolocation, {
    mode,
    observeCompass: clipboardDeep,
    recovery: !!recovery,
  });
  const selection = empty
    ? {
        ...fixture.selection,
        workouts: [],
        bounds: null,
        coverageBounds: null,
        routeTileUrl: null,
        coverageTileUrl: null,
      }
    : fixture.selection;
  const check = async (name, action) => {
    const started = Date.now();
    try {
      const measurements = await action();
      scene.checks.push({
        name,
        passed: true,
        ...(measurements === undefined ? {} : { measurements }),
      });
    } catch (error) {
      scene.checks.push({ name, passed: false, error: String(error.message) });
    } finally {
      const fixtureState = await page
        .evaluate(() => {
          const state = window.locationFixture;
          const publication = state.publications.at(-1);
          return {
            fixAgeMs: state.lastFix ? Date.now() - state.lastFix.timestamp : null,
            publicationHasFix: !!publication?.location,
            publishedFixAgeMs: publication?.location
              ? Date.now() - publication.location.timestamp
              : null,
            activeWatches: state.activeWatches,
            activeProbes: state.activeProbes,
            probeCalls: state.probeCalls.length,
            watchStarts: state.watchCalls,
            oneShotCalls: state.getCalls,
            renderedPositions:
              window.locationMap?.getStyle()?.sources["current-location-source"]?.data?.features
                ?.length ?? 0,
            visualRenewals: state.fixes.filter((entry) => entry.reason === "visual-renewal").length,
          };
        })
        .catch(() => null);
      Object.assign(scene.checks.at(-1), { durationMs: Date.now() - started, fixtureState });
    }
  };
  const screenshot = async (name) => {
    const filename = `${id}-${name}.png`;
    await page.screenshot({
      path: path.join(output, filename),
      ...(visual ? { timeout: 4000 } : {}),
    });
    scene.screenshots.push(filename);
  };
  await context.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    requestCount++;
    if (url.origin !== origin) {
      networkViolations.push("Unexpected request outside the intercepted fixture origin");
      return route.abort("blockedbyclient");
    }
    if (coordinateLiterals.some((value) => `${req.url()} ${req.postData() ?? ""}`.includes(value)))
      networkViolations.push("Coordinates appeared in a network request");
    if (url.pathname === "/api/maps" && req.method() === "POST")
      return route.fulfill({ json: selection });
    if (url.pathname.startsWith("/api/maps/") && req.method() === "DELETE")
      return route.fulfill({ status: 204 });
    if (req.method() !== "GET") {
      networkViolations.push("Unexpected fixture API method");
      return route.fulfill({ status: 400 });
    }
    if (url.pathname.endsWith("/route/points"))
      return route.fulfill({ json: fixture.rawRoutePoints });
    if (url.pathname.endsWith(".pbf")) return route.fulfill({ status: 204 });
    if (url.pathname.startsWith("/provider/"))
      return route.fulfill({
        json: providerStyle(url.pathname.includes("-dark") ? "dark" : "light"),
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
    if (url.pathname.startsWith("/assets/")) {
      const name = path.basename(url.pathname);
      return route.fulfill({
        contentType: name.endsWith(".css") ? "text/css" : "font/woff2",
        body: styles.includes(name)
          ? css[styles.indexOf(name)]
          : await readFile(path.join(root, "dist/assets", name)),
      });
    }
    if (url.pathname !== "/") {
      networkViolations.push("Unexpected fixture endpoint");
      return route.fulfill({ status: 404 });
    }
    return route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html data-theme="${theme}"><head><meta name="viewport" content="width=device-width,initial-scale=1">${styles.map((name) => `<link rel="stylesheet" href="/assets/${name}">`).join("")}<link rel="stylesheet" href="/maplibre.css"></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>`,
    });
  });
  try {
    await page.goto(
      `${origin}/?theme=${theme}${empty ? "" : `&workoutId=${fixture.selection.workouts[0].id}`}${recovery ? `&recovery=${recovery}` : ""}`,
      visual ? { waitUntil: "domcontentloaded", timeout: 12000 } : undefined,
    );
    if (visual) {
      await visualSmoke({
        page,
        button: page.getByRole("button", { name: "Center on current location", exact: true }),
        check,
        scene,
        screenshot,
        dpr,
      });
      return;
    }
    await page.evaluate(() => document.fonts.ready);
    await expect
      .poll(() =>
        page.evaluate(() => Boolean(window.locationMap?.getLayer("fixture-provider-labels"))),
      )
      .toBe(true);
    await settled(page);
    const button = page.getByRole("button", { name: "Center on current location", exact: true });
    await check("actual WebGL drawing buffer", async () => {
      const measurement = await page.evaluate(() => {
        const canvas = window.locationMap.getCanvas();
        const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
        return {
          webgl: Boolean(gl?.getParameter(gl.VERSION)),
          width: gl?.drawingBufferWidth,
          height: gl?.drawingBufferHeight,
          preserved: gl?.getContextAttributes().preserveDrawingBuffer,
        };
      });
      assert.equal(measurement.webgl, true);
      assert.equal(measurement.preserved, true);
      assert.ok(measurement.width > 0 && measurement.height > 0);
      return measurement;
    });
    if (feather) {
      await featherAcceptance({ page, check, scene, screenshot, dpr });
      return;
    }
    if (recovery) {
      await recoveryAcceptance({ page, button, check, scene, screenshot, recovery });
      return;
    }
    if (mode !== "granted") {
      await check(`${mode} omits button and rendered overlay`, async () => {
        await expect(button).toHaveCount(0);
        assert.equal(await page.evaluate(() => window.locationFixture.watchCalls), 0);
        const feature = await position(page);
        assert.equal(feature, undefined);
        const rendered = await page.evaluate(
          (layers) =>
            window.locationMap.queryRenderedFeatures({
              layers: layers.filter((id) => window.locationMap.getLayer(id)),
            }).length,
          locationLayers,
        );
        assert.equal(rendered, 0);
      });
      await screenshot("unavailable");
      return;
    }
    await expect.poll(() => page.evaluate(() => window.locationFixture.activeWatches)).toBe(1);
    const beforeFix = await camera(page);
    await check("first fix publishes immediately without route-data auto camera", async () => {
      const start = await page.evaluate((value) => window.locationFixture.fix(value), fix);
      await expect(button).toBeVisible();
      const measurement = await page.evaluate((start) => {
        const publication = window.locationFixture.publications.find(
          (entry) => entry.location && entry.time >= start,
        );
        return {
          firstPublishMs: publication.time - start,
          watchCalls: window.locationFixture.watchCalls,
          activeWatches: window.locationFixture.activeWatches,
        };
      }, start);
      assert.ok(measurement.firstPublishMs < 250);
      assert.equal(measurement.watchCalls, 1);
      assert.equal(measurement.activeWatches, 1);
      if (!empty) assert.deepEqual(await camera(page), beforeFix);
      return measurement;
    });
    await check("44px controls with 24px and 8px gaps", async () => {
      const geometry = await page
        .locator(".map-circular-controls .map-circle-button")
        .evaluateAll((nodes) =>
          nodes.map((node) => {
            const rect = node.getBoundingClientRect();
            return {
              label: node.getAttribute("aria-label"),
              width: rect.width,
              height: rect.height,
              left: rect.left,
              top: rect.top,
              bottom: rect.bottom,
            };
          }),
        );
      const zoom = geometry.find((node) => node.label === "Zoom out");
      const location = geometry.find((node) => node.label === "Center on current location");
      const hold = geometry.find((node) => node.label === "Hold to isolate selected route");
      assert.ok(geometry.every((node) => node.width === 44 && node.height === 44));
      closeTo(location.top - zoom.bottom, 24, 0.01);
      closeTo(location.left, zoom.left, 0.01);
      if (!empty) {
        assert.ok(hold, "Focused route must expose the hold control");
        closeTo(hold.top - location.bottom, 8, 0.01);
      }
      return geometry;
    });
    await check(
      empty
        ? "location remains available with empty selection"
        : "recenter uses canvas center and smooth 350ms camera",
      async () => {
        await page.evaluate((value) => {
          const map = window.locationMap;
          map.jumpTo({
            center: [value.longitude - 0.025, value.latitude - 0.015],
            zoom: 13,
            bearing: 27,
            pitch: 45,
            padding: { left: 80, right: 12, top: 30, bottom: 10 },
          });
          const state = window.locationFixture;
          state.recenterFrames = [];
          state.recenterStart = performance.now();
          state.recenterListener = () => {
            const p = map.project([value.longitude, value.latitude]);
            state.recenterFrames.push({
              time: performance.now() - state.recenterStart,
              x: p.x,
              y: p.y,
              moving: map.isMoving(),
            });
          };
          map.on("render", state.recenterListener);
        }, fix);
        const before = await camera(page);
        await button.click();
        await settled(page);
        const after = await camera(page);
        const measurement = await page.evaluate((value) => {
          const map = window.locationMap,
            state = window.locationFixture;
          map.off("render", state.recenterListener);
          const p = map.project([value.longitude, value.latitude]);
          return {
            point: { x: p.x, y: p.y },
            canvas: { width: map.getCanvas().clientWidth, height: map.getCanvas().clientHeight },
            frames: state.recenterFrames,
            call: state.cameraCalls.at(-1).options,
          };
        }, fix);
        closeTo(measurement.point.x, measurement.canvas.width / 2, 0.1);
        closeTo(measurement.point.y, measurement.canvas.height / 2, 0.1);
        for (const key of ["zoom", "bearing", "pitch"]) closeTo(after[key], before[key], 1e-8);
        assert.equal(measurement.call.duration, 350);
        assert.deepEqual(measurement.call.padding, { top: 0, right: 0, bottom: 0, left: 0 });
        if (!reduced) {
          const distances = measurement.frames.map((frame) => ({
            ...frame,
            distance: Math.hypot(
              frame.x - measurement.canvas.width / 2,
              frame.y - measurement.canvas.height / 2,
            ),
          }));
          assert.ok(
            distances.some(
              (frame) =>
                frame.moving && frame.distance > 2 && frame.distance < distances[0].distance - 2,
            ),
            "No actual intermediate camera frame rendered",
          );
        }
        return { before, after, ...measurement };
      },
    );
    await screenshot("recenter");

    const restoreCamera = await camera(page);
    let latestFix = fix;
    scene.recenterZooms = [];
    try {
      for (const requestedZoom of [9.5, 12, 12.0001, 14.713, 15])
        await check(`recenter at actual activation zoom ${requestedZoom}`, async () => {
          const value = latestFix;
          const measurement = { requestedZoom };
          scene.recenterZooms.push(measurement);
          try {
            await page.evaluate(
              ({ value, zoom }) => {
                const map = window.locationMap;
                map.stop();
                map.jumpTo({
                  center: [value.longitude - 0.025, value.latitude - 0.015],
                  zoom,
                  bearing: 27,
                  pitch: 45,
                  padding: { left: 80, right: 12, top: 30, bottom: 10 },
                });
              },
              { value, zoom: requestedZoom },
            );
            await settled(page);
            const before = await camera(page);
            await page.evaluate((value) => {
              const map = window.locationMap;
              const button = document.querySelector(".map-current-location-button");
              const state = window.locationFixture;
              const capture = (state.zoomRecenter = {
                frames: [],
                callIndex: state.cameraCalls.length,
                activation: undefined,
                ended: undefined,
              });
              capture.onClick = () => {
                capture.activation = { time: performance.now(), zoom: map.getZoom() };
              };
              capture.onRender = () => {
                const p = map.project([value.longitude, value.latitude]);
                capture.frames.push({
                  time: performance.now(),
                  point: { x: p.x, y: p.y },
                  center: map.getCenter().toArray(),
                  zoom: map.getZoom(),
                  bearing: map.getBearing(),
                  pitch: map.getPitch(),
                  moving: map.isMoving(),
                });
              };
              capture.onEnd = () => {
                capture.ended = performance.now();
              };
              button.addEventListener("click", capture.onClick, { capture: true, once: true });
              map.on("render", capture.onRender);
              map.on("moveend", capture.onEnd);
            }, value);
            await button.click();
            await settled(page);
            const after = await camera(page);
            Object.assign(
              measurement,
              await page.evaluate((value) => {
                const map = window.locationMap,
                  state = window.locationFixture;
                const capture = state.zoomRecenter;
                const p = map.project([value.longitude, value.latitude]);
                return {
                  activation: capture.activation,
                  calls: state.cameraCalls.slice(capture.callIndex),
                  callCount: state.cameraCalls.length,
                  ended: capture.ended,
                  frames: capture.frames,
                  point: { x: p.x, y: p.y },
                  canvas: {
                    width: map.getCanvas().clientWidth,
                    height: map.getCanvas().clientHeight,
                  },
                  renderedDot: map.queryRenderedFeatures(p, { layers: ["current-location-dot"] })
                    .length,
                };
              }, value),
              { before, after },
            );
            const activationZoom = measurement.activation.zoom;
            closeTo(activationZoom, requestedZoom, 1e-10, "Unrounded activation zoom");
            assert.equal(activationZoom <= 12, requestedZoom <= 12);
            assert.equal(measurement.calls.length, 1, "Activation must issue exactly one easeTo");
            const call = measurement.calls[0];
            const shouldZoom = activationZoom <= 12;
            const expectedZoom = shouldZoom ? 15 : activationZoom;
            measurement.shouldZoom = shouldZoom;
            measurement.expectedZoom = expectedZoom;
            assert.equal(
              call.hasZoom,
              shouldZoom,
              "Only activation zoom <= 12 may include a zoom field",
            );
            if (shouldZoom) assert.equal(call.options.zoom, 15);
            else assert.equal(Object.hasOwn(call.options, "zoom"), false);
            assert.equal(call.options.duration, 350);
            assert.deepEqual(call.options.center, [value.longitude, value.latitude]);
            assert.deepEqual(call.options.padding, { top: 0, right: 0, bottom: 0, left: 0 });
            closeTo(after.zoom, expectedZoom, 1e-8, "Final recenter zoom");
            for (const key of ["bearing", "pitch"]) closeTo(after[key], before[key], 1e-8, key);
            closeTo(measurement.point.x, measurement.canvas.width / 2, 0.1, "Dot canvas center x");
            closeTo(measurement.point.y, measurement.canvas.height / 2, 0.1, "Dot canvas center y");
            assert.ok(
              measurement.renderedDot > 0,
              "Actual MapLibre dot is not rendered at canvas center",
            );
            const dot = await pixels(page, { radius: 20 });
            measurement.dot = dot;
            assert.ok(dot.border, "Centered dot border is absent from the WebGL drawing buffer");
            closeTo((dot.border.left + dot.border.right) / 2, 0, 0.5, "Rendered dot center x");
            closeTo((dot.border.top + dot.border.bottom) / 2, 0, 0.5, "Rendered dot center y");
            const frames = measurement.frames.filter((frame) => frame.time >= call.time);
            assert.ok(frames.length > 0, "Recenter produced no rendered frames");
            for (const frame of frames) {
              closeTo(frame.bearing, before.bearing, 1e-8, "Frame bearing");
              closeTo(frame.pitch, before.pitch, 1e-8, "Frame pitch");
              if (!shouldZoom)
                closeTo(frame.zoom, activationZoom, 1e-8, "Above-threshold frame zoom");
            }
            const intermediate = frames.filter(
              (frame) =>
                frame.moving &&
                Math.hypot(frame.center[0] - before.center[0], frame.center[1] - before.center[1]) >
                  1e-5 &&
                Math.hypot(frame.center[0] - value.longitude, frame.center[1] - value.latitude) >
                  1e-5,
            );
            measurement.durationMs = measurement.ended - call.time;
            if (!reduced) {
              assert.ok(intermediate.length > 0, "350ms recenter has no intermediate rendered pan");
              if (shouldZoom)
                assert.ok(
                  intermediate.some(
                    (frame) => frame.zoom > activationZoom + 0.05 && frame.zoom < 15 - 0.05,
                  ),
                  "Low-zoom recenter did not render pan and zoom simultaneously",
                );
              assert.ok(
                measurement.durationMs >= 300 && measurement.durationMs < 800,
                `350ms recenter completed in ${measurement.durationMs}ms`,
              );
            } else
              assert.equal(intermediate.length, 0, "Reduced-motion recenter unexpectedly animated");
            await screenshot(`recenter-from-${requestedZoom}`);
            latestFix = value === fix ? nextFix : fix;
            await emit(page, latestFix);
            measurement.afterFreshFix = await camera(page);
            assert.deepEqual(
              measurement.afterFreshFix,
              after,
              "Fresh fix followed or zoomed after recenter",
            );
            assert.equal(
              await page.evaluate(() => window.locationFixture.cameraCalls.length),
              measurement.callCount,
              "Fresh fix issued a camera command",
            );
            return measurement;
          } finally {
            await page.evaluate(() => {
              const capture = window.locationFixture.zoomRecenter;
              if (!capture) return;
              document
                .querySelector(".map-current-location-button")
                ?.removeEventListener("click", capture.onClick, true);
              window.locationMap.off("render", capture.onRender);
              window.locationMap.off("moveend", capture.onEnd);
            });
          }
        });
    } finally {
      try {
        if (latestFix !== fix) await emit(page, fix);
      } finally {
        await page.evaluate((saved) => {
          window.locationMap.stop();
          window.locationMap.jumpTo(saved);
        }, restoreCamera);
        await settled(page);
      }
    }
    if (empty) return;

    await check(
      "user pan is retained across a fresh fix without zoom, bearing or pitch changes",
      async () => {
        const before = await camera(page);
        const box = await page.locator(".maplibregl-canvas").boundingBox();
        const start = { x: box.x + box.width * 0.55, y: box.y + box.height * 0.65 };
        await page.mouse.move(start.x, start.y);
        await page.mouse.down();
        await page.mouse.move(start.x + 70, start.y + 30, { steps: 8 });
        await page.mouse.up();
        await settled(page);
        const panned = await camera(page);
        assert.notDeepEqual(panned.center, before.center);
        for (const key of ["zoom", "bearing", "pitch"]) closeTo(panned[key], before[key], 1e-8);
        await emit(page, { ...nextFix, accuracy: 0, heading: 15 });
        assert.deepEqual(await camera(page), panned);
        return { before, panned, afterFix: await camera(page) };
      },
    );

    await emit(page, { ...fix, accuracy: 0, heading: 0 });
    await page.evaluate(
      (value) =>
        window.locationMap.jumpTo({
          center: [value.longitude, value.latitude],
          zoom: 16,
          pitch: 0,
          bearing: 0,
          padding: 0,
        }),
      fix,
    );
    await settled(page);
    await check(
      "theme roundtrip preserves map, overlay, watch, fresh fix, heading and camera with correct pixels",
      async () => {
        const before = await retainedState(page, true);
        assert.equal(before.active, 1);
        assert.equal(before.sameMap, true);
        assert.equal(before.sameOverlay, true);
        const original = await pixels(page, { radius: 55 });
        scene.themeRoundtrip = { before, original, switches: [] };
        const originalGradient = assertDot(original, theme);
        scene.themeRoundtrip.originalGradient = originalGradient;
        const alternate = theme === "light" ? "dark" : "light";
        for (const target of [alternate, theme]) {
          const retainedBefore = await renewVisualFix(page, before);
          await switchTheme(page, target);
          const state = await retainedState(page);
          assert.deepEqual(state, retainedBefore);
          const measured = await pixels(page, { radius: 55 });
          const measurement = {
            target,
            retainedBefore,
            state,
            pixels: measured,
            order: await layerOrder(page),
          };
          scene.themeRoundtrip.switches.push(measurement);
          measurement.gradient = assertDot(measured, target);
          if (target === alternate) measurement.cone = compareCones(original, measured);
          else {
            for (const group of ["fill", "border", "core"])
              for (const dimension of ["width", "height"])
                closeTo(measured[group][dimension], original[group][dimension], 0.5);
            measured.radial.forEach((sample, index) =>
              sample.color.forEach((channel, i) =>
                closeTo(channel, original.radial[index].color[i], 2),
              ),
            );
          }
          await screenshot(`theme-roundtrip-${target}`);
        }
        return {
          before,
          switches: scene.themeRoundtrip.switches.map(
            ({ target, state, order, gradient, cone }) => ({
              target,
              state,
              order,
              gradient,
              cone,
            }),
          ),
        };
      },
    );

    await check(
      "theme change and image-clearing style replacement restore approved design and ordering",
      async () => {
        const before = await retainedState(page, true);
        const alternate = theme === "light" ? "dark" : "light";
        scene.styleReplacement = [];
        try {
          for (const target of [alternate, theme]) {
            const retainedBeforeTheme = await renewVisualFix(page, before);
            await switchTheme(page, target);
            assert.deepEqual(await retainedState(page), retainedBeforeTheme);
            const retainedBeforeReplacement = await renewVisualFix(page, before);
            const replacement = await page.evaluate(
              (style) => {
                const map = window.locationMap,
                  state = window.locationFixture;
                const previous = map.style;
                const imageIds = map
                  .listImages()
                  .filter((id) => id.startsWith("current-location-"));
                const generation = state.styleLoads.length;
                state.replacedStyle = previous;
                map.setStyle(style, { diff: false });
                return {
                  imageIds,
                  generation,
                  newStyle: map.style !== previous,
                  immediatelyCleared: imageIds.every((id) => !map.hasImage(id)),
                };
              },
              providerStyle(target, true),
            );
            assert.ok(
              replacement.imageIds.length >= 2,
              "Dot and heading sprites must exist before replacement",
            );
            assert.equal(replacement.newStyle, true);
            await expect
              .poll(() =>
                page.evaluate(
                  (generation) => window.locationFixture.styleLoads.length > generation,
                  replacement.generation,
                ),
              )
              .toBe(true);
            await settled(page);
            const observed = await page.evaluate(
              ({ generation, imageIds }) => ({
                imagesAtLoad: window.locationFixture.styleLoads[generation].images,
                restored: imageIds.every((id) => window.locationMap.hasImage(id)),
              }),
              replacement,
            );
            assert.ok(
              replacement.immediatelyCleared || observed.imagesAtLoad.length === 0,
              "Replacement did not exercise lost image resources",
            );
            assert.equal(observed.restored, true);
            assert.deepEqual(await retainedState(page), retainedBeforeReplacement);
            const measured = await pixels(page, { radius: 55 });
            const measurement = {
              target,
              retainedBeforeTheme,
              retainedBeforeReplacement,
              replacement,
              observed,
              pixels: measured,
              order: await layerOrder(page),
            };
            scene.styleReplacement.push(measurement);
            measurement.gradient = assertDot(measured, target);
            if (scene.styleReplacement.length === 2)
              measurement.cone = compareCones(scene.styleReplacement[0].pixels, measured);
            await screenshot(`style-replacement-${target}`);
          }
        } finally {
          await switchTheme(page, theme);
        }
        return scene.styleReplacement.map(
          ({ target, replacement, observed, order, gradient, cone }) => ({
            target,
            replacement,
            observed,
            order,
            gradient,
            cone,
          }),
        );
      },
    );

    if (clipboardDeep) await endpointAcceptance({ page, check, scene, screenshot, theme });
    await emit(page, { ...fix, accuracy: 0 });
    await check(
      "dot gradient has 4px core, 16px fill and 3px border with fixed 22px viewport diameter",
      async () => {
        const measurements = [];
        for (const view of [
          { zoom: 14, pitch: 0 },
          { zoom: 14, pitch: 60 },
          { zoom: 18, pitch: 0 },
          { zoom: 18, pitch: 60 },
        ]) {
          await emit(page, { ...fix, accuracy: 0 }, "visual-renewal");
          await page.evaluate(
            ({ value, view }) =>
              window.locationMap.jumpTo({
                center: [value.longitude, value.latitude],
                bearing: 35,
                padding: 0,
                ...view,
              }),
            { value: fix, view },
          );
          await settled(page);
          const measured = await pixels(page, { radius: 20 });
          measurements.push({ view, ...measured });
          scene.dotPixels = measurements;
          measurements.at(-1).gradient = assertDot(measured, theme);
          await screenshot(`dot-z${view.zoom}-pitch${view.pitch}`);
        }
        const layer = await page.evaluate(() =>
          window.locationMap.getLayer("current-location-dot").serialize(),
        );
        assert.equal(layer.type, "symbol");
        assert.equal(layer.layout["icon-pitch-alignment"], "viewport");
        assert.equal(layer.layout["icon-rotation-alignment"], "viewport");
        assert.equal(layer.layout["icon-size"] ?? 1, 1);
        scene.dotSprite = await spriteMetadata(page, "current-location-dot");
        assert.deepEqual(scene.dotSprite, design.dotSprite);
        for (const measured of measurements) {
          closeTo(measured.border.width, measurements[0].border.width, 0.5);
          closeTo(measured.border.height, measurements[0].border.height, 0.5);
        }
        return measurements;
      },
    );

    await page.evaluate(
      (value) =>
        window.locationMap.jumpTo({
          center: [value.longitude, value.latitude],
          zoom: 14,
          bearing: 0,
          pitch: 0,
        }),
      fix,
    );
    await emit(page, fix);
    await check(
      "accuracy geographic 25% fill, perspective, 11px threshold and 10km cap",
      async () => {
        const flat = await pixels(page, { accuracy: true });
        scene.accuracyPixels = { flat };
        const alphaSample = flat.east[1].color;
        for (let channel = 0; channel < 3; channel++)
          closeTo(
            alphaSample[channel],
            flat.background[channel] * 0.75 + [38, 132, 255][channel] * 0.25,
            3,
          );
        closeTo(flat.changed.width, flat.changed.height, 2);
        await screenshot("accuracy-flat");
        await emit(page, fix, "visual-renewal");
        await page.evaluate(() => window.locationMap.jumpTo({ pitch: 60 }));
        await settled(page);
        const pitched = await pixels(page, { accuracy: true });
        scene.accuracyPixels.pitched = pitched;
        assert.ok(
          pitched.changed.height < flat.changed.height * 0.7,
          "Geographic accuracy fill did not foreshorten with pitch",
        );
        await screenshot("accuracy-pitch60");
        const thresholds = [];
        scene.accuracyPixels.thresholds = thresholds;
        for (const target of [design.accuracyThreshold - 0.2, design.accuracyThreshold + 0.2]) {
          await emit(page, fix, "visual-renewal");
          const measurement = await page.evaluate((target) => {
            const map = window.locationMap;
            map.jumpTo({ pitch: 0, zoom: 12 });
            const ring =
              map.getStyle().sources["current-location-accuracy-source"].data.features[0].geometry
                .coordinates[0];
            const center = map.project(
              map.getStyle().sources["current-location-source"].data.features[0].geometry
                .coordinates,
            );
            const radius = Math.max(
              ...ring.map((p) => {
                const edge = map.project(p);
                return Math.hypot(edge.x - center.x, edge.y - center.y);
              }),
            );
            map.jumpTo({ zoom: map.getZoom() + Math.log2(target / radius) });
            const projectedCenter = map.project(
              map.getStyle().sources["current-location-source"].data.features[0].geometry
                .coordinates,
            );
            return {
              target,
              projectedRadius: Math.max(
                ...ring.map((p) => {
                  const edge = map.project(p);
                  return Math.hypot(edge.x - projectedCenter.x, edge.y - projectedCenter.y);
                }),
              ),
              visibility: map.getLayoutProperty("current-location-accuracy", "visibility"),
            };
          }, target);
          await settled(page);
          closeTo(measurement.projectedRadius, target, 0.01);
          assert.equal(
            measurement.visibility,
            target <= design.accuracyThreshold ? "none" : "visible",
          );
          thresholds.push(measurement);
        }
        await emit(page, { ...fix, accuracy: 1_000_000 });
        const maximum = await page.evaluate((value) => {
          const ring =
            window.locationMap.getStyle().sources["current-location-accuracy-source"].data
              .features[0].geometry.coordinates[0];
          const rad = Math.PI / 180;
          const distances = ring.map(([longitude, latitude]) => {
            const a =
              Math.sin(((latitude - value.latitude) * rad) / 2) ** 2 +
              Math.cos(latitude * rad) *
                Math.cos(value.latitude * rad) *
                Math.sin(((longitude - value.longitude) * rad) / 2) ** 2;
            return 2 * 6371008.8 * Math.asin(Math.sqrt(a));
          });
          return {
            minimum: Math.min(...distances),
            maximum: Math.max(...distances),
            points: ring.length,
          };
        }, fix);
        assert.ok(maximum.minimum > 9999 && maximum.maximum <= 10000.01);
        return { flat, pitched, thresholds, radiusMeters: maximum };
      },
    );

    await page.evaluate(
      (value) =>
        window.locationMap.jumpTo({
          center: [value.longitude, value.latitude],
          zoom: 16,
          pitch: 0,
          bearing: 0,
        }),
      fix,
    );
    await emit(page, { ...fix, accuracy: 0, heading: 0 });
    await check("heading actual 40px gradient is map-aligned and foreshortens", async () => {
      const north = await pixels(page, { radius: 55, headingOnly: true });
      const contrast = (sample, background) =>
        Math.hypot(...sample.slice(0, 3).map((value, index) => value - background[index]));
      const strengths = north.north.map((sample) => contrast(sample.color, north.background));
      scene.headingPixels = { north, strengths };
      assert.ok(
        strengths[0] > strengths[1] && strengths[1] > strengths[2] && strengths[2] > strengths[3],
      );
      assert.ok(strengths[0] > 30 && strengths.at(-1) < 3);
      const cone = coneSamples(north);
      scene.headingPixels.cone = cone;
      for (const sample of cone) closeTo(sample.alpha, headingAlpha(sample), 0.025);
      const neck = north.neck.map((sample) => ({
        ...sample,
        contrast: contrast(sample.color, north.background),
      }));
      scene.headingPixels.neck = neck;
      const inside = neck.filter(
        (sample) => Math.abs(sample.x) >= 6.5 && Math.abs(sample.x) <= 7.5,
      );
      const outside = neck.filter((sample) => Math.abs(sample.x) >= 11.5);
      assert.ok(
        inside.length >= 2 && inside.every((sample) => sample.contrast > 5),
        "Truncated cone has no 16px neck at the 22px border",
      );
      assert.ok(
        outside.length >= 2 && outside.every((sample) => sample.contrast < 3),
        "Cone neck is wider than the approved recipe",
      );
      for (const sample of neck.filter((sample) => sample.radius > design.diameter / 2 + 0.3)) {
        const alpha = headingAlpha(sample);
        sample.expectedAlpha = alpha;
        for (let channel = 0; channel < 3; channel++)
          closeTo(
            sample.color[channel],
            north.background[channel] * (1 - alpha) + design.baseBlue[channel] * alpha,
            4,
            "Funnel neck WebGL color",
          );
      }
      assert.ok(
        north.changed.top < -34 && north.changed.top >= -42,
        "Heading does not extend approximately 40 CSS pixels",
      );
      await screenshot("heading-north");
      await emit(page, { ...fix, accuracy: 0, heading: 0 }, "visual-renewal");
      await page.evaluate(() => window.locationMap.jumpTo({ bearing: 90 }));
      await settled(page);
      const rotated = await pixels(page, { radius: 55, headingOnly: true });
      scene.headingPixels.rotated = rotated;
      assert.ok(
        rotated.changed.left < -34 &&
          rotated.changed.right < design.diameter / 2 + 0.5 &&
          rotated.changed.top > -30 &&
          rotated.changed.bottom < 30,
        "Heading did not rotate with map bearing",
      );
      await screenshot("heading-bearing90");
      await emit(page, { ...fix, accuracy: 0, heading: 0 }, "visual-renewal");
      await page.evaluate(() => window.locationMap.jumpTo({ bearing: 0, pitch: 60 }));
      await settled(page);
      const pitched = await pixels(page, { radius: 55, headingOnly: true });
      scene.headingPixels.pitched = pitched;
      assert.ok(
        Math.abs(pitched.changed.top) < Math.abs(north.changed.top) * 0.75,
        "Heading did not pitch with the map",
      );
      const layout = await page.evaluate(
        () => window.locationMap.getLayer("current-location-heading").serialize().layout,
      );
      assert.equal(layout["icon-rotation-alignment"], "map");
      assert.equal(layout["icon-pitch-alignment"], "map");
      scene.headingSprite = await spriteMetadata(page, "current-location-heading");
      assert.deepEqual(scene.headingSprite, design.headingSprite);
      await screenshot("heading-pitch60");
      return { north, strengths, cone, neck, rotated, pitched };
    });

    await emit(page, { ...fix, accuracy: 0, heading: 359 });
    await check(
      reduced
        ? "reduced motion applies fix without sweep"
        : "359 to 1 shortest sweep with 850ms position interpolation",
      async () => {
        await page.waitForTimeout(1050);
        const before = await camera(page);
        const start = await page.evaluate(
          (value) => {
            window.locationFixture.frames = [];
            return window.locationFixture.fix(value);
          },
          { ...nextFix, accuracy: 0, heading: 1 },
        );
        await page.waitForTimeout(1050);
        const frames = await page.evaluate(
          (start) =>
            window.locationFixture.frames.filter(
              (frame) => frame.time >= start && frame.coordinates,
            ),
          start,
        );
        assert.ok(frames.length > 0);
        const last = frames.at(-1);
        closeTo(last.coordinates[0], nextFix.longitude, 1e-9);
        closeTo(last.heading, 1, 1e-6);
        if (reduced) {
          assert.ok(
            frames.every((frame) => Math.abs(frame.coordinates[0] - nextFix.longitude) < 1e-9),
          );
          assert.ok(last.time - start < 250);
        } else {
          assert.ok(frames.length >= 5, "Insufficient real animation frames");
          const unwrapped = frames.map((frame) =>
            frame.heading < 180 ? frame.heading + 360 : frame.heading,
          );
          assert.ok(unwrapped.every((heading) => heading >= 359 - 1e-6 && heading <= 361 + 1e-6));
          assert.ok(unwrapped.some((heading) => heading > 359.1 && heading < 360.9));
          assert.ok(
            unwrapped.every(
              (heading, index) => index === 0 || heading >= unwrapped[index - 1] - 1e-6,
            ),
          );
          assert.ok(
            frames.some(
              (frame) =>
                frame.coordinates[0] > fix.longitude && frame.coordinates[0] < nextFix.longitude,
            ),
          );
          const duration = last.time - start;
          assert.ok(duration >= 800 && duration < 1100, `Sweep completed in ${duration}ms`);
        }
        assert.deepEqual(await camera(page), before);
        return { durationMs: last.time - start, frames };
      },
    );
    await check("sensor publications are limited to 1Hz and preserve the latest fix", async () => {
      await page.waitForTimeout(1050);
      const before = await camera(page);
      const burst = await page.evaluate(
        (value) => {
          const state = window.locationFixture;
          const start = performance.now();
          const counters = {
            watches: state.watchCalls,
            activeWatches: state.activeWatches,
            oneShots: state.getCalls,
          };
          // Inject one browser-local task: remote round trips must not turn a rapid sensor burst
          // into legitimately separate one-second publication windows.
          const deliveries = [10, 20, 30, 40].map((heading) => ({
            heading,
            time: state.fix({ ...value, heading }) - start,
          }));
          return { start, beforeCounters: counters, deliveries };
        },
        { ...fix, accuracy: 0 },
      );
      await page.waitForTimeout(2050);
      const observed = await page.evaluate(
        (start) => ({
          publications: window.locationFixture.publications
            .filter((entry) => entry.time >= start && entry.location)
            .map((entry) => ({ time: entry.time - start, heading: entry.location.heading })),
          afterCounters: {
            watches: window.locationFixture.watchCalls,
            activeWatches: window.locationFixture.activeWatches,
            oneShots: window.locationFixture.getCalls,
          },
        }),
        burst.start,
      );
      const publications = observed.publications;
      scene.sensorBurst = {
        ...burst,
        ...observed,
        deliverySpanMs: burst.deliveries.at(-1).time - burst.deliveries[0].time,
      };
      assert.ok(
        scene.sensorBurst.deliverySpanMs < 1000,
        "Browser-local sensor burst exceeded one input window",
      );
      assert.equal(publications.length, 2);
      assert.equal(publications[0].heading, 10);
      assert.equal(publications[1].heading, 40);
      assert.ok(publications[1].time - publications[0].time >= 950);
      await expect.poll(async () => (await position(page))?.properties.heading).toBe(40);
      assert.equal(observed.afterCounters.activeWatches, 1);
      assert.deepEqual(await camera(page), before);
      return publications;
    });
    if (clipboardDeep)
      await clipboardAcceptance({
        context,
        page,
        button,
        check,
        scene,
        screenshot,
        touch: width === 440,
        theme,
      });
    await check("permission-denied watch error removes overlay and button", async () => {
      await page.evaluate(() => window.locationFixture.error(1));
      await expect(button).toHaveCount(0);
      await expect.poll(() => page.evaluate(() => window.locationFixture.activeWatches)).toBe(0);
      assert.equal(await position(page), undefined);
      await settled(page);
      const rendered = await page.evaluate(
        (layers) =>
          window.locationMap.queryRenderedFeatures({
            layers: layers.filter((id) => window.locationMap.getLayer(id)),
          }).length,
        locationLayers,
      );
      assert.equal(rendered, 0);
    });
    await screenshot("denied");
  } catch (error) {
    if (recovery) await page.clock.resume().catch(() => {});
    scene.checks.push({
      name: "scene setup or dependent fixture operation",
      passed: false,
      error: String(error.stack ?? error),
    });
    if (!visual) await screenshot("failure").catch(() => {});
  } finally {
    await check("no page, WebGL, console errors or coordinate disclosure", async () => {
      const mapErrors = await page
        .evaluate(() => window.locationFixture?.mapErrors ?? [])
        .catch(() => []);
      assert.deepEqual(networkViolations, []);
      assert.deepEqual(errors, []);
      assert.deepEqual(consoleErrors, []);
      assert.deepEqual(mapErrors, []);
      return { requestCount, coordinateDisclosure: false, errors: 0 };
    });
    scene.passed = scene.checks.every((check) => check.passed);
    await context.close();
    ownedContexts.delete(context);
    if (!visualAborted) await saveReport();
    console.log(
      `${id}: ${scene.passed ? "passed" : "FAILED"} (${scene.checks.filter((check) => check.passed).length}/${scene.checks.length})`,
    );
  }
}

const matrixProfiles = ["light", "dark"]
  .flatMap((theme) =>
    [
      { width: 440, height: 956 },
      { width: 1440, height: 1000 },
    ].flatMap((viewport) =>
      [{}, { mode: "unsupported" }, { mode: "denied" }, { empty: true }].map((state) => ({
        theme,
        ...viewport,
        ...state,
      })),
    ),
  )
  .concat(["light", "dark"].map((theme) => ({ theme, width: 440, height: 956, reduced: true })));
const recoveryProfiles = [
  { theme: "light", width: 440, height: 956, recovery: "stationary" },
  { theme: "dark", width: 1440, height: 1000, recovery: "initial-timeout" },
];
const featherProfiles = [1, 2, 3].map((dpr) => ({
  theme: "light",
  width: 440,
  height: 956,
  dpr,
  feather: true,
}));
const visualProfiles = [
  { theme: "light", width: 1440, height: 1000, dpr: 1, visual: true },
  { theme: "light", width: 440, height: 956, dpr: 3, visual: true },
];
results.suite = suite;
const profiles =
  suite === "visual"
    ? visualProfiles
    : suite === "recovery"
      ? recoveryProfiles
      : suite === "feather"
        ? featherProfiles
        : matrixProfiles;
// Optional single-scene diagnostics leave the default 18-scene acceptance matrix intact.
const selected =
  suite === "visual"
    ? profiles
    : profiles.filter(
        (profile) =>
          !process.env.UI_CURRENT_LOCATION_SCENE ||
          sceneId(profile) === process.env.UI_CURRENT_LOCATION_SCENE,
      );
results.expectedScenes = selected.length;
results.completeMatrix = suite === "matrix" && selected.length === 18;
try {
  assert.ok(selected.length, "UI_CURRENT_LOCATION_SCENE did not select an acceptance scene");
  for (const profile of selected) {
    if (visualAborted) break;
    await runScene(profile);
  }
} finally {
  results.passed =
    !visualAborted &&
    selected.length > 0 &&
    results.scenes.length === selected.length &&
    results.scenes.every((scene) => scene.passed);
  results.failures = results.scenes.flatMap((scene) =>
    scene.checks.filter((check) => !check.passed).map((check) => ({ scene: scene.id, ...check })),
  );
  if (!visualAborted) {
    if (suite === "visual") {
      await browser.close();
      Object.assign(results, {
        elapsedMs: Date.now() - runStarted,
        namedCheckCount: results.scenes.reduce((sum, scene) => sum + scene.checks.length, 0),
      });
      await saveReport();
      clearTimeout(visualWatchdog);
    } else {
      await saveReport();
      await browser.close();
    }
  }
}
if (!results.passed) {
  // Keep sensor data out of terminal output; detailed synthetic measurements live in results.json.
  console.error(
    `${results.failures.length} acceptance checks failed; see ${path.join(output, "results.json")}`,
  );
  process.exitCode = 1;
} else console.log(`All ${results.scenes.length} browser scenes passed; artifacts: ${output}`);
