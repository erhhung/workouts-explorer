-- +goose Up
CREATE TABLE app.workout_deletion_targets (
    id uuid PRIMARY KEY,
    account_id uuid NOT NULL,
    workout_id uuid NOT NULL,
    source_id uuid NOT NULL,
    provider_id text COLLATE "C",
    fallback_fingerprint_version text COLLATE "C",
    fallback_sha256 bytea,
    root_job_id uuid NOT NULL,
    current_job_id uuid NOT NULL,
    requested_by uuid NOT NULL,
    state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'completed')),
    requested_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
    completed_at timestamptz,
    UNIQUE (id, account_id),
    UNIQUE (account_id, workout_id),
    FOREIGN KEY (account_id) REFERENCES app.accounts (id) ON DELETE RESTRICT,
    FOREIGN KEY (source_id, account_id) REFERENCES app.sources (id, account_id) ON DELETE RESTRICT,
    FOREIGN KEY (root_job_id, account_id) REFERENCES app.jobs (id, account_id) ON DELETE RESTRICT
    DEFERRABLE INITIALLY DEFERRED,
    FOREIGN KEY (current_job_id, account_id) REFERENCES app.jobs (id, account_id) ON DELETE RESTRICT
    DEFERRABLE INITIALLY DEFERRED,
    FOREIGN KEY (requested_by) REFERENCES app.authentication_principals (id) ON DELETE RESTRICT,
    CHECK ((provider_id IS NOT NULL)::integer + (fallback_sha256 IS NOT NULL)::integer = 1),
    CHECK ((fallback_sha256 IS NULL) = (fallback_fingerprint_version IS NULL)),
    CHECK (
        provider_id IS NULL
        OR length(provider_id) BETWEEN 1 AND 4096
    ),
    CHECK (
        fallback_fingerprint_version IS NULL
        OR length(fallback_fingerprint_version) BETWEEN 1 AND 128
    ),
    CHECK (
        fallback_sha256 IS NULL
        OR octet_length(fallback_sha256) = 32
    ),
    CHECK ((state = 'completed') = (completed_at IS NOT NULL))
);

CREATE UNIQUE INDEX workout_deletion_targets_provider_identity_idx ON app.workout_deletion_targets (account_id, source_id, provider_id)
WHERE
    provider_id IS NOT NULL AND state='pending';

CREATE UNIQUE INDEX workout_deletion_targets_fallback_identity_idx ON app.workout_deletion_targets (account_id, source_id, fallback_fingerprint_version, fallback_sha256)
WHERE
    provider_id IS NULL AND state='pending';

CREATE INDEX workout_deletion_targets_current_job_idx ON app.workout_deletion_targets (account_id, current_job_id);

ALTER TABLE app.workouts
ADD COLUMN deletion_requested_at timestamptz;

ALTER TABLE app.workouts
ADD COLUMN deletion_target_id uuid;

ALTER TABLE app.workouts
ADD CONSTRAINT workouts_deletion_target_fk FOREIGN KEY (deletion_target_id, account_id) REFERENCES app.workout_deletion_targets (id, account_id) ON DELETE RESTRICT;

ALTER TABLE app.workouts
ADD CONSTRAINT workouts_deletion_marker_check CHECK ((deletion_requested_at IS NULL) = (deletion_target_id IS NULL));

CREATE TABLE app.workout_deletion_capabilities (
    backend_pid integer NOT NULL,
    transaction_id bigint NOT NULL,
    account_id uuid NOT NULL,
    target_id uuid NOT NULL,
    workout_id uuid NOT NULL,
    job_id uuid NOT NULL,
    worker_id text NOT NULL CHECK (length(worker_id) BETWEEN 1 AND 512),
    lease_token uuid NOT NULL,
    PRIMARY KEY (backend_pid, transaction_id, target_id),
    FOREIGN KEY (target_id, account_id) REFERENCES app.workout_deletion_targets (id, account_id) ON DELETE CASCADE,
    FOREIGN KEY (job_id, account_id) REFERENCES app.jobs (id, account_id) ON DELETE CASCADE
);

ALTER TABLE app.workout_deletion_targets ENABLE ROW LEVEL SECURITY;

ALTER TABLE app.workout_deletion_targets FORCE ROW LEVEL SECURITY;

CREATE POLICY workout_deletion_targets_owner_policy ON app.workout_deletion_targets TO workouts_security_owner USING (TRUE)
WITH
    CHECK (TRUE);

ALTER TABLE app.workout_deletion_capabilities ENABLE ROW LEVEL SECURITY;

ALTER TABLE app.workout_deletion_capabilities FORCE ROW LEVEL SECURITY;

CREATE POLICY workout_deletion_capabilities_owner_policy ON app.workout_deletion_capabilities TO workouts_security_owner USING (TRUE)
WITH
    CHECK (TRUE);

-- The existing account policy remains the tenant boundary. This restrictive
-- API-only policy centrally hides a workout as soon as deletion is requested.
CREATE POLICY workouts_api_not_deleted_policy ON app.workouts AS RESTRICTIVE FOR
SELECT
    TO workouts_api USING (deletion_requested_at IS NULL);

CREATE POLICY workouts_security_owner_policy ON app.workouts TO workouts_security_owner USING (TRUE)
WITH
    CHECK (TRUE);

-- +goose StatementBegin
CREATE FUNCTION app.enforce_workout_deletion_target_lifecycle () RETURNS trigger LANGUAGE plpgsql
SET
    search_path = pg_catalog AS $function$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD.state='pending' AND EXISTS(
            SELECT 1 FROM app.workout_deletion_cancellations request
            JOIN app.workouts workout ON workout.id=OLD.workout_id AND workout.account_id=OLD.account_id
            WHERE request.account_id=OLD.account_id AND request.job_id=OLD.current_job_id
              AND request.restoring_backend=pg_backend_pid() AND request.restoring_transaction=txid_current()
              AND workout.deletion_requested_at IS NULL AND workout.deletion_target_id IS NULL
        ) THEN RETURN OLD; END IF;
        RAISE EXCEPTION 'workout deletion tombstones are persistent' USING ERRCODE = '23514';
    END IF;
    IF (OLD.id, OLD.account_id, OLD.workout_id, OLD.source_id, OLD.provider_id,
        OLD.fallback_fingerprint_version, OLD.fallback_sha256, OLD.root_job_id,
        OLD.requested_by, OLD.requested_at) IS DISTINCT FROM
       (NEW.id, NEW.account_id, NEW.workout_id, NEW.source_id, NEW.provider_id,
        NEW.fallback_fingerprint_version, NEW.fallback_sha256, NEW.root_job_id,
        NEW.requested_by, NEW.requested_at) THEN
        RAISE EXCEPTION 'workout deletion tombstones are immutable' USING ERRCODE = '23514';
    END IF;
    IF OLD.state = 'pending' AND NEW.state = 'completed' AND OLD.completed_at IS NULL AND
       NEW.completed_at IS NOT NULL AND OLD.current_job_id = NEW.current_job_id THEN
        RETURN NEW;
    END IF;
    IF OLD.state = 'pending' AND NEW.state = 'pending' AND OLD.completed_at IS NULL AND
       NEW.completed_at IS NULL AND OLD.current_job_id <> NEW.current_job_id AND EXISTS (
           SELECT 1 FROM app.jobs retry JOIN app.jobs prior
             ON prior.id = retry.retry_of_job_id AND prior.account_id = retry.account_id
            WHERE retry.id = NEW.current_job_id AND retry.account_id = NEW.account_id
              AND retry.kind = 'workout-deletion' AND retry.status = 'queued'
              AND prior.id = OLD.current_job_id AND prior.kind = 'workout-deletion'
              AND prior.status IN ('failed', 'canceled') AND retry.parameters = prior.parameters
       ) THEN
        RETURN NEW;
    END IF;
    RAISE EXCEPTION 'workout deletion tombstones are immutable' USING ERRCODE = '23514';
END;
$function$;

-- +goose StatementEnd

CREATE TRIGGER workout_deletion_targets_immutable
BEFORE UPDATE OR DELETE ON app.workout_deletion_targets FOR EACH ROW
EXECUTE FUNCTION app.enforce_workout_deletion_target_lifecycle ();

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.reject_workout_import_event_mutation () RETURNS trigger LANGUAGE plpgsql
SET
    search_path = pg_catalog,
    app AS $function$
BEGIN
    IF TG_OP = 'DELETE' AND EXISTS (
        SELECT 1 FROM app.workout_deletion_capabilities capability
         WHERE capability.backend_pid = pg_backend_pid()
           AND capability.transaction_id = txid_current()
           AND capability.account_id = OLD.account_id
           AND capability.workout_id = OLD.workout_id
    ) THEN
        RETURN OLD;
    END IF;
    RAISE EXCEPTION 'workout import events are append-only' USING ERRCODE = '23514';
END;
$function$;

-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.require_ingest_write_capability () RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET
    search_path = pg_catalog,
    app AS $function$
DECLARE
    target_account_id uuid;
    target_source_id uuid;
    target_job_id uuid;
    target_record_id uuid;
    target_workout_id uuid;
    capability_exists boolean;
