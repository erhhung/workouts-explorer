# Focused OSM Processing Improvements

## Findings And Scope

Small source-policy changes do not explain every large regional-build regression. The identity-edge,
propagation, rewrite and validation stage templates were unchanged between the compared runs. Growth
in source bytes and segment count was about one tenth of one percent. Those facts exclude a
proportional workload growth explanation, but do not identify one historical storage/cache cause.

The commit diff also corrects a tempting explanation: all-occurrence clipping already existed before
the slower run. The changed clipping code mainly adds locality-priority selection; that stage
already explicitly selected 64MB work memory. Its entire slowdown cannot be attributed to a 4MB
startup default.

The focused pass targets demonstrated access-path and checkpoint gaps while preserving source
geometry, final identity, scope rules and resumability. It does not change matching policy or
activate coverage reconciliation.

## Dedicated Writer Memory

The updater configures PostgreSQL startup options for both Go writer connections and SQL-client
subprocesses: 64MB `work_mem`, 256MB `maintenance_work_mem`. Explicit URL/inherited options retain
their existing precedence. These are server memory settings scoped by the client session, not memory
allocated to Go. No global setting or HA restart is needed for them.

`shared_buffers` is different: it is a server startup setting. Infrastructure operators configure it
consistently across HA members and plan the rolling restart. Keep global work memory conservative
for large connection counts; the OSM connection profile should not increase memory budgets for every
application. The application does not modify PostgreSQL HA playbooks, PVCs or pod limits.

## Components And Hook Discovery

Compression and assignment now walk `(group_id,segment_id)`, matching the existing component primary
key. Four-link pointer jumping reduces repeated compression passes without changing the monotonic
minimum-root fixed point.

Hook discovery is a separate 250,000-edge keyset phase, using the retained edge ordering index.
Component parents remain frozen throughout discovery; per-root minimum parents merge associatively
before 100,000-root application batches. Final connected-edge verification is also keyset-batched.
Temporary key tables are analyzed. No terminal compression unit hides a whole-region join/group.

## Rewrite And Spatial Work

### Candidate Pair Work Is Not Bounded By Output Pairs

The runtime `identity-proximity/candidates` unit now admits up to 25,000 named-road input segments;
roads and edges retain their 500,000-key limits. The canonical SQL retains its original batch
literal and semantic fence. Runtime rendering changes only that literal, and progress replanning
preserves the committed UUID cursor, batch count and processed rows while recounting remaining
units. The reported total still includes the final empty-key/checkpoint pass.

A Nevada build sample had 347,551 named segments across 57,806 identity groups, with a largest group
of 1,329 segments. There are 16,365,455 possible within-group unordered pairs before spatial
pruning; that is an upper bound, not a measured comparison count. The query performs bounding-box
and geographic proximity checks, computes exact distance, sorts to choose deterministic winners per
source-way pair and upserts the winners. The stage ledger accounts for 191,200 winner records. With
the previous 500,000-key candidate limit, that input fit in one substantive unit taking about three
hours; the final empty pass took about two seconds.

This is not the interrupted-unit elapsed projection defect. The executor log and independent APP
start/settled events agree on one uninterrupted long unit. Historical host metrics show substantial
I/O pressure during that interval, but statement statistics, operator timing and historical wait
samples are unavailable, so they do not prove a particular index choice or sort spill.

The earlier focused propagation/rewrite/clipping pass did not tune proximity. The new 25,000-key
runtime limit is a conservative checkpoint calibration, not a hard wall-time guarantee. Native tests
compare complete winners/edges against canonical batches, reconnect across an unaligned resize,
preserve the checkpoint fence and verify 25,001 candidate keys run as 25,000 / 1 / 0 units. Further
optimization should profile the join/index path in an isolated representative fixture. Smaller
batches alone do not guarantee less total work or a measured regional speedup. Preserve distance
predicates, deterministic winner selection and existing stage-fence/resume compatibility.

