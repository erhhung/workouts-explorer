# iPhone And iPad UI Acceptance

## Current Policy: Full iPhone Support

The product provides **full UI/UX support for iPhone-sized screens**, alongside desktop and
iPad-sized browsers, including touch, orientation, keyboard, zoom and accessibility. On 12/29/2026,
the owner completed and accepted iPhone-sized UI/UX verification through Helm 632. This extends
Milestone 11's accepted device scope and supersedes the earlier phone exclusion and limited-support
policy.

The primary phone portrait browser reference remains **440 x 956 CSS pixels**. Later checks also
cover 390px-wide phones and the native Simulator's 440 x 796 CSS pixel page with browser chrome. The
[implementation follow-ups](development-progress.md#iphone-uiux-support) record the deployed changes
and browser/native checks through Helm 632. Browser fixtures, scripted Simulator probes and owner
review retain their recorded methods and device labels.

### Initial Phone Follow-Up Evidence

The following focused checks record the earlier implementation through Helm 621. Chromium covers the
440 x 956 reference plus tablet-width and desktop layouts in both themes. Native iPhone 17 Pro Max
Simulator Safari on iOS 26.1 verifies the published controls at its actual 440 x 796 CSS pixel page
size with browser chrome.

- [x] Owner/admin header reduces in order: hide full name, hide product name, replace side-by-side
  tabs with a horizontally centered active-tab dropdown retaining large tab text and an orange V,
  hide logo, then hide avatar only as a last resort. Reserve the widest label's width so switching
  tabs does not resize the control. Open menus also reserve a checkmark lane on every option, so
  their width is independent of selection and the checkmark stays beyond the widest label.
  Navigation remains accessible throughout.
- [x] Where phone width removes a left section pane entirely, use the shared Date range-style
  labeled dropdown for Stats Reports and every administrator tab. Wider panes/rails and their
  saved preference, section selection, shortcuts and focus behavior remain intact.
- [x] Summary's compact sortable header matches the wide table; collapsed cards stay at short row
  height with equal gaps. Details use Start time/End time labels and muted `n/a`, without a redundant
  outdoor/route footer.
- [x] Shared paging wraps intact previous/next button groups onto two rows when needed, with
  right-aligned Page X of Y on the first row and unchanged button dimensions. Wrapped previous
  controls use single-step, five-page, boundary order, aligned above matching next magnitudes;
  single-row order is unchanged.
- [x] Map Coverage legend/diagnostics follow automatic collapsed navigation with square orange
  double-chevron disclosures matching the zoom-in button, width/height animation and reduced-motion
  handling. Outside dismissal
  consumes the activation; attribution has equal bottom/right insets.
- [x] Automated sync retains two-column fields. Phone result grids keep the 440px Files processed
  example and Routes processed label on one line at parent and applicable per-source levels.
  Always-open history cards use Summary-matched field text, Started labels, filled status badges
  and bottom-right ellipses aligned with the bulk menu.
- [x] Follow-up geometry: Map's rail alone is 0.5rem narrower with its label shifted 1px left;
  shared report/admin rails and chevron rules are retained. Help glyphs sit 1px higher with normal
  4px field gaps; mixed wrapped labels bottom-align above aligned values. Ingest's first track has
  more room from the third. Workout ellipses shift 1px right; card menus are flush and table menus
  keep their inset.
- [x] Held-scroll recognition retains the 250ms pause and now uses a 5px movement reset threshold.
  Regression tests cover bounded drift, threshold crossing and resumed dragging. A trusted native
  trace verifies the existing brake; native-page scripted probes verify the updated boundary.
- [x] Multiple successful superseding Coverage run links use oldest-first parent creation chronology,
  retaining the existing notice frame, wording and orange links.
- [x] New Coverage pins complete Month/Year labels while visit columns scroll; native Safari verifies
  full month names/year values, grouping and stationary header/body identity cells.
- [x] Only the card-list bulk-action gap is reduced by 3px in total, measuring 5px at the default
  root size; ordinary card gaps remain 8px and table-header geometry is unchanged. Lower exact-road
  feedback mirrors the upper notice's screen-edge gap despite different notice heights.
- [x] Targeted iOS menu/strip labels suppress selection/callouts; the switcher has bounded edge-touch
  ownership and rejects retargeted outside activation. The owner confirms the targeted blink,
  selection and loupe issues are gone. Editable fields and data remain selectable.

The latest owner decision declines app-wide loupe suppression because native table/card/error
selection and copying must remain available. Keep the targeted UI-label exception only; residual
native loupe behavior on other surfaces is not a new implementation task. Helm 620's full UI suite
passes 2,141 tests. Native confirmation is owner-reported plus computed-style/geometry checks; the
inspector target changed before the final raw gesture trace could be retained.

The final native reload confirms a borderless tab dropdown, equal 12px tab/avatar-to-V gaps, and
single-step/five-page/boundary paging columns aligned between rows. Data Sync has no redundant Back
to Summary link. Helm 616 replaces the initial strip-sized Map disclosure with a 44px square
matching the zoom controls in both Chromium and native Safari. Attribution retains equal
right/bottom insets. The latest native review confirms fixed switcher width, Reports/Date range
frame parity, the live `2 (1717 skipped)` parent/source example, and matching 5px outer history
action insets. Administrator navigation is covered by both-theme fixtures rather than a native
authenticated administrator session. The latest follow-up is verified at Helm 617, with 2,102
passing UI tests. Native owner menus stay 153.48px wide across short/wide selections, the Map rail
is 43px, parent/source labels and values align, and workout/task card menu right edges match their
triggers. Native scripted policy probes are recorded separately from the physical gesture trace and
do not replace broader physical-device qualification.

## Full Owner Acceptance: 12/15/2026

**Milestone 11 is complete and accepted.** After reviewing all outstanding M11 journeys, the owner
reports no additional unresolved issues and explicitly gives full acceptance. This closes the
remaining native Sync/source-editor, New Coverage and administrator journey gates, accepts the
deployed follow-up fixes through Helm 524, and records final milestone sign-off.

- [x] Shared shell, authentication, Preferences and Summary journeys accepted.
- [x] Consistency, New Coverage details and report-to-Map handoffs accepted.
- [x] Populated Data Sync task/history/artifact and Data Sources editor journeys accepted.
- [x] Map/Road Coverage state, selection and detail journeys accepted.
- [x] Administrator navigation, nested editors/dialogs and rotation/focus journeys accepted.
- [x] Final owner M11 sign-off recorded against the deployed Helm 524 application.

The accepted evidence combines the documented browser reference matrix, focused regression checks,
native Safari/iPad Simulator captures and owner review. The latest UI suite passes 1,813 tests
across 74 files. Synthetic responses, emulated device profiles and native Simulator results retain
their original labels; full acceptance does not turn them into physical-device results.

Physical iPad/external-keyboard, real zoom/safe-area and dedicated VoiceOver/contrast/color-vision
results not separately recorded remain qualification notes, not inferred passes or open M11 gates.
The owner's full acceptance closes the milestone on the reviewed scope and available evidence. The
unreconciled synthetic Map highlight assertion remains a non-blocking automation follow-up, as
recorded in the earlier Map journey acceptance. M12 adds manual uploads/contextual help; M13
verification, M14 publication and M15 production hardening remain separate milestones. Phone layouts
were outside that original review; the later full iPhone support acceptance above extends the
milestone's current device scope.

The [closeout record](development-progress.md#milestone-11-closeout) is authoritative for current
status. Earlier audits and rollout notes below retain their historical evidence and limitations;
their interim pending gates are superseded by this full acceptance.

## Owner Closeout Update: 12/15/2026

- [x] Closeout gate 1: the owner tested and accepted the expanded Map/Road Coverage journey on the
  iPad Simulator, including checked-route changes, focused workouts, base-map changes and subsequent
  Road Coverage entity selection. The accepted camera/selection paths no longer block M11 closeout.
  The synthetic journey's final highlight assertion remains an unreconciled, non-blocking automation
  follow-up; this acceptance does not relabel that assertion as passing.
- [x] Remaining native Sync/source-editor, New Coverage detail-to-Map and administrator nested-editor
  journeys accepted by the owner's subsequent full review.
- [x] M11 qualification/sign-off gate closed by full owner acceptance. Physical-device and dedicated
  accessibility results not separately recorded retain their qualification limits rather than being
  marked as test passes.

That acceptance was recorded against Helm 521. It records Simulator acceptance, not physical-device
qualification. The later full acceptance above records milestone completion against Helm 524.

## Question-Mark Help Placement Follow-Up

The Simulator capture records Automated sync help anchored above the top of its 32px hit box instead
of the hovered cursor near its center. New Source additionally moves the Apple ID help button down
29px after the tap without moving its tooltip. The mismatch is shared `InfoTip` anchoring and
unobserved layout movement, not a feature-specific margin or visual-viewport offset.

Helm 524 centers touch/keyboard and non-hover pinned help on the button, preserves mouse
cursor-following, and tracks the active anchor through translations/reflow. Unit checks and six
published-assets iPad Pro/iPad Mini/desktop cases in both themes verify the gap, viewport
containment, 29px dialog translation/restoration and dismissal. Browser responses are synthetic; the
pre-fix native capture remains distinct evidence. Remaining native-journey and
physical/accessibility acceptance gates are unchanged.

## Global Held-Drag Release And Sync Disclosures

The owner accepted the live native Data Sync trial at 500ms and 300ms, then requested a permanent
250ms threshold globally across iOS tabs. Helm 523 applies the policy once to actual native vertical
scroll owners, including nested scroll chains, rather than a Data Sync selector. A stationary pause
of at least 250ms stops release momentum; short flicks and resumed movement retain native coasting.
Physical touch-event timestamps make the cutoff independent of delayed main-thread delivery. New
input interrupts the settling brake, and editing, selection, pinch/zoom, horizontal/custom pans and
Map/Helm gesture ownership remain intact.

The same rollout replaces Files/Events/Logs plus/minus markers with compact 24px orange SVG chevrons
from the shared 28px Consistency/Storage primitive. Browser checks measure their size, header/right
insets, color and orientation with the lists closed and open in both themes, including desktop.

Local and published iPad Pro/iPad Mini journeys use real Chromium touch input with an explicitly
emulated WebKit feature gate to check flick and held-release behavior on Data Sync and Stats. The
native Simulator tuning trace remains distinct evidence. These targeted checks do not close the
remaining physical-device/accessibility qualification or final owner milestone sign-off.

## Rapid Workout-Type Selection Follow-Up

The Simulator trace records a rapid touch on one checkbox followed by Safari's compatibility click
with detail 2 on the previous option at its old coordinates. This is an activation-target mismatch,
not popup reflow or stale visual hover. A touch-action-only trial did not fix it. The owner confirms
that the temporary physical-press ownership probe handles repeated rapid selections correctly.

Helm 522 applies that ownership through the shared option list in Workout Log, Consistency and Map.
Regression checks replay the captured target/coordinate mismatch, preserve native scrolling and
cancel handling, and retain mouse and keyboard activation. Local checks cover the three popup
compositions in both themes; published iPad/desktop application checks cover Summary and Consistency
with synthetic API responses. The temporary probe and recorder are removed. This targeted Simulator
confirmation does not substitute for remaining physical-device/accessibility qualification or reopen
the accepted Map/Road Coverage closeout gate.

## Closeout Audit: 12/14/2026

This is a historical audit. The full owner acceptance above supersedes its remaining M11 gates;
unchecked physical/accessibility tasks below are not reclassified as measured passes.

The owner accepts the latest UI refinements through Helm 512. The published Chromium reference
matrix now passes all 30 unique cases and 300 check groups: six reference iPad profiles plus the
older iPad, each in both orientations/themes, and two desktop theme cases. This covers current
sign-in/shell containment, shared sort geometry, Workout Log header/type/numeric filters, aggregate
gestures, Preferences rotation/focus, Consistency panning and Data Sync layout/state checks. It uses
synthetic API reads with live application mutations blocked.

The first aggregate batch reached the external 360-second command limit after 23 complete cases.
Focused 12.9-inch, 13-inch and desktop runs complete the matrix; the original timeout receipt is
retained rather than relabelled as an application failure or discarded. The combined result is under
`/tmp/opencode/current-session/m11-closeout-audit/combined-results.json`. TLS-error bypass remains
explicitly recorded for these UI-only checks. Earlier temporary paths in this document describe
historical runs; the closeout should retain concise current results and scope in repository prose.

The remaining M11 work is primarily qualification and evidence reconciliation:

- [x] Consistency chart-source handoffs and dragging accepted by the owner on 12/14/2026 after
  sustained use without unexpected behavior. This closes the later intermittent-gesture follow-up
  as well as the earlier scrolling review.
- [x] Summary range-total reveal accepted by the owner on 12/14/2026: the fade begins after layout
  work has completed and now looks correct.
- [x] Summary's geometry-based table correction accepted by the owner on 12/14/2026 after the
  original pull scenario works correctly. This closes the native Summary bounce follow-up.
- [ ] Record the remaining complete tablet journeys: populated sync progress/history and source
  editors; New Coverage grouping/detail-to-Map handoff; administrator nested-editor/dialog actions
  with rotation and field focus. The later 12/15/2026 owner update closes the expanded Map/Road
  Coverage gate.
  Existing component and focused browser evidence remains valid but is not a recorded end-to-end
  review of every one of these journeys.
- [ ] Complete physical iPad input/viewport qualification: on-screen and external keyboards, real
  browser/pinch zoom, browser chrome and safe areas, with selection, drafts, focus and Map state
  retained through rotation.
- [ ] Record VoiceOver reading/action order, visible focus, practical touch targets and tablet
  contrast/color-vision review in both themes. Captured screenshots and expected palette values
  alone do not establish these passes.
- [ ] Reconcile the final journey/device matrix and owner M11 sign-off after the checks above, or
  explicitly record an owner-approved scope change for any unavailable qualification. M11 remains
  in progress under the current plan.

Full ingest/load/resource benchmarks, broad security/failure-recovery qualification and desktop
native-zoom certification belong to M13; publication and production hardening belong to M14/M15.
This historical audit predates the full iPhone support acceptance recorded above.

## Explicit Map Touch And Dismiss-Only Pane Gestures

Helm 516 restores explicit map touch information independently of global hover. Quick raw-route taps
show the workout popup and temporary magenta highlight without focus/camera changes; a 500ms hold
focuses once. Production Coverage taps show road statistics. Touch previews expire after the shared
five-second lifetime and cancel on camera movement/context changes. Drag/pinch cancellation does not
consume native navigation.

The first outside touch that closes an unpinned pane is dismissal-only across tabs, including the
automatic narrow Map pane. Browser cases verify an outside tab button stays inactive until the
second touch, and the same first/second-touch ownership for a real Map road tooltip. Pinned and
owned-popup interaction contracts remain intact. New Coverage's bucket left inset is restored to the
shared 12px value without widening its tracks, with paired sort glyphs kept inside the cell.

The full UI suite passes 1,757 tests; focused real-renderer, pane, inset and published iPad cases
pass in both themes. Receipts are under `/tmp/opencode/current-session/map-touch-and-pane/` and
`/tmp/opencode/current-session/map-touch-and-pane-rollout/`. Native owner review remains separate.

## Global Hover And Touch Tooltip Policy

Helm 515 deploys the shared policy, replacing the earlier per-picker/header workaround. The full UI
suite passes 1,739 tests; compiled checks cover all 48 hover selectors, and four published iPad
application cases pass. All seven Deployments are healthy; the rollout receipt is under
`/tmp/opencode/current-session/global-hover-input-rollout/`.

The application now tracks actual hover input globally. Touch/pen disables hover and legacy
compatibility mouse events cannot restore it. Real mouse/trackpad pointer motion or press restores
hover even when the tablet's primary capability media still report touch. The CSS build policy
guards all hover selector branches; the former Consistency-picker/header media guards are removed.
Shared JS hover callbacks use the same predicate without consuming activation events. Consistency
bars use explicit tap/pinned help, canceled when their pan owner claims the gesture.

Browser replays open the real New Visits dialog from a touch tap, force an unrelated row's hover
state and confirm no false fill. They then restore a genuine tablet mouse, verify hover works and
switch back to touch. Pinned tooltip taps in both New Visits values and Workout Log Duration remain
visible while hover is disabled. Focus, selection, sort state and actual press feedback are tested
separately. Fixture bundles install the same input bootstrap as the application rather than relying
on device-size assumptions. Current browser receipts are under
`/tmp/opencode/current-session/global-hover-input/`.

## Circular Map Holds And Shared Pane Motion

The accepted follow-up fixes Road coverage at 269px with a 23px legend gap, reduces the route symbol
to 75% and the pressed-circle radius to 17.5 SVG units. Tests verify full legend containment and all
shared pressed-radius values. Motion samples require rail visibility no later than one render frame
after the surface reaches the strip-width boundary, in every shared pane mode.

Real-map pane fixtures verify all three shared 44px circular controls, the 8px zoom gap and 24px
route-control gap, route-only availability, mouse/touch/keyboard hold and cancel restoration, zoom
behavior and the 4px pressed-circle radius inset. The pressed fill matches the actual Fit button.
Routes/production Coverage and diagnostics holds are compared with existing Space behavior;
component cases cover pointer release outside, cancellation, capture loss, blur, disable and
unmount. Overlay fixtures require all legend labels to remain nowrap.

`npm run test:pane-motion` records intermediate opening/closing widths for Stats, Accounts, Settings
and Map in both themes, while asserting stationary content rectangles. The shared
prepare-then-reveal policy and post-reveal focus transfer avoid skipping the early animation when
the retained content first becomes visible. Native tracing captured the earlier roughly 100ms
initial paint gap; the common fix applies to every shared pane.

## Range Totals Inter-Card Gap Touches

The native Simulator capture records a gap touch at x=418 targeting the aggregate grid, followed by
Safari's adjusted compatibility click at x=408 inside Duration. The missing card press allowed that
click to take the desktop totals/averages path. Helm 521 ignores touch-mode aggregate clicks without
an originating card press; real card taps/holds, mouse clicks and keyboard/assistive activation are
retained.

Summary/input regressions replay the captured target and coordinate adjustment for touch and pen.
The tablet acceptance journey checks real inter-card whitespace, the adjusted-click replay and
normal card gestures in portrait/landscape and both themes, with iPad Mini and desktop coverage.
Published-assets iPad Pro and desktop cases pass using synthetic API data. The pre-fix native trace
is retained privately; the subsequent full owner acceptance closes this native journey review.

## Administrator Storage And Preview Touch Follow-Up

The pre-fix Simulator trace records an outside touch closing an OSM Regions preview while the
following pointerup and compatibility click still reach the table and activate its boundary action.
Focus/blur events were not part of that recording. A separate regression reproduces premature
release when the window-capture blur listener receives element blur during pane focus handoff.

Helm 517 restricts that release to actual window blur. `npm run test:admin-storage` renders the full
administrator application and waits for preview-toggle focus before verifying first-touch dismissal
and second-touch activation across Accounts, OSM Maps, Operations and Settings. Desktop and tablet
cases pass in both themes against local and published assets; responses are synthetic and mutations
are blocked. The subsequent full owner acceptance closes this native journey review.

The same cases measure both Storage disclosure chevrons at the shared 28px size, exercise opening
and closing sections, and verify centered two-line Prometheus-unavailable feedback with a red
border, no content overflow and automatic recovery. Existing accepted measurements survive refresh
failure.

## Map Overlay Selection And Attribution Links

Native Safari style probes show noneditable coverage labels/actions, zoom controls and attribution
text with WebKit selection/callouts set to none. Attribution anchors remain nonselectable but retain
default touch callout, real href/target and uncanceled context-menu events. This preserves Safari's
native page-preview eligibility; the OS preview itself remains a user/Safari interaction check.
Browser regressions verify overlay text dragging cannot create a selection, editable exceptions
remain selectable, and pane/map/menu/copy behavior is retained. The owner's local Road coverage
width-cap removal and wider legend gap/top margin are explicitly preserved in this rollout.

## Compact Coverage Overlay Headers

`npm run test:coverage-overlay-headers` renders both real overlay cards at five widths in both
themes. It requires a single uppercase Coverage diagnostics/version or Road coverage heading,
vertical centering against Fit, and matching Fit top/first-legend-bar clearance. The large duplicate
Road coverage title and Checked routes label are absent. Existing diagnostics renderer checks retain
counts, feedback, selections, tag wrapping and synchronized layer fades.

## Stable Calendar Dialog During Accessory Resize

The native Custom date range reproduction keeps a 1290px layout viewport while Safari's visual
height changes 1290 → 1224 → 1219px. The prior visual-center calculation moved its 305px dialog from
492.5px to 459.5px to 457px, unnecessarily moving the anchored calendar. Shared alignment now
retains layout centering unless the dialog genuinely collides with a visible edge.

`npm run test:dialog-accessory` opens both real date pickers, replays both height changes in both
themes, and requires exact unchanged dialog/calendar geometry when they fit. A further reduction
requires the dialog to move only far enough to keep its 16px bottom clearance. Focused unit tests
cover stable two-step resize, viewport offsets, real constraints and pixel snapping.

## Automatic Map Controls Pane

The latency fixture matches the reported 1,668 routes. It requires fewer than 80 mounted rows, the
complete ARIA set size, the last item at scroll end, zero shell scroll and preserved canvas, camera,
checked/type-popup state and focused-link behavior. Measured row heights and gaps retain the full
scroll extent, including a correction after actual font/row metrics become available.

The reload regression opens a focused-workout deep link before route data resolves. It asserts zero
horizontal shell/content scroll, complete rail-title containment, and that assigning a shell
scrollLeft cannot move the clipping frame. A native Safari probe reproduces the earlier 29px shell
scroll and shows clip restoring title bounds from -12..5px to 17..34px inside the 51px strip.
Focused-row tests verify only the list's vertical scroll position changes and ancestor
scrollIntoView is not invoked.

Native portrait measurements show a 1032px host, 336px controls pane and 696px canvas. The automatic
threshold uses that nominal canvas width without consulting the global report-pane preference. At or
below it, a shared-width strip replaces the reserved controls column and previews slide above the
larger canvas. Wider hosts stay open. The old narrow bottom sheet is replaced by the strip.

`npm run test:map-pane` renders real MapLibre at six wide/narrow/touch/mouse profiles in both
themes. It verifies shared strip width, legend/chevron center alignment, no manual pin controls,
fixed canvas geometry/resize count/camera through previews, hover/tap/outside ownership, Custom date
range and workout-type portal interaction, the 1032/1033px boundary and one retained canvas.
Existing shared-navigation tests cover persistent report/admin behavior separately.

## Paging Caption Side Gaps

`npm run test:pagination-spacing` compares the shared pager in Workout log, Task History and dialog
footer compositions at 744px, 1032px, 1376px and 1920px in both themes. Totals 1/12/587/2000 retain
a stable slot from first to last page, equal cross-context widths and 16px outer gaps; at the widest
caption the visible text also has those gaps. Deferred Road Coverage tests verify that an early
search preserves its row capacity but releases the larger placeholder caption after loading.

## Report Heading Spacing

The shared large report heading uses 19px of pane-top spacing and 19px below the heading for
Consistency, New Coverage, Storage Usage and Applied Chart Values. Responsive geometry checks verify
both gaps in portrait/desktop and both themes, and verify that non-titled panes keep their previous
top inset. The content-pane modifier is explicit so hidden retained Storage headings do not change
Regions spacing. Table captions and unrelated title styles are outside this setting.

## Responsive Sizing Follow-Ups

Side-by-side sync layouts verify a fixed 496px Automated sync column with normal two-column fields.
Only narrow touch portrait stacks Scope frames with the same 8px gap used below the legend. Those
frames start at half-form width and grow together to fit the widest one-line subtext, measured
independently from Start/End widths; desktop/landscape Scope choices remain side-by-side. Choosing
Specific date range reveals paired date controls. Source-option sizing remains independent.

Shared dialog geometry tests require 16px visual-viewport margins after preferred-height reduction,
including nonzero viewport offsets. Aggregate pixel/interaction fixtures use 72 workout types to
force a height cap, require a 16px bottom margin, scroll to the list end by keyboard and native
touch pan, and assert the original card/page remain stationary.

Stacked Storage Usage asserts equal pie/legend gaps between the bar's natural X-axis line box and
the section's bottom inset. Side-by-side cases retain the original 24px axis and right/center
alignment. Regions compares its preferred-frame Name/Status widths against the pre-pinning sizing
formula and keeps the 13rem Name in constrained layouts; complete headers and pin alignment remain.
New Coverage uses a fixed 45rem preference clamped to the pane, avoiding viewport-halving on iPad.

Ordinary user Preferences uses a content-boundary height in coarse-pointer tablet portrait: when the
real viewport has room, the English-label checkbox frame begins just outside the body clip. Rotation
tests preserve drafts/focus, and administrator Preferences retains its independent sizing. The
desktop composition and short-viewport limit remain the baseline for other layouts.

## Shared 16px Content Insets

All non-Map workspace pages now share a 16px safe-area-aware horizontal inset. Summary/Data Sync and
administrator/Stats report panes are checked separately; their preferred width limits and centering
continue to apply. Width and pinning regressions use 32px total inset instead of 40px. Map layout is
unchanged. Earlier 20px measurements in this log describe prior releases; the common inset
supersedes them.

## Data Sync Width And Stale Badge

Next run fixtures include a scheduled instant. Geometry checks require the time-zone badge beside
the time/AM-PM text with equal vertical centers, no manual transform, and full field containment.
PST 12-hour portrait cases place the whole time/badge group on a second line after the date; the
landscape and 24-hour checks permit a single line when it fits. The earlier first-line placement and
2px translation are superseded.

Badge placement checks separately verify Automated/Run detail header badges at their exact panel top
insets, freshness-name/badge center alignment, equal 12px Stale top/bottom gaps and the ordinary
12px source-name top inset when no badge exists. Intrinsic sizing and generic wrapping-parent checks
remain independent of these context-specific placement rules.

Safari portrait measurements showed 936px sections inside 48px side insets and a 40px-high Stale
badge stretched by its wrapped source-name row. A restored candidate-style probe yields 992px
operational/detail/history widths and a 25px badge. Data Sync now uses standard 16px safe-area-aware
insets at every breakpoint, retaining its 90rem maximum and established internal panel layout.
Schedule/Stale badges are inline-flex, nowrap, non-growing and vertically centered.

Job, schedule and Stale pills render through shared StatusBadge. `npm run test:status-badges` checks
all eight tones in regular/compact sizes, both themes and wrapping flex/grid parents: 64 intrinsic
height, single-line and centering cases. Domain labels and task behaviors remain covered by 265 Data
Sync tests; nine shared component cases cover palette/size and semantics.

The tablet runner includes a deliberately long stale source name. It asserts common preferred/full
section widths, single-line badges and label/padding/border-based height across reference profiles,
alongside the existing source-frame and Scope-radio sizing checks.

## Aggregate Outline Foreground

`npm run test:aggregate-borders` uses six populated synthetic workout types so the Workouts and
Energy previews overlap the Workout log. Pixel probes below the log's top edge require the complete
orange outer border in both themes at 1032px, 1376px and 1440px. The controlled old stacking state
fails with no orange pixels at the shared edge. TableViewport now isolates its internal sticky and
outline layers, while the aggregate section owns the foreground layer. Existing table width,
pinning, standard margins and aggregate reveal/touch behavior remain unchanged.

## Shared Pinned Columns And Header Floors

The count-column portrait regression verifies the accepted header start inset against the visible
search-icon inset, with the normal 8px end padding and complete header/arrow. Natural-width
measurement preserves nth-child positions using zero-width placeholder cells, so the first-column
compact inset cannot accidentally reduce every measured header's floor.

Road Coverage compares portrait geometry with its responsive addition disabled: Road/Path/Park must
gain exactly 36px (2.25rem), while landscape has no addition and restores its earlier tracks.
Header/body alignment and cumulative three-column left pinning are checked after the change and
scrolling.

`npm run test:table-pinning` renders the real Summary, Users, Regions, Announcements and Road
Coverage tables with synthetic responses. In both themes it verifies complete header labels, all
configured left/right pins, constant header/body alignment at intermediate/extreme horizontal scroll
offsets, value-fitting exceptions, stable 13rem region Name, 16px Summary insets and reachable
action menus. The shared sizing helper tests cover floor-preserving redistribution, fixed tracks and
zero/multiple pins on both sides. Headers retain full sort-arrow room and pinned cells use opaque
normal/hover surfaces with no vertical dividers or shadows.

A temporary Safari probe on the existing portrait Workout log confirms identical header/body
positions for two left pins and a right pin while horizontally scrolling; all injected styles,
attributes, scroll and focus are restored. This native geometry check is separate from full gesture
qualification. Full main-table row/pager fitting and Road Coverage resize regressions also pass.

## Portrait Table Width And Stacked Storage

Safari at 1032px portrait had 941px available for Users, but the old viewport-percentage rule
reduced the frame to 748.8px and forced unnecessary scrolling. A temporary candidate-style probe
uses all 941px, lets the actual table fit, and preserves focus and scroll; it is removed after
inspection without reloading the active workspace. The shared narrow-table rule now clamps the fixed
preferred width directly to available space. Users retains its 64rem cap; Announcements retains
72rem and wider sections retain their own preferred maximum.

The typography/width runner covers 15 widths from 744px through 2560px, both themes and both touch
and pointer profiles. Its 60 cases include 360 preferred-width checks across Users, Announcements
and wide sections with pinned/collapsed navigation. The 38-case navigation suite verifies the real
workspace compositions, including centered pie/legend groups and full-width bars when Storage Usage
stacks, while preserving right-aligned pie/legend groups in side-by-side mode.

The owner accepts the iPad Pro 13-inch Simulator appearance for both administrator and regular-user
workspaces. That scoped review complements this portrait follow-up; the remaining device,
orientation and accessibility checks retain their separate status.

## Calendar Accessory Resize

The Safari Manual sync reproduction starts at scroll zero with date fields visible. Opening Start
date reduced the visual viewport from 946px to 875px while the layout viewport stayed at 946px. The
364.5625px calendar still fit below the field with about 9.7px clearance, but the former 12px
collision padding triggered an above-field flip. The shared calendar now uses 8px edge clearance,
retaining its 12px field gap, right-edge alignment, field focus and real-collision fallback.

`npm run test:date-calendar-viewport` checks both inputs at 1376 × 946 and 1024 × 1366 in both
themes, including the accessory-height change and a further reduction that must flip above. The
controlled 12px baseline reproduces the unnecessary flip; all eight corrected field/theme/viewport
cases pass. This viewport-event regression complements the native Safari measurement, rather than
establishing physical keyboard qualification.

## Diagnostic Layer Visibility

Long residential-context JSON values are included in the synthetic diagnostic fixture. Checks
enforce equal content-edge clipping, value ellipses on dedicated rows, absence of horizontal group
overflow, and identical Overall/Expected button widths. The ID is an orange text action with pointer
cursor and a styled, stable `Copy segment ID` tooltip; the standalone icon button is absent.

The diagnostic fixture also verifies its single Owner diagnostic heading, pipe separators, primary
foreground values, sorted complete tag pairs and separator visibility at every wrapped line start.
Both normal and narrowed tag widths are measured after resize. The header/count-card/Overall result
gaps and summary/tags/segment/Expected result gaps are all 12px. Snapshot tag propagation is tested
for chosen, ambiguous and rejected portions; a read-only canonical clip query verifies real public
tag values independently of fixture data.

`npm run test:coverage-diagnostics` uses the real MapLibre renderer with synthetic API responses at
820 × 1180, 1376 × 946 and 1440 × 1000 in both themes. It checks pure-red rejected geometry at 75%
opacity below chosen evidence, gray selection, feedback availability, Space hiding only raw routes,
and Shift+Space fading rejected paint/highlights together with raw routes while disabling hit
targets and picking immediately. Render-frame opacity samples verify equal normalized fade progress
in both directions for raw routes, rejected red and rejected gray. Component tests additionally
cover modifier changes, blur/mode restoration, keyboard feedback activation and retained
source/layer identities. These checks do not establish physical-device keyboard behavior.

Milestone 11 is complete under the full owner acceptance above. This document retains its reference
sizes, journey order and evidence requirements. The
[milestone plan](implementation-plan.md#milestone-11-iphone-and-ipad-uiux) and
[responsive contract](functional-spec.md#feature-use-the-responsive-interface) own acceptance;
implementations reuse the [UI style guide](ui-style-guide.md).

## Reference Devices

The owner-requested matrix uses CSS pixels and device pixel ratio 2 for every tablet. Test each size
in portrait and landscape, in both light and dark themes. Landscape swaps the listed dimensions.
Models sharing dimensions share a layout profile; identical dimensions do not substitute for
recording the actual device and iPadOS/Safari version during physical-device review.

| Model | Portrait Width × Height | Device Pixel Ratio | Browser Profile |
|---|---|---|---|
| iPad Mini 8.3-inch, 6th generation / A17 Pro | 744 × 1133 | 2 | `ipad-mini-8-3` |
| iPad 10.9-inch, 10th generation / iPad Air 11-inch, M2 | 820 × 1180 | 2 | `ipad-air-11` |
| iPad Pro 11-inch, 2018–2022 | 834 × 1194 | 2 | `ipad-pro-11-2018` |
| iPad Pro 11-inch, M4 | 834 × 1210 | 2 | `ipad-pro-11-m4` |
| iPad Pro 12.9-inch / iPad Air 13-inch, M2 | 1024 × 1366 | 2 | `ipad-pro-12-9` |
| iPad Pro 13-inch, M4 | 1032 × 1376 | 2 | `ipad-pro-13-m4` |

Retain the older 768 × 1024 iPad profile at DPR 2 and a 1440 × 1000 desktop profile at DPR 1 as
regressions. This produces 28 tablet cases and two desktop theme cases per initial browser run.
These tablet/desktop counts describe the original reference run. The
[current full iPhone support policy](#current-policy-full-iphone-support) adds the accepted phone
scope and its separately recorded checks without changing the original matrix or results.

## Journey Order

| Slice | Required Review | Current Evidence |
|---|---|---|
| Shared shell, sign-in and Preferences | Reachable primary tabs, account menu, long names, viewport containment, modal actions, draft/focus preservation on rotation | Published reference matrix and focused checks pass; full owner journey acceptance recorded on 12/15/2026 |
| Summary | Dense/long workout rows, expansion, filters, date/calendar controls, paging, aggregate details without hover, focus and scroll retention | Header/type/numeric/aggregate checks pass; reveal, bounce and subsequent fixes accepted in owner reviews and final sign-off |
| Stats | Consistency chart details by touch, New Coverage grouping/paging/details, report-to-Map handoff, retained report selection | Browser checks pass; Consistency and complete New Coverage journey accepted in final owner review |
| Data Sync and Data Sources | Populated task progress/history, disclosures, filters, retry/cancel availability, source editors and delayed responses | Populated browser journeys and native follow-up evidence retained; complete journeys accepted in final owner review |
| Map and Road Coverage | Routes/Coverage, touch selection and details, automatic narrow controls strip, date/style controls, usable map space, camera/selection retention, visible attribution | Expanded state/selection journey accepted on the iPad Simulator; full owner sign-off recorded; synthetic highlight assertion remains a non-blocking follow-up |
| Administrator workspace | Accounts, OSM Maps, Announcements and Settings, including dense tables and nested dialogs | Dense-table, navigation and nested-editor browser/native evidence retained; complete journeys accepted in final owner review |
| Device and accessibility qualification | Safari/iPadOS, real keyboards, browser zoom, safe areas, rotation, VoiceOver, contrast and color-vision distinctions | M11 accepted on reviewed scope and recorded evidence; separately unrecorded physical/accessibility results remain qualification notes, not inferred passes |

Preserve existing desktop composition and feature-specific state/authorization contracts at every
step. Test read-only journeys with synthetic responses; exercise mutations against disposable
fixtures. Record unavailable device checks explicitly rather than inferring a pass from emulation.

## Reproduce The Initial Browser Matrix

From `ui/`, build the candidate and run:

```sh
npm run build
npm run test:tablet
```

`npm run test:road-layout` additionally compiles the real Road Coverage dialog in an isolated
synthetic fixture, without WebGL or private route data. It checks constrained/unconstrained resize,
unclipped headers, desktop restoration and 10/50/100-record page transitions in both themes.

`npm run test:navigation-pane` exercises the shared pane with real date-range menus in all 30
reference cases plus 1920px and 2560px desktops, the 1210 × 748 and 1376 × 946 Safari-sized
landscape views, an 834 × 1124 portrait view and a tall desktop in both themes, totaling 42 cases.
Check 300 ms intermediate widths, increased table space, hidden controls, bottom-to-top rail
headings, hover/touch/keyboard preview, pinning, date-menu ownership, global tab state and reload
persistence. Assert full-page content/title centers with constrained-width fallback, unchanged
report geometry throughout preview opening, immediate final fitting after collapse/pinning and real
Shift+Up/Down selection while collapsed. The same fixture renders the real Storage Usage component
from synthetic metrics: check its desktop-capped tablet width, desktop width limit, and single-line
metadata/footnote where they fit. Real Announcements fixtures verify full headers, row values,
sorting, action menus and horizontal fit at the reported iPad landscape sizes in both navigation
states. The real Helm inspector uses an 81-row hierarchy to check available-height fitting below the
former 15-row minimum, the 35-row ceiling, exact 16px frame-bottom margin, final-row visibility
through internal scrolling, and retained DOM/scroll. It also resizes the active Helm report between
portrait/landscape and short/tall desktop sizes without tab reactivation. It uses synthetic local
markup and bundled production styles.

Helm column checks retain all three headers/cells, fit tracks against actual scrollport width and
pin Key/Source while Value overflows horizontally. Use a long URL-like scalar rather than only short
numeric fixtures: the old three-minimum-track check falsely reported a fit on Safari.
Browser-generated touch swipes pan the body and header; verify synchronized offsets, full Source
visibility, stable Key position/width, opaque hover/padding coverage and no outer horizontal
overflow. Check keyboard End without horizontal reset, per-view two-axis restoration, no-result
centering and both navigation widths. The vertical scrollport reserves actual vertical scrollbar
space so classic gutter handling cannot shorten the horizontal range or desynchronize the header.
Current receipts are under `/tmp/opencode/current-session/helm-pinned/`.

The subsequent native Safari preview measured 1,439px of unfiltered content in the reported 749px
scrollport, restoring a real pan range. The owner refined that layout to pin tightly measured Source
on the right, keep 20px fixed gutters and align VALUE with text inside its highlight frame. Final
widths were 276px Key, 1,061px Value and 122px Source. Highlight follows the pressed key through
vertical/horizontal motion; contacts during native inertia were still suppressed by WebKit. The
table-scoped interruptible touch-momentum preview passed the owner's rapid handoff test. Pinch is
permitted; wheel and keyboard behaviors remain available. `UI_HELM_SAFARI_TOUCH=1` exercises this
capability branch in Chromium, including an actual coast, a different row press before stopping,
immediate glide cancellation and continued dragging. Native/default-gesture cases remain distinct.
Current receipts use `/tmp/opencode/current-session/helm-interruptible/`.

Helm collapse checks now close the hierarchy while panned, assert that short exposed values remove
the horizontal range and clamp the offset to zero, then reopen it. Unit cases include a wide value
under a closed nested key and search-revealed ancestry. Only rendered expanded/search rows size the
column, including rows below the vertical clip; vertical scrolling alone keeps widths stable.

Authentication geometry checks assert one brand line, icon/text vertical centers, circular contour
gradients with uniform transforms, and a 24px left privacy-caption inset. The approved 4px relative
downward offset reduces its rendered bottom box inset to 20px at every size. Font ink checks account
for that optical shift rather than accepting paragraph boxes alone. Native Safari sampling changed
the caption's estimated ink-bottom inset from 25.61px to 23.61px against its 24px left inset by
tightening the line height. `UI_AUTH_ONLY=1` runs that read-only public-frame check without
authenticated journeys; `UI_AUTH_VIEWPORT=320x640` scopes additional small-screen sizes. Phone, iPad
and desktop checks in both themes are under `/tmp/opencode/current-session/auth-polish/`.

Administrator caption and non-caption compositions must have identical navigation heading and
collapsed-chevron top coordinates, including Settings and OSM Storage Usage. Check tab changes
without changing the saved pane state.

Trusted touch taps on Helm leaf keys/values and branch keys must pin their shared tooltip without
expanding/collapsing the row. Empty row space and summaries without help still toggle branches; pair
the displayed path with the sole highlighted row before and after these actions. Check
outside/search/scroll dismissal and retained mouse hover. Real Regions markup also checks the stable
13rem Name width and visible pinned status/ellipsis actions. Readable header/value minimums may now
require horizontal scrolling; the former 60% Name compression is superseded.

Regions' Name and Workouts value taps must pin help without opening boundaries. Verify one owner,
tap-to-dismiss, selection retention and ordinary row actions on empty/no-help targets. Trusted taps
6px above/below and 8px right of Workouts text must also toggle help when the target is the cell
padding rather than the original trigger. Create-banner, create-email and edit-banner dialogs must
keep Discard and the complete Post/Send split control inside the footer with matching
top/bottom/right insets and a correctly sized Save as draft menu. The 1376 × 946 cases include a
Chromium long-press input check, separate from physical iPad selection menu qualification.

Region progress cases exercise 58-task processing history, inserted failure chrome and a compact
three-task deletion history. Assert whole-row capacity up to 20 plus the exact legacy 8.875px
allowance on desktop and tablet, with no clipped complete row and no extra allowance for histories
that fit entirely. Check the preview at both Home and End, maximal use of available height,
unchanged 20px bottom spacing and native Home/End reachability. Account for horizontal scrollbar
height on constrained widths; keep the same scrollport through changes. Completed histories also use
cropped pixel checks at Home to require an empty partial-row band: no visible status icon, step
number, task label, batch or timestamp text may intrude.

`npm run test:header-layout` checks 34 light/dark tablet/desktop cases with owner and administrator
tab groups. Short/long branding and profile names must not change the page midpoint of either group,
overlap controls or widen the page. Preserve 44px account targets and symmetric safe-area insets.

`npm run test:table-text` checks the shared table palette, loaded font, touch-specific 450/750
weights and pointer-only 400/700 weights in both themes. Users caps at 64rem on wider desktop and
tablet viewports while retaining its constrained layout. Pagination buttons and SVG descendants must
be nonselectable together with Page x of y and its hidden width sample; touch cases include a
long-press near the caption, separately from physical Safari editing-menu qualification.

`npm run test:main-tables` checks real Summary, Regions and Announcements components with 300
synthetic records. Exercise preferences 10, 25, 50, 75 and 100 across the full reference tablet
matrix, the current Safari-sized view and desktop windows from 500px to 2200px tall. All six page
controls and bottom insets must remain visible at both table scroll extremes and after paging.
Fetched pages retain their full record count, at most 25 rows are fully visible, and tall windows
show the full 25-row ceiling. Check pinned/collapsed navigation and resizing while a Summary page
request is pending. Mini portrait keeps its existing responsive card composition instead of
converting cards into a table.

`npm run test:boundary-viewport` exercises the real boundary dialog and MapLibre with a simplified
public Oregon polygon and a synthetic base style. Its 36 cases include the tablet matrix, the 1376 ×
946 Safari-sized viewport, wide/tall desktop and short desktop regressions. Projected boundary
vertices must stay within the visible canvas padding after opening, rotation/resizing and reopening;
the same canvas persists, and a theme-only change retains a manually adjusted camera. These are
Chromium browser checks, separate from native Safari or physical-device qualification.

The runner uses local Playwright Chromium by default. Set `PLAYWRIGHT_WS` to an available remote
Chromium endpoint when required. `UI_ACCEPTANCE_OUTPUT` selects the artifact directory, defaulting
to `ui/test-results/tablet/`. Default navigation uses `https://tablet-fixture.example.test` with all
application assets fulfilled from `ui/dist/` and all API responses intercepted; no DNS or server is
required for that origin.

Set `UI_TABLET_PROFILE` to one of the table's browser-profile names for a focused run. Omit it for
the full reference matrix, including the older-iPad and desktop regression profiles.

To verify published assets, set `UI_BASE_URL` to the deployed public origin and `UI_DIST_FIXTURE=0`.
API interception and the mutation guard remain active. The runner blocks other origins, records
unexpected API reads and rejects non-GET API requests. It uses no private accounts, credentials or
GPS data and performs no live application mutations.

If a test browser lacks the deployment's CA, `UI_ACCEPTANCE_IGNORE_HTTPS_ERRORS=1` explicitly
disables TLS validation for that UI-only run and records the choice in `browser.json`. This option
does not establish TLS acceptance or change application/deployment TLS settings.

Each case checks sign-in and shell containment against the configured CSS viewport, all four primary
tabs and their 44px targets, Preferences draft/focus retention after a viewport rotation, Cancel
focus return, Summary/Stats/Data Sync navigation, retained Summary DOM and the selected Month
report. Synthetic Running and Walking aggregates exercise tap-to-extend breakdowns on all four
cards, row taps, overlay placement without table movement, same-card dismissal, different-card
handoff, outside dismissal and 500 ms hold/release totals/averages switching through browser touch
input. Desktop hover/click and keyboard mode switching remain checked. Two connected Manual sync
sources exercise equal frame widths, one-line subtext, half-width minimums and intrinsic growth
without changing Scope radio widths. A deliberately long source name must wrap without widening the
shared frames. Screenshots capture sign-in, Summary, an extended aggregate and the rotated
Preferences dialog; `browser.json` records the checks and failures. Inspect captures separately for
visual quality. A successful capture alone is not a visual or accessibility pass.

Workout header checks hold both the Date label and its sort glyph, confirm that the seven-day filter
opens and remains open through release without changing sort direction, and verify no text
selection. Header descendants are nonselectable while table cells retain selection. The published
suppression rule is also parsed in Safari, where the trigger, label and sort glyph report
`-webkit-user-select` and `-webkit-touch-callout` as `none`; that CSS probe is separate from
observing the native OS menu.

Stats checks also cover the shared label/control row's 16px gap, a 22px decorative SVG star and its
gradient, real browser-generated horizontal touch input, same-event peer alignment and complete
mounted bar coverage while dragging. Desktop cases include mouse drag and horizontal wheel input.
`UI_SCROLL_METRICS=1` additionally records bar allocations and touch-handler timing; these local
Chromium measurements are distinct from Simulator or physical-device frame-rate qualification.

Mobile Chromium may expand its layout viewport to accommodate an overflowing grid. Compare
`innerWidth` with the configured viewport as well as document width; comparing document width with
`innerWidth` alone can conceal unwanted scaling.

Numeric popup checks enable the duration slider and start real mouse/touch drags above, below and
beside its painted handle. The native target and comparison button share a 2.25rem square/height;
the painted handle stays 1.5rem by 1rem. Native input steps and platform pointer-to-value mapping
remain in charge. Separate before/after pixel/hit-test captures include diagonal halo points.

## Ten-Row Preferences And Road Coverage Columns

Rows per page offers 10, 25, 50, 75 and 100 for both owner and administrator preferences. Helm's
default remains 25. Fixed-frame tables use a 10-row visible cap for preference 10 and 25 otherwise,
while their full preferred pages remain accessible. Task artifacts use 10 records only for the
10-row preference and retain their established 25-record pages otherwise; page-size cache keys and
retained heights cannot mix those sizes.

At full size, Road Coverage keeps its existing column widths. If its table would overflow a
constrained dialog, the City/County/Region and four visit-date columns lose 0.5rem each, bounded by
measured header minima, and Road/Path/Park uses the remaining space. Every minimum includes the
complete label, padded button and reserved sort-arrow lane. The table fits all seven columns at the
tested 1376px width and restores desktop widths after expansion. Once the name reaches its minimum,
any remaining overflow scrolls rather than clipping a header. Browser cases span widths 744–1920px
in both themes. Receipts are under `/tmp/opencode/m11-road-layout-candidate/` and
`/tmp/opencode/m11-ten-rows/`.

## Initial Findings

### Touch Hover And Date/Time Separators

Safari inspection of the reported Road Coverage opening highlight found an unselected header with
`:hover`, no active/focus state and unchanged sorting; focus remained on Close Road Coverage. Shared
header hover styling is now limited to hover-capable media, with real press and keyboard feedback
retained. The isolated dialog runner can use `UI_TOUCH=1` to open through an overlapping wide
button, force stale hover under touch media and verify transparent background, unchanged initial
sort, intentional tap sorting and keyboard activation. Desktop still receives its normal hover fill.

The shared English date helper normalizes only the literal join between date and time to `, `.
Safari's real Intl output for the example instant uses `at`; the compiled helper produces a comma
for all three date orders and both clock choices. Time zone, precision and date-only behavior remain
unchanged. Receipts are under `/tmp/opencode/m11-header-hover-date/`,
`/tmp/opencode/m11-header-hover-mouse/` and `/tmp/opencode/m11-header-hover-touch/`.

The Mini's 744px portrait width previously hid all primary tabs, leaving no touch navigation between
workspaces. Shared primary navigation now starts at 46.5rem, while the compact header retains the
avatar and accessible account name without displaying the full profile name. Other narrower tablet
headers also omit the visible account name until the existing 64rem desktop breakpoint. Primary
labels remain on one line and their targets retain at least 44px width and height.

The sign-in grid's previous 19rem plus 30rem column minimums forced the older 768px iPad to a 784px
layout viewport. Flexible column minimums remove that expansion while retaining the established
split composition and larger-desktop column constraints.

Aggregate cards previously ignored touch for previews while routing taps into the desktop mode
toggle. A tap now extends/collapses the breakdown; a 500 ms press-and-hold switches totals/averages
once and keeps it extended. Touch breakdowns overlay the Workout log like desktop previews without
moving the table, and touching a nonfocusable breakdown row no longer dismisses its own panel
through button blur. Canceled or moving gestures cannot switch mode. Desktop hover/Shift/click and
keyboard behavior retain their existing contracts.

Breakdown separators are top borders on subsequent rows, so the last workout type has no trailing
divider while the panel retains its outer border. Browser checks also verify that the overlay leaves
the Workout log's position unchanged and that tapping a different card transfers the open preview.

Manual sync Sources now use one aligned column whose common width is the larger of the existing
half-width minimum and the widest type/status subtext's natural width, bounded by the panel. Source
names and supplementary status messages do not inflate this intrinsic width. The compact layout
remains full-width, and Scope frames retain their prior layout.

## iPad Simulator And Safari Testing

In addition to Playwright Chromium, Safari testing is available through iPad Simulator using the
`ios-webkit` MCP server. The simulator currently runs Safari on an iPad Pro 13-inch. Use device and
page discovery to find the existing Workouts Explorer tab, then attach to that page. Attaching does
not require navigation or a reload; preserve the existing page state when inspecting it.

### Manual And Automated Panel Heights

With one source and New data only selected, the live large-desktop Chromium comparison at 1920 ×
1080 measured Manual at 396.97px and Automated at 397.22px. Simulator Safari at 1376 × 946, DPR 2
and scale 1 measured 401.38px and 408.22px respectively. Padding matched; browser-specific
`line-height: normal` metrics accumulated differently across headings and definition lists, and
`align-items: start` did not enforce equal frame heights.

The two-column grid balances both frames only for the single-source, incremental state. Its final
form row absorbs the balancing space above Start sync, retaining the button's normal bottom inset.
Shared explicit line heights normalize headings, legends, source subtext and definition-list values.
Block-level flex schedule labels avoid the remaining cross-browser inline-baseline gap. Published
Chromium at both widths and a temporary Safari style probe measure both panels at 391.4375px, with
21.65625px above Start sync and a 21px bottom inset. The probe restores the original page styles
afterward. Selecting Specific date range restores independent sizing; returning to New data only
restores alignment. Multiple sources and stacked layouts retain their existing behavior, with no
fixed panel height or browser-specific pixel compensation.

Record the live URL, layout and visual viewport dimensions, visual viewport scale, device pixel
ratio and page/container scroll positions with each relevant observation. Safari browser chrome can
reduce the usable viewport below the reference device dimensions. Use live page evaluation for
current state because the discovery listing may retain an earlier URL after client-side navigation.

Simulator Safari provides a WebKit verification path alongside the Chromium matrix. Record its
journey results separately; simulator availability alone does not establish a Safari acceptance pass
or replace physical-device qualification.

The initial live inspection measured a 1376 × 946 CSS-pixel viewport at DPR 2 and scale 1. Manual
sync Sources subtext fit on one line with the frame at its existing half-width minimum. A live
reload verified two integrated 22px SVG perfect-month stars, unique gradient references and a 16px,
vertically centered Consistency label/control row. Separate layout probes checked all three shared
field labels. Distinguish temporary style/DOM probes, JavaScript-dispatched events,
browser-generated input and the owner's actual gestures in receipts. The complete Safari Summary
overlay/divider gesture replay remains outside the recorded acceptance scope.

### Gold Star Artwork

The perfect-month marker is a font-independent SVG with directional gold fill and edge gradients,
subtly rounded/wider lower tips and darker bottom shading. Its established 22px placement, award
rules and accessible bar meaning are unchanged. Playwright renders before/after artwork at the
actual size and DPR 1/2, with enlarged vectors and eight-times raster pixels in both themes. Safari
also successfully decoded and rasterized the gradient; these isolated artwork checks are separate
from live chart integration. Receipts are under `/tmp/opencode/m11-star-refinement/`.

### Horizontal Sheet Panning And Bar Runway

The report data is already loaded; only a bounded bar window is mounted in the DOM. A viewport of
runway on either side, plus focused/touch-anchor bars, keeps upcoming periods available without
allocating the entire history. Horizontal touch/mouse/wheel movement prepares any newly needed
window before exposing its offset, then advances all open charts together. Vertical touch movement
and pinch zoom retain their browser behavior. A touched bar remains mounted until release.

Reuse that window until the viewport nears its runway edge and recenter after release. Cache pane
bounds between layout changes; keep axis/font/viewport measurement out of the move loop. Local
Chromium comparison of 300px iPad-profile drags found earlier 8–17 ms handler spikes reduced to
roughly 0.1–0.4 ms, with zero bar mounts/removals during the sampled drag and the refill after
release. This measures handler/render work, not end-to-end iPad frame latency.

The owner confirmed that sheet panning removed follower mismatch and blank reveal in Simulator
Safari, then reported remaining frame skipping. After the cached/runway-reuse optimization in Helm
436, the owner accepted Simulator Safari scrolling: "Much better. Works great now." This closes that
Simulator scrolling follow-up; physical-device qualification remains separate. Do not attribute the
earlier estimated 250 ms follower lag to the Simulator alone. Passive diagnostic globals can
disappear on page reload, so a missing sample cannot establish input timing. Receipts are under
`/tmp/opencode/m11-sheet-scroll/`, `/tmp/opencode/m11-scroll-render-baseline/`,
`/tmp/opencode/m11-scroll-render-final/` and `/tmp/opencode/m11-scroll-smooth/`.

A later owner demonstration captured four stalled horizontal gestures among 24 chart touches. Each
began with an unclaimed 2.5–3px horizontal move. After a single 20–25px sheet update, Safari
delivered a noncancelable move and pointer cancellation; the application abandoned the drag and the
touched pane rolled back, propagating that old offset to peers. The temporary trace saved 5,053
events without dropping samples and restored all property hooks/listeners afterward.

The correction reserves cancelable horizontal movement before the 4px activation threshold while
leaving subthreshold layout/click handling and vertical/pinch input unchanged. Week/Month component
regressions cover six source switches in each direction sequence. The Chromium tablet runner also
switches between charts six times with browser-generated touch input, checking movement and shared
offsets, in both themes and orientations. This is distinct from post-fix native Safari acceptance;
the owner should repeat the demonstrated gestures after refreshing the deployment. Trace and
candidate receipts are under `/tmp/opencode/consistency-gesture-debug/`.

The owner accepts this follow-up on 12/14/2026 after sustained Consistency use with no unexpected
dragging behavior. The post-deployment native chart-to-chart dragging item is closed.

## Summary Overflow And Popover Bounds

An 11-inch Simulator Safari landscape probe at 1210 × 748 found a correctly fitted table but a 672px
content viewport with an 831px scroll range. Invisible, absolutely positioned breakdowns were still
up to 560px tall. Collapsing their block size and clipping descendants removed the 159px blank
scroll range exactly; the temporary probe restored the prior scroll position.

The expanded panel keeps a fixed padded shell and a separate scrolling list. Its top/bottom clipping
insets are 12px, with no extra first-row top or last-row bottom padding. It may overlay the pager
and remains capped 16px above the visual viewport bottom. Browser checks use 72 synthetic types
across 834px/1032px portrait, 1210 × 748 and 1376 × 946 landscape, and desktop in both themes. They
check closed-page overflow, empty-pager-space touch drags, internal keyboard and touch scrolling,
fixed clipping insets, bounds and foreground borders.

The same runner long-presses every visible Workout log header and checks 16px popup bounds,
including large type lists and nested comparison menus. Full-app checks additionally use the actual
content owner below the header. Set `UI_TABLET_BROWSER_CHROME_HEIGHT=86` to subtract the observed
Safari chrome height from tablet viewports; this yields the 11-inch and 13-inch landscape content
sizes above without changing the full-screen reference matrix. Receipts are under
`/tmp/opencode/summary-scroll-insets/`.

## Safari Bounce And Sync Rotation

A subsequent native 11-inch Simulator capture recorded a downward pull at row 1 with unchanged
layout dimensions: root height 748px, content-owner height 672px and zero root/owner scroll offsets.
Safari reported visual heights as low as 611px, shrinking the fitted table from 253.41px to 116.41px
before rebound. The shared overscroll guard now retains the established fit for that gesture,
including overlapping pulls and rebound events. Rotation/layout dimensions, pinch zoom and new focus
bypass it; a different visual viewport is accepted after 400ms of post-release quiet.

Nine scheduling/gesture tests and six browser replays across Summary, Regions and Announcements
cover the recorded contraction/rebound, unguarded keyboard-style viewport shrink, cleanup and real
resizing. Native post-deployment bounce acceptance remains separate from these replays.

The owner's 12/14/2026 retest confirms that Summary still dynamically refits its table during a
page-level top-edge pull. The screen dimensions are unchanged. This remains an open native Safari
defect; the earlier synthetic table-origin pull replays do not close it.

The follow-up native trace records constant 834 × 1210 screen dimensions, an 834 × 1124 layout
viewport and an 834 × 1048 content owner while visual height, `innerHeight` and root panning vary.
The table drops from 629.40625px to 619.40625px during the panned rebound before restoring. The
owner requires a geometry-based rule independent of pull origin. The replacement derives page fits
from layout/container dimensions and normalizes root-page movement, with no gesture listeners or
quiet timer. Keyboard-editing and pinch-zoom modes retain visual clipping. Geometry unit tests and
browser replays cover pure visual changes without any touch events, the recorded panning sequence,
genuine resizes, flow-chrome changes and focus/zoom behavior. Final owner review of the deployed
correction remains to be recorded.

Helm 513 deploys that geometry-based policy. All seven Deployments are healthy, and four published
iPad application cases pass in both themes/orientations. The 146 focused unit cases, landscape
viewport replay and portrait/desktop page-fitting cases pass; capture and rollout receipts are under
`/tmp/opencode/current-session/summary-viewport-geometry/` and
`/tmp/opencode/current-session/summary-viewport-geometry-rollout/`. Temporary native capture hooks
and container build stores are removed.

The owner confirms on 12/14/2026 that the correction works on Summary. Its native bounce follow-up
is closed. Helm 514 moves New Coverage to the same shared page-table composition, with its full
preferred page internally scrollable and its frame/bucket column 1rem narrower. Both visit tracks
retain their former widths, including minimum-bound layouts through compact bucket insets. Shared
browser cases cover all page preferences, page/content bounce, pending-page resizing and short final
pages without blank scrollable spacer rows. The generic tablet sizing behavior is documented in the
UI style guide; New Coverage's final native report-specific review remains part of Stats.

Data Sync rotation was measured at 834 × 1124 portrait and 1210 × 748 landscape. Before correction,
both landscape cards grew to 529.78px instead of the 391.44px recovered by leaving and returning to
the tab. Sources grew from 64.39px to 100.39px and Scope choices to 168.39px. Outer-layout and
text-adjustment experiments did not prevent it. Explicit `max-content` automatic rows on the inner
Sources/Scope grids passed the native rotation: cards remained 391.44px and choices 64.39px without
a tab round-trip. The owner confirmed the preview. Outer widths/balancing and controlled inputs
remain intact.

Full-app cases compare rotated and tab-reactivated dimensions/checked controls with one source
(`UI_SYNC_SINGLE_SOURCE=1`) and multiple sources. Current receipts are under
`/tmp/opencode/current-session/`. Older temporary development artifacts were removed at the owner's
request to reclaim disk space; earlier receipt paths in this document are historical references.

## Range Totals Reveal Scheduling

Native Safari measurements found the settled 500ms stepped fade reached all opacity levels, but
returning to Summary delayed the first sampled frame by about 350ms and produced another 156–171ms
gap, skipping early levels. A temporary preview using the source-compiled responsive-frame scheduler
held the initial opacity through layout and showed all levels in five consecutive returns;
animation-frame gaps were 17–33ms. The preview restored all styles and attributes afterward.

The scheduler waits for four responsive frame intervals and uses idle budget when supported; this
Safari instance has no idle-callback API. It measures actual callback arrival, resets after delayed
frames and cancels obsolete work. The tablet runner enables normal motion for the reveal check,
injects 90ms and 70ms busy frames during preparation, and checks that both leave the cards pending
before the full 500ms animation. It then restores the journey's reduced-motion setting. Unit checks
cover visibility, cancellation, refresh/focus retention and immediate reduced-motion behavior.
Receipts are under `/tmp/opencode/range-fade-probe/`. Source-scheduler preview evidence is distinct
from owner acceptance of the deployed page.

The owner accepts the deployed reveal on 12/14/2026, confirming the fade now starts after layout
work has completed. This native reveal follow-up is closed.

## Physical Device And Browser Review

The initial automated matrix uses touch-enabled Chromium with DPR 2 and viewport resizing. It does
not certify Safari, actual orientation events, the on-screen keyboard, external-keyboard behavior,
native browser zoom, browser chrome, home-indicator safe areas or assistive technology.

For physical-device receipts, record the model, iPadOS/Safari version, theme, orientation, zoom,
keyboard type, journey and observed result. Exercise focused fields near the keyboard, dialog
header/footer reachability, outside/Escape dismissal, tab and Map state after rotation,
pinch/browser zoom, safe-area attribution and VoiceOver reading/action order. Keep screenshots
synthetic and reference captured evidence for both themes and color-vision review when recording
additional qualification. M11's owner-approved closure does not infer these separately unrecorded
results.
