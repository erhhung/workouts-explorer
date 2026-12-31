import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hoverPolicy } from "./build/hoverPolicy";

const version = readFileSync(fileURLToPath(new URL("../VERSION", import.meta.url)), "utf8").trim();
if (!/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(version))
  throw new Error("VERSION must contain an application version");
const epoch = process.env.SOURCE_DATE_EPOCH;
if (epoch !== undefined && epoch !== "" && !/^\d+$/.test(epoch))
  throw new Error("SOURCE_DATE_EPOCH must contain whole Unix seconds");
const builtAt = new Date(epoch ? Number(epoch) * 1000 : Date.now()).toISOString();
const buildInfo = { version, builtAt };

export default defineConfig({
  css: { postcss: { plugins: [hoverPolicy()] } },
  define: { __APP_BUILD_INFO__: JSON.stringify(buildInfo) },
  plugins: [
    {
      name: "application-build-info",
      generateBundle() {
        this.emitFile({
          type: "asset",
          fileName: "build-info.json",
          source: JSON.stringify(buildInfo) + "\n",
        });
      },
    },
    {
      name: "osm-rebuild-contract",
      enforce: "pre",
      resolveId(source) {
        if (source === "virtual:osm-rebuild-contract") return "\0osm-rebuild-contract";
      },
      load(id) {
        if (id !== "\0osm-rebuild-contract") return;
        const path = fileURLToPath(new URL("../docs/osm-resumable-rebuild.md", import.meta.url));
        this.addWatchFile(path);
        return `export default ${JSON.stringify(readFileSync(path, "utf8"))};`;
      },
    },
    react(),
  ],
  build: {
    rollupOptions: {
      output: {
        onlyExplicitManualChunks: true,
        manualChunks(id) {
          const file = id.replace(/\\/g, "/");
          if (
            file.includes("/node_modules/@radix-ui/") ||
            /\/src\/common\/components\/(?:AccountMenu|PreferencesDialog|Dialog|PreferenceSelect|DateFormat)\.tsx$/.test(
              file,
            )
          )
            return "workspace-ui";
          if (
            /\/src\/common\/components\/(?:DataTable|PageNavigation|TableViewport|TableCellValue|TextAction|TableActionMenuContent|SearchField|CheckboxPicker)\.tsx$/.test(
              file,
            ) ||
            /\/src\/common\/(?:tableLayout|tableMessages|useTableRowDividers)\.ts$/.test(file)
          )
            return "table-ui";
        },
      },
    },
  },
  server: {
    proxy: {
      "/api": "http://localhost:8080",
      "/swagger": "http://localhost:8080",
    },
  },
  test: {
    // UI tooling has separate Node tests; application tests run in jsdom.
    include: ["src/**/*.{test,spec}.?(c|m)[jt]s?(x)"],
    environment: "jsdom",
    setupFiles: "./src/test-setup.ts",
  },
});
