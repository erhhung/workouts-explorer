# Data Security

## Overview

Workouts Explorer handles health records and detailed location histories. A route can reveal where
someone lives, works or spends time; its timestamps and visit statistics can expose routines even
without a person's name. Protecting those associations is part of the data model and authorization
design, not an optional privacy layer added to individual screens.

The application addresses unauthorized access from the network, cross-account disclosure, misuse of
an application administrator account, exposed source credentials and accidental leakage through
maps, caches or diagnostics. It combines authentication, explicit authorization, database isolation,
restricted service roles and protection appropriate to each kind of secret.

Operators are responsible for the environment that runs the application: trusted software and
administrators, HTTPS, host and cluster access, database credentials, storage, backups and
monitoring. Application controls depend on that trusted environment. They cannot make private data
inaccessible to someone who controls the database, host, deployment code and encryption keys.

Two distinctions are essential:

- **Account passwords are hashed, not stored as decryptable passwords.** The application can verify
  a submitted password but has no stored plaintext copy or password-decryption key.
- **Workout records are not end-to-end encrypted.** Authorized server processes must read and
  process routes and health data. The source-encryption key protects source configurations and job
  credential snapshots; it is not encryption for every workout, database volume or backup.

This guide explains the security model and implemented controls. The
[architecture](architecture.md#security-boundaries) describes component boundaries; the linked
decision records and operator guides provide detailed protocols and procedures.

### In Plain Language

- **Your private history belongs to your account.** Other users and the in-app administrator cannot
  browse your workouts, routes, reports or source credentials through their accounts.
- **We store a password verifier, not your account password.** The owner and administrator cannot
  read back an existing account password. A forgotten password is replaced through reset.
- **Saved source credentials are encrypted and write-only.** You can set or replace them; the app
  does not display the saved secret values. Authorized backend processes decrypt them when needed to
  connect to your source and import your files.
- **Routes are private, but not individually encrypted by this application.** Authorized server
  processes read the stored route data. HTTPS protects browser traffic; encryption of disks and
  database backups is the operator's responsibility.
- **Accounts do not share private histories.** Private records and derived results are scoped to
  their owner. Shared public map data and limited administrative directory/usage information have
  separate purposes and permissions.
- **Running the server is a position of trust.** Someone who controls its database, host, deployment
  code or keys can have powers beyond those of the in-app administrator.

## Data We Design To Protect

| Data | Why It Is Sensitive | Intended Access |
|---|---|---|
| Workout records | Activity types, times and measurements reveal health and personal habits | The owner and authorized processing for that account |
| Raw GPS and derived Coverage | Routes, visited places, dates and repeated visits reveal location history | The owner and account-scoped matching/rendering/reporting |
| Source configuration | Archive paths, provider identity, passwords, cookies and trust tokens can expose data or grant provider access | The owner's source workflow and processes executing its jobs |
| Account authentication | Password verifiers, session credentials and invitation/reset links control access | Narrow authentication and recovery operations |
| Profile and lifecycle information | Names, e-mail addresses, invitations and session state identify people | The owner plus bounded administrator directory/lifecycle projections |
| Jobs and diagnostics | Parameters, file provenance, failure records and geometry can reveal private activity or source details | The owning account, with validated and redacted diagnostic fields |
| Reports, private tiles and browser state | Derived or cached representations can disclose the same history as the original records | The current authorized owner/session |
| Infrastructure credentials and keys | Database, SMTP, keyring and service credentials can expose an installation | Only the operator and the particular runtimes that require them |

Public OSM geometry is shared public data. An association between that geometry and a person's
workout is private. Likewise, a public base-map API key is a different class of configuration from a
database password or iCloud credential.

## Threats And Responsibility Boundaries

| Concern | Application Safeguards | Operator Responsibilities |
|---|---|---|
| Unauthorized network access and credential abuse | Authenticated private endpoints, password verification, invitation-only registration, throttling and revocable sessions | HTTPS, trustworthy ingress/proxies, access policy, patching and incident response |
| One owner reading another owner's records | Identity-derived account scope, authorization checks, PostgreSQL RLS and ownership tests | Preserve database policies, restricted runtime roles and trusted application code |
| An application administrator browsing private fitness data | Separate admin sessions, narrow management projections and denial of owner capabilities | Keep infrastructure privileges separate from ordinary product administration |
| Exposed source configurations in a database copy | Authenticated encryption with a separately supplied keyring | Protect the keyring, database credentials, exports and their backups |
| Leaked route/report/tile representations | Session-scoped authorization, private response policies, bounded caches and stale-response guards | Protect the browser/device, proxy configuration and any downloaded exports |
| Compromised runtime or infrastructure | Least-privilege roles, separate processes, bounded work and restricted controller authority | Secure hosts, images, Secrets, storage, network paths and privileged identities |
| Unnecessary disclosure in operations | Redacted errors, validated job records and bounded telemetry dimensions | Secure observability systems and prevent upstream request-body or credential logging |

### Application Administrator Versus Infrastructure Operator

An **application administrator** can manage invitations, user access, account deletion, shared map
data and announcements. The administrator sees bounded directory and usage information, including
workout/route counts and the latest workout date where the approved usage view permits it.

Those rights do not authorize reading workout rows, GPS routes, source configurations, private job
files/logs, report contexts or map/tile capabilities. Opening an owner URL or changing an identifier
does not turn an administrator session into the owner's session. Account deletion invokes a
controlled background operation rather than granting a private-data browser.

A **database, host or cluster operator** has different powers. A database superuser can read stored
workouts; a host or cluster administrator may be able to read Secrets, inspect running processes or
replace application code. An operator who obtains both encrypted source configuration and its
keyring can decrypt that configuration. A fully compromised backend can also misuse authority it
legitimately needs to process private data.

These are trusted deployment roles, not ordinary application permissions. Their access must be
restricted and governed operationally. Workouts Explorer does not provide a zero-knowledge service
or protection against a malicious infrastructure owner.

## Account Credentials And Passwords

### What Is Stored

For both owners and administrators, the account system stores identity information such as username
and e-mail separately from the password verifier. A verifier is a salted **Argon2id hash** with the
information needed to verify it: algorithm/profile parameters, a randomly generated salt and the
derived hash value.

The application does not store the account password as plaintext or as reversible ciphertext. There
is no account-password encryption key, password-read endpoint or administrator screen that can
reveal the existing password. The source-encryption keyring does not recover account passwords.
Independent salts produce independent stored verifiers even when users choose the same password.

The implementation is in `api/internal/common/security.go`; the
[authentication decision](decisions/005-public-authentication-and-email-delivery.md#password-profile)
defines the hashing profile and validation rules. Standard cryptographic libraries implement the
hashing and comparison.

### Sign-In And Password Reset

During sign-in, the server receives the submitted password over the protected connection, verifies
it against the stored Argon2id profile and returns an authentication result. The password is not
retained in a session, diagnostic record or reusable browser credential. Authentication operations
are throttled and resource-bounded; invalid credentials use a uniform error response.

A password change or reset stores a new verifier and revokes the identity's sessions. It does not
retrieve or send the old password. Password recovery is self-service; the application administrator
does not obtain another owner's password through the account-management workflow.

This is a storage and application-access guarantee, not a claim that a submitted password never
exists in memory. A compromised browser, TLS terminator or modified server can capture a password
when it is entered or submitted. Trustworthy clients, deployment code, HTTPS termination and logging
configuration remain essential. A stored hash should itself be treated as sensitive.

### Other Authentication Secrets

Cookie and bearer credentials are random, revocable session secrets. The database stores their
verifiers rather than reusable raw credentials. Invitation and password-reset links also use
purpose-specific random tokens with verifier storage, expiry and single-use/revocation rules.

The browser uses an HTTP-only session cookie with the production security attributes and a
session-bound CSRF token for mutations. Explicit API clients use bearer authentication. The SPA does
not persist bearer credentials in local storage, session storage or IndexedDB.

Owners and administrators have independent cookies, CSRF tokens, session checks and client caches.
Sign-out or expiry clears the corresponding realm. The
[session decision](decisions/004-session-cookie-bearer-and-csrf-protocol.md) describes transport,
precedence, expiry and revocation.

## How User Accounts Are Kept Separate

Private records identify their owning account. Opening a workout, drawing a route, reading a report
or managing a source requires authority for that account. One owner's workouts and visit history do
not become another owner's Summary, Map or Stats data.

This separation extends to source configuration, job files and diagnostics, exports, report
contexts, map selections and browser/server caches. Background workers can discover jobs across
accounts, but each private processing operation runs in its claimed account's scope.

Several accounts can use the same database and tables. Their silos are logical access boundaries,
enforced by application authorization and database policies; each account does not receive a
separate physical database or its own workout-encryption key.

Global identity records, shared public OSM data and safe operational coordination are distinct from
private workout history. The administrator's explicitly bounded usage projection can show counts and
the latest workout date, but does not grant access to the underlying workout or route records.

### Implementation

Every private operation derives account identity from authenticated session state or an authorized
claimed job. A request's account or workout identifier is not authority by itself. The same rule
applies to files, diagnostics, reports, exports and private tiles, not just the primary workout
list.

PostgreSQL row-level security adds protection around account-owned records. Runtime database roles
have restricted grants, and account context is set within the transaction that performs the work.
Transaction-local context prevents a pooled connection from retaining one owner's scope when it is
reused for another request.

Cross-account scheduling and account lifecycle use narrow functions that expose only the necessary
control data. Security-definer routines have controlled ownership, grants and search paths. The API,
general worker, Coverage worker, tile service and migration tools have distinct responsibilities and
database authority.

RLS is defense in depth against incorrectly scoped access; it is not a replacement for application
authorization or a barrier against a database superuser or compromised trusted server. The
[isolation decision](decisions/002-tenant-isolation-and-database-roles.md) defines these boundaries.

### Explicit Sharing Would Be A Separate Capability

The current application has no cross-account workout-sharing feature. Private workout records,
routes, Coverage and reports are not automatically pooled into a shared history or cross-user
analysis.

Any future sharing capability must preserve private-by-default behavior and require an explicit
grant from each owner whose private data is involved. A grant must identify the shared resources,
authorized recipients and permitted operations; combined views must respect those limits. Sharing
must be enforced by the server and database access paths, have clear revocation/expiry behavior and
invalidate related cached access when withdrawn. An administrator role alone must not create such a
grant or imply an owner's consent.

## Private Maps, Reports And Browser State

Private route and Coverage requests pass through the API before reaching internal Martin and
approved database functions. Requests are bound to account/session/selection state and validated
independently of cached payloads. Expired, revoked or superseded scope is rejected even when bytes
are available in a server cache.

Private tile responses use private/no-store policy. Server payload reuse does not cache an
authorization decision. UI queries, report contexts and geometry caches are scoped to their owning
identity, and cancellation/generation guards prevent late responses from replacing a newer or
different owner's state.

The UI uses controlled rendering and content security policy, validated configuration and provider
origins, and bounded API contracts. These controls reduce injection and accidental disclosure; they
do not make an already compromised browser a trusted place to hold private data. An authorized owner
can still inspect or download their own data, and downloaded files become that device's
responsibility.

## Why Source Encryption Needs A Key

An account password and a source-provider credential serve different purposes. The application only
needs to **verify** an account password. A connector may need to **use** an iCloud password, cookie
or trust token to retrieve the owner's exports. A one-way account-password hash cannot perform that
provider authentication.

Source configuration is therefore encrypted as a complete document before database storage. This
includes server archive paths and non-secret configuration alongside provider credentials. A job
that needs source access receives an independently encrypted snapshot so source edits cannot
silently change the configuration underneath that execution.

### Keyring And Envelope Encryption

The application uses authenticated envelope encryption implemented with Go's standard AES-GCM
libraries. Each document has a fresh random data-encryption key. The deployment's master key
protects that data key, and the envelope stores the encrypted material and a non-secret key ID.

The master keys live in a separately supplied keyring, normally mounted read-only from a Kubernetes
Secret into the processes that need source decryption. They are not stored alongside the envelopes
in PostgreSQL. Envelopes are bound to their account, record and purpose, so source documents and job
snapshots cannot simply be substituted for one another.

This separation protects source credentials in a database-only copy when the corresponding keys
remain protected. It does not protect them from someone who can obtain both the database and
keyring, or from an authorized runtime while it is using decrypted configuration.

### Source And Job Lifetimes

Source responses expose only allowlisted non-secret fields; credentials remain write-only. Omitted
credentials can be retained during an authorized source edit without returning them to the browser.
Credential refreshes are fenced by source generation and job execution authority.

Decrypted configuration is confined to process memory and required private job-scoped transport
files. Job snapshots and staging files have explicit terminal cleanup and recovery rules. Rclone's
own password obscuring is a transport format, not the application's at-rest encryption boundary.

The [source encryption decision](decisions/007-source-configuration-encryption.md) specifies the
format and lifecycle. The [rotation runbook](source-encryption-key-rotation.md) explains how to add,
activate, rewrap and retire master keys while retaining the ability to restore older backups.

## Runtime, Diagnostics And External Services

Long-running processes receive the credentials, mounts and privileges needed for their role.
Kubernetes Job-launching authority belongs to the dedicated OSM controller, rather than the public
API or ordinary workout workers. The Helm inspector consumes a sanitized snapshot from a separate
collector; it is not a way to retrieve Secret contents or edit infrastructure.

Diagnostic fields and messages are validated, bounded and redacted. Passwords, tokens, decrypted
source configurations and raw GPS payloads do not belong in logs or telemetry. Job identifiers and
sanitized error categories can support troubleshooting without exporting private payloads. Operators
must apply equivalent restrictions to proxies, database logging and observability backends.

External services have their own disclosure boundaries:

- iCloud receives the credentials and file requests needed for the owner's selected source.
- SMTP services process recipient addresses and message content, including intended recovery links.
- Public base-map providers receive normal style/tile requests and may infer the viewed area and
  client network address. Private workout geometry is served separately through the application.
- Public OSM providers receive regional download requests, rather than private GPS tracks.
- Gravatar lookups use an e-mail-derived identifier through the API proxy; hashing an address for
  lookup is not a guarantee of e-mail anonymity.
- Configured telemetry services receive the application's permitted operational signals and must
  themselves be access-controlled.

## Operator Responsibilities

Operators own the security of the deployed environment, including:

- HTTPS certificates, ingress/proxy behavior, correct public origin and protection of sensitive
  request contents at TLS termination.
- Database and service TLS, restricted network exposure, database roles and trusted connection
  endpoints.
- Host, cluster, registry and deployment access, including authority to replace images or read
  Secrets and process memory.
- Operating-system, database and dependency maintenance, workload isolation and incident response.
- Storage and backup encryption where required, backup access control and secure retention.
- Keyring custody and protected key backups, with restore testing and retirement coordinated with
  the database backups that still require those keys.
- Secure configuration of mail, public-map providers and monitoring systems.
- Protecting the devices, browsers and downloaded exports used by authorized people.

Kubernetes Secrets are a delivery mechanism, not by themselves a complete encrypted-secret storage
policy. Cluster access controls, encryption at rest and backup protection are operator concerns. The
source keyring does not encrypt PostgreSQL's workout tables, WAL, persistent volumes or general
database backups.

## Deletion, Backups And Recovery

Workout and account deletion have explicit database cleanup and ownership rules. Some minimal job,
provenance or suppression records can remain for their defined lifecycle, such as explaining a
deletion or fencing imports while its cleanup is active. Completed workout deletion does not
permanently exclude the original input: a later manual upload, manual sync or automated sync can
recreate missing workouts under new UUIDs. This requires the input files; cancellation cannot
recover already purged workout data from the deletion audit.

Logical deletion or removal of a live row does not promise immediate physical erasure from WAL,
backups, snapshots, logs or an owner's downloaded files. Operators control those retention and
disposal policies. Encryption-key retirement also needs to account for retained backups: losing a
required source key makes the affected encrypted configuration unrecoverable, while retaining it
requires protecting it.

## Verification And Detailed References

Security verification includes cross-owner and cross-role denial, actual restricted database-role
checks, pooled-context isolation, session/CSRF/revocation tests, private-tile authorization,
source-envelope/lifecycle tests, and diagnostic redaction. Infrastructure-specific network, restore
and access-control verification complements those application checks.

These controls define the implemented design; they are not a certification that an installation
cannot be compromised. Current verification evidence belongs in
[development progress](development-progress.md), while deployment-specific records stay protected.

| Topic | Detailed Reference |
|---|---|
| Component and service boundaries | [Architecture](architecture.md#security-boundaries) |
| Owner and administrator behavior | [Functional specification](functional-spec.md), [administrator specification](admin-ui-spec.md) |
| Database roles and account isolation | [ADR 0002](decisions/002-tenant-isolation-and-database-roles.md) |
| Browser sessions, bearer tokens and CSRF | [ADR 0004](decisions/004-session-cookie-bearer-and-csrf-protocol.md) |
| Passwords, invitations, recovery and throttling | [ADR 0005](decisions/005-public-authentication-and-email-delivery.md) |
| Source configuration and job encryption | [ADR 0007](decisions/007-source-configuration-encryption.md) |
| Key rotation and backup compatibility | [Rotation runbook](source-encryption-key-rotation.md) |
| Installation and credentials | [Helm guide](../helm/README.md) |
| Private tiles | [ADR 0012](decisions/012-martin-private-vector-tiles.md) |
| Logs and exported telemetry | [Monitoring guide](telemetry-and-monitoring.md) |
