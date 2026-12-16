package accounts

const runtimeAdminConsoleReadinessSQL = `
EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('app.administrator_preferences') AND relrowsecurity AND relforcerowsecurity)
AND NOT has_table_privilege('workouts_api','app.administrator_preferences','SELECT,INSERT,UPDATE,DELETE')
AND EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='app.administrator_preferences'::regclass
    AND conname='administrator_preferences_page_size_check' AND convalidated
    AND pg_get_constraintdef(oid)='CHECK ((page_size = ANY (ARRAY[10, 25, 50, 75, 100])))')
AND NOT EXISTS(SELECT 1 FROM (VALUES ('app.read_admin_console_preferences(uuid)','280a22e47fdfa0ce2a268099874dafa8'),('app.update_admin_console_preferences(uuid,jsonb,boolean,text)','5e355b99963acbf56e83fa8969b547dd'),('app.update_admin_console_profile(uuid,text,text)','a2188667f88054424a39964ae72363e6'),('app.reset_admin_console_password(uuid,text,uuid,text)','8b34986b8844b3e20ccec40ca5a2a00c'),
 ('app.read_password_reset_identity(bytea)','c175fe816f8cc8009de21a526320d8c3'),('app.lock_password_reset_principal(bytea)','946f29a7a05200d9c343ac20bd0463f0'),('app.reset_user_console_password(uuid,text,uuid,text)','883b65f55c70a6e3ef1a5156aa8740b4'),
 ('app.read_password_reset_email_preferences(bytea)','d55e1005e5a2f7bfdb9791cd367e8ca7')) expected(signature,body_hash)
 LEFT JOIN pg_proc p ON p.oid=to_regprocedure(expected.signature)
 WHERE p.oid IS NULL OR NOT p.prosecdef OR pg_get_userbyid(p.proowner)<>'workouts_security_owner'
 OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, app'] OR md5(p.prosrc)<>expected.body_hash
 OR NOT has_function_privilege('workouts_api',p.oid,'EXECUTE')
 OR EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) acl
   WHERE acl.grantee<>p.proowner AND (acl.grantee<>'workouts_api'::regrole::oid OR acl.privilege_type<>'EXECUTE' OR acl.is_grantable)))
`
