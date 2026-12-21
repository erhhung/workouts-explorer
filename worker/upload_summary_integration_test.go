package worker

import (
	"context"
	"os"
	"strings"
	"testing"

	"github.com/google/uuid"
)

func TestUploadBatchDiscoverySummaryIntegration(t *testing.T) {
	if os.Getenv("MIGRATION_DATABASE_URL") == "" {
		t.Skip("dedicated migration database required")
	}
	ctx := context.Background()
	setup := openWorkerTestPool(t, ctx, os.Getenv("MIGRATION_DATABASE_URL"))
	principal, account, session, batch, parent := uuid.New(), uuid.New(), uuid.New(), uuid.New(), uuid.New()
	name := "summary" + strings.ReplaceAll(principal.String(), "-", "")
	tx := beginWorkerTestAccount(t, setup, account)
	defer tx.Rollback(ctx)
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := tx.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`INSERT INTO app.authentication_principals(id,role,username,canonical_username,email,canonical_email,canonicalization_version,password_hash,full_name)VALUES($1,'user',$2,$2,$3,$3,1,'synthetic','Batch Summary')`, principal, name, name+"@example.test")
	exec(`INSERT INTO app.accounts(id)VALUES($1)`, account)
	exec(`INSERT INTO app.users(principal_id,account_id)VALUES($1,$2)`, principal, account)
	exec(`INSERT INTO app.workout_upload_sessions(id,account_id,created_by,username_snapshot,file_count,max_concurrent_uploads,expires_at)VALUES($1,$2,$3,$4,30,2,clock_timestamp()+interval '1 hour')`, session, account, principal, name)
	exec(`INSERT INTO app.jobs(id,account_id,kind,priority,parameters,progress_total)VALUES($1,$2,'manual_ingest',80,jsonb_build_object('uploadBatchId',upper(replace($3::uuid::text,'-',''))),26)`, parent, account, batch)
	exec(`INSERT INTO app.job_progress(job_id,account_id)VALUES($1,$2)`, parent, account)
	exec(`INSERT INTO app.workout_upload_batches(id,account_id,session_id,ordinal,provider_format,file_count,input_state,job_id)VALUES($1,$2,$3,1,'health-auto-export-json',26,'receiving',$4)`, batch, account, session, parent)
	exec(`INSERT INTO app.workout_upload_files(id,account_id,session_id,batch_id,ordinal,filename,expected_bytes,received_bytes,transfer_state,accepted_at,checksum_sha256,processing_state)
 SELECT gen_random_uuid(),$1,$2,$3,n,'HealthAutoExport-'||(date '2026-01-01'+n-1)::text||'.json',2,
 CASE WHEN n=26 OR n BETWEEN 9 AND 12 THEN 0 ELSE 2 END,
 CASE WHEN n=26 THEN 'pending' WHEN n BETWEEN 9 AND 12 THEN 'failed' ELSE 'accepted' END,
 CASE WHEN n=26 OR n BETWEEN 9 AND 12 THEN NULL ELSE clock_timestamp() END,
 CASE WHEN n=26 OR n BETWEEN 9 AND 12 THEN NULL ELSE decode(repeat('00',32),'hex') END,
 CASE WHEN n<=7 THEN 'succeeded' WHEN n=8 THEN 'failed' ELSE 'pending' END FROM generate_series(1,26)n`, account, session, batch)
	exec(`SELECT app.refresh_workout_upload_job($1)`, batch)
	assertCountQuery(t, tx, 0, `SELECT count(*) FROM app.job_events WHERE job_id=$1 AND code='ingest-discovery-summary'`, parent)
	exec(`UPDATE app.workout_upload_files SET transfer_state='accepted',received_bytes=2,accepted_at=clock_timestamp(),checksum_sha256=decode(repeat('00',32),'hex') WHERE batch_id=$1 AND ordinal=26`, batch)
	exec(`UPDATE app.workout_upload_batches SET input_state='sealed',sealed_at=clock_timestamp()WHERE id=$1`, batch)
	exec(`SELECT app.refresh_workout_upload_job($1)`, batch)
	for _, table := range []string{"job_events", "job_logs"} {
		assertCountQuery(t, tx, 1, `SELECT count(*) FROM app.`+table+` WHERE job_id=$1 AND code='ingest-discovery-summary' AND severity='info' AND fields='{"files_selected":26,"uploads_failed":4,"files_processed":8,"files_remaining":14}'::jsonb`, parent)
	}
	assertCountQuery(t, tx, 1, `SELECT count(*) FROM app.job_events WHERE job_id=$1 AND safe_message='files_selected: 26; uploads_failed: 4; files_processed: 8; files_remaining: 14.'`, parent)
	exec(`UPDATE app.workout_upload_files SET processing_state='succeeded' WHERE batch_id=$1 AND ordinal=13`, batch)
	for i := 0; i < 3; i++ {
		exec(`SELECT app.refresh_workout_upload_job($1)`, batch)
	}
	assertCountQuery(t, tx, 1, `SELECT count(*) FROM app.job_events WHERE job_id=$1 AND code='ingest-discovery-summary'`, parent)
	assertCountQuery(t, tx, 1, `SELECT count(*) FROM app.job_logs WHERE job_id=$1 AND code='ingest-discovery-summary' AND fields->>'files_remaining'='14' AND fields->>'files_processed'='8'`, parent)
	otherBatch, otherParent := uuid.New(), uuid.New()
	exec(`INSERT INTO app.jobs(id,account_id,kind,priority,parameters,progress_total)VALUES($1,$2,'manual_ingest',80,jsonb_build_object('uploadBatchId',upper(replace($3::uuid::text,'-',''))),3)`, otherParent, account, otherBatch)
	exec(`INSERT INTO app.job_progress(job_id,account_id)VALUES($1,$2)`, otherParent, account)
	exec(`INSERT INTO app.workout_upload_batches(id,account_id,session_id,ordinal,provider_format,file_count,input_state,job_id)VALUES($1,$2,$3,2,'synthetic-provider',3,'sealed',$4)`, otherBatch, account, session, otherParent)
	exec(`INSERT INTO app.workout_upload_files(id,account_id,session_id,batch_id,ordinal,filename,expected_bytes,received_bytes,transfer_state,accepted_at,checksum_sha256)
 SELECT gen_random_uuid(),$1,$2,$3,n+26,'HealthAutoExport-'||(date '2026-02-01'+n)::text||'.json',2,
 CASE WHEN n=1 THEN 0 ELSE 2 END,CASE WHEN n=1 THEN 'failed' ELSE 'accepted' END,
 CASE WHEN n=1 THEN NULL ELSE clock_timestamp() END,CASE WHEN n=1 THEN NULL ELSE decode(repeat('00',32),'hex') END FROM generate_series(1,3)n`, account, session, otherBatch)
	exec(`UPDATE app.workout_upload_files SET processing_state='failed'WHERE batch_id=$1 AND ordinal=28`, otherBatch)
	exec(`SELECT app.refresh_workout_upload_job($1)`, otherBatch)
	assertCountQuery(t, tx, 1, `SELECT count(*) FROM app.job_events WHERE job_id=$1 AND code='ingest-discovery-summary' AND fields='{"files_selected":3,"uploads_failed":1,"files_processed":1,"files_remaining":1}'::jsonb`, otherParent)
	exec(`UPDATE app.workout_upload_files SET processing_state='succeeded'WHERE batch_id=$1 AND transfer_state='accepted'`, otherBatch)
	exec(`SELECT app.refresh_workout_upload_job($1)`, otherBatch)
	assertCountQuery(t, tx, 1, `SELECT count(*) FROM app.job_events WHERE job_id=$1 AND code='ingest-discovery-summary'`, otherParent)
	// Cancellation before a later batch's snapshot must not announce more work.
	canceledBatch, canceledParent := uuid.New(), uuid.New()
	exec(`INSERT INTO app.jobs(id,account_id,kind,priority,parameters,progress_total)VALUES($1,$2,'manual_ingest',80,jsonb_build_object('uploadBatchId',upper(replace($3::uuid::text,'-',''))),1)`, canceledParent, account, canceledBatch)
	exec(`INSERT INTO app.job_progress(job_id,account_id)VALUES($1,$2)`, canceledParent, account)
	exec(`INSERT INTO app.workout_upload_batches(id,account_id,session_id,ordinal,provider_format,file_count,input_state,job_id)VALUES($1,$2,$3,3,'synthetic-canceled',1,'sealed',$4)`, canceledBatch, account, session, canceledParent)
	exec(`INSERT INTO app.workout_upload_files(id,account_id,session_id,batch_id,ordinal,filename,expected_bytes,received_bytes,transfer_state,accepted_at,checksum_sha256)VALUES($1,$2,$3,$4,30,'HealthAutoExport-2026-03-01.json',2,2,'accepted',clock_timestamp(),decode(repeat('00',32),'hex'))`, uuid.New(), account, session, canceledBatch)
	exec(`SELECT app.request_owned_upload_cancellation($1,$2)`, session, principal)
	exec(`SELECT app.refresh_workout_upload_job($1)`, canceledBatch)
	assertCountQuery(t, tx, 0, `SELECT count(*) FROM app.job_events WHERE job_id=$1 AND code='ingest-discovery-summary'`, canceledParent)
}
