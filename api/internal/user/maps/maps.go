package maps

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"time"

	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	internalcoverage "github.com/erhhung/workouts-explorer/internal/coverage"
	"github.com/erhhung/workouts-explorer/internal/healthautoexport"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	openapi_types "github.com/oapi-codegen/runtime/types"
)

var ErrBulkCoverageLimit = errors.New("bulk road coverage exceeds 50000 entities or 64 MiB of JSON; select a smaller date range")

func (s *Handlers) CreateMapSelection(w http.ResponseWriter, r *http.Request, params generated.CreateMapSelectionParams) {
	session, ok := s.RequireSession(w, r, "user")
	if !ok || !apicore.RequireCSRF(w, r, session, params.XCSRFToken) {
		return
	}
	var input generated.MapSelectionCreate
	if !apicore.DecodeJSON(w, r, &input) {
		return
	}
	accountID := *session.AccountID
	tx, err := s.SessionAccountTransactionWithOptions(r.Context(), session, pgx.TxOptions{IsoLevel: pgx.RepeatableRead})
	if err != nil {
		writeMapUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	prefs, err := apicore.QueryReadPreferences(r.Context(), tx, accountID)
	if err != nil {
		writeMapUnavailable(w, r)
		return
	}
	resolved, field, err := apicore.ResolveAccountRange(r.Context(), tx, apicore.RangeInput{input.StartDate, input.EndDate, input.DateRangeEnum, input.Tz}, prefs, time.Now())
	if err != nil {
		if field == "" {
			writeMapUnavailable(w, r)
			return
		}
		apicore.WriteWorkoutRangeError(w, r, field, err.Error())
		return
	}
	workoutIDs, valid := NormalizedMapWorkoutIDs(input.WorkoutIds)
	if !valid {
		apicore.WriteFieldError(w, r, "workoutIds", "unique", "workoutIds must identify unique workouts")
		return
	}
	var focusedWorkoutID *uuid.UUID
	if input.FocusedWorkoutId != nil {
		parsed, ok := apicore.ParseCompactUUID(string(*input.FocusedWorkoutId))
		if !ok {
			apicore.WriteFieldError(w, r, "focusedWorkoutId", "format", "focusedWorkoutId must identify a workout")
			return
		}
		focusedWorkoutID = &parsed
		if input.WorkoutIds != nil && !ContainsUUID(workoutIDs, parsed) {
			apicore.WriteFieldError(w, r, "focusedWorkoutId", "subset", "focusedWorkoutId must be included in workoutIds")
			return
		}
	}
	var generation int64
	if err := tx.QueryRow(r.Context(), `SELECT app.lock_account_data_generation()`).Scan(&generation); err != nil {
		writeMapUnavailable(w, r)
		return
	}
	selectionID, err := uuid.NewV7()
	if err != nil {
		writeMapUnavailable(w, r)
		return
	}
	expiresAt := time.Now().UTC().Add(apicore.MapSelectionLifetime)
	if session.ExpiresAt.Before(expiresAt) {
		expiresAt = session.ExpiresAt
	}
	selectionKind := "complete_range"
	if input.WorkoutIds != nil {
		selectionKind = "explicit_subset"
	}
	if _, err := tx.Exec(r.Context(), `INSERT INTO app.map_selections(id,account_id,session_id,generation,expires_at,start_date,end_date,selection_kind,focused_workout_id,all_time)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, selectionID, accountID, session.SessionID, generation, expiresAt,
		resolved.Start, resolved.End, selectionKind, focusedWorkoutID, resolved.AllTime); err != nil {
		writeMapUnavailable(w, r)
		return
	}
	inserted, err := InsertMapSelectionWorkouts(r.Context(), tx, accountID, selectionID, resolved, workoutIDs, input.WorkoutIds != nil)
	if err != nil {
		writeMapUnavailable(w, r)
		return
	}
	if input.WorkoutIds != nil && inserted != int64(len(workoutIDs)) {
		apicore.WriteProblem(w, r, http.StatusNotFound, "Not Found", "one or more routed workouts are unavailable")
		return
	}
	if input.WorkoutIds == nil && !resolved.AllTime && inserted > 5000 {
		apicore.WriteFieldError(w, r, "dateRangeEnum", "limit", "the resolved period contains more than 5000 routed workouts")
		return
	}
	if focusedWorkoutID != nil {
		var selected bool
		if err := tx.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM app.map_selection_workouts
			WHERE account_id=$1 AND selection_id=$2 AND workout_id=$3)`, accountID, selectionID, *focusedWorkoutID).Scan(&selected); err != nil {
			writeMapUnavailable(w, r)
			return
		}
		if !selected {
			apicore.WriteProblem(w, r, http.StatusNotFound, "Not Found", "one or more routed workouts are unavailable")
			return
		}
	}
	var contextID uuid.UUID
	var displayRevision int64
	var policyVersion string
	if err := tx.QueryRow(r.Context(), `SELECT context_id,display_revision,policy_version
		FROM app.prepare_coverage_display_context($1,$2,$3,$4)`, accountID, session.SessionID, selectionID, generation).
		Scan(&contextID, &displayRevision, &policyVersion); err != nil {
		writeMapUnavailable(w, r)
		return
	}
	response, err := ReadMapSelection(r.Context(), tx, accountID, selectionID, generation, expiresAt, resolved, focusedWorkoutID)
	if err == nil {
		_, err = tx.Exec(r.Context(), `SELECT app.prepare_coverage_language_context($1,$2,$3,$4)`, accountID, session.SessionID, selectionID, generation)
	}
	if err != nil {
		writeMapUnavailable(w, r)
		return
	}
	response.CoverageDisplayPolicy = policyVersion
	response.CoverageDisplayRevision = displayRevision
	if err := tx.Commit(r.Context()); err != nil {
		var pgError *pgconn.PgError
		if errors.As(err, &pgError) {
			slog.WarnContext(r.Context(), "map selection commit failed", "sqlstate", pgError.Code, "constraint", pgError.ConstraintName)
		}
		writeMapUnavailable(w, r)
		return
	}
	w.Header().Set("Location", "/api/map-selections/"+response.Id)
	apicore.WriteJSON(w, http.StatusCreated, response)
}

