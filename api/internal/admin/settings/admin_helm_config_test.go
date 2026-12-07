package settings_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	adminsettings "github.com/erhhung/workouts-explorer/api/internal/admin/settings"
	"github.com/erhhung/workouts-explorer/internal/helmconfig"
)

func TestHelmSnapshotReloadAndUnavailableBoundaries(t *testing.T) {
	file := filepath.Join(t.TempDir(), "snapshot.json")
	if _, err := adminsettings.ReadHelmConfiguration(file); err == nil {
		t.Fatal("missing snapshot accepted")
	}
	_ = os.WriteFile(file, []byte(`{"status":"pending"}`), 0600)
	if _, err := adminsettings.ReadHelmConfiguration(file); err == nil {
		t.Fatal("pending snapshot accepted")
	}
	for _, revision := range []int{1, 2} {
		snapshot := helmconfig.Build(helmconfig.Reference{ReleaseName: "test", Revision: revision}, map[string]any{"enabled": true}, map[string]any{}, helmconfig.Documentation{}, helmconfig.Policy{RedactedKeyPaths: []string{}})
		data, _ := json.Marshal(snapshot)
		_ = os.WriteFile(file, data, 0600)
		actual, err := adminsettings.ReadHelmConfiguration(file)
		if err != nil || actual.Revision != revision {
			t.Fatal("mounted snapshot was not reloaded", err)
		}
	}
	_ = os.WriteFile(file, make([]byte, helmconfig.MaxSnapshotBytes+1), 0600)
	if _, err := adminsettings.ReadHelmConfiguration(file); err == nil {
		t.Fatal("oversized snapshot accepted")
	}
}
