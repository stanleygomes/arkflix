# arkflix: servidor de mídia (server/), web (web/) e app desktop (desktop/).
# `make help` lista tudo, agrupado. O desktop abre os jogos nos Flatpaks do
# RetroArch, PPSSPP e PCSX2 (vêm prontos do Flathub).

SHELL := /bin/bash
.SHELLFLAGS := -eu -o pipefail -c
.DEFAULT_GOAL := help

ROOT    := $(CURDIR)
BUILD   := $(ROOT)/build
PREFIX  := $(BUILD)/prefix
DESKTOP := $(ROOT)/desktop
UI      := $(DESKTOP)/ui
WEBUI   := $(DESKTOP)/webui
APP_BIN := $(PREFIX)/bin/arkflix
VERSION ?= $(shell git describe --tags --always --dirty 2>/dev/null || echo dev)

# Emuladores (Flathub) e os cores que o catálogo do app usa
FLATPAKS  := org.libretro.RetroArch org.ppsspp.PPSSPP net.pcsx2.PCSX2
CORE_LIST := mesen snes9x gambatte genesis_plus_gx mupen64plus_next mednafen_psx \
             fbneo melondsds pcsx_rearmed
RA_CORES  := $(HOME)/.var/app/org.libretro.RetroArch/config/retroarch/cores
BUILDBOT  := https://buildbot.libretro.com/nightly/linux/x86_64/latest

APT_DEPS := build-essential pkg-config curl unzip flatpak \
  libgtk-3-dev libwebkit2gtk-4.1-dev

.PHONY: help up down dev check check-infra clean web-deps web-dev web-build web-check server check-server deps emulators desktop-deps \
        desktop-ui desktop-web desktop desktop-entry run run-desktop-web check-desktop \
        check-desktop-window check-emulators release-notes release-binaries \
        release-install package

##@ Geral

help: ## Lista os comandos
	@awk 'BEGIN{FS=":.*##"} /^##@/{printf "\n\033[1m%s\033[0m\n",substr($$0,5)} \
	  /^[a-zA-Z0-9_%-]+:.*##/{printf "  \033[36m%-22s\033[0m %s\n",$$1,$$2}' $(MAKEFILE_LIST)

up: ## Sobe API + web (Docker Compose de exemplo)
	@mkdir -p dados midia
	ARKFLIX_UID=$$(id -u) ARKFLIX_GID=$$(id -g) docker compose -f compose.example.yml up --build -d
	@echo "✅ no ar: http://localhost:8097/app/"

down: ## Derruba o que o `make up` subiu
	ARKFLIX_SERVER_ADMIN_PASSWORD=- docker compose -f compose.example.yml down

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

check: ## Valida tudo: servidor, web, desktop e emuladores
	@$(MAKE) --no-print-directory -k check-server web-check check-desktop check-emulators \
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

emulators: ## RetroArch, PPSSPP e PCSX2 do Flathub + os 8 cores (sem sudo)
	@command -v flatpak >/dev/null || { echo "❌ falta o Flatpak: make deps"; exit 1; }
	flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo
	@for id in $(FLATPAKS); do \
	  flatpak info --show-ref $$id >/dev/null 2>&1 && echo "ok $$id" || \
	    flatpak install --user -y --noninteractive flathub $$id; done
	# o PCSX2 do Flathub não enxerga a home: libera leitura pros jogos de PS2
	flatpak override --user --filesystem=host:ro net.pcsx2.PCSX2
	@mkdir -p $(RA_CORES)
	@for c in $(CORE_LIST); do \
	  f=$(RA_CORES)/$${c}_libretro.so; \
	  if [ -f $$f ]; then echo "ok core $$c"; continue; fi; \
	  echo "baixando core $$c"; tmp=$$(mktemp); \
	  curl -fsSL $(BUILDBOT)/$${c}_libretro.so.zip -o $$tmp; \
	  unzip -qo $$tmp -d $(RA_CORES); rm -f $$tmp; done
	@echo "✅ emuladores prontos"


desktop-deps: ## Dependências da interface (npm; Node 20+ e Go 1.26+)
	@command -v npm >/dev/null || { echo "❌ falta Node.js (npm) pra compilar a interface"; exit 1; }
	@command -v go >/dev/null || { echo "❌ falta Go pra compilar o app"; exit 1; }
	cd $(UI) && npm ci --no-fund --no-audit

desktop-ui: ## Compila a interface (Svelte + TypeScript) em desktop/ui/dist
	@test -d $(UI)/node_modules || $(MAKE) --no-print-directory desktop-deps
	cd $(UI) && npm run build

