package coverage

// Deferred invalidation is part of runtime 28, not an optional later migration.
const RuntimeDeferredReadinessSQL = `
	SELECT NOT EXISTS (
		SELECT 1 FROM (VALUES
			('app.workout_routes','workout_routes_data_generation_after_write',29,ARRAY[]::text[],NULL::text),
			('app.workouts','workouts_data_generation_after_write',29,ARRAY[]::text[],NULL::text),
			('app.workout_types','workout_types_data_generation_after_update',17,ARRAY['type_key','provider_label'],NULL::text),
			('app.workout_coverage_states','workout_coverage_states_data_generation_after_current',17,ARRAY['processing_finished_at'],
			 '((new.processing_state = ''current''::text) AND (new.processing_finished_at IS DISTINCT FROM old.processing_finished_at))')
		) expected(relation,name,events,columns,qual)
		LEFT JOIN pg_trigger t ON t.tgrelid=to_regclass(expected.relation) AND t.tgname=expected.name
		LEFT JOIN pg_constraint c ON c.oid=t.tgconstraint
		WHERE t.oid IS NULL OR t.tgisinternal OR t.tgenabled<>'O'
			OR t.tgtype<>expected.events OR NOT t.tgdeferrable OR NOT t.tginitdeferred
			OR t.tgfoid<>'app.advance_account_data_generation()'::regprocedure
			OR t.tgnargs<>0 OR t.tgargs<>''::bytea
			OR c.oid IS NULL OR c.contype<>'t' OR c.conname<>expected.name OR c.conrelid<>t.tgrelid
			OR NOT c.condeferrable OR NOT c.condeferred
			OR t.tgattr::text IS DISTINCT FROM COALESCE((
				SELECT string_agg(a.attnum::text,' ' ORDER BY col.ordinality)
				FROM unnest(expected.columns) WITH ORDINALITY col(name,ordinality)
				JOIN pg_attribute a ON a.attrelid=t.tgrelid AND a.attname=col.name AND NOT a.attisdropped),'')
			OR substring(pg_get_triggerdef(t.oid) FROM ' WHEN \((.*)\) EXECUTE FUNCTION ') IS DISTINCT FROM expected.qual
			OR (t.tgqual IS NULL) IS DISTINCT FROM (expected.qual IS NULL)
	)
	AND (SELECT count(*) FROM pg_trigger
		WHERE tgfoid='app.advance_account_data_generation()'::regprocedure AND NOT tgisinternal)=4
	AND EXISTS (SELECT 1 FROM pg_trigger
		WHERE tgrelid='app.accounts'::regclass AND tgname='accounts_data_generation_after_insert'
			AND NOT tgisinternal AND tgenabled='O' AND tgtype=5 AND tgconstraint=0
			AND NOT tgdeferrable AND NOT tginitdeferred AND tgqual IS NULL AND tgattr::text=''
			AND tgfoid='app.seed_account_data_generation()'::regprocedure)
	AND NOT EXISTS (
		SELECT 1 FROM (VALUES
			('app.advance_account_data_generation()',false,'trigger',$body$
DECLARE old_account uuid; new_account uuid;
BEGIN
    IF app.account_purge_active() THEN
        IF TG_LEVEL='STATEMENT' THEN RETURN NULL; END IF;
        IF TG_OP='DELETE' THEN RETURN OLD; END IF;
        RETURN NEW;
    END IF;
    IF TG_OP = 'UPDATE' AND (to_jsonb(OLD) - 'updated_at') IS NOT DISTINCT FROM (to_jsonb(NEW) - 'updated_at') THEN
        RETURN NEW;
    END IF;
    IF TG_OP <> 'INSERT' THEN old_account := OLD.account_id; END IF;
    IF TG_OP <> 'DELETE' THEN new_account := NEW.account_id; END IF;
    PERFORM app.enqueue_coverage_display_invalidations(ARRAY[old_account, new_account]);
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END;
$body$),
			('app.lock_account_data_generation()',true,'bigint',$body$
DECLARE
    current_generation bigint;
BEGIN
    SELECT generation INTO current_generation
      FROM app.account_data_generations
     WHERE account_id = app.current_account_id();
    IF current_generation IS NULL THEN
        RAISE EXCEPTION 'account data generation is unavailable' USING ERRCODE = '55000';
    END IF;
    RETURN current_generation;
END;
$body$)
		) expected(signature,api,result,body)
		LEFT JOIN pg_proc p ON p.oid=to_regprocedure(expected.signature)
		WHERE p.oid IS NULL OR NOT p.prosecdef OR p.provolatile<>'v'
			OR p.prokind<>'f' OR p.prolang<>(SELECT oid FROM pg_language WHERE lanname='plpgsql')
			OR pg_get_userbyid(p.proowner)<>'workouts_security_owner'
			OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, app']
			OR pg_get_function_result(p.oid)<>expected.result
			OR md5(regexp_replace(p.prosrc,'[[:space:]]','','g'))<>
			   md5(regexp_replace(expected.body,'[[:space:]]','','g'))
			OR has_function_privilege('workouts_api',p.oid,'EXECUTE') IS DISTINCT FROM expected.api
			OR EXISTS (SELECT 1 FROM pg_roles r
				WHERE r.rolname IN ('workouts_worker','workouts_coverage_worker','workouts_tiles')
					AND has_function_privilege(r.oid,p.oid,'EXECUTE'))
			OR EXISTS (SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) acl
				WHERE acl.grantee<>p.proowner
					AND (NOT expected.api OR acl.grantee<>'workouts_api'::regrole::oid OR acl.is_grantable))
	)
	AND EXISTS (
		SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('app.fence_ingest_job(uuid,text,uuid,integer)')
			AND p.prosecdef AND p.provolatile='v' AND pg_get_userbyid(p.proowner)='workouts_security_owner'
			AND p.proconfig=ARRAY['search_path=pg_catalog, app']
			AND pg_get_function_result(p.oid)='TABLE(source_id uuid)'
			AND p.prosrc ~* '\mPERFORM\s+1\s+FROM\s+app\s*\.\s*account_data_generations\s+WHERE\s+account_id\s*=\s*target_account\s*;\s*IF\s+NOT\s+FOUND\s+THEN\s+RAISE\s+EXCEPTION\s+''missing account data generation''\s+USING\s+ERRCODE\s*=\s*''55000''\s*;\s*END\s+IF\s*;'
			AND position('''missing account data generation''' IN p.prosrc)>0
			AND (SELECT count(*) FROM regexp_matches(p.prosrc,'\maccount_data_generations\M','gi'))=1
			AND p.prosrc !~* '\m(?:FROM|JOIN)\s+app\s*\.\s*account_data_generations\M[^;]*\mFOR\M'
			AND has_function_privilege('workouts_worker',p.oid,'EXECUTE')
			AND NOT EXISTS (SELECT 1 FROM pg_roles r
				WHERE r.rolname IN ('workouts_api','workouts_coverage_worker','workouts_tiles')
					AND has_function_privilege(r.oid,p.oid,'EXECUTE'))
			AND NOT EXISTS (SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) acl
				WHERE acl.grantee<>p.proowner AND (acl.grantee<>'workouts_worker'::regrole::oid OR acl.is_grantable))
	)
	AND has_table_privilege('workouts_security_owner','app.account_data_generations','SELECT')
	AND has_table_privilege('workouts_security_owner','app.account_data_generations','UPDATE')
	AND has_table_privilege('workouts_api','app.account_data_generations','SELECT')
	AND NOT EXISTS (SELECT 1 FROM pg_roles r
		WHERE r.rolname IN ('workouts_api','workouts_worker','workouts_coverage_worker','workouts_tiles')
			AND (has_table_privilege(r.oid,'app.account_data_generations','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
				OR has_any_column_privilege(r.oid,'app.account_data_generations','INSERT,UPDATE,REFERENCES')))`

