# UI Style Guide

## Golden Rule

**New UI compositions must maintain visual and behavioral consistency with previously implemented
elements and adapt to the selected light/dark theme. Prefer prior art whenever implementing
something similar.**

Before designing a new table, dialog, dropdown or control, find its closest existing counterpart.
Reuse its components, semantic styles and interactions; do not build a parallel visual language for
a new tab.

This is a reminder for implementation and review, not a stylesheet specification. It prescribes no
CSS values, dimensions, colors or timing constants. Obtain those from the shared implementation and
the applicable feature contract. An old screenshot, a historical rollout or a known inconsistency is
not a new precedent.

The [functional specification](functional-spec.md) and planned
[admin workspace specification](admin-ui-spec.md) own feature-specific labels, availability and
behavior. [Architecture](architecture.md) and the
[UI foundation decision](decisions/006-ui-foundation.md) own implementation boundaries. This guide
consolidates their reusable presentation principles; feature requirements and accepted exceptions
remain in their original documents.

Keep feature-specific labels, tooltip copy, retry policies and server lifecycle rules in those
feature contracts, not in this guide.

## Start With Existing Compositions

| Need | Prior art to inspect and reuse |
|---|---|
| Standard table, caption, footer, empty feedback and table-dialog chrome | [DataTable primitives](../ui/src/common/components/DataTable.tsx), [SearchField](../ui/src/common/components/SearchField.tsx) and [TextAction](../ui/src/common/components/TextAction.tsx); combine with the shared viewport and paging components |
| Section headings, aggregates, workout tables, row menus and provenance | [Summary](../ui/src/user/summary/Summary.tsx) |
| Dense searchable dialogs, clickable identity/date cells, focus and fit | Road Coverage in [MapPage](../ui/src/user/map/MapPage.tsx) |
| Map path opacity and provider/private overlay stacking | [mapPresentation](../ui/src/user/map/mapPresentation.ts) and the [layer contract](functional-spec.md#map-layer-stack-and-opacity) |
| Circular Map zoom, current-location and route-isolation controls | [MapCircleButton](../ui/src/common/components/MapCircleButton.tsx) and the [live-location contract](functional-spec.md#browser-live-location-and-recenter); share SVG circle geometry, interaction states and the existing control column |
| Browser current-location map overlay | [useCurrentLocation](../ui/src/user/map/useCurrentLocation.ts), [currentLocationOverlay](../ui/src/user/map/currentLocationOverlay.ts) and [MapPage](../ui/src/user/map/MapPage.tsx); keep sensor, native map rendering and camera/control ownership separate |
| Route start/finish markers | Raster symbol sprites in [MapPage](../ui/src/user/map/MapPage.tsx) and the [endpoint contract](functional-spec.md#route-endpoint-markers); preserve circle/square gradient geometry, theme-independent slate outlines and focus/fade ownership |
| Report sidebar, grouped table replacement and table-to-Map navigation | [StatsPage](../ui/src/user/stats/StatsPage.tsx) |
| Administrator tab/category hierarchy | Reuse [StatsPage](../ui/src/user/stats/StatsPage.tsx) left navigation and shared shell/workspace behavior; feature contracts live in the [admin UI specification](admin-ui-spec.md) |
| Collapsible navigation and automatic Map controls | [NavigationPane](../ui/src/common/components/NavigationPane.tsx) owns clipped reveal, rail and hover/touch preview; report/admin panes use saved pinned state, while Map uses width-driven automatic mode |
| Phone section navigation when no left pane is shown | [SectionNavigationSelect](../ui/src/common/components/SectionNavigationSelect.tsx), shared through SidebarNavigation/NavigationPane; match the Date range picker and retain explicit section/routing state |
| Framed caption/value/V dropdowns | [LabeledDropdown](../ui/src/common/components/LabeledDropdown.tsx), `LabeledDropdownItem` and `LabeledDropdownEditor`; shared by Date range, section navigation, Base map and task filters |
| Editable application settings pages | [AdminApplicationSettings](../ui/src/admin/settings/AdminApplicationSettings.tsx): shared section caption, Preferences-width/padding/category headings, intrinsically aligned checkbox frames and delayed multiline help |
| Timeline bar charts, outlier scales and report disclosures | [ConsistencyReport](../ui/src/user/stats/ConsistencyReport.tsx), [chart helpers](../ui/src/user/stats/consistency.ts) and the [Consistency contract](functional-spec.md#consistency-report) |
| Session-owned tab retention, visibility and scroll ownership | [RetainedTab](../ui/src/common/components/RetainedTab.tsx) and the [workspace contract](functional-spec.md#feature-retain-tab-workspaces) |
| Shared first/last, single-step and multi-page navigation | [PageNavigation](../ui/src/common/components/PageNavigation.tsx) |
| Owner/admin header and compact active-tab navigation | [ResponsiveHeader](../ui/src/common/components/ResponsiveHeader.tsx) and the [responsive contract](functional-spec.md#feature-use-the-responsive-interface) |
| Automatically collapsible Coverage legend and diagnostics | [MapCoverageOverlay](../ui/src/user/map/MapCoverageOverlay.tsx), following automatic Map navigation |
| Guarded invisible keyboard accelerators and table ownership | [keyboardShortcuts](../ui/src/common/keyboardShortcuts.ts) and the [shortcut contract](functional-spec.md#feature-keyboard-shortcuts) |
| Consistent tab content backgrounds and clipped decorative atmosphere | [ContentBackground](../ui/src/common/components/ContentBackground.tsx) and the shared content-background rule in the [product stylesheet](../ui/src/common/styles.css) |
| Task filters, disclosures, progress and notifications | [DataSync](../ui/src/user/data-sync/DataSync.tsx) |
| Circled information, attention and dismiss glyphs | [CircledIcon](../ui/src/common/components/CircledIcon.tsx): share circle geometry and stroke settings rather than redrawing near-matching variants |
| Transactional long-press column filters, checkbox columns and numeric comparisons | [WorkoutColumnFilter](../ui/src/user/summary/WorkoutColumnFilter.tsx), [filter scales](../ui/src/user/summary/workoutFilters.ts), [Map type selection](../ui/src/user/components/WorkoutTypeSelection.tsx) and the [column-filter contract](functional-spec.md#feature-filter-workout-log-columns) |
| Shared period selection and custom-range editing | [DateRangePicker](../ui/src/user/components/DateRangePicker.tsx), [CustomDateRangeDialog](../ui/src/user/components/CustomDateRangeDialog.tsx), [RecentDateRanges](../ui/src/user/components/RecentDateRanges.tsx) |
| Primary action with immediate alternatives | [ComboButton](../ui/src/common/components/ComboButton.tsx), shared by announcement Post/Save as draft and Manual sync Start sync/Upload files |
| Date entry and right-aligned calendar selection | [DateInput](../ui/src/common/components/DateInput.tsx) and [DateCalendar](../ui/src/common/components/DateCalendar.tsx): retain one field Tab stop, preference-ordered typing, ISO form values and constraints; anchor the themed popup to the full field's right edge with viewport collision handling |
| Styled selection controls and menus | [PreferenceSelect](../ui/src/common/components/PreferenceSelect.tsx) and existing action/filter menus |
| Transactional checkbox popups | [CheckboxPicker](../ui/src/common/components/CheckboxPicker.tsx) heading/actions and shared `checkbox-picker` styles; preserve each feature's selection and anchoring contracts |
| Identity avatar, profile dropdown and About | [AccountMenu](../ui/src/common/components/AccountMenu.tsx), shared by owner and administrator; feather only the avatar perimeter and keep its keyboard focus on the trigger |
| Owner source configuration | [DataSourcesDialog](../ui/src/user/sources/DataSourcesDialog.tsx): Preferences frame, admin Users table/menus, typed fields and delayed input help |
| Delayed help and truncated table values | [Tooltip](../ui/src/common/components/Tooltip.tsx), [TableCellValue](../ui/src/common/components/TableCellValue.tsx) |
| Independently fitted aggregate value lines | [FittedAggregateValue](../ui/src/common/components/FittedAggregateValue.tsx), used for every Range totals value and both paired counts |
| Frozen table viewport and centered empty/loading feedback | [TableViewport](../ui/src/common/components/TableViewport.tsx) |
| Centered page-level unavailable or not-yet-implemented notices | [NoContentNotice](../ui/src/common/components/NoContentNotice.tsx): caller-provided content with shared info/error framing |
| Table row context menus | [TableActionMenuContent](../ui/src/common/components/TableActionMenuContent.tsx): reuse shared anchoring, offsets, collision padding and side-aware positioning rather than page-specific placement |
| Date display, shared typography, spacing, states and themes | [Date helpers](../ui/src/common/date.ts), [shared Intl formatters](../ui/src/common/formatters.ts), [Summary formatters](../ui/src/user/summary/Summary.tsx), [product stylesheet](../ui/src/common/styles.css) |

Reuse the composition, not just its appearance. Focus return, loading behavior, keyboard controls,
scrolling and state retention are part of the component. Prefer a small shared component or semantic
rule over copying a substantial block of markup/CSS. Keep product state separate from headless
widget internals. Shared code/styles live under `ui/src/common/`; role-specific compositions live
under `ui/src/user/` or `ui/src/admin/`. Common code must not import role views, and each role must
work without the other role's stylesheet. Follow the
[role-resource boundaries](ui-role-refactoring.md) when adding imports or styles. Shared calendars
use the saved First day of week preference for weekday order, grid alignment and week-boundary
keyboard navigation.

### Neutral Naming For Shared UI

Column and sort identifiers use kebab-case; record property keys use camelCase. Use the shared
casing helpers for structural column/key lookups and retain strict enum validation at API
boundaries.

- Name widely shared components and their CSS by purpose, not by the first page that used them:
  `DataTable`, `TableViewport`, `TableCaption`, `TableFooter`, `SearchField` and `TableCellValue`
  describe reusable patterns.
- Apply the same neutrality to classes, data attributes, layout variables, color tokens, utilities
  and tests. A standard table footer must not carry a region-, workout- or coverage-specific name on
  unrelated screens.
- A color example does not establish shared ownership. Unrelated features use their own
  domain-specific color tokens even when the values happen to match; share a token only when it
  represents a genuinely shared semantic palette.
- Reuse the shared component and composition instead of copying its markup and borrowing a
  page-specific class. Avoid old-name compatibility aliases that keep ownership confusing.
- Add domain-specific names only for real customizations or behavior, such as a Regions name-column
  width or a workout-specific filter. Keep the neutral base and add the customization separately.
  Domain containers retain their business names; extract their shared presentation under neutral
  names. Reusable layout variants, such as `.table-footer--flush`, also stay neutral.
- Before introducing another shared pattern, audit existing uses across the app and migrate matching
  instances together, preserving their geometry, paging, focus, loading, accessibility and
  responsive contracts.

## Theme, Typography And Visual Hierarchy

Public authentication frames use a single-line Workouts Explorer brand lockup, vertically centered
with its mark. Keep concentric contours circular with uniform transforms when a portrait column
narrows. The privacy caption reserves 1.5rem left/bottom panel insets independently of responsive
form padding, with an approved 4px downward optical offset at every size. Keep it in flow so short
screens cannot overlay form controls. Use the tight caption line box and relative positioning to
preserve the form's existing spacing while applying that offset. Left-align the story kicker and
supporting paragraph to the icon edge of the brand lockup, not to the inset product-name text, with
the approved 2px rightward optical correction at every two-column breakpoint.

Public login, registration and recovery forms reuse the neutral `auth-page`, `auth-fields` and
`auth-actions` composition: single-line responsive titles, full-width stacked fields and centered
primary labels without font arrows. Registration marks invalid fields after their first visit; empty
fields have no explanatory error text, and nonempty mismatching confirmation shows **Passwords do
not match**. Registration's Username placeholder is **3-32 letters, numbers, dots, underscores or
hyphens**; keep format validation and invalid borders without repeating the instruction as an error.
Reserved names and server conflicts retain their actionable error messages. Registration and all
reset forms share **At least 12 letters, numbers, punctuations or spaces** as the password hint,
substituting the configured minimum. Login gates submission only on nonempty inputs and pending
state: preserve raw credentials, apply no client format/length checks and show no field-error
borders.

Every editable username, password and password-confirmation field uses `autocapitalize="none"`,
`autocorrect="off"` and `spellcheck="false"`, including recovery, administrator reset and source
credentials. Shared credential fields retain these attributes when a password is revealed. Preserve
existing autocomplete/password-manager hints and raw typed values; unrelated names and prose fields
keep their normal editing defaults.

- Use the bundled application font and established heading, body, table and numeric treatments. A
  sidebar section heading should look like the equivalent section heading elsewhere; report titles
  should use the existing title hierarchy.
- Shared data tables use the same semantic colors on every device. Touch-capable screens use body
  weight 450 and heading weight 750 for dense-table legibility; desktop pointer-only tables retain
  weights 400/700. Keep the variable face loaded and avoid opacity/filter or palette changes to
  compensate for platform glyph rasterization.
- Consume shared semantic theme and spacing tokens. Avoid isolated hardcoded colors, font stacks,
  offsets or dimensions copied from a single screenshot.
- Success text in every table uses `--status-success-text`, shared with the Map's circular
  route-start marker (`--map-route-start-color`). Filled badges retain their separate
  `--status-success` green and white `--status-success-ink` text. Reserve `--route-ride` for the
  activity palette rather than status text.
- Every tab's content area uses the same shared background composition: the dim grid, theme-aware
  gradient and stepped corner contours. Reuse `ContentBackground` with the shared
  `content-background` surface instead of creating tab-specific variants. This also applies beneath
  the Map canvas and in its loading state.
- Keep authenticated navigation and side controls bounded to the viewport. Assign scrolling to the
  content surface, preserve its position per workspace and use that owner for paging/focus
  anchoring. Do not restore document coordinates into an independently scrolling pane or let a
  background reply move another tab. Preserve intentional sidebar/card surfaces, and keep decorative
  layers clipped, noninteractive and hidden from assistive technology. Verify consistency in both
  themes and at desktop/mobile sizes.
- On iOS, install the shared held-scroll release policy once for every tab's native vertical scroll
  surfaces, including nested lists, sidebars and dialogs. A drag held still for 250ms stops at
  release; short flicks and a drag resumed before release keep native momentum. Measure physical
  touch-event timestamps so delayed delivery on a busy page does not shorten the hold. Finger drift
  under 5 CSS pixels does not restart the pause; movement of 5 pixels or more does. Preserve scroll
  offsets and original overflow declarations after WebKit settles, and let a new gesture interrupt
  that settling immediately. Keep taps, text editing/selection, horizontal/custom pans and pinch
  zoom native; Map canvas and the existing Helm gesture owner retain their own motion handling.
- Align owner-tab content's initial top inset with the Map/Stats control sidebars: Summary's Date
  range control and Data sync's first panels share that inset. Keep that same gap below Summary's
  control and between Data sync's primary panels, including selected-run, history and notification
  panels. Mobile navigation and visible notices retain their normal space in the flow.
- Check both themes for text, muted/unavailable values, surfaces, borders, hover, focus, selection,
  warnings, errors and disabled states. Preserve the pre-paint theme behavior; new content must not
  flash the opposite theme while loading.
- Keep status meaning independent of color through icons, text and accessible names. Do not reuse a
  success treatment for pending, unavailable or failed data.
- Draw small circular status marks and their circles in one SVG coordinate system, following the
  Coverage route badges. Avoid font glyphs or separately positioned CSS hands whose alignment
  depends on baseline or rasterization. Map zoom, current-location and route-isolation controls
  reuse `MapCircleButton` to draw their circle and marks together on one integer-sized SVG grid,
  without font baselines or manual vertical offsets. Preserve the current-location symbol's orange
  treatment and shared mouse-only hover, press, disabled and keyboard-focus states in both themes.
- Keep metric/date alignment, numeric typography, precision and missing-value presentation
  consistent. Unavailable is not zero; use the established muted unavailable treatment, and do not
  fabricate a date or measurement.
- For an overflowing headline value, prefer fitting just that line to its available width over
  widening the composition or shrinking every card's text. Use the normal CSS font size as a
  ceiling, reduce only as much as needed, and restore it when space/value/font loading changes
  permit. Do not introduce coarse font-size steps or let measurement itself cause a visible flash.
- Respect the user's units, clock format and time zone. Use existing formatters for the same kind of
  date or timestamp; extra precision is not automatically better. UI display, API dates and
  documentation date conventions are distinct.
- Compact hour/minute/second durations always include a minute component when hours are present,
  even when it is zero: `3h 0m 35s`, not `3h 35s`. Preserve each caller's rounding, zero-padding and
  requested seconds precision. Already-correct colon notation and natural-language intervals keep
  their established forms.
- Reuse bounded formatter configurations instead of constructing internationalized formatters for
  every cell/render. Resolve each date and offset for its actual instant, including DST transitions.
  Formatter caches contain configuration, not private row values or per-zone offsets assumed
  constant across dates.
- Prefer concise labels and contextual help to redundant subtitles, notices and captions. Preserve
  useful domain distinctions rather than exposing internal IDs, provider keys or implementation
  terminology as user-facing labels.

## Clickability, Hover And Keyboard Focus

- All actionable dropdown triggers/panel items, buttons, links, sortable headers and clickable
  rows/cells use a hand cursor over their entire activation area. Text-entry fields retain their
  editing cursor; unavailable controls must not falsely advertise an available action. Shared paging
  follows the [no-flash pending-state contract](functional-spec.md#feature-navigate-table-pages).
- Disabled controls and menu items use the blocked circle-slash cursor. Keep them under the pointer
  so that cursor remains visible, while native/widget disabled semantics prevent activation.
  Disabled styled selects do not show hover-accent borders, including during a temporary busy state.
  Disabled danger actions use the shared unavailable color rather than their enabled danger
  treatment.
- Composite buttons must not paint enabled accent color beneath disabled faces; rounded corners use
  the disabled palette without colored edge fragments.
- Distinguish irrelevant actions from unavailable actions. Hide menu actions that do not apply to
  the current entity type; keep type-applicable actions visible but disabled when status or an
  in-progress operation prevents them.
- Context-menu actions have no tooltip help, including disabled actions. Do not wrap them in shared
  tooltips or attach native title bubbles; use their labels and normal enabled/disabled styling to
  convey availability.
- Ellipsis menus use the shared semantic surface: table is the default, while `surface="card"`
  aligns card and non-table card-list action popups flush with the trigger's right edge. Keep table
  insets, shared vertical offsets, side flipping, collision handling and focus ownership intact.
- On iOS, menu triggers, option/action/group labels and sideways collapsed-strip captions suppress
  native text selection and touch callouts, including the associated selection magnifier. Cover
  their label descendants rather than suppressing an entire page or popup. Preserve selection and
  copy/paste in editable/search fields and contenteditable regions, plus ordinary table/data text. A
  read-only field used solely as a menu trigger follows the noneditable trigger policy; other
  read-only data fields stay selectable.
- Keep action labels stable while work is pending. Indicate busy state through disabled controls, a
  busy cursor and accessible busy semantics rather than replacing an action label with progress
  text.
- Make the padded target clickable, not just a small number or a short label. Use a real button for
  an action and a real link for navigation, with an accessible name and a single intentional
  keyboard stop.
- Links throughout the app use the standard link color without underlines, including on hover. This
  also applies to link-styled actions such as View detail, Hide detail and Select all. Preserve hand
  cursors, padded click targets and visible keyboard focus; link semantics do not depend on an
  underline.
- Table-cell actions reuse `.table-action-cell` and `.table-cell-link`: transfer cell padding to the
  full-width action, fill the content height and keep the entire padded region clickable with a hand
  cursor. Preserve each table's row dimensions and only apply action styling when the cell has an
  eligible action.
- Match existing hover borders, text colors, row highlights and selected states. Table actions
  follow Road Coverage: normal text until the pointer enters the cell, then accent text, without an
  extra cell background or default underline. Preserve the normal row-level highlight.
- Close buttons use the existing dialog hover-border treatment. Hover must not change control size,
  move adjacent content or substitute for a selected state.
- Keyboard navigation must expose a visible, unobscured focus indicator. Preserve the application's
  input-modality behavior instead of showing keyboard rings after ordinary pointer clicks or
  pointer-initiated text editing.
- Only Tab/Shift+Tab initiates keyboard-navigation focus highlighting. Application shortcuts, arrow
  keys and other key commands preserve the current mode rather than enabling it; pointer interaction
  exits that mode. Programmatic content-area and canvas handoffs retain actual focus without
  outlining the entire large surface. Smaller actionable controls still show their normal rings
  after Tab.
- **Suppress focus outlines on large surface containers globally**, not just on a particular tab:
  panels, cards, sections, report/content regions and dialogs may receive programmatic focus without
  drawing a giant border. The shared focus rule targets native/ARIA interactive controls and
  intentional row/value targets; controls inside a focused surface retain their normal keyboard
  indicators.
- Inside scrolling or rounded/clipped frames, keep the focus ring within the target's available
  surface and clear of its content. Do not remove deliberate clipping or scroll ownership to expose
  an outward ring. Segmented choices need visible focus on both selected and unselected options,
  with contrast against their actual fill; selection alone is not a focus indicator. Respect the
  system focus palette in forced-colors mode.
- Shared two-choice segmented controls use flat selected/unselected fills without bevels or inset
  shadows. Preserve their existing theme colors, rounded outer frame, divider and keyboard-focus
  outlines across Map, Stats and administrator settings.
- Inline labeled segmented fields reuse `SegmentedField`: one accessible labeled group, vertically
  centered text and controls, and `--space-4` between the label and control frame. Keep the buttons
  beside their label at tablet sizes, allowing the strip to shrink within the available row. Avoid a
  floated `legend` inside a flex `fieldset`, whose special layout places it above the controls in
  Safari. Preserve each feature's selection, arrow-key handlers and retained state.
- Perfect-month Consistency stars use a decorative, font-independent SVG at the established 22px
  size. Preserve directional gold lighting, gently rounded lower tips and the existing marker
  placement. Each instance has unique gradient IDs; the owning bar supplies the accessible meaning.
- Map provider credits reuse `MapAttribution`: preserve the configured attribution wording, link
  matching labels in place and append only unmatched configured links with ` | ` separators. Reuse
  the same renderer in the owner Map and administrator boundary preview.
- Shared sortable-table headers use the same cell-wide inset focus treatment across tabs and
  dialogs, including tables whose frames would permit an outward outline. Keep the indicator inside
  the cell borders.
- Use the shared [SortIndicator](../ui/src/common/components/SortIndicator.tsx) for sort arrows in
  every table and future composition. Its reflected SVG triangles share one vertical center and
  inherit the heading color, with a stable lane for unsorted, ascending and descending states. Do
  not use font triangles or platform-specific baseline corrections. Preserve the narrower approved
  triangle proportions in the shared primitive, including select-menu scroll controls.
- Consistency and Storage Usage reuse `DisclosureChevron` with its shared bounded dimensions and
  open/closed orientation. Do not leave an unclassified SVG that can expand to its intrinsic size or
  apply disclosure sizing to unrelated title/filter icons.
- Files, Events and Logs use the same orange `DisclosureChevron` with its compact 24px variant in
  their 48px headers. Consistency/Storage retain the default 28px size. Orientation follows the same
  open/closed state, the glyph is hidden from assistive technology, and the whole header remains the
  action target. Do not use font-dependent plus/minus characters.
- Checkbox-popup heading actions reuse `CheckboxPickerHeading` and `CheckboxPickerHeadingAction`,
  including their shared typography, right alignment and dismissible styled help. Map workout types
  and Workout Log checkbox filters show None only when every draft option is checked; otherwise they
  show All. Bulk changes remain drafts until Apply. Map's type popup starts 2px below its route-list
  anchor.
- Workout-type Apply buttons in Summary and Stats require at least one checked, available type. None
  may clear the draft, but Apply stays disabled until a type is selected or All is restored. Map's
  route-visibility picker permits applying None to hide every route.
- Workout-type options reuse `CheckboxPickerOptionList` touch ownership. Touch/pen activation
  belongs to the completed physical press, not Safari's compatibility click, which may be retargeted
  to the previous option with its old coordinates during rapid taps. Use native checkbox activation
  once for the owning option and consume its compatibility click. Preserve scrolling,
  movement/cancel rejection, multi-touch, element-focus handoffs, real mouse clicks and
  keyboard/assistive activation.
- Consistency title filters reuse `CheckboxPickerOptions` and the same multicolumn composition as
  Workout Log filters. Only expanded titles own hold/help behavior; the full header remains a
  nonselectable disclosure target. Use a fixed 18px below-title gap for every chart. Above-title
  placement retains half the title-to-top-labeled-gridline gap plus 6px. Preserve the left anchor on
  both sides and include both gaps in collision handling through the virtual anchor. A header click
  dismisses an open chart picker without toggling either its own or another section. Use the shared
  `FilterIcon` and semantic filter color for active title filters rather than copying the funnel
  path. Keep the hand cursor through the title's tooltip wrapper, and raise the title-sized
  indicator by 1px for optical alignment.
- Summary and Stats type pickers adapt the shared column layout to the popup's available height.
  Subtract heading/footer space and scrollbar allowance, preserve the existing row height and
  eight-row ceiling, and add columns instead of vertically clipping a taller list. Balance column
  lengths to differ by at most one while keeping top-to-bottom item order. Restore fewer columns
  when space returns, and retain checkbox selections and logical keyboard focus across reflows.
- Hover follows the global input policy, not a permanent touch-device classification. Touch/pen
  input disables hover; compatibility mouseover/mousemove/click events cannot restore it. Genuine
  mouse/trackpad pointer movement or press restores hover, including on a tablet whose primary
  capability media still report touch. Keep keyboard-focus modality independent.
- Author ordinary `:hover` styles. The shared CSS build policy gates every hover pseudo-class across
  public, user, administrator and bundled vendor styles, including nested/mixed selector branches.
  Do not add component-specific hover-media workarounds. JavaScript hover-only callbacks use
  `allowsHover` and the same global policy; clear passive hover hints when touch takes over.
- Touch tooltips are explicit tap/pinned interactions, not hover. Preserve the shared Workout Log
  value-tap handling, real press/`:active` feedback, sorted/checked/selected/open states and
  keyboard focus. Never cancel compatibility clicks as hover suppression or hide legitimate state to
  suppress a phantom hover under a newly mounted popup. `check:hover-policy` verifies every compiled
  hover branch.
- Passive values outside tables, such as Consistency bars, explicitly opt into the same tap/pinned
  help owner. This is separate from hover; claiming a pan cancels the pending value tap, and action
  controls retain their own click behavior.
- Workout header controls that own a long-press filter suppress text selection and Safari touch
  callouts on the trigger and its label/sort-icon descendants. Keep this scoped to the header rather
  than disabling selection in table data or popup controls. A consumed hold's compatibility mouse
  press must not refocus the header and dismiss its newly opened filter.
- Fixed-frame tables separate page size from visible capacity: preference 10 uses a 10-row cap;
  preferences 25/50/75/100 use a 25-row cap. Reuse the shared table-layout helpers and keep larger
  page records available inside the scrolling frame. Road Coverage headers have hard intrinsic
  minima including their sort-arrow lane; constrained layouts must not ellipsize those labels.
  Summary explicitly leaves page fitting when its header and at least five complete rows cannot fit,
  bounded by the actual workout total. In that mode the page scrolls and reserves the browser's full
  rows-per-page choice, not the normal visible-row cap. Restore fitting when space returns.
- Workout numeric-filter sliders use a native square thumb hit box matching the 2.25rem comparison
  control. Transparent borders enlarge that box while the painted padding box remains 1.5rem by 1rem
  with its existing color/outline. Native range keyboard, disabled and touch behavior remain intact;
  forced-colors uses system-color track/thumb fills.
- Distinguish visibility, selection, focus and activation. For example, a route checkbox changes
  visibility; it must not silently focus, fit or change the map.
- Essential actions cannot depend on mouse hover or a long press alone. Preserve the equivalent
  keyboard/touch route and its accessible selected/expanded state.
- Synchronized Consistency charts reserve the first cancelable horizontal touch move, even below
  their drag threshold. Keep gesture ownership separate from drag activation: tiny movement must not
  pan the charts or suppress click handling, while vertical movement and pinch zoom stay native.
  Exercise repeated source-chart changes with small initial movements in both directions.
- Route application accelerators through the shared guarded keyboard dispatcher. Preserve text-entry
  visibility, native widget/menu keys, modal ownership and committed state. Follow the feature's
  focus handoff and discovery contract; invisible accelerators do not imply extra visual legends or
  sequential stops.
- A searchable table dialog can page with arrow shortcuts while its search field is visible but
  unfocused. Focused text entry keeps caret/selection keys; paging affects only the active dialog.
  Road Coverage also owns its guarded `U` checkbox toggle while search is unfocused. Keep the
  separate number/letter shortcut guard for other displayed editing surfaces and preserve Tab-only
  focus-ring activation. Declare the checkbox's shortcut accessibly without adding visual hints.
- A persistent read-only table filter may explicitly opt into navigation while unfocused, as Regions
  does. Its visible input must not disable tab/page commands elsewhere in that workspace; focused
  editing and modal/menu ownership retain their normal guards. Keep this exception scoped rather
  than relaxing every displayed editor throughout the application.
- Shared date fields also allow application shortcuts while unfocused. Focused entry and an open
  date calendar own their keys; showing Specific date range fields alone must not disable tab
  switching. Calendar day navigation has its own active-date indicator without enabling
  application-wide focus rings.
- Passive card previews have one intentional keyboard stop on the owning card. Preview-only hints
  must not insert focusable descendants into content that closes when the card blurs. Keep closed
  previews inert, and allow overflowing content to be scrolled from the focused card without
  introducing a second stop.
- Related previews share one owner across mouse and keyboard input; superseded focus/blur events
  must not reopen or dismiss another preview. Temporary modifier holds extend only the intended
  pointer region, reset on focus/visibility loss, and preserve ordinary keyboard navigation.
  Expanded click areas delegate to the owning action without duplicate activation or extra Tab
  stops. Row hover emphasis reuses theme colors and keeps both labels and muted values readable.
- Aggregate-card touch activation requires an originating card press. Safari can retarget a gap
  touch's compatibility click and coordinates into a nearby button; that must not fall through to
  desktop mode toggling. Preserve real card taps/holds, genuine mouse clicks and detail-zero
  keyboard/assistive activation.
- Hover state must recover when OS window switching omits leave or modifier-keyup events. Reconcile
  the live pointer against the allowed region rather than relying on a cached hover chain, and
  preserve genuine keyboard-only previews. OS/browser switching shortcuts must remain unconsumed and
  must not be mistaken for fresh focus-navigation intent. Standalone modifiers do not imply focus
  loss or dismiss an otherwise valid hover preview.

## Framed Choice Dropdowns

Use `LabeledDropdown` for the frame with an uppercase caption, selected value and orange V. Date
range, Reports and every administrator section switcher, Base map and task-history filters share
this implementation rather than mixing independent Select/Popover/Menu trigger lifecycles. Ordinary
form `PreferenceSelect` controls retain their native editing/selection contract. The header's
application-tab switcher is an intentional exception: repeat taps keep that menu open.

- Tapping an already-open framed control toggles its popup closed once. Selection and genuine
  outside interaction dismiss it. Preserve keyboard opening, typeahead/roving navigation, Escape,
  focus return and same-current section actions without a close/reopen blink.
- Pane visibility owns all descendant dropdown/Popover lifetimes throughout the app, including
  body-portaled options. Use `useNavigationPanePopup` to register the portal and close it when its
  pane logically hides or collapses, without waiting for the closing animation. This applies to
  automatic Map previews, Stats Date range and administrator panes, not a Map-only exception. Cancel
  pending holds, uncommitted drafts and deferred actions; reopening the pane starts with its
  dropdowns closed. Do not restore focus to an inert/hidden trigger or pull it away from an outside
  target, surviving rail, editor or newer popup. Independent dialogs retain their own lifetime.
  Preserve committed selections and do not issue data mutations/refetches just to dismiss a pane
  popup.
- Dropdown and pane dismissal have separate boundaries. A pointer outside an owned dropdown but
  still inside the visible pane dismisses only the dropdown; a map/header/outside-pane pointer
  dismisses the preview as well. For modal body/document retargeting, use the actual pointer
  coordinates and visible pane border box while retaining authoritative owned-portal targets.
  Consume the dismissal activation so a control underneath is not also activated.
- Automatic panes settle their measured strip/full-width geometry before enabling transitions or
  revealing closing content. Narrow Map reloads start with the strip; wide hosts start open. Do not
  animate an initial full pane into the strip, guess from device identity, or skip hidden-content
  measurement. Retained-tab reveals remeasure before motion and preserve ordinary later previews.
- Supply choices through `LabeledDropdownItem`, with `current`, `currentPage` or `radioValue` as
  appropriate. Use semantic current/checked markers consistently, retain groups and disabled
  choices, and defer routing/nested-editor actions until the popup releases its focus trap.
- Use `LabeledDropdownEditor` for embedded text entry so menu typeahead does not take caret/editing
  keys; Escape remains available. Preserve iOS field selection/copy/paste and native scrolling.
- On touch-only capability profiles with actual touch input, paint the current checked choice using
  the same accent/ink treatment as pointer hover only for single-choice menus whose selection
  immediately dismisses the popup. This includes framed choices and form selects, not only Reports.
  Apply-based multi-select pickers retain their checkbox/checkmark indicators without persistent
  orange selected-row fills, including Workout log Type and Workout routes bulk type selection.
  Preserve ordinary press/hover feedback, disabled states and keyboard modality; genuine
  mouse/trackpad input on a hybrid device restores its established hover behavior.
- Reuse trigger-width anchoring and available-height scrolling. Task filters may supply their shared
  row anchor, nonmodal behavior and radio semantics; do not duplicate the positioning logic. Keep
  post-close focus handoffs and retained route/filter/pin state in the owning adapter.

Form `PreferenceSelect` labels share their styled control's toggle ownership. A completed label tap
opens or closes once; prevent native label forwarding from reopening a just-dismissed popup. Keep
the accessible label association, disabled/keyboard behavior and focus trap, with no transient label
color or native tap-highlight flash. Do not suppress selection on editable fields or data values.

### Shared Outside-Pointer Owner Guard

All dropdown and popover owners use `usePopupOutsidePointer` with authoritative open, content,
trigger and dismissal state. Capture the first outside press before card/action/hold handlers,
consume only its activation and compatibility click, and dismiss explicitly. The next independent
pointer or keyboard gesture works normally; primitive outside-dismissal callbacks alone are too late
for this contract. Keep the original source-event identity so deferred notifications cannot replace
a newer gesture's guard.

Consolidated examples and their shared ownership entry points:

| Popup Or Popover | Examples And Ownership |
|---|---|
| Framed choice menus | `LabeledDropdown`: Summary/Map/Stats Date range and recent ranges, Map Base map, compact Reports/admin sections, Data Sync Operation/Status |
| Form selects | `PreferenceSelect`: Preferences Theme/Units/rows and other selects, TimeOfDayField parts, Source type, Announcement delivery/audience/importance/frequency |
| Header menus | `ResponsiveHeader` application-tab selection and `AccountMenu` user/admin profile menus |
| Combo menus | `ComboButton`: Manual sync Start sync/Upload files and Announcement primary/draft alternatives |
| Calendar popovers | `DateInput`: custom ranges, bounded sync dates and Announcement expiration |
| Map type selection | `WorkoutTypeSelection`: Workout routes bulk-checkbox picker and its draft Apply/Cancel flow |
| Report type selection | `ConsistencyTypeFilter`: per-section workout-type pickers |
| Table column filters | `WorkoutColumnFilter`: Type, weekday/date and numeric filters, including nested `ComparisonSelect` |
| Audience selection | `AnnouncementAudiencePicker`: specific-user draft Save/Cancel; its read-only input is an activation trigger |
| Row/card actions | `TableActionMenuRoot`/`TableActionMenuTrigger`/`TableActionMenuContent`: Workouts, Sources, Users, Regions and Announcements |
| Prepared job menus | Data Sync individual and page-bulk actions, including pending-open eligibility preparation and cancellation |

Providers and `usePopupPointerBranch` register owned portal branches; ID-linked submenus remain part
of the owner. A nested child's outside gesture inside its parent closes the child without applying
the parent; an outside-all gesture retires the appropriate ancestors. Newer independent dialogs,
menus and overlays own their gestures and cancel obsolete pending menus without focus theft.
Containing modals and nonmodal popovers must not be confused merely because both use `role=dialog`.

Preserve native editable-field focus, selection, caret and scrolling when yielding an old popup;
read-only chooser inputs remain triggers. Preserve completed-click select-label toggles and the
header tab switcher's intentional keep-open exception. Do not apply the guard globally to modal
dialog backdrops, Tooltips/InfoTips, aggregate previews, workout disclosures, Map overlays, job
disclosures or tree expansion: these retain their independent interaction contracts.

## Centered State Messages

- Before either role's application layout is ready, use the shared `ApplicationLoadingState` with
  "Loading application components..." throughout session, configuration, profile and preference
  loading. Apply saved preferences before revealing the workspace; do not expose each startup phase
  as a different loading message. Feature-level loading and actionable failures keep their
  contextual feedback.
- Keep the generic loading message at the exact horizontal/vertical viewport midpoint across
  bootstrap and workspace loading. Header and announcement insertion must not move it; optional
  branding sits above the centered text. Use the shared viewport message, and suppress it for
  inactive retained tabs.
- Centered table, chart and section state messages share `content-state-message` and
  `--table-message-font-size` (1.1rem), matching Regions. This applies to loading, empty,
  unavailable/error and other primary text in that same reserved position. Preserve the owner's
  height/scroll capacity and recovery controls; use the centered modifier for bare section
  paragraphs. Inline field-value placeholders, progress notices and descriptive secondary copy keep
  their own established typography.
- Module-load failure explanations use the available horizontal space rather than an unrelated
  narrow paragraph cap, so a short recovery sentence stays on one line when room permits. Keep
  narrow screens contained instead of forcing horizontal overflow.

## Tooltips And Overflow

- Checkbox-label help must not stay open merely because a pointer click focused the checkbox. Use
  keyboard-only focus activation for that help: pointer leave dismisses mouse-triggered help without
  blurring the control, while keyboard focus retains its accessible description and Escape
  dismissal.
- **Never use native HTML tooltips.** Use the application's styled tooltip component and its shared
  hover delay; do not add a duplicate `title` tooltip. Preserve explicit feature-specific
  hover/lookup timing where specified rather than inventing another independent delay.
- Make supplemental help available through the supported keyboard-focus path without adding
  redundant tab stops. Essential instructions/actions must remain available without a tooltip.
- Circled question-mark `InfoTip` help uses the button center for touch, keyboard and pinned
  placement outside mouse hover, keeping the same pointer-gap token as desktop help. Genuine mouse
  hover still follows the cursor. Do not use the top edge of the larger hit box or a stale mouse
  point for touch placement. Follow anchor translations and dialog/validation reflow even when no
  scroll/resize event or anchor-size change occurs; track only the active portal and avoid React
  position updates when coordinates are unchanged.
- Respect active interaction: pressing a control dismisses or suppresses its pending help where
  established, and opening its menu must not reveal a delayed tooltip over that menu. Cancel pending
  reveals on dismissal or context changes.
- Table cell values share touch/pen tap-to-pin help through `Tooltip`. A short tap directly on a
  value with enabled help opens it immediately; another tap toggles it off, and another value
  transfers the sole tooltip owner. Consume that tap before the value's link/button or row action.
  Include a touch-only cushion of 12px above/below/right and 4px left of visible text/icons, bounded
  by the owning cell. Resolve overlapping cushions to the nearest eligible value and never take taps
  from neighboring controls/cells. Shared cell-level delegation handles padding outside the original
  trigger without changing layout. Space outside that padded target, including unused width inside a
  block-sized trigger, and values without help retain the table's default action. This includes HTML
  table cells and semantic grid cells. Keep explicit `InfoTip` buttons' own pinning behavior and
  desktop mouse/keyboard actions intact.
- Actionable Road Coverage names and New Coverage counts/names/eligible visit dates supply the
  shared `TableCellValue.touchAction` callback and a stable scope/snapshot/target key. First short
  tap reveals full-text help; another completed short tap on that same still-pinned value closes
  help and runs the existing action once. This is normal behavior, not a user opt-in or trial, and
  has no fast inter-tap deadline or dependency on Safari `dblclick`. Unhelped values keep one-tap
  activation; passive values keep their normal help toggle. Holds, drags, native selection and stale
  or inert snapshots cannot activate. Never disable native value selection or clear a selection to
  force the second-tap action.
- Preserve native data selection: do not prevent pointer-down/up or context-menu defaults or clear
  the user's data selection. The iOS noneditable menu/strip-label policy is an explicit exception;
  it does not apply to ordinary data or editors. Holds, drags, cancellation and multiple pointers
  cannot become tooltip taps or accidental row actions. Selection, outside press, Escape,
  scrolling/resizing, hidden/recycled anchors and context loss dismiss pinned cell help. Headers
  retain their sorting/filtering gestures.
- Dismissible message frames share `dismissible-notice`: equal top/right/bottom inset around the
  action, with natural height around the compact X rather than retaining the larger text-button
  height. Text-labelled notice dismissal uses `NoticeDismissButton`, sharing the existing map notice
  X size, hover and focus treatment while keeping accessible labels and pending/disabled semantics.
  Reuse it for Summary, sync feedback/notifications, Stats and shell notices; map dismissal controls
  use the same inset without negative margins. Preserve expanded notification-detail behavior and
  theme-specific warning/error colors.
- Clip long table values to their padded column width with an ellipsis. Show the full value only
  when it is actually truncated, using the shared styled help. Recheck after resizing, font loading
  or text changes without replacing focus.
- Portal tooltip content above the relevant dialog/scrolling surface. Avoid clipping and arbitrary
  competing stacking rules. Passive map help must not intercept pointers or cover
  controls/attribution needed for interaction.
- Keep one active tooltip owner. Scroll, resize, blur or an anchor moving away must remove obsolete
  help; a superseded tooltip cannot reopen itself.
- Pointer-triggered styled help uses both cursor coordinates, with its lower edge **1.5rem above the
  cursor**, not above the hovered element. Map canvas popups with a bottom-center triangle use a
  separate **1rem** offset in every mode. Shared tooltips portal by default. Cursor-following help
  updates with bounded frame work; fixed help captures the cursor position at reveal and remains
  there. Keep the original reveal delay while moving, viewport-edge protection and element anchoring
  for keyboard focus. Do not add an auto-hide timer unless the feature requires one.
- Source-field label help and Automated sync reuse `InfoTip`: the muted circled question mark keeps
  its help cursor, shared delayed pointer-following portal, element anchoring for keyboard focus and
  immediate click-to-pin behavior. Preserve explicit line breaks and dismiss pinned help before its
  owning editor.

## Tables, Sorting And Pagination

- **Never shrink a column below its complete header label plus the full directional-sort control,
  padding and borders.** Headers must not ellipsize. Measure with the actual font and recheck after
  font loading, column changes and resizing. If the minimum widths exceed the viewport, scroll the
  table internally rather than hiding header text or reducing typography.
- `DataTable` owns column-width floors and optional `pinnedColumns` left/right groups. Headers and
  body cells use the same measured tracks and cumulative offsets; do not implement independent
  header/body scrollers. Pin identity columns on the left and status/actions on the right where
  specified by the feature. The non-pinned middle scrolls beneath opaque pinned cells including
  their normal padding. **Do not add vertical divider lines or shadows at pinned boundaries.**
  Preserve normal hover/selected surfaces, sticky-header stacking, keyboard focus, portal menus and
  cell tooltip ownership. Explicit column-content fitting prevents value ellipses where required;
  exempt fields such as long Audience or fixed-width region Name keep their established help.

| Table | Pinned Left | Pinned Right |
|---|---|---|
| Users | Username | Status, actions |
| Regions | Name: 13rem when constrained; restored wider desktop preference when the full frame fits | Status, actions |
| Announcements | Created | Status, actions |
| Workout log | Date, Type, when enabled | Actions |
| Road Coverage | Workouts, Road/Path/Park, City/County/Region | None |
| New Coverage | Month/Year, fitted to complete rendered period labels | None |

Users and Workout log fit all displayed values. Regions fit every other column's values while Name
retains its consistent width. Announcements fit all values except Audience. All retain complete
headers. Summary uses standard 16px inline insets, respecting larger safe areas, so the log can fill
the available screen before any table scrolling is needed.

Road Coverage's Road/Path/Park track receives an additional 2.25rem in touch-tablet portrait only.
Responsive `--table-column-extra-width` additions are applied after normal sizing so other tracks
retain their widths and all pinned offsets use the final geometry. Landscape keeps its prior sizing.

In that same portrait scope, Workouts uses the accepted 12.287109375px start inset and the normal
8px end inset for its header control. Its visible label starts about 14.28px inside the table edge,
matching the search icon's visible inset. The earlier width reductions are superseded. Preserve the
complete label and sort arrow. Intrinsic probes must retain each cell's actual column position so
nth-child sizing never leaks to other tracks.

Regions restores its pre-pinning Name/Status proportions only at the full preferred frame width. The
narrow Name stays at 13rem; Status uses its actual label/value minimum instead of absorbing spare
width. New Coverage keeps a fixed 45rem preferred table/heading width, clamped to available space
rather than calculated as half of each viewport.

Data Sync uses the same standard 16px safe-area-aware inline insets. Its operational, run-detail and
history sections share the 90rem preferred maximum and consume the available pane before shrinking.
Badges such as schedule state and Stale keep intrinsic single-line dimensions, with nowrap text and
non-stretching flex alignment, even when their adjacent source name wraps. All status pills must use
the shared `StatusBadge` component, including job states, schedule state and Stale. The component
owns single-line layout, regular/compact sizing, flex/grid centering, semantic tone colors and
forced-colors behavior; feature wrappers only supply labels and state-to-tone mapping. Do not
reimplement badge shapes with feature-specific spans/CSS. Existing flat table status text and status
icons retain their established visual compositions.

Acknowledged job cancellation displays **Canceling** in both flat history status text and the
warning Run detail badge, then **Canceled** once terminal. Hide acknowledged cancel actions instead
of showing a disabled button for a command initiated elsewhere. Manual upload's progress bar counts
successfully processed plus failed files, including transfer failures, against the original
selection total, with verified file-level skips also completing their selected item; canceled and
unattempted files do not fill the bar. Files Processed includes completed read/parse failures as
well as successes; failed transfers are excluded. Files Failed includes both kinds of failure and
therefore overlaps with Files Processed. Progress counts processing attempts plus failed uploads,
never read/parse failures twice.

For all ingest kinds, including Manual upload, Files Processed shows the attempted count followed by
`(n skipped)`, including `(0 skipped)`. Reuse the Workouts Imported/Updated value composition:
matching primary-count typography, baseline-aligned annotation, line height and optical offset. Task
history keeps the compact `5 files | 4 new` format; skipped counts belong in Run detail. Choose
singular item labels only for a count of one. Coverage and deletion Results collapse equal
counts/totals to `14 routes` or `507 workouts`; incomplete values retain `6 of 25 routes` or
`60 of 70 workouts`. For an incomplete value, the item label agrees with the total: `0 of 1 workout`
and `1 of 2 workouts`. Use this same formatting in responsive history cards.

Successful retry acceptance uses the selected run's badge and matching history status as feedback;
do not show an additional acceptance notice, including when an existing retry is selected. Keep
retry failures and partial bulk rejection actionable.

Upload abandonment is a distinct terminal **Abandoned** label, using Canceled's neutral gray badge
and muted gray history text in both themes. Give it its own status filter; do not label explicit
cancellation Abandoned. Keep completed child work Completed and hide resume/retry/cancel actions on
the terminal abandoned upload. Its activity explains that starting again requires selecting files.

While any visible history row, selected detail or summary shows Queued, Running or Canceling,
refresh Data Sync's nonterminal state within 10 seconds or the shorter configured interval. Do not
depend on a newly created follow-up job to invalidate a canceled row. Idle views retain their normal
polling interval and hidden tabs pause reads. New Visits' initial table message is **Loading new
visits...**, matching **Loading new coverage...**; paging/search retains accepted rows as usual.

The same Files Processed definition applies to source syncs: count completed processing attempts
whether successful or failed, regardless of workout changes. Source-sync progress uses the frozen
processing scope, excluding known file-level skips before parsing. Keep scanned/skipped counts in
discovery diagnostics rather than the main bar. Distinguish an unknown scope from a known empty one;
do not show "not yet known" after discovery has established that no files need processing.

Coverage updates do not repeat aggregate parent failure summaries above Route runs, including
**Historical run issue** on superseded attempts. Route runs stays expanded and retains each route's
own error and diagnostics. Keep retry-availability notices and status badges. Other run types retain
their top-level issue message with equal 16px block margins; source-row and file-cell failure
messages retain their existing compact composition. For an already-current superseded attempt, keep
the concise explanation and orange current-run link inside the same Retry availability frame: **No
retry needed. All failed routes in this run now have up-to-date coverage from a later, successful
run: CCC79D3D**. Pluralize when multiple successful runs are referenced and order their links by
parent creation time, oldest first. Preserve the notice frame, orange links and concise wording; do
not repeat a separate current-runs paragraph below that frame. Replacement work still pending must
retain its distinct wording rather than claiming successful completion.

Notification banners show actionable titles and messages, not internal lifecycle states or debugging
copy. Source freshness uses **No recent workout data.** with its source-specific export message; do
not append reminder-state or "later review" subtext.

Upload closes on durable cancellation acknowledgement, not on terminal ingestion or scratch cleanup.
While background propagation is pending, history and detail show Canceling from the accepted intent.
Never impose a minimum Canceling dwell time if a job has already stopped. Explicitly canceled
uploads must not later produce import-success feedback; preserve notices for unrelated earlier
successful uploads.

Use the shared `CircleXIcon` for filled circle-X status icons. Callers supply the disc color; the
component owns the common 16px circle and filled rounded white X, avoiding overlapping fractional
strokes. Share that geometry across semantic colors without changing status meanings, labels or
interaction behavior. Do not duplicate the SVG paths in feature components. Outlined information,
unavailable/slash and dismiss controls retain their distinct compositions.

Feedback groups use the enclosing composition's shared gaps and padding rather than additional
notice margins. Keep the shared status colors, glyph geometry, icon size and tooltip behavior;
verify both themes and fractional device scales.

Use distinct, established visual treatments for waiting, paused, successful and failed states. When
an icon has contextual help, use the shared tooltip composition and help cursor, retaining keyboard
and touch access. Keep state-specific copy and transition rules in the feature contract.

Badge sizing does not dictate placement: sync-card header badges align to the top at the panel
inset, including Automated sync and Run detail. Freshness heading rows center the source name and
Stale badge together, retaining standard space above/below the badge; without Stale the name uses
its normal top inset. Do not let shared badge centering move header badges down beside a two-line
kicker/title block.

Coverage Route Runs reserve an intrinsic-width badge track on the workout type/date heading row.
Give the title and badge explicit first-row placement so generation-table content cannot push the
badge to a stretched second row. Align the first adjacent generation row to the workout date's text
baseline, using the same font size and line height rather than centering the entire region block.
Keep the smaller workout date vertically centered beside the workout type inside their link; the
outer heading aligns regions to the date baseline without changing that inner centering. Keep badge
top/right insets equal against the run divider/enclosing card rather than allowing wrapped titles to
center the badge lower. Align the workout type and badge to the same top inset, with a 1px optical
lift shared by the workout type, date and region block; the title must not center vertically within
the taller badge/generation row. Match that inset below the route outcome before the next divider.
Generation tables keep their responsive below-title/adjacent tracks. In adjacent layouts, region
rows grow downward independently of the workout/outcome column. Keep the workout-to-outcome gap and
item height consistent for one through three region rows; additional rows may increase the item
height.

All-sources and per-source import summaries use one `IngestRunSummary` composition. Its explicit
panel-inset-sized flex-column gaps own progress/results/activity spacing, with no child-margin
collapse or per-source progress offsets. Coverage progress/results use the same gap composition. The
gap from a progress bar to the details divider matches the enclosing panel's responsive inset. The
workout count and smaller parenthesized route count share a 24px line box and baseline alignment,
with a shared 1px optical suffix lift matching the accepted glyph reference. Keep the suffix margin
zero; do not repair either summary with a context-specific offset.

The first Files/Events/Logs divider uses that same inset after the last visible completion message,
progress bar, route outcome, notice frame or action button. Completion messages have equal
inset-sized gaps above and below; the shared layout owns the spacing rather than nested paragraph
margins or negative offsets. Run detail action buttons use **Retry** and **Cancel** with the same
6rem minimum width. Context menus retain their descriptive action labels.

Workout deletion uses the same inset-sized summary composition for its progress bar and terminal
completion message. Success, cancellation and failure have plain status text below the bar;
cancellation before any committed deletion has its own message. Detailed issue frames and the
existing Events/Logs remain below the summary.

The Automated sync Next run value keeps its time and time-zone badge in one non-wrapping group, with
the badge immediately following AM/PM in 12-hour format or the time in 24-hour format. This whole
group may wrap after the date onto a second line. Center the badge beside the time, then raise its
entire rounded frame by 1px for the Next run field only. Keep its internal lettering offset and
Summary time-zone badges unchanged; do not pin the badge beside the first date line.

Before the initial Data Sync snapshot is available, size Manual sync and Automated sync as equal
half-width panels, using the no-sources composition for their retrieval messages. Once accepted data
exists, apply the established source-dependent sizing and retain it during compatible refetches.

Side-by-side sync panels normally reserve a fixed preferred 496px for Automated sync, retaining its
two-column metadata, and give the remaining width to Manual sync. With zero configured sources, use
equal-width columns and aligned panel bottoms instead; stacked panels keep natural heights. When the
configuration/upload guidance is shown, omit the redundant Sources heading and use the standard
panel spacing above and below its green frame and below Upload files. Remove the empty Automated
sync metadata grid's trailing margin when no freshness records follow, so equal-height panels do not
stretch Manual sync into excess bottom space. Verify the button-to-inner-panel-bottom inset, not
only the frame/button gap. Only narrow touch-tablet portrait stacks the Scope radio frames with the
standard 8px label/frame gap. The group starts at half the form width and grows intrinsically only
as far as necessary for the widest one-line subtext, bounded by the form. All Scope frames share
that width, just like Sources frames. Desktop and iPad landscape retain side-by-side Scope choices.
Start/End date fields retain their two-column layout. Size Sources and Scope option-grid rows with
`max-content`, so Safari does not retain stretched automatic-row heights after rotation. Preserve
the balanced outer panels and native form state.

- Shared table primitives own surfaces, sort states, outlines and sticky-header painting. Reuse
  `TableViewport`'s sticky-header mode for scrolling table dialogs; feature styles set
  dimensions/columns rather than duplicating that chrome. Keep the stationary outline outside the
  scrolling paint layer so opaque headers and rows cannot erase it.
- PageNavigation reserves the caption slot using the total on both sides (`Page N of N`) so paging
  within that total cannot move the controls. Keep the shared 16px gaps between this slot and both
  three-button groups; do not add per-dialog label padding. Road Coverage may reserve placeholder
  capacity while loading, but must release it when its displayed total becomes known, independently
  of any preserved table-row capacity. When the pager cannot fit one line, wrap its intact previous
  and next button groups onto two rows, retaining button dimensions and a right-aligned
  `Page X of Y` caption on the first row.
- Pair stationary outlines with an opaque backing surface. A translucent fill must blend against its
  intended base, not neighboring content beneath it. Verify adjacent paint layers as well as the
  outline itself, especially at fractional device scales.
- Keep each TableViewport's sticky cells, header and stationary outline inside its own stacking
  context. Summary aggregate overlays occupy the foreground section layer, including during their
  reveal animation. The table outline must never overpaint the outer Workouts/Energy preview border
  where they share the same horizontal edge.
- Width-limited content beside shared navigation aims for the full page's horizontal midpoint, so
  report titles and their tables/charts share the application's horizontal center. Reuse
  `page-centered` inside the report scroll container; clamp at the padded content edge when that
  centered position cannot fit beside pinned navigation. Narrow content remains bounded to the
  available pane width. Check wide desktop layouts and constrained tablet layouts with navigation
  pinned or collapsed.
- When a section caption is followed directly by a table without a search field, use the shared
  caption-to-table gap so its top edge sits where the search field would begin. Do not attach the
  table to the heading divider or reserve a blank search-row height.
- Main-page table frames use their preferred maximum width when it fits and otherwise fill the
  available pane inside standard margins. Do not shrink a preferred width by a viewport percentage
  before clamping it. Users prefers 64rem, narrow sections such as Announcements prefer 72rem, and
  wider sections retain their established maxima. Keep column minimums and internal horizontal
  scrolling where the table genuinely cannot fit.
- New Coverage's frame is 1rem narrower than its prior responsive width at every size. Keep its
  heading, grouping controls and footer aligned. Take that reduction from Month/Year only, using
  compact right/trailing sort-lane space so the header stays readable even at its minimum; retain
  the standard left inset shared with Workout Log Date and Road Coverage Workouts, and keep both
  visit columns' prior widths. Complete Month/Year labels form a hard floor; pin that identity
  column while allowing visit columns to scroll. Use the shared measured-column policy rather than
  shortening month names, hiding years or adding a separate header/body scroller.
- Keep the final visible data-row divider when reserved empty space follows it. Use
  `useTableRowDividers` for native table scroll frames; never infer the painted edge from the last
  DOM child, because retained hidden rows change that identity. Only blend the final visible row's
  divider/corners into the frame outline when the content actually fills the frame. Preserve the
  one-pixel border width so measurement rows, full pages and filtered/partial pages use consistent
  heights.
- Height-constrained table dialogs can opt into `TableViewport`'s whole-row dialog fitting. Measure
  real row heights after data arrives, falling back to the sample during loading. Reserve the
  dialog's actual non-table chrome, scrollbar/borders, requested partial-row preview and established
  bottom gap, then choose the largest whole-row count up to the requested limit. Region progress
  restores the exact legacy 8.875px empty partial-row height on desktop and tablet whenever more
  rows remain. Keep the next row's icon/text out of view at Home; do not approximate this with a row
  fraction or device-pixel rounding. Do not replace the preview with the outside bottom margin or
  add blank preview space when the complete history already fits. Do not use a viewport-height guess
  or trim a few pixels from the row reservation. Preserve the shared sticky-header and pixel
  alignment flow; other tables retain their existing sizing unless they opt in.
- Begin with an existing semantic table, scoped headers, accessible sort state and the standard sort
  indicators. Use documented initial directions, stable tie-breaks and the established handling of
  unavailable values.
- **Header rows use the same base background as normal, unhovered data rows.** Apply this standard
  across user and admin tables. Sticky headers keep an opaque version of that same surface so
  scrolling rows cannot show through; do not introduce a lighter, darker or raised header band.
  Preserve borders and sticky offsets that keep the table outline visible.
- **Indicate the active sort column with orange text and the existing direction indicator, never a
  different header background.** This applies to ascending and descending sorts in every user/admin
  table. Keep the active label orange during hover; ordinary shared hover feedback and keyboard
  focus outlines remain available and must not become persistent sort-state fills.
- Header hover fills retain the same crisp single-pixel inset from the table outline and header
  separator in both ordinary and sticky/dialog tables, using Workout log and New Coverage as the
  reference. Avoid extra sticky top spacing or blurred, shadow-like edges from fractional dialog
  transforms. Verify the painted edges after entry animations settle, including high-DPI rendering.
- Centered loading, empty and error copy uses the shared table-message typography, including
  messages in Road Coverage and New visits viewports. Do not introduce per-dialog font overrides or
  resize the frozen table to accommodate status text.
- Shared empty-table read failures use `TableRetryAction` in `TableViewport.messageAction` or the
  equivalent `TableMessageContent` composition for natural-height tables. Place the compact rounded
  primary-orange Retry directly below centered failure text inside the table, with an expanded touch
  hit area and normal keyboard focus. Keep checkbox/pager/footer units mounted; do not add a
  duplicate Close action/divider when a dialog already has its X. Preserve callback budgets,
  request/currentness identity, duplicate/stale activation guards and editor-safe focus handoff.
  Retained-row notices, mutation errors, transfer recovery and other non-table workflows retain
  their contextual behavior rather than being forced into an empty-table error.
- Empty table wording uses the shared `tableEmptyMessage` helper: without a search or explicit
  filter, use "No [items] to display." Only a nonblank search uses "No [items] match this search."
  Active filters can use "match these filters." Whitespace-only search is blank. Keep loading and
  failure states distinct.
- Respect the rows-per-page preference and its configured maximum for report and dialog tables. Use
  the shared page controls, alignment, button widths and table-to-pagination spacing instead of a
  feature-specific extra gap.
- Road Coverage keeps its table and complete footer composition mounted through initial loading,
  ready, empty and retry/error states. The paging buttons and Page X of Y caption form one unit
  directly after the optional unnamed-roads checkbox, not separately screen-bottom-anchored rows.
  Measure the displayed initial caption rather than reserving unknown maximum-page digits. Prefer
  the shared packed two-row layout when a symmetric caption lane cannot fit, keeping the caption
  beside the Previous group before falling back to a separate caption row.
- Page captions reserve both number slots from the applicable total page count: one digit for two
  pages, two for twelve, and so on. Current-page changes within that result scope must not move the
  preceding buttons. A scope change, such as toggling Show all regions, resizes the reservation to
  its new total; preserve intentional unfiltered reservations within that scope during search. Keep
  symmetric caption-side gaps at twice the inter-button gap, regardless of whether the footer has a
  left-side control.
- The six pagination buttons, their SVG descendants, and the complete Page x of y caption suppress
  text selection and native WebKit touch callouts. Include caption descendants and hidden width
  samples so rapid repeated paging taps cannot select the label. Preserve the live-region text,
  stable caption width, normal taps and keyboard paging behavior.
- **Keep the current rows mounted during compatible paging, sorting and incremental search.** Fetch
  first, then replace cell values in place; do not erase/repopulate the body, flash loading rows or
  unnecessarily dim already displayed content. After an accepted partial result, hide surplus row
  slots rather than rebuilding the visible rows. Block obsolete row actions while the replacement is
  pending.
- Summary table-filter outside dismissal owns its pointer activation before underlying workout or
  Range totals cards. Dismiss without activating or starting a hold on the card below; the next
  independent gesture works normally. Preserve native text editing, popup drafts/Apply/Cancel and
  coordinate-free keyboard dismissal. Do not use a blanket timer that swallows unrelated taps.
- Apply the same fetch-then-swap rule to selected detail panels and prepared action menus: retain
  accepted content until the complete replacement is ready, and do not reveal a popup whose choices
  are still being determined. Anchor a requested detail landing only after its final content is
  admitted, within its scroll owner.
- An accepted zero-result table keeps its header but no result rows. Show its empty message as
  slightly larger, muted text centered horizontally and vertically in the visible reserved results
  area below the header, outside the table body. Keep it centered when the table scrolls
  horizontally; do not use a first-row message or fake result rows to maintain height.
- When switching ranges from an accepted empty result, keep that empty surface in place until the
  selected range's replacement is ready. Admit fresh rows and remove the message in the same render;
  an empty replacement keeps the message. Revalidating cached rows must not flash into view, and
  clearing a table also clears its reusable workout row pool. Query errors remain explicit.
- Reserve a full page of row space when the result spans multiple pages. Previous and Next must stay
  in the same position on the last partial page too. A short unfiltered result can establish a
  shorter initial frame. Preserve document and internal table scroll during replacement.
- Summary, Regions and Announcements opt into `TableViewport`'s page fitting. Keep all six page
  controls and their bottom insets visible inside the current viewport, including short desktop
  windows. Cap visible capacity at 25 full rows (or the smaller preferred page size), but keep the
  full fetched page scrollable inside the table. Reserve the actual footer, caption/search chrome
  and ancestor insets; shrink by any needed pixel amount rather than dialog-style row increments.
  Sticky headers keep the 25-row ceiling consistent while scrolling. Busy minimum-height locks must
  obey the same viewport limit. Refit on resizing, wrapping and navigation-width changes.
- The Helm configuration tree follows the same visible-height fitting rule with its fixed header
  outside the scrolling rows. Keep its frame 16px above the visible bottom edge and retain 16px
  internal clipping margins. Its 35-row ceiling remains, but a 15-row fallback must not become a
  minimum that forces outer scrolling on short landscape screens. Preserve view/expansion/search and
  internal scrolling through resize and navigation changes.
- The Helm tree never drops Source at a viewport breakpoint. Fit all three columns against the
  actual available width; pin Key left and tightly sized Source right, scrolling only Value. Measure
  expansion/search-visible value content rather than squeezing nominal tracks or measuring closed
  descendants. Keep widths stable during vertical scrolling, but refit after expansion/search
  changes and clamp old pan offsets. Preserve 20px clipping gutters and align VALUE with the value
  text. Reuse shared `data-table-pin` paint rules, keep pinned row padding opaque, and avoid
  divider/shadow accents. The fixed header and body share tracks and horizontal offsets, including
  measured scrollbar compensation. Touch highlight follows the pressed row identity through both
  axes, not stationary pointer coordinates. iOS table-scoped momentum must be interruptible by a new
  press.
- Verify reserved height against the natural full-page table, not just stability between results.
  Measurement rows must match real cell padding, borders and controls after the complete stylesheet
  cascade is applied. Account for the clipping frame's own padding in reserved height and
  empty-state offsets so the scrollport's top and bottom border strokes remain fully visible.
- Verify chart geometry with zero and very small values as well as ordinary bars. Tooltip wrappers
  must not introduce an inline text baseline that displaces short bars from the numeric zero axis;
  check the final stylesheet cascade.
- **Freeze the size of every dialog containing a table from its complete unfiltered result set,
  irrespective of table contents.** Include items reachable through display filters that are off by
  default, within the active data scope, rows-per-page preference and feature's visible-row limit.
  Search, secondary filters, partial pages, loading replacements and no-match results retain that
  row capacity using blank space rather than shrinking/recentering the dialog or moving the search
  field. Reserve pagination-label space too, so changing counts cannot rewrap the footer and move
  the dialog. Restored filters/pages must size from the full unfiltered set, never from the smaller
  restored result; clearing a search then reveals rows without enlarging the frame. Viewport changes
  can adapt containment to keep controls reachable.
- Grouping changes follow the same no-flash principle. Retain the old rows with their correct
  header/labels until the new grouping is ready, then update them atomically. A shorter grouping may
  shrink after arrival; do not retain obsolete labels or force its body to remain as tall as the
  longer grouping.
- Block ambiguous old actions while replacement data is pending. Shared paging retains its displayed
  boundary states and ignores repeat activation during loading and background refresh. Fence late
  responses so rapid paging, sorting or grouping cannot install an older result.
- Continuity is not permission to retain another account's data or an obsolete date, bucket, metric
  or dataset scope. Clear private state at those boundaries. Incremental search within the same
  authenticated dataset is a compatible update: retain the prior rows read-only until the latest
  response is ready. Distinguish initial loading, refresh, empty results and errors; failure is not
  a zero count.
- Keep report selection, table sort and page in the owning frame when tab switching or drill-downs
  must preserve them. Charts do not need table page state. Clamp/reset pages only according to the
  relevant feature contract.
- When reusing positional page cells, keep action menus keyed to the actual record identity: an open
  menu must not silently retarget a replacement row. Build expensive closed-dialog choices only when
  opened and collapsed secondary detail content only when expanded. Calculate shared column-width
  samples once per table render rather than once per cell.

## Dialogs And Confirmation Flows

All dimmed app dialogs retain at least 16px above and below when their preferred height is reduced.
Shared dialog positioning uses the visual viewport, including keyboard/accessory offsets, and
publishes a common available-height limit to each modal variant. Entry animation stays centered
inside that boundary. Keep dialog chrome visible and let the existing designated body scroll.

Keep the original layout-centered position when a keyboard accessory changes only the visual
viewport and the dialog still fits. Do not recenter on every accessory resize/scroll event. Clamp
only when a visible edge would genuinely violate the 16px inset, so an anchored calendar that still
fits remains stationary with its dialog through multi-step iOS keyboard-menu appearance.

Expanded Range totals previews likewise stop 16px above the visual viewport bottom. Cap and scroll
only the breakout list, preserving the original totals card above and the existing hover/Shift,
keyboard and touch ownership. The expanded card may overlay the pager. Keep fixed top/bottom
clipping insets of 12px; remove the first row's top padding and the last row's bottom padding so
those gaps are not doubled. Closed panels have zero block size/padding and clipped descendants, so
invisible lists cannot extend the page's scroll range. Do not let the expanded list increase page
height or scroll the original card out of place.

Tablet page tables reuse `TableViewport` with page fitting and a measured `TableFooter`. Limit the
visible row area to the screen's usable layout/scroll-container space after reserving the heading,
controls, pager and standard outer insets, subject to the established visible-row ceiling. Fetch and
retain the full preferred rows-per-page count; scroll those rows inside the table when they do not
all fit. Never reduce the API page size or discard rows to match the visible capacity. Retain the
fitted frame on short final pages without adding a preferred-page-sized blank scroll region.

Table rows per page is browser-local through `browserTablePreferences`, shared across owner/admin
views and same-origin tabs. Resolve absent/invalid storage from the configured new-account default
in public config, sourced from Helm `users.defaultPreferences.tableRowsPerPage`. Show only numeric
choices 10/25/50/75/100 within the API ceiling, without an extra default/reset option. Mounting or
an unrelated save must not turn an implicit default into a local override. Account DTOs and schema
do not persist this presentation preference. Preserve explicit browser choices across logout,
account switching, resize and cross-tab updates, including storage-failure fallback.

Manual sync uses its panel-padding token for source/scope frame gaps, Specific date range to Start
date, start input to End date, and the Start sync combo button's top/bottom insets. Preserve the
separate compact reprocess-checkbox hit area. In Source runs, the badge's gap below the divider
matches its right card inset, like the Run detail job-ID badge; avoid a relative optical offset that
breaks those equal edge distances. Name/type wrapping and typography remain independent.

Workout log reserves its full preferred visible ceiling even with zero or few workouts: ten slots
for preference ten and 25 otherwise, further constrained by the existing page/footer fit. Keep empty
feedback centered in the usable table body through `TableViewport`, without fake data rows or extra
scrollable spacers. Workout log, Workout routes and Consistency share **No workouts in this date
range.** New Coverage's initial loading copy uses the same centered overlay, never a body row with
its own divider.

`ComboButton` keeps a fixed chevron portion beside an intrinsically sized single-line primary label
with standard horizontal padding. Each half highlights independently. Its menu preserves the
standard control gap and right alignment; prefer the combo's width, then width back to a neighboring
button's left edge, then the intrinsic minimum needed for all single-line option labels and padding.
Menu labels use the primary label's computed font and letter spacing, including through the portal.
When a standalone combo owns the menu's left edge, grow the combo to fit the menu's labels and
standard padding; retain that width on dismissal. Neighbor-aligned action groups retain their
existing spanning behavior. Measure actual typography, including font loads/resize, and preserve
viewport collisions.

Page fitting derives its budget from layout/container geometry, normalizing both root-page panning
and the content owner's scroll offset. Neither page bounce nor content-area bounce may resize the
frame while screen/layout and scroll-container sizes stay unchanged, including elastic negative
scroll offsets. This generic behavior applies to Workout Log, New Coverage and other shared page
tables, with no touch-origin, direction or gesture-timer dependency. Recompute normally for real
screen/layout/container changes and flow chrome; keyboard editing and pinch zoom retain
visual-viewport clipping. Preserve native gestures rather than disabling bounce to enforce the fit.

Workout log header-filter popups and comparison menus stay 16px inside the visible content area's
edges. Give Radix the content scroll owner as its collision boundary and express preferred anchor
offsets through its placement options. A CSS translation after placement must not undo collision
correction. Bound wide type pickers to the available width and scroll their options internally.

Ordinary user Preferences in touch-tablet portrait fits its scroll area to just before the Prefer
map labels in English checkbox row. Preserve the desktop composition and clamp only to the actual
viewport when necessary, rather than stopping at the older fixed height cap. Do not apply this
content-boundary fitting to administrator Preferences. Retain draft, focus and scroll state through
rotation and dynamic font/viewport changes.

- Use the established modal primitives, required title/description, overlay, viewport containment
  and explicit dismissal path. Do not create bespoke focus traps or a different close-button
  treatment for one feature.
- Match Road Coverage's compact content insets for comparable Summary/custom-range dialogs. Keep
  outer content padding, spacing above/below footer dividers, bottom/right action insets and gaps
  between peer buttons visually consistent.
- Preferences reuses the shared compact-dialog inset for its header, scrolling form body and
  Cancel/Save footer. Retain fixed header/actions and independent body scrolling; its title does not
  need a redundant explanatory subheading.
- **Data Sources alone is explicitly content-sized.** Its table-only frame is compact and
  grows/shrinks to the visible Add/Edit fields, with standard divider insets and body scrolling only
  at the viewport cap. This exception does not revise frozen sizing for Preferences, report dialogs
  or other workflows.
- Apply settled-dialog size alignment during ResizeObserver delivery, before paint.
  Expanding/collapsing content must not paint at the previous top coordinate and recenter a frame
  later; retain device-pixel-snapped layout coordinates.
- Keep headers and controls usable with long content. Assign scroll ownership deliberately, avoid
  unwanted nested scrolling, and prevent sticky headers from obscuring borders or focused content.
- Portaled table menus opened inside dialogs use the dialog-control layer, like shared styled
  selects, so the modal overlay cannot obscure or intercept them.
- Size a dialog to its columns/content, not to an unrelated full-width table. A short unfiltered set
  can establish less height initially. Apply the generic frozen table-dialog rule during filtering,
  paging and restored-state review.
- Align related content to shared edges. For example, a right-aligned provenance timestamp should
  end at the close button's right edge even with a scrollbar, and should reuse the Workout log
  date's formatting and emphasis.
- Escape and close/cancel controls dismiss as specified and restore focus to the invoking control or
  an appropriate surviving fallback. Closing a modal should reveal the existing underlying view, not
  recreate it or lose its state.
- When a flow blocks dismissal while busy, use its complete operation state for every dismissal
  path, including background delivery/status polling after the initial request completes. Disabling
  only the request-phase Cancel/Discard button must not leave another path that closes the busy
  editor.
- Preferences returns focus to the active tab's content area on every close path, including Save,
  Cancel, close button, Escape and outside dismissal. Map uses its canvas as that content target,
  with the existing readiness handoff when needed. Run this after modal close-focus handling so the
  profile trigger cannot reclaim focus and receive the next Space press.
- Destructive confirmation names the actual target/scope and initially focuses the least destructive
  action. Preserve required confirmation text, pending guards, error handling and acceptance
  semantics while restyling it.
- A second-level modal over an existing dimmed dialog uses the transparent nested overlay modifier,
  preserving interception/focus isolation without stacking a second dimming backdrop over the
  already-dimmed base content.

## Dropdowns, Pickers And Forms

- The hand cursor applies to clickable **items inside the panel**, not just its trigger. This
  includes avatar/profile actions, date shortcuts and recent ranges, base-map choices, Workout log
  row context actions, task-history filter choices and styled select options. Cover each item's
  whole padded row and its child labels/checkmarks. Disabled items, labels and separators must not
  imply clickability.
- Reuse shared date pickers, styled selects, action menus and segmented choices. The same control
  should not acquire a different appearance or behavior on a newly added tab.
- Enabled select indicators match the larger orange Date range/Base map chevron. Only narrow
  hour/minute/AM-PM controls use the compact glyph, also orange. Keep field heights, labels, opening
  geometry and keyboard behavior consistent.
- Disabled dropdown indicators use the shared disabled color for native, ARIA and headless-widget
  disabled states; an inactive dropdown must not retain an accented chevron. Disabled numeric ranges
  mute both endpoint labels as well as their current value and controls. Restore normal colors when
  enabled.
- Match the established trigger width, aligned edges, opening anchor and spacing. Long panels scroll
  within the available viewport rather than drifting from the requested anchor. Respect
  feature-specific anchors such as a shared filter row.
- Preserve keyboard arrows/typeahead, selection indicators, Escape/outside-click dismissal and
  return focus. Use action menus for actions, not primary navigation.
- Keep checkbox/label activation regions coherent. Multi-select drafts use the established
  Apply/Cancel behavior; dismissing must not commit an unfinished draft.
- Small inline filter checkboxes reuse `.inline-checkbox` for a flat, symmetric outline without
  native bevels or bottom shadows. Retain native checkbox/label and Space activation, Tab focus,
  disabled semantics and forced-colors fallback.
- Use visible labels, fieldsets/legends, field errors and accessible error summaries. Keep
  submission and date validation behavior when replacing controls.
- Source configuration values retain their fixed-width size, including Password. Source retention
  placeholders alone use the shorter proportional italic hint; its scoped italic face must not
  change entered values or other application text.
- Reuse the shared long-press duration. Sorting and filtering share one header target without a held
  press also sorting. Only one draft popup owns focus; closing an old popup must not refocus it over
  its replacement. Unfiltered choices and slider domains stay stable as committed column filters
  narrow the rows.

## State, Navigation And Background Refresh

- Center the header's primary/admin navigation on the full page, independently of branding and
  account widths, with symmetric safe-area insets. As width decreases, hide the full name, then the
  product name, then replace side-by-side tabs with the centered active-tab dropdown using the
  existing large tab text and orange V. Hide the logo next; hide the avatar only as a last resort.
  Navigation stays accessible at every stage. Reuse the shared header rather than role-specific
  breakpoint sequences, and preserve touch targets.
- Stats, Accounts, OSM Maps, Operations and Settings share the same collapsible navigation pane.
  Preserve heading insets, selected-item treatment and mounted controls. A 300 ms width transition
  clips full-width navigation contents. Only pinned-state changes resize the reserved navigation
  column; temporary previews slide above content without changing its width or position. Hide the
  original controls after closing. The collapsed rail uses right chevrons at the heading's original
  height and bottom-to-top text beneath them. Its width is the heading line height plus the standard
  inline insets, the divider and a 1px optical inset to the left of the sideways title. Retain the
  owner's strip SVG `translate: 1px 0` tweak and open-pane SVG `translate: 0.25rem 0`; their larger
  hit targets stay within the pane. Content snaps directly to its final position and size on
  collapse or pin-open; the reserved column never transitions. Reduced motion removes the navigation
  surface's transition.
- Default navigation to pinned open. Store only the global collapsed/open preference in local
  storage, shared across these tabs and independent between browsers. Hover preview is temporary;
  right chevrons pin it open. Touch/keyboard can open the same preview from the rail; outside press,
  Escape or leaving the active tab dismisses it without changing the saved preference. Portaled
  date-range menus retain ownership. Date range, report/category selection and retained content do
  not reset when a pane collapses.
- Where phone width removes the left pane entirely, use the shared labeled section dropdown rather
  than a heading above rows of buttons. Match Date range's frame, uppercase label, selected-value
  typography and orange V. Reuse this for report and administrator sections, preserving grouped
  choices, routing, shortcuts, focus and wider-screen pin preferences. Automatic Map controls remain
  their pane/rail composition. Administrator section dropdowns use the same standard inset above,
  below and on both sides; retain the wider-screen pane heading alignment separately.
- When Date range precedes the phone section dropdown, use the surrounding pane's standard inset for
  the gap between controls as well. Their top, bottom and side spacing should form one uniform stack
  rather than retaining the wider report-navigation heading gap.
- An open header tab switcher owns its visible trigger as well as its portaled options. Repeat taps
  on the label or V keep the existing popup continuously open; do not dismiss/reopen it. Selection
  and genuine outside taps dismiss it, while Escape and focus return stay available. Modal pointer
  blocking can retarget a trigger tap to the body, so preserve ownership using the physical pointer
  position when the target alone is insufficient. Its open iOS touch hit region may extend beyond
  the visual label, bounded by the header and neighboring controls without changing intrinsic width.
  Genuine outside dismissal must not reopen the trigger through a retargeted compatibility click; a
  fresh gesture or keyboard action retains normal activation.
- On touch, the outside activation that dismisses an unpinned preview belongs to dismissal only.
  Consume its pointer/touch/compatibility-click sequence even after the pane closes, so the content
  action, table tooltip or Map under that point cannot activate. The next gesture is normal. Real
  mouse presses, pinned panes, explicit keep-open holds and owned portaled menus retain their
  existing ownership. Use the shared activation consumer and clear pending value-tap ownership.
  Focus handoffs within the document must not release that consumer; only actual window blur does.
- Map reuses the shared strip, typography, chevrons and 300ms clipped overlay transition in
  automatic mode, with its feature-specific narrower rail and label-only optical adjustment. Do not
  change shared report/admin rail geometry. It has no manual collapse/pin control or saved
  preference. Collapse when the nominal canvas beside the full 21rem pane is 696px wide or less
  (1032px total with the current root font), in any device/orientation. Reserve only the strip;
  previews overlay the stable canvas without resize or refit. Right chevrons are centered on the
  original Workout Routes legend, with sideways `WORKOUT ROUTES` below. On wider hosts the pane
  remains open. Keep controls mounted/inert while hidden, and retain hover/tap ownership through
  linked portaled menus, Show workout types and the Custom date range dialog. Outside pointer
  movement/tap dismisses a preview; merely interacting with its popup or returning from its dialog
  does not. The old narrow bottom-sheet control is superseded by this shared pane. The automatic
  pane shell and its fixed-width content use non-scrolling `overflow: clip`; only the route list
  owns vertical scrolling. Centering a focused/deep-linked route must update that list's scrollTop
  directly, never call ancestor-scrolling `scrollIntoView` on hidden pane content. The collapsed
  rail/title must remain inside the pane after asynchronous route loading.
- Coverage legend and diagnostics follow Map navigation's automatic collapsed mode. Use square
  orange double-chevron disclosures matching the zoom-in button's dimensions through the shared Map
  control-size token, not the wider strip. Animate both width and height, respecting reduced motion.
  Their outside-tap dismissal consumes the activation rather than also activating the Map. Keep
  attribution's bottom and right insets equal. Activating an enabled Fit in an expanded compact
  overlay starts its collapse before the camera action, so both animations run together. Collapse
  even when the bounds already fit; do not wait for map movement or completion events. Wide/pinned
  overlays stay open, and disabled Fit does not collapse them.
- Coverage uses the same shared count palettes for legend and rendered roads/parks. Reverse both
  range and focused sequences for resolved light base-map styles so hotter means darker; dark styles
  retain the existing order. Fixed style aliases follow the style's appearance rather than app
  chrome. Keep bucket thresholds, raw Routes colors and selection/blink semantics unchanged.
- On short Map panes, reserve five complete route rows or the total when fewer exist. Hide Fit
  routes, then Base map, then Date range until that budget fits; restore them in reverse. Measure
  actual row/control geometry without shrinking typography or changing map/data state. Retain active
  popup/editor ownership until dismissal, and do not orphan focus when a control hides.
- The lower exact-road loading/detail frame mirrors the upper Updating routes frame's screen-edge
  gap, including the app header and visual viewport. Match frame edges rather than notice centers so
  wrapping and action height do not move the lower edge. Preserve the upper legend-center anchor,
  safe-area clearance, shared notice ownership and cancel/retry behavior.
- All administrator navigation headings share the same top inset, including the one-pixel caption
  alignment allowance. Do not make it conditional on the current report type: pinned headings and
  collapsed chevrons must stay level across Accounts, OSM Maps, Operations and Settings.
- Shift+Up/Down cycles the active tab's sections even when its navigation controls are collapsed and
  inert, without opening the pane or focusing hidden items. Register against the visible pane and
  preserve ordinary menu selection, wraparound and shortcut ownership; inactive tabs, focused text
  editing, modifiers, composition, dialogs and popup menus retain their existing guards.
- Keep visited tab workspaces mounted in the signed-in frame. Hide and make inactive content inert
  without disposing expensive renderers or rebuilding unchanged tables. Unvisited tabs stay lazy.
  Pause inactive polling and global interactions, close transient portals, and restore the active
  content's focus and scroll. Retention is private to the current session/identity; it does not
  bypass data-scope expiry, invalidation or fresh action eligibility.
- Preserve the shared date range and intended tab/report state unless an explicit feature contract
  permits changing them. Coverage job route links may use the shared range-aware Map action to
  select the first encompassing preset. Stats drill-downs preserve the report range; out-of-range
  Previous visit dates remain noninteractive even though range-aware navigation is available
  elsewhere.
- Prepare Range totals at 30% opacity and wait for responsive frames before beginning the complete
  500ms stepped reveal. Use `scheduleSummaryReveal` rather than a fixed sleep or forced layout read;
  honor available idle budget without depending on that API in Safari. Pending preparation disables
  opacity transitions, preserves mounted cards/focus and cancels on scope/result/tab changes.
  Reduced motion bypasses both preparation and animation. Keep the Workout log fully opaque.
- Reuse the existing Map focus, fit, exact-geometry blink and list-scroll flows. A report view must
  not mount a map, fetch geometry or run matching merely to display a table. Theme/style changes
  preserve applicable camera/layer state.
- Keep the Map's current-location display in native map layers, independent of route availability.
  Use the owner-approved light/dark radial-gradient dot recipes from the
  [feature contract](functional-spec.md#browser-live-location-and-recenter). Keep the dot and its
  theme-specific border circular, viewport-aligned and fixed-size through a symbol sprite; only the
  geographic accuracy area and heading cone follow the map plane's tilt. Select the dot recipe from
  UI `preferences.theme`, independently of base-map appearance. Theme changes retain the live fix,
  camera and active position/heading interpolation; style/family changes restore the matching
  resources. Follow the existing [layer stack](functional-spec.md#map-layer-stack-and-opacity): the
  attention blink is below provider labels, route endpoints are above labels, and current location
  is topmost. Preserve or rebuild the overlay on style/theme changes. Its recenter action reuses the
  circular control column, positioning recenter and route hold according to the feature contract.
  Recenter zooms to 15 only when the actual activation zoom is 12 or lower; every value above 12
  retains its exact zoom. Preserve bearing and pitch, without implying follow mode. A missing
  geolocation API or actual permission denial silently removes the marker and control; do not add a
  warning frame or disabled placeholder. A quiet watch is not lost permission: keep the authorized
  last-known valid position without an age gate, retain its true acquisition timestamp, and recover
  in the foreground without clearing it on transient failures. Pause sensors/recovery while hidden
  or inactive and immediately reuse the known position on return. Foreground work follows active-tab
  and document visibility, not merely the lifetime of the retained Map component.
- Route start/finish markers reuse the [endpoint recipe](functional-spec.md#route-endpoint-markers):
  a radial-gradient circular start and concentric-square-gradient finish with flat cores and
  theme-independent slate outlines. Preserve the finish border's blended inner strip over continued
  red fill and solid outer strip. Follow the finish's rounded outer box with uniformly inset border
  contours; derive inner radii from the inset rather than rounding every contour independently. Clip
  the concentric-square gradient at the corners without changing marker dimensions. Both use
  viewport-aligned fixed-size raster symbols. Retain their shapes through camera pitch rather than
  tilting them with geographic overlays. Preserve endpoint focus/hover ownership, fade and
  visibility behavior, and finish-before-start ordering above provider labels and below current
  location. Sprite/theme restoration must not change route membership or gate endpoints on
  directional-arrow readiness.
- For the circular start and current-location dot, follow the feature contracts' combined
  fill/border gradient stops. Encode the narrow boundary transition in native RGBA sprites,
  equivalent to radial-gradient color stops, while retaining nominal opaque sizes and full border
  thickness. Add the feature contract's separate outward alpha feather only beyond the opaque
  border; distinguish opaque diameter, soft footprint and padded sprite frame. Composite the ramp
  without fringes, using native sprites rather than whole-marker blur, CSS filters or DOM markers.
  The rounded finish square retains its separate concentric-square gradient and
  blended-inner/solid-outer border, with the same outward fade following its rounded contour rather
  than a circular radius. Preserve the opaque 3px corner radius and full border thickness.
- The current-location button's hidden copy action reuses the same control and press feedback; add
  no visible hint, toggle or extra control. Follow the
  [hold-release contract](functional-spec.md#browser-live-location-and-recenter) for stationary
  pointer ownership, release-over-button hit testing and equivalent focused Space/Enter holds. Copy
  and recenter use the current last-known valid position; elapsed age alone neither hides the
  control nor cancels copying. Permission loss, invalid position and inactive-view cancellation
  remain part of the gesture contract. Clipboard invocation belongs directly to release to preserve
  Safari's user gesture, not a timer. Cancellation must not become recenter, and a qualifying hold
  consumes its compatibility click without zooming or requesting compass access. The next
  independent tap retains normal recenter. Handle unavailable or denied clipboard access quietly;
  the explicit copy is the sole additional location-data side effect, with no logging, network
  transmission or persistence.
- Map touch previews are explicit actions, separate from global hover. In raw Routes, a quick tap
  briefly highlights the picked route in magenta and shows workout information without focusing,
  fitting or changing checked routes. A 500ms hold uses the existing route-focus action once; its
  release cannot also preview or replay a click. Production Coverage taps show road information
  without route focus. Reuse the existing popup/cache/picking policy, bypass mouse dwell for a tap,
  and retain the touch preview without an auto-hide timer. A tap on another route replaces and
  repositions the sole popup; an outside tap, pan/zoom, blur or context invalidation dismisses it.
  Desktop hover still dismisses on pointer leave. Drags, pinch and cancellation remain native.
- All entry points to the same identity highlight share one camera/detail/blink flow. Restore the
  previous owner-scoped camera when returning to Map and avoid fallback, all-routes or flight-arc
  detours while an explicit target is pending. Fit the authoritative target once; a cold map can
  initialize at its exact bounds rather than display an unrelated world view first. Keep camera
  memory private to the signed-in frame instead of persistent browser storage.
- An identity blink is temporary emphasis, not a reset of the Map workspace. Retain the base-map
  override/last automatic family, checked routes and focused workout through report handoffs. A
  visit-date action may intentionally focus its target workout; an identity action must not clear
  the existing focus.
- Background polling should not reset pages, filters, disclosures, focus or scroll. Keep manual
  refresh behavior where specified, and pause hidden-view work according to the owning feature's
  policy.
- Transient refresh feedback must not shift the report table or pager. Prefer the shared floating
  Map-banner treatment, keep persistent recovery actions usable, and suppress brief recovery
  warnings when compatible results remain visible. Center Map feedback on the canvas and align its
  upper anchor to the measured Coverage legend center; mirror that anchor for exact-identity
  feedback below.
- An expired data scope is distinct from expired authentication. Recover from stale scopes/transient
  failures in place, with bounded retries and visible retry paths; do not require a tab switch to
  unstick the view.
- Preserve last-validated compatible results during recovery, but disable stale actions until fresh
  authorization/data is accepted. Cancel obsolete requests; late results must not reopen dismissed
  UI or restore deleted items.
- Notifications and failures have an explicit dismissal/recovery path. Present trustworthy status
  and user-safe errors, not raw private/internal diagnostics.

## Responsive Behavior, Motion And Review

The current owner policy provides **full iPhone-sized UI/UX support** alongside desktop and
iPad-sized screens, including touch, orientation, keyboard, zoom and accessibility in both themes.
The owner has accepted iPhone-sized verification. Reuse shared responsive compositions, retaining
**440 x 956 CSS pixels** as the primary iPhone portrait browser reference. The
[acceptance guide](tablet-ui-acceptance.md#current-policy-full-iphone-support) and
[development progress](development-progress.md) retain the recorded browser, native Simulator and
owner-review evidence.

Compact Summary uses a sortable header matching the wide table, short row-height collapsed cards and
equal card gaps. Expanded details use **Start time** and **End time**, muted `n/a` values and no
redundant outdoor/route footer. Preserve the same sorting behavior and shared visual language.

Large Map route lists render a measured visible row window with a small overscan, retaining the full
list scroll range, route identities, checked state and ARIA set positions. This prevents thousands
of offscreen route controls from adding visibility/inert processing to pane transitions.
Focused-route centering uses the full ordered data and measured row stride, including after fonts
load; never trade away route selection or canvas retention for animation speed.

- Circular map actions use shared `MapCircleButton` for zoom in/out and the selected-route hold
  action. Keep 44px controls, 2px accent SVG symbols, and a mouse-pointer-only outline highlight.
  Touch must not latch hover. Every press immediately shows the Fit-surface-colored inner circle
  with radius 4px smaller than the outline; release/cancel/blur/visibility/scope cleanup removes it.
  Keep zoom gaps at 8px and the route-action gap at three times that value. Hide the route action
  without a focused route; its hold follows the same visibility state as Space, not Shift+Space.
  Road coverage legend labels never wrap. Its overlay is fixed at 269px in all layouts, with a 23px
  legend column gap. The route symbol is scaled to 75% about the control center while preserving its
  2px path stroke.
- Shared NavigationPane prepares visible retained content before beginning its 300ms width reveal,
  then transfers keyboard focus after the reveal. Apply this to Stats, administrator and automatic
  Map panes alike. Keep closing content mounted through the transition and never steal focus from a
  control the user already reached outside the pane when closing finishes. Hand off to the collapsed
  heading at the measured strip-width boundary or width-transition end; do not leave clipped
  full-pane content visible while waiting for a delayed timer.

- Noneditable Map-stage overlays suppress standard/WebKit text selection and iOS touch callouts,
  including cards, labels, button captions, popups, circular zoom controls and attribution text.
  Restore normal selection/callouts for editable fields. Attribution hyperlinks keep real hrefs and
  native `-webkit-touch-callout: default`, allowing Safari link preview without selecting labels.
  Never prevent contextmenu/touch events globally to implement this behavior.

- The large centered report-title style uses the shared `--report-heading-gap: 19px` above and below
  the heading. Pair `.stats-heading` with its `.stats-report--titled` content pane. Current users
  are Consistency, New Coverage, Storage Usage and Applied Chart Values; future pages may opt into
  that composition. Table captions, application-setting captions and other title styles retain their
  own spacing, including when a retained titled page is hidden.

- All non-Map administrator and user content areas use the shared 16px horizontal content inset,
  with larger device safe areas taking precedence. This applies to Summary, Stats, Data Sync and all
  administrator report/table/settings panes at every breakpoint. Keep preferred content maxima and
  page-centering behavior; do not apply viewport-dependent 20/32/48px outer insets. Map's
  established edge-to-edge/sidebar layout and internal panel/dialog paddings remain independent.

- Follow the current [responsive scope](functional-spec.md#feature-use-the-responsive-interface)
  rather than inferring new device support from an old ADR or a narrow screenshot. Preserve semantic
  controls and touch/keyboard alternatives, readable contrast, visible attribution and reachable
  dialog actions at supported sizes and zoom.
- Use purposeful, reduced-motion-aware transitions. Do not animate table layout or introduce
  decorative movement that causes flashing, obscures data or is required to understand a state.
  Preserve feature-defined feedback such as Map highlighting without inventing new timing values
  here.
- Keep shared typography separate from feature-specific layout. A later shared heading rule must not
  accidentally reset a local margin. Check computed styles, source order, specificity, inherited
  tokens and theme overrides before adding another override or an `!important` workaround.
- Review beside the existing counterpart in both themes. Test pointer, keyboard, focus return,
  disabled/error/empty states, long names and long dialog histories.
- Use the shared `Dialog` primitives for every modal. After entry animation, centered dialogs use
  device-pixel layout coordinates without a persistent centering transform; recheck on resizing.
  Verify actual painted border strokes, since integral DOM bounds alone do not exclude compositor
  resampling. Table frames correct only their remaining internal offset and remeasure when the
  owning dialog moves; they must not reposition the dialog independently.
- Exercise deliberately delayed and out-of-order responses. Check for populated frames during
  paging/grouping, stable page-control positions and sensible shrinkage after a shorter result
  arrives.
- Run the applicable component/CSS/CSP/type/build checks from the
  [verification guidance](source-code-formatting.md#verification). Use real browsers for actual
  spacing, hover delay, clipping, scrolling and font loading; DOM-only tests and a successful
  screenshot capture do not prove those qualities.

## Design Sources

This guide draws reusable rules from the functional specification's preferences, Summary, Stats, row
actions, Road Coverage, Data Sync and responsive-interface contracts; the architecture's UI, overlay
and report-state sections; and the current review fixes recorded in
[Development Progress](development-progress.md). More specialized rules remain in their owning
documents:

- [UI Foundation](decisions/006-ui-foundation.md): primitives, themes, typography, semantics,
  reduced motion and accessibility responsibilities.
- [Theme-Aware Base-Map Styles](decisions/011-theme-aware-base-map-styles.md) and
  [Coverage Count Buckets](decisions/010-coverage-count-buckets.md): map-specific theme/state rules
  and accepted visual semantics.
- [Coverage Readiness](coverage-readiness.md) and
  [Canonical Display Identity](decisions/013-canonical-coverage-display-identity.md): trustworthy
  status, disabled actions and consistent identity across surfaces.
- [Job State Machine](job-state-machine.md), [Ingest Reprocessing](ingest-reprocessing.md) and
  [iCloud Setup](icloud-source-setup.md): progress, retry, dismissal and help must describe the
  actual operation rather than imply a different side effect.
- [Coverage Acceptance](coverage-acceptance.md): browser evidence and the distinction between
  successful capture and a completed visual/accessibility review.
