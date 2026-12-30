# Workout File Upload Design

## Status And Scope

Browser workout-file uploads are deployed in Helm 537. Native selection validates the complete
filename set before registering owner-scoped manifests. The one-time progress dialog transfers
registered files with bounded concurrency, reconciles durable acceptance and waits for acknowledged
cancellation. Accepted inputs enter source-backed, fenced ingestion and Manual upload task history.

Migration 034 contains the preference, inventory, admission, provenance, dispatch and cleanup
contracts. Its additions were reconciled onto the deployed foundation without changing the schema
number, Goose ledger or saved preferences. Fresh and reconciled schemas pass the same PostgreSQL
integration cases. The published UI passes light/dark native-picker, XHR, progress, Done and Cancel
checks across portrait, landscape and desktop using synthetic API responses; these remain distinct
from owner review with real exports.

The owner accepts the preceding FTUX layouts on desktop and iPad in both orientations, with zero and
one source, including Workout log, operational panels and ComboButton. That reviewed layout is the
baseline for the upload slice; M11 remains closed.

## Confirmed Decisions

- Zero selected files, including native picker cancellation, is a no-op: no notice, dialog, session
  or job is created.
- Validate every selected filename before starting any transfer. Initially recognize Health Auto
  Export JSON only, while using a provider-format registry capable of future formats.
- Group files into one batch per matched provider format. Transfer batches sequentially, with
  concurrent files within the active batch. Users see one ordered table, not a batch-management UI.
- Add `maxConcurrentUploads`, integer 1-5, with a confirmed default of **2**.
- Keep the shared-volume path `/uploads/<username>/<batch-id>/<filename>`, visible in API/worker
  containers as `/scratch/uploads/<username>/<batch-id>/<filename>`.
- The intended picker selection is within one directory, so full filenames are unique there.
  Different supported formats have separate batch directories and retain their extensions. No
  per-file subdirectory or special duplicate-selection workflow is required; the API still enforces
  per-batch filename uniqueness for malformed requests.
- A regular browser picker exposes filenames, sizes and contents, not absolute local paths. Display
  the filename in Name. Leading ellipsis is permitted, with a measured minimum column width that
  accommodates `HealthAutoExport-YYYY-MM-DD.json` in full.
- Direct writes to the final scratch pathname are allowed. Database readiness, not file existence,
  admits worker processing, after the complete file has been written and durably closed.
- Apply the same missing-workout rule to browser uploads, manual sync and automated sync. A file
  becomes eligible again when any previously imported workout is missing. Completed deletion does
  not permanently block reimport; pending deletion remains fenced until cleanup finishes. Existing
  identity, ownership, input-currentness and valid downstream reuse rules remain enforced.
- After transfer checksum verification, reuse a complete prior receipt for the same account, format,
  bytes and workout membership. Skip parsing only while all referenced workouts remain available
  under live owners. Partial, missing, historical-unknown or changed-content evidence requires
  parsing. A multi-owner file needs proof for its complete input, not one surviving owner group.
  Skips remain successful file outcomes and do not invent unchanged-workout counts.
- Cancellation covers the whole upload session, all provider batches and active ingest descendants.
  Once registered, the dialog dismisses Cancel after durable API acknowledgement. Before
  registration, neutral Cancel closes locally. If the initial red Cancel and its one retry both
  fail, Done permits dismissal while the unchanged notice makes the missing acknowledgement clear.
- An unfinished session lost through a closed browser, reload, crash or unrecoverable network loss
  is not resumable. Upload again to start a new session. Abandonment fences its batches and active
  ingest work; already committed workouts are retained.
- The ingestion worker removes processed files individually and completed batch directories.
  `api.fileUpload.abandonedTTL`, default **30m**, is the shared transfer-inactivity deadline for API
  and worker. Admission, advancing received bytes and durable acceptance renew it; heartbeats and
  processing do not. Once abandonment is committed and live writers/jobs have stopped, reclaim
  remaining raw input without an additional retention wait. Keep outcomes, attempts and imported
  workout records. Batch age alone does not expire a session with recent transfer activity.

## Filename Recognition

The existing local/NFS worker uses this case-sensitive pattern and parses the captured calendar
date; the iCloud adapter also extracts the date from the same filename positions:

```regex
^HealthAutoExport-([0-9]{4}-[0-9]{2}-[0-9]{2})\.json$
```

