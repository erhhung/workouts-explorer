package worker

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"syscall"
	"time"

	"github.com/erhhung/workouts-explorer/internal/coverage"
	"github.com/erhhung/workouts-explorer/internal/coverage/routepipeline"
	"github.com/erhhung/workouts-explorer/internal/osm"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type coverageFailureStage uint8

const (
	coverageStageRouteRead coverageFailureStage = iota
	coverageStageSnapshotBegin
	coverageStageEvaluate
	coverageStageVerifyGenerations
	coverageStagePrepare
	coverageStagePersist
)

func (s coverageFailureStage) String() string {
	switch s {
	case coverageStageRouteRead:
		return "route_read"
	case coverageStageSnapshotBegin:
		return "snapshot_begin"
	case coverageStageEvaluate:
		return "evaluate"
	case coverageStageVerifyGenerations:
		return "verify_generations"
	case coverageStagePrepare:
		return "prepare"
	case coverageStagePersist:
		return "persist"
	default:
		return "unknown"
	}
}

type coverageFailure struct {
	code, summary, sqlState string
	limitType               string
	limitField              string
	limitValue              int
}

// Only known database boundaries can grant transient provenance. Go validation,
// metadata/geometry parsing and arbitrary net.Error implementations cannot.
type coverageDatabaseError struct{ cause error }

func (*coverageDatabaseError) Error() string   { return "Coverage database operation failed." }
func (e *coverageDatabaseError) Unwrap() error { return e.cause }

func coverageDatabaseFailure(err error) error {
	if err == nil {
		return nil
	}
	return &coverageDatabaseError{cause: err}
}

func validCoverageSQLState(code string) bool {
	if len(code) != 5 {
		return false
	}
	for _, ch := range code {
		if !(ch >= '0' && ch <= '9' || ch >= 'A' && ch <= 'Z') {
			return false
		}
	}
	return true
}

func transientCoverageSQLState(code string) bool {
	switch code {
	case "08003", "08006", "08007", "40001", "40P01", "55P03", "57P01", "57P02", "57P03", "53300":
		return true
	default:
		return false
	}
}

func validCoverageLimitMetadata(field string, limit int) bool {
	if limit < 0 {
		return false
	}
	// Metadata caps only: mirror known parking bounds without widening graph metadata.
	switch field {
	case "service_support", "service_support_samples",
		"request_target_generations", "request_target_generation_provenance", "request_unique_target_regions",
		"request_observation_count", "request_candidate_limit", "request_coordinates", "request_radius_meters", "request_observation_array_lengths",
		"request_incident_node_count", "request_incident_edge_limit", "request_incident_node_ids",
		"request_clip_portion_reference_count", "request_clip_portion_provenance", "request_clip_portion_fractions", "request_clip_portion_direction", "request_unique_clip_portion_references",
		"request_segment_copy_reference_count", "request_segment_copy_provenance", "request_unique_segment_copy_references",
		"query_candidates", "query_incident_edges", "query_clipped_portions", "query_segment_copy":
		return limit <= 4096
	case "route_original_points", "route_sampled_points", "route_portions", "route_dissolved_portions", "route_segments", "route_generations", "route_unavailable_regions":
		return limit <= 1_000_000
	case "graph_node", "graph_edge", "graph_layer":
		return limit <= 1_000_000
	case "parking_repair_accepted_replacements", "parking_repair_states":
		return limit <= 4096
	case "parking_repair_state_bytes":
		return limit <= 512*1024
	case "parking_repair_interned_portions", "parking_repair_suffix_nodes":
		return limit <= 16384
	case "parking_repair_intern_bytes":
		return limit <= 8*1024*1024
	default:
		return false
	}
}

