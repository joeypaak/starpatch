.PHONY: install dev test lint build

VITE_PORT ?= 5173
VITE_URL := http://127.0.0.1:$(VITE_PORT)

install:
	uv sync --directory backend
	npm --prefix frontend install

dev:
	@set -e; \
	npm --prefix frontend run dev -- --port $(VITE_PORT) --strictPort & \
	VITE_PID=$$!; \
	trap 'kill $$VITE_PID 2>/dev/null || true' EXIT INT TERM; \
	for i in $$(seq 1 50); do \
		curl -s $(VITE_URL) >/dev/null 2>&1 && break; \
		sleep 0.2; \
	done; \
	STARPATCH_DEV_URL=$(VITE_URL) uv run --directory backend starpatch

test:
	uv run --directory backend pytest
	npm --prefix frontend test

lint:
	uv run --directory backend ruff check .
	uv run --directory backend ruff format --check .
	npm --prefix frontend run typecheck

build:
	npm --prefix frontend run build

.PHONY: tauri-dev tauri-build tauri-test
tauri-dev:
	frontend/node_modules/.bin/tauri dev

tauri-build:
	frontend/node_modules/.bin/tauri build --no-bundle

tauri-test:
	cargo test --manifest-path src-tauri/Cargo.toml
