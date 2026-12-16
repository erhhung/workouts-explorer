package osm

import (
	"context"
	"encoding/json"

	processingimpl "github.com/erhhung/workouts-explorer/internal/osm/internal/processing"
	"github.com/jackc/pgx/v5/pgxpool"
)

type AttributionBatchPlanner = processingimpl.AttributionBatchPlanner

const CatalogJobJSON = processingimpl.CatalogJobJSON

type CatalogProgress = processingimpl.CatalogProgress
type CatalogRefreshJob = processingimpl.CatalogRefreshJob
type CatalogRegion = processingimpl.CatalogRegion

func CatalogRegionByID(ctx context.Context, pool *pgxpool.Pool, id string) (CatalogRegion, error) {
	return processingimpl.CatalogRegionByID(ctx, pool, id)
}
func CatalogRegions(ctx context.Context, pool *pgxpool.Pool, provider string) ([]CatalogRegion, error) {
	return processingimpl.CatalogRegions(ctx, pool, provider)
}

type CommandPipeline = processingimpl.CommandPipeline

// CompletedCheckpointTasks maps committed pipeline progress to logical UI tasks.
// Validation is deliberately replayed on resume, so its old results are excluded.
func CompletedCheckpointTasks(stage, state string, cursor json.RawMessage) []int {
	return processingimpl.CompletedCheckpointTasks(stage, state, cursor)
}

var DeleteTasks = processingimpl.DeleteTasks

const DerivationVersion = processingimpl.DerivationVersion

func EvaluateIdentities(ctx context.Context, config IdentityEvaluationConfig) (_ IdentityEvaluationReport, err error) {
	return processingimpl.EvaluateIdentities(ctx, config)
}

const ExpectedOsm2pgsql = processingimpl.ExpectedOsm2pgsql
const ExpectedOsmium = processingimpl.ExpectedOsmium

type Generation = processingimpl.Generation
type GenerationBlock = processingimpl.GenerationBlock
type GenerationStage = processingimpl.GenerationStage
type GenerationStageFencer = processingimpl.GenerationStageFencer
type GenerationStatus = processingimpl.GenerationStatus
type IdentityComponentSummary = processingimpl.IdentityComponentSummary
type IdentityContextResult = processingimpl.IdentityContextResult
type IdentityEvaluationBaseline = processingimpl.IdentityEvaluationBaseline
type IdentityEvaluationConfig = processingimpl.IdentityEvaluationConfig
type IdentityEvaluationDurations = processingimpl.IdentityEvaluationDurations
type IdentityEvaluationReport = processingimpl.IdentityEvaluationReport
type IdentityEvaluationSummary = processingimpl.IdentityEvaluationSummary
type IdentityProjectionSummary = processingimpl.IdentityProjectionSummary
type IdentityRegressionResult = processingimpl.IdentityRegressionResult

const ImporterVersion = processingimpl.ImporterVersion
const LegacyImporterVersion = processingimpl.LegacyImporterVersion

type PostgreSQLUpdateStore = processingimpl.PostgreSQLUpdateStore
type ProviderCatalog = processingimpl.ProviderCatalog

func RegionDeletionComplete(ctx context.Context, pool *pgxpool.Pool, request, region string) (bool, error) {
	return processingimpl.RegionDeletionComplete(ctx, pool, request, region)
}

type RegionDownloader = processingimpl.RegionDownloader

func RegionProcessingStatus(promoted bool, importerVersion, derivationVersion int) string {
	return processingimpl.RegionProcessingStatus(promoted, importerVersion, derivationVersion)
}

type RegionUpdate = processingimpl.RegionUpdate

const RegionUpdateJSON = processingimpl.RegionUpdateJSON
const RegionUpdateClearedSQL = processingimpl.RegionUpdateClearedSQL

type RegionUpdateStep = processingimpl.RegionUpdateStep

// Phase spans overlap during propagation. Reconstruct actual unit intervals once
// per update instead of charging another phase's work to its first/last span.
const RegionUpdateStepTimingSQL = processingimpl.RegionUpdateStepTimingSQL

type StageCheckpointStore = processingimpl.StageCheckpointStore
type StageCursorStore = processingimpl.StageCursorStore
type StageFencer = processingimpl.StageFencer
type StageMaintainer = processingimpl.StageMaintainer
type StorageBlockStore = processingimpl.StorageBlockStore
type StoragePreflight = processingimpl.StoragePreflight
type StoragePreflightFunc = processingimpl.StoragePreflightFunc
type ToolVersions = processingimpl.ToolVersions
type UpdatePipeline = processingimpl.UpdatePipeline
type UpdateProgress = processingimpl.UpdateProgress
type UpdateReporter = processingimpl.UpdateReporter
type UpdateStore = processingimpl.UpdateStore
type UpdateTaskDefinition = processingimpl.UpdateTaskDefinition

// This is the public logical inventory, not the number of SQL invocations.
// Propagation may revisit compress/hook while retaining the same task rows.
var UpdateTasks = processingimpl.UpdateTasks

type Updater = processingimpl.Updater
type UpdaterLocker = processingimpl.UpdaterLocker

// WriterDatabaseURL scopes memory to OSM's dedicated writer connections. Explicit
// connection or inherited options retain precedence over the bounded defaults.
func WriterDatabaseURL(raw string) (string, error) {
	return processingimpl.WriterDatabaseURL(raw)
}
