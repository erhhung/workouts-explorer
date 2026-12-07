package osm

import (
	"context"
	"net/http"

	catalogimpl "github.com/erhhung/workouts-explorer/internal/osm/internal/catalog"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Provider labels are plain text. Apply word-level title casing, not a region
// name allowlist, while retaining punctuation and existing internal capitals.
func DisplayRegionName(value string) string {
	return catalogimpl.DisplayRegionName(value)
}
func DownloadRegion(ctx context.Context, client *http.Client, region Region, destination string, maximumBytes int64) (result DownloadResult, err error) {
	return catalogimpl.DownloadRegion(ctx, client, region, destination, maximumBytes)
}

type DownloadResult = catalogimpl.DownloadResult

var ErrDownloadTooLarge = catalogimpl.ErrDownloadTooLarge

func FetchGeofabrikCatalog(ctx context.Context, client *http.Client) ([]Region, error) {
	return catalogimpl.FetchGeofabrikCatalog(ctx, client)
}
func FetchRegionMetadata(ctx context.Context, client *http.Client, region Region) (RegionMetadata, error) {
	return catalogimpl.FetchRegionMetadata(ctx, client, region)
}

const GeofabrikIndexURL = catalogimpl.GeofabrikIndexURL

func PromotionEventHead(ctx context.Context, pool *pgxpool.Pool) (int64, error) {
	return catalogimpl.PromotionEventHead(ctx, pool)
}

type Region = catalogimpl.Region
type RegionMetadata = catalogimpl.RegionMetadata

func ResolveRegion(regions []Region, requestedID string) (Region, bool) {
	return catalogimpl.ResolveRegion(regions, requestedID)
}
func SyncCatalog(ctx context.Context, pool *pgxpool.Pool, regions []Region) error {
	return catalogimpl.SyncCatalog(ctx, pool, regions)
}
