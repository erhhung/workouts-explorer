-- +goose Up
CREATE TABLE osm_catalog.generation_promotion_checks (
    generation_id bigint PRIMARY KEY REFERENCES osm_catalog.generations(id) ON DELETE CASCADE,
    revision bigint NOT NULL DEFAULT 0,
    started_revision bigint,
    manifest jsonb,
    validation_fence text,
    validated_revision bigint,
    report jsonb,
    validated_at timestamptz
);
REVOKE ALL ON osm_catalog.generation_promotion_checks FROM PUBLIC;

-- +goose StatementBegin
CREATE FUNCTION osm_catalog.promotion_candidate_manifest(build_schema name,build_id bigint)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog AS $function$
 SELECT jsonb_agg(jsonb_build_object('name',c.relname,'oid',c.oid,'file',c.relfilenode,
   'kind',c.relkind,'persistence',c.relpersistence,'owner',c.relowner,'acl',c.relacl,
   'columns',(SELECT jsonb_agg(jsonb_build_array(attnum,attname,atttypid,atttypmod,attnotnull,attisdropped) ORDER BY attnum)
     FROM pg_attribute WHERE attrelid=c.oid AND attnum>0),
   'constraints',(SELECT jsonb_agg(jsonb_build_array(conname,contype,convalidated,pg_get_constraintdef(oid)) ORDER BY conname)
     FROM pg_constraint WHERE conrelid=c.oid),
   'indexes',(SELECT jsonb_agg(jsonb_build_array(indexrelid,indisvalid,indisready,pg_get_indexdef(indexrelid)) ORDER BY indexrelid)
     FROM pg_index WHERE indrelid=c.oid),
   'triggers',(SELECT jsonb_agg(jsonb_build_array(tgname,tgenabled,pg_get_triggerdef(oid)) ORDER BY tgname)
     FROM pg_trigger WHERE tgrelid=c.oid AND NOT tgisinternal)) ORDER BY c.relname)
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname=build_schema AND c.relname IN('ways_g'||build_id,'localities_g'||build_id,'path_segments_g'||build_id,'logical_paths')
   AND c.relkind='r' AND c.relpersistence='p';
$function$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION osm_catalog.promotion_candidate_manifest(name,bigint) FROM PUBLIC;

-- +goose StatementBegin
CREATE FUNCTION osm_catalog.invalidate_promotion_validation() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,osm_catalog AS $function$
BEGIN
 UPDATE osm_catalog.generation_promotion_checks SET revision=revision+1,
   validated_revision=NULL,report=NULL,validated_at=NULL WHERE generation_id=TG_ARGV[0]::bigint;
 RETURN NULL;
END;
$function$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION osm_catalog.invalidate_promotion_validation() FROM PUBLIC;

-- +goose StatementBegin
CREATE FUNCTION osm_catalog.begin_promotion_validation(build_id bigint,build_schema name) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog,osm_catalog AS $function$
DECLARE relation_name text; stage_fence text; candidate_manifest jsonb;
BEGIN
 IF build_schema::text<>'osm_build_'||build_id OR NOT EXISTS(SELECT 1 FROM osm_catalog.generations
   WHERE id=build_id AND schema_name=build_schema AND state IN('building','evaluating')) THEN
   RAISE EXCEPTION 'invalid promotion validation candidate';
 END IF;
 SELECT fence INTO STRICT stage_fence FROM osm_catalog.generation_stages
   WHERE generation_id=build_id AND stage='validate' AND state='running';
 INSERT INTO osm_catalog.generation_promotion_checks(generation_id) VALUES(build_id) ON CONFLICT DO NOTHING;
 FOREACH relation_name IN ARRAY ARRAY['ways_g'||build_id,'localities_g'||build_id,'path_segments_g'||build_id,'logical_paths'] LOOP
   EXECUTE format('LOCK TABLE %I.%I IN SHARE MODE',build_schema,relation_name);
   EXECUTE format('DROP TRIGGER IF EXISTS candidate_promotion_revision ON %I.%I',build_schema,relation_name);
   EXECUTE format('CREATE TRIGGER candidate_promotion_revision AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON %I.%I FOR EACH STATEMENT EXECUTE FUNCTION osm_catalog.invalidate_promotion_validation(%L)',build_schema,relation_name,build_id);
 END LOOP;
 candidate_manifest:=osm_catalog.promotion_candidate_manifest(build_schema,build_id);
 IF jsonb_array_length(candidate_manifest) IS DISTINCT FROM 4 THEN RAISE EXCEPTION 'incomplete promotion candidate manifest'; END IF;
 UPDATE osm_catalog.generation_promotion_checks SET started_revision=revision,manifest=candidate_manifest,
   validation_fence=stage_fence,validated_revision=NULL,report=NULL,validated_at=NULL WHERE generation_id=build_id;
