package workoutuploads

import (
	"fmt"
	"path/filepath"
	"strings"
	"time"

	"github.com/google/uuid"
)

type CleanupBatch struct {
	State                                 string
	LastUploadedAt, StartedAt, CreatedAt  time.Time
	HasActiveReceiver, HasActiveProcessor bool
}

// The batch must already be abandoned/canceled. Age alone never retires active input.
func CleanupEligible(batch CleanupBatch, now time.Time, ttl time.Duration) bool {
	if batch.HasActiveReceiver || batch.HasActiveProcessor {
		return false
	}
	if batch.State == "canceled" {
		return true
	}
	if batch.State != "abandoned" || ttl <= 0 {
		return false
	}
	last := batch.LastUploadedAt
	if last.IsZero() {
		last = batch.StartedAt
	}
	if last.IsZero() {
		last = batch.CreatedAt
	}
	return !last.IsZero() && !now.Before(last.Add(ttl))
}

// Only database-owned username/batch identities may be passed by the cleanup claimant.
func ScratchBatchPath(root, username string, batchID uuid.UUID) (string, error) {
	if !filepath.IsAbs(root) || filepath.Clean(root) != root || root == string(filepath.Separator) ||
		username == "" || username == "." || username == ".." || strings.ContainsAny(username, "/\\\x00") || batchID == uuid.Nil {
		return "", fmt.Errorf("invalid scratch batch identity")
	}
	return filepath.Join(root, "uploads", username, strings.ReplaceAll(batchID.String(), "-", "")), nil
}
