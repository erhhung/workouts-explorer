// Package healthautoexport parses Health Auto Export workout JSON into a
// bounded, provider-faithful model. It never retains samples, device details,
// metadata, or unknown provider extensions.
package healthautoexport

import "time"

const (
	OriginDirect    AggregateOrigin = "provider-direct"
	OriginHeartRate AggregateOrigin = "provider-heart-rate"
)

// FallbackFingerprintVersion identifies the stable fallback fingerprint wire
// format. Persist this version with the digest if multiple versions coexist.
const FallbackFingerprintVersion = "health-auto-export-fallback-v2"

// ContentHashVersion identifies canonical hashes using exact Decimal values.
const ContentHashVersion = "health-auto-export-content-v4"

// MaxTypeKeyBytes bounds normalized type keys including their digest suffix.
const MaxTypeKeyBytes = 512

// MetricKey is a provider-independent metric identity.
type MetricKey string

const (
	MetricActiveEnergyBurned MetricKey = "active-energy-burned"
	MetricAverageHeartRate   MetricKey = "heart-rate-average"
	MetricAverageSpeed       MetricKey = "speed-average"
	MetricDistance           MetricKey = "distance"
	MetricElevationUp        MetricKey = "elevation-up"
	MetricFlightsClimbed     MetricKey = "flights-climbed"
	MetricHeartRateMinimum   MetricKey = "heart-rate-minimum"
	MetricHumidity           MetricKey = "humidity"
	MetricIntensity          MetricKey = "intensity"
	MetricMaximumHeartRate   MetricKey = "heart-rate-maximum"
	MetricMaximumSpeed       MetricKey = "speed-maximum"
	MetricSpeed              MetricKey = "speed"
	MetricStepCadence        MetricKey = "step-cadence"
	MetricTemperature        MetricKey = "temperature"
	MetricTotalEnergy        MetricKey = "total-energy"
)

type AggregateOrigin string

type WarningCode string

const (
	WarningIncompleteMetric          WarningCode = "incomplete-metric"
	WarningUnexpectedUnit            WarningCode = "unexpected-unit"
	WarningInvalidOptionalRouteValue WarningCode = "invalid-optional-route-value"
)

// WarningField values are a closed set; they never contain provider text.
type WarningField string

const (
	WarningFieldActiveEnergyBurned WarningField = "active-energy-burned"
	WarningFieldAverageHeartRate   WarningField = "heart-rate-average"
	WarningFieldAverageSpeed       WarningField = "speed-average"
	WarningFieldDistance           WarningField = "distance"
	WarningFieldElevationUp        WarningField = "elevation-up"
	WarningFieldFlightsClimbed     WarningField = "flights-climbed"
	WarningFieldHeartRateMinimum   WarningField = "heart-rate-minimum"
	WarningFieldHumidity           WarningField = "humidity"
	WarningFieldIntensity          WarningField = "intensity"
	WarningFieldMaximumHeartRate   WarningField = "heart-rate-maximum"
	WarningFieldMaximumSpeed       WarningField = "speed-maximum"
	WarningFieldSpeed              WarningField = "speed"
	WarningFieldStepCadence        WarningField = "step-cadence"
	WarningFieldTemperature        WarningField = "temperature"
	WarningFieldTotalEnergy        WarningField = "total-energy"
	WarningFieldAltitude           WarningField = "route-altitude"
	WarningFieldCourse             WarningField = "route-course"
	WarningFieldCourseAccuracy     WarningField = "route-course-accuracy"
	WarningFieldHorizontalAccuracy WarningField = "route-horizontal-accuracy"
	WarningFieldRouteSpeed         WarningField = "route-speed"
	WarningFieldSpeedAccuracy      WarningField = "route-speed-accuracy"
	WarningFieldVerticalAccuracy   WarningField = "route-vertical-accuracy"
)

type ErrorCode string

