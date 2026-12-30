SET search_path TO :"OSM_BUILD_SCHEMA", public;

SELECT set_config('workouts_explorer.osm_region_id', :'OSM_REGION_ID', false);

CREATE OR REPLACE PROCEDURE attribute_parks_batched(target_generation bigint)
LANGUAGE plpgsql
AS $procedure$
DECLARE
    cursor_id uuid;
    next_cursor uuid;
    expected_batch bigint;
    processed bigint;
    batch_rows bigint;
    batch_index bigint;
    batch_total bigint;
    phase_rows bigint;
    cursor_rows bigint;
BEGIN
    SELECT NULLIF(cursor->>'last_segment_id', '')::uuid, batch_count, rows_processed,
        (cursor->>'batch_index')::bigint, (cursor->>'batch_total')::bigint
    INTO cursor_id, expected_batch, processed, batch_index, batch_total
    FROM osm_catalog.generation_stages
    WHERE generation_id = target_generation
      AND stage = 'attribute-parks-tags'
    FOR UPDATE;

    IF batch_index IS NULL OR batch_total IS NULL THEN
        SELECT count(*), count(*) FILTER (WHERE cursor_id IS NOT NULL AND segment_id <= cursor_id)
        INTO phase_rows, cursor_rows
        FROM path_segments;
        batch_index := (cursor_rows + 750000 - 1) / 750000 + 1;
        batch_total := (phase_rows + 750000 - 1) / 750000 + 1;
    END IF;

    CREATE TEMP TABLE area_batch_keys ON COMMIT DROP AS
    SELECT segment_id
    FROM path_segments
    WHERE cursor_id IS NULL OR segment_id > cursor_id
    ORDER BY segment_id
    LIMIT 750000;

    GET DIAGNOSTICS batch_rows = ROW_COUNT;
    IF batch_rows = 0 THEN
        PERFORM osm_catalog.complete_generation_stage(
            target_generation,
            'attribute-parks-tags',
            expected_batch,
            jsonb_build_object('version', 1, 'done', true, 'last_segment_id', cursor_id, 'batch_size', 750000,
                'batch_index', batch_index, 'batch_total', batch_total),
            processed
        );
        RETURN;
    END IF;

    SELECT segment_id INTO next_cursor FROM area_batch_keys ORDER BY segment_id DESC LIMIT 1;

    WITH selected AS MATERIALIZED (
        SELECT segment.segment_id,
            park.source_type,
            park.source_id,
            park.version,
            park.name,
            park.normalized_name,
            park.park_kind,
            park.tags,
            CASE
                WHEN park.park_kind = 'state_park' THEN md5(format(
                    'workouts-explorer/osm-state-park/v1:%s:%s:%s',
                    current_setting('workouts_explorer.osm_region_id'),
                    park.source_type,
                    park.source_id
                ))::uuid
                WHEN park.park_kind = 'national_park' THEN md5(format(
                    'workouts-explorer/osm-national-park/v1:%s:%s:%s',
                    current_setting('workouts_explorer.osm_region_id'),
                    park.source_type,
                    park.source_id
                ))::uuid
                ELSE md5(format(
                    'workouts-explorer/osm-park/v1:%s:%s:%s',
                    segment.locality_relation_id,
                    park.source_type,
                    park.source_id
                ))::uuid
            END AS park_id
        FROM area_batch_keys AS key
        JOIN path_segments AS segment USING (segment_id)
        JOIN LATERAL (
            SELECT candidate.*
            FROM park_areas AS candidate
            WHERE candidate.geom && segment.geom
              AND (
                  candidate.park_kind IN ('state_park', 'national_park')
                  OR EXISTS (
                      SELECT 1
                      FROM localities AS locality
                      WHERE locality.relation_id = segment.locality_relation_id
                         AND (locality.tags->>'workouts:locality_kind'='city' OR
                          NOT locality.tags ? 'workouts:locality_kind' AND locality.admin_level=8)
                        AND NULLIF(btrim(locality.name), '') IS NOT NULL
                  )
              )
              AND ST_Covers(candidate.geom, ST_LineInterpolatePoint(segment.geom, 0.5))
              AND ST_Length(
                  ST_CollectionExtract(ST_Difference(segment.geom, candidate.geom), 2)::geography
              ) <= 0.01
            ORDER BY candidate.type_priority,
                candidate.area_m2,
                CASE candidate.source_type WHEN 'relation' THEN 0 ELSE 1 END,
                candidate.source_id
            LIMIT 1
        ) AS park ON true
    )
    UPDATE path_segments AS segment
    SET tags = segment.tags || jsonb_build_object(
        'workouts:park_id', selected.park_id::text,
        'workouts:park_kind', selected.park_kind,
         'workouts:park_name', selected.name,
         'workouts:park_name_en', NULLIF(btrim(selected.tags->>'name:en'),''),
        'workouts:park_normalized_name', selected.normalized_name,
        'workouts:park_source_type', selected.source_type,
        'workouts:park_source_id', selected.source_id,
        'workouts:park_source_version', selected.version
    )
    FROM selected
    WHERE selected.segment_id = segment.segment_id;

    PERFORM osm_catalog.checkpoint_generation_stage(
        target_generation,
        'attribute-parks-tags',
        expected_batch,
        jsonb_build_object('version', 1, 'done', false, 'last_segment_id', next_cursor, 'batch_size', 750000,
            'batch_index', batch_index + 1, 'batch_total', batch_total),
        processed + batch_rows
    );
END;
$procedure$;

CALL attribute_parks_batched(:'OSM_GENERATION_ID'::bigint);

DROP PROCEDURE attribute_parks_batched(bigint);
