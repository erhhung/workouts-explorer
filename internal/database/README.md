# Database Packages

The public `database` package preserves the existing connection, OSM-reader redaction and runtime
readiness entry points. Its files delegate to protected implementation packages:

- `internal/connection`: pools, tracing, safe metrics, replica-only checkout and error
  classification.
- `internal/readiness`: the runtime version and exact composed APP readiness gate, with only the
  cross-feature assembly/version tests at this level.
- `internal/readiness/{accounts,base,coverage,ingest,maps,osm,sources,tasks}`: immutable feature SQL
  descriptors and colocated unit/native integration tests used by the composed readiness gate.
- `internal/readiness/testsupport`: shared migration-body fixture helpers imported only by tests.

Only this package subtree can import those implementations. Keep callers on the public facade and
keep implementation dependencies directed inward. Do not grant runtime access or relax readiness
contracts to accommodate a package move.

Run all relocated checks with `go test ./internal/database/...`, not just the facade directory. See
[the reorganization record](../../docs/api-reorganization.md#database-and-osm-internal-packages) for
boundaries, preservation checks and native verification scope.
