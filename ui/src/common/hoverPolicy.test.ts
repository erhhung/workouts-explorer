import postcss from "postcss";
import { expect, test } from "vitest";
import { hoverPolicy } from "../../build/hoverPolicy";

const transform = (css: string) => postcss([hoverPolicy()]).process(css, { from: undefined }).css;

test("every hover branch is gated without changing active, focus, selected or opened state branches", () => {
  const css = transform(
    '.row:hover, .selected, .button:active, .button:focus-visible, [data-state="open"] {color:red}',
  );
  expect(css).toContain(".row:hover:where(");
  expect(css).toContain('data-hover-input="none"');
  expect(css).toContain('.selected, .button:active, .button:focus-visible, [data-state="open"]');
});
test("nested alternatives and negated hover retain their nonhover semantics", () => {
  const css = transform(
    ".item:is(:hover,:focus-visible),.item:not(:hover),.item:has(.child:hover){color:red}",
  );
  expect(css.match(/data-hover-input/g)).toHaveLength(6);
  expect(css).toContain(":focus-visible");
  expect(css).toContain(":not(:hover:where(");
});
test("escaped class names and attribute values are not hover pseudo-classes", () => {
  const css = '.literal\\:hover, [data-value=":hover"] {color:red}';
  expect(transform(css)).toBe(css);
});
test("the policy is idempotent across CSS imports and repeated processing", () => {
  const once = transform("@media (min-width:40rem){.a:hover{color:red}}");
  expect(transform(once)).toBe(once);
});
