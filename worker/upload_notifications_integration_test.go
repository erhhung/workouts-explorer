package worker

import (
	"context"
	"crypto/sha256"
	"os"
	"strings"
	"testing"

	"github.com/google/uuid"
)

func TestUploadSessionImportNotificationIntegration(t *testing.T) {
	if os.Getenv("MIGRATION_DATABASE_URL") == "" {
		t.Skip("dedicated migration database required")
	}
	ctx := context.Background()
	setup := openWorkerTestPool(t, ctx, os.Getenv("MIGRATION_DATABASE_URL"))
	principal, account, session := uuid.New(), uuid.New(), uuid.New()
	username := "notify" + strings.ReplaceAll(principal.String(), "-", "")
	tx := beginWorkerTestAccount(t, setup, account)
	defer tx.Rollback(ctx)
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := tx.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`INSERT INTO app.authentication_principals(id,role,username,canonical_username,email,canonical_email,canonicalization_version,password_hash,full_name)VALUES($1,'user',$2,$2,$3,$3,1,'synthetic','Import Notifications')`, principal, username, username+"@example.test")
	exec(`INSERT INTO app.accounts(id)VALUES($1)`, account)
	exec(`INSERT INTO app.users(principal_id,account_id)VALUES($1,$2)`, principal, account)
	exec(`INSERT INTO app.workout_upload_sessions(id,account_id,created_by,username_snapshot,file_count,max_concurrent_uploads,state,expires_at)VALUES($1,$2,$3,$4,2,2,'finished',clock_timestamp()+interval '1 hour')`, session, account, principal, username)
	jobs := []uuid.UUID{uuid.New(), uuid.New()}
	checksum := sha256.Sum256([]byte("{}"))
	for index, job := range jobs {
		batch, file := uuid.New(), uuid.New()
		exec(`INSERT INTO app.jobs(id,account_id,kind,priority,parameters)VALUES($1,$2,'manual-ingest',80,jsonb_build_object('uploadBatchId',upper(replace($3::uuid::text,'-',''))))`, job, account, batch)
		exec(`INSERT INTO app.workout_upload_batches(id,account_id,session_id,ordinal,provider_format,file_count,input_state,job_id)VALUES($1,$2,$3,$4,$5,1,'sealed',$6)`, batch, account, session, index+1, "synthetic-provider-"+string(rune('a'+index)), job)
		exec(`INSERT INTO app.workout_upload_files(id,account_id,session_id,batch_id,ordinal,filename,expected_bytes,received_bytes,transfer_state,accepted_at,checksum_sha256,processing_state)VALUES($1,$2,$3,$4,$5,'HealthAutoExport-2026-12-17.json',2,2,'accepted',clock_timestamp(),$6,'succeeded')`, file, account, session, batch, index+1, checksum[:])
	}
	exec(`SELECT set_config('app.job_transition','derive_parent',true)`)
	exec(`UPDATE app.jobs SET status='succeeded',terminal_at=clock_timestamp()WHERE id=$1`, jobs[0])
	assertCountQuery(t, tx, 0, `SELECT count(*) FROM app.notifications WHERE account_id=$1`, account)
	exec(`UPDATE app.jobs SET status='succeeded',terminal_at=clock_timestamp()WHERE id=$1`, jobs[1])
	assertCountQuery(t, tx, 1, `SELECT count(*) FROM app.notifications WHERE account_id=$1 AND condition_key=$2 AND title='Workout import completed.' AND message='Your requested upload and import completed successfully.'`, account, "upload-session:"+session.String())
	exec(`SELECT app.notify_upload_session_import($1)`, session)
	assertCountQuery(t, tx, 1, `SELECT count(*) FROM app.notifications WHERE account_id=$1`, account)
	manual := uuid.New()
	exec(`INSERT INTO app.jobs(id,account_id,kind,priority,parameters)VALUES($1,$2,'manual-ingest',80,'{}')`, manual, account)
	exec(`UPDATE app.jobs SET status='succeeded',terminal_at=clock_timestamp()WHERE id=$1`, manual)
	assertCountQuery(t, tx, 1, `SELECT count(*) FROM app.notifications WHERE account_id=$1 AND job_id=$2 AND title='Workout import completed.' AND message='Your requested manual data sync completed successfully.'`, account, manual)
	canceledSession, canceledBatch, canceledJob := uuid.New(), uuid.New(), uuid.New()
	exec(`INSERT INTO app.workout_upload_sessions(id,account_id,created_by,username_snapshot,file_count,max_concurrent_uploads,state,expires_at)VALUES($1,$2,$3,$4,1,2,'finished',clock_timestamp()+interval '1 hour')`, canceledSession, account, principal, username)
	exec(`INSERT INTO app.jobs(id,account_id,kind,priority,parameters)VALUES($1,$2,'manual-ingest',80,jsonb_build_object('uploadBatchId',upper(replace($3::uuid::text,'-',''))))`, canceledJob, account, canceledBatch)
	exec(`INSERT INTO app.workout_upload_batches(id,account_id,session_id,ordinal,provider_format,file_count,input_state,job_id)VALUES($1,$2,$3,1,'health-auto-export-json',1,'sealed',$4)`, canceledBatch, account, canceledSession, canceledJob)
	exec(`INSERT INTO app.workout_upload_files(id,account_id,session_id,batch_id,ordinal,filename,expected_bytes,received_bytes,transfer_state,accepted_at,checksum_sha256,processing_state)VALUES($1,$2,$3,$4,1,'HealthAutoExport-2026-12-17.json',2,2,'accepted',clock_timestamp(),$5,'succeeded')`, uuid.New(), account, canceledSession, canceledBatch, checksum[:])
	exec(`SELECT app.request_owned_upload_cancellation($1,$2)`, canceledSession, principal)
	exec(`UPDATE app.jobs SET status='succeeded',terminal_at=clock_timestamp()WHERE id=$1`, canceledJob)
	exec(`SELECT app.notify_upload_session_import($1)`, canceledSession)
	assertCountQuery(t, tx, 0, `SELECT count(*)FROM app.notifications WHERE account_id=$1 AND condition_key=$2`, account, "upload-session:"+canceledSession.String())
	assertCountQuery(t, tx, 1, `SELECT count(*)FROM app.notifications WHERE account_id=$1 AND condition_key=$2 AND state='unresolved'`, account, "upload-session:"+session.String())
	partialSession, partialBatch, partialJob := uuid.New(), uuid.New(), uuid.New()
	exec(`INSERT INTO app.workout_upload_sessions(id,account_id,created_by,username_snapshot,file_count,max_concurrent_uploads,state,expires_at)VALUES($1,$2,$3,$4,2,2,'finished',clock_timestamp()+interval '1 hour')`, partialSession, account, principal, username)
	exec(`INSERT INTO app.jobs(id,account_id,kind,priority,parameters)VALUES($1,$2,'manual-ingest',80,jsonb_build_object('uploadBatchId',upper(replace($3::uuid::text,'-',''))))`, partialJob, account, partialBatch)
	exec(`INSERT INTO app.workout_upload_batches(id,account_id,session_id,ordinal,provider_format,file_count,input_state,job_id)VALUES($1,$2,$3,1,'health-auto-export-json',2,'sealed',$4)`, partialBatch, account, partialSession, partialJob)
	exec(`INSERT INTO app.workout_upload_files(id,account_id,session_id,batch_id,ordinal,filename,expected_bytes,received_bytes,transfer_state,accepted_at,checksum_sha256,processing_state)VALUES($1,$2,$3,$4,1,'HealthAutoExport-2026-12-17.json',2,2,'accepted',clock_timestamp(),$5,'succeeded')`, uuid.New(), account, partialSession, partialBatch, checksum[:])
	exec(`INSERT INTO app.workout_upload_files(id,account_id,session_id,batch_id,ordinal,filename,expected_bytes,transfer_state)VALUES($1,$2,$3,$4,2,'HealthAutoExport-2026-12-16.json',2,'failed')`, uuid.New(), account, partialSession, partialBatch)
	exec(`UPDATE app.jobs SET status='partially-succeeded',terminal_at=clock_timestamp()WHERE id=$1`, partialJob)
	exec(`SELECT app.notify_upload_session_import($1)`, partialSession)
	assertCountQuery(t, tx, 1, `SELECT count(*)FROM app.notifications WHERE account_id=$1 AND condition_key=$2 AND severity='warning' AND title='Workout import completed with errors.' AND message='Some files could not be uploaded or imported. Review the upload task for details.'`, account, "upload-session:"+partialSession.String())
}
