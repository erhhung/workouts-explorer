#!/usr/bin/env node
/** Bounded visual-only checks. No deployment, installation or full-suite fallback. */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import {
  ROOT,
  distFingerprint,
  fileDigest,
  noSymlinks,
  sourceFingerprint,
} from "./lib/ui-rollout-support.mjs";

const UI = path.join(ROOT, "ui");
export const DEFAULT_TESTS = [
  "src/user/map/currentLocationOverlay.test.ts",
  "src/user/map/routeEndpointMarkers.test.ts",
];
export class CheckFailure extends Error {}

async function writeJson(file, value) {
  await fs.writeFile(file, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 });
}

export async function testPaths(values) {
  const result = [];
  for (const value of values) {
    const name = value.replace(/^ui\//, "");
    const file = path.join(UI, name);
    if (
      path.isAbsolute(name) ||
      !name.startsWith("src/") ||
      name.split(/[\\/]/).includes("..") ||
      !/\.(test|spec)\.[cm]?[jt]sx?$/.test(name) ||
      !(await fs.stat(file).catch(() => null))?.isFile()
    )
      throw new CheckFailure("Each --test must identify an existing UI test file");
    if (!result.includes(name)) result.push(name);
  }
  if (!result.length) throw new CheckFailure("Explicit targeted test paths are required");
  return result;
}

export function commands(paths, browserScript = "test:map-visual") {
  return [
    ["targeted-ui-tests", ["npm", "run", "test:targeted", "--", ...paths]],
    ["production-build", ["npm", "run", "build"]],
    ["focused-browser-check", ["npm", "run", browserScript]],
  ];
}

export async function runCommand(command, { cwd, env, log, timeoutMs }) {
  const file = await fs.open(log, "wx", 0o600);
  try {
    return await new Promise((resolve, reject) => {
      const grouped = process.platform !== "win32";
      const child = spawn(command[0], command.slice(1), {
        cwd,
        env,
        detached: grouped,
        stdio: ["ignore", file.fd, file.fd],
      });
      let timedOut = false;
      const kill = (signal) => {
        try {
          if (grouped && child.pid) process.kill(-child.pid, signal);
          else child.kill(signal);
        } catch {
          /* The process group may already have exited. */
        }
      };
      const timer = setTimeout(() => {
        timedOut = true;
        kill("SIGKILL");
      }, timeoutMs);
      child.once("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.once("close", (code) => {
        clearTimeout(timer);
        if (timedOut) reject(new CheckFailure("Visual-check time budget exhausted"));
        else resolve({ exitCode: code ?? 1 });
      });
    });
  } finally {
    await file.close();
  }
}

export async function runSteps(steps, directory, environment, deadline, invoke = runCommand) {
  const checks = {},
    elapsed = {};
  let status;
  for (const [name, command] of steps) {
    const remaining = deadline - performance.now();
    if (remaining <= 0)
      throw new CheckFailure("Visual-check time budget exhausted; no broader checks started");
    const started = Date.now() / 1000,
      clock = performance.now();
    const log = path.join(directory, name + ".log");
    console.log(`[${name}]`);
    const result = await invoke(command, { cwd: UI, env: environment, log, timeoutMs: remaining });
    elapsed[name] = Math.round(performance.now() - clock) / 1000;
    if (result.exitCode) throw new CheckFailure(`${name} failed; see ${log}`);
    checks[name] = { result: "passed", log, sha256: await fileDigest(log) };
    if (name === "targeted-ui-tests")
      status = {
        run_id: randomUUID(),
        command,
        started_unix: started,
        finished_unix: Date.now() / 1000,
        passed: true,
        running: false,
        exit_code: 0,
      };
  }
  // The production build already runs TypeScript before Vite; do not typecheck twice.
  checks.typecheck = { ...checks["production-build"] };
  return { checks, elapsed, status };
}

