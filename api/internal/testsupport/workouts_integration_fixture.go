package testsupport

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/erhhung/workouts-explorer/internal/database"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func RouteWorkoutDelete(handler http.Handler, workoutID uuid.UUID, bearer string) *httptest.ResponseRecorder {
	response := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodDelete, "/api/workouts/"+apicore.CompactUUID(workoutID), nil)
	request.Header.Set("Authorization", "Bearer "+bearer)
	handler.ServeHTTP(response, request)
	return response
}

func RouteWorkoutRangeDelete(handler http.Handler, startDate, endDate, bearer string) *httptest.ResponseRecorder {
	response := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodDelete, "/api/workouts?startDate="+startDate+"&endDate="+endDate, nil)
	request.Header.Set("Authorization", "Bearer "+bearer)
	handler.ServeHTTP(response, request)
	return response
}

type WorkoutReadFixture struct {
	Workouts                    []uuid.UUID `json:"-"`
	SourceID, FileID, RunningID uuid.UUID   `json:"-"`
	JobID, ChildLease           uuid.UUID   `json:"-"`
	Hash                        [32]byte    `json:"-"`
}

func InsertWorkoutReadFixtures(t *testing.T, adminDB, workerDB *pgxpool.Pool, accountID uuid.UUID) WorkoutReadFixture {
	t.Helper()
	ctx := context.Background()
	sourceID, parentID, jobID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	tx := IntegrationAccountTransaction(t, adminDB, accountID)
	defer tx.Rollback(ctx)
	_, err := tx.Exec(ctx, `INSERT INTO app.sources(id,account_id,display_name,canonical_display_name,type,config_envelope,status)
	 VALUES($1,$2,$3,$3,'health-auto-export-local',$4,'connected')`, sourceID, accountID, "read-fixture-"+sourceID.String(), []byte("fixture"))
	if err == nil {
		_, err = tx.Exec(ctx, `INSERT INTO app.jobs(id,account_id,kind,priority,status) VALUES($1,$2,'manual_ingest',80,'queued')`, parentID, accountID)
	}
	if err == nil {
		parameters := fmt.Sprintf(`{"sourceId":"%s","generation":1,"mode":"incremental"}`, apicore.CompactUUID(sourceID))
		_, err = tx.Exec(ctx, `INSERT INTO app.jobs(id,parent_job_id,account_id,kind,priority,status,parameters)
			VALUES($1,$2,$3,'manual_ingest_source',80,'queued',$4)`, jobID, parentID, accountID, parameters)
	}
	if err == nil {
		_, err = tx.Exec(ctx, `INSERT INTO app.job_config_snapshots(job_id,account_id,source_id,source_generation,config_envelope) VALUES($1,$2,$3,1,$4)`, jobID, accountID, sourceID, []byte("fixture"))
	}
	if err == nil {
		_, err = tx.Exec(ctx, `INSERT INTO app.job_source_contexts(job_id,account_id,source_id,source_generation,display_name,source_type)
		 VALUES($1,$2,$3,1,'Archived NFS','health-auto-export-local')`, jobID, accountID, sourceID)
	}
	if err == nil {
		err = tx.Commit(ctx)
	}
	if err != nil {
		t.Fatal(err)
	}
	childLease := uuid.New()
	if !claimFixtureJob(t, workerDB, accountID, jobID, "read-fixture", childLease) {
		t.Fatal("fixture jobs could not be claimed")
	}

	fileID, cyclingID, runningID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	workouts := []uuid.UUID{
		uuid.Must(uuid.NewV7()),
		uuid.Must(uuid.NewV7()),
		uuid.Must(uuid.NewV7()),
	}
	hash := sha256.Sum256([]byte(sourceID.String()))
	tx, err = workerDB.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, `SELECT set_config('app.account_id',$1,true)`, accountID.String()); err == nil {
		var fenced uuid.UUID
		err = tx.QueryRow(ctx, `SELECT source_id FROM app.fence_ingest_job($1,'read-fixture',$2,$3)`, jobID, childLease, database.SupportedSchemaVersion).Scan(&fenced)
	}
	if err == nil {
		// Owner reads are valid during import; completed files require a receipt manifest.
		_, err = tx.Exec(ctx, `INSERT INTO app.source_files(id,account_id,source_id,job_id,relative_name,size_bytes,checksum_sha256,state,processing_started_at) VALUES($1,$2,$3,$4,'archive/fixture.json',1,$5,'processing',transaction_timestamp())`, fileID, accountID, sourceID, jobID, hash[:])
	}
	if err == nil {
		_, err = tx.Exec(ctx, `INSERT INTO app.workout_types(id,account_id,type_key,provider_label) VALUES($1,$2,'cycling','Cycling'),($3,$2,'running','Running')`, cyclingID, accountID, runningID)
	}
	if err == nil {
		_, err = tx.Exec(ctx, `INSERT INTO app.workouts(id,account_id,source_id,source_file_id,workout_type_id,provider_id,content_sha256,provider_label,started_at,ended_at,start_offset_minutes,end_offset_minutes,local_start_date,provider_duration,is_indoor,location)
		 VALUES
		 ($1,$4,$5,$6,$7,'read-1',$8,'Running','2026-03-07T15:00:00Z','2026-03-07T15:04:00Z',-420,-420,'2026-03-07',240.125,false,'Trail'),
		 ($2,$4,$5,$6,$9,'read-2',$8,'Cycling','2026-03-08T15:00:00Z','2026-03-08T15:02:00Z',-420,-360,'2026-03-08',120.125,NULL,NULL),
		 ($3,$4,$5,$6,$7,'read-3',$8,'Running','2026-03-09T15:00:00Z','2026-03-09T15:04:00Z',NULL,NULL,'2026-03-09',240.125,true,'Gym')`, workouts[0], workouts[1], workouts[2], accountID, sourceID, fileID, runningID, hash[:], cyclingID)
	}
	if err == nil {
		_, err = tx.Exec(ctx, `INSERT INTO app.workout_aggregates(account_id,workout_id,metric,value,unit,origin) VALUES
		 ($1,$2,'distance',5.5,'km','provider_direct'),($1,$2,'active_energy_burned',200.25,'kcal','provider_direct'),($1,$2,'total_energy',300.25,'kcal','provider_direct'),
		 ($1,$2,'speed_average',12,'km/hr','provider_direct'),
		 ($1,$3,'distance',3,'km','provider_direct'),($1,$3,'active_energy_burned',100.25,'kcal','provider_direct'),($1,$3,'total_energy',150.25,'kcal','provider_direct'),
		 ($1,$3,'heart_rate_average',123.5,'count/min','provider_direct'),($1,$3,'heart_rate_maximum',180,'count/min','provider_direct'),($1,$3,'elevation_up',42.75,'m','provider_direct'),
		 ($1,$4,'distance',99,'mi','provider_direct'),($1,$4,'active_energy_burned',999,'kJ','provider_direct'),
		 ($1,$4,'speed_average',20,'m/s','provider_direct'),($1,$4,'heart_rate_average',170,'bpm','provider_direct'),
		 ($1,$4,'elevation_up',1000,'ft','provider_direct')`, accountID, workouts[0], workouts[1], workouts[2])
	}
	if err == nil {
		_, err = tx.Exec(ctx, `INSERT INTO app.workout_route_points(account_id,workout_id,sequence,recorded_at,timestamp_offset_minutes,latitude,longitude,altitude,speed,course,horizontal_accuracy,vertical_accuracy,speed_accuracy,course_accuracy) VALUES
		 ($1,$2,0,'2026-03-08T15:01:00Z',-420,40,-105,1600.25,3.5,180,4.2,5.3,0.4,1.5),
       ($1,$2,1,'2026-03-08T15:01:00Z',-420,40.0001,-104.9999,1601.25,NULL,NULL,NULL,NULL,NULL,NULL),
		 ($1,$3,0,'2026-03-07T15:01:00Z',-420,39.9,-105.1,NULL,NULL,NULL,NULL,NULL,NULL,NULL),
       ($1,$3,1,'2026-03-07T15:02:00Z',-420,39.9001,-105.0999,NULL,NULL,NULL,NULL,NULL,NULL,NULL)`, accountID, workouts[1], workouts[0])
	}
	if err == nil {
		var replaced bool
		err = tx.QueryRow(ctx, `SELECT app.replace_workout_route_summary($1,2,-105,40,-104.9,40.1,1600.25,1601.25,1,true)`, workouts[1]).Scan(&replaced)
		if err == nil && !replaced {
			err = errors.New("3D fixture route summary was not replaced")
		}
	}
	if err == nil {
		var replaced bool
		err = tx.QueryRow(ctx, `SELECT app.replace_workout_route_summary($1,2,-105.1,39.9,-105,40,NULL,NULL,NULL,false)`, workouts[0]).Scan(&replaced)
		if err == nil && !replaced {
			err = errors.New("2D fixture route summary was not replaced")
		}
	}
	if err == nil {
		for _, workoutID := range workouts[:2] {
			var replaced bool
			err = tx.QueryRow(ctx, `SELECT app.replace_workout_split_summary($1)`, workoutID).Scan(&replaced)
			if err != nil || !replaced {
				break
			}
		}
	}
	if err == nil {
		_, err = tx.Exec(ctx, `INSERT INTO app.workout_import_events(id,account_id,source_id,workout_id,source_file_id,job_id,kind,content_sha256,warnings,created_at) VALUES
		 ($1,$4,$5,$6,$7,$8,'created',$9,'[]','2026-03-08T15:03:00Z'),
		 ($2,$4,$5,$6,$7,$8,'updated',$9,'[{"code":"invalid_optional_route_value","field":"route_speed","route_point":0}]','2026-03-08T15:04:00Z'),
		 ($3,$4,$5,$6,$7,$8,'matched_unchanged',$9,'[]','2026-03-08T15:05:00Z')`,
			uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), accountID, sourceID, workouts[1], fileID, jobID, hash[:])
	}
	if err == nil {
		err = tx.Commit(ctx)
	}
	if err != nil {
		t.Fatal(err)
	}
	// This fixture covers legacy/provider fallback; GPS-derived pace has separate coverage.
	legacy, err := adminDB.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer legacy.Rollback(ctx)
	if _, err = legacy.Exec(ctx, `SELECT set_config('app.account_id',$1,true)`, accountID.String()); err == nil {
		_, err = legacy.Exec(ctx, `UPDATE app.workout_routes SET pace_distance_meters=NULL,pace_elapsed_seconds=NULL,
            fastest_kilometer_split_seconds=NULL,slowest_kilometer_split_seconds=NULL,
            fastest_mile_split_seconds=NULL,slowest_mile_split_seconds=NULL WHERE account_id=$1 AND workout_id=ANY($2)`, accountID, workouts[:2])
	}
	if err != nil {
		t.Fatal(err)
	}
	if err = legacy.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	return WorkoutReadFixture{Workouts: workouts, SourceID: sourceID, FileID: fileID, RunningID: runningID, JobID: jobID, ChildLease: childLease, Hash: hash}
}

