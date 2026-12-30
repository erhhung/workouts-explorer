-- +goose Up
-- Browser-upload inventory is private account data. Readiness, not file existence,
-- gates the future worker adapter; transfer and processing outcomes stay separate.
ALTER TABLE app.preferences ADD COLUMN max_concurrent_uploads integer;
ALTER TABLE app.preferences ADD CONSTRAINT preferences_max_concurrent_uploads_check
    CHECK (max_concurrent_uploads BETWEEN 1 AND 5);

CREATE TABLE app.workout_upload_sessions (
    id uuid PRIMARY KEY,
    account_id uuid NOT NULL REFERENCES app.accounts(id) ON DELETE CASCADE,
    created_by uuid NOT NULL REFERENCES app.authentication_principals(id) ON DELETE CASCADE,
    username_snapshot text NOT NULL CHECK (octet_length(username_snapshot) BETWEEN 1 AND 128
        AND position('/' IN username_snapshot)=0 AND position(chr(92) IN username_snapshot)=0
        AND username_snapshot NOT IN ('.','..')),
    state text NOT NULL DEFAULT 'receiving' CHECK (state IN ('receiving','finished','cancel-requested','canceled','abandoned')),
    file_count integer NOT NULL CHECK (file_count>0),
    max_concurrent_uploads integer NOT NULL CHECK (max_concurrent_uploads BETWEEN 1 AND 5),
    max_retries_per_file integer NOT NULL DEFAULT 1 CHECK (max_retries_per_file BETWEEN 0 AND 10),
    created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
    updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
    expires_at timestamptz NOT NULL,
    transfer_finished_at timestamptz,
    cancel_requested_at timestamptz,
    canceled_at timestamptz,
    -- Admission and received bytes renew this timestamp; heartbeats are observation only.
    last_activity_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
    abandoned_at timestamptz,
    UNIQUE(id,account_id),
    CHECK (expires_at>created_at)
);
CREATE INDEX workout_upload_sessions_account ON app.workout_upload_sessions(account_id,created_at DESC);
CREATE INDEX workout_upload_sessions_expiry ON app.workout_upload_sessions(expires_at)
    WHERE state IN ('receiving','cancel-requested');

CREATE TABLE app.workout_upload_batches (
    id uuid PRIMARY KEY,
    account_id uuid NOT NULL,
    session_id uuid NOT NULL,
    ordinal integer NOT NULL CHECK (ordinal>0),
    provider_format text NOT NULL CHECK (provider_format ~ '^[a-z][a-z0-9_-]{0,63}$'),
    file_count integer NOT NULL CHECK (file_count>0),
    input_state text NOT NULL DEFAULT 'pending' CHECK (input_state IN ('pending','receiving','sealed','canceled','abandoned')),
    job_id uuid,
    created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
    started_at timestamptz,
    sealed_at timestamptz,
    last_uploaded_at timestamptz,
    canceled_at timestamptz,
    abandoned_at timestamptz,
    cleanup_state text NOT NULL DEFAULT 'pending' CHECK (cleanup_state IN ('pending','running','complete','failed')),
    cleanup_attempt integer NOT NULL DEFAULT 0 CHECK (cleanup_attempt>=0),
    cleanup_token uuid,
    cleanup_lease_expires_at timestamptz,
    cleaned_at timestamptz,
    UNIQUE(id,session_id,account_id),
    UNIQUE(session_id,ordinal),
    UNIQUE(session_id,provider_format),
    UNIQUE(job_id),
    FOREIGN KEY(session_id,account_id) REFERENCES app.workout_upload_sessions(id,account_id) ON DELETE CASCADE,
    FOREIGN KEY(job_id,account_id) REFERENCES app.jobs(id,account_id) ON DELETE SET NULL (job_id),
    CHECK ((cleanup_state='running' AND cleanup_token IS NOT NULL AND cleanup_lease_expires_at IS NOT NULL)
        OR (cleanup_state<>'running' AND cleanup_token IS NULL AND cleanup_lease_expires_at IS NULL))
);
CREATE UNIQUE INDEX workout_upload_one_receiving_batch ON app.workout_upload_batches(session_id)
    WHERE input_state='receiving';
CREATE INDEX workout_upload_batches_abandoned ON app.workout_upload_batches(last_uploaded_at)
    WHERE input_state='abandoned' AND cleanup_state<>'complete';
CREATE INDEX workout_upload_batches_canceled ON app.workout_upload_batches(canceled_at)
    WHERE input_state='canceled' AND cleanup_state<>'complete';

CREATE TABLE app.workout_upload_files (
    id uuid PRIMARY KEY,
    account_id uuid NOT NULL,
    session_id uuid NOT NULL,
    batch_id uuid NOT NULL,
    ordinal integer NOT NULL CHECK (ordinal>0),
    filename text NOT NULL CHECK (octet_length(filename) BETWEEN 1 AND 255
        AND position('/' IN filename)=0 AND position(chr(92) IN filename)=0 AND filename NOT IN ('.','..')),
    export_date date,
    expected_bytes bigint NOT NULL CHECK (expected_bytes>=0),
    received_bytes bigint NOT NULL DEFAULT 0 CHECK (received_bytes>=0 AND received_bytes<=expected_bytes),
    transfer_state text NOT NULL DEFAULT 'pending' CHECK (transfer_state IN ('pending','receiving','accepted','failed','canceled')),
    processing_state text NOT NULL DEFAULT 'pending' CHECK (processing_state IN ('pending','processing','succeeded','failed','canceled')),
    processing_skipped boolean NOT NULL DEFAULT false CHECK(NOT processing_skipped OR processing_state='succeeded'),
    receive_attempt integer NOT NULL DEFAULT 0 CHECK (receive_attempt>=0),
    network_retry_request_id uuid,
    network_retry_count integer NOT NULL DEFAULT 0 CHECK (network_retry_count BETWEEN 0 AND 10),
    network_retry_request_ids uuid[] NOT NULL DEFAULT '{}',
    receive_token uuid,
    receive_lease_expires_at timestamptz,
    checksum_sha256 bytea CHECK (checksum_sha256 IS NULL OR octet_length(checksum_sha256)=32),
    accepted_at timestamptz,
    processing_job_id uuid,
    processing_started_at timestamptz,
    processed_at timestamptz,
    failure_code text CHECK (length(failure_code)<=64),
    failure_summary text CHECK (length(failure_summary)<=1024),
    created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
    updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
    UNIQUE(id,account_id),
    UNIQUE(session_id,ordinal),
    UNIQUE(batch_id,filename),
    FOREIGN KEY(batch_id,session_id,account_id) REFERENCES app.workout_upload_batches(id,session_id,account_id) ON DELETE CASCADE,
    FOREIGN KEY(processing_job_id,account_id) REFERENCES app.jobs(id,account_id) ON DELETE SET NULL (processing_job_id),
    CHECK ((transfer_state='receiving' AND receive_token IS NOT NULL AND receive_lease_expires_at IS NOT NULL)
        OR (transfer_state<>'receiving' AND receive_token IS NULL AND receive_lease_expires_at IS NULL)),
    CHECK (transfer_state<>'accepted' OR (accepted_at IS NOT NULL AND checksum_sha256 IS NOT NULL AND received_bytes=expected_bytes)),
    CHECK (processing_state NOT IN ('processing','succeeded') OR accepted_at IS NOT NULL),
    CONSTRAINT workout_upload_files_network_retries_check CHECK (cardinality(network_retry_request_ids)=network_retry_count
        AND network_retry_request_id IS NOT DISTINCT FROM network_retry_request_ids[network_retry_count])
);
CREATE INDEX workout_upload_files_ready ON app.workout_upload_files(batch_id,ordinal)
    WHERE transfer_state='accepted' AND processing_state='pending';
CREATE INDEX workout_upload_files_receiving ON app.workout_upload_files(receive_lease_expires_at)
    WHERE transfer_state='receiving';
CREATE INDEX workout_upload_files_job ON app.workout_upload_files(processing_job_id)
    WHERE processing_job_id IS NOT NULL;

ALTER TABLE app.workout_upload_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.workout_upload_sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE app.workout_upload_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.workout_upload_batches FORCE ROW LEVEL SECURITY;
ALTER TABLE app.workout_upload_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.workout_upload_files FORCE ROW LEVEL SECURITY;
CREATE POLICY workout_upload_sessions_account ON app.workout_upload_sessions TO workouts_api
    USING(account_id=app.current_account_id()) WITH CHECK(account_id=app.current_account_id());
CREATE POLICY workout_upload_batches_account ON app.workout_upload_batches TO workouts_api
    USING(account_id=app.current_account_id()) WITH CHECK(account_id=app.current_account_id());
CREATE POLICY workout_upload_files_account ON app.workout_upload_files TO workouts_api
    USING(account_id=app.current_account_id()) WITH CHECK(account_id=app.current_account_id());
CREATE POLICY workout_upload_sessions_owner ON app.workout_upload_sessions TO workouts_security_owner USING(true) WITH CHECK(true);
CREATE POLICY workout_upload_batches_owner ON app.workout_upload_batches TO workouts_security_owner USING(true) WITH CHECK(true);
CREATE POLICY workout_upload_files_owner ON app.workout_upload_files TO workouts_security_owner USING(true) WITH CHECK(true);
REVOKE ALL ON app.workout_upload_sessions,app.workout_upload_batches,app.workout_upload_files
    FROM PUBLIC,workouts_api,workouts_worker,workouts_coverage_worker,workouts_tiles;
GRANT SELECT,INSERT,UPDATE,DELETE ON app.workout_upload_sessions,app.workout_upload_batches,app.workout_upload_files
    TO workouts_api,workouts_security_owner;

CREATE TRIGGER account_active_api_write BEFORE INSERT OR UPDATE ON app.workout_upload_sessions
    FOR EACH ROW EXECUTE FUNCTION app.require_active_api_account();
CREATE TRIGGER account_active_api_write BEFORE INSERT OR UPDATE ON app.workout_upload_batches
    FOR EACH ROW EXECUTE FUNCTION app.require_active_api_account();
CREATE TRIGGER account_active_api_write BEFORE INSERT OR UPDATE ON app.workout_upload_files
    FOR EACH ROW EXECUTE FUNCTION app.require_active_api_account();

-- +goose StatementBegin
DO $migration$
DECLARE definition text;
BEGIN
    definition:=pg_get_functiondef('app.account_purge_tables()'::regprocedure);
    IF position('SELECT ARRAY[''private_staging_receipts''' IN definition)=0 THEN
        RAISE EXCEPTION 'unexpected account purge inventory';
    END IF;
    EXECUTE replace(definition,'SELECT ARRAY[''private_staging_receipts''',
        'SELECT ARRAY[''workout_upload_files'',''workout_upload_batches'',''workout_upload_sessions'',''private_staging_receipts''');
END;
$migration$;
-- +goose StatementEnd

-- Manual upload intake and lifecycle.
ALTER TABLE app.sources ADD COLUMN upload_origin boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX sources_upload_origin_account ON app.sources(account_id) WHERE upload_origin;
ALTER POLICY sources_account_policy ON app.sources
    USING(account_id=app.current_account_id() AND deleted_at IS NULL AND (current_user<>'workouts_api' OR NOT upload_origin))
    WITH CHECK(account_id=app.current_account_id() AND (current_user<>'workouts_api' OR NOT upload_origin));

ALTER TABLE app.workout_upload_files ADD COLUMN dispatch_token uuid;
ALTER TABLE app.workout_upload_files ADD COLUMN dispatch_lease_expires_at timestamptz;
ALTER TABLE app.workout_upload_files ADD COLUMN dispatch_attempt integer NOT NULL DEFAULT 0 CHECK(dispatch_attempt>=0);
ALTER TABLE app.workout_upload_files ADD CONSTRAINT workout_upload_dispatch_lease_check
    CHECK((dispatch_token IS NULL)=(dispatch_lease_expires_at IS NULL));

CREATE TABLE app.workout_upload_function_baseline(signature text PRIMARY KEY,definition text NOT NULL);
REVOKE ALL ON app.workout_upload_function_baseline FROM PUBLIC,workouts_api,workouts_worker,workouts_coverage_worker,workouts_tiles;
INSERT INTO app.workout_upload_function_baseline
    SELECT signature,pg_get_functiondef(signature::regprocedure) FROM unnest(ARRAY[
        'app.resolve_ingest_workout_identity(uuid,text,uuid,uuid,uuid,text,text,bytea)',
        'app.enforce_ingest_identity()',
        'app.derive_parent_status(uuid)',
        'app.read_job_history(text,text,integer,bigint,integer)',
        'app.read_job_history(text,text,integer,bigint,integer,integer,integer)']) signature;
INSERT INTO app.workout_upload_function_baseline VALUES('_source_insert_privilege',
    CASE WHEN has_table_privilege('workouts_security_owner','app.sources','INSERT') THEN 'SELECT 1;'
         ELSE 'REVOKE INSERT ON app.sources FROM workouts_security_owner;' END);
GRANT INSERT ON app.sources TO workouts_security_owner;

-- The normal configured-source fence remains authoritative. Origins only become
-- adoptable owners; uploads routed to a live configured owner retain that owner.
-- +goose StatementBegin
DO $migration$
DECLARE definition text;
BEGIN
    definition:=pg_get_functiondef('app.resolve_ingest_workout_identity(uuid,text,uuid,uuid,uuid,text,text,bytea)'::regprocedure);
    IF position('SELECT source.deleted_at INTO STRICT owner_deleted_at' IN definition)=0 OR
       position('resolve_ingest_workout_identity.provider_id IS NULL AND workout.source_id = capability.source_id' IN definition)=0 THEN
        RAISE EXCEPTION 'unexpected workout identity resolver';
    END IF;
    definition:=replace(definition,'SELECT source.deleted_at INTO STRICT owner_deleted_at',
        'SELECT CASE WHEN source.upload_origin THEN transaction_timestamp() ELSE source.deleted_at END INTO STRICT owner_deleted_at');
    definition:=replace(definition,'resolve_ingest_workout_identity.provider_id IS NULL AND workout.source_id = capability.source_id',
        'resolve_ingest_workout_identity.provider_id IS NULL AND (workout.source_id = capability.source_id OR EXISTS(SELECT 1 FROM app.sources origin WHERE origin.account_id=capability.account_id AND origin.upload_origin AND origin.id IN(workout.source_id,capability.source_id)))');
    EXECUTE definition;

    definition:=pg_get_functiondef('app.enforce_ingest_identity()'::regprocedure);
    IF position('OLD.provider_id IS NULL OR OLD.deletion_requested_at' IN definition)=0 OR
       position('old_source.deleted_at IS NOT NULL' IN definition)=0 THEN
        RAISE EXCEPTION 'unexpected workout identity trigger';
    END IF;
    definition:=replace(definition,'OLD.provider_id IS NULL OR OLD.deletion_requested_at',
        '(OLD.provider_id IS NULL AND NOT EXISTS(SELECT 1 FROM app.sources origin WHERE origin.account_id=OLD.account_id AND origin.upload_origin AND origin.id IN(OLD.source_id,NEW.source_id))) OR OLD.deletion_requested_at');
    definition:=replace(definition,'old_source.deleted_at IS NOT NULL',
        '(old_source.deleted_at IS NOT NULL OR old_source.upload_origin)');
    EXECUTE definition;
END;
$migration$;
-- +goose StatementEnd

ALTER TABLE app.job_source_contexts ADD COLUMN upload_file_id uuid REFERENCES app.workout_upload_files(id) ON DELETE CASCADE;
ALTER TABLE app.job_source_contexts ADD COLUMN upload_identity_keys text[];
ALTER TABLE app.job_source_contexts ADD CONSTRAINT job_source_upload_input_check CHECK(
    (upload_file_id IS NULL)=(upload_identity_keys IS NULL) AND cardinality(upload_identity_keys)<=10000);
ALTER TABLE app.workout_upload_files ADD COLUMN cleaned_at timestamptz;

