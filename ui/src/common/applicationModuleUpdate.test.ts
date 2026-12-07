import { afterEach, expect, test, vi } from "vitest";
import { buildInfo } from "./buildInfo";
import { hasNewerApplicationBuild, isApplicationModuleError } from "./applicationModuleUpdate";

afterEach(() => vi.useRealTimers());

test.each([
  "Failed to fetch dynamically imported module: /assets/MapPage-stale.js",
  "Importing a module script failed.",
  "error loading dynamically imported module",
  "Loading chunk 12 failed.",
  "Unable to preload CSS for /assets/stale.css",
])("recognizes a module-loading failure: %s", (message) => {
  expect(isApplicationModuleError(new TypeError(message))).toBe(true);
});

test("ordinary rendering failures do not trigger module recovery", () => {
  expect(isApplicationModuleError(new Error("private application failure"))).toBe(false);
  expect(isApplicationModuleError(null)).toBe(false);
});

test.each([-60_000, 0, 60_000])("requires a strictly newer build (%i ms)", async (difference) => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(
      JSON.stringify({
        version: buildInfo.version,
        builtAt: new Date(Date.parse(buildInfo.builtAt) + difference).toISOString(),
      }),
      { headers: { "Content-Type": "application/json" } },
    ),
  );
  expect(await hasNewerApplicationBuild(new AbortController().signal)).toBe(difference > 0);
});

test.each([
  new Response("missing", { status: 404 }),
  new Response("<html>Not JSON</html>", { headers: { "Content-Type": "text/html" } }),
  new Response('{"version":"0.1.0","builtAt":"invalid"}', {
    headers: { "Content-Type": "application/json" },
  }),
  new Response("null", { headers: { "Content-Type": "application/json" } }),
])("invalid deployment metadata is not treated as an update", async (response) => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(response);
  expect(await hasNewerApplicationBuild(new AbortController().signal)).toBe(false);
});

test("the deployment check times out and does not infer an update from an outage", async () => {
  vi.useFakeTimers();
  vi.spyOn(globalThis, "fetch").mockImplementation(
    (_url, options) =>
      new Promise((_resolve, reject) => {
        options?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      }),
  );
  const check = hasNewerApplicationBuild(new AbortController().signal);
  await vi.advanceTimersByTimeAsync(2000);
  expect(await check).toBe(false);
});

test("unmount cancellation aborts the deployment check", async () => {
  const source = new AbortController();
  vi.spyOn(globalThis, "fetch").mockImplementation(
    (_url, options) =>
      new Promise((_resolve, reject) => {
        options?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      }),
  );
  const check = hasNewerApplicationBuild(source.signal);
  source.abort();
  expect(await check).toBe(false);
});
