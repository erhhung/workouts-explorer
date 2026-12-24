# OSM Read Replicas

## Scope

This guide describes OSM reader credentials, TLS, reader selection and the optional strict
standby-only policy. Matching reads and public-map writer operations use separate connection paths.
When standby-only mode is enabled, unavailable replicas do not silently authorize primary reads.

The chart default is `osm.useReadReplicasOnly: false`; an installation can enable the stricter
policy explicitly. Shared PostgreSQL HA provisioning remains infrastructure-owned. Validate the
configured endpoints from the actual application pods, and follow the
[migration guide](database-migrations.md) when changing database/runtime compatibility.

## Configuration And Secret Selection

The current chart contract separates connection policy from Secret selection. These are defaults,
not instructions to enable the feature:

```yaml
osm:
  useReadReplicasOnly: false
  writerDatabaseSecret:
    name: workouts-explorer-database
    key: osmDatabaseUrl
  writerDatabaseTLSSecret: workouts-explorer-database-tls
  autoAddRegions: false
worker:
  osmDatabaseSecret:
    name: workouts-explorer-database
    key: osmReaderDatabaseUrl
coverageWorker:
  osmDatabaseSecret:
    name: workouts-explorer-database
    key: osmReaderDatabaseUrl
api:
  coverageDiagnostics:
    databaseSecret:
      name: workouts-explorer-database
      key: osmReaderDatabaseUrl
```

`osm.useReadReplicasOnly` is a global **boolean connection policy only**, not a per-worker or
per-account flag, never a Secret selector or endpoint override. Helm passes it as
`OSM_USE_READ_REPLICAS_ONLY` to all three reader Deployments. Runtime configuration parses a
boolean, defaults an unset/empty value to false, and rejects malformed values without echoing their
contents. API diagnostics select an OSM URL and mount their database TLS Secret only when
diagnostics are enabled.

| Reader | Complete Secret reference | OSM URL environment variable | Default name | Default key |
|---|---|---|---|---|
| General worker | `worker.osmDatabaseSecret` (`name`, `key`) | `OSM_DATABASE_URL` | `workouts-explorer-database` | `osmReaderDatabaseUrl` |
| Coverage worker | `coverageWorker.osmDatabaseSecret` (`name`, `key`) | `COVERAGE_WORKER_OSM_DATABASE_URL` | `workouts-explorer-database` | `osmReaderDatabaseUrl` |
| API diagnostics, if enabled | `api.coverageDiagnostics.databaseSecret` (`name`, `key`) | `API_OSM_DATABASE_URL` | `workouts-explorer-database` | `osmReaderDatabaseUrl` |

Each reader **always selects its own name and key**, independently of its application-database
`databaseSecret` and the other readers, regardless of the boolean. Sharing default names does not
create inheritance: changing an application Secret or one reader reference does not change any other
reference. Both `name` and `key` must be nonempty; a key alone is not a complete reference. True
enforces the strict standby-role policy described below. False uses normal pgx driver behavior with
the same selected URL: a reader URL can still be selected, and an operator-chosen all-node URL can
connect to the primary if its own `target_session_attrs` permits it. False does not force primary
routing, switch to a writer key or erase a URL's standby requirement. Component TLS mounts remain
selected by `worker.databaseTLSSecret`, `coverageWorker.databaseTLSSecret` and
`api.coverageDiagnostics.databaseTLSSecret`, respectively.

The chart references existing Secrets; it does not create credentials. Secret member names such as
`osmReaderDatabaseUrl`, `osmDatabaseUrl` or an installation-specific `osmDbUrl` are aliases for
stored URL values, not database roles or policy switches. The URL determines the actual login and
connection parameters. An existing shared Secret can retain application, reader and writer URL
members together; separating references does not require splitting Secrets. A dedicated OSM reader
role can instead have its URL in a separate Secret, selected independently by each reader with its
existing reader TLS property. Retain application and writer members and verify that the selected
reader member is present in each selected reader Secret (once if shared). If it already exists, do
not recreate or overwrite it merely to follow this guide. Never read or publish credential values to
check selector names.

