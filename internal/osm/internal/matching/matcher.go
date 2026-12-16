package matching

import (
	"context"
	"crypto/tls"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net"
	"sync/atomic"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	maxMatcherObservations = MaxMatcherObservations
	maxCandidatesPerPoint  = MaxMatcherCandidatesPerObservation
	maxCandidateRadiusM    = 250
	maxIncidentNodes       = 256
	maxIncidentEdges       = MaxMatcherIncidentEdges
	maxClipPortionRefs     = 4096
)

// MaxMatcherIncidentEdges bounds one reader reply, not the caller's unique graph.
const MaxMatcherIncidentEdges = 4096

// MaxMatcherObservations bounds the number of observations in one reader request.
const MaxMatcherObservations = 256

// MaxMatcherCandidatesPerObservation bounds complete candidate discovery per point.
const MaxMatcherCandidatesPerObservation = 256

type MatcherObservation struct {
	Longitude    float64
	Latitude     float64
	RadiusMeters float64
}

type MatcherCandidate struct {
	ObservationIndex    int
	SegmentID           uuid.UUID
	RegionID            string
	GenerationID        int64
	SourceWayID         int64
	SourceWayVersion    int
	DerivationVersion   int
	StartGraphNodeID    uuid.UUID
	EndGraphNodeID      uuid.UUID
	LogicalPathID       uuid.UUID
	LocalityRelationID  *int64
	Name                *string
	NormalizedName      *string
	Highway             string
	BroadClass          string
	Tags                json.RawMessage
	MotorForwardAllowed bool
	MotorReverseAllowed bool
	LengthMeters        float64
	DistanceMeters      float64
	Fraction            float64
	ProjectedLongitude  float64
	ProjectedLatitude   float64
	TangentDegrees      *float64
	StartLongitude      float64
	StartLatitude       float64
	EndLongitude        float64
	EndLatitude         float64
}

// MatcherCandidateGroup is complete for one observation or explicitly over-limit.
// An overflow never exposes an incomplete nearest-candidate prefix.
type MatcherCandidateGroup struct {
	Candidates []MatcherCandidate
	Overflow   bool
}

type MatcherIncidentEdge struct {
	RequestedNodeID     uuid.UUID
	SegmentID           uuid.UUID
	RegionID            string
	GenerationID        int64
	SourceWayID         int64
	SourceWayVersion    int
	DerivationVersion   int
	StartGraphNodeID    uuid.UUID
	EndGraphNodeID      uuid.UUID
	LogicalPathID       uuid.UUID
	LocalityRelationID  *int64
	Name                *string
	NormalizedName      *string
	Highway             string
	BroadClass          string
	Tags                json.RawMessage
	MotorForwardAllowed bool
	MotorReverseAllowed bool
	LengthMeters        float64
	StartLongitude      float64
	StartLatitude       float64
	EndLongitude        float64
	EndLatitude         float64
}

type MatcherGeneration struct {
	RegionID              string
	GenerationID          int64
	SourceURL             string
	SourceSHA256          []byte
	SourceHeaderTimestamp *time.Time
	ImporterVersion       int
	DerivationVersion     int
	PromotedAt            time.Time
}

type MatcherUnavailableRegion struct {
	RegionID    string
	DisplayName string
}

type MatcherDirection string

const (
	MatcherForward MatcherDirection = "forward"
	MatcherReverse MatcherDirection = "reverse"
)

// MatcherPortionRef identifies an interval on one exact canonical segment.
// Fractions are an ascending interval on the segment's stored LineString;
// Direction controls the travel order of the returned geometry.
type MatcherPortionRef struct {
	SegmentID          uuid.UUID
	RegionID           string
	GenerationID       int64
	Direction          MatcherDirection
	SourceFromFraction float64
	SourceToFraction   float64
}

type MatcherClippedPortion struct {
	Ordinal            int
	SegmentID          uuid.UUID
	RegionID           string
	GenerationID       int64
	DerivationVersion  int
	LogicalPathID      uuid.UUID
	LocalityRelationID *int64
	SourceWayID        int64
	SourceWayVersion   int
	Direction          MatcherDirection
	SourceFromFraction float64
	SourceToFraction   float64
	GeoJSON            json.RawMessage
	LengthMeters       float64
	Tags               json.RawMessage `json:",omitempty"`
}

type MatcherSegmentRef struct {
	SegmentID    uuid.UUID
	RegionID     string
	GenerationID int64
}

type MatcherSegmentCopy struct {
	Ordinal                 int
	SegmentID               uuid.UUID
	RegionID                string
	GenerationID            int64
	DerivationVersion       int
	LogicalPathID           uuid.UUID
	LocalityRelationID      *int64
	LocalityRelationVersion *int
	LocalityName            *string
	LocalityEnglishName     *string `json:",omitempty"`
	SourceWayID             int64
	SourceWayVersion        int
	SegmentName             *string
	SegmentNormalizedName   *string
	PathName                *string
	PathEnglishName         *string `json:",omitempty"`
	PathNormalizedName      *string
	Highway                 string
	BroadClass              string
	Tags                    json.RawMessage
	GeoJSON                 json.RawMessage
	LengthMeters            float64
}

// MatcherBoundsError reports rejected request shape without retaining input data.
type MatcherBoundsError struct {
	Field string
	Limit int
}

func (e *MatcherBoundsError) Error() string {
	return fmt.Sprintf("OSM matcher %s exceeds its bound of %d", e.Field, e.Limit)
}

// MatcherOverflowError reports a bounded max+1 query without exposing coordinates.
type MatcherOverflowError struct {
	Operation        string
	Limit            int
	ObservationIndex *int
}

func (e *MatcherOverflowError) Error() string {
	if e.ObservationIndex != nil {
		return fmt.Sprintf("OSM matcher %s overflow for observation %d (limit %d)", e.Operation, *e.ObservationIndex, e.Limit)
	}
	return fmt.Sprintf("OSM matcher %s overflow (limit %d)", e.Operation, e.Limit)
}