Recognition must validate the actual date as well as the regex, so a name containing February 30 is
not accepted. Use a stable format ID and a display label such as **Health Auto Export JSON**. Client
recognition supplies immediate feedback; the API independently validates the manifest against the
supported registry. Do not accept a provider ID or filename/path merely because the client sends it.

If any selected file is unrecognized, reject the complete selection before creating server work.
Show the standard error notice at the top of Data Sync, using exactly:

```text
One or more upload files do not have a recognized filename pattern.
```

Do not put the Health Auto Export naming rule into this generic notice. CSV is not supported in the
first implementation; its future registry entry would be a separate provider-format batch. Keep the
native `.json` accept filter as an advisory picker filter, not a security or naming validator.

Stable grouping should preserve provider first-appearance order and file selection order within each
group. Assign global one-based ordinals after grouping. The scheduler starts the next queued ordinal
whenever a transfer slot becomes available; completion order may differ.

## Upload Dialog

### Composition And Lifetime

Use **Upload workout data** as the title. Reuse the established progress-dialog composition, sticky
table, measured viewport fitting and auto-follow behavior through neutral shared primitives. New
component/helper/CSS names must describe uploads, transfers or progress, not OSM/regions, and must
not import administrator feature code into the user bundle.

The dialog is shown once for the selected transfer run. Keep all selected rows in its original
ordered inventory. It remains open during transfer; backdrop presses and Escape must not silently
abandon the active session. There is no upper-right X. Account/session invalidation still follows
the existing private-workspace teardown rules and is not reported as successful cancellation.

Below the title, place a left-aligned progress line with no right-side accessory:

```text
<status-icon> 6 of 10 files transferred — 3m 24s total
```

Count a file as transferred only after durable API acceptance, not merely after the browser reports
all request bytes sent. Failed files do not count as successful transfers. Stop the transfer elapsed
timer when the last file reaches a terminal transfer state. Ingest may continue afterward.

| Aggregate State | Icon |
|---|---|
| Transfer workflow has outstanding active work | Spinner |
| Every selected file was durably accepted | Green circle/checkmark |
| At least one file accepted and at least one failed | Yellow circle/exclamation mark |
| Every file failed transfer | Red circle/X |

Keep the active icon stable through brief scheduler/batch handoff gaps; do not flash success while
queued transfers remain. Explicit cancellation has its own state and takes precedence over the
normal all-transfers-terminal calculation.

### Table

| Column | Content And Behavior |
|---|---|
| File | One-based ordinal right-aligned within a left-anchored measured digit lane, followed by a compact stable icon slot. Waiting rows have no icon. Use a spinner during transfer, a white check on green after acceptance and a red circle/X on failure. The failed icon has a help cursor and safe shared-tooltip feedback. |
| Name | Filename supplied by the browser. Use leading ellipsis when needed and enable filename help only while actually ellipsized. Its header and all labels have an extra 0.25rem left inset. Do not display `C:\fakepath` or invent an absolute path. |
| Size | Binary sizes right-align with one another inside a measured lane anchored at the cell's left inset. Keep the full-byte-count tooltip, such as `1,234,567 bytes`. Below 1MiB, show no decimal; at and above it, show one decimal place. |
| Format | Matched registry display label, initially Health Auto Export JSON. |

Use bytes for sub-KiB files, whole KiB below 1MiB and one-decimal MiB above that threshold. Keep the
size text stable during the transfer rather than replacing it with a percentage or byte counter. All
headers and overall cell groups are left-aligned. The preferred dialog width is 40rem, with File at
5rem, Size at 5.5rem and Format at 11rem. Relative to the previous 42rem frame, these reductions
give Name an additional 0.5rem. Keep the filename baseline aligned with other row text. Use the
neutral shared table frame and table-owned horizontal scrolling on narrow viewports.

Prefer ten visible whole rows, reducing that count by whole-row increments when the available dialog
height is smaller. When the selection contains more than ten files, reserve an 8px next-row preview
whose icon and text remain outside the visible scrollport. Use shared `TableViewport` dialog fitting
to account for actual heading, progress/error, footer, border and scrollbar geometry; do not use an
independent viewport-height guess. Short selections have no empty preview strip.

Only an actively transferring file has the Name-cell progress bar, with darkslateblue fill
(`#483d8b`), rounded corners and a matching 1px `#483d8b` frame. Keep the shorter frame's vertical
insets and extra filename left padding. Keep filename text readable on filled and unfilled portions.
Queued and terminal rows show the filename without a residual track. Cancel and Done retain the same
button width when transfer completes.

