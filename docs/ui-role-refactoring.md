# UI Role Refactoring

This engineering record documents the completed refactoring, its source boundaries and scoped
verification. Use the [architecture](architecture.md) for the current component overview and the
[contributor guide](../CONTRIBUTING.md) for development procedures.

## Motivation And Initial Profiling

At the pre-refactor checkpoint, the application shared one eagerly loaded JavaScript entry and one
global stylesheet across public authentication, ordinary users and administrators. An ordinary user
therefore downloads and evaluates administration code, including OSM management and its embedded
rebuild documentation. Login also pays for both authenticated applications. Retained tabs postpone
component mounting and polling, but their eager imports still contribute to startup downloads and
JavaScript work.

This refactoring separates source ownership and browser loading by role, then by first use within a
role. It preserves the established UI, one application build, one deployment and the existing
independent owner/administrator session realms. The checkpoint before refactoring is commit
`d1519460`; all 1,496 existing UI tests and the 25 Swagger session-interceptor tests pass at that
checkpoint.

The initial resource review measured the following minified assets. Compression figures use
identical local settings, not the deployment's dynamic compression:

| Resource | Initial Review Bytes | Local Gzip Bytes | Local Brotli Bytes |
|---|---:|---:|---:|
| Initial JavaScript | 748,608 | 230,921 | 191,759 |
| Initial CSS | 212,652 | 37,020 | 30,562 |
| Map page, on first use | 101,056 | 31,951 | 27,855 |
| MapLibre JavaScript, on first use | 1,053,381 | 284,756 | 232,254 |

The initial public HTML was approximately 942 bytes and contained the SPA shell, not server-rendered
user/admin pages. Published login, Summary and Accounts fetched the same initial JavaScript/CSS.
Production served Brotli at approximately 237 kB JavaScript and 40 kB CSS, plus a 33,996-byte normal
font. Visiting Data Sync or Stats added no JavaScript because both were already eager. Map was the
sole explicitly lazy owner page. Fingerprinted assets had validators but no explicit long-lived
cache policy; HTML and build metadata were revalidated.

A pre-implementation, in-memory experiment changing only the admin import to lazy loading reduced
initial JavaScript to 598,527 bytes and CSS to 142,735 bytes. The new admin chunk was 150,752 bytes.
This saved 150,081 JavaScript bytes and 69,917 CSS bytes, or 22.89% of initial raw JavaScript plus
CSS and 54,783 bytes under identical gzip settings. Most CSS savings came from MapLibre CSS imported
eagerly through the admin boundary dialog. This was a sizing experiment, not a working
authentication, Suspense or regression-tested implementation.

Before changing the committed source, a second profile captured actual startup timings against the
deployed checkpoint. Chromium 151.0.7922.34 used a 1440x1000 viewport, disabled browser cache, 4x
CPU slowdown, 40 ms simulated network latency and 10 Mbit/s throughput. Each flow used three fresh
browser contexts. Domain API requests returned immediate synthetic data; document, scripts, styles
and fonts used the published resources. Readiness means the first selected-view DOM exists, not
completion of all asynchronous work or a certified visual paint. Fonts were awaited separately.
First contentful paint can include the generic loading state.

| Flow | Median View Ready | View-Ready Range | Median First Contentful Paint |
|---|---:|---:|---:|
| Public login | 4.601 s | 2.966-11.332 s | 3.924 s |
| Ordinary-user Summary | 3.685 s | 3.648-5.293 s | 2.660 s |
| Administrator Accounts | 4.799 s | 3.681-5.384 s | 2.816 s |

These are illustrative browser startup samples, not backend timings, service objectives or a
promised speedup. Upstream caches and shared-host scheduling were not controlled; the first login
sample is a conspicuous outlier. The deployed checkpoint's entry measured 748,406 decoded JavaScript
bytes; the small difference from the original review reflects the intervening loading/Swagger
improvements. The original review did not record elapsed startup timings. Keep the original byte
experiment distinct from this new, timed checkpoint baseline.