END;
$function$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION osm_catalog.begin_promotion_validation(bigint,name) FROM PUBLIC;

-- +goose StatementBegin
CREATE FUNCTION osm_catalog.seal_promotion_validation(build_id bigint,validation jsonb) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog,osm_catalog AS $function$
DECLARE candidate osm_catalog.generations%ROWTYPE; proof osm_catalog.generation_promotion_checks%ROWTYPE; relation_name text; measured jsonb;
BEGIN
 SELECT * INTO STRICT candidate FROM osm_catalog.generations WHERE id=build_id AND state IN('building','evaluating');
 FOREACH relation_name IN ARRAY ARRAY['ways_g'||build_id,'localities_g'||build_id,'path_segments_g'||build_id,'logical_paths'] LOOP
   EXECUTE format('LOCK TABLE %I.%I IN SHARE MODE',candidate.schema_name,relation_name);
 END LOOP;
 SELECT * INTO STRICT proof FROM osm_catalog.generation_promotion_checks WHERE generation_id=build_id FOR UPDATE;
 EXECUTE format('SELECT jsonb_object_agg(metric,value) FROM %I.validation_metrics WHERE metric<>''report''',candidate.schema_name) INTO measured;
 IF proof.revision IS DISTINCT FROM proof.started_revision
 OR measured IS DISTINCT FROM validation
 OR proof.manifest IS DISTINCT FROM osm_catalog.promotion_candidate_manifest(candidate.schema_name,build_id)
 OR NOT EXISTS(SELECT 1 FROM osm_catalog.generation_stages WHERE generation_id=build_id AND stage='validate'
   AND state='running' AND fence=proof.validation_fence AND cursor->>'phase'='seal')
 OR validation @> jsonb_build_object('promotionProofVersion',1,'partitionPrepared',true,
   'preparedRegionId',candidate.region_id,'preparedGenerationId',build_id,'importerVersion',candidate.importer_version,
   'derivationVersion',candidate.derivation_version,'provenanceMismatches',0,'sourceVersionMismatches',0,
   'logicalPathMismatches',0,'invalidWays',0,'invalidPathSegments',0,'orphanPathSegments',0,
   'remainingConnectedAttributionSplits',0,'materialLocalityResiduals',0,'materialParkBoundaryCrossings',0,
   'materialEducationBoundaryCrossings',0,'invalidParkAttributions',0,'materialParkResiduals',0,
   'invalidEducationAttributions',0,'materialEducationResiduals',0,'invalidNationalParkAreas',0,
   'invalidStateParkAreas',0,'missingEndpointIndexes',0) IS NOT TRUE
 OR coalesce((validation->>'ways')::bigint,0)<=0 OR coalesce((validation->>'pathSegments')::bigint,0)<=0 OR coalesce((validation->>'logicalPaths')::bigint,0)<=0 THEN
   RAISE EXCEPTION 'promotion validation proof is stale or incomplete';
 END IF;
 UPDATE osm_catalog.generation_promotion_checks SET validated_revision=revision,report=validation,
   validated_at=clock_timestamp() WHERE generation_id=build_id;
END;
$function$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION osm_catalog.seal_promotion_validation(bigint,jsonb) FROM PUBLIC;

