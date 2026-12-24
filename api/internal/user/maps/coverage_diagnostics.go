package maps

import (
	"context"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"sort"
	"time"

	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/erhhung/workouts-explorer/internal/coverage"
	"github.com/erhhung/workouts-explorer/internal/coverage/readerplacement"
	"github.com/erhhung/workouts-explorer/internal/coverage/routepipeline"
	"github.com/erhhung/workouts-explorer/internal/osm"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

const (
	diagnosticSlotDuration      = 2 * time.Minute
	DiagnosticHeartbeatInterval = 20 * time.Second
)

type DiagnosticWorkout struct {
	ID                uuid.UUID                        `json:"-"`
	Revision          int64                            `json:"-"`
	Digest            []byte                           `json:"-"`
	TypeKey           string                           `json:"-"`
	ProviderLabel     string                           `json:"-"`
	Points            []coverage.GeographicObservation `json:"-"`
	Mode              coverage.MovementMode            `json:"-"`
	RegionIDs         []string                         `json:"-"`
	TargetGenerations []osm.MatcherGeneration          `json:"-"`
	IncludeRejected   bool                             `json:"-"`
}

type DiagnosticEvidence struct {
	ID      uuid.UUID                 `json:"-"`
	Portion coverage.TraversedPortion `json:"-"`
	Class   string                    `json:"-"`
	Clipped osm.MatcherClippedPortion `json:"-"`
}

type DiagnosticResult struct {
	RunID                  uuid.UUID                          `json:"-"`
	Workout                DiagnosticWorkout                  `json:"-"`
	Counts                 generated.CoverageDiagnosticCounts `json:"-"`
	Generations            []osm.MatcherGeneration            `json:"-"`
	Evidence               []DiagnosticEvidence               `json:"-"`
	UnavailableRegions     []osm.MatcherUnavailableRegion     `json:"-"`
	CreatedAt              time.Time                          `json:"-"`
	MinimumTraversalMeters float64                            `json:"-"`
}

func (s *Handlers) CreateCoverageDiagnosticRun(w http.ResponseWriter, r *http.Request, workoutID generated.WorkoutID, params generated.CreateCoverageDiagnosticRunParams) {
	if s.Diagnostics == nil || !s.Diagnostics.Enabled {
		apicore.WriteProblem(w, r, http.StatusNotFound, "Not Found", "resource was not found")
		return
	}
	session, ok := s.RequireSession(w, r, "user")
	if !ok || !apicore.RequireCSRF(w, r, session, params.XCSRFToken) {
		return
	}
	id, valid := apicore.ParseCompactUUID(workoutID)
	if !valid {
		apicore.WriteProblem(w, r, http.StatusBadRequest, "Bad Request", "workout ID is invalid")
		return
	}
	if !s.enterCoverageDiagnostics(r.Context()) {
		w.Header().Set("Retry-After", "1")
		apicore.WriteProblem(w, r, http.StatusTooManyRequests, "Too Many Requests", "coverage diagnostic capacity is busy")
		return
	}
	defer func() { <-s.Diagnostics.Gate }()
	_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(s.Diagnostics.Timeout + 5*time.Second))

	ctx, cancel := context.WithTimeout(r.Context(), s.Diagnostics.Timeout)
	defer cancel()
	started := time.Now()
	workout, status := s.LoadDiagnosticWorkout(ctx, *session.AccountID, id)
	workout.IncludeRejected = params.IncludeRejected != nil && *params.IncludeRejected
	if status != 0 {
		if errors.Is(ctx.Err(), context.DeadlineExceeded) {
			status = http.StatusGatewayTimeout
		}
		WriteDiagnosticProblem(w, r, status)
		return
	}
	if s.Diagnostics.Reader != nil && len(workout.TargetGenerations) == 0 {
		WriteDiagnosticProblem(w, r, http.StatusConflict)
		return
	}
	slotID, requestID := uuid.New(), uuid.New()
	acquired, err := s.AcquireDiagnosticMatcherSlot(ctx, *session.AccountID, workout.RegionIDs, slotID, requestID)
	if err != nil {
		WriteDiagnosticProblem(w, r, DiagnosticErrorStatus(ctx, err))
		return
	}
	if !acquired {
		w.Header().Set("Retry-After", "1")
		apicore.WriteProblem(w, r, http.StatusTooManyRequests, "Too Many Requests", "coverage diagnostic capacity is busy")
		return
	}
	stopHeartbeat := s.KeepDiagnosticMatcherSlot(ctx, *session.AccountID, slotID, requestID, cancel)
	releaseSlot := false
	defer func() {
		stopHeartbeat()
		if releaseSlot {
			s.ReleaseDiagnosticMatcherSlot(*session.AccountID, slotID, requestID)
		}
	}()
	result, err := s.EvaluateCoverageDiagnostic(ctx, workout, started, *session.AccountID, slotID, requestID)
	// Unconfirmed physical cleanup keeps both reader assignment and admission
	// reserved until lease expiry; the manager can retry closing its connection.
	releaseSlot = !errors.Is(err, readerplacement.ErrCleanupUnconfirmed)
	if err != nil {
		status := DiagnosticErrorStatus(ctx, err)
		slog.Warn("coverage diagnostic failed", "stage", "evaluate", "status", status)
		WriteDiagnosticProblem(w, r, status)
		return
	}
	persisted, err := s.PersistCoverageDiagnostic(ctx, *session.AccountID, &result)
	if err != nil {
		status := DiagnosticErrorStatus(ctx, err)
		slog.Warn("coverage diagnostic failed", "stage", "persist", "status", status)
		WriteDiagnosticProblem(w, r, status)
		return
	}
	if !persisted {
		WriteDiagnosticProblem(w, r, http.StatusConflict)
		return
	}
	apicore.WriteJSON(w, http.StatusCreated, DiagnosticResponse(result))
}

