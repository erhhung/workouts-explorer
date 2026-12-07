import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import prettier from "../ui/node_modules/prettier/index.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const opaqueInline = new Set([
  "inlineCode",
  "link",
  "linkReference",
  "image",
  "imageReference",
  "html",
]);

async function parse(source) {
  // The Markdown parser comes from the repository's exactly pinned Prettier.
  return (await prettier.__debug.parse(source, { parser: "markdown" })).ast;
}

function meaning(node) {
  return Object.fromEntries(
    Object.entries(node)
      .filter(([key]) => key !== "position")
      .map(([key, value]) => [
        key,
        key === "value" && node.type === "text"
          ? value.replace(/[ \t\r\n]+/g, " ")
          : Array.isArray(value)
            ? value.map((child) => (child && typeof child === "object" ? meaning(child) : child))
            : value && typeof value === "object"
              ? meaning(value)
              : value,
      ]),
  );
}

function paragraphTokens(source, node, continuation) {
  const spans = new Map();
  let unsupported = false;
  function collect(child) {
    if (child.type === "break") unsupported = true;
    if (opaqueInline.has(child.type)) {
      const { start, end } = child.position;
      const raw = source.slice(start.offset, end.offset);
      if (raw.includes("\n")) unsupported = true;
      spans.set(start.offset, { end: end.offset, raw });
    } else child.children?.forEach(collect);
  }
  node.children.forEach(collect);
  if (unsupported) return null;

  const tokens = [];
  let token = "";
  const flush = () => {
    if (token) tokens.push(token);
    token = "";
  };
  for (let offset = node.position.start.offset; offset < node.position.end.offset;) {
    const opaque = spans.get(offset);
    if (opaque) {
      token += opaque.raw;
      offset = opaque.end;
    } else if (source[offset] === "\n") {
      flush();
      offset++;
      if (source.startsWith(continuation, offset)) offset += continuation.length;
      else {
        const leading = source.slice(offset).match(/^[ \t]*/)[0];
        offset += leading.length;
        if (continuation.includes(">")) {
          const quotes = source.slice(offset).match(/^(?:>[ \t]*)+/)?.[0];
          if (quotes) offset += quotes.length;
        }
      }
    } else if (/[ \t\r]/.test(source[offset])) {
      flush();
      offset++;
    } else token += source[offset++];
  }
  flush();
  return tokens;
}

export async function reflowMarkdown(source, width = 100) {
  const ast = await parse(source);
  const edits = [];
  function visit(node) {
    if (["code", "table", "html", "heading", "definition", "yaml", "toml"].includes(node.type))
      return;
    if (node.type !== "paragraph") {
      node.children?.forEach(visit);
      return;
    }
    const start = node.position.start.offset,
      end = node.position.end.offset;
    const raw = source.slice(start, end);
    if (
      raw.includes("{{") ||
      node.children.every(
        (child) =>
          ["image", "link", "text"].includes(child.type) &&
          (child.type !== "text" || !child.value.trim()),
      )
    )
      return;
    const lineStart = source.lastIndexOf("\n", start - 1) + 1;
    const prefix = source.slice(lineStart, start);
    if (!/^[ \t>]*(?:(?:[-+*]|\d+[.)])[ \t]+)?$/.test(prefix)) return;
    const continuation = prefix.replace(/[^ \t>]/g, " ");
    const words = paragraphTokens(source, node, continuation);
    if (!words?.length) return;
    const lines = [];
    let line = "";
    for (const word of words) {
      if (line && prefix.length + line.length + 1 + word.length > width) {
        // A newly exposed list/heading marker would change Markdown structure.
        if (/^(?:[-+*]|\d+[.)]|#{1,6}|>)$/.test(word)) {
          const split = line.lastIndexOf(" ");
          if (split !== -1) {
            lines.push(line.slice(0, split));
            line = line.slice(split + 1);
          }
        } else {
          lines.push(line);
          line = "";
        }
      }
      line += (line ? " " : "") + word;
    }
    lines.push(line);
    const replacement = lines.join("\n" + continuation);
    if (replacement !== raw) edits.push({ start, end, replacement });
  }
  visit(ast);
  let result = source;
  for (const edit of edits.sort((a, b) => b.start - a.start))
    result = result.slice(0, edit.start) + edit.replacement + result.slice(edit.end);
  assert.deepEqual(
    meaning(await parse(result)),
    meaning(ast),
    "Markdown meaning or literal content changed during reflow",
  );
  return result;
}