export async function main(argv = process.argv.slice(2)) {
  const { values } = parseArgs({
    args: argv,
    options: {
      help: { type: "boolean", short: "h" },
      test: { type: "string", multiple: true },
      "browser-script": { type: "string" },
      "state-dir": { type: "string" },
      "target-release": { type: "string" },
      timeout: { type: "string", default: "180" },
    },
  });
  if (values.help) {
    console.log(
      "Usage: node ui/scripts/visual-check.mjs [--test UI_PATH ...] [--browser-script NPM_SCRIPT] [--state-dir DIR] [--timeout SEC]\nDefault: marker unit tests, one production build and a focused desktop/phone light/dark smoke. Total budget: 180 seconds.",
    );
    return 0;
  }
  const started = performance.now(),
    budget = Number(values.timeout);
  let output;
  const report = { profile: "visual", passed: false, checks: {} };
  try {
    if (!(budget > 0 && budget <= 600))
      throw new CheckFailure("Budget must be between 0 and 600 seconds; no automatic expansion");
    const tests = await testPaths(values.test ?? DEFAULT_TESTS);
    const browserScript = values["browser-script"] ?? "test:map-visual";
    if (!values["browser-script"] && !tests.every((name) => DEFAULT_TESTS.includes(name)))
      throw new CheckFailure(
        "Select --browser-script for the changed component; the default smoke covers map markers",
      );
    const pkg = JSON.parse(await fs.readFile(path.join(UI, "package.json"), "utf8"));
    if (!pkg.scripts[browserScript])
      throw new CheckFailure("The focused browser script must already exist in ui/package.json");
    if (!(await fs.stat(path.join(UI, "node_modules/.bin/vitest")).catch(() => null))?.isFile())
      throw new CheckFailure("Existing UI dependencies are required; nothing was installed");
    const state = values["state-dir"]
      ? path.resolve(values["state-dir"])
      : await fs.mkdtemp(
          path.join(process.env.WORKOUTS_UI_STATE_ROOT ?? os.tmpdir(), "workouts-ui-visual-"),
        );
    await noSymlinks(state);
    await fs.mkdir(state, { recursive: true, mode: 0o700 });
    const info = await fs.stat(state);
    if ((info.mode & 0o777) !== 0o700 || (process.getuid && info.uid !== process.getuid()))
      throw new CheckFailure("The state directory must be owned and private 0700");
    output = path.join(state, "visual-check");
    await fs.mkdir(output, { mode: 0o700 });
    let target = values["target-release"] === undefined ? null : Number(values["target-release"]);
    if (target !== null && (!Number.isInteger(target) || target < 1))
      throw new CheckFailure("Invalid target release");
    let baseline;
    try {
      baseline = JSON.parse(await fs.readFile(path.join(state, "baseline.json"), "utf8"));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    if (baseline) {
      if (baseline.settings.profile !== "visual")
        throw new CheckFailure("The rollout baseline must use the visual profile");
      if (target !== null && target !== baseline.next_revision)
        throw new CheckFailure("Target release differs from baseline");
      target = baseline.next_revision;
    }
    const environment = {
      ...process.env,
      UI_ACCEPTANCE_OUTPUT: path.join(output, "browser"),
      UI_CURRENT_LOCATION_SUITE: "visual",
    };
    delete environment.UI_CURRENT_LOCATION_SCENE;
    if (!environment.NODE_OPTIONS?.includes("--no-experimental-webstorage"))
      environment.NODE_OPTIONS =
        `${environment.NODE_OPTIONS ?? ""} --no-experimental-webstorage`.trim();
    const source = await sourceFingerprint();
    const { checks, elapsed, status } = await runSteps(
      commands(tests, browserScript),
      output,
      environment,
      started + budget * 1000,
    );
    const browser = JSON.parse(
      await fs.readFile(path.join(output, "browser/results.json"), "utf8"),
    );
    if (!browser.passed || !browser.scenes?.length)
      throw new CheckFailure("The focused visual smoke did not finish successfully");
    if (
      browserScript === "test:map-visual" &&
      (browser.suite !== "visual" || browser.expectedScenes !== 2 || browser.scenes.length !== 2)
    )
      throw new CheckFailure("The map smoke must finish desktop and phone scenes");
    const after = await sourceFingerprint();
    if (after !== source)
      throw new CheckFailure("UI source changed during validation; this result cannot be deployed");
    Object.assign(status, {
      test_paths: tests.map((name) => "ui/" + name),
      source_before: source,
      source_after: after,
    });
    const statusFile = path.join(output, "targeted-ui-tests.status.json");
    await writeJson(statusFile, status);
    Object.assign(checks["targeted-ui-tests"], {
      classification: "fresh-targeted-ui-suite",
      fresh_run: true,
      target_release: target,
      status_log: statusFile,
      status_sha256: await fileDigest(statusFile),
    });
    Object.assign(report, {
      passed: true,
      source_sha256: source,
      dist_sha256: await distFingerprint(),
      checks,
      step_seconds: elapsed,
      target_release: target,
      rollout_baseline_present: !!baseline,
    });
    const evidence = path.join(output, "evidence.json");
    await writeJson(evidence, report);
    console.log(
      JSON.stringify(
        {
          passed: true,
          elapsed_seconds: Math.round(performance.now() - started) / 1000,
          evidence,
          target_release: target,
          steps_seconds: elapsed,
        },
        null,
        2,
      ),
    );
    return 0;
  } catch (error) {
    Object.assign(report, {
      error: error.message,
      elapsed_seconds: Math.round(performance.now() - started) / 1000,
    });
    if (output) await writeJson(path.join(output, "failed.json"), report).catch(() => {});
    console.error("STOP: " + error.message);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      console.error("STOP: " + error.message);
      process.exitCode = 1;
    });
}