func (s *Handlers) enterCoverageDiagnostics(ctx context.Context) bool {
	timer := time.NewTimer(250 * time.Millisecond)
	defer timer.Stop()
	select {
	case s.Diagnostics.Gate <- struct{}{}:
		return true
	case <-ctx.Done():
		return false
	case <-timer.C:
		return false
	}
}

func (s *Handlers) AcquireDiagnosticMatcherSlot(ctx context.Context, accountID uuid.UUID, regions []string, slotID, requestID uuid.UUID) (bool, error) {
	tx, err := s.AccountTransaction(ctx, accountID)
	if err != nil {
		return false, err
	}
	defer tx.Rollback(ctx)
	var acquired bool
	if err := tx.QueryRow(ctx, `SELECT app.acquire_diagnostic_matcher_slot($1,$2,$3,$4,$5,$6)`, accountID,
		s.Diagnostics.OwnerID, slotID, requestID, regions, diagnosticSlotDuration).Scan(&acquired); err != nil {
		return false, err
	}
	return acquired, tx.Commit(ctx)
}

func (s *Handlers) AssignDiagnosticMatcherReader(ctx context.Context, accountID, slotID, requestID uuid.UUID, clusterKey string, keys []string) (string, error) {
	tx, err := s.AccountTransaction(ctx, accountID)
	if err != nil {
		return "", err
	}
	defer tx.Rollback(ctx)
	var chosen *string
	if err := tx.QueryRow(ctx, `SELECT app.assign_matcher_reader($1,$2,$3,$4,$5)`, slotID,
		s.Diagnostics.OwnerID, requestID, clusterKey, keys).Scan(&chosen); err != nil {
		return "", err
	}
	if err := tx.Commit(ctx); err != nil {
		return "", err
	}
	if chosen == nil {
		return "", nil
	}
	return *chosen, nil
}

