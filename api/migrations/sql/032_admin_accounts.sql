-- +goose Up
CREATE TABLE app.administrator_preferences (
    principal_id uuid PRIMARY KEY REFERENCES app.administrators(principal_id) ON DELETE RESTRICT,
    theme text NOT NULL DEFAULT 'dark' CHECK(theme IN ('dark','light')),
    units text NOT NULL DEFAULT 'imperial' CHECK(units IN ('imperial','metric')),
    timezone text NOT NULL DEFAULT 'UTC' CHECK(length(timezone) BETWEEN 1 AND 64),
    clock_format text NOT NULL DEFAULT '12h' CHECK(clock_format IN ('12h','24h')),
    date_format text NOT NULL DEFAULT 'mm/dd/yyyy' CHECK(date_format IN ('mm/dd/yyyy','dd/mm/yyyy','yyyy/mm/dd')),
    page_size integer NOT NULL DEFAULT 25 CHECK(page_size IN (25,50,75,100)),
    initialized_at timestamptz,
    updated_at timestamptz NOT NULL DEFAULT transaction_timestamp()
);
ALTER TABLE app.administrator_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.administrator_preferences FORCE ROW LEVEL SECURITY;
CREATE POLICY administrator_preferences_owner ON app.administrator_preferences
    TO workouts_security_owner USING(true) WITH CHECK(true);
REVOKE ALL ON app.administrator_preferences FROM PUBLIC,workouts_api,workouts_worker,workouts_coverage_worker,workouts_tiles;
GRANT SELECT,INSERT,UPDATE ON app.administrator_preferences TO workouts_security_owner;
GRANT UPDATE(full_name,updated_at) ON app.authentication_principals TO workouts_security_owner;

