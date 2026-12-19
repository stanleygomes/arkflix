#!/usr/bin/env bash
# Installs arkflix. Run again = update.
#
#   curl -fsSL https://raw.githubusercontent.com/stanleygomes/arkflix/master/install.sh | bash
#       desktop app + CLI (Linux x86_64, Ubuntu/Debian): `arkflix` opens the app,
#       `arkflix <command>` is the CLI
#   ... | bash -s -- --cli
#       CLI only (Linux, macOS): send media to an arkflix server
#   ... | bash -s -- --server [--domain media.example.com ...]
#       CLI + arkflix-server (Docker) on this machine; the rest goes to
#       `arkflix server up`
#
# Prebuilt binaries come from the latest release (sha256 checked); without
# them it builds from source (the CLI downloads Go if needed, nothing
# system-wide).
#
# Env: ARKFLIX_BUILD=1 (always build), ARKFLIX_REF (branch/tag for source
#      builds, default master), ARKFLIX_LAUNCHER (command, default
#      ~/.local/bin/arkflix), ARKFLIX_DIR (desktop checkout, default
#      ~/.local/share/arkflix), ARKFLIX_NO_DEPS=1 (desktop: skip apt).
set -euo pipefail

repo=stanleygomes/arkflix
repo_url=https://github.com/$repo.git
ref=${ARKFLIX_REF:-master}
# ARKFLIX_CLI_BIN: the name older docs used
launcher=${ARKFLIX_LAUNCHER:-${ARKFLIX_CLI_BIN:-$HOME/.local/bin/arkflix}}
# the mark lets the three modes replace each other's command, and nothing else;
# the old one ("gerado pelo install.sh") still counts as the desktop's
mark="# arkflix launcher"
desktop_marks="gerado pelo install.sh do arkflix|$mark \(desktop\)"
go_min=1.26

die() { echo "❌ $*" >&2; exit 1; }
step() { printf '\n\033[1m▶ %s\033[0m\n' "$*"; }
sha256() { (sha256sum "$1" 2>/dev/null || shasum -a 256 "$1") | cut -d' ' -f1; }

mode=desktop
server_args=()
while (($#)); do
  case $1 in
    --cli) mode=cli ;;
    --server) mode=server ;;
    --desktop) mode=desktop ;;
    *) [[ $mode == server ]] || die "unknown option: $1 (use --cli or --server)"
       server_args+=("$1") ;;
  esac
  shift
done

# writes the command; never over a link or a file that is not arkflix's
write_launcher() { # <kind> <binary>
  if [[ -L $launcher ]] || { [[ -e $launcher ]] && ! grep -qE "$mark|$desktop_marks" "$launcher"; }; then
    echo "⚠️  $launcher exists and is not from arkflix: left as is."
    echo "   Remove it or run again with ARKFLIX_LAUNCHER=~/.local/bin/other-name"
    return 1
  fi
  mkdir -p "$(dirname "$launcher")"
  cat >"$launcher" <<LAUNCHER
#!/bin/sh
$mark ($1)
exec "$2" "\$@"
LAUNCHER
  chmod +x "$launcher"
}

has_desktop() { [[ -f $launcher && ! -L $launcher ]] && grep -qE "$desktop_marks" "$launcher" 2>/dev/null; }

# ---------------------------------------------------------------- CLI only

