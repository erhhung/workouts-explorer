# Subagent Use

Proactively delegate substantial, self-contained investigations to subagents. Use explore for broad
repository research and general for suitable multi-step tasks. Run independent investigations in
parallel when useful.

For substantial tasks, identify independent investigations and run them concurrently in subagents
when this is likely to reduce elapsed time. Prefer parallel read-only research; parallelize
implementation only with clearly separated file ownership or isolated worktrees. Keep dependent
decisions, integration, and verification in the parent.

Keep small lookups, tightly coupled decisions, integration, and final verification in the parent
session. Avoid concurrent edits to the same files.

Before launching a new subagent, consider whether an existing child session from the current task
already has relevant context. Resume that child for related follow-up work when supported. Start a
fresh child for unrelated work or when previous context is stale. When resuming, explain what
changed and require rechecking relevant files rather than relying solely on earlier findings.

When summarizing or compacting ongoing work, preserve the task scope and continuation ID of subagent
sessions likely to need follow-up. Do not preserve a catalog of unrelated or obsolete child
sessions.

Write subagent prompts in normal human-readable sentences with spaces, punctuation, and paragraph
breaks. Preserve technical identifiers as written. Do not concatenate ordinary words to compress
prompts.

# Component Installation

Never download or install machine components without the user's explicit prior approval. This
includes browsers, system packages, runtime libraries, developer tools and project dependencies,
whether installed system-wide, locally or extracted into temporary directories.

Before requesting approval, list each proposed component individually and explain why it is needed
and why existing tools cannot satisfy that need. Wait for explicit approval before downloading or
installing anything; approval to perform a task does not imply approval to install dependencies.

Use existing tools and designated server endpoints, including the Playwright server, whenever
available instead of installing local replacements.

# UI Consistency

Before implementing or restyling UI, read `docs/ui-style-guide.md` and reuse the closest established
composition. Check both appearance and behavior against that prior art in light and dark themes;
preserve feature-specific contracts.

# Image Tag Consistency

Keep Harbor's current image tags consistent with deployed image references. Do not create extra
dated/review tag aliases for UI-only rollouts.

# Deployment Preference

After implementing and verifying application fixes, deploy the affected services for the user's
review unless the user explicitly asks not to deploy. Do not wait for a separate deployment request.

# Fast UI Iteration

Use a proportionate verification scope. A color, radius, border, spacing, sprite or other localized
visual adjustment is not a full application release-validation exercise.

- For visual-only changes, run the directly affected unit tests, one production build (which already
  includes typechecking), and the focused light/dark desktop/phone visual smoke. For map markers,
  use `make ui-visual-check`; select other explicit test paths when a different component changes.
- Do not run the full UI suite, all browser matrices, clipboard/recovery journeys, Go tests or Helm
  lint for an isolated visual change unless the actual diff or a reproduced failure warrants them.
  Run specialized pixel/DPR checks only when investigating sampling or compositing, and select the
  necessary scenes rather than automatically repeating every existing acceptance suite.
- Run passing checks once per source snapshot. A test-harness-only correction does not require
  rebuilding unchanged application assets. Do not repeatedly rerun unrelated flaky tests; identify
  and report the issue, then use the appropriate scoped verification.
- Target a short edit-to-review cycle. The fast checker has a finite time budget and fails visibly;
  do not silently expand it, fall back to a full matrix, or spend tens of minutes collecting more
  evidence after the relevant checks pass. Explain a genuine blocker before broadening the work.
- Use the reusable UI rollout script under `ui/scripts/` with its `visual` profile. Preserve the
  existing deployment/chart/value/backend/storage guards, but do not copy a new private operator or
  invent a release-specific test checklist for each tweak. Keep all UI-only automation under
  `ui/scripts/`, including helpers and tests, following the existing Node ESM `.mjs` convention.
- Honor explicit live-only preview requests without a build or rollout. Tooling- or prose-only
  changes do not require redeploying the unchanged application. Broader behavior, authorization,
  sensor lifecycle, data or chart changes require a deliberate broader verification scope.

See `docs/ui-iteration.md` for commands, scope selection and the reusable rollout workflow.

# Helm Values Provenance

Preserve the release's sparse user-supplied overrides during upgrades. Read them with `helm get
values` without `--all`; use computed `--all` values only for read-only effective-setting comparisons.
Never feed computed values back into an upgrade, because that turns inherited chart defaults into
explicit overrides and breaks Applied Chart Values provenance. Compare effective values and rendered
application resources before and after a rollout while retaining intentional equal-default overrides.

# Documentation Prose

Write normal English with spaces between prose words and the values they describe. Never join
phrases into forms such as `records1,431`, `Oregon156`, `sets64MB`, or `final06:07:38UTC`. Write
"records 1,431", "Oregon generation 156", "sets 64MB", and "final 06:07:38 UTC" instead.

Recognize conventional combined forms: CSS values such as `16px` and `1.1rem`, storage sizes such as
`64MB` and `4GiB`, versions such as `v84`, and literal identifiers, commands, paths, hashes, and
configuration values stay intact. Do not apply a blanket letter/number spacing rule or alter literal
values.

Wrap Markdown prose at the repository's 100-column preferred width. Use `make format-docs` and
`make format-docs-check`; preserve code blocks, tables, headings and unbreakable links/literals
rather than forcing structural text to fit. Regenerate the Helm README from its template.

# Public Documentation Privacy

Keep private e-mail addresses and local/internal hostnames out of public documentation, including
examples and generated guides. Public domain names are okay. Use generic example addresses and hosts
for private deployments, and keep real deployment details in ignored private notes. Check templates
and values comments so regeneration cannot reintroduce private addresses or hosts.

# Helm Documentation

`helm/README.md` is a public installation and configuration guide for a new user. It must not become
a deployment journal or an implementation-status report.

- Use short paragraphs, clear setup steps, Title Case headings, and generic examples. Explain what
  an installer needs to configure; link to technical references instead of copying internal
  algorithms, SQL contracts, or runbooks.
- Keep dated rollout details, image/revision receipts, milestone results, and change history in
  `docs/development-progress.md` or ignored `docs/internal/`. Private deployment hosts and addresses
  belong only in ignored private notes. Never add them to the Helm template or values descriptions,
  which are copied into the generated README.
- Edit `helm/README.md.gotmpl` and `helm/values.yaml` comments, then regenerate with
  `helm-docs --chart-search-root helm --sort-values-order file`. Do not edit the generated README
  directly. Add readable labels for new values groups.
- Run `go test ./tests/helm` and Helm lint/render checks. Documentation-only edits must preserve
  setting values and rendered Kubernetes resources. Retain the installer-guide checks against
  deployment-history text and oversized prose.
