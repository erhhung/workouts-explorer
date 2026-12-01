package helm_test

import (
	"os/exec"
	"strings"
	"testing"
)

func TestAutoSyncIntervalDayAliases(t *testing.T) {
	if _, err := exec.LookPath("helm"); err != nil {
		t.Skip("helm required")
	}
	for _, fixture := range []struct{ input, hours string }{{"12h", "12h"}, {"48h", "48h"}, {"1d", "24h"}, {"2d", "48h"}, {"7d", "168h"}} {
		raw, err := helmOutput(exec.Command("helm", "template", "interval-example", chartDir, "--set-string", "worker.autoSyncInterval="+fixture.input))
		if err != nil || !strings.Contains(string(raw), `name: AUTO_SYNC_INTERVAL, value: "`+fixture.hours+`"`) {
			t.Fatalf("interval %s not rendered as %s: %v", fixture.input, fixture.hours, err)
		}
	}
	for _, value := range []string{"0d", "8d"} {
		if _, err := exec.Command("helm", "template", "invalid-interval", chartDir, "--set-string", "worker.autoSyncInterval="+value).CombinedOutput(); err == nil {
			t.Fatal("out-of-range day interval accepted", value)
		}
	}
}