### Writer Selection

OSM migration and timezone-import hooks use only `osm.writerDatabaseSecret.name` and
`osm.writerDatabaseSecret.key` for `OSM_MIGRATION_DATABASE_URL`, mounting
`osm.writerDatabaseTLSSecret` at `/tls/prod-db`. Their defaults are `workouts-explorer-database`,
`osmDatabaseUrl` and `workouts-explorer-database-tls`. They no longer borrow the general worker's
OSM key, Secret name or TLS selector. The selected writer URL must use a role authorized for OSM
migrations/imports; a standby-only URL or read-only login cannot serve that purpose. The three
long-running OSM connections are readers, not a route for writer work. Read-only
transactions/routing alone do not prove least-privilege login permissions.

The operator CLI keeps its existing environment names and defaults:

| Operator environment | Writer selector | Default |
|---|---|---|
| `OSM_DATABASE_SECRET` | Writer Secret name | `workouts-explorer-database` |
| `OSM_DATABASE_KEY` | Writer URL member | `osmDatabaseUrl` |
| `OSM_DATABASE_TLS_SECRET` | Writer TLS Secret | `workouts-explorer-database-tls` |

These are **writer selectors**, including the database options described by
`scripts/osm-update-operator.sh --help`. Operator update/import/identity Jobs retain their
separately supplied writer connection and receive no reader-policy flag. Operator environment
selectors are independent of Helm reader references and are not automatically synchronized with Helm
writer settings either. Supply non-default writer selectors explicitly; the CLI must not parse
private Helm values to infer them. Application-database URL selectors, including
`worker.databaseSecret.key`, are unrelated and unchanged, as are source snapshots, transport and
file concurrency.

### Existing Values And Minimal Example

The former component key-only properties are **removed** from the closed schema, which rejects them
rather than silently ignoring them. There are no migration aliases or automatic conversions. The
operator must privately convert any local overrides using this historical source mapping:

| Removed source property | Former borrowed Secret name | Current complete reference |
|---|---|---|
| `worker.osmDatabaseKey` | `worker.databaseSecret.name` | `worker.osmDatabaseSecret.name` and `.key` |
| `coverageWorker.osmDatabaseKey` | `coverageWorker.databaseSecret.name` | `coverageWorker.osmDatabaseSecret.name` and `.key` |
| `api.coverageDiagnostics.osmDatabaseKey` | `api.databaseSecret.name` | `api.coverageDiagnostics.databaseSecret.name` and `.key` |

For each reader, explicitly set the intended Secret name and reader URL key, then remove its old
source property. To retain a previously selected location, copy the formerly borrowed name into the
new reference; it is no longer borrowed at render time. An explicit API diagnostics override still
naming a writer member must be deliberately changed to a reader member, as must equivalent worker
overrides. Defaults cannot correct retained explicit values. Set separate writer name/key/TLS
selectors explicitly if their historical worker-derived values differed from the defaults; the
existing writer contract is unchanged.

Historical migration note: `osm.readerDatabaseKey` was already removed from the unshipped global-key
design, has no compatibility alias and is rejected by the closed schema. The deployed v12 release
has no such property from this feature, but the operator must remove it if present in a locally
prepared values file.

Use a complete, freshly reviewed values file rather than `--reuse-values`, which can retain a stale
removed property or old component overrides. Verify the reader entry already exists, or provision it
privately if absent, without changing application or writer members. Preserve existing
connection-pool settings and the intended reader profile during this selector-only conversion.
Agents must not inspect or edit ignored local values, keyrings or credential values to perform these
operator checks.

This minimal values fragment demonstrates strict policy plus all three reader selectors. The reader
selectors are intentionally redundant with their defaults; it is not a complete deployment values
file and contains no URLs or credentials:

