# API Source Reorganization

This engineering record documents the completed refactoring, its source boundaries and scoped
verification. Use the [architecture](architecture.md) for the current component overview and the
[contributor guide](../CONTRIBUTING.md) for development procedures.

This document also covers the later Database and OSM package reorganization in
[Database And OSM Internal Packages](#database-and-osm-internal-packages).

## Motivation

The API has over one hundred files at its package root, mixing HTTP wiring, authentication,
administrator features, workout/map/report endpoints, background services and unit/integration
fixtures. The purpose of this refactoring is developer comprehension and ownership, not
request-performance improvement.

The UI checkpoint is `e8f5360b`. API routes, request/response contracts, cookie realms, CSRF and
bearer precedence remain independent of frontend source layout. The OpenAPI document, generated
transport contract and migrations keep their existing locations. Moving implementation must not
rewrite SQL or alter database versions, readiness hashes, grants or migration ledgers.

## Go Package Boundaries

Unlike TypeScript, a Go subdirectory is a distinct package. Handlers currently share one `Server`
and many private helpers; simply moving files is insufficient. The reorganization uses a thin public
composition layer and internal packages:

```text
api/
  server.go                 # Construction, middleware and public metadata routes
  server_components.go      # Composition of internal handler groups
  bootstrap.go              # Existing exported operational entry points
  provision.go
  admin_notifications.go
  openapi.yaml
  generated/
  migrations/
  cmd/
  internal/
    common/                 # Shared state, authentication and cross-feature helpers
    public/accounts/        # Sign-in, invitations, registration and account lifecycle
    admin/accounts/         # Directory, access, sessions and deletion
    admin/preferences/      # Administrator profile/preferences/password handling
    admin/announcements/    # Publishing and recipient-banner endpoints
    admin/osm/              # Regions, updates, settings and storage
    admin/settings/         # Application settings and Helm inspection
    user/sources/           # Source configuration and connection checks
    user/sync/              # Ingest, jobs, progress and notifications
    user/workouts/          # Summary, workout log, filters and exports
    user/stats/             # Consistency and coverage reports
    user/maps/              # Selection, coverage, route/tile and diagnostic endpoints
    testsupport/            # Reusable synthetic fixtures and HTTP/database helpers
```

Shared state is constructed once. Feature handler groups share that instance, and the public server
composes their generated-interface methods. Internal packages may use the common foundation; the
foundation must not import feature handlers. Cross-feature helpers move to the foundation rather
than introducing cycles or coupling an ordinary-user package to administrator implementation.
Feature-local helpers stay beside their handlers where dependencies permit.

Operational exports retain their existing public import path. This facade is intentional API
compatibility, not a second implementation. Unit/integration tests stay with their owning features
and share reusable fixture support. External test packages prevent fixture-to-composition import
cycles.

## Behavioral Preservation

- Preserve every generated server-interface method and all URL/operation IDs.
- Preserve SQL string literals, transaction isolation, session/account fences, replica/primary
  routing, leases, limits, cancellation and delivery semantics.
- Make only the internal symbols required by package boundaries accessible. Formerly private struct
  fields must retain their serialization behavior; a visibility change must not expose fields
  through JSON or change decoding.
- Keep public documents and Swagger assets embedded from their existing paths. Update source/test
  references only where files actually move.
- Preserve one instance of mail delivery, avatar, tile, diagnostic and storage services, with the
  same constructor/shutdown behavior and metrics names.
- Keep production secrets and private GPS out of fixtures and reports.

## Verification Plan

1. Record a clean checkpoint and baseline test inventory before changing packages.
2. Map declarations, receivers and dependencies; identify the shared state and cross-feature helper
   closure before creating packages.
3. Move implementation and fixtures, update imports and verify the generated server interface
   against the composed server at compile time.
4. Compare SQL literals and serialized fixture behavior, and run gofmt, generated checks,
   package/unit tests and repository-wide compile/test checks.
5. Run applicable disposable database integration suites. Skipped opt-in tests are reported as
   skipped, not claimed as passes.
6. Verify public/health/Swagger endpoints, independent sessions, roles, CSRF,
   source/ingest/workout/map/report/admin contracts and shared-service lifetimes.
7. Build and deploy affected services under the existing compatibility/image-tag conventions. Audit
   readiness, resources and public endpoint behavior. Record operational receipts in Development
   Progress.

## Baseline

The API package unit suite passes before reorganization. Database-dependent tests require their
existing explicit fixture environment variables. Dependency analysis confirms that authentication,
range/preferences, identifiers, HTTP feedback and the service state are shared across feature
groups; those boundaries need extraction before handlers can become independent Go packages.

## Implemented Layout And Validation

The package split is implemented with internal feature handler groups and one shared runtime. The
root server composes those groups and has a compile-time assertion against the generated server
interface. Constructors, operational exports, documents, Swagger assets and migration locations
retain their existing entry points. Generic middleware is in the common foundation; test fixtures
read the OpenAPI document through its existing public endpoint instead of exposing a mutable
implementation variable.

Implementation tests are colocated in external test packages. Reusable helper types/functions live
in `internal/testsupport`; that package is not imported by production handlers. Internal visibility
changes preserve previously private fields' JSON exclusion explicitly. New tests verify one shared
runtime across all handler groups, JSON exclusion of internal state and the foundation's dependency
direction.

### Passing Checks

- `go test ./api/...`, repository-wide `go test ./...`, generated-contract checks and
  formatting/diff checks pass without opt-in database variables.
- The baseline inventory has 233 top-level tests; all are retained, with three new organization
  guards. No baseline test is silently lost by package moves.
- Production non-import/non-tag string literals match the checkpoint exactly, including SQL text,
  response messages, route fragments and metric names.
- OpenAPI, generated code and migrations have no implementation-contract changes.
- Contributing examples and source links follow the moved implementations. A repository-wide Go test
  also exposed one stale UI source-path reference from the earlier UI move; the reference now points
  to the same map implementation.

### Disposable Database Results And Limitations

The initial opt-in sweep records 1,191 passing test/subtest events and 18 skipped events, with
additional failures. Those failures are not represented as passes. Several were fixture setup
issues: shared administrator state across suites, missing role URLs, strict database-name guards or
insufficient fixture setup privileges.

Fresh database clones were then used for paired checkpoint/refactored runs. Eighteen cases were
compared, with an additional restricted-role Stats rerun. Account/authentication, access controls,
administrator preferences/password reset, Helm inspection, account lifecycle/recovery, regional
generation labels, diagnostic cleanup, timezone handling and Stats pass before and after. No paired
case introduces a new failure.

Seven cases reproduce existing assertion failures on both implementations: account-purge inventory,
displayed fit metadata, map readiness expectations, the removed cadence-label projection, and three
job-lineage/cycle expectations. These are retained baseline issues, not fixed by changing SQL or
business rules in an organizational refactor. The durable-limit projection case requires its
separate preseeded worker-completion fixture and remains unverified here.

The later [M10 closeout](development-progress.md#milestone-10-closeout) fixes the account-purge
inventory defect and reruns the complete deletion/retry/re-registration journey successfully, with
announcement recipient-removal response checks. That new result supersedes only the purge failure;
the other paired baseline failures and the durable-limit fixture limitation remain recorded for M13
verification.

Operational rollout and endpoint receipts are recorded in
[Development Progress](development-progress.md). This reorganization targets source comprehension;
no request-speed improvement is claimed.

## Database And OSM Internal Packages

The same facade-and-feature approach now applies to `internal/database/` and `internal/osm/`.
Existing API, worker, controller and command callers keep their import paths. The public package
roots contain delegation functions, constant/error aliases and type aliases rather than a second
copy of implementation state. Methods remain attached to their owning implementation types; public
struct fields and JSON contracts do not change.

### Database Layout

```text
internal/database/
  connection.go             # Stable public connection/reader entry points
  readiness.go              # Stable Ready/OSMReady/version entry points
  internal/
    connection/             # Pools, tracing/metrics, reader routing and error privacy
    readiness/
      database.go           # Version and exact composed runtime gate
      composition_test.go   # Cross-feature query assembly
      database_test.go      # Global version/feature-threshold contracts
      accounts/             # Accounts, purge, console, notifications and announcements
      base/                 # Foundational runtime object/privilege contract
      coverage/             # Deferred generations, cohorts, metadata and route gaps
      ingest/               # Durable ingest phase contract
      maps/                 # Canonical display, language, tiles and LOD
      osm/                  # Application-side OSM catalog contract
      sources/              # Source-check contract
      tasks/                # Bounded task-history contract
      testsupport/          # Shared migration-body fixture helpers, test imports only
```

Connection implementation and tests move together, including the pool metric/tracer checks split
from the former mixed `database_test.go`. Each readiness feature owns its unit and native tests in
the same directory as its SQL contracts. External `_test` packages can import the composed gate
without creating a production dependency cycle. Only the three global version/threshold/assembly
tests remain at the readiness root; source/ingest-specific cases from the old mixed test file move
to their respective features. Shared purge-body inspection lives in `testsupport`, which production
code cannot import. The orchestrator exposes internal `CoreSQL`/`FullSQL` descriptors for those
tests and assembles the same expressions in the same order.

No runtime query is replaced with an existence-only check. Role-specific grants, owner/ACL/RLS,
function-body hashes, minimum runtime and migration-ledger checks retain their exact behavior. The
deployed compatibility profile for deferred processing admission is still applied explicitly at its
relocated coverage descriptor; this reorganization does not activate that separate feature.

### OSM Layout

```text
internal/osm/
  catalog.go                # Stable provider/catalog/promotion entry points
  matching.go               # Stable matcher and route-catalog entry points
  processing.go             # Stable updater, store, task/progress and evaluation types
  storage.go                # Stable metric/preflight/usage types and operations
  schema.go                 # Stable schema/migration entry points
  common.go                 # Stable shared observation type
  internal/
    catalog/                # Provider discovery/download, sync, naming, promotion events
    matching/               # Candidate/graph/copy readers, replica and route-catalog fences
    processing/             # Managed build engine, pipeline/store, checkpoints and progress
    storage/                # Metric configuration/querying, usage and storage guards
    schema/                 # OSM version compatibility and migration application
    common/                 # Observation data and credential-safe failure rendering
    testsupport/            # Small shared HTTP mocks, test imports only
  migrations/               # Existing registry and embedded SQL path preserved
  timezone/                 # Existing standalone package path preserved
  testdata/                 # Existing SQL baseline and fixture assets preserved
```

Managed catalog projections remain with processing because they expose build/update state; provider
catalog parsing and synchronization belong to `catalog`. Storage depends only on common
observations/safe errors, while processing composes storage and catalog. Matching remains
independent of the build engine. The common package imports no feature implementation.

Feature implementation and tests move together. Cross-stage locality/identity fixture checks live
with the matching catalog fixture they exercise. Only the reusable HTTP transport/body mocks move to
`testsupport`; production imports of that package are forbidden. Relative fixture paths are updated
for the deeper directories, including the selective-filter test in the unchanged migration registry.
No SQL fixture or canonical stage template is moved or rewritten.

### Boundaries And Preservation

Go's `internal` boundary restricts each implementation tree to its parent package subtree. New root
organization tests additionally reject feature imports of their own facade, orchestration in public
delegation functions, copied rather than aliased public types, common-to-feature dependencies and
production imports of test fixtures.

The refactoring baseline includes the earlier functional fixes. Preservation audits compare that
working-tree baseline, rather than silently reverting to the last commit:

| Contract | Before And After |
|---|---|
| Public Database declarations | All 8 names/kinds retained |
| Public OSM declarations | All 136 names/kinds retained |
| Original Database top-level tests | All 83 names retained |
| Original OSM top-level tests | All 168 names retained |
| New checks | One organization guard per public package |
| Non-import production string literals | Exact multiset unchanged, including all SQL and error text |
| Assembled core readiness query | Exactly 113,228 bytes; SHA256 `be979675085440cad08d72ea1559666c8e9aa28d9338d0fcb0d2adb1344928c7` |
| Assembled full readiness query | Exactly 233,748 bytes; SHA256 `346011a22d5dc51dcde027d33f3294087ba6861ff0845fc424728946cd5d3ce8` |

The package move changes no schema version, migration source, persisted job state, SQL stage fence,
matcher rule, batch policy or runtime permission. The 25,000-key proximity candidate policy is an
earlier separately tested change retained by the new processing package, not a consequence of this
reorganization. Public task slices still refer to the same implementation-backed metadata; no new
configuration registry, cache or runtime singleton is introduced.

### Verification

Use recursive package targets now that the root is a facade:

```sh
go test ./internal/database/... ./internal/osm/...
go test ./...
```

The repository-wide suite passes. Disposable PostgreSQL/PostGIS verification separately applies
fresh APP schema 33 and OSM schema 12, then passes the administrator foundation/readiness/isolation
journey, matcher-copy equivalence at five limits, attribution resizing, proximity winner/edge
equivalence with unaligned reconnect/resume, and the 25,000 / 1 / empty-checkpoint candidate bound.
These checks use owned fixture databases; they do not inspect private GPS or modify live accounts.
The fixture pod is removed when verification finishes.

This is a targeted native verification matrix, not a claim that every optional integration or
performance test was rerun. Earlier paired baseline limitations retain their recorded scope. Rollout
receipts and the final regional queue observation are recorded in
[Development Progress](development-progress.md). Organizational audit/build/native receipts are
under `/tmp/opencode/internal-reorganization/`.
