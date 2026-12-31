import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  CheckFailure,
  DEFAULT_TESTS,
  commands,
  runCommand,
  runSteps,
  testPaths,
} from "../visual-check.mjs";

async function directory(t) {
  const value = await fs.mkdtemp(
    path.join(process.env.WORKOUTS_UI_STATE_ROOT ?? os.tmpdir(), "visual-lane-test-"),
  );
  t.after(() => fs.rm(value, { recursive: true, force: true }));
  return value;
}

test("default plan is targeted and typechecks only within the single production build", () => {
  assert.deepEqual(commands(DEFAULT_TESTS), [
    ["targeted-ui-tests", ["npm", "run", "test:targeted", "--", ...DEFAULT_TESTS]],
    ["production-build", ["npm", "run", "build"]],
    ["focused-browser-check", ["npm", "run", "test:map-visual"]],
  ]);
});

test("a failed step stops before any later or broader check", async (t) => {
  const output = await directory(t),
    calls = [];
  await assert.rejects(
    runSteps(
      commands(DEFAULT_TESTS),
      output,
      {},
      performance.now() + 5000,
      async (command, options) => {
        calls.push(command);
        await fs.writeFile(options.log, "failed\n", { mode: 0o600 });
        return { exitCode: 1 };
      },
    ),
    /targeted-ui-tests failed/,
  );
  assert.equal(calls.length, 1);
  await assert.rejects(fs.stat(path.join(output, "production-build.log")), { code: "ENOENT" });
});

test("an expired total budget starts nothing and does not select a fallback", async (t) => {
  const output = await directory(t);
  let called = false;
  await assert.rejects(
    runSteps(commands(DEFAULT_TESTS), output, {}, performance.now() - 1, async () => {
      called = true;
      return { exitCode: 0 };
    }),
    /budget exhausted/,
  );
  assert.equal(called, false);
});

test("a hanging command is killed at its deadline", async (t) => {
  const output = await directory(t);
  const started = performance.now();
  await assert.rejects(
    runCommand([process.execPath, "-e", "setInterval(() => {}, 1000)"], {
      cwd: output,
      env: process.env,
      log: path.join(output, "timeout.log"),
      timeoutMs: 50,
    }),
    /budget exhausted/,
  );
  assert.ok(performance.now() - started < 2000);
});

test("successful steps reuse the build proof for typecheck and retain fresh command details", async (t) => {
  const output = await directory(t);
  const result = await runSteps(
    commands(DEFAULT_TESTS),
    output,
    {},
    performance.now() + 5000,
    async (_command, options) => {
      await fs.writeFile(options.log, "Test Files  2 passed (2)\nTests  64 passed (64)\n", {
        mode: 0o600,
      });
      return { exitCode: 0 };
    },
  );
  assert.deepEqual(result.checks.typecheck, result.checks["production-build"]);
  assert.equal(result.status.passed, true);
  assert.equal(result.status.running, false);
  assert.deepEqual(result.status.command, commands(DEFAULT_TESTS)[0][1]);
  assert.equal((await fs.readdir(output)).length, 3);
});

test("test paths cannot escape UI or silently select an entire suite", async () => {
  assert.deepEqual(await testPaths(DEFAULT_TESTS), DEFAULT_TESTS);
  for (const value of [
    [],
    ["../api/test.ts"],
    ["src/user/map/currentLocationOverlay.ts"],
    ["/tmp/test.test.ts"],
    ["scripts/tests/ui-rollout.test.mjs"],
  ])
    await assert.rejects(testPaths(value), CheckFailure);
});