type MatcherSnapshot struct {
	tx                 pgx.Tx
	ownedConn          *pgx.Conn
	physicalClosed     atomic.Bool
	closed             bool
	allowedRegions     []string
	allowedGenerations []int64
}

var ErrMatcherGenerationChanged = errors.New("OSM matcher generation changed")
var ErrMatcherReplicaNotReady = errors.New("OSM matcher replica is not ready")

func BeginMatcherSnapshotForGenerations(ctx context.Context, pool *pgxpool.Pool, targets []MatcherGeneration) (*MatcherSnapshot, error) {
	return BeginMatcherSnapshotForGenerationsOnReader(ctx, pool, targets, false)
}

// BeginMatcherSnapshotForGenerationsOnReader distinguishes replica lag from
// supersession. Generation IDs increase with normal promotions; automatic
// numeric rollback detection is unsupported. Reconciliation must update targets
// from authoritative current generations when an older generation is promoted.
func BeginMatcherSnapshotForGenerationsOnReader(ctx context.Context, pool *pgxpool.Pool, targets []MatcherGeneration, useReadReplicasOnly bool) (*MatcherSnapshot, error) {
	if len(targets) == 0 || len(targets) > 256 {
		return nil, &MatcherBoundsError{Field: "target generations", Limit: 256}
	}
	snapshot, err := BeginMatcherSnapshot(ctx, pool)
	if err != nil {
		return nil, err
	}
	return validateMatcherSnapshot(ctx, snapshot, targets, useReadReplicasOnly)
}

// BeginMatcherSnapshotOnConnection transfers connection ownership only on success.
// The caller must close conn on failure. Even non-standby readers wait for lagging
// heads rather than treating them as genuine generation supersession.
func BeginMatcherSnapshotOnConnection(ctx context.Context, conn *pgx.Conn, targets []MatcherGeneration, requireStandby bool) (*MatcherSnapshot, error) {
	if len(targets) == 0 || len(targets) > 256 {
		return nil, &MatcherBoundsError{Field: "target generations", Limit: 256}
	}
	if conn == nil || conn.IsClosed() {
		return nil, errors.New("OSM database is unavailable")
	}
	if requireStandby {
		roleCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
		result := conn.PgConn().ExecParams(roleCtx, "SELECT pg_catalog.pg_is_in_recovery()", nil, nil, nil, nil).Read()
		roleErr := roleCtx.Err()
		cancel()
		if result.Err != nil {
			var state interface{ SQLState() string }
			if errors.As(result.Err, &state) && (state.SQLState() == "42501" || state.SQLState() == "28P01") {
				return nil, &pgconn.PgError{Code: state.SQLState(), Message: "OSM reader role check denied"}
			}
			if roleErr != nil {
				return nil, roleErr
			}
			var network net.Error
			if errors.As(result.Err, &network) || errors.Is(result.Err, io.EOF) || errors.Is(result.Err, pgconn.ErrConnClosed) {
				return nil, ErrMatcherReplicaNotReady
			}
			return nil, errors.New("OSM reader role check failed")
		}
		if len(result.Rows) != 1 || len(result.Rows[0]) != 1 || string(result.Rows[0][0]) != "t" {
			return nil, ErrMatcherReplicaNotReady
		}
	}
	tx, err := conn.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return nil, err
	}
	snapshot, err := validateMatcherSnapshot(ctx, &MatcherSnapshot{tx: tx}, targets, true)
	if err != nil {
		return nil, err
	}
	snapshot.ownedConn = conn
	return snapshot, nil
}

func validateMatcherSnapshot(ctx context.Context, snapshot *MatcherSnapshot, targets []MatcherGeneration, useReadReplicasOnly bool) (*MatcherSnapshot, error) {
	seen := make(map[string]struct{}, len(targets))
	for _, target := range targets {
		if target.RegionID == "" || target.GenerationID <= 0 {
			closeMatcherSnapshot(ctx, snapshot)
			return nil, &MatcherBoundsError{Field: "target generation provenance", Limit: 256}
		}
		if _, duplicate := seen[target.RegionID]; duplicate {
			closeMatcherSnapshot(ctx, snapshot)
			return nil, &MatcherBoundsError{Field: "unique target regions", Limit: 256}
		}
		seen[target.RegionID] = struct{}{}
		snapshot.allowedRegions = append(snapshot.allowedRegions, target.RegionID)
		snapshot.allowedGenerations = append(snapshot.allowedGenerations, target.GenerationID)
	}
	if useReadReplicasOnly {
		// Check heads before decoding metadata: a missing target is lag even
		// when metadata on the older replica is not yet complete.
		rows, err := snapshot.tx.Query(ctx, `SELECT region_id,id FROM osm_catalog.generations WHERE state='active'`)
		if err != nil {
			closeMatcherSnapshot(ctx, snapshot)
			return nil, err
		}
		active := make(map[string]int64)
		for rows.Next() {
			var region string
			var generation int64
			if err = rows.Scan(&region, &generation); err != nil {
				break
			}
			active[region] = generation
		}
		rows.Close()
		if err == nil {
			err = rows.Err()
		}
		if err == nil {
			err = classifyMatcherGenerations(targets, active, true)
		}
		if err != nil {
			if errors.Is(err, ErrMatcherReplicaNotReady) {
				snapshot.closed = true
				discardReplicaSnapshot(ctx, snapshot.tx)
			} else {
				closeMatcherSnapshot(ctx, snapshot)
			}
			return nil, err
		}
	}
	active, err := snapshot.Generations(ctx)
	if err != nil {
		closeMatcherSnapshot(ctx, snapshot)
		return nil, err
	}
	activeByRegion := make(map[string]int64, len(active))
	for _, generation := range active {
		activeByRegion[generation.RegionID] = generation.GenerationID
	}
	if err := classifyMatcherGenerations(targets, activeByRegion, useReadReplicasOnly); err != nil {
		if errors.Is(err, ErrMatcherReplicaNotReady) {
			snapshot.closed = true
			discardReplicaSnapshot(ctx, snapshot.tx)
		} else {
			closeMatcherSnapshot(ctx, snapshot)
		}
		return nil, err
	}
	return snapshot, nil
}