func (s *Handlers) ClearDiagnosticMatcherReader(ctx context.Context, accountID, slotID, requestID uuid.UUID) error {
	tx, err := s.AccountTransaction(ctx, accountID)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var cleared bool
	if err := tx.QueryRow(ctx, `SELECT app.clear_matcher_reader($1,$2,$3)`, slotID,
		s.Diagnostics.OwnerID, requestID).Scan(&cleared); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (s *Handlers) KeepDiagnosticMatcherSlot(ctx context.Context, accountID, slotID, requestID uuid.UUID, cancelRequest context.CancelFunc) func() {
	// CPU evaluation and physical snapshot cleanup can outlive the request budget.
	heartbeatCtx, stop := context.WithCancel(context.WithoutCancel(ctx))
	done := make(chan struct{})
	go func() {
		defer close(done)
		ticker := time.NewTicker(DiagnosticHeartbeatInterval)
		defer ticker.Stop()
		for {
			select {
			case <-heartbeatCtx.Done():
				return
			case <-ticker.C:
				attemptCtx, cancel := context.WithTimeout(heartbeatCtx, 2*time.Second)
				renewed, err := s.HeartbeatDiagnosticMatcherSlot(attemptCtx, accountID, slotID, requestID)
				cancel()
				if err != nil || !renewed {
					cancelRequest()
				}
			}
		}
	}()
	return func() { stop(); <-done }
}

func (s *Handlers) HeartbeatDiagnosticMatcherSlot(ctx context.Context, accountID, slotID, requestID uuid.UUID) (bool, error) {
	tx, err := s.AccountTransaction(ctx, accountID)
	if err != nil {
		return false, err
	}
	defer tx.Rollback(ctx)
	var renewed bool
	if err := tx.QueryRow(ctx, `SELECT app.heartbeat_diagnostic_matcher_slot($1,$2,$3,$4)`, slotID,
		s.Diagnostics.OwnerID, requestID, diagnosticSlotDuration).Scan(&renewed); err != nil {
		return false, err
	}
	return renewed, tx.Commit(ctx)
}

func (s *Handlers) ReleaseDiagnosticMatcherSlot(accountID, slotID, requestID uuid.UUID) {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	tx, err := s.AccountTransaction(ctx, accountID)
	if err != nil {
		return
	}
	defer tx.Rollback(ctx)
	var released bool
	if err := tx.QueryRow(ctx, `SELECT app.release_matcher_slot($1,$2,$3)`, slotID,
		s.Diagnostics.OwnerID, requestID).Scan(&released); err == nil {
		_ = tx.Commit(ctx)
	}
}

func (s *Handlers) LoadDiagnosticWorkout(ctx context.Context, accountID, workoutID uuid.UUID) (DiagnosticWorkout, int) {
	tx, err := s.AccountTransactionWithOptions(ctx, accountID, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return DiagnosticWorkout{}, http.StatusServiceUnavailable
	}
	defer tx.Rollback(ctx)
	var result DiagnosticWorkout
	result.ID = workoutID
	var revision *int64
	var digest []byte
	var pointCount *int
	err = tx.QueryRow(ctx, `SELECT state.route_input_revision,state.route_input_sha256,route.point_count,
		type.type_key,type.provider_label,COALESCE((SELECT array_agg(region.region_id ORDER BY region.region_id)
		FROM app.workout_coverage_regions region WHERE region.account_id=workout.account_id AND region.workout_id=workout.id),'{}'::text[])
		FROM app.workouts workout
		JOIN app.workout_types type ON type.account_id=workout.account_id AND type.id=workout.workout_type_id
		LEFT JOIN app.workout_routes route ON route.account_id=workout.account_id AND route.workout_id=workout.id
		LEFT JOIN app.workout_coverage_states state ON state.account_id=workout.account_id AND state.workout_id=workout.id
		WHERE workout.account_id=$1 AND workout.id=$2 AND workout.deletion_requested_at IS NULL`, accountID, workoutID).
		Scan(&revision, &digest, &pointCount, &result.TypeKey, &result.ProviderLabel, &result.RegionIDs)
	if errors.Is(err, pgx.ErrNoRows) {
		return DiagnosticWorkout{}, http.StatusNotFound
	}
	if err != nil {
		return DiagnosticWorkout{}, http.StatusServiceUnavailable
	}
	if revision == nil || len(digest) != 32 || pointCount == nil || *pointCount < 1 {
		return DiagnosticWorkout{}, http.StatusConflict
	}
	if *pointCount > routepipeline.OriginalPointLimit {
		return DiagnosticWorkout{}, http.StatusRequestEntityTooLarge
	}
	result.Revision, result.Digest = *revision, append([]byte(nil), digest...)
	regionRows, err := tx.Query(ctx, `SELECT region_id,desired_osm_generation FROM app.workout_coverage_regions
		WHERE account_id=$1 AND workout_id=$2 ORDER BY region_id`, accountID, workoutID)
	if err != nil {
		return DiagnosticWorkout{}, http.StatusServiceUnavailable
	}
	for regionRows.Next() {
		var target osm.MatcherGeneration
		if err := regionRows.Scan(&target.RegionID, &target.GenerationID); err != nil {
			regionRows.Close()
			return DiagnosticWorkout{}, http.StatusServiceUnavailable
		}
		result.TargetGenerations = append(result.TargetGenerations, target)
	}
	regionRows.Close()
	if regionRows.Err() != nil {
		return DiagnosticWorkout{}, http.StatusServiceUnavailable
	}
	rows, err := tx.Query(ctx, `SELECT sequence,longitude,latitude,recorded_at,COALESCE(horizontal_accuracy,0),course,course_accuracy
		FROM app.workout_route_points WHERE account_id=$1 AND workout_id=$2 ORDER BY sequence LIMIT $3`, accountID, workoutID, routepipeline.OriginalPointLimit+1)
	if err != nil {
		return DiagnosticWorkout{}, http.StatusServiceUnavailable
	}
	defer rows.Close()
	for rows.Next() {
		var point coverage.GeographicObservation
		var recordedAt *time.Time
		if err := rows.Scan(&point.Sequence, &point.Longitude, &point.Latitude, &recordedAt, &point.AccuracyMeters, &point.HeadingDegrees, &point.HeadingAccuracy); err != nil {
			return DiagnosticWorkout{}, http.StatusServiceUnavailable
		}
		if recordedAt != nil {
			point.Time = *recordedAt
		}
		result.Points = append(result.Points, point)
	}
	if rows.Err() != nil {
		return DiagnosticWorkout{}, http.StatusServiceUnavailable
	}
	if len(result.Points) != *pointCount {
		return DiagnosticWorkout{}, http.StatusConflict
	}
	if err := tx.Commit(ctx); err != nil {
		return DiagnosticWorkout{}, http.StatusServiceUnavailable
	}
	result.Mode = DiagnosticMovementMode(result.TypeKey, result.ProviderLabel)
	return result, 0
}

func DiagnosticMovementMode(typeKey, providerLabel string) coverage.MovementMode {
	return routepipeline.MovementMode(typeKey, providerLabel)
}

func (s *Handlers) EvaluateCoverageDiagnostic(ctx context.Context, workout DiagnosticWorkout, started time.Time, accountID, slotID, requestID uuid.UUID) (result DiagnosticResult, err error) {
	rules := coverage.ExperimentalRules().WithMinimumTraversalMeters(s.Diagnostics.MinimumTraversalMeters)
	var snapshot apicore.CoverageDiagnosticSnapshot
	if s.Diagnostics.Reader != nil {
		if len(workout.TargetGenerations) == 0 {
			return DiagnosticResult{}, osm.ErrMatcherReplicaNotReady
		}
		snapshot, err = s.Diagnostics.Reader.Begin(ctx, workout.TargetGenerations,
			func(ctx context.Context, clusterKey string, keys []string) (string, error) {
				return s.AssignDiagnosticMatcherReader(ctx, accountID, slotID, requestID, clusterKey, keys)
			}, func(ctx context.Context) error {
				return s.ClearDiagnosticMatcherReader(ctx, accountID, slotID, requestID)
			})
	} else if s.Diagnostics.Begin != nil {
		snapshot, err = s.Diagnostics.Begin(ctx)
	} else {
		err = errors.New("coverage diagnostic reader is unavailable")
	}
	if err != nil {
		return DiagnosticResult{}, err
	}
	defer func() {
		closeCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
		defer cancel()
		_ = snapshot.Close(closeCtx)
		confirmation, ok := snapshot.(interface{ PhysicalConnectionClosed() bool })
		if ok && !confirmation.PhysicalConnectionClosed() || !ok && s.Diagnostics.Reader != nil {
			result = DiagnosticResult{}
			err = errors.Join(err, readerplacement.ErrCleanupUnconfirmed)
		}
	}()
	result = DiagnosticResult{RunID: uuid.Must(uuid.NewV7()), Workout: workout, MinimumTraversalMeters: rules.MinTraversalLengthMeters}
	var candidates diagnosticCandidates
	var observe func([]osm.MatcherObservation, []osm.MatcherCandidate)
	if workout.IncludeRejected {
		observe = candidates.observe
	}
	evaluated, err := routepipeline.Evaluate(ctx, snapshot, workout.Points, routepipeline.Config{
		Rules: rules, Sampling: coverage.ExperimentalSamplingRules(), RoadGeometry: s.Diagnostics.RoadGeometry,
		MovementMode: workout.Mode, Limits: routepipeline.DefaultLimits(),
		RecoverProcessingLimits: true, MemoizeSnapshot: true,
		ObserveCandidates: observe,
	})
	if err != nil {
		return DiagnosticResult{}, err
	}
	result.Counts = generated.CoverageDiagnosticCounts{
		OriginalPoints: evaluated.Counts.OriginalPoints, SampledPoints: evaluated.Counts.SampledPoints,
		MatchedPoints: evaluated.Counts.MatchedPoints, AmbiguousPoints: evaluated.Counts.AmbiguousPoints,
		UnmatchedPoints: evaluated.Counts.UnmatchedPoints, RejectedPoints: evaluated.Counts.RejectedPoints,
		Traversals: evaluated.Counts.Traversals, Portions: evaluated.Counts.Portions, UniqueSegments: evaluated.Counts.UniqueSegments,
		DurationMilliseconds: int(time.Since(started).Milliseconds()),
	}
	result.Generations, result.UnavailableRegions = evaluated.Generations, evaluated.UnavailableRegions
	for _, evidence := range evaluated.Evidence {
		result.Evidence = append(result.Evidence, DiagnosticEvidence{ID: uuid.Must(uuid.NewV7()), Portion: evidence.Portion, Class: evidence.Class, Clipped: evidence.Clipped})
	}
	if workout.IncludeRejected {
		if err := candidates.appendRejected(ctx, snapshot, &result); err != nil {
			return DiagnosticResult{}, err
		}
	}
	slog.Info("coverage diagnostic evaluation summary",
		"movement_mode", workout.Mode, "windows", evaluated.Stats.Windows,
		"raw_candidates", evaluated.Stats.Candidates, "suppressed_candidates", evaluated.Stats.Suppressed,
		"graph_nodes", evaluated.Stats.GraphNodes, "graph_edges", evaluated.Stats.GraphEdges,
		"invalid_clips", evaluated.Stats.InvalidClips,
		"no_candidate_splits", evaluated.Stats.Splits[coverage.SplitNoCandidate],
		"network_splits", evaluated.Stats.Splits[coverage.SplitNetwork],
		"temporal_splits", evaluated.Stats.Splits[coverage.SplitTemporal],
		"spatial_splits", evaluated.Stats.Splits[coverage.SplitSpatial],
		"matched", result.Counts.MatchedPoints, "ambiguous", result.Counts.AmbiguousPoints,
		"unmatched", result.Counts.UnmatchedPoints, "rejected", result.Counts.RejectedPoints)
	return result, nil
}

func ValidDiagnosticClip(clip osm.MatcherClippedPortion) bool {
	return routepipeline.ValidClip(clip)
}

func DiagnosticErrorStatus(ctx context.Context, err error) int {
	var limit *routepipeline.LimitError
	var evaluationLimit *coverage.OSMEvaluationLimitError
	var bounds *osm.MatcherBoundsError
	var overflow *osm.MatcherOverflowError
	// A positive processing-limit cause remains permanent even if its budget expires.
	if errors.As(err, &limit) || errors.As(err, &evaluationLimit) || errors.As(err, &bounds) || errors.As(err, &overflow) {
		return http.StatusRequestEntityTooLarge
	}
	if errors.Is(ctx.Err(), context.DeadlineExceeded) || errors.Is(err, context.DeadlineExceeded) {
		return http.StatusGatewayTimeout
	}
	return http.StatusServiceUnavailable
}

func WriteDiagnosticProblem(w http.ResponseWriter, r *http.Request, status int) {
	switch status {
	case http.StatusNotFound:
		apicore.WriteProblem(w, r, status, "Not Found", "workout was not found")
	case http.StatusConflict:
		apicore.WriteProblem(w, r, status, "Conflict", "workout route changed or is not ready for diagnostics")
	case http.StatusRequestEntityTooLarge:
		apicore.WriteProblem(w, r, status, "Content Too Large", "workout or diagnostic evidence exceeds the allowed bound")
	case http.StatusGatewayTimeout:
		apicore.WriteProblem(w, r, status, "Gateway Timeout", "coverage diagnostic timed out; result is inconclusive and does not indicate a production matching failure")
	default:
		apicore.WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "coverage diagnostic could not be completed")
	}
}

