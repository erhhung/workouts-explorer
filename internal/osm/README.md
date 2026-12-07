# OSM Packages

The public `osm` package preserves existing entry points and aliases the implementation types so
their method sets, fields and serialization contracts remain available at the same import path.

| Implementation | Responsibility |
|---|---|
| `internal/catalog` | Provider discovery/download, catalog sync, display naming and promotion events |
| `internal/matching` | Candidate/graph/copy readers, replica fences and route-region catalog readiness |
| `internal/processing` | Updater/pipeline/store, managed build projections, progress, storage operations and checkpointed identity work |
| `internal/storage` | Storage metric configuration, observations, usage and fail-closed space/primary checks |
| `internal/schema` | OSM schema compatibility and migration application |
| `internal/common` | Shared storage observation and credential-safe failure rendering |
| `internal/testsupport` | Small shared HTTP mocks, imported only by tests |

The migration registry and timezone package retain their existing paths. Semantic SQL templates
remain under `osm/`; test fixtures remain under `internal/osm/testdata/`. Moving Go packages must
not alter those stage fences or persisted generation cursors.

Run all relocated checks with `go test ./internal/osm/...`. Native processing, storage and matcher
tests keep their opt-in database guards and are colocated with their feature implementation. See
[the reorganization record](../../docs/api-reorganization.md#database-and-osm-internal-packages) for
dependency boundaries and verification results.