func coverageLimitField(family, field string) string {
	var fields map[string]string
	switch family {
	case "osm_evaluation":
		fields = map[string]string{
			"graph node": "graph_node", "graph edge": "graph_edge", "graph layer": "graph_layer",
			"service support": "service_support", "service support samples": "service_support_samples",
			"parking repair accepted replacements": "parking_repair_accepted_replacements", "parking repair states": "parking_repair_states",
			"parking repair state bytes": "parking_repair_state_bytes", "parking repair interned portions": "parking_repair_interned_portions",
			"parking repair intern bytes": "parking_repair_intern_bytes", "parking repair suffix nodes": "parking_repair_suffix_nodes",
		}
	case "route_pipeline":
		fields = map[string]string{"original points": "route_original_points", "sampled points": "route_sampled_points", "portions": "route_portions", "dissolved portions": "route_dissolved_portions", "segments": "route_segments", "generations": "route_generations", "unavailable regions": "route_unavailable_regions"}
	case "matcher_bounds":
		fields = map[string]string{
			"target generations": "request_target_generations", "target generation provenance": "request_target_generation_provenance", "unique target regions": "request_unique_target_regions",
			"observation count": "request_observation_count", "candidate limit": "request_candidate_limit", "coordinates": "request_coordinates", "radius meters": "request_radius_meters", "observation array lengths": "request_observation_array_lengths",
			"incident node count": "request_incident_node_count", "incident edge limit": "request_incident_edge_limit", "incident node IDs": "request_incident_node_ids",
			"clip portion reference count": "request_clip_portion_reference_count", "clip portion provenance": "request_clip_portion_provenance", "clip portion fractions": "request_clip_portion_fractions", "clip portion direction": "request_clip_portion_direction", "unique clip portion references": "request_unique_clip_portion_references",
			"segment copy reference count": "request_segment_copy_reference_count", "segment copy provenance": "request_segment_copy_provenance", "unique segment copy references": "request_unique_segment_copy_references",
		}
	case "matcher_overflow":
		fields = map[string]string{"candidates": "query_candidates", "incident edges": "query_incident_edges", "clipped portions": "query_clipped_portions", "segment copy": "query_segment_copy"}
	}
	return fields[field]
}

func validCoverageLimitType(value string) bool {
	return value == "osm_evaluation" || value == "route_pipeline" || value == "matcher_bounds" || value == "matcher_overflow"
}