-- +goose StatementBegin
CREATE FUNCTION osm_catalog.promote_prevalidated_generation(promote_region_id text,build_id bigint,build_schema name,validation jsonb)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,osm_catalog AS $function$
DECLARE candidate osm_catalog.generations%ROWTYPE; proof osm_catalog.generation_promotion_checks%ROWTYPE;
 previous osm_catalog.region_storage%ROWTYPE; relation_name text;
 ways_name name:=('ways_g'||build_id)::name;localities_name name:=('localities_g'||build_id)::name;segments_name name:=('path_segments_g'||build_id)::name;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(promote_region_id,0));
 FOREACH relation_name IN ARRAY ARRAY[ways_name::text,localities_name::text,segments_name::text,'logical_paths'] LOOP
   EXECUTE format('LOCK TABLE %I.%I IN SHARE MODE',build_schema,relation_name);
 END LOOP;
 SELECT * INTO STRICT candidate FROM osm_catalog.generations WHERE id=build_id AND region_id=promote_region_id
   AND schema_name=build_schema AND state='validating' FOR UPDATE;
 SELECT * INTO STRICT proof FROM osm_catalog.generation_promotion_checks WHERE generation_id=build_id FOR UPDATE;
 IF build_schema::text<>'osm_build_'||build_id OR candidate.validation IS DISTINCT FROM validation
 OR proof.report IS DISTINCT FROM validation OR proof.validated_revision IS DISTINCT FROM proof.revision
 OR proof.validated_at IS NULL OR proof.manifest IS DISTINCT FROM osm_catalog.promotion_candidate_manifest(build_schema,build_id)
 OR NOT EXISTS(SELECT 1 FROM osm_catalog.generation_stages WHERE generation_id=build_id AND stage='validate'
   AND state='completed' AND fence=proof.validation_fence) THEN RAISE EXCEPTION 'invalid sealed promotion candidate'; END IF;

 -- Expensive data checks were checkpointed under the revision/DDL fence above.
 -- This transaction only switches prepared partitions and publication metadata.
 SELECT * INTO previous FROM osm_catalog.region_storage WHERE region_id=promote_region_id FOR UPDATE;
 IF FOUND THEN
   EXECUTE format('ALTER TABLE osm_canonical.path_segments DETACH PARTITION osm_canonical.%I',previous.path_segments_relation);
   EXECUTE format('ALTER TABLE osm_canonical.localities DETACH PARTITION osm_canonical.%I',previous.localities_relation);
   EXECUTE format('ALTER TABLE osm_canonical.ways DETACH PARTITION osm_canonical.%I',previous.ways_relation);
 END IF;
 EXECUTE format('ALTER TABLE %I.%I SET SCHEMA osm_canonical',build_schema,ways_name);
 EXECUTE format('ALTER TABLE %I.%I SET SCHEMA osm_canonical',build_schema,localities_name);
 EXECUTE format('ALTER TABLE %I.%I SET SCHEMA osm_canonical',build_schema,segments_name);
 EXECUTE format('ALTER TABLE osm_canonical.ways ATTACH PARTITION osm_canonical.%I FOR VALUES IN(%L)',ways_name,promote_region_id);
 EXECUTE format('ALTER TABLE osm_canonical.localities ATTACH PARTITION osm_canonical.%I FOR VALUES IN(%L)',localities_name,promote_region_id);
 EXECUTE format('ALTER TABLE osm_canonical.path_segments ATTACH PARTITION osm_canonical.%I FOR VALUES IN(%L)',segments_name,promote_region_id);
 UPDATE osm_catalog.generations SET state='retired',retired_at=clock_timestamp() WHERE region_id=promote_region_id AND state='active';
 UPDATE osm_catalog.generations SET state='active',validation=promote_prevalidated_generation.validation,
   validated_at=coalesce(candidate.validated_at,proof.validated_at),promoted_at=clock_timestamp(),retired_at=NULL WHERE id=build_id;
 IF previous.region_id IS NOT NULL THEN
   INSERT INTO osm_catalog.storage_gc(region_id,generation_id,object_kind,schema_name,object_name) VALUES
    (promote_region_id,previous.generation_id,'relation','osm_canonical',previous.path_segments_relation),
    (promote_region_id,previous.generation_id,'relation','osm_canonical',previous.localities_relation),
    (promote_region_id,previous.generation_id,'relation','osm_canonical',previous.ways_relation),
    (promote_region_id,previous.generation_id,'build-schema',previous.build_schema,NULL)
   ON CONFLICT(object_kind,schema_name,object_name) DO NOTHING;
 END IF;
 INSERT INTO osm_catalog.storage_gc(region_id,generation_id,object_kind,schema_name,object_name)
 VALUES(promote_region_id,build_id,'build-schema',build_schema,NULL) ON CONFLICT(object_kind,schema_name,object_name) DO NOTHING;
 INSERT INTO osm_catalog.region_storage(region_id,generation_id,ways_relation,localities_relation,path_segments_relation,build_schema,migration_bootstrap)
 VALUES(promote_region_id,build_id,ways_name,localities_name,segments_name,build_schema,false)
 ON CONFLICT(region_id) DO UPDATE SET generation_id=excluded.generation_id,ways_relation=excluded.ways_relation,
   localities_relation=excluded.localities_relation,path_segments_relation=excluded.path_segments_relation,
   build_schema=excluded.build_schema,migration_bootstrap=false,recorded_at=transaction_timestamp();
