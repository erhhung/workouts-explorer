package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"github.com/erhhung/workouts-explorer/internal/config"
	"github.com/erhhung/workouts-explorer/internal/database"
	"github.com/erhhung/workouts-explorer/internal/httpserver"
	"github.com/erhhung/workouts-explorer/internal/logging"
	"github.com/erhhung/workouts-explorer/internal/sourcecrypto"
	"github.com/erhhung/workouts-explorer/internal/telemetry"
	workerapp "github.com/erhhung/workouts-explorer/worker"
)

func main() {
	logger := logging.New("workouts-worker")
	if err := run(context.Background(), logger); err != nil {
		logger.Error("worker stopped", "error", err)
		os.Exit(1)
	}
}

type supervisedComponent struct {
	name string
	run  func(context.Context) error
}

type componentResult struct {
	name string
	err  error
}

func supervise(ctx context.Context, shutdownTimeout time.Duration, components ...supervisedComponent) error {
	runCtx, cancel := context.WithCancel(ctx)
	defer cancel()
	results := make(chan componentResult, len(components))
	for _, component := range components {
		component := component
		go func() { results <- componentResult{name: component.name, err: component.run(runCtx)} }()
	}

	remaining := len(components)
	var resultErr error
	select {
	case result := <-results:
		remaining--
		if ctx.Err() == nil {
			if result.err == nil {
				resultErr = fmt.Errorf("%s stopped unexpectedly", result.name)
			} else {
				resultErr = fmt.Errorf("%s stopped: %w", result.name, result.err)
			}
		}
	case <-ctx.Done():
	}
	cancel()

	timer := time.NewTimer(shutdownTimeout)
	defer timer.Stop()
	for remaining > 0 {
		select {
		case <-results:
			remaining--
		case <-timer.C:
			return errors.New("worker shutdown timed out")
		}
	}
	return resultErr
}

