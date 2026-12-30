package worker

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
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
		return "route-read"
	case coverageStageSnapshotBegin:
		return "snapshot-begin"
	case coverageStageEvaluate:
		return "evaluate"
	case coverageStageVerifyGenerations:
		return "verify-generations"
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
	evaluation              *coverage.EvaluationProgress
}

func withCoverageEvaluationDiagnostics(failure coverageFailure, stage coverageFailureStage, budget time.Duration, progress coverage.EvaluationProgress) coverageFailure {
	if progress.Stage != coverage.EvaluationUnknown {
		failure.evaluation = &progress
	}
	if failure.code != "coverage-route-timeout" {
		return failure
	}
	failure.summary = coverage.TimeoutFailureSummary(budget)
	if stage != coverageStageEvaluate || failure.evaluation == nil {
		return failure
	}
	failure.summary = coverage.TimeoutFailureSummaryWithProgress(budget, progress)
	return failure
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
	case "service-support", "service-support-samples",
		"request-target-generations", "request-target-generation-provenance", "request-unique-target-regions",
		"request-observation-count", "request-candidate-limit", "request-coordinates", "request-radius-meters", "request-observation-array-lengths",
		"request-incident-node-count", "request-incident-edge-limit", "request-incident-node-ids",
		"request-clip-portion-reference-count", "request-clip-portion-provenance", "request-clip-portion-fractions", "request-clip-portion-direction", "request-unique-clip-portion-references",
		"request-segment-copy-reference-count", "request-segment-copy-provenance", "request-unique-segment-copy-references",
		"query-candidates", "query-incident-edges", "query-clipped-portions", "query-segment-copy":
		return limit <= 4096
	case "route-original-points", "route-sampled-points", "route-portions", "route-dissolved-portions", "route-segments", "route-generations", "route-unavailable-regions":
		return limit <= 1_000_000
	case "graph-node", "graph-edge", "graph-layer":
		return limit <= 1_000_000
	case "parking-repair-accepted-replacements", "parking-repair-states":
		return limit <= 4096
	case "parking-repair-state-bytes":
		return limit <= 512*1024
	case "parking-repair-interned-portions", "parking-repair-suffix-nodes":
		return limit <= 16384
	case "parking-repair-intern-bytes":
		return limit <= 8*1024*1024
	default:
		return false
	}
}

func coverageLimitField(family, field string) string {
	var fields map[string]string
	switch family {
	case "osm-evaluation":
		fields = map[string]string{
			"graph node": "graph-node", "graph edge": "graph-edge", "graph layer": "graph-layer",
			"service support": "service-support", "service support samples": "service-support-samples",
			"parking repair accepted replacements": "parking-repair-accepted-replacements", "parking repair states": "parking-repair-states",
			"parking repair state bytes": "parking-repair-state-bytes", "parking repair interned portions": "parking-repair-interned-portions",
			"parking repair intern bytes": "parking-repair-intern-bytes", "parking repair suffix nodes": "parking-repair-suffix-nodes",
		}
	case "route-pipeline":
		fields = map[string]string{"original points": "route-original-points", "sampled points": "route-sampled-points", "portions": "route-portions", "dissolved portions": "route-dissolved-portions", "segments": "route-segments", "generations": "route-generations", "unavailable regions": "route-unavailable-regions"}
	case "matcher-bounds":
		fields = map[string]string{
			"target generations": "request-target-generations", "target generation provenance": "request-target-generation-provenance", "unique target regions": "request-unique-target-regions",
			"observation count": "request-observation-count", "candidate limit": "request-candidate-limit", "coordinates": "request-coordinates", "radius meters": "request-radius-meters", "observation array lengths": "request-observation-array-lengths",
			"incident node count": "request-incident-node-count", "incident edge limit": "request-incident-edge-limit", "incident node IDs": "request-incident-node-ids",
			"clip portion reference count": "request-clip-portion-reference-count", "clip portion provenance": "request-clip-portion-provenance", "clip portion fractions": "request-clip-portion-fractions", "clip portion direction": "request-clip-portion-direction", "unique clip portion references": "request-unique-clip-portion-references",
			"segment copy reference count": "request-segment-copy-reference-count", "segment copy provenance": "request-segment-copy-provenance", "unique segment copy references": "request-unique-segment-copy-references",
		}
	case "matcher-overflow":
		fields = map[string]string{"candidates": "query-candidates", "incident edges": "query-incident-edges", "clipped portions": "query-clipped-portions", "segment copy": "query-segment-copy"}
	}
	return fields[field]
}

