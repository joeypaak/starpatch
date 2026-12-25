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

test:
	wails3 task test

lint:
	wails3 task lint

build:
	wails3 task build

app:
	wails3 task package

dmg:
	wails3 task darwin:package:dmg
