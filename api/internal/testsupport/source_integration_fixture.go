package testsupport

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"testing"

	apiapp "github.com/erhhung/workouts-explorer/api"
	"github.com/erhhung/workouts-explorer/api/generated"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func CreateIntegrationSource(t *testing.T, server *apiapp.Server, bearer, displayName, path string) generated.Source {
	t.Helper()
	body, err := json.Marshal(map[string]any{
		"displayName":     displayName,
		"type":            "health-auto-export-local",
		"autoSyncEnabled": false,
		"config":          map[string]any{"version": 1, "path": path},
	})
	if err != nil {
		t.Fatal(err)
	}
	call := CallEndpoint(http.MethodPost, "/api/sources", string(body), bearer, "")
	server.CreateSource(call.Recorder, call.Request, generated.CreateSourceParams{})
	if call.Recorder.Code != http.StatusCreated {
		t.Fatalf("create integration source: %d %s", call.Recorder.Code, call.Recorder.Body.String())
	}
	var source generated.Source
	if err := json.Unmarshal(call.Recorder.Body.Bytes(), &source); err != nil {
		t.Fatal(err)
	}
	return source
}

func MarkSourceJobRunning(t *testing.T, db *pgxpool.Pool, accountID, sourceID uuid.UUID, generation int64) (uuid.UUID, uuid.UUID) {
	t.Helper()
	tx, err := db.Begin(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(context.Background())
	if _, err = tx.Exec(context.Background(), `SELECT set_config('app.account_id',$1,true)`, accountID.String()); err != nil {
		t.Fatal(err)
	}
	var jobID uuid.UUID
	if err = tx.QueryRow(context.Background(), `SELECT job_id FROM app.job_config_snapshots WHERE source_id=$1 AND source_generation=$2`, sourceID, generation).Scan(&jobID); err != nil {
		t.Fatal(err)
	}
	leaseToken := uuid.Must(uuid.NewV7())
	if _, err = tx.Exec(context.Background(), `SELECT set_config('app.job_transition','claim',true)`); err == nil {
		_, err = tx.Exec(context.Background(), `UPDATE app.jobs SET status='running',attempt=attempt+1,worker_id='source-api-test',lease_token=$1,claimed_at=now(),heartbeat_at=now(),lease_expires_at=now()+interval '5 minutes',started_at=now() WHERE id=$2`, leaseToken, jobID)
	}
	if err == nil {
		err = tx.Commit(context.Background())
	}
	if err != nil {
		t.Fatal(err)
	}
	return jobID, leaseToken
}

func FinishSourceJob(t *testing.T, db *pgxpool.Pool, accountID, jobID, leaseToken uuid.UUID) {
	t.Helper()
	tx, err := db.Begin(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(context.Background())
	if _, err = tx.Exec(context.Background(), `SELECT set_config('app.account_id',$1,true)`, accountID.String()); err == nil {
		var finished bool
		err = tx.QueryRow(context.Background(), `SELECT app.finish_job($1,'source-api-test',$2,'canceled')`, jobID, leaseToken).Scan(&finished)
		if err == nil && !finished {
			err = errors.New("running source job was not finished")
		}
	}
	if err == nil {
		err = tx.Commit(context.Background())
	}
	if err != nil {
		t.Fatal(err)
	}
}

func InsertSourceTestUser(t *testing.T, db *pgxpool.Pool) (uuid.UUID, uuid.UUID) {
	t.Helper()
	principalID, accountID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	suffix := strings.ToLower(strings.ReplaceAll(principalID.String(), "-", ""))
	tx, err := db.Begin(context.Background())
	if err == nil {
		defer tx.Rollback(context.Background())
		_, err = tx.Exec(context.Background(), `INSERT INTO app.authentication_principals(id,role,username,canonical_username,email,canonical_email,canonicalization_version,password_hash,full_name) VALUES($1,'user',$2,$2,$3,$3,1,'test-only-hash','Source Test')`, principalID, "source"+suffix, "source"+suffix+"@example.test")
		if err == nil {
			_, err = tx.Exec(context.Background(), `INSERT INTO app.accounts(id) VALUES($1)`, accountID)
		}
		if err == nil {
			_, err = tx.Exec(context.Background(), `INSERT INTO app.users(principal_id,account_id) VALUES($1,$2)`, principalID, accountID)
		}
		if err == nil {
			_, err = tx.Exec(context.Background(), `SELECT set_config('app.account_id',$1,true)`, accountID.String())
		}
		if err == nil {
			_, err = tx.Exec(context.Background(), `INSERT INTO app.preferences(account_id) VALUES($1)`, accountID)
		}
		if err == nil {
			err = tx.Commit(context.Background())
		}
	}
	if err != nil {
		t.Fatal(err)
	}
	return principalID, accountID
}

func PrincipalForAccount(t *testing.T, db *pgxpool.Pool, accountID uuid.UUID) uuid.UUID {
	t.Helper()
	var principalID uuid.UUID
	if err := db.QueryRow(context.Background(), `SELECT principal_id FROM app.users WHERE account_id=$1`, accountID).Scan(&principalID); err != nil {
		t.Fatal(err)
	}
	return principalID
}

func AssertSourceGenerationAndJobs(t *testing.T, server *apiapp.Server, accountID, sourceID uuid.UUID, generation int64, jobs int) {
	t.Helper()
	tx, err := server.AccountTransaction(context.Background(), accountID)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(context.Background())
	var actualGeneration int64
	var actualJobs int
	if err := tx.QueryRow(context.Background(), `SELECT generation FROM app.sources WHERE id=$1`, sourceID).Scan(&actualGeneration); err != nil {
		t.Fatal(err)
	}
	if err := tx.QueryRow(context.Background(), `SELECT count(*) FROM app.jobs j JOIN app.job_config_snapshots s ON s.job_id=j.id WHERE s.source_id=$1`, sourceID).Scan(&actualJobs); err != nil && !errors.Is(err, pgx.ErrNoRows) {
		t.Fatal(err)
	}
	if actualGeneration != generation || actualJobs != jobs {
		t.Fatalf("generation=%d jobs=%d, want generation=%d jobs=%d", actualGeneration, actualJobs, generation, jobs)
	}
}
