package common

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
)

type OsmProcessingSettings struct {
	StorageMetricsConfigured bool      `json:"storageMetricsConfigured"`
	MonitorDatabaseStorage   bool      `json:"monitorDatabaseStorage"`
	Revision                 int64     `json:"revision"`
	UpdatedAt                time.Time `json:"updatedAt"`
}

func ReadOSMProcessingSettings(ctx context.Context, tx pgx.Tx, lock bool) (OsmProcessingSettings, error) {
	query := `SELECT monitor_database_storage,revision,updated_at FROM app.osm_processing_settings WHERE singleton`
	if lock {
		query += " FOR UPDATE"
	}
	var value OsmProcessingSettings
	err := tx.QueryRow(ctx, query).Scan(&value.MonitorDatabaseStorage, &value.Revision, &value.UpdatedAt)
	return value, err
}
