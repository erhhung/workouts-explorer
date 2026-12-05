import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const sourceRoot = fileURLToPath(new URL("../src/", import.meta.url));

export function sourceFiles(directory = sourceRoot) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? sourceFiles(file) : [file];
  });
}

export function readApplicationStyles() {
  return ["common", "user", "admin"]
    .map((role) => readFileSync(path.join(sourceRoot, role, "styles.css"), "utf8"))
    .join("\n");
}
