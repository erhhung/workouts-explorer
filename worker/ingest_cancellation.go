package worker

import (
	"context"
	"time"

	"github.com/google/uuid"
)

type interruptedIngest struct {
	job   claimedJob
	until time.Time
}

func (r *Runner) rememberInterruptedIngest(job claimedJob) {
	if job.kind != "manual-ingest-source" && job.kind != "scheduled-ingest-source" {
		return
	}
	r.interruptedMu.Lock()
	defer r.interruptedMu.Unlock()
	if r.interruptedIngests == nil {
		r.interruptedIngests = make(map[uuid.UUID]interruptedIngest)
	}
	r.interruptedIngests[job.id] = interruptedIngest{job: job, until: time.Now().Add(r.leaseDuration)}
}

// Execution can stop just before the cancellation request commits. Keep observing
// that already-stopped execution while its lease is ours, even during other work.
func (r *Runner) reconcileInterruptedIngestCancellations(ctx context.Context) error {
	r.interruptedMu.Lock()
	items := make([]interruptedIngest, 0, len(r.interruptedIngests))
	for _, item := range r.interruptedIngests {
		items = append(items, item)
	}
	r.interruptedMu.Unlock()
	for _, item := range items {
		keep := time.Now().Before(item.until)
		if keep {
			pending, owned, err := r.readOwnedIngestCancellation(ctx, item.job)
			if err != nil {
				return err
			}
			keep = owned
			if owned && pending {
				finished, err := r.finishCanceled(ctx, item.job)
				if err != nil {
					return err
				}
				keep = !finished
			}
		}
		if !keep {
			r.interruptedMu.Lock()
			if current, exists := r.interruptedIngests[item.job.id]; exists && current.job.lease == item.job.lease {
				delete(r.interruptedIngests, item.job.id)
			}
			r.interruptedMu.Unlock()
		}
	}
	return nil
}

func (r *Runner) watchInterruptedIngestCancellations(ctx context.Context) func() {
	watchCtx, cancel := context.WithCancel(ctx)
	done := make(chan struct{})
	go func() {
		defer close(done)
		interval := r.pollInterval
		if interval <= 0 || interval > time.Second {
			interval = time.Second
		}
		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		for {
			select {
			case <-watchCtx.Done():
				return
			case <-ticker.C:
				checkCtx, stop := context.WithTimeout(watchCtx, cleanupTimeout)
				err := r.reconcileInterruptedIngestCancellations(checkCtx)
				stop()
				if err != nil && watchCtx.Err() == nil {
					r.logger.WarnContext(watchCtx, "interrupted ingest cancellation check failed", "error", err)
				}
			}
		}
	}()
	return func() { cancel(); <-done }
}
