import { build as esbuild } from "esbuild";
import { fileURLToPath } from "node:url";

export function build(options) {
  return esbuild({
    ...options,
    inject:
      options.platform === "browser"
        ? [fileURLToPath(new URL("./fixture-input.ts", import.meta.url)), ...(options.inject ?? [])]
        : options.inject,
  });
}