func classifyMatcherGenerations(targets []MatcherGeneration, active map[string]int64, replicasOnly bool) error {
	changed := false
	for _, target := range targets {
		actual := active[target.RegionID]
		// In a mixed snapshot, wait until every target is visible before
		// allowing a terminal supersession decision.
		if replicasOnly && actual < target.GenerationID {
			return ErrMatcherReplicaNotReady
		}
		changed = changed || actual != target.GenerationID
	}
	if changed {
		return ErrMatcherGenerationChanged
	}
	return nil
}

func closeMatcherSnapshot(ctx context.Context, snapshot *MatcherSnapshot) {
	closeCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
	defer cancel()
	_ = snapshot.Close(closeCtx)
}

// discardReplicaSnapshot requires a still-held transaction. Close its physical
// connection before rollback releases it, so a lagged LIFO idle connection cannot
// starve other replicas or be handed to another route during cleanup. This renews
// the connection on a later acquisition; it does not blacklist a backend.
func discardReplicaSnapshot(ctx context.Context, tx pgx.Tx) {
	closeCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
	defer cancel()
	_ = tx.Conn().Close(closeCtx)
	_ = tx.Rollback(closeCtx)
}

func BeginMatcherSnapshot(ctx context.Context, pool *pgxpool.Pool) (*MatcherSnapshot, error) {
	if pool == nil {
		return nil, errors.New("OSM database is unavailable")
	}
	tx, err := pool.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return nil, fmt.Errorf("begin OSM matcher snapshot: %w", err)
	}
	return &MatcherSnapshot{tx: tx}, nil
}

func (s *MatcherSnapshot) Commit(ctx context.Context) error {
	if s == nil || s.tx == nil || s.closed {
		return pgx.ErrTxClosed
	}
	s.closed = true
	if err := s.tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit OSM matcher snapshot: %w", err)
	}
	return nil
}

func (s *MatcherSnapshot) Rollback(ctx context.Context) error {
	if s == nil || s.tx == nil || s.closed {
		return pgx.ErrTxClosed
	}
	s.closed = true
	if err := s.tx.Rollback(ctx); err != nil {
		return fmt.Errorf("roll back OSM matcher snapshot: %w", err)
	}
	return nil
}

// Close rolls back an uncommitted snapshot and is safe to defer.
func (s *MatcherSnapshot) Close(ctx context.Context) error {
	if s == nil {
		return nil
	}
	if s.ownedConn != nil {
		closeCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
		defer cancel()
		var err error
		if s.tx != nil && !s.closed {
			err = s.Rollback(closeCtx)
		}
		closeErr := s.ownedConn.Close(closeCtx)
		// pgx may already be logically closed while its asynchronous cancel
		// cleanup still owns an open socket. Confirm physical closure here.
		socket := s.ownedConn.PgConn().Conn()
		if secured, ok := socket.(*tls.Conn); ok {
			socket = secured.NetConn()
		}
		socketErr := socket.Close()
		if errors.Is(socketErr, net.ErrClosed) {
			socketErr = nil
		}
		if socketErr == nil {
			s.physicalClosed.Store(true)
		}
		if socketErr != nil || closeErr != nil {
			closeErr = errors.New("close OSM matcher connection failed")
		}
		if errors.Is(err, pgx.ErrTxClosed) {
			err = nil
		} else if err != nil {
			err = errors.New("roll back OSM matcher snapshot failed")
		}
		return errors.Join(err, closeErr)
	}
	if s.tx == nil || s.closed {
		return nil
	}
	err := s.Rollback(ctx)
	if errors.Is(err, pgx.ErrTxClosed) {
		return nil
	}
	return err
}

// PhysicalConnectionClosed confirms dedicated socket closure, not merely pgx's
// logical IsClosed state. Nil and legacy pooled snapshots report false because
// they cannot establish dedicated physical-connection ownership and closure.
func (s *MatcherSnapshot) PhysicalConnectionClosed() bool {
	if s == nil || s.ownedConn == nil {
		return false
	}
	socket := s.ownedConn.PgConn().Conn()
	if secured, ok := socket.(*tls.Conn); ok {
		socket = secured.NetConn()
	}
	if tracked, ok := socket.(interface{ PhysicalConnectionClosed() bool }); ok {
		return tracked.PhysicalConnectionClosed()
	}
	return s.physicalClosed.Load()
}