### Rewrite, Slivers And Clipping

Rewrite uses 100,000-row units and writes directly into its replacement table. Only narrow aggregate
metadata is materialized by `RETURNING`, rather than a second copy of every geometry and JSON value.
Bounded indexed join probes remain intentional: a tested hash-plan variant rescanned too much data
and was rejected. Source-key verification, swap, logical index, individual table cleanup and
statistics are separate cursor phases. Logical-path statistics use a larger sample target before
downstream planning.

Sliver discovery first stages the sparse eligible UUID set, preserving the exact municipality/county
and geometry predicates while avoiding joins for every irrelevant regional segment. Runtime size
replanning follows that eligible set.

Clipping batches use 2,000 candidate UUIDs. Batch edge geometry has spatial and segment indexes so
boundary hits need not be compared against every edge of the same source line. Every occurrence
along retraced lines retains the original fraction calculation and lineage. Native
hole/overlap/retrace fixtures pass.

## Fast Sealed Promotion

OSM migration 012 adds candidate validation proofs while retaining minimum runtime compatibility.
Legacy candidates still use legacy promotion.

At validation start, candidate-table statement triggers and a manifest establish a revision/DDL
fence. Any INSERT, UPDATE, DELETE or TRUNCATE invalidates the proof. The manifest covers relation
files, columns, constraints, indexes and trigger definitions. Validation completes the existing
batched data checks and seals the measured report under that fence.

The prevalidated publication function requires the same report, revision, completed validation fence
and manifest under candidate locks. It then switches prepared partitions and publication metadata
without recounting and regrouping the region. Data, DDL, report or fence mutation after validation
is rejected. Concurrent-reader lock waits remain possible; quick publication does not bypass
PostgreSQL locking or weaken validation.

## Progress Accuracy

The API reconstructs actual unit start/settled intervals and intersects them with active executor
intervals. This avoids charging interleaved compression work to the hook phase. Completed repeated
tasks show all recorded units instead of the last convergence pass's counter. Existing control rows
and historical timestamps are not rewritten; the correction is a read projection.

Logical task identities remain compatible. Logs and durable cursors identify new subphases such as
`hook-discover`, `verify-edges`, rewrite verification/swap/ cleanup, and validation sealing. See
[Resumable OSM Rebuild](osm-resumable-rebuild.md).

## Verification And Measured Limits

Repository-wide tests and generated checks pass. Disposable PostgreSQL/PostGIS tests verify
checkpoint/reconnect continuation, component membership, exact geometry/identity hashes, resized
attribution output, clipping lineage, writer session settings and sealed publication rejection
cases.

A 500,000-segment synthetic chain/group fixture produced identical final hashes:

| Operation | Previous Templates | Focused Pass |
|---|---:|---:|
| Propagation | 214.6 s | 174.4 s |
| Rewrite | 47.5 s | 22.3 s |

The previous profile used 4MB work memory; the focused pass used the scoped 64MB profile as well as
the algorithm changes. These are combined results from separate fixture runs, not isolated
attribution of gains to memory alone. Small fixtures showed extra checkpoint overhead and were not
uniformly faster. The synthetic case has simple geometry and does not predict a full regional wall
time. Clipping/sliver output equivalence is verified; no regional speedup factor is claimed for
those changes without a full new run.

Sealed publication in small prepared fixtures took approximately 40-80ms. The function's
data-size-dependent work was moved into fenced validation; it still performs bounded
catalog/manifest checks and normal partition locking.

## Rollout And Resume Boundaries

Completed SQL fences remain immutable. A paused candidate may use the new image only when all
already-started/completed stage fences match. Unstarted stages may use their new templates.
Image/tool/importer/derivation fences still apply; no cursor is silently reset or mixed with a new
implementation.

Coverage-policy activation is a separate operation. A release containing these processing
improvements can retain the deployed matching policy and admission compatibility profile while the
next policy remains staged. Operational image, schema and resume receipts belong in Development
Progress.
