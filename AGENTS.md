# Component Installation Approval

Never download or install machine components without the user's explicit prior approval. This
includes browsers, system packages, runtime libraries, developer tools and project dependencies,
whether installed system-wide, locally or extracted into temporary directories.

Before requesting approval, list each proposed component individually and explain why it is needed
and why existing tools cannot satisfy that need. Wait for explicit approval before downloading or
installing anything; approval to perform a task does not imply approval to install dependencies.

Use existing tools and designated server endpoints, including the Playwright server, whenever
available instead of installing local replacements.

# Deployment Preference

After implementing and verifying application fixes, deploy the affected services for the user's
review unless the user explicitly asks not to deploy. Do not wait for a separate deployment request.

# Image Tag Consistency

Keep Harbor's current image tags consistent with deployed image references. Do not create extra
dated/review tag aliases for UI-only rollouts.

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

# UI Consistency

Before implementing or restyling UI, read `docs/ui-style-guide.md` and reuse the closest established
composition. Check both appearance and behavior against that prior art in light and dark themes;
preserve feature-specific contracts.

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
