# Workouts Explorer Helm Chart

![Version: 0.1.0](https://img.shields.io/badge/Version-0.1.0-informational?style=flat-square) ![Type: application](https://img.shields.io/badge/Type-application-informational?style=flat-square) ![AppVersion: 0.1.0](https://img.shields.io/badge/AppVersion-0.1.0-informational?style=flat-square)

Install Workouts Explorer on Kubernetes to browse workout routes, synchronize workout files, and
track road coverage.

## What This Chart Installs

- **UI and API:** the browser application, accounts, and workout data.
- **Ingestion worker:** imports workouts from configured sources.
- **Coverage worker:** matches workout routes against OpenStreetMap data.
- **Tile server:** serves the application's private map layers.
- **OSM controller and jobs:** download and process map regions.
- **Helm configuration collector:** publishes sanitized values for administrator inspection.

Database setup jobs and optional monitoring resources are included. PostgreSQL, SMTP, container
images, and credential Secrets must be supplied separately.

## Before You Start

Have the following ready:

- A Kubernetes cluster, `kubectl`, and Helm 3.
- Two reachable PostgreSQL databases with PostGIS: one for application data and one for
  OpenStreetMap data.
- Enable `btree_gist` in the application database's `public` schema before migrations:
  `CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;`. This trusted extension needs
  database `CREATE` privilege, not superuser. Use a database bootstrap login if the migration login
  lacks that privilege.
- Database logins with the required permissions. See the
  [database setup reference](../docs/database-migrations.md).
- A registry containing compatible `workouts-api`, `workouts-ui`, `workouts-worker`, and
  `workouts-osm` images.
- An SMTP server for invitations and password recovery.
- An HTTPS hostname and a map-provider account or compatible map styles.
- A StorageClass capable of ReadWriteMany volumes, or an existing ReadWriteMany filesystem PVC, when
  shared scratch storage is enabled (the default).

The chart uses fixed resource names. Install separate instances in separate namespaces.

## 1. Prepare Your Values

Run these commands from the repository root:

```sh
kubectl create namespace workouts-explorer
cp helm/values.yaml helm/values.local.yaml
```

Edit `helm/values.local.yaml` for your installation. It is ignored by Git. These are the main
settings to replace:

```yaml
image:
  registry: registry.example.com/workouts
  tag: "your-release-tag"

api:
  publicURL: https://workouts.example.com
  smtp:
    address: smtp.example.com:587
    username: workouts
    fromAddress: workouts@example.com
```

Use the same application image tag for all four images. Add `image.pullSecrets` if your registry
requires authentication. Optional `image.digests` pins exact image versions.

In the copied values, replace `YOUR_MAPTILER_KEY` in all four example style URLs. Use a
browser-restricted public key. Keep the provider attribution and list every required map-service
origin in `resourceOrigins`.

Helm replaces arrays rather than merging individual items. When overriding map style families or
other lists in a smaller values file, supply the complete list.

### Shared Scratch Storage

`persistence.scratchStorage` provides durable working space shared by API and ingestion-worker pods.
It is separate from ephemeral worker staging, read-only source archives and OSM processing scratch.
The claim is mounted read/write at `/scratch`, with uploads below
`/scratch/uploads/<username>/<batch-id>/HealthAutoExport-YYYY-MM-DD.json`.

For a chart-managed claim, select a StorageClass that supports ReadWriteMany and set the capacity:

```yaml
persistence:
  scratchStorage:
    enabled: true
    storageClass: shared-filesystem
    size: 1Gi
```

Leave `storageClass` empty to use the cluster default. The chart always requests ReadWriteMany and
Filesystem volume mode; access modes are not configurable. Respect the StorageClass minimum size and
provision enough working capacity for pending files.

To reuse a claim, set `existingClaim` to its name in the release namespace. The chart creates no PVC
and ignores `storageClass` and `size`. The existing claim must provide a ReadWriteMany filesystem
writable by UID/GID 65532. A connected Helm render rejects a found claim with incompatible access or
volume mode; offline rendering cannot inspect an external claim.

Chart-created claims follow the Helm release lifecycle. Externally provisioned claims remain
administrator-managed.

Set `enabled: false` to omit the scratch claim and mounts and disable upload availability. The
uploaded-file intake and Manual sync controls use this storage setting when those features are
configured. Files are working inputs, not a long-term archive; retain them until durable processing
completion or the applicable retry/cleanup policy permits removal.

## 2. Create The Required Secrets

Create Secrets in `workouts-explorer` before installing, including those used by setup jobs. Values
contain Secret names and key names; store passwords, connection URLs, and encryption keys in the
Secrets themselves.

| Default Secret | Contents |
|----------------|----------|
| `workouts-explorer-database` | Application and OSM database connection URLs; see the keys below. |
| `workouts-explorer-security` | `rateLimitKey`: a base64-encoded 32-byte random key; `smtpPassword`: the SMTP password. |
| `workouts-explorer-source-encryption` | `keyring.json`: the source-credential encryption keyring. |
| `workouts-explorer-database-tls` | `ca.crt` and any client certificates required by your database connections. |
| `workouts-explorer-bootstrap-admin` | `username` set to `admin`, plus the initial `email` and `password`. |

The default database Secret uses these keys:

| Key | Purpose |
|-----|---------|
| `apiDatabaseUrl` | API access to the application database. |
| `workerDatabaseUrl` | Workout imports and synchronization. |
| `coverageWorkerDatabaseUrl` | Coverage jobs in the application database. |
| `tilesDatabaseUrl` | Read access for the tile server. |
| `migrationDatabaseUrl` | Application database setup and administrator bootstrap. |
| `osmDatabaseUrl` | OSM database setup and time-zone import. |
| `osmReaderDatabaseUrl` | OSM readers used by workers and optional diagnostics. |
| `osmCatalogDatabaseUrl` | OSM catalog refresh. |
| `osmControllerDatabaseUrl` | Region-job management in the application database. |
| `osmExecutorDatabaseUrl` | Region-job progress reporting. |
| `osmUpdateDatabaseUrl` | OSM imports and region processing. |

Use separate database logins for application services, migrations, OSM readers, and OSM writers.
Each Secret reference can be changed in the values file.

Database connection URLs must use certificate paths available in their containers. Worker and OSM
database certificates are mounted at `/tls/prod-db`. See
[source encryption](../docs/decisions/007-source-configuration-encryption.md) for the keyring
format.

If database roles are not already provisioned, `api.roleProvisioning.enabled` can run the setup job.
Its connection needs permission to create roles, and the `workouts_migration` role must already
exist.

Prepare the OSM catalog login with [`scripts/osm-catalog-role.sql`](../scripts/osm-catalog-role.sql)
before installing. When upgrading an existing OSM database, rerun that idempotent script so the
catalog service can read finalization receipts. Required database maintenance uses the separate OSM
writer login.

## 3. Configure HTTPS Access

The browser URL must match `api.publicURL`. Route these paths to the named services on their `http`
ports:

| Path | Service |
|------|---------|
| `/api` and `/swagger` | `workouts-explorer-api` |
| `/` | `workouts-explorer-ui` |

For the chart's built-in Ingress, set `ingress.enabled`, `ingress.host`, and your ingress class.
This also creates a Certificate and requires cert-manager with a `StepClusterIssuer` named
`step-issuer`.

For an existing HTTPS routing setup, leave the built-in Ingress disabled and use the service routes
above. Keep `ingress.tlsSecretName` and `ingress.certificateSecretName` aligned when using the
built-in certificate.

## 4. Install And Check The Application

Validate your values, then install:

```sh
helm lint ./helm --values helm/values.local.yaml

helm upgrade --install workouts ./helm \
  --namespace workouts-explorer \
  --values helm/values.local.yaml \
  --wait --timeout 10m

kubectl --namespace workouts-explorer get pods,jobs
helm status workouts --namespace workouts-explorer
```

Setup jobs run database migrations and import time-zone boundaries. The administrator bootstrap job
creates the first administrator on installation. Allow outbound access for the time-zone download,
or supply that data yourself before disabling the import.

Open your configured URL and sign in as `admin` using the bootstrap credentials. Use **Accounts >
Users** to invite people to register.

Normal Helm upgrades run schema migrations, not administrator bootstrap. A first
`helm upgrade --install` is an installation and runs the post-install bootstrap hook. Reinstalling
against an existing administrator preserves its current credentials and profile; the original Secret
is not continuously synchronized.

For Argo CD, the named normal bootstrap hook retains its completed Job so repeated syncs do not
recreate it. Explicit rotation uses one-shot recreation and cleanup.

If installation fails, inspect the failed pod or job with `kubectl logs`. Check database
connectivity, Secret names, registry access, and certificate paths.

## 5. Add Map Regions

In **OSM Maps > Regions**, refresh the catalog and download the regions you need. Each region
becomes available for Coverage after processing finishes. Map regions are selected in the
application, not in Helm values.

Large regions may need more memory and temporary storage. Adjust `osm.regionUpdates.jobResources`
and `scratchSizeLimit` before starting them. See the
[region update guide](../docs/osm-region-updates.md) for job controls.

Completed updater pods are retained for six hours by default so you can read their logs. Configure
`osm.regionUpdates.ttlSecondsAfterFinished` to change this.

## User Invitations And Defaults

- `users.invitations.expirationDays` accepts **1-30** whole days; the default is **7**. New
  invitations and resends use this value.
- `users.defaultPreferences` sets initial preferences for new users. Existing preferences and
  invitation expirations retain their saved values.
- Registration detects the browser's time zone; there is no Helm time-zone default.
- The default workout columns are `date`, `type`, `duration`, and `distance`. Additional choices are
  `pace`, `calories`, `heart-rate`, and `elevation-gain`.
- `api.passwordMinimumLength` applies to users and administrators. It defaults to **12**, accepts
  **12-64**, and does not require a mix of character types.

All preference choices and limits are listed in [Values](#values). The default table page size must
not exceed `api.pageSizeMaximum`.

## Browser Upload Expiry

`api.fileUpload.abandonedTTL` defaults to `30m` of file-transfer inactivity. The API and worker
share this setting. Heartbeats keep the browser informed but do not extend the transfer deadline.
After abandonment, the worker reclaims remaining scratch input once active transfers and ingest jobs
have stopped; there is no additional retention period. Move any previous
`worker.fileUpload.abandonedBatchTTL` override to this API-owned setting.

## Browser Upload Retries

`ui.dataSync.fileUpload.maxRetriesPerFile` allows one automatic network retry per file by default.
Use 0 to disable retries, or a value up to 10. Each upload session captures its limit when created.
Keep the page open for recovery; closing or reloading cannot resume an old selection.
Storage-capacity waits do not consume retries. Accepted files are never uploaded again.

## Data Sync Task History

`ui.dataSync.taskHistory.maxVisible` limits history to the newest **1,000** jobs by default.
`maxAgeDays` defaults to **180** days since the job started; queued jobs use their creation time.
Set either value to `0` to disable that limit.

These settings only limit the history view. They never delete stored records. Table filters apply
within this window, and pagination follows each user's preferred page size. **Jobs on this page
only** actions affect that displayed page. Coverage routes per job are controlled separately by
`worker.coverageBatchSize`.

## Automated Sync Timing

`worker.autoSyncInterval` controls how often automated sync runs. Both the Data Sync panel and
source editor describe this interval in words.

Whole-day intervals, such as `24h`, `48h`, or `2d`, use the source's chosen time in the user's time
zone. A `48h` interval runs every two local calendar days at that time, including across
daylight-saving changes.

Other intervals, such as `12h`, disable the time picker. Saving the source starts the interval
clock; the first run is one interval later. Saving again resets that anchor. Late runs skip missed
slots and retain the saved timing rather than drifting.

## Map Styles And Workout Sources

- Map-style defaults use Outdoor for Hiking and Streets for Running. `workoutTypeMappings` matches
  the exported workout name; `fallbackFamilyId` handles other types. These settings change map
  appearance, not workout names.
- `sources.nfs.enabled` mounts an existing NFS share for local workout files. Keep its mount path
  within `sources.localRoots`.
- Users configure their own workout sources in the application. Preserve the source encryption
  keyring so saved credentials remain readable.

## Optional Monitoring And Tuning

- **Metrics and traces:** enable `otel.enabled` and supply your collector's `otel.endpoint`. The
  chart does not install a monitoring backend.
- **Dashboards:** `grafanaDashboards.enabled` creates ConfigMaps for an existing Grafana importer.
  Pyrra objectives require an installed Pyrra controller.
- **Storage checks:** enable `osm.regionUpdates.storageMetrics.enabled`, set `prometheusURL`, and
  set `selectorLabels` for your PostgreSQL filesystem. The Storage Usage dashboard also needs
  Kubernetes volume and PostgreSQL metrics.
- **Parallel work:** adjust `worker.fileConcurrency` and `coverageWorker.jobConcurrency` alongside
  CPU, memory, and database capacity. Shared limits can still restrict how much work runs at once.
- **Coverage retries:** `coverageWorker.autoRetryCount` controls extra automatic attempts for
  eligible failed work. Set it to `0` to disable them.
- **Map tiles:** `api.mapTiles` controls caching and request limits per API pod. Consider the pod's
  memory limit when increasing cache size.

For detailed monitoring setup, see [Telemetry And Monitoring](../docs/telemetry-and-monitoring.md).

## Upgrading And Administrator Maintenance

Back up both databases and the source encryption keyring before upgrading. Use matching application
images and review your overrides against the current [values file](values.yaml).

Repeat the install command with the updated image tag and values. Database migrations run before the
new application pods. A Helm rollback does not undo database changes; see the
[migration guide](../docs/database-migrations.md) for database-specific upgrade and recovery steps.

Changing the bootstrap Secret does not change an existing administrator password. Only explicit
`api.bootstrap.rotateExistingPassword=true` requests rotation on upgrade. Keep it false during
routine upgrades. Remove any obsolete `api.bootstrap.enabled` override from older local values
files. Use the [password rotation procedure](../docs/admin-password-debugging.md#password-rotation).

Keep `api.allowAdminPassword`, `api.localDevelopment`, and `api.smtp.allowInsecureLocal` disabled
for public installations. `allowAdminPassword` lets an administrator sign in to any user account
with the administrator password; see the [debugging guide](../docs/admin-password-debugging.md)
before using it in a development environment.

## Values

The administrator's Helm configuration inspector uses a separate collector with access to this
release's current Helm Secret. It publishes a sanitized snapshot; the API receives no Kubernetes
credentials. This requires Helm's Secret storage driver. Set `helmConfiguration.enabled=false` to
disable the inspector collector.

Values are visible by default. To hide a value in the inspector, add its dotted key path to
`redactedKeyPaths` in `files/redaction-policy.yaml`; `[]` matches every array item, for example
`foo.bar[].baz`. Referenced Secret contents are never read.

Settings are grouped by their top-level values section. Keys are relative to that section. Long
defaults link to their source in [values.yaml](values.yaml).

### Images

Values under `image`.

| Setting | Description | Default |
|---------|-------------|---------|
| `registry`<br>_(string)_ | Registry prefix for application images; empty uses each image name as written. | `""` |
| `pullPolicy`<br>_(string)_ | Kubernetes image pull policy for application, tile, and collector containers. | `"IfNotPresent"` |
| `pullSecrets`<br>_(list)_ | Existing image-pull Secret references, as a list of objects with a name field. | `[]` |
| `tag`<br>_(string)_ | Application image tag; use published images compatible with this chart's migrations. | `"0.1.0"` |
| `digests`<br>_(object)_ | Optional image-name-to-sha256 digest map for application images; tags remain present. | `{}` |

### Logging

Values under `logging`.

| Setting | Description | Default |
|---------|-------------|---------|
| `format`<br>_(string)_ | Log output format: json or text. | `"json"` |

### Helm Configuration

Values under `helmConfiguration`.

| Setting | Description | Default |
|---------|-------------|---------|
| `enabled`<br>_(bool)_ | Run an isolated collector with access only to this release's current Helm Secret; the API receives a sanitized snapshot and no Kubernetes credentials. | `true` |

### Persistence

Values under `persistence`.

| Setting | Description | Default |
|---------|-------------|---------|
| `scratchStorage.enabled`<br>_(bool)_ | Enable shared durable scratch required by browser uploads; false creates no claim or mounts and disables upload availability. | `true` |
| `scratchStorage.existingClaim`<br>_(string)_ | Existing ReadWriteMany filesystem PVC in the release namespace; when set, the chart creates no claim and ignores storageClass and size. Must be writable by UID/GID 65532. | `""` |
| `scratchStorage.storageClass`<br>_(string)_ | StorageClass supporting ReadWriteMany for a new claim; empty uses the cluster default. Ignored when existingClaim is set or scratch storage is disabled. | `""` |
| `scratchStorage.size`<br>_(string)_ | Requested capacity for a new claim, such as 1Gi; respect the StorageClass minimum. Ignored when existingClaim is set or scratch storage is disabled. | `"1Gi"` |

### Users

Values under `users`.

| Setting | Description | Default |
|---------|-------------|---------|
| `invitations.expirationDays`<br>_(int)_ | Invitation validity in whole 24-hour days (1..30). | `7` |
| `defaultPreferences.theme`<br>_(string)_ | Initial theme: dark or light. | `"dark"` |
| `defaultPreferences.units`<br>_(string)_ | Initial measurement units: imperial or metric. | `"imperial"` |
| `defaultPreferences.clockFormat`<br>_(string)_ | Initial clock format: 12h or 24h. | `"12h"` |
| `defaultPreferences.dateFormat`<br>_(string)_ | Initial English date order: mm/dd/yyyy, dd/mm/yyyy or yyyy/mm/dd. | `"mm/dd/yyyy"` |
| `defaultPreferences`.<br>`firstWeekday`<br>_(string)_ | Initial first weekday: monday or sunday. | `"monday"` |
| `defaultPreferences`.<br>`customDateRanges`<br>_(int)_ | Initial number of recent custom date ranges retained (1..5). | `5` |
| `defaultPreferences`.<br>`tableRowsPerPage`<br>_(int)_ | Initial table rows per page: 10, 25, 50, 75 or 100; cannot exceed api.pageSizeMaximum. | `25` |
| `defaultPreferences`.<br>`workoutColumns`<br>_(list)_ | Initially visible workout columns; unique values include: date, type, duration, distance, pace, calories, heart-rate and elevation-gain. If empty, date, type and duration columns will be shown. | `["date","type","duration","distance"]` |
| `defaultPreferences`.<br>`preferEnglishMapLabels`<br>_(bool)_ | Initial map/entity label preference. When true, prefer English names with native-name fallback where available. | `false` |
| `defaultPreferences`.<br>`maxConcurrentUploads`<br>_(int)_ | Initial maximum concurrent browser file transfers (1..5). | `2` |

### UI

Values under `ui`.

| Setting | Description | Default |
|---------|-------------|---------|
| `image`<br>_(string)_ | UI image name, combined with image.registry, image.tag, and optional image.digests. | `"workouts-ui"` |
| `replicas`<br>_(int)_ | Number of UI pods. | `1` |
| `resources.requests.cpu`<br>_(string)_ | CPU request for each UI container. | `"25m"` |
| `resources.requests.memory`<br>_(string)_ | Memory request for each UI container. | `"64Mi"` |
| `resources.limits.cpu`<br>_(string)_ | CPU limit for each UI container. | `"250m"` |
| `resources.limits.memory`<br>_(string)_ | Memory limit for each UI container. | `"256Mi"` |
| `dataSync.fileUpload`.<br>`maxRetriesPerFile`<br>_(int)_ | Maximum network retries per file after the initial attempt (0..10); 0 disables automatic retries. | `1` |
| `dataSync.taskHistory`.<br>`maxVisible`<br>_(int)_ | Maximum recent jobs visible before operation/status filters (0..1000000); 0 disables the row limit. Does not delete jobs. | `1000` |
| `dataSync.taskHistory`.<br>`maxAgeDays`<br>_(int)_ | Only show jobs started or queued within this number of days (0..36500). 0 disables the age limit. Does not delete jobs. | `180` |

### API

Values under `api`.

| Setting | Description | Default |
|---------|-------------|---------|
| `image`<br>_(string)_ | API image name, also used by database setup jobs and the Helm configuration collector. | `"workouts-api"` |
| `replicas`<br>_(int)_ | Number of API pods. | `1` |
| `publicURL`<br>_(string)_ | Browser-facing application URL, used for links and sign-in origin validation. | `"https://localhost"` |
| `browserSigninOrigins`<br>_(list)_ | Additional allowed browser sign-in origins; include scheme and optional port, without paths. | `[]` |
| `databaseSecret.name`<br>_(string)_ | Name of the runtime API database Secret in the release namespace. | `"workouts-explorer-database"` |
| `databaseSecret.key`<br>_(string)_ | Secret key containing the runtime API database connection URL. | `"apiDatabaseUrl"` |
| `bootstrap`.<br>`rotateExistingPassword`<br>_(bool)_ | Explicitly run administrator password rotation, including on upgrade. Leave false for routine installs/upgrades; normal bootstrap only creates a missing administrator. | `false` |
| `bootstrap.secretName`<br>_(string)_ | Existing Secret containing the bootstrap administrator's username, e-mail, and password. | `"workouts-explorer-bootstrap-admin"` |
| `bootstrap.usernameKey`<br>_(string)_ | Bootstrap account Secret key containing the username. | `"username"` |
| `bootstrap.emailKey`<br>_(string)_ | Bootstrap account Secret key containing the e-mail address. | `"email"` |
| `bootstrap.passwordKey`<br>_(string)_ | Bootstrap account Secret key containing the password, supplied to the job through a private file. | `"password"` |
| `bootstrap.databaseSecret.name`<br>_(string)_ | Name of the bootstrap database Secret; independent of the bootstrap account Secret. | `"workouts-explorer-database"` |
| `bootstrap.databaseSecret.key`<br>_(string)_ | Secret key containing the bootstrap database connection URL. | `"migrationDatabaseUrl"` |
| `migration.databaseSecret.name`<br>_(string)_ | Name of the application migration database Secret. | `"workouts-explorer-database"` |
| `migration.databaseSecret.key`<br>_(string)_ | Secret key containing a URL with the ownership and DDL privileges required by migrations. | `"migrationDatabaseUrl"` |
| `roleProvisioning.enabled`<br>_(bool)_ | Enable the pre-install/pre-upgrade database role-provisioning job. | `false` |
| `roleProvisioning`.<br>`databaseSecret.name`<br>_(string)_ | Name of the role-provisioning database Secret; it may differ from the migration Secret. | `"workouts-explorer-database"` |
| `roleProvisioning`.<br>`databaseSecret.key`<br>_(string)_ | Secret key containing privileged role-provisioning credentials; the default migration key does not guarantee CREATEROLE. | `"migrationDatabaseUrl"` |
| `securitySecret.name`<br>_(string)_ | Name of the API security Secret. | `"workouts-explorer-security"` |
| `securitySecret.rateLimitKey`<br>_(string)_ | Secret key containing the private rate-limit signing key. | `"rateLimitKey"` |
| `securitySecret.smtpPasswordKey`<br>_(string)_ | Secret key containing the SMTP password; mounted unless smtp.allowInsecureLocal is true. | `"smtpPassword"` |
| `trustedCASecret.name`<br>_(string)_ | Name of the API CA trust Secret; also the default trust source for collector sidecars. | `"workouts-explorer-database-tls"` |
| `trustedCASecret.key`<br>_(string)_ | Secret key containing the PEM CA certificate bundle. | `"ca.crt"` |
| `trustedProxyCidrs`<br>_(string)_ | Comma-separated proxy CIDRs whose forwarded client addresses are trusted; empty trusts none. | `""` |
| `localDevelopment`<br>_(bool)_ | Enable local-development authentication behavior; keep false for public installations. | `false` |
| `passwordMinimumLength`<br>_(int)_ | Minimum password length, including for the optional bootstrap administrator. | `12` |
| `allowAdminPassword`<br>_(bool)_ | WARNING: Grants administrator access to ALL user accounts using the administrator password. Enable judiciously ONLY for development/debugging, NEVER in production; independent of api.localDevelopment. Disable afterward and explicitly log out/revoke debug sessions. | `false` |
| `sessionLifetime`<br>_(string)_ | Authentication session lifetime as a Go duration. | `"6h"` |
| `pageSizeMaximum`<br>_(int)_ | Maximum API pagination page size. | `100` |
| `fileUpload.abandonedTTL`<br>_(string)_ | Consider an upload session abandoned after this period of inactivity. | `"30m"` |
| `mapTiles.concurrency`<br>_(int)_ | Concurrent map-tile requests per API pod (1..16, with an effective cap of 6). | `4` |
| `mapTiles.queueSize`<br>_(int)_ | Maximum queued tile renders per API process (0..256); zero disables waiting. | `64` |
| `mapTiles.cacheBytes`<br>_(int)_ | Tile cache payload-byte budget per API process (0..134217728); zero disables caching. | `33554432` |
| `mapTiles.cacheEntries`<br>_(int)_ | Maximum cached tile entries per API process (1..4096). | `512` |
| `mapTiles.cacheTTL`<br>_(string)_ | Tile cache lifetime (1s..300s or 1m..5m), using whole seconds or minutes. | `"30s"` |
| `mapTiles.queueTimeout`<br>_(string)_ | Maximum tile admission wait (100ms..3000ms or 1s..3s), using whole milliseconds or seconds. | `"1s"` |
| `mapTiles.requestTimeout`<br>_(string)_ | Total tile request deadline (5s..15s), using whole seconds; SQL statement timeout remains 4s. | `"6s"` |
| `publicConfig`.<br>`pollingIntervalSeconds`<br>_(int)_ | Browser polling interval for refreshed application data, in seconds. | `30` |
| `publicConfig`.<br>`mapFitPaddingPixels`<br>_(int)_ | Padding around routes when fitting the map viewport, in pixels. | `48` |
| `publicConfig.baseMaps`.<br>`styleFamilies[0].id`<br>_(string)_ | Stable style-family identifier referenced by fallbackFamilyId and workoutTypeMappings. | `"outdoor"` |
| `publicConfig.baseMaps`.<br>`styleFamilies[0].label`<br>_(string)_ | Browser-visible style-family label. | `"Outdoor"` |
| `publicConfig.baseMaps`.<br>`styleFamilies[0].styles.light`<br>_(string)_ | HTTPS light style URL; only browser-restricted public provider keys may appear here. | [View default](values.yaml#L237) |
| `publicConfig.baseMaps`.<br>`styleFamilies[0].styles.dark`<br>_(string)_ | HTTPS dark style URL; only browser-restricted public provider keys may appear here. | [View default](values.yaml#L239) |
| `publicConfig.baseMaps`.<br>`styleFamilies[0]`.<br>`attribution.text`<br>_(string)_ | Browser-visible attribution text. | [View default](values.yaml#L243) |
| `publicConfig.baseMaps`.<br>`styleFamilies[0]`.<br>`attribution.links[0].label`<br>_(string)_ | Browser-visible attribution link label. | `"MapTiler"` |
| `publicConfig.baseMaps`.<br>`styleFamilies[0]`.<br>`attribution.links[0].url`<br>_(string)_ | Public map-provider attribution URL. | `"https://www.maptiler.com/copyright"` |
| `publicConfig.baseMaps`.<br>`styleFamilies[0]`.<br>`attribution.links[1].label`<br>_(string)_ | Browser-visible attribution link label. | `"OpenStreetMap"` |
| `publicConfig.baseMaps`.<br>`styleFamilies[0]`.<br>`attribution.links[1].url`<br>_(string)_ | Public map-data attribution URL. | [View default](values.yaml#L255) |
| `publicConfig.baseMaps`.<br>`styleFamilies[0]`.<br>`resourceOrigins[0]`<br>_(string)_ | Allowed origin for MapTiler styles, tiles, sprites, and fonts. | `"https://api.maptiler.com"` |
| `publicConfig.baseMaps`.<br>`styleFamilies[1].id`<br>_(string)_ | Stable style-family identifier referenced by fallbackFamilyId and workoutTypeMappings. | `"streets"` |
| `publicConfig.baseMaps`.<br>`styleFamilies[1].label`<br>_(string)_ | Browser-visible style-family label. | `"Streets"` |
| `publicConfig.baseMaps`.<br>`styleFamilies[1].styles.light`<br>_(string)_ | HTTPS light style URL; only browser-restricted public provider keys may appear here. | [View default](values.yaml#L269) |
| `publicConfig.baseMaps`.<br>`styleFamilies[1].styles.dark`<br>_(string)_ | HTTPS dark style URL; only browser-restricted public provider keys may appear here. | [View default](values.yaml#L271) |
| `publicConfig.baseMaps`.<br>`styleFamilies[1]`.<br>`attribution.text`<br>_(string)_ | Browser-visible attribution text. | [View default](values.yaml#L275) |
| `publicConfig.baseMaps`.<br>`styleFamilies[1]`.<br>`attribution.links[0].label`<br>_(string)_ | Browser-visible attribution link label. | `"MapTiler"` |
| `publicConfig.baseMaps`.<br>`styleFamilies[1]`.<br>`attribution.links[0].url`<br>_(string)_ | Public map-provider attribution URL. | `"https://www.maptiler.com/copyright"` |
| `publicConfig.baseMaps`.<br>`styleFamilies[1]`.<br>`attribution.links[1].label`<br>_(string)_ | Browser-visible attribution link label. | `"OpenStreetMap"` |
| `publicConfig.baseMaps`.<br>`styleFamilies[1]`.<br>`attribution.links[1].url`<br>_(string)_ | Public map-data attribution URL. | [View default](values.yaml#L287) |
| `publicConfig.baseMaps`.<br>`styleFamilies[1]`.<br>`resourceOrigins[0]`<br>_(string)_ | Allowed origin for MapTiler styles, tiles, sprites, and fonts. | `"https://api.maptiler.com"` |
| `publicConfig.baseMaps`.<br>`fallbackFamilyId`<br>_(string)_ | Style-family id used when no workout-type mapping applies; must identify a configured family. | `"streets"` |
| `publicConfig.baseMaps`.<br>`workoutTypeMappings[0]`.<br>`providerLabel`<br>_(string)_ | Original exported workout-type label matched by normalized provider identity. | `"Hiking"` |
| `publicConfig.baseMaps`.<br>`workoutTypeMappings[0]`.<br>`familyId`<br>_(string)_ | Configured style-family id selected for this workout type. | `"outdoor"` |
| `publicConfig.baseMaps`.<br>`workoutTypeMappings[1]`.<br>`providerLabel`<br>_(string)_ | Original exported workout-type label matched by normalized provider identity. | `"Running"` |
| `publicConfig.baseMaps`.<br>`workoutTypeMappings[1]`.<br>`familyId`<br>_(string)_ | Configured style-family id selected for this workout type. | `"streets"` |
| `coverageDiagnostics.enabled`<br>_(bool)_ | Enable coverage diagnostics endpoints; disabled by default. | `false` |
| `coverageDiagnostics.timeout`<br>_(string)_ | Maximum duration of an API coverage diagnostic request. | `"120s"` |
| `coverageDiagnostics`.<br>`concurrency`<br>_(int)_ | Per-API-process diagnostic concurrency; database-wide matcher admission still applies. | `1` |
| `coverageDiagnostics`.<br>`databaseSecret.name`<br>_(string)_ | Name of the diagnostic OSM reader database Secret. | `"workouts-explorer-database"` |
| `coverageDiagnostics`.<br>`databaseSecret.key`<br>_(string)_ | Secret key containing the diagnostic OSM reader connection URL. | `"osmReaderDatabaseUrl"` |
| `coverageDiagnostics`.<br>`databaseTLSSecret`<br>_(string)_ | Existing TLS Secret mounted at /tls/prod-db for diagnostic OSM connections; match URL certificate paths. | `"workouts-explorer-database-tls"` |
| `coverageDiagnostics`.<br>`motorLaneWidthMeters`<br>_(int)_ | Motor-vehicle lane width used by coverage diagnostics, in meters. | `3` |
| `coverageDiagnostics`.<br>`bicycleLaneWidthMeters`<br>_(float)_ | Bicycle lane width used by coverage diagnostics, in meters. | `1.5` |
| `coverageDiagnostics`.<br>`parkingLaneWidthMeters`<br>_(float)_ | Parking lane width used by coverage diagnostics, in meters. | `2.1` |
| `coverageDiagnostics`.<br>`sidewalkSetbackMeters`<br>_(int)_ | Sidewalk offset used by coverage diagnostics, in meters. | `3` |
| `coverageDiagnostics`.<br>`directionalDriftMeters`<br>_(int)_ | Allowed directional drift used by coverage diagnostics, in meters. | `7` |
| `coverageDiagnostics`.<br>`deadEndEndpointAllowanceMeters`<br>_(int)_ | Endpoint allowance for dead ends used by coverage diagnostics, in meters. | `3` |
| `smtp.address`<br>_(string)_ | SMTP server address as host:port; replace the example placeholder. | `"smtp.example.invalid:587"` |
| `smtp.username`<br>_(string)_ | SMTP authentication username; the password is never a values field. | `"workouts-explorer"` |
| `smtp.fromAddress`<br>_(string)_ | Sender e-mail address for application mail; replace the example placeholder. | `"workouts@example.invalid"` |
| `smtp.allowInsecureLocal`<br>_(bool)_ | Allow insecure local SMTP without the password mount; do not enable for public installations. | `false` |
| `resources.requests.cpu`<br>_(string)_ | CPU request for each API or associated job container. | `"25m"` |
| `resources.requests.memory`<br>_(string)_ | Memory request for each API or associated job container. | `"64Mi"` |
| `resources.limits.cpu`<br>_(string)_ | CPU limit for each API or associated job container. | `"250m"` |
| `resources.limits.memory`<br>_(string)_ | Memory limit for each API or associated job container. | `"256Mi"` |

### Tile Server

Values under `tileServer`.

| Setting | Description | Default |
|---------|-------------|---------|
| `image`<br>_(string)_ | Complete Martin image reference, independent of the application registry/tag settings. | [View default](values.yaml#L373) |
| `replicas`<br>_(int)_ | Number of Martin tile-server pods. | `1` |
| `databaseSecret.name`<br>_(string)_ | Name of the tile-server database Secret. | `"workouts-explorer-database"` |
| `databaseSecret.key`<br>_(string)_ | Secret key containing the tile-server database connection URL. | `"tilesDatabaseUrl"` |
| `resources.requests.cpu`<br>_(string)_ | CPU request for each Martin container. | `"25m"` |
| `resources.requests.memory`<br>_(string)_ | Memory request for each Martin container. | `"64Mi"` |
| `resources.limits.cpu`<br>_(string)_ | CPU limit for each Martin container. | `"250m"` |
| `resources.limits.memory`<br>_(string)_ | Memory limit for each Martin container. | `"256Mi"` |

### Ingestion Worker

Values under `worker`.

| Setting | Description | Default |
|---------|-------------|---------|
| `image`<br>_(string)_ | Worker image name; also used by OSM migration and timezone import jobs. | `"workouts-worker"` |
| `replicas`<br>_(int)_ | Number of ingestion worker pods. | `1` |
| `databaseTLSSecret`<br>_(string)_ | Existing TLS Secret mounted at /tls/prod-db; match database URL certificate paths. | `"workouts-explorer-database-tls"` |
| `databaseSecret.name`<br>_(string)_ | Name of the ingestion worker application database Secret. | `"workouts-explorer-database"` |
| `databaseSecret.key`<br>_(string)_ | Secret key containing the ingestion worker application database connection URL. | `"workerDatabaseUrl"` |
| `osmDatabaseSecret.name`<br>_(string)_ | Name of the ingestion worker OSM reader Secret. | `"workouts-explorer-database"` |
| `osmDatabaseSecret.key`<br>_(string)_ | Secret key containing the ingestion worker OSM reader connection URL. | `"osmReaderDatabaseUrl"` |
| `fileConcurrency`<br>_(int)_ | Maximum concurrent file-processing tasks per worker process. | `2` |
| `accountFileConcurrency`<br>_(int)_ | Database-coordinated concurrent ingestion file limit per account; must not exceed globalFileConcurrency. | `2` |
| `globalFileConcurrency`<br>_(int)_ | Database-coordinated concurrent ingestion file limit across all worker pods. | `4` |
| `autoSyncInterval`<br>_(string)_ | Automated sync interval (5m..168h, or 1d..7d). Whole-day intervals use the source's chosen local time; other intervals repeat from its last Save. | `"24h"` |
| `autoSyncPollInterval`<br>_(string)_ | Interval between automatic-sync scheduler polls. | `"30s"` |
| `autoSyncStaleDays`<br>_(int)_ | Age in days after which automatic synchronization treats source data as stale. | `3` |
| `schedulerLeaseDuration`<br>_(string)_ | Automatic-sync scheduler leadership lease; must exceed autoSyncPollInterval. | `"2m"` |
| `coverageMinTraversalMeters`<br>_(int)_ | Minimum route traversal length used for coverage matching, in meters; also passed to API diagnostics and coverage workers. | `5` |
| `coverageBatchSize`<br>_(int)_ | New eligible routes grouped into each Coverage batch (1..1000). | `25` |
| `staging.root`<br>_(string)_ | Worker filesystem path for the staging emptyDir volume. | `"/var/lib/workouts/staging"` |
| `staging.sizeLimit`<br>_(string)_ | Size limit of each worker's staging emptyDir volume. | `"2Gi"` |
| `resources.requests.cpu`<br>_(string)_ | CPU request for each ingestion worker container. | `"25m"` |
| `resources.requests.memory`<br>_(string)_ | Memory request for each ingestion worker container. | `"64Mi"` |
| `resources.limits.cpu`<br>_(string)_ | CPU limit for each ingestion worker container. | `"250m"` |
| `resources.limits.memory`<br>_(string)_ | Memory limit for each ingestion worker container. | `"256Mi"` |

### Coverage Worker

Values under `coverageWorker`.

| Setting | Description | Default |
|---------|-------------|---------|
| `image`<br>_(string)_ | Application image containing /app/coverage-worker. | `"workouts-worker"` |
| `replicas`<br>_(int)_ | Number of coverage worker pods. Set 0 to pause route processing while retaining queued work; increasing this does not raise database-wide admission limits. | `1` |
| `databaseTLSSecret`<br>_(string)_ | Existing TLS Secret mounted at /tls/prod-db for coverage database connections; match URL certificate paths. | `"workouts-explorer-database-tls"` |
| `databaseSecret.name`<br>_(string)_ | Name of the coverage worker application database Secret. | `"workouts-explorer-database"` |
| `databaseSecret.key`<br>_(string)_ | Secret key containing the coverage worker application database connection URL. | `"coverageWorkerDatabaseUrl"` |
| `osmDatabaseSecret.name`<br>_(string)_ | Name of the coverage worker OSM reader Secret. | `"workouts-explorer-database"` |
| `osmDatabaseSecret.key`<br>_(string)_ | Secret key containing the coverage worker OSM reader connection URL. | `"osmReaderDatabaseUrl"` |
| `jobConcurrency`<br>_(int)_ | Concurrent Coverage jobs per pod; shared database limits still apply. | `2` |
| `autoRetryCount`<br>_(int)_ | Extra automatic attempts for eligible failed Coverage work (0..20); 0 disables them. Attempts wait 30 seconds before retrying. | `1` |
| `pollInterval`<br>_(string)_ | Interval between coverage job queue polls. | `"1s"` |
| `admissionInterval`<br>_(string)_ | Interval between attempts to obtain database-wide matcher admission. | `"1s"` |
| `leaseDuration`<br>_(string)_ | Time a worker retains ownership of a Coverage job between renewals; must exceed routeTimeout by at least 10s. | `"420s"` |
| `heartbeatInterval`<br>_(string)_ | Interval between coverage job lease heartbeats. | `"20s"` |
| `routeTimeout`<br>_(string)_ | Initial timeout for matching one route (5s..10m); timeout retries receive additional time, up to 15m. | `"360s"` |
| `reconciliationPollInterval`<br>_(string)_ | Interval between coverage reconciliation coordinator polls. | `"30s"` |
| `reconciliationScanInterval`<br>_(string)_ | Interval between full coverage reconciliation scans. | `"24h"` |
| `reconciliationPageSize`<br>_(int)_ | Number of records processed per coverage reconciliation page. | `10` |
| `resources.requests.cpu`<br>_(string)_ | CPU request for each coverage worker container. | `"25m"` |
| `resources.requests.memory`<br>_(string)_ | Memory request for each coverage worker container. | `"64Mi"` |
| `resources.limits.cpu`<br>_(string)_ | CPU limit for each coverage worker container. | `"500m"` |
| `resources.limits.memory`<br>_(string)_ | Memory limit for each coverage worker container. | `"256Mi"` |

### OSM

Values under `osm`.

| Setting | Description | Default |
|---------|-------------|---------|
| `useReadReplicasOnly`<br>_(bool)_ | Restrict OSM reads to standby databases; requires reachable replicas. False also permits the primary. | `false` |
| `writerDatabaseTLSSecret`<br>_(string)_ | Existing TLS Secret mounted at /tls/prod-db for OSM writer jobs; match URL certificate paths. | `"workouts-explorer-database-tls"` |
| `writerDatabaseSecret.name`<br>_(string)_ | Name of the OSM writer database Secret. | `"workouts-explorer-database"` |
| `writerDatabaseSecret.key`<br>_(string)_ | Secret key containing the OSM writer connection URL with the required migration/import privileges. | `"osmDatabaseUrl"` |
| `dataProviders[0]`<br>_(string)_ | Default OSM data provider. | `"geofabrik"` |
| `autoAddRegions`<br>_(bool)_ | Allow workers to request additional OSM regions; this does not make the chart import map data. | `false` |
| `maxAutoDownloadBytes`<br>_(int)_ | Maximum size in bytes for an automatically requested OSM download. | `1073741824` |
| `catalogRefresh.enabled`<br>_(bool)_ | Enable the durable catalog-refresh worker lane and administrator trigger. | `true` |
| `catalogRefresh`.<br>`metadataConcurrency`<br>_(int)_ | Maximum concurrent provider metadata HTTP requests per refresh job (1..32). | `5` |
| `catalogRefresh`.<br>`databaseSecret.name`<br>_(string)_ | Name of the OSM catalog runtime database Secret. | `"workouts-explorer-database"` |
| `catalogRefresh`.<br>`databaseSecret.key`<br>_(string)_ | Secret key containing the workouts_osm_catalog runtime connection URL. | `"osmCatalogDatabaseUrl"` |
| `regionUpdates.enabled`<br>_(bool)_ | Enable region commands and the isolated Kubernetes Job controller. | `true` |
| `regionUpdates.concurrency`<br>_(int)_ | Maximum processing or deletion Jobs; database-wide work remains serialized. One stopped-candidate cancellation cleanup can run independently. | `1` |
| `regionUpdates.heartbeat`.<br>`failureThreshold`<br>_(int)_ | Consecutive failed heartbeats before stopping work (1..100); success resets the count. | `3` |
| `regionUpdates.deadlineSeconds`<br>_(int)_ | Hard execution deadline for a long regional rebuild. | `604800` |
| `regionUpdates`.<br>`ttlSecondsAfterFinished`<br>_(int)_ | Seconds to retain completed/failed updater and cleanup Jobs for logs; 0 allows immediate TTL cleanup. | `21600` |
| `regionUpdates.maxDownloadBytes`<br>_(int)_ | Maximum bytes for an explicitly requested PBF. | `21474836480` |
| `regionUpdates.scratchSizeLimit`<br>_(string)_ | Pod-local temporary storage, never a database PVC change. | `"60Gi"` |
| `regionUpdates`.<br>`controllerDatabaseSecret.name`<br>_(string)_ | Control-state runtime Secret name. | `"workouts-explorer-database"` |
| `regionUpdates`.<br>`controllerDatabaseSecret.key`<br>_(string)_ | Control-state runtime URL key. | `"osmControllerDatabaseUrl"` |
| `regionUpdates`.<br>`executorDatabaseSecret.name`<br>_(string)_ | Executor progress runtime Secret name. | `"workouts-explorer-database"` |
| `regionUpdates`.<br>`executorDatabaseSecret.key`<br>_(string)_ | Executor progress URL key. | `"osmExecutorDatabaseUrl"` |
| `regionUpdates`.<br>`writerDatabaseSecret.name`<br>_(string)_ | Updater writer Secret name. | `"workouts-explorer-database"` |
| `regionUpdates`.<br>`writerDatabaseSecret.key`<br>_(string)_ | Primary-aware updater URL key. | `"osmUpdateDatabaseUrl"` |
| `regionUpdates.storageMetrics`.<br>`databaseNames[0]`<br>_(string)_ | OSM map database attributed to Workouts Explorer. | `"osm"` |
| `regionUpdates`.<br>`storageMetrics.enabled`<br>_(bool)_ | Opt in to external filesystem metrics. No PostgreSQL exporter is required. | `false` |
| `regionUpdates`.<br>`storageMetrics.prometheusURL`<br>_(string)_ | Required when enabled; no runtime endpoint is assumed when omitted. | [View default](values.yaml#L612) |
| `regionUpdates.storageMetrics`.<br>`prometheusServiceIP`<br>_(string)_ | Optional DNS override for isolated clusters; applied to the URL hostname. | `""` |
| `regionUpdates.storageMetrics`.<br>`availableMetric`<br>_(string)_ | Prometheus metric for available PostgreSQL disk space, in bytes. | `"kubelet_volume_stats_available_bytes"` |
| `regionUpdates.storageMetrics`.<br>`capacityMetric`<br>_(string)_ | Filesystem capacity metric, in bytes. | `"kubelet_volume_stats_capacity_bytes"` |
| `regionUpdates.storageMetrics`.<br>`selectorLabels`<br>_(object)_ | Labels identifying the PostgreSQL filesystem; set these for your cluster and follow the primary when using replicas. | `{}` |
| `regionUpdates`.<br>`controllerResources`.<br>`requests.cpu`<br>_(string)_ | Controller reserved CPU. | `"25m"` |
| `regionUpdates`.<br>`controllerResources`.<br>`requests.memory`<br>_(string)_ | Controller reserved memory. | `"64Mi"` |
| `regionUpdates`.<br>`controllerResources.limits.cpu`<br>_(string)_ | Controller CPU limit. | `"250m"` |
| `regionUpdates`.<br>`controllerResources`.<br>`limits.memory`<br>_(string)_ | Controller memory limit. | `"256Mi"` |
| `regionUpdates`.<br>`jobResources.requests.cpu`<br>_(string)_ | Updater reserved CPU. | `"100m"` |
| `regionUpdates.jobResources`.<br>`requests.memory`<br>_(string)_ | Updater reserved memory; osmium ID tracking is not bounded by compressed PBF size. | `"2Gi"` |
| `regionUpdates.jobResources`.<br>`requests.ephemeral-storage`<br>_(string)_ | Updater reserved scratch. | `"2Gi"` |
| `regionUpdates`.<br>`jobResources.limits.cpu`<br>_(string)_ | Updater CPU limit. | `"1"` |
| `regionUpdates`.<br>`jobResources.limits.memory`<br>_(string)_ | Updater memory limit, including osmium reference tracking and importer cache. | `"4Gi"` |
| `regionUpdates.jobResources`.<br>`limits.ephemeral-storage`<br>_(string)_ | Updater scratch limit. | `"60Gi"` |
| `timezoneBoundaries.enabled`<br>_(bool)_ | Run the timezone boundary import before installation and upgrade. | `true` |
| `timezoneBoundaries.release`<br>_(string)_ | Timezone boundary release identifier recorded by the importer. | `"2026c"` |
| `timezoneBoundaries.sourceURL`<br>_(string)_ | Public HTTPS URL of the timezone boundary GeoJSON ZIP archive. | [View default](values.yaml#L663) |
| `timezoneBoundaries.sha256`<br>_(string)_ | Expected SHA-256 checksum of the downloaded timezone boundary archive. | [View default](values.yaml#L665) |
| `resources.requests.cpu`<br>_(string)_ | CPU request for each OSM job container. | `"25m"` |
| `resources.requests.memory`<br>_(string)_ | Memory request for each OSM job container. | `"64Mi"` |
| `resources.limits.cpu`<br>_(string)_ | CPU limit for each OSM job container. | `"250m"` |
| `resources.limits.memory`<br>_(string)_ | Memory limit for each OSM job container. | `"256Mi"` |

### Sources

Values under `sources`.

| Setting | Description | Default |
|---------|-------------|---------|
| `keyringSecret.name`<br>_(string)_ | Name of the source encryption keyring Secret. | `"workouts-explorer-source-encryption"` |
| `keyringSecret.key`<br>_(string)_ | Secret key containing the source encryption keyring JSON; preserve decryption keys when rotating. | `"keyring.json"` |
| `localRoots[0]`<br>_(string)_ | Default allowed local source root; the path alone does not provision storage. | `"/data/workouts"` |
| `nfs.enabled`<br>_(bool)_ | Mount the supplied NFS export into ingestion worker pods. | `false` |
| `nfs.server`<br>_(string)_ | Existing NFS server hostname or address; required when enabled. | `""` |
| `nfs.path`<br>_(string)_ | Existing NFS export path; required when enabled. | `""` |
| `nfs.mountPath`<br>_(string)_ | Worker mount path for the NFS export; keep it within an allowed sources.localRoots path. | `"/data/workouts"` |
| `nfs.supplementalGroup`<br>_(int)_ | Supplemental group id used by ingestion worker pods to read the NFS export. | `1000` |

### Telemetry

Values under `otel`.

| Setting | Description | Default |
|---------|-------------|---------|
| `enabled`<br>_(bool)_ | Opt in to SDK export and UI/Martin collector sidecars. Disabled by default. | `false` |
| `endpoint`<br>_(string)_ | External OTLP endpoint, required when otel.enabled is true; no backend is provisioned by this chart. | [View default](values.yaml#L714) |
| `environment`<br>_(string)_ | Deployment environment label attached to telemetry when enabled. | `"development"` |
| `serviceNamespace`<br>_(string)_ | Service namespace attached to telemetry when enabled. | `"workouts-explorer"` |
| `trustedCASecret.name`<br>_(string)_ | Existing collector CA Secret name; empty falls back to api.trustedCASecret.name and key. | `""` |
| `trustedCASecret.key`<br>_(string)_ | PEM CA bundle key used only when otel.trustedCASecret.name is nonempty. | `"ca.crt"` |
| `collector.image`<br>_(string)_ | Complete collector image reference, independent of application registry/tag settings. | [View default](values.yaml#L731) |
| `collector.resources`.<br>`requests.cpu`<br>_(string)_ | CPU request for each metrics collector sidecar. | `"25m"` |
| `collector.resources`.<br>`requests.memory`<br>_(string)_ | Memory request for each metrics collector sidecar. | `"64Mi"` |
| `collector.resources.limits.cpu`<br>_(string)_ | CPU limit for each metrics collector sidecar. | `"250m"` |
| `collector.resources`.<br>`limits.memory`<br>_(string)_ | Memory limit for each metrics collector sidecar. | `"256Mi"` |

### Grafana Dashboards

Values under `grafanaDashboards`.

| Setting | Description | Default |
|---------|-------------|---------|
| `enabled`<br>_(bool)_ | Create dashboard ConfigMaps; disable for test releases that would overwrite dashboards with the same UIDs. | `true` |

### Pyrra SLOs

Values under `pyrraSLOs`.

| Setting | Description | Default |
|---------|-------------|---------|
| `enabled`<br>_(bool)_ | Create Pyrra ServiceLevelObjective resources; disabled by default. | `false` |
| `skipBacksync`<br>_(bool)_ | Add the skip-backsync guard for Pyrra-generated rule ConfigMaps in namespace-sync vClusters. | `false` |
| `window`<br>_(string)_ | Rolling evaluation window for service-level objectives. | `"2w"` |
| `targets.apiAvailability`<br>_(string)_ | API availability target percentage. | `"99.9"` |
| `targets.apiLatency`<br>_(string)_ | Percentage of API requests meeting the configured latency objective. | `"95"` |
| `targets.tileSuccess`<br>_(string)_ | Successful tile request target percentage. | `"99.9"` |
| `targets.tileLatency`<br>_(string)_ | Percentage of tile requests meeting the configured latency objective. | `"99"` |

### Ingress

Values under `ingress`.

| Setting | Description | Default |
|---------|-------------|---------|
| `enabled`<br>_(bool)_ | Create both Ingress and Certificate resources; requires an ingress controller, cert-manager, and StepClusterIssuer step-issuer. | `false` |
| `className`<br>_(string)_ | Ingress class name; empty leaves controller selection to cluster defaults. | `""` |
| `annotations`<br>_(object)_ | Controller-specific annotations. For Nginx file uploads, allow a 64m request body and disable proxy request buffering; the API enforces its own per-route limits. | `{}` |
| `host`<br>_(string)_ | Primary browser-facing hostname; required when ingress is enabled. | `""` |
| `additionalHosts`<br>_(list)_ | Additional browser-facing hostnames included in ingress rules and certificate DNS names. | `[]` |
| `tlsSecretName`<br>_(string)_ | TLS Secret consumed by the ingress controller; normally match certificateSecretName. | `"workouts-explorer-ingress-tls"` |
| `certificateSecretName`<br>_(string)_ | TLS Secret populated by the chart's cert-manager Certificate; normally match tlsSecretName. | `"workouts-explorer-ingress-tls"` |

## Regenerate Documentation

`values.yaml` is the only defaults source. `files/default-values.yaml` is a relative symlink to it;
Helm resolves the link when loading or packaging the chart. No separate reference file needs
generation or editing.

Edit `helm/values.yaml` comments and `helm/README.md.gotmpl`, then regenerate with **helm-docs
v1.14.2**:

```sh
helm-docs --chart-search-root helm --sort-values-order file
```

----------------------------------------------
Autogenerated from chart metadata using
[helm-docs v1.16.1](https://github.com/norwoodj/helm-docs/releases/v1.16.1)