func InsertConcurrentWorkout(t *testing.T, workerDB *pgxpool.Pool, accountID uuid.UUID, fixture WorkoutReadFixture) {
	t.Helper()
	ctx := context.Background()
	tx, err := workerDB.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `SELECT set_config('app.account_id',$1,true)`, accountID.String()); err != nil {
		t.Fatal(err)
	}
	var sourceID uuid.UUID
	if err := tx.QueryRow(ctx, `SELECT source_id FROM app.fence_ingest_job($1,'read-fixture',$2,$3)`, fixture.JobID, fixture.ChildLease, database.SupportedSchemaVersion).Scan(&sourceID); err != nil || sourceID != fixture.SourceID {
		t.Fatalf("concurrent fixture fence source=%s err=%v", sourceID, err)
	}
	workoutID := uuid.Must(uuid.NewV7())
	if _, err := tx.Exec(ctx, `INSERT INTO app.workouts(id,account_id,source_id,source_file_id,workout_type_id,provider_id,content_sha256,provider_label,started_at,ended_at,local_start_date,provider_duration)
	 VALUES($1,$2,$3,$4,$5,$6,$7,'Running','2026-03-09T20:00:00Z','2026-03-09T20:01:00Z','2026-03-09',60)`, workoutID, accountID, fixture.SourceID, fixture.FileID, fixture.RunningID, "concurrent-"+workoutID.String(), fixture.Hash[:]); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
}

func claimFixtureJob(t *testing.T, db *pgxpool.Pool, accountID, jobID uuid.UUID, worker string, lease uuid.UUID) bool {
	t.Helper()
	tx, err := db.Begin(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(context.Background())
	if _, err := tx.Exec(context.Background(), `SELECT set_config('app.account_id',$1,true)`, accountID.String()); err != nil {
		t.Fatal(err)
	}
	var claimed bool
	if err := tx.QueryRow(context.Background(), `SELECT app.claim_job($1,$2,$3,interval '5 minutes')`, jobID, worker, lease).Scan(&claimed); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(context.Background()); err != nil {
		t.Fatal(err)
	}
	return claimed
}

func RouteOwnerRead(handler http.Handler, path, bearer string) *httptest.ResponseRecorder {
	request := httptest.NewRequest(http.MethodGet, path, nil)
	request.Header.Set("Authorization", "Bearer "+bearer)
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, request)
	return response
}
