import { expect, test } from "vitest";
import type { JobDetail } from "../../common/api";
import { createJobSnapshots } from "./jobSnapshots";

function job(created: number, updatedAt = "2026-12-24T12:00:00Z"): JobDetail {
  return {
    id: "job",
    trigger: "manual",
    status: "running",
    attempt: 0,
    children: [],
    cancelRequested: false,
    retriedByJobIds: [],
    createdAt: updatedAt,
    updatedAt,
    progress: {
      current: created,
      total: 90,
      filesDiscovered: 90,
      filesSucceeded: created,
      filesFailed: 0,
      filesSkipped: 0,
      workoutsCreated: created,
      workoutsUpdated: 0,
      workoutsUnchanged: 0,
      workoutsRejected: 0,
      workoutsCreatedWithRoute: created,
    },
  };
}

test("shares entire snapshots in both directions and rejects older server versions", () => {
  const snapshots = createJobSnapshots(),
    initial = job(1);
  snapshots.observe(initial);
  const next = job(7, "2026-12-24T12:01:00Z");
  snapshots.observe(next);
  expect(snapshots.detail(initial).progress).toEqual(next.progress);
  expect(snapshots.summary(initial).progress).toEqual(next.progress);
  snapshots.observe(job(2));
  expect(snapshots.summary(initial).progress.workoutsCreated).toBe(7);
  expect(snapshots.summary({ ...initial, id: "other" }).progress.workoutsCreated).toBe(1);
});

test("out-of-order responses with equal server timestamps cannot undo a newer request", () => {
  const snapshots = createJobSnapshots();
  const olderRequest = snapshots.startRequest(),
    newerRequest = snapshots.startRequest();
  snapshots.observe(job(8), newerRequest);
  snapshots.observe(job(2), olderRequest);
  expect(snapshots.summary(job(0)).progress.workoutsCreated).toBe(8);
});

test("newer history updates terminal results and route stats without erasing detail context", () => {
  const snapshots = createJobSnapshots(),
    initial = {
      ...job(1),
      results: { workoutsCreated: 1 },
      source: {
        sourceId: "source",
        generation: 1,
        displayName: "Exports",
        sourceType: "health-auto-export-local",
      },
    };
  snapshots.observe(initial);
  const terminal = {
    ...job(9, "2026-12-24T12:05:00Z"),
    status: "succeeded" as const,
    routeStats: {
      total: 9,
      processed: 9,
      running: 0,
      succeeded: 9,
      failed: 0,
      canceled: 0,
      superseded: 0,
    },
  };
  snapshots.observe(terminal);
  const detail = snapshots.detail(initial);
  expect(detail.status).toBe("succeeded");
  expect(detail.results?.workoutsCreated).toBe(9);
  expect(detail.results?.workoutsCreatedWithRoute).toBe(9);
  expect(detail.routeStats).toEqual(terminal.routeStats);
  expect(detail.source).toEqual(initial.source);
});