```yaml
osm:
  useReadReplicasOnly: true
  autoAddRegions: false
worker:
  osmDatabaseSecret:
    name: workouts-explorer-database
    key: osmReaderDatabaseUrl
coverageWorker:
  osmDatabaseSecret:
    name: workouts-explorer-database
    key: osmReaderDatabaseUrl
api:
  coverageDiagnostics:
    databaseSecret:
      name: workouts-explorer-database
      key: osmReaderDatabaseUrl
```

Replica-only mode requires `osm.autoAddRegions: false`. Helm rejects true/true; `config.LoadOSM` and
Coverage-worker configuration reject `OSM_USE_READ_REPLICAS_ONLY=true` with
`OSM_AUTO_ADD_REGIONS=true` as unsupported. API diagnostics do not implement auto-add. Automatic
region addition remains deferred, and manual public-data writer Jobs stay independent.

## Headless DNS And Verified TLS

The intended direct OSM endpoint is `database.example.invalid:5432`, in `postgresql`, **not**
`monitoring`. The supplied infrastructure observation has all three Ready data nodes (`role: data`)
behind the headless Service, including the primary. Kubernetes readiness and that label do not
identify a standby. Discover the complete current A/AAAA set dynamically; do not pin pod IPs or
assume two fixed replica endpoints survive promotion/replacement.

The existing database certificate's wildcard parent SAN `*.database.example.invalid` covers the
headless Service hostname. A pod FQDN such as `<pod>.database.example.invalid` adds another label
and is **not** covered by that wildcard. Keep the original headless hostname as TLS `ServerName`
while connecting to resolved addresses. Do not replace it with an IP/pod hostname, disable
verification or use a plaintext fallback to work around a SAN failure. Verify the actual CA chain,
hostname and client certificate privately; certificate renewal/lifetime is operational state, not a
fixed expiration date to record here.

Placeholder-only reader URI shape for the selected private Kubernetes Secret key:

```text
postgresql://<OSM_READER_ROLE>:<URL_ENCODED_PASSWORD>@database.example.invalid:5432/osm?sslmode=verify-full&sslrootcert=/tls/prod-db/ca.crt&sslcert=/tls/prod-db/tls.crt&sslkey=/tls/prod-db/tls.key&connect_timeout=5&target_session_attrs=standby
```

Substitute credentials only through the approved private Secret workflow, never in Helm values,
committed manifests, argv, shell history or public receipts. Retain the TLS/authentication
parameters appropriate for the existing role; the illustration is not a credential or proof that
password/client-certificate authentication succeeds directly. Direct PostgreSQL `pg_hba.conf` and
role authentication may differ from Pgpool, so an existing Pgpool URL is not sufficient probe
evidence. Reader-only routing also does not provision a least-privilege login: production OSM reader
permissions remain a separate security requirement.

### Virtual-Cluster Forwarding Boundary

The app-owned [development DNS artifact](../deploy/dev/otel-dns.yaml) specifies only
`database.example.invalid:1053`, forwarded to host DNS `10.43.0.10`. Do not forward the whole
`database.example.invalid` zone: the virtual cluster's private application database uses that
namespace too. Preserve existing `monitoring.example.invalid` and `example.invalid` forwards. Merge
the additional entry into the existing `coredns-custom` data; do not apply a partial ConfigMap as a
replacement for other owned entries.

DNS implementation, probing and final evidence are owned by the reachability section linked above.
This documentation change does not edit/apply that artifact or the shared infrastructure. DNS
caching can delay endpoint changes; dynamic discovery is not a promise of instantaneous failover.

## Connection Policy

`database.OpenOSMReader` first uses `pgxpool.ParseConfig`, preserving the supplied URL's
authentication, CA/client certificate settings and ordered host/TLS fallback configuration. The
strict policy then:

- Copies and shuffles **all** resolved A/AAAA candidates for each new physical connection, without
  mutating the resolver-owned slice or TLS settings. It resolves again for a new connection; pooled
  connection reuse does not rediscover DNS for every job.
- Requires `pg_catalog.pg_is_in_recovery()` to return true in `ValidateConnect`. The flag overrides
  URL `target_session_attrs`, including `primary` and `prefer-standby`; there is no client-side
  primary fallback. Adding `standby` to the URI expresses intent but is not the enforcement
  mechanism.
- Rechecks the role in `PrepareConn` on pool checkout. A promoted pooled connection is destroyed and
  acquisition retries within pgxpool's bounds; a failed role query rejects acquisition. Session
  `default_transaction_read_only` is set to `on`; matcher snapshots remain
  repeatable-read/read-only.
- Bounds DNS/role probes to five seconds under the caller's context and supplies five-second
  connect/ping defaults when absent. Caller deadlines bound an entire acquisition; multiple address
  attempts are not one guaranteed five-second total connection time.

An acquired connection or held transaction stays on the same physical backend, even if it is
promoted. The policy checks connection/checkout boundaries; it cannot physically prevent promotion
during a transaction or reroute in-flight SQL. The next checkout rejects that now-primary backend.
Standby replay conflicts may delay or cancel a snapshot; a replica snapshot does not lock the remote
primary against promotion.

Role probes use unnamed extended-protocol `ExecParams`, avoiding named prepared statement churn and
query-tracer exposure of raw role-check errors. Connect and pool-acquire traces retain safe
operational outcomes/cancellation/SQLSTATE while hiding connection metadata. Caller-side
`RedactOSMConnectionError` masks driver connection errors narrowly, preserving ordinary workload SQL
diagnostics rather than treating every SQL failure as a routing error. Do not publish raw driver
errors, role/authentication details or private URLs while probing.

## Coverage Lag And Admission

Replica-only Coverage runs a five-second OSM reader preflight **before claiming** a route child.
With no usable standby, the cycle reports a safe failure and leaves queued work unclaimed instead of
draining the queue into terminal failures.

After a claim and matcher-slot admission, snapshot initialization has separate five-second attempts
with two-second polling between attempts. Missing or lower target-region heads are
`ErrMatcherReplicaNotReady`, not proof of a genuinely newer generation. Heads are checked before
decoding full metadata, so lagging incomplete metadata cannot falsely terminalize the child. If any
target is missing or behind, a mixed ahead/behind vector waits too. Once every target is visible, a
genuinely newer active head produces normal supersession rather than stale coverage persistence.
Numeric rollback detection is unsupported; reconciliation must establish authoritative targets after
deliberately promoting an older ID.

The claim and slot heartbeats remain alive while waiting. There is no matcher execution budget for
catch-up: the current source default six-minute initial match budget starts only after a valid
target snapshot is obtained. `coverageWorker.routeTimeout` configures only the initial budget
(runtime range five seconds through ten minutes). Timeout-only selective retries use
`min(max(initial, 10 minutes), 15 minutes)` on the first retry and fifteen minutes on the second and
later retries, never doubling six minutes to twelve or shortening a longer initial budget on the
first retry. Other retry reasons reset the count. The default seven-minute lease is a renewable
ownership TTL, not the match budget; twenty-second heartbeats support retries longer than the TTL.
The initial budget plus ten seconds must remain strictly below the lease duration. This policy is
deployed; earlier dated repair and release receipts retain their original three-/six-/ten-minute
policy. Cancellation, lease loss and shutdown still interrupt waiting; authentication, permission
and caught-up invalid-metadata failures are not silently treated as replication lag.

Rejected lagging snapshots discard their physical connection before releasing it, so the next
attempt can discover another caught-up standby instead of repeatedly reusing the same lagging idle
connection. Reconciliation independently fences readiness against the application's observed
promotion head and resolves that head and region generations within one replica snapshot. A stale
reader cannot advance the campaign cursor or publish obsolete readiness; the existing campaign retry
remains in place.

