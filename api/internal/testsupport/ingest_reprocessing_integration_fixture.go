package testsupport

import (
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"testing"

	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func InsertReprocessingV1Ingest(t *testing.T, db *pgxpool.Pool, account, source uuid.UUID) uuid.UUID {
	t.Helper()
	ctx := context.Background()
	tx := IntegrationAccountTransaction(t, db, account)
	defer tx.Rollback(ctx)
	var generation int64
	if err := tx.QueryRow(ctx, `SELECT generation FROM app.sources WHERE id=$1`, source).Scan(&generation); err != nil {
		t.Fatal(err)
	}
	hash := sha256.New()
	hash.Write([]byte("workouts-explorer/manual-ingest/v1\x00"))
	hash.Write(source[:])
	var encodedGeneration [8]byte
	binary.BigEndian.PutUint64(encodedGeneration[:], uint64(generation))
	hash.Write(encodedGeneration[:])
	hash.Write([]byte("\x00bounded\x002026-01-01\x002026-01-02"))
	parent, child := uuid.New(), uuid.New()
	parentParameters := `{"sourceIds":["` + apicore.CompactUUID(source) + `"],"mode":"bounded","startDate":"2026-01-01","endDate":"2026-01-02"}`
	childParameters, err := json.Marshal(map[string]any{"sourceId": apicore.CompactUUID(source), "generation": generation,
		"mode": "bounded", "startDate": "2026-01-01", "endDate": "2026-01-02"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `INSERT INTO app.jobs(id,account_id,kind,priority,parameters,coalescing_version,coalescing_scope,coalescing_key)
		VALUES($1,$2,'manual_ingest',80,$3,1,'manual-ingest',$4)`, parent, account, parentParameters, hash.Sum(nil)); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `INSERT INTO app.jobs(id,parent_job_id,account_id,kind,priority,parameters)
		VALUES($1,$2,$3,'manual_ingest_source',80,$4)`, child, parent, account, childParameters); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `INSERT INTO app.job_config_snapshots(job_id,account_id,source_id,source_generation,config_envelope)
		VALUES($1,$2,$3,$4,$5)`, child, account, source, generation, []byte("unprocessed-legacy-fixture")); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `INSERT INTO app.job_source_contexts(job_id,account_id,source_id,source_generation,display_name,source_type)
		SELECT $1,account_id,id,generation,display_name,type FROM app.sources WHERE id=$2 ON CONFLICT DO NOTHING`, child, source); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `INSERT INTO app.job_progress(job_id,account_id) VALUES($1,$3),($2,$3) ON CONFLICT DO NOTHING`, parent, child, account); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	return parent
}