-- Intent is separate from rows held by in-flight ingest transactions. Its FK
-- key-share lock is compatible with their input fences, so acknowledgement need
-- not wait for those transactions or recursive job cancellation to finish.
CREATE TABLE app.workout_upload_cancellations (
    session_id uuid PRIMARY KEY,
    account_id uuid NOT NULL REFERENCES app.accounts(id) ON DELETE CASCADE,
    requested_by uuid NOT NULL REFERENCES app.authentication_principals(id),
    requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    reconciled_at timestamptz,
    FOREIGN KEY(session_id,account_id) REFERENCES app.workout_upload_sessions(id,account_id) ON DELETE CASCADE
);
CREATE INDEX workout_upload_cancellations_pending ON app.workout_upload_cancellations(requested_at) WHERE reconciled_at IS NULL;
ALTER TABLE app.workout_upload_cancellations ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.workout_upload_cancellations FORCE ROW LEVEL SECURITY;
CREATE POLICY workout_upload_cancellations_owner ON app.workout_upload_cancellations
    TO workouts_security_owner USING(true) WITH CHECK(true);
CREATE TRIGGER account_active_api_write BEFORE INSERT OR UPDATE ON app.workout_upload_cancellations
    FOR EACH ROW EXECUTE FUNCTION app.require_active_api_account();

-- +goose StatementBegin
CREATE FUNCTION app.read_owned_upload_cancellation(target_session uuid) RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
    SELECT requested_at FROM app.workout_upload_cancellations
    WHERE session_id=target_session AND account_id=app.current_account_id()
$function$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE FUNCTION app.read_owned_upload_job_cancellation(target_job uuid) RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
    SELECT min(request.requested_at) FROM app.workout_upload_cancellations request
    WHERE request.account_id=app.current_account_id() AND (
        EXISTS(SELECT 1 FROM app.workout_upload_batches batch WHERE batch.session_id=request.session_id
            AND batch.account_id=request.account_id AND batch.job_id=target_job)
        OR EXISTS(SELECT 1 FROM app.job_source_contexts context JOIN app.workout_upload_files file
            ON file.id=context.upload_file_id AND file.account_id=context.account_id
            WHERE context.job_id=target_job AND context.account_id=request.account_id AND file.session_id=request.session_id))