BEGIN
    IF TG_OP='UPDATE' AND TG_TABLE_NAME='workouts' THEN
        IF OLD.deletion_target_id IS NOT NULL AND NEW.deletion_target_id IS NULL AND NEW.deletion_requested_at IS NULL
          AND (to_jsonb(OLD)-ARRAY['deletion_target_id','deletion_requested_at','updated_at'])=
              (to_jsonb(NEW)-ARRAY['deletion_target_id','deletion_requested_at','updated_at'])
          AND EXISTS(SELECT 1 FROM app.workout_deletion_cancellations request
            JOIN app.workout_deletion_targets target ON target.current_job_id=request.job_id AND target.account_id=request.account_id
            WHERE target.id=OLD.deletion_target_id AND target.workout_id=OLD.id AND target.account_id=OLD.account_id AND target.state='pending'
              AND request.restoring_backend=pg_backend_pid() AND request.restoring_transaction=txid_current()) THEN RETURN NEW; END IF;
    END IF;
    IF TG_OP = 'DELETE' AND TG_TABLE_NAME IN ('workouts', 'workout_aggregates', 'workout_route_points', 'workout_import_events') THEN
        target_account_id := OLD.account_id;
        IF TG_TABLE_NAME = 'workouts' THEN target_workout_id := OLD.id; ELSE target_workout_id := OLD.workout_id; END IF;
        IF EXISTS (
            SELECT 1 FROM app.workout_deletion_capabilities capability
             WHERE capability.backend_pid = pg_backend_pid() AND capability.transaction_id = txid_current()
               AND capability.account_id = target_account_id AND capability.workout_id = target_workout_id
        ) THEN RETURN OLD; END IF;
    END IF;
    IF TG_TABLE_NAME = 'workouts' THEN
        -- Only the enqueue function can create the referenced target; API has no marker update grant.
        IF TG_OP = 'UPDATE' AND
           OLD.deletion_requested_at IS NULL AND NEW.deletion_requested_at IS NOT NULL AND
           OLD.deletion_target_id IS NULL AND NEW.deletion_target_id IS NOT NULL AND
           (OLD.id, OLD.account_id, OLD.source_id, OLD.source_file_id, OLD.workout_type_id, OLD.provider_id,
            OLD.fallback_fingerprint_version, OLD.fallback_sha256, OLD.content_sha256, OLD.provider_label,
            OLD.started_at, OLD.ended_at, OLD.start_offset_minutes, OLD.end_offset_minutes, OLD.local_start_date,
            OLD.timezone_name, OLD.timezone_source, OLD.provider_duration, OLD.is_indoor, OLD.location, OLD.created_at) IS NOT DISTINCT FROM
           (NEW.id, NEW.account_id, NEW.source_id, NEW.source_file_id, NEW.workout_type_id, NEW.provider_id,
            NEW.fallback_fingerprint_version, NEW.fallback_sha256, NEW.content_sha256, NEW.provider_label,
            NEW.started_at, NEW.ended_at, NEW.start_offset_minutes, NEW.end_offset_minutes, NEW.local_start_date,
            NEW.timezone_name, NEW.timezone_source, NEW.provider_duration, NEW.is_indoor, NEW.location, NEW.created_at) AND
           EXISTS (SELECT 1 FROM app.workout_deletion_targets target
                    WHERE target.id = NEW.deletion_target_id AND target.account_id = NEW.account_id
                      AND target.workout_id = NEW.id AND target.state = 'pending') THEN
            RETURN NEW;
        END IF;
        IF TG_OP = 'INSERT' AND
           (NEW.deletion_requested_at IS NOT NULL OR NEW.deletion_target_id IS NOT NULL) THEN
            RAISE EXCEPTION 'workout deletion markers require the enqueue function' USING ERRCODE = '42501';
        END IF;
        IF TG_OP = 'UPDATE' AND
           (OLD.deletion_requested_at, OLD.deletion_target_id) IS DISTINCT FROM
           (NEW.deletion_requested_at, NEW.deletion_target_id) THEN
            RAISE EXCEPTION 'workout deletion markers require the enqueue function' USING ERRCODE = '42501';
        END IF;
    END IF;

    IF TG_OP = 'DELETE' THEN
        IF TG_TABLE_NAME = 'source_files' THEN
            target_account_id := OLD.account_id; target_source_id := OLD.source_id; target_job_id := OLD.job_id;
        ELSIF TG_TABLE_NAME = 'workout_types' THEN
            target_account_id := OLD.account_id;
        ELSIF TG_TABLE_NAME = 'workouts' THEN
            target_account_id := OLD.account_id; target_source_id := OLD.source_id; target_record_id := OLD.source_file_id;
        ELSIF TG_TABLE_NAME IN ('workout_aggregates', 'workout_route_points') THEN
            target_account_id := OLD.account_id; target_record_id := OLD.workout_id;
        ELSIF TG_TABLE_NAME = 'workout_import_events' THEN
            target_account_id := OLD.account_id; target_source_id := OLD.source_id; target_job_id := OLD.job_id;
        ELSE
            RAISE EXCEPTION 'unsupported ingest capability trigger table %', TG_TABLE_NAME USING ERRCODE = '55000';
        END IF;
    ELSE
        IF TG_TABLE_NAME = 'source_files' THEN
            target_account_id := NEW.account_id; target_source_id := NEW.source_id; target_job_id := NEW.job_id;
        ELSIF TG_TABLE_NAME = 'workout_types' THEN
            target_account_id := NEW.account_id;
        ELSIF TG_TABLE_NAME = 'workouts' THEN
            target_account_id := NEW.account_id; target_source_id := NEW.source_id; target_record_id := NEW.source_file_id;
        ELSIF TG_TABLE_NAME IN ('workout_aggregates', 'workout_route_points') THEN
            target_account_id := NEW.account_id; target_record_id := NEW.workout_id;
        ELSIF TG_TABLE_NAME = 'workout_import_events' THEN
            target_account_id := NEW.account_id; target_source_id := NEW.source_id; target_job_id := NEW.job_id;
        ELSE
            RAISE EXCEPTION 'unsupported ingest capability trigger table %', TG_TABLE_NAME USING ERRCODE = '55000';
        END IF;
    END IF;
    IF TG_TABLE_NAME = 'workouts' THEN
        SELECT file.job_id INTO target_job_id FROM app.source_files file
         WHERE file.id = target_record_id AND file.account_id = target_account_id AND file.source_id = target_source_id;
    ELSIF TG_TABLE_NAME IN ('workout_aggregates', 'workout_route_points') THEN
        SELECT workout.source_id, file.job_id INTO target_source_id, target_job_id
          FROM app.workouts workout JOIN app.source_files file ON file.id = workout.source_file_id
           AND file.account_id = workout.account_id AND file.source_id = workout.source_id
         WHERE workout.id = target_record_id AND workout.account_id = target_account_id;
    END IF;
    SELECT EXISTS (SELECT 1 FROM app.ingest_write_capabilities capability
        WHERE capability.backend_pid = pg_backend_pid() AND capability.transaction_id = txid_current()
          AND capability.account_id = target_account_id
          AND (target_source_id IS NULL OR capability.source_id = target_source_id)
          AND (target_job_id IS NULL OR capability.job_id = target_job_id)) INTO capability_exists;
    IF NOT capability_exists THEN
        RAISE EXCEPTION 'ingest domain write requires a live transaction fence' USING ERRCODE = '42501';
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END;
$function$;

-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.enqueue_workout_deletion (target_workout_id uuid, requester_id uuid) RETURNS TABLE (job_id uuid, reused boolean, target_count integer) LANGUAGE plpgsql SECURITY DEFINER
SET
    search_path = pg_catalog,
    app AS $function$
DECLARE
    target_account uuid := app.current_account_id();
    target_source uuid;
    workout_row record;
    new_target_id uuid := gen_random_uuid();
    new_job_id uuid := gen_random_uuid();
BEGIN
    IF target_account IS NULL OR requester_id IS NULL THEN
        RAISE EXCEPTION 'active account requester is required' USING ERRCODE = '42501';
    END IF;
    PERFORM 1 FROM app.accounts account WHERE account.id = target_account AND account.state = 'active' FOR UPDATE;
    IF NOT FOUND OR NOT EXISTS (
        SELECT 1 FROM app.users account_user
        JOIN app.authentication_principals principal ON principal.id = account_user.principal_id
        WHERE account_user.account_id = target_account AND account_user.principal_id = requester_id
          AND principal.disabled_at IS NULL
    ) THEN RAISE EXCEPTION 'active account requester is required' USING ERRCODE = '42501'; END IF;

    SELECT workout.source_id INTO target_source FROM app.workouts workout
     WHERE workout.id = target_workout_id AND workout.account_id = target_account;
    IF NOT FOUND THEN
        SELECT target.current_job_id INTO job_id FROM app.workout_deletion_targets target
         WHERE target.account_id = target_account AND target.workout_id = target_workout_id;
        IF FOUND THEN reused := true; target_count := 1; RETURN NEXT; END IF;
        RETURN;
    END IF;
    PERFORM 1 FROM app.sources source WHERE source.id = target_source AND source.account_id = target_account FOR UPDATE;
    IF NOT FOUND THEN RETURN; END IF;
    SELECT workout.id, workout.source_id, workout.provider_id, workout.fallback_fingerprint_version,
           workout.fallback_sha256, workout.deletion_target_id
      INTO workout_row FROM app.workouts workout
     WHERE workout.id = target_workout_id AND workout.account_id = target_account AND workout.source_id = target_source FOR UPDATE;
    IF NOT FOUND THEN RETURN; END IF;
    IF workout_row.deletion_target_id IS NOT NULL THEN
        SELECT target.current_job_id INTO job_id FROM app.workout_deletion_targets target
         WHERE target.id = workout_row.deletion_target_id AND target.account_id = target_account;
        reused := true; target_count := 1; RETURN NEXT; RETURN;
    END IF;
    PERFORM 1 FROM app.workout_deletion_targets target
      WHERE target.account_id = target_account AND target.source_id = target_source AND target.state='pending' AND
       ((workout_row.provider_id IS NOT NULL AND target.provider_id = workout_row.provider_id) OR
        (workout_row.provider_id IS NULL AND target.provider_id IS NULL AND
         target.fallback_fingerprint_version = workout_row.fallback_fingerprint_version AND
         target.fallback_sha256 = workout_row.fallback_sha256));
    IF FOUND THEN RAISE EXCEPTION 'workout identity already has a deletion tombstone' USING ERRCODE = '23505'; END IF;

    INSERT INTO app.workout_deletion_targets(id, account_id, workout_id, source_id, provider_id,
        fallback_fingerprint_version, fallback_sha256, root_job_id, current_job_id, requested_by)
    VALUES(new_target_id, target_account, target_workout_id, target_source, workout_row.provider_id,
        workout_row.fallback_fingerprint_version, workout_row.fallback_sha256, new_job_id, new_job_id, requester_id);
    INSERT INTO app.jobs(id, account_id, kind, priority, parameters, progress_total, coalescing_version, coalescing_scope, coalescing_key)
    VALUES(new_job_id, target_account, 'workout-deletion', 100,
        jsonb_build_object('targetType', 'individual', 'workoutId', upper(replace(target_workout_id::text, '-', ''))), 1, 1,
        'workout-deletion-individual/v1', pg_catalog.sha256(pg_catalog.convert_to(target_workout_id::text, 'UTF8')));
    UPDATE app.workouts workout SET deletion_requested_at = transaction_timestamp(), deletion_target_id = new_target_id
     WHERE workout.id = target_workout_id AND workout.account_id = target_account;
    job_id := new_job_id; reused := false; target_count := 1; RETURN NEXT;
END;
$function$;

-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.enqueue_workout_range_deletion (start_date date, end_date date, requester_id uuid) RETURNS TABLE (job_id uuid, reused boolean, target_count integer) LANGUAGE plpgsql SECURITY DEFINER
SET
    search_path = pg_catalog,
    app AS $function$
DECLARE
    target_account uuid := app.current_account_id();
    new_job_id uuid := gen_random_uuid();
    job_parameters jsonb;
    range_key bytea;
    workout_row record;
    new_target_id uuid;
    visible_count integer;