func ContainsUUID(values []uuid.UUID, target uuid.UUID) bool {
	for _, value := range values {
		if value == target {
			return true
		}
	}
	return false
}

func NormalizedMapWorkoutIDs(values *[]generated.UUIDInput) ([]uuid.UUID, bool) {
	if values == nil {
		return nil, true
	}
	result := make([]uuid.UUID, 0, len(*values))
	seen := make(map[uuid.UUID]struct{}, len(*values))
	for _, value := range *values {
		id, ok := apicore.ParseCompactUUID(string(value))
		if !ok {
			return nil, false
		}
		if _, exists := seen[id]; exists {
			return nil, false
		}
		seen[id] = struct{}{}
		result = append(result, id)
	}
	return result, true
}

func InsertMapSelectionWorkouts(ctx context.Context, tx pgx.Tx, accountID, selectionID uuid.UUID, resolved apicore.ResolvedRange, workoutIDs []uuid.UUID, explicit bool) (int64, error) {
	filter := ""
	limit := " LIMIT 5001"
	arguments := []any{accountID, selectionID}
	if resolved.AllTime {
		limit = ""
	} else {
		filter = " AND workout.local_start_date BETWEEN $3 AND $4"
		arguments = append(arguments, resolved.Start, resolved.End)
	}
	if explicit {
		filter += fmt.Sprintf(" AND workout.id=ANY($%d::uuid[])", len(arguments)+1)
		limit = ""
		arguments = append(arguments, workoutIDs)
	}
	command, err := tx.Exec(ctx, `
		INSERT INTO app.map_selection_workouts(account_id,selection_id,workout_id,sort_order)
		SELECT $1,$2,workout.id,(row_number() OVER (ORDER BY workout.started_at,workout.id)-1)::integer
		  FROM app.workouts workout
		  JOIN app.workout_routes route ON route.workout_id=workout.id AND route.account_id=workout.account_id
		 WHERE workout.account_id=$1
		   AND workout.deletion_requested_at IS NULL AND route.route IS NOT NULL`+filter+limit, arguments...)
	if err != nil {
		return 0, err
	}
	return command.RowsAffected(), nil
}

