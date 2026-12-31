# Architecture

## Purpose And Design Drivers

Workouts Explorer is a self-hosted application for turning archived fitness activities into workout
history, interactive maps and geographic exploration reports. Each person owns a private account;
administrators manage accounts and shared public map data through a separate workspace.

The design serves small installations with potentially large activity histories. The important
scaling problem is the volume of route points and spatial processing, rather than a large number of
simultaneous users. Its main architectural drivers are:

- Keep the interactive application responsive while imports, matching and map maintenance run.
- Protect health data, location history and source credentials across account boundaries.
- Make long-running work durable, observable and recoverable after interruption.
- Keep public OpenStreetMap data separate from private activity and derived Coverage evidence.
- Reuse PostgreSQL and the operator's existing infrastructure to limit operational complexity.

## System Overview

The application is a modular monorepo with independently operated runtimes. The browser uses a Go
API for private data and commands. Background processes consume durable database work, and a private
tile service renders large geospatial layers. A separate controller runs public-map maintenance in
short-lived Kubernetes Jobs.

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
flowchart LR
    accTitle: Workouts Explorer system overview
    accDescr: The browser uses the UI and API, background workers process private activities against public OSM data, and a controller runs isolated map updater Jobs.
    Browser[Browser] --> Gateway[HTTPS ingress or gateway]
    Gateway --> UI[Static React UI]
    Gateway --> API[Go API]
    Browser --> BaseMaps[Public base-map provider]
    API --> AppDB[(Application PostgreSQL / PostGIS)]
    API --> Tiles[Martin private tiles]
    Tiles --> AppDB
    Workers[General and Coverage workers] <--> AppDB
    Workers --> Sources[Server archives / iCloud Drive]
    Workers --> OSMDB[(Public OSM PostgreSQL / PostGIS)]
    API --> SMTP[SMTP service]
    Controller[OSM job controller] <--> AppDB
    Controller --> Jobs[OSM updater Jobs]
    Jobs --> OSMDB
    Jobs --> Provider[Public OSM region provider]
    linkStyle default stroke:#888888,stroke-width:2px;