END;
$function$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION osm_catalog.promote_prevalidated_generation(text,bigint,name,jsonb) FROM PUBLIC;

UPDATE osm_catalog.schema_metadata SET schema_version=12 WHERE singleton;

-- Native catalog enum values.
-- +goose StatementBegin
DO $block$
DECLARE names jsonb:=$names${"Available":"available","Canceled":"canceled","Canceling":"canceling","Deleting":"deleting","Downloading":"downloading","Failed":"failed","Paused":"paused","Pausing":"pausing","Processing":"processing","Ready":"ready","Stale":"stale","Waiting":"waiting","account_deletion":"account-deletion","active_energy_burned":"active-energy-burned","allTime":"all-time","allTimeFirst":"all-time-first","allTimeLatest":"all-time-latest","all_time":"all-time","already_current":"already-current","analyzing_existing_routes":"analyzing-existing-routes","analyzing_imported_routes":"analyzing-imported-routes","automated_sync":"automated-sync","build_schema":"build-schema","cancel_requested":"cancel-requested","cityOrRegion":"city-or-region","collection_limit_exceeded":"collection-limit-exceeded","complete_range":"complete-range","coverage_update":"coverage-update","coverage_update_route":"coverage-update-route","createdAt":"created-at","data_sync":"data-sync","duplicate_object_key":"duplicate-object-key","duplicate_provider_id":"duplicate-provider-id","elevationGain":"elevation-gain","elevation_up":"elevation-up","every_signin":"every-signin","expiresAt":"expires-at","explicit_subset":"explicit-subset","flights_climbed":"flights-climbed","heartRate":"heart-rate","heart_rate_average":"heart-rate-average","heart_rate_maximum":"heart-rate-maximum","heart_rate_minimum":"heart-rate-minimum","incomplete_metric":"incomplete-metric","input_limit_exceeded":"input-limit-exceeded","insufficient_space":"insufficient-space","invalid_data":"invalid-data","invalid_json":"invalid-json","invalid_limits":"invalid-limits","invalid_number":"invalid-number","invalid_optional_route_value":"invalid-optional-route-value","invalid_root":"invalid-root","invalid_route":"invalid-route","invalid_timestamp":"invalid-timestamp","invalid_workout":"invalid-workout","last30Days":"last-30-days","last7Days":"last-7-days","lastMonth":"last-month","lastWeek":"last-week","lastYear":"last-year","local_park":"local_park","manual_ingest":"manual-ingest","manual_ingest_source":"manual-ingest-source","manual_sync":"manual-sync","manual_upload":"manual-upload","map_data_ready":"map-data-ready","mapping_ambiguous":"mapping-ambiguous","mapping_missing":"mapping-missing","matched_unchanged":"matched-unchanged","metric_ambiguous":"metric-ambiguous","metric_invalid":"metric-invalid","metric_missing":"metric-missing","metric_stale":"metric-stale","metrics_unavailable":"metrics-unavailable","national_park":"national_park","nature_reserve":"nature_reserve","nearest_route_boundary":"nearest-route-boundary","nesting_limit_exceeded":"nesting-limit-exceeded","network_gap":"network-gap","newVisit":"new-visit","next_signin":"next-signin","no_candidate":"no-candidate","no_eligible_routes":"no-eligible-routes","no_evidence":"no-evidence","no_matches":"no-matches","no_provider_region":"no-provider-region","not_applicable":"not-applicable","not_found":"not-found","not_latest":"not-latest","not_primary":"not-primary","not_started":"not-started","not_terminal":"not-terminal","now_every_signin":"now-every-signin","osm_bootstrap":"osm-bootstrap","osm_refresh":"osm-refresh","parking_aisle":"parking-aisle","partially_succeeded":"partially-succeeded","pastYear":"past-year","past_year":"past-year","previousVisit":"previous-visit","primary_changed":"primary-changed","primary_unavailable":"primary-unavailable","processing_canceled":"processing-canceled","processing_failed":"processing-failed","processing_limit":"processing-limit","processing_pending":"processing-pending","protected_area":"protected_area","provider_direct":"provider-direct","provider_heart_rate":"provider-heart-rate","queue_full":"queue-full","rangeCount":"range-count","rangeFirst":"range-first","rangeLatest":"range-latest","read_failure":"read-failure","region_not_active":"region-not-active","region_reprocessing_required":"region-reprocessing-required","retry_limit":"retry-limit","route_altitude":"route-altitude","route_boundary":"route-boundary","route_course":"route-course","route_course_accuracy":"route-course-accuracy","route_horizontal_accuracy":"route-horizontal-accuracy","route_read":"route-read","route_speed":"route-speed","route_speed_accuracy":"route-speed-accuracy","route_vertical_accuracy":"route-vertical-accuracy","scheduled_ingest":"scheduled-ingest","scheduled_ingest_source":"scheduled-ingest-source","shared_public":"shared-public","shared_road":"shared-road","skipped_live_owner":"skipped-live-owner","source_connection_check":"source-connection-check","spatial_gap":"spatial-gap","speed_average":"speed-average","speed_maximum":"speed-maximum","state_park":"state_park","step_cadence":"step-cadence","string_limit_exceeded":"string-limit-exceeded","temporal_gap":"temporal-gap","thisMonth":"this-month","thisWeek":"this-week","thisYear":"this-year","timeout_backoff":"timeout-backoff","total_energy":"total-energy","unexpected_unit":"unexpected-unit","unknown_value_limit_exceeded":"unknown-value-limit-exceeded","updating_time_zones":"updating-time-zones","upload_canceled":"upload-canceled","upload_failed":"upload-failed","upload_pending":"upload-pending","workout_deletion":"workout-deletion"}$names$::jsonb;item record;old_value text;new_value text;definition text;
BEGIN
    LOCK TABLE osm_catalog.storage_gc,osm_catalog.generation_storage_blocks,osm_catalog.regions IN ACCESS EXCLUSIVE MODE;
    ALTER TABLE osm_catalog.storage_gc DROP CONSTRAINT storage_gc_object_kind_check;
    ALTER TABLE osm_catalog.storage_gc ADD CONSTRAINT storage_gc_object_kind_check
        CHECK(object_kind IN('relation','build-schema'))NOT VALID;
    UPDATE osm_catalog.storage_gc SET object_kind='build-schema'WHERE object_kind='build_schema';
    ALTER TABLE osm_catalog.storage_gc VALIDATE CONSTRAINT storage_gc_object_kind_check;
    FOR old_value,new_value IN SELECT key,value FROM jsonb_each_text(names) LOOP
        UPDATE osm_catalog.generation_storage_blocks SET reason_code=new_value WHERE reason_code=old_value;
        UPDATE osm_catalog.regions SET metadata_error_code=new_value WHERE metadata_error_code=old_value;
    END LOOP;
    -- Only this application-owned derived value changes; raw OSM tags stay intact.
    UPDATE osm_canonical.path_segments SET tags=jsonb_set(tags,ARRAY['workouts:park_kind'],
        to_jsonb(replace(tags->>'workouts:park_kind','-','_')),false)
        WHERE tags->>'workouts:park_kind' IN('local-park','nature-reserve','protected-area','state-park','national-park');
    FOR item IN SELECT oid,pg_get_functiondef(oid)definition FROM pg_proc
        WHERE pronamespace='osm_catalog'::regnamespace AND prokind='f' LOOP
        definition:=replace(item.definition,quote_literal('build_schema'),quote_literal('build-schema'));
        IF definition IS DISTINCT FROM item.definition THEN EXECUTE definition;END IF;
    END LOOP;
END;
$block$;
-- +goose StatementEnd
-- End native catalog enum values.
-- +goose Down
UPDATE osm_catalog.schema_metadata SET schema_version=11 WHERE singleton;
DROP FUNCTION osm_catalog.promote_prevalidated_generation(text,bigint,name,jsonb);
DROP FUNCTION osm_catalog.seal_promotion_validation(bigint,jsonb);
DROP FUNCTION osm_catalog.begin_promotion_validation(bigint,name);
-- Candidate triggers are removed with their owned schemas before a downgrade.
DROP FUNCTION osm_catalog.invalidate_promotion_validation() CASCADE;
DROP FUNCTION osm_catalog.promotion_candidate_manifest(name,bigint);
DROP TABLE osm_catalog.generation_promotion_checks;
