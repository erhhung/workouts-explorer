.PHONY: all generate check-generated check-ui-artifacts check-version check-dev-postgres \
				fmt format format-check format-docs format-docs-check vet test test-ui build helm verify images publish-dev-images osm-update \
				migration-test coverage-worker-test vcluster-test compose-up compose-down ui-visual-check

SHORT_SHA ?= $(shell git rev-parse HEAD | cut -c1-8)
APP_VERSION := $(shell tr -d '\n' < VERSION)

all: verify

generate:
	@go generate ./api

check-generated:
	@./scripts/check-generated.sh

check-ui-artifacts:
	@./scripts/check-ui-artifacts.sh

check-version:
	@./scripts/check-version.sh

check-dev-postgres:
	@./scripts/check-dev-postgres.sh

fmt: format-check

format:
	@gofmt -w api internal worker tests
	@npm --prefix ui run format
	@$(MAKE) --no-print-directory format-docs

format-check:
	@test -z "$$(gofmt -l api internal worker tests)"
	@npm --prefix ui run format:check
	@$(MAKE) --no-print-directory format-docs-check

format-docs:
	@node scripts/format-markdown.mjs --write
	@node scripts/check-public-docs.mjs

format-docs-check:
	@node scripts/format-markdown.mjs --check
	@node scripts/check-public-docs.mjs

vet:
	@go vet ./...

test:
	@go test ./...

test-ui:
	@npm --prefix ui test

ui-visual-check:
	@node ui/scripts/visual-check.mjs $(UI_VISUAL_ARGS)

build:
	@go build \
		./api/cmd/api \
		./api/cmd/migrate \
		./api/cmd/bootstrap-admin \
		./api/cmd/provision-roles \
		./worker/cmd/worker \
		./worker/cmd/coverage-worker \
		./worker/cmd/osm-migrate \
		./worker/cmd/osm-catalog \
		./worker/cmd/osm-update \
		./worker/cmd/osm-identity-eval \
		./worker/cmd/timezone-import \
		./worker/cmd/timezone-backfill \
		./worker/cmd/coverage-evaluate
	@npm --prefix ui run build

helm:
	@./scripts/check-helm.sh

verify: check-generated check-ui-artifacts check-version check-dev-postgres fmt vet test test-ui build helm

images:
	@./scripts/prune-workouts-images.sh

	@buildah build --file api/Dockerfile \
		--tag workouts-api:$(SHORT_SHA) \
		--tag workouts-api:$(APP_VERSION) .
	@buildah build --file ui/Dockerfile \
		--tag workouts-ui:$(SHORT_SHA) \
		--tag workouts-ui:$(APP_VERSION) .
	@buildah build --file worker/Dockerfile \
		--tag workouts-worker:$(SHORT_SHA) \
		--tag workouts-worker:$(APP_VERSION) .
	@buildah build --file worker/osm-update.Dockerfile \
		--tag workouts-osm:$(SHORT_SHA) \
		--tag workouts-osm:$(APP_VERSION) .

publish-dev-images:
	@./scripts/publish-dev-images.sh
	@./scripts/check-ui-artifacts.sh

osm-update:
	@./scripts/osm-update-operator.sh

migration-test:
	@./scripts/test-migrations.sh

coverage-worker-test:
	@bash scripts/test-coverage-worker.sh

vcluster-test:
	@./scripts/test-vcluster.sh

compose-up:
	@docker compose up -d --wait postgres

compose-down:
	@docker compose down -v