go_toolchain() { # prints a Go >= go_min, downloading the official one if needed
  local go cache=$1 os=$2 arch=$3 gover gosum
  go=$(command -v go || true)
  if [[ -n $go ]] && printf '%s\n%s\n' "$go_min" "$("$go" env GOVERSION | sed 's/^go//')" | sort -V -C; then
    echo "$go"
    return
  fi
  read -r gover gosum < <(curl -fsSL 'https://go.dev/dl/?mode=json' | python3 -I -c "
import json, sys
r = json.load(sys.stdin)[0]
f = next(f for f in r['files'] if f['os'] == '$os' and f['arch'] == '$arch' and f['kind'] == 'archive')
print(f['filename'], f['sha256'])")
  if [[ ! -x $cache/go/bin/go ]] || [[ $(cat "$cache/go.version" 2>/dev/null) != "$gover" ]]; then
    echo "   downloading $gover" >&2
    curl -fsSL -o "$cache/go.tgz" "https://go.dev/dl/$gover"
    [[ $(sha256 "$cache/go.tgz") == "$gosum" ]] || die "checksum mismatch for $gover"
    rm -rf "$cache/go" && tar -C "$cache" -xzf "$cache/go.tgz" && rm -f "$cache/go.tgz"
    echo "$gover" >"$cache/go.version"
  fi
  echo "$cache/go/bin/go"
}

install_cli() {
  local os arch share cache target asset base go
  case $(uname -s) in Linux) os=linux ;; Darwin) os=darwin ;; *) die "Linux or macOS only (Windows: build from source)" ;; esac
  case $(uname -m) in x86_64 | amd64) arch=amd64 ;; aarch64 | arm64) arch=arm64 ;; *) die "unsupported CPU: $(uname -m)" ;; esac
  command -v curl >/dev/null || die "curl is required"

  # the desktop app already ships this CLI (`arkflix <command>`): keep it
  if has_desktop; then
    echo "✅ the arkflix desktop app is installed and already includes the CLI ($launcher)"
    return
  fi
  if [[ -L $launcher ]] || { [[ -e $launcher ]] && ! grep -qF "$mark" "$launcher" 2>/dev/null; }; then
    die "$launcher exists and is not from arkflix: remove it or set ARKFLIX_LAUNCHER"
  fi

  share=${XDG_DATA_HOME:-$HOME/.local/share}/arkflix-cli
  cache=${XDG_CACHE_HOME:-$HOME/.cache}/arkflix-cli
  mkdir -p "$share" "$cache"
  target=$share/arkflix
  asset=arkflix-cli-$os-$arch
  if [[ -z ${ARKFLIX_BUILD:-} ]]; then
    step "CLI from the latest release"
    base=https://github.com/$repo/releases/latest/download
    if curl -fsSL -o "$cache/$asset" "$base/$asset" 2>/dev/null &&
      curl -fsSL -o "$cache/$asset.sha256" "$base/$asset.sha256" 2>/dev/null; then
      [[ $(cut -d' ' -f1 "$cache/$asset.sha256") == "$(sha256 "$cache/$asset")" ]] || die "checksum mismatch for $asset"
      install -m 755 "$cache/$asset" "$target"
    else
      echo "   no CLI binary in the latest release: building from source"
      ARKFLIX_BUILD=1
    fi
  fi
  if [[ -n ${ARKFLIX_BUILD:-} ]]; then
    step "building the CLI ($ref)"
    go=$(go_toolchain "$cache" "$os" "$arch")
    src=$(mktemp -d)
    trap 'rm -rf "${src:-}"' EXIT
    curl -fsSL "https://codeload.github.com/$repo/tar.gz/$ref" | tar -C "$src" -xz --strip-components 1
    (cd "$src/cli" && GOWORK=off CGO_ENABLED=0 GOTOOLCHAIN=local "$go" build -trimpath \
      -ldflags "-s -w -X main.version=$ref" -o "$target" ./cmd/arkflix)
  fi
  write_launcher cli "$target" || exit 1
  echo "✅ $("$launcher" --version 2>/dev/null || echo arkflix) → $launcher"
}

# ------------------------------------------------------------ CLI + server

install_server() {
  install_cli
  step "arkflix-server on this machine"
  sudo -n true 2>/dev/null || sudo -v || die "the server install needs sudo"
  # the CLI talks to this machine itself (no SSH); keeps an existing config
  local cfg
  cfg=$("$launcher" config path)
  [[ -f $cfg ]] || "$launcher" config set ssh local >/dev/null
  "$launcher" server up "${server_args[@]}"
}

# ---------------------------------------------------------- desktop + CLI

