.PHONY: install dev test lint build dmg

TAURI := frontend/node_modules/.bin/tauri
MANIFEST := src-tauri/Cargo.toml

install:
	npm --prefix frontend ci
	cargo fetch --locked --manifest-path $(MANIFEST)

dev:
	$(TAURI) dev

test:
	cargo test --locked --manifest-path $(MANIFEST)
	npm --prefix frontend test

lint:
	cargo fmt --manifest-path $(MANIFEST) -- --check
	cargo clippy --locked --manifest-path $(MANIFEST) --all-targets -- -D warnings
	npm --prefix frontend run typecheck

build:
	$(TAURI) build --no-bundle

dmg:
	$(TAURI) build --bundles app,dmg
