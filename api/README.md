# API Source Layout

The package root constructs the HTTP server and retains public operational entry points. REST
contracts live in `openapi.yaml` and `generated/`; database migrations remain in `migrations/`.

- `internal/common/`: shared runtime, authentication, service state and helpers used across feature
  boundaries.
- `internal/public/accounts/`: public account lifecycle and owner profile flows.
- `internal/admin/`: accounts, preferences, announcements, OSM and settings.
- `internal/user/`: sources, sync/jobs, workouts, statistics and maps.
- `internal/testsupport/`: reusable synthetic fixtures for colocated external unit/integration test
  packages.

Go's `internal` rule restricts these implementation packages to callers under `api/`. Applications
outside this subtree use the root API entry points.

Run the complete API suite with `go test ./api/...`. Database-backed cases retain their explicit
disposable-fixture environment requirements. See the
[reorganization plan](../docs/api-reorganization.md) for dependency boundaries, behavioral
invariants and verification results.