const matcherCandidatesSQL = `
WITH allowed AS (
    SELECT region_id,generation_id FROM unnest($5::text[],$6::bigint[]) input(region_id,generation_id)
), observations AS (
    SELECT ordinal::integer-1 AS observation_index,
           ST_SetSRID(ST_MakePoint(longitude,latitude),4326) AS location,
           radius_m
    FROM unnest($1::double precision[],$2::double precision[],$3::double precision[])
         WITH ORDINALITY AS input(longitude,latitude,radius_m,ordinal)
)
SELECT observation.observation_index,candidate.segment_id,candidate.region_id,
       candidate.generation_id,candidate.source_way_id,candidate.source_way_version,
       candidate.derivation_version,candidate.start_graph_node_id,candidate.end_graph_node_id,
       candidate.logical_path_id,candidate.locality_relation_id,candidate.name,candidate.normalized_name,
       candidate.highway,candidate.broad_class,candidate.tags,
       candidate.motor_forward_allowed,candidate.motor_reverse_allowed,candidate.length_m,
       candidate.distance_m,candidate.fraction,ST_X(candidate.projected),ST_Y(candidate.projected),
       degrees(ST_Azimuth(
           ST_LineInterpolatePoint(candidate.geom,greatest(0,candidate.fraction-least(0.01,1/greatest(candidate.length_m,1)))),
           ST_LineInterpolatePoint(candidate.geom,least(1,candidate.fraction+least(0.01,1/greatest(candidate.length_m,1))))
        )) AS tangent_degrees,
       ST_X(ST_StartPoint(candidate.geom)),ST_Y(ST_StartPoint(candidate.geom)),
       ST_X(ST_EndPoint(candidate.geom)),ST_Y(ST_EndPoint(candidate.geom))
FROM observations observation
CROSS JOIN LATERAL (
    SELECT located.*,ST_LineInterpolatePoint(located.geom,located.fraction) AS projected
    FROM (
        SELECT segment.*,
               ST_Distance(segment.geom::geography,observation.location::geography) AS distance_m,
               ST_LineLocatePoint(segment.geom,observation.location) AS fraction
        FROM osm_canonical.path_segments segment
        WHERE ST_DWithin(segment.geom::geography,observation.location::geography,observation.radius_m)
          AND (COALESCE(cardinality($5::text[]),0)=0 OR EXISTS (SELECT 1 FROM allowed
              WHERE allowed.region_id=segment.region_id AND allowed.generation_id=segment.generation_id))
          AND NOT EXISTS (
              SELECT 1 FROM osm_canonical.ways preferred_way
              WHERE preferred_way.way_id=segment.source_way_id
                AND (COALESCE(cardinality($5::text[]),0)=0 OR EXISTS (SELECT 1 FROM allowed
                    WHERE allowed.region_id=preferred_way.region_id AND allowed.generation_id=preferred_way.generation_id))
                AND (preferred_way.version,preferred_way.generation_id,preferred_way.region_id)
                    > (segment.source_way_version,segment.generation_id,segment.region_id)
          )
          AND NOT EXISTS (
              SELECT 1 FROM osm_canonical.path_segments preferred_segment
              WHERE preferred_segment.segment_id=segment.segment_id
                AND (COALESCE(cardinality($5::text[]),0)=0 OR EXISTS (SELECT 1 FROM allowed
                    WHERE allowed.region_id=preferred_segment.region_id AND allowed.generation_id=preferred_segment.generation_id))
                AND (preferred_segment.generation_id,preferred_segment.region_id)
                    > (segment.generation_id,segment.region_id)
          )
        ORDER BY distance_m,segment.segment_id,segment.generation_id DESC,segment.region_id DESC
        LIMIT $4
    ) located
) candidate
ORDER BY observation.observation_index,candidate.distance_m,candidate.segment_id,
         candidate.generation_id DESC,candidate.region_id DESC`

func (s *MatcherSnapshot) Candidates(ctx context.Context, observations []MatcherObservation, maxPerObservation int) ([]MatcherCandidate, error) {
	groups, err := s.CandidateGroups(ctx, observations, maxPerObservation)
	if err != nil {
		return nil, err
	}
	result := make([]MatcherCandidate, 0)
	for index, group := range groups {
		if group.Overflow {
			return nil, &MatcherOverflowError{Operation: "candidates", Limit: maxPerObservation, ObservationIndex: &index}
		}
		result = append(result, group.Candidates...)
	}
	return result, nil
}

// CandidateGroups retains complete per-point outcomes from the same bounded SQL
// reply. Every row must finish successfully before any outcome can be cached.
func (s *MatcherSnapshot) CandidateGroups(ctx context.Context, observations []MatcherObservation, maxPerObservation int) ([]MatcherCandidateGroup, error) {
	if err := ValidateMatcherCandidateRequest(observations, maxPerObservation); err != nil {
		return nil, err
	}
	longitudes := make([]float64, len(observations))
	latitudes := make([]float64, len(observations))
	radii := make([]float64, len(observations))
	for i, observation := range observations {
		longitudes[i], latitudes[i], radii[i] = observation.Longitude, observation.Latitude, observation.RadiusMeters
	}
	if len(longitudes) != len(latitudes) || len(longitudes) != len(radii) {
		return nil, &MatcherBoundsError{Field: "observation array lengths", Limit: maxMatcherObservations}
	}
	return s.readCandidateGroups(ctx, observations, maxPerObservation, longitudes, latitudes, radii)
}

// ValidateMatcherCandidateRequest also protects cache hits from masking invalid
// unknown points when a different point already has a cached overflow outcome.
func ValidateMatcherCandidateRequest(observations []MatcherObservation, maxPerObservation int) error {
	if len(observations) == 0 || len(observations) > maxMatcherObservations {
		return &MatcherBoundsError{Field: "observation count", Limit: maxMatcherObservations}
	}
	if maxPerObservation < 1 || maxPerObservation > maxCandidatesPerPoint {
		return &MatcherBoundsError{Field: "candidate limit", Limit: maxCandidatesPerPoint}
	}
	for _, observation := range observations {
		if !finite(observation.Longitude) || observation.Longitude < -180 || observation.Longitude > 180 ||
			!finite(observation.Latitude) || observation.Latitude < -90 || observation.Latitude > 90 {
			return &MatcherBoundsError{Field: "coordinates", Limit: maxMatcherObservations}
		}
		if !finite(observation.RadiusMeters) || observation.RadiusMeters <= 0 || observation.RadiusMeters > maxCandidateRadiusM {
			return &MatcherBoundsError{Field: "radius meters", Limit: maxCandidateRadiusM}
		}
	}
	return nil
}

