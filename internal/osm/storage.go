package osm

import (
	storageimpl "github.com/erhhung/workouts-explorer/internal/osm/internal/storage"
)

const DefaultMaximumAge = storageimpl.DefaultMaximumAge
const DefaultPVCTemplate = storageimpl.DefaultPVCTemplate
const DefaultPrometheusURL = storageimpl.DefaultPrometheusURL

type PrometheusStoragePreflight = storageimpl.PrometheusStoragePreflight

const StorageInsufficientSpace = storageimpl.StorageInsufficientSpace
const StorageMappingAmbiguous = storageimpl.StorageMappingAmbiguous
const StorageMappingMissing = storageimpl.StorageMappingMissing
const StorageMetricAmbiguous = storageimpl.StorageMetricAmbiguous
const StorageMetricInvalid = storageimpl.StorageMetricInvalid
const StorageMetricMissing = storageimpl.StorageMetricMissing
const StorageMetricStale = storageimpl.StorageMetricStale

type StorageMetricsConfig = storageimpl.StorageMetricsConfig

func StorageMetricsFromEnv(getenv func(string) string) (StorageMetricsConfig, error) {
	return storageimpl.StorageMetricsFromEnv(getenv)
}

const StorageMetricsUnavailable = storageimpl.StorageMetricsUnavailable
const StorageNotPrimary = storageimpl.StorageNotPrimary

type StoragePreflightCode = storageimpl.StoragePreflightCode
type StoragePreflightError = storageimpl.StoragePreflightError

const StoragePrimaryChanged = storageimpl.StoragePrimaryChanged
const StoragePrimaryUnavailable = storageimpl.StoragePrimaryUnavailable

type StorageUsage = storageimpl.StorageUsage
type StorageUsageNode = storageimpl.StorageUsageNode

// StorageUsageReader observes the cluster anchored by a configured PostgreSQL PVC.
// It does not apply processing admission policy or require a database connection.
type StorageUsageReader = storageimpl.StorageUsageReader
