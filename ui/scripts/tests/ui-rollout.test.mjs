import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { Rollout, chartEqual, parseArguments, verifyDirectory } from "../ui-rollout.mjs";
import {
  ROOT,
  PROFILES,
  Support,
  canonicalJson,
  digest,
  distFingerprint,
  encode,
  execute,
  fileDigest,
  fingerprint,
  freshTestProof,
  parseJsonDocuments,
  resourcesFromJson,
  sourceFingerprint,
  stripClientTimestamps,
  validateEvidence,
} from "../lib/ui-rollout-support.mjs";
const SCRIPT = fileURLToPath(new URL("../ui-rollout.mjs", import.meta.url));
const unreachable = async () => {
  throw new Error("unexpected external command");
};
function settings(state, source = state, profile = "visual") {
  return {
    context: "example",
    namespace: "example",
    release: "example",
    ui_deployment: "example-ui",
    helm_config_name: "example-helm-config",
    state_dir: state,
    base_artifact: source,
    profile,
  };
}
function argumentsFor(config) {
  return Object.entries(config).flatMap(([key, value]) => ["--" + key.replaceAll("_", "-"), value]);
}
async function fixture() {
  const directory = await fs.mkdtemp(
    path.join(process.env.WORKOUTS_UI_STATE_ROOT ?? os.tmpdir(), "ui-rollout-test-"),
  );
  const root = path.join(directory, "checkout"),
    state = path.join(directory, "private-state");
  await fs.mkdir(root);
  await fs.mkdir(state, { mode: 0o700 });
  const write = async (name, content) => {
    const file = path.join(root, name);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, content, { mode: 0o600 });
    return file;
  };
  await write(".gitignore", "ui/dist/\nui/node_modules/\n");
  await write("VERSION", "1.0\n");
  await write("ui/src/example.test.ts", "test source\n");
  await write("ui/src/example.ts", "source\n");
  await write("ui/dist/index.html", "<html></html>\n");
  await write("ui/dist/build-info.json", "{}\n");
  await write("ui/dist/assets/main.js", "built\n");
  for (const args of [
    ["init", "-q"],
    ["add", "."],
  ]) {
    const result = spawnSync("git", args, { cwd: root });
    assert.equal(result.status, 0);
  }
  return {
    root,
    state,
    h: new Support(settings(state), unreachable, root),
    write,
    cleanup: () => fs.rm(directory, { recursive: true, force: true }),
  };
}
async function report(h, profile) {
  const source = await sourceFingerprint(h.root),
    dist = await distFingerprint(h.root),
    checks = {};
  for (const key of PROFILES[profile]) {
    const log = path.join(h.settings.state_dir, key + ".log");
    await fs.writeFile(log, "Test Files  1 passed (1)\nTests  2 passed (2)\n", { mode: 0o600 });
    checks[key] = { result: "passed", log, sha256: await fileDigest(log) };
  }
  const status = {
    run_id: randomUUID(),
    command:
      profile === "visual"
        ? ["npm", "run", "test:targeted", "--", "src/example.test.ts"]
        : ["npm", "test"],
    test_paths: profile === "visual" ? ["ui/src/example.test.ts"] : [],
    started_unix: Date.now() / 1000 - 2,
    finished_unix: Date.now() / 1000 - 1,
    source_before: source,
    source_after: source,
    passed: true,
    running: false,
    exit_code: 0,
  };
  const key = profile === "visual" ? "targeted-ui-tests" : "full-ui-tests";
  const check = Object.assign(checks[key], {
    classification: profile === "visual" ? "fresh-targeted-ui-suite" : "fresh-full-ui-suite",
    fresh_run: true,
    target_release: 42,
    status_log: path.join(h.settings.state_dir, "tests.status.json"),
    status_sha256: "",
  });
  const proof = { profile, source_sha256: source, dist_sha256: dist, checks };
  const file = path.join(h.settings.state_dir, "evidence.json");
  const save = async () => {
    await fs.writeFile(check.status_log, JSON.stringify(status), { mode: 0o600 });
    check.status_sha256 = await fileDigest(check.status_log);
    await fs.writeFile(file, JSON.stringify(proof), { mode: 0o600 });
  };
  await save();
  return { file, proof, key, status, check, save };
}
async function validate(h, item, profile = item.proof.profile) {
  return validateEvidence(
    h,
    item.file,
    profile,
    42,
    await sourceFingerprint(h.root),
    await distFingerprint(h.root),
  );
}
test("imports, root discovery, and help are offline", async () => {
  assert.equal(ROOT, path.resolve(path.dirname(SCRIPT), "../.."));
  const imported = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `await import(${JSON.stringify(new URL("../ui-rollout.mjs", import.meta.url).href)}); console.log('imported');`,
    ],
    { env: { ...process.env, PATH: "" }, encoding: "utf8" },
  );
  assert.equal(imported.status, 0, imported.stderr);
  assert.equal(imported.stdout, "imported\n");
  const help = spawnSync(process.execPath, [SCRIPT, "--help"], {
    env: { ...process.env, PATH: "" },
    encoding: "utf8",
  });
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /--profile visual\|full/);
  for (const file of [
    SCRIPT,
    fileURLToPath(new URL("../lib/ui-rollout-support.mjs", import.meta.url)),
  ]) {
    const source = await fs.readFile(file, "utf8");
    for (const forbidden of [
      "/home/",
      "/Users/",
      "/tmp/",
      "python",
      "js-yaml",
      "yaml.load",
      "ui_operator",
    ])
      assert.ok(!source.includes(forbidden), forbidden);
  }
});
test("configuration and profiles are explicit and validated before commands", () => {
  for (const argv of [
    ["inspect"],
    ["inspect", "--profile", "visual"],
    ["inspect", "--unknown"],
    ["inspect", ...argumentsFor(settings("/example")), "--profile", "other"],
  ])
    assert.throws(() => parseArguments(argv));
  assert.equal(parseArguments(["source-fingerprint"]).settings, undefined);
  assert.equal(parseArguments(["dist-fingerprint"]).settings, undefined);
  const parsed = parseArguments(["inspect", ...argumentsFor(settings("/example"))]);
  assert.equal(parsed.settings?.profile, "visual");
  assert.equal(parsed.waitCollector, 180);
  assert.deepEqual(
    new Set(PROFILES.visual),
    new Set(["targeted-ui-tests", "typecheck", "production-build", "focused-browser-check"]),
  );
  assert.deepEqual(
    new Set(PROFILES.full),
    new Set(["full-ui-tests", "typecheck", "production-build", "full-browser-check"]),
  );
  for (const phase of ["build", "publish", "deploy", "seal"])
    assert.throws(() => parseArguments([phase, ...argumentsFor(settings("/example"))]));
  assert.throws(() =>
    parseArguments(["inspect", ...argumentsFor(settings("/example")), "--wait-collector", "-1"]),
  );
});
test("canonical fingerprints preserve sorted ASCII JSON source/dist semantics", async (t) => {
  const f = await fixture();
  t.after(f.cleanup);
  assert.equal(
    canonicalJson({ z: "é😀\u007f", a: { mode: 420 } }),
    '{"a":{"mode":420},"z":"\\u00e9\\ud83d\\ude00\\u007f"}',
  );
  const expected = {
    VERSION: digest("1.0\n"),
    "ui/src/example.test.ts": digest("test source\n"),
    "ui/src/example.ts": digest("source\n"),
  };
  const source = await sourceFingerprint(f.root),
    dist = await distFingerprint(f.root);
  assert.equal(source, fingerprint(expected));
  const sourceCLI = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `import {source_fingerprint} from ${JSON.stringify(new URL("../lib/ui-rollout-support.mjs", import.meta.url).href)}; console.log(await source_fingerprint(${JSON.stringify(f.root)}));`,
    ],
    { encoding: "utf8" },
  );
  assert.equal(sourceCLI.status, 0, sourceCLI.stderr);
  assert.equal(sourceCLI.stdout.trim(), source);
  await f.write("ui/dist/assets/main.js", "changed build\n");
  assert.equal(await sourceFingerprint(f.root), source);
  assert.notEqual(await distFingerprint(f.root), dist);
  await f.write("ui/src/untracked.ts", "untracked\n");
  assert.notEqual(await sourceFingerprint(f.root), source);
  await fs.unlink(path.join(f.root, "ui/src/untracked.ts"));
  await fs.unlink(path.join(f.root, "ui/src/example.ts"));
  assert.notEqual(await sourceFingerprint(f.root), source);
  await fs.symlink("example.test.ts", path.join(f.root, "ui/src/link.ts"));
  await assert.rejects(sourceFingerprint(f.root), /symlink/);
});
test("kubectl JSON streams/lists normalize only null metadata timestamps", async (t) => {
  const f = await fixture();
  t.after(f.cleanup);
  const resource = {
    apiVersion: "v1",
    kind: "ConfigMap",
    metadata: { name: "example", creationTimestamp: null },
    data: { meaningful: null, creationTimestamp: null, escaped: '} \\" [' },
    spec: {
      template: { metadata: { creationTimestamp: null, annotations: { keep: null } } },
      setting: null,
    },
  };
  const second = { kind: "Service", metadata: { name: "second", creationTimestamp: "retained" } };
  const stream = JSON.stringify(resource) + "\n" + JSON.stringify(second);
  assert.equal(parseJsonDocuments(stream).length, 2);
  assert.equal(
    parseJsonDocuments(JSON.stringify({ kind: "List", items: [resource, second] })).length,
    2,
  );
  const expected = structuredClone(resource);
  delete expected.metadata.creationTimestamp;
  delete expected.spec.template.metadata.creationTimestamp;
  assert.deepEqual(stripClientTimestamps(resource), expected);
  assert.deepEqual(resourcesFromJson(stream)["ConfigMap/example"], expected);
  assert.equal(resourcesFromJson(stream)["Service/second"].metadata.creationTimestamp, "retained");
  for (const broken of ["{}garbage", '{"kind":', '[{"kind":"List"}'])
    assert.throws(() => parseJsonDocuments(broken));
  assert.throws(
    () => resourcesFromJson(JSON.stringify(resource) + JSON.stringify(resource)),
    /duplicate/,
  );
  assert.throws(() => resourcesFromJson(stream, ["ConfigMap/example"]), /inventory/);
  assert.throws(
    () => resourcesFromJson(JSON.stringify({ kind: "Job", metadata: { name: "job" } })),
    /non-hook/,
  );
  const hook = {
    kind: "Job",
    metadata: { name: "job", annotations: { "helm.sh/hook": "post-upgrade" } },
  };
  assert.deepEqual(
    Object.keys(resourcesFromJson(JSON.stringify(hook) + JSON.stringify(resource))),
    ["ConfigMap/example"],
  );
  const commands = [];
  f.h.run = async (command, options) => {
    commands.push([...command]);
    assert.equal(options?.data, "supplied YAML");
    return Buffer.from(stream);
  };
  assert.equal(Object.keys(await f.h.resources("supplied YAML")).length, 2);
  assert.deepEqual(commands[0], [
    ...f.h.K,
    "create",
    "--dry-run=client",
    "--validate=false",
    "-f",
    "-",
    "-o",
    "json",
  ]);
});
test("visual and full reports validate genuine finished hashed test proof", async (t) => {
  const f = await fixture();
  t.after(f.cleanup);
  for (const profile of ["visual", "full"]) {
    const item = await report(f.h, profile),
      result = await validate(f.h, item);
    assert.equal(Object.keys(result.logs).length, 6);
    assert.equal(result.testResult.cases_passed, 2);
    assert.equal(result.testResult.classification, item.check.classification);
    assert.deepEqual(result.testResult.command, item.status.command);
  }
});
test("missing/full/targeted fresh proof, classifications, hashes, and profile failures are rejected", async (t) => {
  const f = await fixture();
  t.after(f.cleanup);
  for (const profile of ["visual", "full"])
    for (const mutation of [
      "missing",
      "classification",
      "failed",
      "hash",
      "profile",
      "release",
      "fresh",
      "status",
    ]) {
      const item = await report(f.h, profile);
      switch (mutation) {
        case "missing":
          delete item.proof.checks[item.key];
          break;
        case "classification":
          item.check.classification =
            profile === "visual" ? "fresh-full-ui-suite" : "fresh-targeted-ui-suite";
          break;
        case "failed":
          item.proof.checks.typecheck.result = "failed";
          break;
        case "hash":
          item.proof.checks["production-build"].sha256 = "changed";
          break;
        case "profile":
          item.proof.profile = profile === "visual" ? "full" : "visual";
          break;
        case "release":
          item.check.target_release = 43;
          break;
        case "fresh":
          item.check.fresh_run = false;
          break;
        case "status":
          item.check.status_log = path.join(f.state, "missing.status.json");
          break;
      }
      if (mutation !== "status") await item.save();
      else await fs.writeFile(item.file, JSON.stringify(item.proof));
      await assert.rejects(validate(f.h, item, profile), Error, `${profile}: ${mutation}`);
    }
});
test("test status enforces completion, explicit scope, source snapshots, and command identity", async (t) => {
  const f = await fixture();
  t.after(f.cleanup);
  for (const profile of ["visual", "full"])
    for (const mutation of ["running", "source", "time", "command", "paths", "uuid", "exit"]) {
      const item = await report(f.h, profile);
      switch (mutation) {
        case "running":
          item.status.running = true;
          break;
        case "source":
          item.status.source_before = "stale";
          break;
        case "time":
          item.status.finished_unix = item.status.started_unix - 1;
          break;
        case "command":
          item.status.command = ["npm", "run", "test:targeted"];
          break;
        case "paths":
          item.status.test_paths = profile === "visual" ? [] : ["ui/src/example.test.ts"];
          break;
        case "uuid":
          item.status.run_id = "";
          break;
        case "exit":
          item.status.exit_code = 1;
          break;
      }
      await item.save();
      await assert.rejects(validate(f.h, item), Error, `${profile}: ${mutation}`);
    }
});
test("changed final sources, tampered status/logs, and missing summary cannot be sealed", async (t) => {
  const f = await fixture();
  t.after(f.cleanup);
  for (const profile of ["visual", "full"]) {
    let item = await report(f.h, profile);
    await fs.appendFile(item.check.status_log, " ");
    await assert.rejects(validate(f.h, item), /status hash/);
    item = await report(f.h, profile);
    await fs.appendFile(item.check.log, "changed");
    await assert.rejects(validate(f.h, item), /log fingerprint/);
    item = await report(f.h, profile);
    await fs.writeFile(item.check.log, "not a summary");
    item.check.sha256 = await fileDigest(item.check.log);
    await item.save();
    await assert.rejects(validate(f.h, item), /summary/);
    item = await report(f.h, profile);
    await f.write("ui/src/example.ts", "changed final source");
    await assert.rejects(freshTestProof(f.h, item.check, profile, 42), /source snapshot/);
    await f.write("ui/src/example.ts", "source\n");
  }
});
test("state writes are immutable, private, and confined without symlink escapes", async (t) => {
  const f = await fixture();
  t.after(f.cleanup);
  const file = path.join(f.state, "once.json");
  await f.h.write(file, { value: 1 });
  assert.equal((await fs.stat(file)).mode & 0o7777, 0o600);
  await assert.rejects(f.h.write(file, {}));
  await assert.rejects(f.h.write(path.join(f.root, "outside.json"), {}), /inside private/);
  await fs.symlink(f.root, path.join(f.state, "escape"));
  await assert.rejects(f.h.write(path.join(f.state, "escape/unsafe"), {}), /symlink/);
  const item = await report(f.h, "visual");
  await fs.chmod(item.check.log, 0o644);
  await assert.rejects(validate(f.h, item), /0600/);
  await fs.chmod(f.state, 0o755);
  await assert.rejects(f.h.privateState(), /0700/);
});
test("baseline settings/revisions/inventory and chart named bytes stay exact", async (t) => {
  const f = await fixture();
  t.after(f.cleanup);
  const config = settings(f.state),
    rollout = new Rollout(config, "inspect", unreachable);
  const baseline = {
    settings: structuredClone(config),
    revision: 41,
    next_revision: 42,
    tag: "registry.example.org/example/ui:current",
    base_digest: "sha256:example",
    base_config_id: "sha256:config",
    base_layer_count: 1,
    base_dir: f.state,
    base_tree_sha256: "",
    chart_raw_sha256: "",
    chart_content_sha256: "",
    chart_tree_sha256: "",
    manifest_sha256: "",
    held: {},
    registry_tags: {},
    sparse: {},
    effective: {},
    resources: {
      "Deployment/example-ui": { kind: "Deployment", metadata: { name: "example-ui" } },
    },
    live: {},
    backend_pods: {},
    snapshot: {},
    license_sha256: "",
    icon_notice_sha256: "",
    cache_manifest_matches_directory: true,
  };
  rollout.configure(baseline);
  assert.equal(rollout.from, 41);
  assert.equal(rollout.to, 42);
  assert.deepEqual(rollout.h.inventory, ["Deployment/example-ui"]);
  baseline.settings.profile = "full";
  assert.throws(() => rollout.configure(baseline), /configuration/);
  const chart = {
    metadata: { name: "example", version: "1.0" },
    values: { inherited: null },
    templates: [{ name: "templates/example.yaml", data: "Ynl0ZXM=", modtime: "old" }],
  };
  const repackaged = structuredClone(chart);
  repackaged.templates[0].modtime = "new";
  chartEqual(repackaged, chart);
  repackaged.templates[0].data = "changed";
  assert.throws(() => chartEqual(repackaged, chart), /bytes/);
});
test("existing flock retains the process lock through the inherited FD", async (t) => {
  const f = await fixture();
  t.after(f.cleanup);
  const file = path.join(f.state, "operator.lock"),
    first = await fs.open(file, "a+", 0o600),
    second = await fs.open(file, "a+", 0o600);
  try {
    await execute(["flock", "--nonblock", "3"], { fd: first.fd });
    await assert.rejects(execute(["flock", "--nonblock", "3"], { fd: second.fd }));
    await first.close();
    await execute(["flock", "--nonblock", "3"], { fd: second.fd });
  } finally {
    await first.close();
    await second.close();
  }
});
test("registry auth is an unlinked 0600 file and is passed only through child FD 3", async (t) => {
  const f = await fixture();
  t.after(f.cleanup);
  const payload = JSON.stringify({
    auths: {
      "registry.example.org": {
        auth: Buffer.from("example-user:example-password").toString("base64"),
      },
    },
  });
  f.h.run = async (command) => {
    if (command.includes("deployment"))
      return encode({ spec: { template: { spec: { imagePullSecrets: [{ name: "pull" }] } } } });
    return encode({ data: { ".dockerconfigjson": Buffer.from(payload).toString("base64") } });
  };
  const auth = await f.h.auth();
  try {
    assert.equal((await auth.stat()).mode & 0o7777, 0o600);
    assert.deepEqual(
      (await fs.readdir(f.state)).filter((name) => name.startsWith(".registry-auth-")),
      [],
    );
    const received = await execute(
      [
        process.execPath,
        "-e",
        'const fs=require("node:fs");process.stdout.write(fs.readFileSync(3))',
      ],
      { fd: auth.fd },
    );
    assert.equal(received.toString(), payload);
    assert.ok(f.h.secrets.has("example-password"));
  } finally {
    await auth.close();
  }
});
test("OCI gzip verification streams compressed and uncompressed hashes and rejects changes", async (t) => {
  const f = await fixture();
  t.after(f.cleanup);
  const directory = path.join(f.state, "oci");
  await fs.mkdir(directory);
  const layer = Buffer.from("offline layer bytes".repeat(2000)),
    compressed = gzipSync(layer);
  const descriptor = {
    digest: "sha256:" + digest(compressed),
    size: compressed.length,
    mediaType: "application/vnd.oci.image.layer.v1.tar+gzip",
  };
  const config = encode({
    os: "linux",
    architecture: "amd64",
    config: { User: "101:101" },
    rootfs: { diff_ids: ["sha256:" + digest(layer)] },
  });
  const manifest = encode({
    mediaType: "application/vnd.oci.image.manifest.v1+json",
    config: { digest: "sha256:" + digest(config), size: config.length },
    layers: [descriptor],
  });
  await fs.writeFile(path.join(directory, descriptor.digest.slice(7)), compressed);
  await fs.writeFile(path.join(directory, digest(config)), config);
  await fs.writeFile(path.join(directory, "manifest.json"), manifest);
  assert.equal((await verifyDirectory(directory)).digest, "sha256:" + digest(manifest));
  await fs.appendFile(path.join(directory, descriptor.digest.slice(7)), "changed");
  await assert.rejects(verifyDirectory(directory), /blob size/);
});