func (s *Handlers) PersistCoverageDiagnostic(ctx context.Context, accountID uuid.UUID, result *DiagnosticResult) (bool, error) {
	generations := make([]map[string]any, 0, len(result.Generations))
	for _, generation := range result.Generations {
		header := ""
		if generation.SourceHeaderTimestamp != nil {
			header = generation.SourceHeaderTimestamp.Format(time.RFC3339Nano)
		}
		generations = append(generations, map[string]any{"regionId": generation.RegionID, "generation": generation.GenerationID,
			"sourceUrl": generation.SourceURL, "sourceSha256": base64.StdEncoding.EncodeToString(generation.SourceSHA256),
			"sourceHeaderTimestamp": header, "importerVersion": generation.ImporterVersion,
			"derivationVersion": generation.DerivationVersion, "promotedAt": generation.PromotedAt.Format(time.RFC3339Nano)})
	}
	evidence := make([]map[string]any, 0, len(result.Evidence))
	for ordinal, item := range result.Evidence {
		locality := any(nil)
		if item.Clipped.LocalityRelationID != nil {
			locality = *item.Clipped.LocalityRelationID
		}
		evidence = append(evidence, map[string]any{"id": item.ID, "ordinal": ordinal, "segmentId": item.Clipped.SegmentID,
			"direction": item.Clipped.Direction, "regionId": item.Clipped.RegionID, "generation": item.Clipped.GenerationID,
			"derivationVersion": item.Clipped.DerivationVersion, "logicalPathId": item.Clipped.LogicalPathID,
			"localityRelationId": locality, "sourceWayId": item.Clipped.SourceWayID, "sourceWayVersion": item.Clipped.SourceWayVersion,
			"sourceFromFraction": item.Clipped.SourceFromFraction, "sourceToFraction": item.Clipped.SourceToFraction,
			"traversedMeters": item.Clipped.LengthMeters, "evidenceClass": item.Class, "geometry": json.RawMessage(item.Clipped.GeoJSON)})
	}
	generationJSON, err := json.Marshal(generations)
	if err != nil {
		return false, err
	}
	evidenceJSON, err := json.Marshal(evidence)
	if err != nil {
		return false, err
	}
	tx, err := s.AccountTransaction(ctx, accountID)
	if err != nil {
		return false, err
	}
	defer tx.Rollback(ctx)
	outcome := "evaluated"
	if !hasSelectedDiagnosticEvidence(result.Evidence) {
		outcome = "no-evidence"
	}
	var persisted bool
	err = tx.QueryRow(ctx, `SELECT app.persist_coverage_diagnostic($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)`,
		accountID, result.RunID, result.Workout.ID, result.Workout.Revision, result.Workout.Digest,
		coverage.ExperimentalRules().Version, coverage.ExperimentalSamplingRules().Version, coverage.CurrentPathPolicyVersion,
		result.Workout.Mode, s.Diagnostics.MinimumTraversalMeters, outcome, result.Counts.OriginalPoints, result.Counts.SampledPoints, result.Counts.MatchedPoints,
		result.Counts.AmbiguousPoints, result.Counts.UnmatchedPoints, result.Counts.RejectedPoints, result.Counts.Traversals,
		result.Counts.Portions, result.Counts.UniqueSegments, result.Counts.DurationMilliseconds, generationJSON, evidenceJSON).Scan(&persisted)
	if err != nil || !persisted {
		return persisted, err
	}
	if err := tx.QueryRow(ctx, `SELECT created_at FROM app.coverage_diagnostic_runs WHERE account_id=$1 AND id=$2`, accountID, result.RunID).Scan(&result.CreatedAt); err != nil {
		return false, err
	}
	return true, tx.Commit(ctx)
}