func classifyCoverageFailure(ctx context.Context, stage coverageFailureStage, err error) coverageFailure {
	type entry struct {
		err error
		db  bool
	}
	pending := []entry{{err: err}}
	var permanent, unknown, limit, canceled, deadline, transient, queryCanceled bool
	var state string
	var limitField string
	var limitValue int
	var limitType string
	recordLimit := func(family, field string, value int) {
		limit = true
		if limitType == "" || limitField == "" && family < limitType {
			limitType = family
		}
		safe := coverageLimitField(family, field)
		if validCoverageLimitMetadata(safe, value) && (limitField == "" || safe < limitField || safe == limitField && value < limitValue) {
			limitType, limitField, limitValue = family, safe, value
		}
	}
	stateRank := -1
	// Inspect every joined branch. A later permanent/unknown cause must beat an
	// earlier disconnect or incidental expired context; fail closed on cyclic trees.
	for visited := 0; len(pending) > 0; visited++ {
		if visited >= 256 {
			unknown = true
			break
		}
		item := pending[len(pending)-1]
		pending = pending[:len(pending)-1]
		if item.err == nil {
			continue
		}
		if boundary, ok := item.err.(*coverageDatabaseError); ok {
			pending = append(pending, entry{boundary.cause, true})
			continue
		}
		recognized := false
		if sql, ok := item.err.(interface{ SQLState() string }); ok {
			recognized = true
			code := sql.SQLState()
			if !item.db || !validCoverageSQLState(code) {
				unknown = true
			} else {
				rank := 0
				switch {
				case code == "57014":
					queryCanceled, rank = true, 1
				case transientCoverageSQLState(code):
					transient = true
				default:
					permanent, rank = true, 2
				}
				if rank > stateRank || rank == stateRank && code < state {
					state, stateRank = code, rank
				}
			}
		}
		switch value := item.err.(type) {
		case *coverage.OSMEvaluationLimitError:
			recognized = true
			recordLimit("osm_evaluation", "", 0)
			if value != nil {
				recordLimit("osm_evaluation", value.Field, value.Limit)
			}
		case *osm.MatcherBoundsError:
			recognized = true
			recordLimit("matcher_bounds", "", 0)
			if value != nil {
				recordLimit("matcher_bounds", value.Field, value.Limit)
			}
		case *osm.MatcherOverflowError:
			recognized = true
			recordLimit("matcher_overflow", "", 0)
			if value != nil {
				recordLimit("matcher_overflow", value.Operation, value.Limit)
			}
		case *routepipeline.LimitError:
			recognized = true
			recordLimit("route_pipeline", "", 0)
			if value != nil {
				recordLimit("route_pipeline", value.Field, value.Limit)
			}
		case pgx.ScanArgError, *pgx.ScanArgError:
			permanent, recognized = true, true
		}
		switch item.err {
		case context.Canceled:
			canceled, recognized = true, true
		case context.DeadlineExceeded:
			deadline, recognized = true, true
		case io.EOF, io.ErrUnexpectedEOF, pgconn.ErrConnClosed, net.ErrClosed, syscall.ECONNRESET, syscall.ECONNABORTED, syscall.EPIPE:
			recognized = true
			if item.db {
				transient = true
			} else {
				unknown = true
			}
		}
		var children []error
		switch wrapped := item.err.(type) {
		case interface{ Unwrap() []error }:
			children = wrapped.Unwrap()
		case interface{ Unwrap() error }:
			if child := wrapped.Unwrap(); child != nil {
				children = []error{child}
			}
		}
		if !recognized && len(children) == 0 {
			unknown = true
		}
		for _, child := range children {
			pending = append(pending, entry{child, item.db})
		}
	}
	code, summary := "coverage-osm-unavailable", "Coverage map data could not be processed."
	if stage == coverageStageRouteRead {
		code, summary = "coverage-route-read-failed", "Coverage route input could not be read."
	} else if stage == coverageStagePersist {
		code, summary = "coverage-persist-failed", "Coverage results could not be persisted."
	}
	switch {
	case limit:
		code, summary = "coverage-route-too-large", "Coverage route exceeded a processing limit."
	case permanent || unknown || canceled || ctx.Err() == context.Canceled:
	case deadline || ctx.Err() == context.DeadlineExceeded:
		code, summary = "coverage-route-timeout", "Coverage matching timed out."
	case transient && !queryCanceled:
		code, summary = "coverage-transient-failed", "Coverage processing was interrupted by a transient database failure."
	}
	return coverageFailure{code: code, summary: summary, sqlState: state, limitType: limitType, limitField: limitField, limitValue: limitValue}
}

func (r *CoverageRunner) failClassifiedDetached(claim coverageClaim, started time.Time, stage coverageFailureStage, failure coverageFailure) error {
	r.logCoverageFailure(claim.jobID, stage, failure)
	if failure.code == "coverage-route-too-large" && validCoverageLimitType(failure.limitType) && validCoverageLimitMetadata(failure.limitField, failure.limitValue) {
		detail, _ := json.Marshal(map[string]any{"limit_type": failure.limitType, "limit_field": failure.limitField, "limit": failure.limitValue, "stage": stage.String(), "provenance": "worker"})
		return r.failWithDiagnosticsDetached(claim, started, failure, detail)
	}
	return r.failDetached(claim, started, failure.code, failure.summary)
}

func (r *CoverageRunner) failWithDiagnosticsDetached(claim coverageClaim, started time.Time, failure coverageFailure, detail []byte) error {
	ctx, cancel := context.WithTimeout(context.Background(), cleanupTimeout)
	defer cancel()
	ok, err := r.accountBool(ctx, claim.accountID, `SELECT app.fail_coverage_route_with_diagnostics($1,$2,$3,$4,$5,$6,$7)`, claim.jobID, r.workerID, claim.leaseID, int(time.Since(started).Milliseconds()), failure.code, failure.summary, detail)
	if err != nil {
		return err
	}
	if !ok {
		r.metrics.reject(ctx, "fail")
		err = r.rejectionCause(claim)
		if errors.Is(err, errCancellationRequested) {
			_, err = r.handleInterruption(claim, err)
		}
		return err
	}
	r.metrics.terminal(ctx, "failed", failure.code)
	return nil
}