Use byte progress from the browser, bounded to the declared size. A fully filled bar remains in
transfer state until the API acknowledges acceptance. An empty file must not cause a division by
zero; its eventual rejection is a per-file error.

Auto-follow targets the latest file whose transfer started, not the latest progress event or latest
completion. Upload scrolling uses an explicit 500ms animation. Once that highest-started file
reaches 25%, cancel the animation and immediately snap to a whole-row scroll offset that fully
reveals it while retaining the following-row preview. For the final file, clamp to the end of the
table. Manual scrolling still interrupts auto-follow, and reduced motion reveals the row
immediately. Preserve all file states across viewport changes; do not sort rows while transfers run.
Resume following the latest started ordinal after ten seconds without manual input or scrolling,
including momentum scrolling. A held touch or scrollbar gesture keeps following paused until
release. Status updates do not shorten that pause, and resumption does not require another progress
event. Cancel pending timers when the dialog closes.

### Footer

- While work is outstanding, show one red **Cancel** button below the table, aligned right.
- Cancel stops further scheduling, aborts active browser transfers and sends a separate cancellation
  request. Aborting file requests must not abort that request.
- Keep the dialog open while cancellation is awaiting acknowledgment. A failed cancellation request
  leaves it visible with standard retryable error feedback; do not pretend that cancellation worked.
- After server acknowledgment, dismiss. A late file response/progress event cannot reopen it or
  change the canceled session's outcome.
- Once all file transfers are terminal, replace Cancel with the normal orange **Done** action,
  including partial/all-failure outcomes. Done closes the transfer view and does not cancel ingest
  that is still running. Ongoing processing remains available in Task history.

## Preferences And Defaults

Add a user-only **Performance** section between Display and Diagnostics. It contains one half-width
dropdown, **Max concurrent uploads**, matching Custom date ranges composition, with choices 1-5. The
stored/API preference is `maxConcurrentUploads`. Its default is 2.

Add `users.defaultPreferences.maxConcurrentUploads` immediately after `preferEnglishMapLabels` in
Helm values, with schema range 1-5 and an appropriate installer-facing comment. Extend Go defaults,
strict `USERS_JSON` parsing, public defaults, preference read/patch validation, persistence,
registration/first-signin seeding, frontend types and tests together. Missing values in older
preferences use the effective configured default without overwriting other saved preferences.

Do not ship the Helm key alone: current API configuration rejects unknown `USERS_JSON` fields. The
API image must understand the key before or with the chart/configuration change. Administrator
preferences do not need an upload setting because that workspace has no manual file intake.

Capture the effective concurrency when starting the transfer dialog. It is a ceiling for that client
scheduler, not permission to bypass server storage/account admission limits.

## Durable Intake And Transfer Protocol

### Manifest Before Bytes

Create one owner-scoped upload session containing every provider batch and file slot before sending
file bodies. Record stable IDs, filename, declared size, provider format, global ordinal and batch
membership. This makes cancellation cover files that have not started and makes lost-response
reconciliation possible. Server-generated identities determine paths; the client cannot choose a
filesystem path or another account's owner.

The OpenAPI contract exposes these owner-scoped operations:

- `POST /api/uploads`: register `requestId` plus the complete `files` manifest. A repeated request
  with the same inventory returns the original identities; changed inventory is a conflict.
  File/batch identities and paths are server-controlled.
- `PUT /api/uploads/{sessionId}/files/{fileId}`: stream `application/octet-stream` under a 15-minute
  hard receiving deadline, a 30-second read-inactivity timeout and the exact declared byte budget.
  This route authenticates before reading and bypasses ordinary JSON buffering/validation.
- `GET /api/uploads/{sessionId}`: reconcile transfer and processing states without extending the
  session lifetime.
- `POST /api/uploads/{sessionId}/heartbeat`: validate that the session can continue without
  extending transfer activity or its deadline. An expired session is not revived.
- `POST /api/uploads/{sessionId}/cancellation`: durably fence every batch and active job, preserving
  previously committed processing. Repeated cancellation returns the original state.

Mutations use the existing session/CSRF/account-isolation controls. The normal JSON size/time limits
continue to apply to non-streaming operations.