func (s *MatcherSnapshot) readCandidateGroups(ctx context.Context, observations []MatcherObservation, maxPerObservation int, longitudes, latitudes, radii []float64) ([]MatcherCandidateGroup, error) {
	if err := s.queryable(); err != nil {
		return nil, err
	}
	rows, err := s.tx.Query(ctx, matcherCandidatesBatchSQL, longitudes, latitudes, radii, maxPerObservation+1,
		s.allowedRegions, s.allowedGenerations)
	if err != nil {
		return nil, fmt.Errorf("query OSM matcher candidates: %w", err)
	}
	defer rows.Close()
	result := make([]MatcherCandidateGroup, len(observations))
	counts := make([]int, len(observations))
	for rows.Next() {
		var candidate MatcherCandidate
		if err := rows.Scan(
			&candidate.ObservationIndex, &candidate.SegmentID, &candidate.RegionID,
			&candidate.GenerationID, &candidate.SourceWayID, &candidate.SourceWayVersion,
			&candidate.DerivationVersion, &candidate.StartGraphNodeID, &candidate.EndGraphNodeID,
			&candidate.LogicalPathID, &candidate.LocalityRelationID, &candidate.Name, &candidate.NormalizedName,
			&candidate.Highway, &candidate.BroadClass, &candidate.Tags,
			&candidate.MotorForwardAllowed, &candidate.MotorReverseAllowed, &candidate.LengthMeters,
			&candidate.DistanceMeters, &candidate.Fraction, &candidate.ProjectedLongitude,
			&candidate.ProjectedLatitude, &candidate.TangentDegrees,
			&candidate.StartLongitude, &candidate.StartLatitude, &candidate.EndLongitude, &candidate.EndLatitude,
		); err != nil {
			return nil, fmt.Errorf("scan OSM matcher candidate: %w", err)
		}
		if candidate.ObservationIndex < 0 || candidate.ObservationIndex >= len(counts) {
			return nil, errors.New("OSM matcher candidate query returned an invalid observation index")
		}
		counts[candidate.ObservationIndex]++
		if counts[candidate.ObservationIndex] > maxPerObservation+1 {
			return nil, errors.New("OSM matcher candidate query exceeded its per-observation reply bound")
		}
		if counts[candidate.ObservationIndex] > maxPerObservation {
			result[candidate.ObservationIndex] = MatcherCandidateGroup{Overflow: true}
			continue
		}
		result[candidate.ObservationIndex].Candidates = append(result[candidate.ObservationIndex].Candidates, candidate)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("read OSM matcher candidates: %w", err)
	}
	return result, nil
}

const matcherIncidentEdgesSQL = `
WITH allowed AS (
    SELECT region_id,generation_id FROM unnest($3::text[],$4::bigint[]) input(region_id,generation_id)
), requested_nodes AS (
    SELECT node_id,ordinal::integer FROM unnest($1::uuid[]) WITH ORDINALITY input(node_id,ordinal)
), incident_key AS (
    SELECT node.ordinal,node.node_id AS requested_node_id,
           segment.region_id,segment.generation_id,segment.segment_id
    FROM requested_nodes node
    JOIN osm_canonical.path_segments segment ON segment.start_graph_node_id=node.node_id
     AND (COALESCE(cardinality($3::text[]),0)=0 OR EXISTS (SELECT 1 FROM allowed
         WHERE allowed.region_id=segment.region_id AND allowed.generation_id=segment.generation_id))
    UNION
    SELECT node.ordinal,node.node_id AS requested_node_id,
           segment.region_id,segment.generation_id,segment.segment_id
    FROM requested_nodes node
    JOIN osm_canonical.path_segments segment ON segment.end_graph_node_id=node.node_id
     AND (COALESCE(cardinality($3::text[]),0)=0 OR EXISTS (SELECT 1 FROM allowed
         WHERE allowed.region_id=segment.region_id AND allowed.generation_id=segment.generation_id))
)
SELECT key.requested_node_id,segment.segment_id,segment.region_id,segment.generation_id,
       segment.source_way_id,segment.source_way_version,segment.derivation_version,
       segment.start_graph_node_id,segment.end_graph_node_id,segment.logical_path_id,
       segment.locality_relation_id,segment.name,segment.normalized_name,segment.highway,
       segment.broad_class,segment.tags,segment.motor_forward_allowed,
       segment.motor_reverse_allowed,segment.length_m,
       ST_X(ST_StartPoint(segment.geom)),ST_Y(ST_StartPoint(segment.geom)),
       ST_X(ST_EndPoint(segment.geom)),ST_Y(ST_EndPoint(segment.geom))
FROM incident_key key
JOIN osm_canonical.path_segments segment
  ON segment.region_id=key.region_id AND segment.generation_id=key.generation_id
 AND segment.segment_id=key.segment_id
WHERE NOT EXISTS (
    SELECT 1 FROM osm_canonical.ways preferred_way
    WHERE preferred_way.way_id=segment.source_way_id
       AND (COALESCE(cardinality($3::text[]),0)=0 OR EXISTS (SELECT 1 FROM allowed
          WHERE allowed.region_id=preferred_way.region_id AND allowed.generation_id=preferred_way.generation_id))
      AND (preferred_way.version,preferred_way.generation_id,preferred_way.region_id)
          > (segment.source_way_version,segment.generation_id,segment.region_id)
)
AND NOT EXISTS (
    SELECT 1 FROM osm_canonical.path_segments preferred_segment
    WHERE preferred_segment.segment_id=segment.segment_id
       AND (COALESCE(cardinality($3::text[]),0)=0 OR EXISTS (SELECT 1 FROM allowed
          WHERE allowed.region_id=preferred_segment.region_id AND allowed.generation_id=preferred_segment.generation_id))
      AND (preferred_segment.generation_id,preferred_segment.region_id)
          > (segment.generation_id,segment.region_id)
)
ORDER BY key.ordinal,segment.segment_id,segment.generation_id DESC,segment.region_id DESC
LIMIT $2`

