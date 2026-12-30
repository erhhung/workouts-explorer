package migrations_test

import "testing"

func TestRawRouteTenantSpatialIndexesPostgreSQL(t *testing.T) {
	db := tileTestDatabases(t)
	for _, index := range []struct {
		name, table string
		columns     []string
		classes     []string
	}{
		{"raw_route_tile_chunks_account_geom_idx", "raw_route_tile_chunks",
			[]string{"account_id", "geom"}, []string{"gist_uuid_ops", "gist_geometry_ops_2d"}},
		{"raw_route_lod_chunks_account_zoom_geom_idx", "raw_route_lod_chunks",
			[]string{"account_id", "zoom_band", "geom"}, []string{"gist_uuid_ops", "gist_int4_ops", "gist_geometry_ops_2d"}},
		{"raw_route_tile_chunks_geom_idx", "raw_route_tile_chunks",
			[]string{"geom"}, []string{"gist_geometry_ops_2d"}},
		{"raw_route_lod_chunks_geom_idx", "raw_route_lod_chunks",
			[]string{"geom"}, []string{"gist_geometry_ops_2d"}},
	} {
		t.Run(index.name, func(t *testing.T) {
			var valid bool
			err := db.migration.QueryRow(db.ctx, `SELECT EXISTS (
				SELECT 1 FROM pg_index idx
				JOIN pg_class relation ON relation.oid=idx.indexrelid
				JOIN pg_class surface ON surface.oid=idx.indrelid
				JOIN pg_am method ON method.oid=relation.relam
				CROSS JOIN LATERAL unnest(idx.indkey::smallint[],idx.indclass::oid[])
					WITH ORDINALITY key(attnum,classid,ordinality)
				JOIN pg_attribute attribute ON attribute.attrelid=surface.oid AND attribute.attnum=key.attnum
				JOIN pg_opclass class ON class.oid=key.classid
				WHERE relation.oid=to_regclass('app.'||$1) AND surface.oid=to_regclass('app.'||$2)
					AND method.amname='gist' AND idx.indisvalid AND idx.indisready AND idx.indislive
					AND NOT idx.indisunique AND NOT idx.indisprimary
					AND idx.indpred IS NULL AND idx.indexprs IS NULL AND idx.indnatts=idx.indnkeyatts
					AND relation.relowner=surface.relowner
					AND surface.relowner='workouts_security_owner'::regrole
					AND surface.relrowsecurity AND surface.relforcerowsecurity
					AND class.opcnamespace='public'::regnamespace
					AND (class.opcname='gist_geometry_ops_2d' OR EXISTS (
						SELECT 1 FROM pg_depend dependency JOIN pg_extension extension ON extension.oid=dependency.refobjid
						WHERE dependency.classid='pg_opclass'::regclass AND dependency.objid=class.oid
							AND dependency.refclassid='pg_extension'::regclass AND dependency.deptype='e'
							AND extension.extname='btree_gist'))
				GROUP BY idx.indexrelid
				HAVING array_agg(attribute.attname::text ORDER BY key.ordinality)=$3::text[]
					AND array_agg(class.opcname::text ORDER BY key.ordinality)=$4::text[]
			)`, index.name, index.table, index.columns, index.classes).Scan(&valid)
			if err != nil || !valid {
				t.Fatalf("invalid tenant/spatial index %s: valid=%t err=%v", index.name, valid, err)
			}
		})
	}
}
