SET search_path TO :"OSM_BUILD_SCHEMA", public;

CREATE TABLE IF NOT EXISTS attribution_identity_component_hooks (
    root_segment_id uuid PRIMARY KEY,
    group_id uuid NOT NULL,
    parent_segment_id uuid NOT NULL
);

CREATE OR REPLACE PROCEDURE propagate_identity_components(target_generation bigint)
LANGUAGE plpgsql
AS $procedure$
DECLARE
    current_cursor jsonb;
    phase text;
    cursor_group uuid;
    cursor_id uuid;
    cursor_node uuid;
    cursor_left uuid;
    cursor_right uuid;
    expected_batch bigint;
    processed bigint;
    batch_rows bigint := 0;
    changed bigint := 0;
    accumulated bigint;
    iteration bigint;
    component_count bigint;
    edge_count bigint;
    merged_count bigint;
    remaining_splits bigint;
    batch_index bigint;
    batch_total bigint;
    phase_rows bigint;
    compress_batch_size constant integer := 250000;
    discover_batch_size constant integer := 250000;
    hook_batch_size constant integer := 100000;
    assign_batch_size constant integer := 100000;
BEGIN
    SELECT cursor,batch_count,rows_processed INTO current_cursor,expected_batch,processed
    FROM osm_catalog.generation_stages
    WHERE generation_id=target_generation AND stage='identity-propagate' FOR UPDATE;
    phase := coalesce(current_cursor->>'phase','compress');
    cursor_group := NULLIF(current_cursor->>'last_group_id','')::uuid;
    cursor_id := NULLIF(current_cursor->>'last_segment_id','')::uuid;
    cursor_node := NULLIF(current_cursor->>'last_node_id','')::uuid;
    cursor_left := NULLIF(current_cursor->>'last_left_id','')::uuid;
    cursor_right := NULLIF(current_cursor->>'last_right_id','')::uuid;
    accumulated := coalesce((current_cursor->>'changed')::bigint,0);
    iteration := coalesce((current_cursor->>'iteration')::bigint,0);
    merged_count := coalesce((current_cursor->>'merged_components')::bigint,0);
    remaining_splits := coalesce((current_cursor->>'remaining_splits')::bigint,0);
    component_count := (current_cursor->>'component_count')::bigint;
    edge_count := (current_cursor->>'edge_count')::bigint;
    IF component_count IS NULL THEN SELECT count(*) INTO component_count FROM attribution_identity_components; END IF;
    IF edge_count IS NULL THEN SELECT count(*) INTO edge_count FROM attribution_identity_edges; END IF;
    batch_index := coalesce((current_cursor->>'batch_index')::bigint,1);

    IF phase IN ('compress','assign') THEN
        CREATE TEMP TABLE component_keys ON COMMIT DROP AS
        SELECT group_id,segment_id FROM attribution_identity_components
        WHERE cursor_group IS NULL OR (group_id,segment_id)>(cursor_group,cursor_id)
        ORDER BY group_id,segment_id
        LIMIT CASE WHEN phase='compress' THEN compress_batch_size ELSE assign_batch_size END;
        GET DIAGNOSTICS batch_rows=ROW_COUNT;
        ANALYZE component_keys;
        IF batch_rows=0 THEN
            cursor_group:=NULL; cursor_id:=NULL; batch_index:=1;
            IF phase='compress' THEN
                -- Four-link pointer jumping reduces full compression passes while
                -- preserving the same monotonic minimum-root fixed point.
                IF accumulated>0 THEN
                    accumulated:=0;
                ELSE
                    TRUNCATE attribution_identity_component_hooks;
                    phase:='hook-discover';
                END IF;
            ELSE
                phase:='verify-edges';
            END IF;
        ELSE
            SELECT group_id,segment_id INTO cursor_group,cursor_id FROM component_keys
            ORDER BY group_id DESC,segment_id DESC LIMIT 1;
            IF phase='compress' THEN
                UPDATE attribution_identity_components node
                SET parent_segment_id=great_parent.parent_segment_id
                FROM component_keys key,attribution_identity_components parent,
                    attribution_identity_components grand_parent,attribution_identity_components great_parent
                WHERE node.group_id=key.group_id AND node.segment_id=key.segment_id
                  AND parent.group_id=node.group_id AND parent.segment_id=node.parent_segment_id
                  AND grand_parent.group_id=node.group_id AND grand_parent.segment_id=parent.parent_segment_id
                  AND great_parent.group_id=node.group_id AND great_parent.segment_id=grand_parent.parent_segment_id
                  AND node.parent_segment_id<>great_parent.parent_segment_id;
                GET DIAGNOSTICS changed=ROW_COUNT;
                accumulated:=accumulated+changed;
            ELSE
                UPDATE attribution_identity_components component
                SET merged_logical_path_id=md5(format('workouts-explorer/osm-logical-path/v12:group:%s:member:%s',component.group_id,component.parent_segment_id))::uuid
                FROM component_keys key WHERE component.group_id=key.group_id AND component.segment_id=key.segment_id;
                SELECT merged_count+count(*) INTO merged_count
                FROM component_keys key JOIN attribution_identity_components component USING(group_id,segment_id)
                WHERE component.segment_id=component.parent_segment_id;
            END IF;
            batch_index:=batch_index+1;
        END IF;
    ELSIF phase IN ('hook-discover','verify-edges') THEN
        CREATE TEMP TABLE component_edge_keys ON COMMIT DROP AS
        SELECT group_id,connecting_node_id,left_segment_id,right_segment_id
        FROM attribution_identity_edges
        WHERE cursor_group IS NULL OR (group_id,connecting_node_id,left_segment_id,right_segment_id)>
            (cursor_group,cursor_node,cursor_left,cursor_right)
        ORDER BY group_id,connecting_node_id,left_segment_id,right_segment_id LIMIT discover_batch_size;
        GET DIAGNOSTICS batch_rows=ROW_COUNT;
        ANALYZE component_edge_keys;
        IF batch_rows=0 THEN
            cursor_group:=NULL;cursor_node:=NULL;cursor_left:=NULL;cursor_right:=NULL;batch_index:=1;
            IF phase='hook-discover' THEN
                phase:='hook';accumulated:=0;
            ELSE
                DROP TABLE IF EXISTS attribution_identity_stats;
                CREATE TABLE attribution_identity_stats AS SELECT edge_count AS logical_id_edges,
                    component_count AS affected_logical_ids,merged_count AS merged_components,
                    0::bigint AS scope_rebased_segments,0::bigint AS scope_rebased_logical_ids,
                    remaining_splits AS remaining_connected_splits;
                DROP TABLE attribution_identity_component_hooks;
                PERFORM osm_catalog.complete_generation_stage(target_generation,'identity-propagate',expected_batch,
                    current_cursor||jsonb_build_object('version',5,'phase','done','batch_index',batch_index,'batch_total',batch_index),processed);
                RETURN;
            END IF;
        ELSE
            SELECT group_id,connecting_node_id,left_segment_id,right_segment_id
            INTO cursor_group,cursor_node,cursor_left,cursor_right FROM component_edge_keys
            ORDER BY group_id DESC,connecting_node_id DESC,left_segment_id DESC,right_segment_id DESC LIMIT 1;
            IF phase='hook-discover' THEN
                -- Component parents remain frozen for the whole discovery pass.
                -- Per-root minimum is associative, so committed batches can merge safely.
                INSERT INTO attribution_identity_component_hooks(root_segment_id,group_id,parent_segment_id)
                SELECT greatest(l.parent_segment_id,r.parent_segment_id),key.group_id,
                    min(least(l.parent_segment_id,r.parent_segment_id)::text)::uuid
                FROM component_edge_keys key
                JOIN attribution_identity_components l ON l.group_id=key.group_id AND l.segment_id=key.left_segment_id
                JOIN attribution_identity_components r ON r.group_id=key.group_id AND r.segment_id=key.right_segment_id
                WHERE l.parent_segment_id<>r.parent_segment_id
                GROUP BY key.group_id,greatest(l.parent_segment_id,r.parent_segment_id)
                ON CONFLICT(root_segment_id) DO UPDATE
                SET parent_segment_id=least(attribution_identity_component_hooks.parent_segment_id,excluded.parent_segment_id)
                WHERE attribution_identity_component_hooks.group_id=excluded.group_id;
            ELSE
                SELECT remaining_splits+count(*) INTO remaining_splits
                FROM component_edge_keys key
                JOIN attribution_identity_components l ON l.group_id=key.group_id AND l.segment_id=key.left_segment_id
                JOIN attribution_identity_components r ON r.group_id=key.group_id AND r.segment_id=key.right_segment_id
                WHERE l.merged_logical_path_id IS DISTINCT FROM r.merged_logical_path_id;
            END IF;
            batch_index:=batch_index+1;
        END IF;
    ELSIF phase='hook' THEN
        CREATE TEMP TABLE component_keys ON COMMIT DROP AS
        SELECT root_segment_id AS segment_id FROM attribution_identity_component_hooks
        WHERE cursor_id IS NULL OR root_segment_id>cursor_id ORDER BY root_segment_id LIMIT hook_batch_size;
        GET DIAGNOSTICS batch_rows=ROW_COUNT;
        ANALYZE component_keys;
        IF batch_rows=0 THEN
            cursor_id:=NULL;batch_index:=1;
            IF accumulated>0 THEN
                iteration:=iteration+1;
                IF iteration>component_count THEN RAISE EXCEPTION 'identity propagation did not converge'; END IF;
                phase:='compress';accumulated:=0;
            ELSE
                phase:='assign';
            END IF;
        ELSE
            SELECT segment_id INTO cursor_id FROM component_keys ORDER BY segment_id DESC LIMIT 1;
            UPDATE attribution_identity_components root SET parent_segment_id=hook.parent_segment_id
            FROM component_keys key JOIN attribution_identity_component_hooks hook ON hook.root_segment_id=key.segment_id
            WHERE root.group_id=hook.group_id AND root.segment_id=hook.root_segment_id AND root.parent_segment_id=root.segment_id;
            GET DIAGNOSTICS changed=ROW_COUNT;
            accumulated:=accumulated+changed;batch_index:=batch_index+1;
        END IF;
    ELSE
        RAISE EXCEPTION 'unknown identity propagation phase %',phase;
    END IF;

    phase_rows:=CASE WHEN phase IN('hook-discover','verify-edges') THEN edge_count ELSE component_count END;
    IF phase='hook' THEN SELECT count(*) INTO phase_rows FROM attribution_identity_component_hooks; END IF;
    batch_total:=(phase_rows+CASE phase WHEN 'compress' THEN compress_batch_size WHEN 'assign' THEN assign_batch_size
        WHEN 'hook' THEN hook_batch_size ELSE discover_batch_size END-1)/
        CASE phase WHEN 'compress' THEN compress_batch_size WHEN 'assign' THEN assign_batch_size
        WHEN 'hook' THEN hook_batch_size ELSE discover_batch_size END+1;
    PERFORM osm_catalog.checkpoint_generation_stage(target_generation,'identity-propagate',expected_batch,
        jsonb_build_object('version',5,'phase',phase,'last_group_id',cursor_group,'last_segment_id',cursor_id,
            'last_node_id',cursor_node,'last_left_id',cursor_left,'last_right_id',cursor_right,'changed',accumulated,
            'iteration',iteration,'component_count',component_count,'edge_count',edge_count,'merged_components',merged_count,
            'remaining_splits',remaining_splits,'batch_size',CASE phase WHEN 'compress' THEN compress_batch_size
                WHEN 'assign' THEN assign_batch_size WHEN 'hook' THEN hook_batch_size ELSE discover_batch_size END,
            'batch_index',batch_index,'batch_total',batch_total),processed+batch_rows);
END;
$procedure$;

CALL propagate_identity_components(:'OSM_GENERATION_ID'::bigint);
DROP PROCEDURE propagate_identity_components(bigint);