func (s *MatcherSnapshot) IncidentEdges(ctx context.Context, nodeIDs []uuid.UUID, maxEdges int) ([]MatcherIncidentEdge, error) {
	if len(nodeIDs) == 0 || len(nodeIDs) > maxIncidentNodes {
		return nil, &MatcherBoundsError{Field: "incident node count", Limit: maxIncidentNodes}
	}
	if maxEdges < 1 || maxEdges > maxIncidentEdges {
		return nil, &MatcherBoundsError{Field: "incident edge limit", Limit: maxIncidentEdges}
	}
	for _, nodeID := range nodeIDs {
		if nodeID == uuid.Nil {
			return nil, &MatcherBoundsError{Field: "incident node IDs", Limit: maxIncidentNodes}
		}
	}
	if err := s.queryable(); err != nil {
		return nil, err
	}
	rows, err := s.tx.Query(ctx, matcherIncidentEdgesSQL, nodeIDs, maxEdges+1, s.allowedRegions, s.allowedGenerations)
	if err != nil {
		return nil, fmt.Errorf("query OSM matcher incident edges: %w", err)
	}
	defer rows.Close()
	result := make([]MatcherIncidentEdge, 0, maxEdges)
	for rows.Next() {
		if len(result) == maxEdges {
			return nil, &MatcherOverflowError{Operation: "incident edges", Limit: maxEdges}
		}
		var edge MatcherIncidentEdge
		if err := rows.Scan(
			&edge.RequestedNodeID, &edge.SegmentID, &edge.RegionID, &edge.GenerationID,
			&edge.SourceWayID, &edge.SourceWayVersion, &edge.DerivationVersion,
			&edge.StartGraphNodeID, &edge.EndGraphNodeID, &edge.LogicalPathID,
			&edge.LocalityRelationID, &edge.Name, &edge.NormalizedName,
			&edge.Highway, &edge.BroadClass, &edge.Tags, &edge.MotorForwardAllowed,
			&edge.MotorReverseAllowed, &edge.LengthMeters,
			&edge.StartLongitude, &edge.StartLatitude, &edge.EndLongitude, &edge.EndLatitude,
		); err != nil {
			return nil, fmt.Errorf("scan OSM matcher incident edge: %w", err)
		}
		result = append(result, edge)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("read OSM matcher incident edges: %w", err)
	}
	return result, nil
}

const matcherClipPortionsSQL = `
WITH requested AS (
    SELECT ordinal::integer-1 AS ordinal,region_id,generation_id,segment_id,
           source_from_fraction,source_to_fraction,forward
    FROM unnest($1::text[],$2::bigint[],$3::uuid[],$4::double precision[],
                $5::double precision[],$6::boolean[])
         WITH ORDINALITY AS input(region_id,generation_id,segment_id,
                                  source_from_fraction,source_to_fraction,forward,ordinal)
), clipped AS (
    SELECT requested.ordinal,segment.segment_id,segment.region_id,segment.generation_id,
           segment.derivation_version,segment.logical_path_id,segment.locality_relation_id,
            segment.source_way_id,segment.source_way_version,segment.tags,requested.forward,
           requested.source_from_fraction,requested.source_to_fraction,
           CASE WHEN requested.forward THEN
               ST_LineSubstring(segment.geom,requested.source_from_fraction,requested.source_to_fraction)
           ELSE ST_Reverse(
               ST_LineSubstring(segment.geom,requested.source_from_fraction,requested.source_to_fraction)
           ) END AS geom
    FROM requested
    JOIN osm_canonical.path_segments segment
      ON segment.region_id=requested.region_id
     AND segment.generation_id=requested.generation_id
     AND segment.segment_id=requested.segment_id
)
SELECT ordinal,segment_id,region_id,generation_id,derivation_version,logical_path_id,
       locality_relation_id,source_way_id,source_way_version,forward,
       source_from_fraction,source_to_fraction,ST_AsGeoJSON(geom)::jsonb,
        ST_Length(geom::geography),tags
FROM clipped
ORDER BY ordinal
LIMIT $7`

