# Development Progress

This document tracks technical project status separately from the public [README](../README.md).
Milestones 1-11 are complete. The authoritative [M11 closeout](#milestone-11-closeout) records full
owner acceptance of the iPhone, iPad and desktop journeys and recorded verification evidence. The
[M10 closeout](#milestone-10-closeout) records the accepted administrator scope, final corrections
and deferred work. The [M9 closeout](#milestone-9-closeout) records owner acceptance of Stats/New
Coverage and the navigation/UX follow-ups. The [M8 closeout](#milestone-8-closeout) retains its
approval and final live browser pass. Historical M7 measurements stay in
[Coverage Acceptance Results](coverage-acceptance-results.md) and are not reinterpreted here.
Documentation dates use `America/Los_Angeles` and M/D/YYYY.

The 12/21/2026 plan inserts **M12 Manual Uploads And Tab-Specific Help**, followed by **M13
verification/benchmarking**, **M14 publication** and **M15 production hardening**. Dated historical
entries retain the milestone numbering used when recorded: their former M12/M13/M14 qualification,
publication and production references map to current M13/M14/M15. Measurements and accepted M1-M11
scope are not changed by this renumbering.

## Current Status

| Area | Status |
|---|---|
| M8 source implementation | Complete and accepted; iCloud ingest, available-map Coverage recovery and final live browser gate verified; see [closeout](#milestone-8-closeout) |
| Milestone plan | Milestones 1-11 complete; M12 Manual Uploads And Tab-Specific Help is in progress, with uploads deployed and contextual help planned; M13 benchmarking/verification, M14 publication and M15 production follow; see [current M12 scope](#milestone-12-manual-uploads-and-tab-specific-help) |
| Committed-route Coverage pipeline | Folded-028 contract introduced at Helm revision 29 remains deployed; exact eligible cohorts and mixed-failure automatic recovery active |
| Metadata-driven Coverage reconciliation | Deployed at Helm 62; initialization complete; selected real PostgreSQL matrix and three live unchanged cycles PASS with no GPS/ROI, new jobs or changed rows |
| Concurrent coverage and reader coordination | Deployed and focused verification complete; one coverage pod runs two jobs with shared least-active reader assignment |
| Application database | Canonical source/schema 34, minimum runtime 32, baseline 27, ledger 0-34; manual-upload preferences, intake/import inventory and lifecycle routines in 034; rejected evidence folded into 013, account email preferences into 002, region management in 033 and display currentness in 030; retained prefix/timestamps, object identities and private data preserved |
| Historical database checkpoints | Superseded; detailed historical source/catalog receipts are private and do not define current compatibility |
| OSM database | Source/schema 12, minimum 10; durable regional generation high-watermarks and statistics receipts; healthy preparation skips installed map-data scans and retained promotion numbers/source hashes remain intact |
| Park/education boundary correction | OSM NorCal generation 20 (build ID 155), importer 4 / derivation 22 active and current; historical generation-18 recovery receipts remain below |
| Source layout | Account access/purge foundation 002, source-check lane 003; continuity 009/010, pipeline 028, status 029, display/Stats/currentness 030, tiles 031, admin metadata/fences 032, consolidated OSM region management 033, manual-upload preference/tracking foundation 034 |
| Old-contract 28 repair | Approved exact actual-profile repair rehearsed on a protected actual backup, then applied under the real non-superuser migration login; preservation and new readiness verified |
| UI follow-up | Owner Data Sources dialog delivers source table, add/edit/delete, typed settings, write-only retention placeholders and bounded connection-check feedback; Preferences fixes retained |
| UI iteration | Reusable Node ESM tooling under ui/scripts replaces per-release private operators; the visual lane runs targeted tests, one build and a two-context smoke, measured at 40.4 seconds; broader checks require a scoped reason |
| Browser live location | Helm 641 adds a 1px outward alpha fade to the rounded end marker; its opaque fill/border remain intact; expedited visual validation and native side/corner checks pass |
| Historical yearly recovery | Available-map Coverage independently settled; final measurements retained privately; M8 accepted without a capacity claim |
| Chart semantics | Helm 194 adds a separate limited OSM controller and approved updater template, default dispatch concurrency 1; existing credentials/configuration and Martin preserved |
| Legacy route repair | Authorized repair and failed-only retries complete; all affected routes have current durable matches, with no failed/queued repair work remaining |
| Reader policy | Strict replica-only enforcement is active; the chart default remains false |
| Release | Helm 641, dev-20261224; the rounded end marker joins the outward-feathered circles; seven Deployments, held Coverage/schema 34 and 1Gi scratch are preserved |
| Coverage parking-repair recovery | Historical v83 repair retained; matcher v85 is current; two complete private replays succeeded with 222 prepared segments and no recovery-excluded GPS points; earlier queued recovery follows current-target reconciliation, while successful-v82 reuse and redundant policy-only queue cleanup remain open |
| Ingest-phase progress | Deployed behavior retained in source 029; actual worker phases and durable Events, source-aware detail and faster Running polling; see [follow-up](#ingest-phase-progress-follow-up-029) |
| Click-highlight follow-up | Deployed behavior retained in source 030; full-group geometry, cancellation/cache guards and camera/tile-ready highlighting active; earlier test counts retain their original scope |
| Canonical display identity | Policy coverage-display-identity-v1 retained; qualified M8 acceptance remains historical |
| Summary aggregates | Measured-distance totals/averages include route-less types; Workouts pairs the total with a right-aligned GPS-route count |
| Latest performance comparison | Canonical authorized desktop/4K run completed all required views without observed delivery errors; wire-size benefit observed, no latency-speedup or capacity certification; dense raw completion remains slow |
| Early hard-gap matcher correction | Implemented, verified and deployed; selective failed-target recovery verified privately; existing bounds and successful Coverage preserved |
| Coverage display optimization | Compact foundation and canonical identity combined in source 030; deployed hover/cache/overlay behavior unchanged; M8 accepted, capacity not certified |
| Tile-local map optimization | All six 031 optimizations remain deployed; consolidated 031 LOD/optimized SQL, scheduling and gzip delivery live at 67; scoped completeness verified, not fast dense raw rendering |
| Raw route continuity | 009 enforces the existing Coverage spatial boundary during ingest-derived geometry and focused display; authorized existing-data scan/repair verified with source observations and valid evidence preserved |

Runtime deployment, the earlier authorized legacy repair and M8 acceptance are complete. Explicit
user approval and the final qualified live browser pass close the milestone; no further owner
decision is needed. Expired iCloud access was recovered through the API before historical ingest.
Host `rclone.conf` was not read.

## UI Iteration Workflow

The earlier visual cycles unnecessarily repeated full application tests and long mixed-behavior
browser matrices. Per-release private operators also encoded oversized verification inventories.
This made small marker adjustments take far longer than their implementation and rollout required.

The [fast iteration workflow](ui-iteration.md) now uses the existing Node ESM `.mjs` convention
under `ui/scripts/`, including helpers and tests. `make ui-visual-check` selects the two affected
marker test files, runs one production build with its existing typechecks, and runs a focused
desktop DPR 1 / phone DPR 3 smoke in both themes. The measured complete check passes in 40.382
seconds: 6.376 seconds for 64 targeted tests, 18.799 seconds for build/typecheck and 13.681 seconds
for the two-context, ten-check browser smoke. The checker has a 180-second total budget and the
browser smoke a 60-second budget; neither silently expands scope or falls back to a full matrix.

The reusable rollout operator has explicit visual/full verification profiles and derives revisions
from its inspected baseline. The visual profile accepts four evidence keys rather than a new
feature-specific checklist for every change. Existing chart, sparse/effective settings, rendered
resource, provenance, backend-container, storage, current-tag and licensing guards remain. Nineteen
offline Node tooling tests pass. Read-only inspection of the deployed release and local sealing of
the fresh visual evidence pass; image build/publish/deploy phases are not executed for this
tooling-only change. The application remains at Helm 639.

Application jsdom discovery still includes all 110 established test files, while Node tooling tests
run separately and are included by the full UI test command. Agent instructions now require this
proportionate path for localized visuals, preserve explicit live-only requests, and reserve broader
tests for relevant behavioral or structural changes. Historical release receipts below keep their
original scope.

## Browser Live Location

### Rounded End Outer Alpha Feather: Helm 641

The end marker keeps its 22px opaque side, 16px fill, 3px border and 3px opaque corner radius. A
one-pixel outward alpha ramp follows its rounded signed-distance contour, giving a 24px maximum soft
footprint in a 26px frame and 104px sprite at pixel ratio 4. The opaque red gradient, 40%
inner-border composite and solid outer border remain intact; 7,584 frozen opaque pixels retain their
exact values. Start and location sprites are unchanged.

The expedited lane passes 66 targeted tests and the production build/typecheck. The first desktop
smoke reaches its 8-second navigation limit before initialization, while phone smoke passes. The
test-only navigation allowance increases to 12 seconds within the unchanged 60-second smoke budget.
Focused tests and both visual contexts then pass, reusing the successful production build rather
than rebuilding unchanged application inputs. The guarded UI rollout completes at Helm 641. Native
Safari samples confirm the side and corner opacity ramps, full opaque border, continued red inner
blend and transparent padding. Chart, values/provenance, backend identities and storage are
preserved.

### Larger Location Dot: Helm 640

The location fill increases from 16px to 18px, keeping its 3px border and one-pixel outward alpha
ramp. The opaque diameter is now 24px and the maximum soft footprint 26px, in a 112px sprite at
pixel ratio 4. The flat center and approved theme colors remain; the inner blend follows radii 8.5px
to 9.5px. The funnel neck matches the 18px fill at the 24px opaque edge, and accuracy visibility
uses the new 12px opaque radius. Start/end markers and acquisition behavior are unchanged.

The expedited `visual` profile passes 64 targeted tests, one production build/typecheck and the
two-context light/dark desktop/phone smoke in 53.986 seconds. The reusable `.mjs` operator completes
build, publish, deployment and invariant verification at Helm 640 without a release-specific script
or a full matrix. Native Safari loads the 112px sprite and an 18px funnel neck, with the opaque
border, outward fade and transparent padding intact. Sprite geometry is verified before the initial
position arrives; the final foreground check also confirms the location control is present. No
synthetic location is supplied to the device. Exact chart, sparse/effective settings, provenance,
backend identities and storage remain preserved.

### Outward Circular Alpha Feather: Helm 639

The owner likes and approves the Helm 638 inner fill-to-border blends and requests an additional 1
CSS-pixel outward alpha feather for the circular location dot and green start only. The new ramp
begins beyond the full current opaque border, not inside it, preserving nominal dimensions and
border thickness. Location stays opaque through radius 11px, then fades from alpha 1 to 0 over radii
11px to 12px. Its nominal 16px fill, 3px border and 22px opaque diameter remain, while its maximum
soft footprint is 24px. A 26px CSS frame becomes a 104px RGBA image at pixel ratio 4, with 1px
transparent padding beyond the feather.

Start stays opaque through radius 12px and fades from alpha 1 to 0 over radii 12px to 13px. Its
nominal 18px fill, 3px border and 24px opaque diameter remain; its maximum soft footprint is 26px. A
28px CSS frame becomes a 112px RGBA image at pixel ratio 4, with 1px transparent padding beyond the
feather. The approved location radius-7.5px-to-8.5px and start radius-8.5px-to-9.5px inner color
bands remain unchanged. There is no inward fade, border thinning, DOM marker or CSS blur. The
upload/rendering pipeline composites the border-colored ramps without dark or colored fringes.
Subpixel RGB is averaged with alpha weights and stored straight; MapLibre automatically
premultiplies typed RGBA data before GPU upload, so caller data must not be premultiplied twice.

The rounded finish square keeps its byte-identical 96px image, 24px frame, 22px outer side, 3px
corner radius and existing 40% inner-border blend. Location's 16px funnel neck remains tied to the
22px opaque diameter, not the soft footprint; its colors/extent/alpha, the accuracy threshold and
the last-known-position recovery policy remain unchanged.

Helm 639 deploys the change after all 2,955 tests in 110 files, the production build, CSS guards,
formatting, documentation privacy and Helm checks pass. All 18 actual MapLibre/WebGL matrix scenes
and all 23 location recovery checks pass. The expanded DPR 1, 2 and 3 suite passes 30 checks,
including 72 paired black/white background captures across themes and subpixel phases. Independent
predictions premultiply each source texel before bilinear filtering and background compositing. The
checks cover initial upload, image updates and style restoration, with preserved opaque diameters,
the separate outward opacity ramp, constant border hue and transparent padding.

After reload, Simulator Safari loads 104px location sprites and 112px start sprites at pixel
ratio 4. Both blue recipes and start retain fully opaque interiors, decreasing opacity through the
added outer pixel and zero-alpha padding. Straight RGB remains the correct border color throughout
the ramp. Native END RGBA still matches Helm 638 byte for byte. The comparison is reviewed at map
DPR 3, with one working canvas and location control. Temporary inspection state is removed. Exact
chart content, sparse/effective settings, Applied Chart Values provenance, protected non-UI
containers and storage are preserved. Owner appearance comparison remains pending. The Helm 638
receipts below retain their original historical scope.

### Historical Circular Fill/Border Gradient Comparison Preview: Helm 638

The requested comparison preview combines fill and border gradients for the circular location dot
and green start marker, using native WebGL RGBA sprites rather than CSS/DOM markers. Location
retains its nominal 16px fill, 3px border and 22px outer diameter. The flat 2px-radius core and
approved theme colors remain: center 10% toward white, dark edge 30% darker with white border, and
light edge 35% toward white with border `#535353`, relative to original blue `#2684ff`. Its blue
edge stop moves to radius 7.5px, blending to the theme border at radius 8.5px. This is a 1 CSS-pixel
band centered on the nominal radius-8px fill boundary, followed by solid border to the existing
outer alpha edge at radius 11px.

Start retains its nominal 18px fill, 3px border and 24px outer diameter. Its flat 3px-radius core
stays 15% toward white relative to original green `#20a464`; the 15%-darker edge stop moves to
radius 8.5px, blending to slate `#334155` at radius 9.5px. This is the corresponding 1px band
centered on radius 9px, followed by solid slate to the existing alpha edge at radius 12px. Each
nominal 3px border therefore has 2.5px of solid color plus its half of the blend band.

The sprite recipes evaluate the equivalent of CSS radial-gradient color stops into four-times RGBA
pixels. They add a defined color-transition band rather than whole-marker blur or new filtering. The
rounded red finish square, its gradient and border construction retain the Helm 637 recipe. The
funnel, accuracy geometry and quiet-watch last-known-position recovery policy also remain as
recorded for Helm 637.

Helm 638 deploys the comparison build after all 2,949 tests in 110 files, the production build, CSS
guards, formatting, documentation privacy and Helm checks pass. All 18 actual MapLibre/WebGL matrix
scenes and all 23 location recovery checks pass. A separate DPR 1, 2 and 3 suite passes 27 checks
across both themes, three subpixel phases and ten angles. It compares opaque mixed-color samples
against independent raster/bilinear predictions, fits the nominal fill at the 50% blend contour and
verifies unchanged outer shapes and the entire finish bitmap. Symmetric DPR 1 sampling phase limits
are reported rather than hidden by widened color tolerances.

After a clean reload, Simulator Safari verifies the mixed-color bands in the loaded start and both
blue sprites, followed by solid border and unchanged outside alpha. The map still renders at DPR 3:
a 397px by 662px CSS canvas has a 1191px by 1986px drawing buffer. The finish's full native RGBA
digest matches Helm 637. No live-preview patch is present; temporary inspection state is removed.
The UI-only rollout preserves exact chart content, sparse/effective values, Applied Chart Values
provenance, protected non-UI containers and storage. Owner desktop/iPhone appearance comparison is
pending. The following Helm 637 receipts retain their original historical scope.

### Historical Approved Final Visuals And Quiet-Watch Recovery: Helm 637

The owner approved the latest live previews for permanent implementation, together with correction
of quiet-watch position loss. The location dot becomes a 16px fill with a 3px border, 22px overall,
retaining its flat 4px-diameter core (2px radius) and extending the gradient from radius 2px to 8px.
The approved blue recipes remain unchanged: base `#2684ff`, both centers 10% toward white, dark edge
30% darker with a white border, and light edge 35% toward white with border `#535353`. The funnel
neck becomes 16px at the 22px outer border; 40px extent, base-blue RGB and peak alpha 165 remain.
Accuracy retains 25% opacity and a 10km radius cap, with an 11px projected visibility threshold.

Start remains a 24px-outer circle with an 18px fill and 3px solid slate border. Its radial green
gradient uses base `#20a464`, a flat 6px-diameter core (3px radius) blended 15% toward white, and an
edge 15% darker at radius 9px. Finish becomes a 22px square with a 16px fill and 3px border. Its
concentric-square gradient uses base `#d3423f`, a flat 4px-square core (2px half-side) blended 25%
toward white, and an edge 10% darker. Red fill continues beneath the inner 1px border strip, which
blends 40% slate over that fill; the outer 2px is solid slate. Both endpoint outlines now use
`#334155` regardless of theme. Both use 24px logical frames, with 1px transparent finish padding;
four-times raster resolution supplies 96px images without enlarging the displayed markers. The
finish and its border add 3px outer corner rounding. Inner border contours are uniform insets with
radii reduced by the inset, not independently set to 3px. The concentric-square gradient clips to
that rounded shape; the 22px outer side, 16px fill and 3px border remain the same. Viewport
alignment, endpoint shape/focus/fade/order and style restoration remain required.

Stationary geolocation watches may legitimately emit no periodic callbacks. The current authorized
Map session must keep its last-known valid position without expiring it after 30 seconds of silence.
A foreground health probe follows 30 seconds of quiet. The implemented hook uses bounded
`getCurrentPosition` recovery with a 15-second timeout, a single in-flight request and
acquisition-generation fencing. Transient failures schedule a 5-second retry; accepted healthy data
resets the normal quiet interval. Transient watch errors, unavailable-position results and timeouts
retain the known position. Hidden/inactive Map pauses watches and recovery timers, then immediately
reuses the known position and refreshes on return. Actual denial or a missing geolocation API clears
the position; no initial position means no marker/control. Real acquisition timestamps remain
unchanged when reusing data, and five-second compass expiry remains independent. Copy and recenter
use the current last-known valid position; age alone no longer cancels copying. Other gesture and
conditional-zoom contracts remain in force. No implicit storage, coordinate transmission or logging
is added; explicit clipboard copy remains the sole user-directed external write.

Helm 637 deploys the implementation after a fresh passing suite of 2,943 tests in 110 files, the
production build, CSS guards, formatting, documentation privacy and Helm checks. All 18 actual
MapLibre/WebGL visual scenes pass, including the final gradients, rounded end corners, softened
inner border, uniform endpoint styling across themes, larger location dot and funnel, sprite/style
restoration, clipboard gestures and the conditional recenter threshold. A separate two-scene
recovery suite passes 23 checks. It retains stationary positions for more than six simulated minutes
with unchanged acquisition timestamps, recovers from initial and later timeouts without reload,
bounds request concurrency, pauses hidden/inactive work, fences retired callbacks and clears on
actual permission/API loss.

Deployed Simulator Safari verifies the permanent sprites and uses controlled geolocation with real
JavaScript timers to cross the old expiry boundary. After more than 35 real seconds, the point and
button remain visible with the original acquisition timestamp and an unchanged healthy watch. They
remain visible through an injected watch/probe timeout and automatic recovery. Across 184 retention
samples, every point/control/reference check remains satisfied, with at most one watch and one probe
active. No clock override or hardware movement claim is involved. Cleanup restores native
geolocation, reloads away synthetic state and restores the original camera and theme. A subsequent
native observation finds a browser-provided position more than 126 seconds old still visible with
its button, confirming the stationary case after test-provider removal.

The UI-only rollout preserves exact chart content, sparse/effective settings, Applied Chart Values
provenance, protected non-UI containers and storage. The Helm 634/635/636 receipts below retain
their original historical scope.

### Historical Hold-Release Copy, 20px Location Dot And Route Endpoints: Helm 636

Helm 636 combines hidden current-location copying, a larger location dot and gradient route
endpoints. Holding the current-location button for at least two seconds and releasing over it copies
the latest fresh fix as six-decimal latitude, one space and six-decimal longitude. The clipboard
call belongs directly to release, not a timer or asynchronous continuation, to retain Safari user
activation. Pointer movement has an 8px stationary tolerance; release outside cancels even within
that distance. Drag away, pointer cancellation, lost capture, blur, hiding, disabling, inactive Map,
unmount, a stale or missing fix and multitouch cancel. Focused Space/Enter hold-release is
equivalent. A valid hold consumes the compatibility click without recenter, zoom or compass
permission; the next independent tap retains the existing conditional recenter behavior. No visible
hint or toggle is added. Clipboard absence, denial and errors are quiet. Explicit user copy may
write coordinates to the system clipboard; fixes otherwise stay in browser memory without logging,
network transmission or persistence.

The dot becomes a 14px fill plus a 3px border, for a 20px outer diameter. The flat center remains
4px across (2px radius), with the gradient now extending from radius 2px to radius 7px. The approved
Helm 634 colors remain exact: base `#2684ff`; both centers blend it 10% toward white, rounded
`#3c90ff`; dark edges are 30% darker, rounded `#1b5cb3`, with a white border; light edges blend the
base 35% toward white, rounded `#72afff`, with the existing `#535353` border. Each blue adjustment
is relative to the original base; sprites retain floating-point color endpoints before rasterizing.
The funnel neck becomes 14px at the 20px outer border beneath the dot, retaining the 40px extent,
base blue and peak alpha 165 in both themes. Accuracy remains at 25% opacity with a 10km radius cap;
its projected visibility threshold becomes 10px. Viewport-aligned dot geometry, UI-theme ownership,
map-tilted accuracy/heading and state-preserving theme/style restoration remain required.

The same rollout adds a 24px-outer green start circle with an 18px visible fill and 3px border, plus
a 20px-outer red finish square with a 14px visible fill and 3px border. The finish paints within a
22px SVG with 1px transparent padding on every side. Both fills keep a flat 6px-diameter core (3px
radius), blended 10% toward white from the original green `#20a464` or red `#d3423f`. They fade to
30% darker than that original base at radius 9px for the circle and radius 7px for the square, with
the square's corners clamped to the darker edge color. Theme outlines remain `#334155` in dark UI
and `#d1d5db` in light UI. Start changes from a circle layer to an SVG symbol; both endpoint symbols
remain viewport-aligned and fixed-size, preserving the circle/square shapes through camera pitch.
Existing endpoint focus/hover ownership, raw-route membership, fade, visibility, style restoration
and finish-before-start order remain required. The
[endpoint contract](functional-spec.md#route-endpoint-markers) records the normative recipe.

The final source passes a fresh 2,899-test suite in 109 files, the production build, CSS guards,
formatting, documentation privacy and Helm checks. All 18 actual MapLibre/WebGL browser scenes pass.
The four granted phone/desktop and light/dark cases verify real clipboard write/readback, trusted
release-event ownership, exact coordinate formatting, latest-fix sampling, cancellation, keyboard
holds, failure handling and next-independent-tap behavior. Boundary checks retain the recenter zoom
rule. Pixel measurements cover the larger dot/funnel, both theme recipes, endpoint sizes, flat
gradient cores, darkened edges, 3px outlines, transparent finish padding and fixed viewport geometry
through zoom/pitch changes. Endpoint SVGs use 4x rasterization to avoid light-outline color bleed
without enlarging their displayed dimensions; the shared 400ms endpoint fade remains intact.

Deployed Simulator Safari at 440 by 796 verifies dark, light and dark again, including 88px location
sprites at pixel ratio 4, 96px start sprites at ratio 4 and 88px finish sprites at ratio 4. Sampled
endpoint centers remain flat through radius 3px, darken outward and retain the correct theme border;
finish padding is transparent. Scripted release checks invoke Safari's real clipboard method under
inspector-emulated activation: the native write promise resolves, releasing just outside cancels,
compatibility clicks remain consumed and a subsequent short tap recenters from zoom 12 to 15. Those
native events are synthetic, not a physical trusted-touch acceptance claim. No preexisting clipboard
contents are read. The original camera, methods and theme are restored; temporary state is removed.
An initial native module-resource loading failure is resolved by refreshing the valid cached asset
and reloading; the working workspace is verified afterward. Exact chart content, sparse/effective
settings, Applied Chart Values provenance, protected non-UI containers and storage are preserved.
The Helm 634/635 measurements below retain their original historical scope.

### Historical Conditional Recenter Zoom: Helm 635

Recenter now reads the actual zoom at activation. At zoom 12 or lower, its existing 350ms transition
both centers the latest fix and zooms to 15. Values above 12, including fractional 12.0001, retain
their zoom and only pan. The comparison does not round. Bearing, pitch, zero-padding canvas-center
alignment, foreground permissions and one-shot/no-follow behavior are retained.

Helm 635 deploys the change after a fresh passing suite of 2,770 tests in 109 files, a production
build, CSS guards, formatting, documentation privacy and Helm checks. All 18 actual MapLibre/WebGL
browser scenes pass. Activation zooms 9.5, 12, 12.0001, 14.713 and 15 cover both branches without
rounding, including smooth combined pan/zoom, centered results, unchanged bearing/pitch and no
camera follow after later fixes. Approved light/dark visual recipes and style restoration remain
verified.

Deployed Simulator Safari at 440 by 796 confirms 11.5 and 12 transition to 15; 12.0001 and 14.713
remain unchanged and omit a zoom override. All four 350ms transitions keep bearing 32 and pitch 50,
center the requested fix within 0.1px and render intermediate animation frames. Temporary camera
instrumentation is removed and the complete original camera restored afterward. Exact chart,
sparse/effective settings, Applied Chart Values provenance, protected non-UI containers and storage
remain preserved. Earlier receipts below retain their historical scope.

### Historical Approved Visual Recipes: Helm 634

The owner approved both dark and light dot/cone recipes, now permanently implemented and deployed at
Helm 634. The approved dot has a 12px fill, a 3px border and an 18px outer diameter. Its radial
gradient stays flat within a 4px-diameter center (2px radius), then fades from radius 2px to radius
6px. Both centers blend the original base blue `#2684ff` 10% toward white to produce rounded
`#3c90ff`. The dark edge is 30% darker than the base, rounded `#1b5cb3`, with a white border. The
light edge blends the original base 35% toward white, rounded `#72afff`; its `#535353` border blends
the previous `#404040` 10% toward white. Blue percentages are relative to the original base, not
another stop; actual sprites rasterize floating-point color endpoints.

The dot uses a circular, fixed-size, viewport-aligned symbol sprite rather than the earlier circle
layer. Only the geographic accuracy area and heading cone follow camera tilt. The 40px cone keeps
base-blue RGB in both themes and gains 10% relative opacity, raising peak alpha from 150 to 165. It
is truncated beneath the dot with a 12px neck at the 18px outer border. Accuracy remains a
25%-opacity geodesic area with a 10km radius cap; its projected visibility threshold changes from
6px to 9px. The dot recipe follows UI `preferences.theme` and survives reloads and base-map
family/style changes. Theme switching retains the live fix, camera and position/heading tween.

Foreground geolocation, permission handling, freshness, privacy, control placement and one-shot
recenter contracts remain intact. The
[functional contract](functional-spec.md#browser-live-location-and-recenter),
[architecture boundaries](architecture.md#browser-live-location) and
[UI style guide](ui-style-guide.md) describe the approved follow-up. A fresh 2,754-test suite in 109
files passes, alongside the production build, CSS guards, formatting, documentation privacy and Helm
checks. All 18 actual MapLibre/WebGL browser scenes pass with pixel measurements for the 4px central
circle, radial gradients, 12px fill, 3px theme-specific border, fixed 18px diameter through
zoom/pitch changes, and the revised cone. Theme roundtrips and image-clearing style replacement
restore the correct recipe while retaining map/source identity, watch ownership and camera state.

After a clean deployed reload, Simulator Safari at 440 by 796 verifies dark, light and dark again
through the application theme controls, with no live-preview patch present. Both sprites preserve
the flat central color and circular viewport alignment; border samples are white in dark theme and
RGB 83/83/83 in light theme. The map and location source remain the same instances, the cone retains
map alignment, and screenshots show both permanent designs. The initial theme and camera are
restored after visual inspection. The UI-only rollout preserves exact chart content,
sparse/effective settings, Applied Chart Values provenance, protected non-UI containers, icon
licensing and storage. The following Helm 633 receipts remain historical evidence for the original
visuals.

### Historical Helm 633 Implementation And Verification

Helm 633 introduced `useCurrentLocation.ts` and `currentLocationOverlay.ts`, integrated with
`MapPage.tsx` and the shared `MapCircleButton`. The hook watches only while Map is active and the
document is visible. It publishes the first valid fix immediately, coalesces later updates to 1Hz
and expires fixes after 30 seconds. Absolute compass heading takes precedence over travel heading;
optional iOS compass permission is requested only by the user's recenter gesture. Browser
geolocation may prompt on Map open, as the earlier empty-map initialization already could.
Unavailable or denied geolocation silently leaves the marker and control absent. Fixes remain in
browser memory without local-storage persistence, network transmission or logging.

That rollout used an 8px blue dot with a 2px white stroke (12px outer diameter). The dot and border
remain circular, viewport-aligned and fixed-size, using viewport pitch alignment and scaling. Only
the geographic accuracy area and heading cone follow camera tilt. The 25%-opacity area represents
actual distance, caps the radius at 10km and hides at a projected radius of 6px or less. A 40px
gradient cone follows a known heading; unknown heading shows no cone. Later fixes interpolate over
850ms using shortest longitude/angular paths; reduced motion snaps. Base-map theme/style changes
preserve or rebuild the overlay independently of routed workouts.

That rollout placed the attention blink after direction arrows but below provider labels, route
endpoints above labels, and current location topmost. Within current location, accuracy sits below
heading and the dot. The orange current-location SVG reuses the shared 44px circular control at the
former route-hold position, 24px below zoom out. An available route hold moves 8px below recenter;
without location it keeps its former position. Recenter performs a 350ms pan with explicit zero
padding to the actual canvas center, preserving zoom, bearing and pitch without follow mode.

The [functional contract](functional-spec.md#browser-live-location-and-recenter),
[architecture boundaries](architecture.md#browser-live-location) and
[UI style guide](ui-style-guide.md) now describe the revised contracts. The following receipts cover
only the original Helm 633 rollout. The fresh suite passes 2,743 tests in 109 files, with production
build, formatting, CSS guards and Helm checks. Eighteen actual MapLibre/WebGL browser scenes cover
440px phones and 1440px desktops in both themes, denied/unsupported location, empty selections and
reduced motion. Pixel measurements verify circular fixed-size dots through zoom and pitch,
geographic accuracy opacity/foreshortening, gradient headings, shortest-angle interpolation and
centered recentering without camera-angle or zoom changes.

Deployed Simulator Safari at 440 by 796 verifies the 44px controls and 24px/8px gaps, topmost
location layers, viewport-aligned dot, map-aligned heading and 25% accuracy fill. Eleven sampled
camera frames confirm a smooth pan to the actual 397px by 724px canvas center at unchanged zoom 15,
bearing 32 and pitch 60. Denying optional compass access leaves recenter working; denying
geolocation removes the point/control and clears the watch. These are synthetic foreground fixes,
not physical-device GPS or compass calibration measurements. Browser APIs and the original camera
are restored afterward. The UI-only rollout preserves exact chart content, sparse/effective
settings, Applied Chart Values provenance, protected non-UI container identities and scratch
storage. Earlier results retain their historical scope; this rollout does not record new owner
acceptance.

## iPhone UI/UX Support

### Full Support Accepted: 12/29/2026

The owner is satisfied with iPhone-sized UI/UX verification and accepts **full support for
iPhone-sized screens**, alongside desktop and iPad-sized browsers. This extends Milestone 11's
accepted device scope, including touch, orientation, keyboard, zoom and accessibility, and
supersedes the earlier limited-support policy. The main README's Milestone 11 wording reflects this
acceptance.

The accepted implementation includes the shared owner/admin navigation, Summary, Stats, Data Sync,
Map/Road Coverage, dialogs and scrolling follow-ups through Helm 632. The latest recorded UI suite
passes 2,659 tests in 107 files, alongside the documented browser and native Simulator checks below.
Existing results retain their original test methods and device labels. See the
[full support acceptance](tablet-ui-acceptance.md#current-policy-full-iphone-support).

### Administrator Phone Insets And Storage Scrolling

Helm 632 gives every administrator phone section dropdown the same 16px top, side and bottom inset,
reducing the previous 21px top inset while preserving wider-screen navigation heading alignment.
Storage Usage keeps its retained scroll owner but extends it to the content viewport edges, placing
the card insets inside it. The native scrollbar therefore belongs outside the section frames rather
than inside their right border. The surrounding report host does not add a competing scrollport;
safe-area padding, page centering and section/scroll retention remain intact.

The fresh suite passes 2,659 tests in 107 files, with typecheck, production build and CSS guards.
Eight production-build browser scenes cover 390px and 440px phones, 834px tablet and 1440px desktop
in both themes. They verify all four admin menus, multiple expanded Storage sections, page-edge
scroll geometry, bottom/top reachability, retained disclosure/scroll state across category and tab
changes, plus stale, unavailable, unconfigured and recovered metrics feedback. Exact chart content,
sparse/effective settings, Applied Chart Values provenance, backend container identities and scratch
storage are preserved by the UI-only rollout.

Deployed Simulator Safari at 440 by 796 confirms 16px menu insets across all four admin tabs and a
scrollport ending at 440px outside cards ending at 424px. Three expanded sections and their 120px
scroll position survive category and main-tab changes, with the explanatory footnote reachable at
the bottom. Native navigation and scrolling probes are scripted.

### Compact Coverage Fit Feedback

Helm 631 makes an enabled Fit collapse the expanded compact Road Coverage or diagnostics overlay
before invoking the existing camera action. Its width/height transition runs alongside the camera's
350ms fit, rather than waiting for movement or completion. An already-fitted map still collapses the
overlay as action feedback. Wide/pinned overlays stay open; disabled Fit cannot dismiss them.
Pending reveal focus is canceled without overriding the camera's canvas focus, and mounted
diagnostic drafts survive collapse/reopen.

The fresh suite passes 2,659 tests in 107 files, including actual MapPage camera-call ordering,
repeated unchanged bounds, pending results, disabled/wide behavior and pointer/keyboard activation.
Typecheck, production build and CSS guards pass. Production-build browser frame sampling confirms
simultaneous collapse/camera motion and unchanged-bounds feedback in both themes, with trusted mouse
input in light and touchscreen input in dark; both wide themes remain open. Deployed Simulator
Safari at 440 by 796 confirms the same moving/already-fitted cases with scripted touch sequences,
ending at the 44px disclosure square. Its earlier workspace module-load error is absent after the
rollout reload. The UI-only upgrade preserves exact chart content, sparse overrides, effective
settings, Applied Chart Values provenance, backend container identities and scratch storage.

### Shared Popup Outside-Pointer Ownership

Helm 630 applies one outside-pointer owner to framed/form/header/combo menus, calendars, Apply/Save
pickers, nested column comparisons and row/bulk action menus, including pending preparation. The
dismissal press is consumed before underlying activation or hold handlers; the next independent
gesture works normally. Native editors, newer independent layers, parent-owned portals, label
toggles and the header tab switcher's keep-open exception retain their contracts. The UI style guide
lists the shared entry points and consumer examples. Its integrated suite passed 2,644 tests in 107
files; the later Helm 631 suite retains these checks alongside the Fit feedback additions.

### Dismissal Boundaries And Shared Table Retry

Helm 629 separates dropdown and pane dismissal boundaries. A physical pointer outside the dropdown
but inside the visible Map preview closes only that dropdown, even when a modal primitive retargets
the event to the document. True map/header/outside-pane pointers collapse the preview and its owned
popup. Compatibility activation is consumed without changing committed choices or blocking the next
independent gesture. Summary filters likewise capture their owning outside press before
workout/Range totals actions, dismissing without click-through or starting an underlying hold.
Native editing, other popup ownership, keyboard/focus and draft/Apply/Cancel contracts remain.

Applicable empty shared-table read failures use one compact rounded primary-orange Retry directly
below centered error text inside the table. Road Coverage no longer adds a footer error divider or
redundant Close beside its X. The common action/composition also serves Workout log, New Coverage,
New Visits, Users, Announcements, Regions, region tasks and Sources. It guards duplicate/stale
activation and disappearing-control focus while retaining each adapter's retry/currentness budget.
Retained-data banners, mutation errors and job/transfer/page-level recovery remain feature-specific.

The fresh suite passes 2,520 tests in 102 files. Light/dark browser checks cover real retargeted
inside/outside Map touch and mouse events, visible Summary card dismissal/next-gesture recovery,
primary Retry placement in fixed and natural tables, and keyboard retry-to-ready focus. Native
Safari confirms pane-interior dismissal preserves the pane, Summary first activation is consumed and
the next works, and Road Coverage's orange Retry stays within the error table with no duplicate
Close/divider, recovering its table/checkbox/pager after retry. Native pointer traces are scripted;
trusted pointer and Range totals integration cases retain their separately stated scope. The UI-only
rollout keeps backend Pods/images, database/processing state, chart settings/provenance and scratch
unchanged; seven Deployments remain healthy.

### Map First Paint And Loading Footer

Helm 628 settles automatic navigation geometry before enabling pane transitions. Phone Map reloads
start with the collapsed strip rather than briefly exposing a full pane. Frame-level sampling from
before application load confirms the strip in every sampled narrow frame and a full pane on wide
hosts, in both themes. Retained previews/resizing preserve normal later motion. The owner confirms
that native portrait reload no longer flashes the pane.

Road Coverage retains one table/footer composition through loading, ready, empty and retry states.
The pager follows the unnamed-roads checkbox and keeps Page X of Y aligned beside Previous. The
shared pager packs two rows before separating the caption when space is tight, without reserving
unknown maximum-page digits during initial loading. Throttled light/dark browser scenes cover phone,
desktop, error/retry and the 360px packed layout. Native Safari confirms both loading Page 1 of 1
and accepted Page 1 of 237 keep the caption aligned with the first button row below the checkbox.
Existing row-fitting, partial preview, source/snapshot and scroll contracts remain.

The fresh integrated suite passes 2,432 tests in 99 files, with type/build/Map/hover CSS checks. The
UI-only rollout preserves all backend Pods/images and exact chart settings/provenance; all seven
Deployments remain healthy. No processing job or database action is introduced.

### Single-Choice Current-Option Highlighting

Helm 627 limits persistent orange selected-row paint to immediate single-choice dropdowns. Shared
Apply-based multi-selects retain checkbox/checkmark indicators with neutral idle row backgrounds,
including Workout log Type and Workout routes bulk type filters. Normal press/hover/keyboard and
transactional draft/Cancel/Apply behavior remain unchanged. Both themes pass actual touch browser
checks; 86 focused select/type-picker tests and type/build/hover guards pass. The prior 2,409-case
suite is retained as prior evidence with an exact CSS-only source proof, not a fresh full run. The
general selection distinction is documented in the UI style guide.

### Browser-Only Preference And Consistent Insets

Revisions 625/626 complete the browser-only Table rows per page contract. Preferences exposes only
10/25/50/75/100; missing browser storage resolves the Helm-configured default without creating a
stored override on mount or an unrelated save. Account/API DTOs no longer contain page size. Styled
form labels now toggle their select closed once on a repeated tap without color or native
tap-highlight flashes, preserving labeling, keyboard and focus behavior.

Manual sync uses its panel inset for gaps between sources/scopes, conditional Start/End date
controls, and the Start sync combo button's top/bottom spacing. Both-theme portrait measurements
confirm 16px throughout. Source runs badges match the Run detail header badge's equal top/right
insets: 16px on phones and 20px on wider layouts. Name/type typography and wrapping remain
unchanged. Native Safari confirms the portrait geometry, stable label paint/toggle and five numeric
choices.

The full UI suite passes 2,409 tests in 98 files. Scoped PostgreSQL tests, exact old/new contract
fault cases, API compatibility and protected actual-schema rollback/injected-failure/scratch
rehearsals precede the approved live adoption. The compatible bridge rollout drains old consumers
before a fresh locked transaction removes only the two persisted preference columns and recreates
the administrator preference routine pair with six outputs. Independent verification confirms all
retained values/timestamps, owners, continuous forced RLS, ACLs, unrelated functions, metadata and
ledger remain unchanged. Strict API/worker readiness then activates at 626; schema remains 34,
minimum 32 and baseline 27. Held matching/Coverage behavior is preserved without rematching or a new
processing job. The owned test PostgreSQL namespace, pod, service, credentials and proxy are
deleted.

The migrator payload changes only foundations 002/032, retaining its other 32 embedded SQL files.
The previously existing distinction between canonical fresh installation and the private held
runtime profile is recorded separately, not claimed as new fresh-held acceptance. Application image
tags, sparse/effective Helm values, chart/resource provenance and scratch remain aligned; all seven
Deployments are healthy.

### Pane-Owned Popups And Run Detail Polish

Helm 624 makes popup lifetime follow the logical visibility of its owning navigation pane throughout
the app. Map Date range/Base map, Stats Date range and shared section controls use the same
registration/visibility hook; the independent workout-type Popover also subscribes. Collapse/hide
removes body-portaled options immediately, cancels pending holds/drafts/deferred actions and
prevents hidden-trigger focus restoration. Reopening starts closed without changing committed
selections or issuing Map requests. Independent dialogs keep their own lifetime. The general
contract is recorded in the UI style guide.

Run detail's imported/updated route counts now use **1 route**, **0 routes** and plural forms for
other counts in manual/automated parent and source runs. The Source runs badge aligns with the top
of the combined name/type heading block, including a single-line larger name followed by smaller
type text on the next line. The override is scoped to that badge and retains its existing optical
offset; it does not force a line break or alter text sizing.

The full UI suite passes 2,383 tests in 96 files before the final single-property CSS polish. An
exact source proof confirms all 155 production TS/JS files remain unchanged after that polish; fresh
type/build/CSS checks and 14 both-theme badge measurements pass. Trusted-touch browser cases cover
Map/Stats outside dismissal/reopening and discarded workout-type drafts. Fresh native Safari shows
singular/plural route suffixes and the top-aligned name/type block; scripted native touch sequences
remove Date range and Base map portals with their pane and retain safe focus. The UI-only rollout
preserves every backend Pod/image, exact chart settings/provenance and scratch; seven Deployments
remain healthy. No API rebuild, migration or processing job is introduced.

### Single-Line Workouts Caption

Helm 623 keeps **By workout type** on one line in the Range totals Workouts card, preserving the
split total/route-count grid and its With routes caption. The scoped CSS change leaves production
TypeScript/JavaScript unchanged. Fourteen light/dark browser measurements cover widths 360-1440px;
both captions fit without overlap, including 5.7px clearance at the smallest tested width. Fresh
authenticated Simulator Safari confirms one line and 45.6px clearance at 440px, without preview
styles. Type/build and shared CSS guards pass. The prior 2,363-test 622 suite is retained as prior
evidence, not relabeled as a fresh run. The UI-only rollout preserves all backend Pods, chart
values, resources and provenance; seven Deployments remain healthy.

### Shared Touch Controls And Short-Screen Capacity

Helm 622 deploys the consolidated `LabeledDropdown` composition for Date range, Reports/all admin
section choices, Base map and task-history filters. Framed controls toggle closed on a repeat tap;
touch-only checked choices use the same accent treatment as hover. Keyboard, hybrid input,
editor/focus ownership and the header switcher's intentional keep-open exception remain intact. The
implementation and touch styling/behavior are documented in the UI style guide.

Summary now leaves page fitting when its header and five complete rows cannot fit, bounded by the
workout total. Its full rows-per-page count then participates in page scrolling. Map measures the
route budget and hides Fit routes, Base map, then Date range until five complete rows fit, restoring
controls as space returns. Native Safari at 832 × 440 confirms five visible routes after all three
controls hide and a readable, page-scrolling 25-row Summary table. A browser-local choice of 50
renders all 50 rows; portrait restoration returns all Map controls.

Table rows per page now uses browser-local storage shared by owner/admin views and same-origin tabs.
Missing or invalid storage resolves from the configured new-account default exposed in public
config, ignoring legacy account page size. Browser default removes the override. Account saves omit
the browser choice; omitted legacy values do not block unrelated preference patches after ceiling
changes. Native saving/reloading 50 leaves the account value at 25, and the earlier missing override
is restored after verification. Synthetic default-50/account-75 fixtures confirm default provenance.

Actionable helped Road Coverage names and New Coverage counts/names/eligible dates use first-tap
help and second-short-tap activation without a fast inter-tap deadline. Ordinary unhelped values
retain one-tap actions. The owner physically confirms native path activation and long-press copying;
native selection events are also observed. No global selection/loupe suppression is introduced. Both
range/focused Coverage palettes reverse on resolved light base maps, including fixed styles opposite
app chrome; dark ordering, raw Routes colors and bucket semantics remain unchanged.

The integrated UI suite passes 2,363 tests in 96 files; the Go 1.27.5 API candidate passes 427
test/subtest cases. Both-theme browser fixtures cover gestures, palettes, controls, short-screen
geometry and local settings. API/UI and the API-image collector roll once, retaining ancillary
executables, worker/OSM/tiles identities, exact chart settings/provenance and schema 34. The held
API readiness profile is qualified against the deployed payload before rebuilding; no migration or
new owner processing job runs.

### Task Card Bulk Gap

The owner requests one more pixel below the card-list bulk-action button. Its gap is now 5px, down
from 6px, while ordinary card gaps remain 8px and the 44px control and table-header geometry remain
unchanged. The cumulative card-only reduction is 3px from the original grid gap.

All 23 focused card/bulk tests, type/build and Data Sync CSS checks pass. Both-theme browser
fixtures and fresh native Safari confirm the geometry without inline overrides. Helm 621 is deployed
and verified with chart/settings provenance, backend Pods and scratch preserved; all seven
Deployments are healthy. No further selection/loupe policy changes are made.

### iOS Menu And Strip Label Interaction

The owner confirms center taps keep the open tab menu visible, then identifies iOS selection UI on
rapid tapping and a near-edge close/reopen case. The next follow-up scopes selection/callout
suppression to noneditable menu triggers, item/group labels and sideways collapsed-strip captions.
Editors and data stay selectable. Open switcher touch ownership gains a bounded invisible hit region
without changing its measured width, and outside-dismissal compatibility clicks cannot immediately
reopen it.

Helm 620 is deployed and verified, with 2,141 passing UI tests, type/build/CSS checks and both-theme
trusted-touch fixtures. Native Safari confirms the menu/strip policy, bounded hit targeting and
editable/data exceptions without preview styles. The owner physically confirms the three targeted
issues are gone: near-edge blinking, selection callouts and the loupe on those labels. The inspector
target changed before the final gesture trace could be collected, so this records owner confirmation
rather than claiming a zero-transition native trace. Backend Pods, chart bytes/settings provenance,
image-tag alignment and scratch are preserved, with seven healthy Deployments.

The owner subsequently observes the loupe on blank header/strip areas and asks about global
suppression. Safari has no independent loupe switch separate from native selection/caret handling.
After clarification, the owner explicitly declines broader suppression to retain selection/copying
from tables, cards and error notices. No global selection ban, blank-container expansion or native
editing override is added; retain only the already approved noneditable menu/strip-label policy.

### Pinned Coverage Periods And Notice Geometry

Helm 619 pins New Coverage's Month/Year identity track using shared content fitting, preserving
complete labels while the visit columns scroll. It tightens only the card-list bulk-action gap by
2px and gives the open switcher trigger explicit popup ownership. Lower exact-road feedback now
mirrors the upper Updating routes frame's screen-edge gap, including header/viewport offsets and
different notice heights.

All 2,131 UI tests, type checks, build and both-theme fixtures pass. Native Safari shows 25 full
month labels without ellipses, a stable 113px period column while visits move through 114px of
horizontal scrolling, complete four-digit year groups, and a 6px card bulk gap with 44px controls.
The exact-road loading frame's bottom gap is 78px, matching the normal upper frame's top gap even
with different heights. The intercepted read-only request was released and interception disabled.
Controlled Chromium trigger taps keep one popup continuously open; the later native edge/selection
findings are tracked separately above. The collector reconciled after its initial pending state;
chart/settings provenance, backend Pods and scratch are verified with seven healthy Deployments.

### Stats Picker Insets

Phone Stats uses the standard pane inset between Date range and Reports instead of the wider
navigation-heading gap. At the default root size, both pickers now have 16px top, bottom and side
spacing, including the gap between them. The rule applies only to a compact section selector
immediately following a Date range trigger; wider panes and administrator spacing retain their
existing composition.

All 59 focused Stats/navigation tests, type checks, production build and CSS guards pass. Both
reports and themes are checked at 440 x 956 in Chromium. A fresh native Safari review at 440 x 796
confirms all five measurements are 16px without temporary styles. Helm 618 is deployed and verified;
exact chart content, sparse/effective settings and provenance, backend Pods and scratch are
preserved, with all seven Deployments healthy.

### Phone Geometry And Interaction Follow-Ups

The next follow-up narrows only the Map rail by 0.5rem and shifts its sideways label 1px left
without changing the chevron's centering rule or other panes. Header menus reserve a permanent
checkmark column as well as the widest label, so both trigger and open-menu widths stay stable.
Automated sync's help glyphs move 1px up without enlarging label rows; normal field gaps remain
intact. Shared field rows bottom-align wrapped/single-line labels and align values, and ingest
counters gain more first-column room from the third.

Workout-card action buttons move 1px right. Shared card/card-list ellipsis popups align flush with
their triggers, while proper table row/header menus retain their existing inset and all contexts
keep vertical/collision/focus behavior. The held-scroll delay stays 250ms; the owner raises the
movement reset threshold from 2px to 5px so small finger drift is tolerated.

A passive native trace on the deployed phone layout confirms the held-scroll hook is active: all
nine captured releases with pauses of 332-758ms stayed still until the next input. The two coasting
releases had only 152ms and 10ms since the last movement; small drift reset the older 2px clock in
the first case. No viewport resize occurred. This explains the sampled behavior without claiming
every possible gesture edge case; the 5px adjustment is a separately requested policy refinement.
All 2,102 UI tests, type checks, production build and both-theme browser checks pass. Menu fixtures
cover every owner/admin selection with a permanent indicator lane; card menus are flush on both
sides while table menus retain their inset. Mixed one-/two-line result labels and values align at
both parent and source levels. Stats/admin rails retain their original geometry.

Helm 617 is deployed and verified. Fresh native Safari confirms a 43px Map rail, stable 153.48px
owner menus with a 12px label/checkmark clearance, 4px field gaps, 1px-raised help glyphs and a
roughly 145.83px first ingest track. Card-menu right edges match their triggers. Scripted event
probes on the native page confirm the installed 5px boundary and quick-flick behavior; they do not
claim to generate physical momentum. The earlier trusted trace separately verifies actual native
hold-to-stop behavior. Exact chart bytes, sparse/effective settings and provenance, backend Pods,
current image tags and scratch remain preserved; all seven Deployments are healthy.

### Second Phone Layout Iteration

The next bounded iteration fixes the tab switcher's width to its widest label and replaces Stats and
administrator section-button rows with the shared Date range-style section dropdown wherever phone
width removes the left pane. Automatic Map controls retain their rail; Coverage disclosures now
match the 44px zoom buttons rather than the navigation strip.

Data Sync retains a two-column Automated sync field grid, gives Files/Routes processed more width,
and uses always-open history cards with Summary-matched field typography, Started labels, filled
status badges and bottom-right ellipses aligned with the bulk action. Component/full UI checks pass
2,084 tests. Focused Chromium checks verify both themes, fixed owner/admin switcher widths, section
selection through resize, one-line 440px run-detail examples and matching 44px Map controls. Native
iPhone Simulator Safari confirms the published switcher stays the same width on all four tabs,
Reports matches the Date range frame, the Map disclosure matches the 44px zoom control, and the live
`2 (1717 skipped)` example remains on one line at both result levels. Routes processed stays on one
line; history cards use the expected typography and matching 5px outer action insets, aligned with
the bulk action. Native page size remains 440 x 796 with browser chrome. Both-theme Chromium checks
also cover narrower 360/390px cards and unchanged 744/768/1440px panes, grids and history layouts.

Helm 616 is deployed and verified: only the UI digest and collector revision bookkeeping change. The
current tag, exact chart content, sparse/effective values and provenance, backend Pods and scratch
remain preserved; all seven Deployments are healthy. No full physical-device qualification or native
administrator-session review is claimed; administrator dropdowns are covered by focused component
checks and both-theme browser fixtures.

### Initial Phone Layout Iteration

This initial iteration began the phone-layout follow-up using **440 x 956 CSS pixels** as the
primary portrait browser reference and reusing shared tablet compositions. The later full-support
acceptance above supersedes its initial limited scope; these rollout measurements remain historical.

The implementation follow-up covers ordered shared header reductions and centered active-tab
navigation, compact sortable Summary cards, wrapped shared paging and automatically collapsible Map
Coverage overlays. Multiple successful superseding Coverage links use oldest-first parent creation
chronology with the existing notice presentation. Header dropdowns share a 12px label/avatar-to-V
gap and a borderless appearance in Safari. Wrapped paging aligns previous/next delta magnitudes;
single-row ordering is unchanged. Data Sync relies on header navigation rather than a redundant
mobile Back to Summary link. The
[functional contract](functional-spec.md#feature-use-the-responsive-interface) and
[acceptance checks](tablet-ui-acceptance.md#current-policy-full-iphone-support) record this review
alongside the later full-support follow-ups.

All 2,064 UI tests, type checks, production build and documentation formatting/privacy checks pass.
Chromium checks cover 440 x 956, 744 x 956 and 1440 x 956 in both themes. Focused Map checks verify
two-dimensional disclosure animation, dismissal-only touch activation, reduced motion and unchanged
wide overlays. Native iPhone Simulator Safari verifies the published header/dropdown navigation,
53px Summary cards and details, aligned wrapped paging, Data Sync navigation and matching Map
strip/disclosure dimensions. Its actual page is 440 x 796 CSS pixels with browser chrome, not the
956px-high Chromium reference. The initial receipt records native theme-style probes separately from
physical-device testing.

Helm 614 deploys the initial refinement and Helm 615 adds the Safari border correction and final
spacing/navigation adjustments. Both rollouts change only the UI image and collector revision
bookkeeping. The current tag stays aligned with the deployed digest; exact chart content, sparse
overrides, intentional equal-default overrides, effective settings, 37 non-hook resources, backend
Pods and 1Gi scratch are preserved. All seven Deployments are healthy.

## Tenant-Selective Raw Route Access

The authorized isolated benchmark compares the existing global spatial indexes, existing-index query
variants, composite GiST indexes and account partition prototypes. Its fresh three-account workload
preserves competing-tenant and off-tile data across exact and lower-zoom chunks. All completed
output-equivalence checks match. Composite indexes remove the representative foreign account
filtering with a smaller migration surface than account-driven partitions; warm elapsed times are
not universally faster. HASH partition prototypes retain bucket collisions, and
selected-workout-first rewrites regress on the dense large-account cases.

After separate explicit production approval, `btree_gist` 1.8 and two additive concurrent indexes
were installed: exact chunks index `(account_id, geom)` and LOD chunks index
`(account_id, zoom_band, geom)`. Original indexes remain. Catalog checks confirm key/opclass order,
ownership, validity/readiness and unchanged RLS, ACLs, constraints, table/TOAST identity, functions,
settings, runtime/schema metadata and held Coverage profile. Bounded geometry samples and account
generation counters are unchanged; this is not represented as a full-table geographic proof.

The bounded high-zoom production baseline reached its three-second diagnostic ceiling. The
independent post-index observation completed in 20.165ms, used account and spatial keys together,
retained 108 chunks and discarded no rows by account. Its live before/after output equivalence is
inconclusive because the baseline timed out. The lower-zoom observation used all three index keys,
completed in 5.580ms and matched its baseline feature/geometry/property hash. These are measured
server wall times after index construction, not a cold-cache speedup or a guarantee against every
four-second tile timeout. No table partitioning, query rewrite, timeout/memory change, production
ANALYZE or workload restart is included.

Bootstrap and canonical migration 031 document/provision the prerequisite and both indexes for fresh
installations. Existing schema 34 receives the guarded additive reconciliation rather than replaying
the foundation. The supported/minimum versions and baseline are unchanged.

## Concise Superseded Coverage Notice

The UI notice now keeps the successful-run link inside its frame: **No retry needed. All failed
routes in this run now have up-to-date coverage from a later, successful run: CCC79D3D**. Links use
the existing orange theme color and uppercase short IDs. Multiple successful runs receive plural
wording. The duplicate explanatory paragraph beneath the frame is removed; pending replacement work
retains distinct wording and does not claim successful Coverage. Mixed current/retryable failures
remain actionable.

All 2,033 UI tests, type checks and production build pass. Light/dark browser matrices verify the
notice text, link color, containment and absence of duplication. Helm 613 changes only the UI image,
preserving sparse/effective settings, 37 non-hook resources and seven healthy Deployments.

## Coverage Issues And Provider Sprite Preparation

Coverage parent cards no longer concatenate route failures into a repeated Run issue or Historical
run issue paragraph. The expanded Route runs list retains each child diagnostic, status and retry
context. Other job types retain their parent issue. Unit and responsive browser fixtures exercise
failed, partially succeeded and superseded parents with multiple diagnostic messages in both themes.

The basemap warning investigation reproduced two independent provider-expression problems: an
incomplete `transportation:road_` image name and a cold sprite-availability race in dynamic POI
fallback expressions. Narrow preparation of recognized provider styles uses the actual sprite
catalog, preserving candidate order and native identifiers. It guards invalid shield lengths and
cancels stale preparations when the style/theme or visible context changes. Bounded caches avoid
retaining unlimited style catalogs. Private route/Coverage layers and unrelated style expressions
remain intact. Genuine style/sprite HTTP failures retain visible map-error handling; no transparent
catch-all image or console suppression is introduced.

Synthetic delayed-atlas browser tests reproduce all 44 warnings before the fix and render all 43
POIs without those warnings through the actual helper. Valid shields remain visible, and an injected
sprite HTTP 503 remains observable. All 2,032 UI tests, TypeScript checks and the production build
pass. Helm 612 changes only the UI image, preserving sparse/effective settings, 37 rendered non-hook
resources and seven healthy Deployments.

Raw route-tile 502s are a separate backend finding. Correlated API, tile-backend and PostgreSQL
records identify the four-second SQL statement timeout, not merely browser cancellation; subsequent
requests for the same tiles succeeded. One bounded read-only inner-query probe shows spatial-read
amplification before tenant filtering: 94.19% of scanned candidates were discarded by the account
filter, and the spatial scan consumed 98.66% of measured execution wall time. Tenant isolation
remains applied. I/O timing was unavailable, so this is not a database-CPU measurement or a complete
reconstruction of the original concurrent burst. No index, statistics, timeout or query change is
included in this UI rollout; tenant-selective spatial access needs separate validation.

## Shared Worker Lifecycle Logging

Regular and Coverage workers now share the same execution lifecycle logger. Each claimed execution
emits `job processing started` before processing or admission waits and a single truthful completed,
failed, canceled, superseded or interrupted record. Full `job_id` remains available for precise
lookup. `parent_id` is the uppercase eight-character UI run ID; child executions also include
`child_id`. Top-level jobs use their own short ID as `parent_id` and omit `child_id`.

The common terminal classifier checks persisted state and claim attempt rather than treating every
nil return as success. Replaced claims and unconfirmed outcomes remain interruptions. Coverage's
bounded diagnostic fields attach to its single terminal failure record, preserving failure-only
diagnostics. Known Coverage timeout allowances are included without inventing a value when fenced
metadata is unavailable. Idle polls remain silent, and private names, paths, raw errors and lease
tokens are excluded.

The unfiltered worker suite and race-focused lifecycle tests pass, including concurrent Coverage
lanes, metadata reads, cancellation and replacement behavior. Other repository Go tests pass except
the unchanged local rclone-version fence: the current host has a different version than the required
1.75.2. The deployed runtime's pinned 1.75.2 is verified; no component is installed to bypass the
check. Database-backed fixtures are updated but were not executed for this change.

Held runtime readiness passes for both worker roles. The offline static build uses the reviewed
held-profile overlays and changes only `/app/worker` and `/app/coverage-worker` in the existing
shared image. Nine runtime layers are reused without downloading them. Helm 611 preserves
sparse/effective values, 37 rendered non-hook resources, other images and 1Gi scratch. All seven
Deployments are healthy, and runtime executable hashes match the approved build. No owner job is
created or retried to manufacture a log demonstration; the new entries apply to subsequent claimed
executions.

## Credential Input Keyboard Behavior

All editable username, password and confirmation fields now use `autocapitalize="none"`,
`autocorrect="off"` and `spellcheck="false"`. Shared field defaults cover login, registration,
recovery and public/administrator password resets; native source credential fields apply the same
attributes explicitly. Existing autocomplete/password-manager hints and raw typed values are
preserved. Unrelated names and prose retain their normal editing behavior.

All 2,000 UI tests, type checks, production build and light/dark tablet/desktop authentication
browser checks pass. Native iPad Simulator Safari confirms the rendered attributes on login
Username, Password and the recovery username, with spelling disabled and autocomplete hints
retained. No credentials were submitted; Safari was returned to the login page.

Helm 610 changes only the UI image. The exact deployed chart, sparse/effective overrides, 37
rendered non-hook resources, backend image references and 1Gi scratch value are preserved. The
active UI Pod uses the verified published digest, and all seven Deployments are healthy. No
migrations, source imports, Coverage evaluations or owner-job retries are part of this update.

## Targeted Manual Diagnostic And Scratch Capacity

The authorized manual Coverage evaluation ran through the normal account validation, shared matcher
admission, heartbeat, replica selection and physical cleanup. Its private progress observer uses the
same shared pipeline without changing production jobs, applied Coverage, matcher descriptors or
rules. The 120-second diagnostic deadline produced an inconclusive timeout after substantial window
progress; the last read boundary was not itself evidence of a long-running query. No diagnostic
evidence was persisted. Cleanup confirmed physical reader closure, the admission row was released,
and the maintenance Pod/Secret were removed. Detailed per-route receipts remain private.

Retained generation metadata shows residential context was built and enabled before the comparison
success. Identical route/descriptor/generation identifiers therefore do not establish newly
activated residential work as the cause. They also do not prove historical byte-for-byte map state,
identical reader placement, cache state, runtime implementation or load. A short diagnostic does not
reproduce or explain a historical fifteen-minute timeout merely because its own deadline expires.

The scratch claim expanded online from 300Mi to 1Gi; existing API and worker mounts report 960MiB
filesystem capacity. No restart was needed. Helm 609 records only the requested sparse scratch-size
change, plus revision-reference bookkeeping. Other effective settings, all image references and the
31 intentional equal-default overrides are preserved. Rendering confirms no workload-spec or
checksum change and all seven Deployments remain healthy.

## History, Touch Previews And Coverage Failure Diagnostics

The 12/26/2026 follow-up collapses equal processed/total counts in Task history to `14 routes` or
`507 workouts`. Incomplete values retain `1 of 25 routes` and `0 of 1 workout`, with the noun
agreeing with the total. File counts use `1 file` or `363 files` while keeping the pipe-separated
new-workout count. Responsive cards use the same formatter. Successful retry selection and fully
accepted bulk retries no longer add an acceptance notice; existing status changes remain the
feedback. Failed and partially rejected commands still explain the problem.

Raw-route and Coverage touch previews retain their popup and highlight until an explicit dismissal
or replacement. The five-second expiration timer is removed. Tapping another route replaces and
repositions the sole popup; outside taps, pan/context changes and existing cleanup still dismiss it.
Desktop hover, pointer leave, hold-to-focus and global hover preferences retain their contracts.
Synthetic touch-tablet tests verify persistence beyond ten seconds for original and replacement
popups in both themes; desktop tests retain hover/mouseleave behavior. Native iPad Safari was not
separately exercised by those Chromium checks.

The Coverage timeout investigation confirms that a timeout during evaluation is distinct from an
original-point limit or persistence failure. Historical failures cannot reconstruct unrecorded
substage metrics. The matcher now retains a fixed-size diagnostics side channel, leaving failed
Coverage output atomic and unchanged. Only a failed run adds the bounded snapshot to one existing
worker failure log entry. No successful-run, per-window or per-candidate diagnostic logs are added.
The safe recorded timeout summary identifies the last substage/window when available. The API
preserves only the exact validated grammar; stage labels and numeric bounds are allowlisted, and
arbitrary stored text is redacted. Client wall timings are not represented as server CPU time.

All 1,982 UI tests, the full Go suite and responsive history/map browser checks pass. Tests cover
timeout location retention, atomic failed results, unchanged successful matching, single-entry
failure-only logging, API summary validation and retry-guidance compatibility. Helm 608 updates API,
worker and UI while preserving sparse/effective values, 37 non-hook resources and seven healthy
Deployments. Matcher rules, the held v85 workflow, timeout/limit budgets and schema versions remain
unchanged. The investigated owner job was not retried by this verification.

## Ingest Result Count Presentation

The 12/26/2026 UI refinement shares primary-count typography, annotation styling, baseline alignment
and line height between Files Processed, Workouts Imported and Workouts Updated. Every ingest kind,
including Manual upload, shows skipped files explicitly: `5 (1711 skipped)` or `5 (0 skipped)`.
History table rows and responsive cards use `5 files | 4 new`; skipped counts remain in Run detail.

All 1,956 UI tests pass, including upload/manual/automated cases with zero and nonzero skips.
Responsive Chromium checks cover both themes at mobile, tablet portrait, tablet landscape and
desktop sizes. They verify matching count/annotation fonts and baseline behavior, including natural
wrapping on narrow screens. Helm 607 changes only the UI image while preserving sparse overrides,
other effective settings and 37 non-hook resources, with seven healthy Deployments.

## Legacy Receipt Backfill And Ingest Recovery

The all-account legacy receipt audit initially found that NULL original workout counts made a normal
incremental sync select the entire unchanged archive. The authorized repair establishes counts from
verified matching input receipts, retained upload identity manifests, strictly reconciled original
pre-deletion job totals, and original files checked by raw byte size, SHA-256 and the parser. It
does not infer completeness merely from the import events that survived deletion.

Count repairs now cover 3,897 unique legacy expected-count receipts across all three accounts, plus
900 full-input enrichments. Every update preserves non-count fields, identifiers, checksums and
timestamps; schema metadata and migration ledgers remain unchanged. Counts proven from identical
bytes can transfer between accounts, but runtime receipt reuse, workout membership and source
ownership remain account-scoped. Ten successful historical receipts still lack an exact witness: one
absent current local input and nine unavailable historical inputs. These remain unverified. All
present scheduled iCloud inputs have count evidence. The seven present local inputs with missing
membership continue requiring normal processing; missing local files are not mistaken for complete
receipts.

A separate recovery livelock came from `FOR UPDATE NOWAIT` contention with the same job's heartbeat
commit and source-status polling. The worker now retries only transient fence-acquisition contention
within a five-second cancellation-aware budget, using fresh transactions after rollback. Lease,
account, generation and cancellation failures retain their authority. Completed frozen checkpoints
use a live-authority read path rather than replaying unnecessary write fences and coverage drains.
Startup and EOF coverage handoffs remain intact.

The authorized sync retry completed in 252.38 seconds: 1,716 files scanned, 1,711 skipped, five
processed, no file failures, four workouts created, two updated and one unchanged. Only 7,403,701
source bytes were processed. A subsequent unchanged scheduled discovery can skip all 1,716 current
inputs. Eight real PostgreSQL retry/recovery tests, manual-ingest and notification integration
checks, and the full Go suite pass. The notification fixture compares timestamp instants rather than
mistaking PostgreSQL and JSON timezone representations for different evidence.

Partial notices now use **Data sync completed with errors** and **One or more sources encountered
errors during sync. Review the sync task for details.** Failed notices use **Data sync failed** and
**Data sync could not be completed. Verify the source configuration, then try again.** Existing
notification state, identifiers and timestamps are preserved by projection.

Helm 606 retains sparse overrides, other effective settings and 37 rendered non-hook resources. All
seven Deployments are healthy; schema 34, minimum runtime 32, baseline 27 and the held Coverage
profile remain unchanged. The authorized Coverage retry pass examined 653 historical unfinished
parents: 620 already have current results, 24 are older attempts, two have no eligible routes, and
all seven eligible retries were accepted. Their new matching outcomes are tracked separately from
historical failure records; matching timeouts are not reported as persistence repair success.

All seven requested Coverage attempts reached terminal status: five succeeded and two partially
succeeded. Of 67 route children, 64 applied current results and three reached the separate
six-minute matching timeout during evaluation. No persistence constraint violation or
`coverage-persist-failed` recurrence was observed, and none of these children remains queued or
running. Timeout failures remain explicit rather than being rewritten as successful.

## Progress Following, Shared Snapshots And Upload Reuse

The 12/25/2026 rollout shares a ten-second manual-scroll idle policy between browser uploads and
region-processing tables. Wheel, keyboard, scrollbar and touch input stop automatic motion; momentum
extends the pause, and a held gesture prevents early resumption. Following resumes at the latest
target without another status event. Region task changes no longer reset a manual pause. Existing
upload/region animation timings, reduced motion and upload status-help behavior remain.

Run detail and Task history use shared accepted job snapshots for status and file/workout/route
counters. Server update time and request-start order reject stale overlapping replies. Detail-only
context and history paging/filtering remain independent; no copied snapshot adds an unrelated row.

Browser uploads verify bytes, then use account-scoped checksum and membership evidence before
opening the export again. Full-input and source-group counts prevent partial multi-owner receipts
from proving completeness. Complete files produce a distinct skipped outcome without parsing or
invented unchanged-workout counts; incomplete, changed and unknown evidence still parses. A real
PostgreSQL regression points the dispatcher at an unavailable input root after acceptance to prove
that reuse performs no file read and creates no parsing child job.

All 1,953 UI tests and the full Go suite pass. Focused checks include real fresh/copied PostgreSQL
upload and deletion/reimport paths, skipped-file API presentation, and twelve missing-workout
scenarios. Remote Chromium verifies idle resumption in both tables at tablet/desktop sizes and both
themes. Sparse/effective Helm values and 37 non-hook resources are preserved, with seven healthy
Deployments. Schema 34, minimum runtime 32, baseline 27 and the held Coverage profile remain intact.

## Park Metadata Persistence

The initial `coverage-persist-failed` incident reached park attribution but failed the
`coverage_parks_kind_check` constraint: retained `workouts:park_kind` values used `local_park`,
while the then-current application contract required `local-park`. Reimport exposed the mismatch,
rather than a conflict with deleted workout UUIDs. The initial hyphenating repair is superseded.

The confirmed OSM-domain convention is now snake_case, explicitly separate from default application
kebab-case. Producers, extraction filters, validators, application constraints, Coverage consumers
and canonical migration sources agree. The reconciliation restores 9,000 source tags, 9,769 copied
segment tags and 410 park classifications to native OSM values. Eight function definitions and two
constraints are reconciled without runtime casing aliases. Geometry, object IDs, stable identity
seeds, unrelated tags, timestamps, function OIDs/privileges and generation provenance are preserved.

The full eight-domain audit passes for source segments, ways and localities, including education,
residential access and reason codes. All four education values and all five park kinds pass real
fresh/copied PostgreSQL attribution tests. The OSM README and region/rebuild guides document the
exception. Helm 605 deployed this correction; Helm 606 retains it. Failed historical jobs are not
rewritten as successful; only the later explicit owner-authorized retry pass starts replacements.

## Reimport After Workout Deletion

The 12/24/2026 API/worker rollout removes permanent exclusion by completed workout-deletion targets.
Manual upload, manual sync and automated sync can recreate missing workouts from the input files,
while pending targets continue fencing active cleanup. Deletion audits remain immutable; recreated
workouts receive new UUIDs and can be deleted again. Existing workouts retain their identities and
are classified as unchanged or updated from their incoming content.

Source-file receipts record the original parsed workout count. File reuse checks that every
corresponding workout remains available, rather than trusting an old successful byte receipt after
some import events have been removed. Unknown historical counts require revalidation when scanned.
An unaffected complete sibling file remains skippable. Upload progress derives its numerator and
denominator from the manifest inventory in both the writer and API readers, so partial child
discovery cannot temporarily display a full bar with a smaller total.

Twelve disposable PostgreSQL cases cover all three import methods, one/two/all missing workouts,
unchanged and changed surviving content, route counters, active-deletion fences and repeated
deletion. Fresh-schema and copied-deployment rehearsals pass, along with existing reprocessing,
upload/cancellation, deletion-order/audit and API inventory regressions. The full Go suite passes.
Both old and updated runtime readiness profiles pass for the API, worker and Coverage roles.

Helm 603 updates the API and shared worker under the existing tag. Sparse overrides, other effective
settings and 37 rendered non-hook resources are preserved, with seven healthy Deployments. The
guarded database reconciliation preserves existing workout/source-file/target rows, function OIDs,
ownership and privileges, schema metadata and the migration ledger. Schema 34, minimum runtime 32,
baseline 27 and the held Coverage profile remain unchanged. Completed upload jobs retain their
original results; processed scratch files are not reconstructed or retried against owner data.

## Summary Empty-Range Transitions

The 12/24/2026 UI update keeps an accepted empty Workout log visible while a newly selected range
refreshes. Cached rows for a different or invalidated scope are admitted only after validation;
fresh rows and the empty-state message change in one render. An empty response preserves the
message, while errors remain explicit. Accepting an empty result clears both rendered workout cells
and the reusable row pool. Compatible paging and sorting retain their established behavior.

All 132 Summary tests pass, including cached/invalidated target ranges returning empty, populated
and failed responses. A browser fixture primes All time, deletes a 96-workout range, switches tabs
and reselects All time with a deferred response. Its 24 scenarios cover four viewport sizes and both
themes, checking DOM mutations for stale cells, disappearing empty feedback and blank transitions.
The deployed iPad Safari view also renders All time with real remaining rows and no save warning.
The UI-only rollout preserves sparse overrides, other effective values and 37 matched non-hook
resources with seven healthy Deployments.

## Image Rebuild And Preference Validation

The 12/24/2026 rollout rebuilds the API, worker, OSM updater and UI images under `dev-20261224`.
Every application executable and the UI bundle are rebuilt from the current working tree. Existing
runtime dependencies and the qualified Coverage profile are retained; accumulated application delta
layers are replaced by a fresh payload. API, worker, OSM and UI layer counts are 3, 4, 19 and 10.

The API validates workout-column preferences using the generated OpenAPI enum. A date-range or other
preference update preserves valid selected columns, including heart rate and elevation gain. Focused
tests and a real PostgreSQL account-lifecycle regression cover both setting those columns and
subsequently changing the saved date range.

The full Go suite and 1,938 UI tests pass. Runtime verification confirms all three database roles,
rclone 1.75.2, osm2pgsql 2.3.1, Osmium 1.19.0 and the updater marker/payload. Published light/dark
browser checks pass. Sparse overrides and all other effective values are preserved, with 37 matched
non-hook resources and seven healthy Deployments. No database migration is applied.

After verification, seven non-current artifacts are deleted from the four app repositories in
Harbor. Each repository retains its deployed digest tagged only `dev-20261224`; unrelated
repositories are untouched. Historical release images are no longer available for registry-based
rollback.

## Record Naming

The 12/23/2026 Helm 597 rollout applies the shared record contract throughout application code, API
definitions and durable records: camelCase property keys and kebab-case enum identifiers. Column and
sort identifiers follow the enum contract; shared typed casing helpers provide record-key access.
Display labels and standard protocol syntax retain their defined forms.

Verification includes the full Go suite, 1,930 UI tests, Helm lint/render and documentation checks,
fresh-schema and migrated-copy PostgreSQL checks, and published light/dark browser checks at phone,
tablet and desktop sizes. Preservation comparisons cover 67,010 rows across 22 application tables;
record keys, identities, timestamps and numeric values remain intact. Runtime readiness passes for
the API, worker and Coverage worker. The live categorical-column and preference checks pass.

The API, shared worker, OSM updater and UI images use the current tag with matching deployed
digests. Existing runtime layers are retained. Schema 34, minimum runtime 32, baseline 27, OSM
schema 12, minimum 10 and both migration ledgers remain unchanged. Sparse Helm overrides, other
effective values, 37 non-hook resources, held Coverage behavior and seven healthy Deployments are
preserved.

## Workout Deletion Audit

The 12/22/2026 rollout enables owner-scoped Events/Logs for deletion jobs, with the API at Helm 593
and UI at Helm 594. Files remain absent. Records follow the deletion controls, retaining the normal
inset-sized gaps for Cancel/Retry and between terminal progress and the records divider. Open
deletion records refresh with accepted job snapshots, including terminal catchup; existing ingest
log-refresh behavior is unchanged.

Events record requested scope, execution start and terminal outcome once each, rather than emitting
per-workout events. A start message uses the expected count and **Deleting**, such as **Deleting 54
workouts between Jan 1, 2023 and Apr 30, 2023.** Successful completion has a separate **Deleted**
summary. Individual jobs capture type/local date before purge, yielding messages such as **Deleted
Outdoor Walk (Oct 16, 2023).** Cancellation records its actual committed count and, only with
complete dated receipts, the latest deleted date: **Deletion canceled after 40 workouts (up to Apr
18, 2023).**

Each committed purge batch adds one redacted count/date receipt in Logs, atomically with deletion
and progress. Rollback leaves no receipt. Code-scoped field validators allow only bounded audit
shapes; general safe-field validation is unchanged. Type/date information stays in job-owned audit
records, with existing artifact/account cleanup governing retention.

A guarded backfill adds saved scope/start/outcome summaries for 17 existing deletion jobs. Saved
ranges/counts are recoverable; missing individual labels or canceled-through dates are not invented.
The targeted reconciliation changes three existing routines and adds four helpers, preserving schema
34, minimum runtime 32, baseline 27 and the ledger. Runtime readiness passes for all three
application roles; held Coverage/OSM behavior is retained.

Fresh 001-034 and deployed-schema-copy integration tests pass for single/range summaries, start
wording, canceled boundary dates, incomplete historical receipts, rollback, idempotence, job-event
cleanup and foreign-account isolation. Relevant API/worker/database and migration tests, 307 Data
Sync tests, type checking, build and responsive light/dark browser checks pass. The API runtime is
statically linked. Sparse overrides, other effective values, 37 non-hook resources, current image
tags and seven healthy Deployments are preserved. Verification does not start, retry or cancel user
deletion jobs.

## Run Detail Polish

The UI polish at Helm 588-591, 596 and 598-600 consolidates the Route runs layout, result separators
and artifact insets. Route rows use the standard panel inset above their heading and below their
outcome. Workout type, date and region metadata share a 1px optical lift; the smaller date stays
vertically centered beside the type, and the first adjacent region row shares the date's font
metrics and baseline. Wrapped dates, narrow below-title region lists, badge placement, accessible
table names and workout-to-Map links retain their behavior.

Adjacent region lists grow downward independently of the workout/outcome column. One through three
region rows keep the same workout-to-outcome gap and item height; a fourth or later row increases
the item height. The responsive below-title composition remains available on narrow screens.

Route outcome/duration, file source/state and event/log timestamp/code use a spaced pipe (` | `).
Files, Events and Logs headings and expanded list frames align with the panel divider edges while
retaining framed-record content padding and full-width disclosure targets.

The 12/24/2026 refinement gives the first artifact divider one panel-inset-sized gap after messages,
progress bars, route outcomes, notice frames or actions. Completion messages have the same gap above
and below. Retry buttons use **Retry**, matching Cancel's 6rem width; context-menu labels stay
descriptive. Shared spacing replaces accumulated margins and negative offsets.

Deletion progress now shares that composition with a terminal completion message. Success,
cancellation after partial deletion, cancellation before any deletion and failure use distinct plain
feedback. Queued/running jobs retain progress without a premature completion claim; detailed issue
frames and Events/Logs remain available.

Scoped verification includes 316 Data Sync tests, type checking, build, formatting and light/dark
browser checks across phone, tablet portrait/landscape and desktop sizes. Geometry checks cover
centering, baselines, insets, one through four region rows, wrapped dates and fractional DPR 1.25.
Published assets pass the same responsive spacing checks. The UI-only rollouts preserve sparse
overrides, other effective values, 37 non-hook resources, current image tags and seven healthy
Deployments.

The latest inset matrix covers 14 content variants in both themes across four Chromium viewport
sizes. The iPad Safari Simulator passes 20 candidate layout checks at 834x1124: both message gaps
and all artifact gaps measure the 20px panel inset, while Retry and Cancel measure 96px. Reloading
the published UI confirms the real selected run's 20px gap without candidate style overrides.

Deletion feedback checks cover eight status/cancellation variants across those viewport/theme
combinations and retain cancel/retry and artifact-gap regressions. The iPad Simulator passes ten
terminal-message spacing cases; an existing successful deletion in the published UI shows its
completion message with 20px above and below.

## Workout Ordering And Run Detail Follow-Ups

Helm 587 delivers the 12/22/2026 follow-ups. **Cancel running/queued jobs** now includes eligible
running workout deletions on the displayed history page. Queued deletions, acknowledged cancellation
and terminal jobs remain excluded. Preparation and submission both recheck eligibility; cancellation
uses the existing owner-scoped synchronous endpoint. Successful restoration refreshes data even when
the deleted job is not the selected Run detail, with duplicate refresh notifications suppressed.

The bounded SQL purge now selects the oldest remaining workout local dates, then start time and
stable workout ID, instead of deletion-target UUID order. A regression fixture deliberately makes
import order and target UUID order favor the newest workouts; the worker still removes the oldest
date/start-time/ID sequence first, and cancellation restores the two newest workout dates. The
targeted live function update waits at active batch boundaries, preserves its OID, owner and ACLs,
and retains schema 34, minimum runtime 32, baseline 27 and the unchanged ledger. Already committed
deletions are not reversed by the ordering change.

Manual upload operation metadata shows **Files** with the original selected total used by its
progress bar; Workout deletion shows **Workouts** instead of Targets. Manual/Automated sync and
Coverage update keep their source/route fields. All-sources and per-source summaries use the panel
inset for progress/results spacing; Coverage uses the same explicit composition. Browser checks
measure the bar-to-divider gap against the responsive panel padding in both themes.

All 306 Data Sync tests, type checking, build and formatting pass, along with deployed-schema-copy
ordering/cancellation integration and migration contract checks. Light/dark phone,
portrait/landscape tablet and desktop browser checks cover bulk cancellation, matching metadata
totals, divider gaps and existing result alignment. The UI rollout preserves sparse overrides, other
effective values, 37 non-hook resources, current image tags, held Coverage/OSM behavior and seven
healthy Deployments. Verification does not create, retry or cancel user deletion jobs.

## Deletion History Cancellation

Helm 586 adds red **Cancel deletion** beneath a divider in the running deletion's history ellipsis
menu, including responsive history cards. History and Run detail share their eligibility policy and
synchronous cancellation handler. Pending cancellation keeps the menu label stable and disables the
action; queued, completed and canceled deletion jobs do not offer it. Generic bulk cancellation
continues to exclude deletion jobs.

All 305 Data Sync tests, type checking, build and formatting pass. Coverage includes fresh menu
eligibility, the destructive style/divider, pending/terminal states, correct row-job targeting and
CSRF. Light/dark phone, tablet portrait/landscape and desktop browser checks exercise cancellation
from the menu through both failure and success, while preserving the Run detail action/progress
spacing. The UI-only rollout preserves sparse overrides, other effective values, 37 non-hook
resources, current image tags and seven healthy Deployments.

## Safe Workout Deletion Cancellation

The 12/22/2026 Helm 584 rollout adds **Cancel** beneath the running deletion's progress bar. It
disables immediately without changing its label. Top/bottom/right gaps use the shared panel inset;
completed/canceled runs remove the action, and the remaining gap below the progress bar equals the
heading's top inset. Canceled deletions do not offer Retry, and confirmation copy distinguishes
keeping unpurged workouts from irreversibly purged data.

An independently committed, owner-validated request fences subsequent batches. A transaction lock
shared with the purge fence allows the current batch to commit before synchronous cancellation
restores pending markers and releases only pending identity suppression. Completed targets retain
their tombstones. Restoration reconciles timezones, records a safe count event and terminalizes the
job atomically; if all targets were already purged, completion wins. The UI clears optimistic Map
deletion filters and refreshes restored workout data. Failed restoration rolls back in full and
releases its request token; expired requests from interrupted API processes are removed by worker
reconciliation after 90 seconds so deletion resumes. Separate concurrent tokens prevent one failed
request from clearing another request's intent.

Fresh 001-034 and deployed-schema-copy integration checks pass: an actual held batch commits while
cancellation waits, injected restoration failure leaves all remaining markers unchanged, stale
requests expire, completed suppression remains, restored identity suppression is removed, repeated
cancellation is idempotent, foreign/queued requests are rejected, and restored workouts can be
deleted by a later new request. API, worker, migration and readiness tests pass, along with 425 UI
tests, type checking and build. Four browser sizes pass in both themes for progress, pending/failure
and terminal cancellation, action spacing and terminal bar spacing.

The targeted live reconciliation preserves existing workouts/jobs/targets and the migration ledger:
schema 34, minimum runtime 32 and baseline 27 remain unchanged. The private request table
participates in account purge and job-delete cleanup; transaction-bound restoration authorization is
inaccessible to runtime table writes. Updated guard fingerprints and the dedicated Coverage
executable ship in the coordinated rollout while held Coverage/OSM readiness and processing
requirements remain intact. Sparse overrides, all other effective settings, 37 non-hook resources,
seven healthy Deployments and current image tags are retained. No user deletion job is created,
retried or canceled by verification.

Helm 585 refines lost-response reconciliation: refreshed Canceled/Completed status takes precedence
over a failed HTTP response, preventing a false claim that a successfully canceled deletion will
resume. An unavailable status read reports uncertainty instead. The added dropped-response case
passes with the synchronous success/failure cases; terminal state still removes the Cancel action.

## Workout Deletion Progress

Helm 583 adds the shared Run detail progress component directly below Workout deletion's operation
details. The caption uses committed target counts, for example **240 of 507 workouts**, and the
standard 8px hatched bar. Existing active-job polling updates it; completed and failed runs retain
their final or partial count. Import progress continues to use file units and its existing empty or
unknown-total messages. This is a presentation change and does not add deletion cancellation.

All 297 Data Sync tests, type checking, build and formatting pass. Phone, tablet portrait/landscape
and desktop browser checks pass in light/dark, including advancing 240/507 to 250/507 and final
507/507, bar alignment/height and existing Retry geometry. The UI-only rollout retains the API and
worker, sparse overrides, other effective settings, 37 non-hook resources, current Harbor tags and
seven healthy Deployments.

## Bounded Deletion And Coverage Audit

The 12/21/2026 rollout publishes the API at Helm 580, the general worker at Helm 581 and the UI at
Helm 582. Workout deletion now commits at most ten targets per purge transaction, releases the job
lock and renews its lease between batches. A failed later batch does not undo committed cleanup;
retry continues the remaining immutable targets. Timezone reconciliation starts after a fresh
renewal. The separately operator-expanded PostgreSQL volume is confirmed at 15Gi, and the owning
development manifest matches it; this external database PVC is not managed by the application chart.

A pre-purge trigger retains only workout type/local date in the corresponding Coverage job's
strictly validated audit event. Owner-scoped detail shows **Workout deleted**, its historical status
and the retained label without Map actions, generation tables or invented matching outcomes. Events
and logs cascade away when the corresponding jobs are deleted. Historical recovery requires an exact
generated label and completed range-deletion evidence; unverified old context remains unavailable.
The confirmation explains type/date retention.

Run detail uses the short **Retry** label, a standard 96px minimum action width and equal 16px gaps
above, below and to its right at the checked viewports. Its row menu retains **Retry deletion**, and
failed deletions participate in the page-scoped bulk retry action while generic cancellation remains
unavailable. Partially successful Manual uploads show **Some files could not be uploaded or
imported.** in the normal completion notice, including projected partial outcomes.

Fresh 001-034 migration and deployed-schema-copy integration checks pass, including bounded worker
batches/renewal, rollback/resume, logical/physical audit reads, foreign-account isolation, guarded
historical recovery and job-event/log deletion. The 423 related UI tests, type checking, build and
all four phone/tablet/desktop browser sizes in light/dark pass. Existing foundation snapshot guards
record the bounded-deletion/audit folds in 008/015; the live update applies only those additions,
preserves all 377 existing functions and retains schema 34, minimum runtime 32, baseline 27 and the
unchanged ledger. Runtime readiness passes for API, general-worker and Coverage-worker roles.

Each rollout preserves sparse user overrides, all other effective values, 37 non-hook resources,
seven healthy Deployments, current Harbor tags and held Coverage/OSM behavior. The worker image
retains the existing dedicated Coverage/controller executables. No raw upload receiver was active,
and the owner's failed deletion was not retried by the rollout. These scoped checks do not establish
physical-device or workload-capacity qualification.

Published OpenAPI and Data Sync/Summary/style assets match the build. The same light/dark browser
checks pass against the published assets at all four sizes; Harbor's API, worker, UI and held OSM
tags match the deployed digest references. The original failed deletion still has its 507 pending
targets for the owner's retry.

The final broad Go rerun encounters the host-tool version gate: the installed local rclone is
v1.76.1 while the test requires v1.75.2. The deployed worker still reports the required v1.75.2; its
runtime layer is retained. No component is installed or replaced to bypass that local failure.

## Map API Namespace

Helm 578 publishes every Map scope operation under `/api/maps`: creation/deletion, private route and
Coverage tiles, Coverage path lists, workout Coverage focus, entity geometry and entity statistics.
The creation Location header, tile templates, OpenAPI patterns, generated handlers, private-tile
client validation and API/client fixtures use that prefix. Helm 579 deploys the corresponding
browser client. No aliases or redirects are introduced, and scope ownership, generation checks, tile
budgets/cache controls and data semantics are retained.

API/worker tests, 530 related UI tests, build/type checking, formatting and disposable PostgreSQL
Map scope/isolation tests pass. The integration fixture's empty-result expectation, viewport tile
precision and bilingual-reader hook are refreshed to match existing behavior without changing
production matching logic. Browser Map checks use the designated server, wait for pane closure
before a second touch, and restore mouse modality after synthetic touch. Light/dark pane, gesture,
virtualized-row and diagnostic checks pass. Recorded benchmark receipts remain as recorded; no
capacity qualification is rerun or inferred from these scoped checks.

The API/UI rollouts preserve held Coverage/OSM contracts, schema 34, minimum runtime 32, baseline
27, sparse overrides, all other effective values, current image tags, 37 non-hook resources and
seven healthy Deployments. No raw upload receiver was active at rollout.

## Upload Endpoints And Source Import Freshness

Helm 576 publishes registration and every session/file operation under `/api/uploads`, including
streaming PUT, status reads, heartbeat, interruption, retry and cancellation. OpenAPI, generated
handlers, the browser client, documentation and fixtures use that namespace exclusively, without
aliases or redirects. Streaming authentication still precedes body reads, and its byte/deadline
limits and owner/CSRF checks are retained. The heartbeat documentation reflects the shared activity
policy rather than claiming that checks renew transfer inactivity.

Helm 577 arranges source freshness as **Last successful sync | Latest file import**, then **Last
sync started | Latest export date**. Latest file import exposes the existing first-successful-import
timestamp for a newly discovered source file, which is used by staleness. It honors the owner's
timezone and clock preference. Export date keeps its label, date-only representation and greatest
filename-date meaning. Backfilling can advance import time without moving export date backward. All
four fields remain present, with Never for unavailable history; source freshness policy and account
data are not changed.

API tests, disposable PostgreSQL inventory/intake suites, 341 related UI tests, production build,
type checking and formatting pass. Browser checks verify registration/cancellation and outage
recovery under the upload namespace, plus two-by-two fields, date/time formatting, missing values
and authoritative Stale badges across phone/tablet/desktop layouts and both themes.

The API/UI rollouts retain held Coverage/OSM contracts, schema 34, minimum runtime 32, baseline 27,
current image tags, sparse overrides, intentional equal-default provenance, 37 non-hook resources
and seven healthy Deployments. No raw receiver was active at rollout.

## Milestone 12: Manual Uploads And Tab-Specific Help

**In progress, not a closeout.** The browser-upload feature and reviewed lifecycle/UX refinements
are deployed through Helm 575. This checkpoint includes manifest-first durable intake, owner-scoped
private sources, configurable concurrency/retries, storage admission, open-page outage recovery,
transfer-activity expiry, prompt fenced cleanup, upload/import history and counts, cancellation and
notifications. The following entries retain the detailed implementation and rollout evidence.

The tab-specific Help button remains planned: provide relevant, reviewed guidance for the active tab
using shared accessible controls, with touch/keyboard support, focus return and both themes.
Placement/content review and help acceptance are still required before M12 can be closed. See the
[M12 implementation plan](implementation-plan.md#milestone-12-current-location-and-manual-uploads).

Benchmarking and broad release qualification are now M13. Feature regression checks do not certify
typical/stress capacity, clear retained baseline limitations or reopen M11 owner acceptance.

## Rounded Partial-Progress Fill Caps

Helm 575 gives WebKit and Firefox progress fills an explicit pill radius rather than inheriting it
through native control internals. Before the fix, a 25% fill's top, middle and bottom ended at the
same pixel despite the rounded outer track. Partial fills now have independently rounded ends; the
empty track, full endpoint, approved hatching, accent and 8px thickness are retained.

Build, type checking and formatting pass. Light/dark pixel checks verify curved partial caps across
responsive viewports and sample 0%, 25%, 50%, 75% and 100% values without altering progress
semantics. The UI-only rollout preserves sparse overrides, current image tags, all other effective
settings, 37 non-hook resources and seven healthy Deployments.

## Approved Run Detail Progress Hatching

Helm 574 makes the Simulator-approved Run detail fill permanent: static 30° slashes with equal 10px
bands and gaps, retaining 85% base orange through a 15% black overlay in dark theme and white
overlay in light theme. The underlying accent, 8px thickness, rounded ends and native value/max
semantics are retained. A continuous repeating gradient supplies the pattern without overlapping
strokes or animation. The unfilled track and other progress compositions are unaffected.

Build, type checking and formatting pass. Responsive light/dark pixel checks verify both expected
shade colors, orange/hatch balance, projected stroke widths, 8px geometry and semantic progress
values, with fractional-scale coverage at device-pixel ratio 1.25. The live Simulator now loads the
deployed User stylesheet with its selected run preserved; the temporary preview and probe markers
are removed. Its production progress bar remains 8px tall with the approved hatching.

The UI-only rollout preserves sparse overrides, current image tags, all other effective settings, 37
non-hook resources and seven healthy Deployments. No API/worker or database changes are needed.

## Connection-Loss Detail Copy

Helm 573 changes the connection-loss detail to **Connection was lost during file transfer. Upload it
again to retry.** New finalized interruption diagnostics use that wording, and the API's Files
formatter applies it to historical rows as well. Other audit entries are left for review. The Upload
dialog retains its shared **Transfer failed | Upload again to retry** help for both old and new
backend wording.

API tests and disposable schema-copy PostgreSQL inventory/intake suites pass, including stored
interruption responses, idempotent replay and historical Files details. All 48 upload-dialog tests
pass. The API-only rollout preserves sparse overrides, held runtime contracts, 37 non-hook
resources, seven healthy Deployments and all other effective settings; no raw receiver was active at
rollout.

## Counted Failure Copy And Uniform Progress Thickness

Helm 571 removes the leading article from the generated Files failure summary: **File could not be
transferred after 2 tries. Upload it again to retry.** The singular **after 1 try** form is
retained. This is an API read-time formatter, so historical run displays are corrected without
rewriting stored diagnostics or event records. The disposable schema-copy integration test verifies
both forms for receiving, canceled and abandoned upload inventories. The rebuilt API retains the
held Coverage readiness contract; all three runtime roles pass without schema changes. Other leading
article messages are inventoried for review rather than changed in this rollout.

Run detail's native progress control looked thicker on iPad despite similarly sized layout boxes.
The connected iPad Simulator measured a 10px box with an 8 CSS-pixel painted bar at device-pixel
ratio 2. Desktop Chromium measured a 10.390625px box but a 6px painted bar. Helm 572 normalizes the
shared Data Sync progress control to an explicit 8px track/fill at the standard root size, retains
the existing accent and native value/max semantics, and removes platform-dependent inset painting.
Desktop/tablet/light/dark measurements now report 8px with native appearance disabled. A temporary
offscreen clone on the connected Simulator confirms the same authored geometry and is removed
immediately without altering the live control.

API tests, disposable PostgreSQL inventory checks, UI build/type checking, formatting and eight
responsive browser measurement cases pass. Existing application settings, sparse overrides,
intentional equal-default provenance, current image tags, held Coverage/OSM contracts, 37 non-hook
resources and seven healthy Deployments are preserved across the API and UI rollouts.

## Shared Neutral And Failure Circle-X Geometry

Helm 570 replaces Coverage's neutral empty-result X with the same filled rounded white-X path used
for red failures. The shared component is now `CircleXIcon`, with a required caller-supplied disc
color and a neutral CSS class rather than a hardcoded red presentation. Upload failures, Coverage
failures/unavailable results and region-task red/gray X states use that implementation; the
overlapping fractional strokes are removed. Other checkmark, clock, pause, information and outlined
dismiss/slash compositions retain their existing geometry.

Coverage's **No map segments matched** result remains neutral gray, keeps its existing tooltip and
disabled Coverage focus, and retains raw-route interaction in Routes mode. No workout readiness or
matching data changes. The generic shared UI guidance documents caller-owned color and semantics.

All 485 related Map/upload/admin tests pass, as do production build, type checking and formatting.
Browser checks cover red/gray Map and region-task indicators in light/dark themes at device-pixel
ratios 1, 1.25 and 2, verifying identical filled glyph paths, distinct disc colors, 16px bounds and
preserved unmatched help. Upload retry-wave checks retain red failure glyphs and scrolling. The
UI-only rollout preserves the current tag, sparse overrides, 37 non-hook resources, seven healthy
Deployments and all other effective settings.

## Upload Registration And Bounded Cancellation Actions

Helm 569 makes upload startup failures recoverable in place. Before registration, the dialog offers
equal-width neutral Cancel and primary Retry, with Retry disabled during a pending attempt.
Selecting files while offline immediately produces the framed **Upload could not be started. Please
try again.** notice, not paused-file styling or a transfer reconnect banner. Cancel closes locally
and aborts registration without requiring a remote acknowledgement. Retry preserves the selected
files and idempotency request ID; valid registration begins transfers and leaves only the red Cancel
action. Malformed registration responses use the same startup-retry path.

Once registered, red Cancel gets the initial attempt plus one retry. The first failed attempt keeps
Cancel available with the framed **Cancellation was not acknowledged. Please try again.** notice.
The same notice remains during retry and after a second failure; Done then permits dismissal without
claiming that remote cancellation succeeded. Repeated clicks cannot consume concurrent cancellation
attempts. All dialog-wide messages use notice frames, with red framing for terminal client/session
states, and an error notice replaces rather than stacks beneath a reconnect banner.

Generic terminal rejections use **Invalid upload session. Select the files again to start a new
upload.**. Available session data is reconciled first. Expiry wording requires abandoned/expired
state or deadline evidence, or an explicit unambiguous server expiry rejection; status alone and
ambiguous expired-or-stopped details do not establish expiry. The previously requested provisional
offline deadline presentation remains reversible. Raw technical server details no longer reach
dialog notices or per-file failure tooltips; backend diagnostic data remain intact. Unexpected
post-registration errors cannot be mislabeled as startup failures.

All 54 focused upload/follow tests, production build and formatting checks pass. Light/dark browser
cases cover offline-before-selection, local dismissal, equal-width controls, repeated technical
registration failures, same-manifest Retry, successful transition to transfers, two rejected
cancellations followed by Done, invalid-session fallback and proven/estimated expiry. The UI-only
rollout preserves the current image tag, sparse overrides, 37 non-hook resources, seven healthy
Deployments and all other effective settings.

## Unified Transfer-Failure Help

Helm 568 presents receiver-side failures and finalized lost-connection failures with one Upload
dialog tooltip: **Transfer failed | Upload again to retry**. It normalizes both verbose backend
messages and the preceding generic wording, and uses the same fallback when no failure detail is
available. Backend diagnostic distinctions and the Files-list attempt-count detail remain intact.
Temporary pause and terminal session-interruption help retain their separate meanings.

All 35 focused upload/follow tests, production build and formatting checks pass, including both
backend message forms, the prior tooltip and an absent-detail response. The published light/dark
retry-wave regression verifies the shared tooltip and preserved concurrency-five scrolling. The
UI-only rollout preserves the current tag, sparse overrides, 37 non-hook resources, seven healthy
Deployments and all other effective settings.

## Retry-Wave Upload Following

Helm 567 fixes a reproduced concurrency-five recovery path: tapping status help was treated as a
manual scroll and permanently disabled auto-follow. After two brief outages exhausted the five
active files' retries, the next five could start off-screen. Status-help activation now preserves
following, while actual touch movement, wheel input, scrollbar interaction and scrolling keys still
take precedence. Highest-started ordinal tracking is explicit monotonic render state rather than an
unrendered callback ref, so concurrent replacements target the highest new ordinal.

The generic upload-failure tooltip now reads **File could not be transferred | Upload again to
retry**. The dialog normalizes older server wording, preserving more specific errors and the
separate Files-list attempt-count detail without changing backend outcomes.

All 31 focused upload/follow tests, production build and formatting checks pass. Light/dark browser
regressions reproduce two outages across files 11–15, exhaust their retries, tap status help and
verify that the replacement group follows through file 20 with its full row and preview visible.
Existing 500 ms movement, 25% snapping, short-viewport preview and manual-scroll behavior remain
covered. The UI-only rollout preserves the current image tag, sparse overrides, 37 non-hook
resources, seven healthy Deployments and all other effective settings.

## Upload Status Geometry And Reconnect Feedback

Helm 565 fixes upload status tooltip layout. Browser measurements reproduced tooltip-bearing rows at
37px versus 35.25px for green-check rows, with their icons shifted 2px upward. The extra inline line
box also invalidated the first-row height used by auto-follow. Status help now uses the shared
tooltip's child-trigger composition and a centered 16px box without an extra line box or duplicate
tab stop. All statuses retain the same font-derived row height and existing table spacing, so the
highest started row and following-row preview remain correctly positioned.

The internal connection/file-checking notice is removed. The existing **Network connection lost.
Uploads are paused while the app tries to reconnect...** copy remains unchanged and stays stable
through checking after a known outage. Isolated file reconciliation adds no fleeting global notice,
and reconnect/storage feedback cannot stack into two status banners. Helm 566 shortens unconfirmed
admission help to the requested **Waiting for server to admit transfer**.

All 29 focused upload/follow tests, production build and formatting checks pass. Light/dark browser
checks cover a 14-file mixed-outcome queue with success, failure, capacity-waiting, active and
paused rows; equal row heights and centered icons; whole-row auto-follow after status changes;
preserved short-viewport preview/footer behavior; a single reconnect banner; and concise admission
help. The UI-only rollouts preserve the current tag, sparse overrides, 37 non-hook resources, seven
healthy Deployments and all other effective settings.

## Unified Upload Abandonment And Offline Feedback

Helm 564 moves the single abandonment policy to `api.fileUpload.abandonedTTL`, default `30m`, and
injects `FILE_UPLOAD_ABANDONED_TTL` into both API and ingestion worker. The former worker-owned key
and BATCH-named environment variable are removed. The user's API values ordering and simplified
description are preserved, and the Helm installation guide is regenerated from its template.

Registration starts the input window. Admission, advancing received bytes and durable acceptance
renew transfer activity; heartbeat checks, receipt reads, capacity rejections and ingestion do not.
Byte progress is checkpointed no more often than every five seconds, or a third of a shorter
configured window. The hardcoded upload session lifetime is removed. The worker applies the same
configured deadline, commits abandonment/cancellation first and then claims filesystem cleanup in a
separate transaction. Remaining raw data is eligible without an additional 24-hour retention wait,
but live receiver/dispatch leases and queued/running parent or child jobs still fence deletion.
Imported workouts, outcomes, attempt counts and history remain intact.

Session receipts report the configured TTL, expiry timestamp and server time. The client uses those
values and admitted transfer progress to estimate expiry while offline without requiring clock
synchronization or hardcoding the default. At the estimate it shows the red-framed expiry notice,
failed interrupted rows and Done, while continuing status checks until dismissal. This presentation
is provisional: authoritative receipts can restore recovery/Cancel or correct files to accepted;
confirmed terminal abandonment stops polling. Known capacity rejection progress cannot extend the
estimate. Clients lacking timing metadata wait for server confirmation.

Full Go tests, fresh/reconciled PostgreSQL suites, 313 focused UI tests and Helm configuration
checks pass. Coverage includes non-renewing heartbeats, progressing bytes beyond an initially short
window, 10/29-minute recovery, 31-minute expiry, queued-job and live-writer cleanup fences,
immediate removal of recent abandoned input, custom TTL wiring, clock-skew-safe offline estimates,
dismissal stopping polling and authoritative correction of assumed outcomes. Light/dark browser
fixtures verify offline expiry before reconnecting and both confirmed abandonment and restored
live-session recovery.

The guarded schema-34 routine reconciliation retains minimum runtime 32 and baseline 27, with no
migration 035. All three runtime readiness roles pass. The current API/worker/UI tags match the
deployed images; sparse overrides, intentional equal-default provenance, 37 non-hook resources and
seven healthy Deployments are retained. Both live services report the shared `30m` environment
value. The two previously pending abandoned batches have completed cleanup. Held Coverage/OSM
contracts and telemetry remain unchanged.

## Extended Upload Recovery Window

Helm 563 increases upload session inactivity grace from five to 30 minutes. Registration, successful
heartbeats and accepted file receipts all establish a full 30-minute window from recorded server
activity. Workers already use the persisted expiry timestamp, so only the API image changes; no
schema migration or worker rollout is needed. A 10-minute outage no longer causes accepted but
queued input to be canceled solely by the previous short abandonment deadline. Explicit Cancel
retains its immediate acknowledgement and cancellation semantics.

Disposable PostgreSQL tests verify that accepted pending input remains intact and the parent stays
Running without cancellation after 10 and 29 idle minutes, heartbeat renewal and byte-zero retry
both succeed and renew the full window, and 31-minute inactivity is abandoned without revival. The
full Go suite and 309 focused UI tests pass, including two- and ten-minute client outage recovery
with accepted-response reconciliation. Terminal-expiry UI fixtures use server confirmation beyond
the new window rather than inferring expiry from the client's offline clock.

The 30-second stream inactivity timeout, per-file retry budget, 15-minute receiving bound and 24h
abandoned-data retention remain unchanged. Within the longer receiving window, accepted input stays
eligible for ordered processing and normal processed-file cleanup; unresolved input still prevents
the parent from completing. Expiry still cancels unfinished ingestion after the longer window.
Already expired or canceled sessions are not revived.

The API-only rollout preserves the current image tag, sparse Helm overrides, all other effective
settings, 37 non-hook resources, seven healthy Deployments and the held Coverage/OSM contracts.
Schema remains 34 with minimum runtime 32 and baseline 27. Before and after rollout, no receiving
sessions or active raw receivers required deadline adoption; no historical session data is changed.

## Terminal Upload Feedback

Helm 562 updates the capacity notice to **Waiting for temporary processing storage to become
available on the server...**, the offline notice to **Network connection lost. Uploads are paused
while the app tries to reconnect...**, and paused-row help to **Transfer interrupted | Waiting to
reconnect**. Expiry uses the shared notice frame with its error-colored border and the exact message
**Upload session expired. Select the files again to start a new upload.**

Terminal session handling now marks unresolved attempted rows red, including interrupted and
storage-waiting rows, with **Transfer interrupted** help. Accepted files stay green, existing file
failure details are retained, and never-started queued files remain unattempted. Repeated terminal
and late interruption callbacks cannot restore paused styling. The heartbeat timer stops along with
the upload queue and receipt polling.

The server's inactivity rule remains five minutes from its latest recorded heartbeat or accepted
upload, renewed by either. Connected heartbeats run every 15 seconds. No client-side offline timer
declares terminal expiry; reconnection must confirm the server's result. Cleanup retention remains
independent and does not keep an expired session retryable.

All 307 focused UI tests, production build and formatting checks pass. Mixed-outcome regression
coverage includes accepted, previously failed, interrupted, capacity-waiting and never-started rows,
six minutes offline without premature client expiry, and no polling after terminal confirmation.
Light/dark browser fixtures verify the red frame, help cursor and white-X failure glyphs on tablet
expiry, plus normal desktop outage recovery and the shortened paused help. The UI-only rollout
preserves the current image tag, sparse Helm overrides, 37 non-hook resources, seven healthy
Deployments and all other effective settings.

## Admission Feedback And Disclosure Selection

Helm 561 replaces the half-second whole-manifest admission watcher with an owner-scoped single-file
receipt read. Its initial 500 ms delay avoids checks for already completed fast transfers;
subsequent checks run every two seconds only until admission or request completion. Receipt reads do
not renew session liveness, mutate attempts or return the remaining manifest. A pending PUT without
byte advancement for 30 seconds is interrupted individually and reconciled through its existing
retry budget even while heartbeats remain healthy. Healthy peers continue; admitted large uploads
retain their existing transfer bounds.

An unconfirmed transfer now has a neutral explanatory spinner with **Waiting for the server to admit
this transfer**, rather than a bare transferring spinner. It has no bar before server-confirmed
admission. Known capacity rejections retain their storage-specific help. The capacity notice now
reads **Waiting for temporary processing storage to become available...**. No retry announcement or
counter is added to the Upload dialog.

The owner's 67-file run exposed the previous gap: file 46 stayed pending without a receiver claim
while the other 66 files were accepted and heartbeats succeeded. It eventually succeeded with two
recorded attempts and one retry; all 67 inputs were accepted. That observation does not establish
closing desktop browser DevTools as the cause of recovery. The regression reproduces healthy
heartbeats with an unadmitted request and verifies bounded recovery without a 16-minute wait.

Files, Events and Logs disclosure buttons suppress text selection and the WebKit touch callout only
on their header area. Expanded list items retain selection. Full Go tests, 306 focused UI tests,
disposable PostgreSQL intake/lifecycle cases and light/dark browser fixtures pass, including
single-file receipt privacy/read-only behavior, reduced polling, admission help,
successful/exhausted stall recovery and header-versus-item selection. Helm documentation is
regenerated from the user's preserved values/template edits and formatting/privacy checks pass.

The API/UI image-only rollout preserves schema 34, minimum runtime 32, baseline 27, 37 non-hook
resources, seven healthy Deployments, sparse overrides and all other effective settings. No database
reconciliation, worker rollout, storage resize or cleanup-retention change is needed.

## Bounded Upload Recovery And Capacity Feedback

Helm 560 captures `ui.dataSync.fileUpload.maxRetriesPerFile` for each session, default 1 and
validated from 0 through 10. One configured retry permits the initial transfer plus one replacement,
at most two tries. Owner-scoped idempotent retry reservations and replacement-PUT headers fence
delayed earlier requests. Accepted receipts remain immutable; live receivers must close and remove
partial input before replacement. Retryable slots remain pending so input cannot seal prematurely.

An isolated transfer or receipt-query error no longer aborts healthy concurrent peers. Confirmed
offline state pauses actual in-flight requests; receipt reconciliation and the captured budget allow
them to restart from byte zero after connectivity returns within the active session. No retry
announcement or count appears in the Upload dialog. Backend attempt accounting covers success and
failure, including reconciled requests that never reached admission; capacity rejections and
accepted receipt replay do not add attempts. Files' generic final transfer failure includes the
actual count with singular/plural wording. Its lost-connection detail now ends with **Upload it
again to retry.**

Scratch admission remains synchronous for every eligible file, using a global PostgreSQL lock,
cross-account receiver reservations, filesystem available-space metadata and 8 MiB headroom. HTTP
429 does not exhaust network retries. Capacity-wait rows use a neutral spinner, help cursor and
**Waiting for storage to become available** tooltip. They reveal no transfer bar until a server
receipt confirms admission; browser byte progress alone is insufficient. Scratch size and the 24h
cleanup retention remain unchanged.

Full Go tests, 304 focused UI tests and fresh/reconciled PostgreSQL suites pass. Cases cover
disabled, single and additional configured retries; lost reservation acknowledgements; immutable
accepted replay; exhausted/never-admitted attempts; partial-file cleanup; owner isolation; retained
failure wording; and shared admission through independent API handlers/database pools. Light/dark
browser fixtures verify concurrency-five peer isolation, successful recovery, exhausted retries and
the storage-wait spinner/tooltip/bar, including a full two-minute browser outage. These synthetic
browser checks do not extend the retained physical-device or capacity qualification.

The API/UI rollout preserves the current image tag, 37 non-hook resources, seven healthy
Deployments, sparse user overrides and existing equal-default provenance. The new setting remains a
chart default. Guarded additive retry columns stay folded into canonical migration 034; no 035 or
ledger change is introduced. Schema 34, minimum runtime 32, baseline 27 and held Coverage/OSM
contracts remain intact. Exact feature text and recovery rules belong to the functional documents;
the UI style guide retains only reusable presentation guidance.

## Independent Last-File Acceptance

Helm 559 removes synchronous input sealing from the successful PUT acceptance transaction. In the
41-file test, the final request took 8,011 ms: the acceptance timestamp was 05:16:36.720 UTC, input
sealing completed at 05:16:43.900 UTC and the response followed at 05:16:43.990 UTC. The file had
already completed its durable write before the database acceptance path, identifying roughly 7.2
seconds of remaining transaction/finalization work rather than slow stream reception.

The last file now uses the ordinary durable receipt boundary without calling batch/session sealing.
Maintenance closes resolved input afterward and emits its one-time batch summary. Complete receipt
inventory is authoritative even if a delayed maintenance pass sees an expired heartbeat, preventing
an already resolved upload from being falsely abandoned after the page stops heartbeating. Partial
selections retain normal expiry, cancellation, receiving claims and cleanup safety.

Full Go tests and fresh/reconciled PostgreSQL suites pass. The regression explicitly checks that the
final accepted HTTP receipt precedes physical sealing, then verifies maintenance finishes it without
abandonment despite an expired grace timestamp. The API-only rollout retains schema 34, minimum
runtime 32, baseline 27, 37 non-hook resources, seven healthy Deployments, all other images, held
Coverage/OSM contracts and sparse Helm overrides. Stream durability and the acceptance commit remain
required before the browser receives a successful receipt.

## Shared Failure Icon And Upload Inventory

Helm 558 extracts the approved filled red circle/rounded white X into shared `FailureCircleIcon`.
Upload header/row failures, Map Coverage route failures and admin region-task failures now reuse
that implementation. Neutral/unavailable and dismiss compositions retain their distinct semantics.
Before the initial Data Sync snapshot, Manual and Automated panels use equal columns; accepted data
restores their existing source-dependent sizing without discarding it during compatible refetches.

Manual-upload Files now reads every registered input from the retained upload inventory, ordered by
selection ordinal, rather than only source files that reached parsing. Entries consistently identify
Browser uploads and distinguish upload/processing failures and cancellations, waiting states and
succeeded outcomes. Abandoned missing transfers are upload failed; accepted work stopped afterward
remains processing canceled. Real configured-source identifiers remain optional in the origin
descriptor so failed transfers do not invent source identities and older display-name consumers
remain usable. The ordinary source-file reader and its database contracts are unchanged.

Failure-only pagination uses the same inventory classification and excludes canceled entries. Its
separate failure count enables the checkbox for abandonment outcomes without changing retained job
progress. The shared shortcut registry routes F to an open enabled Files filter in the current
paging region, ignoring text entry, modals and modifiers and preserving Map's F action. Closing
Files releases ownership of the shortcut. The operator's older completed upload can now expose its
two failed transfers even though those never produced source-ingest rows; raw scratch cleanup does
not erase this inventory.

Full Go tests, 782 focused UI tests and fresh/reconciled PostgreSQL suites pass. Integration cases
cover order, receiving/canceled/abandoned phase outcomes, owner isolation, failure-only pages and
empty-page totals. Light/dark browser cases verify equal retrieval widths, all 22 upload entries,
two visible failed-transfer entries and F filtering. The API/UI rollout retains schema 34, minimum
runtime 32, baseline 27, 37 non-hook resources, seven healthy Deployments, held Coverage/OSM
contracts and sparse Helm override provenance; worker services and cleanup retention remain
unchanged.

## Upload Feedback Polish

Helm 557 removes the upload connection notice's additional block margins. The dialog body's shared
gap and bottom inset now provide equal 16px visible space between progress/notice and notice/table.
Failure icons use a single filled white rounded X instead of intersecting fractional-width strokes;
the red circle, icon dimensions, successful checkmark and help behavior retain their established
composition. Light/dark screenshots and geometric checks pass at device scales 1, 1.25 and 2.

Partially successful uploads now notify with **Workout import completed with errors.** and **Some
files could not be uploaded or imported. Review the upload task for details.** The session-wide
notification policy and active matching older notices use the same copy, covering failed transfers
as well as processing failures. Legitimate successes, explicit-cancel silence and notice state are
preserved. A PostgreSQL regression includes one successful input and one failed upload.

Read-only verification of the completed interruption test confirms 20 accepted/processed files, two
failed transfers and 26 committed workouts with 24 routes. Fourteen route handoffs were queued and
all fourteen succeeded; ten were unavailable because required provider map regions were not active.
No route handoffs were missing and no Coverage retry or behavior change was needed.

Full Go tests, 296 UI tests, PostgreSQL regression cases and browser checks pass. The additive
schema-034 notification policy and active-copy update retain ledger 34, minimum runtime 32, baseline
27, 37 non-hook resources, seven healthy Deployments, held Coverage/OSM contracts and sparse Helm
provenance. Liveness grace remains five minutes and scratch retention remains 24h.

## Open-Page Upload Network Recovery

Helm 556 replaces stale transfer spinners with neutral Interrupted indicators when connectivity is
lost. Admission pauses, unstarted rows remain pending, and the dialog explains that server receipts
must be checked after reconnection. An accepted receipt remains accepted even when its response was
lost. Confirmed interrupted failures are not retransmitted; remaining selected files continue with
the captured concurrency and batch order. A new owner-scoped interruption endpoint durably fails a
never-started interrupted slot, fences late PUTs, and preserves live receivers until their outcomes
are known. Expired sessions explain that files must be selected again and provide Close.

The session liveness grace increases from two to five minutes to accommodate a full two-minute
outage. This only permits continuation in a still-open page retaining its File objects; closing or
reloading remains non-resumable. Raw receivers expire after 30 seconds without incoming bytes,
within the existing 15-minute hard deadline. Closed-receiver failure receipts commit independently
of ingest session locks, and maintenance seals settled input in a separate pass. Cleanup retention
remains 24h; the earlier temporary 15-minute abandonment test completed and its live override was
restored before this rollout.

The ingest input guard no longer retains session/batch/file shared locks for a long workout
transaction. Accepted inputs are immutable and checked against cancellation intent, while normal
source/job/generation capabilities remain authoritative. This removes lock coupling that could stall
transfer acceptance and heartbeats at 100% client byte progress. Standalone Coverage matching
retains its own cohort/workout target fencing and is not changed.

Full Go tests, 296 UI tests and fresh/reconciled PostgreSQL suites pass. The real ingest-capability
transaction regression proves that another file's acceptance and heartbeat complete while that
transaction remains open. A filesystem regression writes two partial files, breaks both streams,
verifies removal/claim release and accepts the next input. Real HTTP tests cover read inactivity and
deadline refresh. The browser performs an actual 120-second offline interval, then reconciles two
failed transfers and continues the queue without replay; a separate test preserves an ambiguous
accepted receipt. Light/dark recovery views pass. The rollout retains schema 34, minimum runtime 32,
baseline 27, 37 resources, seven healthy Deployments, held Coverage/OSM contracts and sparse Helm
override provenance.

## Distinct Abandoned Upload Status

Helm 555 distinguishes an expired unfinished upload from an explicit cancellation. Run detail and
history show terminal **Abandoned** using Canceled's neutral gray badge and muted gray text, and
history provides a separate Abandoned filter. While workers stop, active jobs can still show
Canceling. Completed children retain their status, committed work and original progress. Abandoned
uploads have no in-place resume/retry action and explain that files must be selected again.

An owner-scoped read-only projection uses persisted batch abandonment metadata over canceled
execution evidence. The new history reader retains the original reader's bounded window, retry proof
and pagination logic while separating Abandoned from Canceled filters. The original reader and its
runtime body fingerprint remain unchanged for deployed compatibility. A late idempotent
session-cancel request cannot overwrite an existing abandonment reason. The additive contract is
folded into schema 034; cleanup policy, two-minute detection and the current 24h TTL remain
unchanged. The proposed temporary 15-minute live override still awaits owner approval.

Full Go tests, 289 Data Sync tests and fresh/reconciled PostgreSQL cases pass. Integration cases
verify preserved 3-of-30 progress, distinct detail/history filters and totals, cross-account
isolation and late-cancel reason preservation. Light/dark browser cases verify the shared gray tone,
absence of terminal actions and the Abandoned label. The rollout retains ledger 34, minimum runtime
32, baseline 27, 37 non-hook resources, seven healthy Deployments, held Coverage/OSM contracts and
sparse Helm provenance.

## Run Detail Cancel Label

Helm 554 shortens the Run detail cancellation button to **Cancel**. Its pending label and
acknowledged-action behavior retain the shared Canceling contract. Existing confirmation/menu
contexts retain their contextual wording. The UI-only rollout uses the previously deployed chart and
preserves sparse Helm overrides, all other effective settings, 37 non-hook resources and seven
healthy Deployments. The production build, 288 Data Sync tests and light/dark browser checks pass.

Read-only inspection confirms that the repeated imported-route analysis message is a phase entry
with `current: 0` followed by a readiness acknowledgement with `current: 1`. The existing-route
message enters source-scoped readiness/proof reconciliation at zero; it need not find work. A
single-file/source-owner upload child runs this lifecycle, explaining the recurring pattern. These
entries describe input/map-generation preparation and progress, not duplicate matching passes; the
follow-up Coverage job performs matching. Functional Spec now explains this distinction.

## Explicit Upload Stage Counts

Helm 553 replaces the upload summary's source-discovery vocabulary with `files_selected`,
`uploads_failed`, `files_processed` and `files_remaining`, in both message and numeric metadata. The
batch still emits once to Events and once to Logs after transfers settle. It does not repeat per
file or on later progress refreshes. Configured-source summaries retain their established
`scanned`/`skipped`/`processing` format.

Files Processed now means completed processing attempts, successful or failed. Failed uploads never
reached processing. Files Failed includes both kinds of failure, so it overlaps with Files Processed
for read/parse failures. The API exposes optional `uploadsFailed` to separate that transport-only
subset. Run detail computes processing attempts without failed uploads, while progress counts
attempts plus failed uploads exactly once. For seven successful attempts, one parse failure and four
failed uploads among 26 selected files, the summary is "files_selected: 26; uploads_failed: 4;
files_processed: 8; files_remaining: 14." Run detail shows eight processed, five failed and progress
12 of 26. The functional contract and style guide document this overlap explicitly.

Full Go tests, 288 Data Sync UI tests and fresh/reconciled PostgreSQL suites pass. Cases verify
mixed failure stages in detail/history and the one-time summary, with parse failures included in
processed and excluded from remaining. Light/dark browser checks cover the 26-file mixed-failure
example and canceled uploads. Validation accepts both upload-stage and configured-source metadata.
Schema 34, minimum runtime 32, baseline 27, held Coverage/OSM contracts, 37 non-hook resources,
seven healthy Deployments and sparse Helm overrides are preserved.

## One Upload Batch Summary

Helm 552 moves upload discovery diagnostics from single-file/source-owner children to the batch
root. Once a noncanceled batch's transfer inventory is settled, refresh records one info entry in
Events and one in Logs with lowercase `scanned`, `skipped` and `processing` metadata. The existing
batch and parent-job locks serialize both inserts with their event-based deduplication, so recovery
and maintenance cannot repeat the snapshot. No new table, flag or ledger version is introduced.

`scanned` is the registered batch file count, `skipped` is zero, and `processing` is the accepted
unresolved file count at that moment. Failed transfers and completed files are excluded from the
last value. A 26-file batch with nine completed reports "scanned: 26; skipped: 0; processing: 17."
Inventory comes from durable receipts, not scratch directory enumeration. Upload children no longer
emit the discovery summary or a scanned count in their initial progress diagnostic. Configured
manual/automated source summaries retain their existing behavior. Already completed runs are not
backfilled with fabricated snapshots.

Full Go tests and fresh/reconciled PostgreSQL suites pass. Regression cases cover incomplete
transfers, one-time recording while processing advances, separate batches, failed transfers,
cancellation, terminal refreshes and suppression of child summaries in both lists. The additive
schema-034 routine replacement and API/worker rollout retain minimum runtime 32, baseline 27, held
Coverage/OSM contracts, 37 non-hook resources, seven healthy Deployments and sparse Helm overrides.

## Independent Cancellation Acknowledgement

Helm 551 separates durable upload cancellation acceptance from physical job-tree propagation. The
previous HTTP endpoint synchronously requested every batch/job cancellation before returning its
receipt. An active ingest transaction could hold those locks long enough that acknowledgement
arrived only after the job was already Canceled; this was server latency, not a dialog close timer.

An account-scoped append-only intent now acknowledges through a session key-share reference that is
compatible with ingest's read fences. The Upload dialog closes on that receipt. Session/job reads
project the accepted intent immediately, so active detail and history show Canceling before the
stored flags finish propagating. Worker maintenance performs the recursive cancellation and cleanup
asynchronously. Acceptance, dispatch, owner resolution and new ingest capabilities reject pending
intent. The heartbeat loop observes it before renewal, avoiding a wait on the active job's write
lock. No artificial minimum Canceling display time is introduced.

Terminal ingest counters are reconciled from durable import events and their captured route flags.
This includes a workout committed before cancellation but omitted from the worker's final progress
RPC. Source and parent totals remain consistent; retained historical counts are not reduced and
missing route facts remain unknown. The affected run's stale 13-workout/12-route cache is repaired
to its actual 14 committed workouts and 13 routes, matching its Coverage handoff ledger without
changing workout data or reducing Coverage scope.

Completion notifications remain silent for canceled sessions and accepted cancellation intents,
including residual success during propagation. Tests retain legitimate earlier successful notices;
the reported old completion notice was valid and was not removed.

Fresh/reconciled PostgreSQL cases verify prompt session and job cancellation acknowledgement while
ingest locks remain held, immediate Canceling projection, background settlement, receipt-derived
counts and notification silence. Race-enabled tests cover intent observation before a blocked
heartbeat and stale-lease rejection. Full Go tests and Upload dialog tests pass. The additive change
remains folded into schema 034 with ledger 34, minimum runtime 32 and baseline 27. API/worker images
roll out against the previously deployed chart, retaining 37 non-hook resources, seven healthy
Deployments, held Coverage/OSM contracts and sparse Helm override provenance.

## Prompt Cancellation And Visible Refresh

Helm 550 corrects the race in which ingest execution stopped before an explicit cancellation
committed. Its worker still owned a live lease but no longer observed the stopped job, so settlement
waited for lease expiry. A bounded, independently running watch now settles late requests using the
original worker/lease token, even while another execution runs. Reclaimed or expired leases cannot
finish replacement work. General worker heartbeat/cancellation checks use 10 seconds while the
two-minute crash-recovery lease remains intact. Input cancellation fences, committed workouts and
Coverage handoffs are retained.

Queued, Running and Canceling details, visible history rows and summary hints accelerate Data Sync
refresh to 10 seconds or the shorter configured interval. A history row can become Canceled without
a follow-up job appearing. Idle views retain their configured cadence; hidden tabs pause reads and
terminal ingest detail stops interval polling. New Visits now says **Loading new visits...**. The
top-level Run detail issue message uses equal 16px margins, including the gap between **Historical
run issue** and **No retry needed**.

Read-only investigation confirmed that committed routes from a canceled upload formed the expected
six-route final partial Coverage batch. Five succeeded initially and one timed out; the one-route
follow-up was a successful retry, not missing ingest work. All six routes have successful applied
Coverage. Another investigation confirmed that a repeatedly processed export retained the same
filename and length but changed provider modification metadata and SHA-256 bytes on every recent
run. Its latest checkpoint was valid and each parse found an unchanged workout, so the existing skip
rule remains correct.

Full Go tests and 324 UI tests pass. Race-enabled disposable PostgreSQL cases verify late explicit
cancellation during another execution and rejection of a reclaimed lease. Light/dark browser checks
observe unselected history cancellation within the accelerated polling interval without a new job,
and measure equal historical-issue gaps. The image-only rollout retains schema 34, held Coverage/OSM
contracts, 37 non-hook resources, seven healthy Deployments and sparse Helm provenance.

## Consistent File Processing Scopes

Helm 549 separates three non-failure outcomes: file-level skips without parsing, successful parsing
with unchanged workouts, and successful parsing with imported or updated workouts. Files Processed
counts the latter two, while Files Failed remains separate. The common Run detail composition no
longer adds failed source files to Files Processed.

Source-sync progress uses successful processing plus failures against the frozen candidate actions
selected for parsing. An owner-scoped, read-only API helper supplies this scope for details, source
children and history without exposing private manifests or rewriting retained job counters. A scan
of 1,709 files with 1,705 checkpoint skips and four parsed files displays 4 of 4. The scope is
stable before the worker traverses the skips. Unknown discovery and a known empty scope remain
distinct. Manual uploads retain their original selection denominator and count failed transfers
toward both progress and Files Failed; cancellation retains only completed processing/failure
outcomes.

Manual and scheduled source ingestion now record an info-level discovery summary in Events and Logs
after initial progress and before parsing. Lowercase numeric metadata keys and the message use
`scanned`, `skipped` and `processing`, for example: "scanned: 1,709; skipped: 1,705; processing: 4."
The last value excludes already completed work on resumed attempts and is not concurrency. The older
initial progress diagnostic also labels its inventory count `scanned`.

The shared contract and examples are documented in Functional Spec's **File Outcomes And Processing
Progress** section. Full Go tests, 290 UI tests and focused fresh/reconciled PostgreSQL cases pass,
including frozen scopes, ownership isolation, empty scopes, canceled progress and both manual and
scheduled diagnostic ordering. Light/dark tablet and desktop browser fixtures pass. The rollout
retains schema 34, held Coverage/OSM contracts, 37 non-hook resources, seven healthy Deployments and
sparse Helm override provenance.

## Upload Cancellation Settlement

Helm 548 corrects cancellation settlement after an interrupted upload child. The worker previously
rolled back an expired canceled child's recovery when its claim query returned no new work. Idle
polls now commit recovery even when no job is returned. Upload refresh also skips locked
batch/parent rows instead of waiting while holding the opposite lock order from finish/recovery;
maintenance retries skipped refreshes. The canonical change remains folded into schema 034 with no
ledger bump.

Manual upload progress counts successfully processed files plus failed files, including failures to
transfer, read or parse input, once per file. Canceled and unattempted files never advance the bar.
The original selection remains the denominator. Manual upload's Files Processed field contains
successful processing, and Files Failed contains either transfer or processing failures. A selection
of 80 files with 75 processed and five failed therefore reaches 80 of 80. A canceled selection with
four processed and no failures stays at 4 of 80 after settlement and cleanup.

History now receives cancellation intent and shows **Canceling**, matching the warning badge in Run
detail. Server acknowledgement updates cached history immediately. An acknowledged cancellation
removes the Run detail cancel action; a disabled request-phase button is reserved for the command
actually initiated there. Terminal jobs display **Canceled** even though their retained cancellation
intent remains recorded. No user-facing state is named "Cancellation requested."

The affected run settles through the normal expired-job recovery function, retains committed
workouts and completes scratch cleanup with no active children. Go tests, 286 UI tests and dedicated
fresh/reconciled PostgreSQL fixtures cover idle recovery, locked-parent refresh, all-transfer,
all-processing and mixed failure accounting, and cancellation intent in task history. Light/dark
phone, tablet and desktop fixtures verify the presentation; published tablet checks pass. An initial
rollout timed out during node-availability disruption; the healthy application resources were then
finalized at Helm 548. The checked render retains 37 non-hook resources, seven healthy Deployments,
held Coverage/OSM contracts and sparse override provenance.

## Helm Values Provenance Recovery

Helm 546 restores the distinction between inherited chart defaults and intentional overrides in
Applied Chart Values. Earlier rollout helpers incorrectly reused computed `helm get values --all`
output as upgrade input, causing inherited values to be recorded as explicit equal-default
overrides. Tree expansion and Merged mode could not recover that lost provenance.

The saved sparse deployment overrides reproduce every previous effective setting exactly. Restoring
those overrides against the previously deployed chart preserves all application resources and image
references; only Helm's revision-bound inspection references change. The refreshed snapshot reports
164 chart-default leaves, 49 intentional equal-default overrides and 72 changed overrides.
`persistence.scratchStorage.enabled: true` is inherited and now correctly classified as Chart
default.

The reusable UI rollout helper now reads sparse overrides without `--all` and separately compares
computed settings before and after deployment. Repository deployment instructions require the same
provenance preservation. A canonical-chart regression test covers nested inherited defaults,
intentional equal-default overrides and the computed-values failure case. Helm configuration/chart
tests and 23 admin UI tests pass. Published-UI light/dark checks using the refreshed deployed
snapshot verify Merged counts before and after expansion and the absence of inherited values in
Overridden mode. All 37 non-hook resources match the checked render; seven Deployments remain
healthy.

## Freshness Notice Copy

Helm 545 displays source-stale notices as **No recent workout data.**, including notices whose
stored title predates the change. The source-specific last-export body remains. Notification banners
no longer expose the reminder-state sentence "Reminded until a later review." The sentence
originated in the August 7 Milestone 4 implementation and appeared conditionally, rather than
describing a user review action. Other operation-specific notification titles remain authoritative.

All 279 Data Sync tests and light/dark browser cases verify legacy-title presentation, the retained
export date/body and absence of internal-state subtext. The UI-only rollout preserves all other
values, 37 resources and seven healthy Deployments.

## Optical Count Alignment And Upload Footer

Helm 544 calibrates the shared count pair against the owner's screenshot reference. Pixel analysis
confirmed that the lower per-source/upload suffix was 1px below the preferred all-sources
relationship despite equal computed line-box centers. Both count spans now use a shared 24px line
box and actual baseline alignment, with a shared 1px optical suffix lift; no per-source exception or
margin is used. New root/source captures match the reference glyph relationship across viewport
sizes, and Manual upload uses the same rule. A temporary isolated Safari fixture confirmed the
shared font metrics without changing the signed-out page or accessing owner data.

Region/generation text in Route Runs is raised by 1px while badge insets remain unchanged. Upload
Cancel/Done footers now use 20px top/right/bottom padding, matching the compact Preferences footer,
with the existing larger safe-area bottom allowance retained when applicable. Browser checks cover
baseline relationships, manual-upload copy, generation positioning, equal action insets and row-fit
behavior in both themes. The UI-only rollout preserves all other values, 37 resources and seven
healthy Deployments.

## Shared Import Summary Layout

Helm 543 uses one `IngestRunSummary` composition for all-sources and per-source progress, results
and activity/completion messages. The sections previously reused individual components but had
different outer formatting: source runs used grid layout and a progress-specific inline margin
override, while the parent summary used normal block flow. Adjacent margins collapsed in the latter
but added in the former; the measured results-to-message gap was 16px versus 32px.

The shared flex-column layout now owns explicit 16px internal gaps and resets its children's
margins. The per-source progress override and the owner-added route suffix bottom margin are
removed. Workout/route count pairs use the same block-flex centering, preserving the larger workout
font and smaller route font without offsets. Eight light/dark browser cases verify equal font
geometry, centered values and identical progress/results/message gaps across phone, tablet and
desktop. All 279 Data Sync tests pass. The UI-only rollout preserves the other values, 37 resources
and seven healthy Deployments.

## Run Detail Import Copy And Route Insets

Helm 542 makes successful Run detail activity text operation-specific. Uploads use "Upload and
import completed successfully." or "Upload completed, but no new data were imported." Source imports
use "Manual sync" or "Automated sync" with the corresponding success/no-new-data suffix. Existing
result counts still determine which message appears, and active/failed/partial states retain their
behavior.

Route generation blocks vertically center with their adjacent workout title/date content. The badge
retains an intrinsic first-row track with equal visual top/right insets relative to its run divider
and enclosing card. Narrow generation lists retain their stacked placement. Verification includes
279 Data Sync tests, all six exact messages in both themes, and eight narrow/tablet/desktop badge
geometry cases with one and multiple generation rows. The UI-only rollout preserves all other
values, 37 resources and seven healthy Deployments.

## Import Notices And Route Run Badges

Helm 541 restores Route Runs badges to intrinsic-width grid tracks on the workout type/date heading
row. Generation lists retain their narrow/wide placement. Dismiss immediately disables the clicked
X, retries server persistence once, and removes the notice on success or after one second total.
Failed persistence has no secondary error banner, and polling cannot restore the locally dismissed
notice during the workspace session. The redundant browser-generated "Run completed." feedback is
removed.

Import success now uses **Workout import completed.** with operation-specific text: "Your requested
upload and import completed successfully." or "Your requested manual data sync completed
successfully." Upload completion is deduplicated per whole session after every batch finishes
ingestion, independently of HTTP transfer receipts and downstream Coverage job completion. Coverage
jobs do not emit these notices. Active older success notices adopt the new wording.

The policy is folded into 034 and reconciled with schema/ledger 34 unchanged. Its trigger-body
readiness contract and compatible runtime images roll together, preserving production holds and
effective settings. Eight light/dark browser cases verify badge geometry and one-second dismissal
with retry; 273 Data Sync tests cover pending/double-click/failure/polling behavior. PostgreSQL
cases verify no transfer-only notice, one completion for two batches, deduplication, and manual-sync
copy. All 37 resources and seven healthy Deployments are preserved.

## Upload Follow Timing And Threshold Snap

Helm 540 replaces browser-native upload smooth scrolling with an explicit 500ms animation. The
administrator reference uses a separate explicit 1-second animation; uploads previously had no fixed
duration. At 25% of the highest-started file's transfer, the upload controller cancels animation and
immediately reveals that row on a whole-row offset. Nonfinal files retain the next-row preview; the
final file clamps to the table end. Manual scroll interruption and reduced motion retain priority.
The controller attaches after portal content mounts, avoiding a missing-initial-ref race.

Five timing/target/interruption tests and light/dark browser cases verify the change, including
rapid transfers beyond the tenth row. Upload-specific names and neutral shared table primitives are
used. The UI-only rollout retains all other effective settings, 37 resources and seven healthy
Deployments.

## Upload Value Lanes And Row Fitting

Helm 539 left-aligns every upload table header and overall value group. File ordinals and formatted
sizes align to one another within measured, left-anchored lanes, matching Workout log composition.
The preferred dialog is 40rem, with File/Size/Format tracks reduced to 5rem/5.5rem/11rem and Name
gaining 0.5rem. Filename text moves down 1px and gains 0.25rem left padding, including its header.
Shared truncation-aware cell help activates only when the filename is ellipsized. The inset progress
bar border now matches its darkslateblue fill.

The shared dialog-fitting viewport prefers ten whole rows. Above ten files, an 8px preview stops
before the next row's icon and text; shorter screens fit fewer whole rows while keeping the footer
inside the dialog. Browser checks cover mixed-size value alignment, filename baselines/insets,
overflow help after responsive resizing, tall/short row fitting and Cancel/Done width in both
themes. The UI-only rollout preserves the other settings and all 37 resources, with seven healthy
Deployments.

## Upload Dialog Refinement

Helm 538 renames the dialog to **Upload workout data**, keeps Cancel/Done equally wide, and adds
"files" to the transfer count. The dialog is 42rem wide, reduced by 10rem from its original
preferred width. File, Size and Format tracks retain their widths; Name absorbs the reduction.
Shared neutral `TableViewport` supplies the framed sticky table with padded, aligned headers and
values. Ordinals use a compact right-aligned digit lane, waiting rows have no icon, and accepted
rows show a white check on green. Size headers and values are right-aligned.

Progress moves into Name with solid darkslateblue (`#483d8b`) fill and a shorter rounded frame with
equal label insets. A clipped white label layer preserves contrast over the fill. All added names
remain upload-specific or neutral shared primitives, without Region/OSM dialog imports. Browser
checks cover the geometry and Cancel/Done transition in both themes across portrait, landscape and
desktop. The UI-only rollout preserves all other values and 37 resources, with seven healthy
Deployments.

## Browser Uploads Deployed For Review

Helm 537 on 12/17/2026 deploys native upload selection, the transfer dialog, bounded XHR
concurrency, acknowledged cancellation, source-backed ingestion and Manual upload task history.
Source-034 additions were reconciled under checked preconditions, preserving schema 34, the Goose
ledger, saved preferences and production Coverage/OSM holds. API/worker/OSM/UI images use the
current tag; no runtime base layers or dependencies were downloaded. All 37 resources and seven
healthy Deployments remain. The two required upload ingress annotations permit 64MiB streaming
requests; other settings are preserved.

The shared ComboButton typography/width tweak is included. PostgreSQL tests cover HTTP transfer
through ingestion/history, repeat-upload ID preservation, provider/fallback adoption, ownership
isolation, cancellation and cleanup. Fresh and reconciled paths pass full readiness under API,
ingestion-worker and Coverage-worker roles. Six published-asset light/dark browser cases cover
native selection, XHR concurrency, progress layout, receipt-gated Done and acknowledged Cancel using
synthetic API responses. Real-export browser owner review remains the next feedback step.

### Implementation Checkpoints Before Helm 537

Pending the next UI deployment, shared ComboButton menus use the primary label's computed font and
letter spacing. Self-aligned standalone combos grow to fit the padded menu labels and retain that
width on dismissal; neighboring-button alignment remains available. Component/announcement tests and
light/dark browser geometry checks cover typography, label fit, alignment and the widened control.

The next upload slice adds owner-scoped manifest/status/heartbeat/cancellation operations and a
separate raw streaming route. Files are bounded to declared bytes and 64MiB, confined to scratch,
exclusively created, checksummed and durably closed before fenced acceptance. Replayed acceptance
cannot overwrite an input. Global reservations and the captured preference constrain admission;
unfinished sessions expire instead of resuming after client loss.

Worker maintenance now detects abandoned sessions and reclaims canceled, expired or terminal batch
directories. Abandoned TTL uses the last completed upload; active batches and live receivers remain
protected. Cleanup receipts fence account-purge inventory removal. These source changes and
migration 034's additional objects are not deployed: ready-file ingestion/provenance, Manual upload
history and the browser transfer dialog still need integration. The current live release remains
Helm 536 / schema 34.

The owner requests that all upload schema work remain in 034. Intake/cleanup was folded into
`034_manual_uploads.sql`; 035 was removed and runtime/history contracts remain at schema 34. Fresh
application and checked reconciliation onto the deployed foundation pass the same integration suite
with equivalent object/privilege fingerprints. Reconciliation is rehearsed only in disposable
clones.

The next source additions cover ready-input dispatch and ownership routing. A private upload origin
is hidden from user source reads and automatic sync. Existing configured owners are retained, and
normal configured-source ingest can adopt originally uploaded provider-ID and fallback identities
without duplicate workouts or ID replacement. Real PostgreSQL tests exercise the normal ingestion
and adoption fences for both cases; input reads also verify their durable size/checksum receipts.

Offline `go test ./...` passes. Dedicated API and maintenance integration tests also pass against an
isolated schema clone using synthetic accounts, including CSRF/foreign-account isolation, durable
receipt replay, short/oversized bodies, concurrency admission, cancellation races, heartbeat expiry,
last-upload TTL, active-receiver cleanup exclusion and purge ordering. The disposable database and
loopback forwarding process are removed afterward; live application data is not copied or modified.

## Helm URL Key Capitalization

Helm 536 on 12/17/2026 renames `api.publicURL` and `osm.timezoneBoundaries.sourceURL` consistently
across chart values, schema, templates, installation examples and deployment overrides. Scalar
values, including database Secret data-key names, are preserved. Default, deployment and acceptance
renders retain identical application and hook resources. The live update preserves image references,
37 resources and seven healthy Deployments; only Helm configuration snapshots change.

## Summary And Freshness Corrections

Helm 535 on 12/17/2026 keeps empty-range Distance and Energy at zero when switching from totals to
averages. Nonempty ranges exclude missing measurements from both the sum and the corresponding
average denominator. The API now returns `energyCount` alongside `distanceCount`, including for each
workout type. Recorded zeros count as measurements; entirely unmeasured metrics remain unavailable.
Optimistic deletion and rollback preserve these measurement counts.

Automated sync retains Latest export date and the Stale badge, with the source-specific notice above
the content. Its redundant trailing warning sentence is removed. Helm keys now use
`api.mapTiles.cacheTTL` and `worker.fileUpload.abandonedBatchTTL`, retaining 30s and 24h
respectively. Before/after rendering verifies that the spelling change preserves application
resources. The rollout changes API/UI images and Helm configuration snapshots, retaining 37
resources, seven healthy Deployments and other settings.

Verification includes 396 focused UI tests, API and Helm tests, and actual PostgreSQL
overall/per-type queries against rollback-only temporary fixtures for missing, zero,
unsupported-unit and empty measurements. Browser checks cover empty totals/averages, mixed
measured/missing energy and stale source feedback in both themes across portrait, landscape and
desktop. Published-asset checks use synthetic API fixtures and remain distinct from native-device
qualification.

Helm 534 previously deployed Performance → Max concurrent uploads with default two and choices 1-5,
schema 34's private upload-tracking foundation and the worker cleanup TTL setting. The UI test
runners and test-only helpers now live under `ui/scripts/tests/`; checks and generators remain in
`ui/scripts/`, and npm script keys are alphabetized. Upload intake and worker processing remain
under development.

## FTUX Layout Acceptance And Upload Planning

The owner accepts the Workout log and Data Sync layouts through Helm 533 on desktop and iPad,
including both orientations, zero/one-source states and ComboButton. That closes the reviewed FTUX
layout follow-up without changing the separate M11 closeout or inferring additional device tests.

The [workout-file upload design](workout-file-uploads.md) records the next feature's filename/date
gate, provider-format batches, one-time transfer dialog, per-file/aggregate progress, cancellation
and Manual upload ingest handoff. The confirmed preference default is two, with choices 1-5 in a
Performance section between Display and Diagnostics. Keep the agreed scratch layout: same-directory
selection provides unique filenames, extensions remain part of the stored name, and separate
provider formats use separate batch directories. The API retains a defensive uniqueness check. Name
displays the browser-supplied filename, not an unavailable local absolute path, with leading
ellipsis and a width floor for the HAE filename template.

Planning distinguishes durable transfer acceptance from ingest completion and preserves committed
workouts on cancellation. It also identifies strict USERS_JSON rollout ordering, streamed-request
limits/timeouts, ready-file versus stable-source inventory, job-kind/fence/provenance changes and
bounded scratch admission as implementation requirements. No upload/preference code or Helm
configuration is changed in this planning step; Helm 533 remains deployed and selection still
performs no transfer. Application implementation follows the design's bounded delivery slices.

## Data Sources Empty-State Copy

Helm 533 changes the Data Sources table's empty message to **No data sources configured.** All 26
source-dialog tests pass, including initial empty state and the state after deletion. The designated
Playwright server checks the message through the Manual sync configuration link against local and
published assets. Build/typecheck and formatting pass. The image-only rollout preserves settings and
all other images; all seven Deployments are healthy and all 37 non-hook resources match the expected
render. Receipts are under `/tmp/opencode/current-session/source-empty-copy-rollout/` and
`/tmp/opencode/current-session/source-empty-copy-published/`.

## Compact No-Source Panel Bottom Spacing

The owner identified excess whitespace under Upload files in the equal-width, equal-height no-source
panels. Automated sync's metadata grid retained its 20px bottom margin even though the following
freshness list was empty. Its larger intrinsic height stretched Manual sync and increased the
action's bottom inset. Remove that trailing metadata margin only for zero configured sources; keep
configured-source spacing and existing stacked behavior otherwise.

The browser fixture now models the empty account's disabled/no-next-run schedule consistently and
asserts the actual Upload files bottom inset as well as both guidance gaps. All twelve local
viewport/theme/preference cases pass, with the existing equal-width/aligned-edge checks retained.
Build/typecheck and source formatting pass.

Helm 531 attempted the UI-only rollout but timed out because the existing OpenTelemetry sidecar
could not resolve/pull its Docker Hub image. The healthy Helm 530 UI pod remained available. After
the owner restored registry access, the new pod became Ready; an identical-image/settings upgrade
completed successfully as Helm 532 and reconciled Helm's failed status. Telemetry settings/images
are unchanged, and no replacement component is downloaded or installed.

All twelve published geometry cases pass with the standard Upload files bottom inset and aligned
side-by-side panels. All seven Deployments are healthy and all 37 non-hook resources match the
expected render. The failed attempt is retained under
`/tmp/opencode/current-session/ftux-bottom-rollout/`, recovery under
`/tmp/opencode/current-session/ftux-bottom-recovery/`, and published checks under
`/tmp/opencode/current-session/ftux-bottom-published/`. The Safari connector was unavailable for
this fresh recheck; no component was installed to replace it.

## Empty-Account FTUX And JSON Selection Entry Points

Helm 529 deploys the API/UI FTUX changes; Helm 530 adds the owner-reviewed final panel spacing and
zero-source layout. Letter avatars now use one uppercase Full name character. Workout log reserves
the preferred ten/25 visible-row ceiling independently of total count and uses the existing fitted
layout/pager budget. Workout log, Workout routes and Consistency share **No workouts in this date
range.** Empty/loading table feedback is centered through `TableViewport`; New Coverage no longer
inserts a loading row or divider.

New Coverage retains the current period and non-current periods with in-range non-deleting workouts,
even if new-coverage counts are zero. Eligibility precedes sorting/totals/pagination. Nine actual
PostgreSQL read-only fixture cases cover empty/current/prior/year periods, zero coverage, deletion,
account isolation and paging, with no persistent data writes. The real empty-account Simulator
report shows only December 2026 with zero values. No database migration is needed.

Manual sync without Connected sources shows green configuration/upload guidance, an orange Data
Sources dialog action and Upload files instead of source/scope controls. The Sources heading is
omitted with the guidance; spacing matches the 20px panel token above/below it. Zero configured
sources give side-by-side Manual/Automated panels equal widths and bottom edges, while stacked
panels remain natural. Connected accounts retain source/scope controls and gain the shared
ComboButton with Start sync and alternate Upload files. Announcements migrate to the same control,
retaining Post/Send, draft actions, busy/disabled states and CSRF behavior. Menus measure
single-line labels and choose combo, neighboring-button or intrinsic width with the existing right
alignment and 8px gap. Empty task history distinguishes no runs from active filters.

File selection requests multiple `.json` files and deliberately clears the selection without any
network upload, task creation, processing or placeholder feedback. The extension filter is advisory;
native pickers cannot require the full export filename pattern. `features.fileUploads` reflects
`SCRATCH_STORAGE_ENABLED`; disabled storage hides upload entry points. Reprocessing all selected
files/workouts belongs to the next intake slice. This UI build also includes the owner's deferred
**At least ...** password-hint edit.

All 1,824 UI tests pass across 76 files. After the final layout refinement, all 313 affected Data
Sync/announcement/ComboButton tests pass again. API/config/Stats suites pass with dependency
downloads disabled; gated disposable-database tests retain their explicit skip conditions. A
non-serving API canary proves current-database readiness and the live feature flag before rollout,
preserving the held metadata readiness descriptor without editing canonical source or changing
worker/OSM images.

Twelve local and twelve published viewport/theme/preference cases verify empty/small table height,
centered messages, visible paging, native JSON chooser/no mutations, source-dialog navigation,
filters, three menu-width cases, final panel spacing and equal-width alignment. Direct intercepted
Chromium asset requests intermittently failed with `net::ERR_FAILED`; those traces remain retained.
Published checks then use Playwright's HTTP fetch/fulfill transport for the same deployed responses;
they are not a TLS or capacity certification. Native Safari confirms the D avatar, centered empty
Workout log with its pager at 1104px in a 1124px viewport, December-only buckets and final guidance
with no Sources heading and 20px top/bottom/button insets. The temporary spacing probe is removed.

All seven Deployments are healthy and all 37 non-hook resources match the expected image-only
render. Source flags/settings and worker/OSM images are retained; API and UI runtime layers are
reused with only compiled application deltas published. Receipts are under
`/tmp/opencode/current-session/ftux-rollout/`,
`/tmp/opencode/current-session/ftux-spacing-rollout/`,
`/tmp/opencode/current-session/ftux-final-published/` and
`/tmp/opencode/current-session/ftux-final-desktop/`.

## Shared Scratch Storage Foundation

Helm 528 adds the owner-requested `persistence.scratchStorage` settings and infrastructure for the
upcoming browser JSON intake. Every values key has a Helm description, the schema covers the new
group, and the installer guide is regenerated from its template with a Persistence values section.
Enabled storage defaults to true; it creates a fixed ReadWriteMany filesystem claim, or uses
`existingClaim` without creating/adopting a claim. Provisioning class/capacity are ignored for an
existing claim and when disabled. Connected lookup rejects an external claim with incompatible
access or volume mode; offline rendering remains possible.

Only API and general worker pods mount `scratch-disk` read/write at `/scratch`, with matching
UID/GID/fsGroup 65532 and their existing read-only root filesystems. UI, Coverage workers and OSM
jobs do not receive it. The API configuration and worker environment receive the enabled flag and
root path for the later intake implementation; upload endpoints and Manual sync controls remain the
next feature slice. The agreed upload layout is volume-relative `/uploads/<username>/<batch-id>` and
container-visible `/scratch/uploads/<username>/<batch-id>`.

All Helm tests pass, including managed/custom/existing/disabled claims, ignored provision settings,
schema failures, exact mount scope and mocked connected checks for RWX versus RWO/block claims.
Default and local-values lint/render checks, documentation formatting/privacy and whitespace checks
pass with dependency downloads disabled for Go tests.

The selected 300Mi claim is bound as ReadWriteMany. The API and worker mounts are verified, and an
actual cross-node file round trip succeeds as UID/GID 65532 using the worker and a temporary probe
on the API node with the same identity. The probe reuses the deployed worker image; its Job and
marker directory are removed afterward. All seven Deployments are healthy, all 37 non-hook resources
match the expected render, and effective values change only in the new persistence group. No
application image is rebuilt or changed; the owner's pending password-hint wording remains for a
future UI build. Receipts are under `/tmp/opencode/current-session/scratch-storage-rollout/`.

## Authentication Field Hints

Helm 527 moves registration's username format instruction into the placeholder **3-32 letters,
numbers, dots, underscores or hyphens**. Format validation, visited invalid borders and disabled
submission remain active, without repeating the rule as a field error. Reserved names and server
conflicts still provide actionable messages. Registration and all password-reset paths share **At
least 12 letters, numbers, punctuations or spaces**, substituting the live `passwordMinimumLength`
value through one helper. Password policy and login behavior are unchanged.

All 182 affected authentication tests pass, including nondefault minimums of 16 and 20. Thirty-two
local and published cases run through the designated Playwright server in both themes; the runner
does not launch or install a local browser. Native Safari 26.3 on the connected iPad Simulator
confirms both registration hints, invalid-username gating without rule/error text and the identical
reset-password hint. Synthetic invitation/identity responses were used; no live account mutation was
submitted. Interception is removed and the original login page restored.

All seven Deployments are healthy and all 36 non-hook resources match the expected image-only
rollout. Existing registry runtime layers are reused without downloading a base image or installing
components. Pending workspace chart edits remain outside the rollout. Receipts are under
`/tmp/opencode/current-session/auth-hints-rollout/` and
`/tmp/opencode/current-session/auth-hints-published/`. Build/typecheck, formatting, role-loading,
CSP and documentation checks pass.

## Entry Page Consistency And Validation

Helm 525 aligns registration with the reset-password composition; Helm 526 refines empty-field
feedback after owner review. The title is **Begin your own atlas**, kept on one line, with **Enter
your name and signin credentials.** beneath it. The invitation e-mail remains read-only; Full name
now precedes Username, and both password fields are full width. Password policy guidance moves to
the configured-minimum placeholder. Create account uses a centered label without an arrow.

Registration gates submission on all required values, identity format and the shared password
policy. Fields become invalid after their first visit, with live clearing/cross-field updates after
that point. Empty invalid fields keep their border state without redundant required-field text; only
a nonempty mismatching confirmation shows **Passwords do not match**. Server field errors remain
accessible and clear when their affected input changes. Login gates only on nonempty inputs and
pending state, preserves raw credentials, and adds no format/length validation or red borders.
Shared entry classes are neutral rather than borrowing reset-specific styling names.

All 182 affected authentication tests pass. The broad UI run recorded 1,814 passes and one Map
diagnostic request-count failure caused by a late cleanup DELETE; that case passes in isolation. No
Map code was changed for this slice. Build/typecheck, code formatting and role/CSP/style checks
pass. The designated Playwright server runs 32 light/dark viewport cases covering registration,
login and reset against both local and published assets. APIs are intercepted with synthetic data;
the browser runner requires the configured server endpoint and never launches a local browser.

Native Safari 26.3 on the 834 by 1124 Simulator additionally confirms the one-line title, ordered
equal-width fields, centered action, required-value gating, short/raw login inputs and no login
field errors. The final revision confirms silent empty-field errors and the exact mismatch text.
Only a synthetic invitation response was used; no account was created and no sign-in submitted.
Interception is removed and the original login URL restored afterward.

Both image publications reuse existing runtime layers in Harbor and add the verified UI bundle,
without pulling base layers or installing dependencies. Each rollout reuses the deployed chart so
pending workspace scratch-storage settings are not included. All seven Deployments are healthy;
effective values differ only in the UI digest and all 36 non-hook resources match the expected
render. Final receipts are under `/tmp/opencode/current-session/auth-entry-final-rollout/` and
`/tmp/opencode/current-session/auth-entry-final-published/`.

## Milestone 11 Closeout

**Complete and accepted, 12/15/2026.** After reviewing every outstanding M11 journey, the owner
reports no further issues beyond those already resolved and explicitly gives full acceptance of the
deployed application through Helm 524. No M11 journey or owner sign-off gate remains open.

Accepted scope includes shared navigation/authentication/Preferences, Summary and range-total
interactions, Consistency and New Coverage detail-to-Map journeys, populated Data Sync and Data
Sources editing, Map/Road Coverage state and selection, and administrator navigation/nested editors.
It includes the final rapid-tap ownership, global 250ms held-scroll release, compact Sync disclosure
and shared help-tooltip placement corrections.

Evidence includes the documented 30-case reference matrix, targeted local/published browser checks,
native Safari/iPad Simulator captures and owner review. The latest verified UI suite passes 1,813
tests across 74 files. All seven Deployments are healthy at Helm 524, with effective values and all
36 non-hook resources matching the expected render. This closeout records acceptance only; it does
not change or redeploy the application.

The [final acceptance record](tablet-ui-acceptance.md#full-owner-acceptance-12152026) distinguishes
owner acceptance from independently recorded device results. Physical iPad/external-keyboard, real
zoom/safe-area and dedicated VoiceOver/contrast/color-vision results not separately recorded remain
qualification notes, not inferred passes or M11 blockers. The unreconciled synthetic Map highlight
assertion remains a non-blocking automation follow-up after native owner acceptance. Under the
current sequence, M12 adds manual uploads/contextual help, M13 owns verification/release readiness,
M14 owns publication and M15 owns production hardening.

The owner's [12/29/2026 iPhone acceptance](#full-support-accepted-12292026) extends this completed
milestone to full iPhone-sized support through Helm 632, including touch, orientation, keyboard,
zoom and accessibility. This later acceptance supersedes the original tablet-only device scope; the
12/15/2026 measurements above remain historical.

Earlier progress entries retain the evidence and milestone status at the time they were written.
Their interim M11 gates are superseded by this full acceptance; historical failures and unmeasured
qualification are not relabelled as test passes.

## Question-Mark Help Placement

The native Simulator capture confirms two shared placement defects. Automated sync touch help used
the button's top edge, putting it 16px higher than centered mouse placement for its 32px hit box. In
New Source, the Apple ID help button also moved down 29px after the tap while its portaled tooltip
stayed behind. Scroll/resize listeners and a dimension-only ResizeObserver do not observe that
translation.

Helm 524 gives `InfoTip` a centered element origin for touch, keyboard and pinned placement outside
mouse hover, using the existing shared cursor-gap token. Genuine hover still follows the cursor. The
sole active portal watches its anchor's bounds for position/size changes, retaining clipping and
dismissal rules and updating React position state only when coordinates differ. This follows
validation/dialog reflow without per-feature offsets or dependence on scroll/resize events. Default
tooltip and table-value anchoring remain unchanged.

All 1,813 UI tests pass across 74 files. Regressions cover centered keyboard/touch placement, stale
hover-point rejection and a pinned anchor's 29px translation without a scroll/resize event. Six
local and six published-assets browser cases cover iPad Pro, iPad Mini and desktop in both themes.
They exercise Automated sync help and New Source's Apple ID help, including translation/restoration,
viewport bounds, the shared gap and Escape dismissal. API responses are synthetic. The pre-fix
native trace is retained at `/tmp/opencode/current-session/info-tip-native-before.json`.

All seven Deployments are healthy; effective values and all 36 non-hook resources match the expected
render. Build/typecheck, code formatting, role-loading, hover, shared-table, Map/dialog/CSP and
documentation checks pass. Rollout and published receipts are under
`/tmp/opencode/current-session/info-tip-placement-rollout/`,
`/tmp/opencode/current-session/info-tip-published/`,
`/tmp/opencode/current-session/info-tip-published-mini/` and
`/tmp/opencode/current-session/info-tip-published-desktop/`.

## Global Held-Scroll Release And Compact Sync Disclosures

The owner accepted the live Data Sync held-drag trial at 500ms and then 300ms, requested a permanent
250ms cutoff, and explicitly extended its scope to every iOS tab. Helm 523 installs the shared
policy once at application startup. It finds the touched native vertical scroll chain rather than
special-casing Data Sync, so native page, sidebar, list and dialog scrollports share the behavior.
An idle hold of at least 250ms stops the release coast. Short flicks and movement resumed before
release retain native momentum.

The implementation measures actual touch-event timestamps; a busy page's delayed touchmove delivery
must not shorten the physical pause. WebKit's pending coast is retired with the successful trial's
brief overflow brake, restoring original declarations, priority and both offsets. New input releases
that brake immediately. Pinch/zoom, taps, editing, text selection, horizontal/custom pans and
inactive or detached owners retain their own handling. The Map canvas and existing Helm gesture
owner keep their existing motion implementation. Desktop/non-WebKit browsers do not install the
policy.

Files, Events and Logs now use the shared SVG `DisclosureChevron` with a compact 24px variant,
orange theme color and the existing open/closed orientation. Their 48px headers, whole-row
activation and accessible names remain unchanged. Consistency and Storage retain the 28px default;
the primitive now owns its bounded dimensions through neutral shared classes rather than a
feature-parent selector.

All 1,811 UI tests pass across 74 files, including 39 global scroll-policy regressions. Local and
published iPad Pro/iPad Mini cases in both themes check actual touch-driven native coasting and held
release on Data Sync and Stats, with Files/Events/Logs open. Chromium qualification explicitly
emulates the WebKit feature gate; it does not replace native Safari qualification. Desktop cases
verify the compact chevrons and unchanged ordinary controls, and four Storage cases retain the
default disclosure size. A concurrent browser run had an inconclusive quick-flick sample; its
isolated rerun passes. Build/typecheck, code formatting, role-loading, hover, shared-table,
Map/dialog/CSP and documentation checks pass.

All seven Deployments are healthy; effective values and all 36 non-hook resources match the expected
render. Rollout and published receipts are under
`/tmp/opencode/current-session/global-hold-scroll-rollout/`,
`/tmp/opencode/current-session/global-hold-scroll-published/`,
`/tmp/opencode/current-session/global-hold-scroll-published-mini/` and
`/tmp/opencode/current-session/global-hold-scroll-published-desktop/`. The native tuning trace is
retained at `/tmp/opencode/current-session/global-hold-scroll-native-trial.json`.

## Rapid Workout-Type Touch Ownership

Simulator capture reproduces the reported wrong-item toggle in a Consistency type popup. Pointer
down/up target Functional Strength Training, but Safari sends a compatibility click with detail 2 to
the preceding Climbing option using its old coordinates. Option positions and input nodes remain
stable. A scoped touch-action trial did not resolve it and was removed. The owner confirms that a
temporary physical-press ownership fix makes rapid taps select the intended items.

Helm 522 installs that ownership in `CheckboxPickerOptionList`, shared by Summary, Consistency and
Map workout-type popups without changing their layouts. A completed stationary touch/pen press
activates its own native checkbox once; the later compatibility click cannot reactivate the old
option. Movement, canceled gestures, secondary pointers, context menus, window blur and detached
options cancel the candidate. Scrolling stays native; ordinary mouse and detail-zero
keyboard/assistive activation retain their existing behavior. Element blur during focus handoff does
not cancel the next option's press.

All 1,772 UI tests pass across 73 files, including ten new ownership regressions. The first full run
reached its command timeout; the completed rerun passes. Six Consistency, two real-renderer Map and
four iPad Summary browser cases pass in both themes. Four published iPad cases and two desktop cases
also replay the captured event sequence in Summary and Consistency and verify native taps, mouse,
keyboard and unchanged drafts afterward. API responses are synthetic. Build/typecheck, code
formatting, role-loading, global hover, shared table, Map/dialog/CSP and documentation checks pass.

All seven Deployments are healthy; effective values and all 36 non-hook resources match the expected
render. Receipts are under `/tmp/opencode/current-session/type-picker-touch-rollout/`,
`/tmp/opencode/current-session/type-picker-published/` and
`/tmp/opencode/current-session/type-picker-published-desktop/`. Native traces retain the original,
unsuccessful touch-action trial and successful ownership probe under the current-session temporary
directory. Temporary listeners and probe rules are removed.

## M11 Map Journey Owner Acceptance

On 12/15/2026 the owner tested and accepted closeout gate 1 on the iPad Simulator: checked-route
changes, focused workouts, base-map changes and subsequent Road Coverage entity selection all work
as expected. The expanded Map/Road Coverage camera/selection journey is closed for M11 acceptance.
Its synthetic final-highlight assertion remains recorded as an unreconciled, non-blocking automation
follow-up rather than being converted into a test pass.

At that interim checkpoint, the
[acceptance checklist](tablet-ui-acceptance.md#owner-closeout-update-12152026) retained native
Sync/source-editor, New Coverage and administrator journeys, physical iPad input/viewport
qualification, accessibility review and final owner sign-off. M11 was still open; the subsequent
full owner acceptance in the M11 closeout supersedes those gates. That evidence-only update retained
the Helm 521 deployment.

## Range Totals Gap Touch Ownership

Native Simulator tracing identifies Safari's adjusted compatibility click as the cause of gap taps
switching totals/averages. A touch at x=418 lands in the 12px gap between Duration and Distance,
with both pointer events targeting the aggregate grid. Safari then adjusts its compatibility click
to x=408 inside Duration. Without a card press candidate, that click previously fell through to the
desktop mode-toggle path. The next ordinary card touch follows the expected preview path.

The aggregate click handler now requires its own press candidate while hover is disabled for
touch/pen input. A retargeted gap click has none and is ignored. Genuine mouse movement/press
restores hover through the existing shared input policy, so mouse clicks retain their mode toggle.
Detail-zero keyboard/assistive activation remains available, and card taps, deep holds, cancellation
and breakdown scrolling retain their existing behavior.

The captured sequence fails before the fix and passes afterward for touch and pen. All 125
Summary/input tests pass. Ten local browser cases cover iPad Pro, iPad Mini and desktop in both
themes, exercising actual gap coordinates, a replay of Safari's adjusted target/coordinates and the
existing card gestures. Four published iPad Pro cases and two desktop cases pass too. API responses
are synthetic; post-fix native owner confirmation remains pending. Native evidence is saved under
`/tmp/opencode/current-session/aggregate-gap-ipad/native-gap-before.json`; the recorder is removed.

Helm 521 deploys the UI-only correction under the current tag. All seven Deployments are healthy;
effective values and all 36 non-hook resources match the expected render. Rollout and published
receipts are under `/tmp/opencode/current-session/aggregate-gap-rollout/`,
`/tmp/opencode/current-session/aggregate-gap-published/` and
`/tmp/opencode/current-session/aggregate-gap-published-desktop/`. Build/typecheck, formatting,
role-loading, hover-policy, shared-table, Map/dialog/CSP and documentation checks pass.

## In-Flow Storage Refresh Feedback

Helm 520 moves the cached-measurements refresh notice into normal page flow below the Storage Usage
title and above the first section. The notice uses the shared report-heading spacing token above and
below it; actual browser gaps and margins are 19px in desktop/tablet cases in both themes. Storage
topology feedback uses the same scoped in-flow placement. Retry remains in the notice and successful
refresh restores the original title-to-section spacing without moving the title.

All 16 Storage tests pass, with build/typecheck, formatting, role-loading, hover-policy and
documentation checks. Four local and four published-assets actual-shell cases verify the two gaps,
title position, preserved charts and Retry layout recovery. API responses are synthetic and
mutations are blocked. All seven Deployments are healthy; effective values and all 36 non-hook
resources match the expected render. Receipts are under
`/tmp/opencode/current-session/storage-inline-feedback-rollout/` and
`/tmp/opencode/current-session/storage-inline-feedback-published/`.

## Neutral No-Content Notice

Helm 519 renames the shared notice component to `NoContentNotice`, including its CSS and all
callers. Message content now belongs to the caller rather than defaulting to future-release wording.
Planned sections retain their informational message; both unavailable and never-configured Storage
Usage states use the shared red error composition. The owner's latest wording and explicit line
breaks are retained.

Storage tests now check the text on either side of the line break rather than assuming that DOM
`textContent` inserts whitespace for a `br`. Unconfigured-metrics assertions follow the shared
component's alert role and error styling. All 76 affected administrator/Storage tests pass, along
with build/typecheck, formatting, role-loading, hover-policy and documentation checks.

Four desktop/tablet browser cases pass in both themes against local and published assets, covering
the initial error, stale-measurement refresh error, unconfigured-metrics error and informational
planned-section notice. API responses are synthetic and mutations are blocked. All seven Deployments
are healthy; effective values and all 36 non-hook resources match the expected render. Receipts are
under `/tmp/opencode/current-session/no-content-notice-rollout/` and
`/tmp/opencode/current-session/no-content-notice-published/`.

## Storage Notice Copy Follow-Up

Helm 518 deploys the owner's two distinct two-line Storage Usage messages. Initial query failure
uses **Storage Usage requires Prometheus metrics, but** followed by **the Prometheus service is
currently unavailable.** Failed refresh with cached data uses **Storage metrics could not be
retrieved.** followed by **Showing the last available measurements.** Both breaks are explicit;
stale charts, disclosure state and Retry behavior are retained.

All 16 Storage tests pass, with build/typecheck, code formatting and documentation checks. Four
desktop/tablet actual-shell cases pass in both themes against local and published assets, including
both exact messages, retained charts on refresh failure and Retry recovery. API responses are
synthetic. All seven Deployments are healthy; effective values and all 36 non-hook resources match
the expected render. Rollout and browser receipts are under
`/tmp/opencode/current-session/storage-notice-copy-rollout/` and
`/tmp/opencode/current-session/storage-notice-copy-published/`.

## Storage Availability, Disclosure Sizing And Administrator Touch Ownership

Helm 517 deploys these UI-only changes under the current tag. All seven Deployments are healthy;
effective values and all 36 non-hook resources match the expected render. Four published-assets
administrator-shell cases pass in both themes at desktop and tablet sizes. The rollout receipt is
under `/tmp/opencode/current-session/storage-admin-fix-rollout/` and published browser evidence is
under `/tmp/opencode/current-session/storage-admin-published/`.

Storage Usage now shares Consistency's `DisclosureChevron`, including its bounded 28px dimensions.
The old Storage SVG lacked the class required by the narrowed shared selector, allowing intrinsic
SVG sizing to enlarge desktop section headers. Actual administrator-shell browser checks measure
both primary and replica chevrons and verify disclosure actions at desktop and tablet widths in both
themes.

An initial metrics-query failure now shows the requested two-line Prometheus-unavailable notice in
the shared future-release composition with a red border. It is vertically centered in the content
area, uses the established clamped page centering and creates no content overflow. Active-page
polling restores charts when metrics recover. Failed refreshes retain accepted measurements and
disclosure choices. Monitoring is intentionally unavailable for maintenance; its configuration and
replica count are unchanged.

The dismiss-only touch consumer now distinguishes actual window blur from captured element blur.
Closing a focused navigation preview can hand focus to its pane/rail; that normal document focus
transition must not release the remaining outside-touch sequence. A regression reproduces the
premature release, and full administrator-shell checks wait for preview-toggle focus before testing
first-touch dismissal and second-touch activation across all four main tabs.

The full UI suite passes 1,760 tests across 72 files. Four actual-shell browser cases cover desktop
and tablet sizes in both themes, exact error copy/border/centering, polling recovery and all four
administrator tabs. API responses are synthetic and mutations are blocked. Receipts are under
`/tmp/opencode/current-session/storage-admin-fix/`.

The pre-fix Simulator capture records an outside Regions touch closing the preview while pointerup
and a compatibility click still reach the table; the boundary action then opens. That trace did not
record focus events. The separate element-blur regression identifies the guard-release defect;
post-fix native owner confirmation remains pending. Shared-navigation browser cases also pass in
both themes.

## Explicit Map Touch Actions And Pane Dismissal Ownership

Helm 516 deploys the UI-only changes under the current tag. All seven Deployments are healthy; all
36 non-hook resources and effective values match the expected render. Four published iPad
application cases pass in both themes/orientations. The rollout receipt is under
`/tmp/opencode/current-session/map-touch-and-pane-rollout/`; container build stores are removed.

Raw-route canvas taps now explicitly preview the picked workout immediately, using the existing
magenta route/list highlight and workout popup without changing focus or camera. A 500ms hold
invokes route focus/fit/list centering once, including a release fallback if layout delayed the
timer. Compatibility clicks cannot replay that focus. Production Coverage taps reuse the existing
entity picking/statistics/cache path without mouse dwell and never focus a workout. Both touch
previews use the shared five-second help lifetime from display, dismiss on new interaction/camera
movement/context invalidation, and keep global hover disabled. Movement, pinch, blur, cancellation
and inactive/private-scope guards cancel pending gestures without blocking native map navigation.

The shared navigation pane now owns the entire outside touch that dismisses an unpinned preview. Its
short-lived window-capture consumer outlives the closing pane, blocks target activation and stale
compatibility clicks, and clears pending value-tooltip taps. A new pointer gesture releases the
guard immediately. Actual mouse, pinned/held-open panes, pane-owned portaled menus and topmost modal
controls retain their interaction contracts. Real-renderer checks exercise a first canvas tap
dismissing the automatic pane with no road popup and a second tap showing road information.

New Coverage's bucket header and values regain the standard left inset without increasing track or
frame widths. Compact right space and the sort lane's unused trailing reserve maintain the existing
width allocation; both sort glyphs remain inside the cell. Bucket values use the shared
ellipsis/value-help primitive. Width, numeric-track and left-inset browser assertions are retained.
Receipts are under `/tmp/opencode/current-session/map-touch-and-pane/`.

The complete UI suite passes 1,757 tests across 72 files. Real-renderer touch cases pass in both
themes for immediate magenta preview without camera/focus changes, five-second expiry, long-hold
focus, automatic-pane dismiss-only first tap and a second tap showing road information. Shared pane
cases verify an outside tab button does not activate until the second touch. Table browser cases
assert matching 12px bucket left insets, unchanged column widths and both sort glyphs within the
minimum-width cell. Standard CSP, role-loading, hover-policy and documentation checks pass.

## Global Touch-Safe Hover Policy

Helm 515 deploys the UI-only refactor under the current tag. All seven Deployments are healthy; all
36 non-hook resources and effective values match the expected render. Four published iPad
application cases pass in both orientations/themes. The rollout receipt is under
`/tmp/opencode/current-session/global-hover-input-rollout/`; container build stores are removed.

Hover now follows one application input policy. Touch/pen input disables it immediately; only
genuine mouse/trackpad pointer motion or press restores it. Legacy compatibility mouseover,
mousemove and click events do not change that state, and touch-generated pointer capabilities are
rejected. Keyboard-focus modality stays independent. The entry point installs this once through the
shared focus/input bootstrap; no global input event is consumed.

A shared PostCSS selector policy gates all compiled hover pseudo-classes, including table rows and
cell links, mixed selected/open/focus branches and bundled vendor CSS. The Consistency picker and
table-header media-specific workarounds are removed. Shared JS hover callbacks use the same
predicate, and passive Map/button/tooltip hints clear on touch without clearing actual selected or
pressed state. Browser component fixtures use the same bootstrap through a shared build helper.

Workout Log help remains driven by its explicit touch-value owner and pinned tooltip state. Browser
regressions tap a New Coverage metric to open New Visits, force stale row hover, dispatch legacy
mouse events and confirm no false fill; actual mouse input restores hover even in the tablet
context, and another touch disables it. Real value taps in New Visits and Workout Log still show
pinned help while hover is disabled. Consistency filter hover/press checks and Map/pane gestures
also run through this global policy. Compiled hover coverage is enforced by `check:hover-policy`.

Consistency bars explicitly opt into the shared passive-value tap owner. Help remains registered
during a press candidate and is disabled/canceled when a real pan is claimed; tap toggles pinned
period/value help without hover, while movement, long holds and action controls retain their
existing behavior. The chart's redundant touch-start tooltip dismissal is removed so it cannot undo
the shared owner's toggle logic.

The full test precheck exposed legacy Data Sync CSS assertions against retired status selectors; the
checker now validates the existing shared StatusBadge tones and forced-colors contract without
changing status rendering. Mouse-specific picker tests now provide genuine mouse-pointer evidence
instead of treating a synthetic enter as a device switch. Receipts are under
`/tmp/opencode/current-session/global-hover-input/`.

The complete UI suite passes all 1,739 tests across 70 files, along with the session/CSRF checks and
compiled coverage of all 48 hover selectors. Focused browser cases pass in both themes for touch and
pointer input, real New Visits/Workout Log value taps, Consistency bar taps and filter pickers,
shared navigation and real Map pane/hold rendering. Native-device owner review remains distinct from
these browser fixtures.

## New Coverage Shared Page-Table Fitting

Helm 514 deploys the UI-only changes under the current tag. All seven Deployments are healthy; all
36 non-hook resources and effective values match the expected render. Four published iPad
application cases pass in both themes/orientations. The rollout receipt is under
`/tmp/opencode/current-session/new-coverage-page-fit-rollout/`; container build stores are removed.

The owner accepts the Helm 513 Summary correction on 12/14/2026, closing its native bounce item. New
Coverage previously used a natural-height table wrapper without a measured shared footer. It now
opts into the same `TableViewport` page fit and `TableFooter`, reserving screen space for its
heading, grouping controls, pager and standard bottom inset. The full preferred page is retained;
only the visible row area is bounded. The frame itself preserves capacity on a short final page; no
blank scrollable spacer rows are inserted, and End reaches the final real bucket.

The UI style guide records this as a generic tablet-table contract. Page and content-area bounce
must preserve the fit while layout/scroll-container sizes stay stable. Geometry checks include
negative owner scroll offsets, and the shared browser fixture now includes the real New Coverage
report and intercepted report-scope lifecycle requests.

The frame is 1rem narrower at every size, with matching heading/footer alignment. A measured column
policy removes that width only from Month/Year, including compact bucket insets that preserve
readability at minimum widths; both visit columns retain their previous fitted widths. Browser
checks compare against the preceding responsive width and assert exact frame/bucket reductions and
unchanged numeric tracks. Shared header minima are supplied to column-policy callbacks.

All 64 focused Stats/viewport/column tests pass, with shell and Consistency regressions also
checked. Browser cases cover all five page preferences on portrait, Safari-sized landscape, Mini and
tall desktop layouts in both themes. They verify root-page and negative content-area bounce,
keyboard and zoom exceptions, retained rows during pending-page rotation/resizing, and the final
real row after End on a short 100-row last page. The generic tablet sizing rule and the 1rem
bucket-only width reduction are documented in the UI style guide. Candidate receipts are under
`/tmp/opencode/current-session/new-coverage-page-fit/`.

## M11 Owner Acceptance And Remaining Safari Bounce

Helm 513 deploys the UI-only geometry correction under the current tag. All seven Deployments are
healthy; all 36 non-hook resources and effective values match the expected render. Four published
iPad cases pass in both orientations/themes. The rollout receipt is under
`/tmp/opencode/current-session/summary-viewport-geometry-rollout/`; container build stores are
removed.

On 12/14/2026 the owner accepts Consistency chart-to-chart dragging after sustained use with no
unexpected behavior, and accepts the range-total fade now that it starts after layout completion.
Both native follow-ups are closed in the tablet acceptance checklist.

The follow-up native capture records 20 events and 25 geometry samples. Screen size stays 834 ×
1210, layout size 834 × 1124 and the scroll container 834 × 1048. During rebound, visual height and
root panning change while the table briefly refits from 629.40625px to 619.40625px. The owner
specifies a geometry-only policy independent of the pull's origin.

`TableViewport` now derives normal page fits from layout/container geometry and normalizes root
scrolling out of the owner's position. The old touch-origin/timer guard is replaced by
`pageTableViewport`; no touch event or prior pull is required. Actual layout/container/flow changes
still recompute, and editable keyboard focus or pinch zoom retain visual clipping. Read-only fields,
checkboxes and ranges do not imply a virtual keyboard. The capture hook is removed.

All 146 focused viewport/layout/Summary tests pass. Browser checks cover five page sizes across
Summary, Regions and Announcements in light/dark portrait, landscape and desktop views. The six
landscape replays use pure viewport changes and panned rebound without gestures, then verify that
keyboard/zoom still clip and normal sizing restores. Desktop cases also retain page-request resize
behavior. Native evidence and receipts are under
`/tmp/opencode/current-session/summary-viewport-geometry/`. The deployed correction awaits final
owner acceptance of the original native pull scenario.

The owner's subsequent 12/14/2026 confirmation accepts the Summary correction and closes this item.

## Milestone 11 Closeout Audit

The owner accepts the UI refinements through Helm 512. A refreshed published Chromium sweep passes
all 30 unique reference cases and 300 check groups, covering six iPad profiles plus the older iPad
in both orientations/themes and two desktop theme cases. API responses remain synthetic and live
application mutations are blocked. The first aggregate run reached its external 360-second limit;
focused remaining-profile reruns complete the matrix, retaining the partial receipt and explicit
test-only TLS bypass. Combined evidence is under
`/tmp/opencode/current-session/m11-closeout-audit/combined-results.json`.

The [acceptance audit](tablet-ui-acceptance.md#closeout-audit-12142026) reconciles stale generic
pending entries against subsequent work. At the audit, three native follow-ups were unclosed; the
subsequent owner acceptance closes Consistency dragging, the range reveal and the Helm 513 Summary
bounce correction. Selected populated task/source-editor/New Coverage/Map/admin tablet journeys,
physical keyboard/zoom/safe-area checks and VoiceOver/contrast/color-vision qualification remain.
M11 remains in progress; M12 load/recovery/security work is not pulled into this closeout. No
application change or deployment is made by this audit.

## Touch-Safe Checkbox Picker Highlighting

Helm 512 deploys the UI-only fix under the current tag. All seven Deployments are healthy; all 36
non-hook resources and effective values match the expected render. Four published iPad application
cases pass in both themes and orientations. The native capture hook is removed and container build
stores are cleaned; the rollout receipt is under
`/tmp/opencode/current-session/stale-picker-hover-rollout/`.

The native iPad Simulator capture confirms two occurrences of Safari synthesizing mouseover at a
previous compatibility mouse position while a different chart title remains held. The new option
matches hover, not active, and its checked state does not change. The unrestricted shared hover rule
painted the orange background until release.

Checkbox-picker hover fills now require hover-capable fine-pointer media. A separate active rule
retains genuine press feedback; checked marks, keyboard-focus outlines and popup selection behavior
remain intact. The fix applies to the shared picker styling used across tabs rather than resetting
touch coordinates or modifying chart gestures.

Six full-workspace light/dark browser cases cover a preceding chart-area tap and a held title.
Inspector-forced stale hover cannot paint a coarse-touch option, while fine-pointer hover and active
press states still paint and checkbox values stay unchanged. Existing popup geometry,
empty-selection guards and balanced-column/focus checks also pass. Native capture evidence is under
`/tmp/opencode/current-session/stale-picker-hover/native-capture.json` and browser receipts are
under `/tmp/opencode/current-session/stale-picker-hover/browser/`.

## Height-Aware Balanced Workout-Type Columns

Helm 511 deploys the UI-only change under the current tag. All seven Deployments are healthy; all 36
non-hook resources and effective values match the expected render. Four published iPad application
cases pass in both themes and orientations. The rollout receipt is under
`/tmp/opencode/current-session/adaptive-type-columns-rollout/`; container build stores are removed.

Summary and Stats type pickers now measure the available popup height rather than always planning
for eight rows. The shared options component subtracts measured heading/footer and scrollbar space,
respects the existing row size and option-height ceiling, and adds columns to fit the resulting
capacity. Column lengths differ by at most one: 19 items now use 7/6/6 instead of 7/7/5; 16 items at
a six-row capacity use 6/5/5. Columns return to 8/8 when sufficient height is restored.

Resize/font observers and Radix placement-variable updates recalculate the capacity without relying
on the list's current intrinsic height. The hidden measurement probe contributes no scroll extent.
Checkbox state remains controlled and keyboard focus follows the same option if rebalancing moves it
between columns. Existing title anchors, 18px below-title gaps, computed above-title placement,
disabled empty Apply actions and transactional dismissal are preserved.

All 203 focused component tests pass. Six full-workspace light/dark browser cases verify balanced
columns and no vertical overflow, including controlled two-to-three-to-four-to-two column reflows
with checked/focused option preservation. Four iPad application cases pass in portrait and
landscape. Build, formatting, CSP, CSS and role-loading checks pass. Receipts are under
`/tmp/opencode/current-session/adaptive-type-columns/`.

## Consistency Filter Icon Alignment

Helm 510 deploys the UI-only adjustment under the current tag. All seven Deployments are healthy;
all 36 non-hook resources and effective values match the expected render.

The chart-title filter icon now uses a 1px upward optical offset instead of 2px. The shared title
layout and popup anchors are unchanged. Responsive browser checks assert the rendered 1px center
offset in both themes across desktop and iPad portrait/landscape contexts. All six cases pass, along
with build, formatting, CSP, CSS and role-loading checks. Receipts are under
`/tmp/opencode/current-session/consistency-icon-one-pixel/` and
`/tmp/opencode/current-session/consistency-icon-one-pixel-rollout/`.

## Nonempty Summary And Stats Type Selections

Helm 509 deploys the UI-only change under the current tag. All seven Deployments are healthy; all 36
non-hook resources and effective values match the expected render.

Summary Type and Consistency workout-type pickers disable their native Apply buttons unless at least
one currently available type is checked. None may clear the draft; selecting a type or restoring All
re-enables Apply. An empty options list cannot be applied. Cancel and outside dismissal retain their
transactional behavior. Map's route-visibility picker intentionally still allows None to hide every
route. The rule is scoped to the two type-filter consumers rather than the shared picker footer,
preserving that exception and other filter contracts.

All 193 focused component tests pass, including empty options, None/All transitions, rechecking the
last option and Map applying an empty route selection. Six full-workspace Consistency browser cases
and four published iPad application cases pass in both themes and orientations, including Summary's
type-picker disabled state. Build, formatting, CSP, CSS and role-loading checks pass. Receipts are
under `/tmp/opencode/current-session/nonempty-type-filters/` and
`/tmp/opencode/current-session/nonempty-type-filters-rollout/`; container build stores are removed.

## Fixed Consistency Below-Title Gap

Helm 508 deploys the UI-only change under the current tag. All seven Deployments are healthy; all 36
non-hook resources and effective values match the expected render.

Every Consistency chart now uses a fixed 18px title-to-popup gap when the picker is below, including
Active days. The above-title gap remains half the measured title-to-top-labeled-gridline distance
plus 6px. The virtual anchor includes both complete gaps with a zero Radix side offset, preserving
the existing above-title coordinates and collision handling without post-placement translations.
Responsive browser checks exercise all seven charts on both sides of their titles in both themes.
All 84 placement checks pass across desktop and iPad portrait/landscape contexts, alongside the 29
Consistency component tests and build, formatting, CSP, CSS and role-loading checks. Receipts are
under `/tmp/opencode/current-session/consistency-fixed-below/` and
`/tmp/opencode/current-session/consistency-fixed-below-rollout/`.

## Filter Popup Placement And Header Dismissal

Helm 507 deploys the UI-only refinements under the current tag. All seven Deployments are healthy;
all 36 non-hook resources and effective values match the expected render. Four published iPad
application cases pass in both orientations and themes. The rollout receipt is under
`/tmp/opencode/current-session/filter-popup-placement-rollout/`; container build stores are removed.

Map's Show workout types popup moves down 2px using its Radix side offset. Consistency retains the
computed half-gap and adds 3px below or 6px above. An expanded virtual title anchor supplies the
unequal offsets to Radix without post-position CSS translations, preserving viewport collision
handling and the title's left edge.

All Consistency headers share the active picker reference. A header press that starts with a picker
open dismisses it, discards its draft and consumes the disclosure click, including presses on
another chart. Title holds do not reopen a picker during this dismissal. Subsequent normal clicks
toggle sections as before, and consumed hold-release clicks still preserve newly opened pickers.

Fifty-four component tests, six Consistency full-workspace theme/device cases and twelve Map-pane
cases pass, including exact relative offsets, touch/mouse dismissal and preserved draft state.
Build, formatting, CSP, CSS and role-loading checks pass. Receipts are under
`/tmp/opencode/current-session/filter-popup-placement/`.

## Independent Consistency Workout-Type Filters

The title tooltip wrapper retains the disclosure's hand cursor, including when a section is closed.
The title-sized blue filter symbol uses a 2px upward optical offset without changing header layout.
The existing responsive browser checks verify both cursor inheritance and the rendered icon offset.
Helm 506 deploys these UI refinements under the current tag, with seven healthy Deployments and
exact effective-values/36-resource render verification. Six desktop/iPad theme-and-orientation cases
pass; receipts are under `/tmp/opencode/current-session/consistency-title-polish/` and
`/tmp/opencode/current-session/consistency-title-polish-rollout/`.

Helm 504 deploys the API and UI under the current tag. Helm 505 preserves the original multicolumn
checkbox viewport ceiling after extracting the shared styles. All seven Deployments are healthy; all
36 non-hook resources and effective values match the expected render. The held Coverage runtime
profile is preserved in the API build snapshot, and the canonical database remains schema 33.

Each Consistency chart now owns a transactional workout-type picker on its expanded title text. The
shared 500ms hold and styled title help do not apply to closed sections or empty header space.
Ordinary disclosure clicks remain intact, and the whole header suppresses text selection and iOS
callouts. The shared multicolumn checkbox options, None/All heading action and filter SVG are reused
with Workout Log. Active filters appear in blue at title size.

The popup gap is half the measured distance from the title bottom to the top labeled Y-gridline; the
same offset applies above when below cannot fit. Width is bounded from the title's left anchor to
the visible right inset, with internal column scrolling. Per-chart selections survive grouping,
collapse and retained workspace returns and reset together only when the date-range scope changes.

The owner-scoped API accepts an optional JSON `typeIds` list and filters before every aggregate.
Omission means All and an empty list means None. Unfiltered range-local type options remain stable;
distance options require a recorded normalized distance, including zero. Filtered requests are
cached by context, grouping and normalized type set, while charts retain the unfiltered common
calendar extent. No schema migration is needed.

The full Go suite passes, along with real PostgreSQL owner-read tests for filtered sums/maxima,
empty selections, invalid IDs, stable options and zero-distance eligibility. The 256 focused UI
tests pass, including independent selections, grouping/retained-state preservation, date resets,
title-only holds and late-response isolation. Six full Stats-workspace light/dark browser cases
cover desktop and iPad portrait/landscape geometry, vertical flips and multicolumn scrolling. Four
published iPad application cases pass. Native Safari read-only checks verify the deployed API's
filtered results and stable calendar/options, plus prefixed text-selection/callout suppression on
both title and empty header content. These checks do not replace physical-device gesture review.
Receipts are under `/tmp/opencode/current-session/consistency-filters/`,
`/tmp/opencode/current-session/consistency-api-rollout/` and
`/tmp/opencode/current-session/consistency-ui-rollout/`, with the final UI receipt under
`/tmp/opencode/current-session/consistency-ui-final-rollout/`. Disposable database and container
build stores are removed after verification.

## Map Type Filter And Narrower Direction Indicators

Helm 503 deploys both UI refinements under the current tag. All seven Deployments are healthy; all
36 non-hook resources and effective values match the expected render.

Map's Show workout types popup now reuses the Workout Log's heading action and styling through
`CheckboxPickerHeadingAction`. None appears only when every draft type is checked, with Deselect all
styled help; all other states show All with Select all help. Both actions change the draft only.
Cancel, outside dismissal and Escape still discard changes; Apply atomically updates all routes of
the selected types. The existing trigger hold, keyboard access, anchor and route focus are retained.

The original Safari triangles measure base-to-height ratios of approximately 1.24 and 1.28. The
initial SVG used 1.33. Both directions now use a 15-by-12 shared path, narrowing the base by 6.25%
to a ratio of 1.25 while preserving their center, height and layout slots.

Focused component suites pass 201 tests. Twelve Map-pane theme/device cases exercise None/All,
shared action typography and tooltips, draft cancellation, route virtualization, pane ownership and
the retained canvas. Sixty shared-table cases verify the narrower SVG bounds and pinned alignment;
four 11-inch iPad application cases pass in both orientations and themes. Receipts are under
`/tmp/opencode/current-session/map-type-toggle/`.

## Shared SVG Direction Indicators

Helm 502 deploys the UI-only change under the current tag. All seven Deployments are healthy; all 36
non-hook resources and effective values match the expected render.

All seven sortable-header compositions now use the shared `SortIndicator`. The component and select
menu scroll controls draw their triangles through one `TriangleIcon` primitive. Down reflects the
same path as Up on a shared SVG grid, eliminating system fallback font baselines. The existing 2.5em
table lane, heading colors, sort directions, accessible labels and header interactions are retained.
The source-pattern check rejects font triangles and duplicate sort-indicator markup.

The original native Safari font metrics put the downward triangle's center approximately 0.98 CSS
pixels below the upward triangle. Native Safari checks of the SVG geometry at both heading weights
and two font sizes measure zero center difference. Component suites pass 711 tests, and the 11-inch
iPad application fixture passes portrait/landscape checks in both themes, including header
long-press filtering. Sixty shared-table browser cases verify triangle bounds, inherited colors,
fixed lanes and pinned header/body alignment at tablet and desktop pixel densities. The published
application also passes all four 11-inch iPad theme/orientation cases, including explicit SVG-bound
checks. Receipts are under `/tmp/opencode/current-session/svg-sort/`; the rollout receipt is under
`/tmp/opencode/current-session/svg-sort-rollout/`. Temporary container build stores are removed.

## Authentication Story Alignment

Helm 501 deploys the UI-only story alignment under the current tag. All seven Deployments are
healthy; all 36 non-hook resources and effective values match the expected render.

The story kicker and supporting paragraph explicitly use left text alignment and the flex-start
cross-axis anchor. Their left edge follows the logo icon, not the product-name text inset. The owner
requested a 2px optical correction for the visible icon edge, so relative positioning moves both
paragraphs right by exactly 2px without altering width or wrapping. Responsive checks compare both
paragraph edges with the mark plus that optical correction and retain the accepted 4px caption
offset.

Eighteen light/dark public-frame cases pass across phone sizes, the tablet layout boundary,
11-inch/13-inch iPad orientations and desktop. Both story paragraph edges are checked against the
icon's layout edge plus 2px. Build, formatting, CSP, CSS and role-loading checks pass. Receipts are
under `/tmp/opencode/current-session/story-alignment/`.

## Permanent Authentication Caption Offset

Helm 500 deploys the UI-only offset under the current tag. All seven Deployments are healthy; all 36
non-hook resources and effective values match the expected render.

The owner accepted a live 4px downward shift of the privacy caption. The shared `.auth-foot` rule
now uses relative positioning with `top: 4px` at every breakpoint, preserving its in-flow space,
horizontal inset and form layout. Public-frame geometry checks retain the 24px left inset and expect
a 20px rendered bottom box inset, with the same 4px adjustment to ink bounds.

Eighteen light/dark browser cases pass across small phones, the 768px layout boundary, 11-inch and
13-inch iPad orientations and desktop. Build, formatting, CSP, CSS and role-loading checks pass.
Receipts are under `/tmp/opencode/current-session/caption-four-pixels/`.

## Visible Helm Widths And Optical Caption Insets

Helm 499 deploys the UI-only refinements under the current tag. All seven Deployments are healthy;
all 36 non-hook resources and effective values match the expected render.

The Helm Value content floor now comes only from the flattened expansion/search-visible rows; closed
descendants no longer retain excess horizontal range. Exposed rows below the vertical clip still
contribute, so ordinary vertical scrolling does not resize the sheet. Expansion and flattened rows
are memoized, and the measurement cache is keyed by that row set and font. The old 12rem fallback is
replaced by the measured VALUE header/content minimum once data is measured; wide layouts may fill
unused space but do not gain a blank scroll tail. Search/expansion changes stop pending touch
momentum, refit the tracks and let native offset clamping remove unreachable space.

The public privacy caption keeps its 1.5rem paragraph insets but uses line-height 1 to remove the
extra visible space below the glyphs. Browser measurement found 24px paragraph spacing but 26px
painted-bottom spacing before correction. A native Safari offscreen sample measured 25.61px before
and 23.61px afterward against a 24px painted-left inset. The temporary sample was removed.

Focused tests cover hidden nested values, open/close/search refitting, cached visible sets and
short-value removal of the fallback scroll range. Browser cases close the tree while panned and
verify that short visible values remove the range and reset the offset, then reopen it. Auth cases
check ink metrics in addition to box bounds across phone, iPad and desktop in both themes. Active
receipts are under `/tmp/opencode/current-session/visible-width/` and
`/tmp/opencode/current-session/foot-visible/`.

## Helm Value-Only Scrolling And Authentication Polish

Helm 498 deploys the combined UI-only changes under the current tag. All seven Deployments are
healthy; all 36 non-hook resources and effective values match the expected render.

The reported native portrait table had a 749px scrollport and 749px sheet: three nominal minimum
tracks fitted, so there was no horizontal range even though long values wrapped. Value now measures
the full unfiltered tree, including collapsed children, with a cached hidden max-content probe.
Redacted values are excluded and probes are removed. Dataset/font keys avoid remeasuring on every
scroll/search; font loading invalidates measurements. Values retain their text rather than wrapping
to manufacture a fit.

Key stays pinned left and Source is now pinned right. Source width comes from the longest known
state label plus its insets. Fixed 20px gutters separate the moving Value sheet from both pins;
VALUE aligns to the text inside the highlight frame. The native preview measured tracks of 276px,
1,061px and 122px, with aligned header/value text at x 352px and an exact 20px Source-side clipping
gutter. The owner accepted the spacing/alignment.

Pressed-row highlighting is keyed to identity with direct element refs. It follows both scroll axes
and cannot be stolen by compatibility hover events; it hides when offscreen and restores when the
row returns. Native pointer cancellation alone does not clear it. WebKit still withheld some new
presses during native deceleration, including with non-passive touch-start observation. The iOS
capability branch now uses table-scoped interruptible touch momentum, retaining pinch permission,
selection, click/keyboard behavior, wheel/native input and reduced-motion handling. The owner
confirmed that a new row press during a glide transfers selection and continues correctly. Temporary
native instrumentation/styles were archived and removed.

PublicFrame branding removes the hard line break and centers its one-line name beside the mark. The
decorative radial pattern changes from ellipse to circle while keeping uniform scaling/rotation. The
privacy caption remains in flow but is inset 1.5rem from the left/bottom of its auth panel,
independent of larger responsive form padding. Native portrait probing changed caption insets from
58.38px/20px to 24px/24px and confirmed the circle gradient.

All 215 application/authentication/admin-shell and focused Helm/gesture/sizing tests pass. Browser
checks cover long values, fixed Source, gutters/header alignment, persistent row identity, re-press
during emulated Safari momentum, normal gesture behavior, and existing table pinning. Twenty-two
public auth cases cover small phones, iPads and desktop in both themes. Active receipts are under
`/tmp/opencode/current-session/helm-interruptible/` and
`/tmp/opencode/current-session/auth-polish/`.

## Helm Configuration Pinned Key And Horizontal Sheet

Helm 497 deploys the UI-only change under the current tag. All seven Deployments are healthy; all 36
non-hook resources and effective values match the expected render.

The inspector no longer removes Source below an 1100px viewport breakpoint or stacks/hides columns
on smaller screens. Actual scrollport width, root font size and measured insets determine all three
tracks through the shared column-width fitter. Wide layouts retain their former flexible ratio.
Constrained layouts cap Key's pinned track to leave a usable non-pinned sheet in which Source can be
revealed completely. The fixed header and body share tracks/offsets, including scrollbar
compensation, while the report retains its accepted 16px bottom fit.

Key cells participate in the shared opaque `data-table-pin` paint rules. Padding moves inside the
cells so backgrounds mask scrolling values across the whole row, including hover, without a pin
divider/shadow. Native horizontal swipes work on body and header; an explicit interaction owner
prevents old echoes/momentum from overwriting the active scroll surface. Per-view state retains both
scroll axes, keyboard tree navigation changes only vertical position, and no-result copy stays
centered in the visible scrollport. Search, expansion, help and redaction semantics remain intact.
Real scrollbar reservation avoids a classic-gutter range mismatch found during testing.

All 78 Helm/admin-shell/shared-sizing tests pass. Ten light/dark browser cases cover Mini/11-inch
portrait, 11-inch/13-inch landscape and tall desktop, including active resizing, navigation
pin/collapse, browser-generated touch panning, complete Source access, header alignment, opaque pin
padding, per-mode restoration, keyboard and empty-search behavior. Eight shared pinning cases across
five other tables also pass. Build, formatting, CSP, CSS and role-loading checks pass. Receipts are
under `/tmp/opencode/current-session/helm-pinned/`.

## Helm Configuration Landscape Height

Helm 496 deploys the UI-only correction under the current tag. All seven Deployments are healthy;
all 36 non-hook resources and effective values match the expected render. The canonical application
schema and backend image references remain as verified in the preceding account-message rollout.

The native 11-inch Safari landscape report (1210 × 748) calculated a 325.42px row viewport but CSS
forced its old 15-row/510px minimum. The inspector ended at 912.58px, about 165px below the screen,
and the report gained outer scrolling. Removing that minimum and using the standard 16px report
bottom inset produced a 329.42px scrollport and an inspector ending at 732px exactly. The temporary
native probe restored the original styles and scroll positions afterward.

The tree now shrinks to the available visual/report height while retaining its 35-row ceiling and
fixed column header. A Helm-specific report modifier reserves 16px below the inspector without
changing other reports. Height measurement honors visual-viewport clipping/offsets and retains
scroll-offset normalization, so outer scrolling cannot inflate the frame. Search, expansion,
mode-specific internal scroll, hover/touch hints and navigation retention remain intact.

All 72 Helm/admin-shell tests pass, including short-height, visual clipping/panning, outer-scroll
invariance and resize checks. Eight light/dark browser cases cover 11-inch portrait/landscape,
13-inch landscape and tall desktop. They verify exact bottom containment, active-report resizing,
the 35-row cap, final-row access, pane preview/collapse and retained DOM/scroll. Build, formatting,
CSP, CSS and role-loading checks pass. Receipts are under
`/tmp/opencode/current-session/helm-height-cases/`.

## Account Link Email Bodies And Canonical History

Helm 495 deploys the account-message changes and canonical runtime under the current tag. All seven
Deployments are healthy; all 36 non-hook resources and effective values match the expected render.
API/worker/controller/future OSM executor images retain the held Coverage admission profile and
matcher v85. The UI image remains the accepted tablet baseline.

Invitation and password-reset subjects remain unchanged. Their plain-text bodies now contain the
requested introduction, actual generated link and expiration warning as exactly three paragraphs
separated by blank lines. Expiration uses the database-recorded token instant, never a reconstructed
deadline. Invitations read the inviter's administrator date/clock/time-zone preferences; recovery
reads the recipient's preferences, including administrator recovery. English date ordering matches
the UI, the clock respects 12/24-hour preference, the instant's zone abbreviation follows the time,
and seconds are omitted. Existing expiry durations, token escaping, recipient names, SMTP transport
and generic recovery responses remain intact.

The verifier-scoped recovery metadata helper is folded into 002. It preserves caller account/RLS
context and exposes no direct administrator-preference table grant. Rejected-evidence persistence
and its chosen-only count are folded into 013. Canonical source, runtime and live schema end at 033,
with minimum runtime 32, baseline 27 and ledger 0-33. No later migration files or references remain.

Fresh PostgreSQL/PostGIS and populated reconciliation tests pass under the non-superuser migration
role. A rollback-only live rehearsal passed the exact held-profile readiness checks for API, general
worker and Coverage worker. The committed reconciliation retains all 209,059 diagnostic evidence
rows, the existing persistence routine's identity/owner/ACL/settings, and every retained Goose
row/timestamp. It installs the exact email helper and reconciles only the obsolete tail entry;
earlier migrations are not replayed. Repetition is idempotent and the normal migrator finds no work
afterward.

The full Go suite passes. Formatting cases cover all date/clock combinations, daylight-saving
abbreviations, local date rollover, query-escaped links and exactly three body paragraphs. Native
account lifecycle tests cover inviter, owner and administrator preference selection, actual stored
expiries, unchanged generic/parallel recovery behavior, unknown verifiers and restored RLS context.
The administrator resend path verifies the unchanged subject and full body over local SMTP. Active
receipts are under `/tmp/opencode/current-session/account-release/`; disposable databases and
container build stores are removed after verification.

## Safari Bounce, Data Sync Rotation And 12px Insets

Helm 494 deploys the UI-only changes under the current tag. All seven Deployments are healthy; all
36 non-hook resources and effective values match the expected render.

Range totals clipping insets increase from 8px to 12px while retaining zero extra first/last row
padding and the 16px visual-bottom cap. The unrelated diagnostic-count padding was restored after an
overly broad patch matched it; only the intended breakdown rule receives the inset change.

Native Summary pulls recorded root/layout height 748px, a 672px owner and zero root/owner scroll
offsets while visual heights contracted to 611px. The fitted frame stepped from 253.41px to 116.41px
and back. `TableViewport` now uses a passive top-edge touch guard to retain its prior fit through
that contraction and rebound. The guard does not prevent native scrolling or refresh. Real
layout/rotation changes, scale and focus release it immediately; stable post-release visual changes
are accepted after 400ms of quiet. Native owner acceptance of the deployed guard remains pending;
captured-event browser replays pass.

The Data Sync native rotation anomaly was isolated to stretched automatic rows in the Sources and
Scope option grids. Before correction, landscape cards were 529.78px high, Sources 100.39px and
Scope choices 168.39px; tab reactivation restored 391.44px cards and 64.39px choices. Two candidate
changes to the outer layout and intrinsic/text sizing failed and were discarded. Explicit
`grid-auto-rows: max-content` on the inner grids passed native rotation without a tab round-trip;
the owner confirmed the result. Fixed 496px Automated width, outer balancing, controls and form
state remain intact.

All 401 Summary/Data Sync/table-sizing tests pass. Ten 72-type inset/overlay/filter cases pass.
Thirty page-fitting cases plus six captured bounce replays pass for Summary, Regions and
Announcements at the 11-inch landscape size. Twenty full-app cases cover one/multiple sources,
11-inch/13-inch/desktop, both themes and rotated-versus-reactivated geometry/control state. Build,
formatting, CSP, CSS and role-loading checks pass.

At the owner's request, obsolete `/tmp/opencode` work was removed, reducing 92GB to 458MB and
returning root filesystem usage from 91% to 38% (109GB free). Only active browser libraries, small
rollout tools/receipts and current measurements were retained. Prior temporary receipt paths are
historical. Active receipts now use `/tmp/opencode/current-session/`; do not accumulate per-rollout
container stores after publication and verification.

## Summary Closed-Panel Overflow And List Insets

Helm 493 deploys the UI-only changes under the current tag. All seven Deployments are healthy; all
36 non-hook resources and effective values match the expected render.

The 11-inch Simulator Safari landscape viewport (1210 × 748) had a 672px Summary scroll owner but
831px of scrollable content. The fitted Workout log was correct; invisible breakdown panels up to
560px tall extended the scroll range by 159px. A temporary native CSS probe collapsed the hidden
panels and reduced the scroll range to 672px exactly, then restored the prior scroll position.

Closed breakdowns now have zero block size/padding and clipped descendants. Expanded breakdowns use
a fixed padded shell around an independently scrolling list: 8px top/bottom clipping insets match
row padding, without extra padding on the first/last rows. They may overlay the pager and retain the
16px visual-viewport bottom cap. Keyboard scrolling targets the inner list; the card, page scroll
and outer border remain stationary.

Workout log filter popups now collide against their visible content owner with 16px margins. The
preferred anchor offset moves from a post-placement CSS translation into Radix's placement inputs,
so edge correction accounts for it. The boundary also applies to comparison menus, and wide type
pickers respect the available width.

All 141 Summary/filter/scheduler tests pass. Ten 72-type browser cases cover closed overflow,
empty-footer touch dragging, scroll/clipping geometry, first/last row padding, foreground borders,
header long presses and nested menu bounds. Ten full-app 11-inch/13-inch/desktop cases pass in both
themes, with tablet viewport heights reduced by 86px to match observed Safari chrome. Build,
formatting, CSP, CSS and role-loading checks pass. Receipts are under
`/tmp/opencode/summary-scroll-insets/`.

## Range Totals Post-Layout Reveal

Helm 492 deploys the UI-only change under the current tag. All seven Deployments are healthy; all 36
non-hook resources and effective values match the expected render.

Range totals now remain at 30% opacity while Summary activation settles, then play the complete
existing 500ms/ten-step reveal. The scheduler requires four consecutive callback-arrival intervals
of at most 34ms; delayed frames reset the gate. Browsers with idle callbacks also require 5ms of
remaining budget, while Safari uses the frame gate. No fixed activation sleep or forced layout read
restarts the effect. Cleanup cancels queued frame/idle work on inactive tabs and superseded results;
reduced motion skips both preparation and animation. Card nodes, focus, interactions and the fully
opaque Workout log remain intact.

The original native Safari tab-return samples skipped early levels across 156–171ms gaps. A
temporary preview using the compiled source scheduler reached every level in five returns, starting
after 548–648ms of activation and recording 17–33ms animation-frame gaps. Preview attributes/styles
were restored. All 124 Summary/scheduler tests pass. Six local iPad Pro/desktop light/dark cases
pass, including 90ms/70ms deliberately busy preparation frames and the complete 500ms reveal. Build,
formatting, CSP, CSS and role-loading checks pass. Six aggregate overlay/border cases also pass,
preserving the bounded breakout list and table layering in both themes. Receipts are under
`/tmp/opencode/range-fade-probe/`. Deployed native owner acceptance remains separate.

## Consistency Early Touch Ownership

Helm 491 deploys the UI-only correction under the current tag. All seven Deployments are healthy;
all 36 non-hook resources and effective values match the expected render.

A live Simulator Safari demonstration captured four stalls among 24 chart gestures in 5,053 events
with no dropped records. Each stalled gesture began with a horizontally dominant 2.5–3px move that
the 4px activation gate left unclaimed. The sheet advanced only 20–25px before a noncancelable move
and pointer cancellation ended application ownership; the touched scroller subsequently returned to
its previous offset and synchronized peers back. This identifies a gesture-ownership failure, not
evidence of an end-to-end frame-time improvement. The trace's temporary property hooks and listeners
were removed, and raw evidence remains outside public documentation.

The touch handler now reserves the first cancelable horizontal move below the activation gate,
without beginning a drag or changing chart offsets until the existing threshold is crossed.
Vertical/pinch gestures retain browser ownership. Regressions first failed on the old behavior for
Week and Month, then passed with the fix. All 37 Consistency/chart/timeline tests and six local iPad
Pro/desktop light/dark cases pass, including six successive chart-source switches per touch case.
Build, formatting, CSP, CSS and role-loading checks pass. Native Safari owner confirmation after
deployment remains pending. Receipts are under `/tmp/opencode/consistency-gesture-debug/`.

## Road Coverage Unnamed Keyboard Toggle

Helm 490 deploys the UI-only change under the current tag. All seven Deployments are healthy; all 36
non-hook resources and effective values match the expected render.

Road Coverage registers a dialog-owned, case-insensitive `U` command through the shared shortcut
dispatcher. It clicks the existing Show unnamed roads and paths checkbox, preserving its loading
capacity handling, page-1 reset and current focus. The checkbox declares `aria-keyshortcuts="U"`
without a visual hint. Focused search input, composition, browser modifiers, open menus and a
topmost child dialog retain ownership; holding the key does not repeatedly toggle. Outside the
dialog, a configured base map can still use U as its initial.

All 367 Map/dispatcher tests pass, including toggle/page reset, search typing, modifiers, repeat,
hidden scopes, overlay ownership and base-map fallback checks. Pointer/touch browser runs cover 40
Road Coverage layout cases with shortcut assertions in both themes. Build, formatting, CSP, CSS and
role-loading checks pass. Receipts are under `/tmp/opencode/road-coverage-unnamed-shortcut/`.

## Nonselectable Shared Paging Captions

Helm 489 deploys the UI-only correction under the current tag. All seven Deployments are healthy;
all 36 non-hook resources and effective values match the expected render. The 16 pager unit tests,
eight spacing/nonselection browser cases and 60 table-text/theme/input cases pass. Build,
formatting, CSP, CSS, role-loading and public-documentation checks pass.

The Page x of y caption now suppresses standard/WebKit text selection and touch callouts together
with its descendants and width-sample pseudo-elements. This supersedes the earlier intentionally
selectable-caption contract, following rapid-tap selection observed in Safari. Shared pager spacing
tests assert nonselection, first/last width stability and 16px gaps across all contexts; repeated
button clicks plus caption dragging cannot produce a selection. No paging event or live-region
behavior changes. Receipts are under `/tmp/opencode/paging-caption-selection/`.

## Large Map Pane Visibility Cost

Helm 488 deploys the UI-only correction under the current tag. All seven Deployments are healthy;
all 36 non-hook resources and effective values match the expected render. Build, formatting, CSP,
CSS, role-loading and public-documentation checks pass.

The live Simulator contained 1,668 routes and 18,503 pane DOM nodes. Opening/closing processed that
full control subtree while Stats only processed a short navigation menu, explaining the additional
Map latency despite identical transition timing. WorkoutRouteList now renders a measured viewport
window with eight-row overscan per edge above 100 routes. Padding preserves the full scroll range
and focused-item offsets; ARIA set positions preserve list context. Small lists retain their
existing rendering. Font/row-stride updates correct initial focus centering.

The 1,668-route real MapLibre fixture passes in twelve profile/theme cases with fewer than 80
mounted rows, full end-of-list access, independent canvas/camera, popup ownership, hold/zoom actions
and zero horizontal shell scroll. All 327 Map/shared-pane tests pass. The owner's concurrent
styles.css tweak is retained in the source snapshot. Receipts are under
`/tmp/opencode/map-pane-latency/`.

## Fixed Coverage Overlay And Immediate Rail Handoff

Helm 487 deploys the UI-only refinements under the current tag. All seven Deployments are healthy;
all 36 non-hook resources and effective values match the expected render. Build, formatting, CSP,
CSS, role-loading and public-documentation checks pass.

The accepted live overlay is permanent at the owner's final 269px width and 23px legend gap in all
orientations/sizes. The route symbol is 25% smaller about its center, retaining the original 2px
stroke via non-scaling path stroke. All shared pressed backgrounds use radius 17.5 rather than 18.5,
1px smaller than the first implementation.

NavigationPane now finishes its content/sideways-heading handoff at the measured collapsed width or
width-transition end, with the existing timer retained only as fallback. This removes a visible
post-slide wait and applies to Stats/admin/Map alike. Twenty card states verify exact dimensions,
eight shared motion cases verify interpolation plus prompt handoff, and twelve real MapLibre cases
retain route/zoom behavior, hold ownership and pin geometry. Unit/build/CSP/CSS/role checks pass.
Receipts are under `/tmp/opencode/map-overlay-refinements/`.

## Shared Circular Map Controls And Pane Reveal Preparation

Helm 486 deploys the combined UI-only update under the current tag. All seven Deployments are
healthy; all 36 non-hook resources and effective values match the expected render. Build,
formatting, CSP, CSS, role-loading and public-documentation checks pass.

Verification includes 329 shared-button/pane/Map tests, application-shell cases with three obsolete
ancestor-scroll expectations updated to list-only scrolling, 12 real MapLibre pane/control cases,
six diagnostic renderer cases, 20 overlay/legend cases and eight shared-pane motion cases. Cold
lazy-shell route-link checks use an explicit bounded wait; focused reruns pass. Source snapshots
retain the owner-approved natural overlay width and legend spacing.

MapCircleButton replaces the imperative vendor zoom buttons and is reused by a third selected-route
hold control. All three keep 44px geometry and 2px accent SVG symbols, mouse-only outline hover and
an immediate pressed inner circle whose radius is 3px inside the outline. Its fill uses the same
theme token as Fit. The route symbol redraws the supplied curved line and filled endpoint circles;
its gap below zoom out is 24px versus the 8px zoom gap. It unmounts without a focused route and
releases on pointer/key cancellation, blur, hidden tab, mode/route scope change and unmount.

Keyboard and pointer holds now feed one visibility derivation: Routes hides other routes, production
Coverage hides nonfocused coverage, diagnostics follows its existing raw-route-only Space behavior.
Overlapping sources cannot restore prematurely; Shift+Space retains its separate rejected-layer
rule. Road coverage legend labels are nowrap.

Native width tracing confirms the pane did transition, but its first roughly 100ms of paint could be
skipped while content became visible. Shared NavigationPane now prepares content before its 300ms
reveal and delays keyboard focus transfer until completion for Stats/admin/Map alike. A closing pane
checks current focus before restoring its rail so it cannot cancel an outside hold button by
stealing focus. Unit and real-renderer tests cover these interactions; shared motion fixtures verify
intermediate opening/closing widths and stationary content in both themes. Receipts are under
`/tmp/opencode/map-circle-controls/`.

## Map Overlay Text Selection Suppression

Helm 485 deploys the UI-only update and explicitly approved local overlay layout edits under the
current tag. All seven Deployments are healthy; all 36 non-hook resources and effective values match
the expected render. Build, formatting, CSP, CSS, role and public-documentation checks pass.

Map-stage noneditable content now disables standard/WebKit text selection and touch callouts,
covering coverage cards, feedback, circular zoom controls and attribution text. Editable fields
explicitly opt back into selection. Shared attribution styling also covers its non-Map consumers;
real provider anchors restore default native callouts without event cancellation or rewritten hrefs,
preserving Safari page-preview eligibility.

A native candidate-style probe confirms none/none on ordinary overlays and none/default on real
provider links. Twenty card cases test computed selection/drag behavior; twelve actual MapLibre pane
cases verify controls, attribution links, editable exceptions and uncanceled context menus. Nine
attribution/copy regressions pass. Separate local owner changes removed the normal card width cap
and widened the legend column gap/top margin; rollout paused and received explicit approval to
preserve/include those changes, with old spacing/width guards updated accordingly. Receipts are
under `/tmp/opencode/map-overlay-selection/`.

## Coverage Overlay Action Typography

Helm 484 deploys the UI-only adjustment under the current tag. All seven Deployments are healthy;
all 36 non-hook resources and effective values match the expected render.

Coverage by road now inherits standard secondary-button typography, matching Fit routes rather than
using the former 0.86rem / weight 550 override. The actual-card browser fixture compares computed
family, size and weight at five widths in both themes; header/Fit/legend geometry remains correct.
Build, formatting, CSP, CSS and role checks pass. Receipts are under
`/tmp/opencode/coverage-button-font/`.

## Compact Coverage Overlay Header Labels

Helm 483 deploys the UI-only update under the current tag. All seven Deployments are healthy; all 36
non-hook resources and effective values match the expected render. Build, formatting, CSP, CSS,
role-loading and public-documentation checks pass.

The diagnostic eyebrow/heading now reads Coverage diagnostics with its existing policy-version
suffix. The normal coverage card replaces Checked routes plus the large Road coverage title with one
compact Road coverage heading, centered against Fit using the diagnostic header composition. Legend
top spacing is reduced so the first color bars have the same clearance below Fit as the button has
above. Twenty actual-card width/theme cases verify the compact headings and geometry; six diagnostic
renderer cases and five targeted component/shell regressions pass. Receipts are under
`/tmp/opencode/coverage-overlay-headers/`.

## Stable Dialog Position Through Keyboard Accessory Changes

Helm 482 deploys the UI-only correction under the current tag. All seven Deployments are healthy;
all 36 non-hook resources and effective values match the expected render. Build, formatting, CSP,
CSS, role-loading and public-documentation checks pass.

Native tracing confirms the two-step jump: layout height stays 1290px, visual height falls first to
1224px and then 1219px, and unconditional visual centering moves the Custom date range dialog up
33px and then 2.5px. The shared alignment policy now starts from layout centering and clamps only
genuine visual-edge collisions, preserving both dialog and anchored calendar when they fit. The
common 16px constraint and dynamic maximum height remain. Twelve real date-picker cases cover both
fields, themes and representative portrait/desktop widths, with unchanged geometry through both
steps and a genuine-clipping countercase. Thirty-two targeted dialog/date tests pass. Receipts are
under `/tmp/opencode/dialog-accessory/`.

## Map Rail Reload Scroll Regression

Helm 481 deploys the UI-only correction under the current tag. All seven Deployments are healthy;
all 36 non-hook resources and effective values match the expected render. Build, formatting, CSP,
CSS, role-loading and public-documentation checks pass.

The Simulator's closed pane had scrollLeft 29, shifting fixed content and the rail left while
heading-top geometry remained correct. Deep-link/focused route centering used scrollIntoView, which
could scroll the overflow-hidden shell ancestor after route data arrived. Route centering now
updates only the list owner's vertical scrollTop; the automatic shell/content clip without being
scroll containers. A temporary native probe immediately restores scrollLeft zero and the title's
visible 17..34px span inside the 51px rail. The preview remains available until refresh.

Twelve real-map focused-link cases verify closed-title containment, zero horizontal offsets,
popup/dialog ownership, responsive transitions and retained canvas/camera. Four targeted route
centering regressions plus build/format/CSP/CSS/role checks pass. Receipts are under
`/tmp/opencode/map-strip-scroll/`.

## Width-Driven Map Controls Pane

Helm 480 deploys the UI-only update under the current tag. All seven Deployments are healthy; all 36
non-hook resources and effective values match the expected render. The 449 shared-pane, Map and
application-shell component tests pass, including isolated reruns after parallel-load timeouts.
Twelve real-map automatic-pane cases, six diagnostic renderer cases and all 38 shared navigation
cases pass, with the last long-running navigation case completed in a scoped continuation. Build,
formatting, CSP, CSS, role and public-documentation checks pass.

The Map now reuses NavigationPane automatic mode with a nominal minimum canvas of 696px beside the
full 21rem pane, matching the reported 1032px portrait host. Narrow hosts reserve only the shared
strip and expose controls by a 300ms clipped hover/tap overlay, with no manual collapse/pin action
or browser-local preference changes. The rail title/chevrons reuse shared styling and center on the
existing Workout Routes legend. A hidden shared-heading sample preserves the same strip width across
different legend typography.

Portaled date/style/type controls and the Custom date range dialog retain pane ownership; outside
cursor/tap closes a preview. Width-boundary and retained-tab transitions reset temporary previews
without remounting the canvas or route list. The old narrow bottom sheet is removed. Twelve real-map
profile/theme cases verify threshold, portal/dialog interaction, retained camera/resize count and
shared strip geometry. Six diagnostic renderer cases retain selection/feedback and synchronized
visibility. Native initial geometry is captured without navigating or reloading the active tab.
Receipts are under `/tmp/opencode/map-auto-pane/`.

## Accepted Live Road Coverage Portrait Columns

Helm 479 deploys the UI-only accepted preview under the current tag. All seven Deployments are
healthy; all 36 non-hook resources and effective values match the expected render. Build,
formatting, CSP, CSS, role-loading and public-documentation checks pass.

The accepted Simulator preview is captured without rounding away its layout: Workouts control
padding is 12.287109375px at the start and 8px at the end, yielding a visible label inset of
14.28125px versus the search icon's 14.287109375px. No width-reduction padding remains. The
Road/Path/Park responsive addition is now 2.25rem, including the extra 0.25rem from live review.
Both rules are coarse-pointer portrait-only; desktop and landscape retain their prior styles. Forty
real-table cases verify matched insets, a 36px road-column delta, complete headers and aligned pins.
Twenty resize/page-size cases verify desktop restoration. Receipts are under
`/tmp/opencode/road-accepted/`.

## Portrait Road Coverage Count Width

Helm 478 deploys the UI-only adjustment under the current tag. All seven Deployments are healthy;
all 36 non-hook resources and effective values match the expected render. Build, formatting, CSP,
CSS, role-loading and public-documentation checks pass.

The Workouts count track is reduced by 0.5rem only in touch portrait. The label/arrow remain fully
visible by reducing the header-control inline inset by 0.25rem per side. The focused regression
exposed that standalone width-probe cells all appeared first-child; probes now preserve their real
column index with zero-width placeholders, preventing portrait first-column styling from changing
other header floors. Forty real-table cases verify exact count deltas and alignment, while 20 Road
Coverage resize cases preserve landscape/desktop restoration and paging. Focused main-table,
formatting/CSP/CSS/role checks pass. Receipts are under `/tmp/opencode/road-count-portrait/`.

## Road Coverage Caption Reservation

Helm 477 deploys this UI-only correction, retaining the portrait width increase from Helm 476 and
the authorized public domains. All seven Deployments are healthy; all 36 non-hook resources and
effective values match the expected render. Build, formatting, CSP, CSS, role-loading and public
documentation checks pass.

The shared pager already uses 16px slot-to-button gaps and tabular-digit width samples. Road
Coverage could keep its 50,000-record loading reservation after early interaction, so a later
587-page label could occupy a slot sized for 2,000 pages and appear over-padded. Once entities load,
the dialog now uses the displayed total for caption sizing; loading-row capacity remains separate.
Eighteen pager/deferred-loading tests pass. The browser fixture verifies first/last-page slot
stability, equal label widths across Workout log/Task History/dialog footers, and exact shared side
gaps for 1/12/587/2000-page totals in both themes at four widths. Receipts are under
`/tmp/opencode/pagination-caption/`.

## Portrait Road Coverage Identity Width

The Road/Path/Park column receives an additional 2rem only in coarse-pointer portrait layouts. The
shared sizing layer applies responsive additions after normal floor/preference fitting, then
computes all pin offsets from final tracks. Other columns and landscape sizing are retained. Forty
real-table cases verify complete headers, body alignment, action menus and exact 32px portrait
deltas; 20 Road Coverage resize/page-size cases verify landscape/desktop restoration. Receipts are
under `/tmp/opencode/road-portrait-width/`.

## Shared 19px Large Report Heading Gap

Helm 475 deploys the UI update and explicitly authorized local browser-domain routing/sign-in
values. The initial values-drift guard blocked unrelated configuration changes until the owner
confirmed them; the final rollout preserves that authorization. All seven Deployments are healthy,
and all 36 non-hook resources/values match. Both public domains return HTTP 200 with verified TLS;
six published iPad/desktop cases pass on the new browser domain.

The accepted live debugger experiment is made permanent as `--report-heading-gap: 19px`. Both
Consistency/New Coverage panes and only the active Storage Usage/Applied Chart Values admin panes
opt into `.stats-report--titled` for their top inset; `.stats-heading` owns the bottom gap. Hidden
retained Storage content cannot move the Regions/table-caption top inset. Other title styles and
internal section gaps retain their existing spacing. Ninety Stats/admin component tests and
portrait/desktop navigation geometry pass in both themes. Receipts are under
`/tmp/opencode/report-heading-gap/`.

## Next Run Frame Offset And Automated Width

Helm 474 deploys the UI-only adjustment under the current tag. All seven Deployments are healthy;
all 36 non-hook resources and effective values match the expected render. PST 12-hour browser cases
assert the scoped frame transform and unchanged Summary/internal lettering in both themes.

The Next run badge's outer box was mathematically centered with the time line in Safari, while its
shared internal lettering had the existing 1px text offset. The owner clarifies that the rounded
frame, not the lettering alone, needs a 1px upward shift. Only `.next-run-time > .timezone-badge` is
translated; shared lettering and Summary badges retain their original positions. Automated sync uses
the newly selected fixed width of 496px. PST 12-hour portrait/landscape and desktop checks assert
the frame shift, unchanged internal text offset, unchanged Summary badge placement and exact panel
width. Receipts are under `/tmp/opencode/pst-frame/`.

## Intrinsically Sized Stacked Scope Frames

Helm 473 deploys the UI-only adjustment under the current tag. All seven Deployments are healthy;
all 36 non-hook resources and effective values match the expected render. Build, formatting, CSP,
CSS, role-loading and public-documentation checks pass.

Stacked Scope frames now reuse the Sources-style intrinsic sizing rule: half-form minimum,
fit-content growth to the widest one-line subtext and full-form maximum. Both frames share one width
without altering paired dates or the selected 500px Automated width. The native portrait probe grows
both frames from 211px to 259.578125px and reduces both subtexts from two 16px lines to one; styles
are removed after measurement. Portrait/landscape and desktop checks verify width, subtext height,
equal frames and unaffected radio/date arrangements in both themes. Receipts are under
`/tmp/opencode/scope-intrinsic/`.

## Explicit Automated Sync Width

Helm 472 deploys the UI-only correction under the current tag. All seven Deployments are healthy;
all 36 non-hook resources and effective values match the expected render. Build, formatting, CSP,
CSS, role-loading and public-documentation checks pass.

The old 1.35:0.85 grid had a 20rem minimum rather than a fixed Automated width. After reviewing the
actual archived widths, the owner explicitly selects 500px as the fixed track. The shared Data Sync
width token applies it to side-by-side layouts; normal two-column metadata remains. Native portrait
probe measurements are Manual 484px / Automated 500px, with the original workspace restored after
inspection. Portrait Scope choices retain half-form widths and paired dates, and desktop/landscape
Scope stays side-by-side. Browser cases verify the selected width in both orientations/themes and
desktop. Receipts are under `/tmp/opencode/automated-500/`.

## Sync Width Correction And Shared Viewport Bounds

Helm 471 deploys the UI-only correction under the current tag. All seven Deployments are healthy;
all 36 non-hook resources and effective values match the expected render. All 30 candidate tablet
cases, 123 focused Summary/dialog tests, 72-type breakout pixel/keyboard/touch cases and targeted
progress-dialog geometry pass. Build, formatting, CSP, CSS, role and public-documentation checks
pass.

The Simulator confirmed the prior portrait change incorrectly forced Automated sync to 240px with
single-column fields and full-width stacked Scope choices. Side-by-side layouts now reserve its
20rem preferred track and retain normal metadata columns. In the reported portrait frame, Manual
sync is 664px, Automated sync is 320px, and stacked Scope choices are 301px, exactly matching Start
date. Desktop/landscape Scope choices remain side-by-side. Temporary native probe styles are removed
and the active workspace is restored after inspection.

Shared dialog positioning now publishes visual-viewport height minus 32px and centers within its
offset, preserving 16px top/bottom margins during constrained display and entry motion. Compact,
Preferences, boundary and other modal caps consume this limit. Range totals expanded panels are
independently capped above the same 16px bottom margin; only the breakout list scrolls. Mouse/Shift,
keyboard and touch ownership plus the stationary original cards remain. The 72-type browser fixture
verifies keyboard End and native touch panning without moving the card/page. Dialog/Summary focused
tests and responsive browser checks pass. Receipts are under `/tmp/opencode/viewport-bounds/`.

## Storage, Regions, Preferences And New Coverage Sizing

Helm 470 deploys the combined UI-only follow-up under the current tag. All seven Deployments are
healthy; all 36 non-hook resources and effective values match the expected render. All 30 candidate
tablet/desktop cases pass. Region sizing/pinning checks, storage stacked/side-by-side geometry,
owner/admin Preferences checks and application-shell regressions pass; stale diagnostics-heading and
query-suffix expectations in one shell test are updated to the already-deployed contract. Build,
formatting, CSP, CSS, role-loading and public-documentation checks pass.

The same follow-up preserves Manual sync's usable portrait width by assigning the narrowed Automated
sync panel a 15rem column. Only narrow touch portrait stacks Scope radios with the standard 8px
label/frame gap; desktop and landscape keep two radio columns. The bounded Start/End date controls
remain side-by-side. Automated metadata stacks rather than forcing Manual frames to shrink. Owner
Preferences and administrator-exclusion tests pass, along with real portrait, landscape and desktop
draft/geometry checks.

Stacked Storage Usage now has equal inset-sized gaps above and below the centered pie/legend group,
with unused X-axis line-box height removed only when stacked. Side-by-side axis height and placement
are unchanged. The earlier Regions code diff identified Name/Status width transfers that were lost
to a universal 13rem pin: preferred desktop frames restore that formula while constrained layouts
keep the portrait Name width. Shared sizing accepts a responsive fixed-track policy while retaining
readable floors and cumulative pin offsets. Wide browser fixtures measure Name around 311px and
Status around 125px with the desktop scrollbar inset, versus the constrained 208px Name.

Ordinary user Preferences in coarse-pointer tablet portrait now measures its content to the
English-label checkbox boundary instead of stopping at the former height cap. The true viewport
still limits short screens; administrators and nonportrait layouts retain their prior sizing. New
Coverage now uses a fixed 45rem preferred frame and heading, clamped to available pane width, rather
than halving each viewport. Focus/drafts/scroll and actual font loading remain observed. Focused
tests and real-browser responsive geometry cover the four changes. Receipts are under
`/tmp/opencode/responsive-followups/` and `/tmp/opencode/storage-region-sizing/`.

## Shared Horizontal Content Inset

Helm 469 deploys the UI-only update under the current tag. All seven Deployments are healthy; all 36
non-hook resources and effective values match the expected render. The main-table sizing matrix, 38
navigation cases, 40 table-pinning cases and 12 aggregate outline pixel cases pass. Long-running
browser matrices are completed in scoped continuations after harness timeouts; formatting, CSP, CSS,
role-loading and documentation checks pass.

Non-Map content now uses one 16px safe-area-aware horizontal inset across Summary, Stats, Data Sync
and every administrator report/table/settings pane. Summary's legacy width-reference token aliases
the shared value rather than returning to 32/48px at larger breakpoints. Existing preferred width
caps and page-centering remain; Map styling and internal panel/dialog insets are retained. Each
previously full-width 20px-inset frame gains 8px of usable width. Table pin/header-body alignment
checks and navigation width/centering checks use the new 32px total inset. Receipts are under
`/tmp/opencode/content-insets/`.

## Next Run Time And Zone Grouping

Helm 468 deploys the UI-only correction under the current tag. All seven Deployments are healthy;
all 36 non-hook resources and effective values match the expected render.

The zone badge now follows the time/AM-PM text in a single inline-flex group. That group wraps
together after the date, rather than keeping the badge beside the date's first line. The prior 2px
translation is removed; the badge uses its natural vertical centering beside the time. Separate
date/time formatting preserves date order, 12/24-hour preferences and explicit UTC fallback for
unavailable zones. Five focused formatter cases and PST 12-hour portrait/landscape browser cases
pass in both themes, including a second-line 6:00 PM/PST group in portrait. Receipts are under
`/tmp/opencode/next-run-inline/`.

## Next Run Time-Zone Alignment

Helm 467 deploys the UI-only adjustment under the current tag. All seven Deployments are healthy;
all 36 non-hook resources and effective values match the expected render.

Next run now uses a non-wrapping flex row with a shrinkable date/time item and a non-shrinking zone
badge aligned to its first line. The badge is shifted up exactly 2px. Native Safari showed the zone
at 324.4375px below a two-line date block; the candidate puts it at 270.4375px beside the date's
272.4375px first-line top while retaining the field's right boundary. The temporary style is removed
after inspection. Published-app fixtures now include a scheduled instant and assert the alignment
and field containment. Both themes/orientations and build/CSP/CSS/role checks pass. Receipts are
under `/tmp/opencode/next-run-zone/`.

## Badge Placement Follow-Up

Helm 466 deploys the UI-only correction under the current tag. All seven Deployments are healthy;
all 36 non-hook resources and effective values match the expected render. Build, formatting, CSP,
CSS, role-loading and public-documentation checks pass.

Shared badge centering had displaced Automated sync and Run detail header pills downward beside
their kicker/title blocks. Sync-card headers now explicitly top-align their badge at the panel
inset. Freshness heading rows center their name and Stale pill together, retaining equal standard
top/bottom badge gaps and normal unbadged name positioning. The shared component continues to own
intrinsic non-stretching dimensions and semantic colors. Native Safari probes confirm the header
tops return to 113px / 662.25px in the reported layout; injected styles are removed after
inspection. Real-browser placement assertions pass in both themes alongside all 64 shared badge
cases. Receipts are under `/tmp/opencode/badge-position/`.

## Data Sync Width And Single-Line Badges

Helm 465 deploys the UI-only update under the current tag. All seven Deployments are healthy; all 36
non-hook resources and effective values match the expected render. Build, formatting, CSP,
dialog/map CSS, role-loading and public-documentation checks pass.

All status pills now use shared StatusBadge: the job-state wrapper, automated schedule state and
Stale. Common layout owns nowrap sizing, centering and no flex growth; two densities preserve their
established dimensions and eight semantic tones preserve existing colors. Feature-local pill
geometry and palette duplication is removed, and forced-colors styling is centralized. All 274
component tests and 64 real-browser flex/grid palette/size/theme checks pass.

Data Sync's operational, detail and history widths were all 936px in the reported 1032px portrait
viewport because of 48px page insets. Standard 20px safe-area-aware insets now make those sections
992px wide before their 90rem preferred cap. Existing internal Manual/Automated layout behavior is
retained. The Stale badge was stretched to 40px by its flex row's wrapped source name; shared
schedule/Stale badge styling now keeps a 25px single-line intrinsic height and centers it without
growth. A temporary Safari probe verifies both changes and restores the active workspace.

All 265 Data Sync component tests pass. The browser fixture now has a long stale source name and
asserts full/preferred section widths plus single-line intrinsic badge dimensions, alongside the
existing source-frame and Scope-radio contracts. Receipts are under
`/tmp/opencode/data-sync-width/`.

## Aggregate Outline Stacking Regression

Helm 464 deploys the UI-only correction under the current tag. All seven Deployments are healthy;
all 36 non-hook resources and effective values match the expected render. The 40 five-table pinning
checks, 12 aggregate border pixel cases and build/CSP/CSS/role/documentation checks pass.

The expanded outer aggregate outlines shared their x coordinates with the full-width Workout log
frame. Its raised sticky/outline layers could paint over the Workouts left border and Energy right
border, rather than an overflow container actually reducing their width. TableViewport now creates
an isolated internal stacking context, and the aggregate section owns a foreground context above the
log. A controlled old-state pixel regression fails; all 12 fixed outer-border cases pass across
portrait, landscape, desktop and both themes. The unchanged pinned-column and aggregate interaction
checks remain part of verification. Receipts are under `/tmp/opencode/aggregate-outline/`.

## Shared Column Pinning And Readable Widths

Helm 463 deploys the UI-only update under the current tag. All seven Deployments are healthy; all 36
non-hook resources and effective values match the expected render. The application catalog,
production matching and the held Coverage admission profile are retained. Build, formatting, CSP,
CSS, role-loading and public-documentation checks pass.

DataTable now owns measured header/content floors and optional left/right pinned groups with
cumulative offsets shared by headers and body cells. No label can be reduced below its full name,
reserved sort arrows and standard padding. Opaque pinned normal/hover surfaces mask scrolling middle
cells without vertical separators or shadows. Focus scroll padding, font/resize updates, pooled rows
and portal row actions remain integrated with the existing table scrollport.

Users pins Username left and Status/actions right; Regions pins its consistent 13rem Name left and
Status/actions right; Announcements pins Created left and Status/actions right; Workout log pins
enabled Date/Type left and actions right; Road Coverage pins its first three identity columns left.
Displayed values establish floors except Audience and the deliberately fixed region Name. The old
competing region Name and road-column compression hooks are removed. Summary now uses standard 20px
safe-area-aware inline insets rather than 48px at the reported portrait width.

The five-table browser fixture passes intermediate/extreme scroll alignment, header completeness,
value clipping and action-menu checks in portrait, landscape and desktop themes. A restored native
Safari geometry probe independently confirms aligned two-left/one-right header/body pins. Shared
helper/component tests and the full main-table page-size/row-height matrix pass; the existing Road
Coverage resize test passes with desktop restoration and 10/50/100-record pages. Receipts are under
`/tmp/opencode/table-pinning/`.

## Portrait Table Width And Centered Stacked Storage

Helm 462 deploys the UI-only follow-up under the current tag. All seven Deployments are healthy; all
36 non-hook resources and effective values match the expected render. Build, formatting, CSP,
dialog/map CSS, role-loading and public-documentation checks pass.

The Users frame at 1032px portrait was limited to 748.8px despite 941px of padded pane space. The
shared narrow rule was multiplying the current viewport-derived width by 80% before applying the
64rem Users cap. It now clamps the preferred width directly to available space. A temporary native
Safari style probe confirms a 941px frame with no unnecessary table scrolling and preserved
focus/scroll; the active workspace is restored without reload. Announcements and other table
compositions retain their own preferred maxima and column-scroll behavior.

Stacked Storage Usage keeps its bar at full width and centers the combined pie/legend group.
Side-by-side layout keeps its existing right alignment. The 60 typography/width cases include 360
sizing checks, and all 38 navigation cases pass with real storage/chart geometry in both themes. The
owner's iPad Pro 13-inch Simulator approval covers both role workspaces; broader M11 qualification
remains in progress. Receipts are under `/tmp/opencode/portrait-table-width/`.

## Diagnostic Selection Notice And Bold ID

Helm 461 deploys the UI-only update under the current tag. All seven Deployments are healthy, and
all 36 non-hook resources and effective values match the expected render. Receipts are under
`/tmp/opencode/diagnostic-notice/`.

The unselected review notice now uses the shared CircledIcon question variant and reads
`Select a traversal on the map to see details and give feedback.` Its flex row centers icon and
text; removing the old paragraph margin restores equal 12px clearance above/below whichever is
taller. The orange ID copy action now uses weight 700. Six real-map viewport/theme cases verify the
normal notice and a taller-icon variant, bold copy styling and all existing layout contracts. The
focused copy/review component regression and build/CSP/CSS/role checks pass.

## Diagnostic Copy Link And Long Tag Containment

The segment ID now uses the shared orange TextAction with a styled `Copy segment ID` tooltip and the
`OSM segment ID` label. The standalone copy icon and Copied state are removed; successful copy
retains canvas focus return. Long tag values no longer establish an intrinsic grid minimum: details
use a `minmax(0, 1fr)` track, the tag group clips to its content bounds, and an oversized pair takes
its own line with its value ellipsized. Both feedback sets use the same bounded width and three
equal columns. Existing spacing, wrapping separators and synchronized fades are retained.

The `workouts:residential_*` keys originate in the importer residential-context classifier. They
describe public-source shared-access classification, inferred home units and supporting OSM
building-way/relation references; no private route contributes to those annotations. The long JSON
example is now part of the browser fixture so its value cannot widen tags or feedback controls.

Helm 460 deploys the UI-only follow-up under the current tag. All seven Deployments are healthy, and
all 36 non-hook resources and values match the expected render. The 321 focused component tests and
six actual MapLibre viewport/theme cases pass, including full-key preservation, isolated ellipsized
value rows, symmetric clipping, matching button-set widths and stable copy behavior. Formatting,
CSP, dialog/map CSS, role-loading and documentation checks pass. Receipts are under
`/tmp/opencode/diagnostic-overflow/`.

## Owner Diagnostic Details And Tags

The diagnostic card now uses `Owner diagnostic | vNN` as its sole heading. Summary fields use pipe
separators and primary-foreground distance/class/direction values. The OSM segment ID alone is
emphasized. Standard 12px gaps are equal above and below count cards and between the summary, tag
block, segment line and Expected result. The copy control stays centered on the segment line without
increasing its text-row height.

Public tags come from the canonical clipping query in the same frozen snapshot, for chosen and
rejected evidence alike. The API adds an optional string map without changing stored diagnostic
records or the application schema. The tag block sorts keys alphabetically, preserves whole
key/value groups, and suppresses separators at each responsive line start. Normal line height keeps
wrapped rows compact; long individual pairs can scroll without splitting. Real read-only OSM query
verification, the full Go suite, 321 focused UI tests and six real-map layout/theme cases pass. Both
original and narrowed tag widths retain correct separators and equal measured spacing.

Helm 459 deploys the API/UI slice under the current image tag. All seven Deployments are healthy;
all 36 non-hook resources and values match the expected render. The catalog, production matching and
the held Coverage admission profile are retained. Formatting, CSP, CSS, role-loading and public
documentation checks pass. Operational receipts are under `/tmp/opencode/diagnostic-tags/`.

## Rejected Diagnostic Proximity And Fade

The follow-up uses pure red `#FF0000` at 75% opacity and the existing 400ms raw-route transition for
rejected paint and its gray highlight. Hit targets and lookup are disabled immediately; outgoing
highlight geometry remains solely to finish the fade. Separate constant-opacity layers preserve
actual MapLibre interpolation instead of relying on nontransitioning data-driven opacity changes.

The reported long sidewalks are genuine imported source geometry, not a merge of different OSM ways.
The prior diagnostic collector expanded every considered ID to its entire canonical line. The
correction clips against the actual observation search areas, merges only overlapping nearby
intervals, and retrieves each disjoint canonical portion from the same snapshot. Production
selection, original segment IDs and selected-evidence counters remain unchanged. Source geometry and
synthetic public-point PostGIS verification are retained in ignored operational receipts; private
workout coordinates are not used for that verification.

Helm 458 deploys API/UI images under the current tag with the current catalog and held Coverage
admission profile retained. All seven Deployments are healthy and all 36 non-hook resources/values
match the expected render. The full Go suite and 324 focused map component tests pass. Six real
MapLibre viewport/theme cases record matching normalized raw/red/gray opacity throughout fade-out
and fade-in. The independent read-only PostGIS check confirms every retained portion of the three
reported public geometries lies within the synthetic nearby search buffers; separated contacts do
not acquire connecting geometry. Build, formatting, CSP, CSS, role and documentation checks pass.
Receipts are under `/tmp/opencode/diagnostic-proximity/`. Existing reviews need Rerun to obtain
nearby-only geometry.

## Safari Calendar Edge Clearance

The Manual sync calendar flip is reproduced in Safari at scroll zero: the keyboard accessory reduces
the visual viewport from 946px to 875px without changing the field's position. The calendar is
364.5625px high and would end at about 865.3px, inside the visible viewport but 2.3px inside the
former 12px collision margin. Radix therefore flips it above the field. The shared DateInput changes
only its edge clearance to 8px; its below-field preference, 12px gap, end alignment and
true-collision fallback remain. The original Safari focus/scroll and empty date drafts are restored
after inspection. A controlled 12px baseline fails the accessory-resize regression, all eight
corrected browser cases pass, and 292 DateInput/Data Sync/custom-range/Preferences tests pass.

Helm 457 deploys the UI-only fix under the current `dev-20261210` tag. All seven Deployments are
healthy; all 36 non-hook resources and effective values match the expected render. Build,
formatting, CSP, dialog/map CSS, role-loading and public-documentation checks pass. Receipts are
under `/tmp/opencode/date-calendar-viewport/`.

## Table Readability And Diagnostic Review Follow-Up

Helm 454 delivers the initial UI changes before diagnostic implementation: touch-capable data tables
use body/heading weights 450/750 with the existing palette, Users caps at 64rem, and page buttons
suppress selection/callouts while their caption stays selectable. The 20 typography cases, 38
navigation/table cases, 76 focused component tests and six published application cases pass. An
isolated Safari probe verifies both themes, unchanged full-opacity colors, the 1,024px Users width
and button/caption selection styles without reloading the active workspace.

Diagnostic rejected review adds a separate red layer below chosen evidence, theme-adjusted gray
highlighting, stable review ordinals and state-dependent feedback availability. Space retains the
raw-route-only behavior; Shift+Space also hides rejected geometry/highlights/hit targets and blocks
their hover/click lookup until restored. The same-run candidate observer preserves memoized grouped
queries and production selection; chosen counters remain unchanged. Six actual MapLibre browser
cases verify render ordering, opacity, both shortcut states and hidden-feature picking in both
themes. The 326 focused UI tests and full Go suite pass. Native PostgreSQL verifies bounds, owner
feedback and cross-account isolation. A populated migration rehearsal under the non-superuser
migration login preserves the old ledger prefix and object privileges. The live migration retains
199,226 diagnostic evidence records and preserves the minimum-runtime/baseline contract. Rejected
evidence is now folded into canonical migration 013, with final schema 33 / minimum 32 /
baseline 27.

Helm 455 deploys the API/UI slice. Its verification exposed the existing workers' exact-version
readiness pin: minimum runtime alone does not permit mismatched catalog versions. Helm 456 refreshes
the worker/controller and future OSM executor images for the adopted catalog, retaining the held
Coverage admission profile and production matcher v85. All seven Deployments are healthy, all 36
non-hook resources and values match the expected render, and six published iPad/desktop application
cases pass. The current Harbor tag remains `dev-20261210` for all four application images. Final
receipts are under `/tmp/opencode/coverage-rejected/`; the owned PostgreSQL fixture is removed.

## Milestone 11 Tablet Foundation

The [tablet acceptance matrix](tablet-ui-acceptance.md) includes all six owner-requested iPad sizes
at DPR 2 in portrait/landscape and both themes. The older 768 × 1024 iPad and desktop regressions
bring the initial Chromium run to 30 cases and 150 passing check groups. The runner uses synthetic
API responses, blocks application mutations, checks viewport expansion as well as overflow and
retains screenshots and structured receipts under `/tmp/opencode/m11-tablet-candidate/`.

The initial slice fixes hidden primary tabs at the Mini's 744px portrait width and unwanted sign-in
scaling at 768px. Shared navigation remains touch-reachable, labels stay on one line, narrow tablet
headers use the existing compact account treatment and desktop account names remain visible. The
existing sign-in composition now fits its viewport rather than forcing a 784px layout width.

Preferences drafts and actual field focus survive viewport rotation, Cancel returns focus to the
active workspace and Summary/Stats/Data Sync navigation preserves Summary DOM and Month selection.
Mini Summary captures were reviewed in both themes and the corrected older-iPad sign-in capture
retains readable controls within the viewport. Detailed Map, populated task, report/detail and
administrator journeys remain pending, along with Safari, physical-device keyboard/zoom/safe-area
and accessibility qualification. M11 remains in progress.

Helm 424 deploys the UI image
`sha256:124a5af31508b021f9e7f7f0dd21a3f72afd188f8204f2c2f7e4d1c2e4ad89f5` under the existing
`dev-20261201` tag. All 30 published-asset matrix cases pass, as do ten published role-loading
journeys and 184 focused authentication/shell/Preferences/administrator component tests. Build, CSP,
dialog spacing and role-boundary checks pass. All seven Deployments are healthy; all 36 non-hook
resources and effective Helm values match the expected render. Publication and rollout receipts are
under `/tmp/opencode/m11-tablet/`; published browser receipts are under
`/tmp/opencode/m11-tablet-published/` and `/tmp/opencode/m11-tablet-role-loading/`.

## Milestone 11 Touch And Source Follow-Up

Helm 425 adds aggregate touch gestures, intrinsic Manual sync source widths and the requested
two-line Storage usage role-unavailable copy. Helm 426 applies the owner's overlay correction: touch
previews overlap the Workout log like desktop previews rather than moving it. Tapping the same card
closes it; tapping another transfers the single open preview. A 500 ms hold switches totals/averages
once without a second toggle or dismissal on release. Mouse/Shift/keyboard behavior is retained.
Separators now appear only between workout-type rows, with no divider after the last type and with
the panel's outer border retained.

Source frames share one intrinsic width with the existing half-width minimum, growing only as far as
the widest type/status subtext requires and staying within the panel. Long names and additional
failure details wrap without expanding the common width. Scope radio frames retain their previous
sizing. The Storage usage notice reads:

```text
The PostgreSQL primary role is unavailable or ambiguous.
Available storage measurements are independently shown.
```

All 30 final candidate and published matrix cases pass, including overlay positioning without
Workout log movement, source alignment and subtext fitting, same/different-card gestures, release
suppression and row border checks. The component checks pass for 116 Summary, 123 application and 14
Storage usage tests. Final published runs use local Chromium after the remote browser endpoint
became unavailable, with temporary downloaded shared libraries and an explicitly recorded test-only
TLS-error bypass because that browser lacked the deployment CA. These are UI checks, not TLS
qualification.

Simulator Safari was attached through `ios-webkit`; after the owner-approved reload and sign-in, its
actual viewport was 1376 × 946 CSS pixels at DPR 2 and scale 1. Sources subtext occupied one line
and the source frame retained its Scope-frame minimum. Final overlay/divider verification in Safari
remains pending: the debug connection stalled and the proxy is unavailable again. Simulator DOM
event dispatch must not be described as native touch input or physical-device qualification.

The final UI digest is `sha256:b5a563e5d1398f3c9eb6b9ac827adf7cb07dfec6bdd517a446fc53af1efa6a19`
under the existing `dev-20261201` tag. All seven Deployments are healthy, all 36 non-hook resources
and effective values match the expected render, and the other image pins, matcher v85 and one
Coverage worker remain unchanged. Receipts are under `/tmp/opencode/m11-aggregate-overlay/`,
`/tmp/opencode/m11-aggregate-overlay-candidate/` and
`/tmp/opencode/m11-aggregate-overlay-published/`. The owner's Oregon build 156 log inspection is
preserved separately in ignored internal notes; it did not alter the promoted region or run manual
statistics maintenance.

## Single-Source Sync Panel Alignment

The owner's live comparison found Manual/Automated heights of 396.97px/397.22px in Chromium at 1920
× 1080 and 401.38px/408.22px in Simulator Safari at 1376 × 946, DPR 2, scale 1. Different normal
line-height metrics accumulated across headings and definition lists; padding matched, and the
grid's start alignment left heights independent. The conditional two-column stretch fixes frame
alignment with one source and New data only selected, without fixed heights or changes to
multi-source/date-range layouts. A temporary Safari probe measured both at 408.22px and restored the
original styles; published Chromium measured both at 397.22px at both widths and verified toggling
Specific date range off/on restores the appropriate alignment.

Helm 427 deploys UI digest
`sha256:fc8f8530f95eaef5f481a03cadeee9aa506b2dc214128bc7339dc5834fe21adc`. All seven Deployments are
healthy, and all 36 non-hook resources/effective values match. Build, CSP and Data Sync CSS checks
pass. Private layout, build and rollout receipts are under `/tmp/opencode/m11-panel-heights/`.

The owner refined the common-case contract: put the balancing space above Start sync, and normalize
Safari typography to Chromium. Helm 428 retains the form grid, grows its last row and bottom-aligns
the button. Explicit shared line heights and block-level flex schedule labels remove browser normal
line-height and inline-baseline differences. Published Chromium at 1920 × 1080 and 1376 × 946, and a
temporary Simulator Safari style probe, measure both panels at 391.4375px, with a 21.65625px gap
above Start sync and the same 21px bottom inset. Date-range switching restores independent sizing;
the full 30-case candidate tablet/desktop matrix passes. The UI digest is
`sha256:85fd31e943a63f6c5ad1f6b258d33ffbf9770b3208d5498724429dd085a7b8f1`; all seven Deployments and
36 rendered resources/effective values verify. Receipts are under `/tmp/opencode/m11-panel-fonts/`.
No fixed panel height or Safari-specific offset is used.

## Visible Main-Table Paging, Restored History And Full Rebuild

Summary, Regions and Announcements opt into shared page-table fitting. The internal table is bounded
by the current scroll owner's visible height after reserving the real footer, its bottom insets and
the surrounding content chrome. The visible ceiling is 25 full rows, or the smaller preferred page
size; preferences 50/75/100 still fetch and retain their entire pages. Main tables shrink by the
needed pixel amount rather than dialog-style row increments. Sticky headers keep the ceiling
consistent while scrolling. Busy replacement minimum heights obey the same limit, and cosmetic
pixel-snap offsets do not consume footer flow space. Header/search/footer wrapping, resizing and
navigation-width changes refit the same mounted scrollport. Dialog sizing and the approved exact
8.875px empty progress allowance remain intact.

The catalog API previously selected only the newest request, then discarded its overlay when
cleared, losing View job progress despite a restored Ready baseline. An uncleared canceled/failed
job still owns progress. After Clear, the reader now selects successful promoted history matching
the displayed catalog build, or successful deletion history for an Available baseline. Unrelated
generations and older stopped overlays cannot supply the restored link. Run details, clear audit
events and finalization guards remain preserved. This is a read projection change without a
production schema adoption or migration.

The main-table browser checks cover all five page sizes across the full tablet/reference matrix, the
current Safari-sized view and 500px–2200px desktop heights: 560 table/page-size checks across 38
viewport/theme combinations, plus navigation and in-flight resize checks. Mini portrait retains its
existing card composition. All 38 combined navigation/report cases, 281 focused UI tests and 30
candidate plus 30 published application cases pass. Full `go test ./...`, including Helm tests,
passes. An owned PostgreSQL 18 fixture verifies uncleared cancellation, Ready/Available restoration,
wrong-generation exclusion, retained details/audit and required-finalization protection; its pod and
local forward are removed. Build, formatting, CSP, dialog/map CSS, role-loading, Helm lint/render
and documentation/privacy checks pass.

A read-only GET through the existing Safari administrator session confirms Nevada is Ready with
local generation 3/build 157 and the progress target is its successful build 157 request. The newer
cleared cancellation remains in history. The active page was not navigated or reloaded; its older
loaded UI bundle still needs a user refresh for the new main-table sizing.

All four application images were rebuilt under the requested `dev-20261210` tag:

- `workouts-api`: `sha256:b51537d25f18dc2e4c9897c47696c940b7a6a6da4f5243fd4b04475ade8ae3bb`
- `workouts-worker`: `sha256:825edebdc9de8de81433df8441b39f310707161b3e08a57fb971110fcf4a4731`
- `workouts-osm`: `sha256:b2c3a507519ff953d9c489042bb371b9b1d6ea93b9d76d9c5f9a32e80cc22310`
- `workouts-ui`: `sha256:4ba8489d2a338b94fb828d0fed3b57d072d7f06467a37e3890c8cf335c999e66`

Helm 453 deploys those references, with all seven Deployments healthy and every service pod
replaced. Tiles was explicitly refreshed with its pinned upstream engine; telemetry sidecars keep
their pinned upstream image. Effective values and 36 non-hook resources match the expected render.
The held Coverage readiness/admission profile was checked against the live database before the
snapshot build; matcher v85, one Coverage replica and existing runtime/schema contracts are
retained. Production migration/bootstrap hooks were not run.

After successful rollout and active-image checks, Harbor cleanup removed 77 superseded artifacts:
API 13, worker 12, OSM 8 and UI 44. Each application repository now contains exactly one artifact,
tagged only `dev-20261210`, matching its deployed or future-job digest. No unrelated repositories
were changed. Build, native verification, rollout, live Nevada and before/after cleanup receipts are
under `/tmp/opencode/dec10-release/`. M11 remains in progress.

## Exact Legacy Empty Progress Allowance

The quarter-row approximation in Helm 451 was not the original allowance. The archived pre-fit
desktop implementation and stylesheet were rendered alongside the corrected component with the same
fonts, running/completed histories and DPR 1/2. The legacy allowance is exactly 8.875 CSS pixels:
frame 734.875px and dialog 897.875px for the unconstrained desktop reference. The corrected layout
matches those dimensions exactly at both densities, rather than rounding to 8.5px or 9px.

Region progress now passes that measured pixel allowance explicitly to `TableViewport`. It is not a
row fraction and receives no device-pixel rounding. The existing whole-row fit reserves it on
desktop and tablet whenever more tasks remain. At Home, only the next row's empty top padding is
visible; its icon and text stay out of view. Compact histories still have no unnecessary extra slot,
and the separate 20px outside bottom margin remains unchanged.

Eight archived/current reference renders pass, including four exact geometry matches. Status-icon
and task-text preview crops are byte-identical between old and corrected layouts at DPR 1/2, with
zero visible foreground pixels. All 38 combined browser cases pass with processing, failure,
completed and compact histories. Permanent pixel checks cover visible status/step/task/batch/time
content in the Home preview band; exact painted height, not only a CSS variable, must match the
legacy allowance. Focused suites pass 136 tests, and six published Pro 13/desktop smoke cases pass
in both themes. Build, formatting, CSP, dialog/map CSS, role-loading and documentation/privacy
checks pass. The active Safari page was not navigated or reloaded.

Helm 452 deploys UI digest `sha256:6e7ab1d2dfafd4150231303dd986083208110af364aee914350f98b3137a66d7`
under the retained `dev-20261201` tag. All seven Deployments are healthy, with 36 non-hook resources
and effective values matching the expected render. Receipts are under
`/tmp/opencode/m11-progress-exact/`, including the archived/current comparison and cropped-pixel
evidence. M11 remains in progress.

## Restore The Progress Partial-Row Preview

The whole-row fitting change in Helm 450 removed the requested partial-row preview on desktop as
well as tablet. Region progress now explicitly reserves a quarter-row preview inside its scrollport
whenever more tasks remain, rounding the height to a device pixel. This allowance is separate from
the unchanged 20px outside bottom margin and is reserved before choosing how many complete rows fit.
Desktop shows up to 20 complete rows plus the preview; constrained tablets use the largest fitting
complete-row count plus the same preview. Histories that fit entirely retain their compact height
without an empty preview slot.

All 38 combined browser cases pass with explicit assertions for preview height, partially visible
row count and complete-row count at both Home and End. Desktop profiles are included rather than
checking only the iPad layout. Processing/failure histories retain the preview, while three-task
histories have none. Focused suites pass 136 tests: Regions 116, progress follow 12 and table-layout
helpers 8. Six published Pro 13/desktop smoke cases pass in both themes. Build, formatting, CSP,
dialog/map CSS, role-loading and documentation/privacy checks pass.

A removed offscreen Safari reconstruction with published styles and the recorded native geometry
confirms 19 complete rows plus 9px of task 20 at a 946px viewport height, and 20 complete rows plus
9px of task 21 at 1000px. Frame/dialog heights are respectively 721px/889px and 756px/924px, with
the outside bottom gap still 20px in both themes. This is reconstructed native layout evidence;
functional interaction checks use Chromium. The active Safari page was not reloaded or navigated.

Helm 451 deploys UI digest `sha256:5069d61c61ef187db67949c3c271c0c39562bfe2a113f1efd3a1b9ab1695deb3`
under the retained `dev-20261201` tag. All seven Deployments are healthy, with 36 non-hook resources
and effective values matching the expected render. Receipts are under
`/tmp/opencode/m11-progress-preview/`. M11 remains in progress.

## Whole-Row Region Progress Dialogs

Region progress opts into shared `TableViewport` whole-row fitting. It measures the dialog's
resolved height cap, actual title/status/error siblings, sticky header, borders, frame insets and
horizontal scrollbar. Real data rows replace the sample once loaded, avoiding baseline differences
between engines. The largest fitting integer count up to 20 sets the reservation; short histories
use their actual count. Other tables keep their established sizing unless they opt in.

The old fixed viewport-height estimate and three-pixel trim are removed. The progress frame cannot
flex-shrink between row boundaries, and its 20px bottom margin remains unchanged. Font/viewport
changes, wrapping, new failure/read-error chrome and data-table size changes recompute the fit.
Observers are bounded to the active dialog and clean up on disposal. Existing task following, manual
Home/End scrolling, focus, ten-second polling and lifecycle actions are unchanged.

All 38 combined browser cases pass with 58-task processing history, inserted failure chrome and a
three-task deletion history. Checks require complete last rows, maximal capacity, preserved bottom
spacing, horizontal-scrollbar allowance and final-task reachability through native keyboard input.
Focused suites pass 135 tests: Regions 116, progress-follow behavior 12 and table-layout helpers 7.
All 30 candidate and 30 published application regression cases pass. Build, formatting, CSP,
dialog/map CSS, role-loading and documentation/privacy checks pass. All progress data is synthetic
in browser verification; no live region lifecycle actions were requested.

The original Simulator inspection at 1376 × 946 measured a 705px frame under a fixed cap, clipping
row 19 despite unused dialog space. A removed offscreen Safari reconstruction using its recorded
88px heading, 58px status block, 43px table header and 35px rows, together with published styles and
the fit calculation, confirms 19 full rows: frame 712px, dialog 880px and bottom gap 20px. At a
1000px viewport height the same geometry fits 20 rows: frame 747px and dialog 915px, exactly one row
taller. Both themes agree. This is reconstructed native layout evidence, separate from full
physical-device qualification; the owner's active page was not reloaded, navigated or edited.

Helm 450 deploys UI digest `sha256:2fce05110ab1b9869d7284905b01a637176435f0dfbbc1f0b885c1e4d75581dc`
under the retained `dev-20261201` tag. All seven Deployments are healthy, with 36 non-hook resources
and effective values matching the expected render. Receipts are under
`/tmp/opencode/m11-progress-whole-rows/`. M11 remains in progress.

## Larger Touch Help Targets And Announcement Footer Alignment

Touch/pen value targets now extend 12px above/below/right and 4px left of visible text/icons,
clamped to the owning cell. Shared cell-level delegation finds the nearest eligible tooltip in the
touched cell, including padding outside its original inline trigger. It does not change text, row
geometry, mouse hover or keyboard actions. Other controls and cells cannot lose their taps; farther
empty space and values without help retain the default row action. One delegated listener set serves
registered table help, rather than adding listeners or geometry scans per table row. Registration
follows replaced asChild elements without losing active gestures on ordinary React updates. True
window blur cancels gestures, while ordinary focus changes between controls do not. Selection,
long-press, drag/cancellation and single-owner behavior remain intact.

Safari allocated about 169.55px to the announcement footer's nested flex group even though its two
112px controls and 20px gap needed 244px. The split Post/Send control consequently extended beyond
the dialog. The group now uses two fixed 7rem grid tracks and a nonshrinking outer allocation,
retaining the standard gap and equal Discard/split widths. Post/Send, validation/busy behavior and
the full-group-width Save as draft menu remain unchanged.

All 38 combined browser cases pass, including touch taps above/below/right of real Regions values,
neighbor/control guards, remaining row actions, text selection and all earlier navigation/Helm
checks. Each case checks create-banner, create-email and edit-banner footer geometry and draft menu
sizing after animations settle. Focused suites pass 265 tests. All 30 candidate and 30 published
application cases pass. Build, formatting, CSP, dialog/map CSS, role-loading and
documentation/privacy checks pass. Browser fixtures reject writes; no announcement was published or
sent during verification.

An offscreen candidate-style probe on a clone of the active Safari editor preserves its 832 × 599px
dialog size and confirms a 244px action group with 20px right/top/bottom insets in both themes. A
removed published-style probe using synthetic markup independently confirms the same group and
insets. It also verifies that points 6px above/below and 8px right of the text are outside the old
trigger but inside its owning cell, with text remaining selectable. These are native layout checks;
functional input uses Chromium and does not certify physical iPad selection menus. The owner's
active page was not reloaded, navigated or edited by the probes.

Helm 449 deploys UI digest `sha256:440f200f2ece492f6aceee15498c6f068bab3be4bdcd4fd19a11728e4b1040a9`
under the retained `dev-20261201` tag. All seven Deployments are healthy, with 36 non-hook resources
and effective values matching the expected render. Receipts are under
`/tmp/opencode/m11-tooltip-halo/`. M11 remains in progress.

## Shared Touch Table Help, Header Centering And Admin Insets

`Tooltip` now shares touch/pen tap-to-pin behavior across HTML table cells and semantic grid cells.
Short taps on enabled help show it immediately without firing an enclosing value button/link or the
row's default action. Tap again to dismiss, or another value to transfer the sole owner. Hit testing
uses actual text/icon geometry, so unused space inside a block-sized trigger remains row space.
Plain/disabled-help values keep their default action. Regions Name and Workouts now expose help
through touch; empty cell space, values without help and the ellipsis boundary action retain their
established purpose. Helm tooltip-bearing keys/values pin help, while empty row space and summaries
without help still toggle branches. Desktop hover and keyboard actions remain unchanged.

The shared gesture helper never prevents pointer-down/up or context-menu defaults and never clears
the user's selection. Holds, movement, cancellation and multiple pointers cannot become tooltip taps
or accidental row actions. Selection, scrolling, resizing, outside press, Escape, context loss and
hidden/recycled anchors dismiss touch-pinned help. Explicit InfoTip buttons keep their own
controlled pinning. Table header filter/sort gestures remain outside this cell-value behavior.

The header previously used space-between distribution, allowing unequal branding/profile widths to
shift the tab group. Equal flexible side tracks now surround the intrinsic tab group, with symmetric
safe-area-aware padding. Owner and administrator tabs center on the page independently of side
widths. Long side text stays bounded rather than pushing tabs; compact branding/profile breakpoints
and 44px account targets remain. The CSS guard now verifies equal tracks and symmetric safe-area
insets instead of requiring the previous literal padding declaration.

Administrator navigation used a one-pixel top-inset allowance only on table-caption pages. It now
applies uniformly to Accounts, OSM Maps, Operations and Settings, so pinned headings and collapsed
chevrons do not move between caption/non-caption reports or numeric tab changes.

All 38 combined navigation/table cases, 34 header cases and 30 candidate plus 30 published
application cases pass in light/dark themes. Header checks cover both roles and unequal short/long
branding/profile variants. Table checks cover real Regions and Helm values, direct-text taps,
no-dialog tooltip activation, selection retention, empty/no-help row actions, and a Chromium
long-press input check at 1376 × 946. Focused component/application suites pass 220 tests. Build,
formatting, CSP, dialog/map CSS, role-loading and documentation/privacy checks pass.

A removed, offscreen Simulator Safari probe uses the deployed styles without navigating or reloading
the owner's page. At 1376 × 946 in both themes, both header tab groups center at x 688. All four
admin panes report heading inset 21px and collapsed-chevron center 29.5px relative to the pane. Text
remains selectable, the actual Oregon text range is about 42.63px inside its 200px trigger, and
pinned help has zero reveal delay. This is native layout/text-geometry evidence; functional input
checks use Chromium and do not certify physical iPad selection-menu appearance.

Helm 448 deploys UI digest `sha256:5dab8e6b46eeb87ee275348abe7738748f187037b74efa72cc237f701ce58407`
under the retained `dev-20261201` tag. All seven Deployments are healthy, with 36 non-hook resources
and effective values matching the expected render. Receipts are under
`/tmp/opencode/m11-table-touch/`. M11 remains in progress.

## Desktop-Capped Reports, Helm Touch Paths And Regions Name Fitting

Storage Usage and Announcements retain their wider tablet layout but now share the desktop maximum
of 72rem, clamped to available content width. The previous unrestricted tablet expansion is removed;
desktop width rules and the compact tablet announcement tracks remain intact.

Helm previously painted touched rows through Safari's native sticky hover while its path updater
explicitly ignored touch. Row highlighting and path text now share one state. Touch/pen pointer
capture selects the owning row for leaf keys/values, branch keys and branch summaries; release keeps
the path/highlight paired, including through opening or closing the branch. Outside press,
cancellation, blur/inactive workspaces, filtered-out rows and scrolling the selected row out of view
clear both. Mouse hover remains supported. The hierarchy's 15–35-row viewport contract is unchanged.

Regions preserves its established preferred tracks and desktop allocation, but reduces only Name
when that table width exceeds the scrollport. The lower bound is 60% of the current preferred Name
width; beyond that floor, preserve scrolling rather than compress other columns. The fitting helper
preserves the combined non-Name width exactly, including the ellipsis action target, and restores
preferred sizing when space returns. Hidden workspaces cannot overwrite their measured layout with
zero-width geometry.

All 38 combined browser cases pass with real component fixtures, including trusted touch taps on
leaf keys/values, closing/opening branch keys and summaries, paired highlight/path checks,
outside/search/scroll dismissal and mouse hover. Regions cases verify the full action boundary at
the current collapsed iPad size. Focused suites pass 129 tests: Regions 115, Helm 11 and pure
fitting checks 3. Build, formatting, CSP, role-loading and documentation/privacy checks pass.
Fixture bundling now supplies the same rebuild-contract text/build metadata as Vite and omits unused
MapLibre CSS; no live lifecycle commands or private data are used.

A removed offscreen Simulator Safari probe uses deployed CSS, cloned Regions markup and the fitting
calculation at 1376 × 946 in both themes. The original table is 1390px with Name 314.586654px;
fitting gives table/scroll/client widths of 1283px and Name 207.578125px, above its 188.751993px
minimum. Every other track remains unchanged. Both capped report frames measure 1152px. This is
native layout evidence; functional touch checks use trusted Chromium input and do not imply a
physical-device gesture qualification. The active Safari page was not reloaded or navigated.

Helm 447 deploys UI digest `sha256:85d8a02d9e7ba56d1c2ad4d41d86cfbd074eecbe641d2496e30d206e974019cb`
under the retained `dev-20261201` tag. All seven Deployments are healthy, with 36 non-hook resources
and effective values matching the expected render. Receipts are under
`/tmp/opencode/m11-caps-touch-regions/`. M11 remains in progress.

## Tablet Report Widths And Helm Hierarchy Height

Storage Usage uses the full padded content width through the supported tablets' 86rem upper width,
while desktop retains its existing report-width limit. The wider chart frames let the full footnote
fit on one line in the reported landscape view with navigation collapsed. Narrower portrait or
pinned views continue wrapping normally rather than overflow or shrink the font.

Announcements uses the same full tablet width. Delivery, Frequency and Status tracks compact at that
breakpoint; Created/Expires tracks, complete sortable headings, audience truncation and the actions
target remain intact. At 1366px/1376px landscape sizes, every column fits with navigation pinned or
collapsed. A readable minimum and the established scroll fallback remain on narrower views. Desktop
track widths remain unchanged.

The Helm values body now measures the space below its report title, mode controls, release/search
toolbar, legend and fixed header. It fills that space within 15–35 standard 34px rows, retaining the
existing body clipping margins and bottom report inset. Font/wrapping changes, viewport resizing and
tab return update the measurement without resetting hierarchy expansion or scroll. Including outer
scroll position prevents the table growing as the page scrolls. The retained Helm workspace uses
automatic height rather than reserving another full page below the title. When 15 rows fit, internal
hierarchy scrolling reaches the final row without a second page scroll; shorter windows honor the
minimum and allow ordinary outer scrolling.

All 38 combined navigation/report browser cases pass: the full tablet matrix, desktop width
regressions, the reported 1376 × 946 view and a tall desktop checking the 35-row cap. Real Storage
Usage, Announcements and Helm components use synthetic metrics/notices/an 81-row hierarchy.
Assertions cover footnote wrapping, complete columns/cells, sorting and actions, final-row
visibility, 15/35-row bounds and retained DOM/scroll. Announcements and Helm component suites pass
50 tests. Build, formatting, CSP, dialog/map CSS, role-loading and documentation/privacy checks
pass.

A removed offscreen Simulator Safari probe uses deployed CSS with synthetic storage markup and
cloned table/inspector markup. At 1376 × 946 in both themes, collapsed storage is 1285px with a
single-line footnote; pinned storage is 1000px and wraps the footnote. Announcements' scrollport is
1283px collapsed or 998px pinned, with equal scroll/client widths and unclipped headings. Applying
the same available-height calculation to the Helm clone gives 521.421875px, with report scroll
height equal to its 870px client height. This is native layout evidence, separate from physical
device interaction qualification; the active page was not reloaded or navigated.

Helm 446 deploys UI digest `sha256:c6ef5b566ea42d9998b9a8478050438efd985ee4c0bc863086babb45b882e2df`
under the retained `dev-20261201` tag. All seven Deployments are healthy, with 36 non-hook resources
and effective values matching the expected render. Receipts are under
`/tmp/opencode/m11-tablet-admin-fit/`. M11 remains in progress.

## Immediate Content Fitting And Storage Width

The reserved navigation column no longer transitions. Collapse and pin-open immediately place and
size content at its final geometry; only the navigation surface retains its 300 ms animation.
Temporary previews continue to overlay unchanged content, and the owner's SVG offsets remain
untouched.

Storage Usage previously took 80% of the remaining content area, unnecessarily shrinking when
navigation was pinned despite unused space to its right. Its preferred width now uses the page-based
report width, established maximum and page insets, clamped to the actual available content width.
The section shifts right before shrinking and only reduces width when needed to stay within the
padded content area.

All 34 navigation browser cases pass with the real Storage Usage component and synthetic metrics.
They assert immediate final content geometry in both directions, stationary previews, preferred
storage widths and single-line PVC measurement metadata at roomy sizes. Storage/navigation component
suites pass 20 tests; build, formatting, CSP, role-loading and documentation/privacy checks pass.

An offscreen, removed Simulator Safari probe reproduces the old 1376px behavior: pinned storage
width 800px and a two-line PVC measurement. The corrected deployed styles use 1000px at x 356 when
pinned, and 1024px at x 176 when collapsed or previewed. The measurement stays on one line in all
three states and both themes. Computed column transition is 0s while navigation remains 0.3s. This
is native layout evidence, separate from physical-device gesture qualification; the active page was
not reloaded or navigated.

Helm 445 deploys UI digest `sha256:6e98916dc0d474bdd153c019bc29e6023174271e6aeaf4e20307b42c25cb8b11`
under the retained `dev-20261201` tag. All seven Deployments are healthy, with 36 non-hook resources
and effective values matching the expected render. Receipts are under
`/tmp/opencode/m11-content-snap-storage/`. M11 remains in progress.

## Page-Centered Content, Overlay Previews And Collapsed Shortcuts

Width-limited Stats reports and administrator tables/forms/charts now reuse `page-centered` inside
the report's inline-size container. Aim for the full page midpoint, clamping the position at the
padded content edge when the desired center cannot fit beside navigation. Keep established width
limits and shrink within available width on constrained tablets. Stats' standalone heading uses the
same width as its active report, so the title and report share a center in both cases. Nested
captions and headings move with their owning section.

The shared navigation now separates its reserved column from its sliding surface. Only the saved
pinned state changes that column's width. Hover/touch/keyboard previews overlay content and retain
its collapsed-state geometry throughout opening and closing; pinning open fits content to the
available width. Both surface and column retain the 300 ms transition, with reduced motion disabling
both. The owner's CSS adjustments remain: open SVGs use `translate: 0.25rem 0` and strip SVGs use
`translate: 1px 0`.

Section shortcuts register against the visible pane rather than the collapsed, inert menu. Real
Shift+Up/Down events invoke the existing section actions without opening navigation or focusing
hidden controls. Active-tab, popup/modal, text-entry, modifier/composition and held-key guards
remain shared. Rapid presses and wraparound retain their existing behavior.

All 34 navigation-specific browser cases pass, including the full tablet matrix and 1920px/2560px
desktop additions in both themes. Assertions cover full-page centers, constrained title/body
alignment, no content movement during previews, fitting after pinning and real collapsed shortcut
selection. All 30 candidate and 30 published tablet/desktop regression cases pass, including
Consistency chart interactions. Focused component/application suites pass 119 tests; an older
Consistency assertion is scoped to direct menu items/chart disclosures so the new pane toggle does
not count as a report or chart section. Build, formatting, CSP, dialog/map CSS, role-loading and
documentation/privacy checks pass.

A removed offscreen iframe probe in Simulator Safari uses the deployed styles at 744px, 1376px and
2560px in both themes. Report/title centers match at the full-page midpoints of 688px and 1280px on
the wider views; 744px correctly uses the constrained content area. Collapsed and preview content
positions and widths are identical in every case. This is native CSS/layout evidence, separate from
physical-device keyboard or gesture qualification.

Helm 444 deploys UI digest `sha256:5a71a7c19fb75287508613711c50d0d10786093f2c5662652688cb2ed91a72ee`
under the retained `dev-20261201` tag. All seven Deployments are healthy, with 36 non-hook resources
and effective values matching the expected render. Receipts are under
`/tmp/opencode/m11-page-centered/` and `/tmp/opencode/m11-navigation-overlay/`. M11 remains in
progress.

## Navigation Chevron And Rail Insets

Open-pane chevron glyphs move another 0.5rem right in both pinned and temporary preview states;
their existing 44px targets remain in place. The collapsed rail gains 1px to the left of its
sideways title. Its chevron stays at the previous horizontal position while the title moves 1px
right. Vertical alignment, heading positions and 300 ms opening/closing remain unchanged.

All 30 light/dark navigation cases pass, including explicit rail width, title offset, fixed strip
chevron position and open-pane alignment checks. Build, formatting and CSP checks pass. A removed
offscreen iframe in Simulator Safari compares old/new geometry using deployed styles: open glyphs
move 8px, the rail gains 1px, strip chevrons move 0px and sideways titles move 1px in both themes.
This is CSS/layout evidence rather than physical-device gesture qualification.

Helm 443 deploys UI digest `sha256:153867b3d1cbb4b4311ac81a995c5b16383876551df3a906c9fefe011ac7df97`
under the retained `dev-20261201` tag. All seven Deployments are healthy, with 36 non-hook resources
and effective values matching the expected render. Receipts are under
`/tmp/opencode/m11-navigation-insets/`.

## Navigation Chevron Alignment And Faster Transitions

The shared navigation heading wrapper now owns the original heading margins, so its chevrons center
against the heading line rather than the heading plus its bottom spacing. The orange glyph also
moves right to match the heading's left inset inside the pane border. The heading remains in place,
and the click/tap target remains 44 × 44px. Both directions now animate over 300 ms, with collapsed
content visibility switching at the same duration and reduced-motion behavior retained.

All 30 navigation browser cases pass with explicit vertical alignment and edge-inset assertions for
all five tabs, including preview, pinning, global persistence and date-menu ownership. Five
component tests verify visibility timing and retained behavior. Build, formatting, CSP, role-loading
boundaries and documentation/privacy checks pass. A temporary, removed iframe using the deployed
styles in Simulator Safari confirms zero vertical center offset, the matching interior insets, 44px
targets and a 0.3-second transition for all five headings in both themes. This is native layout
evidence, separate from physical gesture qualification.

Helm 442 deploys UI digest `sha256:836003a6e4a8cc2f68bd4919bd02aec0a964cb0670b1a3a62d4783e9df4b911f`
under the retained `dev-20261201` tag. All seven Deployments are healthy and 36 non-hook resources
and effective values match. Receipts are under `/tmp/opencode/m11-navigation-alignment/`.

## Shared Collapsible Navigation And Boundary Viewports

Stats, Accounts, OSM Maps, Operations and Settings now share `NavigationPane`. Orange chevrons
beside the unchanged heading collapse the whole pane, including Stats' date control, through a
half-second clipped width transition. The divider and report/table area move with it. The remaining
strip measures the heading line height plus its normal inline insets, with right chevrons at the
original heading position and bottom-to-top heading text below. The selected menu item's magenta
treatment, controls and retained report/category state remain intact.

Hover temporarily reopens the pane; right chevrons pin it open. Touch and keyboard can preview from
the strip, with outside press/Escape dismissal and appropriate focus handoff. Date-range popups
retain ownership even though they are portaled. Preview state ends on leaving the active tab; only
the global pinned preference is stored in browser local storage. The default is open, and each
browser keeps its own choice across reloads. Reduced motion removes the width transition. The Mini's
744px layout now uses the same left navigation composition as the other supported tablets; the owner
Map route list remains separate.

The boundary dialog previously fitted a square map whose lower portion was outside its visible
height cap. Its body now shrinks below the fixed heading, and MapLibre resizes to that actual host
before fitting. Changed host dimensions trigger a refit, including rotation; theme-only changes at
unchanged dimensions preserve the camera. Opening another region or reopening retains the same WebGL
canvas and fits the requested boundary. Zero-size hosts cannot consume a fit request.

All 30 navigation-specific browser cases and 36 real-MapLibre boundary cases pass in both themes.
They cover intermediate animated widths, hidden controls, date-menu ownership, preview/pinning,
global state/reload persistence, vertex containment, resize and retained canvases/cameras. Focused
application/component suites total 338 passing tests; two stale shell assertions now include the
already-supported 10-row preference. The full published tablet/desktop regression matrix passes all
30 cases. Candidate regression coverage was completed in profile batches after the first combined
command reached its external time limit. Build, formatting, CSP, dialog/map CSS, role-loading
boundaries, Helm tests and documentation/privacy checks pass.

A temporary, removed iframe in Simulator Safari checks the deployed styles without navigating or
reloading the owner's page: at 1376 × 946, the dialog measures 1120 × 914 and its visible map host
1118 × 823, with no vertical overflow. The navigation rail measures 51.71875px, uses the expected
vertical text and reports a 0.5-second transition. This is native CSS/layout evidence, separate from
physical-device gestures or complete Safari component qualification.

Helm 441 deploys UI digest `sha256:176e69c897ba85977ad1ac6bad7105e9072cab59dfbcf49294c9d7e2bbba245d`
under the retained `dev-20261201` tag. All seven Deployments are healthy; the 36 non-hook resources
and effective values match the expected render. Receipts are under
`/tmp/opencode/m11-boundary-navigation/`, `/tmp/opencode/m11-navigation-pane/` and
`/tmp/opencode/m11-boundary-viewport/`. M11 remains in progress.

## Touch Header Hover And Date/Time Joins

The owner's Road Coverage opening repro is sticky Safari hover rather than click-through. Live
inspection finds Earliest visit hovered with `aria-sort="none"`, no active/focus state, and actual
focus on Close Road Coverage. Shared header hover fills now require hover-capable media; real press,
sorted-column color and keyboard indicators remain. Isolated real-dialog checks open an overlapping
wide button using mouse/touch, preserve initial sorting and focus, force stale hover to verify the
touch/desktop distinction, then verify intentional tap/Enter sorting. Both themes and desktop-width
restoration remain checked.

The shared date helper changes only the Intl literal date/time join to `, ` before applying the
existing preference-aware date ordering. Date-only/time-only displays, clock precision, 12/24-hour
choice, time-zone conversion, DST and badges remain intact. Data Sync's invalid-zone fallback also
retains the clock choice. A compiled-helper probe in real Simulator Safari converts its native
`Dec 6, 2026 at 8:05 PM` to `Dec 6, 2026, 8:05 PM`, with all three date orders and both clocks
verified. The focused 398 date/Summary/Data Sync tests pass, including explicit Safari-style `at`
and comma parts. Desktop/touch Road Coverage suites each pass 20 layout cases. A single Mini
automation race is addressed by waiting for the preceding popup's restored header focus before
opening the next popup; the four-case Mini recheck and all 30 published cases pass. Formatting, CSP,
role-loading boundaries and documentation/privacy checks pass.

Helm 440 deploys UI digest `sha256:f431eb20837a8c1dfb84e080318960f0810116549f73760bb10a593edc4addde`
under the retained `dev-20261201` tag. All seven Deployments and 36 non-hook resources/effective
values match. Backend images/settings and the held Coverage profile remain unchanged. Receipts are
under `/tmp/opencode/m11-header-hover-date/` and the mouse/touch layout folders linked from
`docs/tablet-ui-acceptance.md`.

## Ten-Row Preferences, Road Columns And Slider Targets

Rows per page now offers 10 alongside 25/50/75/100 in both consoles, generated API enums, runtime
configuration and Helm validation/comments/generated documentation. Helm, application and database
defaults remain 25; existing saved preferences are not reset. Shared fixed-frame helpers cap visible
capacity at 10 only for preference 10, otherwise 25. Preferred larger pages keep their full records
and scroll within the frame. Regions, Announcements, Summary, Road Coverage and New visits use the
shared cap; task artifacts use 10-record pages only for preference 10 and retain 25 otherwise, with
separate cache/retained-height state.

Road Coverage preserves its unconstrained widths. Its real table component measures complete headers
and arrow lanes after Portal mount, reducing City/County/Region and four date tracks by 0.5rem when
needed and assigning remaining width to the name column. Header minima win over compression; the
smallest widths retain horizontal scrolling without ellipsized headings. Twenty light/dark resize
cases from 744px to 1920px verify header visibility, 1376px all-column fitting, desktop restoration
and 10/50/100-page behavior. Long body values keep their existing truncation/help.

Numeric filter sliders have a 2.25rem native thumb box matching the normalized comparison-control
height. Transparent borders enlarge hit testing while the painted padding box remains 1.5rem by
1rem, with the prior outline/colors; forced-colors uses system fills. Mouse/touch probes grip six
off-handle cardinal/diagonal points, with before/after captures in both themes. The integration
matrix also exercises the real duration popup's off-handle dragging and transactional Cancel. Native
range mapping, steps and keyboard semantics are retained.

The admin database CHECK and preference-update allow-list are folded into 032 and adopted with exact
old/new body hashes `3a7f752a1e4969dda6905992c6ed8270` / `5e355b99963acbf56e83fa8969b547dd`. A
populated disposable rehearsal and guarded live transaction preserve table/function OIDs,
security/search path/ACL/RLS, saved preferences, unrelated functions, schema 33 / minimum 32 /
baseline 27 and Goose 0-33; the named CHECK alone is deliberately replaced. Native API tests save
all five admin sizes and owner size 10, reject unsupported admin values and direct-table access, and
retain the database default 25. Final strict API/worker/Coverage readiness passes; the deferred
processing-admission profile remains held.

Helm 438 keeps `dev-20261201` and deploys API
`sha256:3c676c5a3722fc6de5cf0936c119839b8a760ad016b7ad90ff07291b962f7dbe`, worker/controller
`sha256:55c63ee31ae2d4606db175c69ac06eb42e775c277ee142b09e162874f9efb3f0`, future updater
`sha256:32ff5460500ca5bd71a7093a25d9210f6e17cff3007a3acd72b6d9787b3f9c40` and UI
`sha256:69dbf0bfca0fbeeb36864735a11733d411eb051285540cf3833af54f8ce5695a`. All seven Deployments and
36 non-hook resources/effective values verify. All 30 candidate/published tablet cases, 910 focused
UI tests, native preference/adoption checks, repository-wide Go tests and Helm
default/override/lint/render checks pass. Fixture pods/port forwards are removed. Private adoption,
build and rollout receipts are under `/tmp/opencode/m11-ten-rows/`; layout and pointer/pixel
receipts are under `/tmp/opencode/m11-road-layout-candidate/` and
`/tmp/opencode/m11-slider-target/`.

Helm 439 completes artifact page-one reset when switching back to a previously used size; old-size
cache entries cannot restore an old page or height. The final UI digest is
`sha256:1fd88e2c094ebdc1ad48e4b04f0b2ee2d63360041eaf0c41c836549b7b9b9863`. Dedicated size-change
tests pass, and all seven Deployments/36 resources/effective values match. The final UI receipt is
under `/tmp/opencode/m11-ten-rows/ui-r2/`.

## Workout Header Native Callout Suppression

The owner reported Safari's Copy/Find Selection/Look Up/Translate menu and selected column-name or
sort-glyph text alongside the long-press filter. The header trigger and descendants now disable
WebKit touch callouts and prefixed/standard text selection. Table data and portal popup controls
keep their prior selection behavior. The consumed hold's compatibility mouse-down default is
prevented so releasing touch does not refocus the header and dismiss the filter; ordinary
sort/keyboard actions retain their existing behavior.

The 17 filter tests pass, including hold/click/keyboard/cancellation behavior. Candidate browser
cases hold both label and arrow with real touch or mouse input, retain the filter after release,
cancel it without sorting and verify no text selection or table-cell selection regression. All 30
candidate/published cases pass. Safari's published-CSS probe reports selection/callout `none` on all
three header nodes without reloading the owner's current focused Map view; native OS-menu
observation remains separate.

Helm 437 deploys UI digest `sha256:6f5c8e4c0a1c9a6b6e12ed340af96f500ef3b5a89895b775bb9636fa48bbf560`
under the existing `dev-20261201` tag. All seven Deployments and 36 non-hook resources/effective
values verify. Other service images, matcher v85 and one Coverage worker are unchanged. Receipts are
under `/tmp/opencode/m11-header-callout/`.

## Shared Tablet Fields, Credits And Gold Stars

Helm 429 deploys `SegmentedField` and `MapAttribution`. Safari's fieldset/legend behavior had placed
the grouping buttons below their labels. The shared accessible flex group keeps the label/control
frame on one row, vertically centered with a consistent 16px gap; narrower tablet strips shrink
within that row. Live probes cover Show aggregate stats by, Show new visits by and Show chart
values. The candidate/published 30-case matrix includes the older 768px portrait regression. Focused
Stats, Helm settings, Map and boundary tests retain selection, keyboard and canvas behavior.

Provider credits preserve configured text and punctuation, embed matching labels as links and append
unmatched configured destinations with ` | ` separators. The owner Map and administrator boundary
preview share the renderer. Tests cover Alidade Smooth's three embedded links, missing,
repeated/overlapping labels, escaped text and family changes.

Helm 431 replaces the font-dependent perfect-month emoji with a decorative 22px SVG and unique
per-instance gold gradients. Live Simulator Safari verifies two integrated markers and restored
Month grouping at 1376 × 946 CSS pixels, DPR 2 and scale 1; a rasterization probe confirms the
lighter upper face and darker lower-right gold. Helm 432 subtly rounds/broadens the lower tips and
deepens bottom shading after Playwright comparisons at actual size and DPR 1/2, including enlarged
raster pixels on both themes. At the sampled DPR 2 lower band, the refined tips occupy 14 opaque
pixels against 12 before. Award rules, placement and accessible bar meaning remain unchanged.
Artwork receipts are under `/tmp/opencode/m11-star-refinement/`; initial SVG and shared-field
matrices are under `/tmp/opencode/m11-svg-star/` and `/tmp/opencode/m11-map-attribution-r2/`.

## Consistency Sheet Panning And Rendering

The owner reported broken Safari touch panning, then visible follower lag and late bar reveal. Helm
434 enables native touch movement and prevents duplicate programmed peer events from stealing scroll
ownership. The owner confirms movement is synchronized but estimates visible follower delay; the
samples do not establish that the Simulator alone caused that delay.

Helm 435 drives horizontal touch/mouse/wheel movement through one shared offset update. Vertical
touch movement and pinch zoom retain their native path. Any newly needed bar window is committed
before offsets expose it, with viewport-sized runway and a touch-anchor node retained until release.
The owner confirms that follower mismatch and blank reveal are gone, while reporting some remaining
frame skipping. Data is already loaded; virtualization is a bounded DOM/render policy, not a
per-period network fetch.

Helm 436 reuses that mounted runway until nearing its edge, recenters after release and caches pane
bounds between layout changes. Axis/font measurement and repeated range rebuilding are removed from
ordinary moves. In local Chromium 300px iPad-profile comparisons, prior 8–17 ms handler spikes
become roughly 0.1–0.4 ms, with zero bar mounts/removals during the sampled drag; refill happens
after release. These are handler/render-work measurements, not iPad end-to-end frame-rate
certification. The focused 34 chart/timeline tests and all 30 candidate/published cases pass,
including trusted touch input, same-event peer alignment and complete mounted coverage while
dragging, plus desktop mouse/wheel input. The owner accepts Simulator Safari scrolling after Helm
436: "Much better. Works great now." This closes the reported lag/blank-reveal/frame-skipping
follow-up for the Simulator; broader M11 physical-device qualification remains separate.

Receipts are under `/tmp/opencode/m11-sheet-scroll/`, `/tmp/opencode/m11-scroll-render-baseline/`,
`/tmp/opencode/m11-scroll-render-final/` and `/tmp/opencode/m11-scroll-smooth/`. Passive diagnostic
globals may be lost on reload; empty recordings are not reclassified as gesture-timing evidence. The
final UI digest is `sha256:74f7df5b17aa4ce2e1cb91352b8ff51235f1175c8de00f709ef328feb2c5c6e3` under
the retained `dev-20261201` tag. All seven Deployments are healthy; 36 non-hook resources and
effective values match the Helm 436 render.

Final repository-wide Go tests, UI formatting/CSP/dialog/Data Sync/role-loading checks, Helm
lint/render checks and regenerated installer-guide tests pass. Documentation formatting/privacy
checks cover 81 Markdown files and 57 public documents/values comments. The broad M11 journey and
physical-device/accessibility matrix remains in progress rather than being inferred from this slice.

## OSM Administrative Finalization

The owner clarified promotion as the administrator-visible completion boundary. The physical
partition swap may precede required cleanup/statistics, but the new generation number and Ready
status remain withheld until finalization and the successful stopped-executor outcome are confirmed.
Catalog projection checks the activated build's durable statistics receipt and pending regional GC;
the API independently masks an unfinished request's matching cached generation. The controller
rejects unfinished finalization or a failed Kubernetes Job despite an earlier success
acknowledgement.

Failure retains valid activated data and resumes the same build's remaining finalization under the
updater lock, without another download, derivation, validation or partition swap. The existing final
validate/finalize task reopens until completion. Statistics gets a cancellable 90-minute transaction
budget, 45-minute statement timeout and retained five-second lock timeout, no longer sharing the old
15-minute post-swap budget. No independent Kubernetes maintenance Job is added.

Failed finalization cannot be cleared instead of retried. Older clear audits do not permanently hide
such failures: the same request is available for Resume, and a retained clear marker does not hide a
later resumed execution. Audit history is preserved.

Native PostgreSQL fixtures pass statistics privilege/cancellation/receipt checks, catalog/controller
handoff and Job-exit checks, API visibility/legacy-clear/resume behavior, and the real managed
executor's injected statistics-lock failure followed by a fresh-execution retry with invalid
pipeline paths proving no rebuild. Installer-defined catalog privileges are used. The administrator
foundation, APP schema 33/OSM schema 12 migrations and repository-wide Go checks pass; targeted
native checks cover the later guards. Fixture pods and port forwards are removed after use.

The only live SQL change is catalog-runtime SELECT on the statistics receipt. Its guarded
transaction asserts unchanged OID/owner/rows/unrelated ACL entries and denial of writes. Fresh
migration 011 and the idempotent role script include that grant. Schema/Goose versions remain APP 33
and OSM 12, with no runtime function adoption or live ANALYZE. Oregon build 156's captured post-swap
timeout and already-recovered statistics are preserved in ignored internal notes.

Helm 430 deploys the core finalization changes, Helm 431 adds the clear guard and Helm 433 preserves
the retry route for older cleared failures. Final image digests are API
`sha256:61c8b1cbecab8b0fbb0ccec572fe0d8566df8c7307e8d5e37a691af11e325a1d`, worker/controller
`sha256:95e73443af5425472b0ca6c10745c89b544cf79fcd184abc7b2f3c8ccdd39e67` and future updater Jobs
`sha256:a521ff5a095a5664d98b3508338d1196bb33bdfd502600fe1a54006ba58794da`. Osmium 1.19.0 and
osm2pgsql 2.3.1, canonical stage fences, matcher v85 and one Coverage worker are retained. The
separately deferred Coverage processing-admission profile stays held; snapshot readiness is verified
against live API/worker/Coverage roles. Private profile/build/native/grant/rollout receipts are
under `/tmp/opencode/osm-finalization/`.

## Database And OSM Reorganization

Helm 422 deploys the Database/OSM implementation split; Helm 423 completes readiness test
colocation. Existing public package paths remain facades with unchanged names/kinds for all eight
Database and 136 OSM public declarations. The new
[documentation section](api-reorganization.md#database-and-osm-internal-packages) describes
ownership, dependency direction, alias/delegation contracts and native verification scope.

Database connection/tracing/replica/error code and its tests live in `internal/connection`.
Readiness SQL and feature-specific unit/native tests live together under accounts, base, coverage,
ingest, maps, sources and tasks. The standalone APP-side OSM catalog descriptor remains its own
small module. Only cross-feature version/threshold and complete-query assembly tests remain beside
the readiness orchestrator. External feature test packages import its internal CoreSQL/FullSQL
descriptors without a production cycle. The shared purge-body fixture is test-only support, with
production imports rejected by an organization guard.

OSM provider/catalog, matching/routing, storage, schema and processing packages own their related
implementation/tests. Shared storage observations and safe-error rendering are leaf primitives; HTTP
test doubles are separate test support. Migration/timezone paths and SQL fixture assets remain
stable. Current native commands use recursive package targets so they cannot silently test only a
facade after the moves.

All original 83 Database and 168 OSM top-level test names are retained, with one new boundary guard
for each public facade. The exact multiset of non-import production string literals is unchanged;
test-support literals are excluded as fixtures. The assembled core and full readiness queries remain
exactly 113,228 and 233,748 bytes with their original hashes. No migration, runtime permission,
schema/version, matcher contract, canonical SQL fence, cursor or job state is changed by the move.

Repository-wide tests and fresh APP schema 33 / OSM schema 12 migrations pass. Targeted native
checks pass the administrator/readiness/role-isolation journey, matcher-copy equivalence at five
limits, attribution resizing, proximity winner/edge equivalence with unaligned resume and the
configured 25,000 / 1 / empty candidate bound. The temporary verification pod is removed after
testing. These receipts do not reclassify earlier unrelated optional-native baseline limitations as
passes.

The API, shared worker/controller and future OSM-job images are rebuilt. The intentionally deferred
processing-admission profile is preserved at its moved descriptor, and no database adoption is
performed. All 36 non-hook resources and effective values match both audited releases, and all seven
Deployments are healthy. The current `dev-20261201` digests are API
`sha256:e9caba9404acfb3f60d4aa171edd1bdf3f1a5c3ba46f12523294e62113408e8e`, shared worker
`sha256:f2e9ee5e0a194bc4357109e89c83511ea1645b3b75f637d7d0f86e65b2100148` and OSM
`sha256:97541f97b3a134cd0a9d06f4eff647dc80d7ef6e518529cb99060d91c60b72b0`. Audit, migration, native
and image/rollout receipts are under `/tmp/opencode/internal-reorganization/`.

The owner-requested regional check is performed after the other work. At the final inspection,
Oregon build 156 is Processing, `attribute-parks-tags` batch 4 of 9, using the compatible refactored
OSM image from Helm 422, which retains the 25,000-key candidate policy. Its saved build resumed
through the remaining clipping stages. Israel build 158 is Failed with `terminated signal received`;
Kubernetes reports `BackoffLimitExceeded`. Its terminated pod is unavailable at inspection, so the
original container termination cause is not inferred. No additional region command is issued.

## Smaller Proximity Units And Stable Map Preparation

Helm 421 lowers only `identity-proximity/candidates` from 500,000 to 25,000 named-road keys.
Roads/edges retain 500,000-key units. Runtime limit substitution leaves the canonical SQL and
semantic fence unchanged, while the planner counts the phase's proper key column/table and preserves
its last UUID, committed batch count and processed rows. Native comparison with the old batch
verifies identical complete winner/edge rows, including a better cross-batch closest pair and tie
breaking. Unaligned 3-to-2 reconnect/resume, foreign-control rejection and completed-stage rejection
pass. A 25,001-key case executes 25,000 / 1 / empty checkpoint units. This is an initial calibration
toward the 10-15-minute target, not a hard time limit or measured total-runtime promise.

The same release replaces the Map-specific in-flow fallback with the shared viewport-centered
loading portal and changes its text to **Preparing to display your map...**. All 128 affected UI
tests, the build and role-loading checks pass. Four candidate and four published synthetic browser
cases verify exact logo/message geometry across the global-to-Map handoff in light/dark themes at
desktop/mobile widths: the 52px logo box stays fixed, and text stays at the viewport midpoint. Only
the message changes, with no duplicate status or API writes.

The published OSM image for Helm 421 is
`sha256:8357aed1b38eeb0c853ac474b67956a2a72635867f00680bf669868dbb2910ac` and UI image is
`sha256:4d36c5e93324ba31ccd080409136e693e5e64ad646f7c17913f253fb16306cc4` on the existing tag. Tool
versions match Oregon's saved build: osmium 1.19.0 and osm2pgsql 2.3.1. All ten started Oregon stage
fences match before/after the owner-approved pause. The old execution acknowledges Paused, releases
its slot and exits successfully; its committed generation/checkpoints remain intact. Resume is
submitted against the same update/build, not a new import.

Israel had already been queued before the Oregon resume. With one processing slot, the controller
selects Israel first and leaves Oregon Waiting with Run intent. The owner explicitly chooses to let
Israel finish and directs work to continue without waiting or interrupting it. Regional status is
checked only after the other work, not polled throughout the reorganization. Detailed loading,
native, fence/tool-version, audit and pause/resume receipts are under
`/tmp/opencode/proximity-batches/`.

## Duration Clarity And Module Error Width

Helm 419 removes the generic 32rem paragraph cap from the module-load error explanation only. Four
candidate and four published synthetic cases verify the exact existing update sentence on one
601.86px line at desktop width in both themes. It remains bounded and wraps naturally on a 390px
mobile viewport. The heading remains 2rem / weight 500, with one bounded metadata check and no
automatic reload or API writes. The UI digest for that release is
`sha256:12ba2c44c37f7fede03dab6c4bc2955fdf2831aef7a75ff285b2cf3705a81f11`; receipts are under
`/tmp/opencode/module-error-width/`.

Helm 420 corrects every audited compact formatter that omitted zero minutes with nonzero hours: OSM
elapsed totals/live labels, fractional-second Consistency ticks and administrator notification
e-mails. A duration such as `3h 35s` becomes `3h 0m 35s`. Existing workout/aggregate/filter labels,
Summary tooltips, colon notation, Go duration logs and restore-progress output already retain the
minute component. Their precision/padding remain intact. Seconds are not introduced into
minute-precision displays, and sub-ten-second OSM labels retain their two decimals.

All 155 focused UI checks and API package tests pass, including exact-hour, zero-minute/nonzero-
second, sub-hour, fractional-axis and notification cases. Four candidate and four published
light/dark desktop/mobile browser cases verify `3h 0m 35s total` in the actual progress header and
completed-task tooltip, with no page errors or API writes. The API, shared worker and UI images are
rebuilt; no SQL or schema update is required. Both audited releases match effective values and all
36 resources, with all seven Deployments healthy.

Current `dev-20261201` digests are API
`sha256:1c7ff58edf0270ea7d3980f8c18caa7640198551020b8210f586b29138ce1d40`, shared worker
`sha256:18a71b476cad9721b47e4fc1ed1df14e186f8987a43c07cb0566732894547a3f` and UI
`sha256:00691511d8b21e27c337fc6a50a6f9f45d9464632924c3de3e31679e4fe6f3ea`. OSM image/template
settings, schema history, v85 policy and one-pod Coverage execution are retained. Build, test and
rollout receipts are under `/tmp/opencode/duration-zero-minutes/`.

The accompanying read-only Nevada proximity review confirms a genuine roughly three-hour spatial
join, not double-counted pause/resume time. One unit processes all 347,551 named-road keys and the
second is the empty/checkpoint pass. The [performance note](osm-performance-improvements.md) records
its workload and evidence limits. No running regional SQL, checkpoints or lifecycle state is
modified during that review.

## Pending Coverage Supersession

Helm 418 corrects the case where a legacy failed Coverage attempt has a newer authoritative queued
or running target, but no completed current-generation match yet. The old success-only proof made
historical runs appear Failed again while new matching was pending. The additive `superseded` retry
reason now recognizes complete pending replacement sets for latest chain heads, including mixtures
of current successes and pending targets. The original `already_current` success proof, latest-only
retry ancestry and authoritative POST construction rules retain their meaning.

Replacement proof requires the current child pointer, matching owner/workout, input revision/digest,
target revision/generation vector, rules/sampling/path policy, current matcher contract, active
parent, absent cancellation requests and a non-deleting workout/source. Failed, foreign, missing or
mismatched targets cannot hide an unresolved failure. Pending targets never increase the
current-success count. The new reason links the complete owned target set and explicitly says
matching may still be pending; other retry reasons retain their existing current-success links.
Parent/history Superseded presentation does not rewrite stored execution, child failure badges,
failure details, timestamps, progress or retry ancestry. Status filters count/project before paging.

Repository-wide Go tests, 260 Data Sync UI tests and all 65 native retry-eligibility/history cases
pass. Native additions cover queued/running targets, mixed success/pending sets, canceled/deleted or
incomplete proof, filtering, read-only behavior and retained execution state. Cold fixture
extension/migration DDL gets a separate 30-second setup budget and the complete suite a ten-minute
context; runtime/API proof queries retain their five-second budget. Four candidate and four
published synthetic browser cases cover both themes and desktop/mobile layouts, verifying the
Superseded parent, retained failed children, disabled retry, pending wording and replacement link
with no page errors or API writes.

Only three effective readers are adopted, using exact preimage and metadata-preservation guards. The
populated rehearsal and live transaction preserve unrelated functions, relations, triggers/RLS,
execution/failure/retry records, route state, match counts, identities/sessions and schema history.
Schema 33 / minimum 32 / baseline 27 and ledger 0-33 remain unchanged. Live read-only API-role
verification confirms the reported legacy run now derives `superseded`, with zero completed current
routes and the correct queued v85 replacement in a running generation-20 parent. No matching job is
retried, canceled or fabricated to obtain that display state. Private trace IDs remain in ignored
notes.

Current `dev-20261201` digests are API
`sha256:ad4ca5c56b7446c3463dd0d05c3a341a47dfa25f8c677a18c4f2b09aace69587`, shared worker
`sha256:e872f4a210a191615b97294f3eb97a7b8082076d8c8586bebaf7706b79ec6dc8` and UI
`sha256:910794c2c583f1ea6d1a29ac81b6668088ecad0c15db7773e7804ed3ec6fde4f`. All 36 resources match
effective values/rendering and all seven Deployments are healthy. Coverage remains enabled at one
replica; v85 and existing OSM execution settings are retained. The separate processing-admission
deployment remains deferred. Build, native, adoption, browser and rollout receipts are under
`/tmp/opencode/coverage-supersession/`.

## Flat Segmented Controls

Helm 417 removes the selected bottom inset and unselected top inset shadows from the shared
two-choice control style. Routes/Coverage, Week/Month, Month/Year and Overridden/Merged reuse the
same flat rule. Current theme fills/text, rounded outer frame, divider, disabled cursor and inset
keyboard-focus outlines are retained. Other button and panel shadows are not changed.

The UI build and formatting checks pass. Eight candidate and eight published CSS-fixture scenarios
load the independent user/admin styles in light/dark themes at desktop/mobile widths. Each exercises
all four label pairs with either side selected, hover, selected/unselected keyboard focus and
disabled appearance. Computed fills/radii/focus outlines are preserved and both states have no box
shadow or background image. No page errors occur.

The `dev-20261201` UI digest is
`sha256:6bfbfc99816d614fea6250840b8eb6d857ba4729785fafa76c82adea97400f05`. All 36 non-hook resources
match the audited release and all seven Deployments are healthy. Receipts and screenshots are under
`/tmp/opencode/flat-segments/`.

## Consistency Empty-Bucket Refinement

Helm 414 refines Consistency presentation after the M10 closeout. All seven chart sections share a
single bucket sequence ending at the last period with a nonzero workout count. Earlier empty periods
remain aligned across sections; individual missing or zero measurements do not shorten a chart or
falsely label a populated bucket as empty. The API's aggregate data and selected range remain
intact. A wholly workout-free range shows the shared empty message in every section, with the
undated-workout notice retained when applicable.

Retained workout-free buckets have no bar or overflow cap. They use the shared circle geometry with
a slash in a 22px square matching the perfect-month star. The red icon fades from full opacity at
the top to 70% at the bottom and sits halfway between the baseline and first nonzero gridline. Its
tooltip target spans that first interval. Every section shows the same **Week of 8/31/2026 — No
workouts** text for that weekly gap; monthly gaps use the full month name. Populated buckets retain
their existing metric-specific formatting, unavailable values, bars and perfect-month awards.

All 54 focused Stats tests pass, including cutoff, internal gaps, empty ranges, keyboard navigation,
perfect months, missing metrics, state retention and shared scrolling. Sixteen candidate and 16
published synthetic Chromium scenarios cover both themes, desktop/mobile widths, Week/Month and
short/virtualized timelines. Every section's marker tooltip is checked, along with X alignment,
first-gridline midpoint, 22px size, gradient, lack of bar fill, keyboard movement and zero page
errors or API writes. The long weekly fixture ends at the week of 8/24/2026 and omits its later
empty weeks. Role-loading, CSP and shared CSS guards pass.

The existing `dev-20261201` UI tag points to
`sha256:f40171ab4446852bf840765ce68ab31a509820313a2159ffba8c5134bc5a64be`. Effective values and all
36 non-hook resources match the audited Helm release; all seven Deployments are healthy. Backend
images, database objects, Coverage execution and OSM lifecycle are unchanged. Detailed checks,
screenshots and rollout receipts are under `/tmp/opencode/consistency-empty/`.

Helm 415 subsequently changes only the empty-bucket marker treatment to theme-aware muted gray and a
3px stroke, retaining the 22px size, top-to-bottom 100%-70% opacity fade, placement and interaction.
Eight candidate and eight published style scenarios verify both themes, desktop/mobile widths and
Week/Month grouping, including computed stroke/color, fade, geometry, keyboard movement and zero
page errors. The build and formatting checks pass. The current UI digest on `dev-20261201` is
`sha256:b574713e0823e2724538f81c71e975644ae4f1e9c760d0c254e9e92c6c6f7f0b`; all 36 resources match
the audited release. Receipts and screenshots are under `/tmp/opencode/consistency-marker-gray/`.

Helm 416 darkens that muted gray by 10% using a 90% muted-color / 10% black sRGB mix and adjusts the
opacity fade to 100%-60%. The 3px stroke, marker size, geometry and behavior are retained. Eight
candidate and eight published style scenarios confirm the new color and fade in both themes and
desktop/mobile Week/Month views, with zero page errors. The UI build and formatting checks pass; all
36 resources match the audited release. The current `dev-20261201` UI digest is
`sha256:648d988068d960ea6e1b0626b9211491bbcd191faae3c7d1034afcb882785851`. Receipts and screenshots
are under `/tmp/opencode/consistency-marker-darker/`.

## Milestone 10 Closeout

**Completed 12/6/2026 for the owner's accepted administrator scope.** Accounts, OSM Maps,
Operations/Announcements and Settings provide all currently requested administrator workflows.
Features labelled for a future release, including Update history, are deliberately deferred. No
additional admin tabs, richer lifecycle history or separate operational/audit console are required
for this closeout. The [admin specification](admin-ui-spec.md) records the implemented behavior; the
[plan disposition](implementation-plan.md#status-complete-1262026) separates later work.

### Final Corrections

The account purge inventory now includes per-source schedules and both Coverage language-cache
tables in dependency-aware order. The lifecycle foundation avoids duplicate guards already installed
by earlier source scheduling. A native schema comparison covers every current account-scoped table;
an injected unknown table still stops purge before a batch. The full deletion journey verifies
immediate access denial, work/staging drain, batch interruption, retry, zero retained private rows,
other-account isolation, identity removal and fresh re-registration with new IDs.

Recipient-removal tests retain Posted, Expired, Draft, Rescinded and Sent announcements while
deleting their private audience/delivery records. List/detail responses are validated against
OpenAPI before deletion, after deletion and after re-registration. Empty Specific users audiences
stay specific, never broaden to All users and remain readable. Remaining recipients keep their
banners, queued e-mail work for the deleted principal disappears, a stale publish returns the normal
audience validation response and an empty audience can still be saved as a draft. These checks also
found and fixed a missing SQL quote that made announcement Status sorting return 503.

OSM task elapsed reconstruction now binds each unit to its original execution and bounds an
unsettled unit at the next start or execution end. Six native cases cover interrupted/resumed work,
paused/queued gaps, unfinished units, interleaved phases, repeated starts and legacy fallback. The
reproduction that previously returned 40 seconds for 20 seconds of work now returns 20 seconds.
Stored progress/events and active OSM executions are not rewritten.

### Verification And Deployment

- Repository-wide `go test ./...` passes with native suites separately enabled below.
- Eight isolated PostgreSQL suites pass under the non-superuser migration role: account deletion,
  admin foundation, account access, announcements, console preferences, authenticated password
  reset, Helm configuration and OSM step timing. Fresh schema 33 is applied from source.
- All 456 targeted administrator/authentication UI tests pass. The common module-load change adds 19
  focused checks; role-loading, CSP and shared CSS composition guards pass.
- The populated old-to-new purge adoption rehearsal and the live guarded transaction preserve
  function identity/owner/ACL/settings, unrelated routines, relations, triggers/RLS, data counts and
  principal/session/announcement hashes. Schema 33 / minimum 32 / baseline 27 and ledger 0-33 remain
  unchanged. The corrected inventory body hash is `faeaae94b776a275e30bda1d05f69cd4`.
- Helm 412 deploys the API/worker/UI corrections and adopts only `app.account_purge_tables()`. Helm
  413 changes the UI subtext to the owner's exact requested wording. Both audited releases match
  effective values and all 36 non-hook resources; all seven Deployments are healthy.

The Map 404 is confirmed as a stale hashed import in an older open tab, not a contemporaneous pod
restart. The error title now uses at most 2rem with weight 500. A confirmed newer build replaces the
existing subtext with **The application has been updated. Please reload your browser to use the new
version.** Reload remains user-controlled. Four published light/dark desktop/mobile synthetic
browser cases verify the exact text and typography, retained navigation, a single bounded metadata
check and no automatic reload/API writes. Old open tabs need one reload to receive the new code and
assets.

Current `dev-20261201` digests are API
`sha256:b2ebf121c510151fd3afa62d695eaac1cdfdcbe8cdf0622cfd86e81a3205fc31`, shared worker
`sha256:2638f269f02a713887c4b0ee34498d7e3725b42a5939cad641233eb7fc325597` and UI
`sha256:33c7ce0532433390f97fd439051b6f91836050d969105c386cb0affe5d896474`. Existing OSM image pins,
v85 policy, one-pod/two-route Coverage execution, deferred processing-admission deployment and
12-failure policy for new OSM Jobs are retained. Oregon is queued behind Nevada at final
verification; the closeout does not issue region lifecycle commands. Detailed
rehearsal/build/rollout/browser receipts are under `/tmp/opencode/m10-closeout/`.

### Deferred And Carried-Forward Work

| Work | Disposition |
|---|---|
| Future-release admin views, Update history and richer lifecycle/audit consoles | Explicit owner-approved deferral |
| Tablet-specific layout, touch, orientation, keyboard and accessibility qualification | M11 |
| Full functional/load/recovery matrix, broader lifecycle/backlog telemetry validation, remaining paired native baseline failures and durable-limit fixture coverage | M13 |
| Public installation/user/admin guides, public CI/release artifacts and portable GitOps examples | M14 |
| Production alert delivery, operating runbooks, retention/recovery objectives and final infrastructure/security/scaling qualification | M15 |

This closeout is feature acceptance for the required administrator workspace, not a performance,
full monitoring, release-readiness or production-capacity certification. Historical receipts below
retain their original scope. The old purge failure is superseded by the new passing native journey;
unrelated native baseline failures are not relabelled as passes.

## Pre-Closeout Rollout History

Helm 408 deploys matcher v85 after the user lifts the earlier policy hold. NorCal regional
generation 20 (catalog build 155, importer 4 / derivation 22) is confirmed active and up to date.
API and worker images use v85; the source readiness fingerprint now requires the v85-aware
persistence body. The separate map-processing admission deployment remains deferred: its table and
helper are not introduced, and image snapshots retain the established deployed admission profile.
UI, OSM updater and controller execution state are preserved.

The guarded adoption changes only `app.persist_coverage_route` display-class recognition for v84 and
v85. Its body hash changes from `c8aa18f64bd960fc3524a9c87280430a` to
`3b388c9b029ecf0791e79269adfc6b28`. A populated disposable rehearsal and the live transaction verify
unchanged function identity/owner/ACL/security/search path, unrelated routines, relation metadata,
RLS, workout/match/segment/job counts, principal/session hashes, schema 33 / minimum 32 / baseline
27 and the original 0-33 ledger. Full source runtime readiness also passes on the disposable
database.

Coverage execution stays stopped during that rollout. The existing catalog-observer helper then
activates v85 through normal reconciliation, advancing desired revision 45 to 46 while preserving
catalog revision 41 and NorCal head 155. Helm 409 restores `coverageWorker.replicas=1`, persisted in
the local release values. Old v84 targets are superseded through ordinary route reconciliation;
completed coverage is not deleted. Oregon build 156 remains processing on its original Job. Its
eventual promotion will cause the normal catalog reconciliation to queue affected routes.

Coverage, worker, database and API package tests pass. Disposable native checks verify legacy policy
recovery and all seven required/invalid/classified/legacy display cases. One initial classification
claim hit its database timeout while image builds were running; the full seven-case rerun with
fixture-session JIT disabled passes. That fixture setting does not alter production.

The current `dev-20261201` API digest is
`sha256:65a94ac66f03db8b0695bf6f51134b89248a67af459dbf367ff2ffd22dc07153`; the shared worker digest
is `sha256:482fe8c83bf2a210b91cea716389c0ef1fa9c53f4f86b55877ec79bd82958694`. Both rollouts match
effective values and all 36 rendered non-hook resources. All seven Deployments are healthy after
resumption. Build, adoption and rollout receipts are under `/tmp/opencode/v85-activation/` and
`/tmp/opencode/coverage-resume/`. These receipts supersede the historical pause and v85-hold entries
below.

At 10:06:13 UTC, v85 has 897 queued routes, one leased NorCal route and one successfully applied
NorCal route, with no v85 failures. Normal reconciliation has retired 832 older v84 route targets as
superseded. The first applied v85 NorCal result uses generation 155 and persists 144 classified
ordinary segment matches. This verifies actual execution and persistence, not just healthy pods; the
full campaign remains in progress. Oregon's existing build 156 Job remains active on its original
pinned updater image.

Helm 407 caps individual Workout log active duration to the exact timestamp timespan before any
display rounding. Full timestamp precision determines the end-minus-start interval; the minimum of
recorded provider duration and that interval supplies both the nearest-minute cell and
nearest-second active help. Desktop, collapsed mobile rows and expanded mobile details use the same
helper. An overreported 1:23:10 therefore displays as 1:23:09 when its exact timespan is 1:23:09.
Genuine lower provider durations retain their value. Stored provider data and aggregate/sort/filter
inputs are not rewritten by this presentation fix.

All 108 focused Summary/metric tests and 25 Swagger interceptor cases pass, alongside build,
formatting, CSP/CSS/table/role-loading guards. Regression cases exercise one-second overshoot,
fractional-second minute boundaries, lower active values, zero spans, source immutability and DST
instants. Twenty-four local and 24 published synthetic browser cases cover normal, overshoot and
minute-boundary data across light/dark, desktop/mobile and 12/24-hour clocks. Tooltips fit their
viewports, cells use the capped value, and no page errors occur. No real workout or preference
writes are used for verification.

The audited UI digest is `sha256:ce03e61cf8f0f783d53becd2459bdc01af2ea29f4fa545bff0953ed2977f1359`
under `dev-20261201`. Effective values and all 36 resources match; backend images are unchanged,
Coverage remains at zero replicas and the v85 hold remains in place. Receipts are under
`/tmp/opencode/duration-cap/`.

Helm 406 uses the user's revised duration tooltip order:
`9:38p - 12:28a | 2:50:40 timespan | 2:40:03 active`. The table value remains recorded provider
duration rounded to the nearest minute. The shared detail formatter covers desktop rows and mobile
details, preserving clock/time-zone formatting, precision and accessible labels. All 100 Summary
tests, 25 Swagger interceptor cases, build/format/CSP/CSS/table/role-loading checks pass. Eight
local and eight published synthetic browser cases verify both themes, viewport sizes and clock
formats, exact copy, bounded tooltips and zero page errors.

The audited UI digest is `sha256:a27b49342c33bf103c84a32b75413449ce7cab644c5f5fd4efa6ff4bbae8c341`
under `dev-20261201`. Effective values and all 36 resources match. Coverage stays at zero replicas;
backend images and the v85 hold are preserved. No real workout or preference writes are used for
verification. Receipts are under `/tmp/opencode/duration-tooltip-order/`.

Helm 405 clarifies Workout log duration help with the requested format:
`2:40:03 active | 9:38p - 12:28a (2:50:40 timespan)`. The table keeps provider duration rounded to
the nearest minute; exact active duration and end-minus-start timespan retain their independent
source values. Aggregate precision help is unchanged, while workout accessible labels include the
explicit terminology. The same detail formatter supplies desktop rows and mobile details. Existing
time-zone, original-offset and clock-format behavior is preserved.

All 100 Summary tests and 25 Swagger interceptor cases pass, along with build, formatting and
CSP/CSS/table/role-loading guards. Eight local and eight published synthetic browser scenarios
verify light/dark, desktop/mobile and 12/24-hour formats, exact requested copy, unchanged table
value, bounded tooltips and zero page errors. No real account settings or workouts are changed by
verification.

The audited UI digest is `sha256:910addc32e02ea12bb11c30ec45f6181c73cbeb6e2c29c5a55cbf9abd6dfd429`
under `dev-20261201`. Effective values and all 36 non-hook resources match; the only intended image
delta is UI. Coverage remains at zero replicas and matching v85 remains held. Existing backend
images and Oregon's active executor are not changed. Receipts are under
`/tmp/opencode/duration-tooltip/`.

Helm 404 adds the final negative-case guard for administrative stop handling: a control-channel
error cannot become a clean stop even if its wrapped cause matches the pause sentinel. Race-enabled
updater/controller tests pass, including that counterexample. The final updater digest is
`sha256:e82c57f3165f2ef36dff9d7cf8fa1bd3c857cb804f110758f885cee57b8d0fcb` under `dev-20261201`. The
audited updater-only rollout again matches effective values and all 36 resources. Oregon's
user-resumed executor is left running on its original image; Coverage remains at zero replicas and
v85 remains held.

Helm 403 fixes the updater's process exit status after an administrative pause. The application
already recorded the durable Paused outcome, but the updater returned its stop error to main,
producing Kubernetes exit code 1 and Error. Heartbeat pause/cancel causes now have distinct
identities. After a successful finish acknowledgement, a pure administrative stop returns cleanly
and logs an informational message; it does not relabel the region as promoted or succeeded.
Successful cancellation cleanup retains its clean exit. Processing/cleanup, control-channel and
finish-report failures remain nonzero, including joined real failures or shutdown without
administrative authority. Control termination evidence is preserved. Existing controller tests
already distinguish a successful executor Job from the stored Paused/Canceled application outcome.

Race-enabled updater/controller tests, repository-wide Go tests, generated checks, Markdown/privacy
checks and diff checks pass. Tests cover acknowledged and wrapped stops, cancellation, report
failures, real/combined failures, mismatched stop causes, ordinary shutdown and termination-log
preservation. No schema, SQL or matching-policy adoption is involved.

The audited updater digest is
`sha256:e84bb45f8bf3ab6213caf66b0542357419ad6aabbe683789a5f9b7c5940b02cf` under `dev-20261201`.
Effective values and all 36 non-hook resources match the rendered release; the only intended image
delta is the updater. Other six Deployments remain healthy and Coverage stays at zero replicas. V84
remains the live matching policy, with catalog/desired revisions 41/45 and no Coverage worker
database sessions. Source/build receipts retain the explicit v84 hold.

The user had resumed Oregon before reporting this issue. Its active build 156 executor continues on
the earlier image and was left untouched; this deployment did not resume, cancel, pause or replace
it. The originally reported Error pod had already been removed by the existing lifecycle at final
verification. Historical exit statuses cannot be rewritten; clean stop status applies to newly
created executors using the fixed image. Receipts are under `/tmp/opencode/admin-stop/`.

Helm 402 persists the user's global Coverage execution pause with `coverageWorker.replicas=0`. The
dedicated runner/reconciler pod is stopped; the ingestion worker has no Coverage executor. App and
all three OSM PostgreSQL nodes show no coverage-worker/matcher sessions, and no matcher-slot rows
remain. Jobs and completed coverage are preserved: there are no direct job cancellations, deletions,
claim edits or policy changes. Some parent/route rows retain Running labels and interrupted-attempt
leases until ordinary recovery; those labels do not indicate executing work while no Coverage worker
exists. The post-stop check records 1,431 queued route rows and three retained Running rows; two
leases were still unexpired at 06:06 UTC. The final 06:07:38 UTC check confirms zero unexpired
attempt leases, zero matcher slots and zero Coverage worker database sessions.

The Helm schema previously disallowed zero replicas. It now permits an explicit Coverage pause while
the public default remains one. Installer comments/README explain the generic setting without
operational history. Schema comparison confirms that only this minimum changes; other service
minimums remain intact. Helm tests, lint/render and diff checks pass. The audited rollout changes
only the intended replica value and expected Helm reference metadata; all 36 resources and effective
values match. Image tags/digests are unchanged and consistent. Other six Deployments are healthy;
Coverage is intentionally scaled to zero.

Oregon generation 156 remains paused, production matching stays at v84, and the catalog/desired
revisions remain 41/45. The v85 activation/persistence-adoption hold remains in force. Resume
requires explicitly restoring Coverage replicas. Receipts are under `/tmp/opencode/coverage-pause/`.

Helm 401 deploys the [focused OSM performance pass](osm-performance-improvements.md) after the
complete NorCal generation 20 run and preserves the user's Oregon/v85 holds. Commit comparison
confirms that the all-occurrence clipping logic predates the regression; its v22 change mainly adds
locality priority, and that stage already sets 64 MB of work memory. The worst identity templates
are unchanged between runs, so the observations do not support blaming all slowdowns on policy
complexity. No exact historical hardware/cache cause is claimed without unavailable per-query
profiling. The earlier read-only review is retained in ignored internal notes with these
corrections.

OSM writer pools and psql batches now use session-scoped defaults of 64 MB for `work_mem` and 256 MB
for `maintenance_work_mem`, preserving explicit overrides. PostgreSQL HA playbooks/configuration,
`shared_buffers`, pod limits and PVCs are not changed. The `shared_buffers` setting remains a
separate optional infrastructure startup/restart decision. Source inspection of
`homelab-k8s/vars/postgresql.yml` confirms the existing 128 MB default buffers and a high global
connection ceiling, so global `work_mem` is deliberately not increased.

Propagation uses primary-key-aligned composite cursors, four-link compression, checkpointed hook
discovery/application and edge verification. Rewrite uses 100,000-row units, narrow RETURNING
aggregation and retained bounded indexed probes, then separate
verification/swap/index/cleanup/statistics phases. A tested unrestricted hash-plan variant regressed
and was rejected. Clipping has indexed batch-edge geometry and 2,000-key units; sliver discovery
stages only eligible candidates. No output geometry, source lineage, final IDs or semantic
derivation revision is changed. Completed fences remain immutable.

OSM migration 012 adds revision/DDL/report/fence-sealed validation proofs and a metadata-only
prevalidated promotion path while preserving legacy publication. The audited migration changes the
schema from version 11 to 12, retains minimum runtime version 10, and appends only the legitimate
migration 012 Goose receipt. Existing routine/relation/column metadata and the route-catalog
publication state are preserved. Native tests reject post-validation data, DDL, report and fence
mutations. Small sealed promotion fixtures take approximately 40-80 ms; this is not a whole-NorCal
benchmark or a guarantee against ordinary reader lock waits.

Repository-wide Go tests, generated checks, geometry/retrace/hole/overlap fixtures, resized-resume
attribution tests, writer-session tests and promotion guards pass. A 500,000-segment synthetic
fixture preserves exact geometry/identity hashes and component membership: propagation took 214.6
seconds before and 174.4 seconds after; rewrite took 47.5 seconds before and 22.3 seconds after. The
comparison includes session tuning from 4 MB to 64 MB and separate fixture runs; small fixtures have
checkpoint overhead and are not uniformly faster. No unmeasured regional speedup is claimed.
Temporary key tables are analyzed; logical-path statistics use a larger sample target.

The API reads actual active unit intervals instead of overlapping phase spans and shows all
completed units, so the historical NorCal generation 20 hook display becomes 45/45 with 42 minutes
36 seconds rather than a final-pass count of 1/1 and about 4 hours 55 minutes. No historical control
rows are rewritten. Live read-only projection matches reconstructed retained events.

Audited final digests under dev-20261201 are API
`sha256:eb5e3dab4c5dd5b06b7ab23b45af022cd7a26d0547938848c1e689c6956bb939`, worker
`sha256:91bdb5e009e04901fdf1bbe7dcb37b5aee7d5df9cffdedf332f8b4bd58cf5c18` and updater
`sha256:a4aaed496df42a1b9feabd53f4c56e4b2a56927cfad0c5d47e2edd35e0da64d7`. The build context
explicitly pins `CurrentPathPolicyVersion` to v84, leaving the source v85 change staged and its
persistence adoption unapplied. Live descriptor remains v84 and the persistence body hash remains
`c8aa18f64bd960fc3524a9c87280430a`; no policy-driven reconciliation is activated. Separate
processing-admission overrides remain intact. UI digest is unchanged. Effective values and all 36
non-hook resources match; seven Deployments are healthy and current Harbor tags match deployed
references.

NorCal build 155 is active regional generation 20. Oregon build 156 remains paused at
residential-context checkpoint 230. All five existing Oregon stage fences match the new updater,
including completed import/postprocess, so a later explicit resume can retain the import and
committed frontage work; the deployment does not resume it. Public/config/OpenAPI/Swagger,
protected-route denials and direct API readiness pass. Receipts, benchmarks, migration preservation
snapshots and fence checks are under `/tmp/opencode/osm-focused-pass/`. Owned test/migration Jobs
are cleaned up after verification.

Roadside-footway policy v85 is implemented and verified in source but explicitly NOT activated in
production at the user's request, to avoid policy-driven reconciliation during NorCal
processing/promotion. No worker/API image was published or rolled out for this change, no production
function was replaced, and no production matching descriptor or reconciliation queue was changed. At
that verification point the live deployment was Helm 400; the read-only check confirmed v84 and the
persistence preimage `c8aa18f64bd960fc3524a9c87280430a`. Harbor's current API/worker/OSM/UI tags
still match deployed references; seven Deployments are healthy. The ordinary region-driven
reconciliation lifecycle is left alone.

The [roadside-footway contract](coverage-roadside-footways.md) describes the new width-aware,
same-side/layer/parallel public-geometry inference for unnamed generic footways near roads
advertising sidewalks. It protects independent named/park/ private/route/bridge/tunnel/cycleway and
unpaved-path evidence. Inferred footways support the road candidate and cannot return as ordinary
graph credit when their observed segment stays in roadside context. V82-v84 semantics remain
consumable; V85 inherits v84's classified service/access handling. Existing OSM generations and
source tags are not rewritten.

Repository-wide tests, generated/diff checks, synthetic full-route foot/bicycle evaluation and
prepared-payload tests pass. Read-only public-geometry calibration recognizes 24/27 targeted samples
across Hyannis, Tartarian, Zinfandel, Middlebury and north Spinosa; all six park-path controls
remain independent. Three samples remain unchanged under conservative geometry checks. No private
GPS replay is performed. Disposable worker integration verifies v82-v85 consumption, required
classification and source processing-admission behavior. Owned fixtures are deleted after
verification.

Fresh foundations extend only 015's processing-policy recognition/readiness pin and 016's
required/persisted display class to v85. Source/prefix fingerprints are deliberately refreshed. The
one-function effective persistence adoption is prepared under an exact preimage guard and passes
populated disposable rehearsal, preserving OID/owner/ACL/security/settings, unrelated routines,
relations/columns/ RLS, metadata/ledger and existing fixture identities/jobs. Its new body would be
`3b388c9b029ecf0791e79269adfc6b28`; prepared SQL SHA256 is
`a234358adc457a9ee154074a3b94eb93b7156575ed45c09b998c52666dd13b53`. That adoption has NOT been
applied to production; the separate undeployed processing-admission feature remains undeployed.
Schema version 33, minimum runtime version 32, migration baseline 27, and Goose versions 0-33 are
unchanged. Activation must be explicitly coordinated later; deploying the new producer/observer
would otherwise advance the descriptor and schedule another reconciliation. Receipts are under
`/tmp/opencode/roadside-width/`.

Helm 400 reorganizes the API from UI checkpoint `e8f5360b` into shared, public-account,
administrator and ordinary-user feature packages under `api/internal`, with colocated external tests
and reusable fixture support. The [API source layout](../api/README.md) and
[reorganization document](api-reorganization.md) describe ownership and Go's enforced import
boundary. The root constructs one shared runtime and composes handler methods with a compile-time
generated-interface assertion; operational entry points, OpenAPI/generated code, Swagger assets and
migrations retain their paths. Shared middleware and helpers live in the foundation. Private-field
JSON exclusion and singleton service lifetimes are explicitly guarded.

Repository-wide Go tests, the recursive API suite, generated checks, formatting and diff checks pass
without database opt-ins. All 233 baseline top-level API tests remain, plus three
organization/serialization/state-sharing guards. Production non-import/non-tag string literals,
including all SQL, match the checkpoint. Source references and contributing commands follow package
moves; one stale Go-test reference to the moved UI map source is corrected. Frontend implementation
and REST routes/payloads are unchanged.

The first disposable-database sweep records 1,191 passing test/subtest events and 18 skips alongside
failures. Fresh-clone checkpoint/refactored comparisons then separate fixture setup/order issues
from behavior: eighteen cases have matching outcomes, and Stats passes in both versions with its
required restricted role. Eleven distinct
account/auth/access/preferences/reset/Helm/generation/cleanup/ timezone/Stats cases pass before and
after. Seven old purge, map-readiness/fit, cadence and job-lineage assertions fail equivalently; the
dedicated preseeded durable-limit projection case remains unverified. No new paired discrepancy is
observed, and those baseline failures are not claimed as passes. The owned PostgreSQL fixture is
deleted after validation.

The audited API image is `sha256:50e07c481ecc7bd1e0222a8a5fc408ece8adc99e2416b171aef42924d6e90b0b`
under `dev-20261201`. Effective values/all 36 non-hook resources match, seven Deployments are
healthy and Harbor's current tags match deployed references. Direct API readiness returns ok; public
config/OpenAPI/Swagger and ten protected endpoint unauthenticated-denial checks pass with request
IDs and strict Swagger CSP. UI/worker/OSM pins and undeployed processing-admission compatibility
overrides are preserved. No database schema/function/ledger adoption occurs. Receipts and baseline
comparison logs are under `/tmp/opencode/api-reorganization/`.

Helm 399 anchors "Loading application components..." at the viewport's exact horizontal/vertical
midpoint throughout bootstrap, metadata loading and lazy workspace rendering.
`ApplicationLoadingMessage` portals the noninteractive message to the body so clipped/transformed
content containers cannot reposition it. Branding sits absolutely above the centered text and cannot
shift its anchor. Header, sidebar and announcement insertion or height changes no longer move it.
Contextual feature loading keeps its existing local presentation. Inactive retained tabs suppress
their viewport portal; readiness removes it, and existing keyboard focus handoff and modal-focus
protection are retained.

Verification passes 186 focused App/AdminApp/lazy-workspace tests, 25 Swagger interceptor tests,
typecheck/build, formatting and CSP/CSS/table/role-resource guards. Eight local and eight published
light/dark, 1440px/390px scenarios sample animation frames through configuration, sign-in, metadata,
header, single and multiline notices, pending-tab hide/reveal and viewport resize. Every sampled
generic text center stays within 0.1px of the current viewport midpoint, with only one visible
message, no hidden-workspace portal leakage, no readiness leftovers and no page errors. Domain
requests and notices are synthetic; no production announcements or account settings are changed by
the checks.

The audited UI image is `sha256:99f82717a90fced21546afb2a5404024e868a1482ae08f8052543ac8fa81e489`
under `dev-20261201`. All 36 non-hook resources/effective values match, seven Deployments are
healthy and Harbor's current tags match deployed references. Other image pins and compatibility
overrides remain intact. Receipts are under `/tmp/opencode/loading-position/`.

Helm 398 completes the role-resource UI refactoring from committed checkpoint `d1519460`. The
[planning, profiling and regression document](ui-role-refactoring.md) records motivation, the
original byte experiment, timed baseline, file ownership, bundle/CSS/caching boundaries, test matrix
and final measurements. Source/tests now live under `common`, `user` and `admin`, with a thin root
bootstrap and three top-level stylesheets. Shared modules do not import role implementations, and
ordinary/admin source never imports the other role. Existing references, mocks, documentation links
and recursive CSS/component guards follow the moved files; no compatibility-path aliases remain.

Authentication admits a dynamic role entry; public/unauthenticated admin entry loads neither role's
application resources. Initial selected-view code starts alongside its authenticated shell.
Profile/preferences initialization also runs in parallel with code: owner metadata is
session/principal-keyed and abortable, administrator metadata retains its independent QueryClient
and existing keys. Saved theme/default initialization is applied before layout. Workspace queries
still wait for component mount. Owner tabs/admin sections remain lazy inside their retained
workspaces, with focus handoff, modal-focus protection and explicit chunk-error recovery. Shared
deferred controls/table primitives have cohesive workspace-ui/table-ui chunks. MapLibre JS/CSS stays
a first-map dependency.

Final decoded initial resources are approximately 276 KB JS/62 KB CSS for public authentication, 519
KB/123 KB for Summary and 450 KB/85 KB for Accounts, versus 749 KB/213 KB originally. Original
stylesheet declarations/selectors were audited; image comparison caught and corrected shared
table-hover and generic keyboard/ disabled-state rules misclassified by simple class ownership,
state typography precedence and a late MapLibre group shadow. Of 53 comparable image pairs, 49 match
within a four-level per-channel tolerance; the others contain dynamic timestamp regions or two-pixel
rasterization variation.

All 1,499 UI tests (1,496 existing plus three lazy-workspace cases), 25 Swagger interceptor tests,
typecheck/build, formatting, CSP/favicon and CSS/naming/role graph guards pass. An import-excluded
AST comparison preserves 128 unchanged implementation/test bodies. Local before/after browser
coverage includes source validation, session revocation, announcement polling/busy/delete behavior,
36 table-menu placements, calendar/range interaction and real map controls in both themes and
narrow/normal/wide/short layouts. Published checks pass ten role/data- initialization/recovery
scenarios, 16 staged startup flows, eight Swagger new-tab/ cookie/CSRF/bearer scenarios, and four
real-map plus four session-action scenarios. Domain calls use synthetic interception without
production settings, outbound mail, ingest or private-GPS mutations.

Published cold median selected-view readiness under 4x CPU slowdown, 40ms latency and 10Mbit/s
improves from 4.601s to 1.304s for login, 3.685s to 3.384s for Summary, and 4.799s to 2.783s for
Accounts. Cold FCP medians improve from 3.924/2.660/2.816s to 1.060/1.184/1.052s respectively.
Three-sample warm readiness is mixed: 1.884/2.519/1.671s before versus 0.997/2.598/2.027s after.
Warm authenticated latency is not claimed improved; ranges, methodology, deferred first-use costs
and uncontrolled-host/sample-size limitations are retained in the refactoring doc. Intermediate
timing passes exposed the shell/data/page waterfall that motivated parallel initialization instead
of declaring speed from byte reductions alone.

Both standalone and mounted Nginx configurations validate. Successful assets alone receive public
max-age=31536000/immutable; published HTML/build metadata remain no-cache without ETags, missing
assets are real uncached 404s, and CSP is preserved. Helm tests and lint/render checks pass.
Regeneration reconciles three pre-existing installer README description spellings with canonical
comments; setting values are unchanged.

The final audited UI image is
`sha256:77b400f5f8f165ba938c51fbf1cb14b2c38be1e496dc526d0d3f93a0c896d243` under `dev-20261201`. All
36 non-hook resources/effective values match, seven Deployments are healthy and Harbor's current
tags match deployed references. API/worker/OSM image pins and the separate undeployed
processing-admission feature are preserved; no schema/migration adoption is involved. Receipts and
profiling artifacts are under `/tmp/opencode/ui-role-refactor/`.

Helm 395 unifies all five pre-layout startup states behind `ApplicationLoadingState`: public
configuration/session checks and each role's profile/preferences now show only "Loading application
components...". Saved preferences still load before the workspace appears, preserving the selected
theme and initial range. Login-button, feature/table loading and actionable failure feedback retain
their own context. Shared startup typography and busy semantics apply throughout; no loading-time
layout is revealed prematurely.

The shared `HeaderBrandLink` opens `/swagger` in a new, no-opener tab when either the header icon or
wordmark is Shift-clicked. Normal clicks still return to Summary or Accounts. Swagger uses the
existing same-origin HttpOnly cookies; its request interceptor reads the matching owner/admin
session's current CSRF token for protected writes, rather than caching a token across session
renewal. Explicit bearer authorization or manually supplied CSRF headers take precedence; public
sign-in/recovery requests need no existing session. No credentials are placed in URLs or persisted
by the shortcut, and no bearer session is minted. The embedded Swagger configuration retains strict
hash-based CSP, with every inline script/style covered by the CSP test. Normal API role, expiry and
CSRF enforcement is unchanged; no schema or migration adoption is involved.

Verification passes 195 focused React tests (App, AdminApp and HeaderBrandLink), 25 JavaScript
interceptor cases, the API package tests, typecheck/build, formatting and CSS/CSP/naming guards.
Local and published browsers verify 16 deliberately staged login/reload flows across both roles,
themes and 1440px/390px viewports: one generic message remains until configuration, session, profile
and preferences are ready. Eight local/published Swagger flows exercise real new-tab activation from
both icon and wordmark, no-opener behavior, HttpOnly cookies, cookie reads, matching/renewed CSRF
writes, explicit bearer precedence, expired-session rejection and normal home navigation with both
role cookies present. The existing 390px layout keeps its hidden wordmark; its shortcut check
expands to 1024px before activation, while Swagger is exercised at 390px. All domain requests use
synthetic interception; no production account settings or outbound mail are changed by these checks.
Zero page errors occur; the intentional expired-session cases return 401.

The audited UI/API rollout uses `dev-20261201` with UI
`sha256:d13254b6465cb22285a793c180a0e21a88faff42f109eaa5b6ea166cf3c853eb` and API
`sha256:07727621ef2746a9a22c4bd745d1b65843b98d3dd02320390afa3946f47827e5`. Effective values and all
36 non-hook resources match, seven Deployments are healthy, and current Harbor tags match deployed
digest references. Worker/OSM images and the separate undeployed processing-admission feature are
preserved. Browser and rollout receipts are under `/tmp/opencode/startup-loading/` and
`/tmp/opencode/swagger-shortcut/`.

Helm 394 keeps Revoke sessions visible for every Active registered user, enabled only after
session-availability refresh finds an unrevoked/unexpired session. Active users with no sessions,
revoked-elsewhere sessions or an expired last session retain the disabled item; Disabled/deleting
users and invitations omit it. Refresh and timer updates change disabled state in place without
shrinking the menu, and selection rechecks the current expiry. Existing CSRF, duplicate
serialization, failure handling and focus return are preserved; no tooltip is added and the API
contract is unchanged.

All 60 administrator-workspace tests, typecheck/build and CSS/naming guards pass. Local and
published light/dark 1440px/390px checks cover no-session users, deferred refresh, revocation
elsewhere, successful administrator-CSRF revocation, inactive user omission and last-session
expiration with the menu open. The action's DOM node is retained as it disables, with no invalid
DELETE or page/body-overflow errors. UI-only revision 394 deploys
`sha256:77b6548341fb365736c27d6c265460e31a67f411316db5040ce00014b7b0ada0` under `dev-20261201`; all
36 non-hook resources/effective values match, seven Deployments are healthy and current Harbor tags
match deployed references.

Helm 393 colors banner Expires values by time remaining: normal beyond 24 hours, domain-owned yellow
warning within the next 24 hours, and the exact shared Expired status gray at/after expiration.
E-mail n/a keeps its unavailable styling. Normal query polling reevaluates the current clock; no new
timer or loading replacement is introduced. The date cell's classes update in place without changing
text size or row metrics. All 1,484 UI tests, typecheck/build and guards pass. Threshold tests cover
just outside/exactly 24 hours and just before/at/after expiration. Local and published light/dark
1440px/390px checks poll structurally unchanged 50-row data while crossing both thresholds:
table/row/cell identity, vertical/horizontal scroll, 53px rows and table dimensions remain stable,
with zero row replacement or loading-overlay mutations. UI digest is
`sha256:2d88973eebc4ced19f0ba736f3b3bf85d4cb55feccd851e185470d461fab4065`.

Helm 392 fixes announcement row-menu placement by extracting neutral `TableActionMenuContent` and
`table-action-menu` styles. All seven row-menu sites in Announcements, Users, Regions, Sources,
Summary and Task history reuse the same align/side offset/collision policy; feature-specific
layers/focus handlers remain. Announcements no longer uses its separate 8px offset or omits the
shared side-aware translation. The old workout-owned shared class is removed and guarded against
reintroduction. The 1,478-case UI suite and guards pass. Local/published light/dark geometry checks
at 390px, 1440px and 2560px compare all three admin tables with menus below the row and flipped
above it in a short viewport. Integer anchors produce matching -1px right-edge offset and 11px side
gap; fractional anchors match the dropdown library's device-rounded coordinates. Sources' modal menu
interaction also passes. UI digest is
`sha256:b869cd5703cc339fd68b7d73cd8e5e8024672f97bc1beb9455839172635c6e7e`.

Helm 391 extends editor dismissal protection from the request phase to complete request/delivery
busy state: Discard and close are disabled and Escape/outside dismissal is ignored while
posting/sending/saving, including e-mail polling. Previously Discard could close the pending editor
without canceling queued mail. Terminal request/zero-success failures restore dismissal;
validation-only errors also permit Discard. Labels and wait cursors remain stable. Delete
confirmation is title-only Delete announcement?, no prompt/description, balanced divider/footer
spacing and equal-width Cancel/Yes with the shared red danger action. Cancel has initial focus;
pending deletion blocks dismissal and failed deletion keeps inline error feedback. The 95 focused
cases and local/published light/dark desktop/mobile checks verify 20px divider/action insets, equal
104px by 48px buttons, retry/success and all pending dismissal paths. UI digest is
`sha256:02e13b42f2090edca47521ae1c3130c2abc90224df04bcffd0feb3afbb03215b`.

Revisions 391-393 retain `dev-20261201`; each audited rollout matches all 36 non-hook
resources/effective values, seven Deployments are healthy and current Harbor tags match deployed
references.

Helm 390 removes the enabled accent underpainting from the announcement split control. Each button
face paints its own state over a transparent clipped parent, so disabled rounded corners blend only
with the disabled/dialog palette. Before/ after pixel checks at 1, 1.25, 1.5 and 2 density cover
both invalid and busy states: the prior UI has 542 colored fringe samples; local/published corrected
captures have zero across 3,808 sampled corner pixels. No pixel-offset machinery is added.

Source Save is disabled until its name and type-specific required values are present, and submit
repeats validation before any API/check request. New iCloud requires nonblank Apple ID, Password,
Cookies and Trust token; Path is optional. Persisted iCloud identities (including failed-create
retries) retain omitted blank credentials. Server Path needs a nonblank Path in both New/Edit.
Empty/omitted iCloud paths canonicalize to Drive root across OpenAPI/API/shared worker config;
explicit empty path in PATCH selects root, while omitted path retains its value. Root
checks/list/download use native `source:` with direct-child restrictions. Secret
encryption/redaction, immutable snapshots and local approved-root fences are preserved; no
schema/helper adoption is required.

All 1,476 UI tests, Go API/config/adapter/worker/database tests, vet, generated checks and CSS
guards pass. Native lifecycle/editor/root tests verify that missing required values create no source
or connection job, root responses validate, partial path edits retain credentials and rclone root
operations succeed with the local helper. The disposable fixture is removed. Local/published
desktop/mobile light/dark UI checks verify all required-field combinations, forced invalid submit
guards, root creates and blank-secret edits. The published sweep's browser-close timeout occurred
after all corner captures and the two light source cases; corner analysis and the two dark source
cases passed separately. Completed full OCI builds also needed a push-only retry after registry
manifest publication stalled.

API/worker/UI revision 390 deploys
`sha256:6cb0522265f0d813e7ca0542c7e434271530dc454d8c2be601b4b56466151f73`,
`sha256:21f43a2ea688d84e28f6fe7ece14abb85403a208de077b7161cbb627e9ab20d1` and
`sha256:bfedbe324303ebc8489b39a8ba11c888b8977082c7cc7635c80bb340b334ec98` under `dev-20261201`. All
36 non-hook resources/effective values match, seven Deployments are healthy and current Harbor tags
match deployed references.

Helm 389 removes tooltip help from context-menu actions, including disabled Edit announcement, and
deletes its unused wrapper CSS. Audit of 12 menu definitions and 46 action sites finds no remaining
action tooltip/native-title attachment. Field/table help and selection popovers retain their own
contracts. The 93 focused UI tests, build/typecheck and guards pass; local/published light/dark
desktop/mobile checks hover disabled actions through the help delay and confirm no bubble, while
visibility, disabled states, keyboard navigation and expiry guards remain intact. UI digest
`sha256:ac6aee7195bd7878885ec27a0ac87080695b320332cbc5ca6e4ce47992689f89` was deployed at revision
389 and the change is retained in revision 390.

Helm 388 formats shared outbound From headers with the fixed Workouts Explorer display name and
configured mailbox using the standard address formatter. The SMTP MAIL FROM remains the bare
configured address, and Message-ID generation retains its configured sender domain. The user's local
`api.smtp.fromAddress` change from sender@example.invalid to sender@example.invalid is explicitly
included in the audited values patch alongside the API image. No display name is stored in the Helm
sender-mailbox field.

Go API/config/database tests, vet, generated checks and whitespace checks pass. Loopback SMTP tests
verify the From header's parsed display name/mailbox, bare envelope and stable Message-ID domain
with two distinct configured senders. API revision 388 deploys
`sha256:ba0418da9bf3dcd394e0afba78d56dffea85262c89bb17477cbd0e8009f908df` under `dev-20261201`.
Effective Helm values and the deployed API ConfigMap both contain sender@example.invalid; the fresh
API pod references that ConfigMap without an overriding sender environment entry. All 36 non-hook
resources/values match, seven Deployments are healthy and current Harbor tags match deployed
references.

Helm 387 gives the shared mail sender/queue a structured `mail.Address` recipient. Known names
appear in To using standard quoting/MIME encoding; SMTP RCPT TO continues to use the bare address.
Blank/unknown names keep the existing address- only header. Recovery and announcement recipients
resolve the corresponding profile name, while registration/region notifications resolve the
administrator's own name rather than accidentally using the newly registered user's body payload.
Invitations before registration remain address-only because no name is known. The profile
projections use existing API access; no schema/helper/grant changes are needed. Stable Message-IDs,
high-importance headers, TLS and DATA acknowledgement behavior are retained.

Go API/database/migration tests, vet and generated checks pass. Loopback SMTP tests cover ASCII,
quoted/comma names, Unicode MIME names, blank fallback, exact bare envelope and header-injection
rejection. Isolated cloned databases verify the account/invitation/recovery lifecycle, registration
and successful/failed/retry region notification headers, announcement recipient names and full
readiness. The notification To assertions distinguish the administrator from the registering user.
All test SMTP traffic stays local; the disposable pod/databases are removed. API-only revision 387
deploys `sha256:f544630ae98b2544ec246b65cea85a952d07bb82a6829df66aba2b29999b5eaa` under
`dev-20261201`; all 36 non-hook resources/effective values match, seven Deployments are healthy and
current Harbor tags match deployed references.

Helm 386 keeps announcement primary labels fixed as Post/Send throughout request and delivery work,
including draft saves. The split control exposes `aria-busy`, disables both main/caret targets and
uses the wait cursor while busy. Validation- disabled controls retain their ordinary blocked cursor
rather than appearing busy. Submission coalescing and first-success e-mail completion are preserved.
The UI style guide and announcement specifications record stable action labels instead of progress
text.

All 93 focused administrator/announcement tests, typecheck, production build and CSS/naming guards
pass. Local and published light/dark 1440px/390px browser checks hold banner/e-mail requests open
and exercise the later e-mail polling phase and draft saving. Labels remain Post/Send, both targets
report wait cursors, control dimensions remain 112px by 48px, and duplicate submission creates no
second write. Validation-only disabled states are not marked busy. No page errors/body overflow are
observed. UI-only revision 386 deploys
`sha256:ddd171b9cbb392e4ac152d12430e080f95cef71cfcae36c69f8f192f093308ab` under `dev-20261201`; all
36 non-hook resources/effective values match, seven Deployments are healthy and current Harbor tags
match deployed references.

Helm 385 separates Delivery-based menu visibility from state-based availability. Edit remains
visible for both deliveries, disabled for Sent or actively sending e-mail. Every banner shows
Rescind, enabled only while Posted and unexpired; Draft/Expired/Rescinded banners keep it disabled.
E-mail omits Rescind entirely. Copy/Delete remain present for both types. API eligibility and
stale-clock guards from 384 are retained. The functional/admin specifications and shared menu style
guide record the clarified policy.

All 92 focused administrator/announcement tests, typecheck, production build and CSS/naming guards
pass. Local and published 1440px/390px light/dark browser checks verify complete ordered menu
contents, enabled/disabled states, stale expiration on menu opening/selection, and disabled Rescind
after successful rescission. No page errors or horizontal body overflow are observed. UI-only
revision 385 deploys `sha256:e24bf9c68462e779c9783fb9c7c914c0b3a8649ab22400bd16dece645c9fd0e2` under
`dev-20261201`; all 36 non-hook resources/effective values match, seven Deployments are healthy and
current Harbor tags match deployed references.

Helm 384 restricts Rescind to Posted banners whose expiration remains in the future. Draft, Expired,
Rescinded and e-mail records do not show the action. Menu opening refreshes eligibility against the
current clock, and selection checks it again before submitting. The command helper locks the record
and checks delivery, stored state and `clock_timestamp()` before mutation; ineligible requests
return 409 without changing the revision or writing announcement-rescind audit work.

Folded migration 032 and its strict readiness pin replace only `command_announcement`.
Exact-preimage adoption SHA256 `61768ddb724b2e0c804438f422319c54acedde20a4f2e749b8f30b83d7496b39`
was rehearsed on populated APP33/OSM11 data before live application. Function
identity/permissions/settings, all other routines, relation/column and row data, session/identity
records, schema metadata and ledger are preserved; wrong/repeated preimages are rejected. Live
command body MD5 is `d7d8f4e625e1d8c069622f5361d795ec`; APP33 and 34 Goose rows remain unchanged.
The disposable fixture was removed after native lifecycle/full-readiness checks.

All 1,471 UI cases, Go API/database/migration tests, vet and generated checks pass. Local and
published 1440px/390px light/dark browser checks cover every applicable status/delivery combination,
stale Posted data expiring before menu opening, expiration while a menu is open, successful rescind
and removal of the action after rescission. No page errors or horizontal body overflow are observed.
API/UI revision 384 deploys
`sha256:acf2253ab2edf3123ad3f6c025b74c954357ffd799cb92fd1fdbeb734c6f2c96` and
`sha256:e50dc7af17a13f33d03416e1fcf0c06b7ab08d58833f04208db85f20331eb488` under `dev-20261201`; all
36 non-hook resources/effective values match, seven Deployments are healthy and current Harbor tags
match deployed references.

Helm 382 corrects the announcement edit and e-mail completion contracts. Delivery is disabled on
Edit and immutable in the save helper; Copy creates a new ID and can change Delivery. Unsent e-mail
drafts now offer Edit, including terminal failed sends with zero successful recipients. Active sends
remain frozen with explanatory menu help, and any acknowledged recipient success makes e-mail Sent
and immutable. The first successful send completes the dialog without treating other recipient
errors as an overall failure. Remaining recipient work continues with its existing leases/retries;
successful recipients are not deliberately resent. First-success time remains stable as later
recipients complete. Historical partial successes are projected as Sent without stored-row rewrites.
Zero-success terminal failures remain drafts whose failed snapshot can be replaced by an edit;
unchanged retries retain recipient identities. Retry caches receive the new pending response so an
old failed result cannot prematurely end a new attempt.

Folded migration 032 changes only `announcement_json`, `save_announcement` and
`finish_announcement_email`, with matching strict readiness pins. Exact-old-body guards and a
repeatable-read transaction replace only those routines, preserving their OIDs/owner/ACL/search path
and all other routines, relation/column metadata, announcement/recipient/identity/session rows,
namespace, schema metadata, Goose ledger and separate processing-admission state. Populated
rehearsal used six announcements, recipient work and eight sessions; wrong/repeated preimages are
rejected. The guarded live transaction SHA256 is
`e44876d1eda423d70773a3aea021c2aafc9b0b0a7cd4a480860c5ceeb81f44ac`. APP remains at schema version
33, minimum runtime version 32, and migration baseline 27 with 34 ledger rows; no numbered migration
is added. The disposable fixture was removed after successful native lifecycle and full-readiness
checks before and after rehearsal.

All 1,461 UI tests, final focused announcement tests, Go API/database/migration tests, vet and
generated-contract checks pass. Native tests cover draft edits, delivery changes rejected in both
directions, idempotent saves, one success amid another recipient's error, stable first-send time,
legacy partial-success reads, frozen queued/sent content and zero-success failed-draft correction.
Local and published 1440px/390px light/dark UI checks verify menu availability, Delivery locking,
Copy changing delivery, pending-send protection and successful dialog completion with one of two
recipients sent despite another error. No real test announcement or outbound test e-mail is created
in production.

Revision 382 deploys API `sha256:614056ef138027a394e11b18272e1d5a890172577a2bef37410bb1e00a0f7df1`.
UI-only revision 383 adds the final guard that keeps Delivery locked once an initial Send has
created its record, even if zero-success failure leaves the Create dialog open; other fields can
still be corrected. Its UI digest is
`sha256:e13796662f344a96b82b777764492e6b0aa7e55716955c894139ed298563ac08`. Both retain
`dev-20261201`; all 36 non-hook resources/effective values match, seven Deployments are healthy and
current Harbor tags match deployed references.

Helm 381 adds `background-color: var(--canvas)` beneath the banner's existing CSS gradient. The
underlayer uses each theme's actual flat background rather than a pure-black assumption or
content-grid image; the opacity stops remain unchanged. The solid pink divider is approximately 10%
brighter in relative luminance than 380: dark #6b3356 (ratio 1.09964) and light #ecc9db (ratio
1.09974). Rendering remains ordinary CSS without canvases, observers or inline pixel corrections.

All 129 focused banner/control/application tests, typecheck/build and CSS/naming guards pass. Local
and published light/dark 1440px/390px checks at 1 and 1.5 density verify the new colors, backing,
spacing, icon/hit sizes, natural scrolling and session dismissal. Sixteen before/after image
comparisons deliberately put an alternating blue/white pattern underneath the banner; 1,468 vertical
pixel samples show zero change in the gradient and uniform color at each sampled x position. UI-only
revision 381 deploys `sha256:7c18fecc7143c1215661a14f2bd4b384b7964d172f08cba622f11f2bbef5b4c0` under
`dev-20261201`; all 36 non-hook resources/effective values match, seven Deployments are healthy and
current Harbor tags match deployed digest references.

Helm 380 replaces the banner's accumulated fractional-scale workarounds with ordinary CSS, per the
user's request. Both paint canvases, the alignment module and its six tests, the extra scrolling
wrapper, density/font/resize observers, inline pixel-padding/max-height/divider/icon-offset
variables, stacking corrections and overlay spacer are removed. The banner again uses its
domain-owned CSS gradient and a simple conditional one-pixel bottom border; no correction styles or
canvas nodes appear in the rendered banner DOM.

The solid pink divider uses `--announcement-divider-color`: dark #673052 and light #e1c1d3. Relative
luminance is 0.0560667 versus neutral gray's 0.0560671 in dark mode, and 0.5885063 versus 0.5886162
in light mode. The larger dismiss hover, shared circled SVG strokes, 16px content padding, 1rem
icon/text gap, session dismissal and natural scrolling remain. Other features' proven table/dialog
pixel alignment is untouched.

All 1,454 remaining UI tests, typecheck/build and CSS/naming guards pass. Local and published
light/dark 1440px/390px browser checks at 1 and 1.5 density cover single-line, multiline, wrapped,
stacked, absent and capped banners. They verify the plain solid pink border, luminance match,
absence of inline styles/canvases, spacing/icon/hit sizes, and dismissal across
reload/revision/session changes. Road Coverage/New visits and owner menus also pass with banners
present. UI-only revision 380 deploys
`sha256:5a00d15ec2fb5171aab917fe91b91184b65938892313669b393a444684cf4980` under `dev-20261201`; all
36 non-hook resources/effective values match, seven Deployments are healthy and current Harbor tags
match deployed digest references.

Helm 379 restores the normal caption-to-table gap for standalone table sections without search. The
shared caption margin reset had left Users flush against its heading divider; searchable pages
supplied their own gap through SearchField. A neutral immediate-sibling rule gives a directly
following table/viewport the same 16px gap, without reserving an empty search row or changing
searchable pages. Before/after local and published light/dark checks at 390px, 1440px and 2560px
confirm Users' gap changes from zero to 16px. Desktop Users table tops match the
Regions/Announcements search-field tops at y=148px; narrow layouts retain the gap relative to each
caption's wrapping. The 97 focused administrator/announcement/ Sources tests, build/typecheck and
naming guard pass, with no page errors or body overflow. UI revision 379 deploys
`sha256:3f53f9fc1b1af0b1c19320aac0a5016b933ef75859bc4869db048d24e40d81ce` under `dev-20261201`; all
36 non-hook resources/effective values match and seven Deployments are healthy.

Helm 378 applies the Road Coverage frame contract to the banner: an opaque base behind translucent
fill and a stationary opaque outline above scrolling content. The earlier raster checks inspected a
plain backdrop and did not exercise nearby layers. A deliberately overlapping blue workspace layer
demonstrated the missing protection: the prior release's divider could be overpainted, and a
translucent gradient could reveal the underlying blue at its last row even after stacking was
corrected. The banner now has a neutral opaque backing, a separate foreground outline plane, and an
owner-workspace stacking boundary below it. The requested gradient appearance is retained against
its intended base.

The 135 focused banner/layout/dismiss/application checks and CSS guards pass. Local and published
adversarial raster tests cover 32 light/dark desktop/mobile cases at 1, 1.25, 1.5 and 2 density with
ordinary/fractional text sizing: the old release fails the overlap probe, while the corrected
boundary remains solid with zero tinted intervening rows. Road Coverage/New visits and their menus
retain their behavior with banners present, and capped scrolling, dismissal, theme updates and
control dimensions pass. UI revision 378 deployed
`sha256:85d9bb45c81e9174ff017cb6aeea6fe9eb28782f4e1c16f4280cdd273ce24030`; its correction is
retained in 379. Current Harbor tags match deployed digests.

Helm 377 fixes a reproduced fractional-scale paint seam above the banner divider. CSS border
declarations and near-integral DOM bounds alone did not eliminate the blended pixel row. The
backdrop and opaque divider now share one device-resolution surface anchored to the viewport pixel
grid, with transparent overscan avoiding fractional compositor resampling. The divider retains the
semantic border color and is outside the scrolling message list. Density/font/size/theme changes
refresh the surface; ordinary layout and session dismissal behavior are retained.

`CircledIcon` centralizes the information, attention and dismiss circle/glyph strokes. Info
placement shares the dismiss icon's horizontal pixel phase to avoid apparent weight differences. The
hover circle grows from 36px to 40px while the glyph stays 28px and target stays 48px. Normal
single-line rows remain 60px; button top/right/bottom insets are each 6px and glyph insets each
10px. Pixel-hinted fractional layouts retain nominal content spacing without extra hover-driven
height.

The 1,460-case UI suite and final 135 focused layout/banner/control/application checks pass,
alongside typecheck/build/CSS guards. Local and published raster verification covers 32 light/dark
desktop/mobile captures at 1, 1.25, 1.5 and 2 device density with both ordinary and fractional text
sizing. Every divider pixel matches the exact solid border color, with zero intervening tinted rows.
Shared circle attributes/strokes match and maximum measured relative ring-thickness difference is
below 0.9%. Interactive checks verify centered enlarged hover, unchanged hit/icon/row sizes, session
dismissal/revision behavior, dynamic theme repainting, absent-banner collapse and capped-area
scrolling. UI-only revision 377 deploys
`sha256:7a4b54bee4cf602e2292d68223d86fb7ba0b6a3d17552cffb71e7788985ef8e6` under `dev-20261201`; all
36 non-hook resources/effective values match, seven Deployments are healthy and current Harbor tags
match deployed digest references.

Helm 376 gives the banner its own `--announcement-banner-color` rather than borrowing a report
token. The magenta horizontal gradient is 55% opaque at both edges and 95% from 30% through 70%
width, leaving icon/text fully opaque. The banner area has a bottom divider identical to the header
divider. Content keeps 16px top/bottom padding and a 1rem icon/text gap; the existing information
icon remains 28px. The shared notice-dismiss button gains a neutral circled variant: its right-edge
SVG matches the information circle while preserving the 48px hit target without increasing row
height. A single-line banner is 60px plus the area divider; multiline/wrapped text uses its natural
content height.

Dismissal records only announcement/revision keys and the sign-in session ID in browser session
storage. It survives polling/remount/reload, affects only that revision, and does not change server
delivery eligibility. New revisions and new sessions can show eligible messages again; blocked
storage still permits in-memory dismissal. Empty/dismissed areas consume no height or extra divider.
The UI guide now explicitly separates color examples from semantic token ownership.

All 129 focused banner/dismiss-control/application tests, typecheck, production build and CSS guards
pass. Local and published light/dark 1440px/390px checks cover single-line, explicit multiline,
wrapping, stacked and absent banners; exact gradient stops, 16px content padding, 1rem gap, matched
dividers, 28px circles and 48px expanded targets are verified. Clicking outside the visible circle
but within the target dismisses correctly. Reload/revision/session checks pass, mutating the
Consistency token does not change the banner, and no page errors/body overflow are observed. UI-only
revision 376 deploys `sha256:4dee2093f2a320eb70a0208adaeb51ad4dba803f6e844873f5e117783ce14780` under
`dev-20261201`; all 36 non-hook resources/effective values match, seven Deployments are healthy and
current Harbor tags match deployed digest references.

Helm 375 puts Users and Announcements on the same neutral `data-table-section--narrow` width policy,
retaining shared centering. The fixed announcement column widths are unchanged; all extra usable
table width goes to Audience. Delete announcement now uses the existing `danger-item` context-menu
style, matching Delete user in both normal and highlighted states.

The 75 focused administrator/announcement UI tests, typecheck, production build and naming guard
pass. Before/after local and published browser checks cover 390px, 800px, 1440px and 2560px in
light/dark themes. Section/frame edges match Users exactly; fixed columns retain their prior widths,
Audience growth equals total table growth, and destructive colors match the Users menu at
rest/hover. No page errors or horizontal body overflow are observed. UI-only revision 375 deploys
`sha256:eb31f7e8dbd6dc3ca537aea78c46c81df2cfd379f19d5b95d8c7389af48eda10` under `dev-20261201`; all
36 non-hook resources/effective values match, seven Deployments are healthy and current Harbor tags
match deployed digest references.

Helm 374 aligns the Announcements table with the shared row/action/status styling: 53px body and
measurement rows match Regions, status weight is 750, and e-mail Frequency/Expires use standard
dimmed italic n/a. The centered section, heading and search use 80% of the ordinary width.
Created/Expires are 13rem, Frequency 11rem and Status 8rem; Audience takes the remaining space and
narrow layouts retain an internal horizontal scrollport. Individual usernames have a help cursor and
full-name tooltip; All users stays plain without a tooltip or special cursor.

The API list resolves its selected ordinary-user profile names into optional `audienceUsers` before
search and pagination, including inactive recipients. Existing scoped announcement readers and
profile access remain in place; no schema/helper adoption is needed. A populated disposable APP
33/OSM 11 fixture verifies case-insensitive full-name search across two separate one-row pages,
inactive recipient resolution and existing authorization/mail/session contracts; the fixture pod is
deleted afterward. Go tests/vet and generated-contract checks pass. OpenAPI and the
feature/architecture references describe the enrichment.

Selected users now has the shared orange chevron with a full-height anchor and click-through glyph
target. Both Post/Send and its draft-menu trigger are disabled while any visible field has a red
validation frame. Correcting all marked fields restores them; whitespace does not clear an invalid
subject. Discard remains available, and untouched unfinished content can still be drafted before
validation.

All 1,452 UI tests and the final focused announcement checks pass, as do typecheck, build and
CSS/naming guards. Local and published light/dark browser checks at 390px, 1440px and 2560px verify
centering/20% sizing, individual full-name hover and search, plain All users, column dimensions,
matching row/status metrics, n/a styling, the selected-user chevron, and validation gating for
audience, Message, Expires and Subject. Invalid programmatic submission produces no write; no page
errors or horizontal body overflow are observed.

API/UI revision 374 deploys
`sha256:797dc14c0ca5de88f65cc2600489aab3031371158d6738d797d67e86c7f8c40d` and
`sha256:ca9b2034056f1f2694f7b28205ae032557862fb65b70b597ff876b195a555b76` under `dev-20261201`. All
36 non-hook resources/effective values match, seven Deployments are healthy and current Harbor tags
match deployed digest references.

Helm 373 refines Create/Edit announcement. Selected users is a solid-border, pointer-cursor dropdown
input with white selected text in dark mode and readable normal text in light mode. It starts
unmarked, validates after its first focus/blur interaction once the picker closes, and still
validates untouched input on Post. The renamed Select users popup shares neutral
`CheckboxPickerHeading`, `CheckboxPickerActions` and `checkbox-picker` styles with Show workout
types and Workout column filters. Title insets, compact actions and All/None typography match;
shared delayed help reads Select all or Deselect all. Cancel/outside dismissal still discard draft
selection and Save commits it.

Error content is mounted only when an error exists. The footer is full-bleed with balanced inner
action insets. Discard and the complete split Post/Send control are both 120px by 48px; the split
control has one rounded silhouette, no internal border, a larger dropdown glyph and separate hover
targets. The draft menu spans the paired actions. Expires uses the same two-column grid/gap as
Frequency and the other fields, stacking on narrow layouts.

All 1,448 UI tests, typechecking, build and CSS/naming guards pass. Local and published light/dark
browser checks at 390px, 800px and 1440px compare the picker against Show workout types, verify both
All/None tooltips, transactional selection, initial/blur/Post validation and conditional errors.
Measured footer action insets are 20px on all three sides, draft-menu edges match the paired buttons
and the hour/Frequency left-edge delta is zero. Banner and e-mail variants retain their form
contracts, with no browser page errors or horizontal body overflow. UI-only revision 373 deploys
`sha256:d12825c0c2ea738fb3aca2f9093222cc928615ae4a87c673f0e600fddfe947ba` under `dev-20261201`; all
36 non-hook resources/effective values match, seven Deployments are healthy and current Harbor tags
match deployed digest references.

Helm 372 standardizes table empty copy through the neutral `tableEmptyMessage` helper. Unfiltered
results say "No [items] to display."; only nonblank search terms use "match this search", and
explicit filters can use "match these filters". Whitespace-only search is blank. The audit covers
Users, Sources, Announcements, Regions, Workout log, Road Coverage, New visits, New Coverage
results, Task history, configuration and updater tasks. Zero-step progress reserves one row for its
centered empty message; loading/error states stay separate.

Delivery, Audience, Importance, Frequency and Preferences fields already use the shared styled
select. Its normal glyph now matches Date range/Base map at 19.2px and the theme's orange accent.
Only compact time selects retain the 13.6px glyph, also accented. Standard fields remain 48px high
and time fields 32px; narrow time widths, selection, focus and menu anchoring are preserved.
Disabled indicators retain the muted disabled color. The native-select wrapper fallback also uses
the orange glyph without replacing native select behavior.

All 1,446 UI tests, typechecking, build and CSS/naming guards pass. Local and published 1440px/390px
light/dark browser checks exercise all audited empty states, blank/whitespace/real search, active
history filters, keyboard selection, compact time choices, disabled indicators and exact color/size
agreement with Date range. No page errors or horizontal body overflow are observed. The functional
specification and UI style guide record both shared contracts. UI-only revision 372 deploys
`sha256:23d101ac2e8d7565ce7358c3be0c4738fccd7b533278fd919d3dfcff9d94ec41` under `dev-20261201`; all
36 non-hook resources/effective values match, seven Deployments are healthy and current Harbor tags
match deployed digest references.

Helm 371 corrects the interpretation of the page-caption width requirement. The three-digit minimum
in 370 is superseded: both number slots now reserve the applicable maximum page number, so totals of
2, 12 and 123 use one, two and three digits respectively. Regions derives its unfiltered reservation
from the selected Show all mode, not the entire catalog. Paging within that mode stays fixed;
switching modes resizes the slot. Existing search reservations remain scoped to that mode. Table
centering, symmetric 16px caption-side gaps and 8px inter-button gaps are retained.

All 1,440 UI tests, typechecking, build and naming/CSS guards pass. Synthetic local and published
browser checks in light/dark at 390px, 1440px and 2560px walk every page from 1 through 23 in the
checked Regions mode, then verify that unchecking returns the slot to its original one-digit width
and button positions. Caption widths are 62.83px, 78.20px and 62.83px across
unchecked/checked/unchecked; every page within the 23-page mode has identical first/previous button
X coordinates. Announcements checks exercise totals of 2, 12, 123 and 1, verifying stable paging
within each total and deliberate repositioning when the total's digit count changes. All three
administrator table sections remain centered with no horizontal body overflow or browser page
errors. The functional specification and UI style guide reflect the corrected contract.

UI-only revision 371 deploys
`sha256:c99735a04d6feb673f6a46253f628167c2a4864c5435afac119c3d174dc5ab5d` under `dev-20261201`. All
36 non-hook resources/effective values match, seven Deployments are healthy and current Harbor tags
match deployed digest references.

Helm 370 corrects the centering regression in 369: extracting `.data-table-section` had dropped the
auto inline margins previously supplied by `.workouts-section`. The neutral section now owns its
positioning and centering. Published 2560px checks show equal 516px inner-content gutters for Users
and 396px for Regions and Announcements; 1920px checks show 196px and 76px respectively. The
previous 1440px check missed the wide-layout regression because those sections filled the pane.

The shared pager now reserves at least three digits for both current and total page numbers,
including callers without an unfiltered-total override. Larger known counts expand the sample. Only
that hidden sample determines the caption slot's width; the live label is centered independently,
preventing tiny font-glyph rounding differences from shifting buttons. Each gap between the caption
slot and its button group is 16px, twice the existing 8px inter-button gap. Footer checkbox presence
does not affect the rule. Browser checks confirm identical first/previous button X coordinates for
`Page 1 of 1`, `Page 1 of 123` and `Page 123 of 123`. Narrow layouts retain their existing wrapped
button groups.

All 1,439 UI tests, typechecking, build and CSS/naming guards pass. Local and published browser
checks cover all three administrator pages at 390px, 1440px, 1920px and 2560px in light/dark themes,
with zero page errors or horizontal body overflow. Additional local checks cover Road Coverage/New
visits, Summary, Sources and OSM progress. The functional specification and UI style guide record
the shared centering and caption-spacing contracts. UI-only revision 370 deploys
`sha256:0fa3f6a88b6756c2f98f37d552164585d970bcb9178d081558ed2d054aa8295e` under `dev-20261201`; all
36 non-hook resources/effective values match, seven Deployments are healthy and current Harbor tags
match deployed digest references.

Helm 369 audits all nine standard-table instances: Users, Data Sources, Regions, Announcements,
Workout log, Stats reports, New visits, Road Coverage and OSM job progress. `DataTable`,
`TableCaption`, `TableFooter`, `TableEmptyMessage`, `TableDialogContent`, `TableViewport`,
`TableCellValue`, `SearchField`, `TextAction` and table-layout helpers now own the shared
presentation under neutral names. SearchField also serves Helm configuration. Shared classes,
row-action headings, state/spacer rows, measurement attributes and layout variables lose their
original workout/region/coverage ownership; no old-name compatibility aliases remain. Business
containers, column widths, workout filters, task-specific progress layout and mobile cards keep
their actual feature contracts. The UI style guide makes neutral naming an explicit rule for widely
shared UI, with a source guard against reintroducing the old shared identifiers in components, CSS
or tests.

Announcements now uses the same caption/plain-link action and outer footer as Regions, renders
actual records without invisible filler rows, and reserves table capacity in the shared viewport.
Desktop comparisons show identical heading, search, frame and paging positions; both themes share
the same transparent, borderless action styling. Mobile retains each workspace's navigation flow and
wrapped footer controls. Summary's full-width navigation preserves its filtered count alignment and
its existing mobile card alternative.

Verification passes all 1,435 UI tests, the final 208 Regions/Summary cases, typechecking,
production build and CSS/naming guards. Local and published browser checks cover 1440px/390px
light/dark layouts, empty/single-row administrator tables, 50-workout Summary, natural-height
Users/Sources, 58-step progress, configuration search and dialog actions. Road Coverage and New
visits retain all 25/50/75/100 rows per page, a bounded scrolling viewport, equal 48px Latin/CJK
rows and the alternate-language help. The published Coverage sweep reached its command time limit
after 14 successful combinations; the two remaining dark/mobile 75/100-row combinations passed
separately. Browser fixtures intercept API requests with synthetic data; they do not publish
announcements, send mail or change user data.

UI-only revision 369 deploys
`sha256:c5c5422bac71a5a8cc40466e884b08dada18ec2fcb916abb919815139063a65a` under the existing
`dev-20261201` tag. Audited effective values and all 36 non-hook resources match; seven Deployments
are healthy and all four current Harbor tags match the deployed digest references. No schema or
backend image changes are part of this rollout.

Helm 368 implements Operations > Announcements using the Regions caption/search/ fixed-row table and
Add a source form composition. It includes the requested
Created/Audience/Delivery/Frequency/Expires/Status columns, default sorting, revision-fenced banner
Edit, either-delivery Copy/Delete, Rescind and split Post/Send/Save as draft actions. Active-user
audience selection is transactional, column-first, one/two columns with five visible rows, All/None
and Cancel/Save. Importance is Informational/Attention! for both deliveries; Banner Frequency sits
to its right and e-mail Subject precedes Message. Expiration uses admin-local date plus
hour/minute/AM-PM, default now+48h floored to midnight, validation on changes/ Post and a date-only
error frame. Message preserves pointer caret placement, otherwise focuses at its end; empty blur and
request failures retain their editor.

Owner banners occupy a full-width shell grid row directly below the authenticated header and above
every sidebar/content pane. Browser measurements confirm 16px inset, 32px icon/text gap, centered
SVG importance/text groups, white 16px text and Consistency magenta at 70% background opacity,
including explicit newlines and mobile wrapping. They are absent from login/admin screens.
Session/revision receipts implement Every sign-in, Next sign-in only and Now + every sign-in, with
expiration, draft withdrawal, rescission, deletion and repost eligibility.

Four private RLS tables and nine narrow security-owner routines are folded into 032 without a
numbered migration. The populated native adoption preserves old routines,
relation/column/storage/ACL/RLS metadata, principals/sessions, namespace,
schema33/minimum32/baseline27, Goose0-33 and separate processing-admission state. Live guarded
adoption uses SHA256 `dc2bef9c5ed82f9d73a95246bca3ffa1bbf685a7d1de934d7a206bb7fc79e7fa`, retains a
private schema preimage and creates no announcement/mail work. New API readiness verifies table
isolation and exact helper bodies/ownership/privileges.

E-mail fan-out uses privately leased per-recipient work, stable Message-IDs, acknowledged Sent
timestamps, bounded retries and immutable delivery snapshots. Attention! emits Importance:
high/X-Priority headers; subjects are MIME-encoded when needed. Inactive recipients fail without
sending or falsely becoming Sent. Native API/role/session/audience/expiry/repost/CSRF/SMTP tests,
full Go checks/vet, generated checks, 216 UI cases, typecheck/CSS and production builds pass. Local/
published light/dark desktop/mobile browser fixtures exercise audience drafts, Banner publishing,
e-mail failure/retry/actual completion and owner layout across Summary/Map/Stats. The real admin
table and create/discard dialog return HTTP 200 without domain writes; zero real announcements were
created or e-mails sent by testing. The disposable fixture is removed.

Full API/UI images are pinned to
`sha256:d7672c765d7bfc858fa304dde0b0f10c259e2298cfa538dd1199615ad8e91a20` and
`sha256:6f72ad86a4692d754c1662b3dc8f84e9a4342f0214fbfd6d4a4da4b4edd7c735`. All 36 non-hook
manifests/effective values match; seven Deployments are ready and Harbor current tags match deployed
pins. Functional/admin/architecture/migration specifications capture the complete contract and user
clarifications. Receipts and guarded adoption/backup files are under `/tmp/opencode/announcements/`
and `/tmp/opencode/dev-20261201/`.

Helm 367 changes the Manual sync source type/status separator from slash to pipe, for example Health
Auto Export — iCloud Drive | Connected, Automated sync. The existing iCloud source test, production
build and local/published light/dark 1440/390px browser copy checks pass. The UI image is pinned to
`sha256:1246fd61b58a08e6173a63a149e0035514510a471b999f125e1fe4a1030cdbe9`. All 36 non-hook
manifests/effective values match, seven Deployments are ready and Harbor's current tags match
deployed pins. Receipts: `/tmp/opencode/source-separator/`.

Helm 365/366 address the user's follow-up that geometric SVG bounding-box centering did not look
centered. Zoom controls now draw circle and marks together in one 44x44 SVG/button grid, using
symmetric 2px strokes with an approximately one-pixel shorter visible span. No independent CSS
circle/font baseline alignment is involved. Published PNG analysis of 32 symbols in light/dark,
desktop/mobile and 1/1.25/1.5/2x device scales measures alpha-weighted symbol centers against
painted frame bounds, with a maximum 0.039118 CSS-pixel delta. Native zoom/disabled behavior remains
valid.

The boundary-map module failure is reproduced with an old hashed MapLibre URL: the previous SPA
fallback returned HTTP 200 HTML. Both image and Helm-mounted Nginx configurations now give missing
assets HTTP 404 and uncached build metadata, retaining CSP. A map-module failure probes metadata; a
confirmed newer build allows one reload per five-minute window and restores a same-session
region/table view. Same/older/offline/repeated failures offer Reload page rather than looping;
ordinary geometry/style failures retain Retry. Map creation waits for the modal host and retained
canvases/focus behavior continue through dismissals and theme changes. Unit tests cover metadata,
throttling, session/TTL/storage guards and restoration; published fault injection covers normal,
changed-build, unchanged-build and still-missing modules. The real administrator boundary map loads
NorCal successfully with the configured Streets style and public geometry, then the test signs out.

Manual source copy now uses Automated sync; both Scope descriptions omit ending periods. Open
menu/select triggers explicitly retain pointer hit-testing/cursors, and closed menu animations stop
so Radix cannot retain stale closed overlays. Date range, Base map and calendars share a 12px popup
offset. The custom-range dialog derives its desktop width from two 19rem calendar fields: both
fields and popups measure 304px; stacked narrow fields/popups match at 332px in the 390px fixture.
Mouse toggling, keyboard/ISO/range-completion and first-weekday behavior are verified in both
themes, all date orders, desktop/mobile and short viewports.

The full UI image is `sha256:83a6d3f9163fe2230996a3720393c798b437e4ffcd9b5fba5dc3c4dce095f50d`. Helm
365 deployed the UI/image changes; live HTTP validation then identified the mounted Helm Nginx
override, corrected in Helm 366 without changing image pins or effective values. Native Nginx HTTP
preflight now mounts the rendered Helm config, and a regression test checks both config sources.
Helm tests/lint/render, 400 UI tests plus focused recovery rechecks, typecheck, CSS/generated checks
and builds pass. Live old/missing module URLs return 404, valid JS returns application/javascript,
build metadata returns no-cache JSON without ETag, and CSP remains present. All 36 non-hook
manifests/effective values match; seven Deployments are ready and Harbor current tags match deployed
pins. Temporary static-test resources are removed. Receipts are under `/tmp/opencode/zoom-boundary/`
and `/tmp/opencode/dev-20261201/`.

Helm 364 replaces Map's zoom font glyphs and shared -3px optical offset with decorative SVG paths,
centered at (12,12) in matching 24x24 viewboxes. The native MapLibre buttons retain their accessible
names, click handlers, disabled state and circular theme/focus treatments. CSS grids center the SVG
viewports without font metrics or pseudo-element glyphs; the existing CSS guard now enforces that
contract instead of the obsolete offset.

CSS checks, typecheck and production build pass. Local and published browser verification at
1440/390px in light/dark and 1x/2x device scales measures exactly 0px horizontal/vertical delta from
each symbol center to its circular button center. Actual zoom-in-to-maximum, zoom-out and zoom-in
restoration work with no page errors. The full UI image is pinned to
`sha256:e966e6932900cc4a0e1327914273fcf1a88af052170466e4c97c44cdcb3747c9`. All 36 non-hook
manifests/effective values match; seven Deployments are ready and Harbor's current tags match
deployed pins. Receipts are under `/tmp/opencode/zoom-svg/` and `/tmp/opencode/dev-20261201/`.

Helm 363 disables manual Start sync in Specific date range mode until both required canonical dates
are valid and ordered, including same-day ranges. DateInput validity callbacks recheck the pair on
draft edits, calendar selection, Clear and automatic end-date completion. Returning to New data only
removes the date requirement; re-entering bounded mode resets empty fields to disabled. Submit-time
validation still rejects invalid requests if interaction is bypassed. Source selection, request
fields and ingest-pending behavior retain their contracts.

The saved firstWeekday now travels with date-format presentation context to every shared calendar.
Monday/Sunday preference controls weekday headers, month-grid offset and Home/End navigation rather
than browser locale. Updating the preference also updates an already-open calendar while retaining
its selected date.

All 408 shell/Data sync/date/calendar/custom-range tests, typecheck, generated/CSS checks and
production build pass. Local/published light/dark browser fixtures cover 1440/390px, all date
formats, empty/partial/invalid/reversed/same-day/later ranges, calendar clearing/completion and mode
reset. Monday plus Sunday/short- viewport checks confirm preferred headers and first cells
throughout Data sync and Summary/Map/Stats custom dialogs, with right alignment and tab shortcuts
intact. No ingest is submitted by these browser checks. The full UI image is pinned to
`sha256:9986bfa6aab3a496a3818a1ee0a81f8790c93ac113a4a07956ab7d02f5ae87d4`. All 36 non-hook
manifests/effective values match; seven Deployments are ready and Harbor's current tags match
deployed pins. Receipts are under `/tmp/opencode/date-validity/` and `/tmp/opencode/dev-20261201/`.

Helm 362 implements the approved app-controlled shared calendar. Browser-native calendar alignment
follows the native locale direction rather than author CSS, so DateInput now anchors a themed grid
popover to the full field's right edge. Its invisible native date input retains ISO FormData and
required/min/max/step constraints; formatted text entry, forwarded refs, one field Tab stop,
date-order preferences and synchronous paired-end completion remain. Mouse selection keeps field
focus; arrow/week/month/year navigation uses an active grid descendant. Escape/Tab dismiss
immediately without leaving an animated stale popup or closing the owning custom-range dialog. Short
viewports retain collision handling, scrollable days and opaque sticky month/weekday/action chrome.

The Data sync Specific date range shortcut issue was the registry's displayed- editor guard, not
focus moving into a field. Shared date entries explicitly opt into unfocused shortcuts, while
focused entry and an open calendar retain their keys. Real shell/Data sync tests and browser checks
verify 1/2/3/4 switching from the radio without changing date drafts, and preserve modal/menu/editor
guards.

Shell/Data sync suites (380 cases) and focused date/calendar/shortcut verification (67 cases) pass,
including canonical ISO changes, all three date orders, leap/year boundaries, range/step/required
validity and range completion. Typecheck, CSS guards, generated checks and production build pass.
Local/published browser fixtures verify Data sync plus Summary/Map/Stats custom dialogs in
light/dark at 1440/390px, all date orders and short viewport collision/scroll behavior. Popup
right-edge deltas are 0-0.453125px, with working mouse/keyboard selection, focus, paired completion,
Escape ownership and no page errors.

The full UI Dockerfile image is pinned to
`sha256:4563baeda8f3af409686099d1752b78eae408eadf796eac9f6b00d7d9bd59802`. All 36 non-hook
manifests/effective values match, seven Deployments are ready, and Harbor's current tags match
deployed pins. Receipts are under `/tmp/opencode/date-picker/` and `/tmp/opencode/dev-20261201/`.

Helm 361 reduces attribution scan units toward under 10 minutes. New York build 154's durable events
showed maxima of 13m35s for park tags at 750K, 29m16s for education at 750K and 18m35s for sliver
discovery at 500K. Park/discovery limits become 250K and education becomes 200K. Sliver apply stays
at 500K because observed application batches across recent regions finished within 3s. Row-rate
projections are approximately 4m32s/7m49s/9m18s respectively, not post-change production timings.

Operational rendering changes only known batch/count literals; canonical SQL and its completed-stage
fences remain unchanged. Retuning replans remaining counts under the generation fence, without
moving the UUID cursor, rows processed or durable batch count. Disposable PostGIS tests compare
canonical output against 3-to-2 unaligned checkpoint resumes, preserving geometry, IDs, bilingual
tags and fences while testing ownership/completed-stage rejection and phase transitions. Go
checks/vet, generated source and documentation-size consistency checks pass. The rebuild guide is
now deployment-neutral; historical build/PVC observations move to this document, and a regression
guard rejects them in the guide.

The full updater image is pinned to
`sha256:20ce58afc73c40790cd557af1e9e0dec4bcdeaaea37710b1ce52ff1605b932d7`. All 36 non-hook
manifests/effective values match and seven Deployments are ready; Harbor's current tags match
deployed pins. No production schema adoption occurs. New York's existing Job retains its loaded
image/limits; new Jobs or compatible checkpointed resumes adopt the revised policy. The disposable
fixture is removed. Receipts and measurements are under `/tmp/opencode/attribution-batch/`.

Helm 360 balances Summary's Date range spacing at 16px above/below the control, including normal
notice flow, and uses 16px between Data sync's primary panels: Manual/Automated, selected-run
detail, history and notification/error panels. Existing nested-control spacing and shared
administrator notices are retained. CSS guards and the production build pass. Before/after plus
local/published browser measurements in both themes at 1440/1024/768/390px confirm every requested
gap, with no selected run, with selected detail and with multiple notifications; no page errors or
horizontal overflow. The full UI image is pinned to
`sha256:641cf56a18456fc6a27cf4b1d8ebe7d59f9a98dfbf6ef4065b0dbea29d15f042`. All 36 non-hook
manifests/effective values match and seven Deployments are ready. Receipts are under
`/tmp/opencode/panel-spacing/`.

Helm 359 aligns Summary and Data sync's top padding with Map/Stats using the existing `--space-4`
token. Before/after browser measurements confirm their prior 20px gap becomes 16px below the
application header divider; both side-by-side Manual/Automated panels share the Date range controls'
desktop inset. Other Summary spacing and horizontal/bottom page padding are preserved. Mobile keeps
its Back to Summary link and stacked panels in normal flow, now starting at the same 16px page
inset. The shared UI guide records this composition contract. CSS checks and production build pass.
Local and published browser checks cover light/dark at 1440/1024/768/390px, with exact desktop gap
equality and no page errors or horizontal overflow. The full UI Dockerfile build is pinned to
`sha256:b354f0dd9db48ba860726f144458896f1a4fb53e2b98a9ba610f89ac385cff2e`; all 36 non-hook
manifests/effective values match and seven Deployments are ready. Current Harbor tags match deployed
image references. Receipts are under `/tmp/opencode/tab-spacing/` and `/tmp/opencode/dev-20261201/`.

Helm 358 repairs NorCal cancellation after the PostgreSQL failover. Initially the failed update's
cleanup was queued behind New York's single processing slot. After New York was paused, replacement
cleanup Jobs repeatedly failed the global writer's foreign-lock check: a remaining `psql` session
running `attribute_slivers_batched(154)` held two RowExclusive locks in `osm_build_154`. Each Job
used backoffLimit 0/restartPolicy Never; the controller's retained-image cleanup loop created the
accumulating failed Jobs/pods. NorCal's build 121 still had logged/unlogged schema objects on the
current primary despite empty imports.

Stopped-candidate cancellation now has one bounded independent cleanup lane, confirms prior pods
stopped, rotates its capability/Job identity, uses the current approved executor image and fences
the owned build with its generation lock. It checks the writer is primary, aborts only unpromoted
data, marks missing-schema metadata failed idempotently, and independently verifies cleanup plus
termination before finalizing. Cleanup sessions use a separate application name so future global
updater ownership does not terminate them; unrecognized foreign writers still fail the global fence.
Processing/promotion and deletion remain serialized. Legacy failed cleanup executions requeue into
the fixed path with a short backoff.

The public queue projection now displays Waiting for unadmitted cancellations, with Waiting for
cancellation capacity in progress and disabled repeat-cancel actions. Canceling is reserved for
admitted work; queue time does not tick the execution clock. New Job names use `osm-process-` for
processing and `osm-cleanup-` for cancellation/deletion, a sanitized provider-free region slug
capped at 20 characters, a known build ID or `new`, and a short attempt suffix for retained retry
logs. Request UUID labels and UID/capability fences remain authoritative.

Real disposable PostgreSQL tests cover occupied processing slots, one independent cleanup,
stopped-pod/UID/capability fences, old-image retry adoption, backoff, unverified cleanup receipts,
missing schemas, empty unlogged contents, already failed candidates, owned-generation locks, foreign
requests, promoted-data protection and preservation of another updater's live global lock/session.
The existing controller pause/resume/deletion suite, Go package checks/vet, generated source checks,
167 Regions/admin UI cases, production builds and Helm docs/tests/ lint/render checks pass.
Local/published 1440/390px light/dark fixtures verify Waiting-to-Canceling transitions, disabled
actions, frozen queued time and focus.

The full API/worker/OSM/UI builds roll out at Helm 358. The fixed executor
`osm-cleanup-norcal-121-8ae8e5cb` succeeds: OSM build 121 is failed with Canceled by administrator
and its schema is gone; NorCal active generation 82 remains active. The New York build 154 and its
existing SQL session are preserved. At the user's urgent request, dispatch is temporarily stopped
before physical pod cleanup. Failure evidence is archived, then 48 failed `osm-cleanup-*` Jobs/pods
and one legacy cleanup-mode `osm-region-*` Job/pod are removed with UID preconditions. No failed
cleanup pods remain. The controller returns to one ready replica and finalizes the application
request as Canceled, not resumable, with its slot released. All seven Deployments, 36 non-hook
manifests and effective values match; current Harbor tags match deployed image pins. No
application/OSM schema adoption is part of this rollout. Receipts are under
`/tmp/opencode/cancellation/` and `/tmp/opencode/dev-20261201/`.

Helm 357 updates the Storage Usage message to the requested exact text, **Per-database storage
metrics not available**. The API supplies this message to the existing shared display; all 14
storage UI tests and focused Go storage tests pass. The full API Dockerfile build is pinned to
`sha256:ca086d93111711a277b61fbe1c6c3b8c799dc75851f0e90ff82e5139c59c6824`. Effective values and all
36 non-hook manifests match; all seven Deployments are ready.

Helm 356 fixes the administrator Storage Usage page's all-or-nothing observation policy. Cluster
membership now follows fresh Kubernetes controller ownership from the configured namespace/PVC,
independently of the anchor PostgreSQL exporter. Missing exporter roles, zero/multiple primary
reports and individual missing, stale or ambiguous volume/database series no longer suppress healthy
pod charts. Unknown roles and unavailable filesystem measurements have explicit section states;
missing byte counts and timestamps are null, never fabricated zeroes. Fresh database sizes remain
useful independently of a missing filesystem total, without inventing a pie percentage. Existing
chart styling, requested-capacity semantics, manual disclosures and hidden-tab polling are retained.

Go API/OSM package tests, vet, generated-source checks, all 74 storage/admin UI tests and production
builds pass. Read-only live Prometheus observations and response-only fault injection verify a
missing anchor, no primary and multiple primary reports while preserving remaining measurements.
Local and published 1440/390px light/dark browser fixtures verify partial charts, topology warnings,
keyboard disclosures, retained choices and no horizontal overflow/page errors. The real
administrator page returns HTTP 200 with all three filesystem measurements, database breakdowns for
pods 0/2 and explicit unavailable role/database observations for pod 1. The test session signs out
afterward.

Full API/UI Dockerfile builds are pinned to
`sha256:28ab646d4d09327dc128676189b1e3b54664fb29bee19947d67a4399ec9d3a10` and
`sha256:c2bf890652425f3e663048ac4eefa45254d42714da8fdc420730515b4e98aad2`. The rollout audits all 36
non-hook manifests and effective values; all seven Deployments are ready. The New York updater Job
remains active with its original 14:33:12 UTC creation time and optimized OSM image. No schema
adoption, processing admission change, infrastructure repair or regional recovery is part of this
fix. Receipts are under `/tmp/opencode/storage-partial/` and `/tmp/opencode/dev-20261201/`.

Taiwan generation-3 Coverage follow-up identifies a catalog wire-contract mismatch: global OSM
generation 120 (the region's third generation) is active, but the APP catalog remains at 119. Every
30-second observation rolls back with SQLSTATE 22023, `invalid coverage region catalog item`: the
worker serializes the already present five-field processing metadata while the applied legacy
catalog validator accepts exactly two fields. The early unchanged-catalog fast path had hidden the
mismatch until promotion. This is a missed compatibility adoption in the rollout, not an OSM
import/promotion failure or a need to reprocess Taiwan again.

A narrow guarded replacement adopts only the 017 catalog validator's two-or-five field acceptance
and positive-integer/type validation, retaining the live unchanged-name no-op optimization. A
populated disposable legacy preimage tests both runtime-role payload shapes and rejects partial
metadata, nonpositive/string versions, extras and duplicate IDs. The function
OID/attributes/owner/ACL, unrelated routines, namespace, schema metadata and Goose ledger are
preserved. No processing-admission table/gate is enabled and no new numbered migration or image
rollout is needed. A native regression passes the real serialized `osm.ActiveRegion` shapes through
the database projection.

After hot adoption the normal observer records event 99/catalog revision 37 and Taiwan head 120,
completes reconciliation revision 43, updates all 28 Taiwan targets and queues their normal Coverage
jobs. Initial verification sees three successful applications, two running and 23 queued attempts.
One interrupted OSM reader (57P01) has its normal automatic retry created; no manual force queue or
budget/concurrency change is used. All seven services remain ready. Guard and rehearsal receipts are
under `/tmp/opencode/locality-language/`.

Helm 355 centers the initial **Loading workout routes...** message in the route list's available
frame using the shared centered content-state composition. Empty/error states share that alignment.
State-only grid layout removes the reserved scrollbar gutter's horizontal bias; loaded lists retain
normal block layout and scrolling. All 27 focused initial/loading/recovery cases, production build
and Map CSS checks pass. Local and published light/dark 1440/390px browser fixtures hold the initial
request open: text center differs by 0px vertically and less than 0.01px horizontally, then
transitions to the normal route list. Seven Deployments, effective values, 36 manifests and current
image pins agree.

Helm 354 replaces the notification's asymmetric rounded border (4px left/1px elsewhere) with a
uniform 1px outline and a separate 3px inset accent. Severity colors, total 4px left treatment,
exact 20px content inset and frame dimensions are retained. The user's `.notice-dismiss-glyph`
margin-bottom adjustment is preserved. The supplied macOS 15.7.7 Arc/Vivaldi Chromium 156
reproduction differs from the available Linux headless Chromium 151 renderer; no confirmed browser
root cause or macOS resolution is claimed.

Using the expressly authorized administrator-password override, a fresh owned browser session signs
into `erhhung`, refreshes Data Sync, toggles Specific date range/New data only and exercises
repeated View detail/X hover plus the exact above-notice-to-Manual selection. The real retained
notice is left undismissed; the session signs out afterward. Chromium 151 does not show the cyan
strip before or after the rendering change. Eight local/published fixture cases cover those
radio/selection/hover sequences at both themes, widths and DPRs, with stable bottom-band pixels. All
319 affected tests, production build/CSS checks and link/target/centering checks pass. The real
account confirms the deployed uniform outline and inset accent. Seven Deployments, effective values,
36 manifests and current pins agree. The user subsequently confirms that the previously reliable
macOS reproduction no longer produces the strip after Helm 354. The uniform outline/separate-accent
change is the confirmed resolution; the underlying browser rendering defect has not been
independently identified.

Helm 353 follows the user's more precise notice drag-selection reproduction. Native browser dragging
confirms View detail and X participated in text selection; hover-only checks did not cover this
path. The notice frame and controls now exclude selection, with explicit selectable message content,
and paint containment bounds the frame redraw. No selection-clearing JavaScript or pointer-default
suppression is added. All 259 affected tests and production build/CSS checks pass. Eight local and
published light/dark 1440/390px DPR1/2 cases drag from padding and message text through the frame,
release and click away: control labels are not selected, message text remains copyable, and the
bottom band has no differences beyond edge antialiasing. Link expand/collapse, keyboard focus, 48px
outer-target clicks and multi-line/expanded centering pass. All seven Deployments, 36 manifests,
effective values and current tag pins agree. The originally reported cyan strip remains a
user-observed artifact; confirmation on that browser is still needed.

Helm 352 applies the standard no-underline rule to anchors and link-styled View detail/Hide
detail/Select all actions, including hover. The style guide now states this as an app-wide rule
while preserving link color, cursor, padded targets and keyboard focus. All 56 focused Data Sync
tests, the production build and CSS checks pass. Local and published light/dark 1440/390px fixtures
verify working expand/collapse actions, unadorned normal/hover links and visible keyboard focus.
Seven Deployments, effective values, 36 manifests and current tag pins agree; backend and OSM pins
are retained.

Helm 351 simplifies notice hover painting after a reported cyan strip along the notice bottom
following pointer exit. The supplied screenshot confirms the artifact, but the exact strip is not
reproduced in the test browser and a browser paint-invalidation cause is not established. The hover
circle now paints directly as the button's radial background instead of a positioned pseudo-element;
paint containment bounds its redraw to the button. Icon/hover/target sizing, centered layout,
keyboard focus and pending behavior are retained. All 259 affected tests, production build and CSS
checks pass. Eight local and published theme/width/DPR cases compare bottom-band pixels before and
after repeated downward pointer exits: no changes beyond two RGB levels of edge antialiasing.
Outer-target clicks, expanded-notice centering and unchanged Map controls also pass. The rollout,
seven Deployments, 36 manifests, effective values and current tag pins agree; confirmation of the
originally reported rendering remains for user review.

Helm 350 enlarges only the shared framed-notice dismiss control: 1.75rem/28px X, 36px circular hover
treatment and a 48px clickable target. An internal visual circle and transparent outer target
preserve clear notice insets while improving click/touch access. Direct controls and notification
action groups stay vertically centered for multiline and expanded notices. Native pending/keyboard
behavior is retained. All 449 affected UI tests and production build/CSS checks pass. Local and
published light/dark 1440/390px checks measure zero center offset, successfully click outside the
visible circle, verify blocked/safe dismissal and confirm Map controls still measure 24px with their
existing icon size. Seven Deployments, effective values, 36 manifests and current Harbor pins are
verified.

Helm 349 deploys the optimized OSM updater for subsequent regional reprocessing. Its storage-only
Lua wrapper skips geometry heap rewrites and automatic indexes for five residential scratch tables;
their consumer still creates all six required indexes. Importer-v3/v4 semantic Lua and extraction
fences remain unchanged, so retained checkpoints remain compatible. V4 source filtering removes tags
only from nonmatching referenced objects, preserving complete node/way/relation references. Bounded
per-session work/maintenance defaults match existing writer stages and preserve explicit
URL/inherited options; global PostgreSQL settings, worker counts and managed update admission are
retained.

On the same public Taipei extract, storage tuning reduces import plus required indexes from 74.833
to 41.023 seconds. All 11 table counts/content digests match, including 1,536,382 address nodes and
68,021 building ways. A separate input-filter comparison reduces 44.206 to 32.622 seconds with
identical output and reference counts. A bounded-memory comparison measures 41.935 versus 31.752
seconds; these are individual fixture observations, not additive savings or full-region capacity
claims. A one-process alternative is tested but not selected because it provides no improvement.
Synthetic and real-source parity, native residential classification and spatial-plan checks, all Go
tests and the published-image import smoke pass. The actual published updater reproduces all 11
digests and creates no automatic residential indexes. The running Taiwan generation retains its
original image. Seven Deployments, effective values, 36 manifests and current Harbor pins agree.

Helm 348 corrects Coverage hover information to show only the selected-language name/place, with
missing-name fallback. It removes alternate-language header lines that shifted the grid, fixes
labels/values explicitly to left/right columns, and keeps long road names on one ellipsized line
within the viewport. All 38 hover tests pass, including native/English/fallback cases. Sixteen
real-browser layout cases cover both languages, long names, light/dark and 1440/390px widths; titles
remain one line and labels never move right. Production type/build/CSS checks and the audited UI
rollout pass.

Helm 347 gives **Prefer map labels in English** the standard half-width frame used by dropdown and
text fields in Preferences, stacking to full width on narrow screens. Published light/dark browser
measurements are 377.5px at 1440px and 317px at 390px. Preference save/placement checks and the
production build pass; seven Deployments, effective values, 36 manifests and the same current Harbor
tag are verified. API/worker/OSM pins are retained from Helm 346.

Helm 346 deploys country-aware locality derivation v22 and bilingual display preferences. **Prefer
map labels in English** is saved below Workout columns, without subtext; the chart defaults to false
for new registrations only. Native and English name pairs drive provider symbols, Coverage hover
information and Coverage/New visits labels, alternate-name help and ordering. English-only names
retain visit navigation; school and state/national-park context labels do not borrow a contained
road's translation or replace park context with a city.

The guarded additive adoption completes in 2.513 seconds after populated native rehearsal. It adds
nullable metadata, two owner-only context/entity cache tables, nine scoped/private helpers,
lifecycle guards and metadata triggers, and changes only the statistics wrapper's existing body.
Existing core persistence, park-attribution and canonical reader bodies/identities/ACLs remain
intact. Existing column attributes, native row values, storage/RLS, namespace, schema 33/minimum
32/baseline 27 and Goose 0-33 are preserved. A separate metadata-only refresh fills 4,392 existing
path labels from retained public source tags and 521 available locality translations, preserving
native identity and route evidence.

All Go tests, generated checks, focused race tests, fresh Goose 1-33 installation, native account
preference/default tests, canonical display matrix, matcher-copy equivalence and statistics
persistence/cancellation/supersession checks pass. All 1,394 UI tests and production
type/build/CSP/CSS checks pass. Local and published light/dark 1440/390px browser fixtures verify
25/50/75/100-row pages, English/native preference persistence, alternate-name help and exactly 48px
rows in both Coverage and New visits. Larger pages render fully inside the bounded scroll frame.
MapLibre's actual expression compiler/validator verifies preferred names, empty/missing fallbacks,
reference labels and zoom-dependent expressions.

The API/worker/OSM/UI are rebuilt through their full Dockerfiles from the same isolated snapshot;
the four deployed-admission overrides remain isolated there. The unfinished processing-admission
table remains absent. All seven Deployments, effective values and 36 manifests are verified. Each
Harbor repository has one current `dev-20261201` tag matching its deployed digest; the preceding
untagged artifact remains available. Private schema/rehearsal/metadata/browser receipts are in
`/tmp/opencode/locality-language/`; image/rollout receipts are in `/tmp/opencode/dev-20261201/`.
Managed Taiwan update `060c18e0-b2f9-42f3-a81b-426e1f8bbe32` reserves generation 120 under normal
admission; validation/promotion and the affected walk's final locality check are pending.

Helm 343-345 deploy the full `dev-20261201` refresh and the queued UI follow-ups. API,
general/coverage worker and CLI tools, OSM updater/identity evaluator and UI were rebuilt through
all four Dockerfiles from an isolated working-tree snapshot. The four deployed-admission
compatibility overrides are applied only inside that build context; the separate unfinished
processing-admission gate remains inactive. The API returns an optional default parent ID using the
requested priority: oldest displayed Running, newest recently finished Failed/Partially succeeded,
oldest displayed Queued, newest ingest, then newest supported parent. Creation time orders
candidates; finish time defines the inclusive rolling 24-hour window. Current retry heads, resolved
Coverage proof, ownership and child exclusion are retained. No application/OSM migration, ledger or
schema version is changed.

Data Sync remembers its last successfully viewed job in page memory and returns to that selection
with top scroll, collapsed Events/Logs and Task history page 1. Explicit URLs keep precedence;
refresh starts a fresh memory scope. Other tabs keep their scroll retention. Only **Retry
unavailable** is bold, not its em dash. The user's `.retry-previous` `margin-top: 0.1rem` addition
is preserved. Eight text-Dismiss locations now use the shared compact X treatment, with original
labels, async blocking and dismissal callbacks. Browser measurements confirm 24px controls, matching
standard hover and 16px top/right/bottom insets in 58px short notice frames. Usage says **Last
sign-in**. Map date and checkbox gaps both measure 10.390625px inside the magenta frame, with
bulk/individual track alignment intact.

Configured base-map initials use lower-priority dispatch: O/S/A select their maps and update the
dropdown, C/R/F stay reserved, duplicate initials resolve to the first configured family and
ordinary editor/menu/modal guards remain. Stats and all four admin side menus support wrapping
Shift+Up/Down through normal menu actions, with singleton no-op and Map excluded. A pending menu
target handles rapid separate presses before routing commits. Held-key repeats do not switch
sections; releasing/repressing the arrow can continue while Shift stays held. Existing
Shift+Left/Right paging remains repeatable. The Range totals mode hint uses a shared five-second
auto-hide allowance after its existing reveal delay; ordinary hover help remains interaction-owned.
Native timing covers 749/750ms reveal and 4,999/5,000ms lifetime boundaries. Serial real-browser
timing measured roughly 4.9-5.1 seconds without dismissing the card preview.

Full Go and generated checks pass; 23 native selection cases include time-window boundaries, public
Coverage status, foreign/child/unsupported tasks and retry heads. The native HTTP proof covers
resolved failures and the new default-ID contract. The 1,036-case affected UI matrix, focused
pending/repeat regressions, production type/build and CSP/Data Sync/dialog/Map CSS checks pass.
Published light/dark 1440/390px fixtures cover all three remembered job types, refresh reset, exact
notice bolding/links, notice safety/insets, usage label, Map spacing/shortcuts and Stats/admin
sidebar wraparound. The OSM image passes a non-root, read-only smoke pod: osmium 1.19.0 / libosmium
2.23.1, osm2pgsql 2.3.1 and psql 18.7; it is removed. All seven Deployments are healthy; effective
values and 36 manifests match. Harbor cleanup runs only after new pins/tags and active workloads are
verified. It deletes 8 API, 9 worker, 1 OSM and 13 UI artifacts (including superseded staged UI
builds), retaining one deployed `dev-20261201` artifact in each repo. No global registry GC is
requested or disk-reclamation claim made. Private source/build, publication, rollout, native/browser
and deletion receipts are in `/tmp/opencode/dev-20261201/`.

Helm 342 deploys the UI-only retry notice update. Non-latest Coverage details use the exact copy
**Retry unavailable—a newer retry exists. Open the latest attempt in this chain: XXXXXXXX**, with an
uppercase short ID linking to the full authoritative latest-attempt ID.
Root/previous/current-Coverage IDs are not used as substitutes, and unavailable latest IDs retain a
non-link explanation. Orange info links have no underline while preserving pointer behavior and
keyboard focus. All 258 Data Sync tests, production build, formatting and CSP/Data Sync/dialog CSS
checks pass. Published light/dark 1440/390px checks verify exact text, three info links' styling,
pointer/Enter navigation to the latest attempt, and a visible 3px keyboard outline without account
mutation. Seven Deployments are healthy; effective values, 36 manifests and the same-tag UI digest
agree. API/worker pins, schema and the separately unfinished processing-admission gate are
unchanged. Private publication, rollout and browser receipts are in
`/tmp/opencode/retry-notice-link/`.

Helm 341 keeps the matching statistics in **coverage-route-statistics** Events only, restores
concise success Logs and prefixes every known route entry in both sections with its provider
type/date plus an em dash. Folded 015 adds the shared bounded formatter and API-only event reader,
normalizing old colon and current em-dash prefixes once. Its log projection uses the archived
concise original and empty fields for previously enriched contexts; all stored logs/events remain
unchanged. Folded 016 stops writing new statistics-rich context logs. Parent and child reads,
multi-route attribution, pagination, existing history and account isolation are covered by native
tests; full Go and native race checks pass.

Populated rehearsal and exact-preimage live adoption preserve existing routine
OIDs/owners/ACL/attributes, unrelated bodies, all jobs/events/logs, relation storage and RLS,
namespace, schema 33/minimum 32/baseline 27 and Goose 0-33. Only intended 015/016 and
containing-prefix fingerprints change. The owned fixture is removed. The API rollout retains the
separate deployed-admission compiler overlay; worker and UI pins remain unchanged. Seven Deployments
are healthy, effective values and 36 manifests agree, and all current Harbor tags match deployed
references.

Owner-role reads of existing parent `91eb7eaa-03a6-4a9c-8f67-076ecfdcd5ab` confirm its concise
result is now **Outdoor Walk (May 12, 2024) — Coverage matching produced route attribution after
215,260 ms.**, with empty log fields. Its statistics Event keeps the same route prefix and all five
counts: 2,081 / 8,722 points, 193 segments, 58 unique attributions and 533 excluded sampled points.
Every returned route artifact is contextual and displayed totals agree. Light/dark 1440/390px
published checks with those actual artifact payloads verify context, Events-only statistics and
concise Logs. No additional coverage run is needed. Private adoption, native, API rollout, artifact
and browser receipts are under `/tmp/opencode/coverage-event-context/`.

Helm 340 deploys atomic Coverage success statistics. Folded 006 adds the bounded five-count
predicate and extends the existing safe-field validator without changing its identity/ACL. Folded
016 adds a narrow coverage-worker persistence wrapper; the original persistence/completion routines
and their parent-first cancellation, lease and input fences are unchanged. The wrapper verifies
original point counts, derives physical-segment and unique logical-path counts from persisted rows
and appends an Event plus enriched result-context Log in the same transaction. Existing context
suppression shows one enriched success message while preserving the shorter original log. Zero
exclusions omit the parenthetical; one point uses singular grammar and multiple points use **points
were excluded**. These are sampled points, not deleted raw GPS or separate gap sections, and
attributions are not new coverage.

Full Go, worker race and native persistence tests pass, including mismatched input rollback,
cancellation, supersession, no-evidence success, duplicate completion, distinct physical/path
counts, field validation and displayed log pagination. Populated adoption rehearsal and live guards
preserve existing data/routines, validator OID/owner/ACL, storage/RLS, namespace, schema 33/minimum
32/baseline 27 and Goose 0-33. Only intended 006/016 and containing-prefix fingerprints change. The
owned fixture is removed. The shared worker image changes only the coverage-worker binary, retaining
the deployed-admission compiler overlay; the unfinished gate stays excluded. All seven Deployments,
effective values, 36 manifests and all current Harbor tags agree. API/UI binaries remain at their
deployed pins.

At the user's request, an exact-preimage guarded one-workout force refresh uses the existing trusted
enqueue core with ordinary admission, current input/policy and generation vector, without creating
an adoption event or changing source data. Parent `91eb7eaa-03a6-4a9c-8f67-076ecfdcd5ab` / child
`c5fe08a2-cf66-4154-88bc-4c32c82b89eb` both succeed after 215,288 ms, from
2026-12-01T11:48:45.916585Z to 2026-12-01T11:52:21.204921Z. The route is current with a matched
result. The enriched log reports 215,260 ms, 2,081 sampled GPS points out of 8,722 originals, 193
physical segments, 58 unique path attributions and 533 sampled GPS points excluded due to processing
limits. Events retain the same five integer counts. Owner-role reads verify the short result is
suppressed and pagination totals agree. Published light/dark 1440/390px checks using the actual
artifact payload verify complete readable Logs/Events and no text overflow. Prior run history is
preserved. Private adoption, native, image/rollout, forced-run, artifact and browser receipts are
under `/tmp/opencode/coverage-statistics/`.

Helm 339 deploys the profiled candidate/adjacency/tag-decoding corrections to both the coverage
worker and diagnostic API, the scoped timeout-presentation reader, and the exact Helm tooltip
**Chart default not defined**. Timeout messages use defined whole-minute allowances; a next-retry
sentence requires exact current parent and per-route eligibility and a strictly higher allowance.
Older ten- and fifteen-minute retries can be explained from their retained timeout counters; unknown
historical initial budgets are not guessed from elapsed time. New standard failures record their
allowance. Full Go and focused race suites, native SQL candidate-equivalence/bound tests, native API
retry/timeout/isolation tests and light/dark 1440/390px published UI checks pass. The additive
folded-027 reader was rehearsed on populated disposable state, then guardedly adopted without
changing existing data/routines/ACL/RLS, schema metadata or ledger. The fixture was removed. All
seven Deployments are healthy; effective values, 36 manifests and current Harbor tags match.
API/worker compiler overlays continue excluding the unrelated unfinished processing-admission gate.

The user-reported parent `1ff03142-cf3b-4669-b7e9-006fbacbb18a` / child
`14d7e027-2a39-4fb5-96b8-b0021201b2f8` is the same May 12 walk; it failed at the 15-minute cap. A
three-minute read-only profile showed advancing recovery, not a stationary infinite loop: 123
candidate calls, 92 overflow replies, 4,305 repeated point lookups, and progress to only 1,653
distinct query observations. Successful neighbors were discarded along with a dense point and
re-read during smaller window attempts. After eliminating those repeats, profiling exposed repeated
tag decoding and full-batch sidewalk-support comparisons as further CPU hot spots. Complete
per-point outcomes, missing-only adjacency, a bounded window-local tag cache and observation-local
support scans let a read-only replay evaluate all 8,722 raw / 2,081 sampled points in 75.25 seconds,
with 30 candidate calls and no repeated candidate-point reads. This core replay alone was not
persistence proof.

The postdeployment, exact-preimage-guarded retry of that parent creates parent
`4c1ee160-1f7e-425c-be26-b5ba53e16bf5` / child `9dbcf40c-741c-49b5-80c4-61bd4a7bbb4e`. Both succeed
after 226,578 ms, from 2026-12-01T11:04:52.843040Z to 2026-12-01T11:08:39.421494Z. The worker
applies 193 segments and the route becomes current with a matched result. Recovery logs report 4,056
bounded window retries, 533 excluded sampled points and zero skipped enhancements. These explicit
processing-limit gaps remain; success is not complete route coverage or a capacity certification. No
candidate prefix is accepted, GPS rewritten, or graph/query/output, concurrency, CPU/memory or
configured deadline raised. Private profiles and rollout/retry evidence are under
`/tmp/opencode/coverage-job-profile/` and `/tmp/opencode/timeout-message/`.

Helm 335-338 deploy bounded local candidate-overflow recovery in the coverage worker and diagnostic
API, the exact three-line Manual sync reprocessing tooltip and text cursors for Helm leaf values
without tooltips. Existing chart-default/redaction help cursors, leaf-key help and expandable-row
pointers remain intact. Native clipboard checks confirm plain values can be selected and copied.
Both UI changes pass published light/dark 1440/390px checks; tooltip lines are measured without
additional wrapping. The full Go suite, focused coverage/OSM/worker race suites, 8 reprocessing UI
tests, 9 Helm inspector tests, production UI build and CSS/CSP checks pass. All seven Deployments
are healthy; effective values, 36 manifests and all four Harbor current-tag references match.
API/worker builds keep the separate unfinished processing-admission gate excluded;
APP33/minimum32/baseline27 and OSM 11/minimum10 remain unchanged.

An authorized read-only probe of the same walk and pinned New York generation 118 confirms a single
40-meter point search has at least 257 preferred candidates. This is real local density, unlike the
earlier incident-row allowance mismatch. Only the exact typed candidates/256 overflow with a valid
bounded ordinal enters the existing local window/gap recovery; incomplete candidate prefixes, mixed
failures and entirely excluded routes cannot become successful coverage. Regression cases cover
first/interior/overlap/last points, evidence/Prepare, legacy behavior,
cancellation/transport/database branches and all-limited failure.

The first post-fix retry, parent `b5e3f523-503c-4c9c-8f7b-ceda895d387c` / child
`57872b81-5973-41a3-9866-1ca8d5d74f67`, reaches the ordinary six-minute deadline and fails with
`coverage-route-timeout` after 360,165 ms at 2026-12-01T09:23:02.647905Z; it does not terminate with
candidate overflow. A second narrowly fenced retry, parent `0a3e06a7-0a16-4931-b844-90eb23faffc6` /
child `d1f7a433-9ec1-4c99-9cee-8eae89260a2d`, uses the existing timeout-retry backoff; no configured
timeout, graph/query/output bound, concurrency or policy is raised. That attempt also fails at
evaluate with `coverage-route-timeout`, after 600,192 ms at 2026-12-01T09:35:02.936069Z. The route
remains failed with no applied result; neither attempt proves successful Coverage or a count of
recovered/excluded points. No further retry is issued; remaining work is evaluation-performance
investigation, not another candidate-cap increase. Private receipts are under
`/tmp/opencode/candidate-limit-fix/` and `/tmp/opencode/helm-leaf-cursor/`.

Helm 333/334 deploy the user's stylesheet update and the incident-edge accounting correction.
Topology reads retain their 4,096-row bound independently of remaining unique graph capacity, split
recognized multi-node reply overflows and count only new eligible physical edges against the
unchanged graph cap. Existing endpoint associations remain intact; single-node overflows,
cancellation, transport and unknown failures propagate. Focused race tests, the full Go suite, 135
UI tests, production build and CSP/dialog/Data Sync/Map CSS checks pass. Published CSS
`index-Bu7kMawQ.css` exactly matches the fresh build; light/dark 1440/390px browser checks pass. All
seven Deployments are healthy; effective values and 36 manifests match, and all four current Harbor
tags agree with deployed pins. The shared worker image changes only the coverage-worker binary
through the established deployed-admission compiler overlay; the pending processing-admission gate
stays undeployed. API remains at its deployed digest. No schema change is needed.

The authorized, exact-preimage-guarded maintenance retry uses the existing private retry builder
without manufacturing a user session or requester. It creates parent
`06d68ac5-5e9c-4532-93b3-b2807b595452` and child `c45fc5bd-3f60-4efa-946c-535ea2c2136d` for the same
May 12 walk. The child starts at 2026-12-01T07:35:37.230224Z and fails at
2026-12-01T07:37:49.008157Z after 131,778 ms. The new exact guard is `matcher_overflow` /
`query_candidates` / bound 256 at evaluate, persisted automatically with `worker` provenance in
Events and Logs. This is a different remaining limit, not a successful coverage recovery; the
route's processing state remains failed. No limit is raised, matching policy changed or unrelated
workout retried. Private build/publication, rollout, CSS, browser and retry receipts are under
`/tmp/opencode/incident-edge-fix/`.

Helm 331/332 closes the worker-stdout versus UI visibility gap. Typed coverage limit failures now
use one fenced transaction to finish the route and append `coverage-route-limit` Events/Logs with
finite type, guard, bound, stage and provenance fields. Job detail reads project the durable record
into failed route summaries and the failed/partial parent's Run issue. Parent diagnostics already
include route children; the same detail now appears in both Logs and Events. No raw errors, SQL, GPS
or credentials are attached, and no processing thresholds or retry rules change. Folded 006/016
additions are rehearsed against populated legacy state with validator OID/authority, other routines,
storage/ACL/RLS, namespace, existing data and APP33/minimum32/baseline27/Goose0-33 preserved.

The retry under parent `af61ed82-392b-4188-8a85-b93836ed738a`, route child
`faa9e280-087d-4e19-9dea-332d48c65f0e`, emitted `matcher_overflow` / `query_incident_edges` / bound
60 at evaluate in the worker log at 2026-12-01T05:28:24.923941624Z. That known fact is appended to
durable diagnostics with `worker-log-recovery` provenance and a new recovery timestamp; original
terminal status, generic failure rows, route evidence and timestamps are not rewritten. The number
60 is the current incident-edge fetch allowance, not a route-wide point limit or proof of a single
intersection's degree.

Native worker completion and API projection tests verify guard visibility in parent/child details,
Logs and Events, OpenAPI response conformance and foreign account denial. Safe-field tests reject
null/extra/unrecognized values. Full Go/Helm, focused race/generation checks and published
light/dark 1440/390px browser checks pass. All seven Deployments are healthy; values/36 manifests
and current API/worker Harbor pins agree. Only the coverage-worker binary is changed in the shared
worker layer; the undeployed processing-admission gate is excluded through the established compiler
overlay. The disposable fixture is removed. No staging or commit is performed. Progress prose
spacing is repaired while preserving literal/code identifiers and the user's subsequent edits,
including compact CSS units such as 1px and 2rem.

Helm 328 extends coverage-worker structured failures to all 40 named production guards: 7
route-pipeline, 10 OSM evaluator/parking/service, 19 matcher-bound/request and 4 query-overflow
guards (plus compatibility support for the legacy graph-layer identifier). Logs record finite
`limit_type`, `limit_field` and a validated numeric `limit`, retaining generic public failure codes
and avoiding raw errors/SQL/GPS. The inventory discovers guard constructors and checks
wrapped/joined-error logging; unknown field canaries keep only safe family metadata. Thresholds and
retry classification are unchanged. Only coverage-worker was overlaid into the shared worker image;
other binaries were retained. The compiler overlay preserves the separately pending map-processing
admission behavior and live readiness hashes.

The May 12 Outdoor Walk investigation found two workouts: the long route
`01a15ce3-251f-7eba-b398-08b0de9ebb85` has 8,722 points and failed under child
`bda9ddce-6b9c-49d9-9abf-575fefc964c3` after 144,242 ms at evaluate; a prior attempt hit the same
generic processing-limit failure after 152,620 ms, following an initial timeout. Its old
record/stdout omit the exact guard, so no retrospective guard claim or automatic retry is made. The
shorter walk's coverage succeeded.

Helm 329/330 make GPS timezone resolution authoritative, remove both ingest and backfill
export-offset vetoes, and render IANA-local dates/times/badges consistently despite conflicting raw
offsets. Route-less rows choose the nearest direct GPS seed within the same account; the preserved
offset only breaks equal-distance ties, using the target instant's historical IANA offset. Tooltip
provenance distinguishes resolved and exported offsets. UTC instants, recorded offsets and source
local dates remain unchanged. The global 2026c timezone dataset is independent of regional road
generation availability. Scoped native tests verify neighbor priority/DST behavior and provider-data
preservation. Folded 012 changes only the fallback routine and intended migration grant; guarded
adoption is rehearsed on populated legacy state, preserves
OID/owner/security/namespace/relations/ACL/RLS/schema/ledger, and rejects duplicate preimages.
Deliberate 012/prefix fingerprints are updated.

The one-shot repair audits all 2,534 existing workouts, resolves all 1,909 routed workouts first,
then reconciles route-less rows. It changes 249 derivation records: 220 direct GPS derivations and
29 neighbor updates; 247 IANA zone names change. Provider-row hashes confirm instants, offsets,
durations, hashes and source data are preserved. The full internal list is
`docs/internal/timezone-resolution-repair-2026-11-30.csv` (ignored, mode 0600). May 9-13 New York
routes now resolve directly to America/New_York; May 14's indoor walk inherits New York from its
nearer GPS seed. The May 12 starts display 10:40:09 AM and 7:04:18 PM EDT while their exports retain
UTC-07:00. May 15/16 California workouts remain America/Los_Angeles. Only derived timezone
fields/reference provenance are patched. The maintenance job and disposable native fixture are
removed.

Full Go/Helm, focused worker race/metadata, 100 Summary tests, generated checks and build/CSP/dialog
checks pass. Published light/dark 1440/390px tests cover EDT/EST, Pacific export conflicts, midnight
date display, duration start/end conversion, offset-only fallback and provenance. All seven
Deployments are healthy; values/36 manifests and current Harbor worker/UI tags agree with pins.
API/OSM images remain unchanged. APP 33/minimum 32/baseline 27 and Goose 0-33 remain. Functional
specs contain only reusable heuristic/display behavior; all counts, affected IDs and receipts stay
here or in ignored internal evidence. No staging or commit is performed.

Helm 325 fixes shared native-table final-row treatment. The former DOM-last-child rule hid Taiwan's
initial divider, then changed after Show all grew the retained row pool. `useTableRowDividers` now
measures whether real table content reaches its scroll frame, preserving the divider above reserved
space and blending only the last visible row's edge/corners into the outer outline when
fitted/overflowing. Border width remains 1px for consistent natural/sample/frozen heights. The
shared DialogTableViewport covers Regions, Workout log, Road Coverage, visit/detail and progress
tables; Users, Data Sources and main Stats frames use the same hook. Resize/content/hidden-row
observations keep initial, filtered, paging and restored states consistent without adding fake rows
or rebuilding retained row pools.

Forgot-password now controls its identifier field and disables **Send reset link** until a
valid-format username/e-mail is entered. Username normalization, Unicode categories and length
bounds, dot-atom mail local parts and IDNA DNS checks support the existing identity formats. A
submit-time guard blocks invalid programmatic requests, and trimmed input is submitted. Syntax
gating performs no existence lookup; generic accepted/inbox messaging remains. Pending submission
stays disabled.

Helm 326/327 update `source-auth-expired` to **iCloud access expired. Run
`rclone config reconnect remote:`, then update source credentials.** The API safe failure map
changes dynamically for existing runs; no worker or database change is needed. Run/child/file
summaries render backtick commands as escaped inline code, and source-expiry detail gives the same
command. Data Sources grows from 52rem to 53rem, with all 16px assigned to Status: desktop
Name/Type/Auto Sync/action widths remain 228.77/233.59/141.81/52px while Status grows 116.83 to
132.83px. Its table's responsive minimum grows 48rem to 49rem; **Connection failed** fits the padded
cell.

The 261 focused divider/recovery/Regions/Users/Stats/source cases and 279 sync/source cases pass,
alongside API tests, type/build, CSP/dialog/format and generated checks. Published light/dark
1440/390px checks verify initial versus toggle-identical dividers, short Users pages, filtered
Workout log, natural Data Sources frames and Stats spacers. Recovery checks pass at 1440/390/320px,
including invalid-submit suppression, valid username/IDNA e-mail enabling and all existing reset
flows. Source dialog geometry and reconnect-code rendering pass in both themes/widths. All seven
Deployments are healthy; values/36 non-hook manifests agree and current API/UI Harbor tags match
pins. Application 33/32, OSM 11/10 and worker/OSM images remain; the private compiler overlay
preserves undeployed Coverage admission work. No staging or commit is performed.

Helm 324 treats `n keys`/`n items` as structural summaries: standard n/a `--text-faint` gray,
italic, transparent background and no outline or value-tooltip owner. Summary cells no longer
announce a comparison category. Scalar highlights, chart-default tooltips, key-help tooltips,
explicit redaction symbols and branch row toggles remain intact. The 9 inspector tests,
build/CSP/dialog/format checks and published light/dark 1440/390px browser checks pass, including
exact standard n/a color, italic style, transparent/no-outline summaries and absent summary tooltip
triggers. All seven Deployments are healthy; values/36 manifests agree, the current Harbor UI tag
matches its pin, and the 324 snapshot refreshes without API/collector restarts. No staging or commit
is performed.

Helm 323 widens inspector search to 22rem and balances the legend/count line's vertical whitespace
against its standard right inset. The header remains in the logical treegrid but is outside the body
scrollport, with opaque Regions-style `--surface` backgrounds and `--border-strong` dividers above
and below. The body has 16px clipping margins above/below, preserving its 75rem cap; scrollbars stay
below the header. ResizeObserver-driven gutter compensation keeps header/value columns aligned with
classic or overlay scrollbars. Row hover uses Regions' `--row-hover`, and **Override** Source text
matches its legend swatch.

Login, Forgot-password, inbox confirmation, owner/admin authenticated reset and both email reset
routes now share the login title rule: `clamp(1.8rem,10cqi,3.1rem)`, with container sizing on every
password-flow card. Their computed sizes match at 49.6px/35px/28.8px for 1440/390/320px widths, in
both themes. Every title remains on one line; prompt/action 32px gaps, live inward error frames and
stable label errors remain intact. Built/published browser checks verify sign-in renewal/return
navigation and no page errors/overflow in all flows.

All 65 inspector/admin UI tests and 44 public-auth/reset cases, type/build, CSP/dialog/format and
generated checks pass. Browser geometry checks compare table surfaces/hover/dividers with standard
table CSS, confirm body-only clipping, header stability during scrolling, column alignment, legend
insets and 22rem search. The live 323 snapshot refreshes without API/collector restarts, preserves
all 173 supplied/399 merged nodes and the default-visible empty redaction policy, and continues to
match Helm scalars and canonical symlink bytes. All seven Deployments are healthy; values/36
non-hook manifests agree, current Harbor UI tag matches its pin, and API/worker/OSM pins are
unchanged. No staging or commit is performed.

Helm 322 replaces the positive inspection-policy JSON with `helm/files/redaction-policy.yaml`,
containing the documented empty `redactedKeyPaths: []` list. Every unlisted value is now visible: no
path allowlist, value-pattern, URL or PEM heuristics remain. Explicit dotted paths support
`foo.bar[].baz`, specific array indexes, quoted literal keys and parent/subtree redaction, including
default tooltips and opaque container values. Invalid or missing policy lists fail validation rather
than silently dropping a rule.

`helm/files/default-values.yaml` is now a real repository symlink to `../values.yaml`, not a
generated copy. The generation command and associated Make/check-generated steps are removed. Helm
`.Files.Get` reads the exact canonical source bytes/comments, and packaging resolves the link into
an identical regular file. Chart packaging excludes private `*.local.yaml` overrides. Tests capture
manifest stdout separately from Helm's informational symlink notices. The collector validates the
defaults SHA-256 against its protected release record; when explicit redactions are configured, the
reference ConfigMap omits raw defaults and the collector reads that source from the same release
record instead.

All Go/Helm tests, focused collector race tests, generated checks, Helm lint, inspector
UI/CSP/dialog checks and published-asset light/dark 1440/390px checks pass. The real 322 snapshot
has 173 supplied nodes, 399 merged nodes and 0 redacted nodes. Every supplied scalar round-trips to
its Helm value, and the reference bytes match canonical `values.yaml`. API/collector permissions
remain scoped as before: no API Kubernetes token, exact current-release read only, no Secret listing
or referenced database Secret access. All seven Deployments are healthy; values/36 non-hook
manifests agree and current Harbor tags match pins. UI, worker and OSM images are unchanged.
Application 33/32, OSM 11/10 and the undeployed Coverage admission work are preserved. No staging or
commit is performed.

Helm 320/321 refine the inspector to **Applied Chart Values**, remove the Administration
eyebrow/footer, and rename the grouping label **Show chart values**. Overridden/Merged remain
session-retained with guarded **O/M** shortcuts through the shared dispatcher, including the
existing Stats Month shortcut behavior. Expandable rows now toggle exactly once from the key, value
or empty area, retain native keyboard disclosure and text selection, and use the hand cursor
throughout. The hovered row's quoted/dotted path appears in the key font at left while the
legend/counts align right beneath the search. Hover state clears outside rows, on window blur or
inactivity and reconciles on scroll/layout updates.

The search reuses OSM Regions' field styles and icon with **Search key or value**, 20rem width and
narrow-screen bounds. Categories are **Override**, **Override=default**, **Chart default**, with
matching rounded outward 1px solid outlines for yellow/gray override highlights. Object/array
summaries are italic, the sticky header is opaque and says **Value**, viewport max-height is 75rem,
and metadata reads **Chart 0.1.0 | Release 321**.

The ingress proxy-read-timeout was initially redacted because annotations are unreviewed by default.
A reviewed exact-path numeric value rule now exposes this non-secret operational setting;
other/nonnumeric annotations remain redacted. Literal path punctuation is quoted, retaining complete
key identity. Redaction help is exactly **Sensitive value redacted**. The isolated collector uses
Recreate to avoid publisher-version overlap during image changes. No API Kubernetes credentials,
broader Secret access, database contracts or worker/OSM pins change.

Go/Helm tests, the inspector/shortcut/Stats/Consistency UI cases, generated checks, focused
collector race tests, build/CSP/dialog and formatting checks pass. Built and published browser
checks in light/dark at 1440/390px verify all requested refinements against the real 321 snapshot,
including numeric timeout visibility, row click targets, pointer cursors, hover typography,
legend/search alignment, opaque header, exact outline geometry, shortcuts and text-entry guards. The
source tree still has 173 supplied nodes and 399 merged nodes; redactions decrease from 6 to 5. The
321 upgrade updates API/collector snapshots without restarting either pod.

One new API replacement pod stalled pulling its image; recreating only that pending pod resolved the
rollout while the existing replica remained available. An interrupted UI image upload resumed using
the same generated artifact. All seven Deployments are healthy; values/36 non-hook manifests agree
and current Harbor tags match pins. No staging or commit is performed.

Helm 318/319 deploy the **Helm configuration** prototype under Settings, titled **Applied Helm
Values**, using Consistency's grouping/control composition. **Show chart values as** defaults to
**Overridden**, with **Merged** second. **Close all keys** appears only when all expandable keys are
open; otherwise the action is **Open all keys**. The searchable fixed-width tree preserves
chart/array order, view-specific expansion/scroll, ancestry during search and retained admin
workspace state. Keys are neutral, branch keys have hand cursors and toggle on click, leaf keys have
help cursors, and values use theme-aware type colors. Changed values have translucent yellow
backgrounds, explicit defaults gray, and unsupplied defaults none. Redactions are red circle-slash
SVGs. Key help comes from Helm-doc comments and changed-value help shows sanitized defaults.

A chart-owned generated commented reference and reviewed public-path policy feed the isolated
collector, using the API image's separate collector executable. Its own service account can get only
the exact current release Secret and patch only the snapshot ConfigMap. It has no application
credential mounts/database env or HTTP listener. Unknown values fail closed; credential-bearing URL
portions and PEM values are redacted before either ConfigMap publication or API serialization.
Secret references remain metadata and are never resolved. The API mounts only the sanitized snapshot
and explicitly disables service-account-token mounting. No new schema/migration contract is added;
application 33/32 and OSM 11/10 remain. The private API compiler overlay retains the independently
unfinished Coverage admission contract rather than deploying that work.

Live snapshots preserve all 173 supplied-tree nodes against 399 merged nodes, with 6 redacted nodes.
Release 318 to 319 refreshes the snapshot and projected API file without changing API/collector pod
UIDs. Exact-release Secret access succeeds; Secret listing, database Secret reads and API
service-account release reads are denied. Anonymous HTTP inspection returns 401. The disposable
PostgreSQL fixture verifies owner 403/admin 200, unavailable 503, OpenAPI response validity, no
secret literal leakage and revision reload in the same server instance; it is removed.

All 61 affected UI tests, full Go/Helm tests, focused API/collector race tests, generated-reference
checks, build/CSP/dialog checks, edited-file formatting and Helm lint pass. Built and published
browser checks use the production snapshot in light/dark at 1440/390px and verify controls, all-open
semantics, view retention, help/default tooltips, cursors, type colors, redactions and no page
overflow/errors. All seven Deployments are healthy; effective values and 36 non-hook manifests
agree. Current Harbor API/UI tags match pins; worker/OSM image references remain consistent. Public
Helm documentation stays installer-focused. No staging or commit is performed.

Helm 317 removes the experimental initial Username focus and its unused shared input-ref option
after the user's browser confirmed that focus alone does not commit Chromium's saved-credential
preview. Login now leaves focus on the document until user interaction. All 32 public-authentication
tests, build/type, CSP and edited-file formatting pass. Built/published browser checks in light/dark
at 1440/390px confirm body focus on initial load, refresh and returning from Forgot-password, with
natural Tab order through Username then Password and unchanged spacing. All six Deployments are
healthy; values/30 non-hook manifests agree and the current Harbor UI tag matches its pin. No
staging or commit is performed.

Helm 316 programmatically focuses Username once after the React login component mounts, using an
explicit input ref and `focus({preventScroll:true})`. Refresh and returning from Forgot-password
focus the mounted field; later form-state updates do not reclaim focus. All 32 public-authentication
tests, type/build, CSP and edited-file formatting pass. Built/published browser checks in light/dark
at 1440/390px verify initial/refresh focus, Tab to Password, no username refocus on login errors,
unchanged spacing and no page errors. A CDP read with no user gesture confirms initial programmatic
focus occurs without user activation. This verifies focus behavior; Chromium's real saved-password
preview/font transition remains for the user's browser review. All six Deployments are healthy;
values/30 non-hook manifests agree and the current Harbor UI tag matches its pin. No staging or
commit is performed.

Helm 315 shortens the shared administrator reset action to **Back to console**. Both affected
reset/retained-Storage tests, build and CSP checks pass; no former button-label instances remain in
source. All six Deployments are healthy, values/30 non-hook manifests agree and the current Harbor
UI tag matches its pin. No staging or commit is performed.

Helm 314 narrows the login Password-input-to-Forgot-password-link gap to 8px, matching the shared
label-to-textbox spacing. The link-to-Sign-in and prompt-to-Username-label gaps remain 32px. Build,
CSP, edited-file formatting and the existing login composition test pass. Built/published browser
measurements in light/dark at 1440/390px verify exact 8/8px and 32/32px equality, one-line heading,
non-underlined link and no overflow/errors. All six Deployments are healthy; effective values/30
non-hook manifests agree and the current Harbor UI tag matches its pin. No staging or commit is
performed.

Helm 312/313 unify login, Forgot-password, inbox confirmation, authenticated owner/admin reset and
email-link reset. Shared reset fields/actions retain live policy/match gates, right-aligned label
errors and stable inward red frames. One-line headings omit trailing periods; reset prompts name the
actual username. Forgot-password uses the exact requested two-line desktop prompt, e-mail label,
centered arrow-free submit and secondary Back. The compact circled checkmark sits beside the
accepted-request copy (one desktop line, readable wrapping on mobile). Login uses **Find your way
home**, the existing bold non-underlined text-action treatment for **Forgot password**, and centered
arrow-free **Sign in**. All specified prompt/label and corresponding action gaps measure 32px.

The owner profile menu offers **Reset password** immediately after Data Sources, opening an
authenticated no-email form. Both authenticated roles renew the caller's credential kind atomically.
Email-token completion now returns a fresh browser session instead of 204; the token remains
single-use. Earlier sessions are revoked only for the affected identity. Successful UI renewal
clears old private caches and returns to the origin; email recovery restores a remembered page only
when a server-validated, unexpired prior session matches the recovered identity. The
browser-tab-local destination has a shared same-browser fallback for links opened in another tab;
neither stores credentials. Without a valid prior session, owners land on Summary and administrators
on Application settings.

Folded 032 adds three narrow security-owner helpers: username-only capability inspection,
lifecycle-ordered token/principal locking, and session-authorized owner password replacement. A
guarded additive adoption passes on populated legacy fixtures and production while preserving all
existing data, routines, storage/OIDs, ACL/RLS, namespace, schema 33/minimum 32/baseline 27 and
Goose 0-33. Session insertion failure rolls back password change, consumption and revocation. Native
cookie/bearer, CSRF/role/origin, expired/used/revoked/disabled-token, identity-isolation and
synthetic failure cases pass, including focused race tests. Full Go/Helm, generated checks, 199
affected UI tests, build/CSP/dialog/Data Sync CSS and edited-file formatting checks pass. The
repository-wide formatter still flags the unchanged `ui/scripts/check-data-sync-css.mjs`; that
unrelated file is not modified. Built and published-asset synthetic browser checks pass all flows in
light/dark at 1440/390px, including navigation, live error geometry and login spacing. Production
readiness, published API contracts and generic 404 for an unknown reset capability pass. Both
affected Harbor tags match their new pins; all six Deployments are healthy and values/30 non-hook
manifests agree. The API compiler overlay preserves the separately unfinished Coverage admission
contract. The disposable PostgreSQL fixture and forwarding are removed. No staging or commit is
performed.

Helm 311 moves reset validation text from below inputs to a stable right-aligned label row in the
shared TextField's reset-only mode. Messages use **Must be at least 12 characters** (configured
minimum), **Passwords do not match**, and no trailing periods, including returned server policy
text. Empty/error/valid changes no longer alter field/action positions. Full aria-describedby text
remains while long messages can ellipsize without row growth. Other forms retain below-field errors.
All 179 App/AdminApp/reset tests, type/build/CSP and formatting pass; built/published synthetic
browser checks pass both flows/light-dark at 1440/390px, verifying exact right-edge alignment, no
typing layout shifts, focused inward frames, empty fields, button gates and existing
session/navigation contracts. All six Deployments are healthy; effective values and 30 non-hook
manifests match; Harbor's current UI tag matches its pin. No Git staging or commit is performed.

Helm 310 shares live reset validation between authenticated admin and public email-link resets for
either role. Empty entries are unmarked; non-empty New password checks the configured Unicode
minimum plus existing 128-character/512-byte/ NUL backend limits. Non-empty confirmation revalidates
against New password on either edit. Reset is disabled until both pass and while submitting; server
field policy errors require correction, while transient failures retain valid retry. The scoped
invalid treatment combines the native 1px red border with 2px inset shadow, matching the date
field's 3px inward frame without changing input size. Shared TextField optionally accepts controlled
entry props; other forms preserve their behavior. All 179 affected App/AdminApp/reset unit tests,
type/build/CSP and format checks pass. Built/published synthetic checks cover both reset flows in
both themes at 1440/390px, focused correction, cleared-field styling, button gating, mismatch after
New-password edits, sizing/spacing and existing session/navigation contracts. Email links retain
their public-token flow; authenticated reset still rotates its current session. All six Deployments
are healthy; values and 30 non-hook manifests match; Harbor's current UI tag matches its pin. No Git
staging or commit is performed.

Helm 308/309 refine authenticated administrator reset. The heading is exactly **Reset password**,
scoped to a single line with a smaller responsive maximum; the prompt is **Enter a new password for
user @admin.** The grouped actions now start 32px after Confirm's input, matching the 32px
prompt-to-New-password-label gap. The menu captures a validated admin-only return URL, including
query parameters; both Back and success restore that origin, with Application settings as the safe
direct-link fallback. While resetting, the console is hidden/inactive but retained, so Back
preserves Storage disclosure state and hidden polling remains paused.

The API reuses the existing 032 reset routine inside a transaction that also inserts a fresh
same-kind session. Prior admin sessions/recovery links are revoked; cookie callers receive new
HttpOnly cookie/CSRF metadata and bearer callers a new token. Only after commit does the UI replace
session-specific caches/metadata and return, without a sign-in detour. Owner sessions, Secret
material and bootstrap behavior remain separate. No further schema adoption is required. Native
tests prove the new cookie/token works, old credentials are rejected, owner sessions survive, and a
synthetic session-insert failure rolls back both password change and revocation. Full Go/Helm, API
race, generated checks, 185 affected UI tests, build/CSP/CSS and formatting pass. Built/published
synthetic browser checks verify both themes at 1440/390px, exact 32px gap equality, one-line
heading, cancel/state retention, error/retry and successful return to Storage or Announcements
without email/login. All six Deployments are healthy; effective values and 30 non-hook manifests
agree; current Harbor API/UI tags match pins. The API compiler overlay retains the existing deployed
Coverage-readiness contract for the separate unfinished gate. Disposable native fixture/forwarding
are removed. No Git staging or commit is performed.

Helm 305-307 remove `api.bootstrap.enabled`. Normal bootstrap is emitted only for Helm installation
and uses the post-install phase; routine upgrades have no bootstrap Job, while schema migrations
remain independent pre-upgrade hooks. Explicit `rotateExistingPassword=true` permits the controlled
upgrade/rotation hook. Named normal Argo hooks retain completed status to avoid repeated template
sync recreation. Existing reserved administrators are creation-complete no-ops: normal bootstrap
does not read initialization email/password, retrieve their hash, run Argon 2, change
profile/enabled state or write a rotation audit. Initial creation and explicit
identity-adoption/rotation retain validation. Scripts, schema, defaults and current public/operator
docs remove the enable flag; the rotation helper strips that retired field from private older
installed values. Both API and the updated bootstrap executable are packaged into the API image.

Storage Usage now has its own retained OSM sub-workspace, preserving deliberate primary/replica
disclosure state through Regions/sidebar and top-tab changes. Polling pauses while hidden;
login/browser reload creates fresh disclosure state. Administrator access is removed from Settings.
The shared admin profile menu adds Reset password directly after Preferences, opening
`/admin/reset-password` with New password/Confirm password, no email or public reset token. An
administrator- session-bound CSRF-protected API enforces policy/confirmation, revokes that
administrator's sessions and unused recovery links, clears only the admin cookie, and returns to
admin-targeted login. Owner sessions and bootstrap Secret stay unchanged. The reset routine is
folded into 032 and guarded additive live adoption preserves credentials/sessions/data/routine
metadata/ACL/RLS and ledger until an actual authorized reset request. No new migration/version is
introduced.

Full Go/Helm suites, API races, generated checks, scripts/shell syntax, 176 affected UI tests,
build/CSP and formatting pass. Fresh 001-033 migration and native tests verify stale/missing
initialization credentials are ignored only for existing admins, explicit rotation, public account
lifecycle, current-session reset/CSRF, owner isolation and new-password signin. Populated legacy
reset adoption rejects duplicates. Built/published synthetic browser checks pass both themes at
1440/390px for Storage retention/polling/reload defaults and password form validation/retry/ sign-in
return without email. All six Deployments are healthy; effective values and 30 non-hook manifests
match; current Harbor API/UI tags match deployed pins. The API compiler overlay preserves the
deployed Coverage-readiness contract for the separate unfinished gate. Disposable native
fixture/forwarding are removed. No Git staging or commit is performed.

Helm 304 removes first-entry footer movement: the initial loading announcement is visually
hidden/non-layout while the form remains aria-busy and controls disabled. The populated scaffold
keeps its final height instead of adding/removing a loading grid row. A deferred-response regression
covers first navigation from another tab; all 53 AdminApp tests, build/CSP/format checks and
built/published light/dark browser checks at 1440/390px pass with identical footer top/height
before/after release of the first response. Existing pointer/keyboard help, error/retry,
success-without- notice and geometry contracts still pass. Helm tests and lint pass after the public
installation guide/values description clarify disabling bootstrap after initial setup: if explicitly
left enabled, the post-upgrade hook verifies the Secret password and rejects a stale value unless
explicit rotation is enabled. The bootstrap runtime semantics and setting values are not changed.
All six Deployments are healthy; effective values and 30 non-hook manifests match; Harbor's current
UI tag matches its pin. No Git staging or commit is performed.

Helm 303 removes the Application settings success notice. Accepted values reset the draft and
disable Save as the success indicator. Failed saves retain selected values, show the error and keep
Save enabled; a subsequent successful retry removes the error and disables Save without adding any
success banner. All 52 AdminApp tests, build/CSP/format checks and built/published synthetic browser
checks pass light/dark at 1440/390px, including injected 503 followed by successful retry, no
success notice, unchanged geometry/tooltips and stored-monitoring preservation. All six Deployments
are healthy; effective values and 30 non-hook manifests match; Harbor's current UI tag matches its
pin. No Git staging or commit is performed.

Helm 302 fixes sticky Application settings help after clicking a checkbox label. Those tooltips now
use the existing keyboard-only focus activation option: native mouse focus stays on the checkbox
without pinning its help after pointer leave. Keyboard Tab/Shift+Tab focus, Space toggling,
accessible descriptions and Escape dismissal remain intact. Shared Tooltip defaults and deliberately
pinned InfoTips are not changed. A regression covers clicked-label focus retention and separate
keyboard behavior; all 75 AdminApp/Tooltip tests, build/CSP/format checks pass. Built/published
synthetic checks exercise repeated label clicks/leave for all three controls plus keyboard help in
both themes at 1440/390px, with existing geometry, saves and unconfigured-storage behavior retained.
All six Deployments are healthy; effective values and 30 non-hook manifests match; Harbor's current
UI tag matches its pin. No Git staging or commit is performed.

Helm 301 increases separation above the Application settings footer divider to 24px and removes
Save's right inset so its edge aligns exactly with the divider end. Save retains 20px top/bottom
inset, the transparent footer and matching gray line treatment. Built/published synthetic browser
checks verify these exact dimensions in both themes at 1440/390px, along with unchanged widths,
labels/tooltips, saves and unconfigured-storage behavior. Build/CSP/format checks pass. All six
Deployments are healthy; effective values and 30 non-hook manifests match; Harbor's current UI tag
matches its pin. No Git staging or commit is performed.

Helm 300 refines Application settings wording and separators. Labels are **Notify on new account
registration** and **Notify on job completion or failure**. Styled help matches the requested
2/4/2-line strings exactly, including the em dash, specified line breaks and absent final periods.
Top/footer dividers now use the same brighter gray token; the footer has no fill. Browser geometry
confirms 20px above/below the outer dividers and 20px top/right/bottom Save inset in both themes at
1440/390px. All three checkbox frames still share their minimal intrinsic width;
Preferences-width/category spacing and backend notification behavior are retained. All 51 AdminApp
tests, build/CSP/format checks and built/published synthetic visual/ behavior checks pass. All six
Deployments are healthy; effective values and 30 non-hook manifests match; Harbor's current UI tag
matches its pin. No Git staging or commit is performed.

Helm 298/299 rename Settings/OSM Processing to **Application settings**, redirecting the old route.
The page removes its Administration/OSM Processing title block and uses the shared all-caps Settings
caption/divider, 832px Preferences-width panel, 20px inner padding, orange category legends and 32px
inter-category spacing. Accounts contains default-off Notify on user registration; OSM processing
contains the existing storage-monitoring policy and default-off Notify on job completion. Subgrid
shares the intrinsic 271px frame width across all three controls. Exact 2/4/2-line styled tooltip
content replaces visible policy prose; the page uses shared Save, loading, conflict and failure
behavior. Notification edits work with unconfigured storage without resetting its saved monitor
flag; the existing policy continues to snapshot only at job start/resume.

Folded 032 adds application opt-ins, private forced-RLS notification outbox and session-independent
API service claim/finish functions, plus a registration-accept trigger retaining only opaque owner
identity and invitation issue time. Current name/email and admin formatting preferences are resolved
transiently for delivery; purged owners are skipped. Folded 033 adds a deferred terminal update
trigger that observes finalized duration, actual promoted regional generation/storage and safe
failure evidence, including automatic regions. Pause/cancel/delete and equal-state updates do not
notify. API SMTP processing is outside event transactions, durably leased/retried with stable
sender-domain Message-IDs and bounded sanitized outcomes. The requested registration/success/failure
message text is covered, including 19h 31m 35s/generation 19/5.2 GiB and failed step 20 of 58
examples. SMTP acknowledgement plus database acknowledgement is at-least-once across ambiguous
interruptions, not a claim of network exactly-once delivery.

Native fresh 001-033 and populated-legacy additive-adoption tests pass, including CSRF/auth, atomic
revisions, legacy monitoring integration, finalized deferred events, no duplicated terminal notice,
disabled defaults, local SMTP transcripts, minimal queue payload and durable retry. Live adoption
preserves existing data, monitoring, old routines, storage/ACL/RLS, namespace and ledger, introduces
only the required metadata-read grants, and queues no old events. Full Go/Helm suites, API/database
race checks, generated contracts, 266 affected UI tests, build/CSP/CSS and formatting pass.
Built/published synthetic browser checks verify both themes at 1440/390px, exact desktop line
counts, width/spacing/heading comparisons against Preferences, intrinsic uniform frames, CSRF saves
and disabled-storage behavior. All six Deployments are healthy; values and 30 non-hook manifests
match; current Harbor API/UI tags match deployed pins. The existing Coverage-readiness compiler
overlay is retained for the separate unfinished gate; worker/controller binaries are unchanged.
Disposable native fixture/forwarding are removed. No Git staging or commit is performed.

Helm 297 broadens the dark magenta orb highlight to a circular 11px radius and lowers its
opacity/whiteness to a pink-tinted 48% layer, removing the concentrated shiny spot while retaining
the approved rim/feather treatment. Avatar letters now use exactly 1.5rem/weight 450 (24px at the
default root size). The shared information dialog's large heading is **Workouts Explorer**, with its
existing About menu action retained. Build/CSP/format checks and five focused About/avatar/metadata
tests pass. Built/published synthetic checks pass 16 role/theme/viewport/image combinations for the
exact font/weight, unchanged image/gradient masks and trigger geometry, diffused highlight,
menu/keyboard behavior and dialog heading. All six Deployments are healthy; effective values and 30
non-hook manifests agree; Harbor's current UI tag matches its pin. No Git staging or commit is
performed.

Helm 296 refines the shared avatar treatment. Photo visuals are 46px with a 2px mask transition (1px
inward/1px outward around the 44px nominal circle). Gradient visuals remain 48px with a 3px
transition (1px inward/2px outward). A localized dark-theme upper-left specular layer strengthens
the spherical highlight without changing the original gradient/rim color stops; the light palette is
retained. Lettering increases from 0.82rem to 1.2rem (13.12px to 19.2px at the default root size).
The trigger footprint, hover geometry and keyboard outline remain stable. All 159 App/AdminApp
tests, build/CSP and formatting pass. Built/published synthetic checks pass 16
owner/admin/theme/viewport/image combinations, including exact dimensions, mask widths, larger font,
highlight state, menu and keyboard behavior. All six Deployments are healthy; values and 30 non-hook
manifests match; Harbor's current UI tag matches its deployed pin. No Git staging or commit is
performed.

Helm 294/295 introduce the first shared avatar style iteration: transparent border, unchanged 44px
trigger footprint and a 48px visual whose outer 4px radial mask fades around the nominal circle. The
center lettering/photo is not blurred. Dark mode uses a deeper plum-magenta gradient and pale
lettering; light mode uses a lighter rose-magenta gradient with dark lettering. Both roles share the
same component. Optional imageOnly avatar requests return private-cacheable 204 when Gravatar is
unavailable, allowing the header's theme-aware fallback rather than an opaque server SVG.
Existing/forced SVG previews, real image delivery, authentication, privacy proxying and
identity-scoped caching are retained. No database changes. API regression tests verify
image/no-image/legacy variants; all 159 App/AdminApp tests, generated checks, UI build/CSP and
formatting pass. Built/published-site synthetic browser checks cover 16 role/theme/viewport/image
combinations, verifying transparent border, feather mask, no layout shift/overflow, sharp center,
menu interaction and keyboard focus. All six Deployments are healthy; values and 30 non-hook
manifests match; current Harbor API/UI tags match deployed pins. API compilation preserves the
deployed Coverage-readiness contract for the separate unfinished gate. No Git staging or commit is
performed.

Helm 292/293 replace the administrator's standalone Sign out with the shared avatar/full-name menu:
Preferences, persisted admin theme switch, shared About and Sign out, without Data Sources. Profile
fixes username admin and the bootstrap- populated email read-only, with editable full name
defaulting to Administrator. The shared Preferences form keeps only Profile and six Display fields
for admin; no owner-only controls or Diagnostics are submitted. Its content-height variant measures
772px at 1440 x 1100, with exactly 20px standard padding from the last Display row to the footer
separator; 390px viewports retain bounded internal scrolling. Console preferences is removed from
Settings navigation and its legacy route opens the new dialog. Admin date/time formatting and
Users/Regions paging consume the independent saved preferences. Shared owner UI behavior remains
covered.

Folded 032 adds a forced-RLS administrator preference table and three administrator- session-bound
routines, API-executable without direct API table privileges. Only the security owner's two required
principal-column grants are added. No new migration/version or credential/email reset occurs. Native
fresh 001-033 tests verify bootstrap identity, profile edit, preference persistence/initialize-only,
owner isolation, CSRF, immutable email, avatar fallback and database privilege boundaries. Guarded
populated-legacy adoption rejects duplicates and preserves existing identities, sessions, owner
preferences, old routines, table storage/ ACL/RLS, namespace and ledger. Live adoption passes the
same checks.

The shared About footer now reads Version 0.1.0 | <preferred build date>, using repository VERSION
(singular) and the immutable UI build timestamp. Vite embeds and publishes the same metadata in
build-info.json; SOURCE_DATE_EPOCH supports reproducible release metadata. The Docker build includes
VERSION and the referenced OSM documentation contract. The deployed artifact records 2026-11-29 T
04:08:50.588 Z (Nov 28 in Pacific time). All 278 affected UI tests, native API tests, full Go/Helm,
API/database race, generated checks, CSS/CSP, formatting and builds pass. Built/ published synthetic
browser checks pass light/dark at 1440/390px for dialog fields/ height, full-name save, theme
persistence after reload, preferred About date and absence of owner endpoint requests. All six
Deployments are healthy; effective values and 30 non-hook manifests match; current Harbor API/UI
tags match pins. The API compiler overlay retains the existing deployed Coverage-readiness contract
for the separate unfinished gate. Disposable native fixture/forwarding are removed. No Git staging
or commit is performed.

Helm 291 narrows administrator Operations to **Announcements**. Overview, System tasks, Incidents,
Audit and Recovery menu entries are removed; retired/default Operations URLs replace-navigate to
`/admin/operations/announcements`. The existing Announcements placeholder remains for the next
page-design discussion. Specs now record selected-user dismissible notices delivered into
already-active sessions, selected-user email messages, planned Settings/OSM Processing
completion/failure email and Settings/Accounts new-registration email, Alertmanager failure routing,
and Recovery under the published Administrator's Guide. Current status remains in its owning
account/region view; forensic database evidence is retained without a dedicated audit UI. No
notification/email controls or delivery backend are claimed implemented by this navigation cleanup.
All 48 AdminApp tests, UI build/CSP and formatting pass; built/published synthetic browser checks
pass light/dark at 1440/390px for the single section, six legacy/default links, retained tab
selection, keyboard navigation and absence of owner API requests. All six Deployments are healthy;
effective values and 30 non-hook manifests agree; Harbor's current UI tag matches the deployed pin.
No Git staging or commit is performed.

Helm 289/290 fix a production workspace crash for the valid empty workout-column selection.
PostgreSQL stores the empty array correctly, but the API's enum-slice append loop left its JSON
result nil, emitting `workoutColumns:null`. The mounted Preferences component called `.includes`
even while its dialog was closed, crashing the complete signed-in workspace. API reads now allocate
a non-nil empty result; the UI tolerates legacy nulls both in checkbox rendering and first-login
preference initialization. Saved preferences are preserved, including the empty selection and the
existing Date/Type/Duration display fallback. The UI fix deploys first to restore loading even
against an older API response, followed by the serializer fix. Native account-lifecycle coverage
verifies PATCH/GET empty arrays and the actual response schema. All 208 App/Summary tests, API
checks, build/CSP and formatting pass. Built and published-site synthetic checks exercise both null
and empty-array responses in both themes at 1440/390px, with successful workspace/Preferences
loading and no page errors. All six Deployments are healthy; effective values and 30 non-hook
manifests match; current Harbor API/UI tags match deployed pins. No database adoption or
user-preference rewrite is needed. The disposable fixture and forwarding are removed. No Git staging
or commit is performed.

Helm 287/288 implement `ui.dataSync.taskHistory.maxVisible=1000` and `maxAgeDays=180` as
display-only server controls, with 0 disabling either limit. Owned top-level/latest-attempt rows are
limited by Started/Created age and newest creation order before operation/display-status filters and
pagination. A new seven-argument read-only history overload is folded into 029; the old
five-argument routine is unchanged. Direct job detail remains accessible and no history is purged.
Task history follows preferred page size, isolates old-size cache replies, resets page 1 on size
changes and corrects a shrinking last page. Bulk actions scope only to that displayed page; Coverage
routes/job and batch construction are not changed. Existing artifact pagination remains independent.

The same rollout makes `worker.autoSyncInterval` authoritative for every source. Both UI labels
share its backend-reported words. Whole-day cadences use the selected local clock and calendar-day
stepping across DST; other cadences use a durable accepted-Save anchor, first running one interval
later and skipping missed slots without completion-time drift. Every Save resets that anchor.
Policy/time-zone changes recompute future slots appropriately. Helm 1 d..7 d aliases normalize to 24
h..168 h for the existing worker binary. Folded 006/021 add the anchor/helper and preserve scheduler
leases, frozen source sets, source-generation checks and purge guards; no numbered migration or
schema/ledger change is introduced. Native fresh 001-033 migration and restricted-role
history/scheduler tests pass, including 12 h, 48 h, local DST clocks, Save/reset and policy changes.
Populated guarded adoption rehearsals cover both pre-existing trigger forms, reject duplicates,
preserve old job/event tuples, existing timers/source/preferences, routine metadata, storage/
ACL/RLS and ledgers; live adoption passes the same checks. Existing next-run values are preserved at
adoption and old anchors use last-known source-update timestamps.

Full Go/Helm suites, config/database/API/worker race checks, generated checks, 391 affected UI
tests, build/CSP and lint/render pass. Built/published synthetic browser checks pass light/dark at
1440/390px across all preferred page sizes, partial-page 27-job commands with unchanged 2000-route
payload counts, page correction, matching 12 h/48 h labels and correct local-time picker enablement.
All six Deployments are healthy; values and 30 non-hook manifests match; Harbor API/UI current tags
match the deployed pins. The API compiler overlay retains the deployed Coverage readiness contract
for the separate unfinished gate; worker binaries are unchanged. The user-edited values layout and
requested numbers are preserved, with missing descriptions restored and Helm docs regenerated. The
disposable fixture databases, pod and forwarding are removed. No Git staging or commit is performed.

The Helm README is rewritten as a first-time installation/configuration guide: prerequisites,
values, Secrets, HTTPS routing, install/check commands, map regions, user defaults, optional
monitoring and upgrade references. Deployment journals, dated receipts, milestone claims, SQL
internals and extended recovery procedures are removed from the public template; the former
narrative is archived under ignored `docs/internal/helm-readme-deployment-history.md`. Values
descriptions no longer repeat stale folded-contract/undeployed claims. Users and all values groups
use readable Title Case headings. Root AGENTS.md and a non-rendered template note define this
audience/style boundary and regeneration workflow. New Helm tests reject deployment-history markers,
non-generic example hosts, oversized prose, lowercase headings and broken local links. Helm
tests/lint/render checks pass; the complete rendered manifest is byte-for-byte unchanged across this
documentation-only edit. Setting values are preserved and no application rollout or Git commit is
performed.

Helm 285/286 add the top-level `users` block between `logging` and `ui`.
`users.invitations.expirationDays` defaults to 7 whole 24-hour days and accepts 1..30; new
invitations/resends capture the current setting without rewriting existing expiry values.
`users.defaultPreferences` uses stored enums and defaults to dark, imperial, 12 h, mm/dd/yyyy,
monday, 5 recent custom ranges, 25 rows and only date/type/duration/distance. Browser registration
supplies its detected IANA time zone; there is no deployment time-zone default. Registration seeds
preferences transactionally, marks browser registrations initialized, and preserves the legacy
first-sign-in detection path for API clients omitting time zone. Existing saved preferences are not
reset. There are no duplicated chart settings; API pagination ceiling and shared password minimum
remain distinct existing settings. Helm/schema/ runtime validation cover all enums, bounds,
duplicate columns, unknown/legacy keys, and the page-size ceiling. The user's simplified column list
is preserved; generic Helm documentation now supports a scalar list documented as one setting, with
all allowed columns described. Existing 002 folds a validated whole-day 1..30 constraint and narrow
expiry INSERT permission, with no new migration/version. Guarded adoption passes on a populated
legacy-contract fixture and live, preserving original token/ preference tuples, storage identities,
ownership/RLS/table ACL, unrelated column privileges/constraints/functions, namespace and ledger.
Duplicate adoption and invalid durations are rejected. Native account/configured-default tests
verify 1/30-day creation/resend, unchanged old expiry, all configured preferences and registration
time zone, invalid input, and persistence across deployment changes. Full Go/Helm suites,
config/API/database race checks, 107 App tests, generated contracts, UI build/CSP and formatting
pass. Built/published-site fixtures pass in both themes at 1440/390px in Pacific/Tokyo with
registration time-zone capture and successful sign-in redirection. API deploys before the new
registration payload. All six Deployments are healthy; effective values and 30 non-hook manifests
agree; Harbor current API/UI tags match pins. Disposable databases/pod/port-forward are removed. API
compilation retains the deployed Coverage-readiness contract for the separate unfinished gate. No
Git staging or commit is performed.

Helm 284 adds shared styled help to Accounts/Users **Invited** and **Expired** statuses:
**Invitation sent on Nov 28, 2026 at 1:42 PM**, with the question-mark cursor and equivalent
keyboard focus/Escape behavior. The administrator-only directory adds nullable `invitationSentAt`,
using the latest successfully delivered token's issue timestamp across the canonical email's
invitation history; resends refresh it, failed/unconfirmed sends do not supersede success, and
registered users/missing evidence expose null. Formatting follows the existing local English console
convention with no seconds. No migration or runtime schema version changes are needed. Native
restricted-role API tests verify initial/resend/failed/expired/ accepted behavior, administrator
authorization, JSON contracts and real SMTP transport. All 64 focused admin/tooltip tests, full
Go/Helm suites, API race tests, generated-contract checks, UI build/CSP and formatting checks pass.
Built and published-site fixtures pass in light/dark at 1440/390px in Pacific/UTC, checking styled
portals, cursor, keyboard/Escape, resend refresh and unchanged active status. All six Deployments
are healthy; effective values and 30 non-hook manifests agree, and Harbor's current API/UI tags
match deployed pins. A cold-node API image pull stalled; a desired-ReplicaSet-owned replacement on
the existing API's cached node completed the rollout without changing deployment manifests or
interrupting the healthy API. The disposable fixture and port-forward are removed. API compilation
retains the deployed Coverage-readiness contract for the separate unfinished gate. No Git staging or
commit is performed.

Helm 283 fixes the progress dialog's promotion storage handoff. The controller projects only the
affected region as soon as its owned build becomes active, publishing promoted identity and measured
size together rather than clearing the candidate and waiting up to five minutes for a catalog
refresh. Already-current projections are not repeatedly remeasured. The dialog accepts either
polling order, preserving the same current request's measured candidate until the matching active
footprint arrives and keeping candidate-only values pending. Superseded requests and other build
identities still show n/a. A restricted-role native PostgreSQL regression passes through
candidate/promotion reconciliation without waiting for job completion or periodic refresh; foreign
execution and missing-region guards and idempotence pass. All 106 Regions UI tests, the full Go/Helm
suites, focused OSM/controller race checks, UI build/CSP and formatting checks pass. Built and
published-site synthetic browser checks pass in both themes at 1440/390px with zero n/a gaps through
either polling order, pending/normal color transitions and unrelated-request protection. All six
Deployments are healthy; effective values and 30 non-hook manifests agree. Harbor current UI/worker
tags match deployed pins; the shared worker image changes only osm-controller. Disposable database
fixture and port-forward are removed. Nevada build 116/generation 2 completed successfully at
12:27:35 PST with its matching 1,436,327,936-byte footprint. No Git staging or commit is performed.

Helm 281/282 harden managed updater application-database heartbeats after Nevada build 116 stopped
during identity propagation. Heartbeats retain the database or network cause as **Application
database heartbeat failed: ...** through context cancellation, checkpoint summaries and termination
evidence used by the controller and progress dialog. Actual credentials/capabilities are redacted.
Helm `osm.regionUpdates.heartbeat.failureThreshold` defaults to 3 (supported 1..100), passed as
`OSM_HEARTBEAT_FAILURE_THRESHOLD`; successful heartbeats reset the count. Processing and deletion
stop only at that consecutive-failure threshold, while explicit pause/cancel and rejected execution
capabilities stop immediately. Existing best-effort bounded cancellation cleanup is preserved.
Current image tags and deployed pins agree; the updater image changes only osm-update and the shared
worker image changes only osm-controller, retaining the existing ingestion/Coverage binaries. No SQL
adoption is needed for this rollout. Full Go/Helm suites and focused updater/OSM/controller race
checks pass. Published-image smoke pods verify invalid-threshold rejection and descriptive real
connection-refusal termination evidence under the non-root/read-only configuration; disposable pods
are removed. All six Deployments are healthy, effective values and 30 non-hook manifests agree, and
the live job template contains threshold 3. Nevada remains failed/resumable with its original
historical error; a subsequent resume uses the new executor. No Git staging or commit is performed.

Helm 280 removes the redundant unfiltered session count from Summary's pager. When column filters
are applied, accepted matching results show **N** filtered workouts at the table's left edge,
vertically centered with the right-aligned page controls; one uses singular workout and zero remains
visible. Drafts and requests for new filters do not mislabel retained results; clearing all filters
hides the count immediately. Range totals remain unfiltered. All 111 Summary/pagination tests,
type/build/CSP and formatting checks pass. Built/published synthetic browser fixtures pass in both
themes at 1440/768/390px, with exact desktop left/vertical alignment and unchanged page-control
positions; narrow footers retain shared wrapping without overflow. Six Deployments are healthy,
effective values and 30 non-hook manifests agree, and Harbor's current UI tag matches the deployed
pin. No Git staging or commit is performed.

Helm 279 updates the invalid date frame during input rather than waiting for blur, matching Apply
disabling. Required fields cleared through editing or the native picker also remain visibly invalid
after interaction; untouched empty fields are not marked prematurely. Valid correction/picker
selection clears the error in the same update. All 114 focused date/range/Summary cases and
build/CSP/dialog checks pass. Built/published browser fixtures confirm the 3px red frame while the
actual input still owns focus for both fields and all three date orders in both themes at
1440/390px. Both public origins, six healthy Deployments, current tags/pins, effective default/local
values and 30 non-hook manifests agree. No Git staging or commit is performed.

Helm 277/278 keep the valid date-field border accented when the pointer enters the calendar's padded
area, alongside the icon. Invalid date fields draw a 3px inset overlay above both input/calendar,
with unchanged measured geometry and pointer events passing through. Shared DateInput validity
observes canonical calendar and native constraints, reports changes to range forms, and clears its
invalid state on correction or picker selection. Custom-range Apply is disabled for empty/invalid
required dates and while a submitted date-order error marks the fields invalid; range completion and
native-picker recovery restore the enabled state correctly.

All 563 affected UI cases pass across the main suites and focused error-state regression.
Built/published browser fixtures check both fields in all three date orders at 1440/390px in each
theme: shared hover colors, four 3px inward edges, identical control dimensions, disabled Apply and
valid correction, with native picker/ISO-form behavior intact. Build/CSP/dialog checks pass. Both
public origins serve matching assets; six Deployments, current tags/pins, effective default/local
values and 30 non-hook manifests agree. No Git staging or commit is performed.

Helm 276 standardizes primary centered-state messages with content-state-message and the existing
Regions --table-message-font-size token (1.1rem/17.6px). Loading, empty and unavailable/error text
share this treatment across dialog-table overlays, Summary totals/provenance, Consistency chart
placeholders, Stats table states, Data Sync history/run detail/artifact sections, admin
settings/storage and map states. Bare section paragraphs use a centered modifier inheriting reserved
height; query-error typography applies to message text while recovery controls retain their existing
sizing. Inline field-value placeholders and progress notices keep their contextual treatment.
Storage's unavailable pie text is width-bounded.

All 542 affected UI tests, build/CSP and focused CSS checks pass. Explicit held-fetch browser
fixtures verify 31 loading/empty/unavailable message instances in each theme against the actual
Regions font, with no page errors. Table/chart text is centered to within 0.01px horizontally and
exactly vertically in its existing region. The same checks pass on published assets, both public
origins match the build, and all six Deployments, current tags/pins, default/local values and 30
non-hook manifests agree. No Git staging or commit is performed; the accumulated changes remain in
the user's working tree pending explicit approval.

Helm 275 redeploys the user's manual change to 12px heading padding. The stylesheet hash is
identical before/after the build. Published-asset browser checks confirm 12px computed padding and
24.5px balanced visible whitespace in both themes and wide/narrow layouts; both public origins serve
the verified assets. Build/CSP/Data Sync CSS checks pass, and all six Deployments, current
tags/pins, effective default/ local values and 30 non-hook manifests agree. No additional
application styling edits.

Helm 274 aligns the page-only menu heading with the action text's shared 12px horizontal inset. Its
vertical menu inset accounts for the first 44px action's centered 19px text line; browser range
measurements show exactly 20.5px visible whitespace above/below the heading while retaining the
0.68rem header font. Built/published browser fixtures cover both themes at 1440/390px, keyboard and
bulk-action behavior without production mutations. Build/CSP/Data Sync CSS checks pass. Both public
origins match the verified assets; the UI-only rollout's pins, effective default/local values and 30
non-hook manifests agree and all six Deployments are healthy.

Helm 273 removes the generic history-action-note class from the page-only menu heading: its later
0.85rem rule had overridden the shared 0.68rem header declaration. Dedicated label padding preserves
geometry. Browser acceptance now compares the actual computed heading font with both table headers
and Run detail field-label CSS: 10.88px, weight 720, tracking 0.6528px and uppercase in both themes.

Common numeric dates and date-entry output no longer zero-pad month/day, including callers
requesting two-digit Intl parts. July 4 displays 7/4/2026, 4/7/2026 or 2026/7/4; format-choice
names/placeholders, four-digit years, parsing of padded inputs, canonical ISO values and named-month
dates remain intact. Explicit Map/App test display selectors follow the new numeric presentation
without broadening identity matching. All 701 affected UI cases pass across focused suites, with
build/CSP/CSS checks. Built/published-asset browser fixtures verify all three saved orders, unpadded
field values, ISO submission, native-picker behavior and computed menu typography in light/dark at
1440/390px. Both public origins serve matching assets; the UI-only rollout preserves all other pins,
default/local values and 30 non-hook manifests, with six healthy Deployments. No API, database or
migration changes.

Helm 272 adds the per-user date-format enum mm/dd/yyyy (default), dd/mm/yyyy and yyyy/mm/dd. The
Display grid follows Theme/Units, Time zone/Clock format, Date format/First weekday and Custom date
ranges/Table rows per page. Shared pure English date helpers cover numeric, written month/day/year
and month/year displays; timestamp zones, clock precision, recorded-offset/DST fallbacks and ISO
data/sort/ filter/query values remain independent. Retained user views use a preference context.
Admin displays use the same helpers with the English default.

DateInput renders preference-ordered text and keeps a correctly anchored invisible native date field
for the picker and ISO FormData. It validates actual calendar dates, supports ISO paste/compact
numeric entry and synchronously propagates range completion during focus transfer. Field focus
selects text for replacement; the native picker and enlarged 44px button remain intact. Browser
acceptance verifies all three preferences across Save/reload, English month order, placeholders,
native picker activation and ISO form values in both themes at 1440/390px.

The date_format column/default and named CHECK are folded only into the existing 002
account/preferences migration. Approved source inventories change only for that fold; no migration
number, schema version or minimum-runtime version changes. Native fresh migrations, account
lifecycle/default/round-trip/invalid-format tests, runtime readiness and a guarded
predecessor-schema adoption rehearsal pass. The live adoption preserves existing values/timestamps,
column metadata, table OID/ relfilenode, owner/ACL/RLS, original constraints, namespace and
Goose/schema ledgers; the two existing rows receive only the constant mm/dd/yyyy default. Duplicate
adoption rejects rather than overwriting saved choices. No Coverage gate SQL is adopted; the API
build retains its deployed Coverage-readiness compiler overlay.

The page-only Task history menu now reads JOBS ON THIS PAGE ONLY in the same shared column-header
typography, without a divider below, and actions read Retry (partially) failed jobs / Cancel
running/queued jobs. Preparation results are ordered by the visible page before sequential
submission. Shared Consistency/ Storage disclosures extend 12px above and below the title; equal
negative margins preserve visible spacing. Native geometry checks confirm 28px to 52px targets with
unchanged text/card/chart coordinates, and clicking both added regions works.

The Go suite, modified API/database race checks and generated contracts pass. A full 1231-test UI
run passed 1228 cases; three old native-date-value expectations were updated to assert canonical ISO
fields, and all seven targeted Map cases then pass. Other date/preference and popup suites pass.
Build, CSP and focused CSS checks pass. Published-asset browser fixtures verify preferences,
disclosures and renamed bulk commands without mutating production jobs or personal preferences. Both
public origins serve the exact HTML/CSS/JS and new API contract. All six Deployments and current
Harbor/local/deployed pins, effective default/local values and 30 non-hook manifests agree. The
owned native fixture and port forwards are removed.

Helm 271 adds the Task history header ellipsis and current-page-only bulk retry/ cancel actions
using authoritative row-action eligibility, four bounded detail reads and sequential
existing-endpoint submissions. Exact full-acceptance notices and partial-rejection counts preserve
scope/navigation; auth/context loss or unmount stops remaining dispatch. It also deploys the shared
padded calendar button and delayed styled native-picker hint across manual/custom date fields. All
517 affected UI tests and built/published browser fixtures pass. Verification uses synthetic jobs
only; actual user jobs are not bulk-commanded by the agent.

Helm 270 emphasizes available GiB and bold available percentage with the theme's foreground color.
The used-size label now includes usable-filesystem percentage; the existing measured-label fit check
includes the entire string and padding. Both themes retain their appropriate inside readability
shadow, while outside labels keep the existing margin and no shadow. All 48 affected UI tests, build
and CSP checks pass. Built and published-asset browser checks at 1920/1440/390px verify
foreground/700-weight emphasis and a boundary case where the old padded label fits but the new
padded 143.6px label correctly moves outside an 86.2px fill. Default/ local values, all 30 non-hook
manifests, current Harbor/local/deployed pins and six healthy Deployments agree. Both public origins
serve the verified entry assets.

Helm 269 moves Storage usage above Update history in OSM Maps navigation, keeping Regions first. All
37 administrator-workspace tests, the UI build and CSP checks pass. The UI-only rollout preserves
routes/default selection and matches current Harbor/local/deployed pins, effective default/local
values and 30 non-hook manifests.

Helm 267 adds optional requested capacity to Storage Usage from
`kube_persistentvolumeclaim_resource_requests_storage_bytes`. Live Prometheus reports exactly
53,687,091,200 bytes (50 GiB) for each of the three configured PVCs. Requested-size observations are
matched by namespace/PVC and aggregated once per pod; missing, stale, ambiguous, unsupported or
incomplete request metrics fall back to measured filesystem capacity without discarding usable
filesystem charts. The right-end label now shows the requested size, with a shared tooltip
explaining requested versus usable capacity. Used/free percentages retain the filesystem
denominator. The API build preserves the existing deployed Coverage-readiness contract via its
private compiler overlay; no independent gate adoption or SQL changes are included.

Helm 268 aligns automatic X-axis intervals and positions with that same displayed
requested-or-fallback size. It does not demand or append an end tick: 50 GiB naturally includes 50
in five-GiB intervals, while 63 GiB uses regular ticks through 60. Regression tests distinguish a 50
GiB request from a 49.9375 GiB filesystem and confirm unchanged bar-fill/free-space percentages,
missing-request fallback and non-forced endpoints. The Go suite, storage-reader race checks,
generated API contract, 48 affected UI tests, production UI build and CSP/dialog checks pass.
Explicit-metric browser fixtures on both built and published assets verify requested labels,
fallback, tooltips, axis positions, geometry, simulated failover polling and retained errors in both
themes at 1920/1440/390px. Both public origins serve matching assets and the new API schema.
Releases 267/268 are healthy with default/local values, 30 non-hook manifests and current
Harbor/deployed pins consistent; no dated tag aliases are created.

Helm 266 refines Storage Usage: desktop sections use 80% of the prior report width, the pie circle
is 108px (25% smaller), and its legend group sits at the content's right edge. The bar receives
remaining space, with twice the card padding between the capacity label and pie. Measurement/PVC and
availability share the row above the track; availability aligns to the track edge, not the capacity
label. The metadata-to-track gap matches the track-to-axis gap, and the complete bar block is
vertically centered on the pie circle. Shared local date/time formatters produce the requested
measured-on date/time copy. Foreground emphasis and the exact footer and retained-refresh error text
are included. Narrow layouts preserve readability.

Native df -B 1 and Prometheus agree on 53,619,982,336 bytes (49.9375 GiB), which is 64 MiB below the
nominal 50-GiB provisioned volume; df -h rounds it to 50 G while the page shows 49.9 GiB. Normal
visible polling remains 30 seconds with a 15-second backend snapshot cache. During the outage
investigation, direct read-only SQL and fresh exporter metrics both reported pod 0 and pod 1 as
writable primaries; pod 2 was streaming from pod 0. The unchanged API correctly rejects that
ambiguous role snapshot instead of guessing the selected primary. A new regression case covers
multiple-primary reports, and UI tests verify legitimate role changes and exact retained-data error
text. Database election/rejoin state was not modified.

All 44 affected UI tests, backend storage-reader tests, the UI build and CSP/dialog checks pass.
Built and published-asset browser checks cover light/dark themes at 1920/1440/390px, exact width/pie
dimensions, twice-padding gap, metadata/axis spacing, foreground colors, vertical centering, polling
role changes and accepted-data retention on errors using explicit synthetic observations. Both
public origins serve matching HTML and entry assets. The UI-only rollout is healthy; all six
Deployments, current Harbor tag/pin, default/local values and 30 non-hook manifests match. No
API/database changes or new migrations are deployed.

Helm 265 implements OSM Maps > Storage usage with the Storage Usage content heading and
Consistency's disclosure cards. The actual observed primary opens by default; replicas start
collapsed. Each pod has a capacity-anchored green/yellow/orange/red usage bar and a two-slice
used-space pie, with per-pod configured-database sizes. Bar thickness reuses Consistency's date-slot
measurement (42px in acceptance), rounded ends and equal inside-label insets; low usage puts the
label outside. Ticks use whole GiB values, with alternate narrow-screen labels omitted to avoid
overlap. The unavailable state uses the exact two-line copy and orange frame in the shared
placeholder's centered position, without a report heading.

The new administrator-only endpoint discovers the PostgreSQL exporter cluster through the configured
namespace/PVC, reads actual primary/replica roles and joins pod/PVC/filesystem metrics to each pod's
own database sizes. Successful snapshots are cached briefly; visible-page polling retains accepted
data and disclosure choices. Stale/ambiguous/missing metrics cannot invent zero usage or a primary;
missing database sizes leave a visible unavailable pie. The residual slice is explicitly described
as including shared WAL/temp/overhead, not precise ownership. No SQL probes, schema changes,
database credentials or ledger changes are added. The API build retains the deployed Coverage
metadata-readiness contract through a private compiler overlay; the independent unfinished
admission-gate work remains in the worktree and is not implicitly adopted by this release.

Go suite, modified-package race checks, generated contracts, Helm/default-value documentation and 80
affected UI tests pass. Native administrator authentication, cookie/bearer precedence and
private/no-store storage responses pass. The broader native admin fixture's unrelated current-policy
job-claim case remains blocked by the unfinished gate fixture prerequisites; it is not claimed as
passing here. Built-UI browser checks cover both themes at 1440/390px, bar/reference sizing,
capacity/value alignment, transition stops, outside-label fallback, disclosures, no overflow and the
exactly centered unavailable frame. Authenticated deployed browser checks confirm all three real pod
sections and pies in both themes with no page errors. Both public origins serve the exact built
HTML/CSS/JS. All six Deployments, current Harbor tags/pins, effective default/local values and all
30 non-hook manifests match. The owned native fixture and port forwards are removed. The previously
requested Stats navigation-only New coverage label is included; the report heading remains New
Coverage.

Helm 264 deploys the Summary data-ready reveal and OSM progress follow animation. Totals start their
existing 30%-to-full 500 ms/ten-step fade only when visible data is ready, including first entry
after refreshing another tab and fast refreshes; card DOM/focus and reduced motion are preserved.
Automatic task following past 20 uses a one-second 250 ms acceleration/450 ms cruise/300 ms
deceleration profile. Manual scroll input interrupts it; stable polls do not restart it. Unit and
real-browser checks verify timing, final alignment and reduced-motion behavior in both themes and
wide/narrow viewports. The deployment's initial wait expired on a slow image pull; it subsequently
completed with the new UI pod fully ready.

Helm 263 corrects disk-bound identity-label aggregation for current imports. The previous
250000-segment label batch took 18 m 5 s with random heap/index probes and a full identity-table
scan. Read-only EXPLAIN ANALYZE measured a sequential/hash aggregation at 32.424 seconds, compared
with the live slow batch; batch keys can be read index-only from the immutable identity table
instead of fetching wide path heap pages. The optimized script uses 64 MB work memory, disables
JIT/nested-loop plans only for initialization/label aggregation, and bounds parallel shared-memory
use. Initialization verifies that path and identity segment key sets agree.

The unchanged legacy script retains its exact original bytes and source fence. Current-import script
selection, invocation and fencing are generation-specific; all public task identities, 250000-row
boundaries and label/neighbor rules remain unchanged. Native old/new tests cover cross-batch
accumulation, directional names, locality isolation, unnamed/path exclusions and unique/ambiguous
neighbor decisions. On the real paused candidate, full key-set comparison found no missing/extra
IDs; recomputing all 174844 accumulated labels preserved names/grouping/scope and every 25 m
short-label decision. Maximum sum-order rounding was 4.37 e-11 metres.

Normal Pause retained build 82, eight stage checkpoints and 1750000 processed keys. The active
classifier backend was canceled so pause cleanup could complete. A native-rehearsed exact-preimage
adoption changed only this paused candidate's label-stage source fingerprint. Resume preserves prior
derived geometry and label accumulations. The first resumed live 250000-key batch completed in 39
seconds, versus the previous 18 m 5 s. All six Deployments are healthy; current
Harbor/local/deployed updater pins, effective values and all 30 non-hook manifests agree. Go suite,
modified-package race tests and native label equivalence checks pass. Later
neighbors/rewrite/validation/promotion remain pending; the separate Coverage map-processing
admission-gate work is not included in this rollout.

Helm 262 corrects a residential-context query-planning regression found during the first full
regional rebuild. PostgreSQL flattened the frontage lateral subquery, scanning approximately 3.8
million building footprints and computing nearest roads before restricting the result to each
500-road batch. NorCal had advanced through 11000 of 210825 access roads, with recent batches taking
approximately 20 minutes; the public postprocess task also contains this residential-context stage.

A lateral planning barrier keeps the 40 m footprint lookup parameterized by each batch road and uses
the existing geography GiST indexes. Classification rules, evidence, source inputs, importer 4 and
derivation 21 remain unchanged. Native tests compare all prior/new classifications and evidence
across shared/single-house, address, apartment, outbuilding and leaf fixtures, and require a
road-parameterized spatial plan with 20000 irrelevant footprints. A bounded 500-road replay on the
real public candidate took 4.235 seconds including the client round trip, with zero
classification/evidence mismatches against previously completed work.

The supported administrator Pause retained build 82 and 235 committed context batches. The
disconnected psql backend was explicitly canceled after it continued running and blocked pause
cleanup; its current uncommitted batch rolled back. The exact old image SQL was compared with the
planning-only change. A native- rehearsed guarded adoption changed only this candidate stage's
source fingerprint, preserving every other checkpoint field, candidate metadata and active head;
duplicate/stale adoption is rejected. The SQL-only updater image overlay preserves all existing
binaries and other scripts. The current Harbor tag, local/deployed pin, effective default/local
values and all 30 non-hook manifests match. All six Deployments are healthy. Normal Resume uses the
same build 82, skips the completed download/import and immediately commits frontage batches in
approximately 1-4 seconds. At 4:27 PM PST, completed frontage increased from 11000 to 29000 roads in
roughly 90 seconds; the managed request is Processing with no error, and the active map remains
generation 18/build 62 while build 82 continues toward generation 19. The owned native fixture and
port forwards are removed after verification. Promotion and later derivation/validation remain
pending; this rollout does not include the separate in-progress Coverage map-processing
admission-gate change.

Helm 261 adds importer 4 residential building/land-use/address/entrance context from the normal PBF
download. A bounded checkpointed stage under the existing postprocess task compiles shared-access
classification/count/reason/provenance tags before derivation 21. Raw context scratch is removed
afterward. Importer 3 resumes retain their exact filter/style/stage/fence contract; comparison
against the deployed legacy image confirms all 20 old import/SQL files byte-identical.

Matcher v84 accepts evidenced shared neighborhood roads independently of name or private-access tags
and genuinely traversed parking aisles, while classified single-house/ambiguous driveways stay
excluded. Aisle candidates require aligned nearby motion and clipped geometry needs continuous raw
support. Context-confirmed short shared turning arms use tightly bounded bidirectional/better-fit
evidence; ordinary/legacy short-stub thresholds are unchanged. V 82/v83 remain explicit execution
contracts, and approved ordinary-route v83 goldens stay byte-identical after removing only v84's
additional display decision.

Current jobs persist nullable `display_class` through the immutable parent-policy and lease fences.
Current payloads require a valid class; legacy payloads cannot override presentation. SQL readers
use one private immutable visibility helper instead of duplicating current eligibility. The new
column/constraint/helper and five effective existing function bodies were rehearsed/adopted without
changing original identities/permissions/RLS, namespace ACL or schema/Goose history. Old
classifications/evidence are not rewritten or relabeled. Idle old Coverage consumers were drained
before any v84 producer could publish unsupported work.

Regions now expose underlying `reprocessingRequired` independently of retained job overlays.
Outdated importer/derivation contracts show yellow Stale with exact shared tooltip
`Updated matcher policies require reprocessing`; current maps show Ready. Stale retains reprocessing
and historical progress actions. Clearing an overlay preserves underlying Stale while catalog
refresh is pending. Actual built UI tests verify both themes at 1440px/390px, exact tooltip,
semantic color, retained progress/focus, menus and no horizontal document overflow; 143 admin tests
pass.

Go suite, modified-package race checks, generation checks, native app read/display/ authorization
and legacy/current persistence tests pass. Real osmium/osm 2 pgsql import plus full
derive/validate/promote on an independently fetched public map fixture succeeds as importer
4/derivation 21. Five authorized private replay windows recover the cited missing geometry with v84
while retaining existing coverage; these are staging receipts, not completed production rematches.
Raw private replay input was removed and the owned two-container fixture/port forwards are deleted.

All six application Deployments are healthy; both public origins serve final UI assets. All four
current Harbor tags match local/deployed pins; installed values and all 30 non-hook resources
exactly match defaults/local. Normal authenticated admin admission started fresh NorCal request 01 A
21884355 A 77 C 6968 FC 0 D 1 A 1 D 85 ED 7/build 82 with importer 4 and storage monitoring enabled.
Previous failed candidates had already been canceled by the user; no checkpoint was discarded by
this rollout. Build 82 is still running and its promotion/context-dependent production rematches
remain pending. Old promoted maps and valid Coverage continue serving meanwhile.

Helm 260 corrects the display-only blanket driveway exclusion for matcher-approved named private
neighborhood roads. Canonical 030 display facts, entity detail, focused GeoJSON and legacy MVT plus
031 tile-local MVT now preserve the same exception. A shared accepted/rejected service-road fixture
checks Go foot/bicycle eligibility against native PostgreSQL display facts, visit counts,
detail/focus geometry and decoded tiles. Existing driveway/parking negatives stay covered. The
functional spec and ADR 0009 require testing both policy layers whenever either changes; AGENTS.md
is unchanged at the user's request.

Native fresh APP 33 installation, complete canonical-display/precomputation and selected
tile/authorization suites pass, as do runtime-role readiness and Go race tests for
coverage/database/migration packages. Live preimage adoption and derived repair were rehearsed
before deployment. Four existing function bodies are replaced under their owner, preserving exact
OIDs/ACLs/settings, namespace ACL and all schema/Goose metadata. Derived facts were refreshed for 35
affected workouts across two accounts, including one already-present fact with incomplete bounds.
Guarded receipts preserve route-cache content, match geometry/lengths and applied authority; normal
generation invalidation renews stale UI capabilities without rematching.

API/worker images contain the new exact-body readiness contract and canonical migrator sources. New
containers start before the live SQL adoption, then all four affected Deployments roll out healthy.
UI, Martin and updater image pins are unchanged. Current Harbor tags match both new pins; installed
values and all 30 non-hook resources exactly match defaults/local. All six Deployments are ready;
the disposable fixture pod and its port forwards are removed. Actual-case receipt is private under
docs/internal and temporary adoption artifacts are outside Git.

Helm 259 throttles Coverage worker cycle errors across both execution loops and the automatic-retry
loop. The first failure is logged immediately, subsequent cycle errors are aggregated for 30
seconds, and each periodic entry includes the number of suppressed errors. Idle siblings do not
reset the cadence. Existing error redaction, polling, matching, per-route outcomes, automatic-retry
budgets and health probes are unchanged. Full worker/coverage-command race tests and reader
placement/database tests pass, including simulated 30-second concurrent polling, suppression counts
and redaction. The worker image pin/current tag is updated; general worker, Coverage worker and OSM
controller rollouts complete healthy. Installed values and all 30 non-hook resources exactly match
defaults/local.

The associated read-only incident investigation correlates nine latest failed Coverage routes with
PostgreSQL 40001 and roughly nine standby snapshot-recovery conflicts in the same window. Both OSM
standbys were re-cloning and repeatedly exited when the image's 60-second startup-readiness deadline
expired. They later recovered without configuration changes and returned to streaming with zero byte
replay lag before the application rollout completed. Replica feedback remains off and
recovery-conflict delays remain 30 seconds. No database/replication settings or failed jobs were
changed by this logging release; see the
[PostgreSQL HA recommendations](internal/postgresql-ha-resilience.md).

Helm 258 vertically centers Map feedback text, including wrapped lines, with its dismiss action. The
banner uses its intrinsic width bounded by the canvas instead of unnecessarily wrapping within half
the mobile map. Initial selection creation now applies the existing five-delay retry budget to
network failures and transient 408/429/500/502/503/504 responses. Exhausted failures offer Retry;
dismissing a route preparation error or returning to the failed Map workspace starts a fresh
attempt. Pending and failed initial loads no longer claim that the range has no routes. Existing
membership recovery, request cancellation, selection scope and compatible map/camera retention
remain intact. Manual sync Scope reuses the date fields' two-column composition and gutter, with the
same narrow-screen stacking, and Start sync uses a centered content-sized standard button with the
normal form spacing.

All 661 affected Map, app-shell and Data Sync tests pass, including bounded failure exhaustion and
recovery through dismissal, Retry and retained-tab return. Production build, type/CSS/CSP checks and
diff whitespace checks pass. Actual built-UI Chromium fixtures verify both themes at 1440px/390px:
single/multiline text and dismiss centers match, dismissal loads route choices, Scope/date edges and
widths match, Start sync is centered and no horizontal overflow occurs. These are synthetic
presentation and API-response fixtures, not private production route-rendering evidence. Only the UI
pin changes; the UI rollout is healthy, the current Harbor tag matches its pin, and installed values
plus all 30 non-hook resources exactly match defaults/local. Both public origins serve the exact
built HTML/JavaScript/CSS. A separate live health check found the existing worker and Coverage
worker unready with OSM reader preflight failures; their image pins and Deployment templates were
not changed by this UI rollout. API and UI are ready.

Helm 257 replaces the progress monitoring line with a semantic two-column/two-row summary in the
same right-hand position. The monitoring row keeps its uppercase state and shares the current-task
line; both columns are left-aligned with cell padding. Database storage used shows the matching
job's measured retained-build snapshot in bold ordinary-value mixed-case units, yellow until
successful promotion, then the matching active-generation footprint in normal theme text. Known
values retain exact-byte help; unknown/unmeasured or unrelated historical builds show n/a rather
than substituting the current region's newer data. The catalog polling interval is five seconds
while progress is open, and the dialog subscribes to those same cached measurements without
additional size scans.

All 101 Regions/progress tests, production build and CSS checks pass. Actual-dialog Chromium
fixtures verify both themes and desktop/mobile containment, two-by-two semantics, first-row task
alignment, separate left column alignment, live snapshot updates, bold mixed-case formatting,
pending/promoted/succeeded colors and ID-fenced unavailable data. Theme selection is unchanged:
admin inherits the saved site theme/default dark; Console preferences is still unimplemented. Only
the UI pin changes. Current defaults/local values exactly match all installed values and 30 non-hook
resources; rollout is healthy and current Harbor tag matches the pin.

Helm 256 restores osm.regionUpdates.enabled=true in the xdev file and removes the temporary review
comment. That single value is the only configuration change. The controller Deployment/pod is
recreated and healthy; lifecycle actions and the enabled API projection are restored. Storage
metrics, OTel and existing image pins are unchanged. All computed installed values and 30 non-hook
manifests match the current defaults plus the local file exactly.

Helm 255 fixes the mixed-basis pace presentation: full and final partial unit intervals are built
from cumulative accepted observed-leg distance/time, with component/invalid-time gaps contributing
nothing. Each partial is normalized to the full preferred unit. Extrema and the mean share that same
dataset; the mean is total observed seconds/total observed meters, not an average of unequal split
paces or a separate provider-total ratio. Stationary tails remain represented, including at
exact-unit endings. Two nullable cache totals and a validated consistency constraint bracket the
mean in both units; native tests explicitly reject contradictory data. The API uses this basis for
Workout log, extents, numeric filtering/sorting and map pace metadata, with provider fallback only
when no usable GPS pace exists. Source Duration/Distance and imported observations are unchanged.
The old 12-column helper and fenced worker ABI retain their identities and permissions through a
private v2 implementation. App 33/32 and Goose metadata are unchanged; the adoption is rehearsed
against live preimages.

Historical repair checked 1,907 caches: 1,906 updated, one unchanged, no busy/timeouts. All 1,906
measured pace caches satisfy the range invariant. The 11/10 walk now has 17'25"/28'42" extrema and
21'18" average; 11/8 has 15'47"/34'47" and 19'59" average. Native cases include six minutes over
half a mile producing 12'00"/mi, partial weighting, exact-unit stopped tails, gaps,
duplicate/backward time, outliers, privacy/no-op behavior and cache constraints. API integration
verifies GPS pace reads, extents, filter/sort behavior and legacy provider fallback.

Dismissible notices share equal action insets in Summary, sync notifications/ feedback, Regions,
Stats, shell and map messages, retaining expanded-detail behavior and theme colors. Real browser CSS
fixtures verify equal top/right/ bottom gaps across seven compositions in light/dark desktop/mobile
layouts. OpenTelemetry uses default-off otel.enabled; collector.enabled is removed. Disabled mode
renders empty SDK endpoints and no UI/Martin collectors/config/CA mounts; standalone SDK
configuration also defaults off. The xdev override keeps the existing gateway enabled, and both
collector sidecars remain present. Region updates stay explicitly disabled and the controller
Deployment/pods remain absent.

All 1,169 UI tests, Go/API/worker/config/database/migration/telemetry/Helm checks, native
regressions and production builds pass. Current defaults/local values match every installed value
and all 25 non-hook manifests exactly. API/worker/UI current tags match deployed pins; the five
remaining Deployments are healthy, and owned native fixtures/forwards are removed.

Helm 254 leaves the chart's region-updates default enabled but temporarily sets the xdev override
false for review. The controller Deployment and pods are absent; the five remaining Deployments are
healthy. Regions shows the Data Sync-style warning above its heading, with exact
disabled-installation wording and a Dismiss button. Dismissal is scoped to administrator session ID
in sessionStorage, survives compatible navigation/reloads, and resets for a new login or a
subsequent enabled-to-disabled transition. Mutation menu items remain visible/disabled while
boundaries and recorded progress remain readable. Real Chromium checks cover both themes, disabled
cursors/items, no POSTs, progress access, dismissal/login scope and mobile containment.
Storage-metrics capability remains enabled independently.

Pace help returns to fastest/slowest-only formatting; the cell already contains the overall source
average. The prior cleanup's duplicate-timestamp reset was too strict: the 11/10 walk's 32 duplicate
steps made 35 short chains, and the 11/8 run retained only one full-mile sample (equal extrema
20'38"). Equal timestamps now preserve continuity while their zero-time distance/elevation legs are
ignored; backward time, rejected fixes and genuine gaps still break chains. Native tests cover both
behaviors plus existing outlier/partial-unit invariants. Historical repair checked 1,907 caches and
changed 1,794, with 113 unchanged and no busy/timeouts. Scoped source/geometry/provider/Coverage
fingerprints are preserved. Corrected 11/10 mile extrema are 1044.767004/1054.139953 seconds
(17'25"/17'34"); 11/8 extrema are 946.684197/1315.11126 (15'47"/21'55"). The original ingest
authorization and all old function identities/ACLs/settings/schema 33/32/Goose metadata are
preserved.

Regions 97 and Summary 97 tests, native PostgreSQL regression cases, Go/Helm checks and production
builds pass. Current defaults plus the revised local values match every installed computed value and
all 25 non-hook resources exactly. API/UI tags match deployed pins; owned native fixtures/forwards
are removed.

Helm 253 makes settled dialog size alignment synchronous in ResizeObserver delivery, avoiding a
paint of expanded/collapsed source content at its old top coordinate. Entry animation handling,
layout-based device-pixel snapping and child alignment events remain intact. Actual Chromium
pre-paint instrumentation reproduces four stale-position deliveries with the former callback and
zero across 32 Add/Edit/ Cancel transitions in both themes, desktop/mobile and 1 x/2 x display
scales. Four alignment and 19 source-dialog tests plus production build/CSS checks pass.

GPS-derived split/altitude/elevation caches now use existing raw display/export membership,
workout-time validity and separate contiguous positive-time chains. Complete kilometer/mile
accumulation resets at component/sequence/time breaks; partial tails and rejected fixes cannot
create fake full-unit splits. Cached envelopes cover the existing displayed geometry. Imported
points, geometry, source-reported totals and Coverage matching input are preserved. Canonical 011
adds the private computation helper and retains the existing fenced worker ABI; approved foundation
source snapshots reflect that fold. Live adoption is rehearsed from the existing function preimage
with owner/ACL/OID/settings/schema 33/32 and Goose metadata preserved.

Historical correction examined 1,907 route caches: 1,900 statistics updates and 14 subsequent
envelope-alignment adjustments, with no busy/time-out rows. The scoped 2026-11-19 Outdoor Walk
receipt confirms unchanged observations/geometry/provider metrics and Coverage input revision; its
cleaned fastest/slowest mile splits are 929.926643/1294.025298 seconds (15'30"/21'34"). Native cases
cover continuous/full units, short tails, pre-start fixes, retained geometry bounds, spatial/time
gaps, duplicate time, walking spikes, private helper ACLs and no-op idempotence. Go
API/worker/database/migration checks pass. API/UI tags match deployed pins; the current
defaults/local file still match all computed values and 30 non-hook manifests. Owned
route-statistics test pods/forwards are removed.

Helm 252 adds overall average pace to Workout log Pace help after fastest/slowest split paces, using
the same preferred-unit conversion and rounding as the visible cell. The Summary suite's 97 tests
and production build pass. Only the UI image changes; chart defaults plus the local file still match
every computed installed value and all 30 non-hook manifests exactly. The current UI tag/pin matches
and the rollout is healthy.

Helm 251 deploys current defaults plus the revised values-xdev.local.yaml directly using
--reset-values, without carrying hidden stored overrides. All computed values and all 30 rendered
non-hook manifests match the installed release exactly. This applies the explicit storage-metrics
enablement/PVC selectors, 300-second ingress timeouts and local attribution URLs. Only API/UI image
pins are refreshed; the user's other local-file revisions are preserved. All six Deployments are
healthy.

Region updates/controller now default enabled; optional storage metrics still default disabled. The
xdev file explicitly enables both, supplies its Prometheus Service IP 10.43.198.58 and selects the
current writer's data-postgresql-postgresql-0 PVC in namespace postgresql. Fresh metric samples and
a verified-HTTPS request from a disposable pod using the real updater image/CA/DNS override confirm
reachability and cardinality. The independent saved monitoring preference remains off at revision 2;
capability enablement does not overwrite the administrator's choice.

Disabled region updates now retain boundaries and existing progress/Status-cell reads, disable every
lifecycle menu action, close stale deletion confirmations and reject all seven mutation commands
server-side. Native administrator checks, 95 Regions UI tests and
Helm/default-disable/resource/probe tests pass. Acceptance explicitly disables managed regional
dispatch for its synthetic data. Controller probes use the shared six-failure/five-second contract.
Owned native PostgreSQL and metrics-check pods and the native port-forward are removed.

Helm 250 replaces unimplemented admin sections with the shared content-sized cyan future-release
note, centered horizontally/vertically without the Administration eyebrow or page heading. Storage
and cleanup is renamed Storage usage; Update history and storage functionality remain deferred.
Regions displays measured unpromoted build allocation in yellow beside active usage, or alone on a
first build, with independent exact-byte tooltips. Measurements sum retained ordinary/ unlogged
table and materialized-view allocation including indexes/TOAST, after successful task/batch scratch
cleanup and on retained failure/pause exit. The controller publishes completed snapshots;
unmeasured/mismatched/promoted/removed candidates are hidden and sorting uses the displayed total.
No active or eligible stopped builds needed an initial live backfill.

OSM storage metrics move under regionUpdates.storageMetrics and default disabled. The URL, metric
names and selector labels reach actual value/source-timestamp queries without exporter/pod/PVC
discovery. Custom selector maps do not inherit Kubernetes labels. The default kubelet pair resolves
the currently verified writer PVC; node-exporter pairs are supported. The optional Service IP
overrides the configured hostname only. Missing/disabled integration forces the admin setting off
and is applied to each new execution without changing existing execution policy. Configured
missing/stale/ambiguous metrics still block monitored work. Manual updater/evaluator templates and
operator queries use the same optional configuration; no Prometheus lookup is required while
disabled.

Native PostgreSQL tests validate post-cleanup physical sizes, removed-schema suppression, admin
settings enforcement and legacy/new execution policy capture. Fresh source 33 migration preserves
the approved lifecycle guard with an early source-timer fence; application 032 avoids rewrapping
that capability-aware guard. The app/OSM adoption is rehearsed from live preimages, preserves old
function identities/owners/ACLs/settings, namespaces and Goose ledgers, and retains schema 33/32 and
11/10. Unit Go/worker/controller/config/database/migration/Helm tests, 134 focused UI tests,
generated contracts and production builds pass. Real Chromium fixtures verify both themes, centered
content-width frames, mobile containment, yellow independent byte targets, numeric column fit and
forced-off monitoring. All six live Deployments are healthy, all 555 catalog entries have the new
snapshot fields, and the catalog role can read both new columns. API/worker/ updater/UI current tags
match deployed pins. Owned native fixtures/forward are removed.

Helm 249 separates cursor gaps: standard styled tooltips and Summary hints use 1.5rem, while map
route/Coverage popups with bottom-center triangles use 1rem in all modes. Both derive pixels from
the root font through the same helper, using separate theme tokens and matching fallbacks. Styled
select hover-accent borders now require an enabled trigger, covering unchecked source Auto Sync and
temporary Save/checking disablement while retaining the blocked cursor and enabled hover.

The 44 focused source/tooltip/map tests, CSS checks and production build pass. Actual source-editor
Chromium fixtures in both themes confirm unchanged resting borders over all three disabled time
controls in both unchecked and pending-Save states, enabled hover accents and the stable disabled
Save label. Separate fixed/ following tooltip fixtures confirm shared 24px/30px and map 16px/20px
offsets at 16px/20px root sizes, in both themes, with keyboard anchoring preserved. The current UI
tag matches the deployed digest, and the rollout is healthy.

Helm 248 keeps the source editor action labeled Save while saving/checking, with its existing
disabled/busy state preventing repeat submissions. The source table continues conveying connection
progress. The shared tooltip gap and fallback are reduced from 3rem to 2rem across standard help,
Summary hints and map popups. The 44 focused source/tooltip/map tests, CSS checks and production
build pass. Actual shared-component Chromium fixtures confirm fixed/following modes in both themes,
32px/40px gaps at 16px/20px root sizes and keyboard anchoring. The current UI tag matches the
deployed digest, and the rollout is healthy.

Helm 247 matches source help-label input gaps to Type/Name at the shared 8px spacing without
changing the circled markers. The daily-sync frame has equal 12px inner padding around its time
controls, making it 8px taller at the standard root size. Hours/minutes/AM-PM selects opt into the
shared compact panel variant: no checkmark, reduced horizontal item padding and nonwrapping centered
numeric/period values; other selects retain their existing indicators. The shared cursor-tooltip gap
and fallback increase from 1rem to 3rem, including map popups and Summary hints.

The 44 focused source/tooltip/map tests, production build and CSS checks pass. Actual-component
Chromium fixtures verify all source-label gaps, equal frame padding, unchanged marker dimensions and
single-line unchecked time options in light/dark 12/24-hour desktop layouts, plus mobile
containment. Separate fixed/ following tooltip fixtures confirm 48px and 60px gaps at 16px/20px root
sizes in both themes and element anchoring for keyboard focus. Current UI tag and deployed digest
match, and the rollout is healthy.

Helm 246 unifies pointer-triggered styled help on both cursor coordinates and a shared 1rem vertical
gap. Tooltips portal by default, including Summary precision and time-zone help; Manual sync
reprocess help now uses that same component while preserving its native checkbox, single Tab stop
and immediate focus reveal. Cursor-following help tracks both axes; fixed help captures the latest
cursor point through its reveal delay and freezes once visible, including coalesced motion across
the reveal boundary. Keyboard focus stays element-anchored, pinned pointer help retains its captured
point, and viewport/clipping guards remain. Summary's custom mode hint and map route/Coverage hover
popups use the shared gap; map popups anchor above the cursor, and the old checkbox-specific -2px
correction is removed. All 1,150 UI tests and CSS/type/build checks pass. Actual-component Chromium
fixtures verify fixed/following modes in light/dark themes at 16px and 20px root sizes, with the
corresponding 1rem gaps and keyboard anchoring. The current UI tag matches the deployed digest and
the rollout is healthy.

Helm 245 moves source field help from inputs to muted circled question marks beside labels. The
shared InfoTip uses the existing portal/cursor-positioning owner with the 750 ms hover delay,
immediate pinning and keyboard anchoring. Source inputs retain their accessible descriptions without
hover/focus popups. The editor consumes Escape for active help before the dialog can close. All
Automated sync question-mark tooltips use the same cursor-centered positioning, with explicit Stale
after lines: "Show a warning after this period if no new" and "workouts have been imported by
auto-sync". Tooltip/source (39) and Data Sync (241) component tests, CSS/type/build checks pass.
Actual-component Chromium fixtures verify all nine help targets in light theme plus representative
Automated/source targets in dark, including pointer centering, normal delay, input-hover silence,
two painted Stale lines and pin/Escape behavior without closing the editor. The current UI tag
matches the deployed digest and the rollout is healthy. The owned disposable scheduler databases and
their port-forward have been removed.

Helm 244 adds independent daily source times to Add/Edit source. The setting's full-width highlight
holds the checkbox and right-aligned Time of day controls: hours/minutes and AM/PM only for 12-hour
preferences. Disabled sync retains muted, disabled time controls. Saving uses HH: mm in the
preferred zone, and Next run reports the earliest enabled-source timer. Existing interval sources
retain their timing until saved with an explicit daily time. Canonical 006/021 and the rehearsed
live adoption retain source/schema 33, original function metadata and Goose ledger. Native tests
cover independent admission, wrong leases, legacy exclusion, secret snapshots, source-time
validation/isolation, preferred-zone updates and DST. Full API/worker/Coverage readiness and the
scheduler privilege-fault matrix pass.

The Stale badge uses dark orange #b 45 a 12 and white text at 4.76:1 contrast in both themes, with
unchanged compact dimensions. Nineteen source-dialog tests, four shell source tests, Go
API/database/migration checks and generated contracts pass. Real Chromium checks cover both themes,
12/24-hour formats and desktop/mobile containment, with one desktop setting row and retained values
across format changes. The API/UI current tags match the deployed immutable digests; both rollouts
are healthy.

Helm 243 groups Users actions with a divider after View usage for registered users, and separates
Workout log view actions from available exports. Region boundaries and workout map actions use View
boundaries and View on map. Task history inserts a divider after View detail only when another
action is present, including Reload actions on preparation failure. All 561 affected existing
component/shell tests pass after updating an older sentence-case outcome expectation. Real Chromium
fixtures exercise 11 account/workout/job menu cases in each theme, confirming labels, painted
dividers and absence of trailing or duplicate dividers. The current UI tag and deployed digest
match.

Helm 242 opts the Regions Name tooltip into shared cursor-following positioning, centering the
provider-qualified ID over the pointer instead of the full-width label wrapper. The hand cursor and
boundary-map click action are retained. All 100 focused Regions/Tooltip tests and the production
build pass. A real Chromium fixture using the actual Name tooltip markup and shared component
confirms pointer centering at two positions, the hand cursor and click-through in light/dark themes.
The current UI tag and deployment digest are updated.

Helm 241 uses displayed Name ascending as the case-insensitive tie-breaker for all Regions sort
columns, including equal unavailable values, instead of hidden IDs. Primary descending sorts keep
Name ties ascending. The UI image is published under the current tag and deployed directly for
review.

Helm 240 makes Status start descending when selected in Regions, placing Available last. The initial
Name-ascending order and subsequent sort toggling are retained. The UI image is published under the
current tag and deployed directly for review.

Helm 238/239 correct UI cache validation after overlay image packaging used a fixed file timestamp.
Equal-length app shells then shared nginx's size/mtime ETag, allowing a browser refresh to retain an
old JavaScript bundle map. UI artifacts now have a fresh timestamp. Both image-default and
Helm-mounted nginx configs serve index.html with no-cache and disable ETag/date conditional
responses while inheriting CSP. Requests carrying the former ETag and date return fresh HTTP 200
HTML without an ETag on both public origins and the Regions route. The currently served bundle
contains the missing-region tooltip, and live NorCal progress is 1667/1664/missing 3.

Helm 237 replaces broad account-exclusive Coverage guards with shared lifecycle protection. Actual
queue edits serialize through a private account-scoped Coverage admission advisory mutex, without
excluding ordinary account FK checks. Readiness and cohort preparation take no job locks; queue
mutation locks only affected live route jobs and the chosen destination parent. Metadata rebinds
cannot upgrade into admission while holding route locks: a changed target retries in a fresh
transaction. Workouts/state use non-key-update locks; cleanup derives only actually affected
parents. Native tests cover unrelated job locks, account references, same-target deduplication,
lifecycle exclusion, cancellation, source deletion and ownership.

The new administrator progress ABI preserves the old counts ABI and adds confirmed missing-map route
counts. The live values are NorCal 1667/1664 with 3 missing additional regions, and Nevada 6/6 with
zero. Stale selection proofs do not count as confirmed missing maps. The Workouts tooltip appends
its suffix only for incomplete coverage with a positive missing-map count. All 91 focused UI tests
and native aggregate cases pass. Existing ledgers, function identities/permissions/settings and
schema ACL are preserved by the rehearsed live patch, folded into existing definitions.

All 19 active rebuild SQL files move byte-identically to osm/batches; updater paths, test includes
and documentation follow. Content/stage fences remain unchanged. The manual updater/evaluator Job
purposes and Lua flex importer are documented; manual and managed launch prefixes remain distinct,
shared storage/build parameters are aligned, and both executables are packaged against the new batch
layout. The published updater image is checked in an immediately removed, database-free Pod: both
tools/importer/new SQL are present and old flat SQL is absent. API, worker, updater and UI images
are published without a local container-image cache.

Helm 236 addresses slow promotion discovery. An account's ordinary UUID-ordered campaign previously
made newly covered routes wait behind unrelated workouts, and brief NOWAIT collisions caused
five-minute campaign backoffs. A fenced priority reader now uses the private region-membership index
and accepted active heads to find missing-generation candidates before the ordinary pass. It
preserves the ordinary checkpoint and never substitutes intersection for authoritative readiness:
each candidate still uses the normal input snapshot, full point resolution, ownership checks,
matching descriptor and deduplicated queue admission. Fresh negative proofs and routes already
current for their regional generation are skipped.

Readiness queries use a transaction-local custom plan and do not search the entire provider catalog
when an active region already covers a point. Selection writes retry brief 55 P03 collisions in
fresh transactions without rereading GPS; persistent lock contention and shutdown recovery use a
one-minute retry, other failures retain five minutes. Native checks exercise priority admission,
ordinary-cursor preservation, wrong-lease denial, a real short account lock and no duplicate batches
or repeated ROI. The reader is folded into APP 033 and installed with no ledger/version changes or
altered existing function permissions. API and worker images roll out as Helm 236. After deployment,
the old interrupted campaign's pending retry timing is explicitly woken without changing its cursor
or inserting jobs directly. All four requested Nevada workouts are then observed discovered: the
2023 swim and 2024 hike are current, and the two 2026 hikes are running through ordinary Coverage
jobs.

Helm 235 restores filled success badges and check circles to their original green and white ink.
Table success text and complete Workouts values retain the route-start green through a separate text
token. Computed-color checks in both themes confirm badge RGB(39,115, 79), white ink and text
RGB(32,164,100). The UI-only image is published under the current tag and deployed for review.

Helm 234 colors Workouts values green when a generation exists and workout/current Coverage counts
are equal, and yellow when fewer routes are current. Zero of zero is complete; regions without a
generation retain ordinary text and the hand cursor without a tooltip. Table success text, filled
badges and check icons now use the route-start marker's exact green through the shared success
token. Source Connected, admin Active, region Ready and Data Sync Succeeded/Superseded text no
longer borrow the paler cycling/activity palette. Dark success-badge ink preserves legibility. The
build and existing CSS checks pass; browser computed-color checks confirm the shared RGB(32,164,100)
in light/dark themes and their existing yellow tokens. The UI-only image is published by reusing
registry layers, without a local image cache, and deployed as Helm 234.

Helm 233 corrects Coverage's provider-qualified region identifier grammar to match OSM 11: provider
names remain bounded to 64 characters and hierarchical region paths to 192, with a 257-character
complete identifier. Nevada's promotion used `geofabrik:us/nevada`, which the former flat grammar
rejected before accepting the catalog observation. This left application catalog revision 21 behind
primary 22 and prevented the six intersecting workouts from being reconsidered.

Five live validators and five CHECK constraints are patched under the existing application owner,
preserving original function identities, permissions, settings, indexes, schema metadata and Goose
ledger 0-33. Definitions are folded into their original migrations; no migration or matching-policy
version is added. API region length bounds and generated OpenAPI are updated. Native rehearsal and
runtime-role readiness checks pass. All 554 current Geofabrik IDs, including 53 hierarchical IDs,
and the cached legacy Enfield ID pass the generation validator, all five region constraints and
restricted-role catalog sync in bounded batches. An embedded public-ID regression fixture records
the catalog provenance, not a runtime allowlist. The native first-promotion test queues previously
unavailable hierarchical-region routes and a repeat pass creates no duplicate batches.

The live catalog accepts Nevada at revision 22, reconciliation revision 33 begins, and the recurring
catalog validation errors stop. Existing matching workers stay running. The API image is published
by appending its two updated binaries to the existing registry layers, avoiding a reconstructed
local container-image cache; Helm 233 rolls out the API. All six deployments are healthy. Discovery
of the six specific Nevada routes is asynchronous; their queue states are checked separately rather
than inferred from successful catalog acceptance.

Helm 232 capitalizes the first letter of each displayed Coverage route outcome in Data Sync's Route
runs list, replacing underscore separators with spaces. Existing Processing/No result fallbacks and
elapsed-millisecond formatting are retained. The UI-only change is built and deployed directly for
review. Protected evidence: `coverage-route-status-capitalization`.

Helm 231 shows the Workouts value tooltip only when the region has a generation. Without one, the
value renders without a tooltip wrapper and inherits the row's hand cursor. This UI-only change is
built and deployed directly for review, preserving the requested column widths. Protected evidence:
`regions-workouts-tooltip`.

Helm 230 narrows Workouts by 1rem to 9rem and gives that 1rem to Status. The table width and all
other tracks retain their Helm 229 dimensions. The UI-only image is published under the current tag
and deployed directly for user review, with no additional verification requested. Protected
evidence: `regions-column-rebalance`.

Helm 229 adjusts only the Regions table layout: Workouts is 4rem wider, Status is 2rem narrower and
PBF size is 1rem narrower. Other column widths are retained; the overall table is 1rem wider than
Helm 228. The UI image is published under the existing current tag and its rollout completes.
Further post-deployment verification is skipped at the user's request for direct review and possible
further tweaks. Protected evidence: `regions-column-widths`.

Helm 228 removes the static region list from Helm, runtime configuration, environment and catalog
bootstrap. The OSM region configured flag is removed; every promoted active region is eligible for
Coverage. Version-2 catalog fingerprints invalidate old negative readiness proofs when active-region
membership changes. The live app 33/OSM 11 patch is folded into the existing schema definitions,
without new migration IDs or ledger changes. Actual OSM ownership is discovered rather than assumed;
original function identities/permissions, generation numbering and map data are preserved. The
coordinated rollout restores workers/controller after adoption and leaves six deployments healthy.

Regions adds **Workouts** between Database usage and Status, with a 6rem track and no reduction in
the existing column widths. Its total counts intersecting routed workouts across all accounts,
including workouts retained after source deletion; the minimum-2 em styled hover target reports **n
coverage routes** using current route-input proofs and the latest regional generation. A private,
cascading spatial membership index avoids redoing all route/boundary intersections during polling.
Native checks cover both accounts, multi-region routes, generation reset/progress, route/boundary
changes, retained-source workouts and access restrictions. All 88 focused UI tests pass;
candidate/deployed Chromium dark and WebKit light compare desktop/mobile column widths directly with
Helm 227. Final API migration packaging includes the retained-source correction; unchanged
runtime/UI artifacts and each image's source provenance are recorded. Harbor current tags match
deployed pins.

The live Israel aggregate initially reports 60 workouts and zero latest-generation Coverage results.
All 7,665 observations of the requested 5/24/2023 run are inside the installed Israel boundary; no
private coordinates leave the application database for that check. The new reconciliation revision
is active and its stale negative proof is actionable. Ordinary backfill is asynchronous and has
encountered transient NOWAIT row contention; the requested run has not yet been observed queued.
Protected evidence: `promoted-region-coverage`.

Helm 227 corrects Data Sync Coverage generation labels without restyling the existing region/number
table. Retained per-build promotion numbers are projected through the catalog cache; NorCal build 62
displays regional generation **18**, including old jobs. Deleted/retired regions retain their
recorded number; missing metadata displays unavailable rather than an internal ID or a substituted
current generation. Build provenance and freshness comparisons remain unchanged. All 241 Data Sync
tests, focused native app 33/OSM 11 label/history checks, Go tests/vet and generated-source checks
pass. Chromium dark and WebKit light verify candidate/deployed desktop and mobile presentation. Six
deployments are healthy; Harbor current tags match the deployed digest pins, with schemas, ledgers,
configuration, Martin and active updater identities preserved. Protected evidence:
`coverage-generation-labels`.

The production v83 review at 11/22/2026 6:48 PM records 162 applied jobs, one no-evidence success,
35 transient failures, two OSM-unavailable failures and ten parameter rejections from the initial
rollout. The requested route remains queued; these aggregate successes do not confirm that specific
recovery end to end.

Helm 226 deploys bounded window recovery for typed local matcher limits. It retries smaller windows
before excluding an irreducible observation and never joins across an excluded gap. Two complete
private replays produced 222 prepared segments with zero recovery-excluded observations. Legacy v82
jobs retain their original policy. The requested production retry is queued; private replay success
is not recorded as an applied production result. The policy name remains experimental until that
confirmation; the intended stable name is `coverage-path-policy-v83`, with historical identifiers
retained and naming compatibility required before activation. The recovery-only descriptor change
also caused an unwanted broad scan. That scan is temporarily deferred with its checkpoint preserved;
successful-v82 compatibility and narrowly scoped redundant-queue cleanup are not complete.

The same rollout includes job/regional-generation/ruleset batch banners, complete download
destination logging, waiting-only prestart status, current-task following that preserves manual
scroll during stable polling, and modal-aware `/` search focus. Native app 33/OSM 11 checks and
candidate/deployed light/dark browsers pass. The pre-follow-adjustment full UI suite passed 1,134
tests; 157 focused tests passed after its ResizeObserver correction. Helm 225's waiting command was
canceled after healthy worker rollout; direct binary verification and successful Helm 226 activation
confirmed the deployed images.

Helm 224 retains its checkpoint: locality sliver containment, failed-candidate cancellation and the
Regions A shortcut. Four retained-candidate attribution errors were traced to county reassignment
without geometry containment; corrected producer SQL excludes those invalid assignments while
validation stays strict. Incompatible completed checkpoints require a fresh job, with a safe
cancellation action now available. All 1,119 UI tests and native PostGIS checks pass; six
deployments are healthy. At that checkpoint the requested private Coverage run was diagnosed as a
parking-repair rewrite loop; the subsequent bounded recovery is recorded at Helm 226.

Helm 223 retains its checkpoint: prefix-free OSM task errors, retained validation-gate causes and
configurable six-hour completed/failed Job retention. Terminal retained pods do not hold processing
slots; cleanup retries have unique names. Generic errors say Review the updater pod logs for this
job. Existing UI history normalizes the old prefix/instruction. Helm/Go/native checks and 93 focused
UI tests pass; both themes and deployed assets are verified. Six deployments are healthy.

Helm 222 retains its checkpoint: concise download failures and copyable URL. Download errors use
`Failed to download <URL> | <reason>` without redundant task prefixes. The inline URL copies on
click or keyboard activation, with shared tooltip, accessible success/failure feedback and mobile
wrapping. Focused UI/Go and native controller persistence checks pass; six deployments are healthy.

Helm 221 retains its checkpoint: OSM executor/UI final-task completion and shared current/table task
icons. Final validation no longer completes task 58 before publication, cleanup, statistics and
local scratch removal finish. Promoted maintenance retries reopen the final task, including
historical 57-step requests. All 1,109 UI tests and disposable native protocol/maintenance checks
pass; light/dark candidate/deployed browsers verify 24 states each. Six deployments are healthy.

Helm 220 retains its checkpoint: UI-only transform-free settled dialogs. Painted border samples now
match their theme color on all four edges in the verified Chromium/WebKit matrix, including map
scrolling. This corrects Helm 219's coordinate-only check, which missed compositor blurring despite
integral bounds. All 1,101 UI tests pass; schemas, configuration and non-UI pods are preserved.

Helm 219 retains its checkpoint: UI-only shared dialog pixel alignment. All modal entry points use
the shared primitive, including nested confirmations, content-sized forms and the mobile Map sheet.
Table frames retain only their internal residual correction and remeasure after the dialog moves.
Light/dark browser checks cover normal/high-DPI rendering, resizing and focus/scroll behavior; all
1,100 UI tests pass and six deployments are healthy.

Helm 218 retains its checkpoint: UI-only admin sidebar caption alignment. Accounts/Users and OSM
Maps/Regions align exactly; Operations/Settings match their content-heading insets. Light/dark
checks cover desktop/tablet/mobile pane layouts, with the shared owner Stats sidebar rules
untouched. All six deployments are healthy.

Helm 217 retains its checkpoint: UI-only monitoring-indicator alignment, raised by 0.25rem.
Candidate/deployed light/dark checks verify the computed offset, table alignment and responsive fit.
Schemas, configuration and non-UI pods are preserved. The
[route markers and displayed-geometry fitting](#route-markers-and-displayed-geometry-fitting)
retains its Helm 216 checkpoint. The
[monitoring indicator typography](#monitoring-indicator-typography) retains its Helm 215 checkpoint.
The
[execution policy, inline indicator and OSM source consolidation](#execution-policy-inline-indicator-and-osm-source-consolidation)
retains its Helm 214 checkpoint. The
[OSM storage-monitoring policy and adaptive safeguards](#osm-storage-monitoring-policy-and-adaptive-safeguards)
retains its Helm 213 checkpoint; its immutable-per-request policy is superseded by per-execution
capture. The [plain-language OSM step help](#plain-language-osm-step-help) retains its Helm 212
checkpoint. The
[metrics-inclusive durations and historical reconciliation](#metrics-inclusive-durations-and-historical-reconciliation)
retains its Helm 211 checkpoint. The
[short progress and completed deletion history](#short-progress-and-completed-deletion-history)
retains its Helm 208 checkpoint. The
[consolidated region management and Coverage continuity](#consolidated-region-management-and-coverage-continuity)
retains its Helm 207 checkpoint. The
[processed title and Coverage retention clarification](#processed-title-and-coverage-retention-clarification)
retains its earlier checkpoint; its stale-on-removal description is superseded by the continuity
contract. The [progress and typed user confirmation](#progress-and-typed-user-confirmation) retains
its Helm 205 checkpoint. The
[region deletion and recovered timing](#region-deletion-and-recovered-timing) retains its Helm 204
checkpoint. The
[Finished elapsed help and historical recovery](#finished-elapsed-help-and-historical-recovery)
retains its earlier recovery checkpoint. The
[Region-local generations and build identity](#region-local-generations-and-build-identity) retains
its Helm 199 checkpoint. The
[Successful elapsed totals and final UI help](#successful-elapsed-totals-and-final-ui-help) retains
its Helm 198 checkpoint. The
[Region progress actions and OOM diagnosis](#region-progress-actions-and-oom-diagnosis) retains its
Helm 196 checkpoint. The
[American vocabulary and updater help](#american-vocabulary-and-updater-help) retains its Helm 195
checkpoint. The [Managed region update workflows](#managed-region-update-workflows) retain their
Helm 194 checkpoint. The
[Regions live-progress tooltip dismissal](#regions-live-progress-tooltip-dismissal) retains its Helm
193 checkpoint. The
[Regions minor words, track transfer and join limit](#regions-minor-words-track-transfer-and-join-limit)
retain their Helm-192 checkpoint. The
[Regions columns, title casing and map polish](#regions-columns-title-casing-and-map-polish) retain
their Helm-191 checkpoint. The
[Regions behavior and presentation follow-up](#regions-behavior-and-presentation-follow-up) retains
its Helm-190 checkpoint. The
[Regions table and retained boundary map](#regions-table-and-retained-boundary-map) retain their
Helm-189 checkpoint. The
[Road Coverage cell-target correction](#road-coverage-cell-targets-and-checkbox-alignment) retains
its Helm-188 checkpoint. The [inline checkbox edge correction](#symmetric-inline-checkbox-edges)
retains its Helm-187 checkpoint. The
[shared header hover-edge correction](#shared-table-header-hover-edges) retains its Helm-186
checkpoint. The [shared painted table outline](#shared-sticky-table-viewport-and-painted-outline)
retains its Helm-185 checkpoint. The
[shared table-header standard](#shared-table-header-and-sort-styling) retains its Helm-184
checkpoint. The [Road Coverage sticky-header correction](#road-coverage-sticky-header-top-border)
retains its Helm-183 checkpoint. The
[border-height correction](#road-coverage-border-height-correction) retains its Helm-182 checkpoint.
The [OSM provider catalog refresh](#osm-provider-catalog-refresh) retains its Helm-181 checkpoint.
The [Users menu/recovery-scope update](#users-menu-order-and-recovery-scope) retains its Helm-180
checkpoint. The [Accounts/source follow-ups](#accounts-and-source-follow-ups-through-helm-179)
retain their Helm-179 checkpoint. The
[account-deletion update](#account-deletion-and-in-place-users-refresh) retains its historical
Helm-173 checkpoint. The [account/source-default update](#account-and-source-defaults) retains
Helm 172. The
[Data Sources field-hint and automation update](#data-sources-field-hints-and-automation) retains
Helm 171. The [Data Sources dialog-polish update](#data-sources-dialog-polish) retains Helm 170. The
[Data Sources column-width update](#data-sources-column-widths) retains Helm 169. The
[owner Data Sources update](#owner-data-sources) retains Helm 167-168. The
[Preferences Diagnostics-help update](#preferences-diagnostics-help) retains Helm 166. The
[Preferences Diagnostics-width update](#preferences-diagnostics-width) retains Helm 165. The
[Preferences dialog-height update](#preferences-dialog-height) retains Helm 164. The
[Preferences dialog-spacing update](#preferences-dialog-spacing) retains Helm 163. The
[Enable user dialog-copy update](#enable-user-dialog-copy) retains Helm 161-162. The
[shared error-copy update](#shared-error-copy) retains Helm 160. The
[account disable/enable update](#admin-account-disable-and-enable) retains Helm 159. The
[disabled-action/usage-dialog update](#admin-disabled-actions-and-usage-dialog) retains Helm 158.
The [invitation/date/usage update](#admin-invitations-dates-and-usage) retains Helm 155-157. The
[admin Users review](#admin-users-review) retains Helm 154. The
[M10 foundation](#milestone-10-foundation) retains Helm 153. The
[placement-aware menu update](#placement-aware-row-menus) retains Helm 152. The
[star and global-focus update](#smaller-stars-and-global-surface-focus-policy) retains its Helm-151
checkpoint. The [job/detail and chart-track update](#stable-job-details-and-linked-charts) retains
its Helm-150 checkpoint. The
[cursor/period/history update](#cursor-help-current-periods-and-history-actions) retains its
Helm-149 checkpoint. The [fixed workspace update](#fixed-navigation-and-content-scrolling) retains
its Helm-148 checkpoint. The [tight-scale/table-message update](#tight-scales-and-table-messages)
retains its Helm-147 checkpoint. The [baseline correction](#consistency-zero-baseline) retains its
Helm-146 checkpoint. The [spacing refinements](#consistency-chart-spacing) retain their Helm-145
checkpoint. The [chart refinements](#consistency-chart-refinements) retain their Helm-144
checkpoint. The [Consistency report](#consistency-report) retains its Helm-142/143 checkpoints. The
[map symbol priority update](#map-text-and-symbol-priority) retains its Helm-141 checkpoint. The
[disabled-control and menu refinements](#disabled-dropdowns-and-row-menu-refinements) retain their
Helm-139/140 checkpoints. The [Range totals refresh fade](#range-totals-refresh-fade) retains its
Helm-137/138 checkpoints. The [heading-link hit-area correction](#workout-log-popup-link-hit-areas)
retains its Helm-135/136 checkpoints. The
[popup refinements](#workout-log-popup-and-link-hover-refinements) retain their Helm-133/134
checkpoints. The [height correction](#workout-log-table-height-correction) retains its Helm-132
checkpoint. The [filtering follow-up](#workout-log-column-filters) retains its Helm-130/131
checkpoints. The [modifier-hover follow-up](#standalone-modifier-hover) retains its Helm-129
checkpoint. The [window-restore follow-up](#aggregate-window-restore-recovery) retains its Helm-128
checkpoint. The [aggregate preview follow-up](#shift-held-aggregate-previews) retains its Helm-127
checkpoint. The [retained workspace follow-up](#retained-tab-workspaces) retains its Helm-126
checkpoint. The [map presentation/focus follow-up](#map-layer-presentation-and-preferences-focus)
retains its Helm-123/124 checkpoints. The [dialog paging follow-up](#search-dialog-arrow-paging)
retains its Helm-122 checkpoint. The [focus-modality follow-up](#tab-only-focus-navigation) retains
its Helm-121 checkpoint. The
[keyboard/camera follow-up](#application-shortcuts-and-preserved-map-viewport) retains its Helm-120
checkpoint. The [empty/search continuity follow-up](#centered-empty-states-and-search-continuity)
retains its Helm-119 checkpoint. The [frozen dialog follow-up](#frozen-table-dialog-capacity)
retains its Helm-118 checkpoint. The [focus visibility follow-up](#map-and-stats-focus-visibility)
retains its Helm-117 checkpoint. The [aggregate focus follow-up](#range-totals-keyboard-focus)
retains its Helm-116 checkpoint. The [paging performance follow-up](#workout-log-paging-performance)
retains its Helm-115 checkpoint. The [shared background follow-up](#shared-tab-content-background)
retains its Helm-114 checkpoint. The [GPS recovery follow-up](#bounded-gps-recovery-filtering)
retains its Helm-113 checkpoint. The
[raw display/export follow-up](#shared-raw-route-display-and-exports) retains its Helm-112
checkpoint. The [Operation filter follow-up](#operation-order-and-raw-route-anomaly-investigation)
retains its Helm-110 investigation checkpoint. The
[compact pager follow-up](#compact-steady-pagination) retains its Helm-108/109 checkpoints. The
[shared pagination follow-up](#shared-one-click-pagination) retains its Helm-107 checkpoint. The
[dialog sizing follow-up](#road-coverage-content-sized-dialog) retains its Helm-106 checkpoint. The
[graph-regression closure](#coverage-graph-expansion-regression-closure) retains its Helm-104/105
worker checkpoint. The
[All time/navigation follow-up](#all-time-and-range-aware-job-route-navigation) retains its Helm-103
API/UI checkpoint. The [SVG finish-marker follow-up](#svg-raw-route-finish-marker) retains its
Helm-102 checkpoint. The
[offline rebuild completion](#offline-osm-rebuild-and-coverage-reconciliation) retains its Helm-101
operational checkpoint. OSM NorCal generation 18 (build ID 62) is promoted; all-account Coverage
campaigns and queued work are terminal, with three processing-limit exceptions explicitly retained.
The [boundary-attribution correction](#park-and-education-boundary-attribution-correction) retains
its initial updater-publication checkpoint. The
[all-value fitting rollout](#shared-fitting-for-all-range-totals-values) retains the unchanged UI's
Helm-93 checkpoint. The [Map-state/Duration rollout](#map-workspace-retention-and-duration-fitting)
retains its Helm-92 checkpoint. The [direct-camera rollout](#direct-identity-camera-flow) retains
its Helm-91 checkpoint. The [deletion-copy rollout](#workout-deletion-confirmation-copy-and-audit)
retains its Helm-90 checkpoint. The [shared badge-size rollout](#shared-badge-size-verification)
retains its Helm-89 checkpoint. The
[badge-text alignment rollout](#shared-date-badge-text-alignment) retains its Helm-88 checkpoint.
The [Summary/shared-dialog rollout](#summary-and-shared-dialog-ui-rollout) retains its Helm-86
checkpoint. The [width/grouping UI rollout](#stats-width-and-grouping-ui-rollout) retains its
Helm-85 checkpoint. The [heading-margin UI rollout](#stats-heading-margin-ui-rollout) retains its
Helm-84 checkpoint. The [Stats review follow-up](#stats-review-navigation-and-refresh) retains its
Helm-83 checkpoint. The
[initial Stats implementation](#stats-and-new-coverage-initial-implementation) retains its Helm-82
checkpoint. The [empty-result follow-up](#empty-coverage-results) retains its Helm-80 checkpoint.
The [031 delivery record](#tile-rendering-and-delivery-031) retains its Helm-67 benchmark scope. The
[031 release record](#tile-local-map-optimization-031) retains its Helm-65 checkpoint and limits.
The [metadata release record](#metadata-driven-coverage-reconciliation) retains revision-61/62
evidence; the [029 follow-up](#ingest-phase-progress-follow-up-029) retains its phase contract and
historical revision-60 receipt. [M8 closeout](#milestone-8-closeout) retains its revision-57
acceptance and browser PASS unchanged. The
[10/20 release checkpoint](#folded-028-production-release-10202026) superseded earlier undeployed,
pending-repair and old-live-contract wording at that stage. Dated checkpoints below retain their
original evidence boundaries. The
[independent recovery closure](#independent-yearly-recovery-closure-10202026) is complete for
available map data; source success alone was not used as proof.

## Locality Sliver Containment And Regions Shortcut

Helm 224 fixes the producer behind the four material locality residuals in retained attempt 75.
Sliver attribution previously assumed an admin-level 8 municipality was geometrically contained in
the neighboring admin-level 6 county. Four short trail pieces (2.38 m to 18.14 m) were reassigned
entirely outside that county. Each had a valid original municipality. The producer now requires
outside-county length no greater than the unchanged 0.01 m validation tolerance before absorbing a
sliver. It preserves the original scope otherwise. No validation metric, geometry or identity rule
is weakened, and valid nested slivers/road/length exclusions remain.

Read-only indexed, bounded checks on the retained candidate verified all four old invalid
reassignments would be excluded and the valid original municipalities retained. No production
candidate data was patched. Native PostGIS fixtures run the actual discovery/apply SQL across
checkpoint boundaries and the unchanged locality/park/education validation predicates. Existing
completed geometry fences remain immutable; completed validation can still restart under its
existing rules.

Ordinary Resume does not rewind completed geometry/identity work. Changed producer SQL records a
clear incompatible-checkpoint reason requiring a fresh processing job. Failed resumable, unpromoted
requests now expose the existing audited Cancel processing action so candidate cleanup can precede
Clear job status and a fresh Download/Reprocess without deleting promoted regional data.
Post-promotion maintenance cannot use this action.

The Regions checkbox declares `aria-keyshortcuts="A"`; the shared shortcut registry handles
A/Shift+A, resets paging like a pointer toggle, suppresses repeated toggles and preserves text
editing, modifier, menu, modal and inactive-section ownership. All 1,119 UI tests,
production/type/CSP/CSS/format checks and Go updater/controller tests/vet pass. Candidate/deployed
Chromium dark and WebKit light verify desktop/ mobile shortcut guards, recovery messaging and the
real cancellation command path using synthetic API fixtures. Only updater/UI images and the approved
updater template checksum change; API/worker/coverage/Martin pods, schemas/ledgers, secrets, TTL
21600, active execution identities and Harbor current tag consistency are preserved. Six deployments
are healthy. Protected evidence is under `deploy-internal/osm-locality-residuals`; its disposable
fixture pod/forward are removed.

### Requested Coverage Failure Diagnosis

The requested private Outdoor Run was inspected without changing its route or Coverage state. Its
retained target uses Northern California attempt 62; 7,333 original points are below the route-point
bound. The old log index was absent, so a read-only replay used the production snapshot/matcher with
normal global/account/ region/backend diagnostic admission and strict standby placement. The replay
hit the 524,288-byte parking-repair retained-state bound. It repeatedly accepts local rewrites at
one cursor after rejecting simpler pumping alternatives, growing the traversal until the memory
guard stops it. This is a matcher rewrite-loop issue, not the updater's locality containment defect.
A private input/graph reproducer and trace are retained under
`deploy-internal/coverage-processing-limit` outside the repository. No matcher policy or cap changes
are deployed, no partial Coverage is accepted, and this Coverage failure remains unresolved.
Diagnostic leases, forwards and copied connection credentials are removed; source matcher hashes are
verified unchanged.

## Task Error Causes, Pod Logs And Job Retention

Helm 223 removes the redundant task-failed prefix from controller summaries, including SQL/detail,
OOM, eviction and generic container exits. Structured logs retain task identity. Generic
instructions now read **Review the updater pod logs for this job.** The dialog also normalizes the
old prefix/instruction in retained history without rewriting its durable event records; download URL
copying remains.

The latest Israel/Palestine attempt 75 generic exit was investigated in archived `fluent-bit-*`
logs. Its actual final exception at 2026-11-22 T 19:20:46.397 Z was
`OSM validation gate: materialLocalityResiduals is 4, expected 0`. The candidate was not promoted.
SQL validation had committed, but the later Go validation gate did not retain its rejection reason.
The updater now records that specific cause using the existing stage-failure path while preserving
committed SQL checkpoints and the resumable candidate. The controller can present that cause instead
of only an exit code. The underlying locality residuals are not altered by this release.

`osm.regionUpdates.ttlSecondsAfterFinished` defaults to **21600**. The Helm schema and runtime
validate nonnegative integral seconds; `0` permits immediate TTL GC. The approved template applies
it to updater, cancellation-cleanup and deletion Jobs. Terminal Jobs with TTL are left to Kubernetes
for reclamation. Capacity and finalization require all request pods to be Succeeded/Failed, not
physically gone; Pending/Running/Unknown pods remain a barrier. Cleanup retries use distinct names
so retained failed Jobs cannot be accidentally adopted as the next attempt. Older Jobs without TTL
preserve the previous UID-fenced deletion lifecycle, and a Job already reporting its outcome is not
recreated if immediate TTL GC wins the UID capture race. Forced stopping of stale active executions
remains available.

Go updater/controller tests, vet, all Helm tests and 93 focused UI tests pass. Helm tests cover
default/zero/custom retention and reject negative/fractional/ out-of-range/string values. Disposable
application 33/OSM 11 native checks cover retained terminal Jobs, processing capacity release,
unique cleanup retry names, legacy cleanup, specific download/validation error persistence and
unchanged committed validation checkpoints. Its test pod/forward are removed. Candidate and deployed
Chromium dark/WebKit light each verify ten desktop/mobile error states, historical
prefix/instruction normalization and continued URL clipboard copying.

The deployed approved Job template and Helm values both contain TTL 21600. Six deployments are
healthy; schemas/ledgers, secrets, API/Martin pods, other worker/ coverage binaries, rclone and
active execution identities/policies are preserved. Both origins serve reviewed assets and current
Harbor tags match deployed pins. Verified log fields/index/namespace and kubectl/archive
instructions are documented in the region update guide. Protected archive evidence and release
receipts remain under `deploy-internal/osm-task-errors` outside the repository.

## Download Failure URLs And Clipboard Copy

Helm 222 formats region-download errors once at the downloader boundary as
`Failed to download <URL> | <reason>`. The updater preserves this message rather than adding a
source-PBF prefix; the controller recognizes the URL-specific download message and does not prepend
the task name. Network failures retain their underlying error identity without repeating the HTTP
client's request URL. Generic SQL and container/OOM summaries keep their existing task context and
bounds.

The progress dialog renders the URL as an inline copy action using the established theme, focus and
tooltip patterns. Click or Enter copies only the URL, never navigates, announces success/failure and
supports retry if clipboard access fails. The URL remains selectable, copy feedback resets when the
error changes or the dialog reopens, and long URLs wrap within the mobile error panel.

Ninety focused UI tests, updater/controller Go tests and vet, production/type/CSP/ CSS/format checks
pass. A disposable native controller fixture verifies the exact URL/pipe message persists through
owned pod termination and job finalization while retaining OOM precedence and
capability/UID/capacity fences; its pod/forward are removed. Candidate/deployed Chromium dark and
WebKit light each verify desktop/ mobile click/keyboard copy, denied-clipboard retry, feedback
reset, wrapping and stable dialog geometry with synthetic API fixtures.

Only the OSM updater, controller binary in the shared worker image and UI assets change. Other
worker/coverage binaries and rclone are verified unchanged. Six deployments are healthy;
schemas/ledgers, credentials, API/Martin pods and active updater execution identities/policies are
preserved. Both origins serve reviewed assets and Harbor current tags match deployed digest
references. Protected release receipts are under `deploy-internal/osm-download-errors` outside the
repository.

## OSM Final-Task Completion And Icon Agreement

Helm 221 corrects the Monaco observation: processing attempt 72 genuinely downloaded, imported and
validated a fresh 704,884-byte extract in about 18.4 seconds, then spent another 3 m 23 s in
post-publication cleanup/statistics maintenance. Validation SQL had incorrectly completed the final
task before that maintenance, and the current-task icon independently represented aggregate job
state rather than its table row.

Final validation reports now leave the final task Running with no Finished time. Completion is
reported only after publication, retired-data cleanup, statistics and local scratch removal succeed.
Failure/pause stays visible through the normal executor outcome path. Post-promotion retries and
cancellation cleanup reopen the final task and settle it only after successful maintenance.
Historical 57-step requests retain their original numbering through executor translation.

Current-task and table icons now use one task-state projection, including completed tasks between
batches, terminal outcomes and queued work. Never-started queued processing/deletion reserves the
waiting spinner in both places; queued resume retains matching task history. Timing, counters,
monitoring policy and dialog/table geometry are preserved.

The minutes in finalization are not additional Monaco derivation: PostgreSQL 17.6 recursively
analyzes installed partitions when refreshing shared partitioned-table statistics. That server has
no parent-only ANALYZE syntax. This release retains the existing statistics policy and makes its
active work accurately visible.

All 1,109 UI tests, Go updater/controller tests, vet, production/type/CSP/CSS/format checks pass.
Disposable application 33/OSM 11 native checks verify new/legacy final Running/no-Finished
boundaries, post-publication failure/reopen/success, execution duration fencing and existing
statistics recovery. The owned test pod/forward are removed. Candidate/deployed Chromium dark and
WebKit light each verify 24 states covering finalization, task-boundary completion, stop/cancel,
queued resume and download/deletion behavior, including desktop/mobile views and matching icons. Six
deployments are healthy; only UI, approved updater image/template and controller template checksum
change. Schemas/ledgers, credentials, API/worker/coverage/Martin pods and running execution
identities/policies are preserved. Both origins serve reviewed assets and Harbor current tags match
deployed pins. A transient first post-rollout asset 504 cleared on retry. Protected release receipts
are under `deploy-internal/osm-final-task` outside the repository.

## Transform-Free Settled Dialog Borders

Helm 220 corrects the follow-up shown in the user's partial boundary-dialog capture: the horizontal
stroke was spread across two dim rows while the vertical stroke occupied one bright column. Helm 219
could produce integral DOM bounds while its centering transform and compensating translation still
blurred the compositor's rasterized layer. Checking coordinates alone did not establish crisp paint.

After entry animation, shared centered dialogs now use device-pixel `left`/`top` layout coordinates
and no persistent transform or translation. Natural dimensions, responsive centering, nested modal
behavior and the non-centered mobile Map sheet remain intact. Table frames retain their independent
residual correction and remeasure after parent positioning changes.

Pixel regression checks sample three positions along every edge at six viewport sizes, at the
beginning/middle/end of map scrolling. Candidate Chromium dark and WebKit light pass at DPR 1/2;
deployed DPR 1 checks repeat all 18 states per browser. All sampled strokes match the computed
border color exactly. Retained Helm 219 samples at 1441 x 1001 differ by up to 51 RGB levels in
Chromium and 44 in WebKit; the same samples now differ by zero. Broader candidate/deployed checks
preserve the 18-state modal, table, focus-return, content-growth and responsive matrix.

All 1,101 UI tests, production/type/CSP/CSS/format checks and deployment asset/hash checks pass. A
transient ingress 504 during the first post-rollout asset check cleared on verification retry; all
six deployments are healthy and both origins serve the reviewed assets. Runtime schemas/ledgers,
configuration, non-UI pod UIDs and Harbor current tag-to-digest consistency are preserved. Protected
baseline, pixel-comparison and release receipts are under `deploy-internal/dialog-border-paint`.

## Shared Dialog Pixel Alignment

Helm 219 initially aligns every dialog's outer position to device pixels through the shared
`Dialog.Content` primitive, preserving Radix portals, focus handling, `asChild` forms and dismissal.
Alignment waits for entry animations and updates after size, font, viewport or display-resolution
changes. Existing transforms and responsive dimensions are preserved; corrections do not accumulate
across measurements.

`DialogTableViewport` no longer positions the ancestor dialog. It corrects only its own remaining
internal offset and remeasures after the shared dialog reports a position adjustment, so parent and
child corrections cannot compete. Its centered dialog translation mechanism is superseded by Helm
220's transform-free positioning. A source check prevents application dialogs from bypassing the
shared primitive.

All 1,100 UI tests and the production/type/CSP/CSS/format checks pass. Candidate Chromium dark and
WebKit light checks at DPR 1/2 each cover 18 states: boundary and progress dialogs at odd/even
desktop, tablet and mobile dimensions, an explicitly fractional internal table layout,
confirmation/form dialogs, Preferences, About, content-sized source editing, nested source deletion
and custom date ranges. Deployed Chromium dark/WebKit light repeat those checks against published
assets with synthetic API fixtures. Focus return, keyboard scrolling and modal layering remain
intact. All six deployments are healthy; configuration, schemas/ledgers, non-UI pods and current
Harbor tag-to-digest consistency are verified. Protected receipts remain under
`deploy-internal/dialog-pixel-alignment` outside the repository.

## Route Markers And Displayed-Geometry Fitting

Helm 216 updates API/UI only. The ENABLED state and round route-start marker share the same bright
green token. The centered red finish square and its outline scale by 1.25 on each side within the
existing image canvas; the start-marker radius is unchanged. Indicator tracking, non-breaking
spacing and disabled gray remain intact.

Map selection now projects Routes-mode bounds from the stored displayed segmented line rather than
unfiltered imported extrema. Display-rejected isolated points cannot expand a route fit; Coverage
keeps its independently applied geometry bounds. Raw observations and imported summary metadata are
not rewritten. The investigated user-provided example has one isolated older observation already
excluded from its drawn line, explaining the prior northward fit discrepancy. Sensitive identifiers,
coordinates and diagnostic evidence remain protected outside the repository.

The API/native regression verifies authenticated owner-scoped 2D/3D visible bounds, their aggregate
and unchanged imported metadata. The 365 focused Map/Regions tests, generated/format/vet/Helm checks
and candidate/deployed light/dark browser checks pass. Marker-preview evidence confirms the exact
side/stroke scaling and matching green. All six deployments are healthy; schema/ledger, credentials,
worker/OSM controller and Martin are preserved. The owned verification database/forward are removed;
current Harbor tags match deployed pins.

## Monitoring Indicator Typography

Helm 215 changes only the UI. ENABLED/DISABLED keep the shared all-caps font and semantic colors
while using a local `0.04em` tracking override. Two U+00 A 0 characters separate monitoring from the
state; shared heading spacing is unchanged. Sixty-two Regions component tests and candidate/deployed
Chromium dark/WebKit light checks confirm exact text characters, computed tracking, table alignment,
responsive containment and retained start/resume/history behavior. All six deployments are healthy;
schemas, configuration and non-UI pods remain unchanged.

## Execution Policy, Inline Indicator And OSM Source Consolidation

Helm 214 captures the current global storage-monitoring default at the first authenticated read for
each updater execution capability. Starts and paused/failed resumes reload the default without
resetting checkpoint identity or task history. Repeated reads and later default changes cannot
mutate a running execution; completed history retains its final execution's value. Existing running
policies are protected during adoption and policy application is audited in job events.

The progress indicator now shares the task/elapsed status row and aligns to the table's right edge.
Its regular label omits the colon; ENABLED/DISABLED reuse the heading's all-caps typography, green
or n/a-gray respectively. Narrow viewports wrap cleanly without overflow or losing table alignment.
Settings help and the operator contract describe the new start/resume semantics.

OSM region management is consolidated in `011_region_management.sql`, mode 0644, with source/schema
11, minimum 10 and ledger 0-11. Catalog refresh metadata, request binding, deletion receipts,
generation high-watermarks and statistics receipts remain intact. Fresh and adopted
function/security contracts match; retained ledger timestamps, all function
identities/owners/grants/settings, trigger modes, region/generation data and numbering are
preserved. Application schema/ledger 33 and minimum 32 stay unchanged; obsolete higher OSM migration
references are removed.

The Go suite, 96 focused UI tests, native first-read/running/repeated-read/pause/
failed-resume/history checks and fresh/adopted rehearsals pass. Candidate/deployed Chromium dark and
WebKit light verify exact text, colors, heading font, desktop row/right-edge alignment and
responsive containment. All six services are healthy; credentials, Martin and existing updater
identities are preserved. Current Harbor tags match deployed pins. The owned native verification
pod/forward are removed; protected preimages and receipts remain outside Git.

## OSM Storage-Monitoring Policy And Adaptive Safeguards

Helm 213 implements Settings > OSM Processing > **Monitor available database storage**, persisted in
the application database and enabled by default. Revision- fenced saves require administrator
authentication/CSRF and create sanitized audit records. New region requests atomically capture the
policy and settings revision; database enforcement makes them immutable. Coalescing, retries,
pause/resume and later default changes retain the original request policy. Progress shows its saved
Enabled/Disabled value; deletion does not use monitoring.

Monitoring off skips all updater Prometheus storage requests/retries, background sampling,
post-batch freshness/settle waits and storage-triggered vacuuming. Writer-primary checks and
exclusive ownership remain independent. Temporary object deletion, checkpoints, limits, required
indexes/statistics, validation, publication and final cleanup remain intact. No blanket final vacuum
is added for temporary grouping data that has already been removed.

Enabled monitoring accepts recent valid readings with at least 15% headroom, avoiding mandatory
30/60-second scrape barriers after healthy tiny batches. Low- headroom paths retain freshness
checks, second observations and bounded settling; missing/stale/invalid required metrics still fail
closed. The authoritative [work-unit skip matrix](osm-region-updates.md#storage-monitoring-policy)
documents each work unit and the disabled-policy behavior.

The additive canonical 033 adoption is rehearsed against the prior installed catalog and preserves
schema/ledger 33, minimum 32, all existing function identities, owners/grants/settings and original
job policies. The OSM runtime contract is retained. Native checks cover authorization/CSRF, strict
inputs, revision conflicts/idempotent saves, audit counts, new versus existing policy snapshots,
trigger immutability and the capability response. Unit checks prove monitoring-off retains primary
validation and required cleanup/statistics, and healthy versus low/invalid metric behavior.

The Go suite, 94 focused UI tests, candidate/deployed Chromium dark/WebKit light and
desktop/tablet/mobile policy/settings checks pass. All six services are healthy; credentials, Martin
and running updater identities are preserved. Current Harbor tags match deployed pins. The native
verification pod and forward are removed; protected schema/function preimages and release receipts
remain outside Git.

## Plain-Language OSM Step Help

Helm 212 updates only the UI. All 58 updater descriptions are reviewed and rewritten as concise,
human-readable action/purpose summaries, with no more than two sentences each. Database/algorithm
jargon is removed from the tooltip column; technical frequencies and surrounding specifications
remain available to operators. Three deletion descriptions and the older combined setup/download
explanation follow the same rule. The document remains the source of truth for current task help.

Verification covers the complete description inventory, sentence limits and jargon checks, 61
focused UI tests, the production build and Go/document task-order contract. Candidate/deployed
Chromium dark and WebKit light inspect all 62 help entries and mobile placement. All six services
are healthy, unchanged schemas/ ledger and non-UI pods are preserved, and current Harbor tags match
deployed pins.

## Metrics-Inclusive Durations And Historical Reconciliation

Helm 211 corrects task and job duration semantics. A task's Finished timestamp is the end of its
last batch's metrics settling, and its tooltip is the active first-to-final span. The job total
independently covers all active execution, including metrics waits, publication and maintenance.
Paused/queued gaps are excluded. Revisited task spans can overlap and must not be summed into a job
total.

Checkpoint activity is reported before a cancellable metrics wait, but the task remains Running
until its settled boundary is reported. Interruption captures the time actually spent without losing
committed work. Controller finalization and duration reconciliation are atomic with
terminal-state/capacity publication. Legacy executors are reconciled from their retained
next-start/stop boundaries.

All seven completed/terminal records and 175 started task rows are repaired from retained event
boundaries and protected execution evidence, with preimages and row/event guards. The historical
Svalbard stop/container-start receipts close its old recovery gaps without counting overnight/pause
time. Monaco derive/segments finishes at 11:25:50 AM, spans 90.754 seconds including metrics
settling, and its job total is 1 h 18 m 28 s. The previous partial SQL-time counters are superseded.

Native tests cover ninety-second repeated work with tiny SQL increments, no premature Finished value
during settling, timestamp/span consistency, pause/queue exclusion, idempotent reports and old/new
task inventories. Fresh/adopted function contracts match with schema/ledger 33, existing identities
and grants preserved. Candidate/deployed Chromium dark and WebKit light review every repaired
Finished tooltip and timestamp. All six deployments are healthy; current Harbor tags match deployed
pins. UI/Martin and credentials remain intact; the disposable test pod is removed. Detailed
preimages and receipts remain protected outside Git.

### Queued Progress, Preparation And Ownership

Helm 209 enabled View job progress from both menu and status before a queued job has started. New
58-step requests separate prepare-source from download, with operation-appropriate titles and the
first step/waiting spinner. Earlier 57-step requests retain compatible numbering. Healthy source
preparation checks a durable statistics receipt instead of rescanning installed regions. New
generations or interrupted maintenance still require repair; removal preserves valid surviving
statistics. The running clock includes active between-batch overhead.

Helm 210 adds stable Deployment ownership for updater/cleanup Jobs, with only a name-scoped
Deployment GET and no owner-delete privilege. Real API admission under the controller service
account verifies the owner reference. Pod/ReplicaSet rollouts do not replace the owner identity. The
earlier native verification pod was also removed after its checks completed.

## Short Progress And Completed Deletion History

Helm 208 updates only the UI under the current `dev-20261120` tag. Progress lists with twenty steps
or fewer fit the actual header/rows; longer processing lists retain the established twenty-row
viewport. Successful deletion switches the dialog title to **Deleted <region ID>**, both during
completion polling and when history is reopened from Available. Focus, horizontal scrolling and
recorded totals are preserved.

Verification passes 57 Regions component tests and candidate/deployed Chromium dark/WebKit light
checks. Browser evidence uses the actual Virgin Islands deletion history and its **0.39 s total**.
One-, three- and twenty-step lists fit without unused vertical space or a clipped final row;
twenty-one- and fifty-seven-step lists retain prior sizing. Desktop/tablet/mobile bounds, open
completion and Available-history reopening pass. All six deployments are healthy; application
schema/ledger 33, minimum 32, OSM 11, configurations and non-UI pods remain intact. Harbor's current
tags match the deployed pins; protected receipts remain outside Git.

## Consolidated Region Management And Coverage Continuity

Helm 207 deploys the consolidated application source and the revised region
deletion/retained-Coverage contract. Canonical 033 now owns public catalog refresh, durable region
processing, successful-work timing and deletion. Canonical 030 owns display currentness. Application
source/schema 33, minimum 32, baseline 27 and ledger 0-33 match a fresh installation. Removed source
files and obsolete higher migration references are absent from the repository.

The adoption was rehearsed under the non-superuser migration role. Live cutover uses protected
schema/ledger/function preimages, quiesced application writers and matching binaries. It preserves
the retained ledger prefix and terminal timestamp, all pre-existing function
OIDs/owners/ACLs/settings, business data, credentials and Martin. The resulting function contract
exactly matches fresh source. Native validation and the deployed migration binary accept the
consolidated ledger.

Existing matched geometry and metadata stay current and usable after shared regional source removal.
The account-scoped display accessor separates saved result freshness from prerequisites for a new
calculation. Map routes remain enabled with the current icon and no missing-map warning. Changed
route/matching identity or a newer accepted regional generation still makes prior Coverage stale;
new routes without applied Coverage remain unavailable while map data is absent.

OSM 11 adds durable regional high-watermarks and immutable promotion numbers, backfilled without
renumbering existing promotions. Retirement/deletion does not reset the counter. A fresh successful
promotion increments it atomically; failed processing does not consume a number. Native
physical-deletion/reconciliation checks preserve copied Coverage, cover historical results without
auxiliary proof, reject cross-account/policy/route changes, and confirm that generation 2 with an
older timestamp still supersedes generation 1. Existing-generation backfill is also verified with an
eighteen-promotion fixture.

Delete region uses the requested three logical lines and processing-job wording; cleanup help and
human-facing operator logs avoid generic processing terminology. The Go suite, 52 Regions and 303
Map tests, fresh/adopted catalog comparison, generated/format/vet/Helm checks and candidate/deployed
Chromium dark/WebKit light checks pass. All six deployments are healthy; current Harbor tags match
all four deployed application image references. Protected receipts remain outside Git.

## Processed Title And Coverage Retention Clarification

Helm 206 updates only the UI under the current `dev-20261120` tag. Successful processing jobs now
show **Processed <region ID>**, both when opened from Ready and when an already-open dialog
refreshes at completion. The recorded total and step-table focus remain intact.
Active/non-successful and deletion titles retain their existing meanings. All six deployments are
healthy; API, worker, Coverage worker, OSM controller and Martin pods, schema/ledger and
configurations are preserved.

The region guide explains that unfinished builds are temporary import/reprocess artifacts. Region
deletion retains workouts, GPS routes and application-side Coverage snapshots. Deployed map tiles
use saved Coverage chunks/matches and do not read the deleted OSM region; missing-map reconciliation
retains applied results as stale rather than purging them. New matching needs suitable active map
data. This is a documented existing contract, not a new retention-policy change.

Verification passes 52 Regions component tests, production build, generated/ format/vet/Helm checks
and candidate/deployed Chromium dark/WebKit light checks. Browser checks cover both an actual
completed job and the live Processing-to-Processed transition with recorded total and table focus
preserved. Deployed schema/function inspection confirms cached geometry/metadata storage and
retained-result rendering without reading private workout data or deleting a region.

## Progress And Typed User Confirmation

Helm 205 publishes only API/UI changes under the current `dev-20261120` tag. All six deployments are
healthy; the then-current application contract, OSM 11/minimum 10 and the original
ledger/configuration remain unchanged. Worker, Coverage worker, OSM controller and Martin pods are
preserved.

- Generation reuses the shared right-aligned numeric lane and provides a minimum 2 em styled-help
  target without making the entire cell a help cursor.
- Progress names its first column Step and initially focuses its scrollable list. Native
  Up/Down/Home/End scroll only the list, retaining the underlying workspace position and the normal
  close-focus handoff.
- Completed repeated steps show their stored batch counts instead of suppressing them outside
  Running. Svalbard's actual 57-step history verifies all retained repeated-batch values.
- The current-task line adds live successful-work elapsed time and switches to the recorded total
  after completion. The read-only API projects the active batch start after the last
  completion/stop/resume boundary, excluding old attempts and pause/queue gaps. No database
  migration or new batch timestamp storage is added.
- Delete user? retains its warning and reuses the workout-range confirmation field and Cancel/Yes
  actions. Only exact uppercase DELETE enables Yes; dismissal or selecting another target clears
  confirmation. Existing CSRF, duplicate-submit, contention-retry and inactive-session guards remain
  covered.

Verification passes the Go suite, 93 focused UI tests, native administrator/API elapsed-window
projection checks and candidate/deployed Chromium dark/WebKit light checks. Browser checks cover the
actual completed Svalbard job, two-digit versus single-digit alignment, minimum hover area, native
keyboard scrolling, ticking elapsed time, exact typed confirmation and desktop/tablet/mobile
containment. Protected evidence stays outside the repository; the owned native fixture and forward
are removed, and Harbor's current tags match deployed references.

## Region Deletion And Recovered Timing

Helm 204 deploys the administrator region-deletion workflow and checkpoint timing recovery,
retaining the `dev-20261120` tag with matching Harbor/deployment digests. All six deployments are
healthy. Application the then-current application contract and OSM schema 13/minimum 10 preserve
their earlier ledger rows, capability RPC identity and active NorCal, Virgin Islands and Svalbard
data.

Svalbard generation 1, build 66 now has **1 h 17 m 34 s total** in its promotion tooltip. The
recovery uses the saved job accumulator, successful batch audit boundaries, the committed task 27
checkpoint and surviving later task counters. It excludes failed attempts and pause/queue gaps.
Checkpoint reconciliation now adds a safely bounded lost batch to prior totals instead of clearing
the accumulated job time; ambiguous intervals remain unknown.

Delete region names the target in the shared confirmation and shows red Deleting through
queued/running cleanup and retries. The approved executor detaches active partitions, drops the
region's tables/indexes/TOAST/build schemas and records a verified receipt. The controller
independently confirms absent resources and stopped pods before publishing Available. Prior
checkpoints cannot resume deleted data. Provider boundaries, job/promotion history and neighboring
regions remain intact. Completion respects Show all regions and returns dialog focus to the Regions
heading if the deleted row becomes hidden.

Verification covers the Go suite, 50 Regions UI tests, duration/document contracts, native
administrator authorization/CSRF/coalescing and stale-resume rejection, capability-fenced executor
reports, controller dispatch/retry/stop confirmation, and the exact previous-to-updated
application/OSM migration upgrade. Interrupted native cleanup resumed successfully and reclaimed
**34,799,616 bytes** of physical database storage while retaining a neighboring region and promotion
history. Chromium dark and WebKit light pass against candidate and deployed assets at
desktop/tablet/mobile sizes, including Svalbard's actual recovered duration data. Disposable
PostgreSQL and migration Jobs are removed; protected receipts remain outside the repository.
Developer workflow details live in [Administrator Region Updates](osm-region-updates.md).

## Finished Elapsed Help And Historical Recovery

**11/20/2026, Helm 200:** The visible legacy runs predated timing counters and had null totals, so
Finished values rendered without their tooltip wrapper. Finished timestamps now always expose the
shared help cursor/tooltip; missing timing gets an explicit unavailable explanation instead of
silently becoming plain text. Known successful-batch totals retain the `15m 24s total` format.
Started and n/a values do not acquire spurious elapsed help.

Retained progress audit events provide paired starts and successful completions for the older runs.
A guarded recovery sums those pairs across all batches, excludes interrupted/failed attempts and
resume idle gaps, handles the initial source-preparation start, and includes successful
promotion/cleanup. Only null historical counters are filled; timestamps/history are preserved and a
recovery receipt is appended. Unrun legacy steps are safely initialized to zero for later resume
accounting. No wall-clock task-span estimates or rounded console-duration guesses are used.

The actual Virgin Islands API response now has totals for all 57 Finished rows;
`identity-propagate/compress` shows **20 m 30 s total**. Both live Chromium dark and WebKit light
compare every rendered tooltip against that real response and verify the help cursor/hover display.
Focused UI tests cover the requested 15 m 24 s format, missing legacy timing, and plain Started/n/a
values. The UI-only rollout preserves backend/controller/Martin pods, the then-current application
contract, and current image-tag pins. Protected audit preimages/recovery guards and real-data
screenshots are retained under `osm-finished-elapsed-help` outside the repository.

## Region-Local Generations And Build Identity

**11/20/2026, Helm 199:** Generation means the sequential successful-promotion number within one
region, starting at 1. A global build ID identifies an attempt and is never a generation number.
Failed/canceled attempts do not advance regional generations. Virgin Islands displays generation 1
with build 65; NorCal displays generation 18 with build 62, based on retained promotion history.

Public catalog `generation` is regional; `buildId` retains the immutable internal key for schemas,
checkpoints, matching and duration lookup. Public job/operator status also names build IDs
explicitly. Attempt logs use build ID only, then successful promotion/completion logs pair values as
**generation 18; build 62**. Operator commands use `--build`; old `--generation`/environment
spellings remain documented compatibility aliases for build IDs. Historical numeric notes are
corrected with regional numbers and original build IDs; unpromoted/synthetic attempt references are
labeled builds instead of assigning fabricated versions.

Verification includes read-only live catalog checks across both promoted regions and failed history,
promotion-log unit coverage, Go/generated/format/vet/Helm checks, 45 focused UI tests, and live
Chromium dark/WebKit light checks. A guarded public projection refresh updates existing cached
metadata without changing build IDs or map data. the then-current application contract and OSM 11
remain unchanged, all six deployments are healthy, and four pinned references match current Harbor
`dev-20261120` tags. Protected mapping, source/image and browser evidence is retained under
`osm-regional-generations` outside the repository.

## Successful Elapsed Totals And Final UI Help

**11/20/2026, Helm 198:** Failed and Canceled menus keep Show boundaries first, View job progress
second, a divider, then Resume processing/Clear job status or Download region/Clear job status.
Ready reprocesses; Paused resumes/cancels. Clear dismisses only the latest terminal overlay,
restoring Available or Ready while retaining data/audit history. Status action colors are preserved
in both themes, with the shared accent hover.

The Virgin Islands failure was a task 4 importer connection routed to a read-only standby. The
adapter now preserves each host/port and primary-only session selection for libpq tools. A live
standby-first transactional temporary-DDL probe passes. The original request was resumed with the
corrected approved image and completed all 57 tasks, promoting Virgin Islands generation 1 (build ID
65); the earlier NorCal data is retained.

Task Finished help and Generation help use accumulated successful execution time, not wall-clock
gaps: **2 m 40 s total** and **November 8, 2026 | 16 h 24 m 23 s total**. The consolidated
region-management source adds nullable counters plus execution-scoped sequence deduplication.
Successful batch/promotion/cleanup increments survive pause/failure/resume without counting idle
time or failed attempts. No per-batch start/end records are added. Unknown historical totals stay
omitted. The Generation lookup matches promoted generation history independently of newer
failed/cleared attempts. The feature is folded into the canonical schema 33, minimum 32, baseline
27; the retained ledger prefix and public RPC OID are preserved. Secrets and Martin remain intact.

Summary aggregate hints now use two lines: Click to view averages; press and hold shift / key to
hover over averages by workout type, substituting totals in both places when appropriate. Existing
preview/Shift behavior is retained.

Verification covers Go/generated/format/vet/Helm checks, 45 focused OSM UI tests, the existing
Summary hint test, fresh the then-current application contract/native elapsed deduplication and
resume tests, and live Chromium dark/WebKit light checks of all status colors, menu ordering, both
elapsed tooltips, focus and responsive dialog layouts. Four immutable application pins match current
Harbor `dev-20261120` tags; all six deployments are healthy. Protected backups, source/image proofs
and screenshots are retained under `osm-elapsed-totals` outside the repository.

## Region Progress Actions And OOM Diagnosis

**11/20/2026, Helm 196:** Eligible Downloading, Processing, Canceled, Paused, Failed and Ready
status cells now open View progress, sharing menu availability and the standard full-cell action.
Ready requires retained managed run history. Dismissal returns focus to the originating status/menu
action. The current-task line uses **20 of 57 — clip-replacements — batch 25 of 95**.

The Svalbard/Jan Mayen run started its container at 3:25:07 AM PST but did not emit its first task
event until 3:28:36. Download completed in about two seconds; the kernel then killed
`osmium tags-filter` and the updater together when their memory cgroup hit **1 Gi**. A bounded,
database-free reproduction using the same source URL/filter command succeeded with **1,101,084 KiB**
peak resident filter memory. The updater now reserves **2 Gi**, capped at **4 Gi**, independently of
PostgreSQL storage preflight.

Fresh source preparation reports task activity after exclusive writer acquisition and before
cleanup/statistics replay, closing the silent maintenance gap. Both active-table and open-dialog
polling remain ten seconds. The controller captures UID-owned pod task/OOM/exit/limit evidence
before Job deletion and preserves it through terminal finalization instead of replacing it with a
generic storage suggestion. Raw termination messages are not copied into the UI.

The original failed request retains its precise OOM cause and original timestamps. Its sole empty
pre-import candidate schema was removed under the shared updater lock with exact request/generation
guards; active NorCal generation 18 (build ID 62) is untouched. Verification includes
Go/generated/format/vet/Helm checks, 35 focused UI tests, production assets, native PostgreSQL
OOM-evidence persistence and live Chromium dark/WebKit light status-click/focus/responsive passes.
API and Martin pod UIDs, Secrets, the then-current application contract and the existing OSM 11
contract remain unchanged. Worker/controller, UI and OSM use new immutable pins under the current
`dev-20261120` tag. Protected diagnosis, reproduction and deployment evidence is retained under
`osm-progress-diagnostics` outside the repository.

## American Vocabulary And Updater Help

**11/20/2026, Helm 195:** All four application images now use `dev-20261120` with matching immutable
deployment pins. Superseded application tags/artifacts and their attached accessories were removed
from Harbor after live/retained image reference checks; unrelated repositories are unaffected. Six
deployments are healthy, Secrets/configuration and the Martin pod are preserved.

Source, API fields/states, metrics and database contracts use American `canceled`/`canceling`. A
quiet-writer backup and transactional reconciliation preserve all original Goose rows/timestamps,
function ownership/settings/ACLs and trigger modes. Application source/schema/minimum remain
**34/34/32**, baseline 27, the pre-fold ledger, with no permanent spelling-only migration. Native
synthetic-data preservation and all 289 fresh/converted function contracts match.

New Coverage omits future-empty month/year buckets, including custom ranges, before
totals/pagination. Actual future workouts retain their bucket even when they have no Coverage
visits. Current periods resolve in the report time zone. Native PostgreSQL regression coverage
includes both groupings and pagination.

Progress titles now read **Downloading geofabrik: monaco** / **Processing geofabrik: monaco**, and
the X shares the boundary dialog's hover border. All 57 task names expose styled help with the
question-mark cursor and keyboard-focus support. The UI imports the rebuild inventory's **Work and
completion boundary** cells directly from Markdown; there is no separate maintained description
list.

Verification includes Go tests/generated/format/vet/Helm checks, 24 focused UI tests and a
production build. Live Chromium dark/WebKit light compare every tooltip with its document cell,
check help cursor/focus and confirm responsive dialog behavior. Both ingress origins serve the
reviewed asset hashes. Protected backups, catalog/ledger proofs, image/SBOM manifests, screenshots
and Harbor cleanup receipts are retained under `dev-20261120-american` outside the repository.

## Managed Region Update Workflows

**Deployed at Helm 194.** Download/Reprocess now enqueue a coalesced audited region request. The
dedicated controller dispatches approved UID-fenced Kubernetes Jobs with default concurrency 1,
configurable through Helm. The stronger shared OSM writer lock is retained; legitimate managed
waiters use a distinct PostgreSQL application name so stale-updater recovery does not terminate
them.

Regions exposes Waiting, Downloading and Processing distinctly, with Pausing, Paused, Canceling,
Canceled and Failed states and matching eligible menu actions. Pause stops the current unit and
retains durable post-import work. Resume requeues behind active work with the pinned original image.
Cancel explicitly discards only the request-bound unfinished candidate. Capacity is held until
actual pod termination and, for Cancel, confirmed cleanup; interrupted cleanup gets an owned cleanup
execution. Atomic promotion is not reversible by cancellation. Delete region remains a separate
disabled future workflow.

View progress polls every ten seconds, shows all 57 inventory tasks in order without
sorting/search/paging and uses a 20-row scroll frame. The current line shows task order/name and
known repeated-batch progress. Started/Finished are local logical-task timestamps; every Order cell
reserves its icon position. Completed, running, failed, canceled and paused states use the shared
circular status art. Stopped outcomes retain framed status/error detail and audit history.

Application 033/OSM 11 migrations pass on isolated PostgreSQL/PostGIS. Native tests verify
admission/CSRF/role separation, ordered cancellation history, single capacity, paused resume
queueing, ambiguous-create adoption, stale-token rejection, owned-only deletion, cleanup gating and
preservation of active data during real candidate abort. All Go/generated/format/vet/Helm checks,
**1,045 UI tests**, and candidate/deployed Chromium dark/WebKit light workflows pass. Kubernetes
smoke checks verify the published updater's pinned osmium 1.19.0 and osm 2 pgsql 2.3.1 plus its
SQL/Lua inputs.

Live API admission/coalescing/cancellation retains all 57 tasks. A writer-lock- gated live check
launches two real owned Kubernetes executions through pause, resume and cancellation without
allocating a generation or downloading a PBF. Both temporary verification admin sessions are
revoked, promoted NorCal generation 18 (build ID 62) is unchanged, and no heavy public rebuild is
initiated by acceptance testing.

Backups include a fully read application archive and bounded OSM schema/catalog preimages. Two
limited app runtime credentials and a primary-aware updater URL are added without rotating old
credentials. Only the new controller receives Job/pod discovery permissions; Secret browsing,
exec/log, RBAC/Deployment/PVC mutation are denied. Updater Pods carry no Kubernetes token or owner
keyring. All six deployments are healthy; Martin and existing configuration values remain unchanged.
Protected build/backup/native/browser/RBAC/live receipts are under
`deploy-internal/osm-region-updates`. See [the workflow guide](osm-region-updates.md).

## Regions Live-Progress Tooltip Dismissal

**Deployed at Helm 193.** The refresh tooltip no longer retains focus from the button removed when
the action becomes a status label. Portal help validates its focused child, dismisses on outside
pointerdown/window blur/Escape and does not reopen after content updates. Regions also uses the
existing keyboard-only focus, pointerdown and pointerleave dismissal controls for this action.
Keyboard help and the shared single-tooltip owner remain supported.

The owner declined a heavier boundary stroke, so the outline stays **5px** with round joins and
`line-round-limit: 0`; geometry is not smoothed or altered. The same retained canvas/context and
square map layout are preserved.

All **1,042 UI tests**, 38 focused tooltip/Regions cases, CSS/format checks and production build
pass. Candidate and deployed Chromium dark/WebKit light checks reproduce clicking Refresh, the live
**270 of 554 regions cataloged** help, pointer exit, counter changes, outside click, Escape, blur
and hover-owner transfer. They also verify that job completion updates the original row in place and
restores Refresh catalogs without page reload. All five deployments are healthy; only UI rolls,
existing backend/Martin pods and configuration/database versions remain unchanged, and Harbor's
current UI tag matches its deployed pin. Protected receipts are under
`deploy-internal/osm-regions-tooltip`.

## Regions Minor Words, Track Transfer And Join Limit

**Deployed at Helm 192.** Generic region title casing now covers mit/et/y/with/ de/da/la/includes
and the intact, case-insensitive **a.k.a.** abbreviation. Initial words retain their capital;
parenthetical descriptions do not make includes or a.k.a. an initial word. Tests cover uppercase
input, first-word exceptions, parentheses and abbreviation punctuation alongside the existing
Unicode cases.

Downloaded and Status each transfer exactly 10% of their prior widths to Name. The flexible last
data track still reaches the fixed, padded ellipsis boundary. An inline measured width accounts for
the fixed action track across responsive sizes; the action header, rather than WebKit's zero-width
col rectangle, provides the physical measurement. Baseline-relative Chromium/WebKit pixel checks
verify both reductions, their combined transfer, all other column widths and the fixed action
boundary at desktop/tablet/mobile widths. The 80rem Regions limit remains.

Boundary outlines retain `line-join: round` and now specify `line-round-limit: 0`. MapLibre defaults
the latter to 1.05 and otherwise substitutes a miter at shallow turns (approximately interior angles
above 145 degrees). Disabling that shortcut keeps obtuse joins in the round-rendering path; a 5px
stroke can still make the rounding visually subtle near a straight segment. Canvas/context retention
and the line layer's other geometry/paint properties are unchanged.

Backend and focused Regions checks, generated/format/vet, production build and candidate/deployed
dark/light geometry checks pass. Native/read-only API inspection confirms cached shapes and 554
normalized regions; temporary admin verification sessions are revoked. All five deployments are
healthy, Martin/configuration and database versions remain unchanged, and current Harbor tags match
deployed pins. Protected receipts are under `deploy-internal/osm-regions-word-track`.

## Regions Columns, Title Casing And Map Polish

**Deployed at Helm 191.** Database usage's relative column allocation is reduced 25% and transferred
to Name. Status consumes remaining width up to the fixed shared ellipsis column, so its hover track
ends at the trigger's padding rather than leaving spare action-column space. Regions' whole aligned
section is capped at **80rem**, independently of Workout log's unchanged 90rem. Boundary lines now
join at rounded corners without changing their 5px width, opacity or layer order.

Region display formatting is generic Unicode word-level title casing, not Województwo/kraj or
per-region name matching. Common minor words stay lowercase except at segment starts, known
acronyms/internal capitals are preserved and hyphenated components capitalize. Tests cover
**Polynésie Française (French Polynesia)**, **Île-de-France**, **Côte d'Ivoire**, Polish/Czech
labels and English prepositions. Native API/cache authorization and projection checks pass with the
new generic formatting. Live inspection confirms French Polynesia and the localized labels among 554
regions; its temporary admin session is revoked.

Candidate/deployed Chromium dark and WebKit light geometry checks pass at desktop/tablet/mobile
sizes, including the baseline-relative allocations, 80rem limit and exact Status/action padded
boundary. Focused Regions tests include the round-join layer contract. Backend tests,
generated/format/vet and production build pass. The final frontend-only additions reuse backend
images only after byte-verifying their source inventories remain unchanged; both build cohorts and
the combined receipt are retained under `deploy-internal/osm-regions-columns`.

No schema/configuration changes or region-data lifecycle commands are introduced. All five
deployments are healthy and existing tag pins are consistent. Martin and the 18 configuration tuples
remain unchanged.

## Regions Behavior And Presentation Follow-Up

**Deployed at Helm 190.** The Regions search explicitly permits navigation while unfocused,
restoring admin 1-4 and arrow paging without weakening focused-editor, menu, modal, modifier or
composition guards elsewhere. Show all regions defaults unchecked and the viewport always reserves
25 slots, including the current single-prepared-region view.

Regions now owns its `osm-regions-*` CSS hooks instead of inheriting coverage search/footer/checkbox
selectors. Identical declarations share selector groups. Only the Regions box omits Road Coverage's
+1px offset, moving it up one pixel; the Road Coverage rule remains intact. Ellipsis controls align
to the right so their top/right/bottom cell insets match. Plain unavailable values without help have
no tooltip wrapper and inherit the clickable row's hand cursor.

The retained Streets canvas is square at its existing width. The dialog scrolls on short screens
with a sticky close heading; canvas/context reuse still passes. Polish Województwo and Czech/Slovak
kraj labels now title-case localized words and hyphenated components without changing region IDs.
Provider-supplied already- pretty labels, including District of Columbia, remain valid.

An accepted/pending refresh shows yellow, non-clickable **Refreshing catalogs** with help cursor and
**completed of total regions cataloged** progress. Partial metadata help uses an em dash instead of
a semicolon. No automatic refresh or new region lifecycle action is introduced.

Go/generated/format/vet checks, all **1,040 UI tests**, 83 focused Regions/admin/ shortcut tests and
candidate/deployed Chromium dark/WebKit light checks pass. Pixel checks cover checkbox position,
square canvas, ellipsis insets, cursors, header labels and narrow/desktop containment; functional
checks retain exact canvas/context identity through region/theme changes. Real API inspection finds
554 regions, valid cached boundaries and corrected localized labels; temporary verification admin
sessions are revoked. The image-only rollout preserves configuration/database versions and Martin;
all five deployments are healthy. Protected evidence is under
`deploy-internal/osm-regions-followup`.

## Regions Table And Retained Boundary Map

**Deployed at Helm 189 after the owner approved the current Helm-188 baseline.** Regions now uses
the Users H 2/text-action composition, Workout log maximum width and Road Coverage
search/viewport/footer. Columns are Name, Date, PBF size, Downloaded, Generation, Database usage and
Status, plus the standard action menu. The table keeps 25 stable row slots across compatible
paging/search/sort/polling, does not shrink on a short last page and defaults Show all regions to
checked. Date/size extents are left-anchored and their values right-aligned, with the requested
local dates, exact tooltips and muted `n/a` values. Numeric/date sort defaults descend; Name starts
ascending; Generation is not sortable. Provider HTML breaks and raw path-slug names are normalized
without changing IDs.

Show boundaries works from a row, native keyboard name action or menu. The modal uses the theme's
Streets style, a magenta 25%-opacity fill and 5px outline beneath base labels/symbols, and fits the
boundary when opened. One map, canvas and WebGL context survive dismissals, sequential region
examinations and theme changes; the DOM node is parked while the normal modal portal is absent, and
only actual workspace/session teardown disposes it. Cached geometry is fetched per region through an
administrator-only endpoint, not returned in bulk lists or fetched from the provider on dialog open.

The owner explicitly chose **UI and boundaries first**. Download/Reprocess/ View progress/Delete
entries are correctly selected and disabled pending their backend lifecycle slice. No fake jobs,
reimports or map-data deletion are wired. Existing shared full-cell actions and checkbox/header
styling from 188 remain the composition baseline. A narrow raw-route-ref snapshot fixes the existing
typecheck error without changing diagnostic route behavior; the CSS contract check now recognizes
the shared padded action primitive.

Go/generated/format/vet checks, all **1,036 UI tests**, native PostgreSQL/PostGIS boundary
authorization/projection checks and actual Streets-map Chromium dark/ WebKit light checks pass.
Browser checks verify exact tooltips, untruncated headers, numeric extents, fixed paging height,
menu independence, focus, and desktop/tablet/mobile containment. They retain and compare the exact
canvas and WebGL context across successive dialogs/themes. Real admin API verification finds **554**
regions, humanized District of Columbia and Trøndelag labels, valid cached polygons for three
regions, and no geometry in bulk responses. Its temporary admin verification session is revoked
afterward.

The image-only rollout preserves all 18 configuration tuples, database versions and Martin's pod. No
catalog refresh, PBF download, reprocessing or deletion is needed to populate boundaries: the worker
refreshes the public projection at startup. Protected receipts are under
`deploy-internal/osm-regions-ui`. One post-build formatting adjustment is recorded with
byte-identical TypeScript- emitted JavaScript; frozen build inputs and deployed asset hashes remain
pinned.

## Road Coverage Cell Targets And Checkbox Alignment

**Deployed 11/19/2026, Helm 188.** Move only Road Coverage's unnamed-filter box down one pixel with
relative positioning; its label and footer layout stay fixed. Replace text-height Road Coverage
actions with the existing New visits full-cell pattern, generalized as
`.table-action-cell`/`.table-cell-link` and shared by both. Action cells transfer their padding to
the full-width/height native button and show a hand cursor throughout. Preserve Road Coverage's 42px
row height, date eligibility, single keyboard stops, hover behavior and inset focus rings.

All 332 Map/Stats tests and the production build pass. Candidate/live Chromium dark/WebKit light
checks compare settled before/after text ranges and prove a one-pixel box movement with zero label
displacement. Trusted clicks at top-left and bottom-right padded cell edges close the dialog through
the existing name/ workout actions exactly once; entity detail caching remains effective.
Out-of-range dates keep plain, non-pointer cells. Only UI rolls; four other pods, 18 configuration
tuples and database contracts remain unchanged. Both origins serve verified assets, Harbor's
existing tag matches the deployed UI pin and all five deployments are healthy. Protected evidence is
under `deploy-internal/road-coverage-cell-targets`.

## Symmetric Inline Checkbox Edges

**Deployed 11/19/2026, Helm 187.** Live inspection confirms Road Coverage's unnamed filter checkbox
fits within its footer and has no CSS shadow. Native browser appearance at a fractional layout
position produces the bevel/uneven edge effect. Reuse `.inline-checkbox` for this filter and the
existing Data Sync artifact-failure filter: flat theme-token outline/fill, no bevel/shadow,
nonshrinking size and a checked indicator. Preserve native input/label/Space behavior, Tab focus,
muted disabled states and native forced-colors fallback. The guide records this shared inline-filter
control composition.

All 62 focused Map/Data Sync tests and the production build pass. Candidate/live Chromium
dark/WebKit light pixel checks pass at device scales 1 and 2, comparing the checked/unchecked top
and bottom stroke colors and rejecting paint/shadow outside the box. Keyboard, label, disabled and
forced-colors checks pass too. Only UI rolls; four other pods, 18 configuration tuples and database
contracts remain unchanged. Both origins serve verified assets, Harbor's existing tag matches the
deployed UI pin and all five deployments are healthy. Protected before/after evidence is retained
under `deploy-internal/coverage-checkbox-edges`.

## Shared Table Header Hover Edges

**Deployed 11/19/2026, Helm 186.** Live reference/dialog measurements find three pixels above
sticky-dialog hover fills versus one in Workout log/New Coverage. No header/button shadow is
present: fractional centered-dialog transforms blend the hover boundaries. Remove the redundant
sticky offset/scroll padding, make the common one-pixel header-cell inset explicit, and align both
centered table dialogs and their sticky viewport to device pixels after entry animation/fonts. The
shared stationary outline remains independent of the scrolling paint layer.

The production build and all 429 Map/Summary/Stats tests pass. Candidate and live Chromium
dark/WebKit light checks compare ordinary and dialog header hover gaps, check one pixel above/below,
and inspect screenshot pixels for sharp hover/base color boundaries. Shared
sort/hover/focus/background checks pass across user/admin tables. Candidate border-paint checks and
Chromium high-DPI checks also pass; an additional post-rollout high-DPI/border rerun was blocked by
browser-server startup timeouts after the main live hover checks had passed. Both origins' asset
hashes and all five healthy deployments are verified. Only UI rolls, preserving four other pods, 18
configuration tuples and both database contracts. Harbor initially returned 503, recovered, and its
existing tag now matches the deployed UI pin. Protected reference, pixel, build and rollout receipts
are retained under `deploy-internal/table-header-hover-edges`.

## Shared Sticky Table Viewport And Painted Outline

**Deployed 11/18/2026, Helm 185.** The owner again observed Road Coverage's top border missing
despite correct geometry after 184's opaque table surfaces. Live Playwright pixel inspection
reproduced about 69% of the expected one-pixel stroke after desktop scrolling: geometry-only checks
had missed paint-layer occlusion.

Centralize scrolling-table chrome in `DialogTableViewport`'s `stickyHeader` mode. Road Coverage and
New visits both opt into the same scroll-container, inset, sticky-header and stationary-outline
rules. Remove their separate header/wrapper style blocks. The shared frame paints a single outline
above the scrolling layer, while a transparent layout border preserves measurement and pointer
behavior. The guide requires reuse of this primitive rather than feature-specific chrome. Normal
table/header surfaces and orange-text-only sorting remain unchanged.

All 429 Map/Summary/Stats tests and the production build pass. Candidate/live Chromium dark and
WebKit light pixel checks pass at device scales 1 and 2 for Road Coverage and New visits,
before/after vertical and horizontal scrolling on desktop/narrow viewports. They compare original
theme pixels with diagnostic border-color renders and measure full stroke coverage, not just
bounding boxes. The existing user/admin table surface, sort, hover/focus and containment browser
matrix also passes. Only UI rolls; four other pods and 18 configuration tuples remain unchanged,
both origins serve verified assets, Harbor's current tag matches the deployed pin and all five
deployments are healthy. Protected evidence, including the failing 184 pixel observations, is
retained under `deploy-internal/road-coverage-painted-border`.

## Shared Table Header And Sort Styling

**Deployed 11/18/2026, Helm 184.** All shared tables use the same opaque base surface for headers
and normal rows. Road Coverage and New visits retain sticky behavior/border clearance without a
raised header band. Active ascending and descending columns use orange labels/direction indicators
only, with no persistent sort-state fill. Active labels remain orange during hover; ordinary shared
hover feedback and keyboard focus outlines remain intact. These are explicit standards in
`docs/ui-style-guide.md` for user and admin interfaces.

All 1,025 UI tests and the production build pass. Candidate/deployed Chromium dark/WebKit light
checks verify Road Coverage at four viewport widths, Workout log, New Coverage report, New visits
dialog, owner Data Sources, Data Sync history, admin Users and admin Regions. They compare actual
header/row surfaces, reject sorted-cell background fills in both directions, and preserve
hover/focus and existing sticky-border/frozen-height behavior. Only UI rolls; four other pods, 18
configuration tuples and both database contracts remain unchanged. Both origins serve verified
assets, Harbor's current tag matches the deployed UI pin and all five deployments are healthy.
Protected evidence is retained under `deploy-internal/table-header-standard`.

## Road Coverage Sticky Header Top Border

**Deployed 11/18/2026, Helm 183.** The owner confirmed the bottom border after 182 but still
observed the top border covered. The outer-frame correction alone did not address Road Coverage's
zero-offset sticky header. Match the New visits prior art's one-pixel sticky top inset so the header
clears the scrollport border.

Five focused Road Coverage tests, production build and candidate/deployed Chromium dark/WebKit light
checks pass. Browser checks now explicitly verify the sticky header's top clearance at rest and
after vertical/horizontal scrolling, alongside the prior outer-frame, frozen-filter and viewport
checks. Only UI rolls; four other pods, all 18 configuration tuples and database contracts stay
intact. Both origins serve verified assets, the existing Harbor tag matches the pin and all five
deployments are healthy. Evidence is retained under `deploy-internal/road-coverage-sticky-border`.

## Road Coverage Border Height Correction

**Deployed 11/18/2026, Helm 182.** Give table dialogs a one-pixel vertical paint inset so the outer
clipping frame does not trim the scrollport's top/bottom border strokes. Include the frame padding
in measured reserved height, empty-state header/bottom offsets and the viewport cap. Retain frozen
search/filter/paging capacity and viewport containment; Summary's non-dialog frame remains
unchanged.

All 429 Map/Summary/Stats UI tests, production build, candidate/deployed Chromium dark/WebKit light
checks pass. Browser measurements prove border clearance at 1920/1440/1280/390 widths, stable
filtered/empty-result height, and the same fix against the New visits dialog prior art. Only UI
rolls; four other pods, all 18 configuration tuples and both database contracts remain unchanged.
Both origins serve the verified assets and all five deployments are healthy. Protected evidence is
retained under `deploy-internal/road-coverage-border-height`.

## OSM Provider Catalog Refresh

**Deployed 11/18/2026, Helm 181.** Regions now lists configured providers' cached catalogs with
current provider size/file date and installed-generation download/ database measurements. **Refresh
provider catalogs** accepts one coalesced, audited admin job. The independent worker lane saves each
index first, then enriches metadata with HEAD-only requests, bounded by
`osm.catalogRefresh.metadataConcurrency` (default 5, range 1-32), independent of ingest slots.
Browser navigation does not cancel accepted work; active polling, retained row nodes/search/sort and
safe partial results are verified.

The restricted OSM runtime login cannot update/promote generations, delete regions or create
schemas. Primary selection uses three certificate-valid node Service DNS endpoints and
`target_session_attrs=read-write`, with exact-name vcluster DNS forwarding. Existing credentials,
DNS entries and app configuration values remain intact. This adds no worker Kubernetes privileges.
Source 33/OSM 11 migrations are additive; active map NorCal generation 18 (build ID 62), source SHA
and downloaded bytes are unchanged. Completed-download timestamps and processed-size snapshots are
recorded going forward, without inventing old timestamps. Current public storage projections refresh
every five minutes without provider HTTP.

Go tests, generated/format/vet/Helm checks, all **1,025 UI tests**, native PostgreSQL/PostGIS
role/CSRF/coalescing/recovery/storage checks and candidate/live Chromium dark/WebKit light
desktop/tablet/narrow checks pass. Native concurrency reaches exactly five; failures preserve
last-known metadata and a replaced worker reclaims its expired lease. Application backup and bounded
public OSM catalog/ schema preimages pass full archive reading and SHA receipt retention.

A real administrator API refresh discovers **554** Geofabrik regions and finishes in **332 seconds**
with **511 successful metadata observations and 43 unavailable**, reported as partial success. Every
region is processed; unavailable values stay cached/Unknown rather than zero. Duplicate requests
coalesce. The active norcal NorCal generation 18 (build ID 62) retains its 655,461,159 downloaded
bytes and reports **5,392,506,880** active database bytes; its historical download-completion date
remains Unknown. The temporary verification administrator session is revoked after inspection.

All five deployments are healthy, Martin's pod is unchanged, and Harbor's existing tags match
deployed pins. Protected build, backup, native, browser, DNS/role and rollout receipts are under
`deploy-internal/osm-provider-catalogs`. The normal local container store had I/O errors, so this
release uses an isolated build store. Extract preparation/promotion UI and the remaining
OSM/Operations workflows are still pending. See the [catalog refresh guide](osm-catalog-refresh.md).

## Users Menu Order And Recovery Scope

**Deployed 11/17/2026, Helm 180.** Registered-user menu order is **View usage**, conditional
**Revoke sessions**, **Disable user / Enable user**, then the existing divider and **Delete user**.
Session availability, expiry, authorization and revocation behavior retain the Helm-179 contract.

The owner explicitly drops the planned administrator-triggered password reset email. Self-service
**Forgot password?** remains the recovery path. Product, functional, admin, architecture and
milestone documents reflect that decision.

All 30 administrator UI tests, production build and candidate/deployed Chromium dark/WebKit light
checks pass, including exact menu order and desktop/tablet/ narrow containment. Only UI rolls; API,
workers, Martin, schema/minimum 32/32 and 18 configuration tuples remain intact. All five
deployments are healthy and Harbor's existing tag matches the deployed UI pin. Protected
rollout/browser receipts remain under `deploy-internal/admin-session-menu-order`.

## Accounts And Source Follow-Ups Through Helm 179

**Deployed 11/17/2026, Helm 179.** Accounts now offers **Revoke sessions** only when an active user
has an unrevoked, unexpired browser or bearer credential. This is usable-token state, not online
presence. The directory returns only the latest valid expiry. Refresh it on menu open and hide the
action until authoritative availability returns; an expiry timer also removes it from an
already-open menu. The CSRF-protected administrator command serializes with sign-in, revokes all
valid sessions and audits atomically, without changing password/account state, canceling jobs or
blocking on an ingest account lock. Repeating after revocation is a no-op; future sign-in is
permitted. Another owner/admin session is unaffected.

The rollout changes only API/UI pins, retains schema/minimum **32/32** and all 18 configuration
tuples, and verifies all five deployments healthy. Existing `dev-20261111` Harbor tags match
deployed references. Go tests, generated/format/vet checks, 30 administrator UI tests, native
PostgreSQL session/CSRF/isolation/audit/ sign-in-serialization checks and candidate/deployed
Chromium dark/WebKit light browser checks pass. The browser matrix includes hidden
sessionless/expired/ invitation actions, refresh races, live expiry, failure feedback, focus return
and desktop/tablet/narrow containment. Protected evidence is retained under
`deploy-internal/admin-revoke-sessions`.

Earlier follow-ups retain their own evidence:

- Helm 174 reconciles the separately rehearsed lifecycle/source-check fold into canonical 001-032.
  Function catalogs match fresh source; structural catalogs match the unchanged live before-image.
  Original Goose 0-32 rows/timestamps, sequence high-water, relation identities and private
  application data survive.
- Helm 175 deploys the requested account-deletion confirmation copy.
- Helm 176 defaults Manual sync only to the sole Connected source, independently of automated sync.
  Multiple Connected sources start unselected; manual choices survive refresh/tab return. All 1,007
  UI tests at that checkpoint pass.
- Helm 177 adds bounded acceptance-lock retries and keyboard-accessible clickable user rows for
  usage. Investigation confirms two three-second PostgreSQL account lock timeouts, not stale admin
  authentication. Read-only verification of the completed live @foo purge finds zero rows across 79
  account-scoped tables, no identity/session/reset/invitation/staging residuals and empty private
  roots; the retained task reports 166,537 purged rows, 53 workouts, 24 routes and one source.
- Helm 178 removes the separate Account deletions navigation/placeholder. Old deletion-category
  links redirect to Users; deletion/progress remain row actions.

Richer lifecycle history/detail remains pending. Administrator-triggered password recovery was
dropped on 11/17/2026; self-service Forgot password is implemented. At this historical checkpoint
OSM Maps and Operations were navigation placeholders; later Helm 181 adds Regions catalog refresh,
not the remaining M10 workflows.

## Account Deletion And In-Place Users Refresh

**Deployed 11/17/2026, Helm 173.** The owner's complete private-purge/fresh- registration
expectations are accepted as the implementation goal. **Delete user** now opens the shared
irreversible confirmation for the selected username, focusing Cancel first and guarding
duplicate/late submissions. Acceptance revokes sessions, sets the account Deleting, blocks API work
admitted just before that transition, cancels queued work and requests cooperative cancellation of
running work.

Users immediately retains the accepted row as yellow **Deleting**. Active polling uses configured
cadence and accelerates to at most **10 seconds** while deleting. Compatible pending refreshes
retain existing row nodes and sort/scroll; authoritative completion removes only the target row.
Inactive views pause. **View deletion** shows sanitized phase/counts and retry-needed state; Retry
nudges the same task. Closing progress never cancels an accepted purge, and reactivation is
rejected.

The admin-owned task survives all owner-job deletion. A checked dependency-ordered inventory covers
**78 purge relations**, including the new private staging receipt scope and indirect retry attempts.
Batches remove at most 5000 ordinary rows, retain monotonic progress across interruption and verify
no account rows remain before releasing identity. Sources/credentials/tombstones, source
inventory/checksums, workouts/raw points/routes, provenance, Coverage/display/diagnostics/tiles/LOD,
private jobs/logs/events/progress/retries/candidates, schedules/notifications/
preferences/report/map state and capabilities are purged. Identity/session/reset/ invitation state
is removed; old username/email can register new UUIDs and empty activity/defaults. Only sanitized
admin task/audit IDs, counts and timestamps remain. The API no longer retains identity-keyed avatar
memory cache entries.

Foreign keys remain enforced. An unforgeable backend/transaction capability gates the precise
purge-only trigger path; normal guards stay pinned outside it. API write triggers serialize with
lifecycle state. Worker receipts are registered before execution and retained through private
cleanup; terminal jobs alone are insufficient. Same-pod/root startup scavenging or verified
disposal/replacement of the exact chart-owned emptyDir UID acknowledges abandoned receipts.
Live/unverified roots block purge. The worker's namespace-only Role permits **get pods**, not Secret
reads or pod mutation; live authorization checks confirm that restriction.

The earlier account-deletion addition is folded into the canonical history through **033**,
retaining baseline **27**, minimum runtime **32** and the retained Goose prefix/timestamps. Old
writers were drained before the fence. Up passed under the restricted migration login on a complete
SHA-256-verified restored live backup. An isolated purge of the restored @foo's **35 workouts / 15
routes** verified every private scope zero and unchanged other- account counts. **Live @foo remains
active and untouched** for the owner's test. External Local/iCloud export archives, public OSM,
backups/WAL and physical lost- volume media remain within their documented operator/infrastructure
boundaries.

Verification: Go suite, generated/format/vet and chart checks pass; all **1000 UI tests** pass.
Native synthetic cases exercise active ingest and staging drain, coalescing/authorization/CSRF, no
re-enable, injected failure with committed-batch resume, zero scoped leftovers and same-name/email
re-registration with fresh IDs. Disable/enable and exact readiness/grant regressions pass.
Candidate/deployed Chromium dark/WebKit light verify confirmation, warning color, real accelerated
poll timing, stable in-place nodes, sanitized progress and authoritative target-only removal at
desktop/iPad sizes. Browser private APIs are synthetic. All five deployments are healthy; binaries
and both origins' asset hashes match the reviewed artifacts; Martin, 18 configuration tuples and
canonical tags are preserved. Protected migration, backup/restore/purge and matching rollback
receipts remain private; deployment does not execute a live deletion test for the user.

## Account And Source Defaults

**Deployed 11/17/2026, Helm 172.** New local/iCloud sources start with automated sync
**unchecked/false**; existing stored true/false values are retained in Edit. Explicit opt-in still
submits true. The Data Sources table shortens only the pending label to **Connecting**;
Connected/Connection failed and API enum values retain their prior meaning.

Registration explicitly creates new personal preferences with columns **Date, Type, Duration,
Distance, Calories** in that order. The first UI initialization persists that server-provided
selection. Existing preferences are untouched. This is an application creation default, not a
schema/history rewrite: the historical DDL default remains historical, and no migration/backfill
runs.

API tests and the native PostgreSQL account lifecycle pass, including concurrent registration, the
five-column uninitialized defaults, initialization and later custom preferences. Source/App checks
pass (119 focused cases, with the corrected async header assertion rerun independently), as do
build, generated, formatting and vet checks. Candidate/deployed Chromium dark/WebKit light use
synthetic APIs to verify exact initialization payload/header order, default-false sources for both
types, explicit enable, saved flags and the Connecting status, retaining the prior
field/modal/CRUD/focus matrix. Both origins serve verified assets and all five deployments are
healthy. Only API/UI roll; both workers, Martin, all 18 configuration tuples, canonical image tags
and the exact 33/32 database metadata/ ledger are preserved. No real owner account/source was
created for acceptance.

## Data Sources Field Hints And Automation

**Deployed 11/17/2026, Helm 171.** Path spans the full form for both types and both New/Edit modes.
Server Path's styled tooltip has two exact lines: **Path in ingest worker container containing** /
**HealthAutoExport-YYYY-MM-DD.json files**. Password joins the existing fixed-width configuration
font; entered text remains at its prior **16px** size. Retention placeholders alone are proportional
italic and read **existing value retained unless provided**, fitting half-width Apple ID and
Password. A scoped real italic face is bundled without changing other text.

Apple ID/Password use Rclone-specific field names, form autocomplete suppression, Password's
`new-password` token and 1 Password/LastPass/Bitwarden ignore hints. Browser extensions can override
these hints; no hidden decoys or focus/read-only tricks are introduced. Stored credentials remain
write-only and blank edits retain them.

The last field is **Enable automated sync (<interval>)**, after Path for Server Path or Trust token
for iCloud. It reuses the Data Sync Automated card's cadence formatter and schedule response,
lowercased. New sources default enabled; Edit loads the stored flag and POST/PATCH send the actual
checked value. Canceling discards a changed checkbox. Once-a-day/twice-a-day labels and disabling
new local/ iCloud sources or enabling an existing source are verified.

All **252 focused Source/Data Sync/formatter tests**, formatting and build pass. Candidate/deployed
Chromium dark/WebKit light verify full-width local/iCloud paths, the two-line tooltip, autofill
attributes, real italic placeholder loading/fit, unchanged entered font size, checkbox
label/order/payload and cancellation at four desktop/iPad sizes, retaining existing
CRUD/check/retry, dimming and focus checks. Browser private APIs are synthetic. Both public origins
serve all verified assets, including the scoped italic font. All five deployments are healthy; only
UI rolls, preserving four other pods, 18 configuration tuples, canonical tags and schema/ minimum
runtime 33/32. Earlier full-suite receipts retain their original scope.

## Data Sources Dialog Polish

**Deployed 11/17/2026, Helm 170.** Data Sources now has an explicit, isolated content-size
exception: empty/one/two-source views have only standard bottom insets, while Add/Edit grows to its
visible fields. The viewport cap retains fixed header/actions and body scrolling. Preferences keeps
its unchanged fixed height, and all other dialog sizing contracts remain unchanged.

The iCloud editor has full-width Path, paired Apple ID/Password, a full-width three-visible-line
Cookies textarea and full-width single-line Trust token. The final control/body and footer actions
have matching **20px** divider insets without reserved blank space. Field help uses the shared
styled cursor-follow tooltip, with no native `title` attributes. Write-only retention, limits and
opaque credential submission are retained.

Delete source uses a transparent nested overlay so the already-dimmed base page does not darken
again. Its exact prompt is **Delete <source-name>? Its connection credentials will be deleted and
its active sync jobs canceled. Imported workouts will be retained.** Name loses 5% of its prior
width and Auto Sync receives it: **31.73% / 32.4% / 19.67% / 16.2%**, with Type/Status/actions
otherwise unchanged.

All **116 focused App/source tests**, production build and formatting pass. Candidate/deployed
Chromium dark/WebKit light checks verify every field tooltip, paired/full-width geometry, actual
three-line textarea content height, equal divider gaps, one-layer dimming, exact copy,
empty/one/two-source and editor heights, viewport scrolling, unchanged Preferences height, and
create/check/fail/retry/delete/ CSRF/focus behavior at desktop/iPad sizes. Browser private APIs are
synthetic. Both public origins serve the verified hashes. All five deployments are healthy; only UI
rolls, preserving four other pods, 18 configuration tuples, canonical tags and schema/minimum
runtime 33/32. Prior full-suite receipts retain their scope.

## Data Sources Column Widths

**Deployed 11/17/2026, Helm 169.** Type, Auto Sync and Status each lose 10% of their prior relative
width, transferred to Name: **33.4% / 32.4% / 18% / 16.2%**, with the fixed actions column retained.
Standard default source names now fit without ellipsis at the reviewed desktop size. Nine source
tests, formatting and build pass; candidate/deployed Chromium dark/WebKit light confirm the
allocation, readable Auto Sync headers, overflow behavior and source workflows at four sizes. Only
UI rolls; four other pods, 18 configuration tuples, schema/minimum runtime 33/32 and canonical tags
remain preserved. Both origins serve the reviewed assets and all five deployments are healthy. The
994-test full-suite receipt retains its original scope.

## Owner Data Sources

**Deployed 11/16/2026, Helm 167-168.** Normal users have **Data Sources** directly below Preferences
in the account menu. The Preferences-style dialog retains compact insets, tall containment, a fixed
header/action footer and a scrolling body. Its unpaged **Sources** table reuses admin Users styling,
sort headers, ellipsis menus and empty feedback, with Name, Type, Auto Sync and Status columns.
Add/Edit shows the conditional typed editor; Delete names the source in a compact confirmation and
preserves imported workouts through the existing tombstone/cancellation API.

Type labels/default names, field limits, monospace fields and styled tooltips match the owner
contract. Type locks after persistence. Apple ID/password/cookies/trust token are never loaded from
stored credentials. Edit placeholders read exactly **the existing value is retained unless a new
value is provided**; empty fields are omitted from PATCH, retaining secrets and optional provider
client identity. Accepted credentials are cleared from draft state. New sources enable Auto Sync;
edits preserve its stored flag. Cancel clears/hides the editor.

Save requests a fresh generation-specific check, waits at most 30 seconds and closes the editor only
on that generation's success. Failures show **Connection check failed** and safe actionable copy. A
persisted new source retries with PATCH, not a duplicate POST. Explicit `checkConnection=true`
rechecks unchanged config; ordinary metadata-only REST updates retain their previous no-check
behavior. Failed checks retain the submitted server configuration, as the source API already
specifies. Session/identity-scoped caches and admission/late-response guards prevent stale work from
restoring cleared or replacement-owner state, even under the same advertised session ID. Portaled
source row menus use the shared dialog-control layer.

The worker supervises an independent check-only serial runner with its own sibling private staging
root. A 25-second operation deadline produces safe terminal failure and ordinary snapshot cleanup;
an active ingest does not occupy this lane. Additive `033_source_check_lane.sql` installs a
restricted versioned claim helper. Source/ schema advance to **33**, minimum runtime stays **32**,
baseline stays **27**, and Goose appends only **33**. The original **0-32** rows/timestamps and
every existing function remain unchanged. This is distinct from the earlier account-access fold
into 002. A complete SHA-256-verified live backup was restored and migrated with the exact deployed
binary under the restricted migration login before live Up through the chart-derived Job. The live
migration and four-image rollout passed.

Verification: **994 UI tests**, production build, formatting, generated and vet checks pass; the Go
suite passes. Native PostgreSQL verifies local/iCloud source lifecycle, explicit rechecks without
resetting Auto Sync, private claim privileges, readiness/overgrant rejection, checks while an ingest
is running, deadline failure, cancellation/lease/generation fencing and snapshot cleanup. Chromium
dark/WebKit light verify candidate/deployed empty/add/edit/fail/retry/delete workflows, exact
placeholders, tooltips, safe error copy, owner CSRF and focus at desktop/iPad sizes, including full
Auto Sync headings and contained horizontal table scrolling. Browser private APIs are synthetic; no
real owner source or Apple session was created/edited/deleted for acceptance. Both public origins
serve the verified UI hashes. All five deployments are healthy; Martin and configuration are
preserved. Helm 168 adds the final principal-aware cache fence without changing API/worker pods or
the 033 database contract. Protected backup, migration, preimage, browser and rollback receipts
remain private.

## Preferences Diagnostics Help

**Deployed 11/16/2026, Helm 166.** The Diagnostics checkbox keeps its ordinary field width while its
explanation spans both grid columns with the normal field hint gap: **Show the matcher review tool
for the focused route instead of aggregate coverage.** All 107 App tests, formatting and build pass.
Candidate/deployed Chromium dark/WebKit light checks verify the text, full-width hint, narrower
clickable frame and keyboard interaction at four desktop/tablet sizes. Both origins serve verified
assets; all five deployments are healthy. Four non-UI pods, 18 configuration tuples, canonical tags
and schema/minimum runtime 32/32 remain preserved.

## Preferences Diagnostics Width

**Deployed 11/16/2026, Helm 165.** Enable coverage diagnostics uses one ordinary settings-grid
column, matching Username and Full name instead of spanning both columns. The label's complete
padded frame remains clickable and keyboard Space toggles its checkbox. Existing responsive grid,
tall dialog and compact spacing remain intact. All 107 App tests, formatting and production build
pass. Candidate and deployed Chromium dark/WebKit light checks compare the three field widths and
exercise frame-edge clicks, keyboard toggling and Save/Cancel at four desktop/tablet sizes. Both
public origins serve the verified assets; all five deployments are healthy. Four non-UI pods, 18
configuration tuples, canonical tags and schema/minimum runtime 32/32 remain preserved.

## Preferences Dialog Height

**Deployed 11/16/2026, Helm 164.** Preferences uses the exact requested
`height: min(64.5rem, calc(100dvh - 1rem))`, retaining shared compact insets and the fixed
header/footer. Production build and formatting pass. Candidate/deployed Chromium dark and WebKit
light verify the computed height at 1440 x 1200, 1440 x 1000, 1024 x 768 and 768 x 1024, including
the tall-screen cap, viewport containment, body scrolling where needed, 20px insets and
Save/Cancel/close/Escape behavior. Browser APIs are synthetic. Both public origins serve the
verified UI asset hashes; all five deployments are healthy. Four other pods, configuration tuples,
canonical tags and schema/minimum runtime 32/32 remain intact. Prior test-suite receipts retain
their original scope.

## Preferences Dialog Spacing

**Deployed 11/16/2026, Helm 163.** User Preferences now reuses `compact-dialog` and its shared
`--dialog-inset`: the header, scrolling body and Cancel/Save footer have the same **20px** insets as
Custom date range and the established confirmation dialogs. Footer button gaps also reuse that
inset; button widths remain unchanged. The redundant **Set how your routes, dates, and profile
appear.** subheading is removed, with the dialog title retained and no dangling description
reference. The fixed header/footer, independently scrolling body, safe-area footer treatment, saved
preferences and content-focus return remain intact.

All 107 App tests, Prettier and the production build pass. Candidate and deployed Chromium
dark/WebKit light checks compare computed Preferences spacing with a real Custom date range dialog
at **1440 x 1000, 1024 x 768 and 768 x 1024**. Header/body padding, footer insets and button gap
match; body scrolling leaves header/actions fixed, content fits horizontally, and
Save/Cancel/close/Escape retain state, CSRF and focus behavior. Review uses synthetic private APIs.
Both public origins serve the verified UI asset hashes. All five deployments are healthy; four other
pods, 18 configuration tuples, canonical tags and schema/minimum runtime 32/32 are preserved.

## Enable User Dialog Copy

**Deployed 11/16/2026, Helm 162**, correcting the first-word typo from Helm 161. The Enable user
confirmation uses the owner's corrected wording, with the selected username interpolated in bold:

> Enable @user? The user will be able to sign in again and automatic sync will resume on schedule.
> Revoked sessions and canceled jobs will not be restored.

All 15 administrator component tests, Prettier and the production build pass. Candidate and deployed
Chromium dark/WebKit light review verifies the exact text, desktop/tablet containment, confirmation
focus and existing command behavior with synthetic private APIs. Both public origins serve the
verified UI assets. Four other pods, all 18 configuration tuples, canonical tags and schema/minimum
runtime 32/32 are preserved; all five deployments remain healthy.

## Shared Error Copy

**Deployed 11/16/2026, Helm 160.** The shared `ErrorSummary` heading now reads **Well, this is a
dead end... 🙁** across sign-in, registration, recovery/reset and Preferences. The accepted shorter
messages are:

- **Sign-in failed. Check your details and try again.**
- **Create account failed. Review the fields and try again.**
- **Request failed. Please try again later.**
- **Choose one of the available page sizes.**
- **Choose how many date ranges to remember (1-5).**

The credential-verified **Your account has been disabled.** detail and existing validation,
safe-error mapping and alert markup remain intact. This is a copy-only UI rollout. All 107 App
tests, Prettier checks and the production build pass. Candidate and deployed assets pass targeted
Chromium dark/WebKit light review of sign-in, disabled-account, recovery and registration summaries
at desktop/tablet sizes, using synthetic API responses. Both public origins serve the verified asset
hashes. Four non-UI pods, all 18 configuration tuples, canonical image tags and schema/minimum
runtime 32/32 are preserved; all five deployments are healthy.

## Admin Account Disable And Enable

**Deployed 11/16/2026, Helm 159.** Accounts / Users now implements **Disable user** and **Enable
user** through the shared compact confirmation composition. Both name the selected username and
focus Cancel first. Requests use administrator CSRF, serialize submission, retain failures in place
and preserve selected identity and focus across refreshes. Deleting accounts cannot be enabled.

Disable atomically denies authentication, revokes cookie/bearer sessions, invalidates outstanding
scheduler admission and cancels queued account jobs or requests cooperative cancellation of running
work. Workers retain their ordinary cleanup/terminalization duties. Workouts, routes, source
configuration/credentials, preferences and valid Coverage remain retained. Enable requires a new
sign-in and resumes normal next-due scheduling without reviving sessions or canceled jobs,
regardless of unused automatic-retry allowance. The UI uses existing API-401 confirmation/redirect
handling, without adding session polling.

Only verified owner credentials disclose suspension. The login summary below Username/Password says
**Your account has been disabled.**; wrong credentials remain generic. Sign-in and suspension
serialize at session issuance.

The owner explicitly requested folding the proposed 033 into `002_account_lifecycle.sql`. The active
sequence remains **001-032**, runtime and minimum **32/32**, baseline **27**, with the exact
**0-32** ledger unchanged. The private guarded upgrade was rehearsed on a complete restored live
backup under `workouts_migration`; helper bodies/ownership/ACLs match fresh source and existing
function definitions, data counts/relations and principal hashes remain unchanged. A truncated
exec-stream backup was rejected before use; the accepted archive matches the completed remote file's
SHA-256 and passes a full read/restore. Recovery evidence and the protected backup remain private.
Ordinary Goose does not replay 002; this is the explicitly approved development-only consolidation.

Verification: Go suite, generated/format/vet checks and UI production build pass; all **985 UI
tests** pass. Native restricted-role cases cover cookie/bearer revocation, authorization/CSRF,
incorrect versus correct disabled credentials, queued cancellation, running ingest/Coverage
cancellation completion, retained data, reactivation without revival, deletion conflict and sign-in
serialization. The native administrator-password regression matrix also passes with its race
injections before the new issuance fence. Candidate and deployed assets pass Chromium dark/WebKit
light review at desktop/iPad-class sizes, using synthetic private API responses. Both public origins
serve the verified asset hashes; all five deployments are healthy. No real owner account was
disabled for acceptance. At this historical checkpoint, full account purge, standalone session
controls, OSM and Operations acceptance remained M10 work. Later checkpoints deliver purge and
session revocation; admin-triggered recovery is dropped in favor of self-service.

## Admin Disabled Actions And Usage Dialog

**11/15/2026, Helm 158:** Delete user remains non-operative and disabled; its danger class no longer
overrides the shared gray disabled treatment. Disabled menu items retain pointer hit-testing and
show the blocked circle-slash cursor, while Radix prevents selection. Shared unavailable
filter/select/input/slider controls use that same cursor. Enabled danger actions retain their red
treatment.

The usage title is **2rem**. Its close button now exactly reuses the Provenance dialog's icon-button
and multiplication-sign glyph, replacing the baseline-offset SVG. Escape, the X and return focus
keep their existing behavior.

**176 focused UI tests**, production build and UI artifact checks pass. Chromium dark and WebKit
light candidate/deployed-assets checks verify gray colors, not-allowed cursor, actual hit-testing
and no-op clicks, shared disabled controls, 32px title, identical Provenance close-button styles and
desktop/iPad containment. Only UI rolls; all five deployments are healthy, four other pods and all
18 configuration tuples are preserved. Source/schema/minimum runtime stays **32/32/32**, both
strict-TLS origins serve reviewed assets and canonical **dev-20261111** tags match pins. Protected
receipts retain the evidence.

## Admin Invitations Dates And Usage

**11/15/2026, Helm 155-157:** Users now uses **80%** of Workout log width and a sortable
**Registered** column between Email and Status, formatted without time in the browser's local time
zone. **View usage** is first for registered users and opens an X-only compact dialog showing local
last login, workout/route counts and latest local workout date. It is an explicitly authorized
bounded projection, not private workout/route/source access or owner-capability issuance.

Invite title and error gaps are equal above/below. Successful sending closes the dialog without a
message. Real Resend rotates the token, grants a fresh full seven-day period and sends email;
normal-style Revoke removes the row, invalidates tokens and permits a later new invitation. Revoke
has no danger styling/divider; registered Delete remains a danger item below a divider, disabled
pending its backend. The placeholder menu note is removed.

The SMTP path already existed; two recent sends failed because Mailpit kept serving a certificate
that expired November 8 despite its renewed Secret. A Mailpit restart loaded the renewed
certificate; verification remained strict and no SMTP/infrastructure setting was weakened or changed
through the app.

Forward migration **032** adds immutable-registration read access, persistent last-login tracking,
narrow invitation updates and the active-admin-fenced usage function. It restores logical
tenant/session scope on success/error, preserves RLS, and exposes no private rows. The ingest phase
writer's literal runtime fence advances to 32; the existing 001-031 history is unchanged.
Source/schema/minimum runtime is **32/32/32**, baseline **27**, ledger **0-32**.

Running work drained before the API/general/Coverage quiet window. A protected
**1,642,617,013-byte** custom-format database backup was created and its TOC/hash verified before
migration. The migration ran under the configured migration role; private-table counts and relation
identities plus principal credential/identity hashes matched afterward. The temporary migration Job
was removed. API, both worker processes and UI rolled at 155; Martin and all 18 app configuration
tuples were preserved. All five deployments are healthy.

Live checks caught an empty-body Resend POST rejected by JSON middleware. Helm **156**
supplies/requires `{}` and changes API/UI only, preserving both workers and Martin. The final real
SMTP flow acknowledged create, resend and re-invite, with durable delivered states, fresh expiry,
old-token revocation and row removal verified; owned verification invitations and sessions were
revoked. Mailpit inbox contents were not read through its separately authenticated UI/API.

Helm **157** is an API-only correction: successful SMTP DATA acknowledgement remains success if QUIT
subsequently fails, or if recording that accepted delivery fails. The latter logs a sanitized
persistence error instead of falsely telling the user that email was unsent. Dedicated
transport/recording regression tests pass; live create/resend/re-invite acknowledges three real SMTP
messages again. Both workers, UI and Martin remain on the same pods at this follow-up.

Verification includes the **980-test UI baseline**, Go suite, native 32 lifecycle/ readiness/privacy
suites and final focused resend/JSON retests. The final focused UI retest disables Node 26's
conflicting experimental Web Storage implementation; this is a harness setting, not a product
change. Chromium dark/WebKit light pass candidate and deployed-assets checks at desktop/iPad sizes,
including midnight localization, exact 1152px desktop width, title/error gaps, usage fields and
normal revoke menus. Actual strict-TLS API usage/privacy and SMTP acknowledgements also pass.
Backup/native/browser/image/deployment receipts remain protected. Full M10 account disable/delete,
administration details and OSM/Operations remain pending.

## Admin Users Review

**11/15/2026, Helm 154:** admin tabs now support shared guarded **1/2/3/4** shortcuts and focus
handoff. Sign out uses scoped compact padding and pale-red danger hover, retains its
label/appearance while pending, and prevents duplicate requests without the previous Signing out
flash.

Accounts / Users reuses Workout log at **60% width** (864px on the reviewed desktop), with its
uppercase heading, right-aligned Invite a user link, sortable headers, 53px rows, shared
hover/truncation help and ellipsis menus. No page-level heading pair, search, pager or separate
Invitations category remains. Old category links resolve to Users. The compact invitation dialog
validates email, has a non-bold prompt and Cancel/Send, and immediately inserts a successful
persisted **Invited** row. Bold status treatments use green Active, yellow Invited and red
disabled/deletion/expiry/revocation states. Lifecycle row commands are visibly unavailable until
their remaining M10 backend work is complete.

The new bounded unpaged directory endpoint combines identity/lifecycle data with unaccepted
invitation metadata in one statement. Registration replaces the invitation without duplicating the
email; expired/revoked invitations are correctly classified. It excludes token/verifier/private data
and fails above its bound rather than truncating. Existing paginated user APIs remain available for
automation.

**978 UI tests**, API/native restricted-role directory/registration/privacy tests,
typecheck/build/CSP/CSS/generated/format checks pass. Chromium dark and WebKit light verify
candidate and deployed assets at desktop/iPad sizes, including exact width, row height, shortcuts
and guards, dialog validation/focus, persistent fixture rows, status colors and stable pending
sign-out. Actual strict-TLS admin directory reads and owner-profile denial also pass; the
verification session was revoked.

Only API/UI roll, preserving three other pods and all 18 configuration tuples. All five deployments
are healthy; schema/minimum runtime stays **31/31**. Both origins serve reviewed assets and
canonical **dev-20261111** tags match pins. Owned native test resources were cleaned and the
rehearsal cluster stopped. Protected browser/source/image/deployment receipts retain the evidence.
Full M10 remains in progress; see [feature status](admin-ui-spec.md#implementation-status).

## Milestone 10 Foundation

**11/15/2026, Helm 153:** first usable admin slice deployed. Existing login routes the reserved
**admin** identity to **/admin**; separate cookies, CSRF/session checks, expiry events and query
clients isolate it from the owner explorer. The four tabs and Stats-style category navigation work
with deep links and retained selection. Initial workflows are a searchable/paginated user identity
directory, invitation sending and sanitized read-only effective configuration. Other categories say
they are planned; M10 is in progress, not complete.

The live bootstrap administrator had a different username. An explicit short-lived bootstrap
adoption Job verified existing credentials, preserved principal ID, password hash and email, revoked
old admin sessions and recorded audit. Only the bootstrap Secret's username changed to **admin**;
its UID/password/email were preserved. A first attempt rejected a projected symlink before any
mutation; the successful execution copied it to a private regular file. After DB adoption, a failed
stdin-file Secret patch was reconciled by verifying the preserved identity and applying a
resource-version-guarded file patch. The owned Job was removed.

Only API/UI image references changed in the subsequent rollout, preserving all 18 post-transition
configuration tuples and the three worker/Coverage/Martin pods. All five deployments are healthy;
schema/minimum runtime remains **31/31** with no new migration. API's bootstrap executable is
updated alongside its runtime; migration/role-provisioning binaries and unrelated images remain
unchanged.

Verification: **974 UI tests**, build/typecheck/CSP/CSS/generated/format checks and native
restricted-role M10, existing account lifecycle and development debug-auth regression suites pass.
Owned native DB/proxy resources were removed and the local rehearsal cluster stopped. Chromium dark
and WebKit light verify candidate and deployed assets at desktop/iPad sizes with synthetic private
APIs. Separately, actual strict-TLS bootstrap login, admin session/directory/config reads, owner
profile denial and verification-session revocation pass. Both public origins serve the reviewed
assets. Protected receipts retain source/image/browser/identity and rollout proofs; no private
identity data is recorded here.

Next: invitation history/resend/revoke and account controls, then durable purge, the OSM
controller/lifecycle and Operations; remaining Settings preferences/access controls follow the
[delivery plan](implementation-plan.md#milestone-10-administration-and-operational-completion). See
[feature status](admin-ui-spec.md#implementation-status) for precise boundaries.

## Milestone 10 Admin UI Decision

**11/15/2026:** accepted a dedicated **/admin** workspace after the account, OSM and operational
task inventory outgrew the original Swagger/CLI-only assumption. The
[admin UI specification](admin-ui-spec.md) now owns detailed requirements and the
[M10 implementation plan](implementation-plan.md#milestone-10-administration-and-operational-completion)
defines delivery and acceptance. This design-only checkpoint preceded the
[foundation rollout](#milestone-10-foundation); Helm 152 was the runtime status when the design was
accepted. It does not claim the remaining M10 work complete.

- Four tabs: **Accounts, OSM Maps, Operations, Settings**. Each uses Stats-style left navigation for
  second-level categories and existing shared UI behavior.
- Reuse the existing login screen with reserved canonical **admin** and the bootstrap
  administrator's current password. Define audited existing-identity transition, independent
  owner/admin sessions and strict private-data denial.
- Accounts includes invitation/user lifecycle, suspension/reactivation, session revocation/recovery
  email and durable cancellation/drain/purge workflows.
- OSM Maps reuses the existing updater and checkpoints; a separate internal controller launches
  approved Kubernetes Jobs under bounded RBAC/template rules.
- Operations includes system tasks, incidents, announcements, audit and recovery. Settings contains
  admin preferences/access and read-only effective configuration; Helm/GitOps/Secrets have no
  competing UI editor or override layer.
- Initial base-map/MapTiler and other Helm installation guidance remains M13. Owner **Data Sources**
  is planned in the normal profile menu and separately scheduled; it grants no administrator access
  to private sources or credentials.

## Placement-Aware Row Menus

**Helm 152** keeps shared row-menu translation at **-1px/5px** below the trigger and uses
**-1px/-5px** when Radix collision handling places it above. Matching top/bottom clearance prevents
the visual shift from clipping the viewport edge. Chromium dark and WebKit light verify both
placements in Summary and Task history, roughly 11px trigger/menu gaps within fractional-pixel
rounding, unchanged horizontal alignment, viewport containment and normal dismissal. Build and
CSS/CSP checks pass; the existing 967-test baseline is not a newly rerun full-suite claim.

Only UI rolls. All five deployments are healthy, four other pods and all 18 configuration tuples are
preserved, both strict-TLS origins serve reviewed assets, and canonical **dev-20261111** tags match
deployed pins. Protected receipts retain the four-placement matrix and build/deployment proofs.

## Smaller Stars And Global Surface Focus Policy

**Helm 151** fixes monthly calendar-award stars at **22px**, recalculating equal top/left/right
margins from each bar's actual width (10px in the current 42px bar). The app-wide keyboard focus
rule now targets native/ARIA controls and intentional interactive row/value targets rather than
every focusable node. Large panel/card, section/content and dialog containers keep real programmatic
focus without a huge outline. The standalone Run detail outline rule is removed, and the global
container/control distinction is documented in the UI style guide.

**246 focused tests**, type/build and CSS/CSP checks pass. Chromium dark and WebKit light verify
exact star geometry, context-menu View detail landing with actual focus/no panel outline, preserved
3px keyboard rings on a child control, and no outlines on unclassified large native/ARIA container
types. This is a focused follow-up to the 967-test full-suite baseline, not a new full-suite claim.

Only UI rolls. All five deployments are healthy, four other pods and all 18 configuration tuples are
unchanged, both strict-TLS origins serve reviewed assets, and canonical **dev-20261111** tags match
deployed pins. API/schema and job/chart data are unchanged. Protected receipts retain geometry/focus
and rollout proofs.

## Stable Job Details And Linked Charts

**Helm 150** prepares fresh authoritative history-menu choices before revealing the popup; stale
cached commands and transient loading menus never appear first. Pending preparation is cancellable
and a completed old read cannot reopen it. Prepared choices remain stable for that opening, with
existing command/CSRF rules.

Run detail retains its accepted full-size content while another target loads, including stale-cache
handoffs. The old card is inert, then updates in place after a fresh complete response. Old
artifacts pause during cross-run handoffs, while same-job poll errors preserve manual-only Logs
behavior. A selection intent lands the rendered detail at its content owner's top plus the panel gap
when its top is not already visible, with native clamping on short content and no poll/tab hijack.

Consistency keeps variable-width Y axes/grid origins, but compensates bar/date tracks to a common
origin. A shared native-scroll coordinator locks every chart's period columns during dragging,
wheel/programmatic and keyboard movement, without per-pixel report state. Grouping resets to the
latest period; hidden sections rejoin the current offset. Maxima titles now use **per workout per
week/month**. Monthly active days alone awards a calendar-perfect month with a gold star using
two-thirds bar width and equal one-sixth top/side margins, including leap/century calendar rules.
Current partial and weekly periods are not awarded.

All **967 UI tests** pass, including prepared-menu, retained-card, shared-scroll, axis-padding and
calendar-award regressions, plus existing artifact polling and request isolation. Type/build,
CSS/CSP and formatting checks pass. Chromium dark and WebKit light measure aligned bar/label X
positions and scroll offsets despite different axis widths, then verify shared drag/scroll, narrow
layouts and 28px stars inside 42px bars with 7px margins. Deferred 20-to-60-to-5-route selections
retain their old panel height until admitted, then land at the expected scroller offset. Menu
preparation is held deliberately to prove no popup appears prematurely.

Only UI rolls. All five deployments are healthy, four other pods and all 18 configuration tuples are
unchanged, both strict-TLS origins serve reviewed assets, and canonical **dev-20261111** tags match
deployed pins. API/schema and workout data are unchanged. Protected receipts retain deferred-load,
alignment/star, continuity/landing and build/deployment proofs.

## Cursor Help, Current Periods And History Actions

**Helm 149** completes three owner refinements. Consistency opts into the shared tooltip's
pointer-following mode: standard initial delay, the Summary hint's **0.65rem** offset, coalesced
position updates, no auto-hide, and immediate context/ hover cleanup. Keyboard focus retains element
anchoring. Summary's existing two-second mode-hint dismissal is unchanged.

The Consistency API resolves range and cutoff from the same request instant, then bounds source
dates and calendar generation to today in the resolved time zone. Current partial periods remain;
future periods do not. The original shared range remains in response metadata, entirely future
ranges return no buckets, and All time cannot bypass the date cutoff for future-dated workouts. No
migration or historical workout rewrite is required.

Task history rows/cards now support direct detail selection and keyboard entry. Right-aligned
ellipsis controls reuse Workout log sizing, offsets and focus rules; table rows measure the same
**53px**. A narrow action column redistributes saved space across the other columns. Menus lazily
query the chosen parent's details and share Run detail's action policy, including
disabled/suppressed retry and deletion rules. Immutable command targets, CSRF, duplicate-command
fencing, cache refresh, and inactive/unmounted navigation guards protect asynchronous transitions.
Menu events cannot activate the enclosing row.

All **960 UI tests** pass, including eleven history-action cases, pointer-follow/ cleanup tests and
the prior scope/scroll suite. Go tests/vet, generated bindings, format/type/build and CSS/CSP checks
pass. Disposable PostgreSQL verifies local-day and month/week boundaries across time zones,
original-range retention, future-only results, and All time future-row exclusion; owned resources
are cleaned afterward. Chromium dark and WebKit light verify actual cursor tracking and persistence,
This year ending at the current week/month, exact row sizing, lazy command reads, correct-job
Cancel/Retry and CSRF, and responsive menu containment with synthetic private APIs. No
actual-account browser E 2 E or new capacity claim is made.

Only API/UI roll. All five deployments are healthy; three other pods and all 18 configuration tuples
are unchanged. Both strict-TLS origins serve reviewed assets, the API binary matches its frozen
build, and canonical **dev-20261111** tags match deployed pins. Source/schema/minimum runtime remain
**31/31/31**, baseline **27**, ledger **0-31**. Protected receipts retain native tests,
pointer/period/row geometry, mutations, frozen builds and rollout proofs.

## Fixed Navigation And Content Scrolling

**Helm 148** bounds the authenticated shell to the viewport. Header/navigation stays in place while
Summary and Data Sync scroll their retained workspaces. Stats independently scrolls its report under
fixed sidebar controls, with a fixed background surface and capped stacked controls on narrow/short
screens. Map follows the available workspace row, retaining its renderer, camera and list behavior.

Scroll surfaces are explicitly owned. RetainedTab remembers active content and sidebar positions
independently; hidden events cannot overwrite them. The shared capture/restore helper retargets
Summary filtering/paging, Stats tables and Data Sync history/artifacts from document coordinates to
their nearest content owner, retaining the standalone window fallback. Partial-page anchor
arithmetic uses the current owner offset, and disconnected owners cannot scroll another context.
Task history bottom padding is **20px**, matching the outer section gap while retaining device
safe-area accommodation.

All **947 UI tests** pass, including new owner-isolation/restoration tests and the existing
pagination, focus and resource-retention suite. Type/build and CSS/CSP checks pass. Chromium dark
and WebKit light exercise real MapLibre/provider styles with synthetic private data: window scroll
remains zero, the header/sidebar bounds stay fixed, content scroll restores across tabs,
Summary/history/Files paging stays anchored, and the Map canvas fills its remaining viewport without
camera changes. Short and narrow layouts remain contained. Measured history bottom spacing is 20px
within native fractional-scroll rounding, equal to its upper panel gap.

Only UI rolls. All five deployments are healthy; four unrelated pods and all 18 configuration tuples
are unchanged. Both strict-TLS origins serve reviewed assets and canonical **dev-20261111** tags
match deployed pins. Protected receipts retain document/content geometry, camera/scroll checks and
build/deployment evidence.

## Tight Scales And Table Messages

**Helm 147** reduces the shared date-slot gap from 16px to **12px**, including
measurement/virtualization arithmetic. Active days keeps its calendar bounds but shows only
**2/4/6** weekly labels/lines and **7/14/21/28** monthly labels/lines; unlabeled top lines at 7/8 or
31 are not drawn.

Other charts choose four equal intervals whose highest non-outlier value reaches **75%-100%** of the
labeled maximum. Coarse steps and the former extra padding no longer inflate headroom. Round
numeric/time steps are preferred only within that bound; finer second/sub-unit labels prevent zero
or duplicate tick text for small values. Outlier screening/caps and exact zero baselines remain
intact. Parameterized tests cover small, large, fractional and boundary peaks across all six
metrics.

The shared centered-table-message token is **1.1rem**, 10% larger than the prior dialog message
font. Road Coverage and New visits loading/empty states inherit it through the shared viewport, and
report/loading-row messages use the same token. This changes typography without changing frozen
table capacity.

**76 focused tests**, type/build, CSS/CSP and formatting checks pass. Chromium dark and WebKit light
verify both period views: exact slot gaps, active-day lines, quarter-position metric lines, normal
peak heights, and shared zero baselines. Actual New visits/report loading states and Road Coverage
message-style probes all compute **17.6px**. The 940-test full-suite baseline is not a new rerun
claim. Only UI rolls: all five services are healthy, four other pods and all 18 configuration tuples
remain unchanged, both strict-TLS origins serve the reviewed assets, and canonical **dev-20261111**
tags match deployed pins. Protected receipts retain the scale/geometry/font matrix and rollout
evidence.

## Consistency Zero Baseline

**Helm 146** corrects a visual defect reported for small weekly Distance bars. The generic
`.tooltip` rule occurred later than the equally specific bar wrapper rule and restored
`inline-flex`. Short bars then participated in a text line box: the prior live renderer reproduces a
**10px** downward shift below the zero line. Scoping the chart wrapper rule under its bar target
restores block layout with higher specificity; sums, values and scale calculations are unchanged.

Chromium dark and WebKit light measure the numeric zero line, target, wrapper and painted fill for
zero, tiny, ordinary, missing and capped values in all seven charts and both period groupings. Every
corrected bottom matches zero within subpixel tolerance. The old failing baseline is retained with
the corrected geometry in protected review storage. Build and CSS/CSP checks pass; this CSS-only fix
uses real-renderer geometry rather than claiming a new component/full-suite run.

Only UI rolls. All five deployments are healthy, four other pods and all 18 configuration tuples are
preserved, both strict-TLS origins serve the reviewed assets, and canonical **dev-20261111** tags
match deployed pins. API/schema and workout data are unchanged.

## Consistency Chart Spacing

**Helm 145** removes the overflow-cap caption and all space reserved for it. Chromium dark and
WebKit light measure the chart-to-panel bottom inset against the actual panel padding, matching the
side padding in every section. The tooltip separator becomes one heavy dash with a
regular/nonbreaking space pair on each side; raw accessible text verifies that spacing rather than
collapsed rendering. Top corners become **3px**, and the gradient starts at **70%** opacity, ending
at 100%. Existing colors, caps, latest-period defaults, dragging and keyboard exploration remain
intact.

**14 focused tests**, type/build and CSS/CSP checks pass. Both browser/theme suites verify geometry,
separator text, computed gradient/radius and existing timeline behavior, including narrow
containment. The 940-test full-suite baseline is not a new rerun claim. Only UI rolls; all five
deployments are healthy, four other pods and all 18 configuration tuples are preserved, both
strict-TLS origins serve the reviewed assets, and canonical **dev-20261111** tags match deployed
pins. Protected receipts retain computed styles, insets and build/deployment proofs.

## Consistency Chart Refinements

**Helm 144** implements the nine owner-requested chart refinements. Panel-title dividers are removed
and disclosure markers enlarged. Bars use **#bc 067 a**, rounded top corners and a 75%-to-100%
bottom/top opacity gradient; overflow caps use **#d 70 d 0 d**. Week/month bars share a common
measured date-label slot and width. Weekly labels are unpadded **M/D/YY**; tooltip dates expand to
unpadded four-digit years or full month names, separated from values by the requested heavy rule.

Every chart initializes at its latest period and resets to the right edge when accepted grouping
changes. Font/viewport measurements finish before releasing initial placement, including sections
opened after being hidden. Later tab/report returns preserve manual panning. Native scrollbars are
hidden in both styling families; a hand cursor and captured pointer drag scroll the timeline without
selecting text or revealing stale help. Cancellation/blur releases the gesture; touch retains
vertical scrolling/pinch zoom and keyboard Home/End/arrows remain.

**75 focused tests** pass, including new latest-position, grouping-reset, drag/blur and retained-pan
regressions. Type/build, CSS/CSP and formatting checks pass. The prior 940-test full-suite baseline
is not a new rerun claim. Candidate Chromium dark and WebKit light verify all seven latest-position
defaults, equal 42px week/month bars, no native scrollbar gutters, exact colors/gradient/radii,
hover text, drag behavior, scroll retention, overflow caps and narrow containment.

Only UI rolls. All five deployments are healthy; four other pods and all 18 configuration tuples are
unchanged. Both strict-TLS origins serve reviewed assets and canonical **dev-20261111** tags match
deployed pins. API/schema and workout data are unchanged; detailed browser/style/geometry and
image/deploy receipts remain in protected review storage.

## Consistency Report

**Helm 142** implements the post-M9 Consistency report and API. **Helm 143** keeps
browser/modifier/composition ownership in the period controls. Consistency is first/default above
New Coverage, with Week/Month grouping, guarded W/M shortcuts, seven open-by-default disclosure
panels and the shared open/close-all link style. New Coverage retains M/Y, its state, paging and Map
handoffs, and prepares a Coverage scope only when explicitly selected.

The seven charts show active days, duration/distance/calorie totals and their per-workout maxima.
Sections share Summary's maximum content width and Data Sync panel composition; chart height follows
the responsive Range totals card token. Fixed day axes and four nonzero metric ticks use Workout log
formatting/units. Robust typical-value scales show extreme overflow as red caps while keeping full
tooltip values. Chronological date labels, native horizontal scrolling, bounded bar windows and
roving keyboard exploration preserve long timelines without DOM growth proportional to the full
archive. Hidden tabs/reports pause reads/help; scope fences, compatible continuity and Retry retain
existing privacy/UX rules.

`GET /api/stats/consistency` uses one repeatable-read owner snapshot for exact aggregates and
zero-filled local-date calendar buckets. Partial edges are range filtered before grouping; active
days deduplicate same-date workouts. Missing metrics are unavailable, empty totals zero, and undated
All time workouts are reported separately. It does not create map/Coverage capabilities or change
schema. Extreme response ranges receive bounded 422 errors rather than truncation.

Verification includes **940 passing UI tests**, Go tests/vet, generated bindings, type/build,
CSS/CSP and formatting checks. Fresh disposable PostgreSQL tests prove exact sums/maxima,
weekly/monthly boundaries, preferred weekday, DST-local dates, partial/empty buckets, missing units,
undated-workout treatment, owner isolation and response limits. The owned database/proxy were
removed and the cluster stopped. Final keyboard refinements pass **39 targeted tests** against that
full-suite baseline. Candidate Chromium dark/WebKit light review verifies seven 1440px panels and
204px chart viewports against 136px Summary cards, required ticks, bar widths, red caps, delayed
help, final-period scrolling, report/tab retention, preferred units and narrow containment using
synthetic private APIs. No actual-account E 2 E or new capacity-certification claim is made.

All five deployments are healthy. The initial release rolls only API/UI and preserves three
unrelated pods; the keyboard follow-up rolls only UI and preserves four. All 18 configuration tuples
stay unchanged. Both strict-TLS origins serve reviewed assets; the API binary matches its frozen
build; canonical **dev-20261111** tags match deployed pins with no review aliases. Source/schema/
minimum runtime remain **31/31/31**, baseline **27**, ledger **0-31**. Protected receipts retain
native tests, browser geometry, frozen builds and rollout proofs.

## Map Text And Symbol Priority

**Helm 141** updates the shared style-transform/live-reconciliation policy after owner review:
provider geometry, background paths, focused paths, directional markers, provider text/symbols,
endpoints, then the temporary blink (bottom-to-top). Directions now directly follow focused
geometry; existing provider symbol order, label styling/visibility, path/marker opacity and
endpoint/blink priority remain intact. Reconciliation remains a no-op for an already-correct stack.

All **308 focused map tests** pass, including the revised diagnostic-transition and shared ordering
expectations. Type/build, Map CSS and CSP checks pass. Chromium dark and WebKit light use real
MapLibre/provider styles with synthetic private data to verify all three configured families,
Routes, focused production Coverage, diagnostics, style reload, Space, endpoint order and topmost
blink. Each browser records nine layer snapshots; camera state remains unchanged across style/mode
transitions and narrow containment still passes. This does not claim actual-account browser E 2 E or
a new full UI-suite run.

Only UI rolls. All five deployments are healthy; four other pods and all 18 configuration tuples are
preserved. Both strict-TLS origins serve the reviewed assets and canonical **dev-20261111** tags
match deployed pins. API/schema and workout data are unchanged. Detailed renderer snapshots,
source/image proofs and deployment receipts remain in protected review storage.

## Disabled Dropdowns And Row Menu Refinements

**Helm 139** first moves the Workout log ellipsis popup down 3px, preserving keyboard
dismissal/focus return and viewport collision handling. **Helm 140** adds another 2px down and 1px
left: total translation is 5px down/1px left, with corresponding edge clearance. Chromium dark and
WebKit light verify both ordinary and above-trigger placement, including the exact horizontal shift.

Helm 140 also shares disabled-chevron colors across range, account, preference and native-select
dropdown styles. Native, ARIA and headless-widget disabled states mute their indicators and use a
default cursor; enabled colors restore unchanged. All six numeric Workout log filters now mute their
minimum/maximum slider labels alongside the existing disabled controls and current value. Both
browser/theme checks exercise disable/enable/disable, the three real dropdown trigger families, and
native select styling. Type/build, CSS/CSP, formatting and asset checks pass. No new full-suite run
is claimed for these focused visual refinements.

Both releases roll only UI. All five deployments are healthy, four other pods and all 18
configuration tuples are preserved, and both strict-TLS origins serve the reviewed assets. Canonical
**dev-20261111** tags match deployed pins. Protected receipts retain the state-color matrix, exact
menu geometry and deployment proofs.

## Range Totals Refresh Fade

**Current: Helm 138**, after owner clarification. Range totals starts at **30% opacity** and reaches
full opacity over **500 ms** using `steps(10, end)`: one seven-percentage-point increase every **50
ms**. Chromium dark and WebKit light verify the declared duration/step function and quantized,
monotonic intermediate frame samples on a real tab return with a controlled synthetic Summary
response. Reduced motion still sets duration to zero. Build, CSS/CSP and deployed-asset checks pass;
this is a UI-only rollout with all five services healthy, four other pods and all 18 configuration
tuples preserved, and canonical tags matching pins.

Initially deployed **11/12/2026 at Helm 137** after owner review of the existing Summary refresh
effect. Its former 120 ms transition from 58% opacity becomes **360 ms with ease-in-out timing from
88% opacity**, so the cards begin only slightly dimmed and settle more gently. The opacity state is
scoped to the aggregate grid. Existing refresh ownership, retained-tab behavior and interactions are
unchanged, and the reduced-motion preference makes the transition immediate.

Chromium dark and WebKit light verify an actual Data Sync-to-Summary return with a held synthetic
Summary response: busy opacity settles at 88%, response release produces continuous monotonically
increasing intermediate opacity samples, and the final opacity is 100%. Both browsers report a 0.36
s ease-in-out transition and 0 s duration after enabling reduced motion. Build, CSS/CSP and
deployed-asset checks pass. This CSS-only follow-up does not rerun or claim a new full component
suite.

Only UI rolls. All five deployments are healthy; four unrelated pods and all 18 configuration tuples
are preserved. Both strict-TLS origins serve the reviewed assets and canonical **dev-20261111** tags
match deployed pins. Protected receipts retain timing and frame samples; API/schema and workout data
are unchanged.

## Workout Log Popup Link Hit Areas

Deployed **11/12/2026 at Helm 135** after owner review. All/None and Enable/Disable buttons now have
a **3rem by 1rem** click target with right-aligned text on the title's unchanged baseline. Their
tooltip wrappers use block layout and match the button bounds exactly, removing the inherited
help-cursor area around them.

**Helm 136** removes the separate Clear all filters hover-underline rule. Candidate Chromium dark
and WebKit light verify no decoration, a pointer cursor, successful clearing and the unchanged
disabled state. Build, CSS/CSP and deployed-asset checks pass; this follow-up is CSS-only and
preserves all other rollout settings.

Prior live browser measurements show a 21px tooltip wrapper around the old 17px button, with a help
cursor above/below its clickable area. Corrected Chromium dark and WebKit light measure **48px by
16px** for each button and both wrappers. Text position and baseline offsets match the prior UI for
every label. Edge hit tests reach the button with a pointer cursor, surrounding points do not use
the help cursor, and hover-leave dismissal remains intact. Production build and CSS/CSP checks pass.
This CSS-only change uses real-browser geometry verification; the prior 128 focused tests and
historical 926-test full-suite baseline are not new rerun claims.

Only UI rolls. All five deployments are healthy; four unrelated pods and all 18 configuration tuples
remain unchanged. Both strict-TLS origins serve the reviewed assets, and canonical **dev-20261111**
tags match deployed pins. Protected review receipts retain prior and corrected geometry for all four
labels in both themes.

## Workout Log Popup And Link Hover Refinements

Deployed **11/12/2026**, following owner review:

- **Helm 133** moves each Workout log column popup 0.7rem down/right, makes weekday and equal-width
  workout-type checkbox columns at least 16rem wide, and presents inclusive comparisons using the
  single-character mathematical symbols. The native HTML range input retains its
  keyboard/touch/snapping behavior while CSS gives it an unfilled neutral track and a rounded
  rectangular handle.
- **Helm 134** removes underlining from the All/None and Enable/Disable links and corrects their
  sticky help. Popup autofocus no longer counts as mouse-independent keyboard intent. Pointer exit
  dismisses the help even when the button keeps focus; a genuine keyboard-only focus still provides
  help. Other tooltip surfaces keep their existing default focus/hover-overlap behavior.
- **128 focused tests** pass across Summary, column filters and shared tooltips. The new
  autofocus/hover regression fails on the prior behavior and passes after correction, including both
  link labels and retained keyboard focus. The existing 926-test full-suite baseline is historical,
  not a newly rerun full-suite claim. Production build, CSS/CSP, type/format and documentation
  checks pass.
- Candidate Chromium dark and WebKit light verify exact popup translation, equal minimum-width
  columns, native slider keyboard behavior with no filled-progress styling, and all four link
  hover/leave cases without an intervening click. Full, partial and zero-result table capacity,
  explicit Apply/Cancel, failures/retry and narrow containment continue to pass with synthetic
  private APIs.

Both rollouts change only UI. All five deployments are healthy; four unrelated pods and all 18
configuration tuples are preserved. Canonical **dev-20261111** tags match deployed pins, both
strict-TLS origins serve reviewed assets, and application schema/minimum runtime remain **31/31**
with no API or data changes. Detailed browser, image-publication and deployment receipts remain in
protected review storage.

## Workout Log Table Height Correction

Owner review identified excess blank space below a full 25-row Workout log page. The hidden
measurement cell's padding rule had equal specificity to a later generic table-cell rule, so the
cascade measured **69px** per row instead of the real **53px**. Twenty-five slots consequently
reserved **400px** of excess height. The correction scopes measurement padding under
`.workout-table`, retaining the normal action-cell padding and existing frozen-capacity behavior.

Chromium reproduces the old mismatch. Corrected Chromium dark and WebKit light verify matching 53px
sample/actual rows and a **1374px** frame around the **1371px** natural table (borders/last-row
allowance only). Full, partial and zero-result filtering retains that correctly sized frame; the
existing interaction suite also passes in both themes and narrow layouts. Production build, CSS/CSP
and documentation checks pass. The existing 926-test UI baseline is retained; this CSS-only
follow-up uses real-browser geometry checks rather than rerunning unrelated component tests.

Deployed **11/12/2026 at Helm 132**, rolling only UI. All five deployments are healthy; the four
other pods and all 18 configuration tuples are unchanged. Both strict-TLS origins serve the reviewed
assets, and canonical **dev-20261111** tags match deployed pins. No API, schema or workout-data
changes are required. Protected review receipts retain the failing baseline and corrected geometry
measurements.

## Workout Log Column Filters

Implemented and deployed **11/12/2026** as a post-M9 Summary extension.

- All eight Workout log columns have long-press filters, sharing the Map type picker's 500 ms
  duration and transactional Apply/Cancel composition. Only one popup owns focus; Space/Arrow Down
  opens it, while click/Enter retains sorting. Outside/Escape/tab exit discards drafts, including
  superseded-popup focus races.
- Weekday choices follow First weekday. Alphabetical type choices come from the complete unfiltered
  range and use at most eight rows per column. Numeric filters have the specified operator order,
  preferred units, snap intervals, caps and 20rem desktop slider area. Enable/Disable remains a
  draft until Apply.
- API filters intersect under account RLS before count/sort/pagination, with bound parameters and
  strict input validation. Unfiltered type choices, maxima and count remain available independently
  of the current filter/page. Exact pace seconds-per-km/mi comparisons cross-multiply before
  division; native tests prove equal boundaries for all four operators in both unit systems.
- Applied filters have themed blue Font Awesome indicators. Clear all filters replaces the redundant
  heading count and preserves sort. Paging shows filtered sessions; Range totals remains range-wide.
  Compatible updates retain rows at full opacity, freeze the unfiltered table capacity and fence old
  actions. Empty results retain headers, centered feedback and pager placement; errors retain
  compatible rows read-only with Retry. Narrow controls reuse the existing cards.
- Breakdown rows now use the same subtle themed hover mixture as Workout log rows.

Verification: **926 UI tests** pass; the final focused Summary/filter suite has **112 passing
tests**. Go tests, vet, generated bindings, formatting, CSS/CSP, type/build and documentation checks
pass. A fresh disposable PostgreSQL schema verifies owner reads, every column, combined/empty
filters, exact comparisons and unfiltered metadata. Candidate Chromium dark and WebKit light
exercise desktop and narrow layouts with synthetic private APIs, held responses and real browser
focus/layout behavior. These checks do not claim actual-account browser E 2 E or capacity
certification. The owned test database/proxy were removed and the native cluster stopped afterward.

**Helm 130** introduced the feature; **Helm 131** adds exact displayed-unit pace boundaries. Both
roll only API/UI. All five deployments are healthy, the other three pods and all **18 configuration
tuples** are preserved, the deployed API binary matches the reviewed build, and both strict-TLS
origins serve the reviewed assets. Canonical **dev-20261111** tags match deployed pins, with no
review aliases. Application source/schema/minimum runtime remain **31/31/31**, baseline **27**,
ledger **0-31**; no migration or historical workout rewrite is needed. Detailed
browser/build/publication/deployment receipts remain in protected review storage.

## Milestone 9 Closeout

**Complete and accepted 11/12/2026**, following owner review of Stats/New Coverage and the
navigation/UX follow-ups. The owner confirmed that tab switching and the New visits date/name
handoff to Map are quick and practical, and requested M9 closure. The
[README milestone table](../README.md#development-progress) now marks Milestone 9 complete. M10
administration/operational completion is next planned.

### Accepted Scope

- Stats sits between Map and Data Sync, with the shared date picker and an extensible Reports
  sidebar. New Coverage supports monthly/yearly grouping, inclusive partial/zero buckets, sorting
  and preference-sized paging.
- First-ever and past-year return counts use all eligible canonical visit history, named-identity
  deduplication and calendar-year anniversary rules, including leap-day boundaries. Nonzero counts
  agree with their complete visit details.
- Searchable New visits dialogs show qualifying/predecessor dates and first-visit n/a correctly.
  Name and in-range date actions focus the intended Map entity or workout without changing the
  shared range; out-of-range predecessors stay plain text. Returning preserves
  report/grouping/page/sort and applicable dialog state.
- Owned, expiring scopes, account isolation, stale/late response fences and bounded renewal preserve
  private data and action validity across context changes.
- Retained tab workspaces, guarded application shortcuts, Tab-only focus, steady pagination/dialogs,
  Map camera/source reuse and Preferences content-focus return make repeated Stats/dialog/Map
  journeys practical. Related Summary hover and modifier refinements have also completed owner
  review.

### Verification And Deployment

The [initial implementation](#stats-and-new-coverage-initial-implementation) and
[Stats review](#stats-review-navigation-and-refresh) retain the native PostgreSQL, API,
catalog/readiness and independent actual-backup-restore evidence: anniversary and history
boundaries, deduplication, count/detail/workout-target parity, foreign/stale scopes and the
394-query oracle across two ranges. Their original test counts, timings and deployment revisions
remain historical checkpoints.

The accepted [UI follow-up](#standalone-modifier-hover) has **907 passing UI tests**, successful
type/build/CSS/CSP/format checks and candidate/deployed Chromium dark and WebKit light checks. The
[retained workspace record](#retained-tab-workspaces) adds six-return, 500-synthetic-workout
comparisons and verifies renderer/source/ camera reuse, paused inactive polling, active-content
focus and session cleanup. These scoped measurements support the accepted interactive workflow; they
do not replace M12 typical/stress/large-history or mixed-workload capacity benchmarks.

Acceptance is at **Helm 129**, with all five deployments healthy and reviewed assets verified on
both strict-TLS origins. Canonical **dev-20261111** tags match the deployed pins. Application
source/schema/minimum runtime remain **31/31/31**, baseline **27**, ledger **0-31**. This closeout
records acceptance of deployed work; it requires no application, database or deployment change.

M10 administration, the full M11 tablet-device/accessibility matrix, M12 release
verification/capacity work, M13 public publication and M14 production hardening remain planned under
their existing scopes. Future reports/charts remain extensions of the registry rather than missing
M9 acceptance work.

## Stats Milestone Plan Update (11/5/2026)

The owner inserted **Stats And New Coverage** as the new **Milestone 9**. The previous
administration/operations, tablet UI/UX and MVP verification are now **M10, M11 and M12**;
production hardening is **M14** after the subsequent M13 GitHub publication insertion below.
Historical acceptance dates/results stay unchanged; milestone references use the current sequence.
In particular, capacity benchmarking belongs to M12, not the new Stats milestone or M10
administration.

The [milestone list](../README.md#development-progress),
[implementation plan](implementation-plan.md#milestone-9-stats-and-new-coverage),
[product brief](product-brief.md#statistics-and-trends),
[functional specification](functional-spec.md#feature-explore-stats-and-new-coverage) and
[technical specification](architecture.md#coverage-and-reporting) record the feature. Stats sits
between Map and Data Sync, with the shared date picker above an extensible Reports sidebar and
parent-owned report selection. New Coverage is the initial monthly/yearly report, counting named
canonical identities with all-history first/predecessor evaluation before range filtering. Past-year
counts include first-ever visits and returns strictly after a calendar-year anniversary; first-ever
Previous visit shows grayed-out **n/a**, matching unavailable Summary Distance. Whole-cell nonzero
actions open compact, searchable visit-detail dialogs with true qualifying event dates.

This is a documentation/planning update. Stats implementation and verification remain future work;
the current deployed application remains Helm 80.

## GitHub Publication Plan Update (11/5/2026)

The owner inserted **GitHub Project Publication** as **Milestone 13**, moving production
deployment/scaling/security from 13 to **14**. M9-M12 retain their Stats, administration, tablet and
verification assignments. The
[milestone plan](implementation-plan.md#milestone-14-github-project-publication),
[product brief](product-brief.md#product-direction),
[functional contract](functional-spec.md#feature-install-and-use-the-public-release) and
[technical design](implementation-plan.md#milestone-14-github-project-publication) record the public
installation path.

M13 prepares VERSION 1.0.0 and an initial public GitHub Release; explicitly uses **GitHub Actions**
for tests, OCI image builds/GHCR publishing, chart publication and GitHub Pages deployment; adds
real README badges; and publishes Docusaurus Markdown/MDX administrator/user documentation. One Helm
package is distributed through both a legacy HTTPS chart repository and GHCR OCI, with public stable
image defaults and an optional standard standalone PostgreSQL dependency plus tested BYO mode.
PostGIS/collation compatibility, dependency/migration startup ordering, durable data/credentials and
independent public installs are acceptance requirements. Owner production deployment and measured
hardening remain M14.

This is planned work: VERSION and runtime/chart/workflow files are not changed by this documentation
update, and Helm 80 remains the current deployed application.

## Standalone Modifier Hover

Helm **129** removes anticipatory Alt/Command dismissal from Summary previews. Pressing or releasing
Alt, Command/Meta or Ctrl alone now preserves a hovered card. Actual focus/visibility loss,
window-focus restoration and live pointer boundary reconciliation continue to dismiss obsolete
previews; missing-leave, cached-enter and lost-Shift-keyup recovery remain intact. Modified Tab is
still not treated as fresh card keyboard-navigation intent.

All **907 UI tests**, type/build/CSS/CSP, formatting and documentation checks pass. Candidate and
deployed Chromium dark/WebKit light checks verify modifier-only hover preservation, actual
focus-loss dismissal, Shift interaction, single ownership and the three lost-event recovery cases.
Both origins serve reviewed assets; all five deployments are healthy. Only UI changes under
canonical **dev-20261111**; four unrelated pods and all 18 configuration tuples remain unchanged.

## Aggregate Window Restore Recovery

Helm **128** corrects a stale mouse preview after OS app switching. A controlled browser regression
reproduces the Helm-127 failure by suppressing card leave events and moving onto a real Workout log
row: row hover activates while the old preview remains open. Explicit blur/visibility tests alone
did not exercise that missing-boundary-event path.

While a mouse preview is open, capture-phase document pointer/mouse movement now checks the actual
original/Shift-expanded bounds and observed Shift state. Moving elsewhere closes the obsolete
preview even if leave or Shift keyup was lost, including a cached restore-enter event. Alt/Meta
initiation and window-focus return dismiss old ownership without consuming OS shortcuts; modified
Tab no longer resets the restored-focus guard. Genuine keyboard-only previews keep their focus-based
behavior, and the single-owner, Shift-click and contrast contracts remain intact.

All **906 UI tests**, type/build/CSS/CSP, formatting and documentation checks pass. Candidate and
deployed Chromium dark/WebKit light checks repeat the original interaction suite plus missing-leave,
cached-enter, lost-keyup, actual Workout log hover and OS-modifier/focus-return regressions. These
use synthetic private data and deliberate event-loss simulation, not desktop OS automation. Both
origins serve reviewed assets and all five deployments are healthy. Only UI changes under canonical
**dev-20261111**; four unrelated pods and all 18 configuration tuples remain unchanged.

## Shift-Held Aggregate Previews

Helm **127** deploys Summary's extended Range totals/averages card interaction. Ordinary hover still
closes at the original button boundary. While Shift is held, the visible breakdown extends that
boundary; rows receive a subtle theme-aware gray hover background. Clicking a row or expanded
padding delegates to the same totals/averages toggle exactly once and retains the original button's
focus. Releasing Shift after using the expanded area closes it when the pointer is outside the
original card; release over the original card restores normal hover. Keyboard-only Shift+Tab retains
the existing one-stop-per-card navigation.

One grid-local owner arbitrates keyboard focus and mouse hover, without rerendering the Workout log
for preview changes. Superseded blur cannot close a newer owner. Window blur, hidden document,
outside focus, Escape, resize and retained-tab exit clear the preview, held modifier and pending
hints. Restored button focus alone cannot reopen a window-dismissed preview; fresh pointer/Tab
intent can.

All **898 UI tests**, type/build/CSS/CSP, formatting and documentation checks pass. Candidate and
deployed Chromium dark/WebKit light checks cover all four cards, original/expanded bounds,
row/padding clicks, mixed mouse/keyboard ownership, focus/visibility loss, retained tab return and
narrow keyboard scrolling. The browser fixture uses synthetic private data; headless window
switching uses an explicit blur signal when the platform supplies none. Measured hover contrast is
at least **10.29:1** for type labels and **5.26:1** for muted values across both themes. Both
origins serve reviewed assets, all five deployments are healthy, and four unrelated pods plus all 18
configuration tuples remain unchanged. The UI uses the existing canonical **dev-20261111** tag.

## Retained Tab Workspaces

Helm **126** deploys the UI-only retained-workspace follow-up. Previously the Shell's conditional
tab tree unmounted each old page: leaving Map disposed its MapLibre renderer, canvas, workers,
sources and loaded resources, so each return created another renderer and capability despite
retaining selected view state.

Visited tabs now remain mounted within the session-keyed frame; unvisited tabs stay lazy. Inactive
trees are hidden/inert and avoid unrelated reconciliation. Map keeps the same renderer, canvas,
focused source, camera and valid caches; the dense route list is reused, and unchanged dimensions no
longer invoke MapLibre resize's buffer reallocation/camera events. Inactive application polling,
provider fallback retries, Space handling, hover and blink work pause. Reveal handles real resizing
and capability expiry, while unchanged background validation does not replace sources or refetch
points/tiles. Date/time-zone and deletion boundaries fence obsolete private pixels; late requests
cannot restore them. Explicit target navigation, readiness fallback, active-content/Preferences
focus and the diagnostic entry contract remain covered. Signout/session or identity replacement
disposes all retained workspaces and the renderer.

An identical synthetic **500-workout** fixture with real MapLibre/provider styles measures six
returns per engine through Stats, Summary and Data Sync. Candidate median return times improve from
**2679 to 571 ms** in Chromium dark (**79%**) and **2273 to 1125 ms** in WebKit light (**51%**).
These are controlled headless-browser measurements, not actual-account end-to-end latency or
capacity certification. Identity/source/camera checks verify reuse rather than relying on timing
alone.

All **885 UI tests**, type/build/CSS/CSP, formatting and documentation checks pass. Candidate and
deployed Chromium dark/WebKit light checks verify retained tab DOM, renderer/source identity, cached
geometry/tiles, paused polling, resize/reveal, Stats grouping/page preservation, Preferences/Space
focus, narrow containment and signout cleanup. Both origins serve the reviewed assets; all five
deployments are healthy. Only the UI image changes under canonical **dev-20261111**; four unrelated
pods and all 18 configuration tuples remain unchanged.

## Map Layer Presentation And Preferences Focus

Helm **123** rebuilds API, shared worker, UI and OSM operator images from the reviewed source using
the requested **dev-20261111** tag. Helm **124** publishes the Preferences focus follow-up under
that same canonical tag and rolls only UI; the rebuilt API/worker/OSM references and Martin remain
intact. All five deployments are healthy, both origins serve the reviewed assets, and all 18
configuration tuples are preserved. Application schema/minimum runtime remain 31/31 with the
retained migration ledger; no migration replay or OSM rebuild is part of this release.

Normal path lines and stationary dots use **90% per-layer opacity** in Routes, production Coverage
and Diagnostic states. The shared presentation policy orders provider geometry, background paths,
focused paths, existing provider symbols, direction arrows and endpoints, then the temporary white
selection blink. Road names/shields retain full paint opacity; the blink remains a full-strength
100%/0% attention exception. Invisible diagnostic hit targets remain invisible. Style
transformations and private-layer recreation share the same ordering; ordinary camera frames do not
reorder already-correct layers. The functional specification's
[layer table](functional-spec.md#map-layer-stack-and-opacity) records applicable modes, states and
opacity.

Changing the diagnostic preference in an existing focused Coverage visit now transitions directly
to/from diagnostic review without refitting or losing the mode, including Stats-origin visits. Every
Preferences close path returns focus to the active tab's content area; Map uses its canvas through
the existing readiness handoff. The handoff runs after modal close-focus handling, so Space controls
the map instead of reopening the profile menu.

All **877 UI tests**, type/build/CSS/CSP, formatting and documentation checks pass. The full Go
suite, vet, generated-source, version and UI-artifact checks also pass for the all-image rebuild.
Candidate and deployed Chromium dark and WebKit light checks use synthetic private API data with
real MapLibre/provider styles across all three families, style reloads, Space visibility, diagnostic
transitions, camera retention and mobile containment. They exercise Save, Cancel, close button,
Escape and outside dismissal on all four tabs, including immediate Space behavior on the Map canvas.
Harbor cleanup removes **15 non-current artifacts** from exactly the four application repositories,
preserving the four current images and their attached metadata; only dev-20261111 tags remain.

## Search Dialog Arrow Paging

Helm **122** deploys the UI-only paging exception for searchable modal tables. Left/Right and
shifted five-page arrows target the active dialog when its search field is displayed but unfocused.
Focused text entry/native editing widgets keep their arrow keys. The exception bypasses only the
visible-field paging gate; modal/background ownership, unavailable/busy clamps, modifier/IME guards
and the separate number/letter visibility rule remain intact. Arrow paging does not activate
focus-ring mode; Tab/Shift+Tab still owns that transition.

All **865 UI tests**, type/build/CSS/CSP, formatting and documentation checks pass. Chromium dark
and WebKit light candidate/deployed checks exercise Road Coverage and New visits paging from
headers/pagers/checkboxes with visible unfocused search, native caret/selection arrows with focused
search, five-page clamps, held-response extra-press fencing, background pager protection, other
shortcut suppression and Tab-only ring behavior. Four unrelated pods and all 18 configuration tuples
are preserved; both origins serve reviewed assets and all five deployments are healthy.

## Tab-Only Focus Navigation

Helm **121** deploys the UI-only focus-modality refinement. Only Tab/Shift+Tab enters
keyboard-navigation highlighting. The shared shortcut dispatcher no longer activates ring mode, and
the modality tracker ignores arrows/Home/End and other non-Tab commands. Commands preserve an
already-active Tab mode; pointer use exits it. Content landmarks and Map canvas handoffs retain
actual focus but never draw a large-area outline. Smaller controls, including Files headings, retain
normal focus rings only when the Tab-initiated mode is active. Existing paging/focus/ scroll
ownership and shortcut behavior remain intact.

All **865 UI tests**, type/build/CSS/CSP, formatting and documentation checks pass. Chromium dark
and WebKit light candidate/deployed checks verify number/Map/group shortcuts without ring
activation, Files single/five-page arrows in pointer mode, normal Files/header focus after Tab,
prior-mode persistence during shortcuts, pointer reset, and outline-free large content/canvas
targets even in Tab mode. The style guide and functional spec record the generic rule. Four
unrelated pods and all 18 configuration tuples are preserved; both origins serve reviewed assets and
all five deployments are healthy.

## Application Shortcuts And Preserved Map Viewport

Helm **120** deploys a shared document-level keyboard router for invisible application-tab,
table-page, Map mode/focused-fit and Stats grouping commands. The functional specification owns the
key map. Displayed text-entry surfaces block the commands even when unfocused; native widgets, menu
typeahead, modals, modifiers and IME composition retain ownership. Pager routing chooses exactly one
deepest/remembered/primary region and reuses the button path's clamp and pending fences. Tab
navigation hands focus to programmatic content landmarks or the ready Map canvas without adding
sequential stops or visual shortcut hints.

Routes/Coverage switches now preserve center, zoom, bearing and pitch, including when a workout is
focused. Mode changes and diagnostic-result arrival no longer create fit requests. Explicit route
clicks, fit controls and focused-only `F` retain their current-mode bounds semantics. This
supersedes the historical mode-transition auto-fit checkpoint below; initial entry/range fits retain
their feature contracts.

All **864 UI tests**, type/build/CSS/CSP, formatting and documentation checks pass. Native Chromium
dark and WebKit light candidate/deployed checks exercise the requested keys, focus from ordinary
controls, tabbing, editing/caret safety, visible unfocused search/date fields, modal/menu guards,
page clamping/busy fences and independent Task history/Files/Events ownership. Actual MapLibre
camera getters confirm unchanged custom pan/zoom state across both mode transitions; unit tests
distinguish focused raw/Coverage bounds from aggregate selection bounds. No shortcut legends or
label changes are rendered. Four unrelated pods and all 18 configuration tuples are preserved; both
origins serve reviewed assets and all five deployments are healthy.

## Centered Empty States And Search Continuity

Helm **119** deploys `DialogTableViewport`, separating reserved height from data rows. Road Coverage
and New visits show accepted zero-result messages in a slightly larger, centered viewport layer
below the header; their actual result bodies contain no rows. The message remains centered after
horizontal scrolling. Nonempty partial results reuse positional rows and hide unused slots. Measured
header/row layout sizes ignore dialog entry transforms, and resize writes are scheduled outside
observer delivery to keep reopened geometry stable.

New visits no longer treats incremental search as an incompatible dataset. Within the same
scope/group/bucket/metric, old rows remain mounted at full opacity while a response is pending, then
values update in place. Pending row actions are guarded without native-disabled text flashing;
action nodes retain record keys. Owner/date/bucket/metric boundaries, scope proof checks and
late-response fences remain intact. The UI style guide explicitly covers search continuity and
centered, header-only zero-result states alongside the generic frozen-size rule.

All **829 UI tests**, type/build/CSS/CSP and formatting checks pass. Native Chromium dark and WebKit
light candidate/deployed checks use short and multi-page synthetic sets, including a narrow layout.
They verify empty bodies/header-only tables, larger text centered on both axes before/after
horizontal scrolling, unchanged dialog/input/table/footer rectangles, zero row removals while a
search response is deliberately held, retained row/cell identity after admission, hidden surplus
rows and retry/cache restoration. Both origins serve reviewed assets; four unrelated pods and all 18
configuration tuples are preserved, and all five deployments are healthy.

## Frozen Table-Dialog Capacity

Helm **118** deploys shared unfiltered sizing for Road Coverage and New visits. `dialogTable` clamps
dialog paging/capacity to the preference and 25-row feature limit. Road Coverage includes unnamed
membership when reserving its rows, even with that display filter off. New visits uses the
unfiltered bucket count rather than filtered pagination totals. Partial, empty and loading results
retain blank row space; pager caption width is reserved from unfiltered pages to prevent footer
rewrapping. Cached filter/page restoration starts from full membership, so clearing a restored
search cannot enlarge the dialog. Initial reservations are held once editing/interaction begins
before bulk membership is known. Search resets only internal vertical scroll, and visit retry
feedback floats without changing layout. The style guide records this as a generic rule for every
dialog containing a table, irrespective of contents.

Shared sortable-header focus now uses the same inset, cell-wide treatment on Summary, Stats and
dialog tables; this supersedes the preceding Summary-specific outset reference while retaining the
other focus improvements.

All **827 UI tests**, affected-suite rechecks, type/build/CSS/CSP and formatting checks pass.
Chromium dark and WebKit light compare dialog/input/table/footer rectangles through
narrowed/cleared/empty searches, unnamed toggles, partial pages, road-name dismissal/blink/reopen,
cached state restoration, delayed responses and retry recovery, with short and multi-page synthetic
datasets and narrow viewports. A separate early-edit case verifies no contraction while the initial
bulk response is pending. Header checks confirm inside-cell focus paint on all four shared table
compositions. Four unrelated pods and all 18 configuration tuples are preserved; both origins serve
reviewed assets and all five deployments are healthy.

## Map And Stats Focus Visibility

Helm **117** deploys the UI-only focus visibility fixes. Route action/help rings and Stats header
rings now paint inside their hit targets, with route content clear of the ring. Joined Map/Stats
mode controls retain rounded clipping while showing inset focus on either segment; selected fills
use contrasting themed ink. System Highlight remains authoritative in forced-colors mode. Narrow
Stats frames use their available width; the desktop composition and Summary reference header
treatment remain intact.

All **822 UI tests**, type/build/CSS/CSP and formatting checks pass. Native Chromium dark and WebKit
light candidate/deployed checks reproduce the old clipping, then verify painted pixels on every
edge, selected/unselected focus contrast, first/last/unavailable route controls, Stats and
visit-dialog headers, narrow reports and the Map sheet. Focus does not activate selection, keyboard
sorting still works, and pointer focus does not acquire keyboard rings. Four unrelated pods and all
18 configuration tuples are preserved; both origins serve reviewed assets and all five deployments
are healthy.

## Range Totals Keyboard Focus

Helm **116** deploys the UI-only single-stop card focus fix. Duration's per-type precision tooltip
had been a focusable descendant of its preview. Forward Tab entered it, blurring the owning button
and hiding the newly focused target; backward traversal encountered the still-closed preview and
skipped that stop. Duration preview hints are now passive styled help. Closed previews are inert,
containers stay outside sequential focus, and overflow can be scrolled from the focused card without
another stop. Escape and totals/averages activation retain their contracts; individual Workout log
duration help remains keyboard-focusable.

All **822 UI tests**, type/build/CSS/CSP and formatting checks pass. A browser focus-event trace
reproduces the original forward-only focus loss, then verifies the exact four-card order in both
directions. Chromium dark and WebKit light candidate/deployed checks cover desktop and narrow
overflowing previews, keyboard scrolling, focus retention, Escape and average-mode activation. Four
unrelated pods and all 18 configuration tuples are preserved, both origins serve reviewed assets,
and all five deployments are healthy.

## Workout Log Paging Performance

Helm **115** deploys a UI-only rendering optimization. Read-only RLS-scoped SQL profiles and request
timing directed investigation toward browser work. The former path repeatedly constructed Intl
formatters, rendered collapsed mobile details and rebuilt the full time-zone choice list even with
Preferences closed. The shared bounded formatter cache, lazy secondary content/options and reused
desktop page cells remove that work. Menu roots stay keyed to workout identity; API payload,
per-page requests and existing freshness behavior remain intact.

All **820 UI tests**, type/build/CSS/CSP and formatting checks pass. Regressions cover
DST/quarter-hour offsets, locale/clock/precision distinctions, invalid zones, bounded eviction, lazy
details, deferred time-zone enumeration and menu identity when rows are replaced. Sequential
unthrottled synthetic benchmarks use identical varied 25-row/all-column records and verify identical
rendered values: median click-to-DOM improves from **1,628 to 174 ms** in Chromium and **1,662 to
472 ms** in WebKit. Warm-page Intl constructor counts fall from roughly five thousand to zero.
Measurements describe controlled fixtures and the review browser environment. Deployed dark/light
checks confirm the same zero-build hot path, one request per page and working mobile
expansion/collapse. Four unrelated pods and all 18 configuration tuples are preserved; both origins
serve reviewed assets and all five deployments are healthy.

## Shared Tab Content Background

Helm **114** deploys the UI-only shared background composition. Summary, Stats, Data Sync and the
area beneath MapLibre now reuse `ContentBackground` and one semantic background rule for the dim
grid, theme gradient and stepped corner contours. Map's loading state uses the same treatment.
Decoration is clipped, noninteractive and hidden from assistive technology; report foreground
surfaces remain above it. Sidebar/card surfaces and Map popup stacking retain their established
behavior. The UI style guide explicitly requires this consistent composition and links its
implementation.

All **813 UI tests**, a focused Stats recheck, type/build/CSS/CSP/format checks pass. Chromium dark
and WebKit light compare all four computed backgrounds and decorative geometry at desktop/mobile
sizes, verify decoration does not alter report-table pixels, preserve Stats paging across tab
switches, exercise the range picker, and check Map host containment/stacking. Both deployed origins
serve reviewed assets; four unrelated pods and all 18 configuration tuples are preserved, and all
five deployments are healthy.

## Bounded GPS Recovery Filtering

Helm **113** deploys `raw-route-display-v3` in API and shared workers. The endpoint-only speed rule
could leave slower fragments between bursts or during GPS recovery. The shared display/export helper
now expands a confirmed impossible-speed, degraded-accuracy episode only when a bounded lookahead
finds sustained reliable recovery. It preserves original temporal/spatial boundaries and never
reconnects across excluded samples. Points export remains schema 2, with the refined policy
identifier and the same explicit components.

Full Go suite/vet and generated-source checks pass. Fresh native schema and export/RLS/geometry
tests cover recovery across recording gaps, preserved valid running after a spike, fast movement
without a seed, poor accuracy alone, unconfirmed recovery, lookahead exhaustion, cycling and
stationary controls. The original reported routes match an independent membership oracle in native
replay and production, including exact source evidence, stored geometry and all tile detail levels.
Original point/workout counts, Coverage fingerprint/match count and migration metadata/ledger are
preserved. A fully restored route backup and operator rehearsal precede the derived rebuild; 001-031
remains the complete source inventory, schema/minimum 31/31 and baseline 27.

Chromium dark and WebKit light candidate/deployed checks confirm export download compatibility and
MapLibre loading with synthetic fixtures. UI and Martin pods are unchanged, all five deployments are
healthy, both origins serve the existing reviewed UI assets, and all 18 configuration tuples are
preserved. Private route diagnostics and backup artifacts remain outside the repository.

## Shared Raw-Route Display And Exports

Helm **112** deploys `raw-route-display-v2` across API, shared workers and UI. Folded 010 adds the
owner-RLS display membership helper, shared by ingest-derived geometry and both route exports. The
conservative positive-time walk/run speed rule excludes suspect endpoints as well as connecting
edges. Original samples remain immutable evidence. Surviving singleton fragments do not create dots;
explicit components prevent bridging removed samples in focused lines, endpoints, arrows, GeoJSON
and points downloads. Exported bounds/count/elevation describe retained samples; version-2 points
include original sequence IDs and components.

The existing 001-031 inventory, schema/minimum 31/31 and baseline 27 remain. Guarded operator DDL
and derived repair were rehearsed; the production route backup was fully restored and verified
before rollout. An initial oversized diagnostic report aborted the rebuild before commit and left
Helm 111 failed. The retry uses bounded counts/hashes, a short catalog transaction and an atomic
derived backfill. All stored routes were checked and changed display geometries were rebuilt. Exact
source samples for the reported routes, global source point/workout counts, Coverage-state
fingerprint and match count, and migration metadata/ledger are preserved. The six reported routes
agree exactly with the independent retained-membership oracle, stored geometry, full-detail chunks
and every LOD. Historical receipts retain their original scope.

All **813 UI tests**, full Go suite/vet, generated-source, type/build/CSS/format checks pass. Native
PostgreSQL tests cover exports and stored geometry, endpoint removal without reconnecting gaps,
evidence retention, owner isolation, cycling and stationary controls, complete rejection, and
elevation across components. Chromium dark and WebKit light candidate/deployed checks exercise both
export menu downloads and the real MapLibre map with synthetic filtered fixtures. All five
deployments are healthy, both origins serve reviewed assets, Martin is unchanged, and all 18
configuration tuples are preserved.

## Operation Order And Raw-Route Anomaly Investigation

Helm **110** deploys the requested Operation menu order: All operations, Manual sync, Automated
sync, Coverage update, Workout deletion. All **220 Data Sync tests**, type/build and format checks
pass. Chromium dark and WebKit light verify the candidate and deployed menu ordering,
Home/End/arrow/Enter selection, Escape focus return and unchanged filter query/page-reset semantics.
Both origins serve reviewed assets; unrelated pods and all 18 configuration tuples are preserved.

A separate read-only investigation confirms that continuous sequences of implausibly fast GPS fixes
can survive the existing time-gap and per-edge spatial cutoffs. A walking/running-only speed-break
candidate reproduces the stored baseline geometry and removes the confirmed high-speed connections
without inventing replacement links or changing source samples. Synthetic controls retain walking,
running and fast sprinting; other movement classes need their own policy. This candidate remains
**offline research, not deployed behavior**; production raw geometry, imported facts and Coverage
evidence are unchanged. Private captures and measurements remain outside the repository.

## Compact Steady Pagination

Helm **109** further reduces the centered glyph footprint by roughly one tenth, retaining compact
button dimensions, stroke weight and first/last edge contact. The 11 focused pager tests,
type/build/CSS/format checks and light/dark candidate and deployed browser measurements pass. The
revision-108 behavior checks below retain their original scope.

Helm **108** deploys the UI-only pager refinement. All six controls now share the compact Show
workout types Cancel/Apply height and retain their width/height ratio. Smaller rounded SVGs use
finer strokes; first/last bars and chevrons touch without overlapping. Standard theme surfaces and
foregrounds replace the solid neutral enabled fill, and disabled symbols match table `n/a` gray.

Pending page loads and same-page background refresh retain displayed boundary states, colors and
cursors. Extra presses are ignored, with an immediate-click fence before the owner can render
pending state. Boundary availability updates with rendered results; unavailable failed results
retain their recovery guard.

All **812 UI tests**, type/build/CSS/format checks pass, including immediate repeat presses,
unchanged same-page refresh states, deferred direct Workout log jumps and existing paging/recovery
contracts. Chromium dark and WebKit light candidate/deployed checks cover all eight pagers, compact
popup height equality, stroke geometry, shared colors, clamping, narrow containment and native
disabled-attribute observation during delayed navigation and same-page refresh. Deployment preserves
four unrelated pods and all 18 configuration tuples; all five deployments are healthy and both
origins serve the exact reviewed assets.

## Shared One-Click Pagination

Helm **107** deploys the UI-only shared `PageNavigation` composition across all eight paging
locations: Workout log, Road Coverage, Stats report and New visits, Task history, Files, Events and
Logs. First/last, clamped five-page jumps and single-page steps use equal SVG-only buttons,
accessible names and no tooltips. Buttons preserve the former text-button height, use the requested
width/height ratio, thick rounded strokes and enabled/disabled treatments in both themes. Narrow
footers wrap controls without shrinking targets or clipping actions.

All **809 UI tests**, type/build/CSS/format checks pass, including a deferred Workout log jump that
requests only the destination while retaining rows and disabling competing actions. Chromium dark
and WebKit light verify candidate and deployed assets with synthetic 58-page fixtures at all eight
locations: repeated jumps, clamped boundaries, first/last availability, keyboard activation, SVG
geometry, equal dimensions, cursors/colors, Files filter retention and narrow Workout log/Road
Coverage containment. Both origins serve the exact reviewed assets; all five deployments are
healthy, four unrelated pods and all 18 configuration tuples are preserved.

## Road Coverage Content-Sized Dialog

Helm **106** deploys the UI-only sizing follow-up. Road Coverage now uses the table's natural
height, following Stats New visits, rather than a fixed row-height estimate and JavaScript viewport
row cap. Full 25-row pages fit without vertical overflow on a sufficiently tall viewport. Short and
filtered results shrink; hidden, actual-height row slots keep the pager stationary on partial last
pages. The rows-per-page preference, cached filters, focus return and small-viewport table scrolling
remain intact.

All **800 UI tests**, type/build/CSS/format checks pass. Chromium dark and WebKit light measured
candidate and deployed assets with synthetic fixtures: 25 rows, seven/one/empty results, cached
reopen, stable partial pages, resized desktop and mobile containment, unnamed visibility, Escape and
Map-canvas focus return. A separate ten-row preference check passes. Both origins serve the exact
reviewed assets; all five deployments are healthy, four unrelated pods and all 18 configuration
tuples are preserved.

## Coverage Graph Expansion Regression Closure

**Worker fixes deployed at Helm 104/105; all three authorized failures recovered.** Read-only,
single-connection standby replays captured the exact failing windows and reproduced every old
graph-layer error offline. Finer generation-62 segmentation exposed two defects in the former
64-round guard: corrections to already-loaded shortest-distance labels repeatedly queried the same
adjacency, while a valid short-piece chain could require more discovery hops despite fitting the
actual node/edge and distance budgets. Private input and topology captures remain outside the
repository; public regressions are independently synthetic.

The graph bridge now caches adjacency (including empty leaves) and settles loaded edges with a
deterministic distance-priority queue before fetching new nodes. Each node is fetched once, bounding
cache and query work by the existing node budget. The independent hop ceiling is removed; **2,048
nodes, 4,096 edges**, the distance radius, bounded query responses, cancellation checkpoints,
sampled-point and evidence/output limits, snapshot and caller deadlines remain enforced. No
arbitrary pruning, prefix matching, weakened acceptance threshold, policy-version change or global
rematch is introduced. A complete-input replay through the normal route pipeline, clipping and
preparation succeeds for every affected route.

Two synthetic regressions fail on the old implementation and pass on the fix: competing long/short
paths through a short-piece chain, and a bounded deep chain. An independent fixed-point
shortest-distance oracle checks randomized graph variants and both response orders. Tests also cover
one lookup per node, reachable nodes discovered only after distance improvements,
distance/node/reply bounds, cached-CPU cancellation, disconnected/foreign endpoints and invalid
weights.

Production retry validation exposed a separate finalization interaction: a heartbeat could wait on
its own writer's job-row lock during a slow COMMIT, then cancel that commit at the control timeout.
The third route recovered through normal lease recovery; Helm 105 prevents repetition by
cooperatively stopping and draining renewal control before the final fenced transaction. It does not
cancel the operation or extend the existing lease/deadline. All exit paths join the heartbeat safely
and repeated shutdown is idempotent. A native PostgreSQL six-second deferred-COMMIT test fails on
worker 104 and passes on the coordinated implementation. Native lease renewal/loss, stale ownership,
cancellation, newer target/revision, atomic replacement and rollback tests pass. Full Go tests, vet
and worker/Coverage race tests pass.

Only the three authoritative failed targets were retried with the native constructor. All now have
succeeded jobs, **current/matched generation-62 proofs**, unchanged input hashes/revisions and
matching policy/sampling descriptors. Stored segment counts equal the read-only replay's prepared
results and geometry is valid/current. Independent daily/all-time path and park rollup oracles have
zero mismatches. No Coverage jobs or matcher slots remain active. Historical failed attempts remain
auditable and are linked to successful successors; no successful sibling was rerun. The per-account
persistence-admission safeguard remains one.

Both rollouts preserve all **18 configuration tuples**, API/UI/Martin pods, OSM/Martin images,
normal resources and APP **31/31** / OSM **10/10**. No schema change, Goose replay, OSM rebuild,
provider fetch or raw-workout mutation is needed. Only canonical Harbor tags are used. Private
receipts, scoped traces and native replay evidence are retained in
`coverage-graph-layer-regression`.

## All Time And Range-Aware Job Route Navigation

**Deployed 11/9/2026 at Helm 103.** The shared picker places **All time** after Last year and before
the Custom divider on Summary, Map and Stats. It is a persisted shortcut, not an MRU custom range.
Workout lists, extents, Summary totals and route capability capture omit date predicates in this
mode. Captured scopes and reusable canonical contexts carry an immutable unfiltered flag;
detail/focus and Coverage tile readers bypass dates while retaining normal authorization, checked
membership and deletion rules. A complete All time capability is not truncated to the bounded range
limit. Display metadata starts at the earliest owner workout and ends at the later of local today or
the latest owner workout; empty/unknown-date fallback and future dates are covered. Summary
metadata/totals use one RR snapshot.

Every available Route runs reference is a theme-text-to-orange anchor. A shared workout navigation
action keeps an encompassing current range, otherwise selects the first covering preset in picker
order and persists it. A changed selection uses the normal page/sort/catalog/checked/focus reset
path, then requested-ID navigation fits/checks/centers the target after fresh capability data
arrives. Renderable Coverage is preferred and missing Coverage falls back to raw Routes. Unknown
local dates choose All time rather than guessing a bounded membership. Stats uses the preserve-range
policy; out-of-range Previous visit dates remain plain noninteractive text. Map/Stats reselecting
their current range no longer clears a catalog/scope without scheduling a reload; Summary save-retry
behavior is retained.

All **800 UI tests**, full Go tests, vet, generated-source checks, type checks, CSS/CSP guards,
formatting and build pass. Native PostgreSQL checks include owner isolation, old/future/undated
workouts, selected-zone today floors, empty-account metadata, **5,003 actual routed rows**, raw MVT
inclusion of undated/old routes, and a deliberately narrow display span whose unfiltered
context/detail/report still retains out-of-span history. Native canonical/tile authorization and
geometry regressions pass. An old production-schema-only clone rehearses the guarded upgrade;
genuine restricted API/worker/Coverage-worker roles pass full readiness and the catalog-mutation
matrix, including unfiltered-flag/default corruption.

Candidate and deployed Chromium dark/WebKit light fixtures verify all picker positions, All time
request bodies, link hover/cursor, out-of-range expansion and persistence, Summary page/sort resets,
in-range preservation, actual centered-list scroll calls, raw fallback, unchanged MRU ranges and
noninteractive Previous visit. Narrow-layout checks cover Summary, job references and the Map
controls sheet. These browser API fixtures are synthetic; no production preference is changed.

The live guarded SQL preserves **31/31**, baseline **27**, ledger **0-31**, source facts and
preferences. Applied Goose migrations are not replayed. API, shared worker/Coverage worker and UI
roll; OSM/Martin image references and the Martin pod are unchanged, and all **18 configuration
tuples** remain intact. Exact UI assets match both strict-TLS origins; all five deployments and all
three application database health probes pass. Canonical Harbor tags only. Private receipts:
`all-time-navigation`.

## SVG Raw-Route Finish Marker

**Deployed 11/9/2026 at Helm 102.** The remaining red finish-square font glyph is replaced with a
self-contained SVG rectangle registered as a MapLibre image. It no longer requires provider glyph
fonts. Theme outlines select a cached SVG image; style restoration re-registers it, and late image
loads cannot modify an unmounted map. Endpoint ownership, overlap rules, fading and layer ordering
stay in the existing MapLibre flow. Route status badges remain full SVG; the start marker, pending
spinner and direction arrows were already non-text geometry.

All **784 UI tests**, type checking, CSS/CSP/format/build checks pass. Candidate and deployed
Chromium dark/WebKit light fixtures verify the existing badges and an installed finish image with no
text field, preserved opacity transition and successful style restoration. The browser fixtures use
synthetic routes and real MapLibre rendering. Exact assets match both strict-TLS origins; only UI
rolls, the other four pods and **18 configuration tuples** are unchanged. Private receipts:
`svg-route-finish-marker`.

## Offline OSM Rebuild And Coverage Reconciliation

**Completed with explicit route-limit exceptions on 11/9/2026, Helm 101.** Owner-authorized offline
rebuild used an external custom-format OSM backup, fully decoded and restored on an owned isolated
PostGIS server. Restored schema, generation/storage metadata, data counts and valid indexes were
verified before retiring the old generation and reclaiming only its canonical data partitions.
Application Coverage evidence, region/provider catalog, time zones and function definitions were
preserved. Separate owner-authorized LiteLLM body expiration, compaction and Longhorn filesystem
trimming restored shared PostgreSQL headroom; no PVC expansion or unrelated database cleanup was
performed. Valid Longhorn snapshots were preserved and can continue pinning backend storage despite
free filesystem space.

The native rebuild retained NorCal generation 18 (build ID 62), importer **3**, derivation **21**
through resumable checkpoints. A primary-pinned, verify-full TLS operator Job avoided
query-splitting proxy read-after-write lag. Consumed staging structures were reclaimed only after
their last consumer committed. During graph propagation, deferring the mutable parent index
permitted HOT updates; it was rebuilt and verified valid after propagation. Geometry SQL fences
stayed unchanged.

Initial validation rejected apparent park crossings caused by interpolated coordinates straddling an
exactly shared boundary at floating-point precision. All flagged lines were wholly boundary-aligned
within a sub-millimeter envelope. The corrected observational check exempts only that envelope;
PostGIS regression fixtures still reject real shallow crossings. Completed validation may restart
fully with corrected checks; running validation and geometry-stage fences remain immutable. The full
Go suite, including the disposable boundary/fence integration, passed. Native validation then reran
from initialization, passed every zero-valued gate and promoted NorCal generation 18 (build ID 62).
Canonical indexes and native OSM readiness passed on the primary and both standbys; APP **31/31**
and OSM **10/10** remain unchanged.

Both active accounts' reconciliation campaigns finished. The queue drained with **1,652
generation-62 current results**. Seven concurrent path-rollup persistence collisions recovered
through the native retry constructor after per-account matcher admission was reduced to one.
Daily/all-time path rollups match an independent aggregation of their attribution facts with zero
mismatches. Three route updates still hit the graph-layer processing guard after one isolated native
retry each; they preserve prior evidence and remain explicitly failed/stale. Previously unavailable
routes remain unavailable rather than being mislabeled as updated. Permanent rollup concurrency and
dense-graph handling remain follow-ups. The reported park visit's copied NorCal generation-18
evidence (build ID 62) contains the correctly attributed inside road piece and an independently
unassigned outside piece.

All five services are restored. Temporary Coverage surge replicas/resources are removed; the
per-account admission safeguard remains one pending the concurrency fix, while global/region/reader
limits are unchanged. All **18 configuration tuples** are preserved, both strict-TLS UI/API origins
respond, and only the canonical Harbor tag is used. Added storage-settling waits were disabled
during the final rebuild; independent logs/catalog/storage observations continued at five-minute
intervals and Coverage observations at three-minute intervals. Owned monitors, completed importer
Job, verification browser servers and local rehearsal server are stopped/removed after archiving
their receipts. Backups and audits are retained under the protected `deploy-internal` bundles. No
commits were made.

## SVG Coverage Route Status Badges

**Deployed 11/9/2026 at Helm 100.** Current Coverage checkmarks, stale clocks and failed exclamation
marks now share the gray-X badge's full-SVG composition. Each circle and mark uses one coordinate
system and theme tokens. Clock hands meet at the exact circle center; checkmarks and failure marks
have explicit path geometry. Font-glyph nudges and CSS pseudo-element clock hands are removed. All
static route-status marks are non-text; the existing CSS pending spinner remains non-glyph-based
with its reduced-motion behavior intact. Accessible state labels, tooltips, route focus
availability, colors and outer badge dimensions remain.

All **783 UI tests**, type/CSS/CSP/format/build checks pass. Candidate and deployed Chromium
dark/WebKit light checks cover repeated current/stale badges, failed and unavailable states, and
desktop/intermediate/mobile-sheet layouts. Each SVG fills the badge box with its exact geometric
center matching the wrapper center; no font marks or pseudo-element hands remain. Screenshots use
synthetic account data and actual MapLibre rendering. Only UI rolls; all six non-UI pods and **18
configuration tuples** are preserved while the Coverage refresh continues. Private receipts:
`svg-route-status`.

## Map And Stats Feedback Overlays

**Deployed 11/9/2026 at Helm 99.** Upper Map status feedback is centered on the canvas and the
measured vertical midpoint of the Checked routes/Road coverage card. Exact-identity feedback mirrors
that anchor from the bottom. Card/stage resize and font completion refresh the measurement; a
temporary absent card retains the last measurement. Existing warning dismissal and exact-detail
Cancel/Retry behavior remain shared.

Report recovery warnings now use the same banner surface, fixed near the lower viewport and
horizontally centered on the report region. They stay visible on long/scrolled reports without
occupying table/pager layout space. With existing compatible results, a warning is revealed only if
it persists for half a second; initial preparation failures remain immediately actionable.
Background failures retain the mounted rows and Retry path instead of flashing zero/empty results.

All **783 UI tests**, type checking, CSS/CSP guards, formatting and build pass. Chromium dark and
WebKit light verify candidate and deployed assets with synthetic API data and real MapLibre
rendering at wide, intermediate and narrow viewports: measured upper alignment, mirrored lower
anchor, canvas bounds, fixed report placement during scrolling, unchanged table/pager coordinates,
quiet short failures and successful recovery. No production account state is changed by these
browser fixtures. Exact assets match at both strict-TLS origins; only UI rolls and all **18
configuration tuples** remain unchanged. Coverage processing continues throughout. Private receipts:
`status-feedback-alignment`.

## Park And Education Boundary Attribution Correction

**Updater published 11/7/2026 at Helm 94; existing-data repair pending.** Whole-segment containment
previously abstained when a physical segment crossed a park or education boundary, losing
attribution for the portion inside. The existing resumable clipping stages now split at
locality/park boundaries and, for formally unnamed geometry, education boundaries before area
attribution. Inside/outside pieces retain source geometry, original graph endpoints and
adjacent-piece connectivity. Source-ordered edge positions retain repeated crossings of the same
boundary location. Park precedence and named-campus-road behavior remain intact.

Derivation **21** adds bounded promotion gates for material park/education crossings, including
untagged segments. Real PostGIS regression tests execute the checked-in clipping, attribution and
validation SQL with durable restart cursors: ordinary/named park crossings, unnamed school
crossings, named-school exclusions, holes, overlapping parks, coincident park/school areas,
tangencies, locality crossings and retraced geometry. They check geometry/length conservation,
connectivity, outside exclusion and detection of deliberately reintroduced unsplit segments.
Missing/nonzero boundary metrics prevent promotion. The full `go test ./...` suite passes with the
disposable clipping integration enabled; other integration suites retain their explicit opt-in
requirements. An isolated replay of the reported public source geometry also verifies exact
inside/outside attribution using the actual SQL; private details remain outside the repository.

The canonical updater image is published with an SPDX attachment and the existing runtime/toolchain
preserved. A strict-TLS, read-only Kubernetes status Job checks the pulled immutable image and exact
binary/pipeline bytes, then is removed. Helm **94** changes only the updater reference: all five
application pods, their rendered specs and **18 configuration tuples** remain unchanged. Application
schema/minimum runtime **31/31** and OSM **10/10** are unchanged.

The active OSM generation and copied workout evidence remain unchanged. Existing results require a
new regional build/promotion followed by normal Coverage reconciliation. Primary storage is below
the updater's 10% starting threshold, so no rebuild, storage resize, active-generation removal or
Coverage repair is started. Storage capacity/remediation requires an owner decision; publication is
not a completed data repair. Private source, replay, image and deployment receipts are retained in
`area-attribution-fix` under `deploy-internal`.

## Shared Fitting For All Range Totals Values

**Deployed 11/6/2026 at Helm 93.** Every headline value uses the same `FittedAggregateValue`
implementation: total workouts, With routes, Duration, Distance and Energy. Each measures its own
available line/grid-column width and reduces only its own font if needed, bounded by its normal CSS
size. Normal-sized values remain unaffected by overflowing neighbors. Routed counts retain their
right alignment and accessible label. The Duration-only opt-in is removed rather than copying
measurement code into other cards.

All **781 UI tests**, type checking, CSS/CSP guards, build and formatting pass. Deployed-asset
Chromium/WebKit light/dark checks exercise deliberately oversized values, a short routed count
beside a large total, and two overflowing paired counts. All five independently fit without
ellipsis, select different fractional sizes and preserve the normal size when already fitting.
Resize checks cover adjacent/wide/narrow viewports without page overflow; shorter replacement values
restore CSS sizing. Fixtures are synthetic and verification changes no user data.

Only UI rolls; the other four pods, **18 configuration tuples**, schema/minimum runtime **31/31**
and canonical tag are preserved. Exact deployed assets are verified at both strict-TLS origins after
rollout settling; all five deployments are healthy. Private receipts are retained in
`all-aggregate-values-fit`.

## Map Workspace Retention And Duration Fitting

**Deployed 11/6/2026 at Helm 92.** Stats identity handoffs no longer clear the focused route,
checked set, catalog or valid Road Coverage cache. The signed-in frame also retains manual base-map
override and the last automatic family, restoring them for the handoff before metadata arrives.
Automatic still follows the focused workout and remains sticky after focus is cleared. Normal Map
visits retain their visit-local override contract; visit-date actions intentionally focus/add their
actual workout rather than resetting an explicit checked set. The shared
exact-detail/single-fit/blink camera flow remains intact.

Summary's Duration value uses a dedicated fitted line without widening any cards. It measures shaped
text at the CSS maximum and chooses the largest fitting fractional size before paint, remeasuring on
value/width/resize/font-load changes. Only the overflowing line shrinks; shorter values restore CSS
sizing. Actual fractional content width avoids integer rounding that could leave a clipped glyph.

All **780 UI tests**, type checking, CSS/CSP guards, build and formatting pass. Regressions cover
focused/checked state through the actual Shell handoff, sticky automatic/manual families, existing
visit-local behavior and fractional fitting/ restoration. Deployed-asset real MapLibre
Chromium/WebKit checks cover focused and unfocused Automatic/Streets, manual Streets, manual Smooth
with a focused route, and Road Coverage parity. The correct style is used from the first style
request, and checked subsets/focus survive every identity jump.

The synthetic long Duration line fits at **28.57px** versus its normal **30.72px** near a compact
desktop width, then increases by a fraction for a nearby width. On a wide layout only
**0.08-0.09px** reduction is needed from the normal 48px. Increasing it further would overflow;
other cards remain at their normal sizes, and the shorter average value restores CSS sizing. These
are scoped rendering checks, not a capacity measurement.

Only UI rolls; all five deployments are healthy, both strict-TLS origins serve the exact assets, and
the other four pods/**18 configuration tuples** remain unchanged. Schema/minimum runtime **31/31**
and canonical tags are preserved. Private source/build/browser receipts are retained in
`map-state-and-duration-fit`.

## Direct Identity Camera Flow

**Deployed 11/6/2026 at Helm 91.** Stats identity navigation no longer starts a default/geolocation
or all-routes fit before exact geometry. The signed-in frame keeps the actual last camera in memory
and restores center/zoom/bearing/pitch when Map is recreated. With no prior camera, wait for detail
and initialize at its exact padded bounds, with no visible world view or second camera fit.

Stats and Road Coverage both invoke the same existing detail/blink implementation and one linear
exact-identity fit rather than a zoom-out flight arc. Fitted-key tracking is separate from
layer/blink restoration, so style events cannot refit the same identity. Existing capability
authorization, cache/abort rules, minimum extent, padding and readiness-based blink timing remain
unchanged. Normal range and workout-focus fits retain their prior contracts; memory resets with the
private Shell at confirmed session/principal replacement.

All **773 UI tests**, type checking, CSS/CSP guards, build and formatting pass. Regressions cover
saved camera, move-end/disposal capture, cold initialization, single fits, repeated/style-replayed
intents and existing Map behavior. Real MapLibre Chromium/WebKit checks on deployed assets use
controlled delayed detail responses: cold first zoom is about **15.49**, with no world
frame/post-init fit; warm starts at the retained **zoom 12**, performs exactly one fit and never
dips below that zoom. Road Coverage has identical fit options, one fit and no interim movement or
flight arc. Data/style fixtures are synthetic; these checks make no backend latency or
production-capacity claim.

Only UI rolls; the other four pods, all **18 configuration tuples**, schema/minimum runtime
**31/31** and canonical tag remain unchanged. Exact assets are verified at both strict-TLS origins
after rollout settling; all five deployments are healthy. Private source/build/browser receipts are
retained in `stats-direct-camera` under `deploy-internal`. Owned isolated browser servers are closed
after verification.

## Workout Deletion Confirmation Copy And Audit

**Deployed 11/6/2026 at Helm 90.** Both Summary deletion dialogs use the owner's approved two-line
confirmation with one explicit line break, singular/plural first sentences and the scoped
cleanup/stat-recalculation explanation ending **This cannot be undone!** Confirmation guards and
pending/focus behavior remain.

The deployed purge function matches source (body MD5 `6221f5453cbd6e74b5d329aac518e60d`). A
read-only catalog/source audit confirms explicit provenance deletion followed by workout deletion
and cascades for raw points/routes/chunks, metrics, Coverage
facts/attributions/diagnostics/processing contexts and compact per-workout display facts. Shared
aggregates are updated. Operational jobs/logs, source-file bookkeeping and resurrection-suppression
tombstones remain. Old canonical contexts are invalidated immediately but persist until later cache
GC; original exports and backups are outside the purge. This corrects the old specification's
inaccurate re-import acceptance claim.

All **161 App/Summary tests**, type checking, CSS/CSP guards, build and formatting pass.
Deployed-asset Chromium/WebKit light/dark checks verify the exact two-line messages, Cancel focus
and range DELETE guard without submitting any deletion. Only UI rolls; the other four pods, **18
configuration tuples**, schema/minimum runtime **31/31** and canonical tag remain unchanged. Both
strict-TLS origins serve exact assets; private receipts are in `workout-delete-copy`.

## Shared Badge Size Verification

**Deployed 11/6/2026 at Helm 89.** The owner's shared badge font change from 0.66rem to **0.6rem**
is now deployed, retaining the shared text offset and other UI edits. Investigation found no
Summary-range-specific override: the previous live UI still used 0.66rem, while the current source
already gave the range, Workout log weekday and Workout log time-zone badges identical metrics. No
extra local sizing override was introduced.

Deployed-asset Chromium/WebKit checks confirm all three locations use **9.6px** text, **11.52px**
line-height, the same weight/padding, and **17.3125px** badge height at default root size, in
dark/light themes. All **81 Summary/Tooltip tests**, type checking, CSS guards, build and formatting
pass. Only UI rolls; the other four pods, **18 configuration tuples**, schema/minimum runtime
**31/31** and canonical tag remain unchanged. Both strict-TLS origins serve the exact assets.
Private receipts are in `range-badge-size-fix` under `deploy-internal`.

## Shared Date Badge Text Alignment

**Deployed 11/6/2026 at Helm 88.** A common `.date-badge-text` span/style shifts weekday/time-zone
lettering down **1px** without moving or resizing its badge. Summary's weekday renderer and shared
ZoneBadge use the same rule, including Data Sync. Original padding, line-height, borders and
backgrounds remain intact. Browser measurement rejected asymmetric padding because its baseline
contribution also moved the outer badge; only the text receives the final relative offset.

All **301 Summary/Tooltip/Data Sync tests**, type checking, CSS/CSP guards, build and formatting
pass. Deployed-asset Chromium/WebKit checks measure **1px** text movement and **0px** changes to
width, height or outer position for Summary weekday, Summary time zone and Data Sync time zone
badges, in dark/light themes. They also repeat the full menu cursor sweep and range-delete
icon/confirmation check.

Only UI rolls; the other four pods, **18 configuration tuples**, schema/minimum runtime **31/31**
and canonical tag remain unchanged. Both strict-TLS origins serve the exact assets, and all five
deployments are healthy. Private receipts are retained in `badge-text-alignment` under
`deploy-internal`.

## Dropdown Cursor And Range Delete Icon

**Deployed 11/6/2026 at Helm 87.** Shared action/radio/checkbox menu items and styled preference
options use hand cursors across their padded rows and child labels/checkmarks. Disabled variants
retain non-clickable cursors and pointer guards; headings/separators remain noninteractive. The
style guide explicitly covers items inside dropdown panels rather than just their triggers.

The Summary range-delete action uses Font Awesome Free's solid trash-can SVG inline, inheriting its
existing color and retaining its hit target, accessible label and confirmation. Shared styled help
replaces its native title tooltip; the icon attribution is maintained in the project-root
[ATTRIBUTIONS](../ATTRIBUTIONS), covering Font Awesome Free SVG icons generally without individual
icon notices. There is no external icon/font request or new icon-package dependency.

The **381 App/Data Sync/Summary tests** pass; App/Summary's **161 tests** pass again after the icon
change. Type/build/format and CSS guards pass. Chromium/WebKit verify avatar, date/base-map,
row-context, history filter and styled preference items plus disabled variants and the confirmation.
Its final content is retained by Helm 88; private build receipts are in `dropdown-hand-cursors`.

## UI Style Guide Consolidation

[The UI style guide](ui-style-guide.md) consolidates cross-cutting design and interaction reminders
from the functional/technical specifications, UI/map ADRs, readiness and job/source contracts, and
the recent review fixes. It introduces no CSS values or new visual system. Existing feature-specific
requirements and historical decisions remain in place; contributor, architecture, product and
implementation guidance link to the guide. `AGENTS.md` makes reading it and comparing the closest
prior art part of future UI implementation/restyling.

## Summary And Shared Dialog UI Rollout

**Deployed 11/6/2026 at Helm 86.** Summary provenance/deletion dialogs and the shared
Summary/Map/Stats custom-range dialog use Road Coverage's compact inset and consistent footer
spacing. Close buttons use its orange hover border. Provenance timestamps have Workout log date
emphasis and minute precision, respecting time zone/clock preferences. A common scrollport and
sticky header keep the date's right edge flush with the close button, including long histories.

All **771 UI tests**, type checking, CSS/CSP guards, build and formatting pass. Chromium/WebKit
light/dark checks measure consistent **20px** content/action, above/below-divider, button-gap and
outer insets. Dates match the table font and weight, omit seconds, and align with **0px** right-edge
difference. Long history keeps its header fixed; all three tabs' custom-range dialogs and narrow
layouts retain their controls. Deployed-asset browser checks use synthetic API data and perform no
user-data mutations.

Only UI rolls; the other four pods, all **18 configuration tuples**, schema/minimum runtime
**31/31** and the canonical tag remain unchanged. Both strict-TLS origins serve the reviewed assets
and all five deployments are healthy. Private receipts are retained in `summary-dialog-polish` under
`deploy-internal`.

## Stats Width And Grouping UI Rollout

**Deployed 11/6/2026 at Helm 85.** The New Coverage table is now half Summary's Workout log width,
with Month/Year widened from 32% to **38%**. Report controls retain their section spacing, while
pagination inherits the shared margin rather than an extra grid gap. Month/Year requests retain
compatible old rows and their correct header/labels, then update positional rows atomically and
shrink/grow to the accepted result. Account/range/deletion boundaries still clear private data; late
superseded grouping responses cannot replace the active result.

All **118 focused App/Stats tests**, type checking, CSS guards, build and formatting pass.
Deployed-asset Chromium/WebKit checks with controlled delayed responses measure **0.5** width ratio,
**38%** date-column share, and the same **20px** table-to-button gap as Summary. Both grouping
directions retain the first row's actual DOM node, contain no empty frames and resize only when the
replacement data is ready. Existing report/dialog paging keeps **0px** button/height movement.
Dark/light and narrow viewport checks retain the previous heading/label tweaks.

Only UI rolls; the other four pods, **18 configuration tuples**, schema/minimum runtime **31/31**
and canonical tag are preserved. Both strict-TLS origins serve the exact reviewed assets. Private
receipts are in `stats-half-width` under `deploy-internal`; browser data is synthetic and
verification changes no user data.

## Stats Heading Margin UI Rollout

**Deployed 11/6/2026 at Helm 84.** Restrict the shared zero-margin reset to Summary's
`.section-line h2`, keeping the shared Reports/Summary rule for typography only. The owner's
`.stats-report-nav h2` margin remains `-0.35rem 0 0.4rem 0`, along with the other UI edits,
including Show new visits by. Live Chrome checks in dark/light themes measure **-5.6px / 0 / 6.4px /
0** at a 16px root size; Summary headings retain zero margins. All **115 focused App/Stats tests**,
type checking, CSS guards, production build and formatting pass.

The UI-only rollout preserves the other four pods and all **18 configuration tuples**, keeps
schema/minimum runtime **31/31** unchanged and serves exact assets from both strict-TLS origins. The
canonical UI tag matches the deployed digest; all five deployments are healthy. Private
build/browser receipts are retained in `stats-heading-margin-fix` under `deploy-internal`.

## Stats Review, Navigation And Refresh

**Deployed 11/6/2026 at Helm 83.** The review follow-up aligns Reports with Summary section
typography and hand cursors, removes redundant explanatory copy, reuses Map's segmented Month/Year
controls and centers the title and table. Shared Summary width tokens set the table to two-thirds
width, capped by the available content; controls align with its left edge. The three vertical gaps
use one token. The past-year header has the exact requested delayed two-line styled help.
Count/name/date actions use normal text, orange-on-hover and hand cursors, without underlines or
cell-level backgrounds. Dialogs have the smaller clamped heading, an intact top border, Road
Coverage date formatting and no redundant visit caption.

Both tables now keep compatible rows mounted at full opacity until replacement pages arrive and
reserve `min(totalItems,pageSize)` slots, including a short last page. They retain page-button
positions and document/table scrolling; small total or filtered results can still shrink.
Account/range/group/deletion-context changes remain isolated from this continuity state.

Names switch to Map production Coverage and use the existing exact identity fit/ blink flow.
In-range New visit/Previous visit links focus the actual workout, select it and scroll it to the
list center when possible. Returning restores the active report/page/sort. **Out-of-range previous
dates are plain text**: no path expands or overrides the main date range. Explicit Stats navigation
suppresses diagnostics only for that Map visit, without changing the saved preference.

The detail API now returns qualifying/predecessor workout IDs. The new API-only
`app.stats_visit_workouts` helper uses authorized full-key history probes after page LIMIT/OFFSET
and deterministic same-date start-instant/ID ties. It belongs to source 030; source/schema/minimum
runtime stay **31/31/31**, baseline **27**, ledger **0-31**. Its guarded adoption preserves **18
existing business/ledger inventories**, adds no jobs and changes no existing data rows or function
contracts.

Idle behavior is repaired separately from authentication: visible refresh runs at the configured
10-60-second cadence (normally 30 seconds), while report scopes last at most 30 minutes and are
clipped to the session deadline. Expiry/404 renews the scope; transient preparation failures now
retry with bounded backoff and on the normal visible/focus/online recovery path. A failed renewal no
longer leaves Stats unable to recover until remount. Last-validated rows remain visible but stale
actions are disabled until fresh authorization/data arrives.

Verification:

- **767 UI tests**, Go suite/vet, generated-code checks, type checking, production build, formatting
  and CSP/dialog/map CSS checks pass. Tests cover delayed-page continuity/spacers, header help, date
  formatting, one-shot Map intents, all three navigation actions, unchanged range and parent
  report/page restoration.
- Native PostgreSQL scenarios validate exact new/predecessor workout IDs, same-date ties,
  out-of-range metadata and foreign-session denial. The expanded catalog mutation matrix and fresh
  migration through 031 pass, including actual restricted API/general/Coverage-worker readiness.
- The protected actual-backup-restore oracle matches both rollups, every nonzero detail page and
  every qualifying/predecessor workout target across two ranges: **394 queries**, maximum observed
  read approximately **119 ms** in that restore.
- Chromium/WebKit, light/dark desktop previews measure exact **2/3** width and **20px/20px/20px**
  gaps at default scale. Frame sampling sees no empty table frames during either pager and **0px**
  page-button/table-height movement on short final pages. Tablet/narrow previews have no page
  overflow; the tooltip delay, exact two lines, cursors, text-only hover and out-of-range dates
  pass.
- Both engines pass against deployed assets/APIs and real basemaps: exact road blinking,
  new/previous workout focus/check/centered-list scrolling, unchanged range, report-page restoration
  and plain out-of-range previous dates. An owned report scope is deliberately expired while
  authentication remains valid and one preparation response is made transiently unavailable; Stats
  recovers in place, without blank rows, logout or a tab switch. Saved preferences stay intact.

All five deployments are healthy; both strict-TLS origins serve the exact UI assets. Canonical
Harbor tags match deployed immutable references; all **18 configuration tuples** and Martin are
preserved. Verification jobs, owned browser servers/sessions/scopes and the local test server/proxy
are cleaned up while protected backups/clones remain retained. Private receipts/screenshots live in
`stats-review-031` under `deploy-internal`. At this checkpoint, these scoped checks did not close M9
without owner review or certify the M11 device matrix/production capacity. Subsequent owner
acceptance is recorded in [M9 closeout](#milestone-9-closeout).

## Stats And New Coverage Initial Implementation

**Deployed 11/5/2026 at Helm 82; owner review was pending at this checkpoint.** Subsequent
acceptance is recorded in [M9 closeout](#milestone-9-closeout). Backend implementation and native
database/API verification preceded the UI. Stats sits between Map and Data Sync; its Map-style
sidebar has the shared Summary/Map/Stats date picker, Reports navigation and the existing magenta
selected border. Report selection, Month/Year grouping, sorting and paging live in the parent frame
across tabs.

New Coverage counts named canonical identities using all-history first/previous visits before
inclusive date filtering. It fills every intersecting month/year, including zero and partial
boundary buckets. First-ever visits enter both metrics; later past-year visits require a gap
strictly longer than the previous visit's calendar-year anniversary, with February 29 clamped to
February 28. Nonzero cells are whole-cell actions opening compact, searchable, sortable
qualifying-event dialogs. Previous visit uses the Summary table's grayed-out **n/a** for first
visits; Escape restores focus to the invoking action.

Four Stats API routes prepare/release an expiring account/session-owned report scope and read paged
bucket/detail results. Source 030 adds one private forced-RLS scope table and six narrowly granted
helpers, reusing canonical precomputed visit history. Active scopes pin contexts independently of
Map; reads use generation/ policy validation and the same read-only RR snapshot. No Map capability,
tile, geometry, source-provider request or matching job is needed for Stats.

**Cold-context follow-up:** the first live read gate found a planner failure absent on the restored
database and warm contexts. For a new context estimated as one row, PostgreSQL moved canonical
equality into nested-loop join filters and repeatedly scanned the context's identity set, exhausting
the read deadline. The corrected event helper scans history once, materializes qualifying events and
uses a full-key correlated metadata index probe. A native plan regression checks the canonical index
condition. Three independently verified, never-built live contexts subsequently returned **200**:
preparation **2.0-4.7 seconds**, summary reads **39-87 ms**. These are scoped observations, not
capacity acceptance.

Verification:

- **755 UI tests** pass, including actual Shell tab order/persistence, shared date picker
  regressions, whole-cell actions, n/a, dialog search/sort/focus, stale and late response fences,
  bounded renewal and hidden-tab polling. Type checking, production build, formatting, CSP and
  existing CSS guards pass.
- Native PostgreSQL API scenarios cover first/repeat/return histories, leap-day/ exact-anniversary
  rules, out-of-range predecessors, park/education/source-member deduplication, zero buckets,
  pagination/search and count/detail parity. Foreign sessions/accounts, expiry/revocation, context
  GC pins, failed replacements and changed generations are verified; the new cold-plan regression
  passes.
- The restricted-role catalog mutation matrix passes for the new private table and helpers. Fresh
  source migration and API/general/Coverage-worker readiness preserve source/schema/minimum runtime
  **31/31/31**, baseline **27**, ledger **0-31**; no source migration 032 is introduced.
- An independent calendar-history oracle on a protected full actual-application restore matches both
  rollups and every nonzero drill-down over two ranges: **394 summary/detail queries**, with maximum
  read approximately **99 ms** after the cold-plan fix. Names, coordinates and account identifiers
  stay private.
- Chromium and WebKit synthetic previews cover light/dark desktop, tablet and narrow viewports
  without page overflow; both engines also pass live deployed-backend count/detail,
  first-visit/previous-date/n-a, search, compact sizing, Escape/focus, tab restoration and tablet
  checks. These are not the full M11 device matrix.

Operations:

- Retained a protected **1.65 GB** application backup and restored it before the guarded adoption.
  Existing function owners/ACLs and **18 business/ledger table inventories** are preserved in both
  the initial adoption and function follow-up; existing data rows, generations/revisions, jobs and
  saved preferences are unchanged.
- Helm 81 delivered API, both shared-worker consumers and UI. Helm 82 rolls only
  API/general-worker/Coverage-worker for the plan/readiness change, preserving the UI and Martin
  pods/images. All **18 configuration UID/resourceVersion/content tuples** and both strict-TLS
  origins are preserved; all five deployments are healthy.
- Canonical Harbor `dev-20261102` tags match deployed digests. OSM content is unchanged. Owned
  verification jobs/browser servers/sessions/scopes are cleaned up, with receipts and actual-data
  screenshots retained only in protected storage.

The current private bundles are `milestone9-stats-031` and its final
`milestone9-stats-cold-plan-031` follow-up under `deploy-internal`. This initial implementation was
ready for owner review, not itself a declaration of M9 acceptance; the later
[closeout](#milestone-9-closeout) records acceptance.

## Empty Coverage Results

**Deployed 11/5/2026 at Helm 80.** Source 030 persists the applied display result as `matched` or
`no_matches`, with null reserved for unapplied state. The map API exposes `no_matches` explicitly.
Production Coverage disables empty-result row actions, clears misleading persistent focus, uses the
neutral gray circle/X and shows **No map segments matched** through the shared portal tooltip. Raw
Routes remain selectable, and a requested empty Coverage workout falls back to raw mode. No empty
focus fetch or camera fit is started. A completed empty evaluation remains successful/current for
durable job and reconciliation semantics, avoiding endless retry solely because it found no matches.

Applied-proof changes enqueue the shared deferred display coordinator even when a first empty job
writes no match rows. Classification and bounds update together; replacement with nonempty evidence
restores `matched`, while failed replacement retains prior evidence and classification. Genuine
worker/PostGIS integration tests verify first empty completion, no redundant work,
empty-to-matched-to-empty transitions, shared-copy retention, and persistence-failure rollback. The
compact projection parity and restricted-role catalog-mutation tests also pass. All 741 UI tests
pass, including both empty legacy and explicit-result behavior and all 72 readiness combinations
with and without renderable geometry. The Go suite, generated-code checks, type checking,
formatting, CSS guards and build pass.

A guarded classification-only update was rehearsed on the protected actual-backup restore and then
applied to existing results. Fourteen original table inventories, including original state fields,
raw/Coverage geometry, source data, job state, generations, revisions and ledger, pass preservation
checks; function owners/ACLs are retained. Source inventory stays **001-031**, schema/minimum
runtime **31/31**, baseline 27 and ledger 0-31. No ingest, provider, OSM or production matching job
is started by the repair.

Live Chromium and WebKit verify every affected route against the actual API/UI and real map
resources: persisted status, gray X, disabled action, exact visible tooltip, no empty focus
fetch/fit, and continued raw-route selection. Saved preferences remain unchanged; temporary
sessions/selections and the verification Job are cleaned up. Both strict-TLS origins serve the
published assets, all five deployments are healthy, all 18 configurations are preserved, and Martin
is unchanged. The existing canonical image tag is reused without review aliases.

## Mode-Specific Route Bounds

**Deployed 11/5/2026 at Helm 79.** Raw GPS bounds remain separate from four nullable Coverage extent
fields on the applied-result state. The existing deferred display coordinator maintains these from
compact path/park evidence, including name qualification and evidence removal, without rescanning
GPS or changing matching. The API returns per-workout and checked-selection Coverage bounds.
Explicit/restored focus, focused production-mode changes and Fit routes use the appropriate mode's
box; missing Coverage bounds never fall back to raw. The
[functional specification](functional-spec.md#mode-specific-route-fitting) records the camera and
empty/stale-result behavior.

The schema addition is folded into source 030. The current source inventory and
supported/schema/minimum runtime remain **001-031 / 31/31/31**, baseline 27 and ledger 0-31. A
protected full application backup was restored privately before the guarded operator update was
applied to every account. Original state fields, raw routes, matching evidence, display facts, jobs,
sources, preferences, generations, revisions and ledger values passed preservation checks; function
owners/ACLs are retained. All-account stored bounds agree with an independent full matching-geometry
oracle, including null extents for empty evidence. No import, provider access, OSM update or
rematching is triggered.

All 734 UI tests, `go test ./...`, generated-code checks, type checking, formatting, CSS guards and
the production build pass. Targeted actual PostgreSQL/PostGIS tests cover deferred projection
parity, metadata changes, restricted-role readiness/mutations and API selection
isolation/membership. The membership fixture explicitly supplies drawable components instead of
depending on old synthetic GPS jumps exceeding the spatial continuity limit. Live Chromium and
WebKit verify the owner-reported route with real basemap and private resources: distinct boxes,
padded viewport containment, row/card/union fits, both mode transitions, and no capability renewal
or saved preference writes. Owned browser sessions/selections and the verification Job are cleaned
up.

Only API, both shared-worker consumers and UI roll; Martin remains unchanged. Both strict-TLS
origins serve the exact published assets, all five deployments are healthy, and all 18 configuration
fingerprints are preserved. Harbor's existing canonical tag is reused without dated/review aliases.
These are scoped functional and preservation checks, not a new capacity or latency certification.

## Route Checkbox Tooltip Focus Restoration

**Harbor cleanup 11/4/2026:** all four application repositories retain their current release image
and its current SBOM/provenance artifacts. Twenty-one obsolete artifacts and two extra aliases are
removed. `dev-20261102` is the only remaining image tag in each repository, matching the current
deployed references; the UI's additional `dev-20261104` alias is removed. Helm revision 77 and all
running digests remain unchanged and all five deployments are healthy. Registry garbage collection
is not triggered by this scoped artifact/tag cleanup.

**Deployed 11/4/2026 at Helm 77.** Pointer Apply/Cancel returns focus to the bulk checkbox without
reopening its help. This checkbox opts into keyboard-only focus activation; hover remains available,
pointer leave dismisses it, and keyboard Apply restores the keyboard help. Other tooltip callers
retain their existing focus behavior. Three regression tests reproduce both mouse failures before
the fix and retain keyboard return behavior.

All 302 focused Map/checkbox/tooltip tests, type checking, CSS guards, formatting and the production
UI build pass. Chromium and WebKit candidate checks verify both viewport sizes against the live
backend with real map resources. Live desktop/mobile Chromium repeats mouse Apply/Cancel, delayed
no-reappearance, mouse movement, hover re-entry/leave and keyboard Apply checks against the deployed
image. Saved preferences remain unchanged and owned verification capabilities and the temporary
session are cleaned up. Only UI rolls; all five deployments are healthy, both strict-TLS origins
serve the published bytes, and all 18 configuration fingerprints and four non-UI pod identities are
preserved.

## Route Checkbox Tooltip Offset

**Deployed 11/4/2026 at Helm 76.** The revised three-line checkbox help text is preserved, and only
that portal tooltip moves up 2px. Type checking, formatting, 28 focused checkbox/tooltip tests and
the production UI build pass. Live desktop/mobile Playwright checks verify the exact -2px placement,
three rendered lines, unchanged picker anchoring and real basemap rendering without resource stubs
or saved preference changes. Only UI rolls; all five deployments remain healthy, all 18
configuration fingerprints and four non-UI pod identities are preserved, and both strict-TLS origins
serve the exact published assets.

## Route Picker Timing, Alignment And Help

**Deployed 11/4/2026 at Helm 75.** The type-picker hold threshold is 500 ms, and the panel's top
edge aligns with the scrolling routes list while retaining the full frame's left edge and width.
Other dropdown offsets remain 12px. The native checkbox title is replaced with the shared portal
tooltip, using 16px text and the requested three-line pointer/keyboard guidance. The actual checkbox
links to the description; no extra tab stop is introduced, and help hides while the picker is open.

All 725 UI tests, type checking, CSS guards, formatting and the UI build pass. Chromium and WebKit
candidate checks verify both desktop and mobile geometry, the three rendered tooltip lines and real
basemap rendering. Authenticated live Chromium repeats those checks against the deployed image
without resource stubs or saved preference changes. The rollout changes only the UI image, preserves
all 18 configuration fingerprints and four other pod identities, and leaves all five deployments
healthy. Both strict-TLS origins serve the exact published assets; owned verification capabilities
and the temporary session are cleaned up.

## Dropdown And Keyboard Focus Polish

**Deployed 11/4/2026 at Helm 74.** Only the UI image changes. The existing global tag and all other
image pins, resource/scheduling settings, database schema and 18 configuration fingerprints are
preserved. API, general-worker, Coverage-worker and Martin pod identities and restart counts remain
unchanged.

Focus rings follow keyboard navigation rather than pointer focus. Preferences uses accessible styled
selects aligned with the trigger's left/top edges and width. Summary/Map date menus and the Map
base-map menu match their controls and open 12px below them. The one-second workout-type picker
matches the full route frame, uses equal 12px action insets/gap, and stays in the mobile dialog's
accessible subtree. Data Sync Operation/Status panels share the full filter-row anchor and width;
the control gap matches the surrounding card insets.

The 724-test UI suite, type checking, CSS checks, formatting and production build pass. Chromium and
WebKit candidate checks pass at desktop and mobile sizes with the live backend and real basemap
resources. Authenticated Chromium checks repeat the geometry, keyboard focus and map-rendering
verification against the actual deployment without UI, worker or tile stubs. Both strict-TLS origins
serve the exact published UI bytes. Verification leaves saved preferences unchanged and removes its
owned map capability and temporary session.

## Custom Date Ranges And Workout Type Selection

**Deployed 11/2/2026 at Helm 73 using `dev-20261102`.** The account lifecycle foundation includes
the bounded recent custom date range list and its 1-5 preference (default 3). The
source/schema/minimum runtime remains 31/31/31, baseline 27, ledger 0-31. A guarded, rehearsed
update installs the same preference columns on the existing database and seeds an existing explicit
default range without changing prior preference values, account generations or functions.

Summary and Map share the persistent unique MRU list below **Custom...**; an explicit range keeps
its checkmark on **Custom...**. The Map bulk checkbox retains normal all/none behavior and opens
**Show workout types** after a 1.5-second hold. Its dropdown aligns with the checkbox and uses the
other dropdowns' 8px gap. Draft type selections apply atomically; compact Cancel/Apply actions,
outside click and Escape retain normal dropdown behavior.

Fresh native installation through 031, account persistence/concurrent update tests, restricted
API/worker/Coverage-worker readiness, the Go suite and vet, the UI build and generated contract
checks pass. The 718-test UI suite and desktop/mobile browser proof cover the unchanged UI source
included in this release. Both strict-TLS live origins serve the exact published UI bytes. All five
deployments are healthy and all 18 configuration fingerprints are preserved; only four intended
deployment images change.

Authenticated live desktop/mobile UI checks pass for the history menus, 1-5 preference choices and
the type dropdown's unchanged checkbox state, exact left-edge/8px anchoring and compact actions.
This is a DOM/control check with public provider resources and private tile bodies stubbed, not a
new map-rendering performance claim. Existing preferences remain unchanged; the temporary owned
session, map capability and verification Job are cleaned up.

## Consolidated Source And Tooltip Scroll Ownership

**Deployed at Helm 72 using `dev-20261101`.** Raw spatial continuity is defined in 009 and used by
010; the complete tile pipeline is `031_tile_rendering.sql`. Current startup accepts only
schema/history 31 and its exact object/privilege profile. The fresh native installation and guarded
PostgreSQL geometry/auth/count tests passed. A protected-data rehearsal verified catalog
reconciliation and exact checkpoint recovery before the coordinated live cutover.

The live function catalog matches the fresh reference. Business table identities, account
generations and retained ledger rows were unchanged; sequence high-water was preserved. The
completed route repair was not repeated. Matching API, worker, Coverage-worker and UI consumers are
healthy. Martin restarted with only current canonical sources while retaining its image, pool/cache
and resource settings. All 18 configuration fingerprints and application sizing settings are
unchanged. Both strict-HTTPS origins match the frozen UI distribution.

Portaled tooltips now have one active owner. Captured scroll rechecks the element under the
remembered pointer, so disabled rows cannot retain stale hover bubbles. Scroll/resize handlers
cannot reactivate a superseded tooltip; keyboard-focus and same-trigger hover overlap remain
supported. The actual authorized wheel-scroll reproduction changed from accumulating stale bubbles
to at most one, with none remaining after leaving the list. This is separate from latency/capacity
acceptance.

Full **708 UI tests**, including **271 MapPage** and **14 Tooltip** tests, and the full Go suite
passed. Current images and their provenance remain under the new tag; explicitly requested registry
cleanup removed non-current artifacts and old tag aliases after successful deployment. Historical
image rollback availability must not be assumed after that cleanup. No broad registry garbage
collection was triggered. Detailed operational evidence stays private.

## Raw Route Continuity And Overflow Tooltips

The current raw-route policy belongs to 009/010 and is deployed through the normal fenced ingest
summary writer. Original observations, file hashes and Coverage matching versions are retained.
[ADR 0015](decisions/015-route-continuity-and-preserved-observations.md) explains why spatial
splitting follows, rather than resets, temporal components.

An explicitly approved account-scoped scan found timestamp-baseline blind spots. The selected repair
was rehearsed against private derived data, then applied in an atomic guarded transaction with
geometry preimages retained. Original point row hashes and workout metadata stayed unchanged.
Independent edge-multiset comparison retained every non-gap edge; exact and LOD chunk projections
matched their builders. An account-wide derived-geometry verification found no remaining connections
over the spatial limit. Already proven Coverage evidence/states and unstarted/no-evidence states
were preserved; no provider reimport or unnecessary Coverage campaign was started. Detailed
account/date/location manifests remain private. Other accounts are not claimed as historically
backfilled.

The focused raw renderer applies the same spatial limit to its original-point response.
Authenticated browser checks on the reported cases verified loaded, visible focus sources without
oversized connections. Separate actual authorized tile probes checked eligible gap-only locations; a
location also containing valid observed geometry was not falsely required to be empty. These are
continuity checks, not latency/capacity certification. Runtime providers/styles and isolated
software-browser limitations are retained in private evidence.

Road Coverage values remain inside padded cells. Styled full-text tooltips appear only for truncated
values, use a single line, and paint above the modal dialog. An actual authenticated
before/candidate/deployed hover reproduced the previous stacking failure and verified the correction
at desktop and narrow widths. Temporary verification sessions/selections and the native operator Job
were cleaned up. All 18 configuration identities/content fingerprints and application resources
remain unchanged; both strict-HTTPS origins match the frozen UI assets.

Source checks passed **706 UI tests**, including **271 MapPage tests**, full Go tests, vet, CSS
guards and production typecheck/build. Isolated real PostgreSQL tests covered pure splitting, source
preservation, idempotence, stationary runs, private ACLs and the real fenced ingest writer.
Historical milestone acceptance and raw-rendering performance limitations remain separate.

## Tile Rendering And Delivery (031)

The complete current tile contract is consolidated in 031. Historical Helm-67 delivery measurements
retain their checkpoint scope; completeness was observed, but dense high-zoom raw completion was not
a latency acceptance. Those results do not define an alternate runtime or migration profile. OSM
remains independent.

The [tile contract](functional-spec.md#tile-delivery) records whole-component LOD bands,
cold/generic-plan bounded Coverage probes, display-precision deduplication, the public-API browser
protocol scheduler, and four-encoder streaming gzip with final authorization after admission.
Canonical counts and exact detail/ focus remain unchanged. Synthetic compression alone reduced
**373,507 to 49,879 bytes (86.6%)**; this is not a final live latency measurement.

**Recorded source verification:** **701 UI tests**, including **267 MapPage and 46 scheduler
tests**; **9/9 native MapLibre 5.24 / Chromium 151 cases**, including 40 delayed tiles whose
admission exceeds 15 s. Full Go tests, API/config races, **24 guarded authorization cases plus eight
blocked-encoder invalidations**, vet, CSS and TypeScript/build checks passed. Generated consistency
remains stable; there are no new public OpenAPI property changes after the 65 contract. Guarded 031
SQL verification covers loops, fresh/upgrade/rollback, auth/ACL and cold plans. Incomplete
actual-clone Coverage authorization/extracted-query observations are not a complete endpoint
benchmark or an additional accepted test pass.

**Sanitized live finding:** the earlier authorized pre-fix normal/4K viewport reproduction exposed
server admission/SQL failures and exhausted the old source-wide retry budget. 66 removed the
observed HTTP errors in that run but exposed premature 15 s browser **queue** expiry. 67 separates
bounded queue wait from service time and adds bounded compression. The final canonical run reached
every target camera and loaded every required tile at settlement, with no observed HTTP/non-abort
transport errors, client deadlines or required errored tiles. Coverage 4K early/ settled
observations were complete; **dense high-zoom raw client completion was still slow, not a latency
pass**. Server time and browser time are not fully decomposed; the remaining observation is not
evidence of slow SQL. Existing CPU/ memory evidence did not justify raising resource caps.
Account/location/date/ID details, timings and screenshots stay in private ignored storage.

The run was not repeated until green, with no cache flushing or manual scope/source reload. Ordinary
background Coverage renewal retained identical context. Expected mode/zoom aborts are not delivery
errors; unavailable bodies remain unknown, not empty. Gzip reduced estimated wire transfer, with
header overhead not isolated; matched high-zoom responses retained decoded bytes and feature/layer
counts. Neither compression-latency improvement nor raw viewport p95 improvement is established.
Scheduling stalls extended nominal observation windows, precluding exact-window or
time-to-usable-render acceptance; software/remote-browser and CPU causes remain unisolated. Owned
selections/session were cleaned up and preferences/account/source generations preserved. See the
[scoped final result](coverage-acceptance-results.md#tile-delivery-status-031).

M8 remains closed; this is not M12 capacity acceptance or a universal production SLO. Dense raw
client completion remains the next investigation, not a demonstrated need for more server resources
or changed request-rate/timeout/body limits. No benchmark/test rerun, database call or operational
execution occurs in this documentation task.

## Tile-Local Map Optimization (031)

**Historical Helm-65 checkpoint; the foundation remains deployed.** Current schema/delivery status
is recorded in the [031 follow-up](#tile-rendering-and-delivery-031).

**All six optimizations implemented and deployed for both maps at Helm 65.** The user-approved
forward-only [031](database-migrations.md#coordinated-rollout) raises source
`SupportedSchemaVersion`, schema and minimum runtime to **31**, retaining baseline **27** and ledger
**0-31**. Historical **001-030 are byte-identical**. At that checkpoint live was **Helm 65 / APP
31/minimum 31 / OSM 10/minimum 10**, retaining the revision-64 UI fix and unchanged SVG. Historical
pre-squash `031_ingest_reprocessing` is unrelated to this new tile migration.

The [tile contract](functional-spec.md#tile-and-focus-responsiveness) records projected private
chunks, local clipping/LOD, source-scoped Coverage deduplication, independent exact focus, bounded
UI geometry caches, and API payload cache/coalescing/admission. Canonical whole-range counts,
original GPS/evidence and exact Coverage-focus GeoJSON are unchanged. Default occupied delivery
slots remain four with a separate six-body-job ceiling even when configured concurrency allows 16.
New private Helm settings and tile-role SQL defaults are installed; Martin caching stays off.

**Recorded local verification**, using guarded synthetic loopback PostgreSQL **18.6 / PostGIS
3.6.4**, passed native fresh and 30-to-31 migrations, transactional rollback/forward-only history,
partial/reversed/overlapping evidence, gaps/dots, duplicate workout separateness, buffers/LOD,
canonical-context invalidation and runtime ingest fences. Catalog readiness verification recorded
**792 cases**. Actual tile-role `pg_sleep` and lock-wait checks verify the **4s SQL statement /
250ms lock** bounds; HTTP abort is not proof of instantaneous SQL cancellation.

Existing API/config full race checks and new cache-authorization integration checks passed,
including blocked-transport/slow-writer body-slot lifetime tests. Final-source verification passed
**651 UI tests**, including **263 MapPage tests**, the CSS guards, production build, full-repository
Go tests and vet, generated OpenAPI consistency, Helm tests and chart checks. The build retains its
chunk-size warning. OpenAPI focus metadata now describes the actual canonical/source properties, and
signal cancellation reaches the tile-service lifecycle. Database integration checks ran separately
against explicit disposable endpoints; passing the ordinary Go suite does not mean every opt-in
operational fixture executed.

**Approved deployment receipt:** native migration under the actual role took **50.77s**, Job
**67.65s**, bounded by **90s statement / 500ms lock**. Existing Goose tuples were preserved and 031
appended at row **55**, high-water **55**, without reset. Native full readiness passed under the
actual API/general-worker/Coverage-worker roles before writers started and after rollout. Fresh
actual tile login verified `row_security=on`, **4s statement / 250ms lock / 5s idle transaction**
limits. Martin's controlled zero-to-one restart refreshed connections while preserving its **1.15.0
pin, pool 4 and cache off**.

Three new API/UI/shared-worker images under the original `dev-20261020` tag serve four consumers.
All five application Deployments returned to their original **one replica**, healthy with **zero
restarts** at verification. Separate OSM pins, settings and pod identities were unchanged. Of **18
configuration specifications**, **17 are unchanged**; the API ConfigMap retains its UID and adds
only the seven tile settings. The UI checksum changed intentionally through the shared API template
hash; actual nginx ConfigMap bytes are unchanged. Runtime packaging permissions were corrected
without changing dependency versions or asset bytes.

Authoritative business-data fingerprints across **95 tables / 305 buckets** were unchanged; raw GPS
was **not dumped, scanned or hashed** by this proof. Actual-data native Up rehearsals took **40.866s
/ 45.053s**. The bounded consistent read-only snapshot excluded raw points and was **not a full
backup**. Guarded pre-writer catalog-checkpoint restoration passed twice at approximately **152s**,
restoring the exact old catalog without `CASCADE` and preserving sequence high-water. **No recovery
ran live; resumed writers make that pre-start checkpoint ineligible now.** It is not an ongoing
rollback guarantee. Actual dataset and storage metrics remain private;
[migration recovery limits](database-migrations.md#coordinated-rollout) apply.

Both strict-HTTPS origins served HTML and all **eight frozen assets** with matching hashes. No owner
UI login, session, selection or provider was created for this verification. **Authenticated tile
smoke and viewport capacity are not claimed in this deployment record.** Actual signed-in browser
validation, parallel bursts, p95, initial usable render and focus latency remain separate gates, not
missing implemented optimizations. The
[synthetic comparison](coverage-acceptance-results.md#tile-local-source-verification-031) still
proves cardinality, not endpoint p95 or a speed multiplier. M8 remains closed with its original
acceptance/browser receipt; no new M8 pass or M12 capacity certification is implied. This
documentation closeout performs no operational execution and does not rerun the recorded tests.

## Metadata-Driven Coverage Reconciliation

**Implemented and deployed at Helm revision 62; initialization and live unchanged-cycle acceptance
PASS.** [ADR 0014](decisions/014-metadata-driven-coverage-reconciliation.md) records the design and
motivation. This is an additional behavior change, not just the source-history mapping; deployment
verification is not steady-idle acceptance.

APP **029** now includes independent selection and successful applied-match proof, exact
point-mutation tracking, transaction-coalesced account wakes and queue-only recovery that preserves
campaign cursors. Metadata filtering precedes GPS; valid selection permits generation-only rebinding
without GPS, while real selection/input changes still receive bounded resolution. Matching identity
includes immutable rules, sampling, path policy, minimum traversal and production contract. Only
actual successful `applied`/`no_evidence` persistence stamps applied proof; exact retained
successful history can initialize it, never invent an old negative catalog baseline. Unknown initial
selection proof may cost one bounded bootstrap.

The default **30-second idle catalog-head/claim poll** does no GPS/ROI or unchanged observation DML.
The former **24-hour scan no longer triggers work**. Executor claim/preflight/health queries remain;
near-idle is not zero database traffic. Neither this cadence nor its acceptance target is the UI's
10-second Running-job poll. Necessary queued bootstrap/input/catalog/matcher updates must drain
before assessing application-attributed idle CPU; no arbitrary five-minute guarantee is claimed.
Failed/canceled targets keep existing retry/cancellation authority.

Separate OSM **010** adds transactional singleton catalog-head proof and generated boundary SHA/area
at catalog-write time. The full fingerprint remains legacy compatible; selection fingerprint covers
all catalog IDs/configuration/boundaries and configured-active presence but not replacement
generation numbers. Unchanged catalog/head updates are suppressed. Replica event/revision floors and
one Repeatable Read snapshot reject stale observations without strict-policy fallback. See
[migration contract](database-migrations.md#changing-matching-or-display-contracts).

**Verification:** the selected real PostgreSQL matrix passed: baseline run **25 top-level / 152
subtests**, then review run **26 top-level / 45 subtests**. These are separate, overlapping run
scopes, not counts to sum as unique cases. The campaign-counter correction additionally passed **14
top-level / 29 subtests** in its own overlapping PostgreSQL run. Full **`go test ./...` PASS** is
also recorded. Isolated verification used PostgreSQL **18.6**. Actual OSM native Up on PG 17 and
primary/two-standby **10/10** verification passed, but do not establish a full PG 17 matrix or
completion of all historical races. This documentation task does not rerun those tests.

The approved review fixes preserve a due N+1 campaign when N completes, fence `selectionPolicy`, and
defer only typed route-local ROI failures for five minutes under mutation/input CAS, with a
30-second default ROI budget. Other routes keep progressing; systemic/cancellation/lag failures are
not swallowed. Readiness checks the exact primary-key/index contracts of all four private tables.
See
[failure semantics](decisions/014-metadata-driven-coverage-reconciliation.md#failure-semantics-and-readiness).

**Initial cutover:** Helm **61**, APP schema/minimum **30/30**, baseline **27**, ledger **0-30**,
retaining original ledger rows and Goose row-ID high-water **54**; OSM schema/minimum **10/10** on
primary and two standbys. Native API/shared-worker/OSM images use the original tag; UI/Martin are
unchanged, all **18 configuration specifications** are preserved. No manual application jobs or
provider operations were started. The higher-numbered APP history cutover is recorded separately in
the private operator bundle, not implemented as runtime compatibility branches.

**Current correction:** Helm **62** allocates genuine campaigns above every global/account revision,
avoiding a legacy completed counter that could otherwise mask new initialization work. A separately
recorded one-time metadata update schedules only accounts with missing initial proofs; healthy
accounts are not reset. Schemas, ledger, existing application data and configuration specifications
remain unchanged. Its selected PostgreSQL regression scope is recorded above.

**Preservation boundary:** before restarting writers, recorded checks verified original
context/region projections, roles, sequence states and old-table counters, including zero forbidden
APP old-table DML in the owned transaction. This is bounded metadata/projection proof, not a full
raw-data backup or hash, nor a blanket data-loss guarantee. Fallback image pins were retained at
deployment; older Harbor artifact deletions mean that receipt cannot establish current registry-wide
rollback availability. Reverify actual artifacts before relying on rollback.

**Initialization and bounded unchanged-cycle acceptance PASS.** Canonical metadata, checked before
and after the probe, proves every eligible route has valid current selection proof. All campaigns
are complete and unclaimed, with no active application jobs, dirty keys, pending handoffs, prepared
work or wakes. The existing initializer completed without a duplicate pass.

An authorized temporary native operator invoked the exact deployed
`NewCoverageReconciler(...).RunOnce` three times with fresh reconcilers, actual restricted worker
credentials and unchanged production options. Each returned `worked=false`; only the expected
catalog/control operations were traced, with no GPS snapshots, canonical hashes, ROI,
coverage-context or job-creation queries. Row/xmin fingerprints and settled APP/OSM table counters
show no row changes. Connection/standby checks below pgx tracing are not included in the traced
query count, and shared statistics/CPU are not attributed exclusively to the operator. No forced
campaign or optional all-route-query timing is claimed. See the
[repeat procedure](decisions/014-metadata-driven-coverage-reconciliation.md#repeatable-unchanged-cycle-verification).

Services, pods/images, configurations and schemas remained unchanged; the native probe, staged TLS
files and probe connections were removed. This verifies bounded unchanged-state behavior, not map
scaling or production capacity. Existing M8 and historical 34/60/57 receipts remain untouched.
Private user counts, workout dates/IDs, GPS, job IDs and incident measurements/timings are not
published. No code or live operations are performed by this documentation change.

## Ingest Phase Progress Follow-Up (029)

**Source-30 cutover completed at revision 61; revision-60 evidence below is historical.**
[029 ingest status reporting](database-migrations.md#adopting-contract-changes) combines phase
progress with outcomes, filtering and reprocessing; **030** combines compact and canonical display.
Final source/runtime `SupportedSchemaVersion=30`, schema/minimum runtime **30**, baseline **27**,
ledger **0-30**; **001-028 unchanged**. See the
[source history mapping](database-migrations.md#current-source-layout).

Data Sync shows actual worker activity, not a phase guessed from elapsed time or file counters.
Approved technical keys and user-facing text are:

- `resuming`: "Resuming incomplete sync job."
- `preparing`: "Preparing to read workout files."
- `discovering`: "Looking for workout files that need to be processed."
- `importing`: "Parsing workout files and importing new and changed workouts."
- `analyzing_imported_routes`: "Analyzing map data for imported routes."
- `analyzing_existing_routes`: "Analyzing map data for existing routes."
- `updating_time_zones`: "Determining and updating workout time zones."
- `cleanup`: "Cleaning up temporary files."

Route-analysis phases show **Routes checked** from actual acknowledged checks; when the denominator
is unknown, only the current count appears, not a fabricated total or percentage. File-counter
completion is not job completion, and cleanup does not imply success. Required persisted phase
Events preserve fast steps between polls independently of optional diagnostic limits. Detail uses
the latest current-attempt phase by event identity, with no guessed or fabricated history for legacy
jobs. Source-aware phases appear in source detail and at the root, with separate source labels when
multiple sources are active rather than an invented single root phase. Cancellation and terminal
status take precedence.

Running detail polls every **10 seconds** at the default setting (or faster if configured); queued
detail and history retain the default **30-second** cadence. Terminal ingest stops interval polling,
and background detail polling pauses. After a successful detail refresh, the open Files page and,
when phase activity exists, Events refresh without resetting the current page; failed detail
requests do not trigger those refreshes. Separate responses are not an atomic snapshot. Logs remain
manual-refresh only.

## Canonical Display Identity (030)

Named display identity uses region + normalized actual DISPLAY name/place, excluding
kind/class/components and internal jurisdiction IDs. PostgreSQL 18 UTF8 `pg_c_utf8` pins
NFC/casefold and explicit White_Space normalization; directions, accents and punctuation survive.
Length-prefixed versioned SHA-256 UUIDv 8 keys retain normalized fields for collision rejection;
unnamed sources remain kind/UUID-distinct. Mixed named park/path members share one canonical group
with park-preferred presentation and retained source provenance.

Date-context membership resolves all historically eligible sources, including history-only fallback.
Distinct-workout union precedes range/all-time summaries; only in-range-visited groups are returned.
List, point stats, stored whole-group detail, focus and all four tile layers share ready context
IDs/metadata/counts and actual matched geometry, never invented bridges. Selection JSON and all UI
cache guards carry policy/revision. Server contexts are scoped by account, generation, revision,
dates, policy and locale, with eight soft unreferenced contexts plus active pins. All source inputs
defer/coalesce revision and public generation once per account/transaction, preserving
rollback/deletion and both READ COMMITTED commit orders / Repeatable Read serialization rejection.

The click-highlight follow-up below is deployed with this release. Its **521 UI tests** receipt and
the later focused **219 MapPage tests** receipt are historical checkpoints, not new full-suite
passes. The focused run covered display policy/revision cache invalidation and mixed-source hit
provenance; it does not by itself establish database-backed or deployed-browser proof.

This is not an OSM derivation/matcher/path-policy bump: **no OSM regeneration, download or route
rematching is needed**. Coverage recomputation here means canonical read-model context warm/rebuild
from existing evidence, not new route jobs. See
[architecture](functional-spec.md#canonical-display-identity),
[functional contract](functional-spec.md#canonical-display-identity),
[migration requirements](database-migrations.md#changing-matching-or-display-contracts) and
[release requirements](implementation-plan.md#canonical-display-identity-030).

## Click-Highlight Follow-Up

Latest [MapPage source](../ui/src/user/map/MapPage.tsx) closes Road Coverage and focuses the mounted
canvas immediately on entity-click intent. Uncached detail shows transient loading/**Cancel**
feedback in a bottom map banner, visible on desktop and mobile at **z-index 7**, below tooltips at
**8**. Errors and the **30-second** request timeout show map-level **Retry / Close**, with manual
Retry and no hidden detail retry. Exact geometry and expanded fit bounds arrive before any fit; the
existing **350 ms** camera animation and immediate white blink are retained. The existing
**three-second** highlight countdown waits for camera/tiles readiness, retaining the bounded
fallback.

The existing detail endpoint in [the map API](../api/internal/user/maps/maps.go) retains its
response and six query arguments. Current source calls the stored
`app.map_selection_coverage_entity_detail`, retained in source 030 with canonical whole-group
geometry, rather than the earlier API-local source-only query. Metadata gates geometry through the
correlated `LATERAL`/`OFFSET 0` barrier in one statement snapshot; denied metadata cannot start
geometry work. The transaction remains read-only with critical `SET LOCAL jit=off`, not a global
setting change. This stored-reader contract belongs to combined source 030.

The independent successful-detail LRU cache is limited to **8 entries / 8 MiB of UTF-8 serialized
JSON**, with a fixed **five-minute TTL from load** and no hit extension. This is serialized
accounting, not a heap guarantee; oversized detail is displayed without caching. No bulk geometry
prefetch is added. Latest-request and selection/generation/range, deletion, subset and
mode/diagnostics/refresh guards isolate results, now including display policy/revision. Context
changes clear detail state/cache; stale work, abort, Cancel and unmount cannot surface late UI
errors, cache late responses or trigger recovery. The same installed geometry avoids redundant
source `setData`; style/source replacement reinstalls it. Reopening Road Coverage cancels pending
detail rather than allowing completion behind the dialog. Late 200, 503 or 404 responses cannot fit,
cache, invalidate the bulk-table cache or automatically refresh the capability after reopen.
Already-completed detail cache entries and highlights are preserved. A current 404 invalidates
detail/table caches and leaves visible Retry feedback. Manual Retry refreshes the capability; the
user reopens the table and chooses again, without replaying the stale click. The separate
hover-stats cache and bulk-table cache/client-side paging are unchanged.

At the earlier click-only checkpoint, focused verification passed **203 MapPage tests**, covering
the click flow, cache bounds/TTL, context/cancellation and reopen guards, and highlight source
lifecycle. API regression coverage includes query/geometry parity and authorization checks. Final
`make verify` and full uncached Go race checks passed, with all **521 UI tests** passing. This is
not a fresh combined-source receipt. Separate restricted-role PostgreSQL integration runs passed
query/geometry/fit parity and denied-query execution checks under race detection; database-gated
skips in broad suites are not counted as integration passes. Real MapLibre checks covered immediate
dismissal, pointer-accessible loading/Cancel/Retry/Close feedback, cache reuse, style replay, and
late-response isolation on desktop and narrow layouts. These earlier receipts retain their original
scope; current deployment and final browser acceptance are recorded separately in
[M8 closeout](#milestone-8-closeout). No private data or operational measurements are included. See
the [functional contract](functional-spec.md#click-highlight-follow-up) and
[architecture](architecture.md#private-map-rendering).

## Coverage Display Optimization

Full protected pre-32 database/role backups and matching old image exports remain retained.
**Image-only rollback is unsupported**: recovery requires the matching pre-32 database restore and
old images together. Technical implementation is now deployed; scripted deployed-browser
verification passed. Owner acceptance/milestone and capacity remain separate. Private owner data and
actual performance measurements stay private.

Scripted verification used real deployed responses, not mocked browser data. One bulk request loaded
the complete result; returning to the cached dialog restored the same page without additional HTTP
requests. Actual hover popups used targeted stats without geometry, and cached revisits needed no
further stats request. Desktop and two mobile layouts passed inset alignment within one-pixel
tolerance, with zero observed alignment delta, and popup stacking above the legend, navigation and
attribution. Strict-HTTPS entry checks passed, and loaded asset bytes matched the final image.
Logout invalidated the verification session while existing principals, passwords and sessions
remained unchanged. These are scripted deployed-browser results, not explicit owner milestone
acceptance or capacity certification.

### Deployed Read Contract

The list reader uses normalized compact workout/path/entity qualification partials, independent
regional-park context and independent park bounds. It deduplicates display-entity/workout visits
before counting and retains live metadata, visibility, date and applied-result joins. One dataset
serves named and custom ranges and all-time history, not separate year/month materializations.
Logical deletion is visible before physical cleanup, and failed rematching retains the prior applied
result.

Transaction-local dirty keys coalesce evidence changes and old/new segment-source invalidation. The
deferred flush serializes per account before expanding segment keys to workouts, then rebuilds
affected projections once as a set. Evidence and projections commit atomically;
maintenance/serialization failures propagate rather than publishing partial replacements. Combined
source 030 coalesces display revision and public generation once per affected account/transaction.

The API and map client use one bounded `bulk=true` load with one coverage-function evaluation,
limited to **50,000 entities / 64 MiB uncompressed JSON including metadata**. Overflow returns 422
`bulk`/`limit`, with no partial results or partial cache. Client-side search, unnamed filtering,
sorting/tie-breaks, preference-sized paging and the five-minute range/generation cache remain
unchanged. Default API pagination is retained. The
[architecture](architecture.md#coverage-and-reporting) and
[migration requirements](database-migrations.md#changing-matching-or-display-contracts) define the
deployed contract and verification boundaries, not live measurements.

Hover now calls the targeted `GET /api/maps/{mapSelectionId}/coverage/{entityKind}/{entityId}/stats`
reader and receives `RoadCoverageEntity` without geometry or expanded fit bounds. Click highlights
still fetch full detail. Compact facts are restricted by entity before aggregation, with
entity-first indexes inside account scope. Candidate workout IDs also bound the live eligibility
work, without dropping independent context-only or bounds-only contributors. Live eligibility,
education deduplication, counts/dates/navigation ties and the detail reader's canonical
park-geometry availability are preserved. The API-only security-definer reader has a fixed search
path and `jit=off`; structural readiness checks exact body fingerprints, catalog definitions,
ownership and ACLs rather than trusting the schema number alone. The compact list reader also
disables JIT.

The deployed timing follow-up starts an uncached lookup after a brief stable hover, while retaining
the full visibility dwell and bounded server-503 retry. A separate canvas-local **128-entry LRU /
five-minute** cache includes selection ID, generation, resolved dates, entity kind and ID; cache
hits still dwell and do not extend TTL. Policy/revision also scope cache identity. Context changes
clear cached stats and abort stale lookups. Entity changes, canvas exit, window blur and a hidden
document cancel popup visibility; an already-started same-context lookup can finish into the cache.
Returning reuses cached or in-flight stats without a duplicate request. Inactive hovers cannot
retry, recover or restore a popup; unmount aborts lookups, clears the cache and removes all
listeners. Late results/errors cannot affect a new context. The shell's complete-result bulk cache
remains unchanged.

Shared overlay insets are **0.75rem on mobile layouts / 1rem on desktop**, with MapLibre inner
control margins zero. Legend width reserves the zoom column/gutter. Passive canvas-level tooltips
stack above legend/navigation/attribution without host stacking-context traps and use
`pointer-events: none`. Existing map sizing, sidebar scrolling and bulk-dialog layout are preserved.

### Historical Verification Receipts

The subsequent source checkpoint includes **164 MapPage tests**, with all **482 UI tests** passing.
The combined projection/stats database race run passes **three repetitions**, with full **21-field**
metadata parity against original list/detail readers, excluding only geometry and expanded fit
bounds. Coverage includes live metadata/eligibility and date edits, education deduplication,
canonical/mixed park evidence, subset independence and authorization boundaries. UI regressions
cover dwell, bounded retry, LRU/TTL, context invalidation, cancellation/late responses,
canvas-leave/blur/visibility cleanup and geometry-only click highlighting. Actual query-plan checks
show unrelated account history does not expand target eligibility. Real MapLibre browser checks
confirm responsive control alignment, popup stacking and geometry-free hover requests. These are
synthetic source-verification results, not owner-data measurements or capacity acceptance;
deployment is established separately by the accepted rollout receipts.

Relevant source checks are [MapPage tests](../ui/src/user/map/MapPage.test.tsx),
[map CSS guard](../ui/scripts/check-map-css.mjs),
[stats contract tests](../api/migrations/tests/coverage_entity_stats_test.go),
[stats database integration tests](../api/migrations/tests/coverage_entity_stats_integration_test.go),
[API integration tests](../api/internal/user/maps/maps_integration_test.go), and
[catalog readiness mutation tests](../internal/database/internal/readiness/maps/coverage_display_precomputations_readiness_integration_test.go).
These public contracts apply to all users' data; account-specific names, dates, counts, timings and
operational receipts remain private.

Migration sources now live in `api/migrations/sql/` and their contract/integration tests in
`api/migrations/tests/`. The runtime package and embedded SQL basenames are unchanged. Native and
physical-SQL migration commands, historical migration paths and idempotent reruns pass after the
move. The accepted backend-42/UI-43 rollout deployed the new runtime and migration. Its
build/full-verification receipt predates this docs-only update; no build verification was rerun or
receipt retaken.

## Early Hard-Gap Release Work

The approved matcher correction partitions the once-sampled route into continuous legs **before**
window/candidate/graph work, not in a new ingest stage. Original and sampled sequences remain
unchanged. Each leg retains primary 128-point and typed graph-exhaustion 64/32 windows, with
leg-local seam/turn/tangent scopes. One route-level `Result` retains global order/provenance, global
clipping and `Prepare` union/deduplication; minimum traversal remains per decoded chunk, never
aggregate acceptance of subthreshold chunks. Existing strict hard-gap thresholds remain unchanged.
See the
[design and verification](coverage-matcher-evaluation.md#early-hard-gap-partitioning-design).

Current-source synthetic, normal and race verification passed, including the existing 204-case
matcher golden and 27 full-result/Prepare continuous-route goldens against the pre-fix
implementation. Revision 41 deployed only API and shared-worker images, and selective failed-target
recovery was verified. This is not a new performance/capacity benchmark; historical measurements
retain their original scope. Real-case inputs, measurements and operational receipts remain private.
Existing resources, bounds, concurrency, deadlines and 6m/10m/15m timeout policy remain unchanged.

Path policy v82, sampling v1, rules v1 and `coverage-production-v1` remain fixed because this
restores intended hard-gap handling. No database/minimum-runtime change is required; the ingest
contract now in 029 is independent, not introduced or deployed by this matcher work. There is no
global cache buster or recompute. Previously successful disjoint routes are not universally
output-equivalent: leg-local window alignment can change evidence. Existing `acceptedCoverage`
remains authoritative unless explicitly rerun.

Only after the new deployment is verified may the authorized failed-route retry use the direct API
against the latest parent, requiring exactly one authoritative failed target at submission.
Otherwise stop; do not broaden the retry or rerun successes/ingestion. Automatic allowance and the
shared root budget, including manual retries, are unchanged and never reset. This docs-only work
performs no live infrastructure, credential/provider reads, replay, deployment or retry.

## Deferred Generation Fix (Source Only)

Historical pre-release checkpoint, superseded by the 10/20 release below. Its undeployed/pending
statements describe that checkpoint, not the current release.

**All new behavior is undeployed.** The user decision keeps active **001-028**, with **no active
029**. New `028_ingest_coverage_pipeline.sql` folds together the generation-lock fix, strict
eligible cohorts and mixed-failure automatic policy. `SupportedSchemaVersion`, schema and minimum
runtime are **28**, marker **27**. Live remains **`dev-20261018`, Helm revision 28,
schema/Goose/minimum runtime 28, marker 27**, with the **old contract**, not the folded behavior.
Ordinary static 027 and 001-027 stay unchanged. The earlier separate-forward-migration and
old-runtime compatibility claims are withdrawn, not rollout instructions.

The four same-name generation constraint triggers are initially deferred with their exact
events/WHEN scope, including 017's changed-current-finish-only Coverage rule. Account seeding stays
immediate; every qualifying increment remains. The early generation fence lock is removed while
identity/source/job/lease/epoch/ runtime/KEY SHARE guards remain. The historic selection helper
reads nonlocking in the same Repeatable Read snapshot as selected data; stale validation remains.
Data, counter increments, checkpoints and evidence/progress commit or roll back together; no cache
invalidation is lost. Commit tails still serialize. See the
[migration contract](database-migrations.md#data-preservation-and-consistency).

New active-ingest normal parents seal **exactly saved B new eligible matching targets**, default 25
(1-1000), globally across regions within ingest-root/source- sibling scope. Missing-map,
current/live/unchanged authoritative failed/canceled targets and deduplication do not count. Private
prepared metadata persists across files/crashes with saved B and scope, with no placeholder parent;
parent and B children seal atomically. Mixed-region parents are explicit: optional
`coverage.regionIds` is the actual union, including retries; `regionId` and `targetGeneration` are
representative anchors only. Per-route vectors, claims and admission stay unchanged. A final partial
seals only via account reconciliation after the visible root/all source siblings are terminal and
due preparation is exhausted, never active EOF. Failed/canceled roots can owe legitimate committed-
data work; normal metadata/deduplication preserves cancellation footprints.

Preparation retains bounded metadata and one coordinate route at a time. ROI uses one efficient
query per route, not per point. A trusted fingerprint of all catalog
regions/configuration/boundaries/active heads must match in the same Repeatable Read ROI lookup and
before seal; mismatch invalidates for fresh ROI, not a newly substituted vector. No cross-database
latest-state atomicity is claimed. The runner remains serial per source job, cleaning before/after
the file pipeline. Resources, semantic limits and deadlines do not increase.

At least one timeout/verified-transient eligible FAILED child enables a new latest-only automatic
attempt carrying **all authoritative FAILED siblings** with valid descriptors, including
permanent/unknown/null codes. Successes do not rerun, cancellations are not revived, and
all-permanent/unknown parents stop. The additional automatic allowance stays default **1**, range
**0-20**, durable per root across descendants/manual retries. Normal unchanged failed-target scans
cannot create fresh roots to bypass it. This new mixed policy is not live.

Earlier synthetic PostgreSQL/PostGIS lock/commit/snapshot checks and the recorded 44/44 isolated
Coverage integrations are historical, scoped evidence, **not a fresh final folded-contract or repair
pass**. The wider DB suite was not wholly green: unrelated scheduler/stale-target and API
lineage/prepared-statement fixture failures are not claimed fixed. Synthetic archived-old-28 guarded
repair checks were completed **before final proof/source**; the new-source/catalog-proof redo is
pending. No protected restore of an **actual application backup** under the actual migration role
has passed rehearsal for this new repair.

The supplied read-only matcher-core probe establishes typed parking-repair state-byte exhaustion,
not point-limit overflow. A generic stored processing-limit code and a generic lifecycle `failed`
Job Log are consistent with that cause. This is not an actual probe job, persisted diagnostic or APP
persistence receipt; exact dataset byte/point accounting stays in the existing ignored operator log.
No matcher policy or semantic limit is changed.

Native Goose validates history read-only but **does not replay applied 028**. Old-contract 28
therefore needs a new private guarded offline repair with explicit operator approval, fresh
protected backup and actual-backup rehearsal. Pause all old API/ingest/Coverage runtimes and tiles
if DDL affects their app constraints. Old apply-10/defer-6 ABIs are intentionally absent: old
runtime-28 readiness fails; new runtime-28 readiness requires private builders. Numeric version 28
does not permit rolling reuse of old images. Preserve ledger 0-28 IDs/timestamps without
DML/rewrite, data, matcher roots/budgets, sources and credentials. Retain old artifacts/backups;
incompatible-image rollback needs the old DB contract and images, not images alone. Private operator
evidence owns repair SQL and receipts; no public old-contract archive or active compatibility
fixture is added.

Policy remains `coverage-production-v1`, **500 m CPU / 256 MiB**, **two lanes**, admission
**2/2/2**, **one per reader**, **6 m/10 m/15 m**; no worker transaction retry or deadline allowance
is added. The prior **346-test UI follow-up remains undeployed**. Chart semantic work remains
**frozen/not started**. No live apply, deploy, source/provider call, import or manual retry is
performed by this docs update. Dataset-specific probes and counters stay private; source completion
is not settled Coverage, final yearly metrics or owner acceptance.

## Pipeline Deployment (10/18/2026)

This section records the **old deployed contract**. Its scan-threshold, source-EOF flush and
region-grouping behavior is historical, not the new folded-028 design or proof that the new contract
is deployed. Its pending owner-acceptance wording is superseded by
[M8 closeout](#milestone-8-closeout).

The completed historical ingest and available-map Coverage proof satisfy the pipeline feature gate.
**`dev-20261018` is live at Helm revision 28**, schema/Goose **28**, minimum runtime **28**, marker
**27**. Deployment completed **10/18/2026, 11:41:16 PM PDT** (`2026-10-19T06:41:16.445Z`); genuine
read-only postdeployment verification completed at 11:44:01 PM PDT (`2026-10-19T06:44:01.695Z`). No
further owner import was needed to unlock the pipeline.

All five deployments have desired/updated/Ready/Available replica counts of one. API, worker, UI and
operator OSM images were rebuilt and published under the requested tag; exact configured references
and runtime image identities passed verification. The standalone Martin public image and full
specification are unchanged; its pod restarted when the paused deployment resumed. The operator OSM
image remains Job-only, not an extra normal deployment.

The native migration succeeded and applied **only 028**, without replaying 027. Read-only history
proof confirms applied ledger rows 0-28 and retained IDs/timestamps for 0-27. Preservation checks
cover original-column projections/full-column hashes across all 78 existing app tables, with source
credentials, job payloads/history and consumed retry budgets unchanged. Actual API, general-worker
and Coverage-worker database login sessions passed the frozen runtime-readiness contract through
real pods; both public origins passed strict TLS and health checks. Verification made no
application/database writes, source checks or cloud-authentication probes and started no imports.
Stored source state remains connected with auto-sync disabled; this is not fresh proof that Apple
authentication remains valid.

Protected last-known-good backups and old image pins remain retained. Runtime-27 images cannot be
rolled back alone against minimum-runtime-28 data; rollback requires the coordinated protected
database/image recovery procedure.

- At this release, active migration source was **001-028**. Ordinary static 027 advances 26 to 27;
  it has no legacy dispatch or archived-fixture dependency. New 028 implements the pipeline and
  requires schema/minimum runtime **28**, retaining `migration_baseline=27`. Earlier staged 028 work
  is retired history.
- The native CLI holds its advisory lock, runs read-only `ValidateHistory`, then Goose Up. Canonical
  27 advances through 028 without replaying 027. Unknown histories fail closed for manual private
  preparation; normal protected backups and coordinated rollback boundaries remain required.
- `worker.coverageBatchSize` / `WORKER_COVERAGE_BATCH_SIZE` defaults to 25 and validates 1-1000.
  Postcommit/file-cleanup handoff gates the outstanding normal and adopted union, flushes the final
  partial cohort and keeps files atomic. A synthetic compatible 63-route file yields 25/25/13;
  missing maps, deduplication and region/matcher grouping can produce smaller parents.
- SQL counts all children, including terminal/superseded rows, against each parent's creation-time
  capacity. Only compatible queued normal roots coalesce; new configuration affects new parents.
  Retries preserve only eligible failed/ canceled predecessors and inherited capacity, never fresh
  top-up routes. A three-child retry under B=25 remains separate from a fresh 25-route normal root.
- Durable receipts, full-input canonical CAS and lease/ownership fences protect replay. APP
  transactions close before OSM work; metadata-only cohorts retain only one route's compact
  coordinates at a time. Raw readiness covers 0-250,000 points; the unchanged 50,000-original-point
  matcher ceiling produces a typed permanent Coverage failure rather than a source-ingest failure.
  No-GPS adoption acknowledges without a matching job.
- Account recovery drains committed terminal failed/canceled source obligations, protecting active
  underfull cohorts. Ingest cancellation does not erase those obligations or cancel existing
  Coverage jobs. Ordinary unchanged failed targets cannot reset retry budgets; only distinct
  adoption authorizes force refresh. Typed transient readiness errors persist one-hour deferral;
  every error branch must qualify within a 256-node walk, otherwise the error surfaces safely.

Recorded source verification, not rerun by this documentation change, includes actual disposable
PostgreSQL/PostGIS fresh/canonical-27 upgrades, runtime-role readiness, concurrent enqueue
transactions, all eight manual/automatic retry-isolation cases, CAS/cancellation/lock races,
full-digest parity through 250,000 points, and source failure/recovery. Worker race integration
includes oversized normal/adopted inputs, empty adoption and later ordinary reconciliation; the
25-route mixed-size fixture measured 76.9 MiB peak Go heap, not a process-RSS or multi-user capacity
certificate. Full 250,000-point parsing/snapshot proof is separate from actual 50,001-point source
ingestion; the larger per-row source stress attempt did not finish within its test budget.

Policy remains `coverage-production-v1`, Coverage 500 m CPU / 256 MiB, two lanes, admission 2/2/2,
one per reader and unchanged 6 m/10 m/15 m/automatic retry policy. No live source configuration or
jobs change as part of documentation preparation. At this checkpoint, M8 still awaited explicit
owner acceptance; its later [closeout](#milestone-8-closeout) supersedes that status. Deployment
verification was complete. At that deployment checkpoint, the next owner-operated yearly batch had
not started; an inclusive January 1-December 31 file range with auto-sync disabled was available.
Later batch diagnosis remains private, not final acceptance. Dataset-specific counts, storage and
timings stay in the ignored internal backfill log.

## Completed Work

- M8 adds encrypted iCloud source configuration, asynchronous connection checks, incremental remote
  imports and safe expired-access recovery. Setup and recovery use owner-authenticated Swagger/REST
  with externally completed Apple sign-in. Local/NFS remains the fallback; source CRUD UI and in-app
  Apple 2 FA are outside the MVP. See [iCloud Source Setup](icloud-source-setup.md).
- The authorized legacy repair and normal failed-only retries finished for all affected routes
  within the active public NorCal extract. The earlier five-function compatibility patch preserved
  schema 20/minimum runtime 18 and did not apply M8 source migrations, import/delete workouts or
  rebuild OSM. The subsequent runtime release upgraded the database to schema 23. See
  [Legacy Coverage Repair](coverage-legacy-route-repair.md).
- Coverage execution defaults to two per-process jobs through `coverageWorker.jobConcurrency`.
  Shared application-database admission still controls cluster-wide limits; local concurrency does
  not override them.
- Migration `023_coordinated_coverage_readers.sql` adds a shared reader-assignment ledger to matcher
  slots, least-active eligible-reader selection, lease/owner fencing and a default per-reader limit
  of one. It preserves existing global/account/region limits. API diagnostics and coverage workers
  share the coordinator rather than relying on connection shuffling to balance jobs.
- Reader placement uses dedicated pinned job connections, bounded discovery probes and a short
  discovery cache. Role and target-generation checks determine eligibility; a cached observation
  alone is not evidence of current readiness or successful failover. The completed study below
  demonstrates overlap, not a CPU/RSS capacity certification.

## Source Failure Diagnostics (10/16/2026)

- A source-failure notification retained an internal connection-check job ID. **View detail**
  incorrectly opened that ID as a sync run, whose public detail endpoint intentionally excludes
  internal checks. The UI now expands current source status, safe error code/summary and last-check
  time inside the banner.
- The Data Sync snapshot includes optional `statusCode` and `statusSummary`, without source
  configuration or credentials. Failed sources also show their summary in the source selector.
  Unavailable run links do not automatically retry on focus/reconnect; active runs still recover
  from transient failures.
- Verification passed the UI build, all 309 UI tests, API tests, and the actual
  owner-isolation/diagnostics integration test under the race detector against disposable PostgreSQL
  18/PostGIS 3.6. Synthetic browser checks confirmed the disclosure works without navigation or
  job-detail requests.
- API/UI-only rollout completed at Helm revision 20 using new digest pins under the existing
  `dev-20261015` tag. Live readiness, diagnostics OpenAPI and served UI assets passed verification
  over strict TLS. All five deployments are healthy; worker, Coverage-worker and tiles pod
  identities/specifications are unchanged.
- This rollout skipped Helm hooks, needed no schema migration, and did not update source
  configuration/credentials or trigger a source check or ingest. Existing failed-source diagnostics
  were not cleared or retried. Previous image artifacts were retained for rollback; no registry
  cleanup was performed.
- Revision 21 adds a UI-only follow-up: a retained `/data-sync/jobs/...` URL from the old
  source-check notification link is replaced with `/data-sync` when run detail returns 404, and the
  unavailable run panel is hidden. Actual active/latest run fallback and transient-error recovery
  remain intact. All 313 UI tests pass; synthetic browser checks cover the obsolete link, source
  diagnostics and refresh after URL cleanup. API, workers, tiles, schema and source credentials are
  unchanged.
- Revision 22 (10/17/2026) adds visible, accessible manual-sync feedback. The button remains pending
  through POST acceptance and initial run-detail retrieval; queued/started/reused confirmation is
  visible immediately. Detail retrieval failure does not misreport an accepted submission as failed.
  Previous-run polling cannot replace a pending submission's announcement. All 320 UI tests,
  production build, formatting and synthetic browser checks passed. This rollout changed only the UI
  image, without source operations or API/worker restarts.
- [Credential recovery instructions](icloud-source-setup.md#recovering-expired-authentication)
  explain external reconnect followed by a credential PATCH. The deployment does not substitute for
  owner authentication recovery or iCloud acceptance.

## Coverage Recovery Release (10/17/2026)

This receipt uses **pre-squash historical numbering**
([mapping](database-migrations.md#current-source-layout)); its earlier 027-030 recovery numbering
was already consolidated into baseline 027, not today's 029/030.

At this historical checkpoint, migrations 027-030 and runtime 30 deployed at revision 23, retaining
minimum runtime 26. The release adds durable routed ingest counters, cause-aware configurable
automatic retries and runtime-capability compatibility. Existing failed historical jobs were not
automatically enrolled; authorized selective recovery is being tracked separately.

- Route counters snapshot route presence in import events, recover committed-file progress and
  preserve unknown history rather than claiming zero.
- `coverageWorker.autoRetryCount` defaults to 1 additional attempt, accepts 0-20, and retains the
  existing timeout-only 6/10/15-minute policy. Only timeouts or verified transient database failures
  qualify. Deterministic limits and unknown causes remain manual-only; mixed parents preserve manual
  retry access.
- Retry origins/budgets are durable and ordinary reconciliation cannot bypass exhaustion by
  enqueueing an unchanged failed target as a fresh root. Explicit manual cancellation/retry
  semantics remain supported.
- Graph expansion limits now have a typed error, preventing them from being mislabeled as temporary
  map unavailability. Safe worker diagnostics expose only bounded stage, SQLSTATE and validated
  limit metadata, not raw errors.
- Full ordinary Go tests, 327 UI tests/build/formatting and actual disposable PostgreSQL/PostGIS
  counter, policy, race and runtime-readiness suites passed.
- This recovery release did not include pipelining. The implemented source and current deployment
  evidence are recorded in Pipeline Deployment.
- Diagnostics and production now share 12,000 sampled / 50,000 original-point bounds,
  OpenAPI/storage validation and the same adaptive matcher. Typed graph exhaustion retries 128-point
  windows at 64/32 without pruning observations or nodes; accepted-window accounting and continuous
  seam repair are verified. Diagnostic HTTP deadlines remain distinct and explicitly inconclusive.
- Four prior point/graph-bound inputs completed admitted read-only matching, generation verification
  and preparation under unchanged resources. These were functional core probes, not persisted
  recovery or HTTP/dual-lane certification.
- A restored private application backup exposed whitespace-sensitive stored-function anchors in
  unshipped 028. Bounded case/whitespace matching and exact-one checks passed compact-definition
  regressions before republishing the migrator.
- The live migration initially waited behind a long-idle reader. The reader was closed only after
  explicit owner approval and exact session revalidation. A fresh final backup preceded the
  successful upgrade; all original columns and row counts across 76 app tables were preserved. No
  raw-route or source-credential changes occurred. Migration lock/statement timeouts now bound that
  maintenance job, and the runtime rollout preserved existing resource/admission settings.

## Retry Presentation And Contiguous Baseline (10/18/2026)

The retry-presentation changes deployed in consolidated migration 027 at revision 24, schema/runtime
27, minimum runtime 26 and baseline marker 27. The active Goose history at that release was exactly
001-027. Current source uses ordinary static 027 plus folded 028, not the historical conversion
dispatcher or archived development fixtures. The design contracts are in the functional
specification, architecture, job-state machine and
[migration baseline document](database-migrations.md), not this tracker.

- Coverage details expose advisory retry eligibility and owned current-Coverage links separately
  from retry ancestry. Typed conflict responses use safe, actionable copy, with no arbitrary
  database messages.
- Resolved failed/partial parents have a green derived Superseded presentation; stored execution
  outcomes and individual route badges remain unchanged.
- Display-status filtering, counts and pagination are consistent. Ordinary pages evaluate only
  page-relevant proofs; affected failure filters classify before counting. Empty filtered pages and
  terminal details continue refreshing.
- Blocking conflicts survive failed or metadata-incomplete refreshes until fresh eligibility
  resolves them. Transient busy conflicts remain retryable.
- Disposable PostgreSQL tests cover current-result proof, current-parent links, constructor
  authority, owner isolation, latest/depth guards, filter pagination, bounded proof calls and schema
  readiness. Synthetic browser checks confirm green parent/failed-child presentation and navigation
  at three viewport widths.
- No live jobs, ancestry, source profiles or stored results were changed by this presentation work.
  No additional Coverage retry was submitted.
- Native fresh installation and legacy checkpoint conversion passed, including an actual restored
  application backup and rollback injection. The live native conversion preserved all 78 existing
  app table row counts/original columns and ledger rows 0-26 while replacing legacy ledger 27-30
  with canonical 27.
- All affected images were rebuilt and the old backends were stopped before the metadata version
  conversion. New API/ingest/Coverage role readiness, tile contracts, exact ledger/marker, public
  strict TLS and served Superseded styles are verified. The legacy owner-scoped read path is
  verified without creating a login session; authenticated owner HTTP was not synthesized or
  claimed.
- Pre-baseline backups and old image artifacts remain retained. Old runtime-30 images require a
  database restore before rollback; automatic Helm rollback against the rebased database is
  forbidden.

## Policy-Preserving Matcher Performance Recovery (10/18/2026)

- Profiles localized allocation-heavy graph rebuilding in parking repair and repeated
  geography-index work in candidate reads. A synthetic cycle and a separately captured structural
  growth pattern motivated bounded exact continuation detection, not larger matching limits.
- An initial unsupported-middle acceptance rule was a policy change. Its brief revision-25 binary
  rollout produced no actual jobs or diagnostics before a same-schema return to revision-24 images,
  recorded as Helm revision 26. That rule is absent from the final revision-27 release.
- V 1 raw-support predicates, margins, ordering and supported-middle replacement behavior remain.
  Exact state/suffix certificates require deterministic continuation; ambiguous choices remain
  unchanged under a strict work limit. Filtered graph views avoid whole-graph reconstruction.
  Explicit limits fail without publishing partial Coverage. The contract stays
  `coverage-production-v1`.
- Candidate batching caches an exact geography superset with an 8,192-row bound and sentinel
  fallback to the original query. Real PostGIS oracle tests preserve all 28 fields, float bits,
  ordering, precedence and overflow behavior.
- Unit/race/vet, 204 unchanged goldens, 203 terminating policy-oracle cases and fuzz regressions
  pass. Actual read-only routes and one control passed full evaluation/preparation; the control
  preserved counts/evidence/prepared output exactly. This is not universal route equivalence or
  multi-account capacity proof.
- Main deployed new API/worker binaries only, with schema, UI/tiles, OSM writer, resource/admission
  configuration and execution budgets unchanged. Authorized selective production recovery then
  settled successfully, without increasing automatic retry allowance or rerunning ingestion.
  Dataset-specific outcomes, timing/headroom and diagnostic availability exceptions remain internal.
- Final backfill metrics precede the configurable pipeline, now deployed at revision 28 with default
  batch size 25. No pipeline schema or runtime behavior was included in this historical performance
  release.

## Initial M8 Deployment

- Release `dev-20261013` was deployed at Helm revision 14, with schema/Goose 23 and minimum
  runtime 23. One coverage pod runs `N=2` with strict reader-only mode on.
- Revision 13 initially failed migration 023 because an exact-text matcher did not recognize
  restored function formatting. Migrations 001-022 had committed in a separate transaction, leaving
  schema 22 and only two of five application pods Ready temporarily. The whole migration sequence
  was not atomically rolled back.
- The corrected regex path and API image completed the upgrade. Restored compact 22-to-23
  verification recorded 97 checks, including 63 readiness checks. Final readiness showed all five
  application pods Ready; the failed migration Job and its two failed pods were removed after
  successful verification.
- Global/account/region admission limits remain `2/2/2`, with per-reader limit `1`. The deployment
  did not implicitly increase those limits.

## Configuration Status

The deployed route timeout policy is six minutes initially, ten minutes on the
first timeout-only retry, and fifteen
minutes on the second and later retries. `coverageWorker.routeTimeout` controls
only the initial budget; the first retry uses `min(max(initial, 10 minutes),
15 minutes)` and later retries use fifteen minutes. This preserves a longer
initial budget on the first retry, while runtime validation still restricts the
initial setting to five seconds through ten minutes. Only timeout failures
increment the retry count; all other retry reasons reset it. The default lease
is now a seven-minute renewable ownership TTL, not a match timeout, with unchanged
twenty-second heartbeats and the strict initial-timeout-plus-ten-seconds cleanup
margin. This policy deployed with `dev-20261014` at revision 15 and remains in
subsequent releases. The historical `dev-20261013` study used the earlier
three-/six-/ten-minute policy; its measurements remain in private operational records.

`osm.useReadReplicasOnly` controls connection policy, not Secret selection. Its chart default
remains false; this release runs with true. False retains the chosen reader URL and normal driver
behavior; it neither forces primary routing nor switches to a writer credential. Readers use
independent complete `{name, key}` references:

| Component | Reference | Default name / key |
|---|---|---|
| API diagnostics, when enabled | `api.coverageDiagnostics.databaseSecret` | `workouts-explorer-database` / `osmReaderDatabaseUrl` |
| General worker | `worker.osmDatabaseSecret` | `workouts-explorer-database` / `osmReaderDatabaseUrl` |
| Coverage worker | `coverageWorker.osmDatabaseSecret` | `workouts-explorer-database` / `osmReaderDatabaseUrl` |
| Application migrations | `api.migration.databaseSecret` | `workouts-explorer-database` / `migrationDatabaseUrl` |
| Administrator bootstrap | `api.bootstrap.databaseSecret` | `workouts-explorer-database` / `migrationDatabaseUrl` |
| Optional role provisioning | `api.roleProvisioning.databaseSecret` | `workouts-explorer-database` / `migrationDatabaseUrl` |

Bootstrap remains optional and defaults to disabled. Role provisioning also defaults to disabled, so
no role-provisioning Job or reference to a separate missing provisioning Secret is rendered by
default. When enabled, provisioning requires `CREATEROLE`; the shared migration URL is adequate only
if its actual role has that privilege. Ordinary migration/runtime credentials must not be assumed
privileged. These are selector names, not credential values.

OSM writer hooks use separate `osm.writerDatabaseSecret` and `osm.writerDatabaseTLSSecret`
selectors; operator Jobs retain independently supplied writer selectors. See
[OSM Read Replicas](osm-read-replicas.md) for policy and connection boundaries, and
[chart documentation](../helm/README.md) for chart reference material. Older pending-rollout and
schema-22/minimum-21 wording in related guides describes earlier stages, not the current source-30
contract or the separately reported pre-cutover actual state.

## Recorded Verification

These are recorded scoped results, not tests rerun for this documentation change. Historical results
retain their original boundaries.

| Scope | Recorded result and exclusions |
|---|---|
| M8 ordinary checks, 10/12/2026 | `make verify` passed Go tests/vet, generation/format, typecheck, Go/UI builds, Helm checks and 303 UI tests; database-backed skips are not integration passes |
| M8 scoped race and disposable PostGIS, 10/12/2026 | Scoped race checks and actual M8 PostgreSQL 18.6/PostGIS 3.6.4 integration passed within the linked schema-21 scope; the wider database suite was not wholly green |
| M8 local image and synthetic browser, 10/12/2026 | Local amd 64 native/non-root checks and synthetic desktop/tablet flows passed; no cloud calls, publication or deployment; arm 64 execution and full worker startup were not verified |
| Legacy repair, 10/13/2026 | Disposable schema-22 and schema-20 compatibility checks plus authorized repair/retry verification completed; not a fresh whole-suite or concurrency benchmark pass |
| Earlier reader-policy checks | Scoped configuration/protocol/TLS fixtures and disposable lag/wait checks were recorded; headless DNS/TCP and a separate direct-backend TLS/authentication client were verified, not in-pod TLS/authentication or mTLS |
| Final focused schema-23 normal/race and actual PostGIS checks | Final summary: 598 passing leaf-test executions, zero failures and zero skips; 35 binaries compiled, including 26 tested package binaries, with no compile failures |
| Restored compact 22-to-23 migration/readiness | Corrected upgrade path: 97 checks, including 63 readiness checks; final deployed schema/Goose and minimum runtime are 23 |
| Authorized live concurrency study | Completed with successful final outcomes and retained timeout attempts; observed overlap and standby routing, not serial speedup or CPU/RSS capacity certification |

The [detailed M8 results](implementation-plan.md#verification-results-10122026) retain the original
counts, baseline database failures and recovery-copy-fix chronology. PostgreSQL integration was not
rerun after that message-only fix. Earlier receipts must not be relabeled as schema-23 verification,
physical replication/failover proof, live-cloud acceptance or production validation.

## Live Concurrency Study

The authorized study completed through normal parent/child retries. Final success does not erase
earlier timeout costs. Case counts, attempt durations and polling measurements remain in private
operational records.

Distinct reader assignments and simultaneous standby queries established observed overlap, not
speedup against a serial baseline. CPU/RSS metrics were unavailable; routing and query overlap do
not certify CPU capacity, memory headroom, failover behavior or production scaling. No
admission-limit increase is justified by this study alone.

## Telemetry Status

The earlier exporter TLS errors reflected the gateway leaf that expired on 10/12/2026. The external
gateway rolled on 10/14/2026 at 12:42 AM (`America/Los_Angeles`) with a refreshed leaf valid until
11/8/2026. Client trust was correct for all five application pods, and the TLS handshake was
verified at 1:02 AM. End-to-end telemetry delivery was not audited; TLS recovery is not proof of
ingestion, dashboard completeness or retroactive CPU/RSS evidence.

## Telemetry-Enabled Follow-Up

The 10/14/2026 follow-up ran on `dev-20261014`, Helm revision 15, with the new 6 m/10 m/15 m timeout
schedule and a seven-minute renewable lease. Schema 23, one Coverage pod, two execution lanes,
resource limits and admission caps were unchanged during the measurement. Samples were selected
randomly within point-count strata, excluding prior samples; this was not a uniform draw. Case
measurements remain in private operational records.

- Observed execution overlap is not serial speedup, especially across different samples or studies
  with different retry costs. Retry escalation was not exercised.
- Distinct standby reservations and long-lived snapshots established reader overlap, not physical
  promotion or failover behavior.
- Route-minus-matcher time includes loading, initialization, preparation, persistence and cleanup;
  it is not an exact copy-stage timer.
- Throttled CFS-period fraction is not CPU time lost. Cumulative allocation volume is not resident
  memory or exact live heap.
- Exported attempt counts were reconciled with the job ledger. Missing histogram series were
  inferred zero only after verifying idle state, not observed as zero.
- Direct collector exports and pod metrics do not establish Prometheus scraping, Thanos storage or
  complete trace ingestion. Thanos access was unavailable; exact Go heap and per-stage query
  histograms were not available.

Raw inputs and account preferences were unchanged. The temporary verification session was revoked
and no study jobs or matcher reservations remained. These results support the configured concurrency
of two for the studied workload, but do not justify higher concurrency or certify a large import
backlog. Investigate the geometry-copy query path and worker CPU throttling before increasing
parallelism.

## OSM Planner Statistics Refresh

The authorized 10/14/2026 maintenance refreshed join/filter-column statistics on
`osm_canonical.ways`, `osm_canonical.localities`, `osm_canonical.path_segments` and
`osm_catalog.generations`. Recursive canonical-table analysis populated both parent and
physical-partition provenance statistics; both replicas replayed past the refresh watermark and
exposed the new statistics. This was targeted analysis, not a refresh of every
geometry/payload-column statistic. Initial full-column and short-budget attempts did not complete;
independently verified targeted commits and replica replay establish the successful refresh.

- The generation-filter estimate increased from 113 rows to approximately 4.5 million rows,
  consistent with the active segment partition's catalog size.
- Retained segment-reference sets were checked on each replica using direct, verified-TLS
  connections, read-only transactions and normal planner settings. Scoped logical-path aggregation
  completed without disabling bitmap scans or writing temporary blocks. Case measurements remain
  private; cache and reader storage differences prevent interpreting these query diagnostics as
  controlled end-to-end route throughput measurements.
- The unchanged production copy query still exceeded its eight-second diagnostic limit on both
  replicas. Its plan retains broad active-segment aggregation; refreshing statistics alone does not
  establish that this bottleneck is fixed.
- The scoped SQL remains a diagnostic alternative, not deployed application behavior. No indexes,
  schema, global planner settings, imports, application records or worker resource settings were
  changed. Worker CPU remains 250 m; there was no Helm upgrade for this comparison.
- Preparation adds provenance columns after earlier analysis stages. At this maintenance-only point,
  durable lifecycle refresh and a tested bounded copy query remained follow-up work; the rollout
  below implements both.

## Optimization Rollout Comparison

The authorized 10/14/2026 rollout published `dev-20261015` and upgraded the release from revision 15
to 16. All five deployments are Ready/Available, all three normal hooks succeeded, and
schema/Goose/minimum runtime remain 23. Coverage CPU is now 500 m, verified in both pod
configuration and cgroup quota, with unchanged 256 MiB memory, one pod, two execution lanes,
replica-only enforcement, admission caps and 6 m/10 m/15 m timeout policy. Other resources,
credentials and source configuration were preserved. No real iCloud access, date-range ingest or
regional OSM import was performed.

- `CopySegments` now aggregates active logical-path names only for requested paths. Synthetic
  PostGIS equivalence tests compare every old/new output column, including overlapping regions,
  retired generations, education/null fallbacks, repeated paths, ordinals and bounds.
- OSM updater statistics maintenance runs after startup storage GC and after committed promotion/GC,
  outside the partition-swap transaction. Startup replay also covers unchanged sources and resumed
  runs. Failure after promotion cannot fail or drop the active generation. Targeted recursive
  analysis has transaction- local ten-minute statement and five-second lock limits, a thirty-minute
  context cap and explicit root/leaf maintenance-privilege checks. This simple replay contract
  intentionally repeats analysis rather than adding another checkpoint.
- Verification passed: full ordinary Go suite, UI tests, Helm checks, non-root image checks, focused
  race tests, and disposable database tests for query equivalence, statistics, privileges, locks,
  cancellation and lifecycle failures. Environment-gated tests skipped by the ordinary suite are not
  integration passes. The stale 250 m chart-test expectation was corrected to the 500 m default
  before the successful verification/publication retry.

Canonical inputs, region/generation vectors and matching contracts were held fixed without
resampling. Stored match evidence was unchanged, but end-to-end performance regressed despite
reduced preparation overhead. Case counts, timings and resource measurements remain in private
operational records.

SQL, statistics and CPU changed together; reader cache, node and shared-storage conditions were
uncontrolled. Retry costs and a monitoring interruption also prevented a clean throughput
comparison. Recovered strict-TLS telemetry used fifteen-second query steps and one-minute CPU/CFS
rates, distinct from earlier direct-monitor sampling. Throttled-period fractions are not CPU time
lost.

Final verification confirmed current results, unchanged canonical inputs, equivalent stored evidence
and cleanup of jobs, reservations and observer sessions. This correctness pass was not a capacity or
first-attempt completion guarantee. The subsequent graph-statistics diagnosis and repair are
recorded below.

New or changed canonical route data from successful ingestion participates in automatic
readiness/reconciliation and coverage scheduling when required map data is available. Coverage
remains asynchronous relative to ingest completion. An unchanged reimport through the same source
identity does not force already-current routes to rematch. A newly created source has a separate
deduplication scope and can create additional records for overlapping imports; see the
source-replacement warning in
[iCloud Source Setup](icloud-source-setup.md#replacing-an-existing-source). The six-minute budget
and this test do not guarantee first-pass success for a subsequent iCloud date-range ingest.

## Graph Statistics Regression Repair

The 10/15/2026 follow-up identified a concrete planning regression in the earlier partial statistics
refresh. The matching candidate and incident-edge SQL text had not changed. Canonical parents gained
accurate generation/region statistics, but inherited `start_graph_node_id` and `end_graph_node_id`
statistics were absent. This mixed state caused severe overestimation of graph-node matches: a
128-node incident query estimated roughly 2.9 million intermediate rows and selected a
full-segment-table join. The graph-node indexes existed; the missing selectivity statistics made
PostgreSQL choose poorly despite them.

Targeted analysis of both endpoint columns repaired parent and leaf statistics on the primary, and
both replicas replayed and exposed the correction. The same-replica plan inspection then showed no
full segment scan, with estimated plan cost dropping from approximately 1.49 million to 6,847. These
are planner cost units, not elapsed times. The public samples were not identical across that
maintenance comparison, so no paired microbenchmark speedup is claimed.

Historical container pressure also increased during revision 16. These observations cannot
distinguish external contention from inefficient-query work; measurements remain in private
operational records. CPU-limit/throttling series for these database containers were unavailable, not
observed zero. The investigation did not change database resource policies, global planner settings,
schema, indexes or public OSM data.

The corrective implementation adds both graph endpoints to the updater's existing targeted recursive
analysis. Regression tests require populated, non-null endpoint statistics on inherited parents and
every synthetic active leaf, alongside the provenance statistics. Ordinary Go/UI/Helm and image
checks passed, as did focused race and disposable database lifecycle/statistics tests.
`dev-20261015-r1` deployed at revision 17, preserving 500 m CPU, 256 MiB memory, two execution
lanes, strict reader-only placement, admission caps and the six-minute initial timeout. The scoped
copy query is retained; rolling back application images alone would not undo database statistics and
would reintroduce the earlier preparation overhead.

The acceptance comparison held canonical inputs, generation vectors and matching contracts fixed,
without resampling or ingestion. Corrected statistics resolved the observed regression while
preserving stored evidence. CPU remained 500 m; no optimizer hints or matching-algorithm changes
were deployed for the repair. Case counts and performance measurements remain in private operational
records.

The corrected monitor had no interruption. Final verification waited for settled telemetry and
confirmed current results, unchanged canonical data, equivalent stored evidence, healthy services
and cleaned-up jobs, slots and observer sessions. No source configuration change, iCloud access or
ingest was triggered.

Shared infrastructure conditions remain observational. This comparison does not certify arbitrary
backlog capacity or guarantee future first-attempt completion.

## Map Defaults And Tag Refresh

The 10/15/2026 chart review replaced the inert placeholder family with complete MapTiler `outdoor`
and `streets` defaults, including both appearance URLs, attribution text, every attribution link and
exact resource origins. Public examples use `YOUR_MAPTILER_KEY`, never an installation's real
browser key. `Hiking -> outdoor` and `Running -> streets` are active default mappings, not commented
examples. The chart README is regenerated from its retained template, and rendering tests cover the
complete families and active mappings. Provider matching is documented as normalized original
workout identity, distinct from canonical UI labels and with a limited qualified-activity alias
fallback.

A read-only review confirmed the installation's existing mappings cover its currently routed
provider identities. Installation-specific mapping arrays, families, fallback, credentials and other
live values were preserved; private type inventories are not recorded here. The source-replacement
caveat in the iCloud setup guide now explicitly documents source-scoped deduplication and retained
workouts after source deletion.

All four components were rebuilt and republished with the requested `dev-20261015` tag, and revision
18 deployed successfully with all five services healthy and normal hooks successful. The verified
digests are identical to the fixed `dev-20261015-r1` build; Coverage remains at 500 m CPU, two lanes
and a six-minute initial budget, with schema/minimum runtime 23 unchanged. Historical revision-16
references to `dev-20261015` describe the earlier, now-replaced tag contents, not this fixed
release. Use revision and digest receipts for identity.

After rollout verification, the separately authorized Harbor cleanup removed older artifacts and
extra aliases from `workouts-api`, `workouts-worker`, `workouts-osm` and `workouts-ui`. Each
repository was verified to contain exactly one artifact and only the `dev-20261015` tag. Fourteen
older artifacts and seven extra aliases were removed, including temporary preservation tags. No
registry garbage collection was triggered. Deleted digests are no longer available for rollback from
Harbor; Helm history alone does not retain container images.

Ordinary Go, UI, Helm, documentation and non-root artifact checks passed before publication. No
source was created, converted or deleted, no real iCloud operation or ingest was triggered, and no
Git commit was created on the owner's behalf.

## Provider Identity And Source Adoption

Historical rollout checkpoint. Its pending live-cloud acceptance statement is superseded by
[M8 closeout](#milestone-8-closeout); its verification scope is unchanged.

The authorized 10/15/2026 implementation and data migration deployed migrations 024-026 with
schema/Goose/minimum runtime 26 at Helm revision 19. All four images were rebuilt as `dev-20261015`,
verified remotely and rolled out together. All five services and all three application runtime-role
readiness checks pass. Coverage retains 500 m CPU, two lanes, strict replica-only placement,
existing admission caps and the six-/ten-/fifteen-minute timeout policy. The matching algorithm and
OSM queries are unchanged; no public OSM data/import or resource policy was changed.

- Provider-backed workouts are unique per account, `health-auto-export` provider namespace and
  opaque provider ID, shared by local/iCloud transports. Same-source content follows the existing
  unchanged/update rules. A different live owner blocks duplicate creation and ownership theft; a
  single deleted-source owner permits adoption of the existing UUID and authoritative incoming
  content.
- Existing provider identities were conflict-free before migration, so no merge, deletion or
  ownership reassignment was necessary. Namespace metadata and the global uniqueness constraint now
  cover the existing records. Deletion targets also retain provider namespace so deliberate deletion
  is not bypassed by a new source. ID-less fallback matching remains conservative and source-local.
- Historical import events retain their original source/file/job identity while referencing stable
  workout/account identity rather than current ownership. The authenticated provenance API uses a
  narrowly granted reader so deleted sources do not hide old history. API/OpenAPI and desktop/mobile
  UI contracts distinguish `adopted` and `skipped_live_owner`; progress counts them as Updated and
  Unchanged respectively, not as proof of identical payload bytes.
- Successful file bytes/checksums and first-seen freshness are preserved. A file with any live-owner
  block records the account ownership epoch captured before decisions. It skips unchanged metadata
  while that epoch remains current, but a successful source deletion makes it eligible for the next
  fresh incremental job even when metadata/bytes match. Ordinary unblocked files remain skippable.
  Cookie refresh, disabled sync and connection failures do not release ownership. Frozen same-job
  actions and terminal checkpoints are never reopened or recounted.
- Adoption records a durable Coverage obligation in the same file transaction, including unchanged
  content, without taking Coverage state/parent locks. After commit, ingest repair or leased
  reconciliation enqueues matching without faking the route digest. Event fencing, due filtering,
  lease renewal and bounded replay prevent stale consumers, duplicate running targets and
  deferred-prefix starvation.

Verification includes ordinary Go/UI/Helm/generated-code checks, focused race suites, actual
disposable PostgreSQL/PostGIS upgrade/adoption/inventory/provenance tests and failure cases for
privileges, source/workout deletion, contention, captured epochs, replay and legacy writes.
Already-admitted file transactions may finish after wall-clock lease expiry while their locks
preserve authority; expired leases still cannot acquire a fresh fence. Synthetic compact-function
upgrade tests preserve routine owners/ACLs and reject missing or duplicate rewrite anchors.

A protected preliminary application backup was restored in an isolated loopback database and
migrated through 23 -> 24 -> 25 -> 26. This caught a formatting-sensitive stored-function anchor
before any live schema write; the corrected migration then passed against the real restored data
with owners/ACLs preserved and actual runtime-readiness checks. During live maintenance,
API/ingest/Coverage writers were paused, a final protected backup was taken, and
row-count/aggregate-hash snapshots covered every pre-existing application table except intentionally
changed schema metadata. All snapshots matched after excluding only newly introduced metadata
columns. Existing IDs, source ownership, credentials, import history, routes, metrics, coverage
results and preferences were preserved. The migration used the actual configured migration identity;
final read-only probes verified runtime 26 and role readiness after the coordinated rollout restored
the services.

The owner-requested latest-only Harbor state was restored after successful rollout: each
`workouts-*` repository has one artifact and only `dev-20261015`. Old schema-23 binaries must not be
rolled back against schema 26; the private database backup is retained separately, and Helm rollback
does not reverse this forward-only migration. No registry garbage collection was triggered.

Relevant design contracts are updated in Architecture, Functional Specification, Job State Machine,
Implementation Plan and iCloud Source Setup, including the worked Local A / Cloud B
incremental-skipping example. No real iCloud profile was created or accessed, no ingest was manually
triggered, and the local source was not removed. The owner can perform the source switch without
wiping workouts; deliberately deleting workouts first would preserve their deletion-suppression
intent across the replacement source. Live-cloud owner acceptance remains pending.

## Milestone 8 Closeout

The revision-57 acceptance receipt below uses **pre-squash historical numbering**
([mapping](database-migrations.md#current-source-layout)); it remains **PASS**, not a fresh
source-30 pass or current cutover receipt. Actual release status is tracked in
[Current Status](#current-status).

The final qualified receipt and canonical migration handoff are retained privately. Earlier
incomplete popup probe attempts were placement limitations, not UI defects; their original evidence
remains private and is not rewritten by the final pass. Protected actual-backup
migration/preservation, role-readiness and matching database/image rollback proof are recorded in
that handoff. Historical test receipts retain their original source/scope: this closeout claims
neither a new full-suite pass nor capacity, load or failover certification. No application builds or
tests were rerun for this documentation change.

The deployed follow-ups start stats lookup before popup visibility and preserve same-context
cached/in-flight results after pointer exit. Account switching keeps UI data isolated, Manual Sync
spacing remains usable on narrow layouts, and committed file counters publish before post-file
Coverage draining. Run-detail polling refreshes the open Files page without resetting its position
or treating separate responses as an atomic snapshot. Direction-arrow density follows screen space,
with final-camera, current-source and tile-readiness guards preventing stale arrows from flashing
during programmatic moves.

Historical M7 measurements and the separate M12 capacity boundary are unchanged; this closeout adds
no capacity certification. M10 administration, OSM administration, full monitoring and operational
runbooks remain future work; M8 completion does not close those milestones or production hardening.
Rollback requires matching database and image recovery, never an incompatible image-only downgrade.
Further deployment or capacity changes require their own authorization.

Keep secrets, account identities, health inventories, workout/job IDs, GPS, source payloads, private
URLs and raw operational output out of progress records. The descriptions above are sanitized
summaries of separately authorized operations, not authorization to inspect keyrings or host rclone
configuration or to make further cloud, database or deployment changes.

## Exact Parking Repair Checkpoint (10/19/2026)

Historical source-only checkpoint; the 10/20 release below supersedes its live status, not its
original test/probe boundaries.

This appended checkpoint supersedes earlier pending matcher diagnosis and local UI test-count
wording as current source status, without rewriting historical release or verification records.
**Nothing in this checkpoint is a deployment.**

- The new production matcher change is confined to `internal/coverage/matcher.go`: exact
  unsigned-varint state keys plus an exact same-cursor period-one/two positive-push certificate. V
  1/V 2 implementation labels are not new matcher-policy versions; `coverage-production-v1` remains
  unchanged.
- Smaller keys reduce equal-work synthetic key payload but do not resolve unbounded insertion by
  themselves. The certificate rejects only a provably nonterminating closing candidate and still
  tries later ends. Terminating old-policy oracle results and all unchanged goldens agree. Longer
  periods and unproven/ambiguous cases retain the existing guards, not a universal termination
  guarantee. See
  [the evaluation checkpoint](coverage-matcher-evaluation.md#exact-parking-repair-follow-up-10192026).
- Bounds remain 512 KiB key payload, 4,096 states/accepted replacements per traversal, 16,384
  portions/suffix nodes and an 8 MiB charged cache. The bounded optional descriptor measures 2,624
  bytes and is charged 4,096 bytes within that budget; it yields to mandatory caches. No states are
  discarded to fit, no resource/deadline increases are made, and errors/cancellation publish no
  partial replacement.
- Scoped normal/race coverage tests, 204 unchanged goldens, the 256-seed old-policy corpus (203
  terminating, 47 with repairs), 512 independent certificate witnesses and four 30-second fuzz runs
  totaling 559,058 executions pass. The 192 certified / 320 declined witness split tests agreement
  with the independent **certificate** reference, not complete detection of nontermination.
- The final full **58-worker integration rerun remains pending** for the combined current source.
  Earlier integration receipts retain their original source/scope. The separately recorded **366 UI
  tests are green**, with UI source unchanged by this matcher work; that does not deploy the local
  UI follow-up. Final benchmark receipt publication remains with its owner.

Active migration source stays **001-028**, with no active 029. Source supported schema, schema and
minimum runtime stay **28**, baseline marker **27**. No 025/028 migration rewrite or SQL version
change is part of this matcher follow-up. Live remains **`dev-20261018`, Helm revision 28**,
schema/Goose/minimum 28 and marker 27, with the **old contract**. New folded-028 locking, strict
eligible cohorts, mixed-failure automatic policy, matcher follow-up and local UI work remain
**UNDEPLOYED**. Preserve all existing data, history and consumed retry budgets.

The private old-contract SQL repair bundle is staged/ready for the next operator step, not
live-applied. Protected actual-backup rehearsal under the actual migration role, final combined
verification, new images and separately authorized coordinated rollout remain pending. Native Goose
does not replay applied 028; numeric version equality does not make old images compatible with the
new contract. Earlier synthetic checks are not an actual-backup rehearsal. Chart semantics remain
frozen/not started. Coverage remains 500 m CPU / 256 MiB, two lanes, admission 2/2/2, one per reader
and unchanged 6 m/10 m/15 m budgets.

User-owned probe evidence and all dataset-specific measurements remain private. Diagnostic guards
describe processing work, not a claim of excessive route mileage. No live apply, deployment, source
operation, SQL write, job/retry submission or Git commit is performed by this documentation update.
Source completion remains distinct from settled yearly Coverage and explicit M8 owner acceptance.

## Folded-028 Production Release (10/20/2026)

This historical release checkpoint predates the independent yearly closure below and
[M8 closeout](#milestone-8-closeout). Its pending-recovery/acceptance and live version statements
retain that earlier evidence boundary, not current status.

**`dev-20261020` is deployed at Helm revision 29.** Schema/Goose/minimum runtime remain **28**,
marker **27**, with active source **001-028** and **no active 029**. The authorized rollout receipt
is dated **10/20/2026, 1:54:53 AM PDT** (`2026-10-20T08:54:53.992Z`). All four application/operator
images were rebuilt and digest-pinned. All five application deployments are Ready/Available; the OSM
operator image remains Job-only and Martin's image/specification is unchanged. Generation locking,
strict exact-B eligible cohorts, mixed-failure automatic policy, exact parking repair and the UI
follow-up are **deployed**, not pending.

The approved repair first passed a protected restore of an actual application backup, using the real
non-superuser migration login and its existing security- owner SET capability. After quiescence and
a final protected backup, the explicit guarded SQL repair committed transactionally. It admitted
only the reviewed exact actual-old profile, not a generic normalized SQL profile. Native Goose then
confirmed applied 028 without replay. New API/ingest/Coverage readiness passed; same-number old
runtime-28 images fail the new structural contract.

All original tuple columns across 81 app relations plus the Goose ledger were hashed before/after
repair with **no data-field exclusions**. Exact ledger IDs and timestamps, source ciphertexts,
history and spent retry budgets were retained. All seven actual historical table-metadata
differences and 198 retained function OIDs were preserved. The formatting qualification covers only
the frozen reviewed corpus and exact literal bytes, not general SQL-lexer semantic equivalence.
Post-startup derived reconciliation timestamps have a separately approved narrow exception recorded
privately; it does not weaken the pre-startup preservation proof or exclude any raw data.

The released matcher uses exact unsigned-varint keys and exact positive-growth period-one/two
certificates (`GrowthPeriod` 1/2), with source SHA-256
`e8935386435aa107a1c36abf7c6792dd5bc923678ef4bf4ba4c023c14677b447`. Policy remains
`coverage-production-v1`, with unchanged semantic limits. Real production automatic recovery has
succeeded and published authoritative current Coverage for the mixed-failure successor cohort. This
is persisted recovery evidence, not just a read-only probe; it is not yet independent closure of the
entire historical year.

Coverage remains **500 m CPU / 256 MiB**, **two lanes**, admission **2/2/2**, one per reader, **6
m/10 m/15 m**, B=**25**, and **one additional automatic attempt** shared per root across
manual/automatic descendants. The source worker remains **250 m / 256 MiB**. All other
resources/infrastructure, chart semantics and defaults are unchanged. Strict TLS passed for both
public origins. Original-DNS hostname-verified TLS 1.3 and physical standby reader evidence passed;
the backend does **not** request client certificates, so **mTLS is not claimed**. Stored source
state remains connected with auto-sync disabled; no source check, provider call, new ingest or
source-configuration change was used for this release verification.

The separately authorized Harbor cleanup is complete in only the four app image repositories: four
old tags and eight old artifacts deleted, with twelve HTTP 200 responses. Four new release roots and
four SBOM accessories remain, with only `dev-20261020` tagged. No global registry garbage collection
or blob deletion was run; physical blob-space reclamation is not claimed. Protected persistent local
rollback exports retain the final whole-database dump, password-free roles and all four old OCI
images. They are not an off-machine backup. **Rollback requires a full old-database restore plus
matching old OCI images, never old images alone.**

Private operator records own dataset counts, timings, storage, paths and recovery receipts. Final
yearly metrics remain **TODO: independent closure**, not inferred from ingest completion or
historical failed-child counts. M8 acceptance remains with the owner. This documentation update
performs no runtime/source/registry operation and does not authorize another retry or capacity
change.

## Independent Yearly Recovery Closure (10/20/2026)

Historical recovery checkpoint. Its live-version and pending owner-acceptance statements are
superseded by [M8 closeout](#milestone-8-closeout), without changing the original measurements,
preservation proof or capacity exclusions.

**Historical recovery is complete for available map data**, independently verified after all
selected automatic/manual recovery chains succeeded and their results became authoritative current
Coverage. No unresolved selected work, active app jobs or unexpired matcher slots remained.
Historical failed/partial execution outcomes remain unchanged; resolved parents display derived
green Superseded, not rewritten success. Missing-map routes remain unavailable, not failed or
implicitly matched.

The independent collector verified a sampled idle interval exceeding its required duration across
the physical OSM nodes. Only exact SQL signatures from hash-verified released source identified
known background catalog/ROI queries, which were reported separately. Unknown queries still blocked
closure. This is sampled `pg_stat_activity` evidence, not a continuous query-event audit. Closure is
independent of the recovery executor's self-receipt; Main subsequently stopped only its own operator
watcher after checking accepted journal admissions and terminal targets. No application jobs were
canceled or database/deployment changes made by that watcher shutdown.

At this checkpoint, the live release was **`dev-20261020`, Helm revision 29**, with all four release
images digest-pinned, all five deployments healthy, schema/Goose/minimum runtime **28**, marker
**27**, and active **001-028**, no **029**. Fresh read-only runtime-contract checks under each
application role passed using operator `SET LOCAL ROLE`; these are not fresh authenticated
runtime-login tests. Prior genuine strict-TLS transport evidence and fresh workload TLS metadata
remain valid, including original-DNS physical standby TLS 1.3; the backend does not request client
certificates and **mTLS is not claimed**.

Final source counts, exact wall-time bounds, storage/headroom and receipt identities are appended
only to private operator records. Those spans include development, repair, rollout, queueing, waits
and retries, not clean throughput. Existing raw preservation proofs and the narrowly approved
derived reconciliation timestamp exception remain unchanged. No ingest was rerun, no source
check/provider call was made, and stored source state remains connected with auto-sync disabled.

The completed app-repository Harbor cleanup and protected local old-database/OCI rollback exports
remain as recorded above. No global registry GC, blob-space reclamation, resource increase or
storage expansion is claimed. The owner should review current headroom before another yearly batch;
this closure does **not** declare the next year ready or certify M12 capacity. M8 still awaited
explicit owner acceptance at this checkpoint; its later [closeout](#milestone-8-closeout) is
current. This documentation update changes no runtime or frozen chart/source files and authorizes no
new operations.

## Historical OSM Sizing Evidence

These early reference measurements are archived from the resumable-rebuild guide so the execution
contract stays deployment-neutral. They describe historical runs, not current defaults or a capacity
guarantee. The reference environment for build 52 had a 30 GiB PostgreSQL PVC and two replicas; its
`base/pgsql_tmp` exhaustion was on the primary filesystem, not the updater's scratch volume.

| Operation | Historical Observation |
| --- | --- |
| Compact derivation | Build 55 node batches took 19-35m at 400,000 ways; its first 400,000-way segment batch exhausted over 7 GiB of temporary space. |
| Clip candidate discovery | 4,455,314 segments took 3h35m. |
| Clip replacement construction | 42,048 candidates took 59m. |
| Clip replacement insertion | NorCal generation 17/build 60 processed 35,000 rows in 21m45s and the remaining 7,079 rows in 5m25s. |
| Outside-locality correction | NorCal generation 17/build 60 processed its first 100,000 segments in 1h46m58s. |
| Park attribution | 103,454 updates took 54m after a full spatial scan. |
| Education attribution | 109,492 updates took 37m after a full spatial scan. |
| Connected edge orientation | Individual orientations took 2-5m; NorCal generation 16/build 56's whole-table start/end orientation took 38m and left 4% free. |
| Named-road proximity | 1,551,186 named roads and 719,056 edges took 21m. |
| Branch filtering/setup | Setup took about 4m. NorCal generation 17/build 60's 250,000-row filter batches took at most 3m42s; 500,000-row left/right population batches took at most 2m35s. |
| Component propagation | NorCal generation 17/build 60's 400,000-root hook batches had a 20m median and 51m34s maximum; 1,000,000-row compression scans ranged from 1s to 12m57s. |
| Final component assignment | 3,798,669 rows took 12m. |
| Segment rewrite | NorCal generation 16/build 56 reached 9% free after 2.25m of 4.5m replacement rows. |
| Validation | NorCal generation 16/build 56's monolithic validation took 1h34m48s. |

Build 56 also needed manual cleanup of candidate-only indexes/import intermediates because it
reached identity edges using the earlier whole-orientation code. Later checkpointed transitions
perform that cleanup themselves. Current batch caps and general lifecycle rules are documented in
[the rebuild contract](osm-resumable-rebuild.md).
