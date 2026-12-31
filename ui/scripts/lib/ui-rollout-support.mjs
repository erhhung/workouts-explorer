/** UI-only rollout primitives. Importing this module performs no I/O or subprocess work. */
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { createGunzip, gunzipSync } from "node:zlib";
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
export const PROFILES = {
  visual: ["targeted-ui-tests", "typecheck", "production-build", "focused-browser-check"],
  full: ["full-ui-tests", "typecheck", "production-build", "full-browser-check"],
};
export function requireCondition(ok, message) {
  if (!ok) throw new Error(message);
}
export function object(value) {
  requireCondition(
    value !== null && typeof value === "object" && !Array.isArray(value),
    "expected JSON object",
  );
  return value;
}
export function at(value, ...keys) {
  for (const key of keys) value = object(value)[key];
  return object(value);
}
export function text(value) {
  requireCondition(typeof value === "string", "expected JSON string");
  return value;
}
export function number(value) {
  requireCondition(
    typeof value === "number" && Number.isFinite(value),
    "expected finite JSON number",
  );
  return value;
}
export function array(value) {
  requireCondition(Array.isArray(value), "expected JSON array");
  return value;
}
export function objects(value) {
  return array(value).map(object);
}
export function keys(value) {
  return Object.keys(value).sort(compareUnicode);
}
function compareUnicode(a, b) {
  const aa = Array.from(a, (c) => c.codePointAt(0));
  const bb = Array.from(b, (c) => c.codePointAt(0));
  for (let i = 0; i < Math.min(aa.length, bb.length); i++)
    if (aa[i] !== bb[i]) return aa[i] - bb[i];
  return aa.length - bb.length;
}
function quote(value) {
  return JSON.stringify(value).replace(
    /[\u007f-\uffff]/g,
    (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"),
  );
}
/** Compact, sorted, ASCII-escaped JSON, matching the former source/dist hash format. */
export function canonicalJson(value) {
  if (value === null || typeof value === "boolean") return String(value);
  if (typeof value === "string") return quote(value);
  if (typeof value === "number") {
    requireCondition(Number.isFinite(value), "non-finite JSON number");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  const item = object(value);
  return (
    "{" +
    keys(item)
      .map((key) => quote(key) + ":" + canonicalJson(item[key]))
      .join(",") +
    "}"
  );
}
export function encode(value) {
  return Buffer.from(canonicalJson(value));
}
export function digest(value) {
  return createHash("sha256").update(value).digest("hex");
}
export function fingerprint(value) {
  return digest(encode(value));
}
export function same(actual, expected, message) {
  requireCondition(
    canonicalJson(actual) === canonicalJson(expected),
    message + " (values suppressed)",
  );
}
export function clone(value) {
  return structuredClone(value);
}
export async function exists(file) {
  try {
    await fs.lstat(file);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}
export class CommandFailure extends Error {
  diagnostic;
  constructor(diagnostic) {
    super("command failed");
    this.diagnostic = diagnostic;
  }
}
export const execute = async (command, options = {}) => {
  requireCondition(command.length > 0, "empty command");
  return new Promise((resolve, reject) => {
    const child = spawn(command[0], command.slice(1), {
      cwd: ROOT,
      stdio: ["pipe", "pipe", "pipe", ...(options.fd === undefined ? [] : [options.fd])],
    });
    const out = [],
      err = [];
    let timedOut = false;
    const timer = setTimeout(
      () => {
        timedOut = true;
        child.kill("SIGKILL");
      },
      (options.timeout ?? 180) * 1000,
    );
    child.stdout.on("data", (chunk) => out.push(chunk));
    child.stderr.on("data", (chunk) => err.push(chunk));
    child.stdin.on("error", () => {
      /* An early child failure can close stdin first. */
    });
    child.on("error", () => {
      clearTimeout(timer);
      reject(new CommandFailure("unable to start command"));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0 && !timedOut) resolve(Buffer.concat(out));
      else
        reject(
          new CommandFailure(
            (timedOut ? "command timed out" : `exit ${code}`) +
              "\n" +
              Buffer.concat(err).toString(),
          ),
        );
    });
    child.stdin.end(options.data);
  });
};
export async function fileDigest(file, uncompressed = false) {
  const hash = createHash("sha256");
  const sink = new Writable({
    write(chunk, _encoding, done) {
      hash.update(chunk);
      done();
    },
  });
  if (uncompressed) await pipeline(createReadStream(file), createGunzip(), sink);
  else await pipeline(createReadStream(file), sink);
  return hash.digest("hex");
}
export async function noSymlinks(file) {
  let current = path.resolve(file);
  for (;;) {
    if (await exists(current))
      requireCondition(!(await fs.lstat(current)).isSymbolicLink(), "symlink in guarded path");
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
}
export async function tree(directory) {
  const rootStat = await fs.lstat(directory);
  requireCondition(
    rootStat.isDirectory() && !rootStat.isSymbolicLink(),
    "artifact directory missing or symlinked",
  );
  const result = {};
  async function walk(parent) {
    for (const name of (await fs.readdir(parent)).sort(compareUnicode)) {
      const file = path.join(parent, name),
        info = await fs.lstat(file);
      requireCondition(!info.isSymbolicLink(), "symlink in artifact tree");
      if (info.isFile())
        result[path.relative(directory, file)] = {
          sha256: await fileDigest(file),
          mode: info.mode & 0o7777,
        };
      else {
        requireCondition(info.isDirectory(), "special file in artifact tree");
        await walk(file);
      }
    }
  }
  await walk(directory);
  return result;
}
export async function runtimeTree(root) {
  const result = {};
  async function walk(parent) {
    for (const name of await fs.readdir(parent)) {
      const file = path.join(parent, name),
        relative = path.relative(root, file);
      if (relative === "usr/share/nginx/html") continue;
      const info = await fs.lstat(file);
      const record = [info.mode, info.uid, info.gid, info.rdev];
      if (info.isFile()) record.push(await fileDigest(file));
      else if (info.isSymbolicLink()) record.push(await fs.readlink(file));
      result[relative] = record;
      if (info.isDirectory()) await walk(file);
    }
  }
  await walk(root);
  return result;
}
export async function sourceFingerprint(root = ROOT) {
  const output = await new Promise((resolve, reject) => {
    const child = spawn(
      "git",
      [
        "ls-files",
        "-z",
        "--cached",
        "--others",
        "--exclude-standard",
        "--",
        "ui",
        "VERSION",
        "docs/osm-resumable-rebuild.md",
      ],
      { cwd: root, stdio: ["ignore", "pipe", "pipe"] },
    );
    const chunks = [];
    child.stdout.on("data", (chunk) => chunks.push(chunk));
    child.stderr.resume();
    child.on("error", () => reject(new Error("unable to enumerate UI source inputs")));
    child.on("close", (code) =>
      code === 0
        ? resolve(Buffer.concat(chunks))
        : reject(new Error("unable to enumerate UI source inputs")),
    );
  });
  const result = {};
  for (const name of [...new Set(output.toString().split("\0").filter(Boolean))].sort(
    compareUnicode,
  )) {
    if (name.startsWith("ui/dist/") || name.startsWith("ui/node_modules/")) continue;
    const file = path.join(root, name);
    await noSymlinks(file);
    result[name] =
      (await exists(file)) && (await fs.lstat(file)).isFile() ? await fileDigest(file) : "$DELETED";
  }
  return fingerprint(result);
}
export async function distTree(root = ROOT) {
  const result = await tree(path.join(root, "ui/dist"));
  requireCondition(
    "index.html" in result &&
      "build-info.json" in result &&
      keys(result).some((name) => name.startsWith("assets/") && name.endsWith(".js")),
    "production dist is incomplete",
  );
  return result;
}
export async function distFingerprint(root = ROOT) {
  return fingerprint(await distTree(root));
}
export { sourceFingerprint as source_fingerprint, distFingerprint as dist_fingerprint };
/** kubectl may print a List, one object, or adjacent JSON documents for multi-document input. */
export function parseJsonDocuments(input) {
  const source = input.toString();
  const result = [];
  function add(value) {
    if (Array.isArray(value)) {
      value.forEach(add);
      return;
    }
    const item = object(value);
    if (
      item.kind === "List" ||
      (typeof item.kind === "string" && item.kind.endsWith("List") && Array.isArray(item.items))
    ) {
      array(item.items).forEach(add);
    } else result.push(item);
  }
  let start = 0;
  while (start < source.length) {
    while (/\s/.test(source[start] ?? "") && start < source.length) start++;
    if (start === source.length) break;
    requireCondition(
      source[start] === "{" || source[start] === "[",
      "invalid resource JSON stream",
    );
    let depth = 0,
      quoted = false,
      escaped = false,
      end = start;
    for (; end < source.length; end++) {
      const c = source[end];
      if (quoted) {
        if (escaped) escaped = false;
        else if (c === "\\") escaped = true;
        else if (c === '"') quoted = false;
      } else if (c === '"') quoted = true;
      else if (c === "{" || c === "[") depth++;
      else if (c === "}" || c === "]") {
        depth--;
        if (depth === 0) break;
      }
    }
    requireCondition(
      depth === 0 && !quoted && end < source.length,
      "incomplete resource JSON stream",
    );
    add(JSON.parse(source.slice(start, end + 1)));
    start = end + 1;
  }
  return result;
}
export function stripClientTimestamps(value) {
  if (Array.isArray(value)) return value.map(stripClientTimestamps);
  if (value === null || typeof value !== "object") return value;
  const result = {};
  for (const [key, item] of Object.entries(value)) {
    result[key] = stripClientTimestamps(item);
    if (
      key === "metadata" &&
      item !== null &&
      typeof item === "object" &&
      !Array.isArray(item) &&
      object(item).creationTimestamp === null
    )
      delete object(result[key]).creationTimestamp;
  }
  return result;
}
export function resourcesFromJson(input, inventory) {
  const result = {};
  for (const raw of parseJsonDocuments(input)) {
    const item = object(stripClientTimestamps(raw));
    const metadata = at(item, "metadata");
    if ("helm.sh/hook" in object(metadata.annotations ?? {})) continue;
    const kind = text(item.kind),
      name = text(metadata.name);
    requireCondition(kind !== "Job" && kind !== "CronJob", "non-hook job would be reconciled");
    const key = kind + "/" + name;
    requireCondition(!(key in result), "duplicate rendered resource");
    result[key] = item;
  }
  requireCondition(keys(result).length > 0, "empty non-hook application resource inventory");
  if (inventory)
    same(keys(result), [...inventory].sort(compareUnicode), "baseline resource inventory changed");
  return result;
}
export function subset(expected, actual) {
  if (Array.isArray(expected))
    return (
      Array.isArray(actual) &&
      expected.length === actual.length &&
      expected.every((v, i) => subset(v, actual[i]))
    );
  if (expected !== null && typeof expected === "object") {
    return (
      actual !== null &&
      typeof actual === "object" &&
      !Array.isArray(actual) &&
      Object.entries(expected).every(
        ([key, value]) => key in object(actual) && subset(value, object(actual)[key]),
      )
    );
  }
  return expected === actual;
}
export class Support {
  settings;
  root;
  run;
  H;
  K;
  revision = 0;
  old = "";
  images = {};
  inventory;
  secrets = new Set();
  constructor(settings, run, root = ROOT) {
    this.settings = settings;
    this.root = root;
    this.run = run;
    this.H = ["helm", "--kube-context", settings.context, "-n", settings.namespace];
    this.K = ["kubectl", "--context", settings.context, "-n", settings.namespace];
  }
  async obj(command, options) {
    return object(JSON.parse((await this.run(command, options)).toString()));
  }
  async privateState() {
    const state = this.settings.state_dir;
    await noSymlinks(state);
    const info = await fs.lstat(state);
    requireCondition(
      info.isDirectory() && info.uid === process.getuid() && (info.mode & 0o7777) === 0o700,
      "state directory must be owned and private 0700",
    );
  }
  async privatePath(file, existing = false) {
    await this.privateState();
    file = path.resolve(file);
    const relative = path.relative(this.settings.state_dir, file);
    requireCondition(
      relative !== "" &&
        !relative.startsWith(".." + path.sep) &&
        relative !== ".." &&
        !path.isAbsolute(relative),
      "artifact must be inside private state directory",
    );
    await noSymlinks(file);
    if (existing) {
      const info = await fs.lstat(file);
      requireCondition(
        info.isFile() && info.uid === process.getuid() && (info.mode & 0o7777) === 0o600,
        "private evidence file must be owned and mode 0600",
      );
    }
    return file;
  }
  async write(file, value, raw = false) {
    file = await this.privatePath(file);
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    await this.privatePath(file);
    const handle = await fs.open(
      file,
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
      0o600,
    );
    try {
      await handle.writeFile(raw ? value : Buffer.concat([encode(value), Buffer.from("\n")]));
      await handle.sync();
    } finally {
      await handle.close();
    }
    const parent = await fs.open(path.dirname(file), "r");
    try {
      await parent.sync();
    } finally {
      await parent.close();
    }
  }
  async load(name) {
    return JSON.parse(
      await fs.readFile(
        await this.privatePath(path.join(this.settings.state_dir, name), true),
        "utf8",
      ),
    );
  }
  async release(revision) {
    const secret = await this.obj([
      ...this.K,
      "get",
      "secret",
      `sh.helm.release.v1.${this.settings.release}.v${revision}`,
      "-o",
      "json",
    ]);
    const encoded = Buffer.from(text(at(secret, "data").release), "base64").toString();
    return object(JSON.parse(gunzipSync(Buffer.from(encoded, "base64")).toString()));
  }
  async status(revision) {
    same(
      (await this.run(["kubectl", "config", "current-context"])).toString().trim(),
      this.settings.context,
      "current context changed",
    );
    const current = await this.obj([...this.H, "status", this.settings.release, "-o", "json"]);
    same(
      [current.version, at(current, "info").status],
      [revision, "deployed"],
      "release revision/status changed or another Helm operation is pending",
    );
    const history = array(
      JSON.parse(
        (await this.run([...this.H, "history", this.settings.release, "-o", "json"])).toString(),
      ),
    );
    same(
      Math.max(...history.map((item) => Number(object(item).revision))),
      revision,
      "unexpected Helm history",
    );
  }
  async values(revision, all = false) {
    return this.obj([
      ...this.H,
      "get",
      "values",
      this.settings.release,
      "--revision",
      String(revision),
      "-o",
      "json",
      ...(all ? ["--all"] : []),
    ]);
  }
  async convert(manifest) {
    return this.run(
      [...this.K, "create", "--dry-run=client", "--validate=false", "-f", "-", "-o", "json"],
      { data: manifest },
    );
  }
  async resources(manifest) {
    return resourcesFromJson(await this.convert(manifest), this.inventory);
  }
  normalized(item, revision, live = false) {
    item = clone(item);
    const name = item.metadata.name,
      config = this.settings.helm_config_name;
    if (name === config + "-reference" && item.kind === "ConfigMap") {
      const ref = object(JSON.parse(text(at(item, "data")["reference.json"])));
      same(ref.revision, revision, "reference revision mismatch");
      ref.revision = "$REVISION";
      at(item, "data")["reference.json"] = canonicalJson(ref);
    }
    if (name === config + "-snapshot" && item.kind === "ConfigMap") {
      const annotations = at(item, "metadata", "annotations");
      same(
        annotations["workouts-explorer.io/helm-revision"],
        String(revision),
        "snapshot annotation revision mismatch",
      );
      annotations["workouts-explorer.io/helm-revision"] = "$REVISION";
      const snapshot = object(JSON.parse(text(at(item, "data")["snapshot.json"])));
      same(snapshot.revision, revision, "snapshot revision mismatch");
      if (live)
        requireCondition(
          "merged" in snapshot && "overridden" in snapshot && !("status" in snapshot),
          "Applied Chart Values collector is pending/unavailable",
        );
      else same(snapshot, { status: "pending", revision }, "unexpected rendered snapshot shape");
      at(item, "data")["snapshot.json"] = live ? "$COLLECTED_SNAPSHOT" : "$PENDING_SNAPSHOT";
    }
    if (name === config && item.kind === "Role") {
      let matched = 0;
      for (const rule of objects(item.rules))
        if (canonicalJson(rule.resources ?? null) === '["secrets"]') {
          same(
            rule.resourceNames,
            [`sh.helm.release.v1.${this.settings.release}.v${revision}`],
            "collector RBAC revision mismatch",
          );
          rule.resourceNames = ["$RELEASE_SECRET"];
          matched++;
        }
      same(matched, 1, "collector RBAC rule missing");
    }
    return item;
  }
  normalMap(items, revision, live = false) {
    return Object.fromEntries(
      Object.entries(items).map(([key, item]) => [key, this.normalized(item, revision, live)]),
    );
  }
  stableLive(items, revision) {
    const result = this.normalMap(items, revision, true);
    for (const item of Object.values(result)) {
      delete item.status;
      for (const key of ["resourceVersion", "managedFields", "generation"])
        delete item.metadata[key];
      delete object(item.metadata.annotations ?? {})["deployment.kubernetes.io/revision"];
    }
    return result;
  }
  snapshotContent(items, revision, newDigest) {
    const value = object(
      JSON.parse(
        text(
          at(items["ConfigMap/" + this.settings.helm_config_name + "-snapshot"], "data")[
            "snapshot.json"
          ],
        ),
      ),
    );
    same(value.revision, revision, "collector revision");
    requireCondition(
      "merged" in value && "overridden" in value && !("status" in value),
      "collector has not produced Applied Chart Values",
    );
    delete value.collectedAt;
    value.revision = this.revision;
    return object(JSON.parse(canonicalJson(value).split(newDigest).join(this.old)));
  }
  async extract(chart, target) {
    requireCondition(
      !array(chart.dependencies ?? []).length && !chart.lock,
      "chart dependencies unsupported",
    );
    await this.write(path.join(target, "Chart.yaml"), encode(chart.metadata), true);
    await this.write(path.join(target, "values.yaml"), encode(chart.values), true);
    if (chart.schema)
      await this.write(
        path.join(target, "values.schema.json"),
        Buffer.from(chart.schema, "base64"),
        true,
      );
    for (const item of [...chart.templates, ...(chart.files ?? [])]) {
      requireCondition(
        !path.isAbsolute(item.name) && !item.name.split("/").includes(".."),
        "unsafe chart filename",
      );
      await this.write(path.join(target, item.name), Buffer.from(item.data, "base64"), true);
    }
  }
  async render(chart, sparse) {
    return this.resources(
      (
        await this.run([
          ...this.H,
          "template",
          this.settings.release,
          chart,
          "--is-upgrade",
          "--no-hooks",
          "-f",
          sparse,
        ])
      ).toString(),
    );
  }
  async effective(defaults, sparse, label) {
    const target = path.join(this.settings.state_dir, "effective-" + label);
    await this.write(path.join(target, "Chart.yaml"), {
      apiVersion: "v2",
      name: "value-comparison",
      version: "0.1.0",
    });
    await this.write(
      path.join(target, "values.yaml"),
      Buffer.isBuffer(defaults) ? defaults : encode(defaults),
      true,
    );
    await this.write(
      path.join(target, "templates/values.yaml"),
      "apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: comparison\ndata:\n  values: {{ .Values | mustToJson | quote }}\n",
      true,
    );
    const rendered = await this.run([...this.H, "template", "comparison", target, "-f", sparse]);
    const documents = parseJsonDocuments(await this.convert(rendered));
    same(documents.length, 1, "effective values comparison must render one object");
    return object(JSON.parse(text(at(documents[0], "data").values)));
  }
  async liveResources(desired) {
    const items = await this.obj([...this.K, "get", ...keys(desired), "-o", "json"]);
    same(items.kind, "List", "unexpected kubectl resource list");
    const result = {};
    for (const raw of objects(items.items)) {
      const item = raw,
        key = text(item.kind) + "/" + text(at(item, "metadata").name);
      requireCondition(!(key in result), "duplicate live resource");
      result[key] = item;
    }
    same(keys(result), keys(desired), "live resource inventory differs from release");
    return result;
  }
  async health(items, expectedDigest, baselinePods) {
    const deployments = Object.fromEntries(
      Object.entries(items).filter(([, item]) => item.kind === "Deployment"),
    );
    requireCondition(
      "Deployment/" + this.settings.ui_deployment in deployments,
      "UI Deployment missing",
    );
    if (this.inventory)
      same(
        keys(deployments),
        this.inventory.filter((key) => key.startsWith("Deployment/")).sort(),
        "baseline Deployment inventory changed",
      );
    for (const item of Object.values(items))
      if (item.kind === "PersistentVolumeClaim") {
        same(at(item, "status").phase, "Bound", "storage claim is not Bound");
        same(
          at(item, "status", "capacity").storage,
          at(item, "spec", "resources", "requests").storage,
          "storage capacity differs from requested capacity",
        );
      }
    const pods = objects(
      (
        await this.obj([
          ...this.K,
          "get",
          "pods",
          "-l",
          `app.kubernetes.io/instance=${this.settings.release}`,
          "-o",
          "json",
        ])
      ).items,
    );
    const roster = {};
    for (const deployment of Object.values(deployments)) {
      const spec = at(deployment, "spec"),
        state = object(deployment.status ?? {}),
        count = number(spec.replicas);
      requireCondition(
        number(state.observedGeneration ?? 0) >= number(deployment.metadata.generation) &&
          ["replicas", "updatedReplicas", "readyReplicas", "availableReplicas"].every(
            (key) => (state[key] ?? 0) === count,
          ) &&
          (state.unavailableReplicas ?? 0) === 0,
        "Deployment unhealthy or rolling",
      );
      const selected = pods.filter((pod) =>
        Object.entries(at(spec, "selector", "matchLabels")).every(
          ([key, value]) => at(pod, "metadata", "labels")[key] === value,
        ),
      );
      same(selected.length, count, "unexpected/terminating Pod or replica count");
      for (const pod of selected) {
        requireCondition(
          !at(pod, "metadata").deletionTimestamp && at(pod, "status").phase === "Running",
          "Pod is not stable",
        );
        const statuses = Object.fromEntries(
          objects(at(pod, "status").containerStatuses ?? []).map((item) => [text(item.name), item]),
        );
        for (const container of objects(at(spec, "template", "spec").containers)) {
          const state = statuses[text(container.name)] ?? {},
            reference = text(container.image);
          requireCondition(reference.includes("@sha256:"), "unpinned deployed container");
          const wanted = reference.split("@")[1];
          requireCondition(
            state.ready === true && text(state.imageID ?? "").endsWith("@" + wanted),
            "Pod digest/readiness mismatch",
          );
          const short = reference.split("/").at(-1).split(":")[0];
          if (short in this.images)
            same(
              wanted,
              deployment.metadata.name === this.settings.ui_deployment && container.name === "ui"
                ? expectedDigest
                : this.images[short],
              "held image digest",
            );
          if (deployment.metadata.name !== this.settings.ui_deployment)
            roster[text(at(pod, "metadata").uid) + "/" + text(container.name)] = {
              imageID: state.imageID,
              containerID: state.containerID ?? null,
              restarts: state.restartCount ?? null,
            };
        }
      }
    }
    if (baselinePods) same(roster, baselinePods, "non-UI Pods changed");
    return roster;
  }
  async auth(push = false) {
    let payload;
    if (push) {
      const baseline = await this.load("baseline.json"),
        tag = text(baseline.tag),
        registry = tag.split("/")[0];
      const setting = (name) =>
        (process.env[name] ?? "").replace(/^https:\/\//, "").replace(/\/+$/, "");
      same(setting("CI_REGISTRY"), registry, "CI registry does not match deployed registry");
      same(
        setting("CI_REGISTRY_PATH"),
        tag.slice(0, tag.lastIndexOf("/")),
        "CI registry project does not match deployment",
      );
      const user = process.env.CI_REGISTRY_USER,
        password = process.env.CI_REGISTRY_PASSWORD;
      requireCondition(user && password, "push credentials unavailable");
      payload = encode({
        auths: { [registry]: { auth: Buffer.from(user + ":" + password).toString("base64") } },
      });
    } else {
      const deployment = await this.obj([
        ...this.K,
        "get",
        "deployment",
        this.settings.ui_deployment,
        "-o",
        "json",
      ]);
      const names = objects(at(deployment, "spec", "template", "spec").imagePullSecrets ?? []);
      same(names.length, 1, "expected one existing registry pull secret");
      const secret = await this.obj([
        ...this.K,
        "get",
        "secret",
        text(names[0].name),
        "-o",
        "json",
      ]);
      payload = Buffer.from(text(at(secret, "data")[".dockerconfigjson"]), "base64");
    }
    const config = object(JSON.parse(payload.toString()));
    for (const item of Object.values(at(config, "auths")).map(object)) {
      for (const key of ["password", "username", "identitytoken", "registrytoken", "auth"])
        if (item[key]) this.secrets.add(text(item[key]));
      if (item.auth) {
        const decoded = Buffer.from(text(item.auth), "base64").toString();
        this.secrets.add(decoded);
        decoded
          .split(":")
          .filter(Boolean)
          .forEach((value) => this.secrets.add(value));
      }
    }
    const file = path.join(this.settings.state_dir, ".registry-auth-" + randomUUID());
    try {
      await this.write(file, payload, true);
      const handle = await fs.open(file, "r");
      try {
        await fs.unlink(file);
        return handle;
      } catch (error) {
        await handle.close();
        throw error;
      }
    } finally {
      await fs.rm(file, { force: true });
      payload.fill(0);
    }
  }
  async remoteDigest(reference) {
    const auth = await this.auth();
    try {
      return (
        "sha256:" +
        digest(
          await this.run(
            [
              "skopeo",
              "inspect",
              "--raw",
              "--authfile",
              "/proc/self/fd/3",
              "docker://" + reference,
            ],
            { fd: auth.fd },
          ),
        )
      );
    } finally {
      await auth.close();
    }
  }
  async storageReference(image) {
    const id = image.replace(/^sha256:/, "");
    requireCondition(/^[0-9a-f]{64}$/.test(id), "full local image ID required");
    const store = await this.obj(["buildah", "info", "--format", "{{json .store}}"]);
    same(store.GraphDriverName, "vfs", "unexpected local storage driver");
    return (
      "containers-storage:[vfs@" + text(store.GraphRoot) + "+" + text(store.RunRoot) + "]@" + id
    );
  }
  async imageManifest(image) {
    return this.run(["skopeo", "inspect", "--raw", await this.storageReference(image)]);
  }
}
export async function freshTestProof(support, check, profile, targetRelease) {
  requireCondition(profile in PROFILES, "explicit verification profile required");
  const classification = profile === "visual" ? "fresh-targeted-ui-suite" : "fresh-full-ui-suite";
  requireCondition(
    check.classification === classification &&
      check.fresh_run === true &&
      check.target_release === targetRelease,
    "fresh test classification/release mismatch",
  );
  const statusPath = await support.privatePath(check.status_log, true),
    logPath = await support.privatePath(check.log, true);
  requireCondition(statusPath !== logPath, "status and test log must be separate files");
  same(await fileDigest(statusPath), check.status_sha256, "fresh test status hash changed");
  same(await fileDigest(logPath), check.sha256, "fresh test log hash changed");
  const status = JSON.parse(await fs.readFile(statusPath, "utf8"));
  requireCondition(
    status.passed === true && status.running === false && status.exit_code === 0,
    "fresh UI test run has not successfully finished",
  );
  requireCondition(
    typeof status.run_id === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(status.run_id),
    "fresh test run requires a unique UUID run_id",
  );
  const command = status.command,
    paths = status.test_paths;
  requireCondition(
    Array.isArray(command) &&
      command.length &&
      command.every((value) => typeof value === "string" && value.trim() && !value.includes("\0")),
    "fresh test command argv missing",
  );
  requireCondition(
    [status.started_unix, status.finished_unix].every(
      (value) => typeof value === "number" && Number.isFinite(value),
    ) &&
      0 < status.started_unix &&
      status.started_unix < status.finished_unix &&
      status.finished_unix <= Date.now() / 1000,
    "fresh test start/finish timestamps invalid",
  );
  requireCondition(
    Array.isArray(paths) &&
      paths.every((value) => typeof value === "string") &&
      new Set(paths).size === paths.length,
    "fresh test paths must be a unique list",
  );
  if (profile === "visual")
    requireCondition(paths.length > 0, "targeted proof requires explicit test paths");
  else
    requireCondition(
      !paths.length &&
        [
          ["npm", "test"],
          ["npm", "run", "test"],
          ["npm", "--prefix", "ui", "test"],
          ["npm", "--prefix", "ui", "run", "test"],
        ].some((value) => canonicalJson(value) === canonicalJson(command)),
      "full-suite proof requires an unfiltered npm test command and empty test_paths",
    );
  for (const name of paths) {
    requireCondition(
      !path.isAbsolute(name) &&
        !name.split("/").includes("..") &&
        path.normalize(name) === name &&
        name.startsWith("ui/") &&
        /\.(test|spec)\.[cm]?[jt]sx?$/.test(name),
      "test paths must identify repository-relative UI test files",
    );
    const file = path.join(support.root, name);
    await noSymlinks(file);
    requireCondition((await fs.lstat(file)).isFile(), "targeted test file missing or symlinked");
    if (profile === "visual")
      requireCondition(
        command.includes(name) || command.includes(name.slice(3)),
        "targeted test path absent from command argv",
      );
  }
  const testedSource = await sourceFingerprint(support.root);
  requireCondition(
    status.source_before === testedSource && status.source_after === testedSource,
    "fresh test source snapshot does not match final UI sources",
  );
  const log = (await fs.readFile(logPath, "utf8")).replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "");
  const cases = [...log.matchAll(/Tests\s+(\d+)\s+passed/g)],
    files = [...log.matchAll(/Test Files\s+(\d+)\s+passed/g)];
  const casesPassed = Number(cases.at(-1)?.[1] ?? 0),
    filesPassed = Number(files.at(-1)?.[1] ?? 0);
  requireCondition(casesPassed > 0 && filesPassed > 0, "complete fresh test summary missing");
  return {
    classification,
    fresh_run: true,
    target_release: targetRelease,
    run_id: status.run_id.toLowerCase(),
    command,
    test_paths: paths,
    started_unix: status.started_unix,
    finished_unix: status.finished_unix,
    tested_ui_source_sha256: testedSource,
    cases_passed: casesPassed,
    files_passed: filesPassed,
    log: logPath,
    log_sha256: check.sha256,
    status_log: statusPath,
    status_sha256: check.status_sha256,
  };
}
export async function validateEvidence(
  support,
  file,
  profile,
  targetRelease,
  sourceSha256,
  distSha256,
) {
  requireCondition(profile in PROFILES, "explicit verification profile required");
  file = await support.privatePath(file, true);
  const proof = JSON.parse(await fs.readFile(file, "utf8"));
  same(proof.profile, profile, "verification profile mismatch");
  same(proof.source_sha256, sourceSha256, "evidence source fingerprint mismatch");
  same(proof.dist_sha256, distSha256, "evidence build fingerprint mismatch");
  same(
    keys(object(proof.checks)),
    [...PROFILES[profile]].sort(),
    "verification check inventory mismatch",
  );
  const logs = { [file]: await fileDigest(file) };
  for (const check of Object.values(proof.checks)) {
    requireCondition(check.result === "passed", "incomplete verification");
    const log = await support.privatePath(text(check.log), true),
      bytes = await fs.readFile(log);
    requireCondition(bytes.toString().trim(), "verification log is empty");
    same(digest(bytes), check.sha256, "verification log fingerprint");
    logs[log] = text(check.sha256);
  }
  const testCheck = proof.checks[profile === "visual" ? "targeted-ui-tests" : "full-ui-tests"];
  const testResult = await freshTestProof(support, testCheck, profile, targetRelease);
  logs[text(testResult.status_log)] = text(testResult.status_sha256);
  return { logs, testCheck, testResult };
}