## Goals And Invariants

- Public authentication loads shared/authentication resources only.
- Ordinary-user startup never requests admin-only chunks or styles; admin startup never requests
  ordinary-user pages or styles.
- Authenticate the selected realm before downloading its authenticated shell. A direct
  unauthenticated admin URL must still be a lightweight login flow.
- Each role imports its own stylesheet; common CSS owns genuinely shared UI.
- Unvisited owner tabs, admin sections and map engines load on first use. Visited workspaces retain
  their existing DOM, state, query scope and scroll contracts.
- All normal pre-layout waits use "Loading application components...". Saved preferences apply
  before revealing the workspace. In-layout loading and actionable failures retain appropriate
  feedback.
- Preserve server-side authorization, bearer precedence, independent cookies, CSRF, reset gates,
  query cancellation and private-data isolation.
- Preserve light/dark appearance, typography, dimensions, responsive breakpoints, keyboard/focus
  behavior, disabled states and feature-specific exceptions.
- Keep one Vite project, one build, one UI image and the current deployment model.

## Source Ownership

Use physical ownership directories under `ui/src/`. Build configuration, public assets, package
metadata and verification scripts remain at their current level. The root entry and router remain
small:

```text
ui/
  src/
    main.tsx
    App.tsx
    App.test.tsx
    common/
      auth/                 # Public flows and independent session gates
      components/           # Tables, menus, dialogs, inputs, shared shell controls
      styles.css
      api.ts
      navigation.tsx
      ...                   # Theme, dates, formatting, shared hooks/contracts
    user/
      UserApp.tsx
      summary/
      map/
      stats/
      data-sync/
      sources/
      styles.css
    admin/
      AdminApp.tsx
      accounts/
      osm/
      announcements/
      settings/
      styles.css
```

Keep tests beside their owning components/utilities. Root `App.test.tsx` remains an integration
suite spanning authentication, routing and owner-session behavior. Update documentation links, raw
test-fixture URLs, scripts, CSS guards and mocks with the moves; do not retain old-path forwarding
files or duplicate components.

### Dependency Direction

Common code must not import either role. A role may import common code and its own features, but not
the other role. The bootstrap is the composition root and connects shared session gates to lazy role
entries. Check both source imports and the emitted browser dependency graph; folders alone do not
split downloads. Avoid broad barrel exports that pull role views back into shared entry graphs.

Preferences, table primitives, date fields, account controls and reset validation are shared. Data
Sources and recipient-facing announcement banners are ordinary- user features; announcement
editing/publishing and OSM management are admin features. Shared announcement DTOs and date/time
formatting can remain common without depending on administrator-specific preference components.

Extract lightweight values from heavy views before making those views lazy: `initialRange`,
date-range shortcuts, `DEFAULT_STATS_STATE`, consistency defaults, workout metric formatters and
reset-return validation. In particular, shared password-reset navigation must not import an admin
view, and Stats state must not import Summary indirectly through formatting helpers. Separate the
small brand mark and browser-timezone helper from dialog/menu implementations so public
authentication does not import those implementations just to use a helper.

## Browser Resource Boundaries

### Authentication And Role Entries

`main.tsx` imports common CSS and the bootstrap. The bootstrap loads runtime configuration and
checks the appropriate cookie/session realm with the current query keys and cancellation rules.
Shared auth views handle login, registration and recovery. A successful role check admits a dynamic
import of `UserApp` or `AdminApp`, which imports its role stylesheet.

The administrator QueryClient remains independent. Extracting its session gate must retain the
current provider lifetime, login cache seeding, expiry checks, CSRF ownership, reset behavior and
sign-out semantics. Do not replace the current auth contract with a unified account cache or
API-provided JavaScript URLs.

Use stable module-scope lazy definitions and Suspense boundaries. Before layout, use the shared
generic loading state. Provide explicit recovery for rejected module requests rather than a blank
application or an automatic reload loop.

### Feature Entries And Retention

