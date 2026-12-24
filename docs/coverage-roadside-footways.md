# Untagged Roadside Footways

## Purpose

An ordinary curb-attached sidewalk can be several meters from a wide road's centerline. A generic
OSM `highway=footway` without `footway=sidewalk` can therefore escape the legacy five-meter
observation-to-road suppression rule and receive independent coverage. Path policy
`coverage-path-policy-experimental-v85` adds a bounded roadside inference for this missing-subtype
case.

This is a matching decision. It does not change source OSM tags, road geometry, logical identities
or generation metadata. Explicitly tagged sidewalks retain their existing accessory behavior.

## Inference Requirements

The extension applies to foot/bicycle matching and an unnamed generic `highway=footway`. It requires
an eligible road from the same observation, region, generation and vertical layer, with a sidewalk
advertised on the relevant side. Road orientation determines left/right; an explicit side-specific
`no` overrides a general sidewalk declaration.

Projected public geometry must be parallel within 25 degrees, with no more than two meters of
longitudinal projection mismatch. Lateral separation must fit a width-aware corridor. Service roads,
roads on bridges/tunnels and uncertain orientation/geometry do not support the inference.

## Corridor Estimate

The estimate reuses existing explicit-width, motor-lane, bicycle-lane and parking width
interpretation. It extends the estimated road half-width by the configured sidewalk-center allowance
and two meters of mapping tolerance, capped at the existing 20-meter foot-road candidate radius.

For a named neighborhood street advertising sidewalks, missing width and parking metadata permit an
inference-only allowance for up to two curbside strips using the configured parking-lane width. A
lane count describes moving traffic rather than necessarily the entire curb-to-curb street. Explicit
width or parking tags, including `no`, prevent that fallback assumption. Typical default two-lane
context yields a 10.1-meter corridor.

GPS directional-drift allowance is deliberately excluded from this public- geometry corridor.
Expanding the GPS search radius alone does not classify a footway as a roadside accessory.

## Independent Path Safeguards

The widened inference preserves named trails, generic paths/cycleways, private access, park context,
bridge/tunnel/layer separation, hiking-route/designation metadata, designated bicycle facilities,
unpaved surfaces and other explicit footway subtypes. Missing positive road-sidewalk context or
geometry outside the corridor leaves existing eligibility unchanged. The legacy five-meter rule is
retained separately.

Inferred footways support the corresponding road candidate and are removed from independent
observation candidates. When all observed instances of a physical segment qualify, graph expansion
treats it as a transition-only accessory, not an ordinary path. Existing bounded connector rules
apply; a road-to-road graph shortcut cannot restore ordinary sidewalk credit. A segment also
observed leaving the roadside context retains independent graph eligibility conservatively.

## Versions And Persistence

Policies v82-v84 remain consumable with their existing semantics. V85 inherits v84's service/access
and display-class contracts. Persistence must accept and require display classification for both v84
and v85. The source map-processing admission helper also recognizes v85 without activating that
separate deployment feature.

Applied installations use the guarded persistence-routine adoption described in
[Database Migrations](database-migrations.md#changing-matching-or-display-contracts). Schema version
and Goose history do not advance. A policy activation changes matching provenance and can schedule
reconciliation; activation is a separate operational step and must be coordinated with region
processing.

## Verification

Regression tests cover sampled 5.8-9.7-meter offsets in both foot/bicycle modes, legacy versions,
width/parking metadata, same-side/layer/orientation requirements, independent paths and graph-credit
exclusion. Full synthetic route evaluation and prepared persistence payloads credit the road while
retaining the corresponding park path at identical geometry offsets.

Read-only calibration against public Sunnyvale geometry recognizes 24 of 27 targeted untyped-footway
samples across five streets; six park-path controls stay independent. Three samples remain unchanged
under conservative geometry checks. These are public-geometry checks, not private GPS replay or a
promise to relabel every roadside segment.

Repository-wide tests, disposable worker compatibility/classification/promotion tests and populated
adoption-preservation rehearsal pass. Deployment status and activation receipts are recorded in
Development Progress.
