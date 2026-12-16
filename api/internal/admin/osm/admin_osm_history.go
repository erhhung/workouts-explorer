package osm

import (
	"context"
	"encoding/json"

	"github.com/erhhung/workouts-explorer/internal/osm"
)

func (s *Handlers) restoredRegionProgress(ctx context.Context, regions []osm.CatalogRegion, latest map[string]*osm.RegionUpdate) (map[string]*osm.RegionUpdate, error) {
	restored := map[string]*osm.RegionUpdate{}
	var ids []string
	var builds []int64
	for _, region := range regions {
		if update := latest[region.ID]; update == nil || !update.Cleared {
			continue
		}
		if region.Generation != nil && region.BuildID != nil {
			ids, builds = append(ids, region.ID), append(builds, *region.BuildID)
		} else if region.Generation == nil && region.Status == "Available" {
			ids, builds = append(ids, region.ID), append(builds, 0)
		}
	}
	if len(ids) == 0 {
		return restored, nil
	}
	rows, err := s.DB.Query(ctx, `SELECT DISTINCT ON(region_id) `+osm.RegionUpdateJSON+`
		FROM app.osm_region_updates
		JOIN unnest($1::text[],$2::bigint[]) AS baseline(region_key,build_key) ON region_id=region_key
		WHERE state='succeeded' AND NOT (`+osm.RegionUpdateClearedSQL+`)
		AND ((build_key>0 AND promoted AND generation_id=build_key AND operation<>'delete')
			OR (build_key=0 AND operation='delete'))
		ORDER BY region_id,finished_at DESC NULLS LAST,created_at DESC,id DESC`, ids, builds)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var raw []byte
		value := new(osm.RegionUpdate)
		if err := rows.Scan(&raw); err != nil {
			return nil, err
		}
		if err := json.Unmarshal(raw, value); err != nil {
			return nil, err
		}
		restored[value.RegionID] = value
	}
	return restored, rows.Err()
}
