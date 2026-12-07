package accounts

const runtimeAdministratorNotificationsReadinessSQL = `
to_regclass('app.application_settings') IS NOT NULL
AND EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('app.administrator_notification_outbox') AND relrowsecurity AND relforcerowsecurity)
AND NOT has_table_privilege('workouts_api','app.administrator_notification_outbox','SELECT,INSERT,UPDATE,DELETE')
AND EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='app.invitations'::regclass AND tgname='invitation_registration_notification' AND tgenabled='O')
AND EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='app.osm_region_updates'::regclass AND tgname='osm_completion_notification' AND tgenabled='O' AND tgdeferrable AND tginitdeferred)
AND NOT EXISTS(SELECT 1 FROM (VALUES ('app.queue_registration_notification()','cf468f8d6a9afef68e66c3ed868b4df0',false),('app.claim_administrator_notification(uuid)','ae2abc33b1633027edc5300d73f53279',true),('app.finish_administrator_notification(uuid,uuid,text)','a16757700eecb6d0b24f9931d7492cb6',true),('app.queue_osm_completion_notification()','be30fcb9784565a1cfa81f7347e486e2',false)) expected(signature,body_hash,api_execute)
 LEFT JOIN pg_proc p ON p.oid=to_regprocedure(expected.signature)
 WHERE p.oid IS NULL OR NOT p.prosecdef OR pg_get_userbyid(p.proowner)<>'workouts_security_owner'
 OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, app'] OR md5(p.prosrc)<>expected.body_hash
 OR has_function_privilege('workouts_api',p.oid,'EXECUTE') IS DISTINCT FROM expected.api_execute
 OR EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) acl
  WHERE acl.grantee<>p.proowner AND (NOT expected.api_execute OR acl.grantee<>'workouts_api'::regrole::oid OR acl.privilege_type<>'EXECUTE' OR acl.is_grantable)))
`