func ReadMapSelection(ctx context.Context, tx pgx.Tx, accountID, selectionID uuid.UUID, generation int64, expiresAt time.Time, resolved apicore.ResolvedRange, focusedWorkoutID *uuid.UUID) (generated.MapSelection, error) {
	result := generated.MapSelection{
		Id: apicore.CompactUUID(selectionID), DataGeneration: generation, ExpiresAt: expiresAt, Range: apicore.RangeResponse(resolved),
		RouteTileUrl:    fmt.Sprintf("/api/map-selections/%s/route-tiles/%d/{z}/{x}/{y}.pbf", apicore.CompactUUID(selectionID), generation),
		CoverageTileUrl: fmt.Sprintf("/api/map-selections/%s/coverage-tiles/%d/{z}/{x}/{y}.pbf", apicore.CompactUUID(selectionID), generation),
		Workouts:        make([]generated.MapSelectionWorkout, 0),
	}
	if focusedWorkoutID == nil {
		result.FocusedWorkoutId.SetNull()
	} else {
		result.FocusedWorkoutId.Set(apicore.CompactUUID(*focusedWorkoutID))
	}
	rows, err := tx.Query(ctx, `
		SELECT workout.id,workout_type.id,workout_type.type_key,workout_type.provider_label,
		       workout.started_at,workout.ended_at,workout.provider_duration::text,workout.local_start_date,
               ST_XMin(Box3D(route.route)),ST_YMin(Box3D(route.route)),ST_XMax(Box3D(route.route)),ST_YMax(Box3D(route.route)),
		       coverage.coverage_minimum_longitude,coverage.coverage_minimum_latitude,
		       coverage.coverage_maximum_longitude,coverage.coverage_maximum_latitude,
		       metrics.distance_value::text,metrics.distance_unit,
		       CASE WHEN route.pace_distance_meters>0 THEN trim_scale(route.pace_elapsed_seconds::numeric*1000/(60*route.pace_distance_meters::numeric))::text
                    WHEN metrics.distance_value>0 THEN trim_scale(workout.provider_duration/(60*metrics.distance_value))::text END,
		       CASE WHEN route.pace_distance_meters>0 OR metrics.distance_value>0 THEN 'min/km' END,
		       metrics.energy_value::text,metrics.energy_unit,metrics.heart_rate_value::text,metrics.heart_rate_unit,
		       metrics.elevation_value::text,metrics.elevation_unit,
		       coverage.readiness_state,coverage.processing_state,coverage.applied_result_status,
		       coverage.applied_route_input_revision IS NOT NULL,
		       app.coverage_display_target_current(workout.account_id,workout.id,$3,$4,$5)
		  FROM app.map_selection_workouts selected
		  JOIN app.workouts workout ON workout.id=selected.workout_id AND workout.account_id=selected.account_id
		  JOIN app.workout_types workout_type ON workout_type.id=workout.workout_type_id AND workout_type.account_id=workout.account_id
		  JOIN app.workout_routes route ON route.workout_id=workout.id AND route.account_id=workout.account_id
		  LEFT JOIN app.workout_coverage_states coverage ON coverage.workout_id=workout.id AND coverage.account_id=workout.account_id
		  LEFT JOIN LATERAL (SELECT
		    max(value) FILTER (WHERE metric='distance' AND unit='km') AS distance_value,max(unit) FILTER (WHERE metric='distance' AND unit='km') AS distance_unit,
		    max(value) FILTER (WHERE metric='speed_average' AND unit='km/hr') AS speed_value,
		    max(value) FILTER (WHERE metric='total_energy' AND unit='kcal') AS energy_value,
		    max(unit) FILTER (WHERE metric='total_energy' AND unit='kcal') AS energy_unit,
		    max(value) FILTER (WHERE metric='heart_rate_average' AND unit='count/min') AS heart_rate_value,max(unit) FILTER (WHERE metric='heart_rate_average' AND unit='count/min') AS heart_rate_unit,
		    max(value) FILTER (WHERE metric='elevation_up' AND unit='m') AS elevation_value,max(unit) FILTER (WHERE metric='elevation_up' AND unit='m') AS elevation_unit
		    FROM app.workout_aggregates aggregate WHERE aggregate.workout_id=workout.id AND aggregate.account_id=workout.account_id) metrics ON true
		 WHERE selected.account_id=$1 AND selected.selection_id=$2
		 ORDER BY selected.sort_order`, accountID, selectionID, string(internalcoverage.ExperimentalRulesV1),
		string(internalcoverage.ExperimentalSamplingV1), string(internalcoverage.CurrentPathPolicyVersion))
	if err != nil {
		return generated.MapSelection{}, err
	}
	defer rows.Close()
	var bounds *generated.RouteBounds
	var coverageBounds *generated.RouteBounds
	for rows.Next() {
		var workoutID, typeID uuid.UUID
		var typeKey, typeName string
		var startedAt, endedAt time.Time
		var duration string
		var localStartDate *time.Time
		var distanceValue, distanceUnit, paceValue, paceUnit, caloriesValue, caloriesUnit *string
		var heartRateValue, heartRateUnit, elevationValue, elevationUnit *string
		var coverageState, processingState, appliedResultStatus *string
		var appliedCoverage, appliedCoverageCurrent bool
		var minimumLongitude, minimumLatitude, maximumLongitude, maximumLatitude float64
		var coverageMinLongitude, coverageMinLatitude, coverageMaxLongitude, coverageMaxLatitude *float64
		if err := rows.Scan(&workoutID, &typeID, &typeKey, &typeName, &startedAt, &endedAt, &duration, &localStartDate,
			&minimumLongitude, &minimumLatitude, &maximumLongitude, &maximumLatitude,
			&coverageMinLongitude, &coverageMinLatitude, &coverageMaxLongitude, &coverageMaxLatitude,
			&distanceValue, &distanceUnit, &paceValue, &paceUnit, &caloriesValue, &caloriesUnit,
			&heartRateValue, &heartRateUnit, &elevationValue, &elevationUnit,
			&coverageState, &processingState, &appliedResultStatus, &appliedCoverage, &appliedCoverageCurrent); err != nil {
			return generated.MapSelection{}, err
		}
		item := generated.MapSelectionWorkout{
			Id: apicore.CompactUUID(workoutID), StartedAt: startedAt, EndedAt: endedAt, Duration: duration, PartialRoute: false,
			Type:              generated.MapSelectionWorkoutType{Id: apicore.CompactUUID(typeID), Key: typeKey, Name: healthautoexport.CanonicalActivityLabel(typeName)},
			Bounds:            generated.RouteBounds{MinimumLongitude: minimumLongitude, MinimumLatitude: minimumLatitude, MaximumLongitude: maximumLongitude, MaximumLatitude: maximumLatitude},
			CoverageReadiness: MapCoverageReadiness(coverageState, processingState, appliedCoverage, appliedCoverageCurrent, appliedResultStatus),
		}
		item.CoverageBounds.SetNull()
		if appliedCoverage && coverageMinLongitude != nil && coverageMinLatitude != nil && coverageMaxLongitude != nil && coverageMaxLatitude != nil {
			value := generated.RouteBounds{MinimumLongitude: *coverageMinLongitude, MinimumLatitude: *coverageMinLatitude,
				MaximumLongitude: *coverageMaxLongitude, MaximumLatitude: *coverageMaxLatitude}
			item.CoverageBounds.Set(value)
			if coverageBounds == nil {
				coverageBounds = &value
			} else {
				coverageBounds.MinimumLongitude = min(coverageBounds.MinimumLongitude, value.MinimumLongitude)
				coverageBounds.MinimumLatitude = min(coverageBounds.MinimumLatitude, value.MinimumLatitude)
				coverageBounds.MaximumLongitude = max(coverageBounds.MaximumLongitude, value.MaximumLongitude)
				coverageBounds.MaximumLatitude = max(coverageBounds.MaximumLatitude, value.MaximumLatitude)
			}
		}
		apicore.SetMetric(&item.Distance, distanceValue, distanceUnit)
		apicore.SetMetric(&item.Pace, paceValue, paceUnit)
		apicore.SetMetric(&item.Calories, caloriesValue, caloriesUnit)
		apicore.SetMetric(&item.HeartRate, heartRateValue, heartRateUnit)
		apicore.SetMetric(&item.ElevationGain, elevationValue, elevationUnit)
		if localStartDate == nil {
			item.LocalStartDate.SetNull()
		} else {
			item.LocalStartDate.Set(openapi_types.Date{Time: *localStartDate})
		}
		result.Workouts = append(result.Workouts, item)
		if bounds == nil {
			bounds = &generated.RouteBounds{MinimumLongitude: minimumLongitude, MinimumLatitude: minimumLatitude, MaximumLongitude: maximumLongitude, MaximumLatitude: maximumLatitude}
		} else {
			bounds.MinimumLongitude = min(bounds.MinimumLongitude, minimumLongitude)
			bounds.MinimumLatitude = min(bounds.MinimumLatitude, minimumLatitude)
			bounds.MaximumLongitude = max(bounds.MaximumLongitude, maximumLongitude)
			bounds.MaximumLatitude = max(bounds.MaximumLatitude, maximumLatitude)
		}
	}
	if err := rows.Err(); err != nil {
		return generated.MapSelection{}, err
	}
	if bounds == nil {
		result.Bounds.SetNull()
	} else {
		result.Bounds.Set(*bounds)
	}
	result.CoverageBounds.SetNull()
	if coverageBounds != nil {
		result.CoverageBounds.Set(*coverageBounds)
	}
	return result, nil
}

