import selectorParser from "postcss-selector-parser";
import type { Plugin } from "postcss";

const guard = selectorParser().astSync(
  ':where(:root:not([data-hover-input="none"]), :root:not([data-hover-input="none"]) *)',
).first.first;

export function hoverPolicy(): Plugin {
  return {
    postcssPlugin: "application-hover-input-policy",
    Once(root) {
      root.walkRules((rule) => {
        if (!rule.selector.includes(":hover")) return;
        rule.selector = selectorParser((selectors) => {
          selectors.walkPseudos((pseudo) => {
            if (pseudo.value !== ":hover" || pseudo.next()?.toString().includes("data-hover-input"))
              return;
            pseudo.parent?.insertAfter(pseudo, guard.clone());
          });
        }).processSync(rule.selector);
      });
    },
  };
}
