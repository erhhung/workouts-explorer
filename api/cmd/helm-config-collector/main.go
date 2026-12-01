package main

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"log/slog"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/erhhung/workouts-explorer/internal/helmconfig"
)

func main() {
	if len(os.Args) == 2 && os.Args[1] == "--health" {
		data, err := os.ReadFile("/var/run/helm-reference/reference.json")
		var ref helmconfig.CollectionReference
		if err != nil || json.Unmarshal(data, &ref) != nil || ref.Revision < 1 || ref.SnapshotName == "" {
			os.Exit(1)
		}
		return
	}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, syscall.SIGINT)
	defer stop()
	collector, err := helmconfig.InClusterCollector()
	if err != nil {
		slog.Error("Helm inspection identity unavailable")
		os.Exit(1)
	}
	var last [32]byte
	for {
		data, err := os.ReadFile("/var/run/helm-reference/reference.json")
		if err == nil && sha256.Sum256(data) != last {
			attempt, cancel := context.WithTimeout(ctx, 15*time.Second)
			err = collector.Collect(attempt, data)
			cancel()
			if err == nil {
				last = sha256.Sum256(data)
				slog.Info("Sanitized Helm configuration snapshot refreshed")
			}
		}
		if err != nil {
			slog.Warn("Helm configuration snapshot unavailable; retrying")
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(15 * time.Second):
		}
	}
}