func DiagnosticResponse(result DiagnosticResult) generated.CoverageDiagnosticRun {
	response := generated.CoverageDiagnosticRun{
		Id: apicore.CompactUUID(result.RunID), WorkoutId: apicore.CompactUUID(result.Workout.ID), RouteRevision: result.Workout.Revision,
		RulesVersion: generated.CoverageExperimentalV1, SamplingVersion: generated.CoverageSamplingExperimentalV1,
		PathPolicyVersion: generated.CoveragePathPolicyExperimentalV83, MovementMode: generated.CoverageDiagnosticRunMovementMode(result.Workout.Mode),
		MinimumTraversalMeters: result.MinimumTraversalMeters, Counts: result.Counts, CreatedAt: result.CreatedAt,
		Generations: make([]generated.CoverageDiagnosticGeneration, 0, len(result.Generations)),
		Overlay:     generated.CoverageDiagnosticEvidenceCollection{Type: generated.CoverageDiagnosticEvidenceCollectionTypeFeatureCollection, Features: make([]generated.CoverageDiagnosticEvidenceFeature, 0, len(result.Evidence))},
		Labels:      generated.CoverageDiagnosticLabels{Segments: []generated.CoverageDiagnosticSegmentLabel{}}, UnavailableRegions: []generated.CoverageDiagnosticUnavailableRegion{},
	}
	response.Outcome = generated.CoverageDiagnosticRunOutcomeEvaluated
	if !hasSelectedDiagnosticEvidence(result.Evidence) {
		response.Outcome = generated.CoverageDiagnosticRunOutcomeNoEvidence
	}
	for _, generation := range result.Generations {
		item := generated.CoverageDiagnosticGeneration{RegionId: generation.RegionID, Generation: generation.GenerationID,
			SourceUrl: generation.SourceURL, SourceSha256: hex.EncodeToString(generation.SourceSHA256), ImporterVersion: generation.ImporterVersion,
			DerivationVersion: generation.DerivationVersion, PromotedAt: generation.PromotedAt}
		if generation.SourceHeaderTimestamp != nil {
			item.SourceHeaderTimestamp.Set(*generation.SourceHeaderTimestamp)
		} else {
			item.SourceHeaderTimestamp.SetNull()
		}
		response.Generations = append(response.Generations, item)
	}
	for _, region := range result.UnavailableRegions {
		response.UnavailableRegions = append(response.UnavailableRegions, generated.CoverageDiagnosticUnavailableRegion{RegionId: region.RegionID, DisplayName: region.DisplayName})
	}
	for ordinal, item := range result.Evidence {
		var geometry generated.GeoJSONLineString
		_ = json.Unmarshal(item.Clipped.GeoJSON, &geometry)
		properties := generated.CoverageDiagnosticEvidenceProperties{PortionOrdinal: ordinal, PhysicalSegmentId: apicore.CompactUUID(item.Clipped.SegmentID),
			Direction: generated.CoverageDiagnosticEvidencePropertiesDirection(item.Clipped.Direction), RegionId: item.Clipped.RegionID,
			Generation: item.Clipped.GenerationID, TraversedMeters: item.Clipped.LengthMeters,
			EvidenceClass: generated.CoverageDiagnosticEvidencePropertiesEvidenceClass(item.Class)}
		var tags map[string]string
		if json.Unmarshal(item.Clipped.Tags, &tags) == nil && len(tags) > 0 {
			properties.Tags = &tags
		}
		response.Overlay.Features = append(response.Overlay.Features, generated.CoverageDiagnosticEvidenceFeature{
			Type: generated.CoverageDiagnosticEvidenceFeatureTypeFeature, Geometry: geometry,
			Properties: properties,
		})
	}
	return response
}