Transfer one raw file per request. Use `XMLHttpRequest.upload` for actual byte-progress events while
sharing the existing API's credentials, CSRF headers, safe problem decoding and session-invalidated
behavior. Browser fetch does not supply a portable upload-progress callback for this UI.

### Per-File Durability

1. Claim an exclusive receiving attempt for the registered slot; account for its expected bytes.
2. Stream to its final PVC path with hard byte limits and a server-computed checksum.
3. Close/flush the complete file according to the filesystem durability contract.
4. In a fenced transaction, publish readiness and schedule its ingest handoff.
5. Return acceptance only after that transaction commits.

The worker reads only database-ready inputs. An interrupted or canceled receiving path is never
eligible. An upload retry must not truncate a ready/processing file. Stable per-file request
identity/checksum makes a retry or lost acceptance response reconcile to the same file, not another
ingest. A ready file, a partial path and an uncertain response each need recovery rules rather than
directory scanning as an admission mechanism.

Process accepted files while the batch is still receiving. Complete/close the input inventory only
when its registered slots are resolved, or explicit cancellation/abandonment resolves the remainder.
The worker must not interpret an empty ready queue as end-of-input, nor occupy an execution slot
waiting for the browser. Preserve deterministic input precedence/currentness independently of
concurrent transfer completion order.

### Open-Page Network Recovery

An open page may continue its remaining queue after a temporary outage within the 30-minute session
grace. On loss of connectivity, stop scheduling and replace active transfer spinners with neutral
Interrupted indicators. Keep pending files pending and explain that receipt status is unknown until
communication returns. Revalidate through heartbeat and reconcile the interrupted file slots.
Accepted receipts remain accepted. An isolated transfer error does not abort healthy peers and can
retry without missed heartbeats. A live receiving claim must close and partial input must be removed
before another attempt. Capture `ui.dataSync.fileUpload.maxRetriesPerFile` (default 1, range 0–10)
per session. Restart interrupted files from byte zero within that budget, including after an outage,
then continue with the original concurrency and batch order. Keep retryable input pending so a
failed first attempt cannot prematurely seal input or finish its ingest root. Exhausted or
nonretryable failures remain terminal.

The owner-scoped `POST /api/uploads/{sessionId}/files/{fileId}/interruption` returns the
authoritative receipt. `allowRetry` retains an eligible pending slot and fences the interrupted
attempt. The owner-scoped `POST /api/uploads/{sessionId}/files/{fileId}/retry` reserves a retry
using an idempotent request ID. Send that ID as `X-Upload-Retry-ID` on the replacement PUT; delayed
earlier attempts cannot consume the new slot or overwrite accepted bytes. Persist the retry budget,
used reservations and transfer attempt count for both success and failure. Include reconciled
requests that never reached admission; exclude capacity rejections and accepted replay. Counters are
backend data, with the actual count mentioned only in Files' generic final upload-error detail. No
retry announcement or counter appears in the Upload dialog. Capacity waits show a helpable spinner
with **Waiting for storage to become available** and no bar before confirmed admission. Unconfirmed
admission has its own explanatory spinner rather than an invented storage-wait reason. Read
`GET /api/uploads/{sessionId}/files/{fileId}` after an initial 500 ms delay and then every two
seconds only until admission/request completion. This owner-scoped read neither loads the full
manifest nor extends session liveness. When that receipt stays pending and no bytes advance for 30
seconds, abort and reconcile the individual PUT within its retry budget even if heartbeats succeed.
Keep healthy peers running.

Read-inactivity expires a silent receiver after 30 seconds without weakening its 15-minute hard
bound. Failure receipts commit without waiting for ingest's session locks; maintenance seals
resolved input in a separate pass. Ingest capability checks do not retain upload-inventory row locks
across parsing/database work; normal job/source/generation fencing remains intact.