Lazy-load Summary, Stats, Data Sync and Map inside their existing retained workspaces. Their
Suspense/error boundaries belong inside `RetainedTab`, so an unvisited tab loading cannot replace
the header or hide another retained page. Preserve parent-owned range, sort, selected workout,
camera and report state. Keep Data Sync's intentional scroll/disclosure reset exception.

Lazy-load admin Accounts, OSM Regions/Storage, Announcements and Settings sections with the same
activity/focus/polling contracts. Shared Preferences can remain shared between role shells; any
additional dialog deferral must preserve focus, modal ownership and first-open behavior.

Load MapLibre JavaScript and CSS only for a real owner map or an opened admin boundary map. Preserve
boundary-module recovery, geometry requests, persisted region controls, CSP and the existing
same/newer-build recovery fences.

### CSS Ownership And Cascade

Split the global source stylesheet into three top-level role-owned files:

| File | Ownership | Loading |
|---|---|---|
| `common/styles.css` | Theme/reset/font, public auth, shared shell/layout primitives, tables, controls, menus, dialogs, Preferences and tooltips | Bootstrap |
| `user/styles.css` | Summary, Stats, Data Sync, sources, recipient banners and map/report customizations | Authenticated user entry |
| `admin/styles.css` | Admin shell and Accounts, OSM, publishing and configuration customizations | Authenticated admin entry |

Use the existing selectors and declarations. Shared compositions must work with either role
stylesheet independently. Audit grouped selectors, media/forced-color/ reduced-motion rules,
animations, portal styles and shared CSS variables. Preserve specificity and equal-specificity
override order; do not introduce a new cascade- layer hierarchy that silently changes established
precedence. Keep ambiguous or cross-role rules common until their ownership is established.

Dynamic CSS generally remains loaded for the lifetime of the document. Scope role-specific rules to
their existing role/domain containers, and verify both orders of loading roles in one tab. Moving
rules into three files while eagerly importing all three would not achieve the loading goal.
Additional Vite-generated vendor/feature CSS chunks are expected; three source entry stylesheets do
not require exactly three output files.

### Caching And Stale Assets

Fingerprint-addressed `/assets/` resources may use a long-lived immutable cache policy. Preserve
real 404 responses for missing assets and never cache a missing asset or the SPA fallback as
immutable. Keep HTML and `build-info.json` revalidated, preserve CSP inheritance, and update both
standalone and mounted Nginx definitions consistently. Verify stale-chunk recovery against a changed
build and preserve current boundary-map recovery behavior.

## Migration Sequence

1. Record the clean checkpoint, full test baseline, emitted resources, timings and representative
   rendered views before moving source files.
2. Extract lightweight navigation/state/formatting helpers and shared auth/session gates. Add
   role-level dynamic imports while retaining existing auth logic.
3. Move source/tests by ownership and rewrite imports, mocks, raw paths, scripts and documentation
   references. Add dependency-direction verification.
4. Partition CSS with a selector/override audit, keeping shared declarations common. Compare
   computed styles and representative screenshots in both themes.
5. Add first-use page/section boundaries within retained workspaces and defer boundary-map vendor
   resources. Validate chunk errors, delayed loads and focus.
6. Verify immutable assets, HTML/metadata revalidation and 404/CSP behavior in both Nginx
   configurations. Inspect the actual Rollup/Vite graph and browser requests.
7. Run the complete regression matrix and repeat the same cold/warm profiling protocol. Document
   measurements, unexplained differences and limitations.
8. Build/deploy the verified UI and affected configuration using the existing compatibility
   preparation and image-tag conventions. Audit resources, rollout health and published browser
   behavior; record deployment receipts in the development-progress document, not the public Helm
   installer guide.

## Comprehensive Regression Plan

### Automated Checks

- Run all existing UI tests before and after the refactor; retain the baseline count and report new
  tests separately. Run typecheck/build, formatting and CSP/favicon/table/dialog/map/Data Sync
  guards with the new source structure.
