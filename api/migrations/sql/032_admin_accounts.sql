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
       AND p.proname NOT IN('queue_coverage_language_invalidation','attribute_park_language')
    LOOP
        body:=regexp_replace(item.prosrc,'\mBEGIN\M',E'BEGIN\n    IF app.account_purge_active() THEN\n        IF TG_LEVEL=''STATEMENT'' THEN RETURN NULL; END IF;\n        IF TG_OP=''DELETE'' THEN RETURN OLD; END IF;\n        RETURN NEW;\n    END IF;',1,1);
        IF body=item.prosrc THEN RAISE EXCEPTION 'unrecognized account trigger body' USING ERRCODE='55000'; END IF;
        definition:=replace(pg_get_functiondef(item.oid),item.prosrc,body);
        EXECUTE definition;
    END LOOP;
    -- Language caches cascade with their canonical context, but share the
    -- lifecycle guard even though they need no separate purge batch.
    FOREACH table_name IN ARRAY app.account_purge_tables() || ARRAY['coverage_language_contexts','coverage_language_entities'] LOOP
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


-- Announcement domain begin. Additive to the administrator foundation.
CREATE TABLE app.announcements (
    id uuid PRIMARY KEY,
    administrator_id uuid NOT NULL REFERENCES app.administrators(principal_id),
    delivery text NOT NULL CHECK(delivery IN('banner','email')),
    audience text NOT NULL CHECK(audience IN('all','specific')),
    importance text NOT NULL CHECK(importance IN('informational','attention')),
    frequency text CHECK(frequency IN('every_signin','next_signin','now_every_signin')),
    expires_at timestamptz,
    subject text NOT NULL DEFAULT '' CHECK(length(subject)<=200 AND subject!~E'[\\r\\n]'),
    message text NOT NULL DEFAULT '' CHECK(length(message)<=8000),
    state text NOT NULL CHECK(state IN('draft','posted','rescinded','sent')),
    revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
    last_action text NOT NULL CHECK(last_action IN('draft','publish','rescind')),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    published_at timestamptz,
    sent_at timestamptz,
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    CHECK(delivery='banner' OR frequency IS NULL AND expires_at IS NULL),
    CHECK(state NOT IN('posted','rescinded') OR delivery='banner'),
    CHECK(state<>'sent' OR delivery='email'),
    CHECK(state<>'posted' OR expires_at IS NOT NULL AND frequency IS NOT NULL AND length(btrim(message))>0)
);
CREATE TABLE app.announcement_audiences (
    announcement_id uuid NOT NULL REFERENCES app.announcements(id) ON DELETE CASCADE,
    principal_id uuid NOT NULL REFERENCES app.authentication_principals(id) ON DELETE CASCADE,
    PRIMARY KEY(announcement_id,principal_id)
);
CREATE TABLE app.announcement_banner_deliveries (
    announcement_id uuid NOT NULL REFERENCES app.announcements(id) ON DELETE CASCADE,
    revision bigint NOT NULL,
    principal_id uuid NOT NULL REFERENCES app.authentication_principals(id) ON DELETE CASCADE,
    session_id uuid NOT NULL,
    delivered_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(announcement_id,revision,principal_id)
);
CREATE TABLE app.announcement_email_deliveries (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    announcement_id uuid NOT NULL REFERENCES app.announcements(id) ON DELETE CASCADE,
    principal_id uuid NOT NULL REFERENCES app.authentication_principals(id) ON DELETE CASCADE,
    state text NOT NULL DEFAULT 'pending' CHECK(state IN('pending','sending','sent','failed','skipped')),
    attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),
    available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    lease_token uuid,
    lease_expires_at timestamptz,
    failure_category text,
    sent_at timestamptz,
    UNIQUE(announcement_id,principal_id),
    CHECK((state='sending')=(lease_token IS NOT NULL AND lease_expires_at IS NOT NULL))
);
CREATE INDEX announcement_email_pending ON app.announcement_email_deliveries(available_at,id) WHERE state IN('pending','sending');
CREATE INDEX announcement_posted ON app.announcements(published_at DESC,id) WHERE state='posted';
-- +goose StatementBegin
DO $block$
DECLARE table_name text;
BEGIN
    FOREACH table_name IN ARRAY ARRAY['announcements','announcement_audiences','announcement_banner_deliveries','announcement_email_deliveries'] LOOP
        EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY',table_name);
        EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY',table_name);
        EXECUTE format('CREATE POLICY announcement_security_owner ON app.%I TO workouts_security_owner USING(true) WITH CHECK(true)',table_name);
        EXECUTE format('REVOKE ALL ON app.%I FROM PUBLIC,workouts_api,workouts_worker,workouts_coverage_worker,workouts_tiles',table_name);
        EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON app.%I TO workouts_security_owner',table_name);
    END LOOP;
