SELECT set_config('workouts_explorer.osm_region_id', :'OSM_REGION_ID', false);
SET search_path TO :"OSM_BUILD_SCHEMA", public;

CREATE OR REPLACE PROCEDURE rewrite_identity_segments(target_generation bigint)
LANGUAGE plpgsql
AS $procedure$
DECLARE
    saved jsonb;
    phase text;
    cursor_id uuid;
    next_cursor uuid;
    expected_batch bigint;
    processed bigint;
    batch_rows bigint := 0;
    inserted_rows bigint;
    aggregate_rows bigint;
    source_count bigint;
    rewritten_count bigint;
    batch_index bigint;
    batch_total bigint;
    cleanup_index integer;
    cleanup_tables text[] := ARRAY['attribution_identity_segments','attribution_identity_components',
        'attribution_identity_branch_classes','attribution_identity_branch_nodes','attribution_identity_named_roads',
        'attribution_identity_component_overrides','attribution_identity_component_labels'];
    batch_size constant integer := 100000;
BEGIN
    SELECT cursor,batch_count,rows_processed INTO saved,expected_batch,processed
    FROM osm_catalog.generation_stages
    WHERE generation_id=target_generation AND stage='identity-rewrite' FOR UPDATE;
    phase:=coalesce(saved->>'phase','init');
    cursor_id:=NULLIF(saved->>'last_segment_id','')::uuid;
    source_count:=(saved->>'source_count')::bigint;
    batch_index:=coalesce((saved->>'batch_index')::bigint,1);
    cleanup_index:=coalesce((saved->>'cleanup_index')::integer,1);
    IF phase='init' THEN
        DROP TABLE IF EXISTS attribution_identity_edges;
        DROP INDEX IF EXISTS attribution_identity_components_parent_idx;
        CREATE TABLE path_segments_rewritten (
            LIKE path_segments INCLUDING DEFAULTS INCLUDING GENERATED INCLUDING IDENTITY INCLUDING CONSTRAINTS INCLUDING STORAGE INCLUDING COMMENTS,
            PRIMARY KEY(segment_id)
        );
        CREATE TABLE logical_paths_rewritten (
            logical_path_id uuid PRIMARY KEY,locality_relation_id bigint,name text,normalized_name text,broad_class text,
            member_segment_count bigint NOT NULL,member_length_m double precision NOT NULL
        );
        SELECT count(*) INTO source_count FROM path_segments;
        phase:='rows';
    ELSIF phase IN('rows','verify') THEN
        CREATE TEMP TABLE rewrite_keys ON COMMIT DROP AS
        SELECT segment_id FROM path_segments WHERE cursor_id IS NULL OR segment_id>cursor_id
        ORDER BY segment_id LIMIT batch_size;
        GET DIAGNOSTICS batch_rows=ROW_COUNT;
        ANALYZE rewrite_keys;
        IF batch_rows=0 THEN
            cursor_id:=NULL;batch_index:=1;
            IF phase='rows' THEN
                phase:='verify';
            ELSE
                SELECT count(*) INTO rewritten_count FROM path_segments_rewritten;
                IF processed<>source_count OR rewritten_count<>source_count THEN
                    RAISE EXCEPTION 'identity rewrite incomplete: source %, rewritten %, processed %',source_count,rewritten_count,processed;
                END IF;
                phase:='swap';
            END IF;
        ELSE
            SELECT segment_id INTO next_cursor FROM rewrite_keys ORDER BY segment_id DESC LIMIT 1;
            IF phase='verify' THEN
                IF EXISTS(SELECT 1 FROM rewrite_keys key LEFT JOIN path_segments_rewritten rewritten USING(segment_id)
                    WHERE rewritten.segment_id IS NULL) THEN RAISE EXCEPTION 'identity rewrite missing source keys'; END IF;
            ELSE
                -- Keep bounded indexed probes: a hash plan can rescan the whole
                -- region for each keyset, even though only this batch is needed.
                SET LOCAL enable_hashjoin=off;
                SET LOCAL enable_mergejoin=off;
                -- RETURNING materializes only the narrow aggregate metadata, not
                -- another full geometry/JSON staging table for every source row.
                WITH inserted AS (
                    INSERT INTO path_segments_rewritten
                    SELECT segment.segment_id,segment.source_way_id,segment.source_way_version,segment.derivation_version,
                        segment.start_node_index,segment.end_node_index,segment.boundary_piece,
                        segment.start_graph_node_id,segment.end_graph_node_id,
                        coalesce(label_override.replacement_name,segment.name),segment.normalized_name,
                        segment.highway,segment.broad_class,segment.tags,segment.motor_forward_allowed,
                        segment.motor_reverse_allowed,segment.geom,segment.locality_relation_id,
                        CASE WHEN NOT identity.unnamed THEN md5(format(
                            'workouts-explorer/osm-logical-path/v14:group:%s:member:%s:locality:%s',
                            coalesce(label_override.replacement_group_id,identity.group_id),
                            coalesce(label_override.replacement_parent_segment_id,component.parent_segment_id,segment.segment_id),
                            coalesce(segment.locality_relation_id::text,current_setting('workouts_explorer.osm_region_id'))))::uuid
                        ELSE coalesce(component.merged_logical_path_id,md5(format(
                            'workouts-explorer/osm-logical-path/v12:group:%s:member:%s',identity.group_id,segment.segment_id))::uuid) END,
                        segment.length_m
                    FROM rewrite_keys key JOIN path_segments segment USING(segment_id)
                    JOIN attribution_identity_segments identity USING(segment_id)
                    LEFT JOIN attribution_identity_components component ON component.group_id=identity.group_id AND component.segment_id=segment.segment_id
                    LEFT JOIN attribution_identity_component_overrides label_override ON label_override.group_id=identity.group_id
                        AND label_override.parent_segment_id=coalesce(component.parent_segment_id,segment.segment_id)
                        AND label_override.scope_id=coalesce(segment.locality_relation_id::text,current_setting('workouts_explorer.osm_region_id'))
                    RETURNING logical_path_id,locality_relation_id,name,normalized_name,broad_class,length_m
                ), aggregates AS (
                    INSERT INTO logical_paths_rewritten
                    SELECT logical_path_id,min(locality_relation_id),min(name),min(normalized_name),min(broad_class),count(*),sum(length_m)
                    FROM inserted GROUP BY logical_path_id
                    ON CONFLICT(logical_path_id) DO UPDATE SET
                        locality_relation_id=coalesce(least(logical_paths_rewritten.locality_relation_id,excluded.locality_relation_id),logical_paths_rewritten.locality_relation_id,excluded.locality_relation_id),
                        name=coalesce(least(logical_paths_rewritten.name,excluded.name),logical_paths_rewritten.name,excluded.name),
                        normalized_name=coalesce(least(logical_paths_rewritten.normalized_name,excluded.normalized_name),logical_paths_rewritten.normalized_name,excluded.normalized_name),
                        broad_class=coalesce(least(logical_paths_rewritten.broad_class,excluded.broad_class),logical_paths_rewritten.broad_class,excluded.broad_class),
                        member_segment_count=logical_paths_rewritten.member_segment_count+excluded.member_segment_count,
                        member_length_m=logical_paths_rewritten.member_length_m+excluded.member_length_m
                    RETURNING 1
                ) SELECT (SELECT count(*) FROM inserted),(SELECT count(*) FROM aggregates) INTO inserted_rows,aggregate_rows;
                IF inserted_rows<>batch_rows THEN RAISE EXCEPTION 'identity staging is incomplete for rewrite batch'; END IF;
                processed:=processed+batch_rows;
            END IF;
            cursor_id:=next_cursor;batch_index:=batch_index+1;
        END IF;
    ELSIF phase='swap' THEN
        DROP TABLE path_segments;
        ALTER TABLE path_segments_rewritten RENAME TO path_segments;
        DROP TABLE IF EXISTS logical_paths;
        ALTER TABLE logical_paths_rewritten RENAME TO logical_paths;
        phase:='logical-index';batch_index:=1;
    ELSIF phase='logical-index' THEN
        CREATE INDEX logical_paths_locality_name_idx ON logical_paths(locality_relation_id,normalized_name,broad_class);
        phase:='cleanup';batch_index:=1;
    ELSIF phase='cleanup' THEN
        EXECUTE format('DROP TABLE IF EXISTS %I',cleanup_tables[cleanup_index]);
        cleanup_index:=cleanup_index+1;batch_index:=batch_index+1;
        IF cleanup_index>cardinality(cleanup_tables) THEN phase:='analyze-segments';batch_index:=1;END IF;
    ELSIF phase='analyze-segments' THEN
        ALTER TABLE path_segments ALTER COLUMN logical_path_id SET STATISTICS 1000;
        ANALYZE path_segments;
        phase:='analyze-paths';batch_index:=1;
    ELSIF phase='analyze-paths' THEN
        ANALYZE logical_paths;
        ANALYZE attribution_identity_stats;
        PERFORM osm_catalog.complete_generation_stage(target_generation,'identity-rewrite',expected_batch,
            jsonb_build_object('version',3,'phase','done','done',true,'source_count',source_count,
                'last_segment_id',cursor_id,'batch_size',batch_size,'batch_index',1,'batch_total',1),processed);
        RETURN;
    ELSE
        RAISE EXCEPTION 'unknown identity rewrite phase %',phase;
    END IF;
    batch_total:=CASE WHEN phase IN('rows','verify') THEN (source_count+batch_size-1)/batch_size+1
        WHEN phase='cleanup' THEN cardinality(cleanup_tables) ELSE 1 END;
    PERFORM osm_catalog.checkpoint_generation_stage(target_generation,'identity-rewrite',expected_batch,
        jsonb_build_object('version',3,'phase',phase,'last_segment_id',cursor_id,'source_count',source_count,
            'cleanup_index',cleanup_index,'batch_size',batch_size,'batch_index',batch_index,'batch_total',batch_total),processed);
END;
$procedure$;

CALL rewrite_identity_segments(:'OSM_GENERATION_ID'::bigint);
DROP PROCEDURE rewrite_identity_segments(bigint);