func (s *Handlers) UpdateCoverageDiagnosticLabels(w http.ResponseWriter, r *http.Request, runID generated.UUIDInput, params generated.UpdateCoverageDiagnosticLabelsParams) {
	if s.Diagnostics == nil || !s.Diagnostics.Enabled {
		apicore.WriteProblem(w, r, http.StatusNotFound, "Not Found", "resource was not found")
		return
	}
	session, ok := s.RequireSession(w, r, "user")
	if !ok || !apicore.RequireCSRF(w, r, session, params.XCSRFToken) {
		return
	}
	id, valid := apicore.ParseCompactUUID(runID)
	if !valid {
		apicore.WriteProblem(w, r, http.StatusBadRequest, "Bad Request", "diagnostic run ID is invalid")
		return
	}
	var patch generated.CoverageDiagnosticLabelsPatch
	if err := json.NewDecoder(r.Body).Decode(&patch); err != nil {
		apicore.WriteProblem(w, r, http.StatusBadRequest, "Bad Request", "request does not match the API contract")
		return
	}
	seen := make(map[int]struct{}, len(patch.Segments))
	for _, label := range patch.Segments {
		if _, duplicate := seen[label.PortionOrdinal]; duplicate {
			apicore.WriteProblem(w, r, http.StatusBadRequest, "Bad Request", "segment labels must reference unique evidence portions")
			return
		}
		seen[label.PortionOrdinal] = struct{}{}
	}
	tx, err := s.AccountTransaction(r.Context(), *session.AccountID)
	if err != nil {
		WriteDiagnosticProblem(w, r, http.StatusServiceUnavailable)
		return
	}
	defer tx.Rollback(r.Context())
	var exists bool
	if err := tx.QueryRow(r.Context(), `SELECT true FROM app.coverage_diagnostic_runs WHERE account_id=$1 AND id=$2`, *session.AccountID, id).Scan(&exists); errors.Is(err, pgx.ErrNoRows) {
		apicore.WriteProblem(w, r, http.StatusNotFound, "Not Found", "diagnostic run was not found")
		return
	} else if err != nil {
		WriteDiagnosticProblem(w, r, http.StatusServiceUnavailable)
		return
	}
	encoded := make([]map[string]any, 0, len(patch.Segments))
	for _, label := range patch.Segments {
		var evidenceID uuid.UUID
		if err := tx.QueryRow(r.Context(), `SELECT id FROM app.coverage_diagnostic_evidence WHERE account_id=$1 AND run_id=$2 AND portion_ordinal=$3`, *session.AccountID, id, label.PortionOrdinal).Scan(&evidenceID); errors.Is(err, pgx.ErrNoRows) {
			apicore.WriteProblem(w, r, http.StatusBadRequest, "Bad Request", "segment label must reference diagnostic evidence")
			return
		} else if err != nil {
			WriteDiagnosticProblem(w, r, http.StatusServiceUnavailable)
			return
		}
		encoded = append(encoded, map[string]any{"evidenceId": evidenceID, "label": label.Label})
	}
	segmentJSON, _ := json.Marshal(encoded)
	overall := ""
	if patch.Overall != nil {
		overall = string(*patch.Overall)
	}
	if _, err := tx.Exec(r.Context(), `SELECT app.set_coverage_diagnostic_labels($1,$2,$3,$4,$5)`, *session.AccountID, id, patch.Overall != nil, overall, segmentJSON); err != nil {
		WriteDiagnosticProblem(w, r, http.StatusServiceUnavailable)
		return
	}
	labels, err := queryCoverageDiagnosticLabels(r.Context(), tx, *session.AccountID, id)
	if err != nil || tx.Commit(r.Context()) != nil {
		WriteDiagnosticProblem(w, r, http.StatusServiceUnavailable)
		return
	}
	apicore.WriteJSON(w, http.StatusOK, labels)
}

