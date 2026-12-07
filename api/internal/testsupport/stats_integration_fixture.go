package testsupport

import (
	"context"
	"fmt"
	"testing"

	"github.com/erhhung/workouts-explorer/internal/database"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func SeedStatsVisits(t *testing.T, ctx context.Context, db *pgxpool.Pool, account uuid.UUID, f WorkoutReadFixture) {
	t.Helper()
	tx := IntegrationAccountTransaction(t, db, account)
	defer tx.Rollback(ctx)
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := tx.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	var source uuid.UUID
	if err := tx.QueryRow(ctx, `SELECT source_id FROM app.fence_ingest_job($1,'read-fixture',$2,$3)`, f.JobID, f.ChildLease, database.SupportedSchemaVersion).Scan(&source); err != nil {
		t.Fatal(err)
	}
	exec(`INSERT INTO app.coverage_region_catalog(region_id,display_name) VALUES('geofabrik:stats','Fixture Region') ON CONFLICT DO NOTHING`)
	for _, history := range []struct {
		name, kind string
		dates      []string
	}{
		{"Return Road", "road", []string{"2024-02-29", "2025-02-28", "2025-02-28", "2026-03-01", "2026-03-01", "2026-03-25", "2027-03-02"}},
		{"Leap Trail", "road", []string{"2024-02-29", "2025-03-01"}},
		{"Boundary Path", "road", []string{"2024-03-24", "2024-03-25"}},
		{"Fresh%_Way", "road", []string{"2026-10-01", "2026-10-02"}},
		{"New Park", "park", []string{"2026-10-01", "2026-10-02"}},
		{"Fixture School", "education", []string{"2026-11-03", "2026-11-20"}},
		{"", "unnamed", []string{"2026-10-01"}},
	} {
		entity := uuid.New()
		var segments []uuid.UUID
		for range 2 {
			path, segment := uuid.New(), uuid.New()
			segments = append(segments, segment)
			var name any = history.name
			tags := "{}"
			if history.kind == "park" || history.kind == "unnamed" {
				name = nil
			}
			if history.kind == "park" {
				tags = fmt.Sprintf(`{"workouts:park_id":%q,"workouts:park_name":%q,"workouts:park_normalized_name":"new park","workouts:park_kind":"local_park"}`, entity.String(), history.name)
			} else if history.kind == "education" {
				tags = fmt.Sprintf(`{"workouts:education_id":%q,"workouts:education_name":%q}`, entity.String(), history.name)
			}
			exec(`INSERT INTO app.coverage_paths(account_id,logical_path_id,name,normalized_name,locality_relation_id,locality_relation_version,locality_name,broad_class)
				VALUES($1,$2,$3,lower($3),101,1,'Fixture Town','road')`, account, path, name)
			exec(`INSERT INTO app.path_segments(account_id,region_id,generation_id,physical_segment_id,logical_path_id,
				derivation_version,locality_relation_id,source_way_id,source_way_version,name,normalized_name,highway,broad_class,tags,segment_meters,geom)
				VALUES($1,'geofabrik:stats',1,$2,$3,4,101,1,1,$4,lower($4),'residential','road',$5::jsonb,30,
				ST_GeomFromText('LINESTRING(-105 40,-104.9999 40.0001)',4326))`, account, segment, path, name, tags)
		}
		if history.kind == "park" {
			exec(`INSERT INTO app.coverage_parks(account_id,park_id,name,normalized_name,park_kind,locality_relation_id,locality_relation_version,locality_name)
				VALUES($1,$2,'New Park','new park','local_park',101,1,'Fixture Town')`, account, entity)
		}
		for _, date := range history.dates {
			workout := uuid.Must(uuid.NewV7())
			exec(`INSERT INTO app.workouts(id,account_id,source_id,source_file_id,workout_type_id,provider_id,content_sha256,
				provider_label,started_at,ended_at,local_start_date,provider_duration)
				VALUES($1,$2,$3,$4,$5,$1::uuid::text,$6,'Running',$7::date+time '08:00' AT TIME ZONE 'UTC',
				$7::date+time '08:05' AT TIME ZONE 'UTC',$7::date,300)`, workout, account, f.SourceID, f.FileID, f.RunningID, f.Hash[:], date)
			exec(`INSERT INTO app.workout_route_points(account_id,workout_id,sequence,recorded_at,latitude,longitude)
				VALUES($1,$2,0,$3::date+time '08:00' AT TIME ZONE 'UTC',40,-105),
				($1,$2,1,$3::date+time '08:01' AT TIME ZONE 'UTC',40.0001,-104.9999)`, account, workout, date)
			exec(`INSERT INTO app.workout_routes(account_id,workout_id,point_count,minimum_longitude,minimum_latitude,
				maximum_longitude,maximum_latitude,has_complete_altitude,route)
				VALUES($1,$2,2,-105,40,-104.9999,40.0001,false,
				ST_GeomFromText('MULTILINESTRING((-105 40,-104.9999 40.0001))',4326))`, account, workout)
			exec(`INSERT INTO app.workout_coverage_states(account_id,workout_id,route_input_revision,route_input_sha256,
				readiness_state,map_data_ready_at,processing_state,applied_route_input_revision,applied_route_input_sha256,
				applied_rules_version,applied_sampling_version,applied_path_policy_version,applied_generations,processing_finished_at)
				VALUES($1,$2,1,$3,'map_data_ready',transaction_timestamp(),'current',1,$3,'coverage-experimental-v1',
				'coverage-sampling-experimental-v1','coverage-path-policy-experimental-v82',
				'[{"regionId":"geofabrik:stats","generation":1}]',transaction_timestamp())`, account, workout, f.Hash[:])
			for order, segment := range segments {
				exec(`INSERT INTO app.workout_segment_matches(account_id,workout_id,physical_segment_id,region_id,generation_id,
					logical_path_id,first_traversed_at,first_route_order,covered_meters,geom)
					SELECT account_id,$2,physical_segment_id,region_id,generation_id,logical_path_id,
					$4::date+time '08:00' AT TIME ZONE 'UTC',$5,30,ST_Multi(geom)
					FROM app.path_segments WHERE account_id=$1 AND physical_segment_id=$3`, account, workout, segment, date, order)
			}
		}
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
}
