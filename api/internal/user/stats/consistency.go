package stats

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"sort"
	"time"

	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/erhhung/workouts-explorer/internal/healthautoexport"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

const MaximumConsistencyBuckets = 20000

var errConsistencyRange = errors.New("choose a shorter date range or monthly grouping")

func (s *Handlers) GetConsistencyReport(w http.ResponseWriter, r *http.Request, params generated.GetConsistencyReportParams) {
	session, ok := s.RequireSession(w, r, "user")
	if !ok {
		return
	}
	group := generated.ConsistencyGroupingWeek
	if params.GroupBy != nil {
		group = *params.GroupBy
	}
	if !group.Valid() || params.FirstWeekday != nil && !params.FirstWeekday.Valid() {
		apicore.WriteProblem(w, r, http.StatusBadRequest, "Bad Request", "grouping or first weekday is invalid")
		return
	}
	typeIDs, err := parseConsistencyTypeIDs(params.TypeIds)
	if err != nil {
		apicore.WriteProblem(w, r, http.StatusBadRequest, "Bad Request", err.Error())
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
	defer cancel()
	tx, err := s.StatsTransaction(ctx, session, true)
	if err != nil {
		WriteStatsError(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	prefs, err := apicore.QueryReadPreferences(ctx, tx, *session.AccountID)
	if err != nil {
		WriteStatsError(w, r, err)
		return
	}
	if params.FirstWeekday != nil {
		prefs.FirstWeekday = string(*params.FirstWeekday)
	}
	now := time.Now()
	resolved, field, err := apicore.ResolveAccountRange(ctx, tx, apicore.RangeInput{Start: params.StartDate, End: params.EndDate, Shortcut: params.DateRangeEnum, Timezone: (*string)(params.Tz)}, prefs, now)
	if err != nil {
		if field != "" {
			apicore.WriteWorkoutRangeError(w, r, field, err.Error())
		} else {
			WriteStatsError(w, r, err)
		}
		return
	}
	result, err := QueryFilteredConsistency(ctx, tx, resolved, group, prefs.FirstWeekday, typeIDs, now)
	if errors.Is(err, errConsistencyRange) {
		apicore.WriteValidationProblem(w, r, http.StatusUnprocessableEntity, err.Error(), generated.ValidationError{Field: "dateRange", Code: "limit"})
		return
	}
	if err == nil {
		err = tx.Commit(ctx)
	}
	if err != nil {
		WriteStatsError(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	apicore.WriteJSON(w, http.StatusOK, result)
}

func ConsistencyBucketStart(date time.Time, group generated.ConsistencyGrouping, firstWeekday string) time.Time {
	date = apicore.DateOnly(date)
	if group == generated.ConsistencyGroupingMonth {
		return time.Date(date.Year(), date.Month(), 1, 0, 0, 0, 0, time.UTC)
	}
	first := time.Monday
	if firstWeekday == "sunday" {
		first = time.Sunday
	}
	return date.AddDate(0, 0, -(7+int(date.Weekday())-int(first))%7)
}

func ConsistencyBucketBounds(dateRange apicore.ResolvedRange, group generated.ConsistencyGrouping, firstWeekday string) (time.Time, time.Time, error) {
	start := ConsistencyBucketStart(dateRange.Start, group, firstWeekday)
	end := ConsistencyBucketStart(dateRange.End, group, firstWeekday)
	if start.Year() < 1 || end.Year() > 9999 || end.Before(start) {
		return start, end, errConsistencyRange
	}
	count := (end.Year()-start.Year())*12 + int(end.Month()-start.Month()) + 1
	if group == generated.ConsistencyGroupingWeek {
		count = int((end.Unix()-start.Unix())/(7*86400)) + 1
	}
	if count > MaximumConsistencyBuckets {
		return start, end, errConsistencyRange
	}
	return start, end, nil
}

func ConsistencyVisibleRange(dateRange apicore.ResolvedRange, now time.Time) (apicore.ResolvedRange, bool, error) {
	location, err := time.LoadLocation(dateRange.Timezone)
	if err != nil {
		return dateRange, false, err
	}
	today := apicore.DateOnly(now.In(location))
	if dateRange.End.After(today) {
		dateRange.End = today
	}
	return dateRange, !dateRange.End.Before(dateRange.Start), nil
}

func QueryConsistency(ctx context.Context, tx pgx.Tx, dateRange apicore.ResolvedRange, group generated.ConsistencyGrouping, firstWeekday string, clock ...time.Time) (generated.ConsistencyReport, error) {
	return QueryFilteredConsistency(ctx, tx, dateRange, group, firstWeekday, nil, clock...)
}

func parseConsistencyTypeIDs(raw *string) (*[]uuid.UUID, error) {
	if raw == nil {
		return nil, nil
	}
	var ids []string
	if len(*raw) > 12288 || json.Unmarshal([]byte(*raw), &ids) != nil || ids == nil || len(ids) > 256 {
		return nil, errors.New("typeIds must be a JSON array of up to 256 unique workout type IDs")
	}
	result := make([]uuid.UUID, 0, len(ids))
	seen := make(map[uuid.UUID]bool)
	for _, value := range ids {
		id, err := uuid.Parse(value)
		if err != nil || id == uuid.Nil || seen[id] {
			return nil, errors.New("typeIds must contain unique valid workout type IDs")
		}
		seen[id] = true
		result = append(result, id)
	}
	return &result, nil
}

func QueryFilteredConsistency(ctx context.Context, tx pgx.Tx, dateRange apicore.ResolvedRange, group generated.ConsistencyGrouping, firstWeekday string, typeIDs *[]uuid.UUID, clock ...time.Time) (generated.ConsistencyReport, error) {
	result := generated.ConsistencyReport{Range: apicore.RangeResponse(dateRange), GroupBy: group,
		FirstWeekday: generated.ConsistencyReportFirstWeekday(firstWeekday), Buckets: []generated.ConsistencyBucket{}}
	result.FilterOptions.Types = []generated.WorkoutType{}
	result.FilterOptions.DistanceTypes = []generated.WorkoutType{}
	var selected []uuid.UUID
	if typeIDs != nil {
		selected = *typeIDs
	}
	if dateRange.AllTime {
		if err := tx.QueryRow(ctx, `SELECT count(*)::bigint FROM app.workouts WHERE local_start_date IS NULL AND deletion_requested_at IS NULL
			AND ($1::boolean OR workout_type_id=ANY($2::uuid[]))`, typeIDs == nil, selected).Scan(&result.UndatedWorkoutCount); err != nil {
			return result, err
		}
	}
	now := time.Now()
	if len(clock) > 0 {
		now = clock[0]
	}
	visible, periods, err := ConsistencyVisibleRange(dateRange, now)
	if err != nil || !periods {
		return result, err
	}
	dateRange = visible
	start, end, err := ConsistencyBucketBounds(dateRange, group, firstWeekday)
	if err != nil {
		return result, err
	}
	options, err := tx.Query(ctx, `SELECT wt.id,wt.type_key,wt.provider_label,
		bool_or(EXISTS(SELECT 1 FROM app.workout_aggregates a WHERE a.workout_id=w.id AND a.metric='distance' AND a.unit='km'))
		FROM app.workouts w JOIN app.workout_types wt ON wt.id=w.workout_type_id
		WHERE w.local_start_date IS NOT NULL AND w.deletion_requested_at IS NULL
			AND ($1::boolean OR w.local_start_date BETWEEN $2::date AND $3::date)
			AND w.local_start_date <= $3::date
		GROUP BY wt.id,wt.type_key,wt.provider_label`, dateRange.AllTime, dateRange.Start, dateRange.End)
	if err != nil {
		return result, err
	}
	for options.Next() {
		var item generated.WorkoutType
		var id uuid.UUID
		var distance bool
		if err := options.Scan(&id, &item.Key, &item.DisplayName, &distance); err != nil {
			options.Close()
			return result, err
		}
		item.Id = apicore.CompactUUID(id)
		item.DisplayName = healthautoexport.CanonicalActivityLabel(item.DisplayName)
		result.FilterOptions.Types = append(result.FilterOptions.Types, item)
		if distance {
			result.FilterOptions.DistanceTypes = append(result.FilterOptions.DistanceTypes, item)
		}
	}
	err = options.Err()
	options.Close()
	if err != nil {
		return result, err
	}
	for _, items := range [][]generated.WorkoutType{result.FilterOptions.Types, result.FilterOptions.DistanceTypes} {
		sort.Slice(items, func(i, j int) bool {
			if items[i].DisplayName != items[j].DisplayName {
				return items[i].DisplayName < items[j].DisplayName
			}
			return items[i].Id < items[j].Id
		})
	}
	first := 1
	if firstWeekday == "sunday" {
		first = 0
	}
	rows, err := tx.Query(ctx, `WITH workouts AS MATERIALIZED (
		SELECT CASE WHEN $7::text='week' THEN w.local_start_date-((extract(dow FROM w.local_start_date)::integer-$1::integer+7)%7)
			ELSE date_trunc('month',w.local_start_date::timestamp)::date END bucket_start,
			w.local_start_date,w.provider_duration,metrics.distance,metrics.calories
		FROM app.workouts w
		LEFT JOIN LATERAL (
			SELECT max(value) FILTER (WHERE metric='distance' AND unit='km') distance,
				max(value) FILTER (WHERE metric='total-energy' AND unit='kcal') calories
			FROM app.workout_aggregates a WHERE a.workout_id=w.id
		) metrics ON true
		WHERE w.local_start_date IS NOT NULL AND w.deletion_requested_at IS NULL
			AND ($6::boolean OR w.local_start_date BETWEEN $4::date AND $5::date)
			AND w.local_start_date <= $8::date
			AND ($9::boolean OR w.workout_type_id=ANY($10::uuid[]))
	), aggregated AS (
		SELECT bucket_start,count(*)::bigint workout_count,count(DISTINCT local_start_date)::integer active_days,
			sum(provider_duration) duration,sum(distance) distance,sum(calories) calories,
			max(provider_duration) longest_duration,max(distance) longest_distance,max(calories) highest_calories
		FROM workouts GROUP BY bucket_start
	), calendar AS (
		SELECT bucket::date bucket_start FROM generate_series($2::date::timestamp,$3::date::timestamp,
			CASE WHEN $7='week' THEN interval '1 week' ELSE interval '1 month' END) bucket
	)
	SELECT c.bucket_start,coalesce(a.workout_count,0),coalesce(a.active_days,0),coalesce(trim_scale(a.duration)::text,'0'),
		trim_scale(a.distance)::text,trim_scale(a.calories)::text,trim_scale(a.longest_duration)::text,
		trim_scale(a.longest_distance)::text,trim_scale(a.highest_calories)::text
	FROM calendar c LEFT JOIN aggregated a USING(bucket_start) ORDER BY c.bucket_start`,
		first, start, end, dateRange.Start, dateRange.End, dateRange.AllTime, string(group), dateRange.End, typeIDs == nil, selected)
	if err != nil {
		return result, err
	}
	for rows.Next() {
		var bucket generated.ConsistencyBucket
		var distance, calories, longestDuration, longestDistance, highestCalories *string
		if err := rows.Scan(&bucket.BucketStart.Time, &bucket.WorkoutCount, &bucket.ActiveDays, &bucket.Duration,
			&distance, &calories, &longestDuration, &longestDistance, &highestCalories); err != nil {
			rows.Close()
			return result, err
		}
		if bucket.WorkoutCount == 0 {
			distance, calories = apicore.StringPointer("0"), apicore.StringPointer("0")
		}
		apicore.SetMetric(&bucket.Distance, distance, apicore.StringPointer("km"))
		apicore.SetMetric(&bucket.Calories, calories, apicore.StringPointer("kcal"))
		apicore.SetNullable(&bucket.LongestDuration, longestDuration)
		apicore.SetMetric(&bucket.LongestDistance, longestDistance, apicore.StringPointer("km"))
		apicore.SetMetric(&bucket.HighestCalories, highestCalories, apicore.StringPointer("kcal"))
		result.Buckets = append(result.Buckets, bucket)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return result, err
	}
	body, err := json.Marshal(result)
	if err == nil && len(body) > maximumStatsResponseBytes {
		err = errConsistencyRange
	}
	return result, err
}
