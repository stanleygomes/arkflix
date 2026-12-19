# arkflix, só desenvolvimento: servidor (server/), CLI (cli/), web (web/) e app
# desktop (desktop/). Instalar, subir servidor e administrar é a CLI (`arkflix help`).

SHELL := /bin/bash
.SHELLFLAGS := -eu -o pipefail -c
.DEFAULT_GOAL := help

ROOT    := $(CURDIR)
BUILD   := $(ROOT)/build
PREFIX  := $(BUILD)/prefix
DESKTOP := $(ROOT)/desktop
WEBUI   := $(DESKTOP)/webui
APP_BIN := $(PREFIX)/bin/arkflix
VERSION ?= $(shell git describe --tags --always --dirty 2>/dev/null || echo dev)


APT_DEPS := build-essential pkg-config curl unzip flatpak \
  libgtk-3-dev libwebkit2gtk-4.1-dev

.PHONY: help dev check check-infra clean web-deps web-dev web-build web-check server check-server \
        cli check-cli deps desktop-web desktop run run-desktop-web check-desktop \
        check-desktop-window release-notes release-binaries package

##@ Geral

help: ## Lista os comandos
	@awk 'BEGIN{FS=":.*##"} /^##@/{printf "\n\033[1m%s\033[0m\n",substr($$0,5)} \
	  /^[a-zA-Z0-9_%-]+:.*##/{printf "  \033[36m%-22s\033[0m %s\n",$$1,$$2}' $(MAKEFILE_LIST)



dev: server ## API local (build/dev) + web em modo dev: http://localhost:5173
	@test -d web/node_modules || $(MAKE) --no-print-directory web-deps
	@mkdir -p build/dev/midia/{Movies,Shows,musicas,jogos}
	@trap 'kill 0' EXIT INT TERM; \
	  ARKFLIX_SERVER_ADMIN_USER=admin ARKFLIX_SERVER_ADMIN_PASSWORD=admin1234 \
	  $(BUILD)/arkflix-server --addr 127.0.0.1:8097 --data build/dev/dados \
	    --movies build/dev/midia/Movies --shows build/dev/midia/Shows \
	    --music build/dev/midia/musicas --games build/dev/midia/jogos \
	    --metadata=false --cors-origin '*' & \
	  echo "API em http://127.0.0.1:8097 (admin / admin1234)"; \
	  cd web && npm run dev

check: ## Valida tudo: servidor, CLI, web e desktop
	@$(MAKE) --no-print-directory -k check-server check-cli web-check check-desktop \
	  && echo "✅ check passou" || { echo "❌ check falhou (detalhe acima)"; exit 1; }

check-infra: ## Falha se o repo público tiver pista de infra real
	@bin/sem-infra.sh

clean: ## Apaga o build
	rm -rf $(BUILD)

##@ Servidor (server/)

server: ## Compila o arkflix-server em build/arkflix-server
	cd server && CGO_ENABLED=0 go build -trimpath -o $(BUILD)/arkflix-server ./cmd/arkflix-server

check-server: ## Servidor: gofmt, vet, testes com race e clientes do desktop
	cd server && test -z "$$(gofmt -l .)" && go vet ./... && go test -race ./...
	cd desktop && go test -tags compat ./internal/compat/

##@ CLI (cli/)

cli: ## Compila a CLI sozinha (Go puro) em build/arkflix-cli
	cd cli && CGO_ENABLED=0 go build -trimpath -ldflags "-X main.version=$(VERSION)" -o $(BUILD)/arkflix-cli ./cmd/arkflix

check-cli: ## CLI: gofmt, vet, testes com race e build em Linux, macOS e Windows
	cd cli && test -z "$$(gofmt -l .)" && go vet ./... && go test -race -count=1 ./...
	cd cli && for t in linux/amd64 linux/arm64 darwin/arm64 windows/amd64; do \
	  CGO_ENABLED=0 GOOS=$${t%/*} GOARCH=$${t#*/} go build -o /dev/null ./cmd/arkflix || exit 1; done
	bash -n cli/install.sh

##@ Web (web/)

web-deps: ## Instala as dependências do web (npm ci)
	@command -v npm >/dev/null || { echo "❌ falta Node.js (npm)"; exit 1; }
	cd web && npm ci --no-fund --no-audit

