# Workouts Explorer

Workouts Explorer is a web app for exploring recorded fitness activities through workout summaries,
GPS routes, interactive maps, and reports generated from aggregated stats. It shows you the places
where you have exercised, helps you understand how your activities change over time, discover which
roads and paths you visit most often, and identify places you have yet to explore.

The app is intended for anyone who records fitness activities, although the initial implementation
supports only Apple Watch workouts exported from Apple Fitness using the Health Auto Export app.

The app currently supports invited accounts, profile preferences, owner-managed Data Sources, and
browser-selected manual uploads alongside server-mounted or iCloud Drive Health Auto Export imports.

![Workout history and activity log](images/workout-log1.png)

![Workout routes on interactive map](images/routes-map1.png)

![Road coverage on interactive map](images/coverage-map1.png)

![Searchable roads and statistics](images/road-coverage1.png)

![Manual and automated data sync](images/data-sync1.png)

## Data Security

The [data security guide](docs/data-security.md) explains how account passwords, private workouts,
GPS history and source credentials are protected, what an application administrator can access, and
which responsibilities remain with the deployment operator.

## Contributing

Contributor setup, database verification, and packaging guidance are in
[CONTRIBUTING.md](CONTRIBUTING.md). UI contributors should also follow the
[UI style guide](docs/ui-style-guide.md).

For development status, see [Development Progress](docs/development-progress.md) _(separate
document)_.

## Development Progress

| Status | Milestone | Features |
|:--:|:--:|---|
| ✅ | 1  | Working browser experience; clear unavailable screen during service interruptions; no workout features |
| ✅ | 2  | Invitation-only registration; secure sign-in and password recovery; profiles, preferences, and themes |
| ✅ | 3  | Server path imports; consistent workout summaries; responsive workout list without duplicate imports |
| ✅ | 4  | Manual and automated sync; progress, cancellation, and retry controls; warn when no new data arrives |
| ✅ | 5  | Import history; route and point downloads; safe individual workout and date-range deletions |
| ✅ | 6  | Interactive workout routes; date and workout filters; desktop and mobile map controls |
| ✅ | 7  | Visited road and trail coverage; distinct workout counts; sortable path coverage table |
| ✅ | [8](docs/development-progress.md#milestone-8-closeout) | Private iCloud setup; remote workout imports; clear prompts when access expires |
| ✅ | [9](docs/development-progress.md#milestone-9-closeout) | Stats tab: Consistency bar charts; monthly/yearly New Coverage; searchable visit details and Map actions; fast, state-preserving tab navigation and shortcuts; filter workouts by duration, distance, pace, heart rate |
| ✅ | [10](docs/development-progress.md#milestone-10-closeout) | Administrator workspace: isolated sign-in, invitations and account lifecycle; OSM region management; database PVC monitoring; banner and e-mail announcements; admin settings and Helm config viewing |
| ✅ | [11](docs/development-progress.md#milestone-11-closeout) | Full UI/UX support for iPhone and iPad-sized devices, including touch, orientation, keyboard, zoom, and accessibility |
| 🚧 | [12](docs/implementation-plan.md#milestone-12-current-location-and-manual-uploads) | Current location; manual browser uploads; per-file progress and retries; cancellation, inactivity expiry and scratch cleanup; upload/import task history; tab-specific help button |
| 🔳 | [13](docs/implementation-plan.md#milestone-13-mvp-verification-and-release-readiness) | Typical/stress and large-history benchmarks; mixed-workload responsiveness; failure recovery; functional verification and release readiness |
| 🔳 | [14](docs/implementation-plan.md#milestone-14-github-project-publication) | Public 1.0.0 release; GitHub Actions CI; GHCR images; user/admin docs on GitHub Pages; Helm repository and OCI charts with optional PostgreSQL |
| 🔳 | 15 | Production deployment; measured scaling and resource limits; least-privilege credentials; network, TLS, and security hardening; production recovery validation |

✅ &nbsp;Completed &nbsp;·&nbsp; 🚧 &nbsp;In progress &nbsp;·&nbsp; 🔳 &nbsp;Planned