install_desktop() {
  local dir=${ARKFLIX_DIR:-$HOME/.local/share/arkflix} old app
  [[ $(uname -sm) == "Linux x86_64" ]] || die "the desktop app is Linux x86_64 only (CLI only: --cli)"
  command -v apt-get >/dev/null || die "needs Ubuntu/Debian (apt); CLI only: --cli"

  if [[ -z ${ARKFLIX_NO_DEPS:-} ]]; then
    step "base packages (sudo)"
    sudo apt-get update -qq
    sudo apt-get install -y -qq git make curl ca-certificates python3 >/dev/null
  fi

  # the app used to be arkflix-games: reuse that checkout, drop the old command
  old=$HOME/.local/share/arkflix-games
  if [[ -z ${ARKFLIX_DIR:-} && ! -d $dir/.git && -d $old/.git ]]; then
    step "moving $old to $dir"
    # the new app may have run already: WebKit creates $dir with its data
    if [[ -d $dir ]]; then
      cp -an "$dir/." "$old/"
      rm -rf "$dir"
    fi
    mv "$old" "$dir"
    git -C "$dir" remote set-url origin "$repo_url"
  fi
  if [[ -f $HOME/.local/bin/arkflix-games ]] && grep -qF "gerado pelo install.sh do arkflix" "$HOME/.local/bin/arkflix-games"; then
    rm -f "$HOME/.local/bin/arkflix-games"
  fi

  step "source in $dir"
  if [[ -d $dir/.git ]]; then
    git -C "$dir" pull -q --ff-only
  else
    # init + fetch instead of clone: works with the folder already there
    # (the app's WebKit keeps its data in it)
    mkdir -p "$dir"
    git -C "$dir" init -q -b master
    git -C "$dir" remote add origin "$repo_url" 2>/dev/null || git -C "$dir" remote set-url origin "$repo_url"
    git -C "$dir" fetch -q --depth 1 origin master:refs/remotes/origin/master
    git -C "$dir" checkout -q -f -B master origin/master
    git -C "$dir" branch -q --set-upstream-to=origin/master master
  fi
  cd "$dir"

  if [[ -z ${ARKFLIX_NO_DEPS:-} ]]; then
    step "dependencies (sudo)"
    make deps
  fi

  app=$dir/build/prefix/bin/arkflix
  # a release from before the CLI was in the app has no `arkflix emulators`
  # (it would open the window): build instead. Checked by text, not by running.
  if [[ -z ${ARKFLIX_BUILD:-} ]] &&
    bin/release-download.sh "$repo" "" build/dist/download &&
    tar -C build -xzf build/dist/download/*.tar.gz prefix/bin/arkflix &&
    grep -qa "arkflix emulators" "$app"; then
    :
  else
    step "no prebuilt app: building it"
    make desktop
  fi
  desktop_entry "$dir" "$app"

  step "emulators (Flatpak)"
  "$app" emulators

  step "command $(basename "$launcher")"
  write_launcher desktop "$app" || true

  echo
  echo "✅ installed. Open: $(basename "$launcher") (or from the app menu)"
}

# menu entry and dock icon
desktop_entry() { # <dir> <app>
  local entry=$HOME/.local/share/applications/arkflix.desktop
  install -Dm644 "$1/desktop/assets/arkflix.png" "$HOME/.local/share/icons/hicolor/512x512/apps/arkflix.png"
  mkdir -p "$(dirname "$entry")"
  printf '%s\n' '[Desktop Entry]' 'Type=Application' 'Name=arkflix' \
    'Comment=Seus jogos clássicos, filmes e séries, do jeito de um console' "Exec=$2" \
    'Icon=arkflix' 'StartupWMClass=arkflix' 'Categories=Game;' 'Terminal=false' >"$entry"
  # entry and icon from when the app was arkflix-games
  rm -f "$HOME/.local/share/applications/arkflix-games.desktop" \
    "$HOME/.local/share/icons/hicolor/512x512/apps/arkflix-games.png"
  command -v update-desktop-database >/dev/null && update-desktop-database -q "$(dirname "$entry")" || true
  command -v gtk-update-icon-cache >/dev/null && gtk-update-icon-cache -q -t "$HOME/.local/share/icons/hicolor" || true
}

case $mode in
  cli) install_cli ;;
  server) install_server ;;
  desktop) install_desktop ;;
esac

case :$PATH: in *":$(dirname "$launcher"):"*) ;; *) echo "   ($(dirname "$launcher") is not in PATH: open a new terminal)" ;; esac
[[ $mode != cli ]] || has_desktop || echo "   next: arkflix config   (asks which SSH server to use)"