func queryCoverageDiagnosticLabels(ctx context.Context, tx pgx.Tx, accountID, runID uuid.UUID) (generated.CoverageDiagnosticLabels, error) {
	result := generated.CoverageDiagnosticLabels{Segments: []generated.CoverageDiagnosticSegmentLabel{}}
	var overall string
	err := tx.QueryRow(ctx, `SELECT label FROM app.coverage_diagnostic_overall_labels WHERE account_id=$1 AND run_id=$2`, accountID, runID).Scan(&overall)
	if err == nil {
		result.Overall.Set(generated.CoverageDiagnosticLabelsOverall(overall))
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return result, err
	} else {
		result.Overall.SetNull()
	}
	rows, err := tx.Query(ctx, `SELECT evidence.portion_ordinal,label.label FROM app.coverage_diagnostic_segment_labels label
		JOIN app.coverage_diagnostic_evidence evidence ON evidence.account_id=label.account_id AND evidence.run_id=label.run_id AND evidence.id=label.evidence_id
		WHERE label.account_id=$1 AND label.run_id=$2 ORDER BY evidence.portion_ordinal`, accountID, runID)
	if err != nil {
		return result, err
	}
	defer rows.Close()
	for rows.Next() {
		var item generated.CoverageDiagnosticSegmentLabel
		if err := rows.Scan(&item.PortionOrdinal, &item.Label); err != nil {
			return result, err
		}
		result.Segments = append(result.Segments, item)
	}
	sort.Slice(result.Segments, func(i, j int) bool { return result.Segments[i].PortionOrdinal < result.Segments[j].PortionOrdinal })
	return result, rows.Err()
}
