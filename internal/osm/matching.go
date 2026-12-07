package osm

import (
	"context"
	"time"

	matchingimpl "github.com/erhhung/workouts-explorer/internal/osm/internal/matching"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type ActiveRegion = matchingimpl.ActiveRegion

func ActiveRegionGenerations(ctx context.Context, pool *pgxpool.Pool) (map[string]int64, error) {
	return matchingimpl.ActiveRegionGenerations(ctx, pool)
}
func ActiveRegions(ctx context.Context, pool *pgxpool.Pool) ([]ActiveRegion, error) {
	return matchingimpl.ActiveRegions(ctx, pool)
}
func BeginMatcherSnapshot(ctx context.Context, pool *pgxpool.Pool) (*MatcherSnapshot, error) {
	return matchingimpl.BeginMatcherSnapshot(ctx, pool)
}
func BeginMatcherSnapshotForGenerations(ctx context.Context, pool *pgxpool.Pool, targets []MatcherGeneration) (*MatcherSnapshot, error) {
	return matchingimpl.BeginMatcherSnapshotForGenerations(ctx, pool, targets)
}

// BeginMatcherSnapshotForGenerationsOnReader distinguishes replica lag from
// supersession. Generation IDs increase with normal promotions; automatic
// numeric rollback detection is unsupported. Reconciliation must update targets
// from authoritative current generations when an older generation is promoted.
func BeginMatcherSnapshotForGenerationsOnReader(ctx context.Context, pool *pgxpool.Pool, targets []MatcherGeneration, useReadReplicasOnly bool) (*MatcherSnapshot, error) {
	return matchingimpl.BeginMatcherSnapshotForGenerationsOnReader(ctx, pool, targets, useReadReplicasOnly)
}

// BeginMatcherSnapshotOnConnection transfers connection ownership only on success.
// The caller must close conn on failure. Even non-standby readers wait for lagging
// heads rather than treating them as genuine generation supersession.
func BeginMatcherSnapshotOnConnection(ctx context.Context, conn *pgx.Conn, targets []MatcherGeneration, requireStandby bool) (*MatcherSnapshot, error) {
	return matchingimpl.BeginMatcherSnapshotOnConnection(ctx, conn, targets, requireStandby)
}

var ErrMatcherGenerationChanged = matchingimpl.ErrMatcherGenerationChanged
var ErrMatcherReplicaNotReady = matchingimpl.ErrMatcherReplicaNotReady
var ErrRouteRegionResultInvalid = matchingimpl.ErrRouteRegionResultInvalid

type MapProcessingRequirements = matchingimpl.MapProcessingRequirements
type MapProcessingVersion = matchingimpl.MapProcessingVersion

// MatcherBoundsError reports rejected request shape without retaining input data.
type MatcherBoundsError = matchingimpl.MatcherBoundsError
type MatcherCandidate = matchingimpl.MatcherCandidate

// MatcherCandidateGroup is complete for one observation or explicitly over-limit.
// An overflow never exposes an incomplete nearest-candidate prefix.
type MatcherCandidateGroup = matchingimpl.MatcherCandidateGroup
type MatcherClippedPortion = matchingimpl.MatcherClippedPortion
type MatcherDirection = matchingimpl.MatcherDirection

const MatcherForward = matchingimpl.MatcherForward

type MatcherGeneration = matchingimpl.MatcherGeneration
type MatcherIncidentEdge = matchingimpl.MatcherIncidentEdge
type MatcherObservation = matchingimpl.MatcherObservation

// MatcherOverflowError reports a bounded max+1 query without exposing coordinates.
type MatcherOverflowError = matchingimpl.MatcherOverflowError

// MatcherPortionRef identifies an interval on one exact canonical segment.
// Fractions are an ascending interval on the segment's stored LineString;
// Direction controls the travel order of the returned geometry.
type MatcherPortionRef = matchingimpl.MatcherPortionRef

const MatcherReverse = matchingimpl.MatcherReverse

type MatcherSegmentCopy = matchingimpl.MatcherSegmentCopy
type MatcherSegmentRef = matchingimpl.MatcherSegmentRef
type MatcherSnapshot = matchingimpl.MatcherSnapshot
type MatcherUnavailableRegion = matchingimpl.MatcherUnavailableRegion

// MaxMatcherCandidatesPerObservation bounds complete candidate discovery per point.
const MaxMatcherCandidatesPerObservation = matchingimpl.MaxMatcherCandidatesPerObservation

// MaxMatcherIncidentEdges bounds one reader reply, not the caller's unique graph.
const MaxMatcherIncidentEdges = matchingimpl.MaxMatcherIncidentEdges

// MaxMatcherObservations bounds the number of observations in one reader request.
const MaxMatcherObservations = matchingimpl.MaxMatcherObservations

// ReadRouteRegionCatalog observes the full selection proof and active heads in
// the same snapshot used to fence replica lag. Only hashes and small head metadata
// cross the connection, never provider boundary coordinates.
func ReadRouteRegionCatalog(ctx context.Context, pool *pgxpool.Pool, minimumEventID, minimumCatalogRevision int64) (RouteRegionCatalog, error) {
	return matchingimpl.ReadRouteRegionCatalog(ctx, pool, minimumEventID, minimumCatalogRevision)
}

type RegionGeneration = matchingimpl.RegionGeneration

// ResolveRouteRegions queries only the local catalog. No route coordinates are
// persisted in, or sent beyond, the OSM database.
func ResolveRouteRegions(ctx context.Context, pool *pgxpool.Pool, points []RouteCoordinate) (RouteRegionReadiness, error) {
	return matchingimpl.ResolveRouteRegions(ctx, pool, points)
}

// ResolveRouteRegionsAtPromotion fences the lookup against an already observed
// promotion. The head and geometry share one physical connection and snapshot;
// no older replica result is returned, even for an empty route.
func ResolveRouteRegionsAtPromotion(ctx context.Context, pool *pgxpool.Pool, points []RouteCoordinate, minimumEventID int64) (RouteRegionReadiness, error) {
	return matchingimpl.ResolveRouteRegionsAtPromotion(ctx, pool, points, minimumEventID)
}

// ResolveRouteRegionsWithCatalog binds ROI to the complete selection catalog,
// including competing regions that were not chosen for this route. Both reads
// share one read-only repeatable-read snapshot; no geometry leaves the catalog.
func ResolveRouteRegionsWithCatalog(ctx context.Context, pool *pgxpool.Pool, points []RouteCoordinate, minimumEventID, minimumCatalogRevision int64, required ...MapProcessingRequirements) (RouteRegionReadiness, error) {
	return matchingimpl.ResolveRouteRegionsWithCatalog(ctx, pool, points, minimumEventID, minimumCatalogRevision, required...)
}

// The budget starts after the authorized catalog snapshot/freshness read. It
// bounds actual ROI only, not APP authority or a whole reconciliation campaign.
func ResolveRouteRegionsWithCatalogBudget(ctx context.Context, pool *pgxpool.Pool, points []RouteCoordinate, minimumEventID, minimumCatalogRevision int64, roiBudget time.Duration, required ...MapProcessingRequirements) (RouteRegionReadiness, error) {
	return matchingimpl.ResolveRouteRegionsWithCatalogBudget(ctx, pool, points, minimumEventID, minimumCatalogRevision, roiBudget, required...)
}

type RouteCoordinate = matchingimpl.RouteCoordinate
type RouteRegionCatalog = matchingimpl.RouteRegionCatalog
type RouteRegionReadiness = matchingimpl.RouteRegionReadiness

// RouteRegionResolutionError identifies only the point-query stage. Connection,
// catalog-head and replica-fence failures are never tagged as route-local.
type RouteRegionResolutionError = matchingimpl.RouteRegionResolutionError

// ValidateMatcherCandidateRequest also protects cache hits from masking invalid
// unknown points when a different point already has a cached overflow outcome.
func ValidateMatcherCandidateRequest(observations []MatcherObservation, maxPerObservation int) error {
	return matchingimpl.ValidateMatcherCandidateRequest(observations, maxPerObservation)
}