Recovery is limited to the still-open page with its File objects. Closing/reloading cannot resume
the old selection. The configured inactivity window starts from registration or the last recorded
transfer admission, advancing received bytes or accepted upload. Byte checkpoints are throttled to
five seconds, or one third of a shorter configured TTL. API and worker read the same
`FILE_UPLOAD_ABANDONED_TTL` value from `api.fileUpload.abandonedTTL`; there is no separate hardcoded
expiry policy. Heartbeats run every 15 seconds while online, but do not renew this window.
Storage-rejection polls, receipt checks and processing activity do not renew it either. Receipts
report the policy duration, server time and expiry deadline. The client may estimate offline expiry
from that timing and local advancing bytes, with clock skew accounted for by the reported remaining
window; it must not hardcode the default duration. On estimated or confirmed expiry, show the
red-framed **Upload session expired. Select the files again to start a new upload.** notice, replace
unresolved attempted/interrupted/capacity-waiting rows with red failure icons and **Transfer
interrupted** help and offer Done. Estimated expiry remains provisional and keeps polling while
visible; reconnection corrects row outcomes and restores recovery if the server still permits it.
Confirmed terminal expiry or dismissing Done stops polling. Accepted rows retain success, known file
failures retain their details, and never-started rows stay unattempted. The gray paused tooltip
during recoverable outages is **Transfer interrupted | Waiting to reconnect**. Keep a session that
merely went offline distinct from explicit cancellation and never claim server abandonment while
offline.

### Resource And HTTP Boundaries

Keep the current HAE parser's 64MiB per-file bound unless a separately reviewed limit changes it.
Apply compatible API/ingress limits before accepting bytes. Shared scratch reservations must cover
receiving plus accepted/unprocessed files across users, releasing capacity after safe cleanup.
Reserve pending space, not the entire lifetime sum of a batch, so streaming processing can free
space for later inputs. A preference of five does not guarantee that five maximum-sized files fit
the configured volume; backpressure/admission must handle limited space without filling the PVC.

Review proxy buffering and route timeouts. The current API's ordinary read/write timeouts are 15s
and 30s; those cannot be inherited blindly for large/slow file transfers. Keep bounded upload
deadlines and byte budgets without weakening ordinary API request protection. No object-storage
support or new upload-service deployment is needed.

## Ingest Jobs And Provenance

Each provider batch has its own durable ingest work, presented as **Manual upload** when processing
begins. Extend task-history operation/filter labels, default selection, job detail, status rollups,
progress, cancellation, retry eligibility and notifications consistently. Prefer an upload-specific
input adapter over changing the existing NFS/iCloud stable-inventory discovery behavior.

Reuse normalization, private writes, workout identity, Coverage handoffs and existing currentness
rules. Upload does not create a user-visible Connected data source or accidentally enable scheduled
sync. Existing ingest fences/source-file records currently assume source-backed parent/child kinds;
the implementation must extend that model explicitly, not bypass those checks.

The current source-file foreign key binds a workout's file provenance to its owning source. The
existing identity resolver skips a different live source owner, and ingestion/Coverage fences admit
only source-backed child jobs. Migration 034 now adds a bounded ready-input claim and a fenced owner
resolver. Existing live owners are retained. New uploads use a private provenance origin, excluded
from user source reads by RLS and never enabled for scheduled sync. The normal identity/adoption
fences now allow a later configured source to adopt that origin's provider-ID or fallback identity
without replacing the workout ID. Integration tests cover both identity forms.

The ingest adapter partitions normalized file inputs by those fenced owners, preserving source-file
foreign keys, normal commit/currentness checks and Coverage handoffs. A scratch directory cannot be
substituted for a configured source to bypass these rules. Input reads independently verify the
stored size and checksum before normalized data reaches an ingest transaction.

Keep transfer status separate from ingest status. HTTP acceptance can be green even if later JSON
parsing or ingest fails; that failure belongs to the Manual upload task and its file/event details.
Likewise, ingest already committed before cancellation is retained under normal Manual sync
semantics; cancellation is not workout deletion or an all-or-nothing data rollback.

Files Processed counts completed processing attempts, including read/parse failures. Files Failed
includes both failed transfers and processing failures, so it overlaps with Files Processed for the
latter. The progress bar counts Files Processed plus failed uploads, once per file; the API exposes
the transfer-only subset as `uploadsFailed`. Keep the original selection as the denominator. Thus 75
processing attempts plus five failed uploads reaches 80 of 80 without counting parsing failures
twice. Canceled, pending and merely accepted files do not advance the bar. Four processed before
cancellation stays at 4 of 80 after settlement and cleanup; resolving canceled inventory must not
fill the bar.

