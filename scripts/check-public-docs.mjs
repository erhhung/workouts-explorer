import { execFileSync } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const exampleEmailDomains =
  /^(?:example\.(?:com|org|net|invalid|test)|(?:[^.]+\.)+example\.(?:com|org|net|invalid|test))$/i;

export function privateDocumentationIssues(source) {
  const issues = [];
  for (const [index, line] of source.split("\n").entries()) {
    const emails =
      line.match(/[A-Za-z0-9.!#$%&'*+/=?^_{|}~-]+@(?:[A-Za-z0-9_-]+\.)+[A-Za-z]{2,}/g) ?? [];
    if (emails.some((email) => !exampleEmailDomains.test(email.split("@")[1])))
      issues.push({ line: index + 1, reason: "non-example e-mail address" });
    if (
      /(?:[a-z0-9_-]+\.)+(?:local|lan|home|internal)(?![a-z0-9_.-])/i.test(line) ||
      /fourteeners(?:\\)?\.local/i.test(line)
    )
      issues.push({ line: index + 1, reason: "local/internal hostname" });
  }
  return issues;
}

async function check() {
  const files = execFileSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", "*.md"],
    { cwd: root, encoding: "utf8" },
  )
    .split("\0")
    .filter(Boolean);
  files.push("helm/README.md.gotmpl");
  let failures = 0;
  for (const name of files) {
    const file = path.join(root, name);
    if (!(await stat(file).catch(() => null))?.isFile()) continue;
    for (const issue of privateDocumentationIssues(await readFile(file, "utf8"))) {
      console.error(`${name}:${issue.line}: ${issue.reason}`);
      failures++;
    }
  }
  const values = await readFile(path.join(root, "helm/values.yaml"), "utf8");
  const comments = values
    .split("\n")
    .map((line) => (line.trimStart().startsWith("#") ? line : ""))
    .join("\n");
  for (const issue of privateDocumentationIssues(comments)) {
    console.error(`helm/values.yaml:${issue.line}: ${issue.reason}`);
    failures++;
  }
  if (failures) process.exitCode = 1;
  else
    console.log(
      `Public documentation privacy verified (${files.length} documents and values comments).`,
    );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await check();
