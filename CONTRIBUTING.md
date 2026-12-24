# Contributing To Workouts Explorer

This guide explains how to work on the repository, run it locally and verify changes. Read the
[architecture](docs/architecture.md) for component responsibilities and technology choices, and the
[functional specification](docs/functional-spec.md) for observable behavior.

## Repository Layout

| Location | Responsibility |
|---|---|
| `ui/` | React/TypeScript application, shared controls and browser checks |
| `api/` | Go HTTP API, OpenAPI contract, generated bindings and application migrations |
| `worker/` | General and Coverage workers, OSM controller and operator commands |
| `internal/` | Shared Go domain, database, transport and instrumentation packages |
| `osm/` | Public-map filtering, import and derivation scripts |
| `helm/` | Application chart, configuration schema and packaged assets |
| `tests/helm/` | Chart and deployment-manifest verification |
| `docs/decisions/` | Architecture decision records and their rationale |

Keep current behavior in specifications, procedures in contributor/operator guides, delivery work in
the [implementation plan](docs/implementation-plan.md), and dated outcomes in
[development progress](docs/development-progress.md).

## Development

Use the toolchain versions declared by `go.mod`, the UI lockfile and the CI workflow. Local database
checks need PostgreSQL with the supported PostGIS extension; image and chart checks additionally use
the repository's container and Helm tooling.

Install the UI dependencies and run the standard verification:

```sh
npm ci --prefix ui
make verify
```

For interactive development, configure the required database and application settings using local
environment or private files, then run the components separately:

```sh
API_DATABASE_URL="$API_ROLE_URL" go run ./api/cmd/api
WORKER_DATABASE_URL="$WORKER_ROLE_URL" go run ./worker/cmd/worker
npm --prefix ui run dev
```

Vite proxies `/api` and `/swagger` to the local API, preserving the normal same-origin browser
model. API and worker processes use separate database roles and configuration. Consult
[Helm values](helm/values.yaml) and the runtime configuration code for the complete settings; use
private local values for deployment-specific addresses and credentials.

The public configuration endpoint exposes only allowlisted presentation settings. Source secrets,
database URLs and cluster topology do not belong in browser configuration, logs, fixtures or public
documentation.

## API Changes

Maintain `api/openapi.yaml` alongside handlers, clients and validation. Regenerate Go bindings and
verify that generated files are synchronized:

```sh
make generate
make check-generated
```

Preserve role and account boundaries for every endpoint. Cover invalid input, foreign identity and
session expiry as well as the successful response. Application record keys use camelCase and enum
identifiers use kebab-case; standardized protocol literals keep their defined syntax.

The [API source guide](api/README.md) describes feature ownership and handler composition.

## UI Implementation

Read the [UI style guide](docs/ui-style-guide.md) before adding or restyling an interface. Start
from the closest established composition and verify both appearance and behavior: themes, focus,
touch, tooltips, state retention, pagination and error recovery.

Keep public authentication, owner features and administrator features within their source and
loading boundaries. Scope queries and retained state to the authenticated role and session. Use the
shared casing helpers for column/key lookups, and keep validation explicit at API boundaries.

Useful focused commands include:

```sh
npm --prefix ui run typecheck
npm --prefix ui test
npm --prefix ui run build
```

The UI package exposes focused browser acceptance scripts. Use the configured Playwright server when
available, and check the viewports, input methods and themes relevant to the change. The
[tablet acceptance guide](docs/tablet-ui-acceptance.md) defines device-oriented checks.

## Code Formatting

```sh
make format
make format-check
```

The formatting targets cover Go, JS/TS/React, CSS and Markdown. The
[formatting guide](docs/source-code-formatting.md) describes scope, generated/data exclusions, SQL
conventions and documentation dates.

## Database Verification

Use disposable databases for migration and integration work. The development Compose configuration
provides PostgreSQL/PostGIS and isolated local roles:

```sh
make compose-up
export MIGRATION_DATABASE_URL=postgresql://workouts_migration@127.0.0.1:54329/workouts
export API_DATABASE_URL=postgresql://workouts_api@127.0.0.1:54329/workouts
export WORKER_DATABASE_URL=postgresql://workouts_worker@127.0.0.1:54329/workouts
export TILE_DATABASE_URL=postgresql://workouts_tiles@127.0.0.1:54329/workouts
make migration-test
make compose-down
```

This local configuration is for testing, not production. Infrastructure provisions extensions, roles
and credentials; migrations create the application's database contract. API and worker processes
never migrate at startup.

Run focused database-backed suites with their documented disposable-fixture flags and distinct role
URLs. Verify current schema creation, supported upgrades, account isolation, grants, interruption
and data preservation. A normal Go test run may skip suites that lack their explicit database
fixtures; record those checks separately rather than treating a skip as a pass.

The [migration guide](docs/database-migrations.md) owns compatibility, rehearsal and recovery
procedures. Never infer a safe deployed upgrade from a matching version number alone.

## Administrator Bootstrap

Normal runtime startup does not create, rename or reset an administrator. After migration, use the
explicit bootstrap command with a private password file and the reserved administrator username:

```sh
BOOTSTRAP_DATABASE_URL="$MIGRATION_OR_ADMIN_ROLE_URL" go run ./api/cmd/bootstrap-admin -- \
  --username admin --email administrator@example.com \
  --password-file /run/secrets/bootstrap-password --password-minimum 12
```

Existing administrator identity adoption and password rotation are explicit operations. Use the
[installation guide](helm/README.md) and
[administrator access guide](docs/admin-password-debugging.md) for the supported options. Invitation
listing, resend/revoke and account lifecycle actions are available in the administrator workspace.

## iCloud Source Verification

The [source setup guide](docs/icloud-source-setup.md) defines the supported rclone configuration and
external authentication flow. Use synthetic transport fixtures for routine tests and keep live
credentials out of source, command output and CI artifacts.

Verify configuration validation, write-only credential retention, generation-scoped connection
checks, expiry handling and job-scoped staging cleanup. Live-provider verification requires an
explicitly configured owner source; local fixture success does not establish live-cloud behavior.

## OSM Reader Verification

Use the [reader guide](docs/osm-read-replicas.md) for database roles, TLS, replica selection and
standby-only policy. Verify metadata compatibility and candidate reads using a disposable fixture or
an explicitly approved public-map dataset. Keep catalog/writer connections separate from matching
readers and preserve configured replica policy.

```sh
make coverage-worker-test
```

The [matcher evaluation guide](docs/coverage-matcher-evaluation.md) describes evidence and fixture
requirements. Algorithm changes need matching-quality and resource checks beyond ordinary UI or
schema regression tests. Public-map rebuilds follow the
[resumable processing contract](docs/osm-resumable-rebuild.md).

## Packaging

```sh
make build
make helm
make images
```

The coordinated images are the UI, API, shared worker and OSM updater. Component Dockerfiles define
their runtime contents; the root `VERSION` and source revision identify builds. The development CI
workflow verifies the repository, builds images and publishes trusted changes to the configured
registry.

Helm supports external credentials and database connections. The
[chart installation guide](helm/README.md) owns operator setup. Check rendered resources and
effective settings when changing the chart, preserving sparse user-supplied overrides and their
provenance.

## Documentation

```sh
make format-docs
make format-docs-check
```

Edit the Helm README template and values comments, then explicitly regenerate the guide before
formatting when its meaning changes:

```sh
helm-docs --chart-search-root helm --sort-values-order file
```

Keep public examples generic, preserve code/command syntax, and update incoming links when replacing
headings. Architecture describes components and tradeoffs; functional specifications describe
behavior; setup and troubleshooting guides describe repeatable procedures. Scheduling and dated
verification receipts belong in the plan and progress documents.

Use fenced Mermaid blocks for flowcharts and relationship diagrams. Follow the architecture
diagram's neutral `base` theme: white nodes, dark text, gray `#888888` borders/connectors and 2px
links, with white edge-label backgrounds. Include an accessible title and description, and choose a
layout that keeps labels readable in both light and dark previews.