func (r *CoverageRunner) logCoverageFailure(job uuid.UUID, stage coverageFailureStage, failure coverageFailure) {
	state := failure.sqlState
	if !validCoverageSQLState(state) {
		state = ""
	}
	code := failure.code
	switch code {
	case "coverage-route-invalid", "coverage-route-read-failed", "coverage-route-timeout", "coverage-route-too-large",
		"coverage-osm-unavailable", "coverage-persist-failed", "coverage-transient-failed":
	default:
		code = "coverage-osm-unavailable"
	}
	// Never attach the error, summary, SQL/query/driver fields or route data.
	fields := []any{"job_id", job, "stage", stage.String(), "sqlstate", state, "failure_code", code}
	if code == "coverage-route-too-large" && validCoverageLimitType(failure.limitType) {
		fields = append(fields, "limit_type", failure.limitType)
	}
	if code == "coverage-route-too-large" && validCoverageLimitMetadata(failure.limitField, failure.limitValue) {
		fields = append(fields, "limit_field", failure.limitField, "limit", failure.limitValue)
	}
	r.logger.Warn("coverage route failure", fields...)
}

type coverageDatabaseSnapshot struct {
	routepipeline.ProductionSnapshot
}

func (s coverageDatabaseSnapshot) OptimizeRouteQueries(ctx context.Context) error {
	if tuned, ok := s.ProductionSnapshot.(interface{ OptimizeRouteQueries(context.Context) error }); ok {
		return coverageDatabaseFailure(tuned.OptimizeRouteQueries(ctx))
	}
	return nil
}

func (s coverageDatabaseSnapshot) Candidates(ctx context.Context, observations []osm.MatcherObservation, n int) ([]osm.MatcherCandidate, error) {
	value, err := s.ProductionSnapshot.Candidates(ctx, observations, n)
	return value, coverageDatabaseFailure(err)
}

func (s coverageDatabaseSnapshot) CandidateGroups(ctx context.Context, observations []osm.MatcherObservation, n int) ([]osm.MatcherCandidateGroup, error) {
	if reader, ok := s.ProductionSnapshot.(interface {
		CandidateGroups(context.Context, []osm.MatcherObservation, int) ([]osm.MatcherCandidateGroup, error)
	}); ok {
		groups, err := reader.CandidateGroups(ctx, observations, n)
		return groups, coverageDatabaseFailure(err)
	}
	rows, err := s.Candidates(ctx, observations, n)
	if err != nil {
		return nil, err
	}
	groups := make([]osm.MatcherCandidateGroup, len(observations))
	for _, row := range rows {
		if row.ObservationIndex < 0 || row.ObservationIndex >= len(groups) {
			return nil, errors.New("invalid OSM candidate observation index")
		}
		groups[row.ObservationIndex].Candidates = append(groups[row.ObservationIndex].Candidates, row)
	}
	return groups, nil
}
func (s coverageDatabaseSnapshot) IncidentEdges(ctx context.Context, nodes []uuid.UUID, n int) ([]osm.MatcherIncidentEdge, error) {
	value, err := s.ProductionSnapshot.IncidentEdges(ctx, nodes, n)
	return value, coverageDatabaseFailure(err)
}
func (s coverageDatabaseSnapshot) ClipPortions(ctx context.Context, refs []osm.MatcherPortionRef) ([]osm.MatcherClippedPortion, error) {
	value, err := s.ProductionSnapshot.ClipPortions(ctx, refs)
	return value, coverageDatabaseFailure(err)
}
func (s coverageDatabaseSnapshot) Generations(ctx context.Context) ([]osm.MatcherGeneration, error) {
	value, err := s.ProductionSnapshot.Generations(ctx)
	return value, coverageDatabaseFailure(err)
}
func (s coverageDatabaseSnapshot) UnavailableRegions(ctx context.Context, observations []osm.MatcherObservation) ([]osm.MatcherUnavailableRegion, error) {
	value, err := s.ProductionSnapshot.UnavailableRegions(ctx, observations)
	return value, coverageDatabaseFailure(err)
}
func (s coverageDatabaseSnapshot) CopySegments(ctx context.Context, refs []osm.MatcherSegmentRef) ([]osm.MatcherSegmentCopy, error) {
	value, err := s.ProductionSnapshot.CopySegments(ctx, refs)
	return value, coverageDatabaseFailure(err)
}
