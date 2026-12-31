# Functional Specification

This specification describes observable MVP behavior. Implementation structure belongs in
`architecture.md`.

## Scope And Status

The explorer provides Summary, Map, Stats and Data Sync, including source-backed synchronization,
browser file uploads, job recovery and workout deletion. The administrator workspace provides
account management, OSM Regions and Storage usage, announcements, application settings and the Helm
configuration inspector.

Sections explicitly marked **Planned** describe proposed behavior. Tab-specific Help and public
release distribution remain planned. The dedicated OSM Update history view and broader operational
and audit consoles are deferred; existing per-job progress and recovery controls are available.
Performance targets describe requirements, not a general capacity guarantee.

Delivery sequencing and acceptance evidence belong in the
[implementation plan](implementation-plan.md) and
[development progress](development-progress.md#current-status).

## Global Conventions

- Cross-cutting visual and interaction conventions follow the [UI style guide](ui-style-guide.md).
  Feature sections retain their explicit labels, domain behavior and exceptions.
- The [data security guide](data-security.md) explains protected data, password storage and the
  application/operator trust boundaries behind the access rules in this specification.
- User-facing product name: Workouts Explorer.
- Primary tab order: Summary, Map, Stats, Data Sync.
- Map modes: Routes and Coverage.
- Detailed coverage table: Road Coverage.
- User-facing synchronization term: Data Sync.
- API synchronization term: ingest.
- Dates use `YYYY-MM-DD` in APIs and localized display in the UI.
- General timestamps use RFC 3339 and may be serialized in UTC.
- Workout and route-point timestamps preserve their source offsets when available.
- API IDs accept dashed or compact UUIDs in either case and return compact uppercase UUIDs.
- API errors use RFC 9457 `application/problem+json`.

## Feature: Use The Administrator Workspace

### Decision And User Story

As the bootstrap administrator, I want to manage accounts, shared map data, announcements and
application settings through a dedicated UI. The workspace is implemented. The
[admin UI specification](admin-ui-spec.md) defines its detailed authentication, permission,
navigation, lifecycle and recovery contracts.

### Behavior

1. Use the existing login screen. Reserved canonical username **admin** and the bootstrap
   administrator's password authenticate its separate stored identity; server-confirmed role routes
   it to **/admin**. Normal username/email sign-in routes data owners to the explorer. Never
   authorize by username or URL alone.
2. Reserve every canonical equivalent of **admin** from owner registration and provide an explicit
   audited transition for an existing differently named administrator. Unresolved owner-name
   collisions block transition rather than converting or silently renaming a private account. The
   current password hash remains authoritative; deployment startup does not reset it from a Secret.
3. Keep admin/user cookie sessions, CSRF tokens, caches and retained workspaces independent.
   Expiry/sign-out affects only the appropriate role. Cross-role return targets cannot grant access,
   and a shared login remains reachable while the other role is signed in.
4. Present **Accounts, OSM Maps, Operations, Settings**, in that order, with guarded **1/2/3/4**
   shortcuts and a Stats-style left navigation panel for each tab's second-level categories. Reuse
   existing themes, tables, menus, dialogs, paging, focus and scroll behavior.
5. Accounts combines users and persisted invitations in the sortable, unpaged **Users** table,
   reusing Workout log's composition at a preferred width of 64rem, clamped to all available width
   inside standard margins. Its same-line **Invite a user** action opens the validated Cancel/Send
   email dialog; successful invitations appear as yellow bold **Invited** rows and become green
   **Active** owners after signup. There is no separate Invitations category, search field or pager.
   Registered dates and the bounded View usage dialog use local dates/time. Resend grants a fresh
   period from `users.invitations.expirationDays` (default7, allowed1..30 whole days); normal-style
   Revoke removes the row and permits re-invitation. Successful email delivery shows no extra
   message; title and error gaps are balanced. See the [Users composition](admin-ui-spec.md#users)
   for status/actions and fetch/sort/focus behavior. Disable/Enable is implemented with session
   revocation, cancellation without revival and retained user data. Accounts also provides delivery
   recovery, Revoke sessions before Disable user for every Active user (disabled when no live
   sessions exist, hidden for Disabled users), and asynchronous account deletion/progress/retry.
   Password recovery is the self-service login flow, not an administrator action. Suspension is
   reversible; accepted deletion cannot be undone or reactivated.
6. OSM Maps provides Regions and Storage usage. Region actions include initial preparation, refresh,
   per-job stage history/readiness, pause/resume/retry, storage inspection/unblock, cancellation and
   cleanup recovery. The separate Update history category displays a future-release notice.
7. Operations provides banner and e-mail announcements with audience selection, drafts, publication,
   rescission and delivery status. Separate health, incident, audit and general task consoles are
   deferred. Administrator access never includes a private cross-account job/log browser.
8. Settings provides application notification and OSM storage-monitoring controls plus a sanitized
   **read-only** Helm configuration inspector. The profile menu provides independent administrator
   preferences and password reset. Helm/GitOps/Secrets own deployment configuration; the UI cannot
   shadow or write back those settings.
9. A separate internal OSM job controller launches approved updater Jobs with narrow
   namespace-scoped permissions and template/admission restrictions. The UI/public API and existing
   workers receive no Job-launching authority.
10. The owner-profile **Data Sources** action provides private source add/edit/check/delete
    workflows, separately delivered from administration. It does not grant administrators source
    access or add in-app iCloud 2FA.

### Acceptance Criteria

- The account, region, announcement and Settings workflows described here are operable through the
  UI; REST, CLI and runbooks provide automation/recovery interfaces under the same rules.
- The administrator cannot read owner workout/route rows, source configuration, credentials,
  notifications, job logs/files, exports, reports or private tiles.
- The expressly approved [usage projection](admin-ui-spec.md#registered-and-view-usage) exposes only
  last login, account workout/route counts and latest local workout date, never an owner data
  capability.
- Settings has no editable deployment fields or hidden infrastructure overrides; Helm upgrade/GitOps
  reconciliation preserves the documented ownership model.
- Account purge, OSM interruption/storage/promotion and controller restart flows pass the detailed
  [admin acceptance matrix](admin-ui-spec.md#acceptance-and-verification).

## Feature: Invite And Register A User

### User story

As an administrator, I want to invite a person by email so that accounts cannot be created publicly.

### Behavior

1. The administrator submits a unique email address.
2. The product sends a signup link containing a single-use, expiring token.
3. The invitee supplies a unique username, full display name, password, and password confirmation.
4. The invitation email becomes the account email and cannot be changed.
5. Public authentication operations are rate-limited and do not reveal whether an account exists.
6. Accepting the invitation creates one private personal workout account.
7. Registration seeds `users.defaultPreferences` and captures the browser-detected IANA time zone in
   the same transaction. Time zone has no Helm default. Legacy API clients omitting it retain
   browser initialization at first sign-in.
8. Registration reuses the reset-password entry composition with the one-line title **Begin your own
   atlas** and prompt **Enter your name and signin credentials.** Keep the invitation e-mail
   read-only, then show Full name, Username, Password and Confirm password in that order as
   full-width fields. Username's placeholder is **3-32 letters, numbers, dots, underscores or
   hyphens**; keep format validation but do not repeat its rule as an error. The password
   placeholder is **At least 12 letters, numbers, punctuations or spaces**, using the configured
   minimum when it differs and sharing the same hint with every password-reset form. The copy does
   not add password character-class requirements. Center **Create account** without an arrow and
   disable it until every required value passes validation or while submitting. After a field's
   first visit, show invalid state as a red border. Blank fields have no extra required-field text;
   a nonempty mismatching confirmation shows **Passwords do not match**. Editing an affected field
   clears its obsolete server validation error.

### Validation

- Email and username are globally unique, compared case-insensitively.
- Username, full name, password, and matching confirmation are required.
- Username reservation rejects canonical **admin** for owner signup; only the separate bootstrap
  administrator can own that username.
- Password meets the configured policy.
- The invitation token must be valid, unused, unexpired, and resolve to the invitation's stored
  email.

### Failure cases

- Duplicate email or username returns a conflict without creating an account.
- Invalid, revoked, used, or expired token rejects signup.
- SMTP failure leaves a retryable invitation state and does not expose credentials.

### Acceptance criteria

- Given a valid invitation, when the invitee submits valid registration details, then a private
  account is created and the token cannot be reused.
- Given no invitation, when a person attempts signup, then registration is rejected.
- Given a duplicate username, when signup is attempted, then the API returns a field-specific
  validation problem.

## Feature: Authenticate And Recover Access

### User story

As a user, I want secure signin and password recovery so that I can access my account without
administrator impersonation.

### Behavior

1. The login form labels fields Username and Password.
2. The Username input uses `Username or E-mail` as placeholder text. Do not programmatically focus a
   login field on mount; leave initial focus on the document until the user interacts.
3. Signin accepts either username or email plus password. **Sign in** stays disabled while either
   input is empty or submission is pending. This is an input-presence gate only: do not validate
   credential length/format, trim the submitted values or mark login fields with red error borders.
   Authentication failures retain the existing safe summary.
4. Successful signin creates a revocable session with the configured absolute lifetime, default two
   hours.
5. Browser clients receive an HTTP-only cookie and a CSRF token.
6. API clients may use the returned opaque session token as a bearer token.
7. Forgot-password sends a single-use reset link directly to the account email.
8. Resetting a password atomically revokes existing sessions and issues a fresh session for the
   recovered identity. The browser signs in automatically. Restore the previous local page only when
   a server-validated prior session belongs to that identity; otherwise ordinary users land on
   Summary and administrators on Application settings. Retire old session-owned private caches
   before returning.
9. Repeated signin and recovery attempts are throttled without exposing account existence.
10. The ordinary user's profile menu includes **Reset password** directly below **Data Sources**. It
    opens `/account/reset-password` without sending e-mail; the current session and CSRF proof
    authorize the change. Back and successful reset return to the originating valid owner page. Back
    retains the inactive workspace; successful renewal retires its old session-specific state.
11. Login, recovery and reset share the established public composition. Login's one-line heading is
    **Find your way home**. **Forgot password** uses the admin Invite-a-user text-action treatment:
    bold, no underline or question mark. **Sign in** is centered without an arrow; its gap from that
    link equals the prompt-to-Username-label gap (32px). The Password-input-to-Forgot-password-link
    gap equals the shared label-to-textbox gap (8px).
12. Forgot-password uses the one-line heading **Let's retrace your steps**, label **Username or
    e-mail**, centered **Send reset link**, and secondary **Back to sign-in**. The prompt is
    `Enter your username or e-mail address, and we will send` followed by
    `an e-mail with reset instructions if an account matches.` on the next desktop line.
    Input-to-submit and prompt-to-label gaps both measure32px. **Send reset link** stays disabled
    until the identifier has a valid username or e-mail format, and while submitting. A submit-time
    format guard also blocks programmatic invalid submissions. Trim surrounding identity whitespace
    before sending. Username checks allow normalized Unicode letters/digits and marks with the API's
    separator/length bounds; e-mail checks retain dot-atom/IDNA support. These are syntax checks,
    not account-existence checks: valid unknown identifiers still receive the same generic
    accepted-request confirmation. Accepted requests show **Check your inbox** with the text **If an
    account matches your details, a reset link is on its way.** beside a compact circled checkmark,
    on one line where space permits, and **Back to sign-in**.
13. All reset forms use **Secure your account**, one-line **Reset password**, and **Enter a new
    password for user @username.** with the actual username. A live email reset capability
    authorizes a non-consuming username-only lookup; invalid, expired, revoked, used or disabled
    links disclose no identity. New password, Confirm password, configured-minimum placeholder,
    label-row errors and actions are shared. Confirm-input-to-submit and prompt-to-label gaps both
    measure32px.

### Validation

- Cookie-authenticated mutations require the session's CSRF token.
- Bearer-authenticated mutations do not require CSRF.
- Reset tokens must be valid, unused, and unexpired.
- Signup and reset tokens are consumed atomically and cannot succeed twice.
- All reset forms, including authenticated owner/admin and email links for either role, share the
  login heading's responsive font size with Forgot-password and inbox confirmation. Use one shared
  rule, not per-flow font overrides; headings fit on one line at desktop and narrow mobile widths.
  They also share live policy/confirmation checks. Empty fields are unmarked and keep Reset
  disabled. Non-empty policy-invalid New password and non-empty mismatching confirmation get inward
  red borders immediately, even while focused. Both valid matching entries enable Reset, except
  while submitting. One policy helper gates field styling and submission; existing backend
  maximum/Unicode/NUL bounds apply.

### Failure cases

- Invalid signin returns a generic error that does not reveal whether the account exists.
- Correct owner credentials for a disabled account return the fixed account-disabled problem and
  display **Your account has been disabled.** below the login fields. Wrong credentials remain
  generic; no session is created in either case.
- Shared form-error summaries use heading **Well, this is a dead end... 🙁**. Generic sign-in
  feedback is **Sign-in failed. Check your details and try again.**; registration uses **Create
  account failed. Review the fields and try again.**; recovery uses **Your recovery request could
  not be completed. Please try again.**; reset uses **Your password could not be reset. Review the
  fields and try again.**. Preferences uses **Choose one of the available page sizes.** and **Choose
  how many date ranges to remember (1-5).** for its corresponding validation failures.
- Expired sessions require signin again.
- SMTP failure reports a safe error without revealing account existence or SMTP details.

### Acceptance criteria

- Given valid credentials, when the user signs in, then cookie and bearer authentication can access
  the same permitted resources.
- Given a cookie session without a CSRF header, when a mutation is attempted, then the API returns a
  forbidden Problem Details response.
- Given a completed password reset, when an old session is used, then access is denied.

## Feature: Manage Personal Preferences

### User story

As a user, I want display preferences to persist so that the product matches how I read workout
data.

### Behavior

1. The Preferences dialog allows changing full display name, theme, units, default time zone, date
   format, first weekday, clock format, workout columns, and table rows per page. The row preference
   applies to Summary, Road Coverage, Stats report tables and their detail dialogs, and Data Sync
   Task history and administrator tables. This choice is browser-local, shared across same-origin
   tabs and owner/admin views, not account-level. Choices are 10, 25, 50, 75 and 100 within the API
   ceiling. Without a valid local override, use the configured new-account table default exposed as
   `defaultTableRowsPerPage` in `/api/config`, sourced from Helm
   `users.defaultPreferences.tableRowsPerPage`; the chart default remains 25. Show only the five
   numeric choices, without a Browser default option. Do not persist the implicit default on mount
   or an unrelated save. Account DTOs and database preference tables have no page-size field;
   logout/account switching/resize retain an explicit browser choice. Other Display settings remain
   account-specific. Fixed-frame tables normally reserve at most 10 visible rows for preference 10,
   otherwise at most 25, while retrieving the full page. Summary's short-screen exception below may
   reserve the full preference instead and let the page scroll.
2. Dark theme is the default; light theme is available.
3. Imperial units, Monday week start, and 12-hour time are defaults. A combined date/time display
   joins the preference-formatted date and time with exactly `, `. Normalize the browser's date/time
   join only; retain date order, 12/24-hour clock, precision, time-zone conversion and weekday/zone
   badges. Date-only and time-only displays are unchanged.
4. The last-used date-range preference is restored on a later session.
5. Username and email are visible but immutable.
6. **Custom date ranges** sets the per-account recent-range limit to 1, 2, 3, 4, or 5 (new-user
   chart default5, configurable through `users.defaultPreferences.customDateRanges`). Existing saved
   limits remain unchanged. Applying a custom range moves it to the front of a persistent unique MRU
   list; shortening the list discards its oldest entries. Shortcuts do not enter the list.
7. Summary, Map and Stats show those ranges immediately below **Custom...**, without another
   divider, formatted like **Jan 1, 2022 to Nov 1, 2026**. Selecting the already applied range does
   nothing. For any explicit range, only **Custom...** carries the checkmark and remains available
   for editing.
8. Focus outlines follow keyboard navigation (Tab/Shift+Tab and navigation keys), not pointer clicks
   or text editing after a pointer click. Preferences uses accessible styled selects with the list
   aligned to the control's left and top edges and the same width; long lists scroll within the
   available viewport. Form submission, time zone ordering and keyboard selection retain their
   existing behavior.
9. Summary, Map and Stats date menus and the Map base-map menu match their trigger's width, align to
   its left edge, and open 12px below it. Lists scroll within available space rather than shifting
   the requested anchor.
10. Preferences reuses standard compact-dialog spacing around its header, scrolling body and
    Cancel/Save footer, including the action gap. Its header contains the title and close control
    without the explanatory subheading. Header/actions remain fixed while only the body scrolls;
    Save/Cancel and content-focus return retain their existing behavior.
11. Newly registered personal accounts use `users.defaultPreferences.workoutColumns`, selecting
    **Date, Type, Duration, Distance** by default. Pace, Calories, Heart rate and Elevation gain are
    allowed but not selected by default. Registration explicitly seeds all configured preferences;
    browser initialization preserves them. Existing saved selections are not backfilled or reset.
    `api.pageSizeMaximum` remains an API ceiling, distinct from
    `users.defaultPreferences.tableRowsPerPage`.
12. The administrator uses the shared header profile menu without Data Sources. It includes Reset
    password directly after Preferences, opening a protected two-field form without email.
    Successful reset revokes prior administrator sessions/reset links and atomically issues a fresh
    session, keeping the caller signed in. Both success and Back return to the originating admin
    page; direct form links fall back to Application settings. Secret/owner sessions stay unchanged.
    Its Preferences dialog contains the same Profile fields and six common Display settings (theme,
    units, time zone, clock/date formats and rows/page), omitting owner-only fields and Diagnostics.
    Store account-specific fields independently from owner preferences; rows/page uses the same
    browser-local choice. Only full name is editable in Profile, with username admin and
    bootstrap-populated email read-only. The theme shortcut saves through the administrator
    preference endpoint.
13. Both roles share About Workouts Explorer. The footer is **Version <version> | <build date>**,
    sourced from VERSION and the UI build timestamp, formatted in the identity's date order/time
    zone. Build metadata is fixed for that artifact, not the current browser date.
12. **Date format** offers **mm/dd/yyyy** (default), **dd/mm/yyyy** and **yyyy/mm/dd**,
    independently of the clock format/time zone. The application currently uses English
    month/weekday names only. Written dates follow the same ordering: **Oct 5, 2026**, **5 Oct
    2026**, **2026 Oct 5**. Month/year formats likewise become **October 2026** or **2026 October**.
    Numeric displays retain their selected ordering without zero-padding month/day, including
    date-entry values: **7/4/2026**, **4/7/2026**, **2026/7/4**. Format-choice names/placeholders
    remain mm/dd/yyyy, dd/mm/yyyy and yyyy/mm/dd; canonical ISO values remain padded. Shared pure
    date helpers and bounded formatter caches own ordering, not per-component string concatenation
    or ambient browser locale. Calendar dates remain calendar dates without time-zone shifting;
    timestamp dates use their own actual zone and preserve DST, recorded offsets and selected clock
    precision. ISO API, database, sorting, filtering and route-selection values remain unchanged.
13. Display settings use these two-column rows, stacking naturally on narrow screens: **Theme |
    Units**, **Time zone | Clock format**, **Date format | First weekday**, **Custom date ranges |
    Table rows per page**. Saving applies the preference to retained views and persists it across
    login/reload. Rows/page persists in browser storage while the other settings use their existing
    account endpoints. No schema migration is introduced for this presentation preference.
14. Owner Display settings place **Prefer map labels in English** directly below Workout columns,
    without subtext. It uses the standard half-width frame, like other dropdown and text fields in
    the Preferences dialog, stacking to full width on narrow screens. Save persists this choice
    across sessions. `users.defaultPreferences.preferEnglishMapLabels` defaults to `false` and seeds
    new registrations only. Checked prefers available English names with native fallback; unchecked
    reverses that order. Apply it to provider map labels, Coverage hover information and
    road/path/park/place table labels. When both names differ, table help exposes the other
    language. Availability comes from each provider/imported dataset; do not invent a translation or
    assume provider tiles and imported OSM contain identical names. Language changes affect
    presentation and name ordering, never identity, visit counts or matching.

### Validation

- Default time zone must be an IANA time zone name.
- Page size cannot exceed the operator-configured maximum.
- Theme, units, date format, week start, and clock format accept documented enum values only.

### Failure cases

- Invalid preferences are rejected without changing existing values.
- A stale or unsupported workout column is ignored safely when rendering and reported by validation
  when saved.

### Acceptance criteria

- Given a dark-theme preference, when the user signs in later, then dark theme is restored before
  the primary view renders.
- Given a changed full name, when the profile is requested, then the new name is returned while
  username and email are unchanged.

## Feature: Manage Invitations

### User story

As an administrator, I want to review, resend, and revoke invitations so that account creation
remains controlled.

### Behavior

1. The administrator can list pending, accepted, expired, and revoked invitations without seeing
   token values.
2. Resending revokes the prior token and sends a newly expiring token to the same email.
3. Revoking an invitation prevents its token from being accepted.
4. Invitation actions retain a sanitized administrator audit.

### Validation

- Only administrators can list, resend, or revoke invitations.
- Accepted and revoked invitations cannot be resent as though still pending.

### Failure cases

- SMTP failure leaves the newly issued invitation retryable and reports a safe administrative error.
- Concurrent acceptance and revocation resolve atomically so only one outcome succeeds.

### Acceptance criteria

- Given a pending invitation, when it is resent, then the old token fails and the new token can be
  accepted.
- Given a revoked invitation, when its signup link is used, then signup is rejected.

## Feature: Delete A User Account

### User story

As an administrator, I want to delete an account without gaining access to its private data.

### Behavior

1. Accepting deletion immediately disables signin, revokes sessions, and prevents new scheduled or
   manual work.
2. All queued account jobs are canceled and running jobs receive cooperative cancellation.
3. Purge waits until account jobs are terminal or their abandoned leases are recovered, then clears
   job-scoped source snapshots and staged files.
4. Only after the account is quiescent does the server capture and purge the owned private-data
   scope.
5. The purge removes sources and credentials, workouts, routes, provenance, coverage, preferences,
   notifications, private tile state, and owner-visible job diagnostics.
6. Administrator-visible progress contains counts and lifecycle state but no workout, route,
   source-config, or user-log details.
7. Failed cancellation or purge remains retryable and never re-enables the account.
8. A minimal sanitized audit records who requested deletion, when, and its final outcome.
9. Backup and WAL removal follows infrastructure retention and is not immediate physical erasure.
10. Users immediately shows accepted deletions as yellow **Deleting**. Active periodic polling
    accelerates to at most 10 seconds while pending, preserving table rows in place; completion
    removes only the deleted user from the list.
11. Delete all historical owner jobs/logs/events, source tombstones/inventories,
    raw/derived/tile/LOD route data, matching/display/diagnostic/retry/outbox state, private
    report/map capabilities, preferences/notifications/schedules, and
    identity/session/reset/invitation state. Release username/email and create new principal/account
    UUIDs on re-registration. Old suppression/checksum state must not prevent fresh imports under
    the new account.
12. Completion retains only an admin-owned task and sanitized audit with opaque old IDs, counts,
    requester and timestamps. Detach obsolete foreign-key references; retain no private
    workout/source/job detail. API instances retain no identity- keyed avatar memory cache. Existing
    owner browser/session caches follow the established confirmed-expiry/identity-change clearing
    protocol.
13. Source exports on operator server paths/iCloud and shared public OSM data are not account-owned
    application storage and are not deleted. Account deletion is not source deletion or workout
    deletion: historical tombstones are purged too.
14. A checked schema inventory and bounded durable batches make progress monotonic; interruption
    rolls back only its current batch and resumes without recreating deleted data. FK enforcement
    stays enabled. API mutations admitted just before revocation serialize against lifecycle state
    so they cannot recreate purge data.
15. Worker execution/staging receipts block purge independently of job terminal status. Clean
    Close/scavenging or verified disposal of the exact per-pod emptyDir is required; a live pod,
    denied metadata request or cleanup error is not cleanup evidence. The worker has namespace
    get-pods only, no pod mutation or Secret access. Progress reports only safe retry-needed codes.
16. The inventory includes per-source schedules and Coverage language contexts/entities. Unexpected
    account-scoped tables stop purge before a batch. Announcement memberships and per-user delivery
    receipts cascade with principal removal; shared announcements are retained and their read APIs
    remain valid, even when the last specific recipient disappears.

### Validation

- Only administrators can request account deletion.
- Repeating a request for a deleted or unknown user returns not found.

### Failure cases

- A partial purge leaves the account disabled and creates an admin-owned failure job with redacted
  diagnostics.
- Worker interruption resumes from durable purge state without restoring private reads.
- Purge does not begin while an account job can still commit private data.

### Acceptance criteria

- Given an active user session, when account deletion is accepted, then the next authenticated
  request is denied.
- Given active ingest, when account deletion is accepted, then ingest is canceled and drained before
  purge targets are captured.
- Given a purge in progress, when the administrator reviews it, then no private workout or source
  details are returned.
- Given purge failure, when the job is retried, then remaining targets are removed without
  recreating completed data.

## Feature: Configure A Data Source Through The API

### User story

As a data owner, I want to configure source adapters through the app or REST API so that my archived
workouts can be synchronized.

### Behavior

1. The owner creates a source with a unique display name, immutable type, `autoSyncEnabled`, and
   adapter-specific `config`.
2. Supported types are `health-auto-export-local` for server-mounted archives and
   `health-auto-export-icloud` for iCloud Drive. Both use the discriminated API configuration union.
3. OpenAPI selects and validates the correct config schema from `type`.
4. Creation or a canonical config change encrypts the complete adapter config, sets
   `checking-connection`, and enqueues a high-priority connection check. Metadata-only or
   identical-config updates do not enqueue another check unless the owner explicitly requests
   `checkConnection=true`; that request increments generation and snapshots a fresh check even for
   unchanged configuration.
5. A successful check sets `connected`.
6. A failed check sets `connection-failed` and creates an error notification.
7. A failed source cannot be selected for ingest until its config passes a later check.
8. Partial updates retain omitted settings and write-only secrets.
9. Required secret values cannot be cleared with `null` or an empty string.
10. iCloud setup is external and owner-operated; the product never imports a host rclone config
    automatically or asks for 2FA in-app. Source configuration is also available through **Data
    Sources** below **Preferences** in the owner profile menu. It uses the same private APIs and
    retains owner-only source access.
11. Expired iCloud runs use the safe message **iCloud access expired. Run
    `rclone config reconnect remote:`, then update source credentials.** Render the command as
    inline code in run/source detail. The same reconnect command appears in source-expiry
    notification guidance; authentication remains external and no provider details or stored
    credentials are exposed.

### Owner Data Sources Dialog

- Title **Data Sources**; reuse Preferences' compact insets, fixed header/actions and independently
  scrolling body, but opt into content-sized height: the table- only view is compact, Add/Edit fits
  visible fields, and only viewport overflow scrolls. This exception does not change standard dialog
  sizing. The **Sources** section reuses the admin Users/Workout log table, sorting, ellipsis menu
  and empty-state typography, without pagination. Columns are **Name**, **Type**, **Auto Sync**,
  **Status** and row actions. Status labels are **Connecting**, **Connected** and **Connection
  failed**; API status values are unchanged. Empty copy is **No data sources to display.**.
- The desktop Data Sources width is the shared settings-panel width plus1rem; keep viewport bounds
  on narrow screens. Allocate that extra rem entirely to **Status**, preserving Name, Type, Auto
  Sync and row-action widths. Status must accommodate **Connection failed** without spilling into
  the action cell.
- **Add a source** appears opposite Sources. Row actions are **Edit source**, then a divider and red
  **Delete source**. Deletion names the selected source in a compact confirmation; failed deletion
  retains the row. Imported workouts remain. Its prompt is **Delete <source-name>? Its connection
  credentials will be deleted and its active sync jobs canceled. Imported workouts will be
  retained.**. A transparent second-level backdrop avoids dimming the base content twice.
- The editor is initially hidden. Add/Edit reveals **New source / Edit source**. Type choices, in
  order, are **Health Auto Export — iCloud Drive** and **Health Auto Export — Server Path**, using
  the shared Preferences select. Type is locked once persisted. Default names are **Health Auto
  Export iCloud Drive** and **Health Auto Export Server Path**; changing type updates an untouched
  default name, while retaining a custom name. Cancel clears and hides the editor.
- Name is limited to 200 characters. Path is full-width in New/Edit for both types, limited to 250
  and fixed-width. Server Path styled help is exactly two lines: **Path in ingest worker container
  containing** and **HealthAutoExport-YYYY-MM-DD.json files**. iCloud help also explains that an
  empty Path selects the Drive root. Path is required for Server Path in both New and Edit; iCloud
  Path is optional.
- iCloud additionally has write-only **Apple ID** (320), masked **Password** (4096), **Cookies**
  (4000), **Trust token** (250). All entered configuration values, including masked Password, use
  fixed-width text at the existing size. Styled input help identifies `apple_id`, `password`,
  `cookies` or `trust_token` from `rclone config show`. No native title tooltip or in-app Apple
  authentication is introduced.
- Keep Save disabled until Name and all type-specific required fields have input. A new iCloud
  source requires Apple ID, Password, Cookies and Trust token, but not Path. Treat whitespace-only
  required values as missing. Existing iCloud credentials can stay blank to retain saved values;
  omit them from PATCH. A persisted identity retained after a failed connection check follows those
  same edit/retry rules. Server Path always requires a nonblank Path. Recheck the requirements on
  submit before any create/update or connection-job request.
- On iCloud forms, Path spans the form; Apple ID and Password share the next row; Cookies is a
  full-width three-visible-line textarea; Trust token is a full-width single-line input. Existing
  field help belongs to a small muted circled question mark beside each label, reusing Automated
  sync's `InfoTip`. Its help cursor and shared 750ms hover delay reveal a portaled tooltip centered
  above the pointer during mouse hover. Touch, keyboard and pinned help outside hover use the
  question button's center with the same gap, following any subsequent field/dialog movement;
  hovering/focusing the input itself does not reveal help. Keep the field linked to its description
  and retain keyboard access, click-to-pin, and dismissal. Escape dismisses active help before
  closing the editor. Never use native `title` attributes. The last visible fields and footer
  actions have equal standard spacing above/below the divider, without a blank reserved area.
- Editing leaves every write-only input empty with dimmed placeholder exactly **existing value
  retained unless provided**. Only placeholder glyphs use scoped proportional italic text; entered
  values stay normal fixed-width at unchanged size. Omit empty credential fields from PATCH,
  preserving their encrypted values and optional client identity. Do not return stored credentials
  or copy drafts into persistent storage, query-cache mutation variables, diagnostics or raw error
  output.
- A divider precedes Cancel/Save. Save waits in the dialog for the saved source generation's
  connection result, with a 30-second UI deadline and pending guards. Success hides/clears the
  editor and refreshes Sources/Data Sync. Failure retains the editor with a small **Connection check
  failed** frame and safe actionable copy. A newer generation cannot satisfy an older Save. A
  persisted new source keeps its identity for retries, using PATCH rather than duplicate POST.
- The existing API persists submitted configuration before asynchronous checking; a failed check
  retains that configuration and blocks ingest. Cancel discards the editor, not an already accepted
  server mutation. Submitted write-only values are cleared after acknowledgement. New UI-created
  sources default to Auto Sync disabled; edits load the stored flag. The last field, below Path or
  Trust token, is **Enable automated sync (<configured interval in words>)**. Its highlighted border
  also contains **Time of day** to the right on the same desktop row. Reuse shared styled selects
  for hours and minutes, plus AM/PM only for the owner's 12-hour clock preference; 24-hour mode
  offers hours 00-23. Keep the time visible, disabled and muted when automated sync is unchecked or
  the interval is not a whole number of days. It maps to the source's `autoSyncTime` as HH:mm,
  interpreted in the owner's preferred time zone, independently for each source. The checkbox maps
  directly to `autoSyncEnabled` on POST/PATCH and retains the chosen value while changing new-source
  type or retrying. No source-type mutation is exposed.
- Source help labels keep the same label-to-input gap as Type and Name. The daily sync frame uses
  equal padding above, below and to the right of the time selects. Hours, minutes and AM/PM panels
  use compact single-line items without selection checkmarks; selection remains indicated by the
  trigger value and ARIA state. Disabled time selects keep their resting border on hover, both when
  Auto Sync is unchecked and while Save is busy checking the source connection.
- The source editor keeps its action labeled **Save** during saving and connection checking. Disable
  it while busy to prevent repeat submissions; show connection progress through the source Status in
  the table.
- Rclone credential inputs have source-specific names, form-level autocomplete suppression,
  Password's `new-password` hint, and password-manager ignore hints for Apple ID/Password. These are
  browser hints, not a guarantee against a browser extension that overrides them. No hidden decoys
  or read-only/focus tricks are used.
- Checks use an independent serial worker lane and sibling private staging root, so an active ingest
  does not occupy the check executor. Worker operations have a 25-second deadline and ordinary
  fenced completion/snapshot cleanup. API work remains authorization/schema validation and
  enqueueing; no remote I/O runs in an HTTP handler. The browser polls the accepted source
  generation for its result.

### iCloud Contract

`health-auto-export-icloud` accepts only a typed, closed version-1 configuration: required
`version`, `path`, `appleId`, `password`, `cookies` and `trustToken`, with optional non-secret
`clientId`. Apple ID and all credentials are write-only; responses return only `version`, `path` and
optional `clientId`, with no masked secret placeholders. Password is rclone-obscured, not encrypted
by obscuring; cookies are the complete ready-session string, not selected cookie names. The worker
fixes native backend/service to `iclouddrive`/`drive`. `description`, `_auth_session`, remote
aliases and arbitrary flags are unsupported.

PATCH retains omitted credentials and rejects null/empty required values. `clientId` alone permits
an empty string to restore native identity. Non-secret canonical config changes also require a new
asynchronous check. Native 1.75.2 requires a trust token; the application additionally requires
cookies from completed external authentication. Exact limits and private owner setup are in
[iCloud Source Setup](icloud-source-setup.md).

The adapter uses the same account-scoped job, retry, cancellation and Coverage handoff contracts as
server-path imports. Credential expiry requires an external reconnect followed by an owner source
update and successful connection check.

### Validation

- Display names are case-insensitively unique within the account.
- `type` cannot change after creation.
- Local paths must be beneath an operator-approved root.
- Unknown config fields are rejected.
- Secrets never appear in source responses.

### Failure cases

- Invalid schema rejects the request synchronously.
- Connection failure preserves the submitted configuration but blocks ingest.
- A deleted or foreign source ID returns not found.

### Acceptance criteria

- Given valid local-source configuration, when the connection check succeeds, then the source
  becomes connected.
- Given an iCloud source with invalid credentials, when checking finishes, then the owner sees a
  connection-failed banner without credential details.
- Given a PATCH omitting a password, when the update succeeds, then the existing encrypted password
  remains in effect.

## Feature: Delete A Data Source

### User story

As a data owner, I want to delete an obsolete source without losing workouts already imported from
it.

### Behavior

1. Deletion immediately removes the source from source APIs and sync selection.
2. The current encrypted configuration and credentials are cleared.
3. Active and queued ingest children using the source are canceled.
4. Running jobs remove staged files and clear job-scoped config snapshots at a safe cancellation
   boundary.
5. Other source children in a parent ingest may continue.
6. Imported workouts remain visible with sanitized historical source provenance.
7. A minimal internal tombstone preserves referential integrity.
8. Deletion is a soft tombstone (`deleted_at`), not a NULL workout source. With the adoption
   contract requiring 26, only the live-to-deleted transition increments the account's workout
   ownership epoch; retained provider-backed workouts become eligible for another source to adopt.
9. Deletion does not immediately sync another source. Adoption waits for the next auto-sync or a new
   manual job; an already frozen ingest manifest is not reopened.

### Validation

- Only the owning data user may delete the source.
- Repeating deletion for the same ID returns not found.

### Failure cases

- Cleanup failure creates an error notification and retryable job without restoring the source.

### Acceptance criteria

- Given a running ingest using a source, when that source is deleted, then its child job is canceled
  and no later file is processed from it.
- Given workouts imported by a deleted source, when Summary is queried, then those workouts remain
  available.
- Given a deleted source ID, when its CRUD endpoint is requested, then the API returns 404.

## Feature: Run Scheduled Data Sync

### User story

As a data owner, I want new workout exports imported automatically without daily interaction.

### Behavior

1. `worker.autoSyncInterval` is authoritative for every enabled source. Whole-day intervals use the
   selected wall-clock time and the owner's preferred time zone, repeating every N local calendar
   days. Other intervals repeat from the source Save anchor, with the first run one interval later.
   The panel and source editor use the same interval formatter. An account scheduler lease selects
   only connected, auto-sync-enabled sources whose individual timers are due; simultaneous due
   sources can share one parent. Data Sync's Next run is the earliest upcoming enabled-source time.
2. Each selected source runs as a child job.
3. Incremental discovery processes new or changed files and, with the contract requiring 26,
   previously ownership-blocked files whose captured epoch is stale.
4. A day without an export is a successful no-data result.
5. A source becomes stale after the configured number of calendar days without a newly discovered
   export, default three.
6. Staleness is a warning that may also mean the user did not work out; it is not an ingest-job
   failure. The Automated sync Stale badge uses a filled dark-orange background and white text in
   both themes, retaining its existing compact dimensions.
7. A newly discovered export clears the stale condition and its reminder.
8. Dismissing an unresolved stale warning follows reminder behavior.
9. Scheduled success remains silent.
10. Partial or complete failure creates a warning or error notification.
11. Every source Save resets its persisted schedule anchor, even if its values are unchanged.
    Sub-day/non-whole-day schedules keep the elapsed-time grid anchored to that Save; completion
    time and UI polling do not cause drift or replay all missed ticks. Whole-day scheduling advances
    by N local calendar days. On a spring-forward gap, the requested time shifts forward by the gap.
    On a repeated fall-back time, use the standard-time occurrence once. Time-zone edits preserve
    the selected clock and recompute whole-day schedules without shifting elapsed-time schedules.
    Changes to the configured interval recompute future times from the saved anchor. `1d` through
    `7d` Helm values normalize to hours for the worker.
12. iCloud performs one application metadata discovery per sync. A successful object with unchanged
    remote ID, size and modification time skips without download unless its ownership-blocked epoch
    is stale. Same-metadata content overwrites remain undetectable absent forced reprocessing;
    native operations may make additional listings/HTTP requests.
13. Successful checksums remain valid for all-blocked and mixed files. Any `skipped_live_owner`
    event marks the file with the epoch captured before ownership decisions. Same-epoch sync skips
    it; the next fresh incremental job after source deletion rereads it even with identical
    metadata/bytes. Adoption and cookie/auth generation changes do not advance this epoch.
14. Automated sync's circled question-mark help uses the shared delayed, cursor-centered portal.
    Touch/keyboard and pinned placement outside mouse hover use the button center, not its top edge,
    and follow anchor movement without depending on scroll/resize events. Preserve click-to-pin and
    keyboard access. Stale after help contains exactly two explicit lines: **Show a warning after
    this period if no new** and **workouts have been imported by auto-sync**, without changing its
    wording.

### Validation

- Disconnected, checking, failed, deleted, or auto-sync-disabled sources are not scheduled.
- Equivalent queued or running jobs are reused rather than duplicated.

### Failure cases

- One failed source does not block other source children.
- Authentication expiry reports a source error and does not leak rclone output or credentials.
- Worker interruption leaves a retryable job and recoverable file state.
- Known expired trust, failed authentication or explicit missing PCS approval during iCloud ingest
  sets `connection-failed`, notifies the owner and blocks later ingest. Transient upstream ingest
  errors fail the job but leave a connected source connected; transient explicit-check failures
  still follow the failed-check contract. Reauthentication is external, followed by a private owner
  PATCH and successful check.
- Automated sync shows each source's Latest export date and Stale badge without repeating the date
  in a trailing warning sentence. The source-specific freshness notice remains above the content.
  Its fields use two rows: **Last successful sync | Latest file import**, then **Last sync started |
  Latest export date**. Latest file import is the recorded successful import of the most recently
  discovered new file, which supplies the existing staleness baseline; re-importing an existing
  filename does not advance that baseline. Display timestamps using the owner's timezone, date order
  and clock preference. Latest export date remains the greatest filename-derived calendar date, with
  no invented time or substitution of provider modification/workout timestamps. A new historical
  backfill can advance import time without moving that export date backward. Keep all four fields
  present and use **Never** for missing values; do not infer a stale badge client-side from the
  export date. The **No new export has been discovered ... since ...** notice uses the discovery
  timestamp shown by Latest file import, formatted as a date in the owner's timezone. It never
  substitutes the filename-derived Latest export date; a missing discovery timestamp uses the
  undated notice.

### Acceptance criteria

- Given two sources with different daily times, when one is due, then only that source is included
  and the other's timer is unchanged. Sources due together can share one parent with their own
  children.
- Given no new file, when incremental sync completes, then the child succeeds with zero imported
  workouts.
- Given a terminal ingest with a failed child and at least one created or updated workout, then its
  status is partially-succeeded; successful reads, skips and unchanged workouts alone do not qualify
  under migration 029.

## Feature: Run Manual Sync

### User story

As a data owner, I want to synchronize selected sources and historical periods on demand.

### Client Entry Points

- With no Connected sources, show **Configure a data source or upload files directly.** in a
  standard green-framed notice. **data source** is an orange pointer-cursor action opening the same
  Data Sources dialog as the profile menu. Omit Sources and Scope headings/options in this state.
  The Data Sources table's empty state reads **No data sources configured.** The frame uses standard
  panel spacing above/below it. If scratch storage is disabled, omit upload wording and controls.
- With zero configured sources and side-by-side operational panels, Manual and Automated sync have
  equal widths and aligned bottom edges at compact content height. Upload files has the same
  standard bottom inset as the gap above it; empty Automated metadata must not reserve a trailing
  gap for absent freshness records. Stacked panels retain natural heights. Once sources exist,
  retain the established width/balancing rules.
- With Connected sources, show the existing source/scope controls and use shared `ComboButton` for
  **Start sync** plus alternate **Upload files**. Invalid bounded dates may disable Start sync while
  leaving file selection available. Without Connected sources, Upload files is the sole action.
- Native multiple-file selection uses `accept=".json"`, then validates every filename against the
  exact provider pattern and calendar date before any server work. Invalid mixed selections show
  **One or more upload files do not have a recognized filename pattern.**; empty selection is inert.
  The one-time **Upload workout data** dialog transfers files with the captured Performance
  preference (default two, choices 1-5), progress and safe per-file failure help. Done follows
  terminal transfer receipts; Cancel dismisses only after server acknowledgement. No X, Escape or
  backdrop dismissal abandons active work. Durable acceptance is separate from processing success.
- Accepted files are reprocessed independently of source incremental/bounded options, preserving
  workout identity and configured ownership. Manual upload tasks expose processing results and
  diagnostics; retry requires selecting the files again. Worker-owned cleanup removes processed
  files and abandoned inputs under the [workout-file upload contract](workout-file-uploads.md).
- ComboButton has a default label/value and immediate alternate label/value actions. Keep the fixed
  chevron width, single-line default label, standard horizontal padding and independent hover
  highlighting. The menu uses the existing 8px control gap and aligns its right edge to the chevron.
  Prefer combo width when it fits all labels; otherwise extend to a left neighboring button when
  that fits; otherwise use the intrinsic single-line content width plus standard padding.
- Empty Task history says **No tasks have been run.** with both filters at All, or **No tasks match
  your filters.** when Operation or Status is filtered.

### Behavior

1. Manual sync is available in the Data Sync tab.
2. When Connected sources exist, the panel lists current sources and disables disconnected choices.
3. On initial load, select the sole Connected source, regardless of source type or automated-sync
   setting. If zero or multiple sources are Connected, leave all sources unselected. Apply this
   default once; subsequent refreshes preserve the user's selection. Disconnected sources cannot be
   selected.
4. New data only is the default mode.
5. Specific date range requires inclusive start and end dates. Start sync remains disabled until
   both required dates are non-empty, valid calendar dates and the end date is on or after the start
   date. Revalidate while typing, after calendar selection/clearing and after paired-date
   completion; New data only does not require dates. Submission retains the same validation checks
   even if the disabled-button interaction is bypassed. Source subtext separates its type and
   connection status with **|** and uses **Automated sync** when enabled. Scope descriptions read
   **Import data not previously processed** and **Import data in inclusive date range**, without
   ending periods.
6. New-data mode discovers new or changed files and stale ownership-blocked files under the contract
   requiring 26.
7. New bounded runs default to the incremental metadata-skip policy within the inclusive export-file
   date range. Unchanged successful files skip unless ownership-blocked evidence is stale.
8. The request creates one parent job and one child per selected source.
9. Exact equivalent active work returns the existing job.
10. Manual completion creates an info, warning, or error notification according to outcome.
11. Only in Specific date range mode, an unchecked-by-default **Reprocess all files in this date
    range** checkbox appears below the Start date and End date inputs and above **Start sync**.
    Hovering the checkbox or label, or focusing the checkbox, shows this exact three-line tooltip.
    New data only mode hides the option and omits its API field.

    ```text
    Download and process every eligible file in this
    date range, including previously successful files
    (this may be slow and transfer substantial data)
    ```

12. `IngestCreate.reprocessAllFiles` is an optional boolean allowed only with both valid ordered
    dates, even when `false`. Omission on a new bounded request means `false`; new bounded
    parent/child parameters persist the explicit boolean. Existing bounded jobs with an absent flag
    retain force semantics without history rewrites or another contract marker.
13. Explicit `true` requests the former all-eligible-files behavior for a fresh run, without
    bypassing date bounds, ownership, workout deduplication or route identity, and without
    guaranteeing forced Coverage. Retry always skips valid same-metadata successes on its own
    source-child ancestor path regardless of initial force; non-forced retry may additionally use
    valid source inventory. Frozen same-job actions and terminal checkpoints remain unchanged. See
    [Ingest Reprocessing](ingest-reprocessing.md) for receipts, legacy proof and v2 coalescing.
14. Manual sync source frames share one aligned column and one common width. At tablet/desktop
    widths, retain the existing half-width Scope-frame size as their minimum and grow only enough to
    fit the widest source type/status subtext on one line. Long display names and supplementary
    failure messages wrap within that width rather than widening every frame. Bound the column to
    the available panel width; the compact layout retains full-width frames. Scope radio frames keep
    their existing sizing.
15. With exactly one source and New data only selected, the side-by-side Manual and Automated panels
    have equal intrinsic height. Put balancing space above Start sync and retain its normal bottom
    inset. Explicit shared typography normalizes Safari/Chromium line boxes; use block-level flex
    schedule labels to avoid inline-baseline differences. Date-range and multi-source layouts keep
    independent sizing, with no fixed panel height or browser-specific spacer.

### Validation

- At least one connected source must be selected.
- Start and end dates must both be omitted or both supplied.
- Start date cannot follow end date.
- Supplying `reprocessAllFiles` without both valid dates is invalid, including `false`; `null` and
  non-booleans are invalid.

### Failure cases

- A connection-failed source cannot be submitted.
- A source deleted after submission cancels only its affected child.
- Partial completion reports successful and failed sources separately.

### Acceptance criteria

- Given no dates, when a new Manual Sync is submitted, then new, changed or stale ownership-blocked
  files are processed; an equivalent active job retains its frozen manifest.
- Given an explicit range with the option unchecked or the API flag omitted, then unchanged
  successful files skip without download, subject to current ownership evidence.
- Given the option checked, when a new bounded run is submitted, then every eligible file in that
  range is processed, including prior successes; its retry skips valid unchanged successes from its
  own ancestor path.
- Given a forced retry with failed, unreached or changed files lacking valid ancestor success, then
  those files process even if unrelated older successful inventory exists.
- Given a non-forced retry, then valid unchanged global source inventory may still skip files
  intentionally skipped by the original run; retries are not chain-only downloads.
- Given an equivalent active request, when submitted again, then the existing parent job ID is
  returned.

## Feature: Process Source Files Safely

### User story

As an operator, I want ingest to use bounded temporary storage so that historical imports cannot
exhaust a worker volume.

### Behavior

1. Discovery records candidate metadata without downloading all files.
2. Each available processing slot handles one file through download, parse, commit, and cleanup.
3. Remote files/configs are staged in a private random job directory beneath
   `WORKER_STAGING_ROOT/private`, scoped to that job/source and never shared across independent
   worker processes.
4. A slot removes its staged file on success, failure, or cancellation before claiming another. A
   local attempt's private-directory cleanup failure blocks its terminal writes and that worker's
   new claims/readiness until cleanup is confirmed; retries are bounded.
5. Worker startup removes abandoned staging files.
6. File concurrency is limited per account, per worker, and globally.
7. Defaults are two files per account, two per worker, and four globally.
8. Connection checks and deletion jobs bypass ingest-file concurrency.
9. Same-job candidate actions and metadata are frozen for recovery. Terminal file checkpoints never
   reopen; restored committed events/counters do not count adoptions or live-owner skips twice.
10. After file processing and transport cleanup, publish its ingest counters before draining
    post-file Coverage work. Parent and source progress must not wait for Coverage readiness
    lookups. Recovered files still drain their durable Coverage obligations without counting their
    outcomes twice.

### Validation

- Filenames cannot escape the staging directory.
- Source files larger than an operator limit are rejected safely if such a limit is configured.
- iCloud has hard bounds: 64 MiB per file, 100000 discovery entries, 10000 eligible exports, 32 MiB
  metadata stdout, 60-second metadata operations and five-minute downloads including metadata
  checks. Only flat dated HealthAutoExport JSON files are eligible.
- Invalid JSON fails the file without committing a partial file result.

### Failure cases

- Cleanup failure is recorded safely and leaves recoverable work. The gate/startup scavenging is
  worker/pod-local, not distributed cross-pod cleanup or a lost-volume guarantee. Bounded retries
  cannot guarantee deletion under permission, read-only filesystem or hardware faults; eventual
  pod-volume disposal is a recovery boundary, not a physical-erasure promise.
- Encryption/credential-refresh persistence failure cannot falsely succeed or discard a recoverable
  job snapshot. Refreshed cookies use a generation/lease fence; obsolete refreshes are harmless and
  do not mutate job snapshots.
- A pod interruption leaves the file eligible for startup cleanup and job recovery.
- One malformed workout does not expose raw payload data in logs.

### Acceptance criteria

- Given a range containing thousands of files, when ingest runs, then no worker stages the whole
  range at once.
- Given three source children for one account, when all have files, then no more than two files for
  that account process concurrently by default.

## Feature: Pipeline Committed Routes To Coverage

### Behavior

Committed routes enter Coverage as bounded cohorts while source ingestion continues.

1. With schema/runtime **28**, source workers hand off durable committed work after file and
   transport cleanup releases the file slot, while later files may still ingest. A file remains
   atomic; matching does not run inside its transaction. The runner downloads/processes files
   serially within a source job and performs cleanup before and after the file pipeline.
2. `worker.coverageBatchSize` / `WORKER_COVERAGE_BATCH_SIZE` sets threshold **B**, default **25**,
   valid **1-1000**. During active ingest, each normal parent requires **exactly B new eligible
   matching targets**, globally across regions within the ingest-root/source-sibling scope. Normal
   and adopted obligations share the cohort. Missing maps, current/live/unchanged authoritative
   failed or canceled targets, non-GPS imports and deduplicated obligations do not count. No-GPS
   adoption is acknowledged without a matching job.
3. Private durable prepared metadata saves B and root/source-sibling scope across files/crashes.
   There is **no placeholder Coverage parent** while underfull; full parent and B children seal
   atomically. SQL counts all children, including terminal/superseded ones, against saved capacity.
   Configuration changes do not resize saved cohorts. Readiness precedes enqueue: unavailable normal
   work acknowledges without any matching job, but does not shrink an active-ingest cohort. Mixed
   regions are explicitly allowed; optional `coverage.regionIds` reports the actual child-region
   union, including retries. Existing `regionId`/ `targetGeneration` are representative anchors,
   never complete matching scope. Per-route generation vectors, claim fencing and admission are
   unchanged.
4. Retry parents contain only the preceding attempt's eligible failed/canceled routes, preserve
   their chain and inherited capacity, and never accept fresh routes to fill spare capacity. An
   unchanged normal import cannot reset a failed target's retry budget; a distinct adoption event
   alone supplies force-refresh authority for otherwise identical input.
5. Interruption, source failure or ingest cancellation does not erase committed derived-work
   obligations. A final partial cohort seals **only after the visible ingest root and all source
   siblings are terminal and due preparation is exhausted**, via leased account-reconciliation
   recovery, never active EOF. Failed/canceled roots can legitimately retain committed-data
   obligations without reopening ingest. Active underfull cohorts remain protected; normal metadata
   updates/deduplication cannot revive canceled route targets and retain their cancellation
   footprint. Coverage jobs have their own cancellation lifecycle.
6. Preparation keeps bounded metadata and one route's coordinates at a time, not unbounded
   payloads/metadata in memory. ROI uses one efficient query per route, not per point. A trusted
   fingerprint of **all catalog regions, configuration, boundaries and active heads** must match in
   the same Repeatable Read ROI lookup snapshot and before seal. Mismatch invalidates preparation
   for fresh ROI; it never blesses old readiness by substituting a new generation vector. Separate
   APP/OSM databases do not provide a cross-database latest-state atomicity claim.

### Failure Cases

- Readiness snapshots cover the full canonical raw input, including zero through 250,000 points,
  without truncation. Matching still allows only 50,000 original points: overflow is a typed
  permanent Coverage processing failure, not a failed source import. Stored raw routes remain
  available.
- Only verified typed transient readiness errors durably defer the affected obligation for one hour.
  Permanent, canceled or unknown error branches surface safely rather than being disguised as
  transient success; every joined error branch must qualify for deferral.
- Missing maps acknowledge normal readiness without a matching job; adoption retains a deferred
  refresh. Later map promotion uses ordinary reconciliation.
- Matching policy remains `coverage-production-v1`, with unchanged 500m CPU, 256 MiB memory, two
  lanes, admission 2/2/2 and one slot per reader. Batching does not certify capacity or increase
  concurrency, retry or execution budgets. The folded lock fix likewise preserves 6/10/15-minute
  timeout steps and the default one additional automatic retry; it adds no worker transaction retry.
- Timeout Run issue and route-failure text reports the defined whole-minute allowance rather than
  rounding elapsed runtime: for example, **Coverage matching timed out after 10 minutes.** Append
  **15 minutes will be allowed on the next retry.** only when that route is currently eligible and
  its next allowance is strictly higher. The 15-minute cap never promises another increase.
  Currentness, supersession, changed inputs and exhausted retry authority remove the promise.
  Unknown historical initial budgets retain generic timeout copy rather than an inferred duration.
  New standard-budget failures record their allowance safely.
- A successful Coverage route emits a **coverage-route-statistics** Event with sampled/original GPS
  point counts, persisted physical segments and unique path attributions. Attributions mean distinct
  logical paths for that workout, not newly covered paths or physical segments. Nonzero exclusions
  add **(N sampled GPS points were excluded due to processing limits)**, using singular grammar for
  one point. This counts sampled observations, not gap sections or deleted raw points. Statistics
  and their bounded fields appear only in Events; success Logs retain the concise completion message
  and elapsed duration. Publish statistics only with committed, correctly fenced matching results.
- Every known coverage-route entry in Events and Logs uses **severity: Route type (Mon D, YYYY) —
  Message**, with an em dash. Apply this to each route in a multi-route parent, including lifecycle
  and failure messages; normalize older route prefixes without duplication. Previously enriched logs
  display their retained concise original message without duplicate statistics fields. Preserve
  stored history, ownership and pagination totals.

### Acceptance Criteria

- A synthetic committed file with 63 eligible new routes at B=25 seals 25/25 during active ingest;
  13 seal only through account recovery after the visible root/all source siblings are terminal and
  due preparation is exhausted. File commits remain atomic.
- A three-route retry from a 25-route parent remains a three-route chained retry; a fresh 25-route
  batch uses a normal root, never that retry's spare capacity.
- Recovery and concurrent enqueue preserve receipt idempotency, parent caps, ownership/lease/content
  fences and retry budgets. Ingest completion still does not certify Coverage completion.
- When readiness excludes candidates, unavailable receipts have no matching jobs; prepared eligible
  targets wait across files/crashes for B, including mixed regions. No smaller active-ingest normal
  parent or placeholder is created. A small retry cohort remains separate, not topped up with new
  inputs to reach B.
- Concurrent ingest and Coverage retain atomic file/checkpoint, evidence/progress and map-generation
  commits. A failed deferred generation update rolls back the corresponding transaction rather than
  reporting partial success. Earlier isolated verification is not a fresh final-contract test, live
  rollout or capacity receipt.

## Feature: Normalize And Upsert Workouts

### User story

As a data owner, I want repeatable imports that preserve provider meaning without creating
duplicates.

### Behavior

The user-approved identity/adoption rules **require schema and runtime 26**, including migrations
024-026. See [Development Progress](development-progress.md) for live-version evidence. These
criteria are not a deployment, live-cloud smoke or acceptance receipt.

1. Account plus provider namespace plus opaque provider workout ID identifies a workout globally
   within that account. Local and iCloud Health Auto Export transports share the
   `health-auto-export` namespace.
2. A fallback fingerprint is used only when the provider ID is absent; it remains conservative and
   source-local, without automatic cross-source adoption.
3. Provider workout names map to normalized workout-type records. App-facing names use Outdoor Run,
   Outdoor Walk, Outdoor Cycle, Indoor Run, Indoor Walk and Indoor Cycle for the corresponding
   qualified aliases. Unknown and unqualified names remain unchanged. Display normalization does not
   change provider-derived type keys, content hashes, fallback identities or deletion suppression.
4. Provider aggregate values take precedence over incomplete sample sums.
5. Provider duration and original timestamp offsets are preserved.
6. For the same mapped source, unchanged content records a match without replacing raw data; changed
   content updates the same UUID transactionally.
7. Changed routes rebuild dependent coverage, elevation, timezone, and aggregate data.
8. Private import events distinguish `created`, `updated`, `matched_unchanged`, `adopted` and
   `skipped_live_owner`. Aggregate progress counts `adopted` as Updated and `skipped_live_owner` as
   Unchanged, not as proof of identical incoming content.
9. Distinct provider identities remain distinct even when times/routes overlap. A matching identity
   owned by another live source is skipped without duplicate creation, payload update or ownership
   theft. Live means not deleted, regardless of auto-sync or connection status.
10. Exactly one matching provider-backed workout owned by a deleted source is adopted under the same
    UUID. Incoming payload is authoritative, including replacement of changed header, aggregates and
    route data; previous source/file/job import provenance remains historical and unchanged. Source
    type stays immutable in the API, and switching sources needs no workout-history wipe.
11. Every successful adoption durably requests Coverage in the same file transaction, including
    unchanged content/route. Post-commit ingest repair or leased reconciliation consumes the outbox;
    content and route hashes remain genuine, not manipulated to force rematching. Missing map data
    defers matching; no-route/deleted workouts need no match.
12. Pending workout-deletion targets fence imports while cleanup is active. Completed deletion keeps
    its immutable audit but permits the original input to create a new workout UUID. Manual upload,
    manual sync and automated sync follow the same rule: a file is eligible again when any of its
    imported workouts is missing. Reimport recreates missing workouts and compares surviving ones
    normally, without duplicating them. Source deletion alone retains workouts and permits eligible
    adoption; it is not workout deletion.

### Validation

- Provider-backed identities are unique by account, `health-auto-export` namespace and opaque
  provider ID, across local/iCloud sources.
- Legacy duplicate identities make migration fail closed; ambiguous identity resolution never
  silently merges UUIDs or picks a winner.
- Metric units must be known or retained with a normalization warning.
- Missing optional route or metric data does not invalidate an otherwise valid workout.

### Failure cases

- An invalid workout is reported without corrupting previously committed workouts.
- Suspicious units or quality values create adapter warnings rather than silent reinterpretation.
- Identity conflicts fail without leaking provider IDs or partially committing a file. No date/GPS
  similarity fallback authorizes adoption.

### Acceptance criteria

- Given the same unchanged workout in an explicitly forced bounded reimport through its mapped
  source, when processed, then no duplicate is created and `matched-unchanged` provenance is
  appended; file skipping alone does not append a new workout import event.
- Given changed route content for the same provider ID through its mapped source, when reingested,
  then the existing workout and derived map data are updated.
- Given the same provider identity owned by another non-deleted source, even disabled or
  disconnected, when imported, then no duplicate/update/adoption occurs and `skipped-live-owner` is
  recorded.
- Given a single deleted-source owner, when another source imports that identity, then the UUID and
  history survive, incoming content becomes authoritative and `adopted` plus a durable Coverage
  request commit together even if bytes are unchanged.
- Given an unchanged file blocked by Local A while Cloud B syncs, when A is deleted, then the epoch
  advances and the next fresh B sync rereads/adopts; a later B sync skips unchanged metadata. See
  the [worked example](icloud-source-setup.md#worked-source-switch-example).
- Given a pending workout deletion or ambiguous identity, when a replacement source imports it, then
  it cannot race cleanup or silently merge the workout.
- Given a previously imported file containing A, B and C, when A and B have been physically deleted,
  then any import method can process the file again and report two created workouts plus one
  unchanged workout, or one updated workout if C's incoming content changed. An unrelated complete
  file remains skippable. A recreated workout can be deleted again without a historical-identity
  uniqueness conflict.

## Feature: Retain And Export Route Data

### User story

As a data owner, I want preserved original route evidence and consistent filtered route data for
display, analysis, and export.

### Behavior

1. Ingest retains ordered source points with provider sequence.
2. Retained fields include timestamp, longitude, latitude, altitude, speed, course, and all four
   accuracy values.
3. Duplicate timestamps do not collapse points.
4. GeoJSON is the default route representation.
5. GeoJSON contains a LineString for one display component or a MultiLineString for several, plus
   workout metadata. It never connects across display gaps. Use consistently 3D coordinates only
   when every retained point has altitude, otherwise 2D.
6. Points format uses schema version 2 and `raw-route-display-v3`, returning normalized fields for
   exactly the retained displayed samples in canonical units. Preserve original sequence numbers,
   including holes, and include a positive `component` identifier; consumers must not connect
   different components. Original observations remain retained internally as evidence, rather than
   being included in these exports.
7. Downloads use `YYYY-MM-DD-workout-type.geojson` or `.json`.
8. Export bounds, point count and elevation describe the retained samples. Elevation gain does not
   cross component breaks.

### Validation

- Latitude, longitude, and timestamp are required for a usable point.
- Invalid optional accuracy values are retained as unavailable or quality-flagged.
- Point order follows provider sequence, not timestamp uniqueness.

### Failure cases

- Missing route altitude produces a 2D route without failing the workout.
- Invalid optional point properties do not reject otherwise usable coordinates.
- A route with no surviving renderable component returns a conflict from both exports; do not fall
  back to excluded evidence points.

### Acceptance criteria

- Given retained duplicate point timestamps, when points are exported, then both appear in source
  order.
- Given route altitude, when GeoJSON is exported, then coordinates contain longitude, latitude, and
  altitude.
- Given any supported provider, when points are exported, then the same normalized JSON schema is
  used.
- Given rejected GPS samples, map lines/dots, focused endpoints/direction markers and both exports
  exclude them consistently. Exported components and full-detail map geometry use identical retained
  samples; lower-zoom map simplification remains a display-only precision optimization.

## Feature: Select Date Ranges

### User story

As a user, I want explicit dates and common shortcuts so that Summary, Map and Stats show the same
period.

### Behavior

1. Desktop uses a Grafana-inspired date control near the view selectors.
2. Supported shortcuts are This week, Last week, Last 7 days, Last 30 days, This month, Last month,
   This year, Last year, and **All time**, in that order. All time appears immediately below Last
   year and above the divider/Custom section, independently of recent custom ranges.
3. API reads require either explicit start/end dates or one `dateRangeEnum`.
4. `tz` overrides the user's default time zone for enum resolution.
5. `tz` is silently ignored with explicit dates.
6. Resolved dates and time zone are returned in response metadata.
7. Summary, Map and Stats share the same selection, including shortcuts, recent custom ranges and
   last-used preference behavior. Stats places the existing picker at the top of its left panel.
8. Explicit and shortcut boundaries are inclusive calendar dates.
9. Bounded workout membership uses the workout's local start date. All time omits date filtering,
   including for workouts/routes with no local date; it does not substitute an arbitrarily wide
   bounded/custom interval.
10. Last 7 days means today plus the preceding six dates; Last 30 days means today plus the
    preceding 29 dates.
11. This/Last week honor the user's first-weekday preference; month and year shortcuts use calendar
    boundaries.
12. Daylight-saving changes do not alter calendar-date membership.
13. Summary, Map and Stats use the same compact custom-range dialog, including Road Coverage-style
    content insets, balanced action-divider spacing, consistent Cancel/Apply gaps and an orange
    hover border on the close button.
14. All time display metadata starts at the account's earliest workout date and ends at the later of
    today in the selected time zone or the account's latest workout date. An unknown local date
    falls back to the recorded start in that zone for metadata only; an empty account displays today
    to today. Metadata and totals use the same snapshot, and those dates do not constrain All time
    queries. Future-dated and undated workouts remain included.
15. An All time Map capability captures every available routed workout without the bounded
    complete-range selection limit. Raw routes, Coverage detail/focus, and tiles retain normal
    ownership, checked membership, readiness and deletion rules while bypassing date predicates.
    Bounded and unfiltered contexts remain distinct even when their displayed date bounds are
    identical.

### Validation

- Explicit dates must appear together.
- Enum and explicit dates are mutually exclusive.
- Unknown enums and IANA time zones are rejected.

### Failure cases

- Missing all date selectors rejects date-bounded reads.
- Invalid ordering rejects the request without running a query.

### Acceptance criteria

- Given Monday week start, when this-week is resolved on Wednesday, then the range begins Monday.
- Given an explicit range and `tz`, when queried, then the explicit dates are used unchanged.
- Given older, undated and future-dated workouts, All time includes all owner workouts/routes and
  its metadata end is never earlier than local today.

## Feature: Open A Coverage Job Route On Map

### Behavior

1. Every available workout reference in a Coverage update's Route runs list is a real clickable
   link, including failed/pending route jobs. The entire type/date reference uses theme text until
   hover/focus turns it orange with a hand cursor. A missing reference remains the existing
   unavailable placeholder.
2. A reusable workout-to-Map action keeps the active date selection when it already contains the
   workout. Otherwise it selects the first covering shortcut in picker order, ending with All time;
   unknown dates use All time. Calendar evaluation honors the selected time zone and first weekday.
3. A changed range applies and persists like a deliberate picker selection, resetting the shared
   workout sort/page, Map catalog/checked scope/old focus and range-dependent report state. It does
   not enter recent custom-range history.
4. After the new capability/catalog loads, focus and check the actual target ID, fit its appropriate
   geometry and scroll it to the center of the route list. Prefer renderable Coverage; fall back to
   raw Routes when no Coverage exists. The failed state of a job is not itself proof that prior
   Coverage is absent.
5. Stats drill-downs use the existing preserve-range policy. In particular, a Previous visit outside
   the report range stays non-clickable: this new action must not silently expand that report or
   alter its statistics.
6. Route-run workout types and status badges share the same top inset below the divider. The
   outcome's bottom inset before the next divider matches it. Taller badges or multi-row generation
   tables must not vertically center the workout type lower in the heading. The workout type has a
   1px optical lift shared by its date and region block. Adjacent region text uses the workout
   date's font size, line height and baseline. The smaller date remains vertically centered beside
   the workout type rather than baseline-aligned to that larger text; narrow layouts retain the
   below-title region list.
7. Run detail uses a spaced pipe (` | `) between route outcome/duration, file source/state and
   event/log timestamp/code, consistent with tooltip separators. Literal paths and date formats are
   unchanged.

8. Files, Events and Logs section labels and expanded list frames align with the panel divider's
   left/right edges. These sections add no extra horizontal inset; record content retains its own
   framed-row padding.

9. Application record keys, including event/log metadata, use camelCase. Application-defined enum
   identifiers use kebab-case throughout code, API contracts and stored records. OSM enum values are
   the explicit exception: source and derived OSM classifications use snake_case consistently in
   producers, validators, stored map data and Coverage consumers. Display labels and standard
   protocol syntax retain their normal forms. Strict field bounds remain enforced.

## Feature: Review Summary

Range totals reveal after the first successful load, after a successful data refresh, and when
returning to the retained Summary tab with ready totals. Start the effect only while Summary is
visible and its totals request has settled successfully; do not consume it while hidden or depend on
a painted loading frame. Retain the card DOM and focus during refreshes. Cards fade from 30% to full
opacity over 500ms using ten equal 50ms steps (`steps(10, end)`, seven percentage points per step).
Hold the cards at 30% while initial activation/layout work settles; start the full animation only
after four consecutive responsive frame intervals of at most 34ms. Measure callback arrival time,
not just animation-frame timestamps. Where available, also require at least 5ms of idle budget;
browsers without an idle-callback API use the responsive-frame gate. A delayed frame restarts the
gate, and hiding Summary or replacing its result cancels pending work. Do not force synchronous
layout merely to restart the effect or spend the fade duration during activation. It does not delay
requests or interactions, does not dim the Workout log, and becomes immediate under the
reduced-motion preference.

### User story

As a user, I want a concise statistical and tabular summary of workouts in a selected period.

### Behavior

1. Summary displays compact aggregate values above the table. Each value independently fits its
   shaped text to available width when needed, shrinking continuously and no further than needed
   below the normal CSS size. All cards and both Workouts/With routes counts share the same
   implementation. Keep the card grid unchanged, remeasure after value/width/font changes, and
   restore normal sizing for any line that fits without reduction. A long value cannot reduce the
   font size of another value, including its paired count.
2. Hovering or keyboard-focusing an aggregate shows values grouped by workout type.
3. The table defaults to newest workout first.
4. Clicking a header changes sorting and toggles direction.
5. The API supports multiple sort columns even though the UI normally uses one.
6. Null values sort last.
7. Desktop shows preferred columns.
8. Mobile shows date/time zone, workout type, and duration, with tap-to-expand details. A resolved
   IANA zone controls the displayed local date, weekday and all start/end time details even if its
   historical UTC offset conflicts with the export. GPS resolution is authoritative; route-less
   workouts use the nearest confirmed GPS seed in the same account. The export offset only breaks
   equal-distance seed ties or supplies an offset-only display when no IANA seed exists. DST is
   derived from the workout instant and IANA rules, not from coordinates or a fixed offset alone.
   Preserve original instants and offsets; conflict help exposes both values. Duration cells cap
   recorded provider duration at the exact end-minus-start timespan, then round that capped value to
   the nearest minute. Compute the timespan from full timestamp precision before rounding; precision
   help uses the same capped `active` value and the exact `timespan`, for example,
   `9:38p - 12:28a | 2:50:40 timespan | 2:40:03 active`. Stored provider values and aggregate,
   sorting and filtering inputs retain their source precision; this cap applies to individual
   workout duration presentation. The compact sortable header matches the wide table's styling,
   alignment and sorting behavior. Collapsed cards stay at short row height, with equal gaps between
   cards. Expanded details use **Start time** and **End time**, muted `n/a` for unavailable values,
   and no redundant outdoor/route footer.
9. Elevation fields are available for all routes and shown by default for configured types such as
   Hiking.
10. Pagination keeps the current table mounted at full opacity while the next page loads, reserves
    its measured height so a short final page does not collapse the content viewport, swaps rows in
    place, and restores the captured owning content-pane scroll position.
11. The Workouts card pairs the total workout count with an equally prominent, right-aligned count
    labeled With routes. The labels By workout type and With routes share the footer row. These
    counts remain counts in averages mode; measured distance without GPS does not imply a route.
12. The Distance card and its type breakdown include every workout type with a valid measured
    distance, independently of GPS or activity name. Distance averages divide measured distance by
    the number of workouts with that measurement, globally and per type. Explicit measured zero
    counts; missing or unsupported-unit measurements do not become zero or enter the denominator.
    Energy follows the same rule for total energy measured in kcal: sum known measurements and
    divide by their measurement count, globally and per type. Recorded zeros count; absent values
    never dilute the average. A nonempty range with no measurements for a metric is unavailable.
    Empty ranges display zero distance and energy in both totals and averages. Duration continues to
    divide by the total workout count.
13. Each aggregate has exactly one sequential keyboard stop. Tab visits Workouts, Duration, Distance
    and Energy, and Shift+Tab reverses that order. Preview-only duration hints retain styled
    precision help without their own Tab stops; hidden previews are inert and their containers are
    not sequential focus targets. Escape closes the preview while retaining card focus. When a
    preview scrolls internally, Arrow Up/Down, Page Up/Down and Home/End scroll it from the card;
    modified browser shortcuts retain their normal behavior. Enter/Space retain the existing
    totals/averages toggle.
14. Ordinary mouse hover retains the original collapsed card's boundary: leaving it closes the
    breakdown. Holding Shift while a card is open extends the hover boundary to include its visible
    breakdown. Leaving both areas closes it even while Shift remains held. Releasing Shift after
    entering the breakdown closes it if the cursor is outside the original card; releasing over the
    original card keeps normal hover behavior. Keyboard-only Shift+Tab remains unaffected.
15. While Shift is held, clicking the original card, breakdown rows or expanded padding toggles all
    cards between totals and averages exactly once. Expanded clicking delegates to the existing card
    action and retains that button's focus; no extra sequential focus targets are added. A hovered
    breakdown row uses the same subtle theme-aware row-hover mixture as the Workout log, with
    readable type and value text.
16. One Summary-owned preview identity arbitrates keyboard and mouse opening. New hover/focus
    supersedes the old card, and an old blur cannot dismiss the new owner. Window blur, document
    hiding, outside focus, Escape, resize or retained-tab exit dismisses the preview and clears
    Shift/hint state. Window focus restoration cannot reopen the old keyboard preview without fresh
    pointer or Tab intent. 16a. The cursor-positioned totals/averages hint appears after the
    existing hover delay, then remains for five seconds before auto-hiding. Auto-hiding help uses
    the shared tooltip duration; ordinary hover/focus help has no automatic TTL. Leaving, clicking
    or otherwise dismissing the card still closes its hint immediately, and auto-hiding the hint
    does not close the breakdown preview.
17. OS app switching may omit pointer-leave or modifier-keyup events, or restore a cached hover
    target. An open mouse preview therefore reconciles document pointer/mouse movement against its
    actual current bounds and observed Shift state. Moving over the Workout log dismisses an
    obsolete hover without requiring another card crossing. Window-focus return dismisses old
    previews; pressing Alt, Command/Meta or Ctrl alone does not. OS/browser shortcuts remain
    unconsumed; modified Tab does not count as fresh card-navigation intent. Keyboard-only previews
    keep their focus-based behavior.
18. On touch or pen input, tapping an aggregate toggles its workout-type breakdown without switching
    totals/averages. The breakdown overlays the Workout log below the card, matching desktop preview
    placement without moving the table, and remains open while its rows are touched. Tapping another
    card transfers the single preview owner; tapping outside dismisses it. A deep press uses the
    shared 500 ms hold threshold and switches all cards between totals and averages once, retaining
    the pressed card's breakdown. Releasing that hold must not toggle again or collapse the
    breakdown. Movement, scrolling, cancellation, another pointer, window blur, hiding, resize or
    retained-tab exit cancels an unfinished hold. Preserve native scrolling and pinch zoom, desktop
    hover/Shift/click and keyboard Enter/Space behavior. Gaps between cards are not activation
    targets. Ignore Safari's adjusted compatibility click when its touch did not originate on that
    card, even if Safari changes both the target and click coordinates into the button.
19. Workout-type breakdown dividers appear only between adjacent rows, never after the last type.
    Preserve the panel's outer border in both themes and input modes. Closed panels contribute no
    vertical scroll overflow. Expanded cards may overlay the pager and extend to 16px above the
    visual viewport bottom. Their inner list scrolls inside fixed 12px top/bottom clipping insets;
    the first row has no top padding and the last row has no bottom padding.
20. Page-table fitting depends on layout viewport and scroll-container geometry, not the origin or
    direction of a pull. Safari visual-viewport contraction, panning and rebound alone must not
    refit the table when those layout dimensions remain unchanged. Normalize root-page movement
    before calculating the visible layout budget. Real layout/rotation/container and flow-chrome
    changes refit normally; editable keyboard focus and pinch zoom retain visual-viewport clipping.
    Do not prevent native gestures. Other page-fitted tables share this behavior.

### Validation

- Page size respects the configured maximum.
- Sort fields are allowlisted; duplicate or unknown fields are rejected.
- Required date-range rules apply.

### Failure cases

- No workouts produces a valid empty state with zero aggregates.
- Workout log reserves ten visible slots for preference ten and 25 otherwise even when the total
  workout count is smaller or zero. Apply the existing layout/container fit after reserving page
  navigation and standard insets; never shrink the frame merely to the record count or introduce
  blank scrollable rows. Center **No workouts in this date range.** in its empty body. Workout
  routes and Consistency use the same wording.
- When changing ranges from an empty Workout log, keep the empty table/message visible while the new
  range refreshes. Replace it atomically with accepted rows, or retain the message for a fresh empty
  result. Stale cached rows, including those predating a deletion, must not flash into view. Empty
  results remove rendered workout cells and clear their reusable row pool. A failed refresh keeps
  its explicit error rather than confirming a new zero count.
- Letter-only avatars show one uppercase character from the beginning of Full name, not initials
  from multiple words. Preserve image avatars and identity-scoped image caching.
- Unsupported optional statistics display as unavailable rather than zero.

### Acceptance criteria

- Given workouts of several types, when an aggregate is hovered, then its type breakdown is shown.
- Given touch input, a tap extends the selected card with its type breakdown without changing mode;
  a 500 ms hold switches totals/averages once, and release retains that breakdown. Tapping or
  scrolling breakdown rows does not dismiss it or change mode.
- Given an open breakdown and Shift held, moving into a row keeps it open and highlights that row;
  expanded clicks toggle mode once. Releasing Shift outside the original card or leaving the
  expanded boundary closes it.
- Given mixed keyboard and mouse interaction, at most one aggregate preview is visible. Losing
  window focus dismisses it even if Shift keyup is not received.
- Given a mobile viewport, when a row is tapped, then additional workout details expand inline.
- Given equal primary sort values, then stable UUID tie-breaking prevents records moving between
  pages.
- Given route-less workouts with measured distance, when totals or averages are displayed, then
  their types appear in the Distance breakdown. Workouts without measured distance remain excluded
  even if they have GPS routes.
- Given a workout deletion, when the optimistic update hides it, then total, routed and
  measured-distance counts update independently and roll back together if enqueueing fails.

## Feature: Filter Workout Log Columns

### Behavior

- The Pace cell shows overall average pace. Its help lists only fastest and slowest normalized
  full/partial splits in the preferred distance unit, using `11'32"/mi fastest | 28'11"/mi slowest`
  formatting.
- GPS-derived split paces, altitude bounds and route-cache elevation gain use the same accepted
  observations/components as raw route display/export, restricted to the workout time window. Gaps,
  omitted observations and backward time add neither distance nor elapsed time. Equal timestamps
  preserve continuity but add no zero-time displacement/elevation. Partition the cumulative
  observed-leg distance/time into kilometer/mile intervals plus the final partial interval;
  normalize each partial's elapsed time to the unit before taking extrema. The average uses those
  same observed totals (total time / total distance), not an arithmetic mean of unequal-length
  splits or a separate provider-derived average. Include stationary time in observed intervals,
  including a stopped tail after an exact unit. Cached ranges must bracket their average in both
  units; database invariants, native tests and API validation enforce this. Keep cached spatial
  bounds enclosing the displayed geometry. Imported GPS and reported
  Duration/Distance/calories/elevation totals remain unchanged. Only when usable GPS pace is absent
  may the cell fall back to the source duration/distance, with no contradictory GPS range exposed.
- Date, Type, Duration, Distance, Pace, Calories, Heart rate and Elev gain each support a column
  filter. A short header click or Enter sorts as before; holding for the shared 500 ms opens its
  popup without sorting. Space or Arrow Down opens it from the focused header. The styled three-line
  help reads: `Click to sort or toggle sort direction; click`,
  `and hold to apply custom filter (use space`, `and down keys in keyboard mode)`.
- Workout filter headers and their label/sort glyphs are nonselectable and suppress the iOS touch
  callout, so a hold opens only the application filter without Copy/Look Up text-selection controls.
  Suppress the consumed hold's compatibility mouse-down focus action so release keeps the popup open
  without sorting. Preserve ordinary click/Enter sorting, Space/Down filter access, popup controls
  and selectable table data.
- Numeric filter sliders have a native square thumb hit box matching the 2.25rem comparison
  operator's height. Keep the painted handle 1.5rem wide by 1rem tall; the transparent border around
  it is draggable too. The range row and operator share their height across Chromium/WebKit, and
  native range steps, keyboard operation, enabled/disabled states and Apply/Cancel semantics remain
  unchanged.
- At most one column popup is open. It uses the Map workout-type popup's themed composition and
  explicit Cancel/Apply footer. Outside interaction, Escape, Cancel and retained-tab exit discard
  the draft. A superseded popup cannot restore focus over its replacement. Only Apply changes the
  committed filters. Prefer the existing 0.7rem below/right offset, expressed through
  collision-aware placement rather than a post-placement CSS translation. Shift, flip or constrain
  the popup to remain 16px inside all edges of the visible content area, including after long
  presses. Apply that boundary to nested comparison menus as well; wide type lists scroll within the
  popup.
- Date lists all seven weekdays, beginning with the First weekday preference. Type lists only types
  represented anywhere in the complete selected date range, alphabetically, including workouts
  without routes. Both initially check every item. The heading's None link (Deselect all help)
  appears only when all items are checked; otherwise All (Select all help) selects every item. Empty
  weekday selections match nothing. Type Apply is disabled when no available type is checked,
  including when the range has no available types; checking a type or restoring All enables it. A
  fully checked selection disables that filter. All/None and Enable/Disable links use plain themed
  orange text and a hand cursor, without hover underlining. Their styled help dismisses when the
  pointer leaves, even if popup autofocus or earlier keyboard navigation keeps the button focused.
  Genuine keyboard focus still provides help until pointer interaction supersedes it. These links
  have a 3rem-wide, 1rem-tall clickable area with right-aligned text on the title's original
  baseline. Tooltip wrappers match the button's exact bounds and use the hand cursor; there is no
  extra help-cursor strip above or below it.
- Type choices initially allow at most eight rows per column, filling top-to-bottom before the next
  column. Distribute the items evenly, with column lengths differing by at most one: 12 becomes 6/6,
  16 becomes 8/8 and 19 becomes 7/6/6. When the popup's available height decreases, derive a smaller
  row capacity after subtracting its heading, actions and scrollbar space, then create more balanced
  columns. For example, 16 choices at a six-row capacity become 6/5/5 instead of a vertically
  scrolling 8/8 list. Restore fewer columns when space returns, retaining selection and keyboard
  focus by option identity. Checkbox columns are equal-width and at least 16rem wide; the same
  minimum applies to the weekday column. Wide lists scroll inside the viewport-contained popup.
- All application hover feedback follows a shared input-modality policy. Touch/pen disables hover
  and compatibility mouse events cannot restore it; actual mouse/trackpad pointer motion or press
  restores it even on tablets. This includes table rows/cell actions, checkbox options, buttons and
  hover-only tooltips. A previous tap must not highlight newly mounted dialog content. Explicit
  value-tap/pinned tooltips, activation clicks, real press feedback and selected/focused states
  remain separate and available. Per-popup hover-media suppression is replaced by the global rule.
- Numeric popups have a Show duration/distance/pace/calorie/heart rate/elevation gain range title,
  with enough space before the heading's Enable/Disable link (Enable filter/Disable filter help).
  Disabled filters retain their draft operator/value; enabling, disabling and moving a slider commit
  only with Apply. Disabled styling also mutes the dropdown chevron and both minimum/maximum slider
  labels. Enabling restores their usual colors along with the existing controls. Comparison
  operators are `>`, `≥`, `<`, `≤`, initially `>`, except Pace uses `<`, `≤`, `>`, `≥`, initially
  `<`. Inclusive symbols keep the same API operators.
- An operator dropdown precedes the slider on the same row. Its current value is centered above the
  slider; minimum/maximum labels sit outside its 20rem track area. Narrow viewports can reduce that
  width to keep controls/actions reachable. Slider arrows adjust the value rather than paging the
  background table. Keep the native HTML range input for keyboard, touch and snapping behavior, but
  style it with a neutral track, no value/progress fill, and an elongated rounded rectangular
  handle. Disabled controls use the corresponding themed muted colors.

| Column | Minimum / initial value | Snap interval | Maximum |
|---|---|---|---|
| Duration | 0m | 15m | Range maximum rounded up, capped at 24h 0m |
| Distance | 0 mi or 0 km | 0.5 mi or 0.5 km | Range maximum rounded up; uncapped |
| Pace | Minimum 1m 0s; initially the maximum | 30s | Range maximum in preferred distance units rounded up, capped at 60m 0s |
| Calories | 0 kcal | 100 kcal | Range maximum rounded up; uncapped |
| Heart rate | 0 bpm | 10 bpm | Range maximum average heart rate rounded up; uncapped |
| Elev gain | 0 ft or 0 m | 100 ft or 25 m | Range maximum rounded up; uncapped |

- Slider domains and type choices ignore all column filters and pagination. An empty/very-small
  domain reserves at least one step above its minimum. Thresholds compare exact underlying
  measurements, not rounded table labels. Missing or unsupported measurements do not satisfy an
  enabled numeric comparison.
- Applied column filters combine with AND on the server before count, sort and pagination. Date
  compares the recorded local start weekday, not UTC or the account's current time zone. Unknown
  local dates cannot match a selected day.
- Each enabled filter has the Font Awesome classic filter SVG immediately before its column label in
  themed medium blue. Clear all filters replaces the redundant session/page heading text; it is gray
  and disabled without an enabled filter. Clearing resets selections/disables comparisons without
  changing sort. Clear all filters uses plain themed link text and a hand cursor when enabled,
  without an underline on hover; its disabled gray/default-cursor state is unchanged.
- Apply and clear return to page 1. Preserve existing rows at full opacity until the latest
  compatible response arrives, then replace positional cells in place. Reserve the unfiltered page
  capacity even for partial/zero results. A no-match result keeps headers, a centered message and
  stable pager placement. Pending or failed replacement disables old row actions; failure retains
  compatible rows read-only with Retry. Late responses cannot replace the current selection.
- Range totals/averages continue to describe the complete date range. Only while one or more column
  filters are applied, the pager shows **N** filtered workouts (singular workout for one), with the
  number bold, aligned to the table's left edge and vertically centered beside the right-aligned
  page controls. Show the count only after accepting results for those filters; omit the redundant
  unfiltered count. Column filters are retained across tab changes within the current
  date/time-zone/weekday scope and reset at scope changes; unit changes preserve physical
  thresholds. Popups reopen on the current unit's nearest valid slider tick without committing until
  Apply. Narrow layouts expose the same column controls above the existing expandable workout cards.

### Acceptance Criteria

- A filter applied on page 2 searches all in-range workouts and returns page 1, while preserving
  sort and the unfiltered type choices/slider maxima.
- Combining weekday, workout type and numeric comparisons returns only records satisfying every
  enabled filter, with matching server totals/page counts.
- Cancel/outside/Escape leave committed criteria untouched; selecting all removes a checkbox filter,
  and clearing preserves the selected sort direction.
- Full, partial and zero-match results retain the same desktop table frame; replacement and error
  recovery do not erase compatible rows or retarget actions.

## Feature: Navigate Table Pages

In the authenticated shell, the app header and side controls remain bounded to the viewport; only
the active content pane scrolls. Stats has an independent fixed sidebar/report split, stacked on
narrow layouts. Summary/Data Sync scroll within their retained workspaces; Map continues to size its
stage and list to available space. Preserve each owner position across tabs and use it for
page/filter anchoring rather than moving the document. The Task history bottom inset matches Data
Sync section gaps, except where a larger device safe area is required.

Centered table-state messages share a 1.1rem font, including Road Coverage, New visits, New Coverage
and Workout log loading/empty states. The shared viewport applies that style to any message in the
centered position without changing its frozen row capacity or header placement.

Empty tables without search terms or explicit filters consistently say `No [items] to display.` A
nonblank search uses `No [items] match this search.`; an active filter can use
`No [items] match these filters.` Whitespace-only search is blank. Keep empty-result, loading and
failure wording distinct across owner and administrator tables, including Announcements before its
first record.

On iOS, native vertical scroll surfaces across all application tabs share a held-drag release rule:
after at least 250ms without meaningful finger movement, release keeps the dragged scroll chain
stationary rather than starting another coast. Ordinary flicks and movement resumed before release
retain native momentum. Use touch-event timestamps, not delayed handler delivery times. Preserve
offsets, nested ownership, taps, keyboard/editing, text selection, horizontal/custom gestures and
pinch zoom; Map canvas motion and the existing Helm gesture owner remain independently controlled.

Use the shared pager in Workout log, Road Coverage, Stats reports and visit dialogs, Task history,
and run-detail Files, Events and Logs.

1. Arrange six one-click buttons around `Page X of Y`: first page, back five, previous, then next,
   forward five and last page. Five-page jumps clamp at the first/last page. Disable all three left
   controls on page one and all three right controls on the last page; empty/single-page pagers
   disable all six.
2. Every button matches the compact Cancel/Apply height in Show workout types, with a width of **1.5
   times that height**. Draw proportionately smaller bar/chevron symbols with **3px rounded SVG
   strokes**. First/last pipes and brackets touch at their stroke edges without overlapping. Keep
   equal button dimensions when controls wrap on narrow screens. Provide accessible action names,
   without visible text or native/styled tooltips.
3. Restore the shared theme-aware button surface for both enabled and disabled controls. Enabled
   symbols use the normal theme foreground and hand cursor; disabled symbols match the table's
   darker `n/a` gray and not-allowed cursor.
4. Server-paged jumps request only the destination page. Keep boundary states, colors and cursors
   steady during loading and same-page background refresh; ignore extra presses until the
   replacement renders, including immediate repeat clicks before the owner renders its pending
   state. Update boundary availability with the displayed result. Unavailable/stale failed results
   can still disable navigation until recovery. Retain existing rows and each owner's scroll,
   caching, error/retry and partial-page height behavior. Road Coverage continues paging its
   complete bounded client-side result.
5. Center `Page X of Y` in a slot that reserves the applicable maximum page number for both numbers:
   two total pages reserve one digit each, twelve reserve two, and 123 reserve three. Paging within
   that scope keeps the reservation and preceding buttons fixed. A result-scope change may resize
   it: Regions with Show all regions checked can reserve two digits for 23 pages, then return to one
   digit when unchecked and only one page remains. Intentional unfiltered search reservations apply
   within the selected scope, not across checkbox modes. The caption's left and right gaps to the
   button groups are equal and twice the inter-button gap, with or without a separate left-side
   footer control. When narrow layouts cannot fit one line, wrap the previous and next three-button
   groups onto two rows, keeping each group intact and button dimensions unchanged. Right-align
   `Page X of Y` on the first row. Only in the wrapped layout, order the previous controls as
   Previous, Back 5 pages, First page so their single-step, five-page and boundary magnitudes align
   above the corresponding next controls. Visual and keyboard order agree; single-row layouts keep
   First page, Back 5 pages, Previous.

## Feature: Keyboard Shortcuts

Authenticated application shortcuts are documented here and remain visually undisclosed: do not add
shortcut legends, key badges, label underlines or tooltip suffixes. Letter commands are
case-insensitive.

| Key | Action |
|---|---|
| `1` | Open Summary |
| `2` | Open Map |
| `3` | Open Stats |
| `4` | Open Data Sync |
| Left / Right arrow | Previous / next page in the active paged table/list |
| Shift + Left / Right arrow | Back / forward five pages, clamped at the boundary |
| Shift + Up / Down arrow on Stats and admin tabs | Previous / next side-menu item, wrapping around |
| `C` on Map | Select Coverage mode if available |
| `R` on Map | Select Routes mode |
| `F` on Map | Fit only the visible, persistently focused workout in the current mode |
| `U` in Road Coverage | Toggle Show unnamed roads and paths while its search field is unfocused |
| Base-map display-name initial on Map | Select the first configured matching base map when no permanent Map shortcut owns the key |
| `M` on Stats | Select Month grouping |
| `W` on Stats / Consistency | Select Week grouping |
| `Y` on Stats / New Coverage | Select Year grouping |

1. A document-level handler receives the commands while Tab navigation focuses ordinary buttons,
   links or content. The web document must have keyboard focus; browser chrome, the address bar,
   DevTools and OS-reserved combinations remain outside application ownership. Tab/Shift+Tab,
   Enter/Space and Escape retain their established roles.
2. Switching application tabs by navigation or number key hands focus to the tab's content landmark,
   or the Map canvas once ready. Landmarks use a programmatic focus target, not an extra sequential
   stop. Preserve selected range, table state, route visibility/focus and camera contracts.
   Re-selecting the same shortcut destination focuses content without adding history entries. Do not
   outline the whole content landmark or canvas. Only Tab/Shift+Tab initiates keyboard-navigation
   highlighting: shortcut activation and arrow-key paging do not enable that mode. They preserve a
   mode already entered by Tab; pointer interaction exits it. Files/Events/Logs headings and other
   small controls show focus outlines only while that Tab-initiated mode is active.
3. Suppress all listed shortcuts while a text-entry surface is displayed in the active UI, even when
   another control has focus. This includes search/text, URL/email/password/tel, number/date/time
   fields, textareas and editable content. Hidden/inert surfaces do not block commands. Focused
   selects/comboboxes and widgets with their own editing keys keep native behavior; open
   menu/listbox typeahead is not intercepted. Shared DateInput fields explicitly allow application
   shortcuts while visible but unfocused, including after Data sync's Specific date range selection.
   Focused date entry and an open calendar retain their own keyboard scope. Modal table paging and
   Road Coverage's unnamed toggle are the exceptions described next: only focused editing controls
   reserve those keys; an unfocused visible search field does not. Sidebar cycling likewise ignores
   unfocused editors, allowing Settings category navigation, but preserves focused editing, native
   select/combobox behavior and open menus/listboxes/dialogs.
4. A modal keeps ownership of its keyboard scope: application-tab and Map/Stats mode commands do not
   navigate behind it. Left/Right and Shift+Left/Right may target the modal's pager while its search
   field is visible but unfocused. When that field (or another editing widget) has focus, arrows
   retain native caret/selection behavior and never page either modal or background tables. Headers,
   pagination buttons, non-editing controls and dialog content can own modal paging. The exception
   applies to paging and Road Coverage's dialog-local `U` checkbox toggle; visible text entry still
   suppresses other number/letter application shortcuts. `U` uses the checkbox's normal action,
   resets paging to page 1, preserves focus and does not repeat while held. It cannot act behind
   another dialog or an open menu, or while the search field has focus.
5. Page commands affect exactly one owner. Prefer the deepest table/list region containing focus,
   then the last interacted eligible region still on screen, then the tab's primary pager. Task
   history is Data Sync's primary pager; Files/Events/Logs use independent regions. Reuse normal
   destination clamping, pending-request fences and unavailable-state handling. Arrow repeats cannot
   bypass an in-flight request. Other held shortcut keys do not repeatedly navigate or refit. 5a.
   Shift+Up/Down operates only on the active Stats or admin side menu. It invokes the same action as
   clicking the next/previous enabled visible item, wraps at both ends and does nothing for a
   single-item menu. It switches once per arrow press: holding Shift and an arrow cannot repeat;
   releasing/repressing the arrow can continue cycling while Shift remains held. Shift+Left/Right
   table paging remains repeatable subject to existing loading fences. Map never registers sidebar
   cycling, preserving its native Shift+Up/Down tilt bindings.
6. Map `F` uses focused raw bounds in Routes, focused displayable Coverage bounds in production
   Coverage, or that workout's diagnostic bounds in diagnostic Coverage. With no visible focused
   workout, pending selection, missing bounds or an unavailable result, it does nothing. It never
   falls back to all checked routes and does not change checked membership or persistent focus.
7. Map mode and Stats grouping commands use the same actions as their controls. Map mode changes
   preserve the current viewport; fitting is an explicit action. A changed New Coverage grouping
   resets its page/sort; Consistency preserves its section state while changing periods. Requesting
   the already selected grouping is a no-op. Native Map canvas arrow navigation remains available
   when there is no eligible table pager.
8. Ignore Ctrl/Command/Alt combinations, IME composition and already-prevented events. Shortcut
   owners unregister on unmount so obsolete tabs/private scopes cannot receive commands.
9. Base-map initials come from configured display labels, case-insensitively, not fixed provider
   IDs. C/R/F remain reserved even when their Map action is unavailable. Keys assigned only to an
   inactive workspace do not block a Map initial. Duplicate initials select the first configured
   entry; missing/unknown initials are not consumed. Selection uses the ordinary base-map override
   state so the dropdown, styles and attribution stay synchronized. Input, menu, modal and
   composition guards continue to apply.

## Feature: Explore Stats And New Coverage

Stats provides Consistency and New Coverage reports with retained report controls, date ranges,
sorting and pagination.

### User story

As a user, I want reports about workout, route and Coverage statistics and trends so that I can see
when I explored new places or returned after a long absence.

### Stats navigation and state

1. **Stats** appears between **Map** and **Data Sync** in the primary tab bar.
2. Use a left-side panel following Map's layout. Its top-most control is the same shared **Date
   range** picker, followed by the heading **Reports** and a list of selectable report titles.
   **Consistency** is first/default, followed by **New Coverage**. Reports uses the same all-caps
   typography as Summary's Range totals and Workout log headings. Every selectable report's whole
   row has a hand cursor.
3. Mark the selected report with the existing magenta focus/selection border, accessible
   selected-state semantics and normal keyboard focus treatment.
4. Store the active report in the parent UI frame, not only in the Stats child, so switching to
   Summary, Map or Data Sync and back restores it. Preserve each report's controls, sorting and
   pagination across tab switches as well.
5. The report area supports future tables and charts. **Reports** is the shared navigation term;
   report-specific controls belong above the report content.

### Consistency report

- Show **Show aggregate stats by** with exclusive Week/Month controls matching New Coverage; Week is
  initially selected. Guarded W/M shortcuts use the same actions. New Coverage retains M/Y. Editing,
  modifier, native-widget, composition and modal guards follow the shared keyboard contract.
- Align **Close all sections** at the control row's right, using the plain Clear all filters link
  treatment. Show **Open all sections** only when all seven are closed. Sections start open and
  their titled headers toggle them independently.
- Chart order: **Active days per week/month**, **Workout duration per week/month**, **Distance
  covered per week/month**, **Calories burned per week/month**, **Longest duration per workout per
  week/month**, **Longest distance per workout per week/month**, **Highest calories per workout per
  week/month**.
- Sections use Summary's shared maximum content width, bounded by the report area, and Data Sync
  card surfaces, heading treatment and interior padding. Each chart viewport is 1.5 times the
  responsive Range totals card height. Section titles have no divider line and use larger disclosure
  chevrons.
- Aggregate the complete shared range independently of Workout log filters/page. Active days count
  distinct recorded local dates, not workouts. Duration uses exact provider seconds; distance and
  total calories use the same normalized metrics as Workout log. Include empty calendar buckets;
  partial edges contain only in-range workouts. Unknown local dates are excluded and counted
  separately for All time. Missing measurements stay unavailable; empty bucket totals are zero and
  empty per-workout maxima are unavailable. Future calendar periods are omitted: use today in the
  resolved preferred time zone as the upper limit for dates and bucket generation, including the
  current partial week/month. Preserve the selected range itself; entirely future ranges have no
  plotted periods.
- Each chart has an independent, session-only workout-type selection, initially All. Week/Month,
  section collapse and retained tab/report returns preserve it. Changing the current date range
  resets every chart to All. These selections are independent of Workout Log filters.
- An open section's title text supports the same 500ms hold as the Workout Log Type header. Ordinary
  title/header clicks still toggle the section; holding the remaining header area does not open a
  filter. Closed sections have no filter help or hold action. Open title help reads **Click and hold
  to select workout types** using the shared styled tooltip. Arrow Down on the section button
  provides keyboard access. Suppress text selection and iOS callouts throughout the entire section
  header.
- While any Consistency type picker is open, clicking a chart header dismisses the picker and
  discards its draft without toggling that section. The next ordinary header click toggles normally.
- The shared checkbox popup is headed **Aggregate by workout types**, with one or more columns,
  None/All, styled Deselect all/Select all help, and transactional Cancel/Apply. Show only types
  used by nondeleted, dated imported workouts in the current visible date range. Both distance
  charts further require an in-range recorded distance measurement; zero distance is valid. Other
  charts offer every used type. Available choices are independent of the applied selection.
- Rapid touch/pen taps toggle each physically pressed option exactly once. Safari may redirect a
  compatibility double-click to the preceding option; it must not toggle that option again or
  replace the current tap. Share this ownership with Workout Log and Map type options while
  preserving native scrolling, mouse/keyboard activation and transactional draft behavior.
- Use the same height-aware balanced columns as the Workout Log type picker. A reduced popup height
  increases the column count instead of making a taller two-column list scroll vertically.
- Left-align the popup with its title and place it below with a fixed 18px gap for every chart,
  including Active days. If it cannot fit below, preserve the above-title placement at half the
  measured title-to-top-labeled Y-gridline gap plus 6px. Include both optical offsets in collision
  calculations. Bound its width from that anchor to the viewport's right inset, scrolling columns as
  needed instead of moving its left edge. Preserve shared viewport collision margins and option
  scrolling.
- A partial selection sends its workout type IDs to the API; All omits the filter. None clears the
  draft, but Apply is disabled until at least one available type is checked. An empty options list
  also disables Apply. Filter before summing, taking maxima or counting distinct active days, and
  recompute each chart's scale independently. Filtered charts retain the shared unfiltered calendar
  extent and synchronized timeline. A partial selection adds the shared blue filter SVG immediately
  after the title at the title's font size. Grouping/filter request identities isolate late
  responses; a pending or failed filter must not display another selection's values.
- Display the same bucket sequence in all seven sections, ending at the last bucket with at least
  one workout in the selected range. Omit trailing workout-free weeks/months even when the API
  includes those calendar periods. Keep earlier empty buckets, including gaps between populated
  groups; do not derive a separate cutoff from each metric's values. If the range has no dated
  workouts, show **No workouts in this date range.** in each section while retaining any
  undated-workout notice. Neither the selected range nor the API's cached aggregate data is
  rewritten.
- Weeks start on the preferred weekday and use unpadded **M/D/YY** labels for that date; months use
  **Oct 2026**-style labels. Plot oldest-to-newest, left-to-right. Week and month bars use the same
  width, 75% of a common date-label slot width. Bars use **#bc067a**, 3px rounded top corners, and a
  bottom-to-top opacity gradient from 70% to 100%; overflow caps use **#d70d0d**. The chart fills
  its section even for short ranges. Pointer/trackpad/touch scrolling reaches the last period while
  the Y axis stays put. Native scrollbars are never shown. A hand cursor invites click-and-drag
  horizontal panning; vertical touch scrolling and pinch zoom remain available. Initial and
  Week/Month replacement views open at the right edge with the latest period fully visible. Later
  tab/report returns preserve a manually panned position. All charts share one horizontal position.
  Offset only the bar/date-label tracks to compensate for variable axis widths, keeping
  corresponding periods at the same screen X coordinates without changing Y-label/gridline origins.
  Dragging, trackpad and keyboard scrolling any chart updates the others; reopening a section joins
  the current shared position. Horizontal touch, mouse and wheel drags move the open charts as one
  sheet. Prepare newly exposed bar windows before changing offsets; keep a bounded
  viewport-plus-runway window and preserve the touch-start node through release. Reuse mounted bars
  until nearing the buffer edge and refill after release. Cache pane dimensions between layout
  changes instead of measuring axes/fonts on every scroll. Vertical touch movement and pinch zoom
  remain native; context changes or blur cancel unfinished gestures. Programmed peer-scroll events
  cannot take ownership from the active input. Claim the first cancelable horizontal touch move,
  including movement below the 4px drag-activation threshold, so Safari cannot take over before
  dragging begins. Subthreshold movement alone does not move the sheet or suppress its click;
  vertically dominant movement and pinch gestures retain native ownership.
- Weekly active days uses domain 0-7, ticks/lines **2, 4, 6**, with no top line for 7 or 8. Monthly
  uses domain 0-31, ticks **7, 14, 21, 28**, with no top line at 31. Other charts have four equally
  spaced nonzero ticks. Their highest non-outlier value occupies 75%-100% of the top labeled value;
  prefer round steps within that bound rather than adding excessive headroom. Duration/sub-unit tick
  labels gain only the precision needed to remain distinct and nonzero; ordinary values retain
  Workout log formatting. Robust typical-value scaling prevents rare large values from dwarfing
  ordinary ones; excess appears as a short red segment above the top line, with the full actual
  value in shared delayed styled help. Week help reads `Week of 2/7/2022  ━  7 days`; month help
  reads `August 2022  ━  31 days` (full month). The single dash has a regular space plus a
  nonbreaking space on each side. Week tooltip dates are unpadded with four-digit years; values
  retain each chart's units. Suppress help during panning. After the shared initial delay, pointer
  help follows the cursor above it using the same 1.5rem gap as Summary's Range totals hint. Map
  canvas hover popups with a bottom-center triangle use their separate 1rem cursor gap in all modes.
  Movement within the bar does not restart the delay or auto-hide visible help; leaving the bar,
  scrolling it away, dragging, changing context or losing the window dismisses it. Keyboard focus
  retains the normal element-anchored help path. Do not add an overflow-cap explanatory caption or
  reserve space for it. The chart-to-panel bottom inset equals the panel's other content insets. The
  bottom plot line always represents zero. Populated buckets' bars and tooltip wrappers share that
  baseline, including zero, very small and unavailable measurements; inline text-baseline alignment
  must not displace short bars below the axis. Use a 12px date-slot gap, reducing the previous
  inter-bar spacing by 4px without changing bar width. Measurement, virtualization and keyboard
  scrolling share that spacing definition. Active days per month alone awards a perfect calendar
  month with a gold star inside the top of its bar. Active days must equal that month's actual day
  count, including Gregorian leap-year rules. The star is 22px square; its equal left/top/right
  margins are half the remaining bar width. Partial months and weekly bars do not receive a star.
  Render it as an SVG with unique per-instance gradients, directional gold lighting, subtly rounded
  lower tips and slightly darker lower shading. Do not depend on an installed emoji font. Keep it
  decorative because the owning bar's accessible label already identifies a perfect month.
- A displayed bucket with no workouts has no bar or overflow cap. Instead, show the theme's muted
  gray darkened by 10%, using a 90% muted-color / 10% black sRGB mix, on a circle-slash SVG with a
  3px stroke in a 22px square, matching the perfect-month star. Its opacity decreases from 100% at
  the top to 60% at the bottom. Center it horizontally in its date slot and vertically halfway
  between the zero baseline and first nonzero horizontal gridline. The tooltip target spans that
  first grid interval, rather than a tiny baseline sliver. Every section uses **Week of 8/31/2026 —
  No workouts** for that weekly bucket, or the full-month equivalent such as **August 2026 — No
  workouts**. Preserve delayed pointer/focus help, panning suppression and roving keyboard
  navigation for the markers. A populated bucket with a missing measurement remains n/a; it is not
  labelled No workouts.
- Virtualize long timelines without truncating data. One roving bar stop per chart supports
  Left/Right and Home/End. Grouping, disclosures and chart scroll survive tab/report changes. Hidden
  reads/help pause. Compatible replacements retain old charts/labels at full opacity; errors keep
  accepted data with Retry. Account, range, time-zone, weekday and deletion boundaries clear
  incompatible pixels.

### New Coverage table

1. Center the report title in the main content area, with no subtitle. Below it, show **Show new
   visits by** at 1rem with exclusive Month/Year button-style controls matching Map's
   Routes/Coverage controls. Month is selected by default. Align the label/controls to the table's
   left edge. Use the same spacing token above the title, between title and controls, and between
   controls and the table.
2. Columns are **Month** (or **Year**), **New visits (all time)** and **New visits (past year)**.
   Month labels use full month and year, such as **November 2026**; year labels use four digits,
   such as **2026**. Pin Month/Year at the left while the two visit columns scroll horizontally as
   needed. Fit complete rendered period labels, their padding and the sortable header; do not
   ellipsize or abbreviate them. Recheck natural widths after rows, grouping, date order, fonts or
   viewport changes, keeping header/body tracks and keyboard scroll padding aligned.
3. Follow Summary's Workout log styling, sortable headers, sort indicators, pagination and the
   shared rows-per-page preference. All columns are sortable; the default is bucket date descending,
   using chronological dates rather than alphabetic month labels. Tied count sorts use bucket date
   descending. Center the table at its prior responsive width minus 1rem at every screen size: a
   44rem preferred width with current tokens, capped 1rem short of available Stats content width.
   Take the reduction from Month/Year's prior 38% allocation and unused right/trailing sort-lane
   space, retaining the shared left inset used by Workout Log Date and Road Coverage Workouts.
   Preserve both visit columns' prior widths and readable header minima. Align the heading, grouping
   controls and pager with the narrower frame. Narrow layouts scroll internally if column floors
   require it. Use the shared flush `TableFooter` spacing above page controls, without adding the
   report's section gap to that spacing.
4. Consider calendar buckets intersecting the inclusive selected dates. Keep the current period in
   the report time zone even if empty; keep any other month/year only if it contains an in-range,
   non-deleting workout. Actual workouts retain their bucket even when both new-coverage values are
   zero, including future-dated workouts. Filter before totals, sorting and pagination. Partial
   first/last buckets count only in-range workouts/visits. An empty Last 30 days range spanning
   November and December 2026 therefore shows only December 2026 with zero values.
5. Changing the range or Month/Year grouping returns to page 1 and the default bucket-descending
   sort, closes an obsolete detail dialog and retains the active report. A page-size change clamps
   the current page to the available pages.
6. Zero is plain, noninteractive text. For a nonzero count, the **entire table cell**, including its
   padding, activates the corresponding visit-detail dialog. Provide one keyboard-focusable
   link-style action per cell with an accessible name identifying the metric and bucket; Enter
   activates it. Clickable cells have hand cursors and normal text, changing only the value to
   orange when the pointer enters the cell. Use no underline or additional cell background; retain
   the standard row-level hover highlight.
7. Replace explanatory notices with the shared delayed, styled tooltip on the **New visits (past
   year)** column header, with exactly these two lines:

   ```text
   Includes first visits and return
   visits after more than one year
   ```

   "Past year" is relative to each candidate visit, not today, the beginning of the selected range,
   or the Last year shortcut. Do not use native HTML title help.
8. Paging retains the current rows at full opacity while fetching, swaps in the new rows only when
   ready, and preserves scroll position. Use shared page-table fitting to reserve the usable
   screen/container height after the heading, grouping controls and footer. The visible ceiling is
   10 rows for preference 10 and 25 otherwise, further limited by available height; retain every
   fetched preferred-page row for internal scrolling. Keep the fitted frame on a short final page
   without inserting blank scrollable spacer rows, so End still exposes the last real bucket.
   Preserve page/content-area bounce geometry and refit only for real layout changes under the
   shared tablet-table policy. Initial **Loading new coverage...** feedback uses the shared
   vertically/horizontally centered table-body overlay, without a loading table row or divider
   beneath the message.
9. Month/Year changes retain the currently displayed rows and their matching bucket header/labels
   until replacement data arrives. Update those positional rows in place, then shrink/grow to the
   new grouping's result size. Disable old count actions during the request and ignore superseded
   grouping responses.
10. Searchable table dialogs freeze capacity from the unfiltered count, using
    `min(unfilteredCount, preferredPageSize, 25)` rows, with one message row for an empty unfiltered
    set. New visits uses the unfiltered bucket count/`totalVisits`, never filtered pagination
    totals. Loading, search, empty results and partial pages fill unused row space without moving
    the dialog/search line. Reserve the unfiltered pagination caption width so footer wrapping stays
    fixed. Retry feedback floats without adding layout height. Filtering resets internal vertical
    scroll to show the first matching rows, not the padding below them. Preserve the viewport
    containment limit; neither scope security nor result paging/count semantics change. The visible
    bound is 10 rows for preference 10 and 25 otherwise, not a page-size cap: preferences of 50, 75
    or 100 load and render that full page inside the scrolling frame. Native CJK text uses the same
    fixed row height as Latin text.
11. Incremental New visits searches retain the existing row/cell nodes and full opacity while
    debouncing/fetching. Admit only the latest compatible response, update values in place, and hide
    surplus rows for a partial result. Block old row actions without changing their text appearance;
    keep owner/date/ bucket/metric boundaries and late-response fences intact. An accepted empty
    result has only the table header: no result/message rows. Center a slightly larger status
    message in the reserved body viewport, independent of horizontal scrolling. Initial loading is
    distinct from a zero result.

### Identity, history and qualification

1. Count named **canonical display identities** exactly as in Road Coverage with unnamed entities
   hidden, not OSM segments, source logical paths or raw GPS samples. Named road/path/park and named
   education identities follow the same display exclusions and canonical merging. One named
   park/path group or school spanning several source members must not become several visits per
   workout.
2. Use one canonical context resolved for the **full selected range** for the table and all
   drill-downs. Resolve its source membership using Road Coverage's historical rules; do not rebuild
   identities independently for each month/year. Report counts ignore Map's checked subset, focus
   and rendering/diagnostic mode.
3. Eligible visits have retained, applied Coverage evidence and satisfy the same workout visibility,
   route and local-date rules as Road Coverage. Pending-only and empty results contribute no visits.
   Retained stale evidence remains usable; a failed rematch does not discard the last successful
   applied visits.
4. Deduplicate each identity/workout before ordering its full eligible history by workout-local
   start date, workout start instant, then workout ID. The visit date is the workout's local start
   date, not import time, source-file date, GPS point time, or a user-time-zone conversion. Multiple
   same-date workouts remain visits, but only the earliest can qualify as a new visit on that date.
5. **New visits (all time)** counts the first-ever eligible visit to each identity if that visit
   falls within both the selected dates and the bucket. This is the identity's first attribution
   over all history, not its first visit in a bucket or merely its first visible visit after the
   range starts.
6. **New visits (past year)** includes those first-ever visits and any later visit whose immediately
   previous eligible visit to that identity is **more than one calendar year earlier**. Compare
   calendar dates using the previous visit plus one year. Clamp February 29 to February 28 in a
   non-leap anniversary year; exactly the anniversary does not qualify, but the next date does. Do
   not use a fixed 365-day threshold or measure from only the last qualifying visit.
7. Compute first/predecessor history **before filtering to selected dates or buckets**. Earlier
   out-of-range and intervening nonqualifying visits still disqualify repeats. Each column counts
   qualifying identity visits, not all visits to an identity that happened to qualify once in the
   bucket. Under the Month/Year grouping, an identity contributes at most once per bucket/column;
   the first qualifying event supplies the displayed date, never a later repeat.
8. Counts are derived from currently imported eligible history, not a promise of the user's first
   real-world visit. Historical backfills, logical deletion, corrected dates, canonical metadata
   changes or successful rematching can legitimately change first/predecessor classification and
   invalidate the report.

### Visit-detail dialogs

1. Use Road Coverage's modal/table/search treatment. Titles identify the metric and bucket, for
   example **New visits (all time) in November 2026** or **New visits (past year) in 2026**.
2. The all-time dialog columns are **Road/Path/Park**, **City/County/Region**, **New visit**. The
   past-year dialog adds **Previous visit** after **New visit**. Keep **New visit** consistently as
   the qualifying-event label; it must not use Road Coverage's Most recent visit field or a later
   repeat's date.
3. The default sort is **New visit descending**. All columns are sortable, with displayed name
   ascending, displayed place ascending and stable canonical ID as deterministic tie-breaks. Dates
   use Road Coverage's **Dec 20, 2025** format; missing previous dates sort last in either
   direction.
4. A first-ever visit's **Previous visit** displays grayed-out **n/a**, with the same styling as an
   unavailable Distance in Summary's Workout log. The API represents this as null; do not fabricate
   a date, zero, or a dash.
5. Preserve the Search bar and literal case-insensitive matching against displayed identity names
   and City/County/Region. Hide **Show unnamed roads and paths**: both metrics contain named
   entities only. Use preference-sized pagination. Do not show an additional "26 of 26 visits"
   caption below the table; the API's unsearched total still supplies the count/detail consistency
   check.
6. Make the dialog narrower than Road Coverage to fit three or four columns at approximately their
   existing individual widths; allow the variants to have different widths. Cap dimensions to the
   viewport and use heading size `clamp(1.4rem, 5vw, 2rem)`. Keep the table's top border visible
   above its sticky header. Retain shared ellipsis/overflow help. Keep rows mounted during paging,
   reserve full-page slots on the last page and preserve table/content-owner scroll; shorten the
   body only when the filtered total is smaller than a full page.
7. Provide the close control and Escape dismissal, trap modal focus, and restore focus to the
   invoking cell action on close. Count cells remain usable on touch and by keyboard even when the
   visible count is a single digit.
8. Both dialogs list exactly the qualifying events behind the clicked metric and partial bucket.
   Search and pagination only change the displayed subset. They must not retrieve the whole bucket
   outside the selected dates or substitute a different canonical context or newer data generation
   silently.
9. Identity names are whole-cell actions using Road Coverage's hand cursor and normal-text-to-orange
   hover treatment, without underlines or cell highlighting. Clicking a name closes the dialog,
   switches to Map production Coverage, fetches the exact canonical identity through the existing
   authorized Map capability, and fits/blinks its road/path/park geometry using the Road Coverage
   flow. Restore the previous Map camera during the handoff and suppress unrelated default/all-route
   fits. Once exact detail is available, use the same single direct fit/blink path as an identity
   clicked in Road Coverage. With no prior camera, wait for the exact bounds and initialize there
   without a world view or a second fit. Style-load replay cannot repeat an already-applied identity
   fit. Preserve the currently focused workout, checked route subset and effective base-map choice,
   including manual override and the last automatic family when no workout is focused. Identity
   highlighting adds temporary emphasis; it does not clear the catalog/focus or choose the default
   base map on tab reentry.
10. In-range New visit/Previous visit dates are similarly clickable and select the actual
    qualifying/predecessor workout on Map, focused, checked and centered in the list when possible.
    Use the returned workout IDs, not an identity's latest workout or a guessed workout for that
    date. Same-date ties choose the earliest new visit and immediate latest predecessor in
    deterministic history order.
11. **Out-of-range previous dates remain plain, noninteractive text**, even though their workout IDs
    are available. Do not expand or override the main range. All Stats-to-Map actions preserve that
    selection, report/table page and sort; returning to Stats restores them without reopening the
    dialog. An explicit Stats Coverage jump does not run diagnostics or persist a preference change.

### Validation and failure cases

- Apply shared date validation, allowlisted Month/Year grouping, sortable field validation and
  configured pagination limits. A requested detail bucket must intersect the resolved range, and the
  metric must be all-time or past-year.
- Authorize all report scopes and results to the signed-in data owner; administrator privileges do
  not expose private reports. Serve bounded results with explicit pagination/completeness metadata,
  never silent truncation or partial counts.
- Loading and retryable errors are visible in the report/dialog; failed or pending requests are not
  displayed as zero counts. No qualifying visits is a successful zero-filled bucket table, with no
  active drill-down cells.
- Range, grouping, account, generation or canonical-policy changes cancel obsolete requests and
  invalidate affected data. Late success/error responses cannot replace current results, reopen a
  dialog or change the selected report. Refresh an obsolete report scope before retrying a stale
  drill-down, so totals and rows are not mixed across snapshots.
- Visible Stats checks normally run every 30 seconds (configured interval clamped to 10-60 seconds);
  hidden tabs pause them. Report scopes last at most 30 minutes, clipped to the session deadline,
  independently of authentication validity. Renew expiring/stale scopes and retry transient
  preparation failures with bounded backoff, then retry on the normal visible cadence or
  focus/network restoration. Keep same-account/range rows mounted but disable stale actions during
  renewal; clear them on account/range/deletion-context changes. Grouping uses atomic in-place
  replacement with labels from the displayed response. Successful recovery clears the error without
  requiring a tab switch. Expired data scope is not logout.

### Acceptance criteria

- Switching Stats -> Map -> Stats restores New Coverage, its grouping, sorting and current page; the
  shared date range remains consistent across all views.
- For 3/25/2024 through 10/1/2026, a 3/24/2024 visit is excluded while visits on 3/25/2024 and
  10/1/2026 are included. All intersecting buckets still appear.
- An identity first visited on 11/3/2026 and again on 11/20/2026 contributes one to both November
  columns; both dialogs show New visit Nov 3, 2026, and the past-year dialog shows grayed-out n/a
  for Previous visit.
- Given visits on 4/10/2024, 4/10/2025 and 4/11/2026, only the first is all-time new. The second is
  not past-year new (exact anniversary); the third is, with Previous visit 4/10/2025, even if that
  date lies outside the selected range.
- After a 2/29/2024 visit, a 2/28/2025 visit alone does not qualify; a next visit on 3/1/2025 would
  qualify if no intervening visit occurred. An intervening 2/28/2025 visit resets the predecessor,
  so a 3/1/2025 repeat then does not qualify.
- Canonical duplicates and repeated segments do not inflate counts; names merged by Road Coverage
  stay merged across the report and both drill-down variants.
- Every nonzero cell's complete unsearched detail total equals its count; the dialog supports
  name/place search, all-column sorting, preference-sized paging, compact width/height, Escape and
  return focus. Zero cells cannot open it.
- A range change, deletion, backfill or metadata/generation update cannot install stale
  counts/details; another account cannot read either report or detail scope.
- Both report/dialog pagination retain populated frames and fixed page-button positions through
  delayed requests and the last page. Heading typography, one-half width, equal title/control/table
  gaps, standard pagination spacing, pointer/hover treatment and the delayed two-line header tooltip
  match their shared UI contracts.
- Name/new/previous jumps use actual Map geometry or workout IDs, keep the main range unchanged and
  restore the report page. Out-of-range previous dates cannot navigate. Data-scope expiry followed
  by transient renewal failure recovers while the user remains on Stats, with no blank rows or
  authentication reset.

## Feature: Review Workout Details

### User story

As a user, I want to inspect one workout's available statistics without crowding the Summary table.

### Behavior

1. Selecting a workout row reveals a detail presentation appropriate to the viewport.
2. Mobile expands details beneath the three-column row. Build detail contents only when expanded,
   using the already-loaded complete record without an additional request; preserve the collapsed
   region's accessibility relationship.
3. Details include type, local start/end, duration, source-supported aggregates, route availability,
   and elevation values when applicable.
4. Missing optional statistics display as unavailable and are not represented as zero.
5. Row actions remain available from the detail presentation.

### Validation

- The server verifies account ownership for the selected workout.
- Units and time formatting follow current user preferences.

### Failure cases

- A workout removed in another session closes the detail presentation and refreshes Summary.

### Acceptance criteria

- Given a workout with optional metrics, when details open, then available values are shown in
  preferred units and absent values are marked unavailable.
- Given a mobile viewport, when the row is tapped again, then its details collapse.

## Feature: Use Workout Row Actions

The shared Workout log/Task history ellipsis popup shifts 1px left and 5px away from its trigger:
downward for bottom placement, upward for top placement. Reserve corresponding top/bottom edge
clearance and retain menu keyboard/focus behavior.

### User story

As a user, I want common workout actions available from each Summary row.

### Behavior

1. A right-aligned three-dot menu shows the actions listed below in fixed order.
2. View on map switches to Map, checks and focuses that workout, and fits its extent while retaining
   other checked routes. It preserves the active mode when the target is usable there; if production
   Coverage is active and the target has no coverage result, it switches to raw Routes before
   fitting so the target is visible. A current or stale usable coverage result preserves Coverage
   mode.
3. View provenance shows the full chronological import-event history.
4. Delete workout asks for confirmation naming the workout date and type.
5. Summary provenance and deletion dialogs follow the shared compact-dialog treatment in the
   [UI style guide](ui-style-guide.md#dialogs-and-confirmation-flows). Use consistent content,
   divider and action insets; preserve initial focus, dismissal, pending-state guards and return
   focus.
6. Provenance event timestamps use the Workout log date's emphasis and minute precision, for example
   **Oct 30, 2026, 2:57 PM**, respecting the preferred time zone and clock format. Align their right
   edge with the close button, including when long history scrolls under the sticky dialog header.

| Order | Action | Availability |
|---|---|---|
| 1 | View on map | Route exists |
| 2 | View provenance | Always |
| 3 | Export GeoJSON | Route exists |
| 4 | Export points | Route exists |
| 5 | Delete workout | Always |

Separate the view actions from available export actions with a divider before the first export. Keep
the existing divider before Delete workout, and omit the export divider when no export action is
shown.

### Validation

- Every action verifies account ownership on the server.
- Export and map actions reject workouts without routes.

### Failure cases

- A workout deleted in another session produces not found and refreshes the row.
- Export failure displays a safe error without creating a partial browser download.

### Acceptance criteria

- Given a routed workout, when View on map is selected, then only that workout is highlighted in
  Routes mode.
- Given an unrouted workout, when its menu opens, then route-only actions are absent.
- Given a confirmed deletion, when accepted, then the row is optimistically removed and a deletion
  job is available.

## Feature: View Raw Routes

### User story

As a user, I want to compare the exact recorded paths of selected workouts.

### Behavior

1. The map fits selected route extents with configured padding.
2. Configured base-map style families each provide light and dark variants; the active variant
   follows the application theme.
3. With no focused workout, the initial automatic family is the configured fallback family,
   initially Alidade Smooth, regardless of which routes are checked.
4. Automatic family selection is sticky across checkbox visibility changes. Checking routes,
   unchecking the final route, or using the bulk checkbox never changes the active base map.
5. Workout-type mappings use provider labels normalized with the same Unicode and case-folding rules
   as ingest.
6. A user can select any configured family; that choice overrides automatic selection for the
   current Map visit but still follows theme changes. In automatic mode, focusing a workout by
   clicking its label/date area selects the family mapped to that workout type. Clearing focus
   retains that family until another workout is focused.
7. Leaving and reopening Map restores automatic family selection from the visible routed workouts.
8. A style or theme change preserves the camera, date range, workout filter, selected route, route
   order, hover state where still applicable, and private route overlay while only the public
   base-style resources change. Hovering over a route checkbox never activates route hover; only the
   label/date focus area and map geometry do.
9. Routes use easily distinguished colors by workout type.
10. Routes render oldest first and newest last.
11. Hovering near overlapping routes selects the topmost, most recent route.
12. The selected route is highlighted bright purple in full.
13. One compact Workouts list allows any subset within the period. The checkbox area changes only
    route/Coverage visibility and never changes hover, focus, base-map family, or camera position.
    Unchecking the focused workout clears focus. Clicking the remainder of a row makes the route
    visible, focuses and fits it in the viewport, and retains every other checked route.
14. Private route tiles require authenticated account access.
15. Changing route visibility replaces the immutable tile capability in the background without
    removing the map or public base style.
16. Hovering a route highlights the full route and matching visible list row. After the standard
    tooltip delay, an auto-sized two-line popup shows workout type and distance, then the start date
    and compact start/end times. On touch, a quick canvas-route tap explicitly previews that
    information and the magenta route immediately, without changing focus, camera or checked routes.
    The preview remains visible without a timeout until an outside tap, camera movement, blur or
    selection-context change. Tapping another route replaces and repositions it. Desktop hover
    dismisses on pointer leave. A 500ms hold invokes the existing mouse-click route
    focus/fit/list-centering action once; its release cannot trigger a second action.
    Movement/pinch/cancellation abort the pending tap/hold. These actions do not enable global hover
    or synthesize mouse events.
17. Workout-log sort column and direction survive Summary, Map, Stats and Data Sync tab changes for
    the current date range. Changing the range resets sorting to Date descending, and Map orders its
    workout-route list with the same active sort. Stats report sorting is separate and does not
    alter workout-log sorting.
18. Map preserves its mounted workspace, camera, base-map choice, checked routes and Routes or
    production Coverage mode across tab changes. When the diagnostics preference is already enabled,
    each new visit to Map starts in Routes mode so diagnostic review is never reopened implicitly.
    Changing that preference during an existing visit preserves the current mode: focused Coverage
    transitions directly between production Coverage and diagnostic review, retaining focus and
    camera. An explicit diagnostics preference change ends a Stats-origin production-only override.
    18a. Closing Preferences by Save, Cancel, close button, Escape or outside dismissal returns
    focus to the active tab's content area after the dialog's close-focus handling. Map treats its
    canvas as the content area; a temporarily unavailable canvas uses the Map content focus handoff.
    Space immediately controls the map's existing hide behavior rather than reopening the profile
    menu.
18. A bulk checkbox directly above the workout checkboxes is checked only when all available
    workouts are checked. Clicking it when checked selects none; clicking it when unchecked,
    including for a partial selection, selects all.
19. Compact Routes and Coverage radio controls share the bulk-checkbox row and preserve the date
    range, workout subset, sort, base map and camera when the mode changes. Changing modes does not
    automatically refit, including when diagnostic results arrive. 19a. A normal bulk-checkbox click
    still toggles all routes. Holding the primary pointer for 500ms opens **Show workout types**
    without toggling routes; Arrow Down provides keyboard access. The panel's top edge sits 2px
    below the scrolling routes list's top edge and its left edge and width match the full Workout
    routes frame. Other dropdowns retain their 12px gap. The checkbox uses the shared styled
    tooltip, with larger text and three lines: `Toggle checkboxes to show or hide all routes;`,
    `click and hold to filter routes by workout types`, and
    `(use space and down keys in keyboard mode)`. The tooltip is linked to the checkbox, adds no
    extra tab stop, and hides while the picker is open. The popup includes only types in the
    complete current route list. A type starts checked only when every route of that type is
    checked. The upper-right heading link uses the shared Workout Log filter control: **None** with
    **Deselect all** styled help only when every type is checked, otherwise **All** with **Select
    all** help. It changes only the draft checkboxes until Apply. Compact **Cancel** and **Apply**
    actions use equal 12px top/bottom/right insets and a 12px gap, and discard or atomically apply
    the draft: all routes of checked types become checked, and all others become unchecked. Outside
    click and Escape dismiss without applying. Hiding the focused route clears its focus; changing
    the route catalog closes an obsolete popup. 19b. The focused route-item frame has equal inner
    horizontal gaps from its left border to the checkbox and from the date text's right edge to the
    right border. Derive the date inset from the shared checkbox/toggle track, keeping bulk and
    individual checkboxes aligned without changing route actions.
20. The panel legend is Workouts. Coverage stats is always available beside Fit on map regardless of
    the active rendering mode.
21. When Summary accepts a workout deletion, Map removes that entry from its cached list and checked
    IDs, clears matching focus/hover/overlays, and renews the tile capability. Other checked routes,
    the date range and sort remain unchanged; a full workout-collection refresh is not required for
    a known deleted ID. Failed deletions retain Map state. Stale asynchronous results cannot restore
    removed entries, and new workouts imported on a deleted date remain eligible.

### Browser Live Location And Recenter

1. While Map is the active tab and the document is visible, watch the browser's current location.
   Pause the watch, heading listeners, recovery timers and pending updates when either becomes
   inactive, retaining the authorized last-known position in memory for the current Map session. On
   return, immediately reuse that position and refresh acquisition. Retaining the Map workspace must
   not keep sensors running in the background. This browser-only overlay is independent of routed
   workouts, checked routes, focus and rendering mode.
2. Show the marker and **Center on current location** control once a valid position is known and
   access remains authorized. Stationary browsers need not emit periodic watch callbacks: silence
   for 30 seconds does **not** invalidate or remove the last-known position. Preserve the actual
   acquisition timestamp rather than manufacturing freshness when reusing a position. While Map is
   active and visible, probe recovery after **30 seconds of quiet**, with at most one
   `getCurrentPosition` request in flight and a bounded **15-second timeout**. Retry transient
   failures after **5 seconds**; newly accepted healthy data resets the normal quiet interval. Fence
   watch/recovery results by acquisition generation so obsolete callbacks cannot overwrite current
   state or restore denied access. Transient watch errors, position-unavailable results and recovery
   timeouts do not erase a valid known position. Actual permission denial or a missing geolocation
   API clears it and silently removes the marker/control. With no position ever acquired, render
   neither; do not add a warning or disabled placeholder. Opening Map may prompt for geolocation, as
   the earlier empty-map initialization could. Optional iOS compass permission is requested only by
   the user's recenter action; denying it must not prevent position display or recentering.
3. Publish the first valid fix immediately, then coalesce location and heading changes to at most
   **one update per second**, using the newest values. Draw the first fix directly; interpolate
   later position, accuracy and heading changes smoothly over **850ms**, taking the shortest
   longitude and angular paths. Reduced motion snaps to the new values. An unknown heading removes
   the cone immediately rather than interpolating to an invented north bearing.
4. Render an **18px-diameter blue fill** with a **3px border**, for a **24px nominal opaque
   diameter**. Keep the dot and border circular, viewport-aligned and fixed in CSS-pixel size,
   without tilting with the map. Use a viewport-aligned symbol sprite, replacing the earlier
   circle-layer contract. Its combined fill/border radial gradient has a flat **4px-diameter center
   (2px radius)**, then fades to the theme's approved blue edge color at **8.5px radius**. Blend
   from that edge color to the theme's border color from **8.5px to 9.5px radius**: an explicit **1
   CSS-pixel band centered on the nominal 9px fill radius**. Keep the border color fully opaque from
   radius 9.5px through **12px**, preserving the full current border thickness. Thus the nominal 3px
   border has 2.5px of solid color plus its half of the blend band. The separate
   [outer alpha ramp](#circular-marker-outer-alpha-ramp) extends soft coverage beyond that opaque
   diameter without thinning it. Encode the band in the native WebGL RGBA sprite, not a whole-marker
   blur or a CSS/DOM marker. All blue adjustments are relative to the original base `#2684ff`, not
   to an already-adjusted center or edge. Both themes use a center blended 10% toward white,
   `#3c90ff`. In dark UI, the edge is 30% darker than the base, `#1b5cb3`, with a white border. In
   light UI, the edge is blended 35% toward white, `#72afff`; its `#535353` border is the previous
   `#404040` border blended 10% toward white. Both visual recipes are owner approved. Only the
   geographic accuracy area and heading cone follow camera tilt. Beneath the dot, draw a base-blue
   **25%-opacity** geodesic accuracy area. Its radius represents reported distance, capped at
   **10km**. Hide that area when its projected radius is **12 CSS pixels or less**; it is not a
   fixed-pixel halo. It follows the map's geography, zoom and pitch.
5. A gradient heading cone extends **40px** from the fix on the map plane. It uses the unchanged
   base blue `#2684ff` in both themes, with **10% relatively higher opacity** than the original cone
   (peak alpha **165**, previously 150). Its near end is truncated beneath the dot, forming an
   **18px neck at the 24px opaque outer border**. Prefer a valid absolute compass heading, corrected
   for screen orientation, over the geolocation travel heading. Compass samples expire after five
   seconds independently of position retention, falling back to the travel heading. Draw no cone
   when neither heading is known; do not infer direction from device-relative orientation. The cone
   rotates with map bearing and pitches with the map.
6. Reuse the shared **44px** `MapCircleButton` with the orange current-location SVG and accessible
   name **Center on current location**. Place it in the route-isolation button's former position,
   **24px below zoom out**. When a focused route also supplies its hold button, place that button
   below recenter with an **8px gap**. Without a known valid position, the route hold button keeps
   its former position. Retain shared mouse-only hover, press feedback and keyboard behavior in both
   themes.
7. Recenter uses the current last-known valid position over **350ms**, preserving bearing and pitch.
   Do not reject it merely because no watch callback arrived within 30 seconds. Read the actual zoom
   at activation: at **12 or lower**, also zoom to **15** in the same transition; above **12**,
   retain the current zoom, including fractional values such as **12.0001**. Do not round before
   comparing. Explicit zero padding centers the fix on the actual canvas, not an inset center
   inherited from route fitting. This is a one-shot action, not follow mode: later fixes move only
   the overlay and do not move the camera. Preserve route selection, focus, mode and the existing
   empty-map initialization policy.
8. The current-location button has a hidden copy action: hold for **at least two seconds**, then
   release **over that same button** to copy the current last-known valid position. Read it at
   release, not press start; elapsed position age alone does not cancel copying. Format latitude
   first and longitude second, each with six decimal places and one intervening space:
   `latitude.toFixed(6) + " " + longitude.toFixed(6)`, for example `37.366515 -122.058130`. Invoke
   the clipboard API synchronously from the release event, never from a hold timer or after an
   asynchronous wait, to retain Safari's user-gesture permission. Allow up to **8px** of stationary
   pointer movement. Movement beyond that tolerance, a drag away, or release outside the button
   cancels; outside release cancels even within the 8px tolerance. Pointer cancellation, lost
   capture, window/button blur, document hiding, disabling, inactive Map, unmount, permission
   denial, loss of a valid known position or multitouch also cancel. Cancellation performs neither
   copy nor recenter. A qualifying hold consumes its compatibility click and performs no recenter,
   zoom or compass-permission request, even if copying fails. The next independent tap works
   normally, including the existing zoom-12-to-15 rule. Holding Space or Enter on the focused button
   and releasing after the same duration provides the equivalent action; key repeats must not
   activate recenter or restart the hold. Focus loss cancels the keyboard hold. Keep this action
   hidden: add no visible hint, toggle or extra control. Missing clipboard support, synchronous
   errors and rejected writes are handled quietly without logging, network requests or persistence.
9. Keep the overlay above all other map-rendered groups, including provider labels and route
   endpoints, as specified by the [layer stack](#map-layer-stack-and-opacity). Within it, draw
   accuracy, then heading, then the dot. The dot's recipe follows the UI's `preferences.theme`,
   independently of the base-map family's appearance. Preserve or rebuild sources, layers and
   sprites after reloads or base-map family/style changes without depending on any route being
   present. Switching theme must update the recipe without resetting the live fix, camera or active
   position/heading interpolation.
10. Fixes and sensor state otherwise remain in browser memory. The explicit hold-release copy action
    may write the formatted coordinates to the system clipboard. Do not otherwise persist fixes,
    store them in local storage, transmit them over the network or include them in logs. Disposing
    the Map releases overlay resources and sensor subscriptions.

### Route Endpoint Markers

- The **start** marker is a green circle with a **24px nominal opaque diameter**: **18px visible
  fill** and a **3px border**. Its radial gradient has a flat **6px-diameter core (3px radius)**
  blended **15% toward white** from the original green `#20a464`. Fade from radius 3px to **8.5px
  radius**, reaching **15% darker than the original green**. Then blend to slate `#334155` from
  **8.5px to 9.5px radius**: an explicit **1 CSS-pixel band centered on the nominal 9px fill
  radius**. Keep slate fully opaque from radius 9.5px through **12px**. The nominal 3px border has
  2.5px of solid slate plus its half of the blend band. Add the separate
  [outer alpha ramp](#circular-marker-outer-alpha-ramp) beyond that opaque radius. Encode both in
  the RGBA sprite without blurring the whole marker or changing its core, nominal opaque dimensions
  or current border thickness.
- The **finish/end** marker is a red square with a **22px opaque outer side**: **16px visible fill**
  and a **3px border**. Its 1px outward alpha ramp gives a **24px maximum soft footprint**. Center
  it in a **26px sprite frame**, with **1px transparent padding** beyond the feather per side. Round
  the outer box and its border with a **3px outer corner radius**. Derive each inner contour from a
  uniform inset, reducing its radius by that inset down to zero; do not assign a separate 3px radius
  to every border contour. Clip the concentric-square gradient to the rounded shape. Rounding does
  not change the painted width/height, fill dimensions or transparent padding. Its gradient follows
  **concentric squares**, not radial circles: a flat **4px-square core (2px half-side)** is blended
  **25% toward white** from the original red `#d3423f`. Fade outward to **10% darker than the
  original red** at the colored edge, **8px from the center** along each axis. Square contours keep
  edges and corners consistent. Continue the red gradient beneath the border's inner **1px**,
  blending **40% slate `#334155`** over that continued fill. The outer **2px** of border is solid
  slate. Preserve full opacity through the rounded outer contour, then fade to zero over a **1px
  outward normal distance**, including around corners. The opaque corner radius stays **3px**; the
  transparent offset contour has a **4px radius**. Continue the same slate RGB through the ramp
  without changing either existing border strip.
- Both endpoint outlines use **`#334155` in both UI themes**, replacing the former light-theme
  `#d1d5db`. The start uses the combined radial fill/border transition above; the finish keeps its
  separate blended-inner/solid-outer treatment. All fill adjustments are relative to the original
  green or red, not another gradient stop. The approved endpoint recipes do not change with UI
  theme.
- Both symbols use viewport rotation and pitch alignment with fixed CSS-pixel sizing, like the
  current-location dot. The start stays circular and the finish stays square through camera zoom,
  bearing and pitch changes; neither tilts with the map plane. Theme/style changes restore the
  approved outline and gradient sprites without changing endpoint ownership or camera state.
- Preserve the established raw-route endpoint membership, focus/hover ownership and mode-specific
  visibility rules. Visible endpoints remain at **100% opacity**; retain Diagnostic Coverage's
  existing fade with raw routes and Space/hold behavior. Endpoints do not wait for directional
  arrows' camera/readiness handoff. Keep finish below start for coincident endpoints, with both
  above provider labels and below current location in the
  [layer stack](#map-layer-stack-and-opacity).

### Circular Marker Outer Alpha Ramp

Add an extra **1 CSS-pixel outward alpha feather** to the circular start and current-location dot,
separately from their approved inner fill-to-border color blends. Keep alpha **1 through the full
nominal opaque radius**; only then reduce it from **1 to 0 over the next 1px**. Continue the border
color through this coverage ramp. Do not fade inward, thin the existing border, change the inner
color stops or apply a whole-marker blur. These remain native WebGL RGBA sprites, not DOM markers or
CSS filters. Compositing must preserve their border colors without dark or colored fringes.

- **Location:** retain the 18px fill, 3px border and **24px opaque diameter**. Alpha stays 1 through
  **radius 12px**, then falls to 0 across **12px to 13px**. The maximum soft footprint is therefore
  **26px in diameter**. Use a **28px CSS sprite frame**, rendered as **112px at pixel ratio 4**,
  leaving **1px transparent padding** beyond the feather on every side.
- **Start:** retain the 18px fill, 3px border and **24px opaque diameter**. Alpha stays 1 through
  **radius 12px**, then falls to 0 across **12px to 13px**. The maximum soft footprint is therefore
  **26px in diameter**. Use a **28px CSS sprite frame**, rendered as **112px at pixel ratio 4**,
  leaving **1px transparent padding** beyond the feather on every side.

The rounded finish square uses the same outward opacity policy along its rounded contour: retain the
22px opaque side and 3px opaque corner radius, fade over the next 1px, and use a 24px soft footprint
in a 26px frame and 104px image at pixel ratio 4. Its opaque fill and border remain unchanged. The
location funnel has an 18px neck at the **24px opaque diameter**, not at the soft footprint or frame
boundary. Its 40px extent, peak alpha 165 and base-blue RGB remain unchanged. Accuracy visibility
uses the new 12px opaque radius; the last-known-position recovery policy remains unchanged.

### Mode-Specific Route Fitting

- Each routed workout has independent displayed GPS bounds (`bounds`) and nullable applied Coverage
  bounds (`coverageBounds`). Coverage bounds are precomputed from matched path and park evidence,
  respecting path-display exclusions and name qualification, rather than inferred from raw GPS or
  simplified tiles.
- Routes fitting follows the stored displayed line, using the same segmentation and rejection
  membership as the drawn route and endpoint markers. Isolated or rejected GPS observations must not
  broaden the fitted viewport. Original raw observations and their imported summary extrema are
  retained unchanged.
- A row/map focus action, restored focus, or single-workout deep link fits the active mode's bounds.
  Switching modes preserves the current camera; explicit fitting uses the persistent focused
  workout, not a transient hover preview. Fitting does not wait for exact geometry downloads or tile
  completion, and does not replace the tile capability.
- **Fit routes** uses the union of the checked workouts' bounds for the active mode. The diagnostic
  overlay retains its separate diagnostic-geometry fit.
- Empty/no-evidence Coverage has null bounds: Coverage fitting is disabled or skipped rather than
  substituting raw bounds. A retained stale applied result continues to use the bounds of that
  retained geometry until replacement commits.
- A completed result with no displayable matched geometry is durably classified as `no_matches` and
  exposed as `coverageReadiness.resultStatus: no_matches`. In production Coverage its row action is
  disabled, uses the neutral gray circle/X rather than a green checkmark, and shows **No map
  segments matched** in the shared styled tooltip. Gray and red circle-X indicators reuse the same
  filled rounded white-X geometry with caller-supplied disc colors; neutral does not imply failure.
  It cannot start hover/focus geometry requests or retain a misleading focused-row highlight. The
  raw route remains selectable in Routes; a single-workout View on map request falls back to Routes
  for an empty result.
- First-time empty evaluations must record this status even when they write no match rows. Later
  successful matching changes it to `matched`; removing all displayable evidence changes it back to
  `no_matches`. Failed or canceled replacements retain the previous applied result and
  classification. These are display-result statuses: an empty evaluation is still a successfully
  completed job and does not cause an automatic retry solely for being empty. Unprocessed,
  unavailable-map and failed-job tooltips retain their distinct existing meanings.
- Match replacement/removal and relevant source metadata changes maintain Coverage bounds atomically
  with the existing deferred display projections. Bounds span the workout's displayable path/park
  evidence; date-range canonical context can omit some of those pieces, but must never expose
  geometry outside the stored extent. Raw geometry, matching policy, and original observations are
  unchanged by bounds maintenance.
- Existing computed Coverage receives a one-time all-account bounds backfill; no source reimport or
  Coverage rematch is required.

### Space-Key Layer Visibility

The map's selected-route circular hold button uses the same temporary visibility rule as Space. Show
it only with a focused route, 24px beneath zoom out when no current-location control is available.
When recenter is available, it takes that position and the route hold button moves 8px below it; see
the [live-location contract](#browser-live-location-and-recenter). Mouse/touch press begins
immediately and release/cancel restores; simultaneous keyboard/pointer holds remain active until
both sources release. Shared circular zoom/location/route controls use hover highlight only for
mouse input, plus an inset theme-aware gray circle for all presses. The route symbol uses an orange
2px curved path with round endpoint caps. Road coverage legend labels remain on one line.

With a workout focused and keyboard focus on the map, holding Space temporarily isolates the
relevant route or Coverage evidence. Releasing Space restores the hidden layers; losing window focus
also restores them. The shortcut does not intercept typing or activation in inputs, buttons, links,
or other editable controls, and does not change the camera, selected workouts, or tile capability.

| Mode | Fades out while Space is held; fades in on release | Stays visible |
| --- | --- | --- |
| Routes | Non-focused raw routes, including dots representing zero-length segments | Focused magenta route, directional markers, and start/finish markers |
| Production Coverage | Non-focused coverage layers, including park coverage | Focused coverage and the current coverage highlight |
| Diagnostic Coverage | Raw route, directional markers, and start/finish markers | Diagnostic evidence overlay, including selected traversal evidence |

In Diagnostic Coverage, holding Shift+Space additionally hides the rejected-segment layer and its
hit targets. Hidden rejected segments cannot be hovered, highlighted or clicked. Their red paint and
gray highlight fade together with the raw route using the same 400ms transition, while hit targets
and picking are disabled immediately. Chosen evidence stays visible and interactive. Releasing Shift
while still holding Space restores rejected segments but keeps the raw route hidden. Space release,
window blur, document hiding or a mode/workspace exit restores the temporary state. These rejected
layers use paint opacity rather than disappearing ahead of the raw-route fade.

Zero-length route segments have no drawable line length, so they render as small dots in the
workout-type color. These dots are not markers for every GPS sample and are distinct from
directional triangles and start/finish markers.

Both fade directions take **400ms**, with no delay. Layers fade through paint opacity rather than
being removed or immediately setting layout visibility to `none`. Directional-marker opacity
transitions are enabled only in diagnostic Coverage mode; Routes mode explicitly uses a
zero-duration transition, including after switching back from diagnostics, so its markers do not
fade. In Routes mode, delayed hover can temporarily take precedence over persistent focus for the
magenta route and its markers; Space does not hide that highlighted overlay.

Camera transitions have a separate readiness handoff: direction arrows hide immediately, without a
fade, during programmatic pan/zoom animations. They are spaced for the final viewport and revealed
only after the current marker data and dedicated focus source are ready, independently of background
tiles. This prevents dense old-zoom arrows flashing during route focus changes. Route lines and
start/finish markers retain their normal rendering sequence; they are not held back by
direction-marker readiness.

### Tile And Focus Responsiveness

- Background tiles process local projected chunks, with sub-half-CSS-pixel display error below zoom
  15 and full piece geometry at higher zooms. Separate workouts, stationary dots, timestamp
  components, partial Coverage evidence and real gaps remain distinct; source GPS/export data is
  unchanged.
- Coverage tiles contain only `coverage` and `coverage_parks`. They deduplicate repeated local
  evidence by canonical and source identity before union, without changing
  whole-inclusive-date-range counts or rendering full unvisited OSM paths. Exact focused Coverage
  remains a separate, unchanged GeoJSON request.
- Raw focus lines/dots use the existing segmented raw-point request shared by markers. Focus-only
  changes do not renew the background capability. Focus and arrows do not wait for background tiles;
  a user pan with pending tiles retains the current line and ready arrows without repaint loops.
- Raw-route and Coverage-focus caches are separate **16-entry / 8 MiB serialized JSON** LRUs, each
  expiring five minutes from load, never extended by hits. Generation/context/deletion/cancellation
  guards prevent stale geometry from becoming another workout's focus or obsolete 404s from
  refreshing a selection. Focused Coverage hover fallback keeps canonical IDs and source kind.
- Every tile response, including validation errors, is `private, no-store` with
  `Vary: Cookie, Authorization, Accept-Encoding`. Bounded server payload reuse/coalescing never
  caches authorization; revoked, expired or stale scope is checked before lookup and again after
  waiting. Overload returns bounded retryable unavailability, not an unbounded render queue. Martin
  caching remains disabled.

### Tile Delivery

The [private map architecture](architecture.md#private-map-rendering) retains public tile routes and
all focus/count semantics. Complete raw components are simplified before chunking at low zoom, with
original geometry retained for closed moving loops that would collapse; movement never becomes a
stationary dot. At zoom 15 and above the original exact raw chunks are used. Coverage performs
display-precision deduplication without claiming unvisited OSM evidence.

The browser uses bounded per-tile scheduling, not a two-reload source-wide budget: **4 active / 128
jobs / 64 waiters**, **60s initial queue** then **15s service/retry time from first dispatch**, at
most three attempts. Cancellation and generation/ style/unmount guards prevent obsolete tiles or
retries taking over a new view. 401/404 stop scope dispatch with one callback; internal 410 protects
against MapLibre treating a 404 as successful empty content. The public API still returns 404 for
unavailable selection scope. Legitimate empty tiles remain valid.

Negotiated streaming gzip applies only to successful sufficiently large tiles, with bounded encoder
admission and final authorization afterward. Server limits and private/no-store policy remain
unchanged. A loaded-tile indicator alone is not proof of complete rendering: MapLibre can count
failed tiles as loaded. Verify complete delivery and time to usable rendering separately from
compression size, request success and backend completion.

### Provider Credits

Start with the configured attribution text for the current base map. Replace matching configured
link labels with clickable links inside that text, preserving its wording and punctuation. Append
unmatched configured links as ` | label` in their configured order. Keep every configured
destination reachable without nested links. Use this composition in Map and the administrator
boundary preview; family/theme changes update the current credits. For Alidade Smooth, the
configured Stadia Maps, OpenMapTiles and OpenStreetMap labels are embedded in the attribution
sentence without repeating a separate link list.

### Validation

- A map selection belongs to one session and account.
- Foreign, expired, or invalid selections are rejected.
- With new folded 028, selected data and generation use one Repeatable Read snapshot without a
  generation-row lock. A concurrent commit may make even a newly returned selection stale; existing
  current-generation validation rejects it instead of authorizing old selected data with a new
  generation. Focused-workout membership and account ownership constraints remain enforced.
- Tile requests cannot provide arbitrary account IDs.
- Base-map configuration rejects duplicate family IDs, missing theme variants, an unknown fallback
  or mapped family, unsafe URLs, and invalid attribution.
- Optional focus must belong to the created selection. Deleted, foreign, nonrouted or out-of-range
  focus returns not found, not temporary unavailability. Reauthentication into an unavailable
  focused route clears that focus and loads the current range with bounded recovery, preserving
  explicit checked-route scope and user preferences.
- Public provider credentials and resources are separate from private tile authorization.

### Feature: Retain Tab Workspaces

1. Summary, Map, Stats and Data Sync initialize lazily on first visit and retain their mounted UI
   resources for the current signed-in session. Switching tabs hides the old workspace rather than
   destroying it. The first Map visit still initializes its renderer; ordinary returns reuse its
   canvas, workers, loaded provider resources, sources and applicable caches.
2. Only the active workspace is visible, accessible or keyboard-interactive. Hidden tabs cannot
   handle Space/application commands, expose floating help or dialogs, redirect navigation, steal
   focus or change the visible tab's scroll. Polling and provider retry loops pause while inactive.
   Existing in-flight reads may finish under their normal scope/abort guards.
3. Retain tab controls, pages, compatible table DOM, disclosures and document/ internal scroll.
   Focus returns to the active content area, with Map using its canvas. Only real size/pixel-ratio
   changes resize the retained map. Returning to an unchanged workspace does not re-fit the camera
   or replay prior intents.
4. Retention does not extend authorization or data-scope validity. Renew expired Map/report
   capabilities on return, revalidate sufficiently old Map scopes in the background, and preserve
   unchanged sources when generation/display context and membership remain valid. Fence report
   actions while refresh is pending. Date/time-zone changes and accepted deletions hide obsolete
   private pixels until the replacement scope is admitted; late responses cannot restore them.
5. Explicit workout and entity navigation into an already-mounted Map still focuses/fits the
   requested target, admits it to an explicit checked subset where required, and scrolls its list
   row. Keep existing range policies, readiness-based raw fallback and the explicit-entry diagnostic
   rule.
6. Confirmed logout, expiration and session/identity replacement dispose all retained workspaces and
   release the renderer and private caches. Tab retention is not persisted across browser reloads or
   between accounts.

### Map Layer Stack And Opacity

Use the following map-rendered order **from bottom to top**, retaining current line widths, colors
and geometry. Normal visible path geometry uses **90% per-layer opacity** in every mode and focus
state; overlapping paths can still accumulate opacity. Existing provider labels are rendered once,
above paths and directional arrows, without an additional canvas or offscreen compositing pass.
Preserve provider label filters, zoom visibility and relative ordering. Visible road-name/shield
text and symbols use 100% paint opacity, subject to the renderer's normal symbol placement/fade
behavior. Route endpoints remain above provider labels; the browser current-location overlay is the
topmost map-rendered group.

| Order | Layer/group | Applicable modes | State / opacity |
|---|---|---|---|
| 1 — bottom | Provider map geometry: imagery, terrain/hillshade, roads, land, water and buildings | Routes, production Coverage, Diagnostic | Original provider geometry order and styling |
| 2 | Non-focused raw paths and stationary dots | Routes; temporary raw-tile handoff in Diagnostic | 90% while visible; 0% when hidden by the established visibility/Space behavior |
| 2 | Aggregate road/path Coverage and park-boundary Coverage | Production Coverage | 90% while visible; 0% when non-focused Coverage is hidden |
| 3 | Focused/hovered magenta raw paths and stationary dots | Routes | 90% when the focused/hover geometry is ready |
| 3 | Focused road/path and park-boundary Coverage | Production Coverage | 90%, above aggregate Coverage |
| 3 | Rejected diagnostic segments, below chosen evidence | Diagnostic | Pure red `#FF0000` at 75%; Shift+Space fades paint/highlights with raw routes and immediately disables picking |
| 3 | Diagnostic focused raw path, matched/ambiguous evidence and selected/hovered evidence portion | Diagnostic | 90%; selected evidence remains above other focused path geometry |
| 3 — interaction only | Diagnostic wide hit-target path | Diagnostic | Always 0%; retains pointer lookup without visible paint |
| 4 | Directional arrows, directly above the focused path group | Routes and Diagnostic when focused route geometry/camera are ready | 95% while visible; existing hide/readiness transitions remain |
| 5 | Temporary white road/path/park selection blink | Production Coverage, while an explicit identity highlight is active | Attention exception: pulse between 100% and 0%, above directional arrows but below labels and endpoints |
| 6 | Existing provider road names/shields and other base-map symbol/label layers | All modes | Above paths, directional arrows and attention blink; road names/shields at 100%; other symbols retain provider styling/visibility |
| 7 | Finish marker and start marker | Routes and Diagnostic when endpoint geometry is available/visible | 100%, above provider labels; preserve existing relative finish/start order for coincident endpoints |
| 8 — top | Browser current-location accuracy area, heading cone and dot, in that order | All modes, with an authorized last-known valid position | Above labels and endpoints; accuracy at 25%, gradient cone only with a known heading, opaque themed gradient dot and border |

HTML controls, panels, attribution and styled tooltips/popups are separate DOM overlays and retain
their established order above the map canvas. Reapply the map policy after style/theme/family
changes and private-layer recreation. Avoid reordering already-correct layers on ordinary camera
frames. Current location is independent of route visibility and the temporary Space/hold isolation;
neither hides or reorders it.

### Route Continuity And Display Membership (009/010)

Raw routes retain their original GPS observations, but do not infer a continuous line between
consecutive samples more than **200 metres** apart. This matches Coverage's existing spatial
hard-gap limit. Apply the split after the existing timestamp-cadence segmentation, preserving every
prior temporal component and every non-gap edge. Do not join the samples on either side of an
isolated outlier. Singleton fragments cannot form a line; repeated-coordinate stationary runs stay
visible. Build derived geometry during ingest before exact/LOD chunk maintenance, and use the same
limit for focused raw lines and direction markers.

The shared `raw-route-display-v3` membership additionally excludes both endpoints of a
within-component positive-time edge above **12.5 m/s (45 km/h)** for the explicit
Walk/Walking/Outdoor Walk/Indoor Walk and Run/Running/Outdoor Run/Indoor Run provider labels,
compared case-insensitively. Other movement labels retain their existing policy. This check uses
measured geographic displacement and elapsed time, not the provider's speed or accuracy estimate.
Preserve the original cadence baseline and existing time/spatial breaks. Never join across excluded
samples; discard isolated surviving fragments rather than inventing point dots. Valid
repeated-coordinate stationary runs remain visible.

Speed rejection alone can leave slower remnants of one failed GPS episode. For walking/running, an
impossible-speed seed plus deteriorated accuracy can activate bounded recovery filtering. Establish
the reference from at least eight usable, non-rejected accuracy fixes among the preceding 32, no
more than 300 seconds before the seed. The recovery accuracy ceiling is the greater of 3 m and twice
the best reference accuracy. Include the degraded lead-in when a recent stable window identifies it.
Require ten consecutive reliable fixes with positive time deltas and plausible recovery motion (up
to 3 m/s walking or 6 m/s running) before retaining the recovery window. Recording gaps do not
independently end the episode. Limit lookahead to 600 fixes and 300 seconds since the latest
impossible-speed seed. Without a confirmed recovery inside those limits, retain the endpoint-only
rule. These recovery limits do not globally cap valid movement; poor accuracy alone, legitimate fast
running and other activity types are not grounds for this additional rejection.

One owner-scoped database helper selects retained sequences and components for ingest-derived
geometry and both exports. Focused raw rendering honors those authoritative components, including
when the remaining timestamps would otherwise look continuous. Start/finish and arrows use the same
filtered points.

Existing workouts require an explicitly authorized, account-scoped scan and guarded derived-data
repair, not deletion of provider input or an automatic global migration rewrite. Preserve workout
totals, original points and valid Coverage evidence. Coverage already rejects spatial gaps and
retains its additional time rules. See
[ADR 0015](decisions/015-route-continuity-and-preserved-observations.md).

### Failure cases

- No routed workouts leaves the base map interactive and centers the browser's current location when
  permission and location are available; otherwise it fits the contiguous United States.
- A partial source route renders as recorded and is identified as partial where metadata permits.
- Failure to load a public base-map style does not expose private tile credentials or remove the
  user's route selection.

### Acceptance criteria

- Given overlapping routes, when the overlap is hovered, then the most recent visible workout is
  selected.
- Given a changed workout subset, when the map redraws, then only selected workouts appear.
- Given visible routed workouts mapped to one family, when Map opens, then that family uses the
  variant matching the application theme.
- Given mixed or unmapped visible workout types, when automatic style selection runs, then the
  configured Smooth fallback is used.
- Given a manual family selection, when the theme changes, then the corresponding family variant
  replaces the base map without resetting map or route state or reloading private route tiles.
- Given a manual family selection, when Map is left and reopened, then workout-type automatic
  selection resumes.
- Given an automatic family selection, when a workout row is clicked, then its mapped family becomes
  active and its route is fitted without hiding other checked routes.
- Given route visibility changes, when a replacement selection is prepared, then the existing map
  remains visible and interactive until the new private tile capability is installed in place.
- Given a route hover sustained for 750 milliseconds, when popup metadata is available, then the map
  shows type and distance on line one and compact start/end/duration on line two.

## Feature: View Road Coverage

### User story

As a user, I want to see which roads, trails, and other paths I have visited and how often.

### Behavior

1. Coverage generates nearby eligible segment candidates for ordered route points and
   sequence-decodes connected traversals; it does not independently attribute each point to its
   nearest segment.
2. All relevant path classes are candidates, including roads, trails, cycleways, unnamed paths,
   driveways, and parking aisles under the accepted matcher policy.
3. Deterministic OSM-derived segments remain the match-evidence and rendered-geometry units; they
   are not the user-facing counting or table-row identity.
4. Source logical paths group graph-connected named segments by normalized name within one
   attribution scope, including road/path transitions, branches, and source-way transitions. Named
   road segments within one scope/name also connect within 15 meters, extended to 50 meters only
   when both are explicitly one-way, so divided carriageways remain one attribution. The scope is
   the containing named park when attributed, otherwise authoritative municipality, otherwise
   county, otherwise provider region. In a synthetic example, Example Boulevard in Example Borough
   and in Sample Borough remain separate source paths. Source 030 adds display grouping over these
   unchanged source identities, as specified below.
5. Segment-to-locality assignment uses country-aware administrative boundary profiles and explicit
   OSM place/border semantics. City/municipality takes precedence over county, with deterministic
   area/provenance tie-breaks; the downloaded region is the fallback when neither is known. Taiwan
   uses level-4 major cities/counties and qualifying level-8 county-administered cities, excluding
   urban districts and townships from city scope. Do not assume levels 8/6 mean city/county
   worldwide. Segment derivation splits at locality boundaries where needed rather than assigning a
   cross-boundary geometry wholly to the wrong locality. 5a. The same source-ordered clipping splits
   roads/paths at qualifying park boundaries and formally unnamed roads/paths at qualifying
   education boundaries before attribution. Inside pieces receive the containing-area attribution;
   outside pieces retain normal identity. A partially overlapping original segment must not cause
   its entire inside portion to be discarded or its outside portion to be attributed. Holes,
   repeated crossings, original geometry and graph connectivity are preserved. Validation rejects
   material unsplit park/education crossings even when no attribution tag was assigned.
6. Connected unnamed segments share one logical identity within the same attribution scope and
   road/path class across simple two-segment continuations, even when source lineage changes. At a
   larger branch, one source way remains connected and the only two incident segments of one exact
   broad class may continue across source ways; other cross-source branches remain separate.
   Disconnected components always receive separate identities, including when they shared an
   incoming legacy ID. Driveway, parking-aisle, and parking-area logical paths remain rendered but
   are omitted from user-facing statistics/history. 6a. A non-road municipality piece of at most 25
   meters is treated as a municipal-boundary sliver and reassigned to county scope only when the
   immediately adjacent pieces of the same clipped source segment both belong to that county and
   preserve the same name state and exact broad class. Park-attributed pieces and road pieces never
   use this exception. 6b. A named private neighborhood road accepted by the matching policy remains
   an ordinary road in Coverage display, including when OSM tags it as `highway=service`,
   `service=driveway`, and `access=private`. Display lists/statistics, precomputed bounds, tiles,
   focused geometry and entity detail must preserve that exception. While matching and display
   contain overlapping qualification rules, changing either side requires relevant tests on both
   sides using shared accepted/rejected fixtures, even if only one implementation changes. Intended
   presentation differences and excluded ordinary driveway/parking cases must remain explicit and
   tested; see
   [ADR 0009](decisions/009-coverage-matching-rules.md#matching-and-display-changes-must-be-cross-tested).
   6c. Policy v84: shared neighborhood access roads serving multiple homes count whether named or
   unnamed, including when tagged as driveways; single-house driveways remain excluded. Names,
   private-access tags and length alone must not substitute for shared-access evidence. Importer v4
   derives that evidence from the same PBF's public residential building/address/frontage context,
   excludes outbuildings and duplicated addresses/footprints, and leaves insufficient evidence
   unclassified. Genuinely traversed parking-lot aisles may render as covered and remain unnamed
   when OSM supplies no formal name, so the Road Coverage table hides them by default under its
   existing unnamed-row control. Proximity to an entrance alone cannot grant Coverage, and
   unsupported spans are never filled. Current matches persist their display classification so
   display does not independently reject matcher-approved service roads. Retained legacy results
   keep their original rules until versioned rematching; see
   [ADR 0009](decisions/009-coverage-matching-rules.md#shared-residential-access-and-parking-aisles).
7. Durable segment evidence contains at most one match per workout and physical segment. Overlapping
   or contiguous decoded traversal spans are dissolved regardless of direction, so repeated passes
   and GPS jitter neither create duplicate matches nor inflate covered length.
8. Genuinely disjoint visited spans on one physical segment remain separate components of that
   match's `MultiLineString`; persistence never fills the untraversed gap between them.
9. One logical path receives at most one attribution from a workout, even when the workout matches
   several member segments or traverses them repeatedly. 9a. A qualifying named local park receives
   at most one visit attribution from a workout when any matched segment is fully contained in that
   park and an authoritative named municipality. A qualifying named state or national park may
   receive the same attribution without a municipality and remains one region/source-scoped entity
   across municipal boundaries. State and national parks take precedence when park polygons overlap
   because they provide the regional context. The selected park is a separate connectivity scope, so
   contained paths never bridge to outside paths. Unnamed local-park geometry belongs only to the
   park in user-facing tiles and statistics; unnamed state- and national-park roads and paths retain
   their individual path identities in addition to the park visit. 9b. Named school, college,
   university, and generic education-ground polygons may attribute fully contained roads/paths only
   when the segment has no formal OSM name. The smallest containing education area wins. Education
   scope outranks park scope for those unnamed segments and exposes one educational-ground identity,
   visit history, bounds, and aggregate geometry keyed by `education_id`, while the
   municipality/county remains geographic context. Connectivity components and road/path classes do
   not create duplicate school rows. Formally named campus roads/paths retain their source name and
   normal path identity.
10. The path attribution retains the earliest positive-length decoded member-segment traversal from
    that workout. Point projections and detailed traversals remain available in diagnostics, raw
    routes support rematching, and dissolved segment evidence supports durable rendering.
11. Only decoded spans traversed by at least one checked workout render as covered; unvisited spans
    of a matched segment or logical path do not render as visited.
12. Every rendered entity uses its exact date-range distinct-workout count and bucket, independent
    of the checked subset. Coverage ignores workout type for coloring.
13. Fixed amber-orange-yellow count buckets represent ordinary road/path/park coverage; the focused
    workout's exact attributed geometry uses the corresponding purple-magenta-pink bucket. On
    resolved light base-map styles, reverse both sequences so higher counts are darker. Dark styles
    retain their existing order, and legend/painter colors always agree. Fixed style aliases follow
    their resolved appearance even when opposite the app theme; raw Routes colors are unchanged.
14. A 750-millisecond map hover shows exact date-range count, earliest and most recent date-range
    visits, and first and last all-time visits. The popup uses numeric `M/D/YYYY` dates. 14a. After
    **250ms of stable hover**, an uncached entity requests
    `GET /api/maps/{mapSelectionId}/coverage/{entityKind}/{entityId}/stats` with the current
    `generation`. The popup remains hidden until both the full **750ms visibility dwell** and the
    lookup complete. It returns `RoadCoverageEntity` identity, counts, dates, navigation workout IDs
    and raw bounds, without geometry or expanded fit bounds. It does not fit, blink or install a
    geometry highlight; clicking an entity still uses the existing full-detail endpoint. The server
    adds no dwell delay. Range statistics include all eligible workouts in the selection's inclusive
    dates, independently of the checked subset or focused workout; all-time statistics include
    eligible account history. 14b. The canvas caches successful hover stats immediately on response,
    separately from Road Coverage table results: at most **128 least-recently-used entries**,
    expiring **five minutes after load**, scoped by selection ID, generation, display
    policy/revision, resolved dates, entity kind and ID. Cache hits still wait the full **750ms
    dwell** and do not extend expiry. Changing entities, leaving the canvas, window blur or a hidden
    document cancels pending popup visibility and removes the popup, but an already-started lookup
    can finish and populate the same-context cache. Returning to an entity reuses its cached result
    or in-flight lookup without another request. Inactive hovers cannot retry, recover a selection
    or restore a popup. Selection/generation/policy/revision/range changes clear the cache and abort
    obsolete lookups; late responses cannot affect a replacement context. Unmount aborts lookups,
    clears the cache and removes all listeners. Failed/aborted lookups are not cached. The existing
    response to server 503 remains one client retry after **250ms**; its retry budget is otherwise
    unchanged. 14c. Coverage hover information shows only the preferred-language entity name and
    place, with the other language used only as a missing-name fallback. The road name stays on one
    line and truncates with an ellipsis when needed. Metric labels always occupy the left column and
    their values the right; alternate-language lines never shift that grid. Table-cell
    alternate-language help remains available. 14d. On touch, a quick production-Coverage canvas tap
    explicitly requests/reuses these same statistics without hover dwell, showing the popup when
    ready. It does not focus a workout, fit the map or blink geometry. The passive preview has no
    auto-dismiss timer: another route tap replaces and repositions it, while an outside tap, camera
    movement or context invalidation dismisses it. Touch does not enable global hover; genuine mouse
    hover retains its existing dwell/cache behavior.
15. Road Coverage rows show the same four dates and retain the earliest workout on a tied date as
    their navigation target.
16. Unnamed entities display a type-specific fallback while retaining locality and stable identity:
    **Unnamed road**, **Bike path**, **Pedestrian path**, **Trail**, or **Unnamed path**. Road
    Coverage labels its context column **City/County/Region**. A road or path attributed to a state
    or national park uses that park as its display context ahead of an administrative locality;
    otherwise it uses municipality, county, then the authoritative user-facing region label such as
    `Northern California`, never a provider-qualified key such as `geofabrik:norcal`.
17. Coverage mode shows a compact Road coverage legend with **Fit** and **Coverage by road...**
    actions. Fit is disabled without a focused workout; otherwise it retains the legend, fits that
    workout's coverage, and returns focus to the map canvas. The legend is hidden while its modal
    dialog is open.
18. The dialog loads the complete date-range result with one bounded `bulk=true` request, not a
    server-page loop, then provides unchanged client-side literal case-insensitive search, sortable
    columns, and preference-sized pagination for roads, paths, and parks. Search matches only the
    displayed Road/Path/Park and City/County/Region text, uses the browser-native search cancel
    control, and suppresses autofill background changes. Equal primary sort values use displayed
    Road/Path/Park name ascending, then displayed City/County/Region ascending, before an invisible
    stable identity tie-break. The shell caches that complete result for five minutes by resolved
    date range and account data generation, so tab changes, capability replacement, entity
    navigation, and ordinary reopen do not reload unchanged data; same-range refresh preserves
    search, unnamed visibility, sort, and a clamped current page. A resolved date-range change
    clears search, unchecks unnamed visibility, and returns to page 1. **Show unnamed roads and
    paths** defaults off; when enabled, type-specific fallback names participate in search. `U`
    toggles this checkbox while search is unfocused, with the same page reset as clicking it.
    Pagination displays at least `Page 1 of 1`. A load longer than half a second shows
    `Loading coverage...` in the framed table body; a failed load replaces the table dialog with a
    compact Retry/Close error dialog. 18a. Bulk delivery evaluates coverage once and is limited to
    **50,000 entities and 64 MiB of uncompressed JSON including metadata**. Exceeding either bound
    returns **422 Problem Details**, field `bulk`, code `limit`, with no partial results. The dialog
    asks the user to choose a smaller date range and never caches an oversized, failed, aborted or
    incomplete response. A complete bulk response reports page 1, page size 50,000, total items
    equal to the returned item count, and one total page (zero for an empty result). Valid
    page/pageSize inputs do not slice bulk results; server search/sort remain supported. Non-bulk
    API clients retain ordinary pagination capped at 100 rows. 18b. Every column value stays within
    its padded content width and fixed row height, including native CJK names. Overflow uses an
    ellipsis and shared styled help. Headers are different: keep the complete column name and its
    reserved up/down sort-arrow lane visible, with that intrinsic width as the absolute minimum.
    When the preferred Road Coverage table overflows a constrained dialog, reduce City/County/Region
    and the four visit-date widths by 0.5rem, then assign remaining space to Road/Path/Park, bounded
    by its header minimum. Preserve the existing widths at full dialog size and restore them when it
    expands. If the name reaches its minimum and the requested supporting widths still do not fit,
    retain horizontal scrolling rather than clipping a header. A differing alternate-language name
    also enables help when the visible value fits; truncated bilingual values expose both complete
    names. Help is portaled above the modal dialog, not clipped by the scrolling table or hidden
    below its overlay/content. Resizing, font loading and changed text update truncation without
    replacing focused buttons. No native HTML title duplicates this help. 18c. Only one portaled
    tooltip owns an active hover/focus at a time. Wheel scrolling rechecks the element under the
    pointer: a disabled route row that moves away loses its tooltip before another row activates
    one. Merely repositioning or resizing a superseded tooltip cannot reopen it. Keyboard focus
    remains intact, while clipped or departed anchors do not leave floating help behind. 18d. Freeze
    table capacity from the complete **unfiltered** result set, including unnamed roads and paths
    even when their display checkbox is off. Use up to 10 visible rows for preference 10, otherwise
    up to 25; a short unfiltered set can establish a shorter initial dialog. Search, unnamed
    visibility, zero matches and partial pages retain blank row space and cannot shrink/recenter the
    dialog or move its input. Reopening with a saved filter/page derives size from the full cached
    membership, so clearing that filter does not enlarge it. Reserve initial loading capacity until
    membership is known; if the user has already focused/edited the search or changed controls,
    retain that reservation for the open session. Keep the footer present and reserve its unfiltered
    caption width too. Smaller viewports retain a scrollable table with reachable heading, search
    and footer controls. 18e. Reserve viewport height independently of result rows. A zero-result
    Road Coverage or New visits table retains its header and an empty body, with slightly larger
    muted status text centered in the visible empty viewport. Do not render the message as the first
    row or add spacer result rows. Unused slots in a nonempty partial result are hidden. Viewport
    measurement uses untransformed layout metrics so dialog entry animations cannot alter its
    reserved size.
19. Closing Road Coverage reveals the existing mounted map. The X button or Escape dismisses it.
20. Clicking an entity name closes the dialog, fits its date-range geometry with a minimum 500-meter
    extent, and starts blinking it white immediately. The three-second highlight duration begins
    only after camera movement ends and MapLibre reports all requested base/Coverage tiles loaded;
    render and source events drive this check so the blink itself cannot prevent readiness, and a
    bounded fallback handles failed tile sources. Clicking an eligible visit date closes the dialog,
    selects and centers that workout in Coverage mode, and scrolls its route row into view. 20a.
    Identity fits use one direct camera transition without a flight-arc zoom-out. The same
    exact-detail/fit/blink implementation handles Stats and Road Coverage clicks. The signed-in
    frame retains center, zoom, bearing and pitch across Map unmounts, captures the actual current
    camera on movement/exit and clears it with private frame state at session/identity replacement.
    Explicit target navigation does not start a default/geolocation or all-routes camera fit before
    detail arrives.
21. Fit on map replaces Fit routes and fits raw-route bounds in Routes mode or covered
    member-segment bounds in Coverage mode.
22. Preferences contains a **Diagnostics** section with an **Enable coverage diagnostics** checkbox,
    disabled by default.
23. With coverage diagnostics disabled, Coverage hides raw GPS route layers, displays durable
    checked-route coverage, and overlays only the focused workout's attributed coverage.
24. With coverage diagnostics enabled, the Coverage button retains the route-review workflow: it
    computes and displays diagnostic evidence for only the selected route and exposes the diagnostic
    labeling controls. Considered physical segments absent from chosen evidence appear in a separate
    `#FF0000` layer at 75% opacity immediately below chosen segments. Clip each candidate to the
    union of the actual nearby observation search areas; touching one part of a long sidewalk must
    not reveal the entire OSM way. Keep disjoint nearby portions separate with the same physical
    segment ID and independent review ordinals, without bridging remote geometry between them. Each
    rejected portion has a stable review traversal ordinal and can be hovered or selected. Its
    highlight is theme-adjusted light gray rather than the bright-white chosen-evidence highlight.
    Rejected selections enable Expected and Uncertain, disabling Unexpected; chosen selections
    enable Unexpected and Uncertain, disabling Expected. Use the standard disabled palette and
    blocked cursor. Candidate length is not labeled as distance traveled. Rejected evidence does not
    inflate selected traversal/portion/segment counts or expand the chosen-evidence fit; a
    rejected-only review fits the focused raw route.
25. Ingested workouts and raw routes become available without waiting for asynchronous coverage
    matching. Production Coverage uses current durable results, identifies checked routes omitted as
    pending, failed, or unavailable, and refreshes after a committed coverage generation rather than
    running the matcher from a tile or statistics request. 25a. In production Coverage mode, each
    workout row replaces its workout-type color dash with an accessible status indicator. Current
    uses a success check, stale uses an amber clock icon, pending uses an activity ring, failed uses
    an exclamation mark, unavailable uses an x, and unprocessed uses a dash. A workout with no
    applied result is de-emphasized and cannot receive Coverage focus, but its checkbox remains
    available. After the standard tooltip delay, its disabled row action explains whether map data
    is unavailable, map data or Coverage processing is pending, or processing failed. These row
    indicators identify omitted checked workouts; a separate omission summary is not required.
    Checked transient no-result workouts are polled every ten seconds without showing foreground
    loading state; failed and unavailable no-result workouts alone do not keep polling active. Once
    every checked workout has a current or stale applied result, ten-second processing polling
    stops. While applied results are displayed, background generation checks continue at the public
    polling interval clamped to 10-60 seconds (normally 30 seconds), so committed replacements renew
    private capabilities even when readiness labels are unchanged. Both checks pause in hidden tabs
    and stop outside production Coverage mode. Unchanged capabilities are discarded without
    replacing map sources or resetting focus/camera state.
26. A failed, canceled, timed-out, or stale rematch leaves prior valid coverage visible until a
    current replacement commits.
27. Coverage processing creates bounded account-owned parent runs with one child per eligible
    workout route. New ingest cohorts may mix regions, with per-route vectors authoritative. One
    child failure does not stop sibling routes; mixed success and failure makes the parent partially
    successful. See [committed-route pipelining](#feature-pipeline-committed-routes-to-coverage).
28. Display precomputations preserve exact results for named periods, all-time history and arbitrary
    custom dates without separate year/month datasets. Compact qualification partials are
    deduplicated by display entity/workout before counts; educational grounds spanning source paths
    still count once. Regional-park context and park bounds remain independent of path exclusions.
    Metadata, workout-local dates, visibility and applied-result eligibility remain live joins.
    Logical deletion hides a workout before physical cleanup; failed rematching preserves prior
    applied coverage. Deferred, transaction-batched maintenance commits evidence and projections
    atomically. The [coverage architecture](architecture.md#coverage-and-reporting) explains how
    retained matching evidence supports these views. Canonical grouping and cache scope follow the
    contract below.

### Background Coverage Reconciliation

Background reconciliation compares route, map-catalog and matching-policy metadata to identify
necessary Coverage work. [ADR 0014](decisions/014-metadata-driven-coverage-reconciliation.md)
describes the design behind [pipeline behavior 6](#feature-pipeline-committed-routes-to-coverage).

1. Unchanged route input, catalog selection and effective matching target require no GPS scan/hash,
   region lookup, state rewrite or new Coverage job. The default 30-second reconciler idle poll
   checks only catalog-head/claim metadata. A daily 24-hour interval no longer triggers historical
   work. Executor/health control queries remain; this is not zero database traffic or UI 10-second
   job polling.
2. New or changed canonical route input triggers exact-route proof repair and eligible matching,
   including telemetry edits with unchanged point count/bounds. Catalog changes trigger
   metadata-filtered campaigns. Generation-only changes reuse exact selected IDs without GPS only
   when complete selection proof/policy remain equal; competing/unconfigured boundaries or
   configured-active presence changes invalidate selection and require full-route resolution.
3. Rules, sampling, path policy, minimum traversal and production matcher contract are an immutable
   complete job descriptor. Compare actual successful applied provenance, not preparation/enqueue or
   a later setting, before declaring a target current. A changed descriptor can reuse valid
   selection without GPS.
4. Persist real pending/unavailable selection proof so unchanged negative results do not repeatedly
   scan. Unknown history may need a bounded initial bootstrap; never infer an old negative catalog
   baseline from today's catalog. Exact retained successful immutable job history may prove applied
   work, not negative selection.
5. Interrupted ingest recovers committed handoffs and prepared tails through exact-account
   queue-only claims. Partial sealing still requires the visible root/all source siblings terminal
   and due preparation exhausted. Queue recovery preserves campaign cursors and causes no ordinary
   follow-up scan. It neither revives canceled identical targets nor bypasses established retry
   budgets.
6. Lagged replica metadata, lost leases and changed input/descriptor CAS retain durable obligations
   without applying stale results or advancing progress. Acceptance combines absence of redundant
   work beyond the former daily interval with application-attributed CPU/query evidence after
   necessary work drains; no arbitrary five-minute settlement guarantee applies while updates are
   queued.

Efficient idle reconciliation is a functional requirement; overall map-scaling capacity requires
separate workload measurements.

### Canonical Display Identity

1. A named displayed entity is unique by region plus normalized actual DISPLAY name and DISPLAY
   place. Hidden jurisdiction IDs, source kind/class, disconnected components and source UUIDs must
   not split equal named display keys. Preserve directions, accents, punctuation and suffixes.
   Normalize NFC/casefold/NFC under PostgreSQL 18 UTF8 built-in `pg_c_utf8`, with explicitly
   enumerated Unicode White_Space collapse/trim, not browser/session-locale rules. Versioned
   length-prefixed UTF-8 SHA-256 UUIDv8 identities retain normalized key fields and reject
   inconsistent collisions. Unnamed/blank sources retain kind/UUID discrimination; fallback labels
   must never merge unrelated unnamed entities.
2. Resolve membership using the selected date context over **all historically eligible sources**.
   Keep all-history names/base locality, in-range park-context precedence and current-range region
   minimum. A source with no in-range visit uses historical context/region fallback. When its key
   matches, include its entire eligible history. Union distinct workouts over all members before
   range and all-time summaries; return only groups with an in-range visit. First/latest navigation
   uses the date extremum, earliest start, then UUID. The same resolved key keeps its ID across
   ranges, but changed labels may change membership.
3. A named park and path with the same key form one group. Park-preferred representative kind/class
   is presentation only; retain source provenance. Table, hover, detail, focus and background tile
   layers agree on canonical ID, metadata, range count and bucket. Checked/focused workouts change
   rendered pieces only, never membership/statistics. Detail unions all actual in-range member
   geometry; do not invent connections across unvisited gaps.
4. Selection creation prepares a complete ready context scoped by account, generation, revision,
   dates, policy and locale. Required selection fields `coverageDisplayPolicy` and
   `coverageDisplayRevision` participate in bulk, hover and detail cache validity and stale-response
   guards. Read-only requests never rebuild. Keep eight reusable unreferenced server contexts as a
   soft limit plus all valid actively referenced contexts; deletion and rollback are atomic.
   Existing local filtering/sorting/paging, dwell, retry and click feedback remain. Server search
   applies after canonical grouping.
5. Every source input, including context-only evidence, metadata, dates/deletion, route/applied
   eligibility and region labels, defers invalidation and coalesces one revision/public-generation
   advance per affected account/transaction. Preserve both READ COMMITTED commit orders and stale
   Repeatable Read rejection, with no early ingest generation lock or eager rebuild of every date
   range. Coverage recomputation means warming/rebuilding this read model from existing evidence,
   not new route jobs. There is no OSM derivation, matcher or path-policy bump and **no OSM
   regeneration or rematching is needed**.

### Click-Highlight Follow-Up

Entity-name clicking in behavior 20 uses the canonical display identity and geometry. Visit-date
navigation and hover/table interactions share the display-policy and revision validity checks.

1. An entity-name click must immediately close Road Coverage and focus the existing map canvas, even
   while detail is loading. The map must remain usable. An uncached load shows transient
   bottom-of-map feedback with **Cancel**, visible on desktop and mobile, above other map overlays
   at z-index **7** but below tooltips at **8**. A failure or **30-second** timeout shows map-level
   **Retry / Close**, not a modal detail error. Cancel/Close dismisses feedback and returns canvas
   focus. Detail requests have no hidden retry; Retry is manual.
2. The camera must wait for exact detail geometry and its expanded fit bounds, rather than fit
   approximate table/raw bounds while loading. Once available, retain the minimum **500-meter**
   extent, **350ms** fit animation and immediate white blink. The existing **three-second**
   highlight countdown begins only after camera movement ends and requested tiles are ready,
   retaining the bounded failed-tile fallback.
3. Repeated clicks may reuse a separate successful-detail LRU cache, scoped by selection ID,
   generation, resolved dates, display policy/revision, entity kind and canonical ID, with at most
   **8 entries / 8 MiB of UTF-8 serialized JSON** and a fixed **five-minute TTL from load**, never
   extended by a hit. Serialized size is not a heap-memory guarantee; oversized detail may display
   without caching. There must be no bulk geometry prefetch. The independent hover-stats cache,
   complete-table bulk cache and client-side paging remain unchanged.
4. Only the latest request in the current selection/generation/range, deletion, workout-subset and
   mode/diagnostics/refresh context may display, fit or cache detail or initiate recovery. Context
   changes invalidate detail state/cache; supersession, abort, Cancel and unmount must not surface
   stale UI errors or cache late responses. Only successful current responses are cacheable. Reusing
   the same installed geometry avoids redundant source `setData`, while a style or source
   replacement must reinstall it. Reopening Road Coverage must cancel pending detail work, not allow
   completion behind the dialog. Late 200, 503 or 404 responses must not fit, cache, invalidate the
   bulk-table cache or automatically refresh the capability after reopen. Already-completed detail
   cache entries and highlights must be preserved.
5. A current 404 must invalidate detail and complete-table caches and leave visible **Retry /
   Close** feedback. Retry refreshes the map capability; the user then reopens Road Coverage and
   chooses again. It must not silently refresh and replay the stale click. Other failures/timeouts
   allow a manual detail retry.

### Coverage Diagnostics Overlay

Use `Coverage diagnostics | vNN` as the diagnostic card's sole heading; omit the redundant Coverage
review title. Keep equal standard top and bottom gaps around the Matched/Ambiguous/Unmatched/Runtime
cards. Separate distance, evidence class and direction with ` | `. Emphasize the numeric distance
and unit, class and direction with the normal foreground color (white in the dark theme). Show
`OSM segment ID` as muted explanatory text followed by the ID as an orange text-action link with a
hand cursor. Clicking copies only the ID, with the shared styled `Copy segment ID` tooltip and no
native title, copy icon or post-click Copied substitution.

The non-diagnostic overlay has a single compact uppercase `Road coverage` heading centered on Fit.
Remove the former Checked routes eyebrow and large duplicate Road coverage title. The first legend
color bars retain the owner-selected legend top margin and wider inter-column gap.

All noneditable Map overlay surfaces suppress iOS text selection, magnifier/selection affordances
and touch callouts, including labels, action captions, zoom controls and attribution text. Preserve
real attribution links with native link callouts enabled so Safari can show its page preview.
Editable fields retain normal text selection; explicit copy actions and map interactions work
without document-wide event cancellation.

Coverage by road uses the standard secondary-button font family, size and weight, matching Fit
routes in the left pane rather than a smaller/lighter overlay-specific type style.

Before a traversal is selected, show a shared circled question-mark icon followed by
`Select a traversal on the map to see details and give feedback.` Center the icon and text
vertically, and keep equal standard space above and below the taller element. The orange segment ID
copy link uses bold weight.

Below the distance/class/direction line, show the selected segment's public OSM tags from the same
frozen snapshot as its geometry. Sort keys alphabetically and render `key = value`, with the value
in the foreground color. Treat each pair as an indivisible wrapping unit. Use vertical bars only
between pairs on the same line; never show a leading/trailing separator after wrapping. Recalculate
line starts after resizing or font changes. Keep normal line height within the tag block and equal
standard gaps between the summary line, tag block, OSM segment line and Expected result label.
Constrain the tag group to the card's content width, retaining equal left/right insets. An overlong
pair takes its own line and clips its value with an ellipsis rather than scrolling or widening the
details grid. Keep the Expected-result button set at the same bounded width and equal three-column
tracks as Overall result, independent of tag length. Absent tags omit the block. Public tags are
returned for the owner review without being added to persisted diagnostic evidence or feedback
records.

### Matching Bounds And Diagnostic Parity

- Production Coverage and diagnostics share the same matching implementation and matching limits: at
  most **50,000 original GPS points** supplied to the matcher and **12,000 sampled GPS points per
  route** after sampling. The 12,000 limit is inclusive and is not a limit on stored raw-route
  points or imported workouts.
- Passing the sampled-point check does not guarantee completion: the route must also satisfy graph,
  evidence and execution bounds. An oversized matching input is rejected rather than silently
  truncated; the original stored route remains available.
- Matching normally uses overlapping 128-point windows. Typed graph-node or graph-edge exhaustion
  retries the same position with a 64-point window, then a 32-point window. Accepted windows overlap
  by one point without double-counting observations. Failure at the minimum window remains a
  processing-limit failure.
- Adaptive recovery retains the 2,048-node and 4,096-edge graph bounds, the same snapshot/deadline,
  and the existing connectivity/continuity rules. It neither discards arbitrary nodes nor fabricates
  coverage across gaps. Failed attempts publish no partial results. Other processing limits are
  specified in the [matching decision](decisions/009-coverage-matching-rules.md) and
  [evaluation guide](coverage-matcher-evaluation.md).
- Policies with local processing-limit recovery also handle a typed candidate density overflow at
  the existing 256-per-observation cap. Bounded smaller-window attempts isolate irreducibly
  over-limit observations as explicit unmatched gaps; coverage and supplemental repairs must not
  bridge them. This does not truncate candidates, alter source GPS or raise query/graph/output
  limits. Entirely over-limit routes still fail, and mixed database/transport/cancellation errors
  must never become successful gaps. Recovery-disabled policies retain failure.
- A road split into finer pieces must not fail solely because it needs more than a fixed number of
  graph hops. Expansion settles distances through cached edges and loads each reachable node's
  adjacency at most once. Existing node/edge, distance, query-response and execution bounds govern
  work; repeated corrections do not consume an independent layer allowance. Final atomic persistence
  must not be canceled by a competing heartbeat waiting on its own job-row lock.
- For identical input, OSM generations and effective matching parameters, diagnostics and production
  must make equivalent matching decisions and produce equivalent covered geometry, accounting for
  production's per-segment dissolution. Explicit diagnostic what-if parameters do not attest the
  unchanged production policy.
- Diagnostic request admission and HTTP deadlines remain operational safeguards, not alternative
  matching rules. A diagnostic request that expires before completion is inconclusive; it must not
  claim production matching would fail. Raising a point limit does not implicitly raise resource,
  concurrency or timeout budgets.
- Parking repair retains the established raw-support predicates, acceptance margins and candidate
  order. It may reject a certified cycling/growing continuation only when exact state/suffix
  equality and deterministic boundary choices establish nontermination. It must not replace that
  guard with a new preference for keeping already-supported middles. Ambiguous continuations keep
  the original choices and fail explicitly if bounded repair work is exhausted.
- A parking-repair state-byte bound can fail even below both point ceilings.
  `ParkingRepairLimitError` is a permanent processing limit; a generic stored
  `coverage-route-too-large` code does not identify which bound failed. A generic lifecycle `failed`
  log is consistent with that stored code, not contradictory evidence. Read-only core probes do not
  create jobs, persist diagnostics or prove successful production persistence. Dataset-specific
  probes belong only in private operator evidence; limits and matcher policy are unchanged.

### Validation

- Matching uses route quality information without discarding the source route.
- Sequence continuity, network connectivity, reliable heading, and later observations disambiguate
  intersections while preserving genuine turns.
- Account coverage cannot include another account's attribution.
- Segment identity, logical-path identity, locality identity, derivation version, and map-data
  version are retained for refresh diagnostics.
- Source attribution deduplicates by logical path/workout. Display statistics are independent of the
  checked/focused workout subset; source 030 unions distinct workouts across all context-resolved
  canonical members before summarizing.
- Road Coverage statistics use all eligible workouts in the resolved range, independent of checked
  routes; display-entity/workout deduplication precedes counts, including education identities
  combining multiple source paths.
- Bulk completion metadata must agree before caching. Limits and incomplete or failed responses
  never produce a partial table presented as complete.
- Stats validate account/session/selection liveness and current generation in the same database
  statement snapshot as the read; foreign, expired, stale or unavailable selections/entities
  return 404. The compact-fact foundation retains canonical-text matched-geometry availability and
  raw bounds independently; final canonical list/stats availability is defined by ready context
  metadata below.
- Source 030 list/stats share ready canonical metadata and an in-range-visit gate; detail separately
  requires actual matched geometry. A mixed park/path group's representative kind must not exclude
  path members or their geometry/history.

### Failure cases

- Unmatched points remain part of the raw route and do not create false path coverage.
- Ambiguous stretches may remain unmatched, and temporal or network gaps never create inferred
  connector coverage.
- Automatic region download is indefinitely deferred and disabled. Missing promoted map data leaves
  the raw route available in Routes and disables result-less Coverage focus with the tooltip **Map
  data not available**. Adding a provider-qualified region is an operator decision after storage
  preparation; successful promotion triggers reconciliation. Catalog diagnostics can identify
  unloaded regions, but production readiness is not a persisted inventory of every missing region.
  Any future auto-addition implementation must enforce download/storage bounds and single-flight
  updates before reporting a queued addition as pending.
- Matcher saturation delays asynchronous production processing. A synchronous diagnostic request
  fails quickly with retry guidance when cluster-wide matcher capacity is occupied.

### Acceptance criteria

- Given a workout traversing several segments of one locality-scoped path, including outbound and
  inbound travel, when coverage is calculated, then its path count contribution is one.
- Given El Camino Real geometry in Mountain View and Sunnyvale, when logical paths are derived, then
  the table exposes separate locality-scoped rows and attributions.
- Given only part of a locality-scoped path was visited, when Coverage renders, then only visited
  member-segment geometry appears.
- Given two disjoint portions of one locality-scoped path were visited, when Coverage renders, then
  both portions share path statistics while the unvisited middle remains absent.
- Given a workout traverses the same physical segment repeatedly in either direction, when segment
  evidence is persisted, then one workout/physical-segment match contains the dissolved geometry and
  unique covered length.
- Given a workout traverses two disjoint spans of one physical segment, when segment evidence is
  persisted, then one `MultiLineString` retains both components without covering the gap.
- Given a route proceeds straight through an intersection, when one GPS point is nearer the cross
  street, then the cross street receives no attribution without positive decoded traversal.
- Given a route genuinely turns at an intersection, when subsequent points support the connected
  turn, then both positively traversed roads receive attribution.
- Given a heavily visited logical path, when coverage renders, then fixed buckets do not force all
  low-count paths into one near-zero shade.
- Given an unnamed trail, when inspected with unnamed paths enabled, then it appears as **Trail**
  with its locality and stable identity rather than being omitted.
- Given named and unnamed paths wholly inside Yosemite National Park, when Coverage renders, then
  each path remains separately visible with `Yosemite National Park` as City/Region, unnamed paths
  use a type-specific fallback such as `Bike path`, and the park entity has no fabricated
  municipality.
- Given the date range or workout subset changes, when path details render, then first and latest
  visit remain the all-time date-only extrema.
- Given Coverage stats is open, when it is closed or View on map is selected, then the
  already-mounted map is revealed without a new MapLibre instance.
- Given sustained Coverage hover, only the stats endpoint is requested after 250ms; the popup still
  waits 750ms, including on cached returns. Moving across different entities for less than 250ms
  each makes no stats requests. Clicking its name in Road Coverage still retrieves geometry for
  fit/highlight.
- Given canvas exit or an entity change after a lookup starts, its successful response is cached
  without showing the old popup; returning reuses a cached result or in-flight lookup while
  restarting the full visibility dwell.
- Given a selection, generation, policy, revision or range change, or unmount during pending hover
  work, no late response can show a stale popup, cache stale stats or trigger stale selection
  recovery. Cache eviction and expiry cause a fresh request after the 250ms lookup delay.
- Given coverage diagnostics is disabled, when Coverage is selected, then covered geometry and
  statistics aggregate all checked routes.
- Given coverage diagnostics is enabled and one route is selected, when Coverage is selected, then
  only that route's diagnostic evidence and review controls appear.
- Given ingest commits routed workouts while coverage capacity is occupied, when Routes opens, then
  the new raw routes are available and Coverage identifies them as pending.
- Given rematching fails after prior coverage exists, when Coverage renders, then the prior valid
  result remains available and the failed update is identified.
- Given a route produces exactly 12,000 sampled points within the other bounds, both production and
  diagnostics pass the sampled-point check; 12,001 sampled points fail that check in both paths
  without truncation.
- Given more than 50,000 original points are supplied to matching, both paths reject the oversized
  input rather than matching a truncated prefix.
- Given a 128-point window exceeds a recoverable graph bound, successful 64- or 32-point subdivision
  preserves observation accounting, route order/time and map provenance; failed larger attempts add
  no duplicate evidence.
- Given subdivision cannot satisfy the graph bound at the minimum window, the route fails explicitly
  without committing incomplete replacement Coverage.
- Given identical input, target generations and effective parameters, completed diagnostic evidence
  dissolves to the same covered geometry as production.
- Given the diagnostic HTTP budget expires first, the user receives an inconclusive diagnostic
  outcome rather than a production-matching verdict.
- Given an established parking repair terminates within the bookkeeping bounds, cycle prevention
  preserves its choices and result, including valid replacement of an already-supported middle.
- Given a deterministic parking repair recreates its exact continuation without consuming new input,
  the cycling/pumping candidate is rejected and later alternatives remain available; no fabricated
  partial Coverage is committed.
- Given boundary selection is ambiguous, recurrence alone cannot reject a candidate; cancellation or
  repair-work exhaustion remains an explicit error.

## Feature: Delete Workout Data

### User story

As a data owner, I want to delete one workout or an explicit period for privacy and pipeline
retesting.

### Behavior

1. Individual deletion targets one workout ID.
2. Range deletion requires explicit inclusive start and end dates.
3. Relative date enums are not accepted for deletion.
4. Acceptance logically hides targets from Summary, Map, Coverage, Stats and exports; report
   first/predecessor history is recomputed without the hidden visits.
5. UI deletion removes visible rows and routes optimistically.
6. The worker purges the workout record, route points, attribution, detailed provenance, and
   affected aggregates after logical hiding.
7. A retry uses the original immutable workout-ID set.
8. A sanitized deletion audit retains requester, range, count, status, and timestamps.
9. The confirmation has two logical lines separated by one explicit line break. The first is **This
   workout will be hidden from view immediately.** or **These workouts will be hidden from view
   immediately.** The second is: **Workout data, including routes, workout-specific import and
   processing records, and coverage attributions, will be purged by a background task, and stats
   will be recalculated. Coverage job history will retain workout type and date. Cancel the task to
   keep workouts not yet deleted. Purged data cannot be restored.**
10. Physical deletion removes workout-owned rows, including raw/derived routes, provenance, metrics,
    processing contexts/proofs and Coverage attributions. Shared stats lose the workout's
    contribution rather than being removed in their entirety. Task/job history and source-file
    bookkeeping remain, as do immutable deletion audits. Pending targets fence concurrent imports;
    completed targets do not prevent later reimport from original input. Stale canonical report/map
    contexts become unservable on generation/revision changes and are removed by later context
    garbage collection, not directly by the deletion task. Source export files and backups are
    outside this operation.
11. Physical cleanup commits bounded batches of at most ten targets and renews the worker lease
    between batches. Retries resume the pending targets from the original request; already committed
    cleanup is not rolled back by a later failure. Timezone reconciliation follows the purge with a
    freshly renewed lease. Each batch selects the oldest remaining workout local dates first, then
    workout start time and stable workout ID to break ties. Import timestamps and deletion-target
    UUID order do not determine priority, so canceling preserves the newest remaining workout dates.
12. Coverage job history retains only the deleted workout's type and local date as a job-owned
    descriptor. A deleted Route run shows **Workout deleted** above that label, keeps its historical
    status, and offers no Map link, generation table or invented matching outcome. Missing context
    without verified deletion evidence remains **Workout unavailable**. Deleting the corresponding
    jobs also removes these retained descriptors and their events/logs.
13. A failed deletion offers **Retry** in Run detail and **Retry deletion** in its history row menu.
    It is also eligible for the current page's **Retry (partially) failed jobs** bulk action. The
    detail button uses the standard minimum action width and equal content gaps above, below and to
    its right. Running deletions also participate in the current page's **Cancel running/queued
    jobs** bulk action; queued deletions remain ineligible because restoration requires a running
    deletion job.
14. Run detail shows the standard progress caption and bar immediately below the operation details,
    using committed target progress, for example **240 of 507 workouts**. It refreshes with the
    existing active-job polling and retains the final or partial count after completion or failure.
15. A running deletion offers a red **Cancel** below its progress bar. Clicking disables it
    immediately, keeps its label stable and waits synchronously for cancellation. Its top, bottom
    and right gaps match the panel inset. Completed/canceled jobs have no Cancel action; the gap
    below the progress bar matches the heading's top inset. Canceled deletions do not offer Retry.
16. Cancellation publishes a separately committed, owner-scoped intent, preventing later batches
    from starting while allowing the in-flight batch to commit. Under the same batch lock, one
    transaction restores all remaining workouts' visibility, removes only their pending identity
    suppression, reconciles inferred timezones and records Canceled with the final deleted count.
    Completed targets remain irreversibly purged; a later import can recreate them from input files.
    If the last batch already deleted everything, completion wins instead of reporting a misleading
    cancellation.
17. Restoration failure rolls back every marker change and releases that request's intent so the
    worker resumes. An interrupted API process cannot pause work indefinitely: intents expire after
    90 seconds and worker reconciliation removes stale requests. Concurrent requests have separate
    tokens. Restoration clears optimistic Map deletion filters and refreshes affected read models.
18. A running deletion's history ellipsis menu offers red **Cancel deletion** beneath a divider,
    using the same fresh-detail eligibility and synchronous cancellation handler as Run detail. It
    remains visible but disabled while cancellation is pending, with a stable label; queued,
    completed and canceled deletions do not offer this action.
19. Bulk cancellation rechecks current-page summaries and fresh job details, excludes pending and
    terminal cancellation targets, and submits the same owner-scoped cancellation endpoint
    sequentially. Restored deletion data refreshes even when that job is not the selected Run
    detail.
20. Run detail's operation metadata uses **Workouts** for deletion jobs and **Files** for Manual
    uploads. Both values use the same total as their progress caption/bar; Manual upload's Files
    value is the original selected file count, not its source count.
21. The gap between a progress bar and its details divider matches the enclosing panel inset for
    Manual upload, Manual sync, Automated sync and Coverage update. All-sources and per-source
    summaries use the same responsive spacing. The first Files/Events/Logs divider has the same gap
    after the last completion message, progress bar, route outcome, notice frame or action button.
    Simple completion messages have equal inset-sized gaps above and below. Action buttons use
    **Retry** and **Cancel** at the same width; context-menu labels retain their descriptive
    wording.
22. Workout deletion exposes owner-scoped **Events** and **Logs**, but no Files section. Its
    requested scope is recorded once; when execution starts, the event uses **Deleting**, for
    example **Deleting 54 workouts between Jan 1, 2023 and Apr 30, 2023.** A separate successful
    completion event uses **Deleted**, including type/local date for individual workouts captured
    before purge.
23. Cancellation records its final committed count, for example **Deletion canceled after 40
    workouts (up to Apr 18, 2023).** The through-date is shown only when dated receipts cover all
    committed deletions. Logs contain one receipt per committed batch, not one event per workout;
    rolled-back batches leave no receipt. Open deletion Events/Logs refresh with job snapshots.
24. Audit metadata remains job-scoped and account-owned. Historical summaries can recover saved
    ranges/counts; missing individual labels or through-dates are not inferred. The new records
    retain existing job/account cleanup behavior. Cancel/Retry remains above records, with its
    normal inset-sized gap to the records divider.
25. Terminal workout deletion shows a simple message immediately below the progress bar: **Workout
    deletion completed successfully.**, **Some workouts were not deleted due to cancellation.**, or
    **Workout deletion could not be completed.** Cancellation with no committed deletions instead
    says **No workouts were deleted due to cancellation.** The message uses the standard inset above
    and below; detailed issue frames remain available. Queued and running jobs, including a pending
    cancellation, do not show terminal completion feedback.

### Validation

- Only the account owner can delete targets.
- No `confirm` API parameter is required.
- The UI requires an explicit confirmation dialog.

### Failure cases

- Failed cleanup keeps targets hidden.
- Failure creates a Delete failed error notification and redacted logs.
- Retrying cannot include workouts ingested after the original request.

### Acceptance criteria

- Given a range deletion, when accepted, then later queries exclude the fixed target set.
- Given cleanup failure, when the user reviews Data Sync, then a retry and relevant logs are
  available.
- Given successful physical deletion and a later ingest of the same provider/fallback identity, the
  input can create a new workout UUID while the prior deletion audit remains unchanged. This also
  applies to replacement sources under the provider-identity contract. An automated sync can
  therefore recreate deleted workouts when their export files remain in its configured source.

## Feature: Monitor Jobs And Diagnostics

### User story

As a user, I want progress and safe diagnostics for asynchronous operations.

### File Outcomes And Processing Progress

These rules apply to Automated sync, Manual sync and Manual upload runs, both at the all-sources
level and within each source or upload batch. File processing and workout changes are different
units. Distinguish three non-failure file outcomes:

| Outcome | Meaning | Files Processed | Files Skipped |
| --- | --- | --- | --- |
| Skipped without parsing | A valid existing checkpoint and the selected sync policy establish that this file does not need parsing again. | No | Yes |
| Processed, unchanged | The file was parsed successfully, but its workouts require no inserts or updates. | Yes | No |
| Processed, imported or updated | The file was parsed successfully and at least one workout was imported or updated. | Yes | No |

**Files Processed** counts completed processing attempts, including the second and third categories
and attempts that fail to read or parse the file. Increment it when the attempt reaches a success or
failure outcome, not merely when it starts. An unchanged workout does not make its containing file a
skipped file. A file may contain both unchanged and changed workouts; it is still one processed
file, with the finer breakdown in Workouts Imported, Updated and Unchanged. Rejected workout records
remain a separate workout-level count.

Source eligibility follows validated discovery metadata/checkpoints, not filename or file length
alone. An export can be rewritten with different bytes yet normalize to the same workout state. It
must be parsed again when its source identity changes, and then counts as processed with unchanged
workouts rather than a checkpoint skip.

**Files Failed** counts files that could not be read, parsed or processed. Processing failures also
belong to Files Processed: these are overlapping stage/outcome counts. For Manual upload, Files
Failed additionally includes failed transfers, which never reached processing and are excluded from
Files Processed. The API's `uploadsFailed` identifies that transfer-only subset. Canceled and
unattempted files do not become processing attempts or failures merely because the run stopped.

A partially successful Manual upload shows **Some files could not be uploaded or imported.** in the
Run detail completion notice, including when that outcome is projected from a stored successful job.
It uses the same notice composition as a fully successful completion.

Run detail's file-progress numerator is **Files Processed + uploadsFailed**. For configured-source
sync, there are no transfer failures, so progress equals Files Processed. Equivalently, progress is
successful processing plus all file failures, counting each input once. Do not add Files Failed to
Files Processed again: that would double-count read/parse failures. Successfully parsing a file
whose workouts are unchanged advances progress just as parsing one with new workouts does. A full
bar means the selected processing scope has reached outcomes; it does not imply that every file
succeeded or that subsequent Coverage, time-zone or cleanup phases have finished.

- **Automated sync and incremental Manual sync:** discovery freezes each source's in-scope candidate
  actions. The denominator includes files selected for processing, excluding metadata/checkpoint
  skips before parsing. It is established from that frozen plan, not reduced one skip at a time as
  the worker walks the source archive. A run scanning 1,709 files, skipping 1,705 and successfully
  parsing four shows **4 of 4 files**, Files Processed **4** and Files Failed **0**, even if some of
  those four files produce only unchanged workouts. All-source progress aggregates these processing
  scopes; an undiscovered source keeps the combined scope unknown rather than exposing a partial
  denominator as complete.
- **Bounded Manual sync:** apply the inclusive file-date bounds before discovery accounting. The
  usual skip policy excludes already successful unchanged files. With **Reprocess all files in this
  date range**, all eligible files are selected for parsing, including previously successful files;
  they count as processed even if their workouts remain unchanged. Retries retain the established
  retry/checkpoint rules and use their own frozen processing scope.
- **Manual upload:** the denominator is the original selected file count for that batch. Successful
  transfer alone does not advance processing progress. Child discovery and later phase updates must
  never replace that denominator: processing 63 of 90 selected files cannot display 63 of 63 or a
  temporary full bar. After checksum verification, a matching account-scoped complete receipt can
  skip parsing while all its workouts remain available. Otherwise parse independently of filename
  history or source incremental options. A skipped upload counts once toward completed file progress
  and separately as Files Skipped, not Files Processed or Workouts Unchanged. Selecting 80 files,
  successfully parsing 75 (including 25 whose workouts are unchanged), and failing to transfer five
  shows **80 of 80 files**, Files Processed **75** and Files Failed **5**. Read/parse failures count
  in the same failure field.
- **Cancellation:** retain the established denominator and the outcomes actually reached. Canceling
  an 80-file upload after four successfully processed files and no failures remains **4 of 80
  files** after cancellation and scratch cleanup. Do not advance progress for canceled or
  unattempted inputs. Retain committed workouts. Acknowledged cancellation is **Canceling**;
  terminal cancellation is **Canceled**, with no lingering disabled action for a command initiated
  elsewhere.

- **Abandonment:** an unfinished upload that expires after file-transfer activity stops uses the
  same fenced stop and cleanup machinery, but its terminal job status is **Abandoned**, in gray like
  Canceled. History has separate Abandoned and Canceled filters. Explicit cancellation remains
  Canceled; completed child work remains Completed. While active workers unwind, the nonterminal
  request can still show Canceling. Retain the original file total, completed outcomes, committed
  workouts and Coverage handoffs. Abandoned uploads cannot resume or retry in place; selecting files
  again starts a new upload. The API preserves canceled execution evidence and exposes abandoned
  through `displayStatus`, derived from the persisted batch reason. A late repeated cancel request
  must not overwrite that reason. Abandonment and followup scratch cleanup share the configured
  inactivity policy, without an additional raw-data retention wait.

Manual upload cancellation acknowledgement is separate from terminal cancellation. Persist an
account-scoped cancellation intent without waiting for the ingest transaction's job/session write
locks or recursive job-tree updates. Return the acknowledged input-session receipt promptly so the
Upload dialog closes; do not wait for processing or scratch cleanup. Run detail and history derive
**Canceling** from that durable intent while the stored job is still nonterminal. No minimum visible
Canceling delay is required if the job genuinely finishes before the next refresh.

The intent immediately blocks new transfer acceptance, dispatch, owner resolution and ingest write
capabilities. Background reconciliation propagates cancellation to batches, unstarted files and the
job tree. Workers observe the intent before attempting heartbeat renewal, which may otherwise wait
behind an active ingest transaction. Already-started transactions can unwind or finish their atomic
commit; retain committed workouts and their Coverage handoffs. At the terminal boundary, reconcile
imported/updated/unchanged counts and known route counts from durable import receipts, not just the
last progress report. A canceled file may therefore contribute committed workouts even though it
does not count as a completed file. Unknown historical route facts remain unknown.

A partially successful upload notifies with **Workout import completed with errors.** and **Some
files could not be uploaded or imported. Review the upload task for details.** This includes failed
transfers as well as failed processing; do not imply that every failed file had already uploaded.

Explicit cancellation suppresses that upload's later completion notification, including residual
success while propagation is pending. Do not remove a legitimate completion notice for an earlier
successful upload merely because a different upload was canceled.
- **Unknown or empty scope:** before discovery establishes the scope, show **File total not yet
  known.** rather than a fabricated count. A known empty active scope says **No files need
  processing.** Terminal empty scopes omit the numeric bar; completion activity explains that no new
  data were imported. Historical runs use their retained discovery/checkpoint data without rewriting
  their original stored counters or outcomes.

Data Sync progress tracks use an explicit 8px painted thickness at the standard 16px root size
(`0.5rem`), matching the iPad appearance across desktop and tablet browsers. Normalize the native
progress-control appearance rather than relying on platform-specific painting inside a taller layout
box; retain native progress value/max semantics and the existing accent color.

Run detail's orange fill has static diagonal hatching: equal 10px bands and gaps, slashes at 30°
from horizontal, and 85% base orange with a 15% black overlay in dark theme or white overlay in
light theme. Use a continuous repeating gradient, preserve the 8px height and rounded ends, and do
not animate the hatching. The unfilled track and progress values are unaffected.

The filled edge has its own rounded cap at every nonzero partial value, not only when it reaches the
track's rounded 100% endpoint. Use an explicit fill radius rather than inheriting through a
browser-native progress control's internal wrappers; 0% retains the empty rounded track.

After the source-discovery phase and the initial **Ingest progress was recorded.** entry, write an
info-level discovery summary to both Events and Logs, before parsing starts. Use lowercase numeric
metadata keys **`scanned`**, **`skipped`** and **`processing`**. The message can read **scanned:
1,709; skipped: 1,705; processing: 4.** `scanned` counts supported, in-scope file candidates;
`skipped` counts frozen no-parse actions; `processing` counts the remaining eligible files, not
concurrent workers. A resumed attempt excludes already completed processing from this last count.
Keep archive discovery information here rather than inflating the main processing bar.

Route-analysis phase entries record both entry and progress acknowledgements. For an input with one
imported route, **Analyzing map data for imported routes.** can appear with `current: 0` when work
starts and again with `current: 1` when that route's readiness preparation is acknowledged. These
are progress snapshots, not duplicate Coverage matching passes. **Analyzing map data for existing
routes.** begins reconciliation of previously stored source routes that may need updated readiness
or proof; its initial zero counter does not assert that no stored routes exist. The follow-up
Coverage job performs map matching. Manual uploads reuse this lifecycle per file/source-owner child,
so the phase-entry/progress pattern can repeat for each file.

Manual upload emits one batch summary on its root job to both Events and Logs after transfer
receipts settle. Use lowercase numeric metadata keys `files_selected`, `uploads_failed`,
`files_processed` and `files_remaining`; omit source-discovery terms such as `scanned` or `skipped`.
The values are the registered selection size, failed transfers, completed processing attempts
(successful or failed), and accepted files still waiting or processing. Failed processing attempts
are not remaining work. For example:

```text
files_selected: 26; uploads_failed: 4; files_processed: 8; files_remaining: 14.
```

If those eight attempts include seven successes and one parse failure, Run detail shows Files
Processed **8**, Files Failed **5** (four transfers plus one parse failure), and progress **12 of
26**. Derive these values from durable inventory, not scratch directory enumeration. Processing can
already be underway when the one-time snapshot is written. Do not repeat it per file, after later
file completions, or during recovery/maintenance. A batch canceled before the snapshot is ready does
not announce more processing. Completed batches are not backfilled with a fabricated earlier
snapshot. Configured-source summaries retain their per-source `scanned`/`skipped`/`processing`
format.

### Upload Registration And Dialog Errors

Before registration succeeds, offer equal-width normal Cancel and primary Retry actions. Retry is
disabled while registration is pending. Selecting files while already offline is a registration
failure, not a paused transfer: show the notice **Upload could not be started. Please try again.**,
leave file rows unattempted and enable Retry. Do not show paused icons or a reconnecting notice for
an upload that has no registered session. Normal Cancel dismisses locally and aborts registration;
it does not wait for remote cancellation or initiate another registration.

Retry re-registers the same selected files with the same idempotency request ID. Repeated failure
returns to the same notice and controls. After a usable registration succeeds, begin transfers and
replace the pair with the red Cancel action. No file PUT starts before registration. An unexpected
error after transfers started must not be mislabeled as a startup failure.

All upload dialog-wide messages use framed notices; terminal session/client-stop notices use the red
frame. An error notice takes precedence over a reconnect/capacity banner. Registered-session
cancellation offers the initial red Cancel attempt plus one in-place retry. Failure uses
**Cancellation was not acknowledged. Please try again.**, retaining Cancel after the first failed
attempt and the same notice while retrying. If both attempts fail, retain that message and offer
Done so the user can dismiss without claiming that remote cancellation was acknowledged.

Terminal rejections without proof of expiry use **Invalid upload session. Select the files again to
start a new upload.**. Reserve the expiry notice for abandoned/expired session data or an explicit
unambiguous server expiry rejection, while retaining the separately specified provisional offline
estimate. HTTP status alone does not prove expiry. Reconcile available session data before choosing
the message. Never display raw server/problem details such as manifest validation, request-ID
conflicts or internal fencing terminology in dialog notices or file tooltips; diagnostics remain
available to the backend. Invalid registration responses use the same retryable startup flow.

### Temporary Upload Network Interruptions

An upload can recover a temporary network outage while its page remains open and retains the File
objects and original request/session identity. This is continuation of the same open-page queue, not
resumability after closing or reloading. Keep the captured concurrency and batch order.

When connectivity is lost or transfer receipts cannot be checked, pause admission of new files and
abort client requests only for confirmed offline state, or individually stalled requests after
repeated failed connectivity probes. A single transfer or receipt-query error does not establish
that healthy peers lost connectivity; reconcile that file without aborting the other requests.
Affected rows become neutral **Interrupted** with explanatory tooltips; remove transferring spinners
and bars. Keep unstarted rows pending. Say that uploads are paused and waiting to reconnect, without
asserting a server status that the offline client cannot know. Keep accepted receipts green. Cancel
still requires durable server acknowledgement.

HTTP 429 scratch-space/admission rejections are authoritative capacity waits, not network failures.
Show a neutral spinning **Waiting for capacity** icon with a question-mark cursor and the tooltip
**Waiting for storage to become available**. Hide the transfer bar until a server receipt confirms
admission; browser byte progress alone does not establish admission. Capacity polling does not
consume network retries or increment transfer attempts. Do not fail an unadmitted slot merely
because another request is reconnecting or the browser briefly goes offline. Reserve enough disk
headroom and in-flight space; let processing/cleanup free capacity rather than exhausting the shared
scratch filesystem.

Status icons, including their help triggers, stay vertically centered and retain the same row height
as completed rows. Switching among spinner, pause, failure and success must not change the height
used for whole-row auto-follow or clip the highest started row.

Track the highest started ordinal monotonically in rendered state so concurrent replacement waves
cannot leave following aimed at an earlier callback. After retry exhaustion releases five slots, the
highest of the five newly started rows must be wholly visible. Activating status help is not a
manual-scroll command and must not disable following. Wheel input, deliberate swiping (including a
swipe starting on status help), scrollbar interaction and scrolling keys retain precedence. Resume
following the latest ordinal after ten seconds without manual input or scrolling, including
momentum. A held touch or scrollbar gesture keeps it paused until release. Progress/status updates
do not shorten that pause, and resumption does not require another progress event.

When Run detail and Task history display the same job, both render the latest accepted shared
status, file/workout counters and route counters. Either request can advance that snapshot. An older
server snapshot or older overlapping request cannot roll either panel back. Preserve detail-only
context and independent history paging/filtering; sharing counters does not invent missing fields or
add a job to an unrelated history page.

The capacity notice reads **Waiting for temporary processing storage to become available on the
server...**. A request whose admission has not been confirmed uses a neutral spinner with the
distinct tooltip **Waiting for server to admit transfer**; do not imply a storage rejection without
one. Start its receipt check after 500 ms, then read only that file's receipt every two seconds
while admission remains unknown. Do not repeatedly download the entire session manifest. Stop these
checks when admission is confirmed or the request ends. If bytes have not advanced for 30 seconds
and the server still reports pending input, interrupt only that PUT and reconcile it through the
normal retry budget, even when heartbeats are healthy. A single stuck request is not a general
outage.

After reconnection, revalidate the session and reconcile interrupted slots before continuing their
queue workers. Preserve an already accepted receipt even if its response was lost. Wait for a live
receiver to close and remove partial input before retrying. An isolated network error can retry
without missed heartbeats, and paused transfers can retry after an outage abates. Capture
`ui.dataSync.fileUpload.maxRetriesPerFile` (default **1**, range 0–10) per session; the server
enforces that budget using idempotent retry reservations and fences delayed earlier PUTs. Restart
bytes from the beginning using the same registered file. Keep retryable slots pending so input
cannot seal before recovery resolves them. After the budget is exhausted, fail that file and
continue its peers. Do not announce retries or show attempt counts in the Upload dialog: returning
from pause to a spinner and resetting the progress bar is sufficient. Parsing failures are not
network retries.

Retain transfer attempts for successful and failed files in the backend, including interrupted
requests that never reached admission. Capacity rejections and accepted-receipt replay do not add
attempts. Reveal the count only in Files' generic upload-failure detail: **File could not be
transferred after 2 tries. Upload it again to retry.**, using the actual count and singular **try**
when appropriate. The lost-connection detail is **Connection was lost during file transfer. Upload
it again to retry.** Keep counters out of normal upload receipt fields.

The Upload dialog's generic transfer-failure tooltip is **Transfer failed | Upload again to retry**,
shared by receiver failures and finalized lost-connection interruptions. Normalize older server
wording and the prior generic tooltip for display, including the no-detail fallback; retain
diagnostic distinctions in the backend. Do not expose arbitrary backend failure text as a tooltip.
Keep temporary/session interruption help and the separate Files-list attempt-count detail intact.

`api.fileUpload.abandonedTTL` is the single transfer-inactivity policy, default **30m**, shared by
API and worker. Registration starts the initial window. Successful admission, received-byte activity
and durable acceptance renew it; byte activity is checkpointed at most every five seconds (more
frequently for short configured windows). Heartbeats run every 15 seconds while connected but do not
renew transfer activity. Neither receipt reads, metadata retries, storage-capacity rejection polls
nor ongoing ingestion extend this input deadline. The offline notice reads **Network connection
lost. Uploads are paused while the app tries to reconnect...**. Interrupted rows use gray pause
icons with **Transfer interrupted | Waiting to reconnect** help.

Keep that single reconnect notice stable while a known outage is being checked, then remove it when
connectivity is confirmed. Do not flash an internal connection/file-checking notice, show technical
receipt terminology, or stack it above a capacity notice. Isolated file reconciliation does not add
a transient global banner; row status/help carries that feedback.

An expired, canceled or abandoned session cannot be revived. On server-confirmed terminal failure,
stop spinners and polling, offer Done, and present expiry as a red-framed notice: **Upload session
expired. Select the files again to start a new upload.** Unresolved attempted rows, including
interrupted and storage-waiting rows, use red failure circles with helpable **Transfer interrupted**
tooltips. Preserve accepted files' green success and existing per-file failure details;
never-started queued files remain unattempted. Late interruption callbacks must not turn terminal
rows gray again.

Session receipts include `abandonedTTLSeconds`, `expiresAt` and `serverTime`. Use the reported
remaining window to avoid assuming synchronized clocks or hardcoding a 30-minute client timeout.
Combine it with advancing local progress on server-admitted transfers to estimate expiry during an
outage, discarding progress from known capacity-rejected attempts. At that estimated deadline, show
the same red-framed notice and failed attempted rows with Done, rather than continuing the
reconnecting notice. This is a provisional presentation: keep polling while the dialog remains
visible. On reconnection, authoritative receipts correct accepted/failed outcomes; a still-live
session clears the estimated error and restores Cancel/recovery, while confirmed abandonment becomes
terminal and stops polling. Done dismisses the dialog and stops further checks. Without reported
timing, wait for server confirmation rather than guessing a policy. Closing the page still abandons
an unfinished session once transfer inactivity expires; cancellation or lost authorization can end
it sooner. The worker first commits abandonment and cancellation state, then claims filesystem
cleanup once no live receiver/dispatch leases or queued/running ingest jobs remain. There is no
second 24-hour retention period or fixed post-abandonment delay. Processed inputs continue to be
reclaimed normally before expiry, and deleting raw scratch data does not delete workouts, file
outcomes, attempt counts or job history. Move any former `worker.fileUpload.abandonedBatchTTL`
override to the API-owned path.

Each raw receiver has a **30-second read-inactivity timeout**, refreshed by incoming bytes and
bounded by the existing 15-minute receive limit. A closed receiver's failure receipt releases its
claim without waiting on ingest session locks. Maintenance seals settled input if the HTTP request
could not do so. Successfully accepted bytes remain exclusive, checksum-validated and immutable.

Pipelining must not couple long ingest work to unrelated file acceptance: input admission checks
immutable receipts and cancellation intent without retaining session/batch/file row locks for the
ingest transaction. Required source, job, generation and write-capability fences remain. Coverage
matching uses its own targets/cohorts; it does not hold upload inventory locks during matching. A
100% client bar still awaits durable acceptance, but ongoing ingestion must not unnecessarily block
that acknowledgement or the heartbeat.

The last file uses the same durable receipt boundary as every other file. Its HTTP response must not
seal the batch/session or wait for end-of-input state transitions. Maintenance seals resolved
inventory afterward and records its one-time summary. All selected receipts being resolved is
authoritative input completion, even if a delayed maintenance pass observes an expired heartbeat; do
not abandon an already fully transferred/resolved selection just because its page stopped
heartbeating after Done. Partial selections with unresolved transfers retain the ordinary expiry.

### Behavior

1. The SPA fetches immediately after commands. While a Queued, Running or Canceling job is shown in
   the selected detail, visible history page or Data Sync summary, the relevant detail, history and
   summary refresh at most every 10 seconds, or faster if configured. History must notice terminal
   cancellation without waiting for a follow-up job to appear or change the summary. Idle history
   and summary retain the configured interval, default 30 seconds. Hidden tabs pause interval reads;
   returning to the tab refreshes stale data. Terminal ingest detail stops interval polling.
   Terminal Coverage details that can change retry eligibility retain their configured interval.
2. Job details show hierarchy, status, counts, attempts, safe events, and timestamps. The panel's
   cancellation button is labeled **Cancel**; its local pending request uses **Canceling...** and an
   acknowledged cancellation hides the action as usual. During initial retrieval, Manual sync and
   Automated sync reserve equal half-width panels until the snapshot establishes their
   source-dependent sizing. On phone layouts, Automated sync keeps Interval, Sources enabled, Stale
   after and Next run in two columns. Three-column ingest result grids give Files processed extra
   width from the third column, including all-sources and per-source results, so `2 (1717 skipped)`
   stays on one line at the 440px reference. Coverage result grids slightly narrow both later
   columns so Routes processed stays on one line. Smaller widths may wrap without hiding data or
   shrinking its type. Give ingest's first track additional room from the third rather than leaving
   the skipped-file example tight. Metadata/result/freshness field grids share label and value rows:
   bottom-align shorter labels against the last line of wrapped labels, and align their values.
   Automated sync help markers sit 1px higher without enlarging the label row or its normal
   label-to-value gap; retain their tooltip interaction targets.
3. Parent cancellation cancels queued children and cooperatively stops running children.
4. Completed child data is not rolled back by parent cancellation. Acknowledgement fences new input
   and cancels unstarted work immediately; an active execution becomes terminal after its resources
   are closed. An already-stopped execution whose cancellation arrives later must settle while its
   worker still owns the lease, rather than idling until lease expiry. Expiry recovery remains a
   fallback for a lost or superseded worker. General worker cancellation checks run at most every 10
   seconds; stopped-execution checks run independently of subsequent work. Committed routes retain
   their Coverage handoffs. Cancellation seals the final partial cohort; normal batches use the
   configured route limit (25 by default), and a retry includes only eligible failed routes from the
   preceding attempt.
5. Retry creates a new job linked to the failed job.
6. Owners can view security-redacted logs for their jobs.
7. Admins can view logs only for admin-owned system jobs. For Manual upload, Files reads the full
   registered inventory in original selection order, not only files that reached source ingestion.
   Label the origin **Browser uploads**. Successful entries stay **succeeded**; distinguish **upload
   failed**, **processing failed**, **upload canceled** and **processing canceled**, with
   waiting/uploading/processing labels for live entries. Missing or interrupted transfers in an
   abandoned session show upload failed; accepted inputs stopped during processing remain processing
   canceled. Preserve already successful/failed outcomes. Configured source identifiers are omitted
   where none applies; do not invent one for a failed transfer. Cleanup does not remove the retained
   file inventory from this view. **Show failures only** includes upload and processing failures,
   excludes canceled entries, and uses the inventory failure count even when retained abandonment
   metrics differ. Filter/paging totals share that classification, including empty pages. **F**
   toggles the checkbox only while Files is open and enabled, choosing the current paging region
   when multiple lists are open. It resets page one like a pointer toggle, ignores text
   entry/modifiers/modals, and leaves Map's F shortcut intact. Closed Files lists do not own the
   key. Files, Events and Logs disclosure headers suppress text selection and the touch text
   callout; expanded list items retain ordinary text selection.
8. A coverage Run detail shows routes total, processed, succeeded, failed, canceled, and superseded,
   plus each authorized workout route's status, attempt, duration, and safe failure category.
   Persisted parent lifecycle remains monotonic internally. For the user-facing Task history and
   detail status, an unfinished Coverage parent is plain yellow `Running` only while it has a
   running child and plain light-blue `Queued` while it waits for the matcher; polling keeps this
   scheduler presentation current. No separate Matcher column is shown, and run-detail parent and
   route badges remain one-word badges. It never shows route coordinates.
9. Coverage retries form one linear parent chain. Run detail identifies the current attempt and
   provides ordinal navigation across First, Second, and every subsequent retry through the latest
   attempt.
10. Retrying a failed or partially successful coverage parent includes only eligible failed or
    canceled routes from its immediately preceding attempt. Successful and superseded routes do not
    rerun, and a non-latest parent cannot fork the retry chain.
11. A failed or partially completed Coverage parent displays green **Superseded** when every
    historically unsuccessful route has proven current Coverage, or a latest chain head has a
    complete set of current successes and authoritative queued/running replacement targets. Pending
    replacements retain the existing non-latest retry-chain guard. This is a derived display status,
    not a rewrite of that attempt's stored execution status, results or timestamps. Individual
    routes still show the Failed or Canceled badges recorded by that attempt.
12. Coverage Run detail exposes advisory current retry eligibility and a safe explanation. When
    nothing remains eligible, Retry is disabled with a reason; fully resolved history explicitly
    says no action is needed. Pending supersession instead explains that matching may still be
    pending and links the replacement targets; it never claims queued work has completed. The
    current-success count excludes pending routes. Current-Coverage links lead to the owned runs
    providing the route results or complete superseding target set, separately from retry-ancestry
    links. 12a. A non-latest Coverage attempt shows **Retry unavailable—a newer retry exists. Open
    the latest attempt in this chain: XXXXXXXX**, where the uppercase eight-character ID links to
    the authoritative latest retry's full job URL. Do not infer the latest attempt from the root,
    previous attempt or an unordered successor list; if its ID is unavailable, retain the
    explanation without fabricating a link. Retry ancestry, previous-attempt, latest-attempt and
    current-Coverage links in the info area use the standard accent color without underlines,
    preserving keyboard focus and navigation. 12b. Only **Retry unavailable** is bold in that
    notice; its em dash and following explanation use normal weight. 12c. Data Sync remembers the
    last successfully viewed run in page-session memory, regardless of operation or parent/child
    status. Explicit job URLs still take precedence. Returning to the tab shows that run, resets
    content scroll to the top, collapses Events/Logs and resets Task history to page 1 while
    retaining its filters. Pending artifact/history scroll restoration must not move the returned
    view. Other tabs retain their established scroll behavior. Refresh or a new authenticated
    workspace clears this remembered selection; unavailable or purged selections fall back safely
    without retaining private stale details. 12d. With no remembered or explicit selection, the
    server chooses an owned, displayable parent from current retry-chain heads, in this order:
    oldest Running; newest Failed/Partially succeeded whose finish is within the past 24 hours;
    oldest Queued; newest manual/automated ingest; newest parent of any supported operation.
    Oldest/newest refers to creation time, with stable ID ties; finish time defines the inclusive
    rolling 24-hour failure window. Displayed Coverage waiting/currentness semantics apply, so
    matcher-waiting parents count as Queued and resolved Superseded failures do not gain the
    recent-failure priority. No initial selection is a route/source child or source-connection-check
    task. Task-history display caps do not limit direct remembered or default detail access.
13. A route has one authoritative current target, but may appear in several historical jobs/chains
    after genuine input, map-generation or matching-policy changes. Supersession does not authorize
    fabricated retry links or deletion of history. Queued/running replacement proof requires the
    current target pointer, matching account/workout, current input revision/digest, target
    generation vector, rules/sampling/path policy, current matcher contract, active parent and
    non-deleting workout/source. Cancel-requested, failed, foreign, missing or mismatched
    replacement proof does not qualify for green Superseded presentation.
14. History status filtering uses the displayed status before counting and pagination. The
    Superseded filter selects resolved historical parents; Failed and Partially completed filters
    exclude them. Coverage detail and history, including empty filtered pages, continue refreshing
    when independent work can change terminal-parent eligibility/display state or totals.
15. Run-detail Files, Events and Logs headers use compact 24px orange SVG disclosure chevrons from
    the same primitive as Consistency, preserving open/closed orientation and whole-header
    activation. Do not use font-dependent plus/minus markers. Pagination retains current rows and
    controls while a requested page loads. Full pages reserve the measured list height; only a
    loaded final partial page releases it. Cached page changes anchor the controls immediately even
    during background refetch. Deliberate scrolling overrides automatic anchoring. A failed request
    retains the displayed page and disables navigation until Try again succeeds, rather than
    skipping a page. Closing the disclosure or selecting another run cancels pending scroll
    restoration and isolates its page data. 15a. Each successful run-detail refresh also refreshes
    the open Files page, including when the detail response is unchanged. When the job or a source
    child has recorded ingest activity, also refresh the open Events page, including the final
    successful detail refresh after the job becomes terminal. Preserve disclosure pages, the Files
    failure filter and scroll position; mark closed Files and applicable Events pages stale without
    fetching them. Logs remain manually refreshed. Opening or paging Files on an active run also
    refreshes the run counters. Failed detail refreshes do not initiate Files or Events refreshes.
    These remain separately sampled HTTP responses, not an atomic multi-endpoint snapshot.
16. Manual and Automated sync show the actual current ingest activity after file counters and
    results, whether zero, one or many files were processed. File-counter completion does not imply
    job completion. Source details show their own activity; the root repeats the single active
    source's activity or labels each active source separately when several are active. Cancellation
    and terminal status take precedence over the last recorded phase.
17. Task history Operation and Status controls use the same spacing between controls as their top,
    bottom and right insets. Both selection panels share one anchor spanning the full filter row:
    Operation's left edge through Status's right edge, 12px below the row. Long lists scroll in
    place. Radio selection, arrow-key navigation, Escape dismissal and page-reset/filter semantics
    remain available. 17a. Order the Operation choices as All operations, Manual sync, Automated
    sync, Coverage update, Workout deletion. 17b. History rows match Workout log row height and use
    a right-aligned ellipsis action cell of the same width. Redistribute the saved link width
    proportionally among the other columns. Clicking a non-control part of the row or pressing
    Enter/Space on its focus target performs View detail once. Menu interactions must not activate
    the row. Mobile cards provide the same row/action choices. Phone task cards remain open and
    reuse Summary detail-card label/value typography. Show Started above the date, a shared filled
    status badge at upper right, and the ellipsis at bottom right with the table's action insets.
    Keep compact spacing between field rows and align the bulk-action ellipsis with card ellipses.
    Above task cards only, tighten the bulk-control-to-first-card gap by 3px; retain normal card
    gaps and table-header action spacing. Card and non-table card-list action popups align their
    right edge flush with their trigger; proper table row/header popups retain the existing slight
    left inset. Both contexts retain shared vertical offsets, side flipping and viewport collision
    handling. 17c. Reuse Workout log's ellipsis button and popup sizing/alignment/offset. Always put
    View detail first, with a divider below it only when another menu action is present. Query
    authoritative parent details only when opening the menu, then use the same action policy as Run
    detail for Cancel run, Retry run or Retry deletion, including cancellation, supersession and
    retry-chain guards. Pending/failed reads cannot enable stale commands. Commands capture the
    chosen job ID, use session CSRF, refresh the relevant caches and cannot double-submit;
    inactive/unmounted completions cannot redirect or focus another workspace. 17d. Prepare
    authoritative menu choices before making the popup visible. Cached commands or a loading-only
    partial menu must not flash during a refresh. Pending preparation can be canceled by outside
    interaction, Escape, blur or tab exit; a late response cannot reopen it. Freeze prepared choices
    for that open menu. 17e. On a requested run change, retain the accepted detail card at full size
    and make it inert until the new complete response is ready, then swap content in place. Do not
    erase it or insert an intermediate short loading panel. Pause old artifacts during a cross-run
    handoff without turning Logs into automatic reads. Once rendered, focus without native scroll;
    if the detail top is outside the content viewport, position it at the viewport top plus the
    inter-panel gap, clamping naturally when there is insufficient scrollable content. Background
    polling, inactive tabs and superseded requests must not repeat this landing. 17f. The Task
    history action-column header has an ellipsis aligned above row ellipses. Its menu has an
    all-caps column-header-style **Jobs on this page only** label without a divider beneath it,
    followed by **Retry (partially) failed jobs** and **Cancel running/queued jobs**, scoped to
    eligible jobs on the currently shown filtered page. Align the heading's text left edge with
    action text, and balance visible space above/below the heading against the first action's
    centered text inset. Use the same authoritative detail/action policy as row menus: retry
    includes Failed/Partially succeeded runs with enabled Retry run, not Canceled runs, superseded
    runs, old retry-chain attempts, route children or Retry deletion. Cancellation includes
    Running/Queued runs with enabled Cancel run, excluding pending cancellation and operations
    without cancellation support. A mobile history toolbar exposes the same actions above cards.
    17g. Prepare complete fresh eligibility with at most four concurrent detail reads before opening
    the bulk menu. A failed read offers Reload actions, not guessed commands. Submit accepted
    targets sequentially through the existing CSRF- protected endpoints, sharing the single-command
    lock. Preserve page/filter and detail navigation. Refresh affected snapshots/details and report
    **Retry all accepted.** or **Cancel all accepted.** only when every submitted command was
    accepted. Partial failures report accepted/rejected counts; authentication or CSRF failure,
    changed owner context and unmount stop further dispatch. Popup preparation cannot reopen after
    Escape, blur, tab/filter/page change or unmount. 17h. `ui.dataSync.taskHistory.maxVisible`
    (default1000, allowed0..1000000) and `maxAgeDays` (default180, allowed0..36500) are display-only
    server controls; zero disables the corresponding limit. After selecting owned top-level jobs and
    the latest retry attempts, apply the rolling24-hour age cutoff against Started (Created for
    unstarted jobs), then take the newest jobs by Created/id. Apply operation/display-status filters
    and pagination within that window. Counts and last-page sizes describe that filtered window. No
    records are purged, and direct owned job details, events, files, logs and retry navigation
    remain accessible outside the window. 17i. Task history uses the owner's preferred page size,
    not a fixed 25. File/event/log subpages use 10 records for preference 10 and retain their
    25-record cap for other preferences; cache keys and retained page heights cannot mix those
    sizes. A changed preference resets to page1 with a distinct cache key; replies for the old size
    cannot replace the new page. If polling or a visibility-window change reduces the last page,
    return to a valid page. Bulk commands act only on the current filtered page at that preferred
    size; page size does not change routes per Coverage job, which remain controlled by
    `worker.coverageBatchSize`.

All date-entry fields use the shared DateInput, including manual sync and the Custom date range
dialog shared by Summary, Map and Stats. Replace the small browser calendar indicator with a real
calendar button covering the entire right-hand 44px field area (inside its border), using a pointer
cursor. The styled **Show calendar picker** hint uses the shared 750ms hover delay and no native
title tooltip. Keep date typing, labels, FormData names, validation, disabled/read-only semantics
and start-blur date completion. Preserve field Tab order; Alt+Down from the date input opens the
shared calendar without submitting. The visible field accepts/formats text in the selected date
order, with strict calendar validation and ISO paste support; compact digits also work on numeric
mobile keyboards. An invisible native date input owns the ISO FormData value and HTML date
constraints. Shared calendar selection updates visible text, and start-blur completion synchronously
updates the paired end field. Selecting a field selects its text for replacement rather than
appending to a copied date. Every DateInput uses the shared themed calendar surface, anchored to the
full field's right edge below it with viewport-edge collision handling and the same control-to-popup
gap as Date range and Base map dropdowns. Use 8px viewport-edge clearance for the calendar; Safari's
keyboard accessory resize must not flip a fully fitting calendar solely because it enters the former
12px clearance. Keep above-field fallback when the visible viewport really lacks space. The Custom
date range dialog fits two standard-calendar-width date fields on desktop; each field's calendar
matches its width, including stacked narrow layouts. Open dropdown triggers retain their pointer
cursor and can be clicked again to dismiss their popup. Closed menu surfaces must not linger as
interactive overlays. Standard enabled select indicators use the larger orange chevron from Date
range and Base map. The narrow hour/minute/AM-PM selects retain a smaller chevron, also orange.
Disabled indicators retain the shared muted disabled treatment; icon styling must not change field
height, keyboard selection or popup placement. Keep the browser-native popup out of this positioning
path. The calendar retains field focus with an active grid date. Weekday headers, month-grid
alignment and Home/End navigation follow the user's First day of week preference, not the browser
locale's default. Arrows navigate days/weeks, Home/End move to the week boundary, Page Up/Down
navigate months and Shift+Page Up/Down navigate years. Enter selects, Escape dismisses, and Tab
dismisses before continuing through the form. Today and Clear preserve the same ISO, required,
min/max and step validation. Popup selection must not submit the form or prematurely complete the
paired end field. Portaled calendar content remains available inside date-range dialogs. The date
control's valid hover border remains accented across both text and the calendar's complete padded
target; the icon accents at the same time. Invalid entered dates immediately receive a three-pixel
inward error frame while typing, before focus leaves the field, matching the form-validity/Apply
state. Include the calendar edge, without resizing the field or blocking pointer input. Preserve
disabled/ read-only behavior and clear invalid styling after valid correction or picker selection.
Custom-range Apply is disabled while either required date is empty or calendar-invalid; range
completion and picker changes update that validity too.

### Ingest Activity Messages

The following wording is the user-facing contract. Phase names are internal keys, not additional job
lifecycle statuses. Imported-route analysis can occur between files, so importing and analysis may
repeat rather than advance once in a strict sequence.

| State or phase | Exact message |
|---|---|
| Queued | Waiting for sync job to start. |
| `resuming` | Resuming incomplete sync job. |
| `preparing` | Preparing to read workout files. |
| `discovering` | Looking for workout files that need to be processed. |
| `importing` | Parsing workout files and importing new and changed workouts. |
| `analyzing_imported_routes` | Analyzing map data for imported routes. |
| `analyzing_existing_routes` | Analyzing map data for existing routes. |
| `updating_time_zones` | Determining and updating workout time zones. |
| `cleanup` | Cleaning up temporary files. |
| Succeeded with created or updated workouts | Sync job completed successfully. |
| Succeeded with no created or updated workouts | Sync job completed, but no new data were imported. |

- Existing-route analysis includes previously imported routes from the source, even for New data
  only, a restricted file-date range or a run with no imports. It checks map availability and
  prepares later coverage work; it is not street matching and does not promise that Coverage results
  are complete.
- Route-analysis activity shows `Routes checked: X`, or `Routes checked: X of Y` only when the total
  is known. Known zero is displayed; unknown totals never become fabricated percentages.
  Already-current routes can be checked from saved metadata; other routes count after their
  readiness outcome is committed.
- The final time zone step can update previously imported workouts across the account. Cleanup also
  covers closing the source and saving connection updates; its message is not a successful terminal
  result.
- Phases are recorded before their work starts, and detail shows the latest persisted phase from the
  current execution attempt. Brief phases can finish between polls; their persisted Events remain
  inspectable. Do not delay work to make a phase visible or replay completed phases as current
  activity. Historical jobs without phase records must not acquire guessed activity or event
  history.
- User-facing terminology is **time zone** or **time zones**, including errors. Code identifiers,
  field names and command names may retain `timezone`.

See [ingest activity state semantics](job-state-machine.md#ingest-activity-phases-requires-29) and
the [progress architecture](architecture.md#imports-and-browser-uploads).

### Validation

- Terminal jobs cannot be canceled.
- Only failed or canceled jobs, or partially successful parents, can be manually retried where
  supported; only the latest job in a retry lineage may create the next attempt.
- Log access follows job ownership.
- GET retry eligibility is advisory. POST retains account/parent locking, latest-attempt and ordinal
  checks, and current-target revalidation. A transient busy conflict is not permanent ineligibility.
  A blocking conflict stays blocked until successful fresh metadata resolves it, even if the first
  refresh fails.
- Automatic recovery requires **at least one timeout/verified-transient eligible FAILED child**,
  then carries **all authoritative FAILED siblings** with valid descriptors, including permanent,
  unknown and null-code failures, into the next chained attempt. It never reruns successes or
  revives cancellations. An all-permanent/unknown parent stops automatically. Latest-only authority
  remains required for all failed descriptors; no transient-only successor may strand permanent
  siblings behind a non-latest parent. The additional automatic count defaults to **1**, range
  **0-20**, shared durably per root; manual retry does not reset it. A failed automatic second
  attempt cannot create an automatic third with that budget already consumed. Normal unchanged
  failed-target scans cannot bypass the budget by creating fresh roots.

### Failure cases

- Log capture failure does not hide the primary job error.
- Diagnostic output is bounded and never returns unredacted secrets or coordinates.

### Acceptance criteria

- Given a failed ingest child, when its parent is retried, then only failed children rerun.
- Given one failed coverage-route child and one successful child, when all siblings terminate, then
  the coverage parent is partially-succeeded and Run detail reports both outcomes.
- Given a failed or partially successful coverage parent is retried, when its failed routes remain
  eligible, then only those routes rerun using current matcher input and targets.
- Given a coverage parent has been selectively retried more than once, when any attempt's Run detail
  opens, then First, Second, and all later attempt ordinals navigate the same linear chain and
  identify the current and latest attempts.
- Given an earlier coverage attempt already has a retry, when retry is requested from that
  non-latest attempt, then no fork is created.
- Given a Failed or Partially completed Coverage parent has all unsuccessful routes resolved by
  current owned Coverage, history and its parent badge show green Superseded, Retry is disabled, and
  its original failed route badges remain.
- Given a latest failed Coverage parent has newer authoritative queued/running targets for every
  unsuccessful route, it shows Superseded and links those runs without counting them as completed
  Coverage. Mixed current successes and pending replacements also qualify.
- Given even one unsuccessful route lacks both current Coverage and valid pending replacement proof,
  the parent does not show Superseded; any current eligible failed targets remain retryable.
- Given independent newer runs resolve an older failed parent's routes, Run detail links those runs
  as current Coverage without inventing a linear retry relationship.
- Given 25 resolved failed histories, filtering Superseded returns all 25 with correct page totals
  while filtering Failed returns none; stored statuses remain failed.
- Given an already-current retry conflict followed by a failed detail refresh, cached eligible
  metadata does not re-enable Retry or expose private error text.
- Given a user ingest job, when an admin requests its logs, then access is denied.
- Given a visible Queued, Running or Canceling job, detail, history and summary refresh within 10
  seconds or the shorter configured interval. An unselected active history row can become Canceled
  without another job appearing. Hidden tabs pause reads; idle views retain their default 30-second
  cadence, and terminal ingest stops detail polling.
- Given a complete file counter and no imported files, an active route-analysis phase still appears
  after the results; success appears only after the job's terminal commit.
- Given several phases complete between detail polls, the next refresh shows current activity and
  refreshes an open Events page with the recorded steps, including terminal catch-up, without
  fetching closed panels or refreshing Logs.
- Given multiple active sources in different phases, each source's current activity is identified
  rather than reporting one phase for the whole job.

## Feature: Receive And Dismiss Notifications

### User story

As a user, I want important sync and service messages without routine noise.

### Behavior

1. Notifications use info, warning, or error severity.
2. Status is display, dismissed, or remind.
3. Dismissal asks the server to choose the resulting status.
4. Broken-source dismissal becomes remind.
5. On next signin, the server checks persisted source state in the database.
6. An unresolved reminder returns to display.
7. A fixed or deleted source reminder becomes dismissed.
8. Manual sync success produces info; scheduled success produces nothing.
9. Partial ingest produces warning; failed ingest or deletion produces error.
10. The user avatar menu exposes Data Sync, Preferences, and Sign out.

### Validation

- Users can see and dismiss only their own notifications.
- Notification status cannot be assigned directly by the client.

### Failure cases

- A missing referenced source dismisses its reminder safely.
- Notification polling failure does not sign out the user or block map use.

### Acceptance criteria

- Given a dismissed broken-source banner, when the user signs in again and the source still fails,
  then the banner displays again.
- Given the source was fixed before signin, when reminders are evaluated, then no banner appears.

## Feature: Publish Announcements

### User story

As the administrator, I want to publish authenticated-user banners or send e-mail announcements to
all users or selected active users.

### Behavior

1. Operations contains Announcements only. Reuse the OSM Maps Regions composition: an all-caps
   **Announcements** caption above **Search announcements**, with **Create an announcement** on the
   right. Reuse sorting, search, pagination, fixed row/page slots, ellipsis action menus, help,
   focus and responsive behavior.
2. Delivery is **Banner** or **E-mail**. Importance applies to both deliveries: **Informational** is
   the default and **Attention!** is the other choice.
3. Audience is **All users** or **Specific users**. Selection and publishing must exclude disabled,
   deleting/deleted and non-user identities. Audience selection never grants access to private
   workouts, sources or unrelated notifications.

Deleting a user removes that principal's audience membership and delivery receipts without deleting
or automatically rescinding the shared announcement. An empty Specific users audience stays specific
and reaches nobody; the administrator table displays n/a, and list/detail responses remain valid for
Posted, Expired, Draft, Rescinded and Sent records. Remaining recipients stay eligible. A recreated
username/email has a new principal ID and does not inherit old membership. Recipient/sent counts can
decrease as private receipts are removed, while Sent remains Sent. Saving an empty audience as a
draft is valid; publishing a stale deleted recipient returns the ordinary audience field-validation
response, not a service error. Already-delivered or in-flight e-mail cannot be recalled.

#### Announcements Table

| Column | Display And Sorting |
|---|---|
| Created | Administrator-local date/time, for example Dec 1, 2026, 1:05 PM. Default table sort is descending. Use the original draft creation time while draft, and the posted/sent time after publication/delivery. Preserve actual creation separately. |
| Audience | All users, or comma-separated usernames such as @user1, @user2, @user3. One line with ellipsis; individual usernames have a help cursor and a tooltip containing that user's full name. All users has no special cursor or tooltip. Initial sort ascending. |
| Delivery | Banner or E-mail. Initial sort ascending. |
| Frequency | Banner only: Every sign-in, Next sign-in only, or Now + every sign-in. Initial sort ascending. |
| Expires | Banner only: administrator-local date/time, for example Dec 7, 2026, 12:00 AM. Initial sort descending. |
| Status | Banner: Draft (gray), Posted (green), Expired (gray), Rescinded (red). E-mail: Draft (gray) or Sent (green). Meaning is also expressed in text. |

Use the shared dimmed italic `n/a` treatment for inapplicable e-mail frequency and expiration
values. Match Regions' row height and shared bold status typography. Banner Expires dates within the
next 24 hours use a yellow warning color. At and after expiration, use the same gray as Expired
status; dates farther away retain normal text color. Reevaluate during normal polling, preserving
table/row/cell identity, scroll and layout rather than replacing the table or flashing loading.
Search includes message/subject, usernames and audience full names as well as the displayed
announcement fields; apply full-name search before server pagination. The table section, caption and
search reuse the centered narrow-section composition, with a 72rem maximum; Accounts Users has its
own 64rem cap matching the reviewed iPad width. Created and Expires are 13rem wide, Frequency is
11rem, Status is 8rem, and Audience receives all remaining width. Retain horizontal scrolling when
the columns cannot fit the viewport. Status may be sorted ascending initially.

#### Announcement Actions

- Use the same shared table-action menu placement as Accounts Users and OSM Maps Regions, including
  side-aware offsets and viewport collision handling.
- Hide actions only when they do not apply to the Delivery type. Keep applicable actions visible but
  disabled when the current status or send state blocks them. Context-menu actions do not show
  tooltip help, including disabled items.
- **Edit announcement** is available for banners, including Posted, Expired and Rescinded records,
  and e-mail drafts with no successful recipients and no active send. Zero-success terminal failures
  can be corrected and edited. While a send is pending, expose Edit disabled without tooltip help.
  Once any recipient has been sent the e-mail, it is Sent and Edit stays visible but disabled. Post
  republishes an edited banner; Save as draft makes it Draft and withdraws its active version.
  Reposting starts a new delivery revision.
- **Copy announcement** is available for either delivery and every status. Open Create announcement
  with copied fields; it is a new entry, not an edit or send.
- **Rescind announcement** is visible for every banner, enabled only for Posted banners whose
  expiration is still in the future. Disable it for Draft, Expired and Rescinded banners; hide it
  for e-mail records. Recheck eligibility when opening/selecting the action and at the API boundary;
  a rejected rescind changes neither revision nor audit history. Persist Rescinded and stop
  displaying the banner, including in current sessions. Keep it inactive until deliberately
  reposted, saved as draft or deleted.
- After a divider, **Delete announcement** uses the shared red destructive context-menu style. It
  removes the entry from the database and table, stops its banner and discards unsent delivery work.
  Already-delivered e-mail cannot be withdrawn. Retain bounded identity-only audit evidence. Confirm
  with the title **Delete announcement?** and no explanatory prompt. Use equal-width Cancel/Yes
  footer actions, red Yes, and balanced spacing above and below the divider. Initially focus Cancel,
  guard pending dismissal and show an error only if deletion fails.

#### Create And Edit Dialog

The title is **Create announcement** or **Edit announcement**. Reuse Add a source's form composition
beginning with its Type dropdown, shared controls and footer.

1. The first row has half-width **Delivery** (Banner default, E-mail) on the left and half-width
   **Audience** (All users default, Specific users) on the right. Disable Delivery while editing any
   existing announcement; enforce that lock at the API boundary too. A copy is a new announcement
   and can change Delivery. Once an initial Send has created the record, Delivery stays locked even
   if sending fails with zero successes and the dialog remains open for correction.
2. Specific users reveals a full-width selection field, initially empty, showing committed usernames
   as CSV. Use an ordinary solid-border dropdown field with a hand cursor, orange dropdown chevron
   and normal readable text (white in the dark theme). Focusing it opens **Select users**, following
   the Show workout types checkbox-popup composition. Checkbox labels are full names of active
   users, sorted by name and filled one column at a time. Use one or two columns and at most five
   visible users per column; larger lists scroll within that bounded viewport. All/None is at the
   upper right with Select all/Deselect all help, with the shared compact Cancel/Save actions below.
   Match the reference picker's title insets and action typography. Selection is transactional:
   Cancel/outside dismissal discards the popup draft and Save commits it. Do not show an error when
   the field first appears. Validate after its first focus/blur interaction, showing the shared
   inward red error frame for an empty or unavailable selection once the picker is closed. Post also
   validates untouched fields.
3. The next row has half-width **Importance** on the left for either delivery. For Banner,
   half-width **Frequency** is on the right, default Every sign-in.
4. Banner alone has the next **Expires** row: shared date input followed by the automated-sync hour,
   minute and AM/PM controls, with no visible Time of day label. Align the hour field with the
   right-hand form column on desktop and stack the date/time rows on narrow screens. Use the
   administrator's time zone. A new expiration is the instant now + 48 hours, rounded down to that
   local date's midnight. Beside Expires use the shared circled question-mark help, **Minimum of 10
   minutes from now**. Validate changes to date/time and again on Post; the expiration must be at
   least ten minutes ahead. Invalid expiration marks the date field red, not the hour/minute
   controls. Do not add a constantly ticking validation timer.
5. E-mail alone has a full-width one-line **Subject** immediately before Message. Its initial
   subject is Workouts Explorer announcement; require a subject on Send and mark empty text after
   blur with the shared red error frame.
6. A full-width **Message** textarea is three lines high. Keyboard/programmatic focus puts the caret
   at the end; a pointer click preserves the clicked text position. Empty text after blur gives the
   textarea the shared red error frame. Preserve explicit newlines. No HTML or executable
   announcement markup is rendered.
7. Show an error area after the fields and before the footer divider only while an error exists.
   Post/Send errors keep the dialog and entered values open for correction/retry.
8. Footer actions are **Discard** and a split primary **Post** (Banner) or **Send** (E-mail) button.
   Its expanded caret target opens a menu containing **Save as draft**. The split control and
   Discard have equal overall widths; keep a single rounded primary-button silhouette without an
   internal divider, with the larger dropdown glyph and independently highlighted caret target. Its
   top/right/bottom action insets match. The draft menu spans from Discard's left edge to the
   primary button's right edge. The main portion publishes/sends, the menu option saves, and outside
   dismissal performs no action. Drafts may retain unfinished content; saving a draft never
   publishes a banner or sends e-mail. While any visible input has a red validation frame, disable
   both the primary Post/Send action and the draft menu trigger. Re-enable only after all marked
   fields are corrected. Untouched unfinished content can still be drafted before a validation error
   is shown. Discard remains available for validation errors, but Discard, close, Escape and outside
   dismissal are blocked for the full request/delivery busy period, including e-mail polling after
   queue acceptance. Closing the editor does not cancel queued e-mail. Busy state coalesces
   submissions. Keep the primary label Post or Send unchanged during work; indicate pending
   request/delivery with disabled primary/draft controls, a busy cursor and accessible busy
   semantics, rather than Posting/Sending text.

#### Banner Presentation And Frequency

- Show banners only for ordinary authenticated users on the application screen, never the
  login/registration/reset gate or administrator console. Place them immediately below the logo/tabs
  header divider, full-width; both the content area and any left navigation pane begin below the
  notices.
- Keep a single line when it fits, honor explicit message line breaks and wrap on narrower screens.
  Center the icon-and-text group horizontally. The circular Informational **i** or Attention **!**
  icon is on the left, vertically centered, with a 1rem text gap. Draw icon/circle geometry using
  shared SVG conventions.
- Use 16px top/bottom padding around the icon/text group, white 1rem text and a banner-owned magenta
  color token. Its horizontal background gradient has 55% opacity at the left edge, 95% at 30%,
  remains at 95% through 70%, then reaches 55% at the right edge. Place the gradient over the solid
  theme canvas color, without the content grid, so its appearance is consistent at every vertical
  position. Keep text/icons opaque. A simple solid pink bottom border is about 10% brighter than the
  preceding neutral-lightness pink in each theme; an empty banner area occupies no space. Use
  ordinary CSS without device-scale paint corrections.
- At the right edge, reuse the shared notice-dismiss button with a circled X matching the importance
  icon's visible size and the standard expanded click target. The click target must not increase the
  banner's visual row height. Dismiss only that announcement/revision for the current sign-in
  session, surviving polling, navigation and reload. A new publication revision or sign-in session
  follows normal delivery eligibility and can show the banner again.
- The information, attention and dismiss icons share circle/stroke geometry. The dismiss hover
  circle can be larger than its glyph without changing the glyph, expanded hit target or banner row
  height; keep the highlight centered with balanced inset spacing.
- **Every sign-in** shows the posted banner in authenticated sessions beginning after publication.
  **Next sign-in only** selects one such session per recipient and revision. It remains visible in
  that session, not just for one polling read. **Now + every sign-in** additionally reaches existing
  eligible sessions through polling without requiring logout, reload or another sign-in.
- All frequencies stop at expiration, rescission, draft withdrawal or deletion. Tab navigation does
  not duplicate or consume the same banner. Newest published eligible banners appear first.
  Reposting resets revision-specific eligibility.

#### E-mail Delivery

- Across all outbound mail, use `Full Name <address>` for To when the recipient's full name and
  address are known. Quote/encode names as required by mail header standards; the SMTP envelope
  recipient remains the plain address. This applies to administrator registration/region
  notifications, announcements and password recovery. Notifications address the administrator by the
  administrator's name, not the registered user's name from the message body. If no name is known,
  such as an invitation before registration, retain the bare address.
- Across all outbound mail, format From as `Workouts Explorer <configured address>` using standard
  header quoting. The configured SMTP sender value remains a bare mailbox for the envelope; do not
  include the display name in that Helm value.
- Resolve an All users send to active ordinary users; freeze selected recipients when Send is
  accepted. Send plain-text Subject/Message, without banner icons. Attention! sets standard
  high-importance e-mail headers; Informational uses ordinary importance. Apply length and
  header-injection validation.
- Keep durable recipient work and stable Message-IDs. Retry must not deliberately resend
  acknowledged recipients. A mere queue insertion is not Sent: the first acknowledged recipient
  success marks the announcement Sent, records that time for Created, and completes Send
  successfully. Remaining recipient failures do not fail the overall Send or leave the record
  editable; background delivery can continue for remaining recipients. Individual transient errors
  before the first success do not fail the dialog while work is still pending. Only a terminal
  zero-success result reports that no e-mails could be sent and remains a draft. Network
  acknowledgement ambiguity is at-least-once, not exactly-once.
- Freeze the subject/message/recipient snapshot while delivery is pending or any recipient has
  succeeded. If all recipient work failed with zero successes, an edit can replace the failed
  snapshot and return to an unsent draft. Retrying unchanged content retains its delivery
  identities; Copy always creates a distinct announcement. Pending delivery survives process
  restarts. Removing or disabling a recipient prevents future unsent work for that identity. Do not
  expose recipient addresses in owner/banner responses.

Settings > Application settings also contains Accounts / **Notify on new account registration** and
OSM processing / **Notify on job completion or failure**, both default unchecked. Those separate
administrator e-mails retain their existing policy. Recovery guidance remains in the published
Administrator's Guide.

#### Application Settings Delivery

1. Notification preferences are persisted application-wide and saved with the existing monitoring
   policy using administrator authentication, CSRF and optimistic revisions. Only monitoring
   captures a start/resume execution snapshot; notification eligibility is evaluated at the
   completed lifecycle event.
2. A registration email reads **Full Name <invited.user@example.com> has registered an account using
   the invitation link sent on Nov 16, 2026.** Use the accepted token's issue date and the
   administrator's date order/time zone. Do not include a live invitation token or URL.
3. A successful region email reads **Processing of Northern California (geofabrik:norcal) region
   completed successfully after 19h 31m 35s.\nThe region has been promoted to generation 19, and is
   using 5.2 GiB of database storage.** Use regional generation, not global build ID, and measured
   storage rather than a guess.
4. A failed region email reads **Processing of Taiwan (geofabrik:taiwan) region has failed at step
   20 of 58 after 1h 10m 22s.\nThe error reported was: ...** Use finalized active duration and
   bounded sanitized failure evidence. Missing measurements/details are unavailable, not zero.
5. Queue events in the originating committed transaction, once per registration or terminal
   processing attempt. SMTP work is durable across restarts, privately leased, bounded/retried and
   uses a stable Message-ID. Network/SMTP failures do not block registration or region completion.
   Delivery is at-least-once across an ambiguous SMTP-ack/database-ack interruption; do not claim
   network-level exactly-once delivery.

### Validation

- Publishing/sending requires a nonblank, length-limited message; E-mail also requires a one-line
  length-limited subject. Specific users requires at least one still-active selected user. Drafts
  remain bounded even when unfinished.
- Banner expiration is a valid RFC 3339 instant at least ten minutes in the future on Post.
  Importance, delivery, audience and frequency accept only defined values.
- Administrator actions require an active administrator session, CSRF and revision checks. Owner
  reads can return only that live user's eligible banner data.

### Failure cases

- Partial recipient creation commits consistently or rolls back. Mail delivery failures do not
  become false Sent records or repeated successful fan-out.
- Rescission/expiration/deletion stop visibility across polling clients. Concurrent stale edits
  cannot silently overwrite a newer publication.

### Acceptance criteria

- The table, editor, popup audience draft, all statuses/actions and timestamps follow the contracts
  above in light/dark desktop/mobile layouts.
- Banner layout remains full-width above all owner panes, centered and readable with
  explicit/multiple lines, and is absent from unauthenticated/admin screens.
- Each frequency is independently tested across pre-publication/current/new sessions, multiple
  recipients, expiration, draft withdrawal and reposting.
- E-mail subjects, plain-text bodies, high-importance headers, retry and actual sent timestamps are
  verified without delivering test messages to real users.

## Feature: Maintain Public Path Data

### User story

As an administrator, I want to inspect and refresh public path data without affecting access to
private workout data.

### Behavior

1. The status API reports configured and promoted named regions, source versions, last successful
   refresh, active job, replica readiness, and safe failures.
2. The administrator can enqueue one bootstrap or refresh operation at a time.
3. OSM work runs below interactive and ingest priorities.
4. A successful refresh reconciles copied matched segments and rematches only affected private
   routes where needed.
5. A failed refresh leaves the last usable public and copied segment data active.
6. Status and diagnostics contain no private account routes or coverage details.
7. Region-update requests are globally coalesced by provider and region while queued or running.
8. A newly promoted region queues coverage for routed workouts lacking current coverage in that
   region.
9. Refreshing an existing region queues reconciliation for all routed workouts in that region,
   including workouts with existing coverage.
10. A coverage update skips a workout only when its applied OSM generation and matcher version are
    already current.
11. The partition swap may activate validated data internally before required cleanup/statistics
    finish. Keep the administrator's request Processing and withhold its new generation/Ready
    publication until finalization and successful executor termination are confirmed. Failure is
    retryable on the same activated build without repeating download/derivation/validation/swap.
    Clear status cannot bypass unfinished finalization; older clear audits must not hide its Resume
    route or the later resumed execution. Keep these operations within validate/finalize.

### Validation

- Only administrators can request status details or refresh.
- An equivalent queued or running refresh returns the existing job.

### Failure cases

- Public endpoint throttling or import failure produces an admin-owned failed job and safe
  diagnostics.
- Replica lag prevents promotion until required data is readable.

### Acceptance criteria

- Given a refresh already running, when another is requested, then no second refresh starts.
- Given a failed refresh, when a user opens existing Coverage, then previously reconciled segment
  data remains usable.

## Feature: Use Tab-Specific Help (Planned)

Tab-specific Help is planned. Existing field-level help remains available.

### User Story

As an owner, I want a Help button for the active tab so that I can understand its controls and
statuses without leaving my current work or interpreting internal implementation terminology.

### Planned Behavior

- Provide context-specific help for Summary, Map, Stats and Data Sync. The active tab determines the
  content; switching tabs must not leave help describing another workspace.
- Use the established shared help/dialog composition, an accessible contextual name, touch and
  keyboard activation, readable light/dark content, dismissal and focus return.
- Explain the tab's main actions and user-visible states. Data Sync help includes source sync and
  manual upload startup, progress, retry, cancellation and expiry; Map help distinguishes Routes,
  Coverage and unavailable/empty matching results.
- Keep help informational. Opening, closing or reading it does not change selections, filters,
  workout visibility, preferences, jobs or data, and does not replace existing field-level help.
- Review placement and content with the owner before acceptance. Verify desktop/iPad/iPhone layouts,
  keyboard/touch and active-tab/focus-preservation behavior.

## Feature: Use The Responsive Interface

### User story

As a user, I want full UI/UX support on desktop, iPad-sized and iPhone-sized browser screens,
including touch, orientation, keyboard, zoom and accessibility.

The current policy provides **full iPhone-sized support** alongside desktop and iPad-sized screens
in both themes. The owner has accepted iPhone-sized UI/UX verification. Shared responsive
compositions retain **440 x 956 CSS pixels** as the primary iPhone portrait browser reference. The
[acceptance guide](tablet-ui-acceptance.md#current-policy-full-iphone-support) and
[development progress](development-progress.md) retain the recorded browser, native Simulator and
owner-review evidence with their original measurement and device labels.

### Behavior

1. Desktop shows a bold Workouts Explorer wordmark at upper left.
2. Primary tabs appear in Summary, Map, Stats, Data Sync order. Summary retains its date control;
   Map and Stats put the shared Date range picker first in their left panels. Center the header tab
   group on the page independently of branding and profile widths, including administrator tabs.
   Keep long side text within its own bounded track.
3. Map mode uses compact Routes/Coverage radio controls beside the bulk workout checkbox in the
   Workouts panel.
4. Data Sync is a primary tab; the upper-right avatar opens the owner's profile and account actions,
   including Preferences and Data Sources. Do not add a separate mobile Back to Summary link; the
   shared header provides tab navigation at every supported width.
5. An About information control appears beside the avatar.
6. As available header width decreases, the shared owner/admin header hides the full name, then the
   product name, then replaces side-by-side tabs with a horizontally centered active-tab dropdown.
   Keep the existing large tab text and orange V indicator. Hide the logo next, and hide the avatar
   only as a last resort. Primary navigation remains accessible throughout. Match the profile
   avatar-to-V gap to the active-tab-name-to-V gap. The dropdown trigger retains the application's
   borderless navigation appearance rather than a native browser button border. Reserve the width
   needed by the widest tab label so the switcher does not resize when the active tab changes. The
   open menu also reserves a checkmark column on every option, selected or not: its fixed intrinsic
   width includes the widest label, checkmark, spacing and frame padding. A short selected label
   must not place its checkmark above any part of a wider label below it. While the switcher is
   open, its label/V trigger remains part of the popup's owned area. Repeated taps keep the same
   popup open rather than dismissing and immediately reopening it. Selection and genuine outside
   taps dismiss it; keyboard Escape and focus return remain available. On iOS, include bounded
   near-edge touch ownership without widening the visible switcher or covering neighboring controls.
   A genuine outside dismissal must not immediately reopen through a retargeted compatibility click.
   Menu triggers, option/group labels and all sideways collapsed strip captions suppress native
   text-selection/callout/magnifier UI; editable fields and ordinary data retain native selection
   and editing. Do not broaden this into global loupe suppression: retain native table/card/error
   selection and copying wherever enabled, together with existing feature-specific gesture
   ownership. Safari may retain its native loupe where selection/caret behavior remains available,
   including unmodified blank chrome areas.
7. Header adaptation applies across tabs, including Map, without overlapping controls or moving
   navigation away from the horizontal page center. When phone width removes a nonautomatic left
   pane entirely, replace its heading and section buttons with one full-width Date range-style
   dropdown: retain the uppercase heading and show the selected section as its value. Apply this to
   Stats Reports and every administrator tab, including nested sections. Wider left panes and rails,
   saved pin preferences, routing, section shortcuts and focus handoffs retain their behavior. Map's
   automatic controls remain a pane/rail rather than becoming a section dropdown. In phone Stats,
   give Date range and Reports the same standard margins on every side, including the gap between
   the two controls.
8. Map controls use the shared automatic side pane when their full-width layout would leave a canvas
   of 696px or less, regardless of device or orientation. At the current 21rem pane width this
   includes a 1032px host and narrower. The collapsed strip reuses shared appearance and 300ms
   animation but is 0.5rem narrower on Map only. Its sideways uppercase label has a 1px leftward
   adjustment from the shared centered placement; the chevron's existing centering rule stays
   unchanged. Other tabs retain their original strip dimensions. There is no manual collapse or pin
   button. Hover/tap opens an overlay above a fixed-size canvas; only outside cursor/tap dismisses
   it. Date/style menus, Show workout types and Custom date range retain pane ownership. Width
   transitions and tab changes retain map canvas/camera, controls, list state and selections. Wider
   layouts stay open. For this automatic pane and unpinned navigation previews on all tabs, the
   first outside touch belongs solely to dismissing the pane: consume its
   pointer/touch/compatibility activation so underlying content cannot also respond. The next
   gesture works normally. Preserve real mouse actions, pinned or explicitly held-open panes, and
   owned portaled menus/modal interaction priority.
9. Dark and light themes preserve contrast for routes, coverage, controls, and tables.
10. Desktop Map controls expose the same base-map style families as mobile.
11. Map date and base-style pickers use the application's shared dropdown treatment; the desktop
    panel starts directly with those controls and contains no redundant Map hero.
12. The unified workout list consumes the remaining panel height above Coverage stats and Fit on map
    and scrolls independently.
13. Map legend/diagnostic cards and navigation controls share an outer inset of **0.75rem on mobile
    layouts and 1rem on desktop**; MapLibre's inner control margin is zero. The Road coverage legend
    reserves the zoom-control column and gutter rather than overlapping it on narrow maps. Existing
    viewport-bound map and sidebar scrolling remain unchanged. When navigation automatically
    collapses, the Coverage legend and diagnostics follow that mode with square orange
    double-chevron disclosures matching the zoom-in button's width and height, not the wider
    navigation strip. Animate both width and height, respecting reduced motion. Outside taps dismiss
    the expanded overlay and consume that activation so the underlying Map cannot also respond.
    Activating an enabled **Fit** immediately collapses the expanded compact overlay while the
    camera fits its bounds. The collapse also provides feedback when the map already fits, without
    waiting for camera movement or animation completion. Wide/pinned overlays remain open; disabled
    Fit does not collapse an overlay. Attribution keeps equal bottom and right insets.
14. Route and Coverage tooltips are passive canvas-level popups above the legend, navigation
    controls and attribution. They do not intercept pointer events or interrupt hover; the map host
    must not trap their stacking below sibling overlays. 14a. Framed notices use the shared
    accessible X dismiss button with a 1.75rem icon, a 2.25rem circular hover highlight and a larger
    3rem click/touch target. The control stays vertically centered against the complete notice,
    including multiline text and expanded notification details. Pending dismissal remains blocked
    and keyboard focus stays visible. Map dismiss controls retain their separate sizing. 14b. Notice
    frames and action controls do not participate in drag text selection. Message content remains
    selectable for copying. Pointer selection must not leave extra frame marks after release and
    click-away, interfere with link/dismiss actions or remove keyboard focus indicators.
15. Keyboard focus indicators remain visible on all sides for route-list actions, unavailable-route
    help, sorting headers and segmented choices. All shared sortable-table headers use the same
    cell-wide inset outline inside the cell borders, including Workout log, New Coverage and dialog
    tables. Use inset rings where overflow/rounded frames would clip an outward outline on other
    targets. Selected segments use a contrasting themed focus color, with system Highlight in
    forced-colors mode. Focus alone does not change route selection, activate a mode or sort the
    table. Narrow Stats layouts use available report width so a header target fits inside its
    scrolling frame; retain the centered half-width composition at the desktop breakpoint.
16. Stats and the Accounts, OSM Maps, Operations and Settings administrator tabs reuse one
    collapsible navigation pane. Default to open and remember the global pinned state in browser
    local storage across tabs and reloads. The Map routes list is separate. Orange left chevrons
    beside the unchanged all-caps heading collapse the entire pane, including its Date range picker,
    over 300 ms. Clip the original full-width controls as the divider moves; hide those controls
    once closed. The strip width equals the heading line height plus its standard inline insets,
    divider and 1px extra to the left of the sideways heading. Preserve the owner's 1px
    strip-chevron and 0.25rem open-chevron SVG offsets. Right chevrons occupy the heading's previous
    vertical position, followed by a standard gap and the heading rotated counter-clockwise to read
    bottom-to-top. Hover temporarily reopens the pane with right chevrons that pin it open; leaving
    collapses it again. Touch and keyboard activate the same preview from the strip, with outside
    press and Escape dismissal. Preserve selections, date controls, menu ownership and mounted
    content. Temporary previews do not persist or follow a tab change. Previews slide above the
    content area, which retains exactly its collapsed-state width and position; only pinning open or
    collapsing changes the reserved navigation column. Content repositions and resizes immediately
    to its final geometry in both directions, without animating. Only the navigation surface uses
    the 300 ms transition. Respect reduced motion.
17. Tables, charts, forms and their report titles beside shared navigation aim for the full page's
    horizontal center. If that position would overlap pinned navigation or exceed the padded content
    bounds, use the nearest fitting position and retain the content's established width limit.
    Narrow content shrinks within the available pane width. Heading and report centers remain
    aligned in both pinned and collapsed states.
18. Shift+Up/Down switches the current tab's sections while its pane is collapsed, without opening
    it or focusing hidden controls. Keep wraparound, rapid-press handling and all existing guards
    for inactive tabs, text editing, modifiers, composition, dialogs and popup ownership.
19. Tablet Storage Usage and Announcements use available content width up to the desktop 72rem cap.
    Retain desktop width limits, complete table headers and readable column sizing. Helm
    configuration's hierarchy fills the available report height within a minimum of 15 and maximum
    of 35 standard rows, with its header outside the internal scrollport. When the minimum fits,
    internal scrolling reaches every row without also scrolling the page; shorter windows retain the
    minimum height.
20. All table columns retain their complete names, sort controls and standard padding. Regions
    retains a 13rem pinned Name column in constrained layouts, restoring the earlier wider Name and
    narrower Status proportions when its full preferred desktop frame fits, with Status/actions
    pinned right and readable remaining columns scrolling in between. Users pins Username left and
    Status/actions right; Announcements pins Created left and Status/actions right; Workout log pins
    Date/Type left and actions right; Road Coverage pins its first three identity columns left. No
    pinned boundary dividers or shadows are added. Shared sizing keeps every header aligned with its
    body values throughout horizontal scrolling. Non-Map user/admin tabs use standard 16px inline
    content margins, respecting larger safe areas. Summary uses its preferred width before reducing
    the visible table area. Helm touch/pen row highlighting and its displayed key path share state
    for leaf keys/values and open/closed branch keys or summaries; release keeps both until
    dismissal or row removal.
21. On touch devices, tapping a table/grid cell value or its cell-bounded touch cushion with enabled
    tooltip help pins that help immediately and suppresses the value/row action. Tapping it again
    dismisses it; another value transfers the single owner. Enlarge the hit area 12px
    above/below/right and 4px left of the visible value without changing layout or taking
    neighboring controls. Empty row/cell space outside that cushion and values without help retain
    the table's default action. Preserve native long-press text selection and context menus; holds,
    drags and canceled/multi-pointer gestures do not activate either help or the row. Desktop
    mouse/keyboard actions remain unchanged. Admin navigation headings and collapsed chevrons share
    the same top inset across tabs, regardless of the selected report type.
22. Region progress dialogs show up to 20 complete task rows plus the exact legacy 8.875px
    partial-row allowance on desktop and tablet when more tasks remain. When the visible viewport
    cannot fit that count plus the preview and established bottom spacing, shrink by whole
    row-height increments to the largest fitting count. Measure title/status/error chrome and the
    real table header/rows instead of applying a fixed viewport-height estimate. Preserve compact
    histories, horizontal scrolling, current-task following, manual scroll and focus. Keep the
    partial-row preview inside the scrollport, separate from the outside bottom margin; omit it when
    the full history fits. At Home, the partial row shows only empty padding, with its icon and text
    just outside the clip.
23. Summary, Regions and Announcements main tables retain at most 25 full visible rows while
    fetching the preferred page size. Keep the six pagination controls and their bottom insets
    visible in the viewport by shrinking only the internal table area as needed, without snapping to
    row-height increments. Preserve internal scrolling, stable compatible replacements and
    responsive layouts.

### Validation

- Keyboard and touch controls expose equivalent actions.
- Focus, hover, selected, warning, and error states are distinguishable without relying only on
  color.
- Attribution for the active public map style remains visible and current after style or theme
  changes.

### Failure cases

- Missing Gravatar uses the shared header's theme-matched magenta-gradient letter fallback. Both
  image and fill have a feathered circular perimeter without an orange outline; the letter/image
  remains sharp and the trigger keeps its normal hit area and keyboard focus. Images feather1px
  inward/1px outward; letter gradients feather1px inward/2px outward. Dark mode adds a localized
  upper-left diffuse pink-tinted circular highlight while preserving the base rim tones. Fallback
  lettering uses1.5rem at weight450. Image-only avatar requests return204 on a miss; legacy/explicit
  SVG fallback requests retain their previous behavior.
- Gravatar failure does not block signin or primary content.

### Acceptance criteria

- Given a compact Map host, when Map opens, then the map remains the dominant surface and its
  workout/filter controls are available through the automatic overlay pane.
- Given the 440 x 956 CSS pixel iPhone portrait browser reference, owner/admin navigation remains
  reachable through the ordered header reductions, Summary retains compact sortable rows, and shared
  paging wraps without losing controls or its right-aligned first-row caption.
- Given automatically collapsed Map navigation, Coverage legend/diagnostic disclosures remain
  reachable; an outside dismissal tap does not also activate the Map, and attribution retains equal
  bottom/right insets. Review these behaviors in both themes across desktop, iPad-sized and
  iPhone-sized screens.
- Given a theme change, when the page reloads, then the selected theme and readable map controls are
  preserved.

## Feature: Use The REST API And Swagger

### User story

As an owner or administrator, I want a discoverable and validated REST API for automation,
integration and diagnostics alongside the browser workflows.

### Behavior

1. Swagger UI is publicly readable at `/swagger`.
2. The OpenAPI 3.0.3 document is publicly readable at `/api/openapi.yaml`.
3. Protected operations remain authenticated regardless of public documentation.
4. Requests are validated against their schema and reject unknown JSON fields.
5. Responses do not use a universal data envelope.
6. Paginated responses place items and pagination fields together.
7. Multiple sort fields use `sort=field:direction,...`.
8. Response contracts are validated in CI.
9. Shift-clicking either role's header icon or wordmark opens `/swagger` in a separate tab without
   navigating the current workspace. Normal clicks return to Summary for ordinary users or Accounts
   for administrators.
10. Swagger reuses same-origin browser session cookies. For cookie-authenticated write operations,
    it obtains the current CSRF token from the corresponding owner or administrator session
    endpoint. Explicit bearer authorization and manually supplied CSRF headers take precedence.
    Opening documentation does not create another session or place credentials in URLs or browser
    storage.

### Validation

- Compact and dashed UUIDs in either case are accepted.
- UUID responses use compact uppercase form.
- Page size respects the operator maximum.
- Null sort values always appear last.

### Failure cases

- Validation and authorization failures return RFC 9457 responses with a safe request ID.
- The public OpenAPI document contains no credentials, private hostnames, or sensitive examples.

### Acceptance criteria

- Given a misspelled JSON field, when an API command is submitted, then it is rejected rather than
  ignored.
- Given a bearer session token in Swagger, when an owner operation is invoked, then normal account
  authorization still applies.

## Feature: Install And Use The Public Release

**Planned.** Public release distribution and the bundled database option described below are
proposed capabilities. Current Helm installations use operator-supplied images, databases and
Secrets; the existing chart guide documents that setup.

### User story

As a public self-hosting operator, I want published images, installable charts and human-readable
documentation so that I can run the product without access to the developer's private infrastructure
or development history.

### Publication and discovery

1. Publish the initial stable product as **GitHub Release v1.0.0**. Root `VERSION` becomes `1.0.0`
   during release preparation; chart `version`/`appVersion`, Git release tag and component images
   identify that same verified release.
2. Use **GitHub Actions** for public CI pipelines: PR build/test validation, trusted release builds,
   GHCR image publication, Helm publication, documentation validation and GitHub Pages deployment.
   Public build/test badges in README link to those actual workflows and never substitute static
   passing labels.
3. Release notes provide supported versions/architectures, prerequisites, artifact references,
   installation/upgrade documentation and known limitations. Publish license/notices, contribution
   and support/security reporting information.
4. Public GHCR image packages include the UI, API, shared worker and OSM operator. Release consumers
   can pull them anonymously. Stable version/digest references identify reproducible content; a
   `latest` alias identifies the newest completed stable release without changing existing
   version-pinned chart installations.

### Helm installation and database choice

1. Publish one versioned Helm package through both a conventional HTTPS Helm repository
   (`index.yaml`) and a public OCI chart repository in GHCR. Document both
   `helm repo add`/`helm install` and OCI `helm install` usage, including namespace, release values
   and required Secret setup.
2. Public chart defaults point to the newest compatible stable GHCR images at chart release time,
   with matching version/digest pins and documented overrides. No private Harbor access or manual
   image build is necessary.
3. Include a standard **single-server/standalone PostgreSQL chart dependency**, enabled by default.
   Document how to disable it and use **BYO PostgreSQL**. Both modes support separate application
   and public OSM databases/roles, the supported PostgreSQL/PostGIS versions and required
   UTF8/collation behavior.
4. Bundled mode persists database storage and credentials across ordinary chart upgrades. Explain
   storage classes, sizing, backup/restore, credential/key retention and uninstall/PVC behavior.
   External mode uses explicit connection/ Secret and TLS settings without creating or replacing an
   external database server.
5. A clean install waits for a usable database, establishes required roles and schema, then
   bootstraps the application. Upgrades enforce supported migration compatibility before
   incompatible workloads serve traffic. Database/dependency failures stop initialization with
   actionable diagnostics rather than a Helm hook deadlock, a partially initialized usable
   application or ignored errors.
6. Document external requirements such as SMTP, ingress/TLS, base-map access and source/OSM setup
   separately from components supplied by the chart. Operator instructions cover keys/Secrets and
   administrator bootstrap before first signin.

### Human-facing documentation

1. Publish a **Docusaurus** documentation site built from Markdown/MDX as static HTML on **GitHub
   Pages**, using **GitHub Actions** for validation and deployment.
2. Provide distinct administrator and end-user navigation, search, stable links and version-aligned
   guides. README links to the site, release and tested quick start.
3. Administrator guides cover prerequisites, both installation/database modes,
   configuration/Secrets, SMTP, invitations/account lifecycle, sources, initial OSM import/refresh,
   operations, backup/restore, upgrades, recovery and uninstall.
4. User guides cover invitations/signin/recovery, Summary, workout detail/actions,
   Map/Routes/Coverage, Stats reports, Data Sync, notifications and preferences.
5. Provide API/Swagger and Helm values references and runnable, portable examples. Distinguish guide
   content from chronological developer implementation receipts; public installation requires no
   private hostnames, source archives or credentials.

### Validation and failure cases

- A release fails publication checks when VERSION/tag/chart/image versions disagree, required tests
  fail, referenced images are unavailable or docs/links fail to build.
- Untrusted PR validation cannot publish images, charts, Pages or release assets. Release reruns
  preserve existing immutable version artifacts or reject a conflict.
- Both Helm channels must contain the identical package and retain previous chart versions; users do
  not need to guess which package matches the release.
- Missing installation prerequisites, failed migrations or unsupported database
  extensions/collations produce actionable setup failures, not a false success.

### Acceptance criteria

- A new operator follows published guides on a clean cluster, pulls public images and installs 1.0.0
  using either Helm channel without private registry access.
- Both bundled PostgreSQL and BYO paths complete bootstrap, import and core
  Summary/Map/Coverage/Stats/Data Sync journeys, with working documented upgrade and recovery paths
  and no pre-install dependency deadlock.
- GitHub Actions build/test badges reflect the linked jobs; the public GitHub Release, image
  manifests/digests, chart package and docs refer to the same source.
- The GitHub Pages site works under its project base path, has searchable admin/ user guides and
  valid release-specific installation/API/Helm links.
- Upgrades preserve supported database data/credentials; uninstall documentation accurately states
  which data is retained and how explicit removal works.