BEGIN
    IF target_account IS NULL OR requester_id IS NULL OR start_date IS NULL OR end_date IS NULL OR
       NOT isfinite(start_date) OR NOT isfinite(end_date) OR
       start_date NOT BETWEEN date '0001-01-01' AND date '9999-12-31' OR
       end_date NOT BETWEEN date '0001-01-01' AND date '9999-12-31' OR start_date > end_date THEN
        RAISE EXCEPTION 'valid inclusive workout deletion dates are required' USING ERRCODE = '22023';
    END IF;
    PERFORM 1 FROM app.accounts account WHERE account.id = target_account AND account.state = 'active' FOR UPDATE;
    IF NOT FOUND OR NOT EXISTS (
        SELECT 1 FROM app.users account_user
        JOIN app.authentication_principals principal ON principal.id = account_user.principal_id
        WHERE account_user.account_id = target_account AND account_user.principal_id = requester_id
          AND principal.disabled_at IS NULL
    ) THEN RAISE EXCEPTION 'active account requester is required' USING ERRCODE = '42501'; END IF;
    job_parameters := jsonb_build_object('targetType', 'range', 'startDate', to_char(start_date, 'YYYY-MM-DD'),
        'endDate', to_char(end_date, 'YYYY-MM-DD'));
    range_key := pg_catalog.sha256(pg_catalog.convert_to(
        to_char(start_date, 'YYYY-MM-DD') || '/' || to_char(end_date, 'YYYY-MM-DD'), 'UTF8'));

    -- Ingest fences the source before writing workouts, so these locks freeze the captured set.
    PERFORM 1 FROM app.sources source WHERE source.account_id = target_account
      ORDER BY source.id FOR UPDATE;
    PERFORM 1 FROM app.workouts workout WHERE workout.account_id = target_account
      AND workout.deletion_requested_at IS NULL AND workout.local_start_date BETWEEN start_date AND end_date
      ORDER BY workout.id FOR UPDATE;
    SELECT count( * )::integer INTO visible_count FROM app.workouts workout
     WHERE workout.account_id = target_account AND workout.deletion_requested_at IS NULL
       AND workout.local_start_date BETWEEN start_date AND end_date;
    IF visible_count = 0 THEN
        SELECT job.id, count( * )::integer INTO job_id, target_count
          FROM app.jobs job JOIN app.workout_deletion_targets target
            ON target.current_job_id = job.id AND target.account_id = job.account_id
         WHERE job.account_id = target_account AND job.kind = 'workout-deletion' AND job.parameters = job_parameters
         GROUP BY job.id, job.created_at ORDER BY job.created_at DESC LIMIT 1;
        IF FOUND THEN reused := true; RETURN NEXT; END IF;
        RETURN;
    END IF;
    IF EXISTS (SELECT 1 FROM app.jobs job WHERE job.account_id = target_account AND job.kind = 'workout-deletion'
        AND job.parameters = job_parameters AND job.status IN ('queued', 'running')) THEN
        RAISE EXCEPTION 'workout range deletion changed while an exact request is active' USING ERRCODE = '40001';
    END IF;
    FOR workout_row IN SELECT workout.id, workout.source_id, workout.provider_id,
        workout.fallback_fingerprint_version, workout.fallback_sha256 FROM app.workouts workout
        WHERE workout.account_id = target_account AND workout.deletion_requested_at IS NULL
          AND workout.local_start_date BETWEEN start_date AND end_date ORDER BY workout.id LOOP
        new_target_id := gen_random_uuid();
        INSERT INTO app.workout_deletion_targets(id, account_id, workout_id, source_id, provider_id,
            fallback_fingerprint_version, fallback_sha256, root_job_id, current_job_id, requested_by)
        VALUES(new_target_id, target_account, workout_row.id, workout_row.source_id, workout_row.provider_id,
            workout_row.fallback_fingerprint_version, workout_row.fallback_sha256, new_job_id, new_job_id, requester_id);
        UPDATE app.workouts workout SET deletion_requested_at = transaction_timestamp(), deletion_target_id = new_target_id
         WHERE workout.id = workout_row.id AND workout.account_id = target_account;
    END LOOP;
    INSERT INTO app.jobs(id, account_id, kind, priority, parameters, progress_total, coalescing_version, coalescing_scope, coalescing_key)
    VALUES(new_job_id, target_account, 'workout-deletion', 100, job_parameters, visible_count, 1,
        'workout-deletion-range/v1', range_key);
    job_id := new_job_id; reused := false; target_count := visible_count; RETURN NEXT;
END;
$function$;

-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.retry_workout_deletion (prior_job_id uuid, requester_id uuid, max_ordinal integer) RETURNS TABLE (job_id uuid, target_count integer) LANGUAGE plpgsql SECURITY DEFINER
SET
    search_path = pg_catalog,
    app AS $function$
DECLARE
    target_account uuid := app.current_account_id();
    prior_job record;
    new_job_id uuid := gen_random_uuid();
    retry_depth integer;
BEGIN
    IF target_account IS NULL OR requester_id IS NULL OR max_ordinal IS NULL OR max_ordinal NOT BETWEEN 1 AND 100 THEN
        RAISE EXCEPTION 'active account requester and valid retry ordinal are required' USING ERRCODE = '42501';
    END IF;
    PERFORM 1 FROM app.accounts account WHERE account.id = target_account AND account.state = 'active' FOR UPDATE;
    IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM app.users account_user
        JOIN app.authentication_principals principal ON principal.id = account_user.principal_id
        WHERE account_user.account_id = target_account AND account_user.principal_id = requester_id
          AND principal.disabled_at IS NULL) THEN
        RAISE EXCEPTION 'active account requester and valid retry ordinal are required' USING ERRCODE = '42501';
    END IF;
    PERFORM 1 FROM app.workout_deletion_targets target
     WHERE target.account_id = target_account AND target.current_job_id = prior_job_id AND target.state = 'pending'
     ORDER BY target.id FOR UPDATE;
    GET DIAGNOSTICS target_count = ROW_COUNT;
    IF target_count = 0 THEN RETURN; END IF;
    SELECT job. * INTO prior_job FROM app.jobs job WHERE job.id = prior_job_id AND job.account_id = target_account
      AND job.kind = 'workout-deletion' AND job.status IN ('failed', 'canceled') FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'workout deletion retry requires a terminal current job' USING ERRCODE = '55000'; END IF;
    WITH RECURSIVE lineage AS (
        SELECT job.id, job.retry_of_job_id, 0 AS ordinal FROM app.jobs job WHERE job.id = prior_job_id
        UNION ALL
        SELECT prior.id, prior.retry_of_job_id, lineage.ordinal + 1 FROM lineage
        JOIN app.jobs prior ON prior.id = lineage.retry_of_job_id AND prior.account_id = target_account
        WHERE lineage.ordinal < 100
    ) SELECT max(ordinal) INTO retry_depth FROM lineage;
    IF retry_depth >= max_ordinal THEN
        RAISE EXCEPTION 'workout deletion retry limit reached' USING ERRCODE = '54001';
    END IF;
    INSERT INTO app.jobs(id, account_id, kind, priority, parameters, progress_total, coalescing_version,
        coalescing_scope, coalescing_key, retry_of_job_id)
    VALUES(new_job_id, target_account, 'workout-deletion', 100, prior_job.parameters, target_count,
        prior_job.coalescing_version, prior_job.coalescing_scope, prior_job.coalescing_key, prior_job_id);
    UPDATE app.workout_deletion_targets target SET current_job_id = new_job_id
     WHERE target.account_id = target_account AND target.current_job_id = prior_job_id AND target.state = 'pending';
    job_id := new_job_id; RETURN NEXT;
END;
$function$;

-- +goose StatementEnd

-- This is intentionally separate from every schema-7 claim signature.
-- +goose StatementBegin
CREATE FUNCTION app.claim_next_workout_deletion (claiming_worker text, new_lease_token uuid, lease_duration interval, runtime_version integer) RETURNS TABLE (job_id uuid, account_id uuid, kind text) LANGUAGE plpgsql SECURITY DEFINER
SET
    search_path = pg_catalog,
    app AS $function$
DECLARE
    candidate record;
    candidate_status text;
    attempted uuid[] := ARRAY[]::uuid[];
    expected_count integer;
    locked_count integer;
BEGIN
    IF runtime_version < 8 THEN RAISE EXCEPTION 'worker runtime version 8 or newer is required' USING ERRCODE = '55000'; END IF;
    IF claiming_worker = '' OR new_lease_token IS NULL OR lease_duration <= interval '0 seconds' THEN
        RAISE EXCEPTION 'invalid deletion claim arguments' USING ERRCODE = '22023';
    END IF;
    LOOP
        SELECT job.id AS job_id, job.account_id
          INTO candidate FROM app.jobs job
         WHERE job.kind = 'workout-deletion' AND EXISTS (
               SELECT 1 FROM app.workout_deletion_targets target
                WHERE target.current_job_id = job.id AND target.account_id = job.account_id)
           AND ((job.status = 'queued' AND job.cancel_requested_at IS NULL) OR
                (job.status = 'running' AND job.lease_expires_at < transaction_timestamp()))
            AND NOT (job.id = ANY(attempted))
            AND NOT EXISTS(SELECT 1 FROM app.workout_deletion_cancellations request WHERE request.job_id=job.id
              AND request.account_id=job.account_id AND request.expires_at>clock_timestamp())
         ORDER BY job.priority DESC, job.created_at, job.id LIMIT 1;
        IF NOT FOUND THEN RETURN; END IF;
        attempted := array_append(attempted, candidate.job_id);
        PERFORM set_config('app.account_id', candidate.account_id::text, true);
        SELECT count(DISTINCT target.source_id)::integer INTO expected_count
          FROM app.workout_deletion_targets target WHERE target.account_id = candidate.account_id
           AND target.current_job_id = candidate.job_id;
        SELECT count( * )::integer INTO locked_count FROM (
            SELECT source.id FROM app.sources source WHERE source.account_id = candidate.account_id AND EXISTS (
                SELECT 1 FROM app.workout_deletion_targets target WHERE target.account_id = candidate.account_id
                  AND target.current_job_id = candidate.job_id AND target.source_id = source.id)
             ORDER BY source.id FOR UPDATE OF source SKIP LOCKED) locked_sources;
        IF locked_count <> expected_count THEN CONTINUE; END IF;

        SELECT count( * )::integer INTO expected_count FROM app.workouts workout WHERE workout.account_id = candidate.account_id
          AND EXISTS (SELECT 1 FROM app.workout_deletion_targets target WHERE target.account_id = candidate.account_id
              AND target.current_job_id = candidate.job_id AND target.workout_id = workout.id);
        SELECT count( * )::integer INTO locked_count FROM (
            SELECT workout.id FROM app.workouts workout WHERE workout.account_id = candidate.account_id AND EXISTS (
                SELECT 1 FROM app.workout_deletion_targets target WHERE target.account_id = candidate.account_id
                  AND target.current_job_id = candidate.job_id AND target.workout_id = workout.id)
             ORDER BY workout.id FOR UPDATE OF workout SKIP LOCKED) locked_workouts;
        IF locked_count <> expected_count THEN CONTINUE; END IF;

        SELECT count( * )::integer INTO expected_count FROM app.workout_deletion_targets target
         WHERE target.account_id = candidate.account_id AND target.current_job_id = candidate.job_id;
        SELECT count( * )::integer INTO locked_count FROM (
            SELECT target.id FROM app.workout_deletion_targets target
             WHERE target.account_id = candidate.account_id AND target.current_job_id = candidate.job_id
             ORDER BY target.id FOR UPDATE OF target SKIP LOCKED) locked_targets;
        IF locked_count <> expected_count OR locked_count = 0 THEN CONTINUE; END IF;
        SELECT job.status INTO candidate_status FROM app.jobs job
         WHERE job.id = candidate.job_id AND job.account_id = candidate.account_id AND job.kind = 'workout-deletion'
           AND ((job.status = 'queued' AND job.cancel_requested_at IS NULL) OR
                (job.status = 'running' AND job.lease_expires_at < transaction_timestamp()))
         FOR UPDATE SKIP LOCKED;
        IF NOT FOUND THEN CONTINUE; END IF;
        IF candidate_status = 'running' AND NOT app.recover_expired_job(candidate.job_id) THEN CONTINUE; END IF;
        IF app.claim_job(candidate.job_id, claiming_worker, new_lease_token, lease_duration) THEN
            job_id := candidate.job_id; account_id := candidate.account_id; kind := 'workout-deletion'; RETURN NEXT; RETURN;
        END IF;
    END LOOP;
