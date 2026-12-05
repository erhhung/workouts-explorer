package database

const runtimeAnnouncementsReadinessSQL = `current_user<>'workouts_api' OR (
    (SELECT count(*) FROM pg_class c WHERE c.relnamespace='app'::regnamespace
      AND c.relname IN('announcements','announcement_audiences','announcement_banner_deliveries','announcement_email_deliveries')
      AND c.relkind='r' AND c.relrowsecurity AND c.relforcerowsecurity
      AND NOT has_table_privilege('workouts_api',c.oid,'SELECT,INSERT,UPDATE,DELETE')
      AND NOT has_any_column_privilege('workouts_api',c.oid,'SELECT,INSERT,UPDATE')
      AND NOT has_table_privilege('workouts_worker',c.oid,'SELECT,INSERT,UPDATE,DELETE')
      AND NOT has_table_privilege('workouts_coverage_worker',c.oid,'SELECT,INSERT,UPDATE,DELETE')
      AND EXISTS(SELECT 1 FROM pg_policy policy WHERE policy.polrelid=c.oid AND policy.polname='announcement_security_owner'
        AND policy.polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname='workouts_security_owner')]))=4
    AND (SELECT count(*) FROM pg_proc p WHERE p.pronamespace='app'::regnamespace AND p.proname IN(
      'announcement_admin','announcement_json','read_admin_announcements','announcement_audience_options','save_announcement',
      'command_announcement','read_announcement_banners','claim_announcement_email','finish_announcement_email'))=9
    AND NOT EXISTS(SELECT 1 FROM (VALUES
      ('announcement_admin','0fdaabc09aa85c8b008b2d65be7fd5ad'),
      ('announcement_audience_options','67e92b2894ac70db7631189643896459'),
      ('announcement_json','2b572033f19f808f3bb4776606be17f8'),
      ('claim_announcement_email','7a662ee309cf61bb67c26f99ae5517f4'),
      ('command_announcement','d7d8f4e625e1d8c069622f5361d795ec'),
      ('finish_announcement_email','f68678ceb65d16764feb7c6854b1fd74'),
      ('read_admin_announcements','0ad2897c40fca0916e34d7ebfda29057'),
      ('read_announcement_banners','e7363f7b357bc26d09bb818509ff8113'),
      ('save_announcement','a3e091aaf2955f1f433a3ff816e70807')
    )expected(name,body) LEFT JOIN pg_proc p ON p.pronamespace='app'::regnamespace AND p.proname=expected.name
      WHERE p.oid IS NULL OR NOT p.prosecdef OR p.proowner<>(SELECT oid FROM pg_roles WHERE rolname='workouts_security_owner')
      OR md5(p.prosrc)<>expected.body OR (p.proconfig@>ARRAY['search_path=pg_catalog, app']) IS DISTINCT FROM true
      OR has_function_privilege('workouts_api',p.oid,'EXECUTE') IS DISTINCT FROM (p.proname NOT IN('announcement_admin','announcement_json'))
      OR EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) acl WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE'))
)`
