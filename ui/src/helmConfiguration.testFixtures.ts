import type { HelmConfiguration, HelmNode } from "./AdminHelmConfiguration";
const leaf = (
  key: string,
  value: string,
  state: HelmNode["state"],
  extra: Partial<HelmNode> = {},
): HelmNode => ({
  key,
  path: `api.${key}`,
  kind: "scalar",
  value,
  state,
  help: `Help for ${key}`,
  redacted: false,
  children: [],
  ...extra,
});
const overridden: HelmNode[] = [
  {
    key: "api",
    path: "api",
    kind: "object",
    value: "3 keys",
    state: "changed",
    help: "HTTP API and authentication settings.",
    redacted: false,
    children: [
      leaf("passwordMinimumLength", "20", "changed", { defaultValue: "12" }),
      leaf("sessionLifetime", '"6h"', "explicit", { defaultValue: '"6h"' }),
      leaf("private", "[redacted]", "changed", { redacted: true, defaultValue: "[redacted]" }),
    ],
  },
];
export const helmConfigurationFixture: HelmConfiguration = {
  formatVersion: 1,
  releaseName: "test-release",
  namespace: "test",
  revision: 7,
  chartVersion: "0.1.0",
  collectedAt: "2026-11-30T12:00:00Z",
  overridden,
  merged: [
    {
      ...overridden[0],
      value: "4 keys",
      children: [
        ...overridden[0].children,
        leaf("pageSizeMaximum", "100", "default", { defaultValue: "100" }),
      ],
    },
  ],
};
