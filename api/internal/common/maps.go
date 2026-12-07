package common

import (
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
)

const (
	MapSelectionLifetime        = 30 * time.Minute
	MaximumTileBytes            = 5 << 20
	MaximumBulkCoverageEntities = 50000
	MaximumBulkCoverageBytes    = 64 << 20
)

const coverageEnglishPreferenceSQL = "COALESCE((SELECT prefer_english_map_labels FROM app.preferences WHERE account_id=$1),false)"
const CoveragePreferredNameSQL = "COALESCE(CASE WHEN " + coverageEnglishPreferenceSQL + " THEN english_name ELSE name END,name,english_name)"
const CoveragePreferredPlaceSQL = "COALESCE(CASE WHEN " + coverageEnglishPreferenceSQL + " THEN english_locality_name ELSE display_locality_name END,display_locality_name,english_locality_name,region_name,region_id)"

func SetNullableString(target interface {
	Set(string)
	SetNull()
}, value *string) {
	if value == nil {
		target.SetNull()
	} else {
		target.Set(*value)
	}
}

func MapTileFunctionUpstreamURL(base, source string, selectionID, accountID, sessionID uuid.UUID, generation int64, z, x, y int) (string, error) {
	parsed, err := url.Parse(base)
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Hostname() == "" ||
		parsed.User != nil || parsed.RawQuery != "" || parsed.Fragment != "" {
		return "", fmt.Errorf("invalid tile service URL")
	}
	if source != "app.raw_route_mvt" && source != "app.coverage_mvt" {
		return "", fmt.Errorf("invalid tile source")
	}
	parsed.Path = strings.TrimRight(parsed.Path, "/") + "/" + source + "/" + strconv.Itoa(z) + "/" + strconv.Itoa(x) + "/" + strconv.Itoa(y)
	query := url.Values{}
	query.Set("target_account_id", accountID.String())
	query.Set("target_session_id", sessionID.String())
	query.Set("target_selection_id", selectionID.String())
	query.Set("target_generation", strconv.FormatInt(generation, 10))
	parsed.RawQuery = query.Encode()
	return parsed.String(), nil
}

func ValidMVTContentType(value string) bool {
	mediaType := strings.ToLower(strings.TrimSpace(strings.Split(value, ";")[0]))
	return mediaType == "application/vnd.mapbox-vector-tile" || mediaType == "application/x-protobuf" || mediaType == "application/octet-stream"
}

func ValidMVTResponse(status int, contentType string) bool {
	return status == http.StatusNoContent || status == http.StatusOK && ValidMVTContentType(contentType)
}
