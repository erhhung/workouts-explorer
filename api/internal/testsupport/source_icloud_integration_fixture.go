package testsupport

import (
	"context"
	"testing"

	apiapp "github.com/erhhung/workouts-explorer/api"
	"github.com/erhhung/workouts-explorer/internal/sourceconfig"
	"github.com/erhhung/workouts-explorer/internal/sourcecrypto"
	"github.com/google/uuid"
)

func AssertCurrentICloudConfig(t *testing.T, server *apiapp.Server, accountID, sourceID uuid.UUID, expected sourceconfig.ICloud) {
	t.Helper()
	record, err := server.ReadSource(context.Background(), accountID, sourceID, false)
	if err != nil {
		t.Fatal(err)
	}
	plaintext, err := server.SourceKeys.Decrypt(sourcecrypto.Context{Purpose: sourcecrypto.SourceConfig, AccountID: accountID, RecordID: sourceID}, record.ConfigEnvelope)
	if err != nil {
		t.Fatal(err)
	}
	current, _, err := sourceconfig.DecodeICloud(plaintext)
	if err != nil || current != expected {
		t.Fatal("partial PATCH did not preserve omitted credentials")
	}
}
