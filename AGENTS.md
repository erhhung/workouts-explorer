# Deployment Preference

After implementing and verifying application fixes, deploy the affected services
for the user's review unless the user explicitly asks not to deploy. Do not wait
for a separate deployment request.

# Image Tag Consistency

Keep Harbor's current image tags consistent with deployed image references.
Do not create extra dated/review tag aliases for UI-only rollouts.

# UI Consistency

Before implementing or restyling UI, read `docs/ui-style-guide.md` and reuse the
closest established composition. Check both appearance and behavior against that
prior art in light and dark themes; preserve feature-specific contracts.

# Helm Documentation

`helm/README.md` is a public installation and configuration guide for a new user.
It must not become a deployment journal or an implementation-status report.

- Use short paragraphs, clear setup steps, Title Case headings, and generic
  examples. Explain what an installer needs to configure; link to technical
  references instead of copying internal algorithms, SQL contracts, or runbooks.
- Keep private deployment names/hosts, dated rollout details, image/revision
  receipts, milestone results, and change history in `docs/development-progress.md`
  or ignored `docs/internal/`. Never add them to the Helm template or values
  descriptions, which are copied into the generated README.
- Edit `helm/README.md.gotmpl` and `helm/values.yaml` comments, then regenerate with
  `helm-docs --chart-search-root helm --sort-values-order file`. Do not edit the
  generated README directly. Add readable labels for new values groups.
- Run `go test ./tests/helm` and Helm lint/render checks. Documentation-only edits
  must preserve setting values and rendered Kubernetes resources. Retain the
  installer-guide checks against deployment-history text and oversized prose.
