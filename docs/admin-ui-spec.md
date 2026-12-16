# Administrator UI Specification

## Status And Decision

**Accepted M10 scope complete, 12/6/2026.** All administrator tabs currently required by the owner
are implemented and deployed. The [closeout](development-progress.md#milestone-10-closeout) records
the lifecycle, announcement and OSM progress corrections, verification and explicit deferrals.
Application schema/minimum runtime remains **33/32**. Password recovery is self-service; an
administrator-triggered reset-email action is out of scope.

Views marked for a future release, including OSM Update history, are deliberately deferred. Richer
lifecycle detail and separate operational/audit consoles are not additional closeout requirements.
Tablet UI/UX is accepted in the [M11 closeout](development-progress.md#milestone-11-closeout);
comprehensive load/recovery validation, public publication and production operating/security
qualification remain M12-M14 respectively.

### Implementation Status

| Area | Current status |
|---|---|
| Login and isolation | Shared login/reserved `admin`, independent cookies/CSRF/session checks, role routing and separate query caches implemented |
| Bootstrap adoption | Explicit `bootstrap-admin --adopt-admin-username --username=admin` implemented; live principal/hash preserved, sessions revoked and Secret username aligned |
| Workspace | Four tabs, guarded 1-4 shortcuts, Stats-style left navigation, deep links and retained category selection implemented; compact sign-out keeps its pending label/appearance stable |
| Accounts | Combined directory, Registered dates, bounded usage, invitation lifecycle, disable/enable, conditional session revocation and interruption-safe background account deletion implemented; richer lifecycle detail deferred; password recovery is self-service only |
| Settings | Application settings, shared administrator preferences/password reset, and a sanitized current-release Helm configuration inspector implemented |
| OSM Maps | Regions, managed lifecycle and Storage Usage implemented; retained build sizes included. Update history uses the shared future-release placeholder. |
| Operations | Banner/E-mail announcements with active-user audiences, drafts, publication, rescission and durable delivery |
| Verification | Repository-wide Go checks, eight focused native PostgreSQL suites and 456 administrator/authentication UI tests pass; closeout also covers 19 module-load tests and published light/dark desktop/mobile error-state checks; historical SMTP, controller and browser receipts retain their original scope |

See the [M10 closeout](development-progress.md#milestone-10-closeout) for the accepted scope,
deployment evidence and work carried to later milestones.

The original MVP assumed that Swagger, CLI commands and runbooks were sufficient for administration.
The account, OSM and recovery workflows have since become too numerous and stateful for manual calls
to be the normal product experience. Milestone 10 therefore includes an administrator UI served
under **`/admin`**. REST contracts, the operator CLI and runbooks remain available for automation
and recovery, with the same authorization and lifecycle rules.

The primary tabs are **Accounts, OSM Maps, Operations, Settings**, in that order. Each tab uses a
Stats-style left navigation panel for second-level categories. The existing login screen serves both
roles; there is no separate administrator login form. The reserved username **`admin`** and the
bootstrap administrator's password authenticate the separate administrative identity.

## Scope And Ownership

- M10 covers post-installation account administration, manual public OSM region
  preparation/maintenance, announcements, the implemented operational progress/storage/recovery
  controls and the bounded Settings surface described here. Broader telemetry, alert delivery and
  production runbook qualification follow the later-milestone disposition in the closeout.
- Helm values, GitOps, Kubernetes Secrets and infrastructure automation remain authoritative for
  deployment configuration. Initial base-map families, MapTiler keys, SMTP, databases, mounts, TLS,
  resources and monitoring integration are installed through that path. Release-oriented
  installation/user/admin documentation belongs to M13; production hardening remains M14.
- Private source configuration belongs to the data owner. The **Data Sources** action in the normal
  user profile menu provides add/modify and connection-check workflows using the owner APIs. It is
  delivered separately and is not an admin permission or an M10 acceptance prerequisite. External
  iCloud authorization/2FA retains its existing contract.
- Administrator identity has no personal workout account. Management of account identity/lifecycle
  does not authorize private fitness or source access. The expressly approved **View usage**
  projection returns only last login, workout/ route counts and latest local workout date; it grants
  no owner capability, workout rows, geometry, source metadata or individual activity list.
- Multi-administrator provisioning, delegated roles, impersonation, automatic region
  discovery/download and a general Kubernetes management console are outside this slice. Existing
  lifecycle engines are reused rather than forked.

## Login, Identity And Session Separation

### Shared Login And Reserved Username

1. Use the existing Username/Password login screen and its normal password validation, origin
   checks, rate limiting and generic error handling.
2. Reserve canonical username `admin` exclusively for the bootstrap administrator. Apply the
   existing Unicode/case canonicalization to reservation checks at registration, bootstrap and any
   future identity-change boundary. A normal user cannot register a canonical equivalent, including
   compatibility spellings.
3. Administrator browser sign-in uses `admin` plus the administrator's current database password
   hash, initially created from the configured bootstrap Secret. There is no hardcoded password and
   no runtime comparison against a mounted plaintext bootstrap password. The administrator email
   remains its recovery address. Normal users retain username-or-email sign-in.
4. Route a successfully authenticated administrator to `/admin`, and a data owner to the normal
   explorer. Use the authenticated server identity/role, never a client-supplied role, URL, username
   check alone or UI visibility, to authorize.
5. An unauthenticated `/admin` deep link opens the existing login screen with a validated return
   target. After authentication, retain only return paths for the authenticated role; reject
   external and cross-role return targets.
6. The shared login screen can be reached for the other role while one role is already signed in. A
   user session must not force every login visit back to the explorer and thereby prevent
   administrator sign-in.

The bootstrap identity and invitation-only registration contract must be updated before this
behavior is enabled. New bootstrap configuration uses username `admin`. For an existing
administrator with a different username, provide an explicit, audited identity transition preserving
its principal ID, password hash and audit relationships, with session revocation and bootstrap
configuration alignment. Inspect canonical collisions first. An existing owner named `admin`
requires reviewed operator resolution; never convert, merge, delete or silently rename that account.
Normal startup never creates/re-enables an administrator or reconciles a password from Helm on every
rollout.

### Independent Sessions

- Preserve the durable session model and HTTP-only cookie/CSRF protocol. Add a distinct
  administrator cookie, `workouts_admin_session`, with the same Secure, HttpOnly, host-only,
  SameSite and absolute-expiry policy as the owner cookie. Keep both cookies on `/`; cookie paths
  are not an authorization boundary.
- The shared browser sign-in operation sets only the authenticated role's cookie. Owner session
  lookup/sign-out uses `/api/session`; administrator lookup/sign-out uses `/api/admin/session`.
  Update OpenAPI and auth middleware together so dual cookies are resolved deterministically by the
  endpoint's role, with independent CSRF values. The administrator session endpoint itself also
  requires admin role.
- Wrong-role credentials never fall back to the other cookie or elevate a data owner. Explicit
  bearer precedence and invalid-bearer no-fallback remain intact; API clients still receive only the
  authenticated identity's permissions.
- Signing out or expiring one role clears only its session and associated browser state. Both roles
  can coexist in separate tabs of the same browser. A password change/recovery revokes the affected
  identity's sessions, not another identity's.
- Separate role/session-owned query caches, notifications, preferences, retained workspaces and
  global handlers. Clear them on identity change or confirmed expiration; late replies cannot
  restore the old role's state. Do not mount the normal explorer or fetch its private endpoints in
  the admin workspace.
- `admin` sign-in is distinct from the existing default-off development administrator-password
  fallback. This UI does not enable that fallback or expose an impersonation action.

## Layout And Interaction

Reuse the [UI style guide](ui-style-guide.md), bundled fonts, theme tokens, `ContentBackground`,
shell/header treatment and light/dark behavior. The admin workspace can be a lazy-loaded entry in
the existing UI image; it does not require a separate public origin or UI deployment. Its routing,
data and authorization remain separate from Summary, Map, Stats and Data Sync.

| Tab | Left navigation categories |
|---|---|
| Accounts | Users (including invitations and account deletion actions/progress) |
| OSM Maps | Regions; Storage usage; Update history |
| Operations | Announcements |
| Settings | Application settings; Helm configuration |

- Default to Accounts / Users. Preserve visited tab/category filters, page, sort, selection,
  disclosures and owned scroll within the administrator session. Provide refresh-safe deep links to
  tab/category and account/region/task details.
- Accounts has no separate Account deletions category or placeholder. Legacy
  `/admin/accounts/deletions` links resolve to Users.
- Operations defaults to `/admin/operations/announcements`. Retired Overview, System tasks,
  Incidents, Audit and Recovery links resolve there. No placeholder for those categories remains in
  the navigation.
- The header uses the shared avatar/full-name profile menu with Preferences, Reset password, theme
  switching, About and Sign out, but no Data Sources action. Console preferences is not a sidebar
  category; its legacy URL opens the profile dialog.
- Number keys **1, 2, 3, 4** select Accounts, OSM Maps, Operations and Settings through the shared
  guarded dispatcher, handing focus to active content without changing modality. Preserve
  modifier/IME/editing/menu/dialog ownership. The compact Sign out uses scoped padding, pale-red
  danger hover and an in-flight duplicate-submit guard without changing label, dimensions or
  disabled styling.
- Reuse Stats' shared `NavigationPane`, selected treatment, fixed shell and independent content
  scrolling. Accounts, OSM Maps, Operations and Settings share its browser-local pinned state, 300
  ms clipped reveal and hover/touch/keyboard preview. Collapse the complete pane; retain each tab's
  category selection. Temporary previews overlay rather than resize content; pinning open reserves
  the full column. Collapse and pin-open fit content immediately, without sliding or resizing
  animation. Center width-limited content on the page midpoint when it fits, clamped to its
  available padded bounds otherwise. Shift+Up/Down works with collapsed navigation and preserves
  existing editing/dialog/menu ownership. See the
  [responsive contract](functional-spec.md#feature-use-the-responsive-interface). Do not add broad
  categories as an unstructured settings page.
- Reuse Summary/Road Coverage tables, row actions, shared pagination and frozen dialog sizing; reuse
  Data Sync for task history, progress, events and logs. Fetch before swapping compatible
  rows/detail and prepare menu eligibility before revealing actions. Pending old actions are inert,
  not silently retargeted.
- Keep keyboard/focus-return, disabled/empty/error states, pointer/touch paths and reduced-motion
  behavior consistent. Large panels retain programmatic focus without acquiring giant outlines.
  Inactive views pause polling and close portals.
- Use the configured polling cadence for active lists; running detail may use the established faster
  cadence. Terminal immutable data stops unnecessary polling; changes to recovery eligibility can
  refresh at the normal cadence. Logs refresh only on explicit request, as in Data Sync.
- Mutations use CSRF, capture the actual selected identity, prevent duplicate submission and
  revalidate authority on the server. Show accepted task links and durable state rather than
  claiming completion when a command is merely queued.
- Destructive dialogs name the exact account, candidate build or scope and initially focus the least
  destructive action. A late response cannot navigate an inactive workspace or reopen a dismissed
  menu/dialog.
- Support desktop and reachable iPad-class layouts in both themes. M11 retains the full
  tablet-device/accessibility acceptance matrix; phone-focused work is not added here. Use guarded,
  documented shortcuts only; explorer shortcuts must not execute against the admin workspace.

## Accounts

### Users

- The reviewed UI assumes roughly ten users: show all directory rows, without search or pagination,
  in a centered table with a preferred width of **64rem**, clamped to the full available content
  width. Do not take a percentage of the current viewport first: portrait must use all remaining
  space inside standard margins. This matches the reviewed 1024px width on wider layouts. Reuse
  Workout log's frame, headers, sort indicators, row height, hover, truncated-value help and
  right-aligned ellipsis actions.
- Replace the page-level Administration/Users heading pair with the uppercase **Users** section
  heading. Align **Invite a user** to the right edge on the same line, reusing the Workout log's
  Clear all filters link composition.
- Sort Username, Name, Email, Registered and Status locally, initially Username ascending, with
  stable tie-breaks and unavailable username/name values last. Preserve sort across tab returns and
  invitation insertion. Rows grow naturally; narrow views scroll the table horizontally within its
  frame, never the document.
- Combine owners with the latest relevant unaccepted invitation per unregistered email.
  `GET /api/admin/directory` reads one consistent snapshot, exposes no token or verifier, and fails
  explicitly above 1000 entries rather than truncating. The existing paginated `/api/admin/users`
  remains available for API clients.
- Status is bold, capitalized text styled like Task history: **Active** green, **Invited /
  Deleting** yellow and disabled/deleted/expired/revoked states red. Accepted invitations disappear
  in favor of their registered owner, without duplicate email identities. Invited username/name/date
  are unavailable, not fabricated.
- **Invited** and **Expired** status text uses the shared styled tooltip and help cursor when a
  successful send is recorded: **Invitation sent on Nov 28, 2026 at 1:42 PM**, using the console's
  existing local English date/time formatting without seconds. The administrator-only directory
  exposes `invitationSentAt`, the latest successfully delivered invitation token's issue timestamp
  for the canonical email, including resends and earlier invitation records. Failed/unconfirmed
  deliveries do not replace the latest successful send. Missing measurements do not invent a send
  time. Keyboard focus exposes the same help; no native title is added, and resend refreshes the
  description without reloading the page.
- The invitation dialog is titled **Invite a user**, reusing the compact range- deletion dialog's
  field/footer composition with an **Enter e-mail address** prompt and **Cancel / Send**. Send
  requires a valid trimmed email and serializes requests. Success inserts the persisted Invited row
  immediately, closes the dialog, restores trigger focus and refreshes authoritative state. A stale
  poll cannot erase the accepted insertion. Successful SMTP delivery closes the dialog without a
  message; failure alone shows an error. Title top/bottom gaps and error top/bottom gaps are equal,
  scoped to this dialog and all its error messages. Persisted invitations can be retried through
  Resend after a transport failure.
- There is no separate Invitations category. Old invitation-category deep links resolve to Users.
  **View usage** is first; it is unavailable for invitations. After a divider, registered users
  offer conditional **Revoke sessions**, followed by **Disable user / Enable user** and, below a
  divider, red danger **Delete user**. Disable/Enable are implemented for active/disabled owners;
  Delete accepts an irreversible background purge. Deleting/deleted owners cannot change access.
  While disabled, danger items are gray and show the blocked circle-slash cursor, just like other
  unavailable actions; their danger treatment applies only when enabled. Invitation **Resend
  invitation / Revoke invitation** are enabled, normal items, with no divider above Revoke. No
  placeholder explanatory menu item is shown. Detail contains only identity/lifecycle metadata; list
  APIs do not join private workout/source/job tables to construct convenient panels.
- Invite by unique email, showing accepted/delivered versus retryable SMTP failure accurately.
  Signup still creates the owner's separate personal account.
- Include **Suspend account**, **Reactivate account** and **Revoke sessions** as M10
  account-management actions. Password recovery remains the existing self-service **Forgot
  password?** flow; the owner dropped an admin-triggered reset-email action on 11/17/2026.
  Suspension denies sign-in and existing sessions, prevents new manual/scheduled jobs and
  cooperatively drains active work without purging data. Reactivation is explicit, does not revive
  sessions or canceled tasks, and resumes scheduling through the ordinary next-due policy without
  duplicating missed runs. Record every action.
- Revoking sessions includes cookie and bearer sessions for that user; it does not interrupt the
  administrator's session. Administrators do not send reset links, see reset tokens or set a user's
  password on their behalf.
- Show **Revoke sessions** for every Active registered user, enabled only with at least one
  unrevoked, unexpired browser or bearer session. Keep it visible but disabled for an Active user
  with none; omit it for Disabled/deleting users and invitations. The directory exposes only the
  latest valid `activeSessionExpiresAt`, never session IDs, credentials or verifiers; null also
  covers invitations and inactive identities. A usable token is not online presence.
- Refresh directory availability on menu open, disabling the action until that refresh completes.
  Disable it in place when the last session expires even with the menu open, without removing the
  item or shifting the other actions. Revocation is an immediate normal menu action, serializes
  duplicate submissions, preserves the row/account/password/jobs, and restores focus to its trigger.
- `DELETE /api/admin/users/{userId}/sessions` requires an administrator and its own CSRF token for
  cookie authentication. Recheck/lock the administrator session, serialize with the target
  principal's sign-in fence, revoke valid sessions and audit atomically. Avoid account locks so
  ingest file commits do not block this identity-only command. Unknown/admin targets return 404; an
  already expired or revoked target is a successful no-op without another audit. New sign-in is
  allowed.
- Account states distinguish active, suspended and deletion in progress/failed. Suspension and
  deletion cannot race to re-enable a deleting identity. Self/admin deletion, role promotion and
  changes to immutable username/email are not offered by this user-management page. Server state is
  authoritative across browser tabs.

### Disable And Enable

- Disable and Enable use the shared compact confirmation dialog, name the selected username and
  initially focus Cancel. Pending submissions are serialized; errors retain the dialog and row.
  Success updates the selected identity's status and restores row-trigger focus. Tab exit closes the
  dialog; late replies cannot reopen it.
- Enable confirmation copy is **Enable @user? The user will be able to sign in again and automatic
  sync will resume on schedule. Revoked sessions and canceled jobs will not be restored.** Replace
  `@user` with the selected bold username.
- `PUT /api/admin/users/{userId}/access` accepts required boolean `enabled`. Administrator
  authorization and independent cookie CSRF are required. The fixed privileged function rechecks the
  active administrator session, locks account then principal and rejects administrator/unknown
  targets or deletion lifecycle conflicts. Repeated desired-state commands are idempotent and each
  accepted command is audited.
- Disable sets account state `disabled` and principal `disabled_at`, revokes all cookie/bearer
  sessions and invalidates an outstanding scheduler lease. The normal next-due time, source
  configuration/credentials and user data remain retained. Existing cancellation engines cancel
  queued jobs and cooperatively cancel running ingest/Coverage, including their ordinary terminal
  snapshot/staging cleanup. Completed imports and valid Coverage are not rolled back.
- New job insertion is fenced against the account lifecycle, including requests authorized just
  before disable. Sign-in retains an account/principal issuance fence through session commit so it
  cannot race a completed disable.
- Enable clears suspension only for active/disabled accounts. It restores sign-in and normal
  next-due scheduling, never old sessions or canceled jobs. Unused automatic-retry allowance does
  not revive a canceled Coverage run; an eligible manual retry or genuinely changed desired target
  follows the ordinary job policy.
- Correct owner credentials for a disabled account return `401` with problem type
  `urn:workouts-explorer:problem:account-disabled`. Show exactly **Your account has been disabled.**
  below Username/Password using the ordinary sign-in error summary. Incorrect/unknown credentials
  retain generic feedback; never display raw server details. Recovery does not reactivate the
  account. Existing API-401 confirmation and sign-in redirection remain the detection mechanism; no
  new session polling is added.
- At the owner's explicit request, the SQL is folded into `002_account_lifecycle.sql`. Account
  access has no standalone migration. Canonical033 is reserved for region management; the
  application source/schema is33 with minimum runtime32. Existing installations use the separately
  rehearsed catalog/ledger adoption.

### Registered And View Usage

- **Registered**, between Email and Status, is the immutable principal creation timestamp formatted
  in the browser's local time zone as `Oct 16, 2025`, without time. Invitations display unavailable.
  Date sorting compares instants and initially selects newest-first, with unavailable values last.
- **View usage** opens compact **Usage by <name>** with three fields and an upper-right X close
  control, without a footer or bottom action buttons. Its title is **2rem**; the close button reuses
  Provenance's icon-button and multiplication-sign glyph rather than a separately positioned SVG.
- Clicking any non-action area of a user row opens the same **View usage** dialog, with a hand
  cursor. The username is a native keyboard-operable button, and focus returns there after a
  row-initiated dialog closes. Row action menus remain independent. Invitations have no usage
  projection and are not clickable.
- **Last sign-in** is local date/time, such as `Oct 20, 2026, 8:25 PM`. It tracks successful
  cookie/bearer session issuance, not failed login, and survives session expiry/revocation/cleanup.
  Schema 032 backfills available history and maintains a principal timestamp through a privileged
  trigger, not API timestamp writes.
- **Workouts** shows non-deletion-pending workout and route counts, such as `245 (145 routes)`.
  **Last workout** is the latest workout's date in the requested local time zone, such as
  `Oct 18, 2026`. Unavailable is not zero.
- `GET /api/admin/users/{userId}/usage?timezone=<IANA zone>` returns only name, last-login
  timestamp, counts and local date. The fixed SECURITY DEFINER function validates an active
  administrator session, scopes its internal read and restores logical account/session GUCs on
  success and exception. Owner API permissions, private rows and capability issuance do not expand.
- Return focus to the row trigger; cancel obsolete requests on dismissal/tab exit. Late responses
  cannot reopen the dialog or display another user's result.

### Invitations

- Manage invitations from Users row actions/detail, not another left-nav category. Future
  detail/history includes pending, accepted, expired and revoked invitations, with email, creation/
  latest issuance, expiration, delivery outcome and sanitized action history. Invitation/reset token
  values and verifiers never appear in responses or audit.
- Resend rotates the token and expiry to the same email. Accepted/revoked invitations cannot be
  resent as pending. Retryable delivery states remain visible; a failed email is not presented as a
  delivered invitation.
- Revoke prevents acceptance. Resend, revoke and acceptance resolve transactionally so concurrent
  operations cannot consume a token twice or create duplicate users.
- Implemented Resend posts an empty JSON object under the shared JSON POST/CSRF contract,
  invalidates the old unused token and grants the configured `users.invitations.expirationDays`
  whole-day period (default7, allowed1..30) from fresh issuance. Revoke removes the row, invalidates
  unused tokens and permits later re-invitation while retaining audit. Success shows no extra
  message; transport/action failure is an error, not an expected delivery-pending notice.
- Once the server acknowledges SMTP DATA, a later QUIT/connection-close failure is not a send
  failure. Failure to record an accepted delivery is logged without secrets and does not falsely
  report that email was unsent or invite duplicates.

### Account Deletions

**Implemented at Helm 173; folded to schema/minimum runtime 32/32 at Helm 174.** Helm 177 adds
bounded retries for deletion-acceptance lock contention and clickable Users rows for usage. Native
PostgreSQL contention/purge checks, 22 administrator component tests, Go checks and
candidate/deployed Chromium dark/WebKit light checks pass. The owner's purge/fresh-registration
expectations include historical data and later schema additions, not only the rows currently visible
in the explorer.

- **Delete user** opens the shared compact destructive confirmation naming the selected username and
  focusing Cancel first. Its title is **Delete user?**; preserve the existing warning, then reuse
  the range-deletion confirmation field: bold **Type DELETE to confirm.**, a text box with
  **DELETE** hint and Cancel/Yes buttons. Yes remains disabled until the value is exactly uppercase
  `DELETE`, without whitespace trimming. Clear confirmation on reopening or choosing another user;
  pending acceptance disables both the input and duplicate submission. On
  `DELETE /api/admin/users/{id}` acceptance, upsert that same row to yellow **Deleting**, retaining
  all other accepted rows and sort/scroll. Never optimistically remove an accepted deletion.
- A database lock timeout before acceptance returns the sanitized `account-deletion-busy` Problem
  Details type. Keep the confirmation pending and retry that condition at one-second intervals, at
  most 14 retries (approximately one minute including each three-second lock wait). Show waiting
  feedback; never retry unrelated errors automatically. Stop scheduled retries on admin-session
  replacement or tab exit. Exhausted contention can be retried with Yes in the same dialog, without
  reloading the page. Account/enqueue/sign-in fences are unchanged.
- Users polls at the configured active cadence, accelerated to at most 10 seconds whenever a row is
  Deleting. Compatible refreshes keep existing row nodes mounted; remove only the completed identity
  when authoritative directory data omits it. Inactive views pause polling and close transient
  dialogs. Late old-session/tab replies cannot reopen dialogs or restore identity state.
- Deleting rows offer **View deletion**, returning only sanitized phase/counts/error status. A
  dialog can be closed without canceling the task. **Retry** nudges the same durable task; no
  undo/reactivation/task-cancel operation is offered.
- The account purge task is admin-owned and survives removal of all owner job rows. Original
  identity/invitation/reset/session state is removed, username/email are released and
  re-registration creates new principal/account UUIDs and defaults.
- Fixed, dependency-ordered batches cover every current private account table and verify zero
  remaining rows. Inventory drift fails closed. Transaction-bound private capabilities permit only
  the purge path to bypass normal append-only/maintenance callbacks; foreign keys remain enabled. No
  runtime receives raw DELETE authority.
- The checked inventory includes per-source schedules and both Coverage language-cache tables.
  Unknown account-scoped tables still stop purge before any batch. Announcement audience and
  delivery rows cascade with the final principal removal; shared announcements remain readable,
  including an empty Specific users audience, without broadening to All users.
- Private execution receipts are registered before worker work and cleared only after local cleanup.
  Restart scavenging acknowledges the same pod/root. Abandoned receipts remain blocking unless the
  exact chart-owned emptyDir pod UID has been disposed/replaced, verified through namespace-only
  read-only get-pods access.
- The API retains no identity-keyed avatar memory cache. App-owned selections, reports, tile/LOD
  state, deduplication/deletion markers, retry/outbox state and source inventories are removed.
  External Local/iCloud exports and public OSM data remain; backups/WAL/lost-volume media retain
  infrastructure boundaries.

- On acceptance, atomically disable authentication, revoke all user sessions and prevent new
  manual/scheduled work. Cancel queued account jobs and request cooperative cancellation of running
  jobs.
- Wait for jobs to become terminal or abandoned leases to be recovered; clear encrypted snapshots
  and staging before capturing the owned purge targets. Purge cannot race a worker that may still
  commit account data.
- Purge sources/credentials, workouts/routes/provenance, Coverage and aggregates, preferences,
  notifications, private tile/selection/report state and owner job diagnostics. Use the complete
  schema inventory, including later additions, to verify purge completeness rather than relying on
  this prose as a table list.
- Show cancellation/draining, purge progress, timestamps, safe counts and failures. A partial
  failure leaves the account disabled and has durable retry/resume state; completed work is not
  recreated. Preserve a minimal sanitized admin audit.
- An accepted account deletion has no Reactivate, Undo or generic Cancel action. Repeated requests
  cannot create competing purges. Completed/unknown targets follow the existing not-found contract.
  Backups/WAL follow infrastructure retention; task completion is not a claim of immediate physical
  erasure there.

## OSM Maps

### OSM Processing Settings

Settings > **Application settings** includes the persisted, default-enabled **Monitor available
database storage** checkbox under **OSM processing**. Its four-line styled help explains that this
default applies to processing batches and each actual start/resume captures the latest default,
while a running execution keeps its captured policy. Completed history retains the final execution's
value. Saving requires administrator browser authentication, CSRF and optimistic revision checking;
late acknowledgements must not cross session replacement. Do not place this mutable setting in the
read-only Helm configuration section.

Progress shows a right-positioned, left-aligned two-column/two-row storage table. Row one is on the
current task/elapsed line: **Database storage monitoring** and **ENABLED/DISABLED**, with cell
padding replacing the former two spaces. The state keeps shared all-caps heading typography, green
for ENABLED and muted n/a gray for DISABLED. Row two is **Database storage used** and a bold
ordinary-value size, preserving mixed-case MiB/GiB. Use the measured snapshot for this job's
matching build, yellow until successfully completed/promoted, then the matching active generation
footprint in normal theme text. Give known values an exact-byte tooltip; show n/a rather than
another build's footprint or an estimate. The controller publishes the promoted build identity and
measured footprint together during promotion reconciliation rather than waiting for the periodic
catalog refresh. Independent job/catalog polling must work in either order: retain the measured
candidate for the same current request while promotion catches up, or use the matching promoted
footprint even before the job's promoted flag arrives. Keep candidate-only measurements pending;
never reuse a superseded request's candidate or another build's footprint. Subscribe to the same
catalog data as Regions and refresh it every five seconds while the dialog is open, including the
completion handoff. Allow wrapping on narrow viewports without overflowing or obscuring the task
line. Deletion is not subject to these monitoring checks. The authoritative
[work-unit matrix](osm-region-updates.md#storage-monitoring-policy) defines precisely which
probes/waits/conditional vacuum are skipped; cleanup, checkpoints, writer-primary/ownership checks,
validation and required statistics are retained. Enabled mode accepts recent healthy readings and
only waits for new readings on low headroom, rather than stalling every batch.

This tab manages public OSM extracts used for Coverage, not background MapTiler styles or private
user routes. Reuse the implemented [resumable updater](osm-resumable-rebuild.md) and
promotion/reconciliation logic.

### Regions

- Region updates and their bundled controller are enabled by default in Helm. With
  `osm.regionUpdates.enabled=false`, lifecycle mutations are disabled in the table and rejected by
  both command APIs. Boundaries and existing job details remain readable, including through the
  Status cell. Catalog refresh has its separate `osm.catalogRefresh.enabled` flag. While disabled,
  show **Region updates have been disabled in this installation.** above the Regions heading row,
  using Data Sync's dismissible warning frame. Dismissal is scoped to the current administrator
  login and survives compatible navigation/reloads; a new login or a subsequent enabled-to-disabled
  transition shows it again. Eligible lifecycle actions remain visible but disabled, while
  boundaries and recorded progress stay readable.
- Region lifecycle actions now use the dedicated controller described below. Download/Reprocess
  requests enter a durable Waiting queue, default dispatch concurrency1 (Helm-configurable), and
  expose distinct Downloading/Processing activity. The shared-database writer lock remains stronger
  than dispatch limits.
- Updater/cleanup Jobs identify the stable controller Deployment as their Kubernetes owner, not its
  replaceable pod or ReplicaSet. Owner lookup is a name-scoped, read-only Deployment GET; no
  owner-delete permission is added. Existing request labels, approved-image validation and Job/pod
  UID guards remain enforced.
- Pause retains checkpoints and shows Pausing until stopped, then Paused. Resume requeues with
  Waiting behind running work. Cancel discards the unfinished candidate and shows Canceling until
  stop and cleanup are confirmed, then Canceled. A canceled/paused run retains its audit/task
  history. View progress remains available for Canceled/Paused/Failed and active started work.
- View progress titles use **Downloading <region ID>** or **Processing <region
  ID>** while active and **Processed <region ID>** after successful completion,
  including in-place completion polling, with a top-right X. The smaller current-task line has the shared circular
  icon and **21 of 58 — clip-replacements — batch 25 of 95** formatting. New processing
  inventories start with prepare-source, then download; earlier 57-step requests
  retain their numbering and historical combined source timing. Only show a
  batch suffix/count when the repeated task has a known total >1; completed rows
  retain their recorded batch counts. Append active execution elapsed time,
  including between-batch bookkeeping/metric waits, while processing, and the
  recorded active wall-clock total after completion. Paused/queued
  intervals do not inflate the timer.
- The current-task icon uses the same task state as the corresponding table row, rather than
  substituting the aggregate job state. Never-started queued work reserves the waiting spinner in
  both locations. The final validate/finalize task remains Running with no Finished time through
  publication, storage cleanup, statistics maintenance and temporary-file cleanup. Complete it only
  after these succeed, including post-promotion retries and legacy 57-step requests.
- Before task execution, show only a spinner and the waiting message, without a step counter or
  fabricated running table task. Queued resume history keeps its real task icons. On
  open/current-task or stop-state changes, follow the current row: 1–20 at the top, 21–57 with row
  `n-19` fully visible below the sticky header, and the final task at absolute bottom. Adjust for
  shorter viewports; same-task polling must not undo a manual scroll. Following past task 20 uses a
  one-second scroll with 250ms acceleration, 450ms constant speed and 300ms deceleration. Manual
  scroll input interrupts it; reduced motion is immediate.
- Download errors use **Failed to download <URL> | <reason>**, without repeated task/region
  prefixes. The source URL is an inline copy button, not a navigation link. Reuse shared
  tooltip/theme/focus behavior; support click and keyboard activation, copy only the URL and provide
  accessible success/failure feedback. Reset copy feedback when the message changes or the dialog
  reopens, and wrap long source URLs within the mobile error panel.
- All task failure summaries omit the redundant `<task> failed:` prefix; existing history also hides
  that current-task prefix in the dialog. Log instructions use **Review the updater pod logs for
  this job.** Preserve a specific validation-gate cause when available rather than replacing it with
  an exit-code fallback.
- Its sole task table is ordered and unsortable, with no search or page buttons and ten-second
  open-dialog polling. Show up to twenty whole rows plus the exact legacy 8.875px partial-row
  allowance when more tasks remain, on desktop and tablet alike. At Home the partial row is empty
  padding, with its icon and text just outside the clip. Reserve that exact height without rounding
  along with the measured title/status/error chrome, sticky header, borders and scrollbar before
  selecting the largest fitting whole-row count. Preserve the separate 20px bottom gap; do not clip
  a whole row or remove the intentional partial-row preview to meet the height cap. Short
  inventories reserve only their actual rows unless the viewport requires fewer. Font, wrapping,
  error and viewport changes recompute the fit without replacing the scrollport or changing
  manual/follow behavior. Horizontal scrolling remains available when required. Columns are Step,
  Task, Batch, Started and Finished. The step number is right-aligned in a shared lane and every row
  reserves icon space, including unstarted tasks. Completed/running/failed/canceled marks are green
  check/spinner/red X/gray X; local timestamps refer to the first batch start and whole-task finish.
  Missing or inapplicable values use muted `n/a`. Stopped outcomes get the shared framed
  error/status summary. See [the region update guide](osm-region-updates.md).
- Opening progress focuses its scrollable step table. Native Up/Down and Home/End scroll that list
  without moving the underlying page; polling preserves focus and scroll. Closing returns to the
  invoking status/menu action or its surviving fallback.
- View job progress and the status shortcut are enabled immediately for every admitted request,
  including never-started Waiting downloads and queued deletion. Titles use the operation's phase
  immediately. The current line reserves a spinner and names the first step alongside Waiting for
  updater capacity/Waiting to start; resumed requests retain their current step and Waiting to
  resume processing.
- Hovering a task name uses the help cursor and shared styled tooltip, also available on keyboard
  focus. The tooltip takes its text directly from the corresponding **Work and completion boundary**
  cell in the [rebuild inventory](osm-resumable-rebuild.md#full-rebuild-batch-inventory), imported
  and watched by the UI build rather than maintained as separate copy. Descriptions explain the
  purpose in plain language, use at most two sentences and omit database/algorithm jargon. Cleanup
  and older-job help follow the same rule.
- Downloading, Processing, Canceled, Paused, Failed and Ready status cells open the same View
  progress dialog when a run history is available. Reuse the shared full-cell action, accent hover
  and single keyboard stop; closing returns focus to that status action. Ready without managed run
  history remains plain text.
- Ready and Stale offer Reprocess region; Paused offers Resume processing and Cancel processing;
  Failed offers Resume processing and Clear job status; Canceled offers Download region and Clear
  job status. Keep shared boundary/history and separate deletion actions. Failed Resume restores
  prerequisites when no durable import checkpoint survives, otherwise it resumes durable processing.
- Clear job status hides the latest stopped outcome, restoring Available without a promoted
  generation or Ready with one. Preserve run/audit history and region data, reject active work and
  do not revive an older failed overlay.
- An uncleared canceled/failed job remains the progress target. After clearing it, restore View job
  progress from a successful promoted job matching the catalog's displayed build ID, or a successful
  deletion when the restored baseline is Available. Do not substitute unrelated-generation history
  or resurrect an older stopped overlay; if no matching history exists, leave progress unavailable.
- Status-cell actions preserve semantic normal colors in both themes: running/ pending/stopping
  yellow, failed/deleting red, paused/canceled muted gray, Ready green and Available normal text.
  Shared cell hover still uses the accent.
- Context menus put View boundaries first and View job progress second when applicable, then a
  divider before job commands. Failed orders Resume processing then Clear job status; Canceled
  orders Download region then Clear job status.
- Generation values are region-local successful-promotion numbers starting at1; failed/canceled
  candidates do not advance them. Keep immutable global build IDs for internal references, and match
  duration/promotion history by that build ID.
- Finished timestamps show first-to-final active task-span elapsed help, including metrics-settle
  waits and using the actual post-wait Finished boundary. Recorded task spans can overlap for
  revisited phases; the job total is independent. Known totals show elapsed help such as **2m 40s
  total**, using the styled tooltip and question-mark cursor. Accumulate completed batch runtimes,
  excluding failed attempts and pause/resume idle time. Generation help combines the promotion date
  and matching completed job total, including successful promotion/cleanup; historical unknown
  totals stay omitted rather than inferred from timestamp differences.
- Keep the boundary outline at **5px**. Larger round-join radii are not pursued when they require a
  heavier stroke; retain `line-join: round` and `line-round-limit: 0` without modifying the
  geographic boundary geometry.
- Refresh help must dismiss on pointer exit, outside click, Escape and window blur. Replacing the
  clicked button with a status label must clear stale child focus, and subsequent progress-counter
  updates must not resurrect dismissed help. Completion polls update existing rows automatically and
  restore the action.
- The Regions table reuses Accounts/Users' `workouts-section`, H2 section-line and right-hand
  **Refresh catalogs** text action, with a Regions-only **87rem** maximum width shared by its
  heading, search, table and footer. Workout log's maximum remains 90rem. Do not add an
  Administration eyebrow, separate page title, provider cards or search-disclosure button. A divider
  precedes the always- visible Road Coverage-style search field and shared table viewport.
- Columns, in order: **Name**, **Date**, **PBF size**, **Downloaded**, **Generation**, **Database
  usage**, **Workouts**, **Status**, then the shared ellipsis menu. All sortable columns break ties
  by the displayed **Name**, ascending and case-insensitively, including equal unavailable values.
  Hidden region IDs are not used to determine the displayed tie order. Name defaults ascending;
  date/size/downloaded/usage default descending when selected. Generation is not sortable. Missing
  values use Workout log's muted `n/a`, not Unknown/dashes/zero. Date/size lanes right-align within
  the common column extent while that extent stays left-anchored in its padded cell.
- Generation reuses the same right-aligned numeric lane. Its styled help target has a minimum width
  of **2em**, right-aligned to the number; the rest of the cell keeps its ordinary row cursor rather
  than a cell-wide help cursor.
- Workouts uses a **9rem** track, widened by 3rem after its initial addition. Status is 1rem
  narrower and PBF size is 1rem narrower than the initial Workouts layout; the other tracks retain
  their widths. The minimum table width is **71rem**. It uses Generation's right-aligned numeric
  lane and **2em** minimum styled hover target, and defaults descending when sorted. Its value is
  the distinct all-account workout count for routes intersecting the region, including routes not
  yet processed. Its help reads **n coverage routes**, counting applied results for current route
  inputs using this region's latest promoted generation. New promotions reset that progress count
  while retaining the total; successful Coverage updates increase it. When fewer routes are current
  and a current readiness proof confirms missing map data, append **| n missing additional
  regions**. This counts blocked routes, not distinct missing map regions. Stale readiness awaiting
  reconciliation and fully covered multi-region routes do not add this suffix. Without a generation
  value, Workouts has no tooltip/help cursor and inherits the row's ordinary hand cursor. With a
  generation, Workouts is success green when the workout and current-route counts are equal, and
  running yellow when fewer routes are current. Zero of zero is complete. Without a generation, it
  retains the normal text color.
- Pin Name on the left at 13rem in constrained tablet layouts; at the full preferred desktop frame
  restore the original wider Name and narrower Status sizing formula. Pin Status and the fixed
  ellipsis track on the right. All other columns fit their complete headers/sort arrows and
  displayed values without ellipses. Let the unpinned middle scroll when those minimums cannot fit,
  instead of compressing header text. Use the shared DataTable sizing/pinning machinery. Pinned
  surfaces and padding mask scrolling content without vertical dividers or shadows.
- Date displays the local short calendar date; its tooltip gives exact local
  date/time/seconds/time-zone abbreviation. PBF size and Database usage tooltips contain only
  grouped exact bytes. Database usage always has one decimal place. Downloaded shows the recorded
  download date with exact downloaded bytes in its tooltip. Generation's tooltip combines the
  promotion's long local calendar date with the matching completed job's active wall-clock total
  when recorded. Name's tooltip is its full provider-qualified region ID, centered above the pointer
  using shared cursor-following positioning. Keep the hand cursor to advertise the boundary-map
  action. Provider HTML line breaks become spaces; raw slug labels such as `us/district-of-columbia`
  are displayed as **US / District of Columbia**, without changing stored IDs.
- Title casing is generic word-level formatting, not a region-name allowlist. Capitalize
  words/hyphenated components, preserve existing acronyms/internal capitals, and lowercase common
  prepositions/articles except at a segment start. This covers **Polynésie Française (French
  Polynesia)** as well as localized Polish/Czech labels. Keep punctuation and provider IDs intact.
  Minor words include **mit**, **et**, **y**, **with**, **de**, **da**, **la**, **includes** and the
  whole abbreviation **a.k.a.**. Keep them lowercase unless they begin the name/path segment.
  Parenthetical descriptions do not reset that first-word exception; e.g. **(includes …)** and
  **(a.k.a. …)** stay lowercase.
- Stale is yellow and uses the shared tooltip with exactly
  `Updated matcher policies require reprocessing`. A promoted map is Stale when its
  importer/derivation contract is older than current processing requirements; it remains usable. A
  matcher-only policy change does not by itself stale region data. Retained job statuses keep
  precedence until cleared, and successful old-version job history must not erase the underlying
  Stale state. Stale retains the ordinary job-progress action when history exists and the same
  Reprocess region action as Ready.
- Ready is green, Downloading/Processing yellow, Failed/Deleting red, and Available ordinary theme
  text. These are region lifecycle states, not catalog-refresh states: a global metadata refresh
  must not label every region Processing.
- Paginate using the administrator's **10, 25, 50, 75 or 100** preference. Keep current row/cell
  nodes mounted through compatible paging, sorting, searching and polling; hide unused slots on a
  short last page. Preserve the unfiltered viewport capacity through searches and filters. The
  Regions footer has unchecked-by-default **Show all regions** on the left and standard page buttons
  on the right. Unchecked excludes only Available. Reserve 10 visible row slots for preference 10,
  otherwise 25, even when the filtered/default view has one row. Larger preferred pages retain all
  records within the scrolling frame.
- Regions owns its `osm-regions-*` search/footer/checkbox/name/status/map hooks; equal properties
  may share CSS selector groups with Road Coverage, but Regions must not inherit Road Coverage's
  checkbox positioning. The Regions box omits Road Coverage's +1px downshift, moving only that box
  up by one pixel. Right-align the ellipsis trigger so its top/right/bottom insets match,
  independent of spare column width. A missing value without tooltip content is a plain `n/a` span
  and inherits the clickable row's hand cursor, not a help cursor.
- The persistent Regions search opts into navigation while unfocused. Admin shortcuts 1-4 and arrow
  paging remain enabled outside focused editing; focused input, open menus, modal ownership,
  modifiers and composition remain guarded. **A** toggles **Show all regions** on this page only,
  resets paging just like clicking the checkbox and exposes `aria-keyshortcuts="A"`.
  Uppercase/lowercase work; key repeat must not toggle repeatedly or leak to inactive admin
  sections. **/** focuses the visible search field in the current dialog, or the active page when no
  dialog is open. Prefer the focused paging region when it has its own search. Do not fall through a
  search-less dialog, steal menu/typing ownership, intercept modified/composition keys or insert the
  activating slash. An already focused input still accepts literal slashes, and a held focus
  shortcut must not fill the newly focused field with repeated slashes.
- Failed, resumable, unpromoted candidates also offer **Cancel processing** through the existing
  audited cancellation command. It discards only the unfinished candidate before a fresh
  download/reprocess under changed processing rules; failed post-promotion maintenance cannot use
  this action.
- While a refresh is pending/running, replace the action with a yellow, non-clickable **Refreshing
  catalogs** help label. Tooltip progress reads **123 of 554 regions cataloged**; partial-result
  help uses ** — ** before **cached values retained**. Do not leave a gray clickable-looking action.
- A row click or its native keyboard name action opens **View boundaries**. On touch devices,
  tapping Name, Workouts or any other value with enabled help pins its tooltip instead. Empty cell
  space and values without help retain the boundaries action, and the ellipsis menu's **View
  boundaries** remains available. Long-press text selection remains native. The ellipsis menu is
  independent. The modal title is the region name, with top-right X dismissal. Use the theme's
  **Streets** MapTiler style and a magenta boundary: 25% fill and a five-pixel outline, both below
  every base-map symbol/text label. Boundary line segments use rounded joins at their corners. Set
  `line-round-limit: 0` as well as `line-join: round`; MapLibre's default 1.05 otherwise converts
  shallow round joins back to miters at obtuse corners. Fit the boundary when opened and restore
  focus to the source row action. Prefer a square canvas at the existing dialog width, but shrink
  its height to the visible space below the heading on shorter screens. Resize the map before
  fitting and refit when its actual host dimensions change, including rotation. The full padded
  boundary, attribution and heading/X remain visible without scrolling the dialog. Theme changes at
  unchanged dimensions preserve the user's camera.
- Keep one map/WebGL canvas alive across dismissals and subsequent region examinations. Park its DOM
  node while the modal portal is absent; reopening reparents/resizes it, replaces the boundary data
  and fits the selected extent. Theme changes replace style on that same map. Only session/workspace
  teardown disposes it. Fetch/cache geometry per region, not in every bulk list response.
- Hashed module requests never fall back to SPA HTML. If the map module fails after a confirmed
  application update, allow one bounded reload and restore the same session's region, search,
  visibility, sort and page. An unchanged build, offline request or repeated failure offers **Reload
  page** without looping; geometry/style failures retain ordinary Retry behavior. Create the map
  only after its modal host is attached, then retain the same canvas across dismissals.
- **Delete region** is a danger action below a divider, enabled when stored data remains and no
  updater/cleanup is active. Its shared confirmation names the actual region and focuses Cancel.
  Acceptance immediately shows red **Deleting**; its status opens the three-task deletion progress
  dialog. Keep Deleting through interrupted cleanup/retries and until the pod has stopped, the
  durable receipt is complete and all region relations/temporary processing schemas are physically
  gone. Then show Available and clear generation/download/usage values. Preserve provider
  boundaries, audit/promotion history and other regions; old checkpoints cannot resume after
  deletion. Available rows follow Show all regions as usual.
- Deletion progress uses **Deleting <region ID>** while pending/running and **Deleted <region ID>**
  after successful cleanup, including in-place completion and historical progress opened from
  Available. Its three steps use the same short-list sizing contract as other progress dialogs.
- The confirmation has three logical lines: **Delete <name> (<region ID>)?**; **This will
  permanently delete processed map data as well as data from any unfinished processing job to
  reclaim database storage; this region will then become available for download again.**; **Workout
  routes in this region that have already updated their coverage will continue to display
  unaffected.** Already-applied, unchanged Coverage remains enabled/current without a missing-map
  tooltip or stale icon solely because regional source data was removed. Regional high-watermarks
  survive deletion; a newer promoted generation properly makes prior Coverage stale. Routes without
  applied Coverage still need active map data.
- **Refresh catalogs** queues a durable administrator-owned application job for configured
  `osm.dataProviders`; equivalent active requests coalesce. Accepted work survives browser
  closure/navigation and worker replacement. Active refresh polls at most every five seconds;
  inactive Regions pauses reads.
- Save each supported provider index first, then obtain PBF Content-Length and Last-Modified with
  HEAD-only requests. Honor `osm.catalogRefresh.metadataConcurrency` (default **5**, range 1-32),
  including redirects and bounded retries, independently of owner ingest slots. Geofabrik is the
  only current adapter. Unsupported providers produce safe failure status.
- Track provider attempt/success and per-region metadata observation/attempt separately. Failed
  metadata requests retain prior values; report checked/total, failures and partial outcomes.
  Lease/token fencing and an OSM advisory lock exclude competing refreshers. Retry abandoned
  executions at most three times.
- Show Name/Status, current provider PBF size/file date, the active generation's download
  date/actual bytes and current database footprint using the column labels and formatting specified
  above. The active-generation component sums its three canonical partitions including
  indexes/TOAST; the separate yellow component is its measured retained build. Exclude shared
  metadata/timezones, retired garbage, WAL, backups and replicas. Legacy download times remain null
  in metadata and display as `n/a`. Preserve search/sort/scroll and existing rows.
- The worker refreshes public storage projections every five minutes without provider HTTP.
  Promotion also records a processed-size snapshot. PBF source timestamp, download completion and
  promotion remain distinct metadata fields. Support hierarchical provider IDs while retaining
  existing norcal/socal IDs.
- The API reads admin-only application projections, not an OSM writer login. The worker's separate
  `workouts_osm_catalog` role has region INSERT/UPDATE, bounded public generation/storage reads and
  a per-region size function only; no generation promotion/delete/DDL or Kubernetes Job-launching
  permissions.
- List configured, prepared and in-progress provider-qualified regions. Search the supported
  provider catalog by display name/ID to choose an initial region; show published extract metadata
  and available size/coverage information.
- Distinguish deployment-declared initial regions from the catalog's prepared regions. Preparing an
  additional region changes durable OSM catalog data, not Helm values. A later rollout cannot
  overwrite a promoted catalog generation.
- Start initial preparation or refresh, with source version/timestamp/checksum, current promoted
  generation, importer/derivation versions, last success, active task and safe failure status.
  Resolve provider URLs from the supported catalog; do not accept arbitrary download URLs, SQL,
  images or pod specifications.
- Show actual download/filter/import/derive/validate/promote stage activity, checkpointed batches,
  counters and timestamps. Unknown totals remain unknown. Download/import before the durable
  checkpoint has different recovery behavior from a retained post-import build; explain when an
  initial stage must restart.
- Coalesce equivalent requests across active region operations. Preserve the updater's stronger
  database-wide writer lock as well as regional coalescing; independent installations using the
  shared OSM database cannot launch competing writers merely because their application task queues
  are separate.
- Existing promoted data remains readable while a candidate builds or fails. Validation and reader
  readiness must pass before atomic promotion; no manual force-promote/skip-validation action is
  provided.

### Update History

Implementation is deferred. Unimplemented admin sections use a content-sized `sync-feedback` cyan
frame centered horizontally and vertically, containing only **This section will be implemented in a
future release.** Omit the Administration eyebrow, section heading and old planned-slices card. Keep
the navigation label and an accessible content-region name. Preserve history/audit data for later
use.

- Provide administrative task history/detail, generation and stage history, bounded sanitized
  events/logs, retries, active execution and promotion outcome.
- Resume retained work only with matching source/tool/image/stage fences; show a safe explanation
  when a new candidate or retained compatible image is required.
- Offer cooperative stop, with Pausing/Canceling shown until confirmed stopped. Managed Pause
  preserves resumable work; managed Cancel explicitly authorizes candidate discard and remains
  Canceling until cleanup is verified. Standalone CLI cancellation retains the existing explicit
  Abort candidate recovery path.
- A retry/resume of a blocked generation cannot bypass an operator clearance. Preserve existing work
  and avoid creating a second generation for that region.
- Show public promotion/reconciliation status through bounded operational summaries. Reconciliation
  remains private account-owned work and must not reveal account routes, workout identities,
  coordinates, visit dates or user job logs.
- If promotion succeeds but downstream handoff fails, retain the promoted result and retry the
  durable handoff; do not report a complete end-to-end success or rebuild the public dataset merely
  to recreate the missing obligation.

### Storage Usage

The content heading is **Storage Usage**. Reuse Consistency's section cards, disclosures and
spacing, including the shared bounded `DisclosureChevron`. Sort the observed read/write primary
first and open it initially, followed by initially collapsed read-only replicas. Titles identify the
actual pod: **Read/write primary: postgresql-postgresql-0** or **Read-only replica:
postgresql-postgresql-1**. Retain deliberate disclosure choices during refresh, main-tab retention
and OSM sidebar-page navigation, including Storage usage to Regions and back. Retain the storage
component within its session-bound workspace, with polling paused while hidden. A new login/browser
reload resets to defaults; untouched sections follow an observed role change. Determine roles from
PostgreSQL exporter observations, not pod ordinals.

Each section shows a horizontal filesystem-usage bar on the left and a two-slice used-space pie
chart on the right. Match the measured Consistency bar thickness and rounded ends. Display total
capacity at the right, vertically centered with the bar. Format GiB with at most one decimal and no
artificial trailing zero. Place the used-size label inside the filled bar with equal vertical/right
inset, or just outside its right end when the padded text does not fit. Use theme-aware text shadows
only for the inside label. Whole-GiB axis ticks target ten-percent intervals; narrow views can omit
alternate labels rather than overlap them.

At desktop widths, prefer 80% of the page-based report width, with the established report maximum
and page insets. Clamp to the available content width rather than taking 80% of that remaining width
again. Pinning navigation shifts the section right and consumes available room before shrinking it;
narrow screens retain the available width. Use a 108px pie circle (25% smaller than the original
144px circle), with the circle/legend group flush to the content right edge while side-by-side.
Allocate remaining width to the bar and leave twice the card's inner padding between the capacity
label and pie. Vertically center the complete bar block, including its metadata and axis, on the pie
circle.

At tablet widths through 86rem, Storage Usage can widen up to the desktop maximum of 72rem, clamped
to the padded content width. Its explanatory footnote stays on one line when it fits; narrower
portrait or pinned layouts wrap normally rather than overflow or reduce the font size.

When charts stack vertically, keep the bar chart at the full available width and center the combined
pie/legend group horizontally within the section frame. Retain its normal internal gap and the
established vertical spacing; do not carry the desktop right alignment into stacked mode.

In stacked mode, match the vertical gap from the bar X-axis to the pie/legend group to the group's
bottom gap inside the section frame. Use the section inset for that gap and a natural axis line box,
eliminating unused axis height. Side-by-side alignment, axis height and horizontal spacing remain
unchanged.

Above the track, show **data-postgresql-postgresql-0** in foreground text followed by
` — measured on 11/27/2026 at 11:54:55 AM`, using the browser's local time and the shared formatter
cache. On the same metadata row, right-align available space to the track's right edge, excluding
the separate capacity label. The gap below this row equals the X-axis gap above its labels. Wrap
metadata responsively when the complete line cannot fit.

In the available-space caption, emphasize the GiB quantity in foreground text and the percentage in
bold foreground text; keep surrounding words/parentheses muted. The fitted used-space label includes
both size and usable-filesystem percentage, for example **17.1 GiB (34.3%)**. Measure that complete
string including padding before deciding inside/outside placement; retain the same font, margins and
inside-only readability shadow. The explanatory footer is:

> Workouts Explorer includes OSM database data and indexes, including partial builds; Other
> applications includes other databases and shared PostgreSQL storage, such as WAL, temporary files
> and overhead.

Use foreground emphasis for the two application/category names. A failed refresh with accepted data
uses this explicit two-line message:

```text
Prometheus metrics could not be queried.
Showing the last available measurements.
```

Place this notice in normal page flow below the Storage Usage title and above the first section,
with the shared report-title gap above and below it. Do not overlay the storage panels. Keep Retry
in the notice; a successful refresh removes the notice and restores the ordinary title-to-section
spacing. Storage topology feedback uses the same in-flow placement.

Keep the accepted sections and disclosure choices. The right-end capacity label prefers the actual
requested PVC size from `kube_persistentvolumeclaim_resource_requests_storage_bytes`: a `50Gi`
request is 53,687,091,200 bytes and displays **50 GiB**. This is separate from measured usable
filesystem capacity: 53,619,982,336 bytes is 49.9375 GiB. Keep used/free percentages and the
resulting bar fill based on that usable capacity. Derive automatic X-axis tick intervals and
positions from the same requested-or-fallback capacity shown at the bar end; do not force a final
tick at that capacity. For example, a 50-GiB request naturally includes 50 in five-GiB ticks, while
a 63-GiB request can end its regular ticks at 60. The capacity label's shared tooltip explains both
sizes. Requested size is optional: missing, stale, ambiguous or unsupported request measurements
fall back to filesystem size, without suppressing valid filesystem charts. Non-PVC observations can
likewise display their filesystem size without a requested size. Do not fabricate a rounded PVC
request or a zero. Primary identification requires exactly one fresh, unambiguous writable-primary
report. Zero or multiple reports produce a visible topology warning without suppressing storage
measurements. Never choose a primary based on pod ordinal or freshness. Missing or ambiguous pod
roles use **Role unavailable: pod-name**, initially expanded; known replicas remain initially
collapsed. Deliberate disclosure choices still survive role changes and recovery.

Consistency and Storage Usage share a disclosure hit target extended 12px above and below its
original title-height rectangle. Offset that padding with equal negative margins: the visible title,
card height, chart position and surrounding spacing must not change. Both added regions are
clickable with a hand cursor; keyboard/expanded-state behavior remains the same.

The fill gradient is anchored to total capacity, not stretched to the used part: green through 50%,
yellow through 70%, orange through 85%, then red. Blend within five percentage points on each side
of each threshold. The pie shows **Workouts Explorer** versus **Other applications**, as percentages
of used space. The app share is the sum of configured database sizes on that same pod, counted once,
including indexes and retained build tables. Clearly explain that the residual also includes shared
PostgreSQL WAL, temporary files and overhead; it is not exact attribution of those files to other
applications.

The administrator-only endpoint reads fresh Prometheus volume, pod/PVC mapping, PostgreSQL role and
per-database-size metrics. Anchor discovery to the configured namespace/PVC, then its Kubernetes
controller through `kube_pod_owner`; do not require the anchor's PostgreSQL exporter to be healthy
or enumerate unrelated clusters. Kubernetes metadata identifies unhealthy members independently of
their exporters. Return partial snapshots: missing, stale or ambiguous observations affect only
their pod, not the remaining sections. Missing filesystem observations produce **storage
unavailable** in the section title and muted in-card feedback; do not fabricate zero sizes,
measurement timestamps, partial-volume totals or pie percentages. A fresh database size can still be
shown as a size when filesystem usage is unavailable. Missing or inconsistent database-size metrics
leave only the pie unavailable. Cache snapshots briefly, poll only while the page is active, and
recover each section on refresh. A query-wide failure or inability to safely identify cluster
membership retains accepted charts with visible recovery feedback. No new database credentials, SQL
size scans or schema adoption are needed.

When Prometheus querying fails before any snapshot is available, show no report heading/charts.
Reuse `NoContentNotice`'s centered positioning, dimensions and typography, with a red error border
and this explicit line break:

```text
Storage Usage requires Prometheus metrics, but
the Prometheus service is currently unavailable.
```

Continue active-page polling so the charts return when metrics recover. Accepted snapshots retain
the existing refresh-failure feedback and disclosure choices.

Without configured Prometheus querying, show no report heading/charts. Reuse the same
`NoContentNotice` error framing, centered positioning and frame dimensions, with this explicit line
break:

```text
Storage usage information is not available because
Prometheus metrics querying was never configured.
```

The display is independent of the processing storage-monitoring preference. Existing
completion/cancellation workflows own cleanup. Database object usage in Regions remains SQL-derived.

Regions adds measured retained-candidate bytes for Processing/Pausing/Paused/ Failed/Canceling runs.
Measure ordinary/unlogged tables and materialized views with `pg_total_relation_size`, including
their indexes/TOAST without double counting, after each successful task/batch returns and its
scratch cleanup has completed. Retained failure/pause paths record a final bounded snapshot. Publish
snapshots through the controller; never run size scans on each browser poll. Show active usage
followed by a yellow **+ 245.6 MiB**, with independent exact-byte tooltips for each size. Without an
active generation show only yellow build usage. Ignore unmeasured, mismatched, promoted or
physically removed candidates. Sorting Database usage uses the displayed total, retaining
Name-ascending tie breaks.

## Operations

Operations contains **Announcements** only. Current task and account/region status belong in their
owning views rather than a duplicate System tasks browser. The product has one reserved `admin`
identity; no separate administrator audit-trail page is needed. Existing database evidence remains
queryable for investigation.

Region failures should reach the administrator through Alertmanager or email, especially for regions
added automatically by Coverage. Notification preferences belong in Settings. Recovery guidance
belongs under **Administrator's Guide** in the published documentation website, with links to the
relevant runbooks, not in the application's navigation.

### Announcements

The complete table/editor/delivery contract is in
[Publish Announcements](functional-spec.md#feature-publish-announcements).

- Reuse Regions' all-caps caption, search, sortable fixed-row table and menus. Columns are Created
  (descending default), Audience, Delivery, Frequency, Expires and Status. The right action is
  Create an announcement; search hints Search announcements. Use Regions' row metrics and bold
  status style, and dimmed italic n/a for inapplicable e-mail Frequency/Expires. The centered
  section, heading and search reuse the shared narrow-section composition; Announcements keeps its
  72rem maximum while Users has its own 64rem cap. On tablet screens through 86rem, use the
  available content width up to the same desktop maximum of 72rem, and compact Delivery, Frequency
  and Status tracks while retaining complete headers, date tracks and the actions target. At the
  1366px/1376px iPad landscape widths, every column fits without horizontal scrolling with
  navigation pinned or collapsed. Preserve readable minimum tracks and the existing scroll fallback
  on narrower views. Expires dates become yellow within 24 hours and gray like Expired status after
  expiration; ordinary polling updates colors in place. Audience receives all added space while
  other column widths stay fixed. Audience usernames clip on one line; each has full-name help and a
  help cursor, and full names are searchable. All users stays plain text without a tooltip.
- Delivery is Banner/E-mail and is disabled on Edit; Copy starts a new record and can change
  Delivery. Audience is All users/Specific users. Specific users opens a transactional Select users
  popup of active users, filled by column, one/two columns and at most five visible rows, with
  All/None help and shared compact Cancel/Save actions. The solid-border field uses normal text and
  a hand cursor and orange dropdown chevron; validate after first focus/blur or on Post rather than
  when first shown.
- Importance is Informational (default) or Attention!, for both deliveries. Place it left of
  Banner's Frequency. Banner frequencies are Every sign-in, Next sign-in only and Now + every
  sign-in; the latter also reaches active sessions.
- Banner Expires uses date plus unlabeled hour/minute/AM-PM controls in the admin time zone, default
  now + 48h rounded down to midnight. Help reads Minimum of 10 minutes from now; validate changes
  and Post, marking only the date field red.
- E-mail has full-width Subject above three-line Message. Message focus goes to the end except a
  pointer's explicit caret position. Empty blur is red. Keep a conditional error area above the
  footer. Discard and split Post/Send occupy two fixed 7rem grid tracks with the shared inset as
  their gap. The group must reserve its full intrinsic width in Safari rather than overflowing a
  smaller nested flex allocation. Keep equal top/bottom/right footer insets; the draft menu spans
  both actions. Retain the editor on error and coalesce busy submissions. Disable both primary and
  draft actions while any visible input has a red validation frame; correcting all marked inputs
  restores them, and Discard remains available for validation errors. While posting/sending/saving,
  disable Discard and close and block Escape/outside dismissal, including the e-mail
  delivery-polling phase after the request finishes. Keep Post/Send labels stable while busy; use
  disabled controls and a busy cursor instead of changing the action text into progress status.
- Edit applies to banners in every state and unsent e-mail drafts with no active delivery, including
  zero-success terminal failures. Pending sends expose Edit disabled; any successful recipient makes
  e-mail Sent and immutable. Copy applies to either delivery. Show Edit for both deliveries,
  disabling it when the current e-mail state blocks editing. Show Rescind for every banner, enabling
  it only while Posted and unexpired; omit it for e-mail. The API rechecks eligibility. Delete below
  a divider removes the record. Its confirmation has only the question title Delete announcement?, a
  balanced divider/footer and equal-width Cancel/Yes actions, with Yes red; show feedback only on
  failure. Banner status is Draft/Posted/Expired/Rescinded; e-mail is Draft/Sent. The first
  acknowledged recipient success completes Send and sets its timestamp despite other recipient
  issues; background work can continue without making the sent record editable. Preserve first draft
  creation separately from the table's later posted/sent time.
- Owner banners are full-width below the authenticated logo/tabs divider, above both navigation and
  content. Center a circular importance icon plus plain text with 1rem gap and 16px vertical inset.
  Use white 1rem text and a banner-owned magenta gradient: 55% opacity at the edges and 95% from 30%
  through 70% width. Back the gradient with the solid theme canvas color rather than the grid. Use a
  solid pink bottom divider about 10% brighter than the preceding pink in each theme, rendered as a
  normal CSS border without pixel-offset corrections. The shared right-edge circled-X dismiss
  control matches the importance icon with a larger click target and hides that revision for the
  current sign-in session, including later polls and reloads. Preserve explicit newlines and narrow
  wrapping. Do not show them on authentication screens or in administration. Attention! e-mails use
  importance headers, not banner icons.
- Private audience/session receipts and leased e-mail work preserve consistent fan-out,
  revision/session frequency, retry and actual delivery outcomes. Keep identity-only audit evidence
  without a separate Audit menu.

## Settings

Settings contains administrator-owned console/access state and a **read-only** Helm configuration
view. It is not a second deployment configuration editor.

### Administrator Profile And Preferences

- Use the same Gravatar proxy, generated initial/client fallback, clickable name and menu
  composition as the ordinary-user header. Username is always `admin`; email is read-only from the
  identity populated by the bootstrap Secret. Full name is editable and defaults to Administrator.
- Reuse the ordinary Preferences dialog with Profile and Display only. Display includes Theme,
  Units, Time zone, Clock format, Date format and Table rows per page. Omit First weekday, Custom
  date ranges, Workout columns and Diagnostics.
- Fit the smaller administrator dialog to its content. Keep the footer separator immediately below
  the Date format / Table rows per page row with standard body padding; retain bounded scrolling on
  short/mobile viewports.
- Persist the administrator's preferences independently from every owner's. The theme shortcut saves
  the admin preference, not an owner preference. Date/time formatting and Users/Regions pagination
  follow saved values on reload.
- Apply these across admin tabs before initial presentation where possible. Session-only
  page/filter/navigation memory remains workspace state, not a new installation-wide preference. Do
  not borrow an owner's preference endpoint.
- The shared About footer shows **Version <VERSION> | <build date>**, not a milestone label. VERSION
  is the repository file; the build timestamp is embedded in the UI artifact and displayed using
  that identity's date order/time zone.

### Application Settings

- Rename OSM Processing to **Application settings** and redirect its old route. The page has the
  shared all-caps **Settings** heading/divider, without the old Administration/OSM Processing page
  headings or a right-side heading action.
- Match the Preferences dialog's maximum width. Use its inner padding, orange category
  headings/dividers and category spacing as the template for editable settings pages. All checkbox
  frames share the minimum width needed by the longest label across all categories, not the full
  page width.
- **Accounts** contains **Notify on new account registration**, default unchecked. Its exact
  two-line styled help is **Notify the administrator by e-mail when an\ninvited user completes
  account registration**
- **OSM processing** contains **Monitor available database storage**, preserving its existing
  start/resume policy, and **Notify on job completion or failure**, default unchecked. Monitor help
  is **Ensure adequate database storage space before starting each\nprocessing batch—disable to skip
  overhead related to storage\nprobes, waiting for updated metrics, and database vacuuming.\nThis
  setting will be applied once when a job starts or resumes**
- Completion help is **Notify the administrator by e-mail when\na region processing job succeeds or
  fails**. Use shared delayed, keyboard-accessible tooltips, not long visible subtext or native
  titles. Responsive wrapping may add lines on small viewports.
- The top Settings divider and footer divider share the brighter gray border treatment. Keep20px
  around the top divider, a roomier24px separation before the footer divider, and20px top/bottom
  Save inset. Save is flush with the right end of the divider. The footer is transparent, not an
  elevated filled band.
- Initial loading must not insert a temporary row above the footer. Keep the disabled form scaffold
  at its final geometry with aria-busy and an accessible non-layout loading announcement; resolving
  the first request must not move the footer/divider. Visible error content remains available on
  actual failure.
- Save the settings atomically with administrator CSRF and both application/OSM policy revisions.
  Conflicts retain the draft and load current revisions. A successful save disables Save without a
  success notice. Failure shows an error and keeps Save enabled for retry; successful retry clears
  that error. Unconfigured storage disables only its checkbox; notification edits still work without
  changing the stored monitoring preference.
- Queue administrator email transactionally when an invited registration commits or a
  download/reprocessing job succeeds/fails, including automatically added regions. Do not notify on
  invitation creation, pause, cancellation or deletion. Registration messages identify the user and
  date of the used invitation token; successful region messages identify the promoted regional
  generation, measured storage and finalized duration; failures identify step/total, duration and
  error.
- SMTP runs outside those transactions with durable claims, bounded retries and stable message IDs.
  Queue evidence for registration retains opaque identities, not duplicated owner name/email;
  resolve those only for delivery, skipping a registration whose owner has already been purged.
  Existing forensic database evidence and Alertmanager routing remain separate from this page.
- When the recipient profile name is known, mail To includes that full name and address with
  standard quoting/encoding. Administrator notifications use the administrator recipient's name; the
  newly registered user's name stays in the body. SMTP envelope addresses remain bare mailboxes.

### Administrator Password Reset

- There is no Administrator access settings menu. **Reset password**, directly below Preferences in
  the administrator profile menu, opens the protected `/admin/reset-password` form with New password
  and Confirm password only. The legacy settings/access URL resolves there.
- The existing administrator session and its CSRF proof authorize reset without email or a public
  reset-link token. Enforce the configured password policy and matching confirmation. Atomically
  revoke older administrator sessions and unused reset links, update the hash and issue a
  replacement session of the caller's credential kind. Cookie callers receive a fresh cookie/CSRF
  pair; bearer callers receive a new bearer token. Do not sign the current user out or change owner
  sessions/Secret values. Failure to create the replacement rolls back reset.
- The heading is **Reset password** on one line, using the same responsive size as login and every
  recovery/reset form, below **Secure your account**. The prompt is **Enter a new password for user
  @admin.** Keep the Confirm-input-to-action gap equal to the prompt-to-first-label gap (32px).
- Authenticated and email-link reset forms share live policy/match validation. Disable Reset until
  both entries are non-empty, policy-valid and matching, and while submitting. Non-empty invalid
  passwords or mismatching confirmation use the date field's three-pixel inward red treatment
  without changing input size. Empty entries are unmarked. Revalidate confirmation when New password
  changes. Transient failures allow valid retry; server field-policy errors require an edit.
- Reset field errors sit on the label row above the input, right-aligned to its edge, not below it.
  Use **Must be at least 12 characters** with the configured minimum and **Passwords do not match**
  for confirmation. Remove trailing periods from all displayed reset-field errors. Keep the row
  height stable while typing; retain full accessible descriptions if long messages visually
  ellipsize. Apply the same layout to email-link reset forms.
- Profile-menu navigation captures the originating admin URL. Both **Back to console** and
  successful reset return there, retaining query parameters. Validate this as an admin-only local
  route; direct/invalid URLs fall back to Application settings. Keep the console mounted but
  inactive while resetting so Back preserves its disclosures and scroll. Successful session
  replacement retires old private caches and seeds fresh admin session metadata before returning.
- Email-link recovery uses this same form and username prompt for either role. A live, unused reset
  token permits a username-only lookup without consuming it; invalid/expired/revoked/used/disabled
  links disclose no identity. Successful recovery atomically replaces the password and creates a new
  browser session, restoring a saved admin page only for a matching valid prior session, otherwise
  Application settings. Ordinary users likewise receive automatic sign-in and return navigation,
  defaulting to Summary. Their menu offers the same no-email self-service reset under Data Sources.
- Ordinary email recovery remains available when signed out. Explicit operator bootstrap-password
  rotation remains an independent recovery path.
- The bootstrap Secret initializes credentials; it is not continuous desired password state. An
  in-app password change updates the authoritative hash, never a Kubernetes Secret. Explicit
  operator rotation remains deliberate, never a side effect of a routine upgrade.
- Normal administrator bootstrap is install-only and create-if-missing. Existing reserved
  administrators retain their current profile/credentials without Secret comparison. Schema
  migrations are separate upgrade hooks; explicit operator rotation remains opt-in. There is no
  bootstrap enable/disable setting.
- No additional administrators, self-disable/delete, role grants, impersonation, email/username edit
  or development debug-auth toggle are exposed here.

### Helm Configuration

The Settings menu says **Helm configuration** and its report title is **Applied Chart Values**,
without an Administration eyebrow. Reuse Consistency's composition: a **Show chart values** selector
with **Overridden** selected initially and **Merged** second, plus the text action **Close all
keys** only when every expandable key is open, **Open all keys** otherwise. The inspector is
read-only and shows only the current release. The guarded **O** and **M** shortcuts select
Overridden and Merged. Reuse the shared dispatcher, preserving text entry, modifiers, composition,
overlays and inactive-view guards. Its persistent search allows shortcuts only when unfocused.

Overridden renders the actual combined supplied-values tree, including explicit default-equal
entries, empty collections and nulls. Merged applies Helm's map merge, whole-list replacement and
null deletion to the deployed chart defaults. Preserve chart key order and array order. Branches
expand/collapse individually; each view retains expansion and scroll state within the administrator
session. Search keeps matching ancestry visible and does not discard the normal expansion state.

Use a fixed-width font for keys/values and the application font for controls and metadata. Keys keep
the same neutral color. An expandable row has a hand cursor throughout; mouse/keyboard activation of
its key, value or empty area toggles exactly once, including when default-value help is visible.
Touch taps on tooltip-bearing keys/values pin help instead; empty row space and summaries without
tooltips still toggle the branch. Leaf keys have a help cursor. Leaf values without an available
tooltip use the text-selection cursor and support normal selection/copy; values with chart-default
or redaction help retain the help cursor. Values use type-specific colors. Object/array summaries
such as `8 keys` and `2 items` use the standard n/a gray (`--text-faint`), italic styling and no
value tooltip, background or outline. They describe structure, not a compared scalar value; key-help
tooltips and branch toggles remain available. **Override** scalar values have translucent yellow
backgrounds, **Override=default** values translucent gray backgrounds, and **Chart default** values
none. Each override highlight has a rounded, outward 1px solid outline in its legend color. Retain
textual/accessible state names. Redacted values use a red circle-slash SVG and the exact tooltip
**Sensitive value redacted**.

The 22rem search uses the OSM Regions field composition with **Search key or value** as its
placeholder and accessible label, shrinking only to fit narrow screens. Below it, align the
comparison legend/counts right. At left show only the currently hovered row's dotted path, in the
table keys' fixed-width font, size and color. Mouse hover and touch/pen selection share the same
highlight/path state: tapping a leaf key/value, branch key or branch summary always displays that
row's path, including after opening or closing the branch. Touch release does not clear it. Clear on
outside press, blur, inactive views, or when the selected row disappears. During scrolling, retain
the pressed row's identity rather than retargeting the row under the original screen coordinate.
Hide the visible highlight/path while that row is offscreen and restore it if the row returns.
Passive compatibility mouse events must not steal touch selection; another press or explicit
keyboard navigation can take over. Native scroll cancellation alone does not clear selection. Quote
literal keys containing path punctuation, for example
`ingress.annotations."nginx.ingress.kubernetes.io/proxy-read-timeout"`. The fixed, opaque header
labels are **Key**, **Value**, **Source**, retaining their all-caps style. The header is outside the
body scrollport, with bright `--border-strong` dividers above/below. Reserve the measured body
scrollbar gutter in the header so its columns stay aligned. The tree uses Regions' solid `--surface`
background and `--row-hover` highlight. Its body scrollport has 16px top/bottom clipping margins and
fills the available report height up to 35 standard 34px rows. The 510px fallback is not a minimum:
short landscape/visual viewports may show fewer than 15 rows. Measure below the title, controls,
release/search toolbar, legend and fixed column header, and reserve a 16px bottom inset for the
inspector frame. Honor visual-viewport offsets and clipping. Resize on viewport, font and wrapping
changes without resetting expansion or scroll. The retained workspace does not reserve another full
page height below the title. When the chrome fits, scrolling the hierarchy alone exposes the last
row without a second page scroll. Scrollbar tracks never extend into the header. The legend line has
balanced compact vertical insets matching its standard right inset. **Override** Source text uses
its legend swatch color. There is no explanatory footer. Chart metadata uses the separator `|`, for
example **Chart 0.1.0 | Release 7**.

Keep all three columns available at every screen width. Use the actual table scrollport width, root
font size and cell insets to choose tracks. Measure Value only from rows exposed by the current
expansion and search state, including exposed rows below the vertical scrollport. Closed descendants
must not contribute. Refit and clamp pan offsets when rows are collapsed or filtered; ordinary
vertical scrolling must not change the width. Retain a measured header minimum rather than the old
12rem fallback once content is measured. Never wrap or clip text merely to make nominal tracks fit.
Cache measurements by visible row set/font and invalidate them after fonts load. Keep Key pinned
left and Source pinned right; only Value moves horizontally. Source fits the longest predictable
state label, Override=default, plus its insets. Keep 20px gutters between value frames/text and both
fixed columns. Align VALUE with the value text, accounting for chip padding, and keep all header
labels visible during panning. Reuse opaque normal/hover pin backgrounds without a divider/shadow.

The fixed header and body share tracks and offsets, including measured scrollbar compensation. Each
view retains both scroll offsets. Keyboard tree navigation scrolls vertically without resetting the
horizontal sheet, and no-result copy stays centered in the visible scrollport. On iOS, use
interruptible, table-scoped touch momentum so contacts are not swallowed during native deceleration:
every new press immediately stops the old glide and selects its current row. Keep wheel/mouse and
keyboard behavior, pinch-zoom permission, long-press selection and reduced-motion handling. Do not
change gesture behavior on other reports or platforms.

Key tooltips use Helm-doc comments; changed-value tooltips show sanitized chart defaults, or exactly
**Chart default not defined** when no chart default exists. Use shared delayed, keyboard-accessible
tooltips. Arrays expand to indexed children. Empty, unavailable and pending snapshots use the shared
report feedback. A projected snapshot update refreshes the active report without an API restart, and
inactive reports pause polling.

The canonical defaults remain `helm/values.yaml`. The repository symlink
`helm/files/default-values.yaml -> ../values.yaml` exposes those exact commented bytes to
`.Files.Get`; Helm packages its resolved contents as an ordinary file. There is no second maintained
defaults source or reference-generation command. The YAML policy `helm/files/redaction-policy.yaml`
contains `redactedKeyPaths: []` by default. Unlisted keys are visible, including new
labels/annotations, URLs and PEM strings; no content heuristics or per-value patterns are applied.
Explicit paths, such as `foo.bar[].baz`, redact matching values in both views and defaults. `[]`
matches array items, a parent path hides its whole value, and literal keys containing path
punctuation use the same quoting as the displayed inspector path.

An isolated collector reads only the exact current Helm release Secret and patches only its
sanitized snapshot ConfigMap. Its dedicated service account has no access to referenced credential
Secrets or application database mounts. Every upgrade updates the revision reference and exact-name
Role. The collector rereads projected reference files and fences writes by revision; it never
publishes a pending or mismatched release. No Helm hooks are required. Its single-replica Deployment
uses Recreate to avoid publisher-version overlap.

The API receives only a read-only projected snapshot file, mounts no Kubernetes service-account
token, and gets no new Kubernetes permissions. Explicit redactions cover applied values, nested
values and default tooltips before snapshot publication. When paths are listed, the reference
ConfigMap omits raw defaults and supplies a SHA-256 reference instead; the collector obtains the
matching commented file from the same protected release record. No reveal/copy-secret action exists.
Secret name/key references remain readable metadata and are never resolved. Helm's Secret storage
driver is required; disabling `helmConfiguration.enabled` removes the collector and mounts.

Helmfile/materialized-values provenance means supplied to Helm, not the original operator file.
Post-render patches and live resource drift are outside this view. Preparing a catalog region
remains a domain operation in OSM Maps.

| State | Authority | Admin UI access |
|---|---|---|
| SMTP, URLs/TLS, DB/Secret references, mounts, service resources, image versions, network/RBAC, base-map families/keys/CSP, telemetry and alert policy | Helm/GitOps and infrastructure automation | Curated read-only status and deployment guidance |
| Initial OSM region/provider policy, auto-add flag, byte/resource limits, boundary release | Helm/GitOps | Read-only; no shadow override |
| Promoted OSM generations, retained builds, storage clearance, cleanup state | OSM catalog/updater | Authorized lifecycle commands in OSM Maps |
| Invitations, account lifecycle, announcements, region processing | Application domain data | Authorized commands in Accounts, OSM Maps and Announcements |
| Administrative forensic evidence | Database records | Direct operator queries; no separate audit-trail UI |
| Admin console preferences and current password hash | Administrator identity data | Bounded changes in Settings |
| Private sources/credentials, workouts/routes, owner preferences/notifications/logs | Data owner | No admin access |

Do not invent installation-wide tunables merely to populate this tab. Any future editable
application policy must have a documented owner, persistence/defaults, authorization, audit and
upgrade behavior, and cannot duplicate a Helm-controlled setting. Changes made here must not be
silently undone by Helm/Argo CD or write back into their desired configuration.

## Backend, Jobs And Kubernetes Boundary

### API And Durable State

- Design admin resources under `/api/admin`, with role-specific session handling and narrowly
  authorized database operations. Specify list/filter/sort/pagination, detail, command
  acceptance/conflict and safe failure schemas in OpenAPI before implementation. Shared login and
  owner APIs retain explicit role boundaries.
- Extend the database/worker lifecycle for account suspension/purge, invitations, announcements,
  admin preferences, administrative tasks and audit. Current job enum/schema foundations are not a
  completed admin task API or purge runner. Use forward migrations; preserve identity uniqueness,
  RLS and retained history.
- Command acceptance records actor, target and a durable idempotent operation.
  Enqueue/claim/progress/outcome survive UI/API/controller restarts. Equivalent active OSM requests
  return their existing task; failed handoffs remain recoverable.
- APIs expose curated operational projections, not privileged private-table browsing. Admin identity
  has no account scope and cannot call owner endpoints, obtain map/report/tile capabilities or use
  owner artifact/export URLs.

### Dedicated OSM Job Controller

UI-initiated updater Jobs require Kubernetes API access. **Use the separate, internal OSM
job-controller pod/Deployment**, using a dedicated ServiceAccount and namespace-scoped
Role/RoleBinding. Reuse the existing worker/OSM code and images where practical; do not give this
access to the public API, UI, general worker or Coverage worker.

```text
Shared login -> admin session -> /admin -> /api/admin
                                            |
                                     durable admin request
                                            |
                                  internal OSM job controller
                                            |
                                  approved Kubernetes Job
                                            |
                             existing workouts-osm updater/catalog
```

- The API validates domain commands and records them; it accepts no arbitrary Kubernetes manifests
  or shell commands. The controller claims only approved commands, launches immutable
  deployment-selected updater templates/images and reconciles Job outcomes with durable task/catalog
  state.
- Limit Kubernetes permissions to required `batch/jobs` create/get/list/watch/delete and, only as
  needed for status, pods get/list/watch in the installation namespace. No cluster-admin, RBAC
  mutation, Secret get/list/watch, pod exec/attach, arbitrary pod creation, deployment/PVC mutation
  or snapshot deletion. Do not add broad `pods/log` access for convenience; consume sanitized
  updater records/events.
- Label and deterministically name controlled Jobs; reconcile previously created Jobs after an
  ambiguous create or controller crash instead of launching duplicates. Delete only controller-owned
  updater executions after their outcome is retained; do not copy the CLI's broad historical-Job
  cleanup into the controller.
- RBAC cannot constrain `create jobs` to a safe embedded pod template. Treat the controller as a
  trusted launcher, validate templates server-side and enforce supported admission restrictions for
  its image, service account, Secret/mount allowlist and pod security. Labels alone are not a
  Kubernetes authorization boundary. Test this exposure explicitly rather than claiming RBAC solves
  it.
- Updater Jobs use dedicated runtime credentials and the configured writer/TLS Secret references
  mounted by Kubernetes; the controller does not fetch Secret contents. Jobs have no account-source
  keyring or private source mounts. Any application reconciliation handoff uses only narrow approved
  functions.
- Only the controller mounts the Job-launching Kubernetes credential. Updater Jobs have no
  Job-launching authority; if storage preflight needs Kubernetes metadata, give their separate
  identity only the necessary read-only discovery permissions. Metrics-only preflight does not
  justify mounting a Kubernetes token.
- Preserve public provider limits, storage thresholds, low-priority scheduling, global single-writer
  ownership, durable checkpoints, replica fences and atomic promotion. Use a narrow control-state DB
  role, not runtime owner impersonation.
- Helm owns controller enablement/resources, Role/ServiceAccount, approved image, Job
  templates/Secrets, scratch limits, network paths and health probes. Constrain
  controller-to-API-server access separately from browser/API traffic. Additional final production
  network/credential validation remains M14.
- Keep CLI recovery compatible with controller ownership. A manual operator cannot unknowingly race
  an active controller execution; use the same locks/catalog and durable status rather than two
  import lifecycles. Browser disconnect is never an implicit cancellation. Job/pod failure is not
  authority to abort a candidate.

## Acceptance And Verification

- Shared login routes `admin` to `/admin`; canonical reservation, bootstrap identity
  transition/collision handling and wrong-role return paths are covered. Invalid credentials retain
  uniform throttling/errors. No development impersonation is enabled. Admin/user sessions coexist
  and expire/sign out independently.
- Test a cross-role matrix over every owner/admin resource, item, log, artifact, export,
  notification, report and tile capability. Admin screens/caches/telemetry cannot leak owner data,
  including late replies and stale links after deletion.
- Exercise invitation delivery failure, resend/accept/revoke races, suspension and reactivation,
  session revocation and self-service recovery without token/password disclosure.
- Exercise deletion during active ingest/Coverage, worker interruption, lease recovery and partial
  purge retry. Verify complete schema purge scope while preserving only sanitized audit and
  infrastructure-retained backups.
- Exercise initial region preparation, duplicate requests, cross-installation writer contention,
  restart before/after checkpoint, storage block/unblock/resume, version mismatch, abort, validation
  failure, promotion and retryable reconciliation/GC. Existing public/private reads remain available
  when a candidate fails.
- Test controller duplicate/ambiguous Job creation, lost leases, Job failures, controller restart,
  CLI contention and owned-only cleanup. Verify positive and negative RBAC/admission cases with
  actual service identities; API/workers lack Job-launching authority and updater Jobs cannot
  acquire it.
- Verify announcement expiration/retraction and independent owner dismissal; admin audit/log
  projections remain bounded and private-data-free.
- Verify console preference isolation, password-change revocation, read-only Helm configuration and
  Helm upgrade/Argo CD reconciliation without config drift or hidden overrides. No in-app Save
  control exists for deployment fields.
- Review every tab/category beside its established UI counterpart in light/dark, pointer/keyboard
  and iPad-class containment, including delayed/out-of-order requests, retained scrolling and action
  eligibility. Full device matrix is M11.
- Complete metric/alert rule tests, missing-data interpretation and required M10 runbook rehearsals;
  do not substitute a status screenshot for recovery evidence.

## Related Contracts

- [Milestone 10 plan](implementation-plan.md#milestone-10-administration-and-operational-completion)
- [Functional specification](functional-spec.md)
- [Architecture](architecture.md)
- [Tenant isolation](decisions/002-tenant-isolation-and-database-roles.md)
- [Session protocol](decisions/004-session-cookie-bearer-and-csrf-protocol.md)
- [Authentication/bootstrap](decisions/005-public-authentication-and-email-delivery.md)
- [Job state machine](job-state-machine.md)
- [Telemetry and monitoring](telemetry-and-monitoring.md)
- [Resumable OSM rebuild](osm-resumable-rebuild.md)
