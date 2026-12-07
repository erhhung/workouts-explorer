package common

import (
	"context"
	"fmt"
	"net/http"
	"time"

	"github.com/erhhung/workouts-explorer/api/generated"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"
	openapi_types "github.com/oapi-codegen/runtime/types"
)

type ReadPreferences struct {
	Timezone     string `json:"-"`
	FirstWeekday string `json:"-"`
	PageSize     int    `json:"-"`
}

type ResolvedRange struct {
	Start, End time.Time `json:"-"`
	Timezone   string    `json:"-"`
	AllTime    bool      `json:"-"`
}

type RangeInput struct {
	Start, End *openapi_types.Date      `json:"-"`
	Shortcut   *generated.DateRangeEnum `json:"-"`
	Timezone   *string                  `json:"-"`
}

func QueryReadPreferences(ctx context.Context, tx pgx.Tx, accountID uuid.UUID) (ReadPreferences, error) {
	var value ReadPreferences
	err := tx.QueryRow(ctx, `SELECT timezone,first_weekday,page_size FROM app.preferences WHERE account_id=$1`, accountID).Scan(&value.Timezone, &value.FirstWeekday, &value.PageSize)
	return value, err
}

func ResolveRange(input RangeInput, prefs ReadPreferences, now time.Time) (ResolvedRange, string, error) {
	explicit := input.Start != nil || input.End != nil
	if explicit && input.Shortcut != nil {
		return ResolvedRange{}, "dateRangeEnum", fmt.Errorf("cannot be combined with explicit dates")
	}
	if explicit {
		if input.Start == nil || input.End == nil {
			return ResolvedRange{}, "startDate", fmt.Errorf("startDate and endDate must appear together")
		}
		start, end := input.Start.Time, input.End.Time
		if start.After(end) {
			return ResolvedRange{}, "endDate", fmt.Errorf("must not be before startDate")
		}
		if _, err := time.LoadLocation(prefs.Timezone); err != nil {
			return ResolvedRange{}, "timezone", fmt.Errorf("stored time zone is invalid")
		}
		return ResolvedRange{Start: DateOnly(start), End: DateOnly(end), Timezone: prefs.Timezone}, "", nil
	}
	if input.Shortcut == nil {
		return ResolvedRange{}, "dateRangeEnum", fmt.Errorf("provide dateRangeEnum or startDate and endDate")
	}
	zone := prefs.Timezone
	if input.Timezone != nil {
		zone = *input.Timezone
	}
	location, err := time.LoadLocation(zone)
	if err != nil || zone == "Local" {
		return ResolvedRange{}, "tz", fmt.Errorf("must be a valid IANA time zone")
	}
	today := DateOnly(now.In(location))
	start, end := today, today
	switch *input.Shortcut {
	case generated.AllTimeRange:
		return ResolvedRange{Start: today, End: today, Timezone: zone, AllTime: true}, "", nil
	case generated.ThisWeek, generated.LastWeek:
		first := time.Monday
		if prefs.FirstWeekday == "sunday" {
			first = time.Sunday
		}
		delta := (7 + int(today.Weekday()) - int(first)) % 7
		start = today.AddDate(0, 0, -delta)
		if *input.Shortcut == generated.LastWeek {
			start = start.AddDate(0, 0, -7)
		}
		end = start.AddDate(0, 0, 6)
	case generated.Last7Days:
		start = today.AddDate(0, 0, -6)
	case generated.Last30Days:
		start = today.AddDate(0, 0, -29)
	case generated.ThisMonth:
		start = time.Date(today.Year(), today.Month(), 1, 0, 0, 0, 0, time.UTC)
		end = start.AddDate(0, 1, -1)
	case generated.LastMonth:
		end = time.Date(today.Year(), today.Month(), 1, 0, 0, 0, 0, time.UTC).AddDate(0, 0, -1)
		start = time.Date(end.Year(), end.Month(), 1, 0, 0, 0, 0, time.UTC)
	case generated.ThisYear:
		start = time.Date(today.Year(), 1, 1, 0, 0, 0, 0, time.UTC)
		end = time.Date(today.Year(), 12, 31, 0, 0, 0, 0, time.UTC)
	case generated.LastYear:
		start = time.Date(today.Year()-1, 1, 1, 0, 0, 0, 0, time.UTC)
		end = time.Date(today.Year()-1, 12, 31, 0, 0, 0, 0, time.UTC)
	default:
		return ResolvedRange{}, "dateRangeEnum", fmt.Errorf("is not supported")
	}
	return ResolvedRange{Start: start, End: end, Timezone: zone}, "", nil
}

func ResolveAccountRange(ctx context.Context, tx pgx.Tx, input RangeInput, prefs ReadPreferences, now time.Time) (ResolvedRange, string, error) {
	result, field, err := ResolveRange(input, prefs, now)
	if err != nil || !result.AllTime {
		return result, field, err
	}
	// Display bounds never become query bounds for the unfiltered mode. Unknown
	// workout-local dates use the recorded start in the selected display zone.
	err = tx.QueryRow(ctx, `SELECT
		coalesce(min(coalesce(local_start_date,(started_at AT TIME ZONE $1)::date)),$2::date),
		greatest($2::date,coalesce(max(coalesce(local_start_date,(started_at AT TIME ZONE $1)::date)),$2::date))
		FROM app.workouts WHERE deletion_requested_at IS NULL`, result.Timezone, result.End).Scan(&result.Start, &result.End)
	return result, "", err
}

func (r ResolvedRange) Filter(column string, first int) (string, []any) {
	if r.AllTime {
		return "", nil
	}
	return fmt.Sprintf(" WHERE %s BETWEEN $%d AND $%d", column, first, first+1), []any{r.Start, r.End}
}

func DateOnly(value time.Time) time.Time {
	return time.Date(value.Year(), value.Month(), value.Day(), 0, 0, 0, 0, time.UTC)
}

func RangeResponse(value ResolvedRange) generated.ResolvedDateRange {
	return generated.ResolvedDateRange{StartDate: openapi_types.Date{Time: value.Start}, EndDate: openapi_types.Date{Time: value.End}, Timezone: value.Timezone}
}

func SetMetric(target *nullable.Nullable[generated.ExactMetric], value, unit *string) {
	if value == nil || unit == nil {
		target.SetNull()
		return
	}
	target.Set(generated.ExactMetric{Value: *value, Unit: *unit})
}

func SetNullable[T any](target *nullable.Nullable[T], value *T) {
	if value == nil {
		target.SetNull()
		return
	}
	target.Set(*value)
}

func StringPointer(value string) *string { return &value }

func WriteWorkoutFieldError(w http.ResponseWriter, r *http.Request, field, message string) {
	WriteValidationProblem(w, r, http.StatusBadRequest, "workout query is invalid", generated.ValidationError{Field: field, Code: "invalid", Message: &message})
}

func WriteWorkoutRangeError(w http.ResponseWriter, r *http.Request, field, message string) {
	WriteWorkoutFieldError(w, r, field, message)
}