END;
$block$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.announcement_admin(admin_session uuid) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
DECLARE actor uuid;
BEGIN
    SELECT p.id INTO actor FROM app.sessions s JOIN app.authentication_principals p ON p.id=s.principal_id
    WHERE s.id=admin_session AND p.role='administrator' AND p.canonical_username='admin' AND p.disabled_at IS NULL
      AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() FOR SHARE OF p,s;
    IF actor IS NULL THEN RAISE EXCEPTION 'administrator session required' USING ERRCODE='42501'; END IF;
    RETURN actor;
END;
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.announcement_json(target uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
 SELECT jsonb_build_object('id',upper(replace(a.id::text,'-','')),'revision',a.revision,'delivery',a.delivery,
    'audience',a.audience,'importance',a.importance,'frequency',a.frequency,'expiresAt',a.expires_at,
    'subject',a.subject,'message',a.message,'storedAt',a.created_at,'createdAt',COALESCE(
        CASE WHEN a.delivery='email' THEN (SELECT min(d.sent_at) FROM app.announcement_email_deliveries d WHERE d.announcement_id=a.id AND d.state='sent') END,
        a.sent_at,a.published_at,a.created_at),
    'status',CASE WHEN a.delivery='email' AND (a.state='sent' OR EXISTS(SELECT 1 FROM app.announcement_email_deliveries d WHERE d.announcement_id=a.id AND d.state='sent')) THEN 'sent'
        WHEN a.state='posted' AND a.expires_at<=statement_timestamp() THEN 'expired' ELSE a.state END,
    'audienceIds',COALESCE((SELECT jsonb_agg(upper(replace(p.id::text,'-','')) ORDER BY p.canonical_username,p.id)
        FROM app.announcement_audiences r JOIN app.authentication_principals p ON p.id=r.principal_id WHERE r.announcement_id=a.id),'[]'::jsonb),
    'audienceUsernames',COALESCE((SELECT jsonb_agg(p.username ORDER BY p.canonical_username,p.id)
        FROM app.announcement_audiences r JOIN app.authentication_principals p ON p.id=r.principal_id WHERE r.announcement_id=a.id),'[]'::jsonb),
    'mailState',CASE WHEN a.state='sent' OR EXISTS(SELECT 1 FROM app.announcement_email_deliveries d WHERE d.announcement_id=a.id AND d.state='sent') THEN 'sent'
        WHEN EXISTS(SELECT 1 FROM app.announcement_email_deliveries d WHERE d.announcement_id=a.id AND d.state='failed')
          AND NOT EXISTS(SELECT 1 FROM app.announcement_email_deliveries d WHERE d.announcement_id=a.id AND d.state IN('pending','sending')) THEN 'failed'
        WHEN EXISTS(SELECT 1 FROM app.announcement_email_deliveries d WHERE d.announcement_id=a.id) THEN 'pending' ELSE 'idle' END,
    'mailError',EXISTS(SELECT 1 FROM app.announcement_email_deliveries d WHERE d.announcement_id=a.id AND d.failure_category IS NOT NULL),
    'recipientCount',(SELECT count(*) FROM app.announcement_email_deliveries d WHERE d.announcement_id=a.id),
    'sentCount',(SELECT count(*) FROM app.announcement_email_deliveries d WHERE d.announcement_id=a.id AND d.state='sent'))
 FROM app.announcements a WHERE a.id=target;
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.read_admin_announcements(admin_session uuid,target uuid DEFAULT NULL) RETURNS SETOF jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
BEGIN
    PERFORM app.announcement_admin(admin_session);
    RETURN QUERY SELECT app.announcement_json(a.id) FROM app.announcements a WHERE target IS NULL OR a.id=target;
END;
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.announcement_audience_options(admin_session uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
BEGIN
    PERFORM app.announcement_admin(admin_session);
    RETURN (SELECT COALESCE(jsonb_agg(jsonb_build_object('id',upper(replace(p.id::text,'-','')),'username',p.username,'fullName',p.full_name)
        ORDER BY lower(p.full_name),p.canonical_username,p.id),'[]'::jsonb)
        FROM app.authentication_principals p JOIN app.users u ON u.principal_id=p.id JOIN app.accounts a ON a.id=u.account_id
        WHERE p.role='user' AND p.disabled_at IS NULL AND a.state='active');
END;
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.save_announcement(admin_session uuid,target uuid,expected_revision bigint,requested jsonb,request_id text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
DECLARE actor uuid; old app.announcements%ROWTYPE; publishing boolean; recipients uuid[]; selected_count integer; expiry timestamptz;
    delivery_value text:=requested->>'delivery'; audience_value text:=requested->>'audience'; importance_value text:=requested->>'importance';
    frequency_value text:=requested->>'frequency'; subject_value text:=COALESCE(requested->>'subject',''); message_value text:=COALESCE(requested->>'message','');
    action_value text:=requested->>'action'; same_body boolean;
BEGIN
    actor:=app.announcement_admin(admin_session);
    IF target IS NULL OR expected_revision<0 OR action_value NOT IN('draft','publish') OR action_value IS NULL
      OR delivery_value NOT IN('banner','email') OR delivery_value IS NULL
      OR audience_value NOT IN('all','specific') OR audience_value IS NULL
      OR importance_value NOT IN('informational','attention') OR importance_value IS NULL THEN
        RAISE EXCEPTION 'invalid_announcement' USING ERRCODE='22023';
    END IF;
    publishing:=action_value='publish';
    IF length(subject_value)>200 OR subject_value~E'[\\r\\n]' OR length(message_value)>8000 THEN
        RAISE EXCEPTION 'invalid_announcement_message' USING ERRCODE='22023';
    END IF;
    IF publishing AND length(btrim(message_value))=0 THEN RAISE EXCEPTION 'invalid_announcement_message' USING ERRCODE='22023'; END IF;
    IF publishing AND delivery_value='email' AND length(btrim(subject_value))=0 THEN RAISE EXCEPTION 'invalid_announcement_subject' USING ERRCODE='22023'; END IF;
    IF delivery_value='banner' THEN
        IF frequency_value NOT IN('every_signin','next_signin','now_every_signin') OR frequency_value IS NULL THEN RAISE EXCEPTION 'invalid_announcement' USING ERRCODE='22023'; END IF;
        BEGIN expiry:=NULLIF(requested->>'expiresAt','')::timestamptz;
        EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN RAISE EXCEPTION 'invalid_announcement_expiration' USING ERRCODE='22023'; END;
        IF expiry IS NOT NULL AND NOT isfinite(expiry) OR publishing AND (expiry IS NULL OR expiry<clock_timestamp()+interval '10 minutes') THEN
            RAISE EXCEPTION 'invalid_announcement_expiration' USING ERRCODE='22023';
        END IF;
    ELSE frequency_value:=NULL;expiry:=NULL; END IF;
    BEGIN
        SELECT COALESCE(array_agg(DISTINCT value::uuid),'{}'::uuid[]) INTO recipients FROM jsonb_array_elements_text(COALESCE(requested->'audienceIds','[]'::jsonb));
    EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'invalid_announcement_audience' USING ERRCODE='22023'; END;
    IF array_length(recipients,1)>5000 THEN RAISE EXCEPTION 'invalid_announcement_audience' USING ERRCODE='22023'; END IF;
    IF audience_value='all' THEN recipients:='{}'::uuid[]; END IF;
    IF publishing AND audience_value='specific' THEN
        PERFORM 1 FROM app.authentication_principals p JOIN app.users u ON u.principal_id=p.id JOIN app.accounts a ON a.id=u.account_id
          WHERE p.id=ANY(recipients) AND p.role='user' AND p.disabled_at IS NULL AND a.state='active' FOR SHARE OF p,a;
        GET DIAGNOSTICS selected_count=ROW_COUNT;
        IF selected_count=0 OR selected_count<>cardinality(recipients) THEN RAISE EXCEPTION 'invalid_announcement_audience' USING ERRCODE='22023'; END IF;
    END IF;
    SELECT * INTO old FROM app.announcements WHERE id=target FOR UPDATE;
    IF FOUND THEN
        same_body:=old.delivery=delivery_value AND old.audience=audience_value AND old.importance=importance_value
          AND old.frequency IS NOT DISTINCT FROM frequency_value AND old.expires_at IS NOT DISTINCT FROM expiry
          AND old.subject=subject_value AND old.message=message_value
          AND (SELECT COALESCE(array_agg(r.principal_id ORDER BY r.principal_id),'{}'::uuid[]) FROM app.announcement_audiences r WHERE r.announcement_id=target)
              =(SELECT COALESCE(array_agg(v ORDER BY v),'{}'::uuid[]) FROM unnest(recipients) v);
        IF old.last_action=action_value AND same_body AND expected_revision=old.revision-1 THEN RETURN app.announcement_json(target); END IF;
        IF old.revision<>expected_revision THEN RAISE EXCEPTION 'announcement_conflict' USING ERRCODE='40001'; END IF;
        IF old.delivery<>delivery_value THEN RAISE EXCEPTION 'announcement_immutable_delivery' USING ERRCODE='22023'; END IF;
        IF old.delivery='email' AND (old.state='sent' OR EXISTS(SELECT 1 FROM app.announcement_email_deliveries WHERE announcement_id=target AND state='sent')) THEN RAISE EXCEPTION 'announcement_immutable_email' USING ERRCODE='22023'; END IF;
        IF EXISTS(SELECT 1 FROM app.announcement_email_deliveries WHERE announcement_id=target) THEN
            IF publishing AND same_body THEN
                UPDATE app.announcement_email_deliveries SET state='pending',attempts=0,available_at=clock_timestamp(),failure_category=NULL
                 WHERE announcement_id=target AND state='failed';
                RETURN app.announcement_json(target);
            END IF;
            IF EXISTS(SELECT 1 FROM app.announcement_email_deliveries WHERE announcement_id=target AND state IN('pending','sending')) THEN
                RAISE EXCEPTION 'announcement_immutable_email' USING ERRCODE='22023';
            END IF;
            DELETE FROM app.announcement_email_deliveries WHERE announcement_id=target;
        END IF;
        UPDATE app.announcements SET delivery=delivery_value,audience=audience_value,importance=importance_value,frequency=frequency_value,
          expires_at=expiry,subject=subject_value,message=message_value,state=CASE WHEN publishing AND delivery_value='banner' THEN 'posted' ELSE 'draft' END,
          revision=revision+1,last_action=action_value,published_at=CASE WHEN publishing AND delivery_value='banner' THEN clock_timestamp() END,
          sent_at=NULL,updated_at=clock_timestamp() WHERE id=target;
        DELETE FROM app.announcement_audiences WHERE announcement_id=target;
    ELSE
        IF expected_revision<>0 THEN RAISE EXCEPTION 'announcement_not_found' USING ERRCODE='P0002'; END IF;
        INSERT INTO app.announcements(id,administrator_id,delivery,audience,importance,frequency,expires_at,subject,message,state,last_action,published_at)
          VALUES(target,actor,delivery_value,audience_value,importance_value,frequency_value,expiry,subject_value,message_value,
            CASE WHEN publishing AND delivery_value='banner' THEN 'posted' ELSE 'draft' END,action_value,
            CASE WHEN publishing AND delivery_value='banner' THEN clock_timestamp() END);
    END IF;
    INSERT INTO app.announcement_audiences SELECT target,p.id FROM app.authentication_principals p WHERE p.id=ANY(recipients) AND p.role='user';
    IF publishing AND delivery_value='email' THEN
        INSERT INTO app.announcement_email_deliveries(announcement_id,principal_id)
          SELECT target,p.id FROM app.authentication_principals p JOIN app.users u ON u.principal_id=p.id JOIN app.accounts a ON a.id=u.account_id
          WHERE p.role='user' AND p.disabled_at IS NULL AND a.state='active' AND (audience_value='all' OR p.id=ANY(recipients));
        IF NOT FOUND THEN RAISE EXCEPTION 'invalid_announcement_audience' USING ERRCODE='22023'; END IF;
    END IF;
    INSERT INTO app.audit_records(id,actor_principal_id,action,target_type,target_id,request_id)
      VALUES(gen_random_uuid(),actor,'announcement.'||action_value,'announcement',target,request_id);
    RETURN app.announcement_json(target);
END;
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.command_announcement(admin_session uuid,target uuid,expected_revision bigint,command text,request_id text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
DECLARE actor uuid; item app.announcements%ROWTYPE;
BEGIN
    actor:=app.announcement_admin(admin_session);
    SELECT * INTO item FROM app.announcements WHERE id=target FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'announcement_not_found' USING ERRCODE='P0002'; END IF;
    IF item.revision<>expected_revision THEN RAISE EXCEPTION 'announcement_conflict' USING ERRCODE='40001'; END IF;
    IF command='delete' THEN DELETE FROM app.announcements WHERE id=target;
    ELSIF command='rescind' THEN
        IF item.delivery<>'banner' OR item.state<>'posted' OR item.expires_at IS NULL OR item.expires_at<=clock_timestamp() THEN
            RAISE EXCEPTION 'announcement_not_rescindable' USING ERRCODE='22023';
        END IF;
        UPDATE app.announcements SET state='rescinded',revision=revision+1,last_action='rescind',updated_at=clock_timestamp() WHERE id=target;
    ELSE RAISE EXCEPTION 'invalid_announcement' USING ERRCODE='22023'; END IF;
    INSERT INTO app.audit_records(id,actor_principal_id,action,target_type,target_id,request_id)
      VALUES(gen_random_uuid(),actor,'announcement.'||command,'announcement',target,request_id);
    RETURN app.announcement_json(target);
END;
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.read_announcement_banners(owner_session uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
DECLARE principal uuid; signed_in timestamptz;
BEGIN
    SELECT p.id,s.created_at INTO principal,signed_in FROM app.sessions s JOIN app.authentication_principals p ON p.id=s.principal_id
      JOIN app.users u ON u.principal_id=p.id JOIN app.accounts account ON account.id=u.account_id
      WHERE s.id=owner_session AND p.role='user' AND p.disabled_at IS NULL AND account.state='active'
        AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() FOR SHARE OF p,s,account;
    IF principal IS NULL THEN RAISE EXCEPTION 'owner session required' USING ERRCODE='42501'; END IF;
    INSERT INTO app.announcement_banner_deliveries(announcement_id,revision,principal_id,session_id)
      SELECT a.id,a.revision,principal,owner_session FROM app.announcements a
      WHERE a.delivery='banner' AND a.state='posted' AND a.expires_at>statement_timestamp() AND a.frequency='next_signin'
        AND a.published_at<=signed_in AND (a.audience='all' OR EXISTS(SELECT 1 FROM app.announcement_audiences r WHERE r.announcement_id=a.id AND r.principal_id=principal))
      ON CONFLICT DO NOTHING;
    RETURN (SELECT COALESCE(jsonb_agg(jsonb_build_object('id',upper(replace(a.id::text,'-','')),'revision',a.revision,'importance',a.importance,
      'message',a.message,'expiresAt',a.expires_at) ORDER BY a.published_at DESC,a.id),'[]'::jsonb)
      FROM app.announcements a WHERE a.delivery='banner' AND a.state='posted' AND a.expires_at>statement_timestamp()
      AND (a.audience='all' OR EXISTS(SELECT 1 FROM app.announcement_audiences r WHERE r.announcement_id=a.id AND r.principal_id=principal))
      AND (a.frequency='now_every_signin' OR a.published_at<=signed_in AND (a.frequency='every_signin'
        OR EXISTS(SELECT 1 FROM app.announcement_banner_deliveries d WHERE d.announcement_id=a.id AND d.revision=a.revision AND d.principal_id=principal AND d.session_id=owner_session))));
END;
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.claim_announcement_email(claim_token uuid) RETURNS TABLE(id uuid,recipient text,subject text,message text,importance text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
DECLARE item app.announcement_email_deliveries%ROWTYPE; address text;
BEGIN
    IF claim_token IS NULL THEN RAISE EXCEPTION 'email lease required' USING ERRCODE='22023'; END IF;
    SELECT d.* INTO item FROM app.announcement_email_deliveries d
      WHERE (d.state='pending' AND d.available_at<=clock_timestamp() OR d.state='sending' AND d.lease_expires_at<=clock_timestamp())
      ORDER BY d.available_at,d.id FOR UPDATE SKIP LOCKED LIMIT 1;
    IF NOT FOUND THEN RETURN; END IF;
    IF item.attempts>=8 THEN
        UPDATE app.announcement_email_deliveries d SET state='failed',failure_category='interrupted',lease_token=NULL,lease_expires_at=NULL WHERE d.id=item.id;RETURN;
    END IF;
    SELECT p.email INTO address FROM app.authentication_principals p JOIN app.users u ON u.principal_id=p.id JOIN app.accounts a ON a.id=u.account_id
      WHERE p.id=item.principal_id AND p.role='user' AND p.disabled_at IS NULL AND a.state='active';
    IF address IS NULL THEN
        UPDATE app.announcement_email_deliveries d SET state='failed',failure_category='inactive',lease_token=NULL,lease_expires_at=NULL WHERE d.id=item.id;
        RETURN;
    END IF;
    UPDATE app.announcement_email_deliveries d SET state='sending',attempts=attempts+1,lease_token=claim_token,lease_expires_at=clock_timestamp()+interval '2 minutes' WHERE d.id=item.id;
    RETURN QUERY SELECT item.id,address,a.subject,a.message,a.importance FROM app.announcements a WHERE a.id=item.announcement_id;
END;
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.finish_announcement_email(target uuid,claim_token uuid,category text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
DECLARE announcement uuid;
BEGIN
    IF category IS NULL OR category NOT IN('','timeout','authentication','rejected','tls','interrupted','invalid') THEN RAISE EXCEPTION 'invalid email result' USING ERRCODE='22023'; END IF;
    UPDATE app.announcement_email_deliveries d SET state=CASE WHEN category='' THEN 'sent' WHEN attempts>=8 OR category='invalid' THEN 'failed' ELSE 'pending' END,
      sent_at=CASE WHEN category='' THEN clock_timestamp() END,failure_category=NULLIF(category,''),lease_token=NULL,lease_expires_at=NULL,
      available_at=clock_timestamp()+make_interval(secs=>LEAST(3600,30*power(2,GREATEST(0,attempts-1))))
      WHERE d.id=target AND d.state='sending' AND d.lease_token=claim_token RETURNING announcement_id INTO announcement;
    IF announcement IS NULL THEN RETURN false; END IF;
    UPDATE app.announcements a SET state='sent',sent_at=(SELECT min(d.sent_at) FROM app.announcement_email_deliveries d WHERE d.announcement_id=a.id AND d.state='sent'),updated_at=clock_timestamp()
      WHERE a.id=announcement AND a.state<>'sent'
      AND EXISTS(SELECT 1 FROM app.announcement_email_deliveries d WHERE d.announcement_id=a.id AND d.state='sent');
    RETURN true;
END;
$function$;
-- +goose StatementEnd

GRANT CREATE ON SCHEMA app TO workouts_security_owner;
ALTER FUNCTION app.announcement_admin(uuid) OWNER TO workouts_security_owner;
ALTER FUNCTION app.announcement_json(uuid) OWNER TO workouts_security_owner;
ALTER FUNCTION app.read_admin_announcements(uuid,uuid) OWNER TO workouts_security_owner;
ALTER FUNCTION app.announcement_audience_options(uuid) OWNER TO workouts_security_owner;
ALTER FUNCTION app.save_announcement(uuid,uuid,bigint,jsonb,text) OWNER TO workouts_security_owner;
ALTER FUNCTION app.command_announcement(uuid,uuid,bigint,text,text) OWNER TO workouts_security_owner;
ALTER FUNCTION app.read_announcement_banners(uuid) OWNER TO workouts_security_owner;
ALTER FUNCTION app.claim_announcement_email(uuid) OWNER TO workouts_security_owner;
ALTER FUNCTION app.finish_announcement_email(uuid,uuid,text) OWNER TO workouts_security_owner;
REVOKE CREATE ON SCHEMA app FROM workouts_security_owner;
REVOKE ALL ON FUNCTION app.announcement_admin(uuid),app.announcement_json(uuid),app.read_admin_announcements(uuid,uuid),
    app.announcement_audience_options(uuid),app.save_announcement(uuid,uuid,bigint,jsonb,text),app.command_announcement(uuid,uuid,bigint,text,text),
    app.read_announcement_banners(uuid),app.claim_announcement_email(uuid),app.finish_announcement_email(uuid,uuid,text)
FROM PUBLIC,workouts_api,workouts_worker,workouts_coverage_worker,workouts_tiles;
GRANT EXECUTE ON FUNCTION app.read_admin_announcements(uuid,uuid),app.announcement_audience_options(uuid),
    app.save_announcement(uuid,uuid,bigint,jsonb,text),app.command_announcement(uuid,uuid,bigint,text,text),app.read_announcement_banners(uuid),
    app.claim_announcement_email(uuid),app.finish_announcement_email(uuid,uuid,text) TO workouts_api;
-- Announcement domain end.

UPDATE app.schema_metadata SET schema_version=32,minimum_runtime_version=32 WHERE singleton;

-- +goose Down
-- +goose StatementBegin
DO $block$ BEGIN
    RAISE EXCEPTION 'admin account metadata is forward-only; restore the pre-migration backup to roll back'
        USING ERRCODE='55000';
END; $block$;
-- +goose StatementEnd