-- +goose StatementBegin
CREATE FUNCTION app.read_admin_console_preferences(admin_session uuid)
RETURNS TABLE(theme text,units text,timezone text,clock_format text,date_format text,page_size integer,initialized boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
    SELECT COALESCE(pref.theme,'dark'),COALESCE(pref.units,'imperial'),COALESCE(pref.timezone,'UTC'),
        COALESCE(pref.clock_format,'12h'),COALESCE(pref.date_format,'mm/dd/yyyy'),COALESCE(pref.page_size,25),pref.initialized_at IS NOT NULL
    FROM app.sessions session JOIN app.authentication_principals principal ON principal.id=session.principal_id
    JOIN app.administrators administrator ON administrator.principal_id=principal.id
    LEFT JOIN app.administrator_preferences pref ON pref.principal_id=principal.id
    WHERE session.id=admin_session AND session.revoked_at IS NULL AND session.expires_at>transaction_timestamp()
        AND principal.role='administrator' AND principal.canonical_username='admin' AND principal.disabled_at IS NULL;
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.update_admin_console_preferences(admin_session uuid,requested jsonb,initialize_only boolean,request_id text)
RETURNS TABLE(theme text,units text,timezone text,clock_format text,date_format text,page_size integer,initialized boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
DECLARE administrator_id uuid; merged jsonb;
BEGIN
    SELECT principal.id INTO administrator_id
    FROM app.sessions session JOIN app.authentication_principals principal ON principal.id=session.principal_id
    JOIN app.administrators administrator ON administrator.principal_id=principal.id
    WHERE session.id=admin_session AND session.revoked_at IS NULL AND session.expires_at>transaction_timestamp()
        AND principal.role='administrator' AND principal.canonical_username='admin' AND principal.disabled_at IS NULL
    FOR UPDATE OF principal;
    IF administrator_id IS NULL THEN RAISE EXCEPTION 'administrator session required' USING ERRCODE='42501'; END IF;
    IF initialize_only AND EXISTS(SELECT 1 FROM app.administrator_preferences pref WHERE pref.principal_id=administrator_id AND pref.initialized_at IS NOT NULL) THEN
        RETURN QUERY SELECT * FROM app.read_admin_console_preferences(admin_session); RETURN;
    END IF;
    IF jsonb_typeof(requested) IS DISTINCT FROM 'object' OR EXISTS(
        SELECT 1 FROM jsonb_object_keys(requested) key WHERE key NOT IN ('theme','units','timezone','clockFormat','dateFormat','pageSize')) THEN
        RAISE EXCEPTION 'unsupported administrator preferences' USING ERRCODE='22023';
    END IF;
    SELECT jsonb_build_object('theme',pref.theme,'units',pref.units,'timezone',pref.timezone,
        'clockFormat',pref.clock_format,'dateFormat',pref.date_format,'pageSize',pref.page_size)
    INTO merged FROM app.read_admin_console_preferences(admin_session) pref;
    merged:=merged||requested;
    IF (merged->>'theme' IN ('dark','light') AND merged->>'units' IN ('imperial','metric')
        AND merged->>'clockFormat' IN ('12h','24h') AND merged->>'dateFormat' IN ('mm/dd/yyyy','dd/mm/yyyy','yyyy/mm/dd')
        AND merged->>'pageSize' IN ('25','50','75','100')
        AND EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=merged->>'timezone')) IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'invalid administrator preferences' USING ERRCODE='22023';
    END IF;
    INSERT INTO app.administrator_preferences(principal_id,theme,units,timezone,clock_format,date_format,page_size,initialized_at)
    VALUES(administrator_id,merged->>'theme',merged->>'units',merged->>'timezone',merged->>'clockFormat',merged->>'dateFormat',(merged->>'pageSize')::integer,transaction_timestamp())
    ON CONFLICT(principal_id) DO UPDATE SET theme=EXCLUDED.theme,units=EXCLUDED.units,timezone=EXCLUDED.timezone,
        clock_format=EXCLUDED.clock_format,date_format=EXCLUDED.date_format,page_size=EXCLUDED.page_size,
        initialized_at=COALESCE(administrator_preferences.initialized_at,EXCLUDED.initialized_at),updated_at=transaction_timestamp();
    INSERT INTO app.audit_records(id,actor_principal_id,action,target_type,target_id,request_id)
    VALUES(gen_random_uuid(),administrator_id,'admin.preferences.updated','administrator',administrator_id,request_id);
    RETURN QUERY SELECT * FROM app.read_admin_console_preferences(admin_session);
END;
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.update_admin_console_profile(admin_session uuid,requested_name text,request_id text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
DECLARE administrator_id uuid;
BEGIN
    SELECT principal.id INTO administrator_id
    FROM app.sessions session JOIN app.authentication_principals principal ON principal.id=session.principal_id
    JOIN app.administrators administrator ON administrator.principal_id=principal.id
    WHERE session.id=admin_session AND session.revoked_at IS NULL AND session.expires_at>transaction_timestamp()
        AND principal.role='administrator' AND principal.canonical_username='admin' AND principal.disabled_at IS NULL
    FOR UPDATE OF principal;
    IF administrator_id IS NULL THEN RAISE EXCEPTION 'administrator session required' USING ERRCODE='42501'; END IF;
    IF requested_name IS NULL OR length(btrim(requested_name)) NOT BETWEEN 1 AND 200 THEN
        RAISE EXCEPTION 'invalid administrator full name' USING ERRCODE='22023';
    END IF;
    UPDATE app.authentication_principals SET full_name=requested_name,updated_at=transaction_timestamp() WHERE id=administrator_id;
    INSERT INTO app.audit_records(id,actor_principal_id,action,target_type,target_id,request_id)
    VALUES(gen_random_uuid(),administrator_id,'admin.profile.updated','administrator',administrator_id,request_id);
    RETURN true;
END;
$function$;
-- +goose StatementEnd

GRANT CREATE ON SCHEMA app TO workouts_security_owner;
ALTER FUNCTION app.read_admin_console_preferences(uuid) OWNER TO workouts_security_owner;
ALTER FUNCTION app.update_admin_console_preferences(uuid,jsonb,boolean,text) OWNER TO workouts_security_owner;
ALTER FUNCTION app.update_admin_console_profile(uuid,text,text) OWNER TO workouts_security_owner;
REVOKE CREATE ON SCHEMA app FROM workouts_security_owner;
REVOKE ALL ON FUNCTION app.read_admin_console_preferences(uuid),app.update_admin_console_preferences(uuid,jsonb,boolean,text),app.update_admin_console_profile(uuid,text,text)
FROM PUBLIC,workouts_api,workouts_worker,workouts_coverage_worker,workouts_tiles;
GRANT EXECUTE ON FUNCTION app.read_admin_console_preferences(uuid),app.update_admin_console_preferences(uuid,jsonb,boolean,text),app.update_admin_console_profile(uuid,text,text) TO workouts_api;

-- Keep first-registration and last-authentication metadata separate from private
-- +goose StatementBegin
CREATE FUNCTION app.reset_admin_console_password(admin_session uuid,new_password_hash text,audit_id uuid,request_id text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
DECLARE administrator_id uuid;
BEGIN
    SELECT principal.id INTO administrator_id
    FROM app.sessions session JOIN app.authentication_principals principal ON principal.id=session.principal_id
    JOIN app.administrators administrator ON administrator.principal_id=principal.id
    WHERE session.id=admin_session AND session.revoked_at IS NULL AND session.expires_at>transaction_timestamp()
        AND principal.role='administrator' AND principal.canonical_username='admin' AND principal.disabled_at IS NULL
    FOR UPDATE OF principal;
    IF administrator_id IS NULL THEN RAISE EXCEPTION 'administrator session required' USING ERRCODE='42501'; END IF;
    IF new_password_hash IS NULL OR new_password_hash NOT LIKE '$argon2id$%' OR audit_id IS NULL THEN RAISE EXCEPTION 'invalid administrator password hash' USING ERRCODE='22023'; END IF;
    UPDATE app.authentication_principals SET password_hash=new_password_hash,updated_at=transaction_timestamp() WHERE id=administrator_id;
    UPDATE app.password_resets SET revoked_at=transaction_timestamp() WHERE principal_id=administrator_id AND used_at IS NULL AND revoked_at IS NULL;
    UPDATE app.sessions SET revoked_at=transaction_timestamp() WHERE principal_id=administrator_id AND revoked_at IS NULL;
    INSERT INTO app.audit_records(id,actor_principal_id,action,target_type,target_id,request_id)
    VALUES(audit_id,administrator_id,'administrator.password_reset','administrator',administrator_id,request_id);
    RETURN true;
END;
$function$;
-- +goose StatementEnd
GRANT CREATE ON SCHEMA app TO workouts_security_owner;
ALTER FUNCTION app.reset_admin_console_password(uuid,text,uuid,text) OWNER TO workouts_security_owner;
REVOKE CREATE ON SCHEMA app FROM workouts_security_owner;
REVOKE ALL ON FUNCTION app.reset_admin_console_password(uuid,text,uuid,text) FROM PUBLIC,workouts_api,workouts_worker,workouts_coverage_worker,workouts_tiles;
GRANT EXECUTE ON FUNCTION app.reset_admin_console_password(uuid,text,uuid,text) TO workouts_api;

-- Recovery identities are disclosed only to a live reset capability.
-- +goose StatementBegin
CREATE FUNCTION app.read_password_reset_identity(verifier_value bytea)
RETURNS TABLE(username text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
    SELECT principal.username FROM app.password_resets reset
    JOIN app.authentication_principals principal ON principal.id=reset.principal_id
    WHERE reset.verifier=verifier_value AND reset.used_at IS NULL AND reset.revoked_at IS NULL
      AND reset.expires_at>transaction_timestamp() AND principal.disabled_at IS NULL
      AND ((principal.role='administrator' AND principal.canonical_username='admin'
          AND EXISTS(SELECT 1 FROM app.administrators administrator WHERE administrator.principal_id=principal.id))
        OR (principal.role='user' AND EXISTS(SELECT 1 FROM app.users owner JOIN app.accounts account ON account.id=owner.account_id
          WHERE owner.principal_id=principal.id AND account.state='active')));
$function$;
-- +goose StatementEnd
GRANT CREATE ON SCHEMA app TO workouts_security_owner;
ALTER FUNCTION app.read_password_reset_identity(bytea) OWNER TO workouts_security_owner;
REVOKE CREATE ON SCHEMA app FROM workouts_security_owner;
REVOKE ALL ON FUNCTION app.read_password_reset_identity(bytea) FROM PUBLIC,workouts_api,workouts_worker,workouts_coverage_worker,workouts_tiles;
GRANT EXECUTE ON FUNCTION app.read_password_reset_identity(bytea) TO workouts_api;

-- Acquire lifecycle locks before consuming a link or issuing its new session.
-- +goose StatementBegin
CREATE FUNCTION app.lock_password_reset_principal(verifier_value bytea)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
DECLARE target uuid; owner_account uuid; active_account boolean; target_role text;
BEGIN
    SELECT reset.principal_id,owner.account_id INTO target,owner_account FROM app.password_resets reset
    LEFT JOIN app.users owner ON owner.principal_id=reset.principal_id WHERE reset.verifier=verifier_value;
    IF target IS NULL THEN RETURN '00000000-0000-0000-0000-000000000000'::uuid; END IF;
    IF owner_account IS NOT NULL THEN
        SELECT state='active' INTO active_account FROM app.accounts WHERE id=owner_account FOR KEY SHARE;
        IF active_account IS DISTINCT FROM true THEN RETURN '00000000-0000-0000-0000-000000000000'::uuid; END IF;
    END IF;
    SELECT role INTO target_role FROM app.authentication_principals WHERE id=target AND disabled_at IS NULL FOR UPDATE;
    IF NOT FOUND OR (target_role='user' AND owner_account IS NULL) OR
        (target_role='administrator' AND NOT EXISTS(SELECT 1 FROM app.administrators WHERE principal_id=target)) THEN
        RETURN '00000000-0000-0000-0000-000000000000'::uuid;
    END IF;
    PERFORM 1 FROM app.password_resets WHERE verifier=verifier_value AND principal_id=target
        AND used_at IS NULL AND revoked_at IS NULL AND expires_at>clock_timestamp() FOR UPDATE;
    IF NOT FOUND THEN RETURN '00000000-0000-0000-0000-000000000000'::uuid; END IF;
    RETURN target;
END;
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.reset_user_console_password(user_session uuid,new_password_hash text,audit_id uuid,request_id text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
DECLARE target uuid; owner_account uuid;
BEGIN
    SELECT owner.principal_id,owner.account_id INTO target,owner_account FROM app.sessions session
    JOIN app.users owner ON owner.principal_id=session.principal_id WHERE session.id=user_session;
    IF target IS NULL THEN RAISE EXCEPTION 'owner session required' USING ERRCODE='42501'; END IF;
    PERFORM 1 FROM app.accounts WHERE id=owner_account AND state='active' FOR KEY SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'owner session required' USING ERRCODE='42501'; END IF;
    PERFORM 1 FROM app.authentication_principals WHERE id=target AND role='user' AND disabled_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'owner session required' USING ERRCODE='42501'; END IF;
    PERFORM 1 FROM app.sessions WHERE id=user_session AND principal_id=target
        AND revoked_at IS NULL AND expires_at>clock_timestamp() FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'owner session required' USING ERRCODE='42501'; END IF;
    IF new_password_hash IS NULL OR new_password_hash NOT LIKE '$argon2id$%' OR audit_id IS NULL THEN
        RAISE EXCEPTION 'invalid password hash' USING ERRCODE='22023';
    END IF;
    UPDATE app.authentication_principals SET password_hash=new_password_hash,updated_at=transaction_timestamp() WHERE id=target;
    UPDATE app.password_resets SET revoked_at=transaction_timestamp() WHERE principal_id=target AND used_at IS NULL AND revoked_at IS NULL;
    UPDATE app.sessions SET revoked_at=transaction_timestamp() WHERE principal_id=target AND revoked_at IS NULL;
    INSERT INTO app.audit_records(id,actor_principal_id,account_id,action,target_type,target_id,request_id)
    VALUES(audit_id,target,owner_account,'password.reset','principal',target,request_id);
    RETURN true;
END;
$function$;
-- +goose StatementEnd
GRANT CREATE ON SCHEMA app TO workouts_security_owner;
ALTER FUNCTION app.lock_password_reset_principal(bytea) OWNER TO workouts_security_owner;
ALTER FUNCTION app.reset_user_console_password(uuid,text,uuid,text) OWNER TO workouts_security_owner;
REVOKE CREATE ON SCHEMA app FROM workouts_security_owner;
REVOKE ALL ON FUNCTION app.lock_password_reset_principal(bytea),app.reset_user_console_password(uuid,text,uuid,text)
FROM PUBLIC,workouts_api,workouts_worker,workouts_coverage_worker,workouts_tiles;
GRANT EXECUTE ON FUNCTION app.lock_password_reset_principal(bytea),app.reset_user_console_password(uuid,text,uuid,text) TO workouts_api;

-- Administrator application notifications are queued transactionally, not sent by triggers.
CREATE TABLE app.application_settings (
    singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
    notify_user_registration boolean NOT NULL DEFAULT false,
    notify_osm_completion boolean NOT NULL DEFAULT false,
    revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    updated_by uuid REFERENCES app.administrators(principal_id)
);
INSERT INTO app.application_settings(singleton) VALUES(true);
REVOKE ALL ON app.application_settings FROM PUBLIC,workouts_worker,workouts_coverage_worker,workouts_tiles;
GRANT SELECT ON app.application_settings TO workouts_api,workouts_security_owner;
GRANT UPDATE(notify_user_registration,notify_osm_completion,revision,updated_at,updated_by) ON app.application_settings TO workouts_api;

CREATE TABLE app.administrator_notification_outbox (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_key text NOT NULL UNIQUE,
    kind text NOT NULL CHECK(kind IN ('registration','osm')),
    recipient_id uuid NOT NULL REFERENCES app.administrators(principal_id),
    payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object' AND octet_length(payload::text)<=8192),
    state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','sending','sent','failed','skipped')),
    attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 8),
    available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    lease_token uuid,
    lease_expires_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    sent_at timestamptz,
    failure_category text CHECK(failure_category IN ('timeout','authentication','rejected','tls','interrupted','invalid','not_applicable')),
    CHECK((state='sending')=(lease_token IS NOT NULL AND lease_expires_at IS NOT NULL))
);
CREATE INDEX administrator_notification_pending ON app.administrator_notification_outbox(available_at,created_at,id) WHERE state IN ('pending','sending');
ALTER TABLE app.administrator_notification_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.administrator_notification_outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY administrator_notification_owner ON app.administrator_notification_outbox TO workouts_security_owner USING(true) WITH CHECK(true);
REVOKE ALL ON app.administrator_notification_outbox FROM PUBLIC,workouts_api,workouts_worker,workouts_coverage_worker,workouts_tiles;
GRANT SELECT,INSERT,UPDATE ON app.administrator_notification_outbox TO workouts_security_owner;

-- +goose StatementBegin
CREATE FUNCTION app.queue_registration_notification() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
DECLARE administrator_id uuid; issued timestamptz;
BEGIN
    IF app.account_purge_active() THEN RETURN NEW; END IF;
    IF NEW.state<>'accepted' OR OLD.state='accepted' OR NOT (SELECT notify_user_registration FROM app.application_settings WHERE singleton) THEN RETURN NEW; END IF;
    SELECT principal.id INTO administrator_id FROM app.authentication_principals principal JOIN app.administrators administrator ON administrator.principal_id=principal.id
        WHERE principal.canonical_username='admin' AND principal.disabled_at IS NULL;
    IF administrator_id IS NULL THEN RETURN NEW; END IF;
    SELECT token.issued_at INTO issued FROM app.invitation_tokens token WHERE token.invitation_id=NEW.id AND token.used_at=NEW.accepted_at ORDER BY token.issued_at DESC LIMIT 1;
    INSERT INTO app.administrator_notification_outbox(event_key,kind,recipient_id,payload)
    VALUES('registration:'||NEW.id::text,'registration',administrator_id,jsonb_build_object('principalId',NEW.accepted_by,'invitationIssuedAt',issued))
    ON CONFLICT(event_key) DO NOTHING;
    RETURN NEW;
END;
$function$;
-- +goose StatementEnd
CREATE TRIGGER invitation_registration_notification AFTER UPDATE OF state ON app.invitations
    FOR EACH ROW WHEN(NEW.state='accepted' AND OLD.state IS DISTINCT FROM NEW.state) EXECUTE FUNCTION app.queue_registration_notification();

-- +goose StatementBegin
CREATE FUNCTION app.claim_administrator_notification(claim_token uuid)
RETURNS TABLE(id uuid,kind text,recipient text,payload jsonb)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
DECLARE item app.administrator_notification_outbox%ROWTYPE; target_email text; full_name text; user_email text; zone text; date_order text;
BEGIN
    IF claim_token IS NULL THEN RAISE EXCEPTION 'notification lease required' USING ERRCODE='22023'; END IF;
    SELECT notification.* INTO item FROM app.administrator_notification_outbox notification
    WHERE ((notification.state='pending' AND notification.available_at<=clock_timestamp()) OR (notification.state='sending' AND notification.lease_expires_at<=clock_timestamp()))
        AND (notification.attempts<8 OR notification.state='sending') ORDER BY notification.available_at,notification.created_at,notification.id FOR UPDATE SKIP LOCKED LIMIT 1;
    IF NOT FOUND THEN RETURN; END IF;
    IF item.attempts>=8 THEN UPDATE app.administrator_notification_outbox notification SET state='failed',failure_category='interrupted',lease_token=NULL,lease_expires_at=NULL WHERE notification.id=item.id;RETURN;END IF;
    SELECT principal.email,COALESCE(pref.timezone,'UTC'),COALESCE(pref.date_format,'mm/dd/yyyy') INTO target_email,zone,date_order
    FROM app.authentication_principals principal LEFT JOIN app.administrator_preferences pref ON pref.principal_id=principal.id
    WHERE principal.id=item.recipient_id AND principal.role='administrator' AND principal.canonical_username='admin' AND principal.disabled_at IS NULL;
    IF item.kind='registration' THEN
        SELECT principal.full_name,principal.email INTO full_name,user_email FROM app.authentication_principals principal WHERE principal.id=(item.payload->>'principalId')::uuid AND principal.role='user';
    END IF;
    IF target_email IS NULL OR (item.kind='registration' AND user_email IS NULL) THEN
        UPDATE app.administrator_notification_outbox notification SET state='skipped',failure_category='not_applicable',lease_token=NULL,lease_expires_at=NULL WHERE notification.id=item.id;RETURN;
    END IF;
    UPDATE app.administrator_notification_outbox notification SET state='sending',attempts=notification.attempts+1,lease_token=claim_token,lease_expires_at=clock_timestamp()+interval '2 minutes' WHERE notification.id=item.id;
    RETURN QUERY SELECT item.id,item.kind,target_email,item.payload||jsonb_build_object('fullName',full_name,'email',user_email,'timezone',zone,'dateFormat',date_order);
END;
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.finish_administrator_notification(target uuid,claim_token uuid,category text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
BEGIN
    IF category NOT IN ('','timeout','authentication','rejected','tls','interrupted','invalid') OR category IS NULL THEN RAISE EXCEPTION 'invalid delivery outcome' USING ERRCODE='22023'; END IF;
    UPDATE app.administrator_notification_outbox notification SET
        state=CASE WHEN category='' THEN 'sent' WHEN category='invalid' OR notification.attempts>=8 THEN 'failed' ELSE 'pending' END,
        sent_at=CASE WHEN category='' THEN clock_timestamp() END,failure_category=NULLIF(category,''),lease_token=NULL,lease_expires_at=NULL,
        available_at=clock_timestamp()+make_interval(secs=>LEAST(3600,60*power(2,GREATEST(0,notification.attempts-1))))
    WHERE notification.id=target AND notification.state='sending' AND notification.lease_token=claim_token;
    RETURN FOUND;
END;
$function$;
-- +goose StatementEnd
GRANT CREATE ON SCHEMA app TO workouts_security_owner;
ALTER FUNCTION app.queue_registration_notification() OWNER TO workouts_security_owner;
ALTER FUNCTION app.claim_administrator_notification(uuid) OWNER TO workouts_security_owner;
ALTER FUNCTION app.finish_administrator_notification(uuid,uuid,text) OWNER TO workouts_security_owner;
REVOKE CREATE ON SCHEMA app FROM workouts_security_owner;
REVOKE ALL ON FUNCTION app.queue_registration_notification(),app.claim_administrator_notification(uuid),app.finish_administrator_notification(uuid,uuid,text) FROM PUBLIC,workouts_api,workouts_worker,workouts_coverage_worker,workouts_tiles;
GRANT EXECUTE ON FUNCTION app.claim_administrator_notification(uuid),app.finish_administrator_notification(uuid,uuid,text) TO workouts_api;

-- Keep first-registration and last-authentication metadata separate from private
-- activity. Preserve login history after session cleanup, expiry or revocation.
ALTER TABLE app.authentication_principals ADD COLUMN last_login_at timestamptz;
UPDATE app.authentication_principals p SET last_login_at = history.latest
FROM (SELECT principal_id,max(created_at) AS latest FROM app.sessions GROUP BY principal_id) history
WHERE history.principal_id=p.id;

GRANT SELECT(created_at) ON app.authentication_principals TO workouts_api;
GRANT UPDATE(revoked_at) ON app.invitations TO workouts_api;
GRANT UPDATE(revoked_at,replaced_at) ON app.invitation_tokens TO workouts_api;
GRANT UPDATE(last_login_at) ON app.authentication_principals TO workouts_security_owner;

-- +goose StatementBegin
CREATE FUNCTION app.record_principal_login() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, app AS $function$
BEGIN
    UPDATE app.authentication_principals SET last_login_at=GREATEST(last_login_at,NEW.created_at)
    WHERE id=NEW.principal_id;
    RETURN NEW;
END;
$function$;
-- +goose StatementEnd

CREATE TRIGGER sessions_record_login AFTER INSERT ON app.sessions
FOR EACH ROW EXECUTE FUNCTION app.record_principal_login();

-- Restore the caller's logical scope on success and exception. No caller
-- receives an account capability or private row result.
-- +goose StatementBegin
CREATE FUNCTION app.admin_account_usage(admin_session uuid,target_principal uuid,target_timezone text)
RETURNS TABLE(full_name text,last_login_at timestamptz,workout_count bigint,route_count bigint,last_workout_date date)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, app AS $function$
DECLARE
    target_account uuid;
    previous_account text := current_setting('app.account_id',true);
    previous_session text := current_setting('app.session_id',true);
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM app.sessions s JOIN app.authentication_principals p ON p.id=s.principal_id
        WHERE s.id=admin_session AND p.role='administrator' AND p.disabled_at IS NULL
          AND s.revoked_at IS NULL AND s.expires_at>transaction_timestamp()
    ) THEN
        RAISE EXCEPTION 'administrator session required' USING ERRCODE='42501';
    END IF;
    SELECT u.account_id INTO target_account
    FROM app.users u JOIN app.authentication_principals p ON p.id=u.principal_id
    WHERE p.id=target_principal AND p.role='user';
    IF target_account IS NULL THEN RETURN; END IF;
    PERFORM set_config('app.account_id',target_account::text,true);
    PERFORM set_config('app.session_id','',true);
    RETURN QUERY
    SELECT p.full_name,p.last_login_at,count(w.id),count(r.workout_id),
        (max(w.started_at) AT TIME ZONE target_timezone)::date
    FROM app.authentication_principals p
    LEFT JOIN app.workouts w ON w.account_id=target_account AND w.deletion_requested_at IS NULL
    LEFT JOIN app.workout_routes r ON r.account_id=target_account AND r.workout_id=w.id
    WHERE p.id=target_principal GROUP BY p.id;
    PERFORM set_config('app.account_id',COALESCE(previous_account,''),true);
    PERFORM set_config('app.session_id',COALESCE(previous_session,''),true);
EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.account_id',COALESCE(previous_account,''),true);
    PERFORM set_config('app.session_id',COALESCE(previous_session,''),true);
    RAISE;
END;
$function$;
-- +goose StatementEnd

GRANT CREATE ON SCHEMA app TO workouts_security_owner;
ALTER FUNCTION app.record_principal_login() OWNER TO workouts_security_owner;
ALTER FUNCTION app.admin_account_usage(uuid,uuid,text) OWNER TO workouts_security_owner;
REVOKE CREATE ON SCHEMA app FROM workouts_security_owner;
REVOKE ALL ON FUNCTION app.record_principal_login(),app.admin_account_usage(uuid,uuid,text)
FROM PUBLIC,workouts_api,workouts_worker,workouts_coverage_worker,workouts_tiles;
GRANT EXECUTE ON FUNCTION app.admin_account_usage(uuid,uuid,text) TO workouts_api;

-- Advance only the existing phase writer's literal runtime fence.
-- +goose StatementBegin
DO $block$
DECLARE definition text;
BEGIN
    IF (SELECT md5(prosrc) FROM pg_proc WHERE oid='app.record_ingest_phase(uuid,text,uuid,text,bigint,bigint)'::regprocedure)
        IS DISTINCT FROM '5686c29cbf2caf7a845b619e348e97aa' THEN
        RAISE EXCEPTION 'unexpected ingest phase definition before runtime32' USING ERRCODE='55000';
    END IF;
    definition:=pg_get_functiondef('app.record_ingest_phase(uuid,text,uuid,text,bigint,bigint)'::regprocedure);
    definition:=replace(definition,'minimum_runtime_version <= 31','minimum_runtime_version <= 32');
    definition:=replace(definition,'ingest phase runtime 31 is required','ingest phase runtime 32 is required');
    definition:=replace(definition,'fence_ingest_job(target_job_id, claiming_worker, current_lease_token, 31)',
        'fence_ingest_job(target_job_id, claiming_worker, current_lease_token, 32)');
    EXECUTE definition;
END;
$block$;
-- +goose StatementEnd

-- Later dependencies are complete here: install guarded trigger bodies,
-- scoped API write fences and final purge-table grants only after 004-031.
-- Full-schema account-purge installation (folded lifecycle foundation): guarded by a non-forgeable transaction receipt.
-- Existing lease/append-only guards remain unchanged outside that path; FK
-- constraints and RI cascades are never disabled.
-- +goose StatementBegin
DO $block$
DECLARE item record; definition text; body text; table_name text;
BEGIN
    FOR item IN SELECT DISTINCT p.oid,p.prosrc FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
      WHERE NOT t.tgisinternal AND t.tgrelid IN (SELECT c.oid FROM pg_class c JOIN pg_attribute a ON a.attrelid=c.oid WHERE c.relnamespace='app'::regnamespace AND a.attname='account_id')
      -- Earlier feature tables can already use this capability-aware lifecycle guard.
      AND p.oid<>'app.require_active_api_account()'::regprocedure
    LOOP
        body:=regexp_replace(item.prosrc,'\mBEGIN\M',E'BEGIN\n    IF app.account_purge_active() THEN\n        IF TG_LEVEL=''STATEMENT'' THEN RETURN NULL; END IF;\n        IF TG_OP=''DELETE'' THEN RETURN OLD; END IF;\n        RETURN NEW;\n    END IF;',1,1);
        IF body=item.prosrc THEN RAISE EXCEPTION 'unrecognized account trigger body' USING ERRCODE='55000'; END IF;
        definition:=replace(pg_get_functiondef(item.oid),item.prosrc,body);
        EXECUTE definition;
    END LOOP;
    FOREACH table_name IN ARRAY app.account_purge_tables() LOOP
        EXECUTE format('GRANT SELECT,DELETE ON app.%I TO workouts_security_owner',table_name);
        IF table_name<>'coverage_retry_attempts' THEN
            EXECUTE format('CREATE TRIGGER account_active_api_write BEFORE INSERT OR UPDATE ON app.%I FOR EACH ROW EXECUTE FUNCTION app.require_active_api_account()',table_name);
        END IF;
    END LOOP;
END;
$block$;
-- +goose StatementEnd
GRANT SELECT,DELETE ON app.users,app.authentication_principals,app.accounts,app.invitations,app.invitation_tokens,app.password_resets,app.sessions,app.rate_limits TO workouts_security_owner;
GRANT UPDATE(actor_principal_id,account_id) ON app.audit_records TO workouts_security_owner;
GRANT SELECT ON app.audit_records TO workouts_security_owner;


UPDATE app.schema_metadata SET schema_version=32,minimum_runtime_version=32 WHERE singleton;

-- +goose Down
-- +goose StatementBegin
DO $block$ BEGIN
    RAISE EXCEPTION 'admin account metadata is forward-only; restore the pre-migration backup to roll back'
        USING ERRCODE='55000';
END; $block$;
-- +goose StatementEnd
