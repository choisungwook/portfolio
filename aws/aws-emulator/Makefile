EMULATOR_STATE_DIR ?= $(HOME)/.aws/emulator
export EMULATOR_STATE_DIR
export EMULATOR_UID := $(shell id -u)
export EMULATOR_GID := $(shell id -g)

.PHONY: up down

up:
	mkdir -p "$(EMULATOR_STATE_DIR)"
	docker image inspect aws-emulator >/dev/null 2>&1 || docker compose build
	docker compose up -d

down:
	docker compose down