Successfully parsing an uploaded file whose workouts are all unchanged still counts as successful
processing. This differs from a configured-source checkpoint skip that avoids parsing the file at
all. The shared
[file outcomes and processing progress](functional-spec.md#file-outcomes-and-processing-progress)
contract defines these outcomes, source-sync scopes and upload failure accounting.

Write exactly one batch summary to Events and Logs after transfer receipts settle, while the
noncanceled batch is active. Message and metadata use `files_selected`, `uploads_failed`,
`files_processed` and `files_remaining`: registered inputs, failed transfers, completed processing
attempts (successful or failed), and accepted unresolved inputs. For example, report
"files_selected: 26; uploads_failed: 4; files_processed: 8; files_remaining: 14." If one of the
eight attempts failed parsing, Files Failed is five and progress is 12 of 26. Do not show `scanned`
or `skipped` for upload batches. Completed scratch files may already be removed, so directory
enumeration is not the inventory. Per-file/source-owner children emit no discovery summary. Keep
ordinary file events and live progress; the batch summary is a fixed snapshot, not repeated during
recovery or maintenance.

After server acknowledgement, active history rows and Run detail badges say **Canceling**. Hide a
Run detail cancel action when cancellation is already acknowledged elsewhere; retain a disabled
request-phase button only while that local command is pending. Terminal cancellation says
**Canceled**. Idle worker claims must commit expired-job recovery even when they return no new work,
and upload refresh must skip conflicting locks so maintenance cannot deadlock against recovery.

When the stop reason is an expired unfinished transfer session, the terminal label is **Abandoned**
instead, using the same neutral gray styling. History and detail derive this distinction from the
batch's persisted abandonment reason; execution still uses the existing fenced canceled terminal
state. Abandoned has its own history filter, preserves file/workout/route outcomes and cannot be
resumed or retried in place. Completed children keep their completion status. An idempotent late
cancel must not overwrite Abandoned with Canceled. The worker applies `api.fileUpload.abandonedTTL`
to persisted transfer activity, commits abandonment and job cancellation, then attempts batch
cleanup in a subsequent transaction. Cleanup remains fenced by live receiver/dispatch leases and
queued/running parent or child jobs. No extra retention interval is added after abandonment. The
previous worker-owned setting moves to the API-owned path.

The acknowledgement commits a separate durable cancellation intent. Its session foreign-key
key-share lock is compatible with active ingest input fences. The API must not synchronously walk
the job tree or wait for its write locks before returning the receipt and closing Upload. Job
detail/history project the intent as Canceling immediately; background reconciliation updates the
physical session, batches and jobs. Transfer acceptance, dispatch, owner resolution and new ingest
capabilities all reject the intent before propagation completes. Workers check it before heartbeat
renewal so an active transaction cannot block cancellation observation. Do not add an artificial
Canceling dwell time when the work has already stopped.

Terminal source jobs reconcile workout counts and known route flags from committed import events.
This preserves late committed work if cancellation interrupts progress reporting. Source and parent
results must agree with those receipts and retained Coverage handoffs; do not reduce Coverage to
match a stale progress cache. Keep absent historical route evidence unknown. Explicit cancellation
keeps residual import completion silent, while legitimate earlier successful notices stay intact.

Explicit cancellation must not wait for lease expiry when the worker has already stopped that
execution. The owning worker keeps a bounded watch for a late cancellation acknowledgement and
settles with its original lease token even while another job runs. Reclaimed or expired leases
cannot finish another worker's job. Lease-expiry recovery remains the fallback if that worker is
lost. Pending input is fenced immediately, committed workout data and Coverage handoffs are
retained, and visible nonterminal detail/history/summary state refreshes within 10 seconds.

Preserve workout IDs when uploads overlap prior imports. Design provenance so an upload can
reprocess an existing workout without creating duplicates or improperly stealing its configured
source ownership. Later configured-source ingest must also be able to adopt originally uploaded
workouts under the ownership rules. Treat this as an explicit data-model/fixture requirement.

Remove each processed raw file after its durable ingest/checkpoint/handoff no longer needs it,
including terminal file failures, and remove the batch directory when processing completes. A retry
that needs removed browser inputs requires another upload; it cannot download them from an upstream
source. Account deletion includes owned scratch inputs and fenced cleanup.

### Import Completion Notices

File transfer acceptance does not post a success notice. After every provider batch in an upload
session has finished ingesting, post one deduplicated notice with the bold title **Workout import
completed.** and body "Your requested upload and import completed successfully." Partial/failed
imports retain operation-specific actionable feedback. Do not wait for separate Coverage jobs or
post Coverage completion notices. A successful manually requested source sync uses the same title
and "Your requested manual data sync completed successfully."

Dismiss disables the clicked X immediately and retries persistence once in the background. Hide the
notice on acknowledgement or after one second total, including retries. A failed request must not
produce a new dismissal-error notice or restore the hidden notice on polling in that workspace
session. Run detail and Task history retain their statuses/results without a generic "Run
completed." banner.

## Cancellation And Interrupted Clients

The session cancellation transaction fences later receive/readiness publication, cancels not-started
and accepted-but-unprocessed files, and requests cancellation of active batch jobs/descendants using
the same owner and commit fences as Manual sync. Skip already terminal jobs safely. Preserve
committed results and receipt history rather than rewriting successful processing as never having
happened. Cleanup of actively used paths waits for ownership/leases to release.

A successful API acknowledgment means cancellation is durably recorded and new work is fenced;
active workers may still be draining. It need not wait for every process to exit before dismissing
the dialog, matching the existing cancellation flow. Make repeated cancellation idempotent even
though the ordinary single-job API currently rejects terminal-job cancellation.

Browser close/reload cannot reliably deliver cancellation. A heartbeat detects an unrecoverable
unfinished session and marks all its batches abandoned, fences later readiness and requests active
ingest cancellation. The user must upload again. One failed file in an otherwise healthy session
does not abandon the remaining transfers. Do not claim successful cancellation from a best-effort
unload beacon. The dialog is not reopened automatically; committed work and task receipts remain.

Abandonment cleanup is worker-owned and uses the last completed upload timestamp, not the time the
batch was created or marked abandoned. The TTL alone cannot retire an active batch. Cleanup waits
for active receivers/processors to release ownership before removing their paths. Completed transfer
sessions remain processable after Done or browser closure; they no longer need client heartbeats.

## Delivery Slices

1. **Contracts and preference:** provider recognition fixtures, effective preference/defaults,
   session/file/job states, schema migration and OpenAPI, coordinated configuration compatibility.
2. **Durable API:** manifest, bounded raw transfer/acceptance, idempotency, quotas, cancellation and
   cleanup/reconciliation, with isolated/read-only fixtures where appropriate.
3. **Upload-aware worker:** ready-file admission, waiting-for-input behavior, force reprocessing,
   provider provenance/adoption, Coverage and terminal/cancellation/retry fences.
4. **Dialog and scheduler:** native-picker handoff, all-or-nothing filename gate, ordered
   concurrency, progress/icon/tooltip/table sizing, auto-follow and server-acknowledged Cancel/Done.
5. **Acceptance:** owner-scoped end-to-end transfer/ingest/cancel/restart cases in both themes and
   desktop/iPad layouts through the designated browsers, followed by a coordinated deployment.

Keep upload schema changes in migration 034. Reconcile its additions on an existing foundation using
checked preconditions; a fresh installation applies the complete 034 normally. Inventory every
existing hardcoded ingest-kind/fence/readiness assumption before enabling new upload jobs. API and
all affected worker roles must understand the resulting schema/contracts; keep existing production
holds and unrelated matcher behavior unchanged.

## Required Verification

- Filename/date validation accepts valid HAE exports and rejects mixed valid/invalid selections
  before any server work, using the exact generic notice. Zero/cancelled picker selection is inert.
- Concurrency 1-5 starts files in stable ordinal order; provider batches do not overlap in transfer.
  Out-of-order completion and queued-capacity pauses do not corrupt status or final input
  precedence.
- Transfer counters use durable acceptance; partial/all failure, complete-byte-but-unacknowledged
  uploads, lost responses and final Done state are truthful.
- Size thresholds, exact byte tooltips, leading ellipsis/minimum name width and full-row framed
  progress render correctly, including the divider overlap at DPR 2.
- Latest-started auto-follow, manual interruption, focus, keyboard/touch tooltip access, rotation,
  reduced motion and footer containment follow established behavior.
- Cancel aborts client transfers, fences late publication, covers pending/ready/active files and all
  provider jobs, waits for acknowledgment, survives retry and retains previously committed workouts.
- API/worker restart, stale attempts, disk pressure, account deletion, disabled scratch, foreign
  IDs, CSRF failures and auth invalidation preserve ownership, scratch cleanup and private-data
  isolation.
- Manual upload history/detail/status/filter behavior and later configured-source adoption work
  without altering existing manual/scheduled sync or valid Coverage reuse.
