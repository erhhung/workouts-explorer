package tasks

const RuntimeTaskHistoryReadinessSQL = `
    EXISTS(SELECT 1 FROM pg_proc p
        WHERE p.oid=to_regprocedure('app.read_job_history(text,text,integer,bigint,integer,integer,integer)')
            AND p.prosecdef AND pg_get_userbyid(p.proowner)='workouts_security_owner'
            AND p.proconfig=ARRAY['search_path=pg_catalog, app']
            AND md5(p.prosrc)=CASE WHEN $1>=34 THEN '6427a24f902e65af988bb273c9ba84fc' ELSE '186b62f3d9f5e15181e2b445e4de22e1' END
            AND has_function_privilege('workouts_api',p.oid,'EXECUTE')
            AND NOT EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) acl
                WHERE acl.grantee<>p.proowner AND (acl.grantee<>'workouts_api'::regrole::oid OR acl.privilege_type<>'EXECUTE' OR acl.is_grantable)))
    AND ($1<34 OR EXISTS(SELECT 1 FROM pg_proc p
        WHERE p.oid=to_regprocedure('app.read_upload_aware_job_history(text,text,integer,bigint,integer,integer,integer)')
            AND p.prosecdef AND pg_get_userbyid(p.proowner)='workouts_security_owner'
            AND p.proconfig=ARRAY['search_path=pg_catalog, app']
            AND md5(p.prosrc)='ff5e1ff9d1181c83232c75dfa33f747c'
            AND has_function_privilege('workouts_api',p.oid,'EXECUTE')
            AND NOT EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) acl
                WHERE acl.grantee<>p.proowner AND (acl.grantee<>'workouts_api'::regrole::oid OR acl.privilege_type<>'EXECUTE' OR acl.is_grantable))))
`
