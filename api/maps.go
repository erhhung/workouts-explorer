package api

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/erhhung/workouts-explorer/api/generated"
	internalcoverage "github.com/erhhung/workouts-explorer/internal/coverage"
	"github.com/erhhung/workouts-explorer/internal/healthautoexport"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	openapi_types "github.com/oapi-codegen/runtime/types"
)

const (
	mapSelectionLifetime        = 30 * time.Minute
	maximumTileBytes            = 5 << 20
	maximumBulkCoverageEntities = 50000
	maximumBulkCoverageBytes    = 64 << 20
)

var errBulkCoverageLimit = errors.New("bulk road coverage exceeds 50000 entities or 64 MiB of JSON; select a smaller date range")

func (s *Server) CreateMapSelection(w http.ResponseWriter, r *http.Request, params generated.CreateMapSelectionParams) {
	session, ok := s.requireSession(w, r, "user")
	if !ok || !requireCSRF(w, r, session, params.XCSRFToken) {
		return
	}
	var input generated.MapSelectionCreate
	if !decodeJSON(w, r, &input) {
		return
	}
	accountID := *session.accountID
	tx, err := s.sessionAccountTransactionWithOptions(r.Context(), session, pgx.TxOptions{IsoLevel: pgx.RepeatableRead})
	if err != nil {
		writeMapUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	prefs, err := queryReadPreferences(r.Context(), tx, accountID)
	if err != nil {
		writeMapUnavailable(w, r)
		return
	}
	resolved, field, err := resolveAccountRange(r.Context(), tx, rangeInput{input.StartDate, input.EndDate, input.DateRangeEnum, input.Tz}, prefs, time.Now())
	if err != nil {
		if field == "" {
			writeMapUnavailable(w, r)
			return
		}
		writeWorkoutRangeError(w, r, field, err.Error())
		return
	}
	workoutIDs, valid := normalizedMapWorkoutIDs(input.WorkoutIds)
	if !valid {
		writeFieldError(w, r, "workoutIds", "unique", "workoutIds must identify unique workouts")
		return
	}
	var focusedWorkoutID *uuid.UUID
	if input.FocusedWorkoutId != nil {
		parsed, ok := parseCompactUUID(string(*input.FocusedWorkoutId))
		if !ok {
			writeFieldError(w, r, "focusedWorkoutId", "format", "focusedWorkoutId must identify a workout")
			return
		}
		focusedWorkoutID = &parsed
		if input.WorkoutIds != nil && !containsUUID(workoutIDs, parsed) {
			writeFieldError(w, r, "focusedWorkoutId", "subset", "focusedWorkoutId must be included in workoutIds")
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
	expiresAt := time.Now().UTC().Add(mapSelectionLifetime)
	if session.expiresAt.Before(expiresAt) {
		expiresAt = session.expiresAt
	}
	selectionKind := "complete_range"
	if input.WorkoutIds != nil {
		selectionKind = "explicit_subset"
	}
	if _, err := tx.Exec(r.Context(), `INSERT INTO app.map_selections(id,account_id,session_id,generation,expires_at,start_date,end_date,selection_kind,focused_workout_id,all_time)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, selectionID, accountID, session.sessionID, generation, expiresAt,
		resolved.start, resolved.end, selectionKind, focusedWorkoutID, resolved.allTime); err != nil {
		writeMapUnavailable(w, r)
		return
	}
	inserted, err := insertMapSelectionWorkouts(r.Context(), tx, accountID, selectionID, resolved, workoutIDs, input.WorkoutIds != nil)
	if err != nil {
		writeMapUnavailable(w, r)
		return
	}
	if input.WorkoutIds != nil && inserted != int64(len(workoutIDs)) {
		writeProblem(w, r, http.StatusNotFound, "Not Found", "one or more routed workouts are unavailable")
		return
	}
	if input.WorkoutIds == nil && !resolved.allTime && inserted > 5000 {
		writeFieldError(w, r, "dateRangeEnum", "limit", "the resolved period contains more than 5000 routed workouts")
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
			writeProblem(w, r, http.StatusNotFound, "Not Found", "one or more routed workouts are unavailable")
			return
		}
	}
	var contextID uuid.UUID
	var displayRevision int64
	var policyVersion string
	if err := tx.QueryRow(r.Context(), `SELECT context_id,display_revision,policy_version
		FROM app.prepare_coverage_display_context($1,$2,$3,$4)`, accountID, session.sessionID, selectionID, generation).
		Scan(&contextID, &displayRevision, &policyVersion); err != nil {
		writeMapUnavailable(w, r)
		return
	}
	response, err := readMapSelection(r.Context(), tx, accountID, selectionID, generation, expiresAt, resolved, focusedWorkoutID)
	if err == nil {
		_, err = tx.Exec(r.Context(), `SELECT app.prepare_coverage_language_context($1,$2,$3,$4)`, accountID, session.sessionID, selectionID, generation)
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
	writeJSON(w, http.StatusCreated, response)
}

func containsUUID(values []uuid.UUID, target uuid.UUID) bool {
	for _, value := range values {
		if value == target {
			return true
		}
	}
	return false
}

func normalizedMapWorkoutIDs(values *[]generated.UUIDInput) ([]uuid.UUID, bool) {
	if values == nil {
		return nil, true
	}
	result := make([]uuid.UUID, 0, len(*values))
	seen := make(map[uuid.UUID]struct{}, len(*values))
	for _, value := range *values {
		id, ok := parseCompactUUID(string(value))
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

func insertMapSelectionWorkouts(ctx context.Context, tx pgx.Tx, accountID, selectionID uuid.UUID, resolved resolvedRange, workoutIDs []uuid.UUID, explicit bool) (int64, error) {
	filter := ""
	limit := " LIMIT 5001"
	arguments := []any{accountID, selectionID}
	if resolved.allTime {
		limit = ""
	} else {
		filter = " AND workout.local_start_date BETWEEN $3 AND $4"
		arguments = append(arguments, resolved.start, resolved.end)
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

func readMapSelection(ctx context.Context, tx pgx.Tx, accountID, selectionID uuid.UUID, generation int64, expiresAt time.Time, resolved resolvedRange, focusedWorkoutID *uuid.UUID) (generated.MapSelection, error) {
	result := generated.MapSelection{
		Id: compactUUID(selectionID), DataGeneration: generation, ExpiresAt: expiresAt, Range: rangeResponse(resolved),
		RouteTileUrl:    fmt.Sprintf("/api/map-selections/%s/route-tiles/%d/{z}/{x}/{y}.pbf", compactUUID(selectionID), generation),
		CoverageTileUrl: fmt.Sprintf("/api/map-selections/%s/coverage-tiles/%d/{z}/{x}/{y}.pbf", compactUUID(selectionID), generation),
		Workouts:        make([]generated.MapSelectionWorkout, 0),
	}
	if focusedWorkoutID == nil {
		result.FocusedWorkoutId.SetNull()
	} else {
		result.FocusedWorkoutId.Set(compactUUID(*focusedWorkoutID))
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
			Id: compactUUID(workoutID), StartedAt: startedAt, EndedAt: endedAt, Duration: duration, PartialRoute: false,
			Type:              generated.MapSelectionWorkoutType{Id: compactUUID(typeID), Key: typeKey, Name: healthautoexport.CanonicalActivityLabel(typeName)},
			Bounds:            generated.RouteBounds{MinimumLongitude: minimumLongitude, MinimumLatitude: minimumLatitude, MaximumLongitude: maximumLongitude, MaximumLatitude: maximumLatitude},
			CoverageReadiness: mapCoverageReadiness(coverageState, processingState, appliedCoverage, appliedCoverageCurrent, appliedResultStatus),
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
		setMetric(&item.Distance, distanceValue, distanceUnit)
		setMetric(&item.Pace, paceValue, paceUnit)
		setMetric(&item.Calories, caloriesValue, caloriesUnit)
		setMetric(&item.HeartRate, heartRateValue, heartRateUnit)
		setMetric(&item.ElevationGain, elevationValue, elevationUnit)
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

func mapCoverageReadiness(state, processing *string, appliedCoverage, appliedCoverageCurrent bool, appliedResultStatus *string) generated.CoverageReadiness {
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

func (s *Server) DeleteMapSelection(w http.ResponseWriter, r *http.Request, mapSelectionID generated.MapSelectionID, params generated.DeleteMapSelectionParams) {
	session, ok := s.requireSession(w, r, "user")
	if !ok || !requireCSRF(w, r, session, params.XCSRFToken) {
		return
	}
	id, ok := parseCompactUUID(string(mapSelectionID))
	if !ok {
		writeProblem(w, r, http.StatusBadRequest, "Bad Request", "map selection ID is invalid")
		return
	}
	tx, err := s.sessionAccountTransactionWithOptions(r.Context(), session, pgx.TxOptions{})
	if err != nil {
		writeMapUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	if _, err := tx.Exec(r.Context(), `DELETE FROM app.map_selections WHERE account_id=$1 AND id=$2 AND session_id=$3`, *session.accountID, id, session.sessionID); err != nil || tx.Commit(r.Context()) != nil {
		writeMapUnavailable(w, r)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) ListMapSelectionCoveragePaths(w http.ResponseWriter, r *http.Request, mapSelectionID generated.MapSelectionID, params generated.ListMapSelectionCoveragePathsParams) {
	session, ok := s.requireSession(w, r, "user")
	if !ok {
		return
	}
	id, valid := parseCompactUUID(string(mapSelectionID))
	if !valid {
		writeProblem(w, r, http.StatusBadRequest, "Bad Request", "map selection ID is invalid")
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
		"name:asc":           coveragePreferredNameSQL + " ASC NULLS LAST,entity_kind,entity_id",
		"name:desc":          coveragePreferredNameSQL + " DESC NULLS LAST,entity_kind,entity_id",
		"cityOrRegion:asc":   coveragePreferredPlaceSQL + " ASC,entity_kind,entity_id",
		"cityOrRegion:desc":  coveragePreferredPlaceSQL + " DESC,entity_kind,entity_id",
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
		writeProblem(w, r, http.StatusBadRequest, "Bad Request", "coverage path sort is invalid")
		return
	}
	// Keep generation validation and coverage reads on the same snapshot.
	tx, err := s.sessionAccountTransactionWithOptions(r.Context(), session, pgx.TxOptions{IsoLevel: pgx.RepeatableRead})
	if err != nil {
		writeMapUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	var exists bool
	if err := tx.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM app.map_selections selection
		JOIN app.account_data_generations generation ON generation.account_id=selection.account_id
		WHERE selection.id=$1 AND selection.account_id=$2 AND selection.session_id=$3 AND selection.generation=$4
		AND generation.generation=$4 AND selection.expires_at>transaction_timestamp())`, id, *session.accountID,
		session.sessionID, params.Generation).Scan(&exists); err != nil {
		writeMapUnavailable(w, r)
		return
	}
	if !exists {
		writeProblem(w, r, http.StatusNotFound, "Not Found", "map selection is unavailable")
		return
	}
	var search *string
	if params.Search != nil && *params.Search != "" {
		value := *params.Search
		search = &value
	}
	if params.Bulk != nil && *params.Bulk {
		body, err := queryBulkRoadCoveragePaths(r.Context(), tx,
			[]any{*session.accountID, session.sessionID, id, params.Generation, search}, orderBy)
		if errors.Is(err, errBulkCoverageLimit) {
			writeValidationProblem(w, r, http.StatusUnprocessableEntity, err.Error(),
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
	arguments := []any{*session.accountID, session.sessionID, id, params.Generation, search, pageSize, (page - 1) * pageSize}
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
		var value roadCoverageRow
		if err := rows.Scan(value.scanDestinations()...); err != nil {
			writeMapUnavailable(w, r)
			return
		}
		items = append(items, value.entity())
	}
	if rows.Err() != nil || tx.Commit(r.Context()) != nil {
		writeMapUnavailable(w, r)
		return
	}
	writeJSON(w, http.StatusOK, generated.RoadCoverageList{Items: items, Pagination: pagination(page, pageSize, total)})
}

const coverageEnglishPreferenceSQL = "COALESCE((SELECT prefer_english_map_labels FROM app.preferences WHERE account_id=$1),false)"
const coveragePreferredNameSQL = "COALESCE(CASE WHEN " + coverageEnglishPreferenceSQL + " THEN english_name ELSE name END,name,english_name)"
const coveragePreferredPlaceSQL = "COALESCE(CASE WHEN " + coverageEnglishPreferenceSQL + " THEN english_locality_name ELSE display_locality_name END,display_locality_name,english_locality_name,region_name,region_id)"

func queryBulkRoadCoveragePaths(ctx context.Context, tx pgx.Tx, arguments []any, orderBy string) ([]byte, error) {
	// The extra row detects overflow without a separate count/function evaluation.
	rows, err := tx.Query(ctx, `SELECT entity_id,entity_kind,broad_class,name,labels.display_locality_name,region_id,region_name,
		range_workout_count,range_first_date,range_first_workout_id,range_latest_date,range_latest_workout_id,
		all_time_workout_count,all_time_first_date,all_time_first_workout_id,all_time_latest_date,all_time_latest_workout_id,
		minimum_longitude,minimum_latitude,maximum_longitude,maximum_latitude,labels.english_name,labels.english_locality_name
		FROM app.map_selection_coverage_entities_bilingual($1,$2,$3,$4,$5)
		LEFT JOIN app.map_selection_coverage_labels($1,$2,$3,$4) labels USING(entity_id) ORDER BY `+orderBy+` LIMIT $6`,
		append(arguments, maximumBulkCoverageEntities+1)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var body bytes.Buffer
	body.WriteString(`{"items":[`)
	total := int64(0)
	for rows.Next() {
		if total == maximumBulkCoverageEntities {
			return nil, errBulkCoverageLimit
		}
		var value roadCoverageRow
		if err := rows.Scan(value.scanDestinations()...); err != nil {
			return nil, err
		}
		item, err := json.Marshal(value.entity())
		if err != nil {
			return nil, err
		}
		if body.Len()+len(item)+1 > maximumBulkCoverageBytes {
			return nil, errBulkCoverageLimit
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
	metadata, err := json.Marshal(pagination(1, maximumBulkCoverageEntities, total))
	if err != nil {
		return nil, err
	}
	body.WriteString(`],"pagination":`)
	body.Write(metadata)
	body.WriteByte('}')
	if body.Len() > maximumBulkCoverageBytes {
		return nil, errBulkCoverageLimit
	}
	return body.Bytes(), nil
}

type roadCoverageRow struct {
	entityID, rangeFirstWorkoutID, rangeLatestWorkoutID, allTimeFirstWorkoutID, allTimeLatestWorkoutID uuid.UUID
	entityKind, broadClass, regionID                                                                   string
	name, localityName, regionName                                                                     *string
	englishName, englishLocalityName                                                                   *string
	rangeCount, allTimeCount                                                                           int64
	rangeFirst, rangeLatest, allTimeFirst, allTimeLatest                                               time.Time
	bounds                                                                                             generated.RouteBounds
}

func (value *roadCoverageRow) scanDestinations() []any {
	return []any{&value.entityID, &value.entityKind, &value.broadClass, &value.name, &value.localityName, &value.regionID, &value.regionName,
		&value.rangeCount, &value.rangeFirst, &value.rangeFirstWorkoutID, &value.rangeLatest, &value.rangeLatestWorkoutID,
		&value.allTimeCount, &value.allTimeFirst, &value.allTimeFirstWorkoutID, &value.allTimeLatest, &value.allTimeLatestWorkoutID,
		&value.bounds.MinimumLongitude, &value.bounds.MinimumLatitude, &value.bounds.MaximumLongitude, &value.bounds.MaximumLatitude, &value.englishName, &value.englishLocalityName}
}

func (value roadCoverageRow) entity() generated.RoadCoverageEntity {
	item := generated.RoadCoverageEntity{
		EntityId: compactUUID(value.entityID), EntityKind: generated.RoadCoverageEntityEntityKind(value.entityKind),
		BroadClass: generated.RoadCoverageEntityBroadClass(value.broadClass), RegionId: value.regionID,
		RangeWorkoutCount: value.rangeCount, RangeFirstDate: openapi_types.Date{Time: value.rangeFirst},
		RangeFirstWorkoutId: compactUUID(value.rangeFirstWorkoutID), RangeLatestDate: openapi_types.Date{Time: value.rangeLatest},
		RangeLatestWorkoutId: compactUUID(value.rangeLatestWorkoutID), AllTimeWorkoutCount: value.allTimeCount,
		AllTimeFirstDate: openapi_types.Date{Time: value.allTimeFirst}, AllTimeFirstWorkoutId: compactUUID(value.allTimeFirstWorkoutID),
		AllTimeLatestDate: openapi_types.Date{Time: value.allTimeLatest}, AllTimeLatestWorkoutId: compactUUID(value.allTimeLatestWorkoutID),
		Bounds: value.bounds,
	}
	setNullableString(&item.Name, value.name)
	setNullableString(&item.LocalityName, value.localityName)
	setNullableString(&item.RegionName, value.regionName)
	item.EnglishName = value.englishName
	item.EnglishLocalityName = value.englishLocalityName
	return item
}

func setNullableString(target interface {
	Set(string)
	SetNull()
}, value *string) {
	if value == nil {
		target.SetNull()
	} else {
		target.Set(*value)
	}
}

func (s *Server) GetMapSelectionCoverageEntityStats(w http.ResponseWriter, r *http.Request, mapSelectionID generated.MapSelectionID, entityKind string, entityIDInput generated.UUIDInput, params generated.GetMapSelectionCoverageEntityStatsParams) {
	session, ok := s.requireSession(w, r, "user")
	if !ok {
		return
	}
	selectionID, selectionValid := parseCompactUUID(string(mapSelectionID))
	entityID, entityValid := parseCompactUUID(string(entityIDInput))
	if !selectionValid || !entityValid || entityKind != "path" && entityKind != "park" || params.Generation < 1 {
		writeProblem(w, r, http.StatusBadRequest, "Bad Request", "coverage entity identifier or generation is invalid")
		return
	}
	tx, err := s.sessionAccountTransactionWithOptions(r.Context(), session, pgx.TxOptions{AccessMode: pgx.ReadOnly})
	if err != nil {
		writeMapUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	entity, err := queryRoadCoverageEntityStats(r.Context(), tx, *session.accountID, session.sessionID, selectionID, params.Generation, entityKind, entityID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeProblem(w, r, http.StatusNotFound, "Not Found", "coverage entity is unavailable")
		return
	}
	if err != nil || tx.Commit(r.Context()) != nil {
		writeMapUnavailable(w, r)
		return
	}
	writeJSON(w, http.StatusOK, entity)
}

func queryRoadCoverageEntityStats(ctx context.Context, tx pgx.Tx, accountID, sessionID, selectionID uuid.UUID, generation int64, entityKind string, entityID uuid.UUID) (generated.RoadCoverageEntity, error) {
	var value roadCoverageRow
	err := tx.QueryRow(ctx, `SELECT entity_id,entity_kind,broad_class,name,labels.display_locality_name,region_id,region_name,
		range_workout_count,range_first_date,range_first_workout_id,range_latest_date,range_latest_workout_id,
		all_time_workout_count,all_time_first_date,all_time_first_workout_id,all_time_latest_date,all_time_latest_workout_id,
		minimum_longitude,minimum_latitude,maximum_longitude,maximum_latitude,labels.english_name,labels.english_locality_name
		FROM app.map_selection_coverage_entity_stats($1,$2,$3,$4,$5,$6)
		LEFT JOIN app.map_selection_coverage_labels($1,$2,$3,$4,$6) labels USING(entity_id)`,
		accountID, sessionID, selectionID, generation, entityKind, entityID).Scan(value.scanDestinations()...)
	if err != nil {
		return generated.RoadCoverageEntity{}, err
	}
	return value.entity(), nil
}

func (s *Server) GetMapSelectionCoverageEntity(w http.ResponseWriter, r *http.Request, mapSelectionID generated.MapSelectionID, entityKind string, entityIDInput generated.UUIDInput, params generated.GetMapSelectionCoverageEntityParams) {
	session, ok := s.requireSession(w, r, "user")
	if !ok {
		return
	}
	selectionID, selectionValid := parseCompactUUID(string(mapSelectionID))
	entityID, entityValid := parseCompactUUID(string(entityIDInput))
	if !selectionValid || !entityValid || entityKind != "path" && entityKind != "park" {
		writeProblem(w, r, http.StatusBadRequest, "Bad Request", "coverage entity identifier is invalid")
		return
	}
	tx, err := s.sessionAccountTransactionWithOptions(r.Context(), session, pgx.TxOptions{AccessMode: pgx.ReadOnly})
	if err != nil {
		writeMapUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	detail, err := queryRoadCoverageEntityDetail(r.Context(), tx, *session.accountID, session.sessionID, selectionID, params.Generation, entityKind, entityID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeProblem(w, r, http.StatusNotFound, "Not Found", "coverage entity is unavailable")
		return
	}
	if err != nil || tx.Commit(r.Context()) != nil {
		writeMapUnavailable(w, r)
		return
	}
	writeJSON(w, http.StatusOK, detail)
}

const coverageEntityDetailSQL = `SELECT entity_id,entity_kind,broad_class,name,labels.display_locality_name,region_id,region_name,
 range_workout_count,range_first_date,range_first_workout_id,range_latest_date,range_latest_workout_id,
 all_time_workout_count,all_time_first_date,all_time_first_workout_id,all_time_latest_date,all_time_latest_workout_id,
 minimum_longitude,minimum_latitude,maximum_longitude,maximum_latitude,labels.english_name,labels.english_locality_name,
 geometry,fit_minimum_longitude,fit_minimum_latitude,fit_maximum_longitude,fit_maximum_latitude
 FROM app.map_selection_coverage_entity_detail($1,$2,$3,$4,$5,$6)
 LEFT JOIN app.map_selection_coverage_labels($1,$2,$3,$4,$6) labels USING(entity_id)`

func queryRoadCoverageEntityDetail(ctx context.Context, tx pgx.Tx, accountID, sessionID, selectionID uuid.UUID, generation int64, entityKind string, entityID uuid.UUID) (generated.RoadCoverageDetail, error) {
	// This gated plan otherwise spends more time compiling JIT than executing.
	if _, err := tx.Exec(ctx, `SET LOCAL jit=off`); err != nil {
		return generated.RoadCoverageDetail{}, err
	}
	var value roadCoverageRow
	var geometry []byte
	var fit generated.RouteBounds
	destinations := append(value.scanDestinations(), &geometry, &fit.MinimumLongitude, &fit.MinimumLatitude, &fit.MaximumLongitude, &fit.MaximumLatitude)
	err := tx.QueryRow(ctx, coverageEntityDetailSQL, accountID, sessionID, selectionID, generation, entityKind, entityID).Scan(destinations...)
	if err != nil {
		return generated.RoadCoverageDetail{}, err
	}
	entity := value.entity()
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

func (s *Server) GetMapSelectionRouteTile(w http.ResponseWriter, r *http.Request, mapSelectionID generated.MapSelectionID, generation int64, z, x, y int) {
	s.getMapSelectionTile(w, r, mapSelectionID, generation, z, x, y, "app.raw_route_mvt")
}

func (s *Server) GetMapSelectionCoverageFocus(w http.ResponseWriter, r *http.Request, mapSelectionID generated.MapSelectionID, workoutID generated.WorkoutID, params generated.GetMapSelectionCoverageFocusParams) {
	session, ok := s.requireSession(w, r, "user")
	if !ok {
		return
	}
	selectionID, validSelection := parseCompactUUID(string(mapSelectionID))
	workout, validWorkout := parseCompactUUID(string(workoutID))
	if !validSelection || !validWorkout || params.Generation < 1 {
		writeProblem(w, r, http.StatusBadRequest, "Bad Request", "map selection or workout is invalid")
		return
	}
	tx, err := s.sessionAccountTransactionWithOptions(r.Context(), session, pgx.TxOptions{AccessMode: pgx.ReadOnly})
	if err != nil {
		writeMapUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	var body []byte
	if err := tx.QueryRow(r.Context(), `SELECT app.map_selection_coverage_focus($1,$2,$3,$4,$5)`, *session.accountID, session.sessionID, selectionID, params.Generation, workout).Scan(&body); err != nil {
		writeMapUnavailable(w, r)
		return
	}
	if body == nil {
		writeProblem(w, r, http.StatusNotFound, "Not Found", "focused coverage is unavailable")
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

func (s *Server) GetMapSelectionCoverageTile(w http.ResponseWriter, r *http.Request, mapSelectionID generated.MapSelectionID, generation int64, z, x, y int) {
	s.getMapSelectionTile(w, r, mapSelectionID, generation, z, x, y, "app.coverage_mvt")
}

func (s *Server) getMapSelectionTile(w http.ResponseWriter, r *http.Request, mapSelectionID generated.MapSelectionID, generation int64, z, x, y int, source string) {
	privateTileHeaders(w)
	tiles := s.mapTiles()
	ctx, cancel := context.WithTimeout(r.Context(), tiles.config.RequestTimeout)
	defer cancel()
	stopShutdown := context.AfterFunc(tiles.ctx, cancel)
	defer stopShutdown()
	r = r.WithContext(ctx)
	deadline, _ := ctx.Deadline()
	key := mapTileKey{generation: generation, coverage: source == "app.coverage_mvt", z: z, x: x, y: y}
	// The outgoing client's timeout does not bound a slow downstream write.
	if err := http.NewResponseController(w).SetWriteDeadline(deadline); err != nil && !errors.Is(err, http.ErrNotSupported) {
		writeMapTileResult(w, r, key.kind(), tileUnavailable("write_deadline"), nil)
		return
	}
	if !tiles.admit() {
		tiles.metrics.event(ctx, key, "request_limit")
		writeMapTileResult(w, r, key.kind(), tileUnavailable("request_limit"), nil)
		return
	}
	defer func() { <-tiles.requests }()
	session, err := s.authenticate(ctx, r)
	if err != nil {
		if !errors.Is(err, errUnauthenticated) {
			w.Header().Set("Retry-After", "1")
		}
		writeSessionError(w, r, err)
		return
	}
	if session.role != "user" {
		writeProblem(w, r, http.StatusForbidden, "Forbidden", "this identity cannot access the resource")
		return
	}
	id, valid := parseCompactUUID(string(mapSelectionID))
	if !valid || generation < 1 || z < 0 || z > 22 || x < 0 || y < 0 {
		writeProblem(w, r, http.StatusBadRequest, "Bad Request", "tile coordinates are invalid")
		return
	}
	coordinateLimit := int64(1) << z
	if int64(x) >= coordinateLimit || int64(y) >= coordinateLimit {
		writeProblem(w, r, http.StatusBadRequest, "Bad Request", "tile coordinates are invalid")
		return
	}
	key.account, key.session, key.selection = *session.accountID, session.sessionID, id
	expires, authorized := s.authorizeMapTile(w, r, session, key)
	if !authorized {
		return
	}
	result := tiles.get(ctx, key, expires)
	defer result.releaseBody()
	if ctx.Err() != nil {
		writeMapTileResult(w, r, key.kind(), tileUnavailable("canceled"), nil)
		return
	}
	// Every successful delivery, including cache hits, rechecks authorization
	// after fetch and encoder admission. No transaction spans either wait.
	writeMapTileResult(w, r, key.kind(), result, func() bool {
		_, authorized := s.authorizeMapTile(w, r, session, key)
		return authorized
	})
}

func mapTileUpstreamURL(base string, selectionID, accountID, sessionID uuid.UUID, generation int64, z, x, y int) (string, error) {
	return mapTileFunctionUpstreamURL(base, "app.raw_route_mvt", selectionID, accountID, sessionID, generation, z, x, y)
}

func mapTileFunctionUpstreamURL(base, source string, selectionID, accountID, sessionID uuid.UUID, generation int64, z, x, y int) (string, error) {
	parsed, err := url.Parse(base)
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Hostname() == "" ||
		parsed.User != nil || parsed.RawQuery != "" || parsed.Fragment != "" {
		return "", fmt.Errorf("invalid tile service URL")
	}
	if source != "app.raw_route_mvt" && source != "app.coverage_mvt" {
		return "", fmt.Errorf("invalid tile source")
	}
	parsed.Path = strings.TrimRight(parsed.Path, "/") + "/" + source + "/" + strconv.Itoa(z) + "/" + strconv.Itoa(x) + "/" + strconv.Itoa(y)
	query := url.Values{}
	query.Set("target_account_id", accountID.String())
	query.Set("target_session_id", sessionID.String())
	query.Set("target_selection_id", selectionID.String())
	query.Set("target_generation", strconv.FormatInt(generation, 10))
	parsed.RawQuery = query.Encode()
	return parsed.String(), nil
}

func validMVTContentType(value string) bool {
	mediaType := strings.ToLower(strings.TrimSpace(strings.Split(value, ";")[0]))
	return mediaType == "application/vnd.mapbox-vector-tile" || mediaType == "application/x-protobuf" || mediaType == "application/octet-stream"
}

func validMVTResponse(status int, contentType string) bool {
	return status == http.StatusNoContent || status == http.StatusOK && validMVTContentType(contentType)
}

func writeMapUnavailable(w http.ResponseWriter, r *http.Request) {
	writeProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "map service is temporarily unavailable")
}
