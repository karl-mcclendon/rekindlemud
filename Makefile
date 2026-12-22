ifneq ($(wildcard .local/rust/bin/cargo),)
export PATH := $(CURDIR)/.local/rust/bin:$(PATH)
CARGO := .local/rust/bin/cargo
endif
CARGO ?= cargo
export CARGO_HOME ?= $(CURDIR)/.local/cargo
export UV_CACHE_DIR ?= $(CURDIR)/.local/uv
export npm_config_cache ?= $(CURDIR)/.local/npm

.PHONY: play editor playtest bootstrap build server web check test test-web network multiplayer staff sandbox browser qa deploy

play: build
	target/debug/rekindlemud

editor: node_modules/.package-lock.json playtest
	npm run editor

playtest:
	$(CARGO) build --locked --example playtest

bootstrap: node_modules/.package-lock.json
	$(CARGO) fetch --locked

node_modules/.package-lock.json: package.json package-lock.json
	npm ci --no-audit --no-fund

build: web server

web: node_modules/.package-lock.json
	npm run build

server:
	$(CARGO) build --locked

check:
	$(CARGO) fmt --check
	$(CARGO) clippy --locked --all-targets -- -D warnings
	$(CARGO) test --locked --all-targets

test: web check test-web

test-web: node_modules/.package-lock.json
	npm test

network: multiplayer staff sandbox

multiplayer: server
	uv run tests/network.py

staff: server
	uv run tests/staff.py

sandbox: server
	REKINDLEMUD_FAST_SANDBOX=1 uv run tests/sandbox.py

deploy:
	@deploy/update.sh

browser: build playtest
	uv run tests/browser.py
	uv run tests/sandbox_browser.py

qa: test network browser

dist/index.html:
	$(MAKE) web

.PHONY: bots bots-qa
bots: export BOT_SCENARIO = $(SCENARIO)
bots: export BOT_MODE = $(MODE)
bots: export BOT_PLAYERS = $(PLAYERS)
bots: export BOT_SECONDS = $(DURATION)
bots: export BOT_SEED = $(SEED)
bots: export BOT_BASELINE = $(BASELINE)
bots: export BOT_SAVE = $(SAVE_BASELINE)
bots: dist/index.html
	$(CARGO) test --locked --release --bin rekindlemud game::bots::run -- --exact --ignored --nocapture

bots-qa: dist/index.html
	CARGO="$(CARGO)" uv run tests/bots.py
