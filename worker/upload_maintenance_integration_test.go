package worker

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/erhhung/workouts-explorer/internal/workoutuploads"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestUploadMaintenanceIntegration(t *testing.T) {
	workerURL, setupURL := os.Getenv("WORKER_DATABASE_URL"), os.Getenv("MIGRATION_DATABASE_URL")
	if workerURL == "" || setupURL == "" {
		t.Skip("dedicated WORKER_DATABASE_URL and MIGRATION_DATABASE_URL are required")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, workerURL)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(db.Close)
	setup, err := pgxpool.New(ctx, setupURL)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(setup.Close)
	root := t.TempDir()
	storage, err := workoutuploads.OpenStorage(root)
	if err != nil {
		t.Fatal(err)
	}
	defer storage.Close()
	defaultRunner := NewUploadMaintenanceRunner(db, root, 30*time.Minute, slog.New(slog.NewTextHandler(io.Discard, nil)))
	for _, example := range []struct {
		name, state string
		lastAge     time.Duration
		receiving   bool
		accepted    bool
		idle, ttl   time.Duration
	}{
		{"old batch with recent transfer activity", "receiving", 48 * time.Hour, false, false, 0, 0},
		{"recent input in abandoned batch", "abandoned", time.Hour, false, false, 0, 0},
		{"canceled active receiver", "canceled", time.Hour, true, false, 0, 0},
		{"abandoned active receiver", "abandoned", time.Hour, true, false, 0, 0},
		{"accepted abandoned input waits for its queued job, not retention", "abandoned", time.Second, false, true, 0, 0},
		{"stale transfer expires despite future stored deadline", "receiving", time.Second, false, false, 31 * time.Minute, 0},
		{"custom inactivity expiry and cleanup are one sequence", "receiving", time.Second, false, false, 16 * time.Minute, 15 * time.Minute},
	} {
		t.Run(example.name, func(t *testing.T) {
			runner := defaultRunner
			if example.ttl > 0 {
				runner = NewUploadMaintenanceRunner(db, root, example.ttl, slog.New(slog.NewTextHandler(io.Discard, nil)))
			}
			principal, account, session, batch, file := uuid.New(), uuid.New(), uuid.New(), uuid.New(), uuid.New()
			username := "upload" + strings.ReplaceAll(principal.String(), "-", "")
			tx, err := setup.Begin(ctx)
			if err != nil {
				t.Fatal(err)
			}
			defer tx.Rollback(ctx)
			exec := func(query string, args ...any) {
				t.Helper()
				if _, err := tx.Exec(ctx, query, args...); err != nil {
					t.Fatal(err)
				}
			}
			exec(`SELECT set_config('app.account_id',$1,true)`, account.String())
			exec(`INSERT INTO app.authentication_principals(id,role,username,canonical_username,email,canonical_email,canonicalization_version,password_hash,full_name)VALUES($1,'user',$2,$2,$3,$3,1,'synthetic','Upload Test')`, principal, username, username+"@example.test")
			exec(`INSERT INTO app.accounts(id)VALUES($1)`, account)
			exec(`INSERT INTO app.users(principal_id,account_id)VALUES($1,$2)`, principal, account)
			exec(`INSERT INTO app.workout_upload_sessions(id,account_id,created_by,username_snapshot,file_count,max_concurrent_uploads,state,created_at,expires_at) VALUES($1,$2,$3,$4,1,2,$5,clock_timestamp()-interval '72 hours',clock_timestamp()+interval '1 hour')`, session, account, principal, username, example.state)
			if example.idle > 0 {
				exec(`UPDATE app.workout_upload_sessions SET last_activity_at=clock_timestamp()-$2::interval WHERE id=$1`, session, example.idle)
			}
			exec(`INSERT INTO app.workout_upload_batches(id,account_id,session_id,ordinal,provider_format,file_count,input_state,created_at,started_at,last_uploaded_at)VALUES($1,$2,$3,1,'health-auto-export-json',1,$4,clock_timestamp()-interval '72 hours',clock_timestamp()-interval '70 hours',clock_timestamp()-$5::interval)`, batch, account, session, example.state, example.lastAge)
			if example.accepted {
				job := uuid.New()
				exec(`INSERT INTO app.jobs(id,account_id,kind,priority,parameters)VALUES($1,$2,'manual_ingest',80,jsonb_build_object('uploadBatchId',upper(replace($3::text,'-',''))))`, job, account, batch)
				exec(`UPDATE app.workout_upload_batches SET job_id=$2 WHERE id=$1`, batch, job)
				exec(`INSERT INTO app.workout_upload_files(id,account_id,session_id,batch_id,ordinal,filename,expected_bytes,received_bytes,transfer_state,processing_state,checksum_sha256,accepted_at)VALUES($1,$2,$3,$4,1,'HealthAutoExport-2026-12-17.json',2,2,'accepted','canceled',$5,clock_timestamp())`, file, account, session, batch, make([]byte, 32))
			} else if example.receiving {
				exec(`INSERT INTO app.workout_upload_files(id,account_id,session_id,batch_id,ordinal,filename,expected_bytes,transfer_state,receive_token,receive_lease_expires_at)VALUES($1,$2,$3,$4,1,'HealthAutoExport-2026-12-17.json',2,'receiving',$5,clock_timestamp()+interval '1 hour')`, file, account, session, batch, uuid.New())
			} else {
				exec(`INSERT INTO app.workout_upload_files(id,account_id,session_id,batch_id,ordinal,filename,expected_bytes,transfer_state)VALUES($1,$2,$3,$4,1,'HealthAutoExport-2026-12-17.json',2,'pending')`, file, account, session, batch)
			}
			if err = tx.Commit(ctx); err != nil {
				t.Fatal(err)
			}
			if _, err = storage.Receive(ctx, username, batch, "HealthAutoExport-2026-12-17.json", 2, strings.NewReader("{}")); err != nil {
				t.Fatal(err)
			}
			path, _ := workoutuploads.ScratchBatchPath(root, username, batch)
			if example.accepted {
				var blocked uuid.UUID
				if err := db.QueryRow(ctx, `SELECT batch_id FROM app.claim_workout_upload_cleanup($1,interval '30 minutes',34)`, uuid.New()).Scan(&blocked); !errors.Is(err, pgx.ErrNoRows) {
					t.Fatal("queued ingestion did not fence deletion", blocked, err)
				}
			}
			if _, err = runner.RunOnce(ctx); err != nil {
				t.Fatal(err)
			}
			if (example.state == "abandoned" || example.idle > 0) && !example.receiving {
				if _, err = os.Stat(path); !os.IsNotExist(err) {
					t.Fatal("terminal abandonment retained scratch input", err)
				}
			} else {
				if _, err = os.Stat(filepath.Join(path, "HealthAutoExport-2026-12-17.json")); err != nil {
					t.Fatal("active/recent input was removed", err)
				}
				probe, err := setup.Begin(ctx)
				if err != nil {
					t.Fatal(err)
				}
				if _, err = probe.Exec(ctx, `SELECT set_config('app.account_id',$1,true)`, account.String()); err != nil {
					t.Fatal(err)
				}
				_, err = probe.Exec(ctx, `DELETE FROM app.workout_upload_files WHERE id=$1`, file)
				var denied *pgconn.PgError
				if !errors.As(err, &denied) || denied.Code != "55000" {
					t.Fatal("owner inventory removed before scratch cleanup", err)
				}
				_ = probe.Rollback(ctx)
				if example.state == "receiving" {
					return
				}
				tx, err = setup.Begin(ctx)
				if err != nil {
					t.Fatal(err)
				}
				defer tx.Rollback(ctx)
				exec(`SELECT set_config('app.account_id',$1,true)`, account.String())
				if example.receiving {
					exec(`UPDATE app.workout_upload_files SET receive_lease_expires_at=clock_timestamp()-interval '1 minute' WHERE id=$1`, file)
				} else {
					exec(`UPDATE app.workout_upload_batches SET last_uploaded_at=clock_timestamp()-interval '25 hours' WHERE id=$1`, batch)
				}
				if err = tx.Commit(ctx); err != nil {
					t.Fatal(err)
				}
				if _, err = runner.RunOnce(ctx); err != nil {
					t.Fatal(err)
				}
				if _, err = os.Stat(path); !os.IsNotExist(err) {
					t.Fatal("expired/canceled batch directory remains", err)
				}
			}
			tx, err = setup.Begin(ctx)
			if err != nil {
				t.Fatal(err)
			}
			defer tx.Rollback(ctx)
			exec(`SELECT set_config('app.account_id',$1,true)`, account.String())
			var state string
			if err = tx.QueryRow(ctx, `SELECT cleanup_state FROM app.workout_upload_batches WHERE id=$1`, batch).Scan(&state); err != nil || state != "complete" {
				t.Fatal(state, err)
			}
			exec(`DELETE FROM app.workout_upload_files WHERE id=$1`, file)
			exec(`DELETE FROM app.workout_upload_batches WHERE id=$1`, batch)
			exec(`DELETE FROM app.workout_upload_sessions WHERE id=$1`, session)
			if err = tx.Commit(ctx); err != nil {
				t.Fatal(err)
			}
		})
	}
}
