# Fast UI Iteration

Use a short edit-to-review loop for a localized visual change. Color, spacing, border, radius and
sprite adjustments need targeted validation, not the full application release matrix.

## Choose The Scope

| Change | Verification |
| --- | --- |
| Local visual adjustment | Affected unit tests, one production build, focused light/dark desktop/phone smoke |
| Sampling/compositing investigation | Local visual checks plus the relevant DPR/pixel scenes |
| Shared interaction, permissions or sensor lifecycle | Deliberately scoped behavioral and browser regression checks |
| Backend, authorization, storage or chart behavior | The corresponding broader release checks |
| Explicit live-only preview | Apply on the requested device; no build or rollout |
| Tooling or prose only | Verify the tooling/docs; no application redeployment |

Do not automatically run every historical clipboard, recovery, DPR or browser journey for a visual
tweak. Do not run Go tests or Helm lint when neither area changes. The rollout still checks chart,
values, backend and storage invariants; reducing UI-test scope does not remove those guards.

## Map Marker Fast Check

Use existing installed dependencies and the designated Playwright server. Nothing in this workflow
downloads dependencies or installs a browser.

```sh
make ui-visual-check
```

Equivalent entry point:

```sh
npm --prefix ui run verify:map-visual
```

This runs exactly:

1. `currentLocationOverlay.test.ts` and `routeEndpointMarkers.test.ts` through targeted Vitest.
2. One `npm run build`, including its existing TypeScript checks.
3. `test:map-visual`: two WebGL contexts, desktop DPR 1 and phone DPR 3, each checking light and
   dark themes, rendered markers, layer order and retained map/watch identity. It saves four
   screenshots.

The entire checker defaults to a **180-second budget**; the browser smoke has a **60-second
budget**. A failure or timeout stops visibly. There is no automatic retry, full-suite fallback or
expanded matrix. Investigate a genuine blocker before changing scope or increasing a budget. Passing
checks run once per source snapshot; a test-harness correction does not require rebuilding unchanged
application assets.

Tooling tests use Node's test runner and stay separate from the application's jsdom tests. The full
UI command includes those tooling tests, while the visual lane runs only its explicit application
test paths.

The command prints elapsed time, step timings and a private evidence path. A local check without a
rollout baseline is useful for development, but is not release-bound evidence. A source change
during validation invalidates the result.

For another component, choose both its unit files and its focused browser script explicitly. The
browser script must write a successful `results.json` under `UI_ACCEPTANCE_OUTPUT`:

```sh
node ui/scripts/visual-check.mjs \
  --test src/common/components/Example.test.tsx \
  --browser-script test:example-visual
```

That example requires a matching existing focused script; the checker never substitutes a map smoke
for an unrelated component.

## Reusable UI Rollout

All UI-only automation lives under `ui/scripts/` and follows the existing Node ESM `.mjs`
convention. Use `ui-rollout.mjs`, not copied release-specific operators. It derives the current and
next revisions from its inspected baseline. It accepts the existing cached image artifact
explicitly, keeps the currently deployed tag, and does not build backend images, prune unrelated
tags or fetch a new base image.

Configure deployment-specific values in the shell or ignored private notes, not public docs:

```sh
rollout=(node ui/scripts/ui-rollout.mjs
  --context "$UI_CONTEXT" --namespace "$UI_NAMESPACE" --release "$UI_RELEASE"
  --ui-deployment "$UI_DEPLOYMENT" --helm-config-name "$UI_HELM_CONFIG_NAME"
  --state-dir "$UI_STATE" --base-artifact "$UI_BASE_ARTIFACT" --profile visual)

"${rollout[@]}" inspect
node ui/scripts/visual-check.mjs --state-dir "$UI_STATE"
"${rollout[@]}" seal --evidence "$UI_STATE/visual-check/evidence.json"
```

Use a new private state directory for each source snapshot. `inspect` is read-only against the
cluster and registry. It captures the current release and next revision; the checker automatically
uses that revision in its targeted-test proof.

Continue through `build`, `plan`, `publish`, `deploy` and `verify`. Build, publish and deploy use
the content-bound confirmation tokens printed by the preceding phase. These bind the operation to
the verified snapshot. Do not rewrite the script, copy private helpers, or invent new
feature-specific check names for the next tweak. Successful verification reports its
`assembled_dir`; use that cached artifact as the next run's `UI_BASE_ARTIFACT`.

The visual profile requires four evidence keys: targeted unit tests, typecheck, production build and
focused browser smoke. The full profile remains available for deliberately broader work. Both
profiles retain the same exact-chart, sparse/effective values, rendered-resource, Applied Chart
Values provenance, protected backend-container, storage, image-tag and licensing guards.

After a rollout, do one focused review in the requested browser or Simulator. Finish when the
relevant checks pass; do not turn a successful visual iteration into a new release-certification
exercise. The target is a reviewable change in a few minutes, with any real blocker stated early.

## Tooling Checks

These offline tests do not contact a cluster or registry:

```sh
npm --prefix ui run test:ui-tooling
node ui/scripts/ui-rollout.mjs --help
```
