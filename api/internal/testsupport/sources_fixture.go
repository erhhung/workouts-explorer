package testsupport

import (
	"strings"
	"testing"

	"github.com/erhhung/workouts-explorer/internal/sourceconfig"
)

func TestICloudConfig() sourceconfig.ICloud {
	return sourceconfig.ICloud{Version: 1, Path: "Auto Export/Example", AppleID: "apple-canary@example.test", Password: "cGFzc3dvcmQtY2FuYXJ5LXN5bnRoZXRpYw", Cookies: "cookie-canary=synthetic; other=value", TrustToken: "trust-canary", ClientID: "synthetic-client"}
}

func AssertICloudRedacted(t *testing.T, encoded []byte) {
	t.Helper()
	config := TestICloudConfig()
	for _, forbidden := range []string{"appleId", "password", "cookies", "trustToken", config.AppleID, config.Password, config.Cookies, config.TrustToken} {
		if strings.Contains(string(encoded), forbidden) {
			t.Fatalf("source response contains a private field or canary: %s", forbidden)
		}
	}
}