func run(ctx context.Context, logger *slog.Logger) error {
	workerCtx, stopWorker := signal.NotifyContext(ctx, syscall.SIGINT, syscall.SIGTERM)
	defer stopWorker()
	cfg, err := config.LoadWorker()
	if err != nil {
		return err
	}
	keys, err := sourcecrypto.LoadKeyring(cfg.SourceKeyringFile)
	if err != nil {
		return errors.New("configure source encryption")
	}
	shutdownTelemetry, err := telemetry.Setup(workerCtx, "workouts-worker", cfg.OTLPEndpoint)
	if err != nil {
		return err
	}
	// Kubernetes owns the emptyDir mount; create a worker-owned private child.
	stagingRoot := filepath.Join(cfg.StagingRoot, "private")
	if err := workerapp.ScavengeStaging(stagingRoot); err != nil {
		return errors.New("prepare worker staging")
	}
	defer func() { _ = shutdownTelemetry(context.Background()) }()
	db, err := database.Open(workerCtx, cfg.DatabaseURL, "workouts-worker")
	if err != nil {
		return err
	}
	defer db.Close()
	osmDB, err := database.OpenOSMReader(workerCtx, cfg.OSMDatabaseURL, "workouts-worker-osm", 0, cfg.OSM.UseReadReplicasOnly)
	if err != nil {
		return err
	}
	defer osmDB.Close()
	var catalog *workerapp.CatalogRefreshRunner
	if cfg.OSM.CatalogEnabled {
		catalogDB, err := database.OpenWithMaxConns(workerCtx, cfg.OSM.CatalogDatabaseURL, "workouts-osm-catalog-refresh", 3)
		if err != nil {
			return err
		}
		defer catalogDB.Close()
		if err = catalogDB.Ping(workerCtx); err != nil {
			return errors.New("OSM catalog writer is unavailable")
		}
		catalog = workerapp.NewCatalogRefreshRunner(db, catalogDB, cfg.OSM.DataProviders, cfg.OSM.MetadataConcurrency, logger)
	}
	checksRoot := filepath.Join(cfg.StagingRoot, "connection-checks")
	if err := workerapp.ScavengeStaging(checksRoot); err != nil {
		return errors.New("prepare connection-check staging")
	}
	if err := workerapp.ConfigureFileSlotLimits(workerCtx, db, cfg.AccountConcurrency, cfg.GlobalConcurrency); err != nil {
		return err
	}
	if err := workerapp.ConfigureAutoSyncPolicy(workerCtx, db, cfg.AutoSyncInterval, cfg.AutoSyncStaleDays); err != nil {
		return err
	}
	if err := workerapp.ConfigureCoverageBatchSize(workerCtx, db, cfg.CoverageBatchSize); err != nil {
		return err
	}
	runner := workerapp.NewRunnerWithOptions(db, logger, keys, cfg.LocalSourceRoots, workerapp.RunnerOptions{
		FileConcurrency:            cfg.FileConcurrency,
		OSMDatabase:                osmDB,
		OSMAutoAddRegions:          cfg.OSM.AutoAddRegions,
		CoverageMinTraversalMeters: cfg.CoverageMinTraversalMeters,
		CoverageBatchSize:          cfg.CoverageBatchSize,
		StagingRoot:                stagingRoot,
		UploadRoot:                 cfg.ScratchStorageRoot,
	})
	checks := workerapp.NewRunnerWithOptions(db, logger, keys, cfg.LocalSourceRoots, workerapp.RunnerOptions{
		ConnectionChecksOnly: true,
		StagingRoot:          checksRoot,
	})
	deletions := workerapp.NewAccountDeletionRunner(db, logger)
	healthHandler := workerapp.NewHandler(db, osmDB, logger)
	server := &http.Server{
		Addr: cfg.ListenAddress,
		Handler: http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
			if request.URL.Path == "/health/ready" && (runner.StagingCleanupPending() || checks.StagingCleanupPending()) {
				http.Error(w, "Worker staging cleanup is pending.", http.StatusServiceUnavailable)
				return
			}
			healthHandler.ServeHTTP(w, request)
		}),
		ReadHeaderTimeout: config.ReadHeaderTimeout(),
		ReadTimeout:       config.ReadTimeout(),
		WriteTimeout:      config.WriteTimeout(),
		IdleTimeout:       config.IdleTimeout(),
	}
	scheduler := workerapp.NewScheduler(db, logger, keys, cfg.LocalSourceRoots, workerapp.SchedulerOptions{
		PollInterval: cfg.AutoSyncPollInterval,
		Lease:        cfg.SchedulerLease,
	})
	components := []supervisedComponent{
		supervisedComponent{name: "health server", run: func(ctx context.Context) error {
			return httpserver.Run(ctx, logger, server, config.ShutdownTimeout())
		}},
		supervisedComponent{name: "job runner", run: func(ctx context.Context) error {
			return runner.Run(ctx)
		}},
		supervisedComponent{name: "source connection checks", run: func(ctx context.Context) error {
			return checks.Run(ctx)
		}},
		supervisedComponent{name: "account deletions", run: deletions.Run},
		supervisedComponent{name: "sync scheduler", run: func(ctx context.Context) error {
			return scheduler.Run(ctx)
		}},
	}
	if catalog != nil {
		components = append(components, supervisedComponent{name: "OSM catalog refresh", run: catalog.Run})
	}
	if cfg.ScratchStorageEnabled {
		uploads := workerapp.NewUploadMaintenanceRunner(db, cfg.ScratchStorageRoot, cfg.AbandonedUploadTTL, logger)
		components = append(components, supervisedComponent{name: "upload maintenance", run: uploads.Run})
		dispatch := workerapp.NewUploadIngestDispatcher(db, cfg.ScratchStorageRoot, keys, logger)
		components = append(components, supervisedComponent{name: "upload dispatch", run: dispatch.Run})
	}
	return supervise(workerCtx, config.ShutdownTimeout(), components...)
}