func MapCoverageReadiness(state, processing *string, appliedCoverage, appliedCoverageCurrent bool, appliedResultStatus *string) generated.CoverageReadiness {
	result := generated.CoverageReadiness{
		MapDataStatus:    generated.CoverageReadinessMapDataStatusPending,
		ProcessingStatus: generated.CoverageReadinessProcessingStatusUnprocessed,
		ResultStatus:     generated.CoverageReadinessResultStatusNone,
	}
	if state != nil {
		switch *state {
		case "map_data_ready":
			result.MapDataStatus = generated.CoverageReadinessMapDataStatusReady
		case "unavailable":
			result.MapDataStatus = generated.CoverageReadinessMapDataStatusUnavailable
		}
	}
	if processing != nil {
		switch *processing {
		case "queued", "running", "current", "failed", "stale":
			result.ProcessingStatus = generated.CoverageReadinessProcessingStatus(*processing)
		}
	}
	if appliedCoverage {
		result.ResultStatus = generated.CoverageReadinessResultStatusStale
		if appliedCoverageCurrent {
			result.ResultStatus = generated.CoverageReadinessResultStatusCurrent
			result.MapDataStatus = generated.CoverageReadinessMapDataStatusReady
			if result.ProcessingStatus == generated.CoverageReadinessProcessingStatusStale {
				result.ProcessingStatus = generated.CoverageReadinessProcessingStatusCurrent
			}
		}
		if appliedResultStatus != nil && *appliedResultStatus == "no_matches" {
			result.ResultStatus = generated.CoverageReadinessResultStatusNoMatches
		}
	}
	return result
}