web-dev: ## Web em modo dev (Vite): http://localhost:5173
	@test -d web/node_modules || $(MAKE) --no-print-directory web-deps
	cd web && npm run dev

web-build: ## Compila o web em web/dist (ARKFLIX_WEB_BASE=/app/ pro servidor)
	@test -d web/node_modules || $(MAKE) --no-print-directory web-deps
	cd web && npm run build

web-check: ## Web: tipos, testes (Vitest) e build
	@test -d web/node_modules || $(MAKE) --no-print-directory web-deps
	cd web && npm run check

##@ Desktop (desktop/)

deps: ## Pacotes do sistema pra compilar o desktop (apt, pede sudo)
	sudo apt-get install -y --no-install-recommends $(APT_DEPS) \
	  $$(command -v go >/dev/null || echo golang-go) \
	  $$(command -v npm >/dev/null || echo nodejs npm)



desktop-web: ## Compila o app web pra janela do desktop (raiz /, em desktop/webui)
	@test -d web/node_modules || $(MAKE) --no-print-directory web-deps
	cd web && ARKFLIX_WEB_BASE=/ npx vite build --outDir $(BUILD)/webui --emptyOutDir
	find $(WEBUI) -mindepth 1 ! -name .gitignore -delete
	cp -r $(BUILD)/webui/. $(WEBUI)/

desktop: desktop-web ## Compila o app desktop (Go + Wails) em build/prefix/bin/arkflix
	@pkg-config --exists webkit2gtk-4.1 || { echo "❌ falta o WebKitGTK de desenvolvimento: make deps"; exit 1; }
	cd $(DESKTOP) && CGO_ENABLED=1 go build -tags desktop,production,webkit2_41 -trimpath \
	  -ldflags "-s -w -X main.version=$(VERSION)" -o $(APP_BIN) .




run: ## Abre o app compilado (ARGS= passa pro binário, ex.: ARGS=help)
	@test -x $(APP_BIN) || { echo "❌ app não compilado: make desktop"; exit 1; }
	$(APP_BIN) $(ARGS)

run-desktop-web: desktop-web ## O mesmo app no navegador (desenvolvimento): http://127.0.0.1:8484
	cd $(DESKTOP) && go run . --web 127.0.0.1:8484

check-desktop: desktop-web ## App: Go (vet, testes, race), ponta a ponta do web no app (axe) e janela
	cd $(DESKTOP) && go vet ./... && go test -race -count=1 ./...
	cd web && npx playwright install chromium >/dev/null && npx playwright test
	@if [ -x $(APP_BIN) ]; then $(MAKE) --no-print-directory check-desktop-window; \
	  else echo "⏭️  app desktop não compilado (make desktop): teste da janela pulado"; fi

check-desktop-window: ## Abre a janela de verdade, escondida, e espera a interface
	cd $(DESKTOP) && go vet -tags desktop,production,webkit2_41 .
	rm -rf $(BUILD)/smoke && $(APP_BIN) --smoke --data $(BUILD)/smoke


##@ Release

# Instaladores: bin/package.sh (o CI gera Linux, Windows e macOS a cada release).
DIST := $(BUILD)/dist

package: desktop-web ## Empacota o app pra um sistema em build/dist (OS=linux|windows|macos)
	bin/package.sh $(or $(OS),linux) $(VERSION)


release-notes: ## Mostra a próxima versão e o changelog (a release é manual no GitHub Actions)
	@bin/release.sh

release-binaries: ## Gera Linux e Windows daqui e anexa na tag do HEAD (plano B)
	@test -z "$$(git status --porcelain)" || { echo "❌ commit/push antes"; exit 1; }
	@git fetch -q --tags origin
	@tag=$$(git describe --tags --exact-match HEAD 2>/dev/null) || { \
	  echo "❌ HEAD sem tag: dê push e espere o CI (ou é só docs/chore)"; exit 1; }
	$(MAKE) --no-print-directory desktop check
	@set -e; tag=$$(git describe --tags --exact-match HEAD); \
	bin/package.sh linux $$tag; bin/package.sh windows $$tag; \
	gh release upload $$tag $(DIST)/arkflix-$$tag-* --clobber; \
	echo "✅ pacotes anexados na $$tag"