desktop-web: ## Compila o app web pra janela do desktop (raiz /, em desktop/webui)
	@test -d web/node_modules || $(MAKE) --no-print-directory web-deps
	cd web && ARKFLIX_WEB_BASE=/ npx vite build --outDir $(BUILD)/webui --emptyOutDir
	find $(WEBUI) -mindepth 1 ! -name .gitignore -delete
	cp -r $(BUILD)/webui/. $(WEBUI)/

desktop: desktop-web ## Compila o app desktop (Go + Wails) em build/prefix/bin/arkflix
	@pkg-config --exists webkit2gtk-4.1 || { echo "❌ falta o WebKitGTK de desenvolvimento: make deps"; exit 1; }
	cd $(DESKTOP) && CGO_ENABLED=1 go build -tags desktop,production,webkit2_41 -trimpath \
	  -ldflags "-s -w -X main.version=$(VERSION)" -o $(APP_BIN) .
	@$(MAKE) --no-print-directory desktop-entry

DESKTOP_FILE := $(HOME)/.local/share/applications/arkflix.desktop
ICON_FILE    := $(HOME)/.local/share/icons/hicolor/512x512/apps/arkflix.png

desktop-entry: ## Põe o app no menu e o ícone na doca (Linux)
	@install -Dm644 $(DESKTOP)/assets/arkflix.png $(ICON_FILE)
	@mkdir -p $(dir $(DESKTOP_FILE))
	@printf '%s\n' '[Desktop Entry]' 'Type=Application' 'Name=arkflix' \
	  'Comment=Seus jogos clássicos, filmes e séries, do jeito de um console' 'Exec=$(APP_BIN)' \
	  'Icon=arkflix' 'StartupWMClass=arkflix' 'Categories=Game;' 'Terminal=false' >$(DESKTOP_FILE)
	@# atalho e ícone de quando o app se chamava arkflix-games
	@rm -f $(HOME)/.local/share/applications/arkflix-games.desktop $(HOME)/.local/share/icons/hicolor/512x512/apps/arkflix-games.png
	@command -v update-desktop-database >/dev/null && update-desktop-database -q $(dir $(DESKTOP_FILE)) || true
	@command -v gtk-update-icon-cache >/dev/null && gtk-update-icon-cache -q -t $(HOME)/.local/share/icons/hicolor || true


run: ## Abre o app desktop
	@test -x $(APP_BIN) || { echo "❌ app não compilado: make desktop"; exit 1; }
	$(APP_BIN) $(ARGS)

run-desktop-web: desktop-ui ## O mesmo app no navegador (desenvolvimento): http://127.0.0.1:8484
	cd $(DESKTOP) && go run . --web 127.0.0.1:8484

check-desktop: desktop-ui desktop-web ## App: Go (vet, testes, race), tipos, unitários, ponta a ponta e janela
	cd $(DESKTOP) && go vet ./... && go test -race -count=1 ./...
	cd $(UI) && npx playwright install chromium >/dev/null
	cd $(UI) && npm run check && npm test && npx playwright test
	@if [ -x $(APP_BIN) ]; then $(MAKE) --no-print-directory check-desktop-window; \
	  else echo "⏭️  app desktop não compilado (make desktop): teste da janela pulado"; fi

check-desktop-window: ## Abre a janela de verdade, escondida, e espera a interface
	cd $(DESKTOP) && go vet -tags desktop,production,webkit2_41 .
	rm -rf $(BUILD)/smoke && $(APP_BIN) --smoke --data $(BUILD)/smoke

check-emulators: ## Os 3 Flatpaks e os 8 cores estão instalados
	@ok=1; for id in $(FLATPAKS); do \
	  if flatpak info --show-ref $$id >/dev/null 2>&1; then echo "ok $$id"; \
	  else echo "❌ falta $$id (make emulators)"; ok=0; fi; done; \
	for c in $(CORE_LIST); do \
	  if [ -f $(RA_CORES)/$${c}_libretro.so ]; then echo "ok core $$c"; \
	  else echo "❌ falta o core $$c (make emulators)"; ok=0; fi; done; \
	[ $$ok = 1 ]

##@ Release

# Instaladores: bin/package.sh (o CI gera Linux, Windows e macOS a cada release).
DIST := $(BUILD)/dist
GH_REPO ?= stanleygomes/arkflix
RELEASE ?=
RELEASE_FILES := prefix/bin/arkflix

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

release-install: ## Baixa o app do último release que tiver (RELEASE=vX fixa)
	@bin/release-download.sh "$(GH_REPO)" "$(RELEASE)" "$(DIST)/download"
	tar -C $(BUILD) -xzf $(DIST)/download/*.tar.gz $(RELEASE_FILES)
	@$(MAKE) --no-print-directory desktop-entry
	@echo "✅ pronto: make run"
