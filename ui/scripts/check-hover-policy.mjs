import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import postcss from "postcss";
import selectorParser from "postcss-selector-parser";

let count = 0;
for (const name of await readdir(new URL("../dist/assets/", import.meta.url))) {
  if (!name.endsWith(".css")) continue;
  const css = postcss.parse(
    await readFile(new URL(`../dist/assets/${name}`, import.meta.url), "utf8"),
  );
  css.walkRules((rule) => {
    selectorParser((selectors) =>
      selectors.walkPseudos((pseudo) => {
        if (pseudo.value !== ":hover") return;
        count++;
        assert.ok(
          pseudo.next()?.toString().includes("data-hover-input"),
          `${name}: unguarded ${rule.selector}`,
        );
      }),
    ).processSync(rule.selector);
  });
}
assert.ok(count > 40);
console.log(`Global input-modality gating verified for all ${count} compiled hover selectors.`);