- Test auth/routing through direct URLs, login/reload, each role, both cookies, account switches,
  logout, expiry, replacement sessions, transient failures, invitation/registration, email recovery
  and authenticated password reset.
- Add architecture checks against common-to-role and cross-role imports, eager authenticated
  entries, accidental view imports from state/helpers and admin documentation or MapLibre in
  public/user startup closures.
- Assert emitted HTML loads common CSS only, each role closure loads its own styles, feature chunks
  remain separate, and emitted module dependencies match the intended first-use boundaries. Treat
  bytes as measurements, not brittle hash-name snapshots.
- Test delayed/rejected lazy imports, safe recovery and inactive retained tabs; retain
  identity/scope fences and no-unvisited-query guarantees.
- Run Helm tests and lint/render checks for changed Nginx configuration; verify CSP survives cache
  directives, hashed assets are immutable only on success, missing assets return 404, and
  HTML/metadata remain revalidated.

### Browser Rendering And Behavior

Capture comparable before/after scenes using synthetic data and fixed clocks. Review light/dark at
390px, 1440px and a wide desktop, plus map/dialog high-DPI cases where pixel geometry matters.
Compare screenshots and sampled computed styles/rectangles; DOM tests alone cannot establish visual
parity.

Cover login/recovery and generic startup, Summary with paging/sorting/filtering, all owner tabs,
Stats reports and drill-downs, Map routes/coverage/labels/zoom, Data Sync retained selection/manual
dates/history, Sources new/edit/validation, Preferences and account/reset dialogs. For
administration cover Users/session revocation/invitations, Regions search/paging/Show all/context
menus/boundary map, progress/storage, application/Helm settings, and the complete announcement
table, editor, audience picker, busy/dismissal/delete and recipient-banner flows.

Verify keyboard shortcuts and their editing/modal guards, pointer menus without tooltips, focus
return, disabled/busy cursors, clipping/ellipsis, table row/menu/ caption geometry, stable paging
and in-place polling. Retained-tab tests must exercise camera/map instance identity, row/table DOM
identity, range/report state, scroll and inactive polling, including races during deletes and
navigation.

Open Swagger by Shift-clicking both header targets, assert a separate no-opener tab and unchanged
original workspace, and verify normal home navigation plus cookie/CSRF/bearer precedence. Do not
send real announcements, mutate real user settings, trigger sync or expose private GPS during
browser verification.

### Performance And Delivery Acceptance

Repeat the three-sample cold-cache protocol for login, Summary and Accounts with the same
browser/CPU/network/API conditions. Report median and range, FCP and selected-view readiness
separately, as well as initial decoded/encoded JS/CSS, request count and resource timings. Add warm
reload and first/subsequent tab visits; measure the additional first-use cost rather than hiding it.

Inspect requests directly: no admin resources for public/ordinary-user startup, no user resources
for admin startup, no map engine/CSS before a map, no repeated downloads or remounts on retained
revisits, and correct cache headers after deployment. Confirm no page/console/module failures
outside deliberately induced error cases. Do not declare a latency improvement from byte reductions
alone.

## Execution Results

### Implementation And Resource Measurements

Source ownership is implemented under the planned directories. The root `App` now admits
authenticated role shells through dynamic imports. The administrator session gate and independent
QueryClient remain shared authentication code, so an unauthenticated admin deep link downloads no
admin application resources. Owner pages and administrator sections load inside their retained
workspaces. The MapLibre CSS dependency is deferred alongside an actual map.

The first published timing pass exposed an additional shell/preferences/page waterfall for Summary:
first paint improved, but selected-view readiness did not. After authentication, the bootstrap now
starts the initial selected workspace's import in parallel with its role shell. Other tabs remain
deferred and no page query runs before its component mounts. Co-used deferred controls and table
primitives have explicit `workspace-ui` and `table-ui` chunks to avoid excessive one-symbol
requests. Their bootstrap dependencies remain separate, and the public closure is checked to exclude
workspace-only widgets and Radix code. Profile and preference bootstrap reads also run in parallel
with authenticated role code, instead of waiting for the role component to mount. Owner
initialization is session/principal-keyed and abortable; administrator reads use the independent
administrator QueryClient. Existing initialize-only preference writes, default timezone behavior and
applying the saved theme before layout are retained.

