package database

const runtimeTaskHistoryReadinessSQL = `
    EXISTS(SELECT 1 FROM pg_proc p
        WHERE p.oid=to_regprocedure('app.read_job_history(text,text,integer,bigint,integer,integer,integer)')
            AND p.prosecdef AND pg_get_userbyid(p.proowner)='workouts_security_owner'
            AND p.proconfig=ARRAY['search_path=pg_catalog, app']
            AND md5(p.prosrc)='f49808aa0c150fc598f881dd7f29394c'
            AND has_function_privilege('workouts_api',p.oid,'EXECUTE')
            AND NOT EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) acl
                WHERE acl.grantee<>p.proowner AND (acl.grantee<>'workouts_api'::regrole::oid OR acl.privilege_type<>'EXECUTE' OR acl.is_grantable)))
`
