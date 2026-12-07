package common

import (
	"time"

	"github.com/google/uuid"
)

type SourceRecord struct {
	ID              uuid.UUID  `json:"-"`
	DisplayName     string     `json:"-"`
	TypeName        string     `json:"-"`
	AutoSyncEnabled bool       `json:"-"`
	AutoSyncTime    string     `json:"-"`
	Status          string     `json:"-"`
	Generation      int64      `json:"-"`
	ConfigEnvelope  []byte     `json:"-"`
	StatusCode      *string    `json:"-"`
	StatusSummary   *string    `json:"-"`
	CheckedAt       *time.Time `json:"-"`
	CreatedAt       time.Time  `json:"-"`
	UpdatedAt       time.Time  `json:"-"`
}

const SourceSelect = `SELECT id,display_name,type,auto_sync_enabled,app.read_owned_source_sync_time(id),status,generation,config_envelope,status_code,status_summary,checked_at,created_at,updated_at FROM app.sources`

type sourceScanner interface{ Scan(...any) error }

func ScanSource(row sourceScanner) (SourceRecord, error) {
	var value SourceRecord
	err := row.Scan(&value.ID, &value.DisplayName, &value.TypeName, &value.AutoSyncEnabled, &value.AutoSyncTime, &value.Status, &value.Generation, &value.ConfigEnvelope, &value.StatusCode, &value.StatusSummary, &value.CheckedAt, &value.CreatedAt, &value.UpdatedAt)
	return value, err
}

func ParseCompactUUID(value string) (uuid.UUID, bool) {
	if len(value) != 32 && len(value) != 36 {
		return uuid.Nil, false
	}
	id, err := uuid.Parse(value)
	return id, err == nil
}
