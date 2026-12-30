package workouts

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/http"
	"path"
	"strconv"
	"strings"
	"time"

	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/erhhung/workouts-explorer/internal/healthautoexport"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"
)

type WorkoutSort struct {
	Field, Direction string `json:"-"`
}

const workoutPaceExpression = `CASE WHEN route.pace_distance_meters>0 THEN
    route.pace_elapsed_seconds::numeric*1000/(60*route.pace_distance_meters::numeric)
    WHEN metrics.distance_value>0 THEN w.provider_duration/(60*metrics.distance_value) END`

var workoutSortExpressions = map[string]string{
	"date":           "w.started_at",
	"type":           "wt.provider_label COLLATE \"C\"",
	"duration":       "w.provider_duration",
	"distance":       "metrics.distance_value",
	"pace":           workoutPaceExpression,
	"calories":       "metrics.total_energy_value",
	"heart-rate":     "metrics.heart_rate_value",
	"elevation-gain": "metrics.elevation_value",
}

func (s *Handlers) ListWorkouts(w http.ResponseWriter, r *http.Request, params generated.ListWorkoutsParams) {
	session, ok := s.RequireSession(w, r, "user")
	if !ok {
		return
	}
	tx, err := s.AccountTransactionWithOptions(r.Context(), *session.AccountID, pgx.TxOptions{IsoLevel: pgx.RepeatableRead})
	if err != nil {
		writeWorkoutUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	prefs, err := apicore.QueryReadPreferences(r.Context(), tx, *session.AccountID)
	if err != nil {
		writeWorkoutUnavailable(w, r)
		return
	}
	zone := (*string)(params.Tz)
	resolved, field, err := apicore.ResolveAccountRange(r.Context(), tx, apicore.RangeInput{params.StartDate, params.EndDate, params.DateRangeEnum, zone}, prefs, time.Now())
	if err != nil {
		if field == "" {
			writeWorkoutUnavailable(w, r)
			return
		}
		apicore.WriteWorkoutRangeError(w, r, field, err.Error())
		return
	}
	page := 1
	if params.Page != nil {
		page = *params.Page
	}
	pageSize := s.Config.UserSettings().DefaultPreferences.TableRowsPerPage
	maximum := s.Config.PageSizeMaximum
	if maximum == 0 {
		maximum = 100
	}
	if params.PageSize != nil {
		pageSize = *params.PageSize
	} else if pageSize > maximum {
		pageSize = maximum
	}
	if page < 1 {
		apicore.WriteWorkoutFieldError(w, r, "page", "must be at least 1")
		return
	}
	if pageSize < 1 || pageSize > maximum {
		apicore.WriteWorkoutFieldError(w, r, "pageSize", fmt.Sprintf("must be between 1 and %d", maximum))
		return
	}
	if page > math.MaxInt/pageSize {
		apicore.WriteWorkoutFieldError(w, r, "page", "is too large")
		return
	}
	sorts, err := ParseWorkoutSort(params.Sort)
	if err != nil {
		apicore.WriteWorkoutFieldError(w, r, "sort", err.Error())
		return
	}
	filters, err := ParseWorkoutFilters(params.Filters)
	if err != nil {
		apicore.WriteWorkoutFieldError(w, r, "filters", err.Error())
		return
	}

	unfilteredTotal, columnExtents, err := queryWorkoutColumnExtents(r.Context(), tx, resolved)
	if err != nil {
		writeWorkoutUnavailable(w, r)
		return
	}
	types, err := queryWorkoutFilterTypes(r.Context(), tx, resolved)
	if err != nil {
		writeWorkoutUnavailable(w, r)
		return
	}
	total := unfilteredTotal
	if filters.active() {
		total, err = QueryFilteredWorkoutCount(r.Context(), tx, resolved, filters)
		if err != nil {
			writeWorkoutUnavailable(w, r)
			return
		}
	}
	items, err := QueryWorkouts(r.Context(), tx, resolved, page, pageSize, sorts, filters)
	if err != nil {
		writeWorkoutUnavailable(w, r)
		return
	}
	totalPages := int64(0)
	if total > 0 {
		totalPages = (total + int64(pageSize) - 1) / int64(pageSize)
	}
	apicore.WriteJSON(w, http.StatusOK, generated.WorkoutList{
		Range:         apicore.RangeResponse(resolved),
		Pagination:    generated.Pagination{Page: page, PageSize: pageSize, TotalItems: total, TotalPages: totalPages},
		ColumnExtents: columnExtents,
		FilterOptions: generated.WorkoutFilterOptions{TotalItems: unfilteredTotal, Types: types},
		Items:         items,
	})
}

func queryWorkoutColumnExtents(ctx context.Context, tx pgx.Tx, dateRange apicore.ResolvedRange) (int64, generated.WorkoutColumnExtents, error) {
	var total int64
	var duration, distance, pace, calories, heartRate, elevationGain *string
	filter, arguments := dateRange.Filter("w.local_start_date", 1)
	err := tx.QueryRow(ctx, `SELECT count(*)::bigint,trim_scale(max(w.provider_duration))::text,
		trim_scale(max(metrics.distance_value))::text,
		trim_scale(max(`+workoutPaceExpression+`))::text,
		trim_scale(max(metrics.calories_value))::text,trim_scale(max(metrics.heart_rate_value))::text,
		trim_scale(max(metrics.elevation_gain_value))::text
	 FROM app.workouts w
	 LEFT JOIN app.workout_routes route ON route.account_id=w.account_id AND route.workout_id=w.id
	 LEFT JOIN LATERAL (SELECT
		max(value) FILTER (WHERE metric='distance' AND unit='km') AS distance_value,
		max(value) FILTER (WHERE metric='total-energy' AND unit='kcal') AS calories_value,
		max(value) FILTER (WHERE metric='heart-rate-average' AND unit='count/min') AS heart_rate_value,
		max(value) FILTER (WHERE metric='elevation-up' AND unit='m') AS elevation_gain_value
		FROM app.workout_aggregates aggregate WHERE aggregate.workout_id=w.id) metrics ON true
	 `+filter, arguments...).
		Scan(&total, &duration, &distance, &pace, &calories, &heartRate, &elevationGain)
	if err != nil {
		return 0, generated.WorkoutColumnExtents{}, err
	}
	result := generated.WorkoutColumnExtents{}
	apicore.SetNullable(&result.Duration, duration)
	apicore.SetMetric(&result.Distance, distance, apicore.StringPointer("km"))
	apicore.SetMetric(&result.Pace, pace, apicore.StringPointer("min/km"))
	apicore.SetMetric(&result.Calories, calories, apicore.StringPointer("kcal"))
	apicore.SetMetric(&result.HeartRate, heartRate, apicore.StringPointer("count/min"))
	apicore.SetMetric(&result.ElevationGain, elevationGain, apicore.StringPointer("m"))
	return total, result, nil
}

func (s *Handlers) GetWorkoutProvenance(w http.ResponseWriter, r *http.Request, workoutID generated.WorkoutID) {
	session, ok := s.RequireSession(w, r, "user")
	if !ok {
		return
	}
	id, valid := apicore.ParseCompactUUID(workoutID)
	if !valid {
		apicore.WriteProblem(w, r, http.StatusBadRequest, "Bad Request", "workout ID is invalid")
		return
	}
	tx, err := s.AccountTransaction(r.Context(), *session.AccountID)
	if err != nil {
		writeWorkoutUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	var exists bool
	if err = tx.QueryRow(r.Context(), `SELECT true FROM app.workouts WHERE id=$1 AND account_id=$2`, id, *session.AccountID).Scan(&exists); err == pgx.ErrNoRows {
		apicore.WriteProblem(w, r, http.StatusNotFound, "Not Found", "workout was not found")
		return
	} else if err != nil {
		writeWorkoutUnavailable(w, r)
		return
	}
	rows, err := tx.Query(r.Context(), `SELECT event_id,kind,job_id,source_id,source_name,source_type,
		relative_name,warnings,imported_at FROM app.read_workout_provenance($1)`, id)
	if err != nil {
		writeWorkoutUnavailable(w, r)
		return
	}
	defer rows.Close()
	items := make([]generated.WorkoutProvenanceEvent, 0)
	for rows.Next() {
		var item generated.WorkoutProvenanceEvent
		var eventID, jobID, sourceID uuid.UUID
		var relativeName string
		var warnings []byte
		if err = rows.Scan(&eventID, &item.Kind, &jobID, &sourceID, &item.SourceName, &item.SourceType,
			&relativeName, &warnings, &item.ImportedAt); err != nil {
			writeWorkoutUnavailable(w, r)
			return
		}
		item.Id, item.JobId, item.SourceId = apicore.CompactUUID(eventID), apicore.CompactUUID(jobID), apicore.CompactUUID(sourceID)
		item.SourceFile = path.Base(relativeName)
		if item.Warnings, err = decodeProvenanceWarnings(warnings); err != nil {
			writeWorkoutUnavailable(w, r)
			return
		}
		items = append(items, item)
	}
	if rows.Err() != nil {
		writeWorkoutUnavailable(w, r)
		return
	}
	apicore.WriteJSON(w, http.StatusOK, generated.WorkoutProvenance{WorkoutId: apicore.CompactUUID(id), Items: items})
}

func (s *Handlers) DeleteWorkout(w http.ResponseWriter, r *http.Request, workoutID generated.WorkoutID, params generated.DeleteWorkoutParams) {
	session, ok := s.RequireSession(w, r, "user")
	if !ok || !apicore.RequireCSRF(w, r, session, params.XCSRFToken) {
		return
	}
	id, valid := apicore.ParseCompactUUID(workoutID)
	if !valid {
		apicore.WriteProblem(w, r, http.StatusBadRequest, "Bad Request", "workout ID is invalid")
		return
	}
	tx, err := s.AccountTransaction(r.Context(), *session.AccountID)
	if err != nil {
		writeWorkoutUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	var jobID uuid.UUID
	var reused bool
	var targetCount int
	err = tx.QueryRow(r.Context(), `SELECT job_id,reused,target_count FROM app.enqueue_workout_deletion($1,$2)`, id, session.PrincipalID).Scan(&jobID, &reused, &targetCount)
	if errors.Is(err, pgx.ErrNoRows) {
		apicore.WriteProblem(w, r, http.StatusNotFound, "Not Found", "workout was not found")
		return
	}
	if err != nil {
		writeWorkoutUnavailable(w, r)
		return
	}
	var status generated.JobStatus
	if err = tx.QueryRow(r.Context(), `SELECT status FROM app.jobs WHERE id=$1`, jobID).Scan(&status); err != nil || tx.Commit(r.Context()) != nil {
		writeWorkoutUnavailable(w, r)
		return
	}
	w.Header().Set("Location", "/api/jobs/"+apicore.CompactUUID(jobID))
	apicore.WriteJSON(w, http.StatusAccepted, generated.WorkoutDeletionAccepted{
		JobId: apicore.CompactUUID(jobID), Status: status, Reused: reused, TargetCount: targetCount,
	})
}

func (s *Handlers) DeleteWorkoutRange(w http.ResponseWriter, r *http.Request, params generated.DeleteWorkoutRangeParams) {
	session, ok := s.RequireSession(w, r, "user")
	if !ok || !apicore.RequireCSRF(w, r, session, params.XCSRFToken) {
		return
	}
	if params.EndDate.Time.Before(params.StartDate.Time) {
		apicore.WriteValidationProblem(w, r, http.StatusBadRequest, "date range is invalid", generated.ValidationError{Field: "endDate", Code: "range"})
		return
	}
	tx, err := s.AccountTransaction(r.Context(), *session.AccountID)
	if err != nil {
		writeWorkoutUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	var jobID uuid.UUID
	var reused bool
	var targetCount int
	err = tx.QueryRow(r.Context(), `SELECT job_id,reused,target_count FROM app.enqueue_workout_range_deletion($1,$2,$3)`,
		params.StartDate.Time, params.EndDate.Time, session.PrincipalID).Scan(&jobID, &reused, &targetCount)
	if errors.Is(err, pgx.ErrNoRows) {
		apicore.WriteProblem(w, r, http.StatusNotFound, "Not Found", "no workouts were found in the requested range")
		return
	}
	if err != nil {
		writeWorkoutUnavailable(w, r)
		return
	}
	var status generated.JobStatus
	if err = tx.QueryRow(r.Context(), `SELECT status FROM app.jobs WHERE id=$1`, jobID).Scan(&status); err != nil || tx.Commit(r.Context()) != nil {
		writeWorkoutUnavailable(w, r)
		return
	}
	w.Header().Set("Location", "/api/jobs/"+apicore.CompactUUID(jobID))
	apicore.WriteJSON(w, http.StatusAccepted, generated.WorkoutDeletionAccepted{
		JobId: apicore.CompactUUID(jobID), Status: status, Reused: reused, TargetCount: targetCount,
	})
}

func (s *Handlers) ExportWorkoutPoints(w http.ResponseWriter, r *http.Request, workoutID generated.WorkoutID) {
	session, ok := s.RequireSession(w, r, "user")
	if !ok {
		return
	}
	id, valid := apicore.ParseCompactUUID(workoutID)
	if !valid {
		apicore.WriteProblem(w, r, http.StatusBadRequest, "Bad Request", "workout ID is invalid")
		return
	}
	tx, err := s.AccountTransactionWithOptions(r.Context(), *session.AccountID, pgx.TxOptions{IsoLevel: pgx.RepeatableRead})
	if err != nil {
		writeWorkoutUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	result := generated.WorkoutPointsExport{SchemaVersion: generated.N2, DisplayPolicy: generated.WorkoutPointsExportDisplayPolicyRawRouteDisplayV3, WorkoutId: apicore.CompactUUID(id)}
	var localDate *time.Time
	err = tx.QueryRow(r.Context(), `SELECT type.provider_label,workout.started_at,workout.ended_at,workout.local_start_date
		FROM app.workouts workout JOIN app.workout_types type ON type.id=workout.workout_type_id AND type.account_id=workout.account_id
		WHERE workout.id=$1 AND workout.account_id=$2`, id, *session.AccountID).
		Scan(&result.WorkoutType, &result.StartedAt, &result.EndedAt, &localDate)
	if err == pgx.ErrNoRows {
		apicore.WriteProblem(w, r, http.StatusNotFound, "Not Found", "workout was not found")
		return
	} else if err != nil {
		writeWorkoutUnavailable(w, r)
		return
	}
	result.WorkoutType = healthautoexport.CanonicalActivityLabel(result.WorkoutType)
	result.Points, err = apicore.QueryDisplayedRoutePoints(r.Context(), tx, id, *session.AccountID)
	if err != nil {
		writeWorkoutUnavailable(w, r)
		return
	}
	if len(result.Points) == 0 {
		apicore.WriteProblem(w, r, http.StatusConflict, "Conflict", "workout has no route to export")
		return
	}
	date := result.StartedAt.UTC().Format(time.DateOnly)
	if localDate != nil {
		date = localDate.Format(time.DateOnly)
	}
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Content-Disposition", `attachment; filename="`+WorkoutExportFilename(date, result.WorkoutType, "json")+`"`)
	apicore.WriteJSON(w, http.StatusOK, result)
}

func (s *Handlers) ExportWorkoutGeoJSON(w http.ResponseWriter, r *http.Request, workoutID generated.WorkoutID) {
	session, ok := s.RequireSession(w, r, "user")
	if !ok {
		return
	}
	id, valid := apicore.ParseCompactUUID(workoutID)
	if !valid {
		apicore.WriteProblem(w, r, http.StatusBadRequest, "Bad Request", "workout ID is invalid")
		return
	}
	tx, err := s.AccountTransactionWithOptions(r.Context(), *session.AccountID, pgx.TxOptions{IsoLevel: pgx.RepeatableRead})
	if err != nil {
		writeWorkoutUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	result := generated.WorkoutGeoJSONFeature{Type: generated.WorkoutGeoJSONFeatureTypeFeature}
	result.Properties.WorkoutId = apicore.CompactUUID(id)
	result.Properties.DisplayPolicy = generated.WorkoutGeoJSONPropertiesDisplayPolicyRawRouteDisplayV3
	var localDate *time.Time
	err = tx.QueryRow(r.Context(), `SELECT type.provider_label,workout.started_at,workout.ended_at,workout.local_start_date
  FROM app.workouts workout JOIN app.workout_types type ON type.id=workout.workout_type_id AND type.account_id=workout.account_id
  WHERE workout.id=$1 AND workout.account_id=$2`, id, *session.AccountID).
		Scan(&result.Properties.WorkoutType, &result.Properties.StartedAt, &result.Properties.EndedAt, &localDate)
	if err == pgx.ErrNoRows {
		apicore.WriteProblem(w, r, http.StatusNotFound, "Not Found", "workout was not found")
		return
	} else if err != nil {
		writeWorkoutUnavailable(w, r)
		return
	}
	result.Properties.WorkoutType = healthautoexport.CanonicalActivityLabel(result.Properties.WorkoutType)
	points, err := apicore.QueryDisplayedRoutePoints(r.Context(), tx, id, *session.AccountID)
	if err != nil {
		writeWorkoutUnavailable(w, r)
		return
	}
	if len(points) < 2 {
		apicore.WriteProblem(w, r, http.StatusConflict, "Conflict", "workout has no displayed route to export")
		return
	}
	if err = apicore.PopulateDisplayedGeoJSON(&result, points); err != nil {
		writeWorkoutUnavailable(w, r)
		return
	}
	date := result.Properties.StartedAt.UTC().Format(time.DateOnly)
	if localDate != nil {
		date = localDate.Format(time.DateOnly)
	}
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Content-Disposition", `attachment; filename="`+WorkoutExportFilename(date, result.Properties.WorkoutType, "geojson")+`"`)
	w.Header().Set("Content-Type", "application/geo+json")
	apicore.WriteJSON(w, http.StatusOK, result)
}

func WorkoutExportFilename(date, workoutType, extension string) string {
	var slug strings.Builder
	pendingSeparator := false
	for _, r := range strings.ToLower(workoutType) {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			if pendingSeparator && slug.Len() < 39 {
				slug.WriteByte('-')
			}
			if slug.Len() < 40 {
				slug.WriteRune(r)
			}
			pendingSeparator = false
		} else if slug.Len() > 0 {
			pendingSeparator = true
		}
	}
	name := strings.Trim(slug.String(), "-")
	if name == "" {
		name = "workout"
	}
	return date + "-" + name + "." + extension
}

func decodeProvenanceWarnings(value []byte) ([]generated.WorkoutProvenanceWarning, error) {
	var stored []struct {
		Code       generated.WorkoutProvenanceWarningCode `json:"code"`
		Field      string                                 `json:"field"`
		RoutePoint int                                    `json:"route_point"`
	}
	if err := json.Unmarshal(value, &stored); err != nil {
		return nil, err
	}
	warnings := make([]generated.WorkoutProvenanceWarning, 0, len(stored))
	for _, warning := range stored {
		item := generated.WorkoutProvenanceWarning{Code: warning.Code, Field: warning.Field}
		if warning.RoutePoint >= 0 {
			item.RoutePoint = &warning.RoutePoint
		}
		warnings = append(warnings, item)
	}
	return warnings, nil
}

func (s *Handlers) ListWorkoutTypes(w http.ResponseWriter, r *http.Request) {
	session, ok := s.RequireSession(w, r, "user")
	if !ok {
		return
	}
	tx, err := s.AccountTransaction(r.Context(), *session.AccountID)
	if err != nil {
		writeWorkoutUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	rows, err := tx.Query(r.Context(), `SELECT id,type_key,provider_label FROM app.workout_types ORDER BY provider_label COLLATE "C",type_key,id`)
	if err != nil {
		writeWorkoutUnavailable(w, r)
		return
	}
	defer rows.Close()
	result := generated.WorkoutTypeList{Items: []generated.WorkoutType{}}
	for rows.Next() {
		var id uuid.UUID
		var item generated.WorkoutType
		if err := rows.Scan(&id, &item.Key, &item.DisplayName); err != nil {
			writeWorkoutUnavailable(w, r)
			return
		}
		item.Id = apicore.CompactUUID(id)
		item.DisplayName = healthautoexport.CanonicalActivityLabel(item.DisplayName)
		result.Items = append(result.Items, item)
	}
	if rows.Err() != nil {
		writeWorkoutUnavailable(w, r)
		return
	}
	apicore.WriteJSON(w, http.StatusOK, result)
}

func (s *Handlers) GetWorkoutSummary(w http.ResponseWriter, r *http.Request, params generated.GetWorkoutSummaryParams) {
	session, ok := s.RequireSession(w, r, "user")
	if !ok {
		return
	}
	tx, err := s.AccountTransactionWithOptions(r.Context(), *session.AccountID, pgx.TxOptions{IsoLevel: pgx.RepeatableRead})
	if err != nil {
		writeWorkoutUnavailable(w, r)
		return
	}
	defer tx.Rollback(r.Context())
	prefs, err := apicore.QueryReadPreferences(r.Context(), tx, *session.AccountID)
	if err != nil {
		writeWorkoutUnavailable(w, r)
		return
	}
	zone := (*string)(params.Tz)
	resolved, field, err := apicore.ResolveAccountRange(r.Context(), tx, apicore.RangeInput{params.StartDate, params.EndDate, params.DateRangeEnum, zone}, prefs, time.Now())
	if err != nil {
		if field == "" {
			writeWorkoutUnavailable(w, r)
			return
		}
		apicore.WriteWorkoutRangeError(w, r, field, err.Error())
		return
	}
	byType, totals, err := QuerySummary(r.Context(), tx, resolved)
	if err != nil {
		writeWorkoutUnavailable(w, r)
		return
	}
	apicore.WriteJSON(w, http.StatusOK, generated.WorkoutSummary{Range: apicore.RangeResponse(resolved), Totals: totals, ByType: byType})
}

func ParseWorkoutSort(raw *[]string) ([]WorkoutSort, error) {
	if raw == nil || len(*raw) == 0 {
		return []WorkoutSort{{"date", "desc"}}, nil
	}
	if len(*raw) > len(workoutSortExpressions) {
		return nil, fmt.Errorf("must not contain more than %d fields", len(workoutSortExpressions))
	}
	seen := make(map[string]bool, len(*raw))
	result := make([]WorkoutSort, 0, len(*raw))
	for _, item := range *raw {
		parts := strings.Split(item, ":")
		if len(parts) != 2 || workoutSortExpressions[parts[0]] == "" || (parts[1] != "asc" && parts[1] != "desc") {
			return nil, fmt.Errorf("must contain only allowlisted field:direction values")
		}
		if seen[parts[0]] {
			return nil, fmt.Errorf("contains duplicate field %q", parts[0])
		}
		seen[parts[0]] = true
		result = append(result, WorkoutSort{parts[0], parts[1]})
	}
	return result, nil
}

const workoutSelect = `SELECT w.id,w.source_id,wt.id,wt.type_key,wt.provider_label,w.started_at,w.ended_at,
 w.provider_duration::text,w.local_start_date,w.timezone_name,w.start_offset_minutes,w.end_offset_minutes,
 w.is_indoor,w.location,metrics.distance_value::text,metrics.distance_unit,
	 trim_scale((` + workoutPaceExpression + `))::text,
	 CASE WHEN route.pace_distance_meters>0 OR metrics.distance_value>0 THEN 'min/km' END,
	 metrics.total_energy_value::text,metrics.total_energy_unit,metrics.active_energy_value::text,metrics.active_energy_unit,
	 metrics.heart_rate_value::text,metrics.heart_rate_unit,metrics.maximum_heart_rate_value::text,metrics.maximum_heart_rate_unit,
	 metrics.elevation_value::text,metrics.elevation_unit,route.minimum_altitude::text,
	 CASE WHEN route.minimum_altitude IS NOT NULL THEN 'm' END,route.maximum_altitude::text,
	 CASE WHEN route.maximum_altitude IS NOT NULL THEN 'm' END,
	 trim_scale(route.fastest_kilometer_split_seconds::numeric)::text,trim_scale(route.slowest_kilometer_split_seconds::numeric)::text,
	 trim_scale(route.fastest_mile_split_seconds::numeric)::text,trim_scale(route.slowest_mile_split_seconds::numeric)::text,
	 COALESCE(route.point_count,0)::integer ` + workoutFrom

const workoutFrom = `FROM app.workouts w JOIN app.workout_types wt ON wt.id=w.workout_type_id
 LEFT JOIN LATERAL (SELECT
   max(value) FILTER (WHERE metric='distance' AND unit='km') AS distance_value,max(unit) FILTER (WHERE metric='distance' AND unit='km') AS distance_unit,
	 max(value) FILTER (WHERE metric='total-energy' AND unit='kcal') AS total_energy_value,max(unit) FILTER (WHERE metric='total-energy' AND unit='kcal') AS total_energy_unit,
	 max(value) FILTER (WHERE metric='active-energy-burned' AND unit='kcal') AS active_energy_value,max(unit) FILTER (WHERE metric='active-energy-burned' AND unit='kcal') AS active_energy_unit,
   max(value) FILTER (WHERE metric='heart-rate-average' AND unit='count/min') AS heart_rate_value,max(unit) FILTER (WHERE metric='heart-rate-average' AND unit='count/min') AS heart_rate_unit,
	 max(value) FILTER (WHERE metric='heart-rate-maximum' AND unit='count/min') AS maximum_heart_rate_value,max(unit) FILTER (WHERE metric='heart-rate-maximum' AND unit='count/min') AS maximum_heart_rate_unit,
   max(value) FILTER (WHERE metric='elevation-up' AND unit='m') AS elevation_value,max(unit) FILTER (WHERE metric='elevation-up' AND unit='m') AS elevation_unit
  FROM app.workout_aggregates aggregate WHERE aggregate.workout_id=w.id) metrics ON true
 LEFT JOIN app.workout_routes route ON route.workout_id=w.id AND route.account_id=w.account_id`

func QueryWorkouts(ctx context.Context, tx pgx.Tx, dateRange apicore.ResolvedRange, page, pageSize int, sorts []WorkoutSort, columnFilters ...workoutFilters) ([]generated.Workout, error) {
	order := WorkoutOrderExpressions(sorts)
	filters := workoutFilters{}
	if len(columnFilters) > 0 {
		filters = columnFilters[0]
	}
	filter, arguments := WorkoutWhere(dateRange, filters)
	query := workoutSelect + filter + ` ORDER BY ` + strings.Join(order, ",") + fmt.Sprintf(` LIMIT $%d OFFSET $%d`, len(arguments)+1, len(arguments)+2)
	arguments = append(arguments, pageSize, (page-1)*pageSize)
	rows, err := tx.Query(ctx, query, arguments...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []generated.Workout{}
	for rows.Next() {
		item, err := ScanWorkout(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func WorkoutOrderExpressions(sorts []WorkoutSort) []string {
	order := make([]string, 0, len(sorts)+2)
	for index, sort := range sorts {
		if index > 0 && sort.Field == "date" {
			continue
		}
		order = append(order, workoutSortExpressions[sort.Field]+" "+sort.Direction+" NULLS LAST")
		if index == 0 && sort.Field != "date" {
			order = append(order, workoutSortExpressions["date"]+" desc NULLS LAST")
		}
	}
	return append(order, "w.id ASC")
}

func ScanWorkout(row interface{ Scan(...any) error }) (generated.Workout, error) {
	var item generated.Workout
	var id, sourceID, typeID uuid.UUID
	var localDate *time.Time
	var timezone *string
	var startOffset, endOffset *int
	var indoor *bool
	var location *string
	var distanceValue, distanceUnit, paceValue, paceUnit, energyValue, energyUnit, activeEnergyValue, activeEnergyUnit *string
	var heartValue, heartUnit, maximumHeartValue, maximumHeartUnit *string
	var elevationValue, elevationUnit, minimumElevationValue, minimumElevationUnit, maximumElevationValue, maximumElevationUnit *string
	var fastestKilometer, slowestKilometer, fastestMile, slowestMile *string
	err := row.Scan(&id, &sourceID, &typeID, &item.Type.Key, &item.Type.DisplayName, &item.StartedAt, &item.EndedAt,
		&item.Duration, &localDate, &timezone, &startOffset, &endOffset, &indoor, &location,
		&distanceValue, &distanceUnit, &paceValue, &paceUnit, &energyValue, &energyUnit, &activeEnergyValue, &activeEnergyUnit,
		&heartValue, &heartUnit, &maximumHeartValue, &maximumHeartUnit,
		&elevationValue, &elevationUnit, &minimumElevationValue, &minimumElevationUnit, &maximumElevationValue, &maximumElevationUnit,
		&fastestKilometer, &slowestKilometer, &fastestMile, &slowestMile, &item.RoutePointCount)
	if err != nil {
		return item, err
	}
	item.Id, item.SourceId, item.Type.Id = apicore.CompactUUID(id), apicore.CompactUUID(sourceID), apicore.CompactUUID(typeID)
	item.Type.DisplayName = healthautoexport.CanonicalActivityLabel(item.Type.DisplayName)
	apicore.SetNullable(&item.LocalStartDate, mapDate(localDate))
	apicore.SetNullable(&item.Timezone, timezone)
	apicore.SetNullable(&item.OriginalStartOffsetMinutes, startOffset)
	apicore.SetNullable(&item.OriginalEndOffsetMinutes, endOffset)
	apicore.SetNullable(&item.Indoor, indoor)
	apicore.SetNullable(&item.Location, location)
	apicore.SetMetric(&item.Distance, distanceValue, distanceUnit)
	apicore.SetMetric(&item.Pace, paceValue, paceUnit)
	apicore.SetMetric(&item.Calories, energyValue, energyUnit)
	apicore.SetMetric(&item.ActiveCalories, activeEnergyValue, activeEnergyUnit)
	apicore.SetMetric(&item.HeartRate, heartValue, heartUnit)
	apicore.SetMetric(&item.MaximumHeartRate, maximumHeartValue, maximumHeartUnit)
	apicore.SetMetric(&item.ElevationGain, elevationValue, elevationUnit)
	apicore.SetMetric(&item.MinimumElevation, minimumElevationValue, minimumElevationUnit)
	apicore.SetMetric(&item.MaximumElevation, maximumElevationValue, maximumElevationUnit)
	item.SplitPaces.Kilometer.SetNull()
	item.SplitPaces.Mile.SetNull()
	if ConsistentPaceRange(fastestKilometer, slowestKilometer, paceValue, 1) {
		apicore.SetNullable(&item.SplitPaces.Kilometer, &generated.SplitPaceRange{FastestSeconds: *fastestKilometer, SlowestSeconds: *slowestKilometer})
	}
	if ConsistentPaceRange(fastestMile, slowestMile, paceValue, 1.609344) {
		apicore.SetNullable(&item.SplitPaces.Mile, &generated.SplitPaceRange{FastestSeconds: *fastestMile, SlowestSeconds: *slowestMile})
	}
	item.RouteAvailable = item.RoutePointCount > 0
	apicore.SetNullable(&item.DisplayTimezone, DisplayTimezone(timezone, startOffset))
	return item, nil
}

func ConsistentPaceRange(fastest, slowest, averageMinutesPerKM *string, unitKilometers float64) bool {
	if fastest == nil || slowest == nil || averageMinutesPerKM == nil {
		return false
	}
	f, fe := strconv.ParseFloat(*fastest, 64)
	s, se := strconv.ParseFloat(*slowest, 64)
	a, ae := strconv.ParseFloat(*averageMinutesPerKM, 64)
	a *= 60 * unitKilometers
	return fe == nil && se == nil && ae == nil && !math.IsNaN(f) && !math.IsNaN(s) && !math.IsNaN(a) && !math.IsInf(f, 0) && !math.IsInf(s, 0) && !math.IsInf(a, 0) && f > 0 && s >= f && a > 0 && math.Round(f) <= math.Round(a) && math.Round(a) <= math.Round(s)
}

func QuerySummary(ctx context.Context, tx pgx.Tx, dateRange apicore.ResolvedRange) ([]generated.WorkoutTypeSummary, generated.SummaryTotals, error) {
	filter, arguments := dateRange.Filter("w.local_start_date", 1)
	rows, err := tx.Query(ctx, `SELECT wt.id,wt.type_key,wt.provider_label,count(*)::bigint,trim_scale(sum(w.provider_duration))::text,
		 trim_scale(sum(metrics.distance))::text,trim_scale(sum(metrics.energy))::text,count(route.workout_id)::bigint,
		 trim_scale(sum(metrics.distance) FILTER (WHERE route.workout_id IS NOT NULL))::text,count(metrics.distance)::bigint,count(metrics.energy)::bigint
	 FROM app.workouts w JOIN app.workout_types wt ON wt.id=w.workout_type_id
	 LEFT JOIN LATERAL (SELECT max(value) FILTER (WHERE metric='distance' AND unit='km') AS distance,
	  max(value) FILTER (WHERE metric='total-energy' AND unit='kcal') AS energy
	  FROM app.workout_aggregates a WHERE a.workout_id=w.id) metrics ON true
	 LEFT JOIN app.workout_routes route ON route.workout_id=w.id AND route.account_id=w.account_id
	 `+filter+` GROUP BY wt.id,wt.type_key,wt.provider_label
	 ORDER BY wt.provider_label COLLATE "C",wt.type_key,wt.id`, arguments...)
	if err != nil {
		return nil, generated.SummaryTotals{}, err
	}
	defer rows.Close()
	items := []generated.WorkoutTypeSummary{}
	var totalCount int64
	for rows.Next() {
		var id uuid.UUID
		var item generated.WorkoutTypeSummary
		var duration string
		var distance, energy, routedDistance *string
		if err := rows.Scan(&id, &item.Type.Key, &item.Type.DisplayName, &item.Totals.Count, &duration, &distance, &energy, &item.Totals.RouteCount, &routedDistance, &item.Totals.DistanceCount, &item.Totals.EnergyCount); err != nil {
			return nil, generated.SummaryTotals{}, err
		}
		item.Type.Id = apicore.CompactUUID(id)
		item.Type.DisplayName = healthautoexport.CanonicalActivityLabel(item.Type.DisplayName)
		item.Totals.Duration = duration
		apicore.SetMetric(&item.Totals.Distance, distance, apicore.StringPointer("km"))
		apicore.SetMetric(&item.Totals.Energy, energy, apicore.StringPointer("kcal"))
		apicore.SetMetric(&item.Totals.RoutedDistance, routedDistance, apicore.StringPointer("km"))
		totalCount += item.Totals.Count
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, generated.SummaryTotals{}, err
	}
	// PostgreSQL computes the exact overall sums, avoiding decimal arithmetic in Go.
	var duration, distance, energy, routedDistance *string
	var routeCount, distanceCount, energyCount int64
	err = tx.QueryRow(ctx, `SELECT trim_scale(sum(w.provider_duration))::text,trim_scale(sum(metrics.distance))::text,
		 trim_scale(sum(metrics.energy))::text,count(route.workout_id)::bigint,
		 trim_scale(sum(metrics.distance) FILTER (WHERE route.workout_id IS NOT NULL))::text,count(metrics.distance)::bigint,count(metrics.energy)::bigint
	 FROM app.workouts w
	 LEFT JOIN LATERAL (SELECT max(value) FILTER (WHERE metric='distance' AND unit='km') AS distance,
	  max(value) FILTER (WHERE metric='total-energy' AND unit='kcal') AS energy
	  FROM app.workout_aggregates a WHERE a.workout_id=w.id) metrics ON true
	 LEFT JOIN app.workout_routes route ON route.workout_id=w.id AND route.account_id=w.account_id
	 `+filter, arguments...).Scan(&duration, &distance, &energy, &routeCount, &routedDistance, &distanceCount, &energyCount)
	if err != nil {
		return nil, generated.SummaryTotals{}, err
	}
	totals := generated.SummaryTotals{Count: totalCount, RouteCount: routeCount, DistanceCount: distanceCount, EnergyCount: energyCount}
	if totalCount == 0 {
		duration, distance, energy, routedDistance = apicore.StringPointer("0"), apicore.StringPointer("0"), apicore.StringPointer("0"), apicore.StringPointer("0")
	}
	totals.Duration = *duration
	apicore.SetMetric(&totals.Distance, distance, apicore.StringPointer("km"))
	apicore.SetMetric(&totals.Energy, energy, apicore.StringPointer("kcal"))
	apicore.SetMetric(&totals.RoutedDistance, routedDistance, apicore.StringPointer("km"))
	return items, totals, nil
}

func mapDate(value *time.Time) *openapi_types.Date {
	if value == nil {
		return nil
	}
	return &openapi_types.Date{Time: *value}
}

func DisplayTimezone(zone *string, offset *int) *string {
	if zone != nil {
		return zone
	}
	if offset == nil {
		return nil
	}
	sign, minutes := "+", *offset
	if minutes < 0 {
		sign, minutes = "-", -minutes
	}
	return apicore.StringPointer(fmt.Sprintf("UTC%s%02d:%02d", sign, minutes/60, minutes%60))
}

func writeWorkoutUnavailable(w http.ResponseWriter, r *http.Request) {
	apicore.WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "workout service is temporarily unavailable")
}
