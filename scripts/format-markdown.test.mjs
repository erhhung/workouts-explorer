import assert from "node:assert/strict";
import test from "node:test";
import { reflowMarkdown } from "./format-markdown.mjs";

test("reflow wraps ordinary prose and preserves conventional tokens and inline literals", async () => {
  const source =
    "A writer sets 64MB and uses 16px with v84 while preserving `literal words and 4GiB` in a long paragraph that must wrap consistently.\n";
  const formatted = await reflowMarkdown(source, 60);
  assert.ok(formatted.split("\n").every((line) => line.length <= 60));
  for (const token of ["64MB", "16px", "v84", "`literal words and 4GiB`"])
    assert.ok(formatted.includes(token));
  assert.equal(await reflowMarkdown(formatted, 60), formatted);
});

test("nested list and blockquote continuation prefixes retain their structure", async () => {
  const source =
    "> 1. A long list paragraph inside a quotation that must continue with the correct indentation when it is reflowed.\n>    It contains ordinary words.\n";
  const formatted = await reflowMarkdown(source, 55);
  assert.ok(formatted.includes("\n>    "));
  assert.ok(formatted.split("\n").every((line) => line.length <= 55));
  assert.equal(await reflowMarkdown(formatted, 55), formatted);
});

test("code, tables, hard breaks and long links keep their raw literal content", async () => {
  const blocks =
    "```sh\nprintf '%s  %s' '64MB' 'a literal with multiple spaces'\n```\n\n| Setting | Description |\n|---|---|\n| `v84` | A table row deliberately longer than the preferred print width. |\n";
  assert.equal(await reflowMarkdown(blocks, 30), blocks);
  const hardBreak = "A deliberately explicit  \nhard line break.\n";
  assert.equal(await reflowMarkdown(hardBreak, 20), hardBreak);
  const link =
    "[reference](https://example.invalid/a/very/long/literal/path/that/must/not/be/split)";
  const formatted = await reflowMarkdown("See " + link + " for details.\n", 30);
  assert.ok(formatted.includes(link));
});

test("wrapping does not expose a new Markdown list marker", async () => {
  const source =
    "Some ordinary words followed by a separated - marker and more ordinary words in the paragraph.\n";
  const formatted = await reflowMarkdown(source, 43);
  assert.ok(!formatted.includes("\n- "));
});
