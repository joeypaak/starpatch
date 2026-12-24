.PHONY: install bindings dev test lint build app dmg

# wails3 runs the tasks in Taskfile.yml and build/. `go install` puts it in a
# folder that the shell doesn't always look in.
WAILS_VERSION := v3.1.0
export PATH := $(PATH):$(shell go env GOPATH)/bin

install:
	go install github.com/wailsapp/wails/v3/cmd/wails3@$(WAILS_VERSION)
	go mod download
	npm --prefix frontend ci

bindings:
	wails3 task common:generate:bindings

dev:
	wails3 task dev

test: bindings
	go test ./...
	npm --prefix frontend test

lint: bindings
	@test -z "$$(gofmt -l main.go internal)" || { gofmt -d main.go internal; exit 1; }
	go mod tidy -diff
	go vet ./...
	npm --prefix frontend run typecheck

build:
	wails3 task build

app:
	wails3 task package

dmg:
	wails3 task darwin:package:dmg
