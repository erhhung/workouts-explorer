# Application Database Migrations

This guide explains schema ownership, compatibility checks, migration execution and recovery for
Workouts Explorer. The migration source defines the exact SQL contract. Deployment receipts and
historical repairs are recorded in [development progress](development-progress.md) and private
operator records, rather than used as general upgrade instructions.

## Current Source Layout

The application and public OSM databases have independent migration histories and credentials.

| Database | Source | Current Source Contract |
|---|---|---|
| Application | `api/migrations/sql/` | Sequence through `034_manual_uploads.sql`; supported schema 34, minimum runtime 32, baseline marker 27 |
| Public OSM | `internal/osm/migrations/` | Sequence through `012_prevalidated_promotion.sql`; schema 12, minimum runtime 10 |

These identifiers describe the repository contract. Inspect an installation's metadata, ledger and
objects before applying an upgrade; its compatible path cannot be established from a version label
alone. Runtime readiness definitions live under `internal/database/internal/readiness/` and the OSM
database packages.

Application migrations group related foundations: identity and account lifecycle, private sources,
durable jobs and ingestion, raw routes, Coverage evidence, display/report projections, tiles,
administration, region control state and browser uploads. The file inventory is the authority for
exact ownership; source folders and feature names are not instructions to replay earlier files.

## Source History And Baselines

The project has consolidated parts of its development migration history into canonical source files.
Goose records which versions an installation has applied and does not rerun an applied migration
because its source file changed.

The baseline marker identifies the expected canonical history family. It is separate from schema
version and minimum runtime. Existing installations from another development history need an
explicitly designed reconciliation, not a guessed version increment, edited ledger or replay of the
foundation.

Compare the installation with the exact source and runtime artifacts being deployed. Retain original
ledger IDs, application times and historical evidence when performing an approved reconciliation.
Use dated records only to identify that installation's history; they are not a substitute for
current catalog inspection or preservation tests.

## Roles And Ownership

Infrastructure provisions databases, supported extensions, login credentials and TLS. Migrations
create schemas, tables, policies and approved functions within that authority.

Separate credentials serve:

- Application migration and object ownership.
- API, general worker, Coverage worker and tile runtimes.
- Public OSM migration/maintenance and OSM readers.
- Narrow administrative controllers or executors where their interfaces require separate access.

Long-running application roles do not own protected tables and do not have unrestricted RLS bypass.
Security-definer routines use a non-login owner, explicit grants and a fixed search path. Account
context is transaction-local. Verification must use the real restricted runtime roles rather than
assuming that a successful administrator query proves access is correct.

PostGIS and required database/collation support must be available before the migrations that depend
on them. The development initialization scripts and chart role-provisioning job are setup helpers;
they do not make superuser credentials an application runtime dependency.

## Native Upgrade Entry Point

Run the dedicated application migration command with the migration role:

```sh
MIGRATION_DATABASE_URL="$MIGRATION_ROLE_URL" go run ./api/cmd/migrate
```

Public OSM migrations use their separate command and database:

```sh
OSM_MIGRATION_DATABASE_URL="$OSM_MIGRATION_ROLE_URL" go run ./worker/cmd/osm-migrate
```

The commands serialize migration work with advisory locks. The application entry point validates
supported history before Goose applies outstanding migrations. API and worker startup do not apply
migrations.