END;
$function$;

-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.fence_workout_deletion (target_job_id uuid, claiming_worker text, current_lease_token uuid) RETURNS TABLE (target_id uuid, workout_id uuid, target_state text) LANGUAGE plpgsql SECURITY DEFINER
SET
    search_path = pg_catalog,
    app AS $function$
DECLARE
    target_account uuid := app.current_account_id();
    expected_count integer;
    capability_count integer;
BEGIN
    IF claiming_worker = '' OR current_lease_token IS NULL THEN
        RAISE EXCEPTION 'invalid deletion fence arguments' USING ERRCODE = '22023';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('workout-deletion:'||target_job_id::text,0));
    IF EXISTS(SELECT 1 FROM app.workout_deletion_cancellations request WHERE request.job_id=target_job_id
        AND request.account_id=target_account AND request.expires_at>clock_timestamp()) THEN RETURN; END IF;
    SELECT count( * )::integer INTO expected_count FROM app.workout_deletion_targets target
     WHERE target.current_job_id = target_job_id AND target.account_id = target_account;
    IF expected_count = 0 THEN RETURN; END IF;
    PERFORM 1 FROM app.sources source WHERE source.account_id = target_account AND EXISTS (
        SELECT 1 FROM app.workout_deletion_targets target WHERE target.account_id = target_account
          AND target.current_job_id = target_job_id AND target.source_id = source.id)
      ORDER BY source.id FOR UPDATE;
    PERFORM 1 FROM app.workouts workout WHERE workout.account_id = target_account AND EXISTS (
        SELECT 1 FROM app.workout_deletion_targets target WHERE target.account_id = target_account
          AND target.current_job_id = target_job_id AND target.workout_id = workout.id)
      ORDER BY workout.id FOR UPDATE;
    PERFORM 1 FROM app.workout_deletion_targets target WHERE target.account_id = target_account
      AND target.current_job_id = target_job_id ORDER BY target.id FOR UPDATE;
    PERFORM 1 FROM app.jobs job WHERE job.id = target_job_id AND job.account_id = target_account
      AND job.kind = 'workout-deletion' AND job.status = 'running' AND job.cancel_requested_at IS NULL
      AND job.worker_id = claiming_worker AND job.lease_token = current_lease_token
      AND job.lease_expires_at >= clock_timestamp() FOR UPDATE;
    IF NOT FOUND THEN RETURN; END IF;
    INSERT INTO app.workout_deletion_capabilities
        (backend_pid, transaction_id, account_id, target_id, workout_id, job_id, worker_id, lease_token)
    SELECT pg_backend_pid(), txid_current(), target.account_id, target.id, target.workout_id, target_job_id,
        claiming_worker, current_lease_token FROM app.workout_deletion_targets target
     WHERE target.account_id = target_account AND target.current_job_id = target_job_id ORDER BY target.id
    ON CONFLICT ON CONSTRAINT workout_deletion_capabilities_pkey DO NOTHING;
    SELECT count( * )::integer INTO capability_count FROM app.workout_deletion_capabilities capability
     WHERE capability.backend_pid = pg_backend_pid() AND capability.transaction_id = txid_current()
       AND capability.account_id = target_account AND capability.job_id = target_job_id
       AND capability.worker_id = claiming_worker AND capability.lease_token = current_lease_token;
    IF capability_count <> expected_count OR EXISTS (
        SELECT 1 FROM app.workout_deletion_capabilities capability
         WHERE capability.backend_pid = pg_backend_pid() AND capability.transaction_id = txid_current()
           AND capability.job_id <> target_job_id) THEN
        RAISE EXCEPTION 'transaction already fenced for another deletion' USING ERRCODE = '25001';
    END IF;
    RETURN QUERY SELECT target.id, target.workout_id, target.state FROM app.workout_deletion_targets target
     WHERE target.account_id = target_account AND target.current_job_id = target_job_id ORDER BY target.id;
END;
$function$;

-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.clear_workout_deletion_capability () RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET
    search_path = pg_catalog,
    app AS $function$
BEGIN
    IF NEW.backend_pid <> pg_backend_pid() OR NEW.transaction_id <> txid_current() THEN
        RAISE EXCEPTION 'deletion capability transaction changed before commit' USING ERRCODE = '40001';
    END IF;
    PERFORM 1 FROM app.workout_deletion_targets target
     WHERE target.id = NEW.target_id AND target.account_id = NEW.account_id
       AND target.workout_id = NEW.workout_id AND target.current_job_id = NEW.job_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'deletion target changed before commit' USING ERRCODE = '40001'; END IF;
    PERFORM 1 FROM app.jobs job WHERE job.id = NEW.job_id AND job.account_id = NEW.account_id
      AND job.kind = 'workout-deletion' AND job.status = 'running' AND job.worker_id = NEW.worker_id
      AND job.lease_token = NEW.lease_token FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'deletion lease ownership changed before commit' USING ERRCODE = '40001'; END IF;
    DELETE FROM app.workout_deletion_capabilities capability
     WHERE capability.backend_pid = NEW.backend_pid AND capability.transaction_id = NEW.transaction_id
       AND capability.target_id = NEW.target_id;
    RETURN NULL;
END;
$function$;

-- +goose StatementEnd

CREATE CONSTRAINT TRIGGER workout_deletion_capability_cleanup
AFTER INSERT ON app.workout_deletion_capabilities
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
EXECUTE FUNCTION app.clear_workout_deletion_capability ();

-- +goose StatementBegin
CREATE FUNCTION app.purge_workout_deletion (target_job_id uuid, claiming_worker text, current_lease_token uuid) RETURNS TABLE (targets_completed integer, total_completed integer) LANGUAGE plpgsql SECURITY DEFINER
SET
    search_path = pg_catalog,
    app AS $function$
DECLARE
    target_account uuid := app.current_account_id();
    expected_count integer;
    capability_count integer;
BEGIN
    PERFORM 1 FROM app.jobs job WHERE job.id = target_job_id AND job.account_id = target_account
      AND job.kind = 'workout-deletion' AND job.status = 'running' AND job.cancel_requested_at IS NULL
      AND job.worker_id = claiming_worker AND job.lease_token = current_lease_token
      AND job.lease_expires_at >= clock_timestamp() FOR UPDATE;
    IF NOT FOUND THEN RETURN; END IF;
    SELECT count( * )::integer INTO expected_count FROM app.workout_deletion_targets target
     WHERE target.account_id = target_account AND target.current_job_id = target_job_id;
    SELECT count( * )::integer INTO capability_count FROM app.workout_deletion_capabilities capability
     JOIN app.workout_deletion_targets target ON target.id = capability.target_id
       AND target.account_id = capability.account_id AND target.workout_id = capability.workout_id
     WHERE capability.backend_pid = pg_backend_pid() AND capability.transaction_id = txid_current()
       AND capability.account_id = target_account AND capability.job_id = target_job_id
       AND capability.worker_id = claiming_worker AND capability.lease_token = current_lease_token
       AND target.current_job_id = target_job_id;
    IF expected_count = 0 OR capability_count <> expected_count THEN RETURN; END IF;
    DELETE FROM app.workout_import_events event USING app.workout_deletion_targets target
     WHERE target.account_id = target_account AND target.current_job_id = target_job_id AND target.state = 'pending'
       AND event.account_id = target.account_id AND event.workout_id = target.workout_id;
    DELETE FROM app.workouts workout USING app.workout_deletion_targets target
     WHERE target.account_id = target_account AND target.current_job_id = target_job_id AND target.state = 'pending'
       AND workout.account_id = target.account_id AND workout.id = target.workout_id
       AND workout.deletion_target_id = target.id;
    UPDATE app.workout_deletion_targets target SET state = 'completed', completed_at = transaction_timestamp()
     WHERE target.account_id = target_account AND target.current_job_id = target_job_id AND target.state = 'pending';
    GET DIAGNOSTICS targets_completed = ROW_COUNT;
    SELECT count( * )::integer INTO total_completed FROM app.workout_deletion_targets target
     WHERE target.account_id = target_account AND target.current_job_id = target_job_id AND target.state = 'completed';
    UPDATE app.jobs job SET progress_current = total_completed
     WHERE job.id = target_job_id AND job.account_id = target_account;
    RETURN NEXT;
END;
$function$;

-- +goose StatementEnd