The emitted eager dependency closures measure as follows. Role/view rows include the bootstrap and
shared dependencies; they are totals, not additional downloads. Local compression settings match the
initial review. Build timestamps can change hashes and a few JavaScript bytes without changing the
loading topology.

| First View | JavaScript Bytes | JavaScript Gzip Bytes | CSS Bytes | CSS Gzip Bytes |
|---|---:|---:|---:|---:|
| Public authentication | 276,103 | 87,975 | 62,461 | 13,252 |
| Ordinary-user Summary | 519,191 | 171,073 | 122,583 | 24,519 |
| Administrator Accounts | 450,412 | 146,658 | 84,782 | 18,258 |

Against the original review, public initial JavaScript decreases by about 63% and CSS by about 71%.
Summary decreases by about 31% JavaScript and 42% CSS; Accounts decreases by about 40% JavaScript
and 60% CSS. MapLibre's approximately 1.05 MB JavaScript engine is unchanged and remains a first-map
cost.

All original stylesheet selector/declaration pairs were audited across the split. Browser image
comparison exposed shared rules that a simple class-name ownership scan misclassified: exclusions in
table-hover selectors and generic alternatives inside keyboard/disabled-control `:is()` lists must
not make those rules user-only. These rules remain common. Two explicit precedence adjustments
preserve the old computed appearance despite asynchronous stylesheet order: shared state-message
typography outranks feature surface defaults, and map-control group styling outranks MapLibre's
nonempty-group shadow. Workspace loading/error states use the workspace height instead of extending
below the fixed header. No cascade-layer hierarchy or role stylesheet duplication is introduced.

The generic loading text has a shared, noninteractive viewport-centered portal, with optional
branding above the text. Its position is independent of the bootstrap/workspace container, header,
sidebars and announcement height. Inactive retained workspaces suppress their portal; contextual
feature loading remains within its feature surface.

### Verified Checks

The complete suite passes all 1,496 existing UI tests plus three new lazy-workspace tests, along
with the 25 Swagger session-interceptor cases. New tests cover unvisited import suppression, delayed
focus handoff, retained field/DOM state, modal-focus protection and explicit module-failure
recovery. The source move also passes an AST comparison for 128 unchanged implementation/test files,
excluding imports/re-exports and deliberately split or updated files.

Typecheck/build, formatting, CSP/favicon and shared CSS/naming guards pass. The new
`check:role-loading` checks physical dependency direction and actual emitted chunk/CSS closures,
including exclusion of the other role, unvisited pages, MapLibre and OSM rebuild documentation from
inappropriate startup closures. The new browser acceptance command checks public/unauthenticated
admin entry, first-use tabs/sections, retained DOM without repeated downloads, both role-switch
orders, private shell removal, shared keyboard/disabled styles, state typography, and recovery from
rejected role/feature chunks. Deliberately held role scripts prove that profile/preferences load
while shell code is pending, without starting workspace queries or rendering the header before
initialization completes.

Local light/dark checks cover Sources validation and root paths, session-revocation availability,
announcement polling/editor/busy/delete flows, 36 shared table-menu placements across
narrow/normal/wide and short viewports, calendar/range entry across owner pages, and real MapLibre
controls/shortcuts. Of 53 comparable image pairs, 49 match with a per-channel tolerance of four
levels. The remaining differences are two dynamic timestamp regions and two two-pixel rasterization
variations; the split's table hover, disabled-control, state-font and map-shadow regressions were
corrected before final verification.

Published checks repeat the ten role-resource/initialization/recovery flows, 16 staged login/reload
cases, eight Swagger cookie/CSRF/bearer/new-tab cases, and both themes/sizes of real map and
session-revocation behavior. API requests are synthetic; no production account settings, outbound
announcements, ingest jobs or private GPS are changed by these checks.

