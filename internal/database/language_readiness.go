package database

// Bilingual caches extend presentation without changing canonical readiness pins.
const runtimeLanguageReadinessSQL = `
SELECT $1<33 OR (
 NOT EXISTS(SELECT 1 FROM (VALUES
  ('app.map_selection_coverage_labels(uuid,uuid,uuid,bigint,uuid)','b864bb3353c07a6b39c1ebb4fe366814','api','s',true,1,ARRAY['search_path=pg_catalog, app']),
  ('app.stats_coverage_labels(uuid,uuid,uuid,bigint)','743f339005374b44600220778c5a7aca','api','s',true,0,ARRAY['search_path=pg_catalog, app']),
  ('app.build_coverage_language_context(uuid,uuid)','de25ab6845d286cbc5b233f2f7004f7d','none','v',false,0,ARRAY['search_path=pg_catalog, app','jit=off']),
  ('app.prepare_coverage_language_context(uuid,uuid,uuid,bigint)','e77787fe9610a8a5e8c93035e914e1eb','api','v',false,0,ARRAY['search_path=pg_catalog, app']),
  ('app.queue_coverage_language_invalidation()','42a8c41ba4dd07f4f2ccf7b8089c9fe0','none','v',false,0,ARRAY['search_path=pg_catalog, app']),
  ('app.attribute_park_language()','04feabacb2f9d33cea84db3cb8a5fb95','none','v',false,0,ARRAY['search_path=pg_catalog, app']),
  ('app.map_selection_coverage_entities_bilingual(uuid,uuid,uuid,bigint,text)','02f560ef134787d19539820acd8f353a','api','s',true,1,ARRAY['search_path=pg_catalog, app','jit=off']),
  ('app.stats_new_coverage_events_bilingual(uuid,uuid,uuid,bigint)','264cc34b524696b559d63e1a96e6798e','api','s',true,0,ARRAY['search_path=pg_catalog, app','jit=off']),
  ('app.stats_visit_workouts_bilingual(uuid,uuid,uuid,bigint,uuid,date,date)','4973859abc8aaff155d41f224715c222','api','s',true,0,ARRAY['search_path=pg_catalog, app']),
  ('app.persist_coverage_route_with_statistics(uuid,text,uuid,integer,jsonb,jsonb,integer,integer,integer)','219e4cf77084fd770e915b25f008b668','coverage','v',false,0,ARRAY['search_path=pg_catalog, app'])
 ) expected(signature,body_hash,access,volatility,returns_set,defaults,config)
 LEFT JOIN pg_proc p ON p.oid=to_regprocedure(expected.signature)
 WHERE p.oid IS NULL OR pg_get_userbyid(p.proowner)<>'workouts_security_owner'
  OR p.prolang<>(SELECT oid FROM pg_language WHERE lanname='plpgsql') OR NOT p.prosecdef OR p.proisstrict OR p.proleakproof
  OR p.prokind<>'f' OR p.proparallel<>'u' OR p.provolatile::text<>expected.volatility OR p.proretset<>expected.returns_set
  OR p.pronargdefaults<>expected.defaults OR p.proconfig IS DISTINCT FROM expected.config OR md5(p.prosrc)<>expected.body_hash
  OR has_function_privilege('workouts_api',p.oid,'EXECUTE')<>(expected.access='api')
  OR has_function_privilege('workouts_coverage_worker',p.oid,'EXECUTE')<>(expected.access='coverage')
  OR has_function_privilege('workouts_worker',p.oid,'EXECUTE') OR has_function_privilege('workouts_tiles',p.oid,'EXECUTE')
  OR EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) acl WHERE acl.is_grantable OR acl.privilege_type<>'EXECUTE'
   OR acl.grantee<>p.proowner AND NOT(expected.access='api' AND acl.grantee='workouts_api'::regrole::oid OR expected.access='coverage' AND acl.grantee='workouts_coverage_worker'::regrole::oid)))
 AND EXISTS(SELECT 1 FROM pg_attribute a JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
  WHERE a.attrelid=to_regclass('app.preferences') AND a.attname='prefer_english_map_labels' AND NOT a.attisdropped
   AND a.atttypid='boolean'::regtype AND a.attnotnull AND pg_get_expr(d.adbin,d.adrelid)='false')
 AND NOT EXISTS(SELECT 1 FROM (VALUES('coverage_paths'),('coverage_parks')) relation(name) CROSS JOIN(VALUES('english_name'),('locality_english_name')) field(name)
  LEFT JOIN pg_attribute a ON a.attrelid=to_regclass('app.'||relation.name) AND a.attname=field.name AND NOT a.attisdropped
  WHERE a.attnum IS NULL OR a.atttypid<>'text'::regtype OR a.attnotnull OR a.atthasdef OR a.attgenerated<>'' OR a.attidentity<>'')
 AND NOT EXISTS(SELECT 1 FROM(VALUES
  ('coverage_language_contexts',ARRAY['account_id:uuid:true','context_id:uuid:true','ready:boolean:true']),
  ('coverage_language_entities',ARRAY['account_id:uuid:true','context_id:uuid:true','entity_id:uuid:true','english_name:text:false','display_locality_name:text:false','english_locality_name:text:false'])
 ) relation(name,columns)
  LEFT JOIN pg_class c ON c.oid=to_regclass('app.'||relation.name)
  WHERE c.oid IS NULL OR c.relkind<>'r' OR c.relpersistence<>'p' OR pg_get_userbyid(c.relowner)<>'workouts_security_owner' OR NOT c.relrowsecurity OR NOT c.relforcerowsecurity
   OR ARRAY(SELECT a.attname||':'||format_type(a.atttypid,a.atttypmod)||':'||a.attnotnull::text FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum) IS DISTINCT FROM relation.columns
   OR(SELECT count(*) FROM pg_policy policy WHERE policy.polrelid=c.oid)<>1
   OR NOT EXISTS(SELECT 1 FROM pg_policy policy WHERE policy.polrelid=c.oid AND policy.polname=relation.name||'_owner_policy' AND policy.polcmd='*' AND policy.polpermissive
    AND policy.polroles=ARRAY['workouts_security_owner'::regrole::oid] AND pg_get_expr(policy.polqual,policy.polrelid)='true' AND pg_get_expr(policy.polwithcheck,policy.polrelid)='true')
   OR EXISTS(SELECT 1 FROM pg_roles role WHERE role.rolname IN('workouts_api','workouts_worker','workouts_coverage_worker','workouts_tiles')
    AND(has_table_privilege(role.oid,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege(role.oid,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')))
   OR EXISTS(SELECT 1 FROM aclexplode(COALESCE(c.relacl,acldefault('r',c.relowner))) acl WHERE acl.grantee<>c.relowner))
 AND NOT EXISTS(SELECT 1 FROM(VALUES
  ('coverage_language_contexts','FOREIGN KEY (account_id, context_id) REFERENCES app.coverage_display_contexts(account_id, id) ON DELETE CASCADE'),
  ('coverage_language_entities','FOREIGN KEY (account_id, context_id) REFERENCES app.coverage_language_contexts(account_id, context_id) ON DELETE CASCADE'),
  ('coverage_language_entities','FOREIGN KEY (account_id, context_id, entity_id) REFERENCES app.coverage_display_entities(account_id, context_id, canonical_id) ON DELETE CASCADE')
 ) expected(relation,definition) WHERE NOT EXISTS(SELECT 1 FROM pg_constraint constraint_ WHERE constraint_.conrelid=to_regclass('app.'||expected.relation) AND constraint_.contype='f' AND constraint_.convalidated AND pg_get_constraintdef(constraint_.oid)=expected.definition))
)`
