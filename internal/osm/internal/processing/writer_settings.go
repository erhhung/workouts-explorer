package processing

import (
	"fmt"
	"net/url"
	"os"
	"strings"
)

const writerMemoryOptions = "-c work_mem=64MB -c maintenance_work_mem=256MB"

// WriterDatabaseURL scopes memory to OSM's dedicated writer connections. Explicit
// connection or inherited options retain precedence over the bounded defaults.
func WriterDatabaseURL(raw string) (string, error) {
	if _, _, err := postgresConnectionEnvironment(raw); err != nil {
		return "", err
	}
	parsed, err := url.Parse(raw)
	if err != nil {
		return "", fmt.Errorf("invalid PostgreSQL URL")
	}
	query := parsed.Query()
	options := query.Get("options")
	if options == "" {
		options = os.Getenv("PGOPTIONS")
	}
	query.Set("options", strings.TrimSpace(writerMemoryOptions+" "+options))
	parsed.RawQuery = query.Encode()
	return parsed.String(), nil
}
