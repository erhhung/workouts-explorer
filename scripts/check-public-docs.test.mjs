import assert from "node:assert/strict";
import test from "node:test";
import { privateDocumentationIssues } from "./check-public-docs.mjs";

test("public hostnames and conventional example addresses remain allowed", () => {
  assert.deepEqual(
    privateDocumentationIssues(
      "https://workouts.erhhungyuan.com\nsender@example.invalid\nuser@example.com\n`helm/values.local.yaml`\nhttp://localhost:8080",
    ),
    [],
  );
});

test("private addresses and internal domains are caught even in examples", () => {
  const issues = privateDocumentationIssues(
    "```yaml\naddress: homelab@erhhungyuan.com\nregistry: harbor.fourteeners.local/library\ncollector: collector.monitoring.svc.cluster.local:4317\n```",
  );
  assert.equal(issues.length, 3);
  assert.deepEqual(
    issues.map((issue) => issue.line),
    [2, 3, 4],
  );
});
