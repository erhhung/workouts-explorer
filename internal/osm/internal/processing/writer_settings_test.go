package processing

import (
	"context"
	"net/url"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
)

func TestWriterSessionMemoryPreservesConnectionAndExplicitOverrides(t *testing.T) {
	t.Setenv("PGOPTIONS", "-c work_mem=16MB -c statement_timeout=0")
	for _, explicit := range []string{"", "-c work_mem=8MB -c maintenance_work_mem=128MB"} {
		raw := "postgresql://fixture:synthetic@localhost:15432/osm?sslmode=disable&application_name=fixture"
		if explicit != "" {
			raw += "&options=" + url.QueryEscape(explicit)
		}
		result, err := WriterDatabaseURL(raw)
		if err != nil {
			t.Fatal(err)
		}
		parsed, err := pgx.ParseConfig(result)
		if err != nil || parsed.Database != "osm" || parsed.User != "fixture" || parsed.Password != "synthetic" || parsed.Port != 15432 {
			t.Fatalf("connection changed: %v", err)
		}
		options := parsed.RuntimeParams["options"]
		want := explicit
		if want == "" {
			want = "-c work_mem=16MB -c statement_timeout=0"
		}
		if !strings.HasPrefix(options, writerMemoryOptions) || !strings.HasSuffix(options, want) {
			t.Fatalf("options precedence changed: %s", options)
		}
	}
}

func TestWriterMemoryAppliesToPostgresSessionIntegration(t *testing.T) {
	raw := os.Getenv("OSM_PERFORMANCE_TEST_URL")
	if raw == "" {
		t.Skip("disposable performance database required")
	}
	t.Setenv("PGOPTIONS", "")
	configured, err := WriterDatabaseURL(raw)
	if err != nil {
		t.Fatal(err)
	}
	config, err := pgx.ParseConfig(configured)
	if err != nil || config.Host != "127.0.0.1" || config.Port != 15432 || !strings.HasPrefix(config.Database, "osm_catalog_test_") {
		t.Fatal("refusing non-fixture database")
	}
	connection, err := pgx.ConnectConfig(context.Background(), config)
	if err != nil {
		t.Fatal(err)
	}
	defer connection.Close(context.Background())
	var work, maintenance string
	if err = connection.QueryRow(context.Background(), `SELECT current_setting('work_mem'),current_setting('maintenance_work_mem')`).Scan(&work, &maintenance); err != nil {
		t.Fatal(err)
	}
	if work != "64MB" || maintenance != "256MB" {
		t.Fatalf("writer session defaults did not apply: %s/%s", work, maintenance)
	}
}
