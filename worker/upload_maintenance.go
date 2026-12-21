package worker

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/erhhung/workouts-explorer/internal/database"
	"github.com/erhhung/workouts-explorer/internal/workoutuploads"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type UploadMaintenanceRunner struct {
	db     *pgxpool.Pool
	root   string
	ttl    time.Duration
	logger *slog.Logger
}

func NewUploadMaintenanceRunner(db *pgxpool.Pool, root string, ttl time.Duration, logger *slog.Logger) *UploadMaintenanceRunner {
	return &UploadMaintenanceRunner{db: db, root: root, ttl: ttl, logger: logger}
}

func (r *UploadMaintenanceRunner) Run(ctx context.Context) error {
	for ctx.Err() == nil {
		worked, err := r.RunOnce(ctx)
		if err != nil && ctx.Err() == nil {
			r.logger.WarnContext(ctx, "upload maintenance deferred", "code", "upload-cleanup-retry-needed")
		}
		if worked && err == nil {
			continue
		}
		select {
		case <-ctx.Done():
			return nil
		case <-time.After(time.Second):
		}
	}
	return nil
}

func (r *UploadMaintenanceRunner) RunOnce(ctx context.Context) (bool, error) {
	storage, err := workoutuploads.OpenStorage(r.root)
	if err != nil {
		return false, err
	}
	defer storage.Close()
	var reconciled int
	if err = r.db.QueryRow(ctx, `SELECT app.reconcile_workout_upload_sessions($1,$2)`, database.SupportedSchemaVersion, r.ttl).Scan(&reconciled); err != nil {
		return false, err
	}
	token := uuid.New()
	var file uuid.UUID
	var fileBatch uuid.UUID
	var fileUser, fileName string
	err = r.db.QueryRow(ctx, `SELECT file_id,batch_id,username_snapshot,filename FROM app.claim_processed_upload_cleanup($1)`, token).Scan(&file, &fileBatch, &fileUser, &fileName)
	if err == nil {
		cleanupErr := storage.RemoveFile(fileUser, fileBatch, fileName)
		finishCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		defer cancel()
		var finished bool
		if err = r.db.QueryRow(finishCtx, `SELECT app.finish_processed_upload_cleanup($1,$2,$3)`, file, token, cleanupErr == nil).Scan(&finished); err != nil {
			return true, err
		}
		if cleanupErr != nil {
			return true, cleanupErr
		}
		if !finished {
			return true, errors.New("upload file cleanup claim expired")
		}
		return true, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return false, err
	}
	var batch, account uuid.UUID
	var username string
	err = r.db.QueryRow(ctx, `SELECT batch_id,account_id,username_snapshot FROM app.claim_workout_upload_cleanup($1,$2,$3)`, token, r.ttl, database.SupportedSchemaVersion).Scan(&batch, &account, &username)
	if errors.Is(err, pgx.ErrNoRows) {
		return reconciled > 0, nil
	}
	if err != nil {
		return false, err
	}
	cleanupErr := storage.RemoveBatch(username, batch)
	finishCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	var finished bool
	err = r.db.QueryRow(finishCtx, `SELECT app.finish_workout_upload_cleanup($1,$2,$3)`, batch, token, cleanupErr == nil).Scan(&finished)
	if err != nil {
		return true, err
	}
	if cleanupErr != nil {
		return true, cleanupErr
	}
	if !finished {
		return true, errors.New("upload cleanup claim expired")
	}
	return true, nil
}