Helm tests and lint/render checks pass. The rendered and standalone Nginx configurations share the
successful-asset-only immutable policy; HTML, build metadata, missing-asset 404s and inherited CSP
retain their contracts. Regenerating the public installer README corrected three pre-existing
e-mail-description differences from its canonical values comments without changing setting values.

### Reproducible Verification

From the repository root:

```sh
env NODE_OPTIONS=--no-experimental-webstorage npm --prefix ui test
npm --prefix ui run build
npm --prefix ui run format:check
go test ./tests/helm
./scripts/check-helm.sh
```

The browser acceptance command supports a local browser or a Playwright server. It intercepts domain
requests with synthetic test fixtures and can test a locally built `ui/dist` against the selected
origin without domain writes:

```sh
PLAYWRIGHT_WS=ws://browser.example.invalid:3000 \
UI_BASE_URL=https://workouts.example.invalid \
UI_DIST_FIXTURE=1 \
npm --prefix ui run test:role-loading
```

Omit `UI_DIST_FIXTURE` to verify published resources. Browser reports default to the ignored
`ui/test-results/role-loading/` directory; `UI_ACCEPTANCE_OUTPUT` selects another destination.
Operational rollout receipts belong in [Development Progress](development-progress.md).

### Published Measurements

The final published run repeats the introduction's three-sample protocol with the same browser,
viewport, CPU/network settings and synthetic API responses. The final samples follow the
initial-view and metadata parallelization, rather than the earlier intermediate builds that exposed
the waterfall.

| Cold Flow | Before Median Ready | After Median Ready | After Ready Range | Median FCP Before / After |
|---|---:|---:|---:|---:|
| Public login | 4.601 s | 1.304 s | 1.288-2.460 s | 3.924 / 1.060 s |
| Ordinary-user Summary | 3.685 s | 3.384 s | 2.677-3.556 s | 2.660 / 1.184 s |
| Administrator Accounts | 4.799 s | 2.783 s | 2.671-2.870 s | 2.816 / 1.052 s |

Warm reloads enable the browser cache, visit each flow once, then measure a normal reload in the
same context. The before-warm samples were collected separately before deployment, with the same
throttling settings:

| Warm Flow | Before Median Ready | After Median Ready | After Ready Range | Median FCP Before / After |
|---|---:|---:|---:|---:|
| Public login | 1.884 s | 0.997 s | 0.879-1.265 s | 1.172 / 0.768 s |
| Ordinary-user Summary | 2.519 s | 2.598 s | 1.624-2.765 s | 2.056 / 1.024 s |
| Administrator Accounts | 1.671 s | 2.027 s | 1.954-2.994 s | 1.020 / 0.836 s |

Cold selected-view medians and first paint improve in these samples. Warm authenticated readiness
does not consistently improve: Summary is slightly slower and Accounts is slower in this small run.
Treat these as observed samples, not a uniform latency-speedup claim. Three samples and uncontrolled
host/upstream conditions are insufficient to separate scheduling noise from warm-path overhead;
further warm-path CPU/network tracing remains useful.

The unthrottled published role-acceptance run also measures automation-observed first/subsequent
navigation, including browser-driver round trips:

| Transition | Observed Ready Time | Loading Behavior |
|---|---:|---|
| First Data Sync visit | 1.115 s | Downloads Data Sync code on demand |
| First Stats visit | 3.543 s | Downloads Stats code on demand |
| Retained Data Sync revisit | 0.495 s | No additional script/style requests |
| First Announcements visit | 1.792 s | Downloads publishing code on demand |
| Retained Accounts revisit | 0.345 s | Same table DOM, cached code |

These single transition samples are not comparable to the throttled startup medians. They make the
first-use cost explicit; it was not eliminated, but moved off unrelated startup paths. Map and its
engine retain their separate first-use cost. The published resources confirm immutable successful
assets, no-cache HTML/metadata without ETags, real uncached missing-asset 404s and retained CSP.