func (s *Handlers) DeleteMapSelection(w http.ResponseWriter, r *http.Request, mapSelectionID generated.MapSelectionID, params generated.DeleteMapSelectionParams) {
	session, ok := s.RequireSession(w, r, "user")
	if !ok || !apicore.RequireCSRF(w, r, session, params.XCSRFToken) {
		return
	}
	id, ok := apicore.ParseCompactUUID(string(mapSelectionID))
	if !ok {
		apicore.WriteProblem(w, r, http.StatusBadRequest, "Bad Request", "map selection ID is invalid")
		return
	}
	tx, err := s.SessionAccountTransactionWithOptions(r.Context(), session, pgx.TxOptions{})
	if err != nil {
		writeMapUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	if _, err := tx.Exec(r.Context(), `DELETE FROM app.map_selections WHERE account_id=$1 AND id=$2 AND session_id=$3`, *session.AccountID, id, session.SessionID); err != nil || tx.Commit(r.Context()) != nil {
		writeMapUnavailable(w, r)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Handlers) ListMapSelectionCoveragePaths(w http.ResponseWriter, r *http.Request, mapSelectionID generated.MapSelectionID, params generated.ListMapSelectionCoveragePathsParams) {
	session, ok := s.RequireSession(w, r, "user")
	if !ok {
		return
	}
	id, valid := apicore.ParseCompactUUID(string(mapSelectionID))
	if !valid {
		apicore.WriteProblem(w, r, http.StatusBadRequest, "Bad Request", "map selection ID is invalid")
		return
	}
	page, pageSize := 1, 25
	if params.Page != nil {
		page = *params.Page
	}
	if params.PageSize != nil {
		pageSize = *params.PageSize
	}
	sortValue := "rangeCount:desc"
	if params.Sort != nil {
		sortValue = string(*params.Sort)
	}
	orderBy := map[string]string{
		"rangeCount:desc":    "range_workout_count DESC,entity_kind,entity_id",
		"rangeCount:asc":     "range_workout_count,entity_kind,entity_id",
		"name:asc":           apicore.CoveragePreferredNameSQL + " ASC NULLS LAST,entity_kind,entity_id",
		"name:desc":          apicore.CoveragePreferredNameSQL + " DESC NULLS LAST,entity_kind,entity_id",
		"cityOrRegion:asc":   apicore.CoveragePreferredPlaceSQL + " ASC,entity_kind,entity_id",
		"cityOrRegion:desc":  apicore.CoveragePreferredPlaceSQL + " DESC,entity_kind,entity_id",
		"rangeFirst:asc":     "range_first_date,entity_kind,entity_id",
		"rangeFirst:desc":    "range_first_date DESC,entity_kind,entity_id",
		"allTimeFirst:asc":   "all_time_first_date,entity_kind,entity_id",
		"allTimeFirst:desc":  "all_time_first_date DESC,entity_kind,entity_id",
		"rangeLatest:asc":    "range_latest_date,entity_kind,entity_id",
		"rangeLatest:desc":   "range_latest_date DESC,entity_kind,entity_id",
		"allTimeLatest:asc":  "all_time_latest_date,entity_kind,entity_id",
		"allTimeLatest:desc": "all_time_latest_date DESC,entity_kind,entity_id",
	}[sortValue]
	if orderBy == "" {
		apicore.WriteProblem(w, r, http.StatusBadRequest, "Bad Request", "coverage path sort is invalid")
		return
	}
	// Keep generation validation and coverage reads on the same snapshot.
	tx, err := s.SessionAccountTransactionWithOptions(r.Context(), session, pgx.TxOptions{IsoLevel: pgx.RepeatableRead})
	if err != nil {
		writeMapUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	var exists bool
	if err := tx.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM app.map_selections selection
		JOIN app.account_data_generations generation ON generation.account_id=selection.account_id
		WHERE selection.id=$1 AND selection.account_id=$2 AND selection.session_id=$3 AND selection.generation=$4
		AND generation.generation=$4 AND selection.expires_at>transaction_timestamp())`, id, *session.AccountID,
		session.SessionID, params.Generation).Scan(&exists); err != nil {
		writeMapUnavailable(w, r)
		return
	}
	if !exists {
		apicore.WriteProblem(w, r, http.StatusNotFound, "Not Found", "map selection is unavailable")
		return
	}
	var search *string
	if params.Search != nil && *params.Search != "" {
		value := *params.Search
		search = &value
	}
	if params.Bulk != nil && *params.Bulk {
		body, err := QueryBulkRoadCoveragePaths(r.Context(), tx,
			[]any{*session.AccountID, session.SessionID, id, params.Generation, search}, orderBy)
		if errors.Is(err, ErrBulkCoverageLimit) {
			apicore.WriteValidationProblem(w, r, http.StatusUnprocessableEntity, err.Error(),
				generated.ValidationError{Field: "bulk", Code: "limit"})
			return
		}
		if err != nil || tx.Commit(r.Context()) != nil {
			writeMapUnavailable(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(body)
		return
	}
	arguments := []any{*session.AccountID, session.SessionID, id, params.Generation, search, pageSize, (page - 1) * pageSize}
	var total int64
	if err := tx.QueryRow(r.Context(), `SELECT count(*) FROM app.map_selection_coverage_entities_bilingual($1,$2,$3,$4,$5)`, arguments[:5]...).Scan(&total); err != nil {
		writeMapUnavailable(w, r)
		return
	}
	rows, err := tx.Query(r.Context(), `SELECT entity_id,entity_kind,broad_class,name,labels.display_locality_name,region_id,region_name,
		range_workout_count,range_first_date,range_first_workout_id,range_latest_date,range_latest_workout_id,
		all_time_workout_count,all_time_first_date,all_time_first_workout_id,all_time_latest_date,all_time_latest_workout_id,
		minimum_longitude,minimum_latitude,maximum_longitude,maximum_latitude,labels.english_name,labels.english_locality_name
		FROM app.map_selection_coverage_entities_bilingual($1,$2,$3,$4,$5)
		LEFT JOIN app.map_selection_coverage_labels($1,$2,$3,$4) labels USING(entity_id) ORDER BY `+orderBy+` LIMIT $6 OFFSET $7`, arguments...)
	if err != nil {
		writeMapUnavailable(w, r)
		return
	}
	defer rows.Close()
	items := make([]generated.RoadCoverageEntity, 0, pageSize)
	for rows.Next() {
		var value RoadCoverageRow
		if err := rows.Scan(value.ScanDestinations()...); err != nil {
			writeMapUnavailable(w, r)
			return
		}
		items = append(items, value.Entity())
	}
	if rows.Err() != nil || tx.Commit(r.Context()) != nil {
		writeMapUnavailable(w, r)
		return
	}
	apicore.WriteJSON(w, http.StatusOK, generated.RoadCoverageList{Items: items, Pagination: apicore.Pagination(page, pageSize, total)})
}

func QueryBulkRoadCoveragePaths(ctx context.Context, tx pgx.Tx, arguments []any, orderBy string) ([]byte, error) {
	// The extra row detects overflow without a separate count/function evaluation.
	rows, err := tx.Query(ctx, `SELECT entity_id,entity_kind,broad_class,name,labels.display_locality_name,region_id,region_name,
		range_workout_count,range_first_date,range_first_workout_id,range_latest_date,range_latest_workout_id,
		all_time_workout_count,all_time_first_date,all_time_first_workout_id,all_time_latest_date,all_time_latest_workout_id,
		minimum_longitude,minimum_latitude,maximum_longitude,maximum_latitude,labels.english_name,labels.english_locality_name
		FROM app.map_selection_coverage_entities_bilingual($1,$2,$3,$4,$5)
		LEFT JOIN app.map_selection_coverage_labels($1,$2,$3,$4) labels USING(entity_id) ORDER BY `+orderBy+` LIMIT $6`,
		append(arguments, apicore.MaximumBulkCoverageEntities+1)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var body bytes.Buffer
	body.WriteString(`{"items":[`)
	total := int64(0)
	for rows.Next() {
		if total == apicore.MaximumBulkCoverageEntities {
			return nil, ErrBulkCoverageLimit
		}
		var value RoadCoverageRow
		if err := rows.Scan(value.ScanDestinations()...); err != nil {
			return nil, err
		}
		item, err := json.Marshal(value.Entity())
		if err != nil {
			return nil, err
		}
		if body.Len()+len(item)+1 > apicore.MaximumBulkCoverageBytes {
			return nil, ErrBulkCoverageLimit
		}
		if total > 0 {
			body.WriteByte(',')
		}
		body.Write(item)
		total++
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	metadata, err := json.Marshal(apicore.Pagination(1, apicore.MaximumBulkCoverageEntities, total))
	if err != nil {
		return nil, err
	}
	body.WriteString(`],"pagination":`)
	body.Write(metadata)
	body.WriteByte('}')
	if body.Len() > apicore.MaximumBulkCoverageBytes {
		return nil, ErrBulkCoverageLimit
	}
	return body.Bytes(), nil
}

type RoadCoverageRow struct {
	EntityID, RangeFirstWorkoutID, RangeLatestWorkoutID, AllTimeFirstWorkoutID, AllTimeLatestWorkoutID uuid.UUID             `json:"-"`
	EntityKind, BroadClass, RegionID                                                                   string                `json:"-"`
	Name, LocalityName, RegionName                                                                     *string               `json:"-"`
	EnglishName, EnglishLocalityName                                                                   *string               `json:"-"`
	RangeCount, AllTimeCount                                                                           int64                 `json:"-"`
	RangeFirst, RangeLatest, AllTimeFirst, AllTimeLatest                                               time.Time             `json:"-"`
	Bounds                                                                                             generated.RouteBounds `json:"-"`
}

func (value *RoadCoverageRow) ScanDestinations() []any {
	return []any{&value.EntityID, &value.EntityKind, &value.BroadClass, &value.Name, &value.LocalityName, &value.RegionID, &value.RegionName,
		&value.RangeCount, &value.RangeFirst, &value.RangeFirstWorkoutID, &value.RangeLatest, &value.RangeLatestWorkoutID,
		&value.AllTimeCount, &value.AllTimeFirst, &value.AllTimeFirstWorkoutID, &value.AllTimeLatest, &value.AllTimeLatestWorkoutID,
		&value.Bounds.MinimumLongitude, &value.Bounds.MinimumLatitude, &value.Bounds.MaximumLongitude, &value.Bounds.MaximumLatitude, &value.EnglishName, &value.EnglishLocalityName}
}

func (value RoadCoverageRow) Entity() generated.RoadCoverageEntity {
	item := generated.RoadCoverageEntity{
		EntityId: apicore.CompactUUID(value.EntityID), EntityKind: generated.RoadCoverageEntityEntityKind(value.EntityKind),
		BroadClass: generated.RoadCoverageEntityBroadClass(value.BroadClass), RegionId: value.RegionID,
		RangeWorkoutCount: value.RangeCount, RangeFirstDate: openapi_types.Date{Time: value.RangeFirst},
		RangeFirstWorkoutId: apicore.CompactUUID(value.RangeFirstWorkoutID), RangeLatestDate: openapi_types.Date{Time: value.RangeLatest},
		RangeLatestWorkoutId: apicore.CompactUUID(value.RangeLatestWorkoutID), AllTimeWorkoutCount: value.AllTimeCount,
		AllTimeFirstDate: openapi_types.Date{Time: value.AllTimeFirst}, AllTimeFirstWorkoutId: apicore.CompactUUID(value.AllTimeFirstWorkoutID),
		AllTimeLatestDate: openapi_types.Date{Time: value.AllTimeLatest}, AllTimeLatestWorkoutId: apicore.CompactUUID(value.AllTimeLatestWorkoutID),
		Bounds: value.Bounds,
	}
	apicore.SetNullableString(&item.Name, value.Name)
	apicore.SetNullableString(&item.LocalityName, value.LocalityName)
	apicore.SetNullableString(&item.RegionName, value.RegionName)
	item.EnglishName = value.EnglishName
	item.EnglishLocalityName = value.EnglishLocalityName
	return item
}

func (s *Handlers) GetMapSelectionCoverageEntityStats(w http.ResponseWriter, r *http.Request, mapSelectionID generated.MapSelectionID, entityKind string, entityIDInput generated.UUIDInput, params generated.GetMapSelectionCoverageEntityStatsParams) {
	session, ok := s.RequireSession(w, r, "user")
	if !ok {
		return
	}
	selectionID, selectionValid := apicore.ParseCompactUUID(string(mapSelectionID))
	entityID, entityValid := apicore.ParseCompactUUID(string(entityIDInput))
	if !selectionValid || !entityValid || entityKind != "path" && entityKind != "park" || params.Generation < 1 {
		apicore.WriteProblem(w, r, http.StatusBadRequest, "Bad Request", "coverage entity identifier or generation is invalid")
		return
	}
	tx, err := s.SessionAccountTransactionWithOptions(r.Context(), session, pgx.TxOptions{AccessMode: pgx.ReadOnly})
	if err != nil {
		writeMapUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	entity, err := QueryRoadCoverageEntityStats(r.Context(), tx, *session.AccountID, session.SessionID, selectionID, params.Generation, entityKind, entityID)
	if errors.Is(err, pgx.ErrNoRows) {
		apicore.WriteProblem(w, r, http.StatusNotFound, "Not Found", "coverage entity is unavailable")
		return
	}
	if err != nil || tx.Commit(r.Context()) != nil {
		writeMapUnavailable(w, r)
		return
	}
	apicore.WriteJSON(w, http.StatusOK, entity)
}

func QueryRoadCoverageEntityStats(ctx context.Context, tx pgx.Tx, accountID, sessionID, selectionID uuid.UUID, generation int64, entityKind string, entityID uuid.UUID) (generated.RoadCoverageEntity, error) {
	var value RoadCoverageRow
	err := tx.QueryRow(ctx, `SELECT entity_id,entity_kind,broad_class,name,labels.display_locality_name,region_id,region_name,
		range_workout_count,range_first_date,range_first_workout_id,range_latest_date,range_latest_workout_id,
		all_time_workout_count,all_time_first_date,all_time_first_workout_id,all_time_latest_date,all_time_latest_workout_id,
		minimum_longitude,minimum_latitude,maximum_longitude,maximum_latitude,labels.english_name,labels.english_locality_name
		FROM app.map_selection_coverage_entity_stats($1,$2,$3,$4,$5,$6)
		LEFT JOIN app.map_selection_coverage_labels($1,$2,$3,$4,$6) labels USING(entity_id)`,
		accountID, sessionID, selectionID, generation, entityKind, entityID).Scan(value.ScanDestinations()...)
	if err != nil {
		return generated.RoadCoverageEntity{}, err
	}
	return value.Entity(), nil
}

func (s *Handlers) GetMapSelectionCoverageEntity(w http.ResponseWriter, r *http.Request, mapSelectionID generated.MapSelectionID, entityKind string, entityIDInput generated.UUIDInput, params generated.GetMapSelectionCoverageEntityParams) {
	session, ok := s.RequireSession(w, r, "user")
	if !ok {
		return
	}
	selectionID, selectionValid := apicore.ParseCompactUUID(string(mapSelectionID))
	entityID, entityValid := apicore.ParseCompactUUID(string(entityIDInput))
	if !selectionValid || !entityValid || entityKind != "path" && entityKind != "park" {
		apicore.WriteProblem(w, r, http.StatusBadRequest, "Bad Request", "coverage entity identifier is invalid")
		return
	}
	tx, err := s.SessionAccountTransactionWithOptions(r.Context(), session, pgx.TxOptions{AccessMode: pgx.ReadOnly})
	if err != nil {
		writeMapUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	detail, err := QueryRoadCoverageEntityDetail(r.Context(), tx, *session.AccountID, session.SessionID, selectionID, params.Generation, entityKind, entityID)
	if errors.Is(err, pgx.ErrNoRows) {
		apicore.WriteProblem(w, r, http.StatusNotFound, "Not Found", "coverage entity is unavailable")
		return
	}
	if err != nil || tx.Commit(r.Context()) != nil {
		writeMapUnavailable(w, r)
		return
	}
	apicore.WriteJSON(w, http.StatusOK, detail)
}

const CoverageEntityDetailSQL = `SELECT entity_id,entity_kind,broad_class,name,labels.display_locality_name,region_id,region_name,
 range_workout_count,range_first_date,range_first_workout_id,range_latest_date,range_latest_workout_id,
 all_time_workout_count,all_time_first_date,all_time_first_workout_id,all_time_latest_date,all_time_latest_workout_id,
 minimum_longitude,minimum_latitude,maximum_longitude,maximum_latitude,labels.english_name,labels.english_locality_name,
 geometry,fit_minimum_longitude,fit_minimum_latitude,fit_maximum_longitude,fit_maximum_latitude
 FROM app.map_selection_coverage_entity_detail($1,$2,$3,$4,$5,$6)
 LEFT JOIN app.map_selection_coverage_labels($1,$2,$3,$4,$6) labels USING(entity_id)`

func QueryRoadCoverageEntityDetail(ctx context.Context, tx pgx.Tx, accountID, sessionID, selectionID uuid.UUID, generation int64, entityKind string, entityID uuid.UUID) (generated.RoadCoverageDetail, error) {
	// This gated plan otherwise spends more time compiling JIT than executing.
	if _, err := tx.Exec(ctx, `SET LOCAL jit=off`); err != nil {
		return generated.RoadCoverageDetail{}, err
	}
	var value RoadCoverageRow
	var geometry []byte
	var fit generated.RouteBounds
	destinations := append(value.ScanDestinations(), &geometry, &fit.MinimumLongitude, &fit.MinimumLatitude, &fit.MaximumLongitude, &fit.MaximumLatitude)
	err := tx.QueryRow(ctx, CoverageEntityDetailSQL, accountID, sessionID, selectionID, generation, entityKind, entityID).Scan(destinations...)
	if err != nil {
		return generated.RoadCoverageDetail{}, err
	}
	entity := value.Entity()
	detail := generated.RoadCoverageDetail{
		EnglishName: entity.EnglishName, EnglishLocalityName: entity.EnglishLocalityName,
		EntityId: entity.EntityId, EntityKind: generated.RoadCoverageDetailEntityKind(entity.EntityKind),
		BroadClass: generated.RoadCoverageDetailBroadClass(entity.BroadClass), Name: entity.Name,
		LocalityName: entity.LocalityName, RegionId: entity.RegionId, RegionName: entity.RegionName, RangeWorkoutCount: entity.RangeWorkoutCount,
		RangeFirstDate: entity.RangeFirstDate, RangeFirstWorkoutId: entity.RangeFirstWorkoutId,
		RangeLatestDate: entity.RangeLatestDate, RangeLatestWorkoutId: entity.RangeLatestWorkoutId,
		AllTimeWorkoutCount: entity.AllTimeWorkoutCount, AllTimeFirstDate: entity.AllTimeFirstDate,
		AllTimeFirstWorkoutId: entity.AllTimeFirstWorkoutId, AllTimeLatestDate: entity.AllTimeLatestDate,
		AllTimeLatestWorkoutId: entity.AllTimeLatestWorkoutId, Bounds: entity.Bounds, FitBounds: fit,
	}
	if err := detail.Geometry.UnmarshalJSON(geometry); err != nil {
		return generated.RoadCoverageDetail{}, err
	}
	return detail, nil
}

func (s *Handlers) GetMapSelectionRouteTile(w http.ResponseWriter, r *http.Request, mapSelectionID generated.MapSelectionID, generation int64, z, x, y int) {
	s.getMapSelectionTile(w, r, mapSelectionID, generation, z, x, y, "app.raw_route_mvt")
}

func (s *Handlers) GetMapSelectionCoverageFocus(w http.ResponseWriter, r *http.Request, mapSelectionID generated.MapSelectionID, workoutID generated.WorkoutID, params generated.GetMapSelectionCoverageFocusParams) {
	session, ok := s.RequireSession(w, r, "user")
	if !ok {
		return
	}
	selectionID, validSelection := apicore.ParseCompactUUID(string(mapSelectionID))
	workout, validWorkout := apicore.ParseCompactUUID(string(workoutID))
	if !validSelection || !validWorkout || params.Generation < 1 {
		apicore.WriteProblem(w, r, http.StatusBadRequest, "Bad Request", "map selection or workout is invalid")
		return
	}
	tx, err := s.SessionAccountTransactionWithOptions(r.Context(), session, pgx.TxOptions{AccessMode: pgx.ReadOnly})
	if err != nil {
		writeMapUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	var body []byte
	if err := tx.QueryRow(r.Context(), `SELECT app.map_selection_coverage_focus($1,$2,$3,$4,$5)`, *session.AccountID, session.SessionID, selectionID, params.Generation, workout).Scan(&body); err != nil {
		writeMapUnavailable(w, r)
		return
	}
	if body == nil {
		apicore.WriteProblem(w, r, http.StatusNotFound, "Not Found", "focused coverage is unavailable")
		return
	}
	if tx.Commit(r.Context()) != nil {
		writeMapUnavailable(w, r)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(body)
}

func (s *Handlers) GetMapSelectionCoverageTile(w http.ResponseWriter, r *http.Request, mapSelectionID generated.MapSelectionID, generation int64, z, x, y int) {
	s.getMapSelectionTile(w, r, mapSelectionID, generation, z, x, y, "app.coverage_mvt")
}

func (s *Handlers) getMapSelectionTile(w http.ResponseWriter, r *http.Request, mapSelectionID generated.MapSelectionID, generation int64, z, x, y int, source string) {
	apicore.PrivateTileHeaders(w)
	tiles := s.MapTiles()
	ctx, cancel := context.WithTimeout(r.Context(), tiles.Config.RequestTimeout)
	defer cancel()
	stopShutdown := context.AfterFunc(tiles.Ctx, cancel)
	defer stopShutdown()
	r = r.WithContext(ctx)
	deadline, _ := ctx.Deadline()
	key := apicore.MapTileKey{Generation: generation, Coverage: source == "app.coverage_mvt", Z: z, X: x, Y: y}
	// The outgoing client's timeout does not bound a slow downstream write.
	if err := http.NewResponseController(w).SetWriteDeadline(deadline); err != nil && !errors.Is(err, http.ErrNotSupported) {
		WriteMapTileResult(w, r, key.Kind(), apicore.TileUnavailable("write_deadline"), nil)
		return
	}
	if !tiles.Admit() {
		tiles.Metrics.Event(ctx, key, "request_limit")
		WriteMapTileResult(w, r, key.Kind(), apicore.TileUnavailable("request_limit"), nil)
		return
	}
	defer func() { <-tiles.Requests }()
	session, err := s.Authenticate(ctx, r)
	if err != nil {
		if !errors.Is(err, apicore.ErrUnauthenticated) {
			w.Header().Set("Retry-After", "1")
		}
		apicore.WriteSessionError(w, r, err)
		return
	}
	if session.Role != "user" {
		apicore.WriteProblem(w, r, http.StatusForbidden, "Forbidden", "this identity cannot access the resource")
		return
	}
	id, valid := apicore.ParseCompactUUID(string(mapSelectionID))
	if !valid || generation < 1 || z < 0 || z > 22 || x < 0 || y < 0 {
		apicore.WriteProblem(w, r, http.StatusBadRequest, "Bad Request", "tile coordinates are invalid")
		return
	}
	coordinateLimit := int64(1) << z
	if int64(x) >= coordinateLimit || int64(y) >= coordinateLimit {
		apicore.WriteProblem(w, r, http.StatusBadRequest, "Bad Request", "tile coordinates are invalid")
		return
	}
	key.Account, key.Session, key.Selection = *session.AccountID, session.SessionID, id
	expires, authorized := s.authorizeMapTile(w, r, session, key)
	if !authorized {
		return
	}
	result := tiles.Get(ctx, key, expires)
	defer result.ReleaseBody()
	if ctx.Err() != nil {
		WriteMapTileResult(w, r, key.Kind(), apicore.TileUnavailable("canceled"), nil)
		return
	}
	WriteMapTileResult( // Every successful delivery, including cache hits, rechecks authorization
		// after fetch and encoder admission. No transaction spans either wait.
		w, r, key.Kind(), result, func() bool {
			_, authorized := s.authorizeMapTile(w, r, session, key)
			return authorized
		})
}

func MapTileUpstreamURL(base string, selectionID, accountID, sessionID uuid.UUID, generation int64, z, x, y int) (string, error) {
	return apicore.MapTileFunctionUpstreamURL(base, "app.raw_route_mvt", selectionID, accountID, sessionID, generation, z, x, y)
}

func writeMapUnavailable(w http.ResponseWriter, r *http.Request) {
	apicore.WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "map service is temporarily unavailable")
}
