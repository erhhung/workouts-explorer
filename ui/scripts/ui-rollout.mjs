#!/usr/bin/env node
/** Cached-artifact UI rollout. No phase runs on import; application verification is external. */
import { constants } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { parseArgs as nodeParseArgs } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  ROOT,
  PROFILES,
  Support,
  CommandFailure,
  at,
  clone,
  digest,
  encode,
  execute,
  exists,
  fileDigest,
  fingerprint,
  freshTestProof,
  keys,
  noSymlinks,
  number,
  object,
  objects,
  requireCondition,
  runtimeTree,
  same,
  sourceFingerprint,
  distFingerprint,
  subset,
  text,
  tree,
  validateEvidence,
} from "./lib/ui-rollout-support.mjs";
const SCRIPT = fileURLToPath(import.meta.url);
const HOME = path.dirname(SCRIPT);
const LICENSE = "usr/share/licenses/workouts-explorer/atkinson-hyperlegible-next-OFL-1.1.txt";
const ICON_NOTICE_SHA256 = "a9a5d74920a0dbc6044de5c743741cb632ddba009b231bc8fe0684ff409a9a9c";
const PHASES = [
  "inspect",
  "source-fingerprint",
  "dist-fingerprint",
  "fingerprints",
  "seal",
  "build",
  "plan",
  "publish",
  "deploy",
  "verify",
  "_overlay",
];
export const HELP = `UI-only cached-artifact rollout (no verification commands run internally).
Usage: node ui/scripts/ui-rollout.mjs PHASE [options]
Phases: ${PHASES.filter((phase) => phase !== "_overlay").join(", ")}
Required operational options:
  --context CONTEXT --namespace NAMESPACE --release RELEASE
  --ui-deployment NAME --helm-config-name NAME
  --state-dir DIR --base-artifact EXISTING_DIR --profile visual|full
Additional options:
  --evidence FILE        Required for seal; all logs/status/evidence are private state files
  --confirm CODE         Required for build, publish, deploy (existing phase confirmations)
  --wait-collector SEC   Verification collector timeout (default 180)
  --help                Offline help
source-fingerprint and dist-fingerprint require no cluster configuration.
Profiles are explicit; there is no default. State directories/files must be 0700/0600.
`;
export function parseArguments(argv) {
  const parsed = nodeParseArgs({
    args: argv,
    allowPositionals: true,
    strict: true,
    options: {
      help: { type: "boolean", short: "h" },
      context: { type: "string" },
      namespace: { type: "string" },
      release: { type: "string" },
      "ui-deployment": { type: "string" },
      "helm-config-name": { type: "string" },
      "state-dir": { type: "string" },
      "base-artifact": { type: "string" },
      profile: { type: "string" },
      evidence: { type: "string" },
      confirm: { type: "string" },
      "wait-collector": { type: "string" },
    },
  });
  if (parsed.values.help) return { help: true, waitCollector: 180 };
  requireCondition(
    parsed.positionals.length === 1 && PHASES.includes(parsed.positionals[0]),
    "exactly one valid phase is required; use --help",
  );
  const phase = parsed.positionals[0];
  const waitCollector = Number(parsed.values["wait-collector"] ?? "180");
  requireCondition(
    Number.isInteger(waitCollector) && waitCollector >= 0,
    "--wait-collector must be a nonnegative integer",
  );
  const args = {
    phase,
    help: false,
    waitCollector,
    evidence: parsed.values.evidence,
    confirm: parsed.values.confirm,
  };
  if (phase === "source-fingerprint" || phase === "dist-fingerprint") return args;
  const names = [
    "context",
    "namespace",
    "release",
    "ui-deployment",
    "helm-config-name",
    "state-dir",
    "base-artifact",
    "profile",
  ];
  const missing = names.filter((name) => !parsed.values[name]?.trim());
  requireCondition(
    !missing.length,
    "required rollout configuration: " + missing.map((name) => "--" + name).join(", "),
  );
  requireCondition(
    parsed.values.profile === "visual" || parsed.values.profile === "full",
    "--profile must explicitly select visual or full",
  );
  if (["build", "publish", "deploy"].includes(phase))
    requireCondition(args.confirm, "--confirm is required for " + phase);
  if (phase === "seal") requireCondition(args.evidence, "--evidence is required for seal");
  args.settings = {
    context: parsed.values.context,
    namespace: parsed.values.namespace,
    release: parsed.values.release,
    ui_deployment: parsed.values["ui-deployment"],
    helm_config_name: parsed.values["helm-config-name"],
    state_dir: path.resolve(parsed.values["state-dir"]),
    base_artifact: path.resolve(parsed.values["base-artifact"]),
    profile: parsed.values.profile,
  };
  return args;
}
function containers(resource) {
  return objects(at(resource, "spec", "template", "spec").containers);
}
function uiContainer(resource) {
  const matches = containers(resource).filter((item) => item.name === "ui");
  same(matches.length, 1, "expected one UI container");
  return matches[0];
}
export function chartContent(chart) {
  chart = clone(chart);
  delete chart.modtime;
  for (const group of ["templates", "files"]) {
    const files = chart[group] ?? [];
    same(new Set(files.map((file) => file.name)).size, files.length, "duplicate chart filename");
    chart[group] = files
      .map((file) => {
        const value = clone(file);
        delete value.modtime;
        return value;
      })
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }
  return chart;
}
export function chartEqual(actual, expected) {
  for (const group of ["templates", "files"]) {
    const a = Object.fromEntries((actual[group] ?? []).map((item) => [item.name, item]));
    const b = Object.fromEntries((expected[group] ?? []).map((item) => [item.name, item]));
    same(keys(a), keys(b), "chart named file inventory changed");
    for (const name of keys(a)) {
      const aa = clone(a[name]),
        bb = clone(b[name]);
      delete aa.modtime;
      delete bb.modtime;
      same(aa, bb, "chart named file bytes/metadata changed");
    }
  }
  same(
    chartContent(actual),
    chartContent(expected),
    "chart settings/defaults/schema/metadata changed",
  );
}
function blob(directory, descriptor) {
  requireCondition(/^sha256:[0-9a-f]{64}$/.test(descriptor.digest), "non-SHA256 image descriptor");
  return path.join(directory, descriptor.digest.slice(7));
}
export async function verifyDirectory(directory, expected) {
  const raw = await fs.readFile(path.join(directory, "manifest.json")),
    manifestDigest = "sha256:" + digest(raw);
  if (expected) same(manifestDigest, expected, "directory manifest digest changed");
  const manifest = JSON.parse(raw.toString());
  same(manifest.mediaType, "application/vnd.oci.image.manifest.v1+json", "non-OCI manifest");
  const configRaw = await fs.readFile(blob(directory, manifest.config));
  same("sha256:" + digest(configRaw), manifest.config.digest, "config blob digest");
  same(configRaw.length, manifest.config.size, "config blob size");
  const config = JSON.parse(configRaw.toString());
  same([config.os, config.architecture], ["linux", "amd64"], "image platform changed");
  same(config.config.User, "101:101", "runtime user changed");
  requireCondition(
    manifest.layers.length === config.rootfs.diff_ids.length && manifest.layers.length > 0,
    "rootfs layer count",
  );
  for (const [index, descriptor] of manifest.layers.entries()) {
    const file = blob(directory, descriptor);
    same(
      descriptor.mediaType,
      "application/vnd.oci.image.layer.v1.tar+gzip",
      "non-gzip image layer",
    );
    same((await fs.stat(file)).size, descriptor.size, "compressed blob size");
    same("sha256:" + (await fileDigest(file)), descriptor.digest, "compressed blob digest");
    same(
      "sha256:" + (await fileDigest(file, true)),
      config.rootfs.diff_ids[index],
      "uncompressed layer diff ID",
    );
  }
  return { manifest, config, digest: manifestDigest };
}
export class Rollout {
  settings;
  h;
  phase;
  from = 0;
  to = 0;
  constructor(settings, phase, runner = execute) {
    this.settings = settings;
    this.phase = phase;
    this.h = new Support(settings, (command, options) => this.run(command, options, runner));
  }
  state(name) {
    return path.join(this.settings.state_dir, name);
  }
  async put(name, value, raw = false) {
    await this.h.write(this.state(name), value, raw);
  }
  async redact(input) {
    for (const [key, value] of Object.entries(process.env))
      if (
        value &&
        (/PASSWORD|TOKEN|SECRET|ACCESS_KEY|PRIVATE_KEY/.test(key) || key === "CI_REGISTRY_USER")
      )
        this.h.secrets.add(value);
    for (const secret of [...this.h.secrets].sort((a, b) => b.length - a.length))
      input = input.split(secret).join("<redacted>");
    input = input
      .replace(/(authorization\s*[:=]\s*)[^\r\n]+/gi, "$1<redacted>")
      .replace(/(https?:\/\/)[^\s/@]+:[^\s/@]+@/g, "$1<redacted>@");
    if (await exists(this.state("baseline.json"))) {
      const baseline = await this.h.load("baseline.json");
      input = input.split(baseline.tag.split("/")[0]).join("<registry>");
    }
    return input;
  }
  async run(command, options, runner) {
    try {
      return await runner(command, options);
    } catch (error) {
      const diagnostic =
        error instanceof CommandFailure ? error.diagnostic : "command failed (details suppressed)";
      const name = `errors/${process.hrtime.bigint()}-${this.phase}-${path.basename(command[0])}.stderr.txt`;
      await this.put(name, await this.redact(diagnostic), true);
      throw new Error(
        path.basename(command[0]) + " failed; redacted diagnostic: " + this.state(name),
      );
    }
  }
  configure(baseline) {
    same(baseline.settings, this.settings, "baseline configuration/profile/artifact changed");
    this.from = baseline.revision;
    this.to = baseline.next_revision;
    requireCondition(Number.isInteger(this.from) && this.from > 0, "invalid baseline revision");
    same(this.to, this.from + 1, "invalid baseline target revision");
    this.h.revision = this.from;
    this.h.old = baseline.base_digest;
    this.h.images = baseline.held;
    this.h.inventory = keys(baseline.resources);
  }
  async setup() {
    const source = this.settings.base_artifact;
    await noSymlinks(source);
    requireCondition(
      (await fs.lstat(source)).isDirectory() && (await exists(path.join(source, "manifest.json"))),
      "existing cached directory base artifact required",
    );
    await noSymlinks(this.settings.state_dir);
    await fs.mkdir(this.settings.state_dir, { mode: 0o700 }).catch((error) => {
      if (error.code !== "EEXIST") throw error;
    });
    await this.h.privateState();
    if (await exists(this.state("baseline.json")))
      this.configure(await this.h.load("baseline.json"));
    else requireCondition(this.phase === "inspect", "run inspect to establish the baseline first");
  }
  async codeProof() {
    return Object.fromEntries(
      await Promise.all(
        [SCRIPT, path.join(HOME, "lib/ui-rollout-support.mjs")].map(async (file) => [
          path.relative(ROOT, file),
          await fileDigest(file),
        ]),
      ),
    );
  }
  async iconNoticeChecked(...roots) {
    for (const root of roots) {
      const file = path.join(root, "third-party-notices.txt"),
        info = await fs.lstat(file);
      requireCondition(
        info.isFile() && !info.isSymbolicLink(),
        "MIT icon notice missing or symlinked",
      );
      same(await fileDigest(file), ICON_NOTICE_SHA256, "MIT icon notice changed");
    }
  }
  async rootFor(image) {
    const store = await this.h.obj(["buildah", "info", "--format", "{{json .store}}"]);
    same(store.GraphDriverName, "vfs", "unexpected storage driver");
    const graph = text(store.GraphRoot),
      records = objects(
        JSON.parse(await fs.readFile(path.join(graph, "vfs-images/images.json"), "utf8")),
      );
    const record = records.find((item) => item.id === image.replace(/^sha256:/, ""));
    requireCondition(record, "cached image root missing");
    return path.join(graph, "vfs/dir", text(record.layer));
  }
  async cacheConfig(image) {
    return this.h.run([
      "skopeo",
      "inspect",
      "--raw",
      "--config",
      await this.h.storageReference(image),
    ]);
  }
  async baseChecked(b) {
    const result = await verifyDirectory(b.base_dir, b.base_digest),
      m = result.manifest;
    same(m.layers.length, b.base_layer_count, "base layer count changed");
    same(
      (await this.cacheConfig(m.config.digest)).toString("base64"),
      (await fs.readFile(blob(b.base_dir, m.config))).toString("base64"),
      "cached base configuration differs from exact directory source",
    );
    same(
      (await this.h.imageManifest(m.config.digest)).toString("base64"),
      (await fs.readFile(path.join(b.base_dir, "manifest.json"))).toString("base64"),
      "cached base primary manifest differs from exact directory source",
    );
    same(fingerprint(await tree(b.base_dir)), b.base_tree_sha256, "base artifact changed");
    return result;
  }
  async guard(registryUi) {
    const b = await this.h.load("baseline.json");
    this.configure(b);
    await this.h.status(this.from);
    const release = await this.h.release(this.from);
    same(fingerprint(release.chart), b.chart_raw_sha256, "stored current chart changed");
    same(digest(text(release.manifest)), b.manifest_sha256, "stored current manifest changed");
    same(await this.h.values(this.from), b.sparse, "sparse overrides changed");
    same(await this.h.values(this.from, true), b.effective, "effective settings changed");
    same(
      fingerprint(await tree(this.state("chart"))),
      b.chart_tree_sha256,
      "extracted chart changed",
    );
    const live = await this.h.liveResources(b.resources);
    same(this.h.stableLive(live, this.from), b.live, "live application resources drifted");
    same(
      this.h.snapshotContent(live, this.from, b.base_digest),
      b.snapshot,
      "Applied Chart Values changed",
    );
    await this.h.health(live, b.base_digest, b.backend_pods);
    for (const [reference, value] of Object.entries(b.registry_tags))
      same(
        await this.h.remoteDigest(reference),
        reference === b.tag ? (registryUi ?? value) : value,
        "registry current tag/digest drift",
      );
    await this.baseChecked(b);
    return b;
  }
  async inspect() {
    if (await exists(this.state("baseline.json"))) {
      await this.guard();
      console.log(`Revision ${this.from} baseline revalidated; no prior phase replayed.`);
      return;
    }
    const current = await this.h.obj([...this.h.H, "status", this.settings.release, "-o", "json"]);
    this.from = number(current.version);
    this.to = this.from + 1;
    requireCondition(Number.isInteger(this.from) && this.from > 0, "invalid Helm revision");
    await this.h.status(this.from);
    const release = await this.h.release(this.from),
      chart = release.chart;
    const sparse = await this.h.values(this.from),
      effective = await this.h.values(this.from, true);
    same(sparse, release.config, "sparse CLI/storage mismatch");
    const desired = await this.h.resources(text(release.manifest));
    this.h.inventory = keys(desired);
    const live = await this.h.liveResources(desired);
    for (const [key, resource] of Object.entries(desired)) {
      const expected = clone(resource);
      if (key === "ConfigMap/" + this.settings.helm_config_name + "-snapshot") delete expected.data;
      requireCondition(subset(expected, live[key]), "live resource differs from release");
    }
    const ui = text(uiContainer(desired["Deployment/" + this.settings.ui_deployment]).image);
    const [tag, baseDigest] = ui.split("@");
    requireCondition(
      tag && baseDigest && ui.split("@").length === 2,
      "UI image must use its current tag and pinned digest",
    );
    const { manifest: m } = await verifyDirectory(this.settings.base_artifact, baseDigest);
    const held = {},
      tags = {};
    const applicationImages = new Set(
      ["ui", "api", "worker"].map((key) => text(at(effective, key).image)),
    );
    for (const item of Object.values(desired))
      if (item.kind === "Deployment")
        for (const container of containers(item)) {
          const reference = text(container.image),
            name = reference.split("/").at(-1).split(":")[0];
          if (applicationImages.has(name)) {
            const [currentTag, pinned] = reference.split("@");
            requireCondition(currentTag && pinned, "application image is not pinned");
            same(
              await this.h.remoteDigest(currentTag),
              pinned,
              "application registry tag is not aligned",
            );
            if (name in held)
              same(held[name], pinned, "application image digest differs between containers");
            held[name] = pinned;
            tags[currentTag] = pinned;
          }
        }
    same(keys(held), [...applicationImages].sort(), "application image inventory missing");
    same(
      held[text(at(effective, "ui").image)],
      baseDigest,
      "UI image differs from configured application image",
    );
    const source = this.settings.base_artifact;
    const b = {
      revision: this.from,
      next_revision: this.to,
      tag,
      base_digest: baseDigest,
      settings: clone(this.settings),
      base_config_id: m.config.digest,
      base_layer_count: m.layers.length,
      base_dir: source,
      base_tree_sha256: fingerprint(await tree(source)),
      chart_raw_sha256: fingerprint(chart),
      chart_content_sha256: fingerprint(chartContent(chart)),
      manifest_sha256: digest(text(release.manifest)),
      held,
      registry_tags: tags,
      sparse,
      effective,
      resources: desired,
    };
    this.configure(b);
    b.live = this.h.stableLive(live, this.from);
    b.backend_pods = await this.h.health(live, baseDigest);
    b.snapshot = this.h.snapshotContent(live, this.from, baseDigest);
    same(
      (await this.cacheConfig(b.base_config_id)).toString("base64"),
      (await fs.readFile(blob(source, m.config))).toString("base64"),
      "current base cache config mismatch",
    );
    const cacheRaw = await this.h.imageManifest(b.base_config_id),
      cached = JSON.parse(cacheRaw.toString());
    same(cached.config, m.config, "cached base config descriptor mismatch");
    same(cached.layers.length, m.layers.length, "cached base layer count mismatch");
    b.cache_manifest_matches_directory = cacheRaw.equals(
      await fs.readFile(path.join(source, "manifest.json")),
    );
    requireCondition(
      b.cache_manifest_matches_directory,
      "current base primary manifest is not the verified directory artifact",
    );
    const root = await this.rootFor(b.base_config_id);
    b.license_sha256 = await fileDigest(path.join(root, LICENSE));
    same(
      b.license_sha256,
      await fileDigest(
        path.join(ROOT, "ui/node_modules/@fontsource-variable/atkinson-hyperlegible-next/LICENSE"),
      ),
      "cached/installed font license mismatch",
    );
    await this.iconNoticeChecked(
      path.join(ROOT, "ui/public"),
      path.join(root, "usr/share/nginx/html"),
    );
    b.icon_notice_sha256 = ICON_NOTICE_SHA256;
    await this.put("chart-original.json", chart);
    await this.put("sparse-original.json", sparse);
    await this.h.extract(chart, this.state("chart"));
    for (const chartDir of [this.state("chart"), path.join(ROOT, "helm")])
      same(
        this.h.normalMap(await this.h.render(chartDir, this.state("sparse-original.json")), 1),
        this.h.normalMap(desired, this.from),
        "chart rendered application resource difference",
      );
    same(
      await this.h.effective(chart.values, this.state("sparse-original.json"), "baseline"),
      effective,
      "deployed defaults/sparse effective values mismatch",
    );
    // Helm parses the local YAML defaults itself; no YAML library or alternate runtime is needed.
    same(
      await this.h.effective(
        await fs.readFile(path.join(ROOT, "helm/values.yaml")),
        this.state("sparse-original.json"),
        "local",
      ),
      effective,
      "local chart effective settings differ",
    );
    b.chart_tree_sha256 = fingerprint(await tree(this.state("chart")));
    await this.put("baseline.json", b);
    console.log(
      JSON.stringify(
        {
          revision: this.from,
          next_revision: this.to,
          profile: this.settings.profile,
          required_checks: PROFILES[this.settings.profile],
          resources: keys(desired).length,
          base_digest: baseDigest,
          base_layer_count: m.layers.length,
          base_cache_config_exact: true,
          cache_manifest_matches_directory: true,
          chart_raw_sha256: b.chart_raw_sha256,
          manifest_sha256: b.manifest_sha256,
        },
        null,
        2,
      ),
    );
  }
  async sealed() {
    const seal = await this.h.load("seal.json");
    await this.iconNoticeChecked(path.join(ROOT, "ui/public"), path.join(ROOT, "ui/dist"));
    same(seal.profile, this.settings.profile, "sealed verification profile changed");
    same(
      await freshTestProof(this.h, seal.fresh_ui_test_check, this.settings.profile, this.to),
      seal.fresh_ui_test_result,
      "fresh test result/status or tested source changed",
    );
    same(await this.codeProof(), seal.code_sha256, "operator/helper code changed after seal");
    same(await sourceFingerprint(), seal.source_sha256, "source changed after seal");
    same(await distFingerprint(), seal.dist_sha256, "dist changed after seal");
    same(
      await fileDigest(this.state("baseline.json")),
      seal.baseline_sha256,
      "baseline changed after seal",
    );
    for (const [file, checksum] of Object.entries(seal.evidence_files))
      same(
        await fileDigest(await this.h.privatePath(file, true)),
        checksum,
        "actual verification log/evidence changed",
      );
    return seal;
  }
  async sealPhase(evidence) {
    const b = await this.guard();
    await this.iconNoticeChecked(path.join(ROOT, "ui/public"), path.join(ROOT, "ui/dist"));
    const values = {
      source_sha256: await sourceFingerprint(),
      dist_sha256: await distFingerprint(),
      code_sha256: await this.codeProof(),
      profile: this.settings.profile,
    };
    if (!evidence) {
      console.log(
        JSON.stringify(
          { ...values, target_release: this.to, required_checks: PROFILES[this.settings.profile] },
          null,
          2,
        ),
      );
      return;
    }
    const { logs, testCheck, testResult } = await validateEvidence(
      this.h,
      evidence,
      this.settings.profile,
      this.to,
      values.source_sha256,
      values.dist_sha256,
    );
    const seal = {
      ...values,
      evidence_files: logs,
      baseline_sha256: await fileDigest(this.state("baseline.json")),
      fresh_ui_test_check: testCheck,
      fresh_ui_test_result: testResult,
      base_digest: b.base_digest,
      license_sha256: b.license_sha256,
    };
    await this.put("seal.json", seal);
    console.log("Build confirmation: " + fingerprint(seal));
  }
  async attempt(phase, confirmation, identity) {
    same(
      confirmation ?? null,
      identity,
      "explicit phase confirmation does not match reviewed inputs",
    );
    await this.put(phase + ".attempt.json", { phase, identity, started_unix: Date.now() / 1000 });
  }
  async localNamedReference(tag) {
    const store = await this.h.obj(["buildah", "info", "--format", "{{json .store}}"]);
    same(store.GraphDriverName, "vfs", "unexpected storage driver");
    return (
      "containers-storage:[vfs@" + text(store.GraphRoot) + "+" + text(store.RunRoot) + "]" + tag
    );
  }
  async overlay() {
    const b = await this.h.load("baseline.json");
    this.configure(b);
    const seal = await this.sealed();
    same(
      (await this.h.load("build.attempt.json")).identity,
      fingerprint(seal),
      "internal build gate mismatch",
    );
    const { manifest: base, config: baseConfig } = await this.baseChecked(b),
      artifact = this.state("artifact");
    same(fingerprint(await tree(artifact)), seal.dist_sha256, "snapshot artifact seal mismatch");
    requireCondition(
      !(await exists(this.state("container.json"))) && !(await exists(this.state("commit.json"))),
      "internal overlay has prior state; no replay permitted",
    );
    const container = (
      await this.h.run(["buildah", "from", "--pull=never", "--network=none", b.base_config_id])
    )
      .toString()
      .trim();
    await this.put("container.json", { container });
    let mounted = false;
    try {
      const root = (await this.h.run(["buildah", "mount", container])).toString().trim();
      mounted = true;
      const html = path.join(root, "usr/share/nginx/html"),
        info = await fs.lstat(html);
      requireCondition(
        info.isDirectory() &&
          !info.isSymbolicLink() &&
          (await fs.realpath(html)).startsWith((await fs.realpath(root)) + path.sep),
        "unsafe HTML root",
      );
      const outside = await runtimeTree(root);
      same(
        await fileDigest(path.join(root, LICENSE)),
        b.license_sha256,
        "base font license changed",
      );
      await fs.rm(html, { recursive: true });
      await fs.cp(artifact, html, { recursive: true, errorOnExist: true, force: false });
      await this.htmlModes(html, true);
      same(await runtimeTree(root), outside, "overlay changed runtime files outside HTML");
      same(
        this.contentHashes(await tree(html)),
        this.contentHashes(await tree(artifact)),
        "overlay HTML bytes differ from seal",
      );
      await this.h.run(["buildah", "umount", container]);
      mounted = false;
      const committed = await this.h.run(
        [
          "buildah",
          "commit",
          "--format",
          "oci",
          "--identity-label=false",
          "--created-annotation=false",
          "--disable-compression=false",
          "--pull=never",
          container,
        ],
        { timeout: 600 },
      );
      const ids = [...committed.toString().matchAll(/^(?:sha256:)?([0-9a-f]{64})$/gm)];
      same(ids.length, 1, "commit returned ambiguous image ID; reconcile without retry");
      const image = "sha256:" + ids[0][1];
      await this.put("commit.json", {
        image,
        seal_sha256: fingerprint(seal),
        commit_stdout_sha256: digest(committed),
      });
      const raw = await this.h.imageManifest(image),
        configRaw = await this.cacheConfig(image);
      await this.put("committed-manifest.json", raw, true);
      await this.put("committed-config.json", configRaw, true);
      const manifest = JSON.parse(raw.toString()),
        config = JSON.parse(configRaw.toString());
      same(config.config, baseConfig.config, "committed runtime config changed");
      same(
        config.rootfs.diff_ids.slice(0, -1),
        baseConfig.rootfs.diff_ids,
        "committed rootfs prefix changed",
      );
      same(manifest.layers.length, base.layers.length + 1, "expected one committed overlay layer");
      await this.h.run(
        [
          "buildah",
          "push",
          "--format",
          "oci",
          "--disable-compression=false",
          "--compression-format",
          "gzip",
          "--retry",
          "0",
          image,
          "dir:" + this.state("export"),
        ],
        { timeout: 900 },
      );
      const exported = JSON.parse(await fs.readFile(this.state("export/manifest.json"), "utf8"));
      same(
        exported.layers.at(-1),
        manifest.layers.at(-1),
        "export changed exact committed overlay descriptor",
      );
      same(exported.config, manifest.config, "export changed committed config descriptor");
      const assembled = clone(manifest);
      assembled.layers = [...base.layers, manifest.layers.at(-1)];
      const output = this.state("assembled-dir");
      await fs.mkdir(output, { mode: 0o700 });
      for (const [index, descriptor] of assembled.layers.entries()) {
        const source = blob(
            index === assembled.layers.length - 1 ? this.state("export") : b.base_dir,
            descriptor,
          ),
          target = blob(output, descriptor);
        // A generic base artifact can be on another filesystem; copy bytes without recompression.
        await fs.copyFile(source, target, constants.COPYFILE_EXCL);
        await fs.chmod(target, 0o600);
      }
      await this.put("assembled-dir/" + assembled.config.digest.slice(7), configRaw, true);
      await this.put(
        "assembled-dir/version",
        await fs.readFile(this.state("export/version")),
        true,
      );
      await this.put("assembled-dir/manifest.json", encode(assembled), true);
      await this.verifiedArtifact(image);
      await this.put("local-import.attempt.json", {
        image,
        source: output,
        destination: "existing local application tag",
      });
      await this.h.run(
        [
          "skopeo",
          "copy",
          "--preserve-digests",
          "dir:" + output,
          await this.localNamedReference(b.tag),
        ],
        { timeout: 900 },
      );
      requireCondition(
        (await this.h.imageManifest(image)).equals(
          await fs.readFile(path.join(output, "manifest.json")),
        ),
        "import did not retain exact assembled primary manifest",
      );
      const images = objects(
        JSON.parse((await this.h.run(["buildah", "images", "--json", "--no-trunc"])).toString()),
      );
      same(
        images.find((item) => item.id === image)?.names ?? null,
        [b.tag],
        "local import created an unexpected image name/alias",
      );
      await this.put("local-import.receipt.json", {
        image,
        digest: "sha256:" + (await fileDigest(path.join(output, "manifest.json"))),
      });
    } finally {
      try {
        if (mounted) await this.h.run(["buildah", "umount", container]);
      } finally {
        await this.h.run(["buildah", "rm", container]);
      }
    }
  }
  contentHashes(files) {
    return Object.fromEntries(Object.entries(files).map(([key, value]) => [key, value.sha256]));
  }
  async htmlModes(root, set = false) {
    const info = await fs.lstat(root),
      mode = info.isDirectory() ? 0o755 : 0o644;
    requireCondition(
      !info.isSymbolicLink() && (info.isDirectory() || info.isFile()),
      "unsafe HTML content",
    );
    if (set) await fs.chmod(root, mode);
    else same(info.mode & 0o7777, mode, "HTML file/directory readability modes changed");
    if (info.isDirectory())
      for (const name of await fs.readdir(root)) await this.htmlModes(path.join(root, name), set);
  }
  async verifiedArtifact(image) {
    const b = await this.h.load("baseline.json"),
      { manifest: base, config: bc } = await this.baseChecked(b);
    const { manifest: m, config: c, digest } = await verifyDirectory(this.state("assembled-dir"));
    same(m.layers.slice(0, -1), base.layers, "exact original compressed descriptor prefix changed");
    same(c.rootfs.diff_ids.slice(0, -1), bc.rootfs.diff_ids, "assembled rootfs prefix changed");
    same(c.config, bc.config, "assembled runtime configuration changed");
    image ??= text((await this.h.load("commit.json")).image);
    same(m.config.digest, image, "assembled config/image identity changed");
    requireCondition(
      (await fs.readFile(blob(this.state("assembled-dir"), m.config))).equals(
        await fs.readFile(this.state("committed-config.json")),
      ),
      "committed config bytes changed",
    );
    const committed = await this.h.load("committed-manifest.json");
    same(m.layers.at(-1), committed.layers.at(-1), "committed gzip overlay blob changed");
    const root = await this.rootFor(image),
      baseRoot = await this.rootFor(b.base_config_id),
      html = path.join(root, "usr/share/nginx/html");
    await this.iconNoticeChecked(html, this.state("artifact"));
    const actual = await tree(html),
      expected = await tree(this.state("artifact"));
    same(this.contentHashes(actual), this.contentHashes(expected), "sealed HTML content changed");
    same(fingerprint(expected), (await this.sealed()).dist_sha256, "sealed snapshot changed");
    await this.htmlModes(html);
    same(
      await runtimeTree(root),
      await runtimeTree(baseRoot),
      "committed runtime outside HTML changed",
    );
    same(
      await fileDigest(path.join(root, LICENSE)),
      b.license_sha256,
      "committed font license changed",
    );
    return { image, digest, directory: this.state("assembled-dir"), layers: m.layers.length };
  }
  cliConfig() {
    return Object.entries(this.settings).flatMap(([key, value]) => [
      "--" + key.replaceAll("_", "-"),
      value,
    ]);
  }
  async build(confirmation) {
    await this.guard();
    const seal = await this.sealed();
    await this.attempt("build", confirmation, fingerprint(seal));
    requireCondition(!(await exists(this.state("artifact"))), "artifact snapshot already exists");
    await fs.cp(path.join(ROOT, "ui/dist"), this.state("artifact"), {
      recursive: true,
      force: false,
      errorOnExist: true,
    });
    same(
      fingerprint(await tree(this.state("artifact"))),
      seal.dist_sha256,
      "artifact snapshot raced",
    );
    await this.h.run(
      ["buildah", "unshare", process.execPath, SCRIPT, "_overlay", ...this.cliConfig()],
      { timeout: 1500 },
    );
    await this.sealed();
    const image = text((await this.h.load("commit.json")).image),
      imported = await this.h.load("local-import.receipt.json");
    requireCondition(
      (await this.h.imageManifest(image)).equals(
        await fs.readFile(this.state("assembled-dir/manifest.json")),
      ),
      "local primary manifest changed",
    );
    await this.put("build.receipt.json", {
      ...imported,
      directory: this.state("assembled-dir"),
      seal_sha256: fingerprint(seal),
    });
    console.log(
      "One overlay commit, exact directory assembly and current local tag verified. Run plan next.",
    );
    console.log(JSON.stringify({ assembled_dir: this.state("assembled-dir") }, null, 2));
  }
  async checkedBuild() {
    const seal = await this.sealed(),
      built = await this.h.load("build.receipt.json");
    same(built.seal_sha256, fingerprint(seal), "build/verification seal mismatch");
    const b = await this.h.load("baseline.json"),
      { manifest: base, config: bc } = await this.baseChecked(b);
    const { manifest: m, config: c } = await verifyDirectory(built.directory, built.digest);
    same(m.layers.slice(0, -1), base.layers, "exact source compression prefix changed");
    same(c.config, bc.config, "published runtime configuration changed");
    same(c.rootfs.diff_ids.slice(0, -1), bc.rootfs.diff_ids, "published rootfs prefix changed");
    same(m.config.digest, built.image, "published image/config identity changed");
    requireCondition(
      (await fs.readFile(blob(built.directory, m.config))).equals(
        await fs.readFile(this.state("committed-config.json")),
      ),
      "published committed config bytes changed",
    );
    same(
      m.layers.at(-1),
      (await this.h.load("committed-manifest.json")).layers.at(-1),
      "published exact committed overlay descriptor changed",
    );
    same(
      fingerprint(await tree(this.state("artifact"))),
      seal.dist_sha256,
      "sealed build artifact snapshot changed",
    );
    requireCondition(
      (await this.h.imageManifest(built.image)).equals(
        await fs.readFile(path.join(built.directory, "manifest.json")),
      ),
      "local tag/image manifest changed",
    );
    const images = objects(
      JSON.parse((await this.h.run(["buildah", "images", "--json", "--no-trunc"])).toString()),
    );
    same(
      images.find((item) => item.id === built.image)?.names ?? null,
      [b.tag],
      "current local application tag/alias changed",
    );
    return built;
  }
  async plan() {
    const b = await this.guard(),
      built = await this.checkedBuild(),
      candidate = clone(b.sparse);
    const imageKey = text(at(b.effective, "ui").image);
    same(
      at(candidate, "image", "digests")[imageKey],
      b.base_digest,
      "existing UI sparse override missing",
    );
    at(candidate, "image", "digests")[imageKey] = built.digest;
    await this.put("sparse-upgrade.json", candidate);
    const expected = clone(b.effective);
    at(expected, "image", "digests")[imageKey] = built.digest;
    same(
      await this.h.effective(
        (await this.h.load("chart-original.json")).values,
        this.state("sparse-upgrade.json"),
        "candidate",
      ),
      expected,
      "effective settings changed beyond UI digest",
    );
    const command = [
      ...this.h.H,
      "upgrade",
      this.settings.release,
      this.state("chart"),
      "--reset-values",
      "-f",
      this.state("sparse-upgrade.json"),
      "--no-hooks",
      "--wait=legacy",
      "--timeout",
      "10m",
    ];
    const dry = await this.h.obj([...command, "--dry-run=client", "-o", "json"]);
    same(dry.version, this.to, "dry-run target revision");
    chartEqual(dry.chart, await this.h.load("chart-original.json"));
    same(dry.config, candidate, "dry-run sparse provenance changed");
    const desired = await this.h.resources(text(dry.manifest));
    const replacement = this.h.normalMap(b.resources, this.from);
    uiContainer(replacement["Deployment/" + this.settings.ui_deployment]).image =
      b.tag + "@" + built.digest;
    same(
      this.h.normalMap(desired, this.to),
      replacement,
      "rendered resources/checksums changed beyond UI image and collector revision bookkeeping",
    );
    await this.put("candidate-manifest.yaml", text(dry.manifest), true);
    const result = {
      ...built,
      candidate,
      effective: expected,
      resources: desired,
      command,
      seal_sha256: fingerprint(await this.sealed()),
      sparse_file_sha256: await fileDigest(this.state("sparse-upgrade.json")),
    };
    await this.put("plan.json", result);
    console.log("Publish/deploy confirmation: " + fingerprint(result));
  }
  async planned() {
    const result = await this.h.load("plan.json"),
      built = await this.checkedBuild();
    same(result.seal_sha256, fingerprint(await this.sealed()), "plan seal changed");
    same(result.digest, built.digest, "plan build identity changed");
    same(
      result.sparse_file_sha256,
      await fileDigest(this.state("sparse-upgrade.json")),
      "planned sparse input changed",
    );
    same(
      fingerprint(await tree(this.state("chart"))),
      (await this.h.load("baseline.json")).chart_tree_sha256,
      "planned chart changed",
    );
    return result;
  }
  async publish(confirmation) {
    const b = await this.guard(),
      p = await this.planned(),
      auth = await this.h.auth(true);
    try {
      await this.attempt("publish", confirmation, fingerprint(p));
      await this.h.run(
        [
          "skopeo",
          "copy",
          "--preserve-digests",
          "--authfile",
          "/proc/self/fd/3",
          "dir:" + p.directory,
          "docker://" + b.tag,
        ],
        { fd: auth.fd, timeout: 900 },
      );
    } finally {
      await auth.close();
    }
    same(await this.h.remoteDigest(b.tag), p.digest, "published directory digest mismatch");
    await this.guard(p.digest);
    await this.put("publish.receipt.json", { plan_sha256: fingerprint(p), digest: p.digest });
    console.log(
      "Exact directory artifact published to current UI tag. Deployment requires its own invocation.",
    );
  }
  async deploy(confirmation) {
    const p = await this.planned();
    same(
      await this.h.load("publish.receipt.json"),
      { plan_sha256: fingerprint(p), digest: p.digest },
      "publish receipt mismatch",
    );
    await this.guard(p.digest);
    const dry = await this.h.obj([...p.command, "--dry-run=client", "-o", "json"]);
    same(dry.version, this.to, "dry-run revision raced");
    chartEqual(dry.chart, await this.h.load("chart-original.json"));
    same(
      this.h.normalMap(await this.h.resources(text(dry.manifest)), this.to),
      this.h.normalMap(p.resources, this.to),
      "reviewed render changed",
    );
    same(dry.config, p.candidate, "reviewed sparse provenance changed");
    await this.guard(p.digest);
    await this.attempt("deploy", confirmation, fingerprint(p));
    const result = await this.h.obj([...p.command, "-o", "json"], { timeout: 720 });
    same(
      [result.version, at(result, "info").status],
      [this.to, "deployed"],
      "unexpected upgrade result",
    );
    await this.put("deploy.receipt.json", { plan_sha256: fingerprint(p), revision: this.to });
    console.log(`Revision ${this.to} deployed. Run verify and final browser review.`);
  }
  async verify(waitSeconds) {
    const b = await this.h.load("baseline.json"),
      p = await this.planned();
    this.configure(b);
    await this.h.status(this.to);
    const release = await this.h.release(this.to);
    chartEqual(release.chart, await this.h.load("chart-original.json"));
    same(
      this.h.normalMap(await this.h.resources(text(release.manifest)), this.to),
      this.h.normalMap(p.resources, this.to),
      "deployed resources differ from reviewed plan",
    );
    same(await this.h.values(this.to), p.candidate, "deployed sparse provenance changed");
    same(await this.h.values(this.to, true), p.effective, "deployed effective settings changed");
    const deadline = performance.now() + waitSeconds * 1000;
    for (;;) {
      const cm = await this.h.obj([
        ...this.h.K,
        "get",
        "configmap",
        this.settings.helm_config_name + "-snapshot",
        "-o",
        "json",
      ]);
      const current = object(JSON.parse(text(at(cm, "data")["snapshot.json"])));
      if (
        current.revision === this.to &&
        "merged" in current &&
        "overridden" in current &&
        !("status" in current)
      )
        break;
      requireCondition(
        performance.now() < deadline,
        "collector pending; rerun verify only, never redeploy",
      );
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
    const live = await this.h.liveResources(p.resources),
      expected = clone(b.live);
    uiContainer(expected["Deployment/" + this.settings.ui_deployment]).image =
      b.tag + "@" + p.digest;
    same(
      this.h.stableLive(live, this.to),
      expected,
      "live changes exceed UI and revision bookkeeping",
    );
    await this.h.health(live, p.digest, b.backend_pods);
    same(
      this.h.snapshotContent(live, this.to, p.digest),
      b.snapshot,
      "Applied Chart Values/provenance changed beyond UI digest",
    );
    for (const [reference, value] of Object.entries(b.registry_tags))
      same(
        await this.h.remoteDigest(reference),
        reference === b.tag ? p.digest : value,
        "registry/deployment digest alignment",
      );
    if (!(await exists(this.state("verify.receipt.json"))))
      await this.put("verify.receipt.json", {
        plan_sha256: fingerprint(p),
        revision: this.to,
        digest: p.digest,
      });
    console.log(
      "Cluster/chart/sparse/effective/provenance and backend invariants verified. Native feature acceptance remains parent-owned.",
    );
    console.log(
      JSON.stringify(
        { assembled_dir: this.state("assembled-dir"), next_base_artifact: p.directory },
        null,
        2,
      ),
    );
  }
  async dispatch(args) {
    if (await exists(this.state("baseline.json")))
      this.configure(await this.h.load("baseline.json"));
    if (["build", "publish", "deploy"].includes(this.phase)) {
      if (await exists(this.state(this.phase + ".receipt.json"))) {
        console.log("Phase already has a genuine receipt; no operation repeated. Use verify.");
        return;
      }
      requireCondition(
        !(await exists(this.state(this.phase + ".attempt.json"))),
        "partial operation requires manual reconciliation; no replay",
      );
    }
    switch (this.phase) {
      case "inspect":
        await this.inspect();
        break;
      case "fingerprints":
      case "seal":
        if (await exists(this.state("seal.json")))
          console.log("Existing seal revalidated: " + fingerprint(await this.sealed()));
        else await this.sealPhase(this.phase === "seal" ? args.evidence : undefined);
        break;
      case "build":
        await this.build(args.confirm);
        break;
      case "plan":
        if (await exists(this.state("plan.json")))
          console.log("Existing plan revalidated: " + fingerprint(await this.planned()));
        else await this.plan();
        break;
      case "publish":
        await this.publish(args.confirm);
        break;
      case "deploy":
        await this.deploy(args.confirm);
        break;
      case "verify":
        await this.verify(args.waitCollector);
        break;
      default:
        throw new Error("invalid operational phase");
    }
  }
  async locked(args) {
    const file = await this.h.privatePath(this.state("operator.lock"));
    const lock = await fs.open(
      file,
      constants.O_RDWR | constants.O_CREAT | constants.O_NOFOLLOW,
      0o600,
    );
    try {
      await this.h.privatePath(file, true);
      // flock acts on the inherited open description; this parent FD retains the OS lock.
      await this.h.run(["flock", "--nonblock", "3"], { fd: lock.fd });
      await this.dispatch(args);
    } finally {
      await lock.close();
    }
  }
}
export async function main(argv = process.argv.slice(2)) {
  const args = parseArguments(argv);
  if (args.help) {
    console.log(HELP);
    return;
  }
  if (args.phase === "source-fingerprint") {
    console.log(await sourceFingerprint());
    return;
  }
  if (args.phase === "dist-fingerprint") {
    console.log(await distFingerprint());
    return;
  }
  requireCondition(args.settings && args.phase, "missing operational configuration");
  process.umask(0o077);
  const rollout = new Rollout(args.settings, args.phase);
  await rollout.setup();
  if (args.phase === "_overlay") {
    requireCondition(
      process.env._CONTAINERS_USERNS_CONFIGURED === "done" &&
        process.geteuid() === 0 &&
        (await exists(rollout.state("build.attempt.json"))),
      "internal overlay requires parent build gate/user namespace",
    );
    await rollout.overlay();
    return;
  }
  await rollout.locked(args);
}
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main().catch((error) => {
    console.error(
      "STOP: " +
        (error instanceof SyntaxError
          ? "invalid JSON (details suppressed)"
          : error instanceof Error
            ? error.message
            : "operation failed"),
    );
    process.exitCode = 1;
  });
}