func validCoverageLimitType(value string) bool {
	return value == "osm-evaluation" || value == "route-pipeline" || value == "matcher-bounds" || value == "matcher-overflow"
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
			recordLimit("osm-evaluation", "", 0)
			if value != nil {
				recordLimit("osm-evaluation", value.Field, value.Limit)
			}
		case *osm.MatcherBoundsError:
			recognized = true
			recordLimit("matcher-bounds", "", 0)
			if value != nil {
				recordLimit("matcher-bounds", value.Field, value.Limit)
			}
		case *osm.MatcherOverflowError:
			recognized = true
			recordLimit("matcher-overflow", "", 0)
			if value != nil {
				recordLimit("matcher-overflow", value.Operation, value.Limit)
			}
		case *routepipeline.LimitError:
			recognized = true
			recordLimit("route-pipeline", "", 0)
			if value != nil {
				recordLimit("route-pipeline", value.Field, value.Limit)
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
	if claim.lifecycle != nil {
		claim.lifecycle.failureFields = coverageFailureLogArgs(stage, failure)
	}
	if failure.code == "coverage-route-too-large" && validCoverageLimitType(failure.limitType) && validCoverageLimitMetadata(failure.limitField, failure.limitValue) {
		detail, _ := json.Marshal(map[string]any{"limitType": failure.limitType, "limitField": failure.limitField, "limit": failure.limitValue, "stage": stage.String(), "provenance": "worker"})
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

func coverageFailureLogArgs(stage coverageFailureStage, failure coverageFailure) []any {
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
	fields := []any{"stage", stage.String(), "sqlstate", state, "failure_code", code}
	if code == "coverage-route-too-large" && validCoverageLimitType(failure.limitType) {
		fields = append(fields, "limit_type", failure.limitType)
	}
	if code == "coverage-route-too-large" && validCoverageLimitMetadata(failure.limitField, failure.limitValue) {
		fields = append(fields, "limit_field", failure.limitField, "limit", failure.limitValue)
	}
	if p := failure.evaluation; p != nil {
		fields = append(fields, "evaluation_substage", p.Stage.String())
		if p.Window > 0 && (p.Phase == coverage.EvaluationPrimary || p.Phase == coverage.EvaluationSupplemental) {
			fields = append(fields, "evaluation_window_kind", p.Phase.String(), "evaluation_window", p.Window)
			if p.Attempt > 0 {
				fields = append(fields, "evaluation_attempt", p.Attempt)
				if p.Start >= 0 && p.End > p.Start {
					fields = append(fields, "evaluation_sampled_start", p.Start, "evaluation_sampled_end", p.End)
				}
			}
		}
		addCount := func(name string, value int) {
			if value > 0 {
				fields = append(fields, name, value)
			}
		}
		addCount("evaluation_planned_windows", p.PlannedWindows)
		addCount("evaluation_completed_windows", p.CompletedWindows)
		addCount("evaluation_original_points", p.OriginalPoints)
		addCount("evaluation_sampled_points", p.SampledPoints)
		addCount("evaluation_candidate_reads", p.CandidateReads)
		addCount("evaluation_incident_reads", p.IncidentReads)
		addCount("evaluation_clip_reads", p.ClipReads)
		addCount("evaluation_candidate_rows", p.CandidateRows)
		addCount("evaluation_candidate_rows_high_water", p.CandidateRowsHighWater)
		addCount("evaluation_incident_rows_high_water", p.IncidentRowsHighWater)
		addCount("evaluation_graph_nodes_high_water", p.GraphNodesHighWater)
		addCount("evaluation_graph_edges_high_water", p.GraphEdgesHighWater)
		addCount("evaluation_expansion_layers_high_water", p.ExpansionLayersHighWater)
		if p.ElapsedMillis > 0 {
			fields = append(fields, "evaluation_elapsed_ms", p.ElapsedMillis)
		}
		if p.ActiveStageMillis > 0 {
			fields = append(fields, "evaluation_active_substage_ms", p.ActiveStageMillis)
		}
		// Client wall time includes cache lookup, driver/network waits and decoding;
		// these read timings are not database CPU or server execution measurements.
		timings := make([]slog.Attr, 0, len(p.StageWallMillis))
		for stage, elapsed := range p.StageWallMillis {
			if elapsed > 0 {
				timings = append(timings, slog.Int64(coverage.EvaluationStage(stage).String(), elapsed))
			}
		}
		if len(timings) > 0 {
			fields = append(fields, "evaluation_stage_wall_ms", slog.GroupValue(timings...))
		}
	}
	return fields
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