async function privateDocuments(directory) {
  const entries = await readdir(directory, { withFileTypes: true }).catch((error) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) return privateDocuments(file);
      return entry.isFile() && file.endsWith(".md") ? [file] : [];
    }),
  );
  return nested.flat();
}

export async function formatProjectMarkdown(write = false) {
  const config = JSON.parse(await readFile(path.join(root, ".prettierrc.json"), "utf8"));
  const width = config.printWidth;
  const tracked = execFileSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", "*.md"],
    { cwd: root, encoding: "utf8" },
  )
    .split("\0")
    .filter(Boolean)
    .map((file) => path.join(root, file));
  const files = [
    ...new Set([
      ...tracked,
      ...(await privateDocuments(path.join(root, "docs/internal"))),
      ...(await privateDocuments(path.join(root, "deploy/internal"))),
    ]),
  ].sort();
  const changes = [];
  for (const file of files) {
    if (!(await stat(file).catch(() => null))?.isFile()) continue;
    const before = await readFile(file, "utf8");
    let after;
    try {
      after = await reflowMarkdown(before, width);
      assert.equal(await reflowMarkdown(after, width), after, "Markdown reflow is not idempotent");
    } catch (error) {
      throw new Error(`${path.relative(root, file)}: ${error.message}`, { cause: error });
    }
    if (after !== before) changes.push({ file, before, after });
  }
  const template = path.join(root, "helm/README.md.gotmpl");
  const beforeTemplate = await readFile(template, "utf8");
  const start = beforeTemplate.indexOf("# Workouts Explorer Helm Chart");
  const end = beforeTemplate.indexOf('{{ template "helm-docs.versionFooter" . }}');
  assert.ok(start > 0 && end > start, "Unexpected Helm documentation template layout");
  const afterTemplate =
    beforeTemplate.slice(0, start) +
    (await reflowMarkdown(beforeTemplate.slice(start, end), width)) +
    beforeTemplate.slice(end);
  if (afterTemplate !== beforeTemplate)
    changes.push({ file: template, before: beforeTemplate, after: afterTemplate });

  const generated = path.join(root, "helm/README.md");
  if (write) {
    for (const change of changes)
      if (change.file !== generated) await writeFile(change.file, change.after);
    const before = await readFile(generated, "utf8");
    execFileSync("helm-docs", ["--chart-search-root", "helm", "--sort-values-order", "file"], {
      cwd: root,
      stdio: "inherit",
    });
    const after = await readFile(generated, "utf8");
    assert.deepEqual(
      meaning(await parse(after)),
      meaning(await parse(before)),
      "Generated Helm guide meaning changed",
    );
    const reflowed = await reflowMarkdown(after, width);
    if (reflowed !== after) {
      const actual = after.split("\n"),
        wanted = reflowed.split("\n");
      const line = actual.findIndex((text, index) => text !== wanted[index]);
      throw new Error(
        `Generated Helm prose needs a template fix at line ${line + 1}: ${JSON.stringify(actual[line])} -> ${JSON.stringify(wanted[line])}`,
      );
    }
  }
  const names = changes.map((change) => path.relative(root, change.file));
  console.log(
    JSON.stringify({ width, filesChecked: files.length, write, changed: names }, null, 2),
  );
  if (!write && names.length) process.exitCode = 1;
  return names;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await formatProjectMarkdown(process.argv.includes("--write"));
}