const RuntimeCohortReadinessSQL = `
	SELECT to_regprocedure('app.apply_ingest_coverage_batch(uuid,uuid,text,uuid,bigint,jsonb,text,text,text,double precision)') IS NULL
	AND to_regprocedure('app.defer_ingest_coverage_batch(uuid,uuid,text,uuid,bigint,jsonb)') IS NULL
	AND NOT EXISTS (
		SELECT 1 FROM (VALUES
			('app.ingest_coverage_builders','builder_id','uuid'),
			('app.ingest_coverage_builders','account_id','uuid'),
			('app.ingest_coverage_builders','root_job_id','uuid'),
			('app.ingest_coverage_builders','batch_size','integer'),
			('app.ingest_coverage_builders','rules','text'),
			('app.ingest_coverage_builders','sampling','text'),
			('app.ingest_coverage_builders','policy','text'),
			('app.ingest_coverage_builders','minimum','double precision'),
			('app.ingest_coverage_builders','matcher_contract','text'),
			('app.ingest_coverage_prepared','account_id','uuid'),
			('app.ingest_coverage_prepared','workout_id','uuid'),
			('app.ingest_coverage_prepared','builder_id','uuid'),
			('app.ingest_coverage_prepared','event_id','uuid'),
			('app.ingest_coverage_prepared','source_id','uuid'),
			('app.ingest_coverage_prepared','source_file_id','uuid'),
			('app.ingest_coverage_prepared','ingest_job_id','uuid'),
			('app.ingest_coverage_prepared','origin','text'),
			('app.ingest_coverage_prepared','content_sha256','bytea'),
			('app.ingest_coverage_prepared','route_input_sha256','bytea'),
			('app.ingest_coverage_prepared','route_input_revision','bigint'),
			('app.ingest_coverage_prepared','ownership_epoch','bigint'),
			('app.ingest_coverage_prepared','catalog_fingerprint','bytea'),
			('app.ingest_coverage_prepared','generations','jsonb')
		) expected(relation,name,type)
		WHERE NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid=to_regclass(expected.relation)
			AND a.attname=expected.name AND a.atttypid=to_regtype(expected.type) AND a.attnotnull AND NOT a.attisdropped))
	AND NOT EXISTS (
		SELECT 1 FROM (VALUES ('app.ingest_coverage_builders',9),('app.ingest_coverage_prepared',14)) expected(relation,columns)
		WHERE (SELECT count(*) FROM pg_attribute a WHERE a.attrelid=to_regclass(expected.relation)
			AND a.attnum>0 AND NOT a.attisdropped)<>expected.columns)
	AND NOT EXISTS (
		SELECT 1 FROM (VALUES
			('app.ingest_coverage_builders','CHECK (((batch_size >= 1) AND (batch_size <= 1000)))'),
			('app.ingest_coverage_builders','CHECK (((minimum >= (0.1)::double precision) AND (minimum <= (100)::double precision)))'),
			('app.ingest_coverage_prepared','CHECK ((octet_length(content_sha256) = 32))'),
			('app.ingest_coverage_prepared','CHECK ((octet_length(route_input_sha256) = 32))'),
			('app.ingest_coverage_prepared','CHECK ((octet_length(catalog_fingerprint) = 32))'),
			('app.ingest_coverage_prepared','CHECK ((route_input_revision > 0))'),
			('app.ingest_coverage_prepared','CHECK ((ownership_epoch >= 0))'),
			('app.ingest_coverage_prepared','CHECK ((origin = ANY (ARRAY[''normal''::text, ''adopted''::text])))'),
			('app.ingest_coverage_prepared','CHECK (app.valid_coverage_generation_vector(generations))')
		) expected(relation,definition)
		WHERE NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conrelid=to_regclass(expected.relation)
			AND c.contype='c' AND c.convalidated AND pg_get_constraintdef(c.oid)=expected.definition))
	AND NOT EXISTS (
		SELECT 1 FROM (VALUES
			('app.ingest_coverage_builders_pkey','app.ingest_coverage_builders',true,'builder_id'),
			('app.ingest_coverage_builders_account_id_root_job_id_key','app.ingest_coverage_builders',true,'account_id, root_job_id'),
			('app.ingest_coverage_prepared_pkey','app.ingest_coverage_prepared',true,'account_id, workout_id'),
			('app.ingest_coverage_prepared_builder_idx','app.ingest_coverage_prepared',false,'builder_id, workout_id')
		) expected(name,relation,unique_index,columns)
		WHERE NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid JOIN pg_am am ON am.oid=c.relam
			WHERE i.indexrelid=to_regclass(expected.name) AND i.indrelid=to_regclass(expected.relation)
				AND i.indisvalid AND i.indisready AND i.indisunique=expected.unique_index AND am.amname='btree'
				AND i.indpred IS NULL AND NOT i.indnullsnotdistinct
				AND (SELECT string_agg(pg_get_indexdef(i.indexrelid,n,true),', ' ORDER BY n)
					FROM generate_series(1,i.indnkeyatts) n)=expected.columns))
	AND NOT EXISTS (
		SELECT 1 FROM (VALUES
			('app.ingest_coverage_builders','app.accounts','account_id','id'),
			('app.ingest_coverage_builders','app.jobs','root_job_id,account_id','id,account_id'),
			('app.ingest_coverage_prepared','app.ingest_coverage_builders','builder_id','builder_id'),
			('app.ingest_coverage_prepared','app.workouts','workout_id,account_id','id,account_id')
		) expected(relation,parent,columns,parent_columns)
		WHERE NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conrelid=to_regclass(expected.relation)
			AND c.confrelid=to_regclass(expected.parent) AND c.contype='f' AND c.convalidated AND c.confdeltype='c'
			AND (SELECT string_agg(a.attname,',' ORDER BY key.ordinality) FROM unnest(c.conkey) WITH ORDINALITY key(num,ordinality)
				JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=key.num)=expected.columns
			AND (SELECT string_agg(a.attname,',' ORDER BY key.ordinality) FROM unnest(c.confkey) WITH ORDINALITY key(num,ordinality)
				JOIN pg_attribute a ON a.attrelid=c.confrelid AND a.attnum=key.num)=expected.parent_columns))
	AND NOT EXISTS (
		SELECT 1 FROM (VALUES
			('app.ingest_coverage_candidates(uuid,uuid)','proof.account_id=adoption.account_id AND proof.workout_id=adoption.workout_id'),
			('app.ingest_coverage_candidates(uuid,uuid)','proof.source_id=adoption.source_id AND proof.source_file_id=adoption.source_file_id'),
			('app.ingest_coverage_candidates(uuid,uuid)','proof.ingest_job_id=receipt.ingest_job_id AND proof.origin=''adopted'''),
			('app.read_ingest_coverage_batch(uuid,uuid,text,uuid,bigint,uuid,integer,boolean)','app.ingest_coverage_prepared'),
			('app.ingest_coverage_existing_target(uuid,uuid,bigint,bytea,jsonb,text,text,text,double precision)','state.processing_finished_at=child.terminal_at'),
			('app.ingest_coverage_existing_target(uuid,uuid,bigint,bytea,jsonb,text,text,text,double precision)','other.terminal_at>=child.created_at'),
			('app.ingest_coverage_existing_target(uuid,uuid,bigint,bytea,jsonb,text,text,text,double precision)','context.route_input_revision=$3'),
			('app.enqueue_coverage_update_core(uuid,uuid,text,bigint,bigint,text,text,text,double precision,jsonb,boolean)','app.ingest_coverage_existing_target'),
			('app.cleanup_ingest_coverage_origins(uuid,uuid,text,uuid,bigint)','handoff.event_id=retired.event_id'),
			('app.cleanup_ingest_coverage_origins(uuid,uuid,text,uuid,bigint)','handoff.content_sha256=retired.content_sha256'),
			('app.cleanup_ingest_coverage_origins(uuid,uuid,text,uuid,bigint)','request.event_id=receipt.event_id'),
			('app.read_ingest_coverage_batch(uuid,uuid,text,uuid,bigint,uuid,integer,boolean)','app.cleanup_ingest_coverage_origins'),
			('app.read_ingest_coverage_prepared(uuid,uuid,text,uuid,bigint,integer)','app.cleanup_ingest_coverage_origins'),
			('app.seal_ingest_coverage_cohort(uuid,uuid,text,uuid,bigint,uuid,jsonb,integer)','app.cleanup_ingest_coverage_origins'),
			('app.claim_coverage_reconciliation(text,uuid,interval,integer)','app.coverage_reconciliation_queue_due'),
			('app.read_coverage_reconciliation_routes(uuid,bigint,text,uuid,uuid,integer)','source.account_id=workout.account_id AND source.deleted_at IS NULL'),
			('app.apply_ingest_coverage_batch(uuid,uuid,text,uuid,bigint,jsonb,text,text,text,double precision,integer)','INSERT INTO app.ingest_coverage_prepared'),
			('app.apply_ingest_coverage_batch(uuid,uuid,text,uuid,bigint,jsonb,text,text,text,double precision,integer)','decode(item->>''catalogFingerprint'',''hex'')'),
			('app.apply_ingest_coverage_batch(uuid,uuid,text,uuid,bigint,jsonb,text,text,text,double precision,integer)','jsonb_typeof(item->''catalogFingerprint'') IS DISTINCT FROM ''string'''),
			('app.apply_ingest_coverage_batch(uuid,uuid,text,uuid,bigint,jsonb,text,text,text,double precision,integer)','IF outcome IS DISTINCT FROM ''existing'' THEN'),
			('app.read_ingest_coverage_prepared(uuid,uuid,text,uuid,bigint,integer)','app.ingest_coverage_root_terminal'),
			('app.read_ingest_coverage_prepared(uuid,uuid,text,uuid,bigint,integer)','''catalogFingerprint'',encode(prepared.catalog_fingerprint,''hex'')'),
			('app.seal_ingest_coverage_cohort(uuid,uuid,text,uuid,bigint,uuid,jsonb,integer)','targets<builder.batch_size'),
			('app.seal_ingest_coverage_cohort(uuid,uuid,text,uuid,bigint,uuid,jsonb,integer)','app.lock_coverage_target_jobs'),
			('app.seal_ingest_coverage_cohort(uuid,uuid,text,uuid,bigint,uuid,jsonb,integer)','app.coverage_verified_route_digest'),
			('app.seal_ingest_coverage_cohort(uuid,uuid,text,uuid,bigint,uuid,jsonb,integer)','app.coverage_generation_vectors_equal'),
			('app.seal_ingest_coverage_cohort(uuid,uuid,text,uuid,bigint,uuid,jsonb,integer)','catalog_proof IS DISTINCT FROM prepared.catalog_fingerprint'),
			('app.construct_coverage_retry(uuid,uuid,integer,integer)','prior_parent.sealed_ingest_root_id'),
			('app.enqueue_coverage_update_core(uuid,uuid,text,bigint,bigint,text,text,text,double precision,jsonb,boolean)','context.sealed_ingest_root_id IS NULL'),
			('app.claim_coverage_reconciliation(text,uuid,interval,integer)','app.ingest_coverage_builders')
		) expected(signature,fragment)
		LEFT JOIN pg_proc p ON p.oid=to_regprocedure(expected.signature)
		WHERE p.oid IS NULL OR position(expected.fragment IN p.prosrc)=0)
	AND (SELECT p.prosrc !~ 'app[.]enqueue_' FROM pg_proc p
		WHERE p.oid=to_regprocedure('app.apply_ingest_coverage_batch(uuid,uuid,text,uuid,bigint,jsonb,text,text,text,double precision,integer)'))
	AND (SELECT p.prosrc !~ 'app[.]workout_import_events' FROM pg_proc p
		WHERE p.oid=to_regprocedure('app.ingest_coverage_candidates(uuid,uuid)'))`