Helm and GitOps setup jobs invoke the corresponding commands before incompatible runtimes serve
traffic. Use the [installation guide](../helm/README.md) for Secret references and setup-job
configuration, and the [contributor guide](../CONTRIBUTING.md#database-verification) for disposable
database commands.

## Compatibility Validation

Readiness validates the actual contract required by each runtime. Relevant properties include:

- Schema metadata, supported history and minimum runtime.
- Required relations, columns, constraints and indexes.
- Function signatures, bodies, ownership, security settings and grants.
- RLS policies, lifecycle guards and trigger state.
- Dependencies required by the particular runtime role.

Version equality alone does not establish compatibility. A permissive search path, missing lifecycle
guard, altered function body or unexpected grant can invalidate an otherwise correctly numbered
schema. Keep validation exact; ordinary healthy checks should inspect metadata rather than scan
private GPS or public map datasets.

## Adopting Contract Changes

Prefer an ordered migration for a supported upgrade. When development source consolidation requires
an installation-specific adoption, prepare a separate guarded transaction that:

1. Identifies the exact supported preimage, including relevant definitions and privileges.
2. Rejects unknown, partial or concurrently changing state.
3. Changes only the intended objects and stored values.
4. Restores temporarily changed guards and privileges before completion.
5. Validates the resulting schema and each affected runtime role.
6. Preserves ledger history rather than making it appear that old code was replayed.

Rehearse that transaction against a protected populated restore before using it on the installation.
Use the migration role's actual authority, including explicit security-owner transitions where the
contract requires them. Keep deployment-specific preimage hashes, database copies and receipts in
private operator records.

### Data Preservation And Consistency

Define preservation assertions before changing the database. Depending on scope, compare:

- Account/principal IDs, session and credential records, and source ownership.
- Workouts, route observations, applied evidence and report identities.
- Existing jobs, targets, progress, retry ancestry and committed outcomes.
- Timestamps, numeric measurements, encryption envelopes and recorded provenance.
- Unrelated functions, relation ownership, ACLs, policies and trigger state.
- Schema metadata and migration-ledger rows.

Account-owned updates remain explicitly scoped. Temporary maintenance authority must be confined to
the migration transaction and removed before runtimes resume. Append-only records and lifecycle
guards are restored and verified after any approved data repair.

Canonical record naming is a storage and producer/consumer contract: record keys are camelCase and
application enum identifiers are kebab-case. A stored-value reconciliation patches the relevant
values and validates their constraints directly; readers do not need to reinterpret several naming
formats.

### Account Lifecycle Inventory

New account-owned tables must participate in dependency-aware purge, retention and isolation tests.
An unexpected private table must not be silently omitted from deletion. Review incomplete account
purges before changing their inventory or cursor interpretation.

### Changing Matching Or Display Contracts

Distinguish raw route changes, matching-policy changes, public-map generations and derived display
projections. They have different invalidation and recovery requirements.

A display grouping or cache change may need projection rebuilding from retained evidence without new
matching work. A genuine matching-input change may require reconciliation. A public-map derivation
change requires validated map-data processing. Do not relabel existing provenance or rebuild public
datasets merely to satisfy an unrelated display/schema adoption.

The [Coverage readiness guide](coverage-readiness.md),
[display identity decision](decisions/013-canonical-coverage-display-identity.md) and
[reconciliation decision](decisions/014-metadata-driven-coverage-reconciliation.md) define these
boundaries.

## Coordinated Rollout

1. Record the installed image references, sparse Helm overrides, effective settings and rendered
   resources. Capture schema/data backups and required encryption keys in protected storage.
2. Identify affected writers and in-flight work. Drain incompatible runtimes and preserve pending
   jobs/checkpoints according to their contract.
3. Apply the verified migration or guarded adoption using the intended database role.
4. Check preservation assertions, restored guards and readiness for all affected runtime roles.
5. Deploy matching API, worker, controller, updater and UI artifacts as required by the change.
6. Verify actual readiness, core read/write behavior and image/configuration consistency.

For Helm upgrades, use sparse values from `helm get values` as upgrade input. Computed `--all`
values are useful for effective-setting comparisons, but feeding them back into an upgrade would
turn inherited defaults into explicit overrides. Preserve intentional equal-default overrides and
review unrelated resource changes.

Limits, replica policy, credentials, telemetry and background processing settings change only when
they are part of the intended rollout. Schema verification is not permission to start owner imports,
retry jobs, delete accounts or issue regional rebuilds as a smoke test; use disposable fixtures for
those journeys.

## Rollout And Recovery

Database and application artifacts form one compatibility decision. Helm rollback changes release
resources; it does not undo committed schema or data changes. An older image is safe only when it
supports the installed contract.

Choose and rehearse the recovery path before rollout. It may be a supported forward repair or a
matching database restore and image set. Include retained encryption keys, source configuration,
private scratch/checkpoints and public-map dependencies in recovery planning. Preserve original data
and evidence until the new installation is verified.

An interrupted migration should either roll back atomically or expose a documented resumable state.
Inspect the transaction, migration lock, ledger and setup-job diagnostics before retrying. Do not
mark a failed version applied or remove compatibility checks to make a runtime start.

## Verification

Migration verification covers both an empty database and supported populated histories. Test each
required role and failure boundary, including rollback, duplicate execution, unknown preimages,
cross-account denial and retained data.

Run the focused migration and chart checks as well as relevant feature suites:

```sh
make migration-test
go test ./tests/helm
make helm
```

Use explicitly disposable fixture URLs and the suite's required opt-in flags. A source-level test or
successful SQL execution under a superuser does not replace populated preservation and runtime-role
verification. Record measured results in [development progress](development-progress.md), keeping
private data and installation details in protected records.