-- +goose StatementBegin
-- Bounded workout deletion.
CREATE FUNCTION app.purge_workout_deletion(target_job_id uuid,claiming_worker text,current_lease_token uuid,max_targets integer)
RETURNS TABLE(targets_completed integer,total_completed integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,app AS $batch$
DECLARE target_account uuid:=app.current_account_id();expected_count integer;capability_count integer;targets uuid[];through_date date;scope_total integer;
BEGIN
    IF max_targets IS NULL OR max_targets NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'invalid deletion batch size' USING ERRCODE='22023';END IF;
    PERFORM 1 FROM app.jobs WHERE id=target_job_id AND account_id=target_account AND kind='workout-deletion'
      AND status='running' AND cancel_requested_at IS NULL AND worker_id=claiming_worker AND lease_token=current_lease_token
      AND lease_expires_at>=clock_timestamp()FOR UPDATE;
    IF NOT FOUND THEN RETURN;END IF;
    SELECT count(*)INTO expected_count FROM app.workout_deletion_targets WHERE account_id=target_account AND current_job_id=target_job_id;
    SELECT count(*)INTO capability_count FROM app.workout_deletion_capabilities capability
      JOIN app.workout_deletion_targets target ON target.id=capability.target_id AND target.account_id=capability.account_id AND target.workout_id=capability.workout_id
      WHERE capability.backend_pid=pg_backend_pid()AND capability.transaction_id=txid_current()
        AND capability.account_id=target_account AND capability.job_id=target_job_id AND capability.worker_id=claiming_worker
        AND capability.lease_token=current_lease_token AND target.current_job_id=target_job_id;
    IF expected_count=0 OR capability_count<>expected_count THEN RETURN;END IF;
    -- Choose the oldest workout dates, not import timestamps or randomly assigned target IDs.
    SELECT array_agg(id)INTO targets FROM(
      SELECT target.id FROM app.workout_deletion_targets target
      LEFT JOIN app.workouts workout ON workout.id=target.workout_id AND workout.account_id=target.account_id
      WHERE target.account_id=target_account AND target.current_job_id=target_job_id AND target.state='pending'
      ORDER BY workout.local_start_date ASC NULLS LAST,workout.started_at ASC NULLS LAST,target.workout_id,target.id
      LIMIT max_targets)selected;
    SELECT CASE WHEN count(workout.id)=cardinality(targets)AND count(workout.local_start_date)=cardinality(targets)
      THEN max(workout.local_start_date)END INTO through_date FROM app.workouts workout
      JOIN app.workout_deletion_targets target ON target.workout_id=workout.id AND target.account_id=workout.account_id
      WHERE target.account_id=target_account AND target.id=ANY(targets)AND target.current_job_id=target_job_id;
    DELETE FROM app.workout_import_events event USING app.workout_deletion_targets target
      WHERE target.account_id=target_account AND target.id=ANY(targets)AND target.current_job_id=target_job_id AND target.state='pending'
        AND event.account_id=target.account_id AND event.workout_id=target.workout_id;
    DELETE FROM app.workouts workout USING app.workout_deletion_targets target
      WHERE target.account_id=target_account AND target.id=ANY(targets)AND target.current_job_id=target_job_id AND target.state='pending'
        AND workout.account_id=target.account_id AND workout.id=target.workout_id AND workout.deletion_target_id=target.id;
    UPDATE app.workout_deletion_targets SET state='completed',completed_at=transaction_timestamp()
      WHERE account_id=target_account AND id=ANY(targets)AND current_job_id=target_job_id AND state='pending';
    GET DIAGNOSTICS targets_completed=ROW_COUNT;
    SELECT count(*)INTO total_completed FROM app.workout_deletion_targets WHERE account_id=target_account AND current_job_id=target_job_id AND state='completed';
    UPDATE app.jobs SET progress_current=total_completed WHERE id=target_job_id AND account_id=target_account;
    IF targets_completed>0 THEN
      SELECT progress_total INTO scope_total FROM app.jobs WHERE id=target_job_id AND account_id=target_account;
      INSERT INTO app.job_logs(account_id,job_id,severity,code,redacted_message,fields)
        VALUES(target_account,target_job_id,'info','workout-deletion-batch',
          format('Deleted %s %s; %s of %s deleted.',targets_completed,CASE WHEN targets_completed=1 THEN 'workout' ELSE 'workouts'END,total_completed,scope_total),
          jsonb_build_object('count',targets_completed,'current',total_completed,'total',scope_total,'throughDate',to_char(through_date,'YYYY-MM-DD')));
    END IF;
    RETURN NEXT;
END;$batch$;
-- +goose StatementEnd
GRANT CREATE ON SCHEMA app TO workouts_security_owner;
ALTER FUNCTION app.purge_workout_deletion(uuid,text,uuid,integer) OWNER TO workouts_security_owner;
REVOKE CREATE ON SCHEMA app FROM workouts_security_owner;
REVOKE ALL ON FUNCTION app.purge_workout_deletion(uuid,text,uuid,integer)FROM PUBLIC,workouts_api,workouts_worker,workouts_coverage_worker,workouts_tiles;
GRANT EXECUTE ON FUNCTION app.purge_workout_deletion(uuid,text,uuid,integer)TO workouts_worker;
-- End bounded workout deletion.

-- Workout deletion cancellation.
-- No job/account FKs: publishing intent must not wait for locks held by a purge batch.
-- Owner validation, job-delete cleanup and the account-purge inventory govern its lifetime.
CREATE TABLE app.workout_deletion_cancellations(
    request_token uuid PRIMARY KEY,
    job_id uuid NOT NULL,
    account_id uuid NOT NULL,
    requested_by uuid NOT NULL,
    requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    expires_at timestamptz NOT NULL DEFAULT clock_timestamp()+interval '90 seconds',
    restoring_backend integer,
    restoring_transaction bigint,
    CHECK((restoring_backend IS NULL)=(restoring_transaction IS NULL))
);
CREATE INDEX workout_deletion_cancellations_job ON app.workout_deletion_cancellations(account_id,job_id);
ALTER TABLE app.workout_deletion_cancellations ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.workout_deletion_cancellations FORCE ROW LEVEL SECURITY;
CREATE POLICY workout_deletion_cancellations_owner ON app.workout_deletion_cancellations
    TO workouts_security_owner USING(true)WITH CHECK(true);
-- +goose StatementBegin
DO $active_guard$ BEGIN
    IF EXISTS(SELECT 1 FROM app.schema_metadata WHERE schema_version>=32)THEN
      CREATE TRIGGER account_active_api_write BEFORE INSERT OR UPDATE ON app.workout_deletion_cancellations
        FOR EACH ROW EXECUTE FUNCTION app.require_active_api_account();
    END IF;
END;$active_guard$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.read_owned_workout_deletion_cancellation(target_job uuid)RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
    SELECT min(request.requested_at)FROM app.workout_deletion_cancellations request
    JOIN app.jobs job ON job.id=request.job_id AND job.account_id=request.account_id
    WHERE request.account_id=app.current_account_id()AND request.job_id=target_job
      AND request.expires_at>clock_timestamp()AND job.kind='workout-deletion'AND job.status='running'
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.request_owned_workout_deletion_cancellation(target_job uuid,requester uuid,token uuid)RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
DECLARE state text;owner_account uuid:=app.current_account_id();
BEGIN
    IF token IS NULL THEN RETURN false;END IF;
    SELECT job.status INTO state FROM app.jobs job
      JOIN app.accounts account ON account.id=job.account_id AND account.state='active'
      JOIN app.users owner ON owner.account_id=job.account_id AND owner.principal_id=requester
      JOIN app.authentication_principals principal ON principal.id=requester AND principal.disabled_at IS NULL
      WHERE job.id=target_job AND job.account_id=owner_account AND job.kind='workout-deletion';
    IF state IN('succeeded','canceled')THEN RETURN true;END IF;
    IF state IS DISTINCT FROM 'running'THEN RETURN false;END IF;
    INSERT INTO app.workout_deletion_cancellations(request_token,job_id,account_id,requested_by)
      VALUES(token,target_job,owner_account,requester)ON CONFLICT(request_token)DO NOTHING;
    RETURN EXISTS(SELECT 1 FROM app.workout_deletion_cancellations request WHERE request.request_token=token
      AND request.job_id=target_job AND request.account_id=owner_account AND request.requested_by=requester);
END;$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.abort_owned_workout_deletion_cancellation(target_job uuid,requester uuid,token uuid)RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
    DELETE FROM app.workout_deletion_cancellations WHERE job_id=target_job AND account_id=app.current_account_id()
      AND requested_by=requester AND request_token=token
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.finish_owned_workout_deletion_cancellation(target_job uuid,requester uuid,token uuid)RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
DECLARE owner_account uuid:=app.current_account_id();job_row app.jobs%ROWTYPE;pending integer;restored integer;request_time timestamptz;
BEGIN
    IF NOT EXISTS(SELECT 1 FROM app.users owner JOIN app.authentication_principals principal ON principal.id=owner.principal_id
      WHERE owner.account_id=owner_account AND owner.principal_id=requester AND principal.disabled_at IS NULL)THEN RETURN false;END IF;
    PERFORM 1 FROM app.accounts WHERE id=owner_account AND state='active'FOR KEY SHARE;
    IF NOT FOUND THEN RETURN false;END IF;
    -- The same transaction lock encloses every fenced purge batch. An in-flight batch commits first.
    PERFORM pg_advisory_xact_lock(hashtextextended('workout-deletion:'||target_job::text,0));
    PERFORM 1 FROM app.sources source WHERE source.account_id=owner_account AND EXISTS(
      SELECT 1 FROM app.workout_deletion_targets target WHERE target.account_id=owner_account
        AND target.current_job_id=target_job AND target.source_id=source.id)ORDER BY source.id FOR UPDATE;
    PERFORM 1 FROM app.workouts workout WHERE workout.account_id=owner_account AND EXISTS(
      SELECT 1 FROM app.workout_deletion_targets target WHERE target.account_id=owner_account
        AND target.current_job_id=target_job AND target.workout_id=workout.id)ORDER BY workout.id FOR UPDATE;
    PERFORM 1 FROM app.workout_deletion_targets WHERE account_id=owner_account AND current_job_id=target_job ORDER BY id FOR UPDATE;
    SELECT * INTO job_row FROM app.jobs WHERE id=target_job AND account_id=owner_account AND kind='workout-deletion'FOR UPDATE;
    IF NOT FOUND THEN RETURN false;END IF;
    IF job_row.status IN('succeeded','canceled')THEN
      DELETE FROM app.workout_deletion_cancellations WHERE job_id=target_job AND account_id=owner_account;RETURN true;
    END IF;
    IF job_row.status<>'running'THEN RETURN false;END IF;
    SELECT requested_at INTO request_time FROM app.workout_deletion_cancellations WHERE request_token=token
      AND job_id=target_job AND account_id=owner_account AND requested_by=requester AND expires_at>clock_timestamp()FOR UPDATE;
    IF NOT FOUND THEN RETURN false;END IF;
    SELECT count(*)INTO pending FROM app.workout_deletion_targets
      WHERE account_id=owner_account AND current_job_id=target_job AND state='pending';
    IF pending>0 THEN
      UPDATE app.workout_deletion_cancellations SET restoring_backend=pg_backend_pid(),restoring_transaction=txid_current()
        WHERE request_token=token;
      UPDATE app.workouts workout SET deletion_requested_at=NULL,deletion_target_id=NULL
        FROM app.workout_deletion_targets target WHERE target.account_id=owner_account AND target.current_job_id=target_job
          AND target.state='pending'AND workout.id=target.workout_id AND workout.account_id=target.account_id
          AND workout.deletion_target_id=target.id;
      GET DIAGNOSTICS restored=ROW_COUNT;
      IF restored<>pending THEN RAISE EXCEPTION 'pending deletion target changed during restoration' USING ERRCODE='40001';END IF;
      DELETE FROM app.workout_deletion_targets WHERE account_id=owner_account AND current_job_id=target_job AND state='pending';
    END IF;
    PERFORM app.reconcile_account_workout_timezones_internal(owner_account);
    IF pending>0 THEN
      PERFORM set_config('app.job_transition','cancel',true);
      UPDATE app.jobs SET cancel_requested_at=request_time,cancel_requested_by=requester WHERE id=target_job AND account_id=owner_account;
    END IF;
    PERFORM set_config('app.job_transition','finish',true);
    UPDATE app.jobs SET status=CASE WHEN pending>0 THEN 'canceled' ELSE 'succeeded'END,
      terminal_at=clock_timestamp(),worker_id=NULL,lease_token=NULL,claimed_at=NULL,heartbeat_at=NULL,lease_expires_at=NULL
      WHERE id=target_job AND account_id=owner_account AND status='running'AND lease_token=job_row.lease_token;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'deletion changed during cancellation' USING ERRCODE='40001';END IF;
    DELETE FROM app.workout_deletion_cancellations WHERE job_id=target_job AND account_id=owner_account;
    RETURN true;
END;$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.reconcile_workout_deletion_cancellations()RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
DECLARE removed integer;
BEGIN
    DELETE FROM app.workout_deletion_cancellations request USING(
      SELECT request_token FROM app.workout_deletion_cancellations request
      WHERE expires_at<=clock_timestamp()OR NOT EXISTS(SELECT 1 FROM app.jobs job
        WHERE job.id=request.job_id AND job.account_id=request.account_id AND job.kind='workout-deletion'AND job.status='running')
      FOR UPDATE OF request SKIP LOCKED)expired WHERE request.request_token=expired.request_token;
    GET DIAGNOSTICS removed=ROW_COUNT;RETURN removed;
END;$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.clear_deleted_job_workout_cancellation()RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,app AS $function$
BEGIN
    DELETE FROM app.workout_deletion_cancellations WHERE job_id=OLD.id AND account_id=OLD.account_id;RETURN OLD;
END;$function$;
-- +goose StatementEnd
CREATE TRIGGER jobs_workout_cancellation_cleanup AFTER DELETE ON app.jobs FOR EACH ROW EXECUTE FUNCTION app.clear_deleted_job_workout_cancellation();
GRANT CREATE ON SCHEMA app TO workouts_security_owner;
ALTER TABLE app.workout_deletion_cancellations OWNER TO workouts_security_owner;
ALTER FUNCTION app.read_owned_workout_deletion_cancellation(uuid)OWNER TO workouts_security_owner;
ALTER FUNCTION app.request_owned_workout_deletion_cancellation(uuid,uuid,uuid)OWNER TO workouts_security_owner;
ALTER FUNCTION app.abort_owned_workout_deletion_cancellation(uuid,uuid,uuid)OWNER TO workouts_security_owner;
ALTER FUNCTION app.finish_owned_workout_deletion_cancellation(uuid,uuid,uuid)OWNER TO workouts_security_owner;
ALTER FUNCTION app.reconcile_workout_deletion_cancellations()OWNER TO workouts_security_owner;
ALTER FUNCTION app.clear_deleted_job_workout_cancellation()OWNER TO workouts_security_owner;
REVOKE CREATE ON SCHEMA app FROM workouts_security_owner;
REVOKE ALL ON app.workout_deletion_cancellations FROM PUBLIC,workouts_api,workouts_worker,workouts_coverage_worker,workouts_tiles;
REVOKE ALL ON FUNCTION app.read_owned_workout_deletion_cancellation(uuid),app.request_owned_workout_deletion_cancellation(uuid,uuid,uuid),
  app.abort_owned_workout_deletion_cancellation(uuid,uuid,uuid),app.finish_owned_workout_deletion_cancellation(uuid,uuid,uuid),
  app.reconcile_workout_deletion_cancellations(),app.clear_deleted_job_workout_cancellation()FROM PUBLIC;
GRANT DELETE ON app.workout_deletion_targets TO workouts_security_owner;
GRANT EXECUTE ON FUNCTION app.read_owned_workout_deletion_cancellation(uuid),app.request_owned_workout_deletion_cancellation(uuid,uuid,uuid),
  app.abort_owned_workout_deletion_cancellation(uuid,uuid,uuid),app.finish_owned_workout_deletion_cancellation(uuid,uuid,uuid)TO workouts_api;
GRANT EXECUTE ON FUNCTION app.read_owned_workout_deletion_cancellation(uuid),app.reconcile_workout_deletion_cancellations()TO workouts_worker;
-- +goose StatementBegin
DO $inventory$
DECLARE definition text;
BEGIN
    SELECT pg_get_functiondef('app.account_purge_tables()'::regprocedure)INTO definition;
    IF position('''workout_deletion_cancellations'''IN definition)=0 THEN
      EXECUTE replace(definition,'''private_staging_receipts''','''private_staging_receipts'',''workout_deletion_cancellations''');
    END IF;
END;$inventory$;
-- +goose StatementEnd
-- End workout deletion cancellation.

-- Workout deletion job events.
-- +goose StatementBegin
CREATE FUNCTION app.valid_workout_deletion_scope_fields(value jsonb)RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $valid$
DECLARE day date;
BEGIN
    IF jsonb_typeof(value)IS DISTINCT FROM'object'THEN RETURN false;END IF;
    IF (SELECT count(*)FROM jsonb_object_keys(value))<>2 OR NOT(value?&ARRAY['workoutType','localStartDate'])
      OR jsonb_typeof(value->'workoutType')IS DISTINCT FROM'string'OR length(value->>'workoutType')NOT BETWEEN 1 AND 4096
      OR jsonb_typeof(value->'localStartDate')IS DISTINCT FROM'string'OR value->>'localStartDate'!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$'THEN RETURN false;END IF;
    BEGIN day:=(value->>'localStartDate')::date;EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN RETURN false;END;
    RETURN to_char(day,'YYYY-MM-DD')=value->>'localStartDate';
END;$valid$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.valid_workout_deletion_batch_fields(value jsonb)RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $valid$
DECLARE day date;
BEGIN
    IF jsonb_typeof(value)IS DISTINCT FROM'object'THEN RETURN false;END IF;
    IF (SELECT count(*)FROM jsonb_object_keys(value))<>4 OR NOT(value?&ARRAY['count','current','total','throughDate'])THEN RETURN false;END IF;
    IF EXISTS(SELECT 1 FROM jsonb_each(value)entry WHERE entry.key IN('count','current','total')AND
      (jsonb_typeof(entry.value)<>'number'OR entry.value::text!~'^[0-9]{1,10}$'))THEN RETURN false;END IF;
    IF (value->>'count')::bigint NOT BETWEEN 1 AND 100 OR (value->>'current')::bigint<(value->>'count')::bigint
      OR (value->>'total')::bigint<(value->>'current')::bigint OR (value->>'total')::bigint>2147483647 THEN RETURN false;END IF;
    IF value->'throughDate'='null'::jsonb THEN RETURN true;END IF;
    IF jsonb_typeof(value->'throughDate')IS DISTINCT FROM'string'OR value->>'throughDate'!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$'THEN RETURN false;END IF;
    BEGIN day:=(value->>'throughDate')::date;EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN RETURN false;END;
    RETURN to_char(day,'YYYY-MM-DD')=value->>'throughDate';
END;$valid$;
-- +goose StatementEnd
GRANT EXECUTE ON FUNCTION app.valid_workout_deletion_scope_fields(jsonb),app.valid_workout_deletion_batch_fields(jsonb)TO PUBLIC;
ALTER TABLE app.job_events DROP CONSTRAINT job_events_safe_fields;
ALTER TABLE app.job_events ADD CONSTRAINT job_events_safe_fields CHECK(
    (code='workout-deletion-requested'AND(app.valid_workout_deletion_scope_fields(fields)OR app.valid_job_safe_fields(fields)))
    OR(code<>'workout-deletion-requested'AND app.valid_job_safe_fields(fields)))NOT VALID;
ALTER TABLE app.job_logs DROP CONSTRAINT job_logs_safe_fields;
ALTER TABLE app.job_logs ADD CONSTRAINT job_logs_safe_fields CHECK(
    (code='workout-deletion-batch'AND app.valid_workout_deletion_batch_fields(fields))
    OR(code<>'workout-deletion-batch'AND app.valid_job_safe_fields(fields)));
CREATE UNIQUE INDEX job_events_workout_deletion_summary_idx ON app.job_events(account_id,job_id,code)
    WHERE code IN('workout-deletion-requested','workout-deletion-started','workout-deletion-summary');

-- +goose StatementBegin
CREATE FUNCTION app.record_workout_deletion_job_event(target_job uuid,phase text)RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,app AS $event$
DECLARE job_row app.jobs%ROWTYPE;scope jsonb;label text;day date;first_day date;last_day date;receipt_count bigint;
    amount bigint;description text;message text;event_code text;event_fields jsonb;severity text:='info';event_time timestamptz;
BEGIN
    IF phase IS NULL OR phase NOT IN('scope','start','outcome')THEN RAISE EXCEPTION 'invalid deletion event phase' USING ERRCODE='22023';END IF;
    SELECT job.* INTO job_row FROM app.jobs job JOIN app.accounts account ON account.id=job.account_id AND account.state='active'
      WHERE job.id=target_job AND job.account_id=app.current_account_id()AND job.kind='workout-deletion';
    IF NOT FOUND THEN RETURN;END IF;
    amount:=COALESCE(job_row.progress_current,0);
    IF job_row.parameters->>'targetType'='range'THEN
      BEGIN first_day:=(job_row.parameters->>'startDate')::date;last_day:=(job_row.parameters->>'endDate')::date;
      EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN first_day:=NULL;last_day:=NULL;END;
    END IF;
    IF phase IN('scope','start')THEN
      IF phase='start'AND job_row.started_at IS NULL THEN RETURN;END IF;
      event_code:=CASE WHEN phase='scope'THEN 'workout-deletion-requested'ELSE 'workout-deletion-started'END;
      event_time:=CASE WHEN phase='scope'THEN job_row.created_at ELSE COALESCE(job_row.started_at,job_row.claimed_at,job_row.created_at)END;
      event_fields:=jsonb_build_object('count',COALESCE(job_row.progress_total,0));
      IF job_row.parameters->>'targetType'='individual'THEN
        SELECT workout.provider_label,workout.local_start_date INTO label,day FROM app.workouts workout
          WHERE workout.account_id=job_row.account_id AND workout.id=(job_row.parameters->>'workoutId')::uuid;
        IF label IS NULL THEN
          SELECT event.fields INTO scope FROM app.job_events event WHERE event.account_id=job_row.account_id
            AND event.job_id=target_job AND event.code='workout-deletion-requested';
          IF app.valid_workout_deletion_scope_fields(scope)THEN label:=scope->>'workoutType';day:=(scope->>'localStartDate')::date;END IF;
        END IF;
        IF label IS NOT NULL AND label<>''AND day IS NOT NULL AND length(label)<=4096 THEN
          event_fields:=jsonb_build_object('workoutType',label,'localStartDate',to_char(day,'YYYY-MM-DD'));
          description:=format('%s (%s)',CASE WHEN length(label)<=120 THEN label ELSE 'workout'END,to_char(day,'Mon FMDD, YYYY'));
        END IF;
      END IF;
      IF description IS NOT NULL THEN message:=description;
      ELSIF first_day IS NOT NULL AND last_day IS NOT NULL THEN
        message:=format('%s %s between %s and %s.',COALESCE(job_row.progress_total,0),
          CASE WHEN job_row.progress_total=1 THEN 'workout' ELSE 'workouts'END,to_char(first_day,'Mon FMDD, YYYY'),to_char(last_day,'Mon FMDD, YYYY'));
      ELSE message:=format('%s %s.',COALESCE(job_row.progress_total,0),CASE WHEN job_row.progress_total=1 THEN 'workout' ELSE 'workouts'END);END IF;
      message:=CASE WHEN phase='scope'THEN 'Requested deletion of 'ELSE 'Deleting 'END||rtrim(message,'.')||'.';
      IF phase='start'THEN event_fields:=jsonb_build_object('count',COALESCE(job_row.progress_total,0));END IF;
    ELSE
      IF job_row.status NOT IN('succeeded','partially-succeeded','failed','canceled')THEN RETURN;END IF;
      event_code:='workout-deletion-summary';event_time:=COALESCE(job_row.terminal_at,job_row.updated_at);
      event_fields:=jsonb_build_object('count',amount,'total',COALESCE(job_row.progress_total,0));
      IF job_row.status='succeeded'THEN
        SELECT event.fields INTO scope FROM app.job_events event WHERE event.account_id=job_row.account_id
          AND event.job_id=target_job AND event.code='workout-deletion-requested';
        IF amount=1 AND app.valid_workout_deletion_scope_fields(scope)THEN
          message:=format('Deleted %s (%s).',CASE WHEN length(scope->>'workoutType')<=120 THEN scope->>'workoutType'ELSE 'workout'END,
            to_char((scope->>'localStartDate')::date,'Mon FMDD, YYYY'));
        ELSIF first_day IS NOT NULL AND last_day IS NOT NULL THEN
          message:=format('Deleted %s %s between %s and %s.',amount,CASE WHEN amount=1 THEN 'workout' ELSE 'workouts'END,
            to_char(first_day,'Mon FMDD, YYYY'),to_char(last_day,'Mon FMDD, YYYY'));
        ELSE message:=format('Deleted %s %s.',amount,CASE WHEN amount=1 THEN 'workout' ELSE 'workouts'END);END IF;
      ELSIF job_row.status='canceled'THEN
        SELECT COALESCE(sum((log.fields->>'count')::bigint)FILTER(WHERE log.fields->>'throughDate'IS NOT NULL),0),
          max((log.fields->>'throughDate')::date) INTO receipt_count,day
          FROM app.job_logs log WHERE log.account_id=job_row.account_id AND log.job_id=target_job AND log.code='workout-deletion-batch';
        IF amount=0 THEN message:='Deletion canceled before any workouts were deleted.';
        ELSIF receipt_count=amount AND day IS NOT NULL THEN
          message:=format('Deletion canceled after %s %s (up to %s).',amount,CASE WHEN amount=1 THEN 'workout' ELSE 'workouts'END,to_char(day,'Mon FMDD, YYYY'));
        ELSE message:=format('Deletion canceled after %s %s.',amount,CASE WHEN amount=1 THEN 'workout' ELSE 'workouts'END);END IF;
      ELSE
        severity:='error';message:=format('Deletion failed after %s %s.',amount,CASE WHEN amount=1 THEN 'workout' ELSE 'workouts'END);
      END IF;
    END IF;
    INSERT INTO app.job_events(account_id,job_id,severity,code,safe_message,fields,created_at)
      VALUES(job_row.account_id,target_job,severity,event_code,message,event_fields,event_time)
      ON CONFLICT(account_id,job_id,code)WHERE code IN('workout-deletion-requested','workout-deletion-started','workout-deletion-summary')DO NOTHING;
END;$event$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.capture_workout_deletion_job_event()RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,app AS $capture$
BEGIN
    IF NEW.kind<>'workout-deletion'THEN RETURN NEW;END IF;
    IF TG_OP='INSERT'THEN PERFORM app.record_workout_deletion_job_event(NEW.id,'scope');
    ELSIF NEW.status IS DISTINCT FROM OLD.status AND NEW.status='running'THEN
      PERFORM app.record_workout_deletion_job_event(NEW.id,'start');
    ELSIF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN('succeeded','partially-succeeded','failed','canceled')THEN
      PERFORM app.record_workout_deletion_job_event(NEW.id,'outcome');
    END IF;RETURN NEW;
END;$capture$;
-- +goose StatementEnd
CREATE TRIGGER jobs_workout_deletion_events AFTER INSERT OR UPDATE OF status ON app.jobs
    FOR EACH ROW EXECUTE FUNCTION app.capture_workout_deletion_job_event();
GRANT CREATE ON SCHEMA app TO workouts_security_owner;
ALTER FUNCTION app.record_workout_deletion_job_event(uuid,text)OWNER TO workouts_security_owner;
ALTER FUNCTION app.capture_workout_deletion_job_event()OWNER TO workouts_security_owner;
REVOKE CREATE ON SCHEMA app FROM workouts_security_owner;
REVOKE ALL ON FUNCTION app.record_workout_deletion_job_event(uuid,text),app.capture_workout_deletion_job_event()
    FROM PUBLIC,workouts_api,workouts_worker,workouts_coverage_worker,workouts_tiles;
-- End workout deletion job events.

-- +goose StatementBegin
CREATE FUNCTION app.workout_deletion_suppressed (
    target_source_id uuid,
    target_provider_id text,
    target_fallback_fingerprint_version text,
    target_fallback_sha256 bytea
) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER
SET
    search_path = pg_catalog,
    app AS $function$
BEGIN
    IF (target_provider_id IS NOT NULL)::integer + (target_fallback_sha256 IS NOT NULL)::integer <> 1 OR
       (target_fallback_sha256 IS NULL) <> (target_fallback_fingerprint_version IS NULL) THEN
        RAISE EXCEPTION 'invalid workout deletion identity' USING ERRCODE = '22023';
    END IF;
    RETURN EXISTS (SELECT 1 FROM app.workout_deletion_targets target
        WHERE target.account_id = app.current_account_id() AND target.source_id = target_source_id AND target.state='pending' AND
          ((target_provider_id IS NOT NULL AND target.provider_id = target_provider_id) OR
           (target_provider_id IS NULL AND target.provider_id IS NULL
            AND target.fallback_fingerprint_version = target_fallback_fingerprint_version
            AND target.fallback_sha256 = target_fallback_sha256)));
END;
$function$;

-- +goose StatementEnd

-- Older workers do not check pending deletion identities before writing.
-- Stop their new ingest claims so imports cannot race active cleanup.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.claim_next_worker_job (claiming_worker text, new_lease_token uuid, lease_duration interval, runtime_version integer) RETURNS TABLE (job_id uuid, account_id uuid, kind text) LANGUAGE plpgsql SECURITY DEFINER
SET
    search_path = pg_catalog,
    app AS $function$
BEGIN
    IF runtime_version < 8 THEN
        RAISE EXCEPTION 'worker runtime version 8 or newer is required' USING ERRCODE = '55000';
    END IF;
    RETURN QUERY SELECT claimed.job_id, claimed.account_id, claimed.kind
      FROM app.claim_next_worker_job_internal(claiming_worker, new_lease_token, lease_duration, true) claimed;
END;
$function$;

-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.notify_failed_workout_deletion () RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET
    search_path = pg_catalog,
    app AS $function$
BEGIN
    IF NEW.kind = 'workout-deletion' AND NEW.status = 'failed' AND OLD.status <> 'failed' THEN
        INSERT INTO app.notifications(id, account_id, type, severity, condition_key, subject_type, subject_id, job_id, title, message)
        VALUES(gen_random_uuid(), NEW.account_id, 'workout-deletion-failed', 'error', 'job:' || NEW.id::text,
            'job', NEW.id, NEW.id, 'Workout deletion failed', 'The workout could not be deleted, but you can retry the task.')
        ON CONFLICT(account_id, type, condition_key) DO NOTHING;
    END IF;
    RETURN NEW;
END;
$function$;

-- +goose StatementEnd

CREATE TRIGGER jobs_workout_deletion_failure_notification
AFTER UPDATE OF status ON app.jobs FOR EACH ROW
EXECUTE FUNCTION app.notify_failed_workout_deletion ();

-- +goose StatementBegin
CREATE FUNCTION app.assert_no_workout_deletions () RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET
    search_path = pg_catalog,
    app AS $function$
BEGIN
    LOCK TABLE app.jobs, app.workout_deletion_targets IN SHARE ROW EXCLUSIVE MODE;
    IF EXISTS (SELECT 1 FROM app.jobs job WHERE job.kind = 'workout-deletion') OR
       EXISTS (SELECT 1 FROM app.workout_deletion_targets) THEN
        RAISE EXCEPTION 'cannot downgrade while workout deletion jobs or targets exist' USING ERRCODE = '55006';
    END IF;
END;
$function$;

-- +goose StatementEnd

REVOKE ALL ON app.workout_deletion_targets,
app.workout_deletion_capabilities
FROM
    PUBLIC,
    workouts_api,
    workouts_worker;

REVOKE ALL ON FUNCTION app.enqueue_workout_deletion (uuid, uuid),
app.enqueue_workout_range_deletion (date, date, uuid),
app.retry_workout_deletion (uuid, uuid, integer),
app.claim_next_workout_deletion (text, uuid, interval, integer),
app.fence_workout_deletion (uuid, text, uuid),
app.purge_workout_deletion (uuid, text, uuid),
app.workout_deletion_suppressed (uuid, text, text, bytea),
app.clear_workout_deletion_capability (),
app.assert_no_workout_deletions ()
FROM
    PUBLIC,
    workouts_api,
    workouts_worker;

GRANT CREATE ON SCHEMA app TO workouts_security_owner;

ALTER TABLE app.workout_deletion_targets OWNER TO workouts_security_owner;

ALTER TABLE app.workout_deletion_capabilities OWNER TO workouts_security_owner;

ALTER FUNCTION app.enforce_workout_deletion_target_lifecycle () OWNER TO workouts_security_owner;

ALTER FUNCTION app.reject_workout_import_event_mutation () OWNER TO workouts_security_owner;

ALTER FUNCTION app.require_ingest_write_capability () OWNER TO workouts_security_owner;

ALTER FUNCTION app.enqueue_workout_deletion (uuid, uuid) OWNER TO workouts_security_owner;

ALTER FUNCTION app.enqueue_workout_range_deletion (date, date, uuid) OWNER TO workouts_security_owner;

ALTER FUNCTION app.retry_workout_deletion (uuid, uuid, integer) OWNER TO workouts_security_owner;

ALTER FUNCTION app.claim_next_workout_deletion (text, uuid, interval, integer) OWNER TO workouts_security_owner;

ALTER FUNCTION app.fence_workout_deletion (uuid, text, uuid) OWNER TO workouts_security_owner;

ALTER FUNCTION app.clear_workout_deletion_capability () OWNER TO workouts_security_owner;

ALTER FUNCTION app.purge_workout_deletion (uuid, text, uuid) OWNER TO workouts_security_owner;

ALTER FUNCTION app.workout_deletion_suppressed (uuid, text, text, bytea) OWNER TO workouts_security_owner;

ALTER FUNCTION app.notify_failed_workout_deletion () OWNER TO workouts_security_owner;

ALTER FUNCTION app.assert_no_workout_deletions () OWNER TO workouts_security_owner;

REVOKE CREATE ON SCHEMA app
FROM
    workouts_security_owner;

GRANT
SELECT
,
    INSERT,
UPDATE ON app.workout_deletion_targets TO workouts_security_owner;

GRANT
SELECT
,
    INSERT,
    DELETE ON app.workout_deletion_capabilities TO workouts_security_owner;

GRANT
SELECT
,
UPDATE,
DELETE ON app.workouts TO workouts_security_owner;

GRANT
SELECT
,
    DELETE ON app.workout_import_events TO workouts_security_owner;

GRANT
EXECUTE ON FUNCTION app.enqueue_workout_deletion (uuid, uuid),
app.enqueue_workout_range_deletion (date, date, uuid),
app.retry_workout_deletion (uuid, uuid, integer) TO workouts_api;

GRANT
EXECUTE ON FUNCTION app.claim_next_workout_deletion (text, uuid, interval, integer),
app.fence_workout_deletion (uuid, text, uuid),
app.purge_workout_deletion (uuid, text, uuid),
app.workout_deletion_suppressed (uuid, text, text, bytea) TO workouts_worker;

GRANT
EXECUTE ON FUNCTION app.assert_no_workout_deletions () TO workouts_migration;

ALTER TABLE app.notifications NO FORCE ROW LEVEL SECURITY;

UPDATE app.notifications
SET
    message = 'The workout could not be deleted, but you can retry the task.'
WHERE
    type = 'workout-deletion-failed';

ALTER TABLE app.notifications FORCE ROW LEVEL SECURITY;

UPDATE app.schema_metadata
SET
    schema_version = 8,
    minimum_runtime_version = 8
WHERE
    singleton;

-- +goose Down
DROP FUNCTION app.purge_workout_deletion(uuid,text,uuid,integer);
SELECT
    app.assert_no_workout_deletions ();

DROP TRIGGER jobs_workout_deletion_events ON app.jobs;
DROP FUNCTION app.capture_workout_deletion_job_event();
DROP FUNCTION app.record_workout_deletion_job_event(uuid,text);
DROP INDEX app.job_events_workout_deletion_summary_idx;
ALTER TABLE app.job_events DROP CONSTRAINT job_events_safe_fields;
ALTER TABLE app.job_events ADD CONSTRAINT job_events_safe_fields CHECK(app.valid_job_safe_fields(fields));
ALTER TABLE app.job_logs DROP CONSTRAINT job_logs_safe_fields;
ALTER TABLE app.job_logs ADD CONSTRAINT job_logs_safe_fields CHECK(app.valid_job_safe_fields(fields));
DROP FUNCTION app.valid_workout_deletion_scope_fields(jsonb);
DROP FUNCTION app.valid_workout_deletion_batch_fields(jsonb);

DROP TRIGGER jobs_workout_cancellation_cleanup ON app.jobs;
DROP FUNCTION app.clear_deleted_job_workout_cancellation();
DROP FUNCTION app.reconcile_workout_deletion_cancellations();
DROP FUNCTION app.finish_owned_workout_deletion_cancellation(uuid,uuid,uuid);
DROP FUNCTION app.abort_owned_workout_deletion_cancellation(uuid,uuid,uuid);
DROP FUNCTION app.request_owned_workout_deletion_cancellation(uuid,uuid,uuid);
DROP FUNCTION app.read_owned_workout_deletion_cancellation(uuid);
DROP TABLE app.workout_deletion_cancellations;
-- +goose StatementBegin
DO $inventory$ BEGIN
    EXECUTE replace(pg_get_functiondef('app.account_purge_tables()'::regprocedure),'''workout_deletion_cancellations'',','');
END;$inventory$;
-- +goose StatementEnd

UPDATE app.schema_metadata
SET
    schema_version = 7,
    minimum_runtime_version = 6
WHERE
    singleton;

REVOKE
UPDATE,
DELETE ON app.workouts
FROM
    workouts_security_owner;

REVOKE DELETE ON app.workout_import_events
FROM
    workouts_security_owner;

REVOKE
EXECUTE ON FUNCTION app.assert_no_workout_deletions ()
FROM
    workouts_migration;

REVOKE
EXECUTE ON FUNCTION app.enqueue_workout_deletion (uuid, uuid),
app.enqueue_workout_range_deletion (date, date, uuid),
app.retry_workout_deletion (uuid, uuid, integer)
FROM
    workouts_api;

REVOKE
EXECUTE ON FUNCTION app.claim_next_workout_deletion (text, uuid, interval, integer),
app.fence_workout_deletion (uuid, text, uuid),
app.purge_workout_deletion (uuid, text, uuid),
app.workout_deletion_suppressed (uuid, text, text, bytea)
FROM
    workouts_worker;

DROP TRIGGER jobs_workout_deletion_failure_notification ON app.jobs;

DROP FUNCTION app.notify_failed_workout_deletion ();

DROP FUNCTION app.assert_no_workout_deletions ();

DROP FUNCTION app.purge_workout_deletion (uuid, text, uuid);

DROP TRIGGER workout_deletion_capability_cleanup ON app.workout_deletion_capabilities;

DROP FUNCTION app.clear_workout_deletion_capability ();

DROP FUNCTION app.fence_workout_deletion (uuid, text, uuid);

DROP FUNCTION app.claim_next_workout_deletion (text, uuid, interval, integer);

DROP FUNCTION app.workout_deletion_suppressed (uuid, text, text, bytea);

DROP FUNCTION app.retry_workout_deletion (uuid, uuid, integer);

DROP FUNCTION app.enqueue_workout_range_deletion (date, date, uuid);

DROP FUNCTION app.enqueue_workout_deletion (uuid, uuid);

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.claim_next_worker_job (claiming_worker text, new_lease_token uuid, lease_duration interval, runtime_version integer) RETURNS TABLE (job_id uuid, account_id uuid, kind text) LANGUAGE plpgsql SECURITY DEFINER
SET
    search_path = pg_catalog,
    app AS $function$
BEGIN
    IF runtime_version < 6 THEN
        RAISE EXCEPTION 'worker runtime version 6 or newer is required' USING ERRCODE = '55000';
    END IF;
    RETURN QUERY SELECT claimed.job_id, claimed.account_id, claimed.kind
      FROM app.claim_next_worker_job_internal(claiming_worker, new_lease_token, lease_duration, true) claimed;
END;
$function$;

-- +goose StatementEnd

-- Restore the schema-7 append-only guard.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.reject_workout_import_event_mutation () RETURNS trigger LANGUAGE plpgsql
SET
    search_path = pg_catalog AS $function$
BEGIN
    RAISE EXCEPTION 'workout import events are append-only' USING ERRCODE = '23514';
END;
$function$;

-- +goose StatementEnd

-- Restore schema 7's ingest fence by removing only the schema-8 branches.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.require_ingest_write_capability () RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET
    search_path = pg_catalog,
    app AS $function$
DECLARE
    target_account_id uuid; target_source_id uuid; target_job_id uuid; target_record_id uuid; capability_exists boolean;
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF TG_TABLE_NAME = 'source_files' THEN target_account_id := OLD.account_id; target_source_id := OLD.source_id; target_job_id := OLD.job_id;
        ELSIF TG_TABLE_NAME = 'workout_types' THEN target_account_id := OLD.account_id;
        ELSIF TG_TABLE_NAME = 'workouts' THEN target_account_id := OLD.account_id; target_source_id := OLD.source_id; target_record_id := OLD.source_file_id;
        ELSIF TG_TABLE_NAME IN ('workout_aggregates', 'workout_route_points') THEN target_account_id := OLD.account_id; target_record_id := OLD.workout_id;
        ELSIF TG_TABLE_NAME = 'workout_import_events' THEN target_account_id := OLD.account_id; target_source_id := OLD.source_id; target_job_id := OLD.job_id;
        ELSE RAISE EXCEPTION 'unsupported ingest capability trigger table %', TG_TABLE_NAME USING ERRCODE = '55000'; END IF;
    ELSE
        IF TG_TABLE_NAME = 'source_files' THEN target_account_id := NEW.account_id; target_source_id := NEW.source_id; target_job_id := NEW.job_id;
        ELSIF TG_TABLE_NAME = 'workout_types' THEN target_account_id := NEW.account_id;
        ELSIF TG_TABLE_NAME = 'workouts' THEN target_account_id := NEW.account_id; target_source_id := NEW.source_id; target_record_id := NEW.source_file_id;
        ELSIF TG_TABLE_NAME IN ('workout_aggregates', 'workout_route_points') THEN target_account_id := NEW.account_id; target_record_id := NEW.workout_id;
        ELSIF TG_TABLE_NAME = 'workout_import_events' THEN target_account_id := NEW.account_id; target_source_id := NEW.source_id; target_job_id := NEW.job_id;
        ELSE RAISE EXCEPTION 'unsupported ingest capability trigger table %', TG_TABLE_NAME USING ERRCODE = '55000'; END IF;
    END IF;
    IF TG_TABLE_NAME = 'workouts' THEN
        SELECT file.job_id INTO target_job_id FROM app.source_files file
         WHERE file.id = target_record_id AND file.account_id = target_account_id AND file.source_id = target_source_id;
    ELSIF TG_TABLE_NAME IN ('workout_aggregates', 'workout_route_points') THEN
        SELECT workout.source_id, file.job_id INTO target_source_id, target_job_id FROM app.workouts workout
        JOIN app.source_files file ON file.id = workout.source_file_id AND file.account_id = workout.account_id AND file.source_id = workout.source_id
        WHERE workout.id = target_record_id AND workout.account_id = target_account_id;
    END IF;
    SELECT EXISTS(SELECT 1 FROM app.ingest_write_capabilities capability
      WHERE capability.backend_pid = pg_backend_pid() AND capability.transaction_id = txid_current()
        AND capability.account_id = target_account_id AND (target_source_id IS NULL OR capability.source_id = target_source_id)
        AND (target_job_id IS NULL OR capability.job_id = target_job_id)) INTO capability_exists;
    IF NOT capability_exists THEN RAISE EXCEPTION 'ingest domain write requires a live transaction fence' USING ERRCODE = '42501'; END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END;
$function$;

-- +goose StatementEnd

ALTER FUNCTION app.reject_workout_import_event_mutation () OWNER TO workouts_security_owner;

ALTER FUNCTION app.require_ingest_write_capability () OWNER TO workouts_security_owner;

DROP POLICY workouts_security_owner_policy ON app.workouts;

DROP POLICY workouts_api_not_deleted_policy ON app.workouts;

ALTER TABLE app.workouts
DROP CONSTRAINT workouts_deletion_marker_check;

ALTER TABLE app.workouts
DROP CONSTRAINT workouts_deletion_target_fk;

ALTER TABLE app.workouts
DROP COLUMN deletion_target_id;

ALTER TABLE app.workouts
DROP COLUMN deletion_requested_at;

DROP TRIGGER workout_deletion_targets_immutable ON app.workout_deletion_targets;

DROP FUNCTION app.enforce_workout_deletion_target_lifecycle ();

DROP TABLE app.workout_deletion_capabilities;

DROP TABLE app.workout_deletion_targets;
