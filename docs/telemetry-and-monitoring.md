# Telemetry And Monitoring

This guide explains how to configure, verify and interpret Workouts Explorer's observability
integration. It describes instrumentation and operator dependencies; dated measurements and delivery
receipts belong in [development progress](development-progress.md) or focused acceptance reports.

## Integration Switch

Helm telemetry is opt-in through `otel.enabled`, which defaults to false. When enabled, configure an
OTLP endpoint and the required CA trust. The chart enables Go export and includes UI/Martin metrics
collector sidecars. `otel.collector` controls their image and resources, not an independent enable
switch.

```yaml
otel:
  enabled: true
  endpoint: grpcs://otel.example.com:4317
  environment: production
  serviceNamespace: workouts-explorer
```

For directly run Go processes, `OTEL_EXPORTER_OTLP_ENDPOINT` selects export. An unset or empty
endpoint disables it. Helm translates its enablement setting into the runtime environment; a
nonempty chart endpoint alone does not opt the release in.

The chart does not provision an observability backend. Collector endpoints, metrics storage, trace
storage, dashboards and alert delivery must be supplied and configured by the operator. Telemetry
export failure does not by itself make the interactive application unready.

## Component Coverage

| Component | Available Signals | Important Boundary |
|---|---|---|
| API | HTTP, Go runtime, database/pool and private tile-forwarding instrumentation | Request success is not proof that a map finished rendering |
| General worker | Shared runtime/database/health instrumentation and durable job progress | Not every ingest, scheduler or deletion operation has its own application metric |
| Coverage worker | Shared instrumentation plus dedicated queue, duration, outcome, control, retry and ownership signals | Local execution metrics do not replace durable backlog/completion statistics |
| UI/nginx | Native request and connection metrics collected by a sidecar | SPA fallback HTML is not a metrics endpoint |
| Martin | Native HTTP metrics collected by a sidecar | The tile server remains internal and does not authenticate product users |
| OSM and setup Jobs | Job status, logs and durable database checkpoints/receipts | Short-lived Jobs do not automatically inherit the long-running Go services' telemetry lifecycle |
| Databases and storage | Application client signals plus separately configured infrastructure metrics | PostgreSQL server/filesystem exporters are infrastructure-owned |

Use the [Coverage metrics reference](coverage-metrics.md) for detailed interpretation and the
[job contract](job-state-machine.md) for durable progress.

## Current Collection

```mermaid
---
config:
  theme: base
  themeVariables:
    primaryColor: "#ffffff"
    primaryTextColor: "#111111"
    primaryBorderColor: "#888888"
    lineColor: "#888888"
    defaultLinkColor: "#888888"
    edgeLabelBackground: "#ffffff"
---
flowchart TB
    accTitle: Telemetry collection and consumption
    accDescr: Application telemetry and UI/Martin collector metrics reach the operator collector over OTLP. Metrics support dashboards, rule evaluation and alerts; traces reach the trace backend.
    API["API"] --> AppOTLP["Application OTLP export"]
    General["General worker"] --> AppOTLP
    Coverage["Coverage worker"] --> AppOTLP
    UI["UI nginx loopback status"] --> UISidecar["UI collector sidecar"]
    Martin["Martin loopback metrics"] --> TileSidecar["Tiles collector sidecar"]
    AppOTLP --> Collector["Operator collector"]
    UISidecar -->|Metrics over OTLP| Collector
    TileSidecar -->|Metrics over OTLP| Collector
    Self["Collector self-telemetry"] -->|OTLP| Collector
    Collector --> Metrics[("Metrics backend")]
    Collector --> Traces[("Trace backend")]
    Metrics --> Grafana["Grafana dashboards"]
    Metrics --> Rules["Rule evaluation"]
    Rules --> Alerts["Alert delivery"]
    linkStyle default stroke:#888888,stroke-width:2px;
```

The sidecars collect metrics, including their own health telemetry. Go services provide the
application trace/metric instrumentation. Application logs remain a separate logging channel.

### Private DNS And Reachability

Verify connectivity from the process or pod that exports telemetry. Workstation reachability,
successful DNS resolution or an open TCP port alone does not establish authenticated export.

Check the complete path:

1. The configured hostname resolves to the intended destination from the application namespace.
2. Network policy and routing permit the chosen protocol and port.
3. The process trusts the issuing CA and the server certificate matches the configured hostname.
4. The collector accepts the expected OTLP transport and authentication.
5. The intended metric and trace backends receive the application's signals.

Go gRPC export verifies the server certificate and uses the configured public CA trust. Sidecars
receive public CA material rather than database client private keys. Use the deployment's supported
TLS configuration; do not substitute an insecure transport to make a connection probe pass.

### Service Identity And Cardinality

Keep API, general worker, Coverage worker, UI, tiles and collector self-telemetry distinguishable by
their service/resource identity. Environment and service namespace labels allow one backend to
separate installations without confusing a collector with the application it observes.

Application dimensions should remain bounded. Account IDs, workout IDs, coordinates, source paths,
provider payloads and credentials do not belong in metric labels. Use configured request routes
rather than raw private URLs, and retain existing error redaction in traces and logs.

### UI And Martin Endpoints

nginx exposes loopback-only `stub_status` for its collector. It is native nginx status text, not
Prometheus exposition. A browser-facing `/metrics` path may simply return the SPA and must not be
used as evidence of metrics delivery.