const (
	ErrorInvalidJSON         ErrorCode = "invalid-json"
	ErrorReadFailure         ErrorCode = "read-failure"
	ErrorInputLimit          ErrorCode = "input-limit-exceeded"
	ErrorCollectionLimit     ErrorCode = "collection-limit-exceeded"
	ErrorStringLimit         ErrorCode = "string-limit-exceeded"
	ErrorNestingLimit        ErrorCode = "nesting-limit-exceeded"
	ErrorUnknownValueLimit   ErrorCode = "unknown-value-limit-exceeded"
	ErrorDuplicateKey        ErrorCode = "duplicate-object-key"
	ErrorDuplicateProviderID ErrorCode = "duplicate-provider-id"
	ErrorInvalidLimits       ErrorCode = "invalid-limits"
	ErrorInvalidRoot         ErrorCode = "invalid-root"
	ErrorInvalidData         ErrorCode = "invalid-data"
	ErrorInvalidWorkout      ErrorCode = "invalid-workout"
	ErrorInvalidTimestamp    ErrorCode = "invalid-timestamp"
	ErrorInvalidNumber       ErrorCode = "invalid-number"
	ErrorInvalidRoute        ErrorCode = "invalid-route"
)

// ParseError intentionally exposes only an allowlisted code and safe indexes.
type ParseError struct {
	Code       ErrorCode
	Workout    int
	RoutePoint int
}

func (e *ParseError) Error() string { return string(e.Code) }

// Limits bounds parser input, retained collections, and skipped extensions.
type Limits struct {
	MaxInputBytes             int64
	MaxWorkouts               int
	MaxRoutePoints            int
	MaxAggregates             int
	MaxStringBytes            int
	MaxUnitBytes              int
	MaxUnknownValueBytes      int64
	MaxUnknownCollectionItems int
	MaxNestingDepth           int
	MaxNumericMagnitude       float64
	MaxDecimalMagnitude       Decimal
}

func DefaultLimits() Limits {
	return Limits{
		MaxInputBytes:             64 << 20,
		MaxWorkouts:               10_000,
		MaxRoutePoints:            250_000,
		MaxAggregates:             256,
		MaxStringBytes:            4 << 10,
		MaxUnitBytes:              128,
		MaxUnknownValueBytes:      1 << 20,
		MaxUnknownCollectionItems: 100_000,
		MaxNestingDepth:           32,
		MaxNumericMagnitude:       1e15,
		MaxDecimalMagnitude:       mustDecimal("1000000000000000"),
	}
}

type Document struct{ Workouts []Workout }

type Workout struct {
	// ProviderID is preserved byte-for-byte and is empty when omitted. No trim
	// or UUID interpretation is safe under the current provider contract.
	ProviderID string
	// FallbackSHA256 is populated only without a provider ID. The database must
	// additionally scope it by source.
	FallbackSHA256   [32]byte
	ProviderLabel    string
	TypeKey          string
	Start            time.Time
	End              time.Time
	StartOffsetMins  int
	EndOffsetMins    int
	LocalStartDate   time.Time
	ProviderDuration Decimal
	IsIndoor         *bool
	Location         *string
	Aggregates       []Aggregate
	Route            []RoutePoint
	Warnings         []Warning
	ContentSHA256    [32]byte
}

type Aggregate struct {
	Key    MetricKey
	Qty    Decimal
	Units  string
	Origin AggregateOrigin
}

type RoutePoint struct {
	// Sequence is the zero-based provider array position. Duplicate timestamps
	// are retained and do not affect sequence assignment.
	Sequence            int
	Timestamp           time.Time
	TimestampOffsetMins int
	Latitude            float64
	Longitude           float64
	Altitude            *float64
	Speed               *float64
	Course              *float64
	HorizontalAccuracy  *float64
	VerticalAccuracy    *float64
	SpeedAccuracy       *float64
	CourseAccuracy      *float64
}

type Warning struct {
	Code       WarningCode
	Field      WarningField
	RoutePoint int
}