**Waiting retains the matcher slot.** With an existing global limit of two, even a few waiters can
occupy all admission capacity and block ready matches or API diagnostics. Reconciliation and System
readiness can also lag public-data promotion because their reads use replicas. A Ready pod does not
prove that its OSM snapshot has the target generations. API diagnostics retain their bounded
synchronous timeout/admission contract; they do not gain the durable runner's catch-up wait policy.

## Catalog Metadata Fences

[ADR 0014](decisions/014-metadata-driven-coverage-reconciliation.md) defines catalog revision
fencing alongside promotion-event fencing. Both prevent a lagged reader from publishing outdated
selection or matching authority.

`osm_catalog.route_region_catalog_state` provides a singleton transactional revision,
legacy-compatible full fingerprint, selection fingerprint, active heads and configured-region
metadata. Generated `boundary_sha256` and `geographic_area_m2` are calculated on catalog writes, not
per GPS point. Relevant region/generation triggers serialize head publication, suppress unchanged
head UPDATEs and exclude progress/timestamp/storage-only changes. Selection proof covers every
catalog ID, configured flag, boundary and configured-active presence, including
competing/unconfigured polygons, but excludes replacement generation numbers. Exact selection proof
can therefore rebind selected active heads without GPS; missing/changed proof cannot.

`ReadRouteRegionCatalog` and `ResolveRouteRegionsWithCatalog` read catalog head, promotion head and
any ROI data in one physical backend's read-only Repeatable Read snapshot. Both the APP-observed
event floor and catalog revision floor must be visible. The latter also includes the maximum durable
route-proof revision, so a newer source-preparation proof cannot be overwritten by an older global
observation. APP rechecks that floor under its catalog lock; lower revision/event is rejected, and
equal revision with a different full fingerprint raises `40001`. An input-valid raw selection proof
must be rebound against this fenced catalog before reuse, even when it predates global observation.

Lagged snapshots are discarded for reacquisition, never treated as proof of unavailable maps,
obsolete selection or permission to advance a campaign cursor. Strict replica-only policy has **no
primary/writer fallback** and no legacy unfenced catalog path. Independent APP/OSM snapshots still
do not provide cross-database latest-state atomicity. Default 30-second idle catalog/claim polling
requires no provider geometry or GPS scans when unchanged; executor preflight, health and role-check
queries remain. UI Running-job polling is unrelated.

Use the [migration guide](database-migrations.md) for compatible contract changes. Schema readiness,
replica routing and measured workload capacity are separate verification concerns.

## Operational Verification

Verify DNS, TCP, certificate trust, database authentication and reader eligibility separately from
the runtime's actual network context. A workstation probe or a healthy replication process does not
prove that a worker can open an authorized matching snapshot.

Exercise replica loss, replay lag, primary changes, cancellation and snapshot cleanup using a
disposable dataset or controlled operator test. Preserve reader policy and existing workload limits
during validation. Reopening a snapshot or renewing a lease must not permit stale writes.

Reader routing and matching capacity are separate checks. Use the
[matcher evaluation guide](coverage-matcher-evaluation.md) for workload evidence and
[telemetry guide](telemetry-and-monitoring.md#private-dns-and-reachability) for
collection/reachability diagnostics. Keep dated observations in development progress or focused
results.

## Verification Boundaries

Verify flag/default parsing, complete Secret references, DNS candidate discovery, TLS, primary
rejection under standby-only policy, held-transaction affinity and cancellation/cleanup. Use
disposable PostGIS fixtures for stale/missing heads, catch-up waits, lease renewal, admission races
and superseded targets.

Physical replication, promotion, authenticated in-pod routing and representative throughput require
their own environment checks. Simulated heads are not evidence of those properties, and skipped
database tests are not passes. The [contributor guide](../CONTRIBUTING.md#osm-reader-verification)
defines focused verification ownership; dated observations belong in development progress.
