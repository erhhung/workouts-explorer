import type { JobDetail, JobSummary } from "../../common/api";

function summary(job: JobSummary): JobSummary {
  return {
    id: job.id,
    operation: job.operation,
    trigger: job.trigger,
    status: job.status,
    displayStatus: job.displayStatus,
    cancelRequested: job.cancelRequested,
    progress: job.progress,
    routeStats: job.routeStats,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    startedAt: job.startedAt,
    terminalAt: job.terminalAt,
  };
}

export function createJobSnapshots() {
  let serial = 0;
  const seen = new WeakMap<JobSummary, number>();
  const latest = new Map<string, { job: JobSummary; order: number }>();
  const observe = (job: JobSummary, requestOrder?: number) => {
    if (seen.has(job)) return;
    const order = requestOrder ?? ++serial;
    seen.set(job, order);
    const previous = latest.get(job.id);
    if (previous) {
      const before = Date.parse(previous.job.updatedAt),
        after = Date.parse(job.updatedAt);
      if (after < before || (after === before && order < previous.order)) return;
    }
    latest.set(job.id, { job: summary(job), order });
  };
  return {
    startRequest: () => ++serial,
    observe,
    summary(job: JobSummary) {
      return latest.get(job.id)?.job ?? job;
    },
    detail(job: JobDetail): JobDetail {
      const shared = latest.get(job.id)?.job;
      if (!shared || JSON.stringify(shared) === JSON.stringify(summary(job))) return job;
      const p = shared.progress;
      return {
        ...job,
        ...shared,
        cancelRequested: shared.cancelRequested ?? job.cancelRequested,
        results: job.results
          ? {
              filesSucceeded: p.filesSucceeded,
              filesFailed: p.filesFailed,
              workoutsCreated: p.workoutsCreated,
              workoutsUpdated: p.workoutsUpdated,
              workoutsUnchanged: p.workoutsUnchanged,
              workoutsRejected: p.workoutsRejected,
              workoutsCreatedWithRoute: p.workoutsCreatedWithRoute,
              workoutsUpdatedWithRoute: p.workoutsUpdatedWithRoute,
            }
          : undefined,
      };
    },
  };
}