$function$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE FUNCTION app.request_owned_upload_cancellation(target_session uuid,requester uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
DECLARE target_account uuid; input_state text;
BEGIN
    SELECT session.account_id,session.state INTO target_account,input_state FROM app.workout_upload_sessions session
        JOIN app.users owner ON owner.account_id=session.account_id AND owner.principal_id=requester
        WHERE session.id=target_session AND session.account_id=app.current_account_id();
    IF NOT FOUND THEN RETURN false; END IF;
    IF input_state IN ('canceled','abandoned') THEN RETURN true; END IF;
    INSERT INTO app.workout_upload_cancellations(session_id,account_id,requested_by)
        VALUES(target_session,target_account,requester) ON CONFLICT(session_id) DO NOTHING;
    RETURN true;
END;
$function$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE FUNCTION app.request_owned_upload_job_cancellation(target_job uuid,requester uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
DECLARE target_session uuid;
BEGIN
    SELECT COALESCE(batch.session_id,file.session_id) INTO target_session FROM app.jobs job
        LEFT JOIN app.workout_upload_batches batch ON batch.job_id=job.id AND batch.account_id=job.account_id
        LEFT JOIN app.job_source_contexts context ON context.job_id=job.id AND context.account_id=job.account_id
        LEFT JOIN app.workout_upload_files file ON file.id=context.upload_file_id AND file.account_id=job.account_id
        WHERE job.id=target_job AND job.account_id=app.current_account_id() AND job.status IN ('queued','running');
    IF target_session IS NULL THEN RETURN false; END IF;
    RETURN app.request_owned_upload_cancellation(target_session,requester);
END;
$function$;
-- +goose StatementEnd
GRANT CREATE ON SCHEMA app TO workouts_security_owner;
ALTER TABLE app.workout_upload_cancellations OWNER TO workouts_security_owner;
ALTER FUNCTION app.read_owned_upload_cancellation(uuid) OWNER TO workouts_security_owner;
ALTER FUNCTION app.read_owned_upload_job_cancellation(uuid) OWNER TO workouts_security_owner;
ALTER FUNCTION app.request_owned_upload_cancellation(uuid,uuid) OWNER TO workouts_security_owner;
ALTER FUNCTION app.request_owned_upload_job_cancellation(uuid,uuid) OWNER TO workouts_security_owner;
REVOKE CREATE ON SCHEMA app FROM workouts_security_owner;
REVOKE ALL ON TABLE app.workout_upload_cancellations FROM PUBLIC,workouts_api,workouts_worker,workouts_coverage_worker,workouts_tiles;
REVOKE ALL ON FUNCTION app.read_owned_upload_cancellation(uuid),app.read_owned_upload_job_cancellation(uuid),app.request_owned_upload_cancellation(uuid,uuid),app.request_owned_upload_job_cancellation(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.read_owned_upload_cancellation(uuid),app.read_owned_upload_job_cancellation(uuid),app.request_owned_upload_cancellation(uuid,uuid),app.request_owned_upload_job_cancellation(uuid,uuid) TO workouts_api;
GRANT EXECUTE ON FUNCTION app.read_owned_upload_job_cancellation(uuid) TO workouts_worker;

-- Abandonment is a distinct terminal presentation over the same fenced stop.
-- +goose StatementBegin
CREATE FUNCTION app.read_owned_upload_job_display_status(target_job uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
    SELECT CASE WHEN job.status='canceled' AND COALESCE(batch.input_state,input_batch.input_state)='abandoned'
        THEN 'abandoned' END
    FROM app.jobs job
    LEFT JOIN app.workout_upload_batches batch ON batch.job_id=job.id AND batch.account_id=job.account_id
    LEFT JOIN app.job_source_contexts context ON context.job_id=job.id AND context.account_id=job.account_id
    LEFT JOIN app.workout_upload_files file ON file.id=context.upload_file_id AND file.account_id=job.account_id
    LEFT JOIN app.workout_upload_batches input_batch ON input_batch.id=file.batch_id AND input_batch.account_id=job.account_id
    WHERE job.id=target_job AND job.account_id=app.current_account_id()
$function$;
-- +goose StatementEnd
GRANT CREATE ON SCHEMA app TO workouts_security_owner;
ALTER FUNCTION app.read_owned_upload_job_display_status(uuid) OWNER TO workouts_security_owner;
REVOKE CREATE ON SCHEMA app FROM workouts_security_owner;
REVOKE ALL ON FUNCTION app.read_owned_upload_job_display_status(uuid) FROM PUBLIC,workouts_api,workouts_worker,workouts_coverage_worker,workouts_tiles;
GRANT EXECUTE ON FUNCTION app.read_owned_upload_job_display_status(uuid) TO workouts_api;

-- Terminal counters must include committed file receipts even when cancellation
-- prevented the worker's final progress RPC. Retained totals may outlive events;
-- missing historical route facts stay unknown rather than becoming zero.
-- +goose StatementBegin
CREATE FUNCTION app.sync_ingest_committed_results(target_job uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
DECLARE target_parent uuid;
BEGIN
    IF NOT EXISTS(SELECT 1 FROM app.jobs job WHERE job.id=target_job AND job.account_id=app.current_account_id()
        AND job.kind IN ('manual-ingest-source','scheduled-ingest-source')) THEN RETURN; END IF;
    WITH facts AS (
        SELECT count(*) FILTER(WHERE kind='created') AS created,
            count(*) FILTER(WHERE kind IN ('updated','adopted')) AS updated,
            count(*) FILTER(WHERE kind IN ('matched-unchanged','skipped-live-owner')) AS unchanged,
            count(*) FILTER(WHERE kind='created' AND has_route IS NOT NULL) AS known_created,
            count(*) FILTER(WHERE kind IN ('updated','adopted') AND has_route IS NOT NULL) AS known_updated,
            count(*) FILTER(WHERE kind='created' AND has_route) AS routed_created,
            count(*) FILTER(WHERE kind IN ('updated','adopted') AND has_route) AS routed_updated
        FROM app.workout_import_events WHERE job_id=target_job AND account_id=app.current_account_id()
    )
    UPDATE app.job_progress progress SET
        workouts_created=greatest(progress.workouts_created,facts.created),
        workouts_updated=greatest(progress.workouts_updated,facts.updated),
        workouts_unchanged=greatest(progress.workouts_unchanged,facts.unchanged),
        workouts_created_with_route=CASE WHEN greatest(progress.workouts_created,facts.created)=facts.known_created THEN facts.routed_created END,
        workouts_updated_with_route=CASE WHEN greatest(progress.workouts_updated,facts.updated)=facts.known_updated THEN facts.routed_updated END,
        updated_at=clock_timestamp()
    FROM facts WHERE progress.job_id=target_job AND progress.account_id=app.current_account_id();
    SELECT parent.id INTO target_parent FROM app.jobs child JOIN app.jobs parent ON parent.id=child.parent_job_id AND parent.account_id=child.account_id
        WHERE child.id=target_job;
    IF target_parent IS NOT NULL THEN
        WITH totals AS (
            SELECT sum(progress.workouts_created) AS created,sum(progress.workouts_updated) AS updated,
                sum(progress.workouts_unchanged) AS unchanged,
                bool_and(progress.workouts_created_with_route IS NOT NULL) AS known_created,
                bool_and(progress.workouts_updated_with_route IS NOT NULL) AS known_updated,
                sum(progress.workouts_created_with_route) AS routed_created,sum(progress.workouts_updated_with_route) AS routed_updated
            FROM app.jobs child JOIN app.job_progress progress ON progress.job_id=child.id AND progress.account_id=child.account_id
            WHERE child.parent_job_id=target_parent AND child.account_id=app.current_account_id()
        )
        UPDATE app.job_progress progress SET workouts_created=greatest(progress.workouts_created,totals.created),
            workouts_updated=greatest(progress.workouts_updated,totals.updated),workouts_unchanged=greatest(progress.workouts_unchanged,totals.unchanged),
            workouts_created_with_route=CASE WHEN greatest(progress.workouts_created,totals.created)=totals.created AND totals.known_created THEN totals.routed_created END,
            workouts_updated_with_route=CASE WHEN greatest(progress.workouts_updated,totals.updated)=totals.updated AND totals.known_updated THEN totals.routed_updated END,
            updated_at=clock_timestamp()
        FROM totals WHERE progress.job_id=target_parent AND progress.account_id=app.current_account_id();
    END IF;
END;
$function$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE FUNCTION app.ingest_terminal_committed_results() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
BEGIN
    PERFORM app.sync_ingest_committed_results(NEW.id);
    RETURN NEW;
END;
$function$;
-- +goose StatementEnd
GRANT CREATE ON SCHEMA app TO workouts_security_owner;
ALTER FUNCTION app.sync_ingest_committed_results(uuid) OWNER TO workouts_security_owner;
ALTER FUNCTION app.ingest_terminal_committed_results() OWNER TO workouts_security_owner;
REVOKE CREATE ON SCHEMA app FROM workouts_security_owner;
REVOKE ALL ON FUNCTION app.sync_ingest_committed_results(uuid),app.ingest_terminal_committed_results() FROM PUBLIC,workouts_api,workouts_worker,workouts_coverage_worker,workouts_tiles;
CREATE TRIGGER ingest_terminal_committed_results BEFORE UPDATE OF status ON app.jobs FOR EACH ROW
    WHEN(NEW.kind IN ('manual-ingest-source','scheduled-ingest-source') AND NEW.status IN ('succeeded','failed','canceled') AND OLD.status IS DISTINCT FROM NEW.status)
    EXECUTE FUNCTION app.ingest_terminal_committed_results();

-- +goose StatementBegin
CREATE FUNCTION app.refresh_workout_upload_job(target_batch uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
DECLARE batch app.workout_upload_batches%ROWTYPE; state text; current_state text; changed_workouts bigint;
    remaining bigint; uploads_failed bigint; files_processed bigint; summary_fields jsonb; summary_message text;
BEGIN
    SELECT * INTO batch FROM app.workout_upload_batches WHERE id=target_batch FOR UPDATE SKIP LOCKED;
    IF NOT FOUND OR batch.job_id IS NULL THEN RETURN; END IF;
    PERFORM set_config('app.account_id',batch.account_id::text,true);
    -- Finish/recovery owns the parent before the batch. Never wait on that parent
    -- while holding the batch; the maintenance pass retries skipped refreshes.
    SELECT status INTO current_state FROM app.jobs WHERE id=batch.job_id FOR UPDATE SKIP LOCKED;
    IF NOT FOUND THEN RETURN; END IF;
    IF current_state IN ('succeeded','partially-succeeded','failed','canceled') THEN RETURN; END IF;
    IF batch.input_state IN ('canceled','abandoned') AND NOT EXISTS(SELECT 1 FROM app.jobs child WHERE child.parent_job_id=batch.job_id AND child.status IN ('queued','running')) THEN
        UPDATE app.workout_upload_files SET processing_state='canceled',processed_at=clock_timestamp() WHERE batch_id=batch.id AND processing_state IN ('pending','processing');
    END IF;
    UPDATE app.workout_upload_files file SET processing_state=CASE
        WHEN EXISTS(SELECT 1 FROM app.job_source_contexts context JOIN app.jobs child ON child.id=context.job_id WHERE context.upload_file_id=file.id AND child.status='failed') THEN 'failed'
        WHEN EXISTS(SELECT 1 FROM app.job_source_contexts context JOIN app.jobs child ON child.id=context.job_id WHERE context.upload_file_id=file.id AND child.status='canceled') THEN 'canceled'
        ELSE 'succeeded' END,processed_at=clock_timestamp(),updated_at=clock_timestamp()
        WHERE file.batch_id=batch.id AND file.processing_state='processing' AND file.processing_job_id=batch.job_id
          AND EXISTS(SELECT 1 FROM app.job_source_contexts context WHERE context.upload_file_id=file.id)
           AND NOT EXISTS(SELECT 1 FROM app.job_source_contexts context JOIN app.jobs child ON child.id=context.job_id WHERE context.upload_file_id=file.id AND child.status IN ('queued','running'));
    IF batch.input_state='sealed'
       AND NOT EXISTS(SELECT 1 FROM app.workout_upload_cancellations request WHERE request.session_id=batch.session_id)
       AND NOT EXISTS(SELECT 1 FROM app.workout_upload_files file WHERE file.batch_id=batch.id AND file.transfer_state IN ('pending','receiving'))
       AND NOT EXISTS(SELECT 1 FROM app.job_events event WHERE event.job_id=batch.job_id AND event.account_id=batch.account_id AND event.code='ingest-discovery-summary') THEN
        SELECT count(*) FILTER(WHERE file.transfer_state='failed'),
            count(*) FILTER(WHERE file.transfer_state='accepted' AND file.processing_state IN ('succeeded','failed')),
            count(*) FILTER(WHERE file.transfer_state='accepted' AND file.processing_state IN ('pending','processing'))
            INTO uploads_failed,files_processed,remaining FROM app.workout_upload_files file WHERE file.batch_id=batch.id;
        summary_fields:=jsonb_build_object('filesSelected',batch.file_count,'uploadsFailed',uploads_failed,
            'filesProcessed',files_processed,'filesRemaining',remaining);
        summary_message:=format('filesSelected: %s; uploadsFailed: %s; filesProcessed: %s; filesRemaining: %s.',
            to_char(batch.file_count,'FM999,999,999,990'),to_char(uploads_failed,'FM999,999,999,990'),
            to_char(files_processed,'FM999,999,999,990'),to_char(remaining,'FM999,999,999,990'));
        -- Both rows commit with the locked root, so refresh/recovery cannot duplicate them.
        INSERT INTO app.job_events(account_id,job_id,severity,code,safe_message,fields)
            VALUES(batch.account_id,batch.job_id,'info','ingest-discovery-summary',summary_message,summary_fields);
        INSERT INTO app.job_logs(account_id,job_id,severity,code,redacted_message,fields)
            VALUES(batch.account_id,batch.job_id,'info','ingest-discovery-summary',summary_message,summary_fields);
    END IF;
    IF EXISTS(SELECT 1 FROM app.jobs child WHERE child.parent_job_id=batch.job_id AND child.status IN ('queued','running')) OR
       (batch.input_state IN ('pending','receiving')) OR
       EXISTS(SELECT 1 FROM app.workout_upload_files file WHERE file.batch_id=batch.id AND file.transfer_state='accepted' AND file.processing_state IN ('pending','processing')) THEN
        state:='running';
    ELSIF batch.input_state IN ('canceled','abandoned') THEN state:='canceled';
    ELSIF EXISTS(SELECT 1 FROM app.workout_upload_files file WHERE file.batch_id=batch.id AND (file.transfer_state IN ('failed','canceled') OR file.processing_state IN ('failed','canceled'))) THEN
        SELECT COALESCE(sum(progress.workouts_created+progress.workouts_updated),0) INTO changed_workouts
            FROM app.jobs child JOIN app.job_progress progress ON progress.job_id=child.id WHERE child.parent_job_id=batch.job_id;
        state:=CASE WHEN changed_workouts>0 THEN 'partially-succeeded' ELSE 'failed' END;
    ELSE state:='succeeded'; END IF;
    PERFORM set_config('app.job_transition','derive_parent',true);
    UPDATE app.jobs SET status=state,started_at=COALESCE(started_at,clock_timestamp()),
        progress_current=(SELECT count(*) FROM app.workout_upload_files file WHERE file.batch_id=batch.id AND (file.transfer_state='failed' OR file.processing_state IN ('succeeded','failed'))),progress_total=batch.file_count,
        terminal_at=CASE WHEN state='running' THEN NULL ELSE clock_timestamp() END,updated_at=clock_timestamp()
        WHERE id=batch.job_id;
END;
$function$;
-- +goose StatementEnd

-- Source-backed children retain the existing write, identity and Coverage fences.
-- The upload root alone derives completion from the complete receiving inventory.
-- +goose StatementBegin
DO $migration$
DECLARE definition text; anchor text; replacement text;
BEGIN
    definition:=pg_get_functiondef('app.record_ingest_progress(uuid,text,uuid,bigint,bigint,bigint,bigint,bigint,bigint,bigint,bigint)'::regprocedure);
    anchor:='UPDATE app.jobs parent SET progress_current = progress.files_skipped + progress.files_succeeded + progress.files_failed,
        progress_total = progress.files_discovered FROM app.job_progress progress';
    replacement:='UPDATE app.jobs parent SET progress_current = CASE WHEN parent.parameters ? ''uploadBatchId'' THEN
            (SELECT count(*)FROM app.workout_upload_files file WHERE file.batch_id=(parent.parameters->>''uploadBatchId'')::uuid
                AND(file.transfer_state=''failed''OR file.processing_state IN(''succeeded'',''failed'')))
            ELSE progress.files_skipped + progress.files_succeeded + progress.files_failed END,
        progress_total = CASE WHEN parent.parameters ? ''uploadBatchId'' THEN
            (SELECT batch.file_count FROM app.workout_upload_batches batch WHERE batch.job_id=parent.id)
            ELSE progress.files_discovered END FROM app.job_progress progress';
    IF position(anchor IN definition)=0 THEN RAISE EXCEPTION 'unexpected ingest parent progress contract'; END IF;
    EXECUTE replace(definition,anchor,replacement);
END;
$migration$;
-- +goose StatementEnd

-- +goose StatementBegin
DO $migration$
DECLARE definition text;
BEGIN
    definition:=pg_get_functiondef('app.derive_parent_status(uuid)'::regprocedure);
    IF position('BEGIN' IN definition)=0 THEN RAISE EXCEPTION 'unexpected parent derivation'; END IF;
    definition:=replace(definition,'BEGIN',E'BEGIN\n    IF EXISTS(SELECT 1 FROM app.workout_upload_batches WHERE job_id=parent_id) THEN\n        PERFORM app.refresh_workout_upload_job((SELECT id FROM app.workout_upload_batches WHERE job_id=parent_id));\n        RETURN;\n    END IF;');
    EXECUTE definition;
END;
$migration$;
-- +goose StatementEnd

-- +goose StatementBegin
DO $migration$
DECLARE definition text; signature text;
BEGIN
    FOREACH signature IN ARRAY ARRAY['app.read_job_history(text,text,integer,bigint,integer)','app.read_job_history(text,text,integer,bigint,integer,integer,integer)'] LOOP
        definition:=pg_get_functiondef(signature::regprocedure);
        IF position('WHEN ''manual-sync'' THEN ''manual-ingest''' IN definition)=0 THEN RAISE EXCEPTION 'unexpected history operation contract'; END IF;
        definition:=replace(definition,$needle$('','manual-sync','automated-sync','workout-deletion','coverage-update')$needle$,$replacement$('','manual-sync','manual-upload','automated-sync','workout-deletion','coverage-update')$replacement$);
        definition:=replace(definition,'WHEN ''manual-sync'' THEN ''manual-ingest''','WHEN ''manual-upload'' THEN ''manual-ingest'' WHEN ''manual-sync'' THEN ''manual-ingest''');
        definition:=replace(definition,'AND (COALESCE(operation_filter,'''') = '''' OR job.kind = CASE operation_filter',
             'AND (COALESCE(operation_filter,'''') NOT IN (''manual-upload'',''manual-sync'') OR EXISTS(SELECT 1 FROM app.workout_upload_batches upload WHERE upload.job_id=job.id)=(operation_filter=''manual-upload'')) AND (COALESCE(operation_filter,'''') = '''' OR job.kind = CASE operation_filter');
        EXECUTE definition;
    END LOOP;
    -- Retain the original reader for deployed runtime contracts. The API uses
    -- this generated variant with the same bounded history/retry-proof logic.
    definition:=pg_get_functiondef('app.read_job_history(text,text,integer,bigint,integer,integer,integer)'::regprocedure);
    IF position('SELECT job.id, job.kind, job.status, job.created_at, CASE' IN definition)=0 THEN RAISE EXCEPTION 'unexpected history status contract'; END IF;
    definition:=replace(definition,'FUNCTION app.read_job_history(','FUNCTION app.read_upload_aware_job_history(');
    definition:=replace(definition,'SELECT job.id, job.kind, job.status, job.created_at, CASE',
        'SELECT job.id, job.kind, job.status, job.created_at, CASE WHEN app.read_owned_upload_job_display_status(job.id)=''abandoned'' THEN ''abandoned''');
    definition:=replace(definition,$needle$('','queued','running','succeeded','partially-succeeded','failed','canceled','superseded')$needle$,
        $replacement$('','queued','running','succeeded','partially-succeeded','failed','canceled','abandoned','superseded')$replacement$);
    EXECUTE definition;
END;
$migration$;
-- +goose StatementEnd
GRANT CREATE ON SCHEMA app TO workouts_security_owner;
ALTER FUNCTION app.read_upload_aware_job_history(text,text,integer,bigint,integer,integer,integer) OWNER TO workouts_security_owner;
REVOKE CREATE ON SCHEMA app FROM workouts_security_owner;
REVOKE ALL ON FUNCTION app.read_upload_aware_job_history(text,text,integer,bigint,integer,integer,integer) FROM PUBLIC,workouts_api,workouts_worker,workouts_coverage_worker,workouts_tiles;
GRANT EXECUTE ON FUNCTION app.read_upload_aware_job_history(text,text,integer,bigint,integer,integer,integer) TO workouts_api;

-- +goose StatementBegin
CREATE FUNCTION app.enqueue_workout_upload_groups(target_file uuid,claim_token uuid,groups jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
DECLARE file app.workout_upload_files%ROWTYPE; batch app.workout_upload_batches%ROWTYPE; item jsonb; source app.sources%ROWTYPE; root_job uuid; child uuid;
BEGIN
    SELECT stored.* INTO file FROM app.workout_upload_files stored WHERE stored.id=target_file;
    IF NOT FOUND THEN RETURN false; END IF;
    PERFORM 1 FROM app.workout_upload_sessions session WHERE session.id=file.session_id AND session.state IN ('receiving','finished')
        AND NOT EXISTS(SELECT 1 FROM app.workout_upload_cancellations request WHERE request.session_id=session.id) FOR UPDATE;
    IF NOT FOUND THEN RETURN false; END IF;
    SELECT * INTO batch FROM app.workout_upload_batches WHERE id=file.batch_id AND input_state IN ('receiving','sealed') FOR UPDATE;
    IF NOT FOUND THEN RETURN false; END IF;
    SELECT stored.* INTO file FROM app.workout_upload_files stored WHERE stored.id=target_file AND stored.dispatch_token=claim_token
        AND stored.dispatch_lease_expires_at>clock_timestamp() AND stored.processing_state='processing' FOR UPDATE;
    IF NOT FOUND THEN RETURN false; END IF;
    IF jsonb_typeof(groups)<>'array' OR jsonb_array_length(groups) NOT BETWEEN 1 AND 10000 THEN RAISE EXCEPTION 'invalid upload groups' USING ERRCODE='22023'; END IF;
    PERFORM 1 FROM app.accounts WHERE id=file.account_id AND state='active' FOR KEY SHARE;
    IF NOT FOUND THEN RETURN false; END IF;
    PERFORM set_config('app.account_id',file.account_id::text,true);
    root_job:=batch.job_id;
    IF root_job IS NULL THEN
        root_job:=gen_random_uuid();
        INSERT INTO app.jobs(id,account_id,kind,priority,parameters) VALUES(root_job,file.account_id,'manual-ingest',80,jsonb_build_object('uploadBatchId',upper(replace(batch.id::text,'-',''))));
        INSERT INTO app.job_progress(job_id,account_id) VALUES(root_job,file.account_id);
        UPDATE app.workout_upload_batches SET job_id=root_job WHERE id=batch.id;
    END IF;
    FOR item IN SELECT value FROM jsonb_array_elements(groups) LOOP
        SELECT * INTO source FROM app.sources WHERE id=(item->>'sourceId')::uuid AND account_id=file.account_id AND deleted_at IS NULL AND generation=(item->>'generation')::bigint FOR SHARE;
        IF NOT FOUND THEN RAISE EXCEPTION 'upload owner changed during dispatch' USING ERRCODE='40001'; END IF;
        child:=(item->>'jobId')::uuid;
        INSERT INTO app.jobs(id,parent_job_id,account_id,kind,priority,parameters) VALUES(child,root_job,file.account_id,'manual-ingest-source',80,
            jsonb_build_object('sourceId',upper(replace(source.id::text,'-','')),'generation',source.generation,'mode','bounded','startDate','0001-01-01','endDate','9999-12-31','reprocessAllFiles',true));
        INSERT INTO app.job_progress(job_id,account_id) VALUES(child,file.account_id);
        INSERT INTO app.job_source_contexts(job_id,account_id,source_id,source_generation,display_name,source_type,upload_file_id,upload_identity_keys)
            VALUES(child,file.account_id,source.id,source.generation,source.display_name,source.type,file.id,ARRAY(SELECT jsonb_array_elements_text(item->'identities')));
        INSERT INTO app.job_config_snapshots(job_id,account_id,source_id,source_generation,config_envelope)
            VALUES(child,file.account_id,source.id,source.generation,decode(item->>'snapshot','base64'));
    END LOOP;
    UPDATE app.workout_upload_files SET processing_job_id=root_job,dispatch_token=NULL,dispatch_lease_expires_at=NULL WHERE id=file.id;
    PERFORM app.refresh_workout_upload_job(batch.id);
    RETURN true;
END;
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.read_workout_upload_job(target_job uuid,claiming_worker text,lease uuid)
RETURNS TABLE(file_id uuid,batch_id uuid,username_snapshot text,filename text,expected_bytes bigint,checksum_sha256 bytea,accepted_at timestamptz,identity_keys text[])
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
    SELECT file.id,file.batch_id,session.username_snapshot,file.filename,file.expected_bytes,file.checksum_sha256,file.accepted_at,context.upload_identity_keys
    FROM app.jobs job JOIN app.job_source_contexts context ON context.job_id=job.id AND context.account_id=job.account_id
    JOIN app.workout_upload_files file ON file.id=context.upload_file_id AND file.account_id=job.account_id
    JOIN app.workout_upload_batches batch ON batch.id=file.batch_id AND batch.account_id=file.account_id
    JOIN app.workout_upload_sessions session ON session.id=file.session_id AND session.account_id=file.account_id
    WHERE job.id=target_job AND job.account_id=app.current_account_id() AND job.status='running' AND job.worker_id=claiming_worker
      AND job.lease_token=lease AND job.lease_expires_at>clock_timestamp() AND job.cancel_requested_at IS NULL
      AND file.transfer_state='accepted' AND file.processing_state='processing' AND batch.input_state IN ('receiving','sealed') AND session.state IN ('receiving','finished')
      AND NOT EXISTS(SELECT 1 FROM app.workout_upload_cancellations request WHERE request.session_id=session.id)
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.guard_upload_ingest_capability() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM app.job_source_contexts WHERE job_id=NEW.job_id AND upload_file_id IS NOT NULL) THEN RETURN NEW; END IF;
    -- Accepted bytes/identity are immutable. Source/job capability locks already
    -- fence writes; holding upload inventory locks would stall unrelated transfers.
    PERFORM 1 FROM app.job_source_contexts context JOIN app.workout_upload_files file ON file.id=context.upload_file_id AND file.account_id=context.account_id
        JOIN app.workout_upload_batches batch ON batch.id=file.batch_id AND batch.account_id=file.account_id
        JOIN app.workout_upload_sessions session ON session.id=file.session_id AND session.account_id=file.account_id
        WHERE context.job_id=NEW.job_id AND context.account_id=NEW.account_id AND file.processing_state='processing' AND file.transfer_state='accepted'
          AND batch.input_state IN ('receiving','sealed') AND session.state IN ('receiving','finished')
          AND NOT EXISTS(SELECT 1 FROM app.workout_upload_cancellations request WHERE request.session_id=session.id);
    IF NOT FOUND THEN RAISE EXCEPTION 'upload session no longer permits ingestion' USING ERRCODE='42501'; END IF;
    RETURN NEW;
END;
$function$;
-- +goose StatementEnd
CREATE TRIGGER upload_input_fence BEFORE INSERT OR UPDATE ON app.ingest_write_capabilities FOR EACH ROW EXECUTE FUNCTION app.guard_upload_ingest_capability();

-- +goose StatementBegin
CREATE FUNCTION app.fail_workout_upload_input(target_file uuid,claim_token uuid,code text,summary text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
DECLARE batch uuid;
BEGIN
    UPDATE app.workout_upload_files SET processing_state='failed',processed_at=clock_timestamp(),failure_code=left(code,64),failure_summary=left(summary,1024),
        dispatch_token=NULL,dispatch_lease_expires_at=NULL WHERE id=target_file AND dispatch_token=claim_token AND dispatch_lease_expires_at>clock_timestamp()
        RETURNING batch_id INTO batch;
    IF NOT FOUND THEN RETURN false; END IF;
    PERFORM app.refresh_workout_upload_job(batch);
    RETURN true;
END;
$function$;
-- +goose StatementEnd
GRANT CREATE ON SCHEMA app TO workouts_security_owner;
ALTER FUNCTION app.refresh_workout_upload_job(uuid) OWNER TO workouts_security_owner;
ALTER FUNCTION app.enqueue_workout_upload_groups(uuid,uuid,jsonb) OWNER TO workouts_security_owner;
ALTER FUNCTION app.read_workout_upload_job(uuid,text,uuid) OWNER TO workouts_security_owner;
ALTER FUNCTION app.guard_upload_ingest_capability() OWNER TO workouts_security_owner;
ALTER FUNCTION app.fail_workout_upload_input(uuid,uuid,text,text) OWNER TO workouts_security_owner;
REVOKE CREATE ON SCHEMA app FROM workouts_security_owner;
REVOKE ALL ON FUNCTION app.refresh_workout_upload_job(uuid),app.enqueue_workout_upload_groups(uuid,uuid,jsonb),app.read_workout_upload_job(uuid,text,uuid),app.guard_upload_ingest_capability(),app.fail_workout_upload_input(uuid,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.refresh_workout_upload_job(uuid),app.enqueue_workout_upload_groups(uuid,uuid,jsonb),app.read_workout_upload_job(uuid,text,uuid),app.fail_workout_upload_input(uuid,uuid,text,text) TO workouts_worker;

-- Task-history cancellation is the same whole-session operation as dialog Cancel.
-- +goose StatementBegin
CREATE FUNCTION app.cancel_upload_from_job() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
DECLARE upload record; other record;
BEGIN
    IF NEW.cancel_requested_at IS NULL OR OLD.cancel_requested_at IS NOT NULL THEN RETURN NEW; END IF;
    SELECT session.id,session.account_id,session.created_by INTO upload FROM app.workout_upload_batches batch
        JOIN app.workout_upload_sessions session ON session.id=batch.session_id WHERE batch.job_id=NEW.id;
    IF NOT FOUND THEN RETURN NEW; END IF;
    UPDATE app.workout_upload_sessions SET state='canceled',cancel_requested_at=clock_timestamp(),canceled_at=clock_timestamp(),updated_at=clock_timestamp()
        WHERE id=upload.id AND state NOT IN ('canceled','abandoned');
    IF NOT FOUND THEN RETURN NEW; END IF;
    UPDATE app.workout_upload_batches SET input_state='canceled',canceled_at=clock_timestamp() WHERE session_id=upload.id;
    UPDATE app.workout_upload_files SET transfer_state=CASE WHEN transfer_state='pending' THEN 'canceled' ELSE transfer_state END,
        processing_state=CASE WHEN processing_state='pending' THEN 'canceled' ELSE processing_state END,updated_at=clock_timestamp() WHERE session_id=upload.id;
    FOR other IN SELECT job.id FROM app.workout_upload_batches batch JOIN app.jobs job ON job.id=batch.job_id
        WHERE batch.session_id=upload.id AND job.id<>NEW.id AND job.status IN ('queued','running') LOOP
        PERFORM app.request_owned_job_cancellation(other.id,upload.created_by);
    END LOOP;
    RETURN NEW;
END;
$function$;
-- +goose StatementEnd
CREATE TRIGGER upload_session_job_cancel AFTER UPDATE OF cancel_requested_at ON app.jobs FOR EACH ROW EXECUTE FUNCTION app.cancel_upload_from_job();

-- +goose StatementBegin
CREATE FUNCTION app.claim_processed_upload_cleanup(claim_token uuid)
RETURNS TABLE(file_id uuid,batch_id uuid,username_snapshot text,filename text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
DECLARE candidate record;
BEGIN
    SELECT file.id,file.batch_id,session.username_snapshot,file.filename INTO candidate
        FROM app.workout_upload_files file JOIN app.workout_upload_sessions session ON session.id=file.session_id
        JOIN app.workout_upload_batches batch ON batch.id=file.batch_id
        WHERE file.cleaned_at IS NULL AND batch.cleanup_state<>'running' AND file.transfer_state='accepted'
          AND file.processing_state IN ('succeeded','failed','canceled')
          AND (batch.input_state<>'abandoned' OR file.processing_state IN ('succeeded','failed'))
          AND (file.dispatch_token IS NULL OR file.dispatch_lease_expires_at<clock_timestamp())
          AND NOT EXISTS(SELECT 1 FROM app.job_source_contexts context JOIN app.jobs child ON child.id=context.job_id WHERE context.upload_file_id=file.id AND child.status IN ('queued','running'))
        ORDER BY file.processed_at,file.id FOR UPDATE OF file SKIP LOCKED LIMIT 1;
    IF NOT FOUND THEN RETURN; END IF;
    UPDATE app.workout_upload_files SET dispatch_token=claim_token,dispatch_lease_expires_at=clock_timestamp()+interval '2 minutes' WHERE id=candidate.id;
    file_id:=candidate.id;batch_id:=candidate.batch_id;username_snapshot:=candidate.username_snapshot;filename:=candidate.filename;RETURN NEXT;
END;
$function$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE FUNCTION app.finish_processed_upload_cleanup(target_file uuid,claim_token uuid,succeeded boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
DECLARE changed integer;
BEGIN
    UPDATE app.workout_upload_files SET cleaned_at=CASE WHEN succeeded THEN clock_timestamp() ELSE cleaned_at END,dispatch_token=NULL,dispatch_lease_expires_at=NULL
        WHERE id=target_file AND dispatch_token=claim_token AND dispatch_lease_expires_at>clock_timestamp() AND processing_state IN ('succeeded','failed','canceled');
    GET DIAGNOSTICS changed=ROW_COUNT;RETURN changed=1;
END;
$function$;
-- +goose StatementEnd
GRANT CREATE ON SCHEMA app TO workouts_security_owner;
ALTER FUNCTION app.cancel_upload_from_job() OWNER TO workouts_security_owner;
ALTER FUNCTION app.claim_processed_upload_cleanup(uuid) OWNER TO workouts_security_owner;
ALTER FUNCTION app.finish_processed_upload_cleanup(uuid,uuid,boolean) OWNER TO workouts_security_owner;
REVOKE CREATE ON SCHEMA app FROM workouts_security_owner;
REVOKE ALL ON FUNCTION app.cancel_upload_from_job(),app.claim_processed_upload_cleanup(uuid),app.finish_processed_upload_cleanup(uuid,uuid,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.claim_processed_upload_cleanup(uuid),app.finish_processed_upload_cleanup(uuid,uuid,boolean) TO workouts_worker;

-- Claim only the next unresolved input, so out-of-order HTTP completion cannot
-- change provider input precedence. Dispatch is globally bounded to one parser.
-- +goose StatementBegin
CREATE FUNCTION app.claim_workout_upload_input(claim_token uuid,runtime_version integer)
RETURNS TABLE(file_id uuid,account_id uuid,batch_id uuid,username_snapshot text,filename text,
    expected_bytes bigint,checksum_sha256 bytea,accepted_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
DECLARE candidate record; root_job uuid;
BEGIN
    IF claim_token IS NULL OR runtime_version<34 OR runtime_version<>(SELECT schema_version FROM app.schema_metadata WHERE singleton) THEN
        RAISE EXCEPTION 'invalid upload input claim' USING ERRCODE='22023';
    END IF;
    IF NOT pg_try_advisory_xact_lock(194785311,2) THEN RETURN; END IF;
    IF EXISTS(SELECT 1 FROM app.workout_upload_files file WHERE file.dispatch_token IS NOT NULL AND file.dispatch_lease_expires_at>clock_timestamp()) THEN RETURN; END IF;
    SELECT file.id,file.account_id,file.batch_id,session.username_snapshot,file.filename,file.expected_bytes,file.checksum_sha256,file.accepted_at INTO candidate
        FROM app.workout_upload_files file JOIN app.workout_upload_batches batch ON batch.id=file.batch_id AND batch.account_id=file.account_id
        JOIN app.workout_upload_sessions session ON session.id=file.session_id AND session.account_id=file.account_id
        JOIN app.accounts account ON account.id=file.account_id AND account.state='active'
        WHERE session.state IN ('receiving','finished') AND batch.input_state IN ('receiving','sealed')
          AND NOT EXISTS(SELECT 1 FROM app.workout_upload_cancellations request WHERE request.session_id=session.id)
          AND file.transfer_state='accepted' AND file.processing_state IN ('pending','processing')
          AND file.processing_job_id IS NULL AND (file.dispatch_token IS NULL OR file.dispatch_lease_expires_at<clock_timestamp())
          AND NOT EXISTS(SELECT 1 FROM app.workout_upload_files prior WHERE prior.batch_id=file.batch_id AND prior.ordinal<file.ordinal
              AND (prior.transfer_state IN ('pending','receiving') OR (prior.transfer_state='accepted' AND prior.processing_state IN ('pending','processing'))))
        ORDER BY session.created_at,batch.ordinal,file.ordinal FOR UPDATE OF session SKIP LOCKED LIMIT 1;
    IF NOT FOUND THEN RETURN; END IF;
    PERFORM 1 FROM app.workout_upload_batches WHERE id=candidate.batch_id FOR UPDATE;
    PERFORM 1 FROM app.workout_upload_files WHERE id=candidate.id FOR UPDATE;
    UPDATE app.workout_upload_files SET processing_state='processing',processing_started_at=COALESCE(processing_started_at,clock_timestamp()),
        dispatch_token=claim_token,dispatch_lease_expires_at=clock_timestamp()+interval '5 minutes',dispatch_attempt=dispatch_attempt+1 WHERE id=candidate.id;
    SELECT job_id INTO root_job FROM app.workout_upload_batches WHERE id=candidate.batch_id;
    IF root_job IS NULL THEN
        PERFORM set_config('app.account_id',candidate.account_id::text,true);
        root_job:=gen_random_uuid();
        INSERT INTO app.jobs(id,account_id,kind,priority,parameters)VALUES(root_job,candidate.account_id,'manual-ingest',80,jsonb_build_object('uploadBatchId',upper(replace(candidate.batch_id::text,'-',''))));
        INSERT INTO app.job_progress(job_id,account_id)VALUES(root_job,candidate.account_id);
        UPDATE app.workout_upload_batches SET job_id=root_job WHERE id=candidate.batch_id;
    END IF;
    PERFORM app.refresh_workout_upload_job(candidate.batch_id);
    file_id:=candidate.id;account_id:=candidate.account_id;batch_id:=candidate.batch_id;
    username_snapshot:=candidate.username_snapshot;filename:=candidate.filename;expected_bytes:=candidate.expected_bytes;
    checksum_sha256:=candidate.checksum_sha256;accepted_at:=candidate.accepted_at;
    RETURN NEXT;
END;
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.reuse_workout_upload_input(target_file uuid,claim_token uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
DECLARE file app.workout_upload_files%ROWTYPE; batch app.workout_upload_batches%ROWTYPE; reusable boolean;
BEGIN
    SELECT stored.* INTO file FROM app.workout_upload_files stored WHERE stored.id=target_file;
    IF NOT FOUND THEN RETURN false;END IF;
    PERFORM 1 FROM app.workout_upload_sessions session JOIN app.accounts account ON account.id=session.account_id AND account.state='active'
        WHERE session.id=file.session_id AND session.state IN('receiving','finished')
          AND NOT EXISTS(SELECT 1 FROM app.workout_upload_cancellations request WHERE request.session_id=session.id)FOR UPDATE OF session;
    IF NOT FOUND THEN RETURN false;END IF;
    SELECT stored.* INTO batch FROM app.workout_upload_batches stored WHERE stored.id=file.batch_id
        AND stored.input_state IN('receiving','sealed')AND stored.provider_format='health-auto-export-json'FOR UPDATE;
    IF NOT FOUND OR batch.job_id IS NULL THEN RETURN false;END IF;
    SELECT stored.* INTO file FROM app.workout_upload_files stored WHERE stored.id=target_file
        AND stored.dispatch_token=claim_token AND stored.dispatch_lease_expires_at>clock_timestamp()
        AND stored.processing_state='processing'AND stored.processing_job_id IS NULL AND stored.transfer_state='accepted'FOR UPDATE;
    IF NOT FOUND THEN RETURN false;END IF;
    PERFORM set_config('app.account_id',file.account_id::text,true);
    SELECT EXISTS(SELECT 1 FROM app.source_files receipt WHERE receipt.account_id=file.account_id
        AND receipt.checksum_sha256=file.checksum_sha256 AND receipt.size_bytes=file.expected_bytes
        AND receipt.state='succeeded'AND receipt.input_workouts=receipt.expected_workouts
        AND app.ingest_file_workouts_available(receipt.id)
        AND NOT EXISTS(SELECT 1 FROM app.workout_import_events event JOIN app.workouts workout
            ON workout.id=event.workout_id AND workout.account_id=event.account_id
            JOIN app.sources owner ON owner.id=workout.source_id AND owner.account_id=workout.account_id
            WHERE event.source_file_id=receipt.id AND event.account_id=file.account_id AND owner.deleted_at IS NOT NULL)) INTO reusable;
    IF NOT reusable THEN
        SELECT EXISTS(SELECT context.upload_file_id FROM app.job_source_contexts context
            JOIN app.source_files receipt ON receipt.job_id=context.job_id AND receipt.account_id=context.account_id
            WHERE receipt.account_id=file.account_id AND receipt.checksum_sha256=file.checksum_sha256
                AND receipt.size_bytes=file.expected_bytes AND receipt.state='succeeded'AND context.upload_file_id IS NOT NULL
                AND receipt.input_workouts IS NOT NULL
            GROUP BY context.upload_file_id
            HAVING min(receipt.input_workouts)=max(receipt.input_workouts)
                AND sum(receipt.expected_workouts)=max(receipt.input_workouts)
                AND bool_and(app.ingest_file_workouts_available(receipt.id)
                    AND NOT EXISTS(SELECT 1 FROM app.workout_import_events event JOIN app.workouts workout
                        ON workout.id=event.workout_id AND workout.account_id=event.account_id
                        JOIN app.sources owner ON owner.id=workout.source_id AND owner.account_id=workout.account_id
                        WHERE event.source_file_id=receipt.id AND event.account_id=file.account_id AND owner.deleted_at IS NOT NULL))) INTO reusable;
    END IF;
    IF NOT reusable THEN RETURN false;END IF;
    UPDATE app.workout_upload_files SET processing_state='succeeded',processing_skipped=true,processing_job_id=batch.job_id,
        processed_at=clock_timestamp(),updated_at=clock_timestamp(),dispatch_token=NULL,dispatch_lease_expires_at=NULL WHERE id=file.id;
    UPDATE app.job_progress SET files_skipped=(SELECT count(*)FROM app.workout_upload_files WHERE batch_id=batch.id AND processing_skipped),
        updated_at=clock_timestamp()WHERE job_id=batch.job_id;
    PERFORM app.refresh_workout_upload_job(batch.id);
    RETURN true;
END;
$function$;
-- +goose StatementEnd
GRANT CREATE ON SCHEMA app TO workouts_security_owner;
ALTER FUNCTION app.reuse_workout_upload_input(uuid,uuid)OWNER TO workouts_security_owner;
REVOKE CREATE ON SCHEMA app FROM workouts_security_owner;
REVOKE ALL ON FUNCTION app.reuse_workout_upload_input(uuid,uuid)FROM PUBLIC,workouts_api,workouts_worker,workouts_coverage_worker,workouts_tiles;
GRANT EXECUTE ON FUNCTION app.reuse_workout_upload_input(uuid,uuid)TO workouts_worker;

-- +goose StatementBegin
CREATE FUNCTION app.resolve_workout_upload_owner(target_file uuid,claim_token uuid,provider_id text,fallback_version text,fallback_sha bytea)
RETURNS TABLE(source_id uuid,source_generation bigint,source_type text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
DECLARE target_account uuid; candidate record; matches integer:=0; origin uuid;
BEGIN
    IF (provider_id IS NULL AND (fallback_version IS NULL OR length(fallback_version) NOT BETWEEN 1 AND 128 OR fallback_sha IS NULL OR octet_length(fallback_sha)<>32)) OR
       (provider_id IS NOT NULL AND (length(provider_id) NOT BETWEEN 1 AND 4096 OR fallback_version IS NOT NULL OR fallback_sha IS NOT NULL)) THEN
        RAISE EXCEPTION 'invalid upload workout identity' USING ERRCODE='22023';
    END IF;
    SELECT file.account_id INTO target_account FROM app.workout_upload_files file
        JOIN app.workout_upload_batches batch ON batch.id=file.batch_id AND batch.account_id=file.account_id
        JOIN app.workout_upload_sessions session ON session.id=file.session_id AND session.account_id=file.account_id
        JOIN app.accounts account ON account.id=file.account_id AND account.state='active'
        WHERE file.id=target_file AND file.dispatch_token=claim_token AND file.dispatch_lease_expires_at>clock_timestamp()
          AND file.processing_state='processing' AND file.transfer_state='accepted'
          AND session.state IN ('receiving','finished') AND batch.input_state IN ('receiving','sealed')
          AND NOT EXISTS(SELECT 1 FROM app.workout_upload_cancellations request WHERE request.session_id=session.id);
    IF target_account IS NULL THEN RAISE EXCEPTION 'upload dispatch fence is unavailable' USING ERRCODE='42501'; END IF;
    PERFORM set_config('app.account_id',target_account::text,true);
    FOR candidate IN SELECT workout.source_id,source.generation,source.type,source.deleted_at FROM app.workouts workout
        JOIN app.sources source ON source.id=workout.source_id AND source.account_id=workout.account_id
        WHERE workout.account_id=target_account AND workout.provider_namespace=app.workout_provider_namespace('health-auto-export-local')
          AND ((resolve_workout_upload_owner.provider_id IS NOT NULL AND workout.provider_id=resolve_workout_upload_owner.provider_id)
            OR (resolve_workout_upload_owner.provider_id IS NULL AND workout.provider_id IS NULL
                AND workout.fallback_fingerprint_version=fallback_version AND workout.fallback_sha256=fallback_sha))
    LOOP
        matches:=matches+1;
        IF matches>1 THEN RAISE EXCEPTION 'upload workout identity is ambiguous' USING ERRCODE='23514'; END IF;
        IF candidate.deleted_at IS NULL THEN source_id:=candidate.source_id;source_generation:=candidate.generation;source_type:=candidate.type; END IF;
    END LOOP;
    IF source_id IS NOT NULL THEN RETURN NEXT;RETURN; END IF;
    origin:=gen_random_uuid();
    INSERT INTO app.sources(id,account_id,display_name,canonical_display_name,type,auto_sync_enabled,status,generation,config_envelope,upload_origin)
        VALUES(origin,target_account,'Browser uploads','__browser_upload_origin__'||origin::text,'health-auto-export-local',false,'connected',1,decode('01','hex'),true)
        ON CONFLICT(account_id) WHERE upload_origin DO NOTHING;
    SELECT source.id,source.generation,source.type INTO source_id,source_generation,source_type FROM app.sources source
        WHERE source.account_id=target_account AND source.upload_origin AND source.deleted_at IS NULL;
    IF source_id IS NULL THEN RAISE EXCEPTION 'upload origin is unavailable' USING ERRCODE='55000'; END IF;
    RETURN NEXT;
END;
$function$;
-- +goose StatementEnd

GRANT CREATE ON SCHEMA app TO workouts_security_owner;
ALTER FUNCTION app.claim_workout_upload_input(uuid,integer) OWNER TO workouts_security_owner;
ALTER FUNCTION app.resolve_workout_upload_owner(uuid,uuid,text,text,bytea) OWNER TO workouts_security_owner;
REVOKE CREATE ON SCHEMA app FROM workouts_security_owner;
REVOKE ALL ON FUNCTION app.claim_workout_upload_input(uuid,integer),app.resolve_workout_upload_owner(uuid,uuid,text,text,bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.claim_workout_upload_input(uuid,integer),app.resolve_workout_upload_owner(uuid,uuid,text,text,bytea) TO workouts_worker;

CREATE INDEX workout_upload_files_unresolved ON app.workout_upload_files(session_id,batch_id,ordinal)
    WHERE transfer_state IN ('pending','receiving');
-- Expose only the aggregate reservation total, never another account's inventory.
-- Admission callers serialize the observation with the shared scratch advisory lock.
-- +goose StatementBegin
CREATE FUNCTION app.read_upload_receiving_reservations() RETURNS bigint
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
    SELECT COALESCE(sum(expected_bytes),0)::bigint FROM app.workout_upload_files
    WHERE transfer_state='receiving' AND receive_lease_expires_at>clock_timestamp()
        AND expected_bytes BETWEEN 1 AND 67108864
$function$;
-- +goose StatementEnd
GRANT CREATE ON SCHEMA app TO workouts_security_owner;
ALTER FUNCTION app.read_upload_receiving_reservations() OWNER TO workouts_security_owner;
REVOKE CREATE ON SCHEMA app FROM workouts_security_owner;
REVOKE ALL ON FUNCTION app.read_upload_receiving_reservations() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.read_upload_receiving_reservations() TO workouts_api;

-- +goose StatementBegin
CREATE FUNCTION app.reconcile_workout_upload_sessions(runtime_version integer) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
DECLARE upload record; task record; changed integer:=0; stop_state text;
BEGIN
    IF runtime_version<34 OR runtime_version<>(SELECT schema_version FROM app.schema_metadata WHERE singleton) THEN
        RAISE EXCEPTION 'upload runtime mismatch' USING ERRCODE='55000';
    END IF;
    -- Failed/never-started transfer receipts commit independently of ingestion.
    -- Seal their resolved inventory here without blocking on live input fences.
    FOR upload IN SELECT session.id,session.account_id FROM app.workout_upload_sessions session
        JOIN app.accounts account ON account.id=session.account_id AND account.state='active'
        WHERE session.state='receiving'
          AND NOT EXISTS(SELECT 1 FROM app.workout_upload_cancellations request WHERE request.session_id=session.id)
          AND EXISTS(SELECT 1 FROM app.workout_upload_batches batch WHERE batch.session_id=session.id AND batch.input_state IN('pending','receiving')
              AND NOT EXISTS(SELECT 1 FROM app.workout_upload_files file WHERE file.batch_id=batch.id AND file.transfer_state IN('pending','receiving')))
        ORDER BY session.id FOR UPDATE OF session SKIP LOCKED LIMIT 100
    LOOP
        PERFORM set_config('app.account_id',upload.account_id::text,true);
        UPDATE app.workout_upload_batches batch SET input_state='sealed',sealed_at=clock_timestamp()
            WHERE batch.session_id=upload.id AND batch.input_state IN('pending','receiving')
            AND NOT EXISTS(SELECT 1 FROM app.workout_upload_files file WHERE file.batch_id=batch.id AND file.transfer_state IN('pending','receiving'));
        UPDATE app.workout_upload_sessions session SET state='finished',transfer_finished_at=clock_timestamp(),updated_at=clock_timestamp()
            WHERE session.id=upload.id AND NOT EXISTS(SELECT 1 FROM app.workout_upload_files file WHERE file.session_id=session.id AND file.transfer_state IN('pending','receiving'));
        changed:=changed+1;
    END LOOP;
    FOR upload IN SELECT session.id,session.account_id,session.created_by,account.state account_state
        FROM app.workout_upload_sessions session JOIN app.accounts account ON account.id=session.account_id
        WHERE (session.state='receiving' AND session.expires_at<clock_timestamp())
           OR (account.state<>'active' AND session.state NOT IN ('canceled','abandoned'))
           OR EXISTS(SELECT 1 FROM app.workout_upload_cancellations request WHERE request.session_id=session.id AND request.reconciled_at IS NULL)
        ORDER BY session.id FOR UPDATE OF session SKIP LOCKED LIMIT 100
    LOOP
        stop_state:=CASE WHEN upload.account_state<>'active' OR EXISTS(SELECT 1 FROM app.workout_upload_cancellations request WHERE request.session_id=upload.id) THEN 'canceled' ELSE 'abandoned' END;
        PERFORM set_config('app.account_id',upload.account_id::text,true);
        FOR task IN SELECT job.id FROM app.jobs job JOIN app.workout_upload_batches batch ON batch.job_id=job.id
            WHERE batch.session_id=upload.id AND job.status IN ('queued','running') ORDER BY batch.ordinal
        LOOP
            PERFORM app.request_owned_job_cancellation(task.id,upload.created_by);
        END LOOP;
        UPDATE app.workout_upload_sessions SET state=stop_state,updated_at=clock_timestamp(),
            abandoned_at=CASE WHEN stop_state='abandoned' THEN clock_timestamp() ELSE abandoned_at END,
            canceled_at=CASE WHEN stop_state='canceled' THEN clock_timestamp() ELSE canceled_at END
            WHERE id=upload.id;
        UPDATE app.workout_upload_batches SET input_state=stop_state,
            abandoned_at=CASE WHEN stop_state='abandoned' THEN clock_timestamp() ELSE abandoned_at END,
            canceled_at=CASE WHEN stop_state='canceled' THEN clock_timestamp() ELSE canceled_at END
            WHERE session_id=upload.id;
        UPDATE app.workout_upload_files SET transfer_state=CASE WHEN transfer_state='pending' THEN 'canceled' ELSE transfer_state END,
            processing_state=CASE WHEN processing_state='pending' THEN 'canceled' ELSE processing_state END,
            updated_at=clock_timestamp() WHERE session_id=upload.id;
        changed:=changed+1;
        UPDATE app.workout_upload_cancellations SET reconciled_at=clock_timestamp() WHERE session_id=upload.id AND reconciled_at IS NULL;
    END LOOP;
    FOR task IN SELECT batch.id FROM app.workout_upload_batches batch JOIN app.jobs job ON job.id=batch.job_id
        WHERE job.status IN ('queued','running') ORDER BY batch.created_at LIMIT 100 LOOP
        PERFORM app.refresh_workout_upload_job(task.id);
    END LOOP;
    FOR upload IN SELECT session.id FROM app.workout_upload_sessions session WHERE session.state='finished'
        AND EXISTS(SELECT 1 FROM app.workout_upload_batches batch WHERE batch.session_id=session.id AND batch.job_id IS NOT NULL)
        AND NOT EXISTS(SELECT 1 FROM app.notifications notice WHERE notice.account_id=session.account_id AND notice.type='ingest-terminal' AND notice.condition_key='upload-session:'||session.id::text)
        ORDER BY session.created_at LIMIT 100 LOOP
        PERFORM app.notify_upload_session_import(upload.id);
    END LOOP;
    RETURN changed;
END;
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.reconcile_workout_upload_sessions(runtime_version integer,inactivity_ttl interval) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
DECLARE upload record; changed integer:=0;
BEGIN
    IF inactivity_ttl IS NULL OR inactivity_ttl<interval '1 second' OR runtime_version<34
       OR runtime_version<>(SELECT schema_version FROM app.schema_metadata WHERE singleton) THEN
        RAISE EXCEPTION 'invalid upload inactivity policy' USING ERRCODE='22023';
    END IF;
    FOR upload IN SELECT session.id,session.account_id FROM app.workout_upload_sessions session
        JOIN app.accounts account ON account.id=session.account_id AND account.state='active'
        WHERE session.state='receiving' AND session.expires_at IS DISTINCT FROM session.last_activity_at+inactivity_ttl
        ORDER BY session.id FOR UPDATE OF session SKIP LOCKED LIMIT 100
    LOOP
        PERFORM set_config('app.account_id',upload.account_id::text,true);
        UPDATE app.workout_upload_sessions SET expires_at=last_activity_at+inactivity_ttl WHERE id=upload.id;
        changed:=changed+1;
    END LOOP;
    RETURN changed+app.reconcile_workout_upload_sessions(runtime_version);
END;
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.claim_workout_upload_cleanup(claim_token uuid,abandoned_ttl interval,runtime_version integer)
RETURNS TABLE(batch_id uuid,account_id uuid,username_snapshot text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
DECLARE candidate record;
BEGIN
    IF claim_token IS NULL OR abandoned_ttl<interval '1 second' OR abandoned_ttl IS NULL OR runtime_version<34
       OR runtime_version<>(SELECT schema_version FROM app.schema_metadata WHERE singleton) THEN
        RAISE EXCEPTION 'invalid upload cleanup claim' USING ERRCODE='22023';
    END IF;
    SELECT batch.id,batch.account_id,session.username_snapshot INTO candidate
        FROM app.workout_upload_batches batch
        JOIN app.workout_upload_sessions session ON session.id=batch.session_id AND session.account_id=batch.account_id
        JOIN app.accounts account ON account.id=batch.account_id
        WHERE (batch.cleanup_state IN ('pending','failed') OR (batch.cleanup_state='running' AND batch.cleanup_lease_expires_at<clock_timestamp()))
          -- The interval argument remains for rolling compatibility with older workers.
          -- Abandonment already enforces the shared inactivity deadline; do not wait again.
          AND (account.state<>'active' OR batch.input_state IN ('canceled','abandoned')
            OR (batch.input_state='sealed' AND NOT EXISTS(SELECT 1 FROM app.workout_upload_files file WHERE file.batch_id=batch.id
                AND file.transfer_state='accepted' AND file.processing_state IN ('pending','processing'))))
          AND NOT EXISTS(SELECT 1 FROM app.workout_upload_files file WHERE file.batch_id=batch.id
            AND file.transfer_state='receiving' AND file.receive_lease_expires_at>clock_timestamp())
          AND NOT EXISTS(SELECT 1 FROM app.workout_upload_files file WHERE file.batch_id=batch.id
            AND file.dispatch_token IS NOT NULL AND file.dispatch_lease_expires_at>clock_timestamp())
          AND NOT EXISTS(SELECT 1 FROM app.jobs job WHERE job.id=batch.job_id AND job.status IN ('queued','running'))
          AND NOT EXISTS(SELECT 1 FROM app.workout_upload_files file JOIN app.jobs job ON job.id=file.processing_job_id
            WHERE file.batch_id=batch.id AND job.status IN ('queued','running'))
        ORDER BY batch.created_at,batch.id FOR UPDATE OF batch SKIP LOCKED LIMIT 1;
    IF NOT FOUND THEN RETURN; END IF;
    UPDATE app.workout_upload_batches SET cleanup_state='running',cleanup_attempt=cleanup_attempt+1,
        cleanup_token=claim_token,cleanup_lease_expires_at=clock_timestamp()+interval '2 minutes' WHERE id=candidate.id;
    batch_id:=candidate.id;account_id:=candidate.account_id;username_snapshot:=candidate.username_snapshot;
    RETURN NEXT;
END;
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.finish_workout_upload_cleanup(target_batch uuid,claim_token uuid,succeeded boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
DECLARE changed integer;
BEGIN
    UPDATE app.workout_upload_batches SET cleanup_state=CASE WHEN succeeded THEN 'complete' ELSE 'failed' END,
        cleaned_at=CASE WHEN succeeded THEN clock_timestamp() ELSE cleaned_at END,
        cleanup_token=NULL,cleanup_lease_expires_at=NULL
        WHERE id=target_batch AND cleanup_state='running' AND cleanup_token=claim_token AND cleanup_lease_expires_at>clock_timestamp();
    GET DIAGNOSTICS changed=ROW_COUNT;
    RETURN changed=1;
END;
$function$;
-- +goose StatementEnd

-- A durable cleanup receipt must precede removal of the path's owner inventory.
-- This also fences account purge while a receiver is still draining.
-- +goose StatementBegin
CREATE FUNCTION app.require_upload_scratch_cleanup() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
BEGIN
    IF TG_TABLE_NAME='workout_upload_batches' THEN
        IF OLD.cleanup_state='complete' THEN RETURN OLD; END IF;
    ELSIF TG_TABLE_NAME='workout_upload_files' THEN
        IF NOT EXISTS(SELECT 1 FROM app.workout_upload_batches batch WHERE batch.id=OLD.batch_id AND batch.cleanup_state<>'complete') THEN RETURN OLD; END IF;
    ELSIF TG_TABLE_NAME='workout_upload_sessions' THEN
        IF NOT EXISTS(SELECT 1 FROM app.workout_upload_batches batch WHERE batch.session_id=OLD.id AND batch.cleanup_state<>'complete') THEN RETURN OLD; END IF;
    END IF;
        RAISE EXCEPTION 'upload scratch cleanup is not complete' USING ERRCODE='55000';
END;
$function$;
-- +goose StatementEnd
CREATE TRIGGER upload_cleanup_before_purge BEFORE DELETE ON app.workout_upload_files FOR EACH ROW EXECUTE FUNCTION app.require_upload_scratch_cleanup();
CREATE TRIGGER upload_cleanup_before_purge BEFORE DELETE ON app.workout_upload_batches FOR EACH ROW EXECUTE FUNCTION app.require_upload_scratch_cleanup();
CREATE TRIGGER upload_cleanup_before_purge BEFORE DELETE ON app.workout_upload_sessions FOR EACH ROW EXECUTE FUNCTION app.require_upload_scratch_cleanup();

GRANT CREATE ON SCHEMA app TO workouts_security_owner;
ALTER FUNCTION app.reconcile_workout_upload_sessions(integer) OWNER TO workouts_security_owner;
ALTER FUNCTION app.reconcile_workout_upload_sessions(integer,interval) OWNER TO workouts_security_owner;
ALTER FUNCTION app.claim_workout_upload_cleanup(uuid,interval,integer) OWNER TO workouts_security_owner;
ALTER FUNCTION app.finish_workout_upload_cleanup(uuid,uuid,boolean) OWNER TO workouts_security_owner;
ALTER FUNCTION app.require_upload_scratch_cleanup() OWNER TO workouts_security_owner;
REVOKE CREATE ON SCHEMA app FROM workouts_security_owner;
REVOKE ALL ON FUNCTION app.reconcile_workout_upload_sessions(integer),app.reconcile_workout_upload_sessions(integer,interval),app.claim_workout_upload_cleanup(uuid,interval,integer),app.finish_workout_upload_cleanup(uuid,uuid,boolean),app.require_upload_scratch_cleanup() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.reconcile_workout_upload_sessions(integer),app.reconcile_workout_upload_sessions(integer,interval),app.claim_workout_upload_cleanup(uuid,interval,integer),app.finish_workout_upload_cleanup(uuid,uuid,boolean) TO workouts_worker;
-- Discovery diagnostics retain archive counts without using them as processing progress.
INSERT INTO app.workout_upload_function_baseline(signature,definition)
    SELECT signature,pg_get_functiondef(signature::regprocedure) FROM (VALUES
        ('app.valid_job_safe_fields(jsonb)'),
        ('app.record_job_event(uuid,text,uuid,text,jsonb)'),
        ('app.record_job_log(uuid,text,uuid,text,jsonb)')) routine(signature)
    ON CONFLICT(signature) DO NOTHING;
-- +goose StatementBegin
DO $migration$
DECLARE definition text; kind text; severity text;
BEGIN
    definition:=(SELECT baseline.definition FROM app.workout_upload_function_baseline baseline WHERE signature='app.valid_job_safe_fields(jsonb)');
    IF position('''current'', ''total'', ''attempt''' IN definition)=0 THEN RAISE EXCEPTION 'unexpected safe diagnostic fields'; END IF;
    EXECUTE replace(definition,'''current'', ''total'', ''attempt''','''current'', ''total'', ''scanned'', ''skipped'', ''processing'', ''filesSelected'', ''uploadsFailed'', ''filesProcessed'', ''filesRemaining'', ''attempt''');
    FOREACH kind IN ARRAY ARRAY['event','log'] LOOP
        definition:=(SELECT baseline.definition FROM app.workout_upload_function_baseline baseline
            WHERE signature='app.record_job_'||kind||'(uuid,text,uuid,text,jsonb)');
        severity:=CASE WHEN kind='event' THEN 'info' ELSE 'debug' END;
        IF position('(''ingest-progress'', '''||severity||''', ''Ingest progress was recorded.''),' IN definition)=0
           OR position('    SELECT job.account_id,' IN definition)=0 THEN RAISE EXCEPTION 'unexpected diagnostic recorder'; END IF;
        definition:=replace(definition,'(''ingest-progress'', '''||severity||''', ''Ingest progress was recorded.''),',
            '(''ingest-progress'', '''||severity||''', ''Ingest progress was recorded.''),'||E'\n        (''ingest-discovery-summary'', ''info'', ''File discovery completed.''),');
        definition:=replace(definition,'    SELECT job.account_id,',format($patch$
    IF %1$s_code='ingest-discovery-summary' THEN
        IF (SELECT count(*) FROM jsonb_object_keys(%1$s_fields))<>3 OR NOT (%1$s_fields ?& ARRAY['scanned','skipped','processing']) OR
           (%1$s_fields->>'skipped')::bigint+(%1$s_fields->>'processing')::bigint>(%1$s_fields->>'scanned')::bigint THEN
            RAISE EXCEPTION 'invalid discovery summary' USING ERRCODE='22023';
        END IF;
        %1$s_message:=format('scanned: %%s; skipped: %%s; processing: %%s.',
            to_char((%1$s_fields->>'scanned')::bigint,'FM999,999,999,990'),
            to_char((%1$s_fields->>'skipped')::bigint,'FM999,999,999,990'),
            to_char((%1$s_fields->>'processing')::bigint,'FM999,999,999,990'));
    END IF;
    SELECT job.account_id,$patch$,kind));
        EXECUTE definition;
    END LOOP;
END;
$migration$;
-- +goose StatementEnd

-- Source sync's displayed processing scope excludes frozen, unparsed skips.
-- +goose StatementBegin
CREATE FUNCTION app.read_owned_ingest_processing_totals(requested_jobs uuid[])
RETURNS TABLE(job_id uuid,processing_total bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
    WITH owned AS (
        SELECT job.id,job.account_id,job.kind FROM app.jobs job
        LEFT JOIN app.job_source_contexts context ON context.job_id=job.id AND context.account_id=job.account_id
        WHERE job.id=ANY(requested_jobs) AND job.account_id=app.current_account_id()
          AND job.kind IN ('manual-ingest','scheduled-ingest','manual-ingest-source','scheduled-ingest-source')
          AND NOT (job.parameters ? 'uploadBatchId') AND context.upload_file_id IS NULL
    ), sources AS (
        SELECT owned.id AS requested_id,child.id,child.account_id,child.status,child.progress_total
        FROM owned JOIN app.jobs child ON child.account_id=owned.account_id AND
            ((owned.kind IN ('manual-ingest','scheduled-ingest') AND child.parent_job_id=owned.id)
             OR (owned.kind IN ('manual-ingest-source','scheduled-ingest-source') AND child.id=owned.id))
        WHERE child.kind IN ('manual-ingest-source','scheduled-ingest-source')
    )
    SELECT source.requested_id,
        CASE WHEN bool_or(manifest.job_id IS NULL AND source.status IN ('queued','running')) THEN NULL
        ELSE sum(CASE WHEN manifest.job_id IS NOT NULL THEN
            (SELECT count(*) FROM app.job_file_candidates candidate
             WHERE candidate.job_id=source.id AND candidate.account_id=source.account_id AND candidate.action='process')
            ELSE greatest(COALESCE(source.progress_total,progress.files_discovered,0)-COALESCE(progress.files_skipped,0),0)
        END)::bigint END
    FROM sources source
    LEFT JOIN app.job_file_candidate_sets manifest ON manifest.job_id=source.id AND manifest.account_id=source.account_id
    LEFT JOIN app.job_progress progress ON progress.job_id=source.id AND progress.account_id=source.account_id
    GROUP BY source.requested_id
$function$;
-- +goose StatementEnd
GRANT CREATE ON SCHEMA app TO workouts_security_owner;
ALTER FUNCTION app.read_owned_ingest_processing_totals(uuid[]) OWNER TO workouts_security_owner;
REVOKE CREATE ON SCHEMA app FROM workouts_security_owner;
REVOKE ALL ON FUNCTION app.read_owned_ingest_processing_totals(uuid[]) FROM PUBLIC,workouts_api,workouts_worker,workouts_coverage_worker,workouts_tiles;
GRANT EXECUTE ON FUNCTION app.read_owned_ingest_processing_totals(uuid[]) TO workouts_api;

-- Upload import notification contract.
INSERT INTO app.workout_upload_function_baseline(signature,definition)
    VALUES('app.notify_terminal_ingest_parent()',pg_get_functiondef('app.notify_terminal_ingest_parent()'::regprocedure))
    ON CONFLICT(signature) DO NOTHING;

-- Import completion is session-wide, separate from HTTP acceptance and from
-- downstream Coverage matching. Its stable condition key deduplicates batch roots.
-- +goose StatementBegin
CREATE FUNCTION app.notify_upload_session_import(target_session uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
DECLARE upload app.workout_upload_sessions%ROWTYPE; linked_job uuid; severity text; title text; message text;
BEGIN
    SELECT * INTO upload FROM app.workout_upload_sessions WHERE id=target_session AND state='finished'
        AND NOT EXISTS(SELECT 1 FROM app.workout_upload_cancellations request WHERE request.session_id=target_session) FOR UPDATE;
    IF NOT FOUND THEN RETURN; END IF;
    PERFORM set_config('app.account_id',upload.account_id::text,true);
    IF EXISTS(SELECT 1 FROM app.workout_upload_batches batch WHERE batch.session_id=upload.id AND batch.input_state IN ('pending','receiving')) OR
       EXISTS(SELECT 1 FROM app.workout_upload_files file WHERE file.session_id=upload.id AND file.transfer_state='accepted' AND file.processing_state IN ('pending','processing')) OR
       EXISTS(SELECT 1 FROM app.workout_upload_batches batch JOIN app.jobs job ON job.id=batch.job_id WHERE batch.session_id=upload.id AND job.status IN ('queued','running')) THEN RETURN; END IF;
    SELECT job_id INTO linked_job FROM app.workout_upload_batches WHERE session_id=upload.id AND job_id IS NOT NULL ORDER BY ordinal LIMIT 1;
    IF linked_job IS NULL THEN RETURN; END IF;
    IF NOT EXISTS(SELECT 1 FROM app.workout_upload_files file WHERE file.session_id=upload.id AND
        (file.transfer_state<>'accepted' OR file.processing_state<>'succeeded')) THEN
        severity:='info';title:='Workout import completed.';message:='Your requested upload and import completed successfully.';
    ELSIF EXISTS(SELECT 1 FROM app.workout_upload_files file WHERE file.session_id=upload.id AND file.processing_state='succeeded') THEN
        severity:='warning';title:='Workout import completed with errors.';message:='Some files could not be uploaded or imported. Review the upload task for details.';
    ELSE
        severity:='error';title:='Workout import failed.';message:='The uploaded files could not be imported. Review the Manual upload tasks, then upload corrected exports to retry.';
    END IF;
    INSERT INTO app.notifications(id,account_id,type,severity,condition_key,subject_type,subject_id,job_id,title,message)
        VALUES(gen_random_uuid(),upload.account_id,'ingest-terminal',severity,'upload-session:'||upload.id::text,'job',linked_job,linked_job,title,message)
        ON CONFLICT(account_id,type,condition_key) DO NOTHING;
END;
$function$;
-- +goose StatementEnd
GRANT CREATE ON SCHEMA app TO workouts_security_owner;
ALTER FUNCTION app.notify_upload_session_import(uuid) OWNER TO workouts_security_owner;
REVOKE CREATE ON SCHEMA app FROM workouts_security_owner;
REVOKE ALL ON FUNCTION app.notify_upload_session_import(uuid) FROM PUBLIC,workouts_api,workouts_worker,workouts_coverage_worker,workouts_tiles;

-- +goose StatementBegin
DO $migration$
DECLARE definition text;
BEGIN
    definition:=(SELECT baseline.definition FROM app.workout_upload_function_baseline baseline WHERE signature='app.notify_terminal_ingest_parent()');
    IF position('Your requested data sync completed successfully.' IN definition)=0 THEN RAISE EXCEPTION 'unexpected import notification policy'; END IF;
    definition:=replace(definition,'BEGIN',E'BEGIN\n    IF EXISTS(SELECT 1 FROM app.workout_upload_batches WHERE job_id=NEW.id) THEN\n        PERFORM app.notify_upload_session_import((SELECT session_id FROM app.workout_upload_batches WHERE job_id=NEW.id));\n        RETURN NEW;\n    END IF;');
    definition:=replace(definition,'''Data sync completed'', ''Your requested data sync completed successfully.''',
        '''Workout import completed.'', ''Your requested manual data sync completed successfully.''');
    EXECUTE definition;
END;
$migration$;
-- +goose StatementEnd

-- +goose StatementBegin
DO $migration$
DECLARE target_account uuid;
BEGIN
    FOR target_account IN SELECT id FROM app.accounts LOOP
        PERFORM set_config('app.account_id',target_account::text,true);
        UPDATE app.notifications SET title='Workout import completed with errors.',
            message='Some files could not be uploaded or imported. Review the upload task for details.',updated_at=clock_timestamp()
        WHERE account_id=target_account AND type='ingest-terminal' AND condition_key LIKE 'upload-session:%'
            AND state IN('unresolved','remind') AND title='Workout import partially completed.'
            AND message='Some uploaded files could not be imported. Successfully imported workouts have been kept. Review the Manual upload tasks for details.';
    END LOOP;
END;
$migration$;
-- +goose StatementEnd

-- Present active pre-rollout successes with the same operation-specific copy.
-- +goose StatementBegin
DO $migration$
DECLARE target_account uuid;
BEGIN
FOR target_account IN SELECT id FROM app.accounts LOOP
PERFORM set_config('app.account_id',target_account::text,true);
UPDATE app.notifications notice SET title='Workout import completed.',message=CASE
    WHEN EXISTS(SELECT 1 FROM app.workout_upload_batches batch WHERE batch.job_id=notice.job_id)
    THEN 'Your requested upload and import completed successfully.'
    ELSE 'Your requested manual data sync completed successfully.' END
WHERE notice.account_id=target_account AND notice.type='ingest-terminal' AND notice.title='Data sync completed' AND notice.state IN ('unresolved','remind')
    AND EXISTS(SELECT 1 FROM app.jobs job WHERE job.id=notice.job_id AND job.kind='manual-ingest' AND job.status='succeeded');
END LOOP;
END;
$migration$;
-- +goose StatementEnd
-- End upload import notification contract.
-- End manual upload intake and lifecycle.



UPDATE app.schema_metadata SET schema_version=34 WHERE singleton;

-- Native camelCase job metadata. This one-time repair changes key spelling only.
-- +goose StatementBegin
DO $metadata$
DECLARE aliases jsonb:='{"original_points":"originalPoints","sampled_points":"sampledPoints","unique_attributions":"uniqueAttributions","limit_excluded_points":"limitExcludedPoints","limit_type":"limitType","limit_field":"limitField","files_selected":"filesSelected","uploads_failed":"uploadsFailed","files_processed":"filesProcessed","files_remaining":"filesRemaining"}';
    entry record;signature text;definition text;owner_account uuid;owner_accounts uuid[];relation text;message_column text;
BEGIN
 LOCK TABLE app.job_events,app.job_logs IN ACCESS EXCLUSIVE MODE;
 FOREACH signature IN ARRAY ARRAY[
  'app.valid_coverage_limit_fields(jsonb)','app.valid_coverage_statistics_fields(jsonb)','app.valid_job_safe_fields(jsonb)',
  'app.fail_coverage_route_with_diagnostics(uuid,text,uuid,integer,text,text,jsonb)',
  'app.persist_coverage_route_with_statistics(uuid,text,uuid,integer,jsonb,jsonb,integer,integer,integer)',
  'app.refresh_workout_upload_job(uuid)']LOOP
  definition:=pg_get_functiondef(signature::regprocedure);
  FOR entry IN SELECT * FROM jsonb_each_text(aliases)LOOP
   definition:=replace(definition,quote_literal(entry.key),quote_literal(entry.value));
   definition:=replace(definition,entry.key||': ',entry.value||': ');
  END LOOP;
  EXECUTE definition;
 END LOOP;
 SET LOCAL ROLE workouts_security_owner;
 SELECT array_agg(DISTINCT account_id)INTO owner_accounts FROM app.jobs;
 SET LOCAL ROLE workouts_migration;
 ALTER TABLE app.job_events DISABLE TRIGGER job_events_append_only;
 ALTER TABLE app.job_logs DISABLE TRIGGER job_logs_append_only;
 FOREACH owner_account IN ARRAY COALESCE(owner_accounts,ARRAY[]::uuid[])LOOP
  PERFORM set_config('app.account_id',owner_account::text,true);
  FOREACH relation IN ARRAY ARRAY['job_events','job_logs']LOOP
   IF EXISTS(SELECT 1 FROM app.job_events event CROSS JOIN LATERAL jsonb_each_text(aliases)pair
      WHERE relation='job_events'AND event.account_id=owner_account AND event.fields?pair.key AND event.fields?pair.value)
     OR EXISTS(SELECT 1 FROM app.job_logs log CROSS JOIN LATERAL jsonb_each_text(aliases)pair
      WHERE relation='job_logs'AND log.account_id=owner_account AND log.fields?pair.key AND log.fields?pair.value)THEN
     RAISE EXCEPTION 'conflicting historical job metadata keys' USING ERRCODE='23514';
   END IF;
   EXECUTE format('UPDATE app.%I record SET fields=(SELECT jsonb_object_agg(COALESCE($1->>entry.key,entry.key),entry.value)FROM jsonb_each(record.fields)entry)
     WHERE record.account_id=$2 AND record.fields ?| ARRAY(SELECT key FROM jsonb_each_text($1))',relation)
     USING aliases,owner_account;
   message_column:=CASE WHEN relation='job_events'THEN 'safe_message'ELSE 'redacted_message'END;
   FOR entry IN SELECT * FROM jsonb_each_text(aliases)WHERE key IN('files_selected','uploads_failed','files_processed','files_remaining')LOOP
    EXECUTE format('UPDATE app.%I SET %I=replace(%I,$1,$2)WHERE account_id=$3 AND code=''ingest-discovery-summary''AND position($1 IN %I)>0',relation,message_column,message_column,message_column)
      USING entry.key||': ',entry.value||': ',owner_account;
   END LOOP;
  END LOOP;
 END LOOP;
 ALTER TABLE app.job_events ENABLE TRIGGER job_events_append_only;
 ALTER TABLE app.job_logs ENABLE TRIGGER job_logs_append_only;
END;$metadata$;
-- +goose StatementEnd
-- End native camelCase job metadata.

-- Native kebab-case metadata enum values.
-- +goose StatementBegin
DO $enums$
DECLARE definition text;part record;enum_value text;enum_values text[]:=ARRAY[]::text[];
    owner_accounts uuid[];owner_account uuid;relation text;message_column text;
    enum_keys text[]:=ARRAY['limitType','limitField','stage','operation','reason','provenance'];
BEGIN
 LOCK TABLE app.job_events,app.job_logs IN ACCESS EXCLUSIVE MODE;
 definition:=pg_get_functiondef('app.valid_coverage_limit_fields(jsonb)'::regprocedure);
 FOR part IN SELECT regexp_matches(definition,'''([a-z0-9]+(_[a-z0-9]+)+)''','g')AS parts LOOP
  enum_value:=part.parts[1];enum_values:=array_append(enum_values,enum_value);
  definition:=replace(definition,quote_literal(enum_value),quote_literal(replace(enum_value,'_','-')));
 END LOOP;
 EXECUTE definition;
 SET LOCAL ROLE workouts_security_owner;
 SELECT array_agg(DISTINCT account_id)INTO owner_accounts FROM app.jobs;
 SET LOCAL ROLE workouts_migration;
 ALTER TABLE app.job_events DISABLE TRIGGER job_events_append_only;
 ALTER TABLE app.job_logs DISABLE TRIGGER job_logs_append_only;
 FOREACH owner_account IN ARRAY COALESCE(owner_accounts,ARRAY[]::uuid[])LOOP
  PERFORM set_config('app.account_id',owner_account::text,true);
  FOREACH relation IN ARRAY ARRAY['job_events','job_logs']LOOP
   EXECUTE format($sql$UPDATE app.%I record SET fields=(SELECT jsonb_object_agg(entry.key,
     CASE WHEN entry.key=ANY($2)AND jsonb_typeof(entry.value)='string'
       THEN to_jsonb(replace(entry.value#>>'{}','_','-'))ELSE entry.value END)FROM jsonb_each(record.fields)entry)
     WHERE record.account_id=$1 AND EXISTS(SELECT 1 FROM jsonb_each(record.fields)entry
       WHERE entry.key=ANY($2)AND jsonb_typeof(entry.value)='string'AND position('_'IN(entry.value#>>'{}'))>0)$sql$,relation)
     USING owner_account,enum_keys;
   message_column:=CASE WHEN relation='job_events'THEN 'safe_message'ELSE 'redacted_message'END;
   FOREACH enum_value IN ARRAY enum_values LOOP
    EXECUTE format('UPDATE app.%I SET %I=replace(%I,$1,$2)WHERE account_id=$3 AND code=''coverage-route-limit''AND position($1 IN %I)>0',relation,message_column,message_column,message_column)
      USING enum_value,replace(enum_value,'_','-'),owner_account;
   END LOOP;
  END LOOP;
 END LOOP;
 ALTER TABLE app.job_events ENABLE TRIGGER job_events_append_only;
 ALTER TABLE app.job_logs ENABLE TRIGGER job_logs_append_only;
END;$enums$;
-- +goose StatementEnd
-- End native kebab-case metadata enum values.

-- Native application enum values.
-- +goose StatementBegin
CREATE FUNCTION pg_temp.native_enum_definition(source text, names jsonb) RETURNS text
LANGUAGE plpgsql IMMUTABLE AS $function$
DECLARE old_value text;new_value text;
BEGIN
    -- These are provider-defined OSM tags, not application display classes.
    source:=replace(source,quote_literal('driveway')||', '||quote_literal('parking_aisle'),
        quote_literal('driveway')||', '||quote_literal('__external_osm_parking_aisle__'));
    source:=replace(source,quote_literal('driveway')||','||quote_literal('parking_aisle'),
        quote_literal('driveway')||','||quote_literal('__external_osm_parking_aisle__'));
    FOR old_value,new_value IN SELECT key,value FROM jsonb_each_text(names) LOOP
        -- Field selectors have distinct IDs; quoted SQL property keys stay camelCase.
        IF old_value=ANY(ARRAY['heartRate','elevationGain','createdAt','expiresAt','rangeCount',
            'cityOrRegion','rangeFirst','allTimeFirst','rangeLatest','allTimeLatest','pastYear','newVisit','previousVisit'])THEN CONTINUE;END IF;
        source:=replace(source,quote_literal(old_value),quote_literal(new_value));
    END LOOP;
    source:=replace(source,quote_literal('__external_osm_parking_aisle__'),quote_literal('parking_aisle'));
    RETURN replace(source,$adapter$replace(phase, '_', '-')$adapter$,'phase');
END;
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION pg_temp.native_enum_json(document jsonb,names jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS $function$
DECLARE result jsonb;entry record;
BEGIN
    CASE jsonb_typeof(document)
    WHEN 'string' THEN RETURN COALESCE(names->(document#>>'{}'),document);
    WHEN 'array' THEN
        SELECT COALESCE(jsonb_agg(pg_temp.native_enum_json(value,names)ORDER BY ordinal),'[]'::jsonb)
        INTO result FROM jsonb_array_elements(document)WITH ORDINALITY items(value,ordinal);
        RETURN result;
    WHEN 'object' THEN
        result:='{}'::jsonb;
        FOR entry IN SELECT key,value FROM jsonb_each(document) LOOP
            result:=result||jsonb_build_object(entry.key,CASE
                WHEN entry.key=ANY(ARRAY['tags','name','displayName','providerLabel','title','description',
                    'message','safeMessage','redactedMessage','error','path','url','id','regionId','providerId',
                    'workoutType','providerWorkoutType','sourceName','regionName','filename','basename','objectPath'])
                THEN entry.value ELSE pg_temp.native_enum_json(entry.value,names)END);
        END LOOP;
        RETURN result;
    ELSE RETURN document;
    END CASE;
END;
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
DO $block$
DECLARE
    names jsonb:=$names${"Available":"available","Canceled":"canceled","Canceling":"canceling","Deleting":"deleting","Downloading":"downloading","Failed":"failed","Paused":"paused","Pausing":"pausing","Processing":"processing","Ready":"ready","Stale":"stale","Waiting":"waiting","account_deletion":"account-deletion","active_energy_burned":"active-energy-burned","allTime":"all-time","allTimeFirst":"all-time-first","allTimeLatest":"all-time-latest","all_time":"all-time","already_current":"already-current","analyzing_existing_routes":"analyzing-existing-routes","analyzing_imported_routes":"analyzing-imported-routes","automated_sync":"automated-sync","build_schema":"build-schema","cancel_requested":"cancel-requested","cityOrRegion":"city-or-region","collection_limit_exceeded":"collection-limit-exceeded","complete_range":"complete-range","coverage_update":"coverage-update","coverage_update_route":"coverage-update-route","createdAt":"created-at","data_sync":"data-sync","duplicate_object_key":"duplicate-object-key","duplicate_provider_id":"duplicate-provider-id","elevationGain":"elevation-gain","elevation_up":"elevation-up","every_signin":"every-signin","expiresAt":"expires-at","explicit_subset":"explicit-subset","flights_climbed":"flights-climbed","graph_edge":"graph-edge","graph_layer":"graph-layer","graph_node":"graph-node","heartRate":"heart-rate","heart_rate_average":"heart-rate-average","heart_rate_maximum":"heart-rate-maximum","heart_rate_minimum":"heart-rate-minimum","incomplete_metric":"incomplete-metric","input_limit_exceeded":"input-limit-exceeded","insufficient_space":"insufficient-space","invalid_data":"invalid-data","invalid_json":"invalid-json","invalid_limits":"invalid-limits","invalid_number":"invalid-number","invalid_optional_route_value":"invalid-optional-route-value","invalid_root":"invalid-root","invalid_route":"invalid-route","invalid_timestamp":"invalid-timestamp","invalid_workout":"invalid-workout","last30Days":"last-30-days","last7Days":"last-7-days","lastMonth":"last-month","lastWeek":"last-week","lastYear":"last-year","local-park":"local_park","manual_ingest":"manual-ingest","manual_ingest_source":"manual-ingest-source","manual_sync":"manual-sync","manual_upload":"manual-upload","map_data_ready":"map-data-ready","mapping_ambiguous":"mapping-ambiguous","mapping_missing":"mapping-missing","matched_unchanged":"matched-unchanged","matcher_bounds":"matcher-bounds","matcher_overflow":"matcher-overflow","metric_ambiguous":"metric-ambiguous","metric_invalid":"metric-invalid","metric_missing":"metric-missing","metric_stale":"metric-stale","metrics_unavailable":"metrics-unavailable","national-park":"national_park","nature-reserve":"nature_reserve","nearest_route_boundary":"nearest-route-boundary","nesting_limit_exceeded":"nesting-limit-exceeded","network_gap":"network-gap","newVisit":"new-visit","next_signin":"next-signin","no_candidate":"no-candidate","no_eligible_routes":"no-eligible-routes","no_evidence":"no-evidence","no_matches":"no-matches","no_provider_region":"no-provider-region","not_applicable":"not-applicable","not_found":"not-found","not_latest":"not-latest","not_primary":"not-primary","not_started":"not-started","not_terminal":"not-terminal","now_every_signin":"now-every-signin","osm_bootstrap":"osm-bootstrap","osm_evaluation":"osm-evaluation","osm_refresh":"osm-refresh","parking_aisle":"parking-aisle","parking_repair_accepted_replacements":"parking-repair-accepted-replacements","parking_repair_intern_bytes":"parking-repair-intern-bytes","parking_repair_interned_portions":"parking-repair-interned-portions","parking_repair_state_bytes":"parking-repair-state-bytes","parking_repair_states":"parking-repair-states","parking_repair_suffix_nodes":"parking-repair-suffix-nodes","partially_succeeded":"partially-succeeded","pastYear":"past-year","past_year":"past-year","previousVisit":"previous-visit","primary_changed":"primary-changed","primary_unavailable":"primary-unavailable","processing_canceled":"processing-canceled","processing_failed":"processing-failed","processing_limit":"processing-limit","processing_pending":"processing-pending","protected-area":"protected_area","provider_direct":"provider-direct","provider_heart_rate":"provider-heart-rate","query_candidates":"query-candidates","query_clipped_portions":"query-clipped-portions","query_incident_edges":"query-incident-edges","query_segment_copy":"query-segment-copy","queue_full":"queue-full","rangeCount":"range-count","rangeFirst":"range-first","rangeLatest":"range-latest","read_failure":"read-failure","region_not_active":"region-not-active","region_reprocessing_required":"region-reprocessing-required","request_candidate_limit":"request-candidate-limit","request_clip_portion_direction":"request-clip-portion-direction","request_clip_portion_fractions":"request-clip-portion-fractions","request_clip_portion_provenance":"request-clip-portion-provenance","request_clip_portion_reference_count":"request-clip-portion-reference-count","request_coordinates":"request-coordinates","request_incident_edge_limit":"request-incident-edge-limit","request_incident_node_count":"request-incident-node-count","request_incident_node_ids":"request-incident-node-ids","request_observation_array_lengths":"request-observation-array-lengths","request_observation_count":"request-observation-count","request_radius_meters":"request-radius-meters","request_segment_copy_provenance":"request-segment-copy-provenance","request_segment_copy_reference_count":"request-segment-copy-reference-count","request_target_generation_provenance":"request-target-generation-provenance","request_target_generations":"request-target-generations","request_unique_clip_portion_references":"request-unique-clip-portion-references","request_unique_segment_copy_references":"request-unique-segment-copy-references","request_unique_target_regions":"request-unique-target-regions","retry_limit":"retry-limit","route_altitude":"route-altitude","route_boundary":"route-boundary","route_course":"route-course","route_course_accuracy":"route-course-accuracy","route_dissolved_portions":"route-dissolved-portions","route_generations":"route-generations","route_horizontal_accuracy":"route-horizontal-accuracy","route_original_points":"route-original-points","route_pipeline":"route-pipeline","route_portions":"route-portions","route_read":"route-read","route_sampled_points":"route-sampled-points","route_segments":"route-segments","route_speed":"route-speed","route_speed_accuracy":"route-speed-accuracy","route_unavailable_regions":"route-unavailable-regions","route_vertical_accuracy":"route-vertical-accuracy","scheduled_ingest":"scheduled-ingest","scheduled_ingest_source":"scheduled-ingest-source","service_support":"service-support","service_support_samples":"service-support-samples","shared_public":"shared-public","shared_road":"shared-road","skipped_live_owner":"skipped-live-owner","snapshot_begin":"snapshot-begin","source_connection_check":"source-connection-check","spatial_gap":"spatial-gap","speed_average":"speed-average","speed_maximum":"speed-maximum","state-park":"state_park","step_cadence":"step-cadence","string_limit_exceeded":"string-limit-exceeded","temporal_gap":"temporal-gap","thisMonth":"this-month","thisWeek":"this-week","thisYear":"this-year","timeout_backoff":"timeout-backoff","total_energy":"total-energy","unexpected_unit":"unexpected-unit","unknown_value_limit_exceeded":"unknown-value-limit-exceeded","updating_time_zones":"updating-time-zones","upload_canceled":"upload-canceled","upload_failed":"upload-failed","upload_pending":"upload-pending","verify_generations":"verify-generations","workout_deletion":"workout-deletion"}$names$::jsonb;
    enum_columns jsonb:=$columns${"app.administrator_notification_outbox.failure_category":true,"app.announcements.frequency":true,"app.coverage_diagnostic_runs.movement_mode":true,"app.coverage_diagnostic_runs.outcome":true,"app.coverage_parks.park_kind":true,"app.coverage_route_job_contexts.result_outcome":true,"app.coverage_route_selection_proofs.readiness":true,"app.coverage_route_selection_proofs.reason":true,"app.invitation_tokens.delivery_category":true,"app.jobs.kind":true,"app.jobs.status":true,"app.map_selections.selection_kind":true,"app.osm_catalog_refresh_jobs.state":true,"app.osm_region_updates.phase":true,"app.password_resets.delivery_category":true,"app.workout_aggregates.metric":true,"app.workout_aggregates.origin":true,"app.workout_coverage_states.applied_result_status":true,"app.workout_coverage_states.processing_state":true,"app.workout_coverage_states.readiness_state":true,"app.workout_coverage_states.reason":true,"app.workout_import_events.kind":true,"app.workout_segment_matches.display_class":true,"app.workout_upload_sessions.state":true,"app.workouts.timezone_source":true}$columns$::jsonb;
    accounts uuid[];owner_account uuid;item record;relation record;column_info record;
    original text;replacement text;assignments text;predicate text;expression text;
    account_scoped boolean;
    security_owner_had_create boolean;
BEGIN
    PERFORM pg_advisory_xact_lock(824665992842163);
    security_owner_had_create:=has_schema_privilege('workouts_security_owner','app','CREATE');
    IF NOT security_owner_had_create THEN GRANT CREATE ON SCHEMA app TO workouts_security_owner;END IF;
    CREATE TEMP TABLE native_enum_triggers ON COMMIT DROP AS
        SELECT tgrelid relation,tgname name,tgenabled enabled FROM pg_trigger
        WHERE tgrelid IN(SELECT oid FROM pg_class WHERE relnamespace='app'::regnamespace)
            AND NOT tgisinternal;
    CREATE TEMP TABLE native_enum_indexes(definition text,owner_name text)ON COMMIT DROP;
    CREATE TEMP TABLE native_enum_constraints(relation regclass,name text,definition text)ON COMMIT DROP;
    CREATE TEMP TABLE native_enum_trigger_definitions(relation regclass,name text,definition text)ON COMMIT DROP;
    GRANT ALL ON native_enum_triggers,native_enum_indexes,native_enum_constraints,native_enum_trigger_definitions TO workouts_security_owner;
    GRANT EXECUTE ON FUNCTION pg_temp.native_enum_definition(text,jsonb),pg_temp.native_enum_json(jsonb,jsonb)TO workouts_security_owner;

    -- Collect owner scopes before applying the same RLS-bound updates in each account.
    SET LOCAL ROLE workouts_security_owner;
    SELECT array_agg(id ORDER BY id)INTO accounts FROM app.accounts;
    SET LOCAL ROLE workouts_migration;

    FOR relation IN SELECT oid,oid::regclass name,pg_get_userbyid(relowner)owner FROM pg_class
        WHERE relnamespace='app'::regnamespace AND relkind='r'ORDER BY oid LOOP
        EXECUTE format('SET LOCAL ROLE %I',relation.owner);
        EXECUTE format('LOCK TABLE %s IN ACCESS EXCLUSIVE MODE',relation.name);
    END LOOP;
    FOR item IN SELECT * FROM native_enum_triggers WHERE enabled<>'D' LOOP
        EXECUTE format('SET LOCAL ROLE %I',(SELECT pg_get_userbyid(relowner)FROM pg_class WHERE oid=item.relation));
        EXECUTE format('ALTER TABLE %s DISABLE TRIGGER %I',item.relation::regclass,item.name);
    END LOOP;

    FOR item IN SELECT oid,pg_get_userbyid(proowner)owner,pg_get_functiondef(oid)definition FROM pg_proc
        WHERE pronamespace='app'::regnamespace AND prokind='f'ORDER BY oid LOOP
        replacement:=pg_temp.native_enum_definition(item.definition,names);
        IF replacement IS DISTINCT FROM item.definition THEN
            EXECUTE format('SET LOCAL ROLE %I',item.owner);EXECUTE replacement;
        END IF;
    END LOOP;
    FOR item IN SELECT polrelid relation,polname name,pg_get_expr(polqual,polrelid)using_expression,
        pg_get_expr(polwithcheck,polrelid)check_expression FROM pg_policy
        WHERE polrelid IN(SELECT oid FROM pg_class WHERE relnamespace='app'::regnamespace) LOOP
        original:=COALESCE(item.using_expression,'')||'|'||COALESCE(item.check_expression,'');
        replacement:=COALESCE(pg_temp.native_enum_definition(item.using_expression,names),'')||'|'||
            COALESCE(pg_temp.native_enum_definition(item.check_expression,names),'');
        IF replacement IS DISTINCT FROM original THEN
            EXECUTE format('SET LOCAL ROLE %I',(SELECT pg_get_userbyid(relowner)FROM pg_class WHERE oid=item.relation));
            EXECUTE format('ALTER POLICY %I ON %s%s%s',item.name,item.relation::regclass,
                CASE WHEN item.using_expression IS NULL THEN ''ELSE ' USING ('||pg_temp.native_enum_definition(item.using_expression,names)||')'END,
                CASE WHEN item.check_expression IS NULL THEN ''ELSE ' WITH CHECK ('||pg_temp.native_enum_definition(item.check_expression,names)||')'END);
        END IF;
    END LOOP;
    FOR item IN SELECT conrelid relation,conname name,pg_get_constraintdef(oid)definition
        FROM pg_constraint WHERE connamespace='app'::regnamespace AND contype='c' LOOP
        replacement:=pg_temp.native_enum_definition(item.definition,names);
        IF replacement IS DISTINCT FROM item.definition THEN
            EXECUTE format('SET LOCAL ROLE %I',(SELECT pg_get_userbyid(relowner)FROM pg_class WHERE oid=item.relation));
            INSERT INTO native_enum_constraints VALUES(item.relation,item.name,replacement);
            EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I',item.relation::regclass,item.name);
            EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I %s NOT VALID',item.relation::regclass,item.name,replacement);
        END IF;
    END LOOP;
    FOR item IN SELECT i.indexrelid relation,pg_get_indexdef(i.indexrelid)definition FROM pg_index i
        JOIN pg_class t ON t.oid=i.indrelid WHERE t.relnamespace='app'::regnamespace LOOP
        replacement:=pg_temp.native_enum_definition(item.definition,names);
        IF replacement IS DISTINCT FROM item.definition THEN
            EXECUTE format('SET LOCAL ROLE %I',(SELECT pg_get_userbyid(relowner)FROM pg_class WHERE oid=item.relation));
            INSERT INTO native_enum_indexes VALUES(replacement,(SELECT pg_get_userbyid(relowner)FROM pg_class WHERE oid=item.relation));
            EXECUTE format('DROP INDEX %s',item.relation::regclass);
        END IF;
    END LOOP;
    FOR item IN SELECT tgrelid relation,tgname name,pg_get_triggerdef(oid)definition FROM pg_trigger
        WHERE tgrelid IN(SELECT oid FROM pg_class WHERE relnamespace='app'::regnamespace)AND NOT tgisinternal LOOP
        replacement:=pg_temp.native_enum_definition(item.definition,names);
        IF replacement IS DISTINCT FROM item.definition THEN
            EXECUTE format('SET LOCAL ROLE %I',(SELECT pg_get_userbyid(relowner)FROM pg_class WHERE oid=item.relation));
            INSERT INTO native_enum_trigger_definitions VALUES(item.relation,item.name,replacement);
            EXECUTE format('DROP TRIGGER %I ON %s',item.name,item.relation::regclass);
        END IF;
    END LOOP;
    FOR item IN SELECT d.adrelid relation,a.attname name,pg_get_expr(d.adbin,d.adrelid)definition
        FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid=d.adrelid AND a.attnum=d.adnum
        JOIN pg_class t ON t.oid=d.adrelid WHERE t.relnamespace='app'::regnamespace LOOP
        replacement:=pg_temp.native_enum_definition(item.definition,names);
        IF replacement IS DISTINCT FROM item.definition THEN
            EXECUTE format('SET LOCAL ROLE %I',(SELECT pg_get_userbyid(relowner)FROM pg_class WHERE oid=item.relation));
            EXECUTE format('ALTER TABLE %s ALTER COLUMN %I SET DEFAULT %s',item.relation::regclass,item.name,replacement);
        END IF;
    END LOOP;

    FOR relation IN SELECT oid,name,table_name,owner FROM(SELECT oid,oid::regclass name,relname table_name,pg_get_userbyid(relowner)owner FROM pg_class
        WHERE relnamespace='app'::regnamespace AND relkind='r')relations ORDER BY oid LOOP
        EXECUTE format('SET LOCAL ROLE %I',relation.owner);
        assignments:='';predicate:='';
        SELECT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid=relation.oid AND attname='account_id'AND NOT attisdropped)
        INTO account_scoped;
        FOR column_info IN SELECT attname name,atttypid type FROM pg_attribute
            WHERE attrelid=relation.oid AND attnum>0 AND NOT attisdropped ORDER BY attnum LOOP
            expression:=NULL;
            IF relation.table_name='path_segments'AND column_info.name='tags' THEN
                expression:='CASE WHEN tags->>''workouts:park_kind'' IN(''local-park'',''nature-reserve'',''protected-area'',''state-park'',''national-park'') '
                    ||'THEN jsonb_set(tags,ARRAY[''workouts:park_kind''],to_jsonb(replace(tags->>''workouts:park_kind'',''-'',''_'')),false)ELSE tags END';
            ELSIF column_info.name='definition'AND column_info.type='text'::regtype THEN
                expression:='pg_temp.native_enum_definition(definition,'||quote_literal(names::text)||'::jsonb)';
            ELSIF column_info.type='jsonb'::regtype AND column_info.name<>'tags' THEN
                expression:=format('pg_temp.native_enum_json(%I,%L::jsonb)',column_info.name,names::text);
            ELSIF enum_columns ? ('app.'||relation.table_name||'.'||column_info.name) THEN
                expression:=format('COALESCE(%L::jsonb->>%I,%I)',names::text,column_info.name,column_info.name);
            ELSIF column_info.name='date_range'AND relation.table_name='preferences' THEN
                expression:=format('COALESCE(%L::jsonb->>%I,%I)',names::text,column_info.name,column_info.name);
            ELSIF column_info.name='workout_columns'AND column_info.type='text[]'::regtype THEN
                expression:=format('ARRAY(SELECT COALESCE(%L::jsonb->>value,value)FROM unnest(%I)WITH ORDINALITY x(value,ordinal)ORDER BY ordinal)',names::text,column_info.name);
            END IF;
            IF expression IS NOT NULL THEN
                assignments:=assignments||CASE WHEN assignments=''THEN ''ELSE ','END||format('%I=%s',column_info.name,expression);
                predicate:=predicate||CASE WHEN predicate=''THEN ''ELSE ' OR 'END||format('%I IS DISTINCT FROM %s',column_info.name,expression);
            END IF;
        END LOOP;
        IF assignments<>'' THEN
            IF account_scoped THEN
                IF relation.table_name='jobs' THEN
                    CREATE POLICY native_enum_global_jobs ON app.jobs TO workouts_migration
                        USING(account_id IS NULL)WITH CHECK(account_id IS NULL);
                END IF;
                FOREACH owner_account IN ARRAY COALESCE(accounts,'{}'::uuid[]) LOOP
                    PERFORM set_config('app.account_id',owner_account::text,true);
                    EXECUTE format('UPDATE %s SET %s WHERE account_id=$1 AND (%s)',relation.name,assignments,predicate)USING owner_account;
                END LOOP;
                PERFORM set_config('app.account_id','',true);
                EXECUTE format('UPDATE %s SET %s WHERE account_id IS NULL AND (%s)',relation.name,assignments,predicate);
                IF relation.table_name='jobs' THEN DROP POLICY native_enum_global_jobs ON app.jobs;END IF;
            ELSE
                EXECUTE format('UPDATE %s SET %s WHERE %s',relation.name,assignments,predicate);
            END IF;
        END IF;
    END LOOP;
    SET LOCAL ROLE workouts_migration;
    UPDATE app.workout_upload_function_baseline SET definition=pg_temp.native_enum_definition(definition,names)
        WHERE definition IS DISTINCT FROM pg_temp.native_enum_definition(definition,names);

    FOR item IN SELECT * FROM native_enum_constraints LOOP
        EXECUTE format('SET LOCAL ROLE %I',(SELECT pg_get_userbyid(relowner)FROM pg_class WHERE oid=item.relation));
        EXECUTE format('ALTER TABLE %s VALIDATE CONSTRAINT %I',item.relation,item.name);
    END LOOP;
    FOR item IN SELECT definition,owner_name FROM native_enum_indexes LOOP
        EXECUTE format('SET LOCAL ROLE %I',item.owner_name);EXECUTE item.definition;
    END LOOP;
    FOR item IN SELECT saved.relation,saved.definition FROM native_enum_trigger_definitions saved LOOP
        EXECUTE format('SET LOCAL ROLE %I',(SELECT pg_get_userbyid(relowner)FROM pg_class WHERE oid=item.relation));EXECUTE item.definition;
    END LOOP;
    FOR item IN SELECT * FROM native_enum_triggers LOOP
        EXECUTE format('SET LOCAL ROLE %I',(SELECT pg_get_userbyid(relowner)FROM pg_class WHERE oid=item.relation));
        EXECUTE format('ALTER TABLE %s %s TRIGGER %I',item.relation::regclass,
            CASE item.enabled WHEN 'D'THEN 'DISABLE'WHEN 'R'THEN 'ENABLE REPLICA'WHEN 'A'THEN 'ENABLE ALWAYS'ELSE 'ENABLE'END,item.name);
    END LOOP;
    SET LOCAL ROLE workouts_migration;
    IF NOT security_owner_had_create THEN REVOKE CREATE ON SCHEMA app FROM workouts_security_owner;END IF;
    PERFORM set_config('app.account_id','',true);
END;
$block$;
-- +goose StatementEnd

DROP FUNCTION pg_temp.native_enum_json(jsonb,jsonb);
DROP FUNCTION pg_temp.native_enum_definition(text,jsonb);
-- End native application enum values.

-- +goose Down
-- +goose StatementBegin
DO $migration$
BEGIN
    IF EXISTS(SELECT 1 FROM app.workout_upload_sessions) OR EXISTS(SELECT 1 FROM app.sources WHERE upload_origin) THEN
        RAISE EXCEPTION 'upload data exists; restore the pre-migration backup to downgrade' USING ERRCODE='55000';
    END IF;

END;
$migration$;
-- +goose StatementEnd



DROP FUNCTION app.resolve_workout_upload_owner(uuid,uuid,text,text,bytea);
DROP FUNCTION app.claim_workout_upload_input(uuid,integer);
DROP TRIGGER upload_session_job_cancel ON app.jobs;
DROP FUNCTION app.cancel_upload_from_job();
DROP FUNCTION app.finish_processed_upload_cleanup(uuid,uuid,boolean);
DROP FUNCTION app.claim_processed_upload_cleanup(uuid);
DROP TRIGGER upload_input_fence ON app.ingest_write_capabilities;
DROP FUNCTION app.guard_upload_ingest_capability();
DROP TRIGGER ingest_terminal_committed_results ON app.jobs;
DROP FUNCTION app.ingest_terminal_committed_results();
DROP FUNCTION app.sync_ingest_committed_results(uuid);
DROP FUNCTION app.request_owned_upload_job_cancellation(uuid,uuid);
DROP FUNCTION app.request_owned_upload_cancellation(uuid,uuid);
DROP FUNCTION app.read_owned_upload_job_cancellation(uuid);
DROP FUNCTION app.read_owned_upload_cancellation(uuid);
DROP TABLE app.workout_upload_cancellations;
DROP FUNCTION app.fail_workout_upload_input(uuid,uuid,text,text);
DROP FUNCTION app.read_workout_upload_job(uuid,text,uuid);
DROP FUNCTION app.enqueue_workout_upload_groups(uuid,uuid,jsonb);
ALTER TABLE app.job_source_contexts DROP COLUMN upload_file_id,DROP COLUMN upload_identity_keys;
-- +goose StatementBegin
DO $migration$
DECLARE baseline record;
BEGIN
    FOR baseline IN SELECT definition FROM app.workout_upload_function_baseline ORDER BY signature LOOP
        EXECUTE baseline.definition;
    END LOOP;
END;
$migration$;
-- +goose StatementEnd
DROP FUNCTION app.refresh_workout_upload_job(uuid);
DROP FUNCTION app.read_upload_aware_job_history(text,text,integer,bigint,integer,integer,integer);
DROP FUNCTION app.read_owned_upload_job_display_status(uuid);
DROP FUNCTION app.notify_upload_session_import(uuid);
DROP TABLE app.workout_upload_function_baseline;
ALTER POLICY sources_account_policy ON app.sources USING(account_id=app.current_account_id() AND deleted_at IS NULL) WITH CHECK(account_id=app.current_account_id());
DROP INDEX app.sources_upload_origin_account;
ALTER TABLE app.sources DROP COLUMN upload_origin;
DROP INDEX app.workout_upload_files_unresolved;
DROP TRIGGER upload_cleanup_before_purge ON app.workout_upload_files;
DROP TRIGGER upload_cleanup_before_purge ON app.workout_upload_batches;
DROP TRIGGER upload_cleanup_before_purge ON app.workout_upload_sessions;
DROP FUNCTION app.require_upload_scratch_cleanup();
DROP FUNCTION app.finish_workout_upload_cleanup(uuid,uuid,boolean);
DROP FUNCTION app.claim_workout_upload_cleanup(uuid,interval,integer);
DROP FUNCTION app.reconcile_workout_upload_sessions(integer,interval);
DROP FUNCTION app.reconcile_workout_upload_sessions(integer);
DROP FUNCTION app.read_upload_receiving_reservations();
DROP FUNCTION app.read_owned_ingest_processing_totals(uuid[]);
-- +goose StatementBegin
DO $migration$
BEGIN
    EXECUTE replace(pg_get_functiondef('app.account_purge_tables()'::regprocedure),
        'SELECT ARRAY[''workout_upload_files'',''workout_upload_batches'',''workout_upload_sessions'',''private_staging_receipts''',
        'SELECT ARRAY[''private_staging_receipts''');
END;
$migration$;
-- +goose StatementEnd
DROP TABLE app.workout_upload_files,app.workout_upload_batches,app.workout_upload_sessions;
ALTER TABLE app.preferences DROP COLUMN max_concurrent_uploads;
UPDATE app.schema_metadata SET schema_version=33 WHERE singleton;