// ClipPortions returns exact geometry from the snapshot without persisting it.
func (s *MatcherSnapshot) ClipPortions(ctx context.Context, refs []MatcherPortionRef) ([]MatcherClippedPortion, error) {
	if len(refs) == 0 || len(refs) > maxClipPortionRefs {
		return nil, &MatcherBoundsError{Field: "clip portion reference count", Limit: maxClipPortionRefs}
	}
	regions := make([]string, len(refs))
	generations := make([]int64, len(refs))
	segments := make([]uuid.UUID, len(refs))
	fromFractions := make([]float64, len(refs))
	toFractions := make([]float64, len(refs))
	forward := make([]bool, len(refs))
	seenRefs := make(map[MatcherPortionRef]struct{}, len(refs))
	for i, ref := range refs {
		if ref.SegmentID == uuid.Nil || ref.RegionID == "" || ref.GenerationID <= 0 {
			return nil, &MatcherBoundsError{Field: "clip portion provenance", Limit: maxClipPortionRefs}
		}
		if !finite(ref.SourceFromFraction) || !finite(ref.SourceToFraction) ||
			ref.SourceFromFraction < 0 || ref.SourceToFraction > 1 ||
			ref.SourceFromFraction >= ref.SourceToFraction {
			return nil, &MatcherBoundsError{Field: "clip portion fractions", Limit: maxClipPortionRefs}
		}
		if ref.Direction != MatcherForward && ref.Direction != MatcherReverse {
			return nil, &MatcherBoundsError{Field: "clip portion direction", Limit: maxClipPortionRefs}
		}
		if _, duplicate := seenRefs[ref]; duplicate {
			return nil, &MatcherBoundsError{Field: "unique clip portion references", Limit: maxClipPortionRefs}
		}
		seenRefs[ref] = struct{}{}
		regions[i], generations[i], segments[i] = ref.RegionID, ref.GenerationID, ref.SegmentID
		fromFractions[i], toFractions[i] = ref.SourceFromFraction, ref.SourceToFraction
		forward[i] = ref.Direction == MatcherForward
	}
	if err := s.queryable(); err != nil {
		return nil, err
	}
	rows, err := s.tx.Query(ctx, matcherClipPortionsSQL, regions, generations, segments,
		fromFractions, toFractions, forward, len(refs)+1)
	if err != nil {
		return nil, fmt.Errorf("query OSM matcher clipped portions: %w", err)
	}
	defer rows.Close()
	result := make([]MatcherClippedPortion, 0, len(refs))
	seenOrdinals := make([]bool, len(refs))
	for rows.Next() {
		if len(result) == len(refs) {
			return nil, &MatcherOverflowError{Operation: "clipped portions", Limit: maxClipPortionRefs}
		}
		var portion MatcherClippedPortion
		var isForward bool
		if err := rows.Scan(
			&portion.Ordinal, &portion.SegmentID, &portion.RegionID, &portion.GenerationID,
			&portion.DerivationVersion, &portion.LogicalPathID, &portion.LocalityRelationID,
			&portion.SourceWayID, &portion.SourceWayVersion, &isForward,
			&portion.SourceFromFraction, &portion.SourceToFraction, &portion.GeoJSON,
			&portion.LengthMeters,
			&portion.Tags,
		); err != nil {
			return nil, fmt.Errorf("scan OSM matcher clipped portion: %w", err)
		}
		if portion.Ordinal < 0 || portion.Ordinal >= len(refs) || seenOrdinals[portion.Ordinal] {
			return nil, errors.New("OSM matcher clipped portion query returned a duplicate or invalid reference")
		}
		seenOrdinals[portion.Ordinal] = true
		portion.Direction = MatcherReverse
		if isForward {
			portion.Direction = MatcherForward
		}
		result = append(result, portion)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("read OSM matcher clipped portions: %w", err)
	}
	if len(result) != len(refs) {
		return nil, errors.New("OSM matcher clipped portion query returned an absent reference")
	}
	return result, nil
}

const matcherCopySegmentsSQL = `
WITH requested AS (
    SELECT ordinal::integer-1 AS ordinal,region_id,generation_id,segment_id
    FROM unnest($1::text[],$2::bigint[],$3::uuid[])
         WITH ORDINALITY AS input(region_id,generation_id,segment_id,ordinal)
), logical_keys AS MATERIALIZED (
    SELECT DISTINCT segment.logical_path_id
    FROM requested
    JOIN osm_canonical.path_segments segment
      ON segment.region_id=requested.region_id AND segment.generation_id=requested.generation_id
     AND segment.segment_id=requested.segment_id
), path_labels AS MATERIALIZED (
    SELECT key.logical_path_id,label.name,label.normalized_name,label.english_name
    FROM logical_keys key
    LEFT JOIN LATERAL (
        SELECT min(member.name) AS name,min(member.normalized_name) AS normalized_name,
          min(NULLIF(btrim(member.tags->>'name:en'),'')) AS english_name
        FROM osm_active.path_segments member
        WHERE member.logical_path_id=key.logical_path_id
    ) label ON true
)
SELECT requested.ordinal,segment.segment_id,segment.region_id,segment.generation_id,
       segment.derivation_version,segment.logical_path_id,segment.locality_relation_id,
        locality.relation_version,locality.name,NULLIF(btrim(locality.tags->>'name:en'),''),segment.source_way_id,segment.source_way_version,
	       COALESCE(segment.name,segment.tags->>'workouts:education_name'),
	       COALESCE(segment.normalized_name,segment.tags->>'workouts:education_normalized_name'),
	       COALESCE(path.name,segment.tags->>'workouts:education_name'),
	       COALESCE(path.english_name,CASE WHEN path.name IS NULL THEN segment.tags->>'workouts:education_name_en' END),
	       COALESCE(path.normalized_name,segment.tags->>'workouts:education_normalized_name'),
       segment.highway,segment.broad_class,segment.tags,ST_AsGeoJSON(segment.geom)::jsonb,segment.length_m
FROM requested
JOIN osm_canonical.path_segments segment
  ON segment.region_id=requested.region_id AND segment.generation_id=requested.generation_id
 AND segment.segment_id=requested.segment_id
LEFT JOIN osm_canonical.localities locality
  ON locality.region_id=segment.region_id AND locality.generation_id=segment.generation_id
 AND locality.relation_id=segment.locality_relation_id
LEFT JOIN path_labels path ON path.logical_path_id=segment.logical_path_id
ORDER BY requested.ordinal
LIMIT $4`