Martin exposes its native `/_/metrics` endpoint inside the tile pod. The sidecar scrapes it locally;
the API does not proxy it and the browser does not call it. Preserve the tile service's network and
database privilege boundaries when configuring collection.

## Implemented Metric Inventory

Library-provided HTTP/runtime/database signal names depend on their instrumentation and collector
translation. Inspect the exported series and the shipped dashboard queries together rather than
assuming an OTLP instrument and its Prometheus series use identical spelling.

Dedicated Coverage instruments are defined in `worker/coverage_metrics.go`:

| Instrument | Meaning |
|---|---|
| `coverage.queue.age` | Creation-to-first-claim delay for a route job |
| `coverage.matcher.duration` | Matcher evaluation duration, separate from preparation and persistence |
| `coverage.route.duration` | Post-claim attempt duration including admission and cleanup |
| `coverage.admission.wait` | Time spent seeking matcher admission, including unsuccessful exits |
| `coverage.route.outcomes` | Confirmed durable terminal outcomes |
| `coverage.control.calls` | Lease and admission control results |
| `coverage.retry.attempts` | Observed recovery, explicit retry and timeout-backoff attempts |
| `coverage.stale.rejections` | Terminal transitions rejected by ownership fencing |
| `coverage.route.inflight` | Locally claimed attempts, including admission and cleanup |

Duration instruments use seconds. Interpret retries and terminal outcomes according to their defined
event boundaries: a worker finishing local computation is not proof that persistence was accepted.
Local in-flight work is not a database-wide pending-work gauge.

## Historical SQL Statistics

Durable database state answers questions that process telemetry cannot reliably reconstruct after
restarts: outstanding work, oldest eligible targets, retained attempts, applied results and
checkpoint progress. Read those values through scoped, bounded queries or approved projections.

Avoid exporting private records or inventing a second authoritative job state from counter
differences. A counter reset, restarted exporter or missing interval can invalidate such arithmetic.
Expensive GPS or map-data scans do not belong in routine health checks or metric collection.

## Dashboards

The application ships dashboard definitions under `deploy/grafana/`. Helm's
`grafanaDashboards.enabled` controls their ConfigMaps; an existing Grafana installation must
discover and import them. Disable publication in disposable/test releases when shared dashboard
identifiers would otherwise replace the primary installation's dashboards.

The [dashboard guide](../deploy/grafana/README.md) describes panel/query ownership. Application
dashboards and infrastructure dashboards answer different questions: container health, filesystem
capacity and database replication complement application latency, queue and processing signals.

For missing data, distinguish disabled instrumentation, failed collection, incorrect labels and an
operation that has not occurred. Do not silently replace unknown state with a healthy-looking zero.

## Pyrra Application SLOs

`pyrraSLOs.enabled` optionally creates objectives for API availability, API latency, tile success
and tile latency. It is disabled by default. Targets and evaluation window are chart values, not
measured promises.

### Preconditions

- The Pyrra CRD and controller are installed.
- The required metric series reach the backend with labels matching the objective selectors.
- A compatible rule evaluator processes Pyrra's generated rules.
- Recording and alert results reach the intended query and alert-delivery systems.
- Any namespace-sync or virtual-cluster integration preserves resource ownership and discovery.

The application chart does not create those infrastructure systems. Rendering a valid objective or
seeing an application metric is not proof of rule evaluation, burn-rate behavior or alert delivery.
Validate numerator/denominator semantics, missing-data behavior and routing using controlled cases.

These objectives cover service request signals. They do not establish browser render latency,
complete private-map delivery, ingest throughput, Coverage freshness or regional rebuild capacity.

## Storage Monitoring

OSM processing can use external filesystem metrics for storage admission, and the administrator
Storage usage view combines configured measurements with database object sizes. This integration is
configured separately from general OTLP export.

Distinguish database/relation bytes from filesystem capacity and free space. A primary-aware metric
must describe the database writer's actual storage. Replica, stale, missing or ambiguous samples
must not be treated as permission to start a storage-heavy batch. See the
[OSM operations guide](osm-region-updates.md) for blocking and recovery behavior.

## Logs And Durable Diagnostics

Application logs use Go's shared logging configuration. JSON is the normal machine-readable format;
`logging.format` or `LOG_FORMAT` selects the supported alternative. Retain bounded structured error
categories and request correlation without logging private payloads or credentials.

Owner-visible Job Events/Logs are durable, validated application records. Their retention follows
the corresponding job/account lifecycle. Kubernetes pod logs serve process troubleshooting and have
their own infrastructure retention. Neither channel is permission to browse another owner's data.

## Sources And Verification

Use the versioned source as the configuration authority:

- `helm/values.yaml` and templates: enablement, collectors, dashboards and optional objectives.
- `internal/telemetry/`: Go initialization and transport behavior.
- HTTP/database instrumentation and `worker/coverage_metrics.go`: emitted application signals.
- `deploy/grafana/` and `deploy/acceptance/`: dashboard queries and verification fixtures.

Verify each layer independently: source instrumentation, exporter transport, collector processing,
backend series/traces, dashboard queries, rule evaluation and alert delivery. Use explicitly
configured test endpoints and synthetic data. Record the environment and workload when reporting
results, and keep deployment-specific hosts and credentials out of public documentation.