```

The diagram groups background workers for readability; the general and Coverage workers run in
separate processes. Browser traffic uses one origin: the gateway routes application pages to the UI
and API/Swagger requests to the API. The API is the authorization boundary for every private tile.

### Runtime Responsibilities

| Runtime | Responsibility | Principal Relationships |
|---|---|---|
| UI | Owner and administrator workspaces, maps, reports and task controls | Calls the API; renders public base maps and authorized private layers |
| API | Authentication, authorization, bounded reads, commands, uploads and private tile forwarding | Uses the application database, SMTP and Martin; optionally reads OSM for diagnostics |
| General worker | Source checks, synchronization, file ingestion, deletion and related maintenance | Claims database work; reads private sources and shared upload scratch |
| Coverage worker | Route matching and reconciliation of desired Coverage | Reads public OSM data and commits private evidence to the application database |
| OSM controller | Reconciles approved map-maintenance requests with Kubernetes Jobs | Uses application control state and narrowly scoped Kubernetes permissions |
| OSM updater Job | Downloads, imports, derives, validates and promotes public regional map data | Uses public providers, OSM writer access and temporary processing storage |
| Martin | Produces private route and Coverage vector tiles | Executes approved PostGIS tile functions in the application database |
| Helm configuration collector | Publishes a sanitized view of the installed release | Reads the designated Helm release and updates a snapshot consumed by the API |

The UI, API, shared worker and OSM updater have coordinated container images. General workers,
Coverage workers and the OSM controller reuse the worker image with distinct entry points, roles and
resource settings. Martin is a separate supporting service. Source folders describe code ownership;
they do not imply one process per folder or a separate service for every feature.

## Technology Choices And Rationale

### Application And Browser

| Technology | Role And Reason For Selection |
|---|---|
| Go | API and background processing. Streaming I/O, explicit cancellation and bounded concurrency fit large imports and spatial workloads while keeping runtime overhead modest. |
| Chi and `net/http` | HTTP routing and middleware. A small standard-library-compatible foundation keeps request ownership and authorization visible. |
| `pgx` and explicit SQL | PostgreSQL access. Spatial joins, account scope and aggregate queries are central to the product and benefit from reviewable SQL and direct PostGIS capabilities. |
| OpenAPI and `oapi-codegen` | The API contract, generated Go interfaces/types and request validation. A shared contract keeps browser clients, Swagger and backend behavior aligned. |
| React and TypeScript | Interactive workspaces and typed client models. They support reusable controls and complex retained view state without moving domain authority into the browser. |
| Vite and nginx | Build the SPA and serve its static assets independently of the API. Development proxying preserves the same-origin request model. |
| TanStack Query | Server-state fetching, invalidation and refetching. It provides consistent loading/error behavior while session-owned caches prevent cross-identity state reuse. |
| Product-owned CSS and selected Radix primitives | Accessible interaction foundations with application-specific presentation. Shared wrappers, semantic HTML and design tokens keep tables, dialogs, menus and themes consistent. |
| MapLibre GL JS | Browser map rendering and interaction. It combines configurable public map styles with private vector layers without requiring the application to operate a base-map service. |

The UI uses product-owned table components and semantic HTML. Atkinson Hyperlegible Next is bundled
with the UI for readable, consistent typography without a browser dependency on an external font
host. The [UI style guide](ui-style-guide.md) defines the shared interaction and visual language.

The UI fully supports desktop, iPad-sized and iPhone-sized screens, including touch, orientation,
keyboard, zoom and accessibility in both themes. The owner has accepted iPhone-sized UI/UX
verification. Shared responsive shell, table, paging and Map components adapt to the available
space, with **440 x 956 CSS pixels** retained as the primary iPhone portrait browser reference. The
[responsive contract](functional-spec.md#feature-use-the-responsive-interface) owns adaptation
behavior; the [acceptance guide](tablet-ui-acceptance.md#current-policy-full-iphone-support) and
[development progress](development-progress.md) retain the recorded browser, native Simulator and
owner-review evidence.

### Data And Processing

| Technology | Role And Reason For Selection |
|---|---|
| PostgreSQL and PostGIS | Transactional storage, spatial indexes, geometry processing and reporting. Keeping related private data and derived results together supports atomic updates and account isolation. |
| PostgreSQL job queue | Durable asynchronous work with transactional enqueueing, claims and recovery. It uses the same source of truth as the business records and avoids a separate message-broker consistency problem. |
| Martin | Efficient PostGIS-backed vector tiles. Its function-based interface supports dense route rendering while the API retains end-user authentication and account scope. |
| Osmium, osm2pgsql and PostGIS | Public OSM ingestion and derivation. Osmium filters regional extracts, osm2pgsql imports their provenance and geometry, and PostGIS builds query-efficient matching data. |
| Rclone | iCloud Drive transport. Its existing backend handles provider-specific access while the application controls credentials, job lifetime, staging and durable import state. |
| SMTP | Invitation, recovery, announcement and administrative e-mail delivery through an operator-supplied mail service. It keeps delivery integration portable. |

Indexed relational and spatial queries serve the current search and reporting requirements. The
architecture deliberately keeps queueing, read models and consistency within PostgreSQL rather than
adding a broker, distributed cache or search cluster for the intended installation size.

### Delivery, Operations And Verification

| Technology Or Tool | Role And Reason For Selection |
|---|---|
| OCI containers and Kubernetes | Independent runtime resources, restart behavior and isolated OSM processing Jobs. Heavy work can be constrained separately from interactive traffic. |
| Helm and Argo CD | Declarative installation and GitOps reconciliation. Configuration ownership stays explicit and repeatable across application processes. |
| Goose | Ordered, reviewable database migrations run by dedicated setup work. Application processes check compatibility rather than racing to migrate at startup. |
| Gitea Actions, Buildah and Harbor | The repository's development verification, container build and registry workflow. They integrate with the existing self-hosted delivery environment. |
| OpenTelemetry | Optional vendor-neutral instrumentation and export. Application telemetry can join the operator's collector, metrics, tracing and dashboard stack. |
| Go tests, Vitest and Testing Library | Backend contracts, database integration and UI state/interaction checks using tools native to each application layer. |
| Playwright with Chromium | Automated desktop-sized browser checks for navigation, maps, keyboard/pointer interaction and responsive light/dark layouts. Reproducible browser sessions support regression verification. |
| Xcode Simulator and `ios_webkit_debug_proxy` | Safari/WebKit verification on simulated iPad-sized and iPhone-sized touch devices. The simulator supports touch, orientation and viewport checks, while the proxy enables Safari inspection and automation. |

Browser verification uses both targets to cover desktop Chromium and iPad/iPhone Safari behavior,
including their different rendering engines and input models.

Exact dependency versions and build commands belong in the dependency manifests and
[contributor guide](../CONTRIBUTING.md). Architecture decision records explain the principal
tradeoffs: [stack](decisions/001-technology-stack.md),
[UI foundation](decisions/006-ui-foundation.md) and
[private tile server](decisions/012-martin-private-vector-tiles.md).

## Data Ownership And Storage

### Private Application Data

The application database owns identities, sessions, preferences, sources, jobs, workouts, raw route
observations, retained matching evidence, report projections, notifications and administrative
control state. Account-owned records carry account scope so authorization remains explicit in both
application code and database policies.

Imported activities are normalized into one domain model. Provider identity and source provenance
remain distinct from user-facing labels. Repeated imports update the same activity when appropriate;
source ownership prevents duplicates, and pending-deletion fences protect active cleanup. Completed
deletion permits later reimport from the original input, recreating missing activities under new
identities while retaining the deletion audit.

### Shared Public Map Data

The OSM database contains public regional geometry, provenance, topology and map-maintenance state.
It contains no private workout records or account credentials. Matching may use configured OSM read
replicas; writes and promotion use the writer path. Reader selection and replica policy are explicit
deployment choices.

Matched geometry and relevant public-map metadata are copied into the application database. This
keeps private maps and reports independent of cross-database joins and preserves usable results when
an OSM refresh fails or public source data is temporarily unavailable.

### Working Files

Server-mounted archives remain owner source inputs. API upload intake and general workers share a
scratch filesystem so accepted browser files survive individual process restarts and reach ordinary
ingestion. Transfer readiness is recorded durably before a worker may consume a file.

Source transport and OSM updater processes also use bounded temporary working storage. Scratch is
processing space, not a permanent workout or public-map archive; cleanup follows durable completion,
cancellation and recovery state. Credentials and decrypted transport configuration have a shorter,
job-scoped lifetime than the imported activity records.

## Main Data Flows

### Authentication And Interactive Reads

1. The shared sign-in screen authenticates an owner or the separate administrator identity.
2. The server-confirmed role selects its workspace and independent session realm.
3. The browser requests bounded Summary, workout, Map, Stats or administrative views from the API.
4. The API derives authorization from the session and reads the appropriate database projection.
5. Session-owned UI caches and data-revision checks prevent stale or foreign responses from
   replacing the active view.

The UI retains visited workspaces and their controls while loading expensive sections on first use.
Inactive workspaces suspend unnecessary polling. The API remains authoritative for data access and
mutation regardless of cached state or visible controls.

### Imports And Browser Uploads

1. An owner starts synchronization, or the scheduler identifies a due connected source.
2. The API records durable work and captures the source configuration required for that execution.
3. A general worker discovers eligible files and streams them through bounded staging and parsing.
4. Each committed workout transaction updates normalized activity, provenance and derived data.
5. Committed routes hand off eligible Coverage work independently of unfinished source transfers.
6. Job state drives progress, notifications, retries and cleanup in Data Sync.

Browser uploads enter through authenticated API intake and durable upload inventory, then join the
same ownership, deduplication and Coverage pipeline. Retrying a transfer and retrying an import are
distinct operations, coordinated through durable acceptance and processing checkpoints.

### Coverage And Reporting

The Coverage worker resolves the public map data needed by a route and matches its ordered
observations against eligible path topology. An in-process Go sequence matcher and bounded graph
search use PostGIS candidate queries; a separate routing service is not required for this design.

Matching records the target route, map generations and effective policy. Results become visible only
after the worker verifies that those inputs and its execution authority are still current. Raw
observations remain separate from inferred matches, so an uncertain or unavailable match does not
rewrite the source route.

Retained evidence supports canonical road/path/park entities, distinct-workout counts, visit dates
and New Coverage reports. Transactionally maintained projections and prepared read contexts make
these views reusable across date ranges. Map and Stats contexts have independent lifetimes, so
opening or closing a map does not own a report's history.

Reconciliation compares desired and applied metadata. Changes in routes, public map generations or
matching policy identify work to refresh; unchanged targets reuse valid evidence. A failed refresh
can coexist with a usable previously applied result. The [readiness model](coverage-readiness.md)
distinguishes prerequisites, processing and result currentness.

### Private Map Rendering

The browser fetches public style and base-map resources from the configured provider. Private route
and Coverage layers follow a separate path through the authenticated API, Martin and approved
PostGIS functions in the application database.

Private map requests are scoped to the owning session and prepared selection. Authorization is
checked independently of cached tile payloads. Database-backed spatial filtering, prepared geometry
and bounded tile delivery keep large histories from being sent as one browser-sized dataset.
MapLibre renders those layers alongside the public base map.

Coverage evidence, display grouping and visible workout selection have separate responsibilities:
selection changes what is drawn, while canonical history determines the entity's visit statistics.
The same display identity connects the map, Road Coverage table, highlights and report navigation.

MapPage owns the raw-route endpoint source and raster symbol sprites. Both endpoint symbols retain
fixed CSS-pixel sizing and viewport rotation/pitch alignment. Start has a 24px opaque circle and
26px maximum soft footprint in a 28px logical frame. Finish retains its 22px opaque square, adds a
1px outward rounded-contour fade for a 24px soft footprint, and uses a 26px frame with 1px
transparent padding beyond the fade. The finish uses a conventional 3px outer-radius rounded box.
Border contours come from uniform insets with correspondingly reduced radii, not independent 3px
radii. Its concentric-square gradient is clipped by those rounded outer corners without changing the
marker's dimensions. Start uses a radial gradient with a flat 3px-radius core; finish uses
concentric square contours with a flat 2px-half-side core. The start blends its fill into slate
across an explicit radial boundary band; the finish blends slate over continued red fill in its
inner border strip and uses solid slate outside. Both outlines are theme-independent. Filtered
raw-route membership, focus/hover ownership and mode-specific opacity/fade remain independent of the
sprite representation. Style restoration reinstalls images and layers without changing the
finish-before-start order or direction-marker readiness policy. The
[endpoint contract](functional-spec.md#route-endpoint-markers) owns the exact geometry and colors.

### Browser Live Location

Live location is a browser-only Map capability. `useCurrentLocation.ts` owns the foreground
geolocation watch, permission/visibility lifecycle, position validation, foreground recovery,
absolute compass preference and travel-heading fallback. It publishes the first position immediately
and coalesces later position/heading changes to one update per second. Watch callbacks are not
periodic guarantees: an authorized last-known valid position remains in memory for the current Map
session without a 30-second age gate. Preserve its real acquisition timestamp. Foreground recovery
probes run after 30 seconds of quiet through bounded `getCurrentPosition` requests with a 15-second
timeout and at most one request in flight. Transient failures schedule a 5-second retry; a newer
healthy acquisition can restore the normal quiet interval. Native one-shots cannot be canceled, so
the in-flight lock survives a foreground pause until the request settles. Acquisition generations
fence late callbacks and results. Transient watch errors, unavailable positions and timeouts keep
the last valid position. Actual denial or a missing API clears it. Hidden documents and inactive
retained tabs pause subscriptions, timers and recovery work, retaining the position for immediate
display and refresh on return. No initial position means no marker/control. Geolocation may prompt
when Map opens; an iOS compass permission request belongs only to the user's recenter gesture. The
independent five-second compass expiry does not expire the position.

`currentLocationOverlay.ts` owns native MapLibre GeoJSON sources, the geodesic accuracy polygon,
heading sprite and theme-specific radial-gradient dot sprites. The fixed-pixel dot symbol uses
viewport rotation and pitch alignment; its fill and border stay circular as the camera tilts. This
replaces the earlier circle-layer implementation. Only the geographic accuracy polygon and heading
cone follow camera tilt. The dot has a flat 2px-radius center, a nominal 9px fill radius and a
nominal 3px border giving a 24px opaque diameter. Its approved blue edge color occurs at radius
8.5px, then blends into the theme border color at radius 9.5px. Sprite colors derive from
floating-point RGB endpoints before rasterization; the functional contract's hex colors describe the
rounded endpoints. Each theme's blue adjustments are relative to the original base blue, not another
gradient stop.

The overlay handles smooth shortest-path position/heading interpolation, reduced-motion snapping and
style-resource restoration. It does not own the camera or depend on route sources. `MapPage.tsx`
connects the hook and overlay to the retained map and supplies `preferences.theme` for sprite
selection, independently of base-map appearance. Theme changes update visual resources without
resetting the live fix, camera or active position/heading interpolation. Style/family changes and
reloads retain or reconstruct the appropriate sprites and layers. MapPage also owns the shared
recenter control and one-shot camera transition. Explicit zero padding places the fix at the actual
canvas center while preserving bearing and pitch. When the actual activation zoom is 12 or lower,
the same transition zooms to 15; above 12, it omits a zoom override and preserves the exact
fractional zoom. Recenter uses the current last-known valid position, without a position-age gate.
This does not enable follow mode.

The same control owns a hidden hold-release copy gesture. A qualifying stationary pointer release
over the button, or Space/Enter release while it remains focused, invokes the clipboard API directly
in the release event with the current last-known valid position formatted as six-decimal latitude
and longitude. Position age alone does not cancel the gesture. The two-second threshold does not
authorize a timer-triggered clipboard write: synchronous release ownership preserves Safari's user
activation. Hit testing uses the physical release point, not a capture-retargeted event target.
Movement, multitouch and lifecycle/fix invalidation cancel the gesture. The hold consumes its
compatibility click independently of copy success, so it cannot also enter the ordinary
recenter/zoom/compass path; a later independent tap retains that path. Missing support and
synchronous or asynchronous clipboard errors are contained quietly. This gesture reuses the existing
button without a hint, toggle or additional control.

Sprites retain four-times raster resolution at pixel ratio 4. Location and start use a 28px logical
frame and 112px RGBA image. Finish uses a 104px image in its 26px frame. All enlarged frames leave
1px transparent padding beyond the outward feather without scaling the opaque marker geometry.

The circular start and location dot encode CSS `radial-gradient`-equivalent color stops directly
into native WebGL RGBA sprite pixels, without DOM markers or CSS filters. Location stops are the
flat center through radius 2px, approved blue edge at 8.5px and theme border at 9.5px. Start stops
are the flat center through radius 3px, approved green edge at 8.5px and slate at 9.5px. The 1px
edge-to-border interpolation bands straddle the nominal fill boundaries; 2.5px of solid border
remains outside each band. A separate outward coverage ramp keeps location fully opaque through
radius 12px before reducing alpha to zero at 13px, and keeps start opaque through radius 12px before
reducing alpha to zero at 13px. Preserve the full existing opaque border, including its color blend,
rather than fading inward. Both 26px soft footprints are distinct from the 24px opaque diameters.
Subpixel averaging weights RGB by alpha, then stores straight RGBA. MapLibre premultiplies those
typed image bytes before GPU upload; do not double-premultiply caller RGB. This composites the
border-colored ramp without dark or colored fringes. It is explicit color/alpha construction, not
whole-marker blur or a DOM/CSS filter. The rounded finish square retains its opaque gradient and
border construction; its signed distance also supplies a 1px outward opacity ramp around straight
sides and rounded corners.

`mapPresentation.ts` reconciles map-rendered groups from bottom to top: provider geometry,
background paths, focused paths, direction arrows, attention blink, provider labels, route
endpoints, then current location. Within location, accuracy sits below heading and the dot. DOM
controls, panels and popups remain above the canvas. Location fixes and sensor state otherwise stay
in browser memory; only the explicit copy gesture writes formatted coordinates to the system
clipboard. The feature neither persists fixes in local storage, transmits them over the network nor
logs them. It adds no API or durable database state. Exact rendering, acquisition and control
requirements belong in the
[live-location contract](functional-spec.md#browser-live-location-and-recenter).

### Public Map Maintenance

1. An administrator chooses a provider-qualified region and requests preparation or refresh.
2. The API records the request; the OSM controller creates an approved updater Job.
3. The updater downloads public data, imports it, derives matching structures and validates a
   candidate generation.
4. Validated data is activated atomically, retaining the previous usable generation until the
   replacement is ready.
5. Required finalization and cleanup complete before the administrator sees a successful update.
6. Catalog changes notify ordinary Coverage reconciliation that relevant private results may need
   refreshing.

Checkpoints make maintenance resumable. A failed candidate does not erase the active map dataset or
already retained private Coverage. Public providers receive regional data requests rather than
private GPS tracks. See [region operations](osm-region-updates.md) and
[OSM derivation decisions](decisions/008-osm-import-and-segment-identity.md).

## Jobs, Consistency And Recovery

The application database is the durable coordination boundary. Claims, leases and execution fences
ensure that an interrupted or superseded worker cannot commit results after another execution has
taken over. Work is split into bounded units so progress and recovery do not depend on one long
transaction or a live browser connection.

Ingest and Coverage have parent/child work hierarchies. The parent represents a user operation;
children preserve independent source or route outcomes. Successful children remain successful when
another child fails, and retries target eligible remaining work.

Data changes and their visible progress commit together. Desired state, actual execution state and
applied evidence are distinct, allowing truthful partial-success, stale-result and retry behavior.
Cancellation prevents further work at safe boundaries; already committed irreversible deletion is
not presented as restored data.

Interactive reads use explicit preparation and revision-aware caching rather than silently starting
expensive recomputation. Derived projections update with their underlying evidence, and stale
requests cannot overwrite newer state. Detailed transitions belong in the
[job state machine](job-state-machine.md), [ingest contract](ingest-reprocessing.md) and
[upload design](workout-file-uploads.md).

### Time

Source timestamps and available source offsets are retained separately from workout-local dates and
the owner's presentation preferences. This distinction supports calendar reporting without changing
the recorded identity of an activity. The functional specification defines the exact display and
date-filter behavior.

## Security Boundaries

The [data security guide](data-security.md) explains protected data, account-password storage,
source encryption and the split between application safeguards and operator responsibilities.

- **Owner versus administrator:** management rights expose bounded identity, lifecycle and usage
  projections. They do not create a capability to browse another person's workouts, routes, sources
  or private diagnostics. Owner and administrator sessions, CSRF values and browser caches remain
  independent.
- **Application versus database:** account authorization is mandatory in the API and worker.
  PostgreSQL row-level security provides an additional account boundary, with transaction-local
  context and separate least-privilege roles for runtimes, tiles and migrations.
- **Credentials versus stored data:** source configurations and job snapshots use authenticated
  envelope encryption. The keyring is supplied separately through Secrets; private transport files
  and decrypted values are confined to authorized processing lifetimes.
- **Browser versus internal services:** the browser receives allowlisted public configuration and
  authorized resources. Database topology, Martin and Kubernetes control APIs stay internal.
- **Domain commands versus infrastructure:** only the OSM controller can launch its approved Jobs. A
  separate Helm collector reads the designated release and publishes sanitized configuration; the
  API does not need Kubernetes credentials for that view.

Local authentication uses password hashing and revocable server-side sessions. Browser mutations use
the session-cookie/CSRF protocol; API clients can use bearer authentication. Standard cryptographic
libraries implement password and source-secret protection. The detailed choices are recorded in the
[authentication](decisions/005-public-authentication-and-email-delivery.md),
[session](decisions/004-session-cookie-bearer-and-csrf-protocol.md),
[account isolation](decisions/002-tenant-isolation-and-database-roles.md) and
[source encryption](decisions/007-source-configuration-encryption.md) decisions.

## Deployment And Operations

Kubernetes runs independently constrained API, general worker, Coverage worker, controller, UI and
tile processes. One browser origin is routed by an ingress or gateway. Databases, SMTP, source
mounts, TLS and public base-map access are operator-provided dependencies.

Helm values and Secrets define deployment configuration. Argo CD can reconcile that desired state;
domain settings exposed by the administrator UI remain a separate, bounded application concern. The
Helm inspector shows sanitized release configuration without becoming an infrastructure editor.

Schema changes run as dedicated migration work before incompatible application code serves traffic.
Runtimes verify the required database contract at readiness. Coordinated images, database backups,
encryption-key retention and a tested recovery path are therefore part of deployment ownership. The
[migration guide](database-migrations.md) defines the procedure.

OpenTelemetry instrumentation can export request, runtime, database and Coverage signals to the
operator's collector and monitoring stack. UI and Martin metrics use supporting collectors when
configured. Logs and durable job diagnostics serve different purposes: operational logs explain
process behavior, while retained owner-visible records explain a specific operation. Sensitive
payloads, credentials and GPS traces are excluded from diagnostics.

Liveness reports process health; readiness reports whether a runtime can serve its owned workload.
An unavailable source, SMTP service or telemetry exporter does not by itself turn the interactive
application into an outage. Capacity and alert behavior require workload-specific verification;
component separation alone is not a performance guarantee.

## Detailed References

| Concern | Reference |
|---|---|
| Observable product behavior | [Functional specification](functional-spec.md) |
| Administrative workflows | [Administrator UI specification](admin-ui-spec.md) |
| Privacy, credentials and operator trust | [Data security](data-security.md) |
| API requests and responses | [OpenAPI contract](../api/openapi.yaml) |
| Component source ownership and development | [Contributor guide](../CONTRIBUTING.md), [API layout](../api/README.md) |
| Matching rules and evaluation | [Matching decision](decisions/009-coverage-matching-rules.md), [evaluation guide](coverage-matcher-evaluation.md) |
| Canonical display and reconciliation | [Display identity decision](decisions/013-canonical-coverage-display-identity.md), [reconciliation decision](decisions/014-metadata-driven-coverage-reconciliation.md) |
| Schema changes and recovery | [Database migrations](database-migrations.md) |
| Installation and configuration | [Helm guide](../helm/README.md) |
| Instrumentation and monitoring | [Telemetry guide](telemetry-and-monitoring.md) |
| Delivery planning and historical evidence | [Implementation plan](implementation-plan.md), [development progress](development-progress.md) |