func (s *MatcherSnapshot) CopySegments(ctx context.Context, refs []MatcherSegmentRef) ([]MatcherSegmentCopy, error) {
	if len(refs) == 0 || len(refs) > maxClipPortionRefs {
		return nil, &MatcherBoundsError{Field: "segment copy reference count", Limit: maxClipPortionRefs}
	}
	regions := make([]string, len(refs))
	generations := make([]int64, len(refs))
	segments := make([]uuid.UUID, len(refs))
	seen := make(map[MatcherSegmentRef]struct{}, len(refs))
	for i, ref := range refs {
		if ref.SegmentID == uuid.Nil || ref.RegionID == "" || ref.GenerationID <= 0 {
			return nil, &MatcherBoundsError{Field: "segment copy provenance", Limit: maxClipPortionRefs}
		}
		if _, duplicate := seen[ref]; duplicate {
			return nil, &MatcherBoundsError{Field: "unique segment copy references", Limit: maxClipPortionRefs}
		}
		seen[ref] = struct{}{}
		regions[i], generations[i], segments[i] = ref.RegionID, ref.GenerationID, ref.SegmentID
	}
	if err := s.queryable(); err != nil {
		return nil, err
	}
	rows, err := s.tx.Query(ctx, matcherCopySegmentsSQL, regions, generations, segments, len(refs)+1)
	if err != nil {
		return nil, fmt.Errorf("query OSM matcher segment copies: %w", err)
	}
	defer rows.Close()
	result := make([]MatcherSegmentCopy, 0, len(refs))
	for rows.Next() {
		if len(result) == len(refs) {
			return nil, &MatcherOverflowError{Operation: "segment copy", Limit: len(refs)}
		}
		var item MatcherSegmentCopy
		if err := rows.Scan(&item.Ordinal, &item.SegmentID, &item.RegionID, &item.GenerationID,
			&item.DerivationVersion, &item.LogicalPathID, &item.LocalityRelationID,
			&item.LocalityRelationVersion, &item.LocalityName, &item.LocalityEnglishName, &item.SourceWayID, &item.SourceWayVersion,
			&item.SegmentName, &item.SegmentNormalizedName, &item.PathName, &item.PathEnglishName, &item.PathNormalizedName,
			&item.Highway, &item.BroadClass, &item.Tags, &item.GeoJSON, &item.LengthMeters); err != nil {
			return nil, fmt.Errorf("scan OSM matcher segment copy: %w", err)
		}
		result = append(result, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("read OSM matcher segment copies: %w", err)
	}
	return result, nil
}

func (s *MatcherSnapshot) Generations(ctx context.Context) ([]MatcherGeneration, error) {
	if err := s.queryable(); err != nil {
		return nil, err
	}
	rows, err := s.tx.Query(ctx, `
		SELECT region_id,id,source_url,source_sha256,source_header_timestamp,
		       importer_version,derivation_version,promoted_at
		FROM osm_catalog.generations WHERE state='active' ORDER BY region_id,id`)
	if err != nil {
		return nil, fmt.Errorf("query OSM matcher generations: %w", err)
	}
	defer rows.Close()
	var result []MatcherGeneration
	for rows.Next() {
		var generation MatcherGeneration
		var sourceSHA *string
		if err := rows.Scan(
			&generation.RegionID, &generation.GenerationID, &generation.SourceURL,
			&sourceSHA, &generation.SourceHeaderTimestamp,
			&generation.ImporterVersion, &generation.DerivationVersion, &generation.PromotedAt,
		); err != nil {
			return nil, fmt.Errorf("scan OSM matcher generation: %w", err)
		}
		if sourceSHA == nil {
			return nil, errors.New("OSM matcher generation source digest is unavailable")
		}
		generation.SourceSHA256, err = hex.DecodeString(*sourceSHA)
		if err != nil || len(generation.SourceSHA256) != 32 {
			return nil, errors.New("OSM matcher generation source digest is invalid")
		}
		result = append(result, generation)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("read OSM matcher generations: %w", err)
	}
	return result, nil
}

func (s *MatcherSnapshot) UnavailableRegions(ctx context.Context, observations []MatcherObservation) ([]MatcherUnavailableRegion, error) {
	if err := s.queryable(); err != nil {
		return nil, err
	}
	if len(observations) == 0 {
		return []MatcherUnavailableRegion{}, nil
	}
	longitudes, latitudes := make([]float64, len(observations)), make([]float64, len(observations))
	for i, observation := range observations {
		longitudes[i], latitudes[i] = observation.Longitude, observation.Latitude
	}
	rows, err := s.tx.Query(ctx, `
		WITH route_point AS (
			SELECT ST_SetSRID(ST_MakePoint(longitude,latitude),4326) AS location
			FROM unnest($1::double precision[],$2::double precision[]) point(longitude,latitude)
		), unavailable AS (
			SELECT catalog.region_id,catalog.display_name
			FROM route_point point
			LEFT JOIN LATERAL (
				SELECT region.id AS region_id
				FROM osm_catalog.regions region
				JOIN osm_catalog.generations generation ON generation.region_id=region.id AND generation.state='active'
				WHERE ST_Covers(region.boundary,point.location)
				ORDER BY ST_Area(region.boundary::geography),region.id LIMIT 1
			) active ON true
			JOIN LATERAL (
				SELECT region.id AS region_id,region.display_name
				FROM osm_catalog.regions region
				WHERE ST_Covers(region.boundary,point.location)
				ORDER BY ST_Area(region.boundary::geography),region.id LIMIT 1
			) catalog ON active.region_id IS NULL
		)
		SELECT region_id,display_name FROM unavailable GROUP BY region_id,display_name ORDER BY display_name,region_id`, longitudes, latitudes)
	if err != nil {
		return nil, fmt.Errorf("resolve unavailable OSM matcher regions: %w", err)
	}
	defer rows.Close()
	regions := []MatcherUnavailableRegion{}
	for rows.Next() {
		var region MatcherUnavailableRegion
		if err := rows.Scan(&region.RegionID, &region.DisplayName); err != nil {
			return nil, fmt.Errorf("read unavailable OSM matcher region: %w", err)
		}
		regions = append(regions, region)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("read unavailable OSM matcher regions: %w", err)
	}
	return regions, nil
}

// OptimizeRouteQueries keeps parameter-sensitive spatial/array requests from
// switching to a generic prepared plan as a long route changes neighborhoods.
// The setting is local to the already pinned, read-only transaction.
func (s *MatcherSnapshot) OptimizeRouteQueries(ctx context.Context) error {
	if err := s.queryable(); err != nil {
		return err
	}
	_, err := s.tx.Exec(ctx, "SET LOCAL plan_cache_mode = force_custom_plan")
	if err != nil {
		return fmt.Errorf("configure OSM matcher query planning: %w", err)
	}
	return nil
}

func (s *MatcherSnapshot) queryable() error {
	if s == nil || s.tx == nil || s.closed {
		return pgx.ErrTxClosed
	}
	return nil
}

func finite(value float64) bool {
	return !math.IsNaN(value) && !math.IsInf(value, 0)
}
