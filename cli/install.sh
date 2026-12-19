#!/usr/bin/env bash
# Installs the arkflix CLI (no desktop app):
#   curl -fsSL https://raw.githubusercontent.com/stanleygomes/arkflix/master/cli/install.sh | bash
# On a server, also installs and starts arkflix-server (Docker):
#   curl -fsSL .../cli/install.sh | bash -s -- --server [--domain media.example.com ...]
#
# Takes the binary from the latest release; with no release binary, builds it
# from source (downloads Go if needed, nothing system-wide). Run again = update.
#
# Env: ARKFLIX_CLI_BIN (default ~/.local/bin/arkflix), ARKFLIX_REF (branch/tag
# for the source build, default master), ARKFLIX_BUILD=1 (always build).
set -euo pipefail

repo=stanleygomes/arkflix
ref=${ARKFLIX_REF:-master}
bin=${ARKFLIX_CLI_BIN:-$HOME/.local/bin/arkflix}
share=${XDG_DATA_HOME:-$HOME/.local/share}/arkflix-cli
cache=${XDG_CACHE_HOME:-$HOME/.cache}/arkflix-cli
go_min=1.26
mark="# arkflix launcher"

die() { echo "❌ $*" >&2; exit 1; }
step() { printf '\n\033[1m▶ %s\033[0m\n' "$*"; }

server=0
server_args=()
while (($#)); do
  case $1 in
    --server) server=1 ;;
    *) server_args+=("$1") ;;
  esac
  shift
done

case $(uname -s) in Linux) os=linux ;; Darwin) os=darwin ;; *) die "Linux or macOS only (Windows: build from source)" ;; esac
case $(uname -m) in x86_64 | amd64) arch=amd64 ;; aarch64 | arm64) arch=arm64 ;; *) die "unsupported CPU: $(uname -m)" ;; esac
command -v curl >/dev/null || die "curl is required"

# The desktop app already ships this CLI (`arkflix <command>`): keep it.
if [[ -f $bin && ! -L $bin ]] && grep -qE "gerado pelo install.sh do arkflix|$mark \(desktop\)" "$bin" 2>/dev/null; then
  echo "✅ the arkflix desktop app is installed and already includes the CLI ($bin)"
  [[ $server == 1 ]] || exit 0
else
  if [[ -L $bin ]] || { [[ -e $bin ]] && ! grep -qF "$mark" "$bin" 2>/dev/null; }; then
    die "$bin exists and is not from arkflix: remove it or set ARKFLIX_CLI_BIN"
  fi

  mkdir -p "$share" "$cache" "$(dirname "$bin")"
  target=$share/arkflix
  asset=arkflix-cli-$os-$arch
  got=""
  if [[ -z ${ARKFLIX_BUILD:-} ]]; then
    step "CLI from the latest release"
    base=https://github.com/$repo/releases/latest/download
    if curl -fsSL -o "$cache/$asset" "$base/$asset" 2>/dev/null &&
      curl -fsSL -o "$cache/$asset.sha256" "$base/$asset.sha256" 2>/dev/null; then
      want=$(cut -d' ' -f1 "$cache/$asset.sha256")
      have=$( (sha256sum "$cache/$asset" 2>/dev/null || shasum -a 256 "$cache/$asset") | cut -d' ' -f1)
      [[ $want == "$have" ]] || die "checksum mismatch for $asset"
      install -m 755 "$cache/$asset" "$target"
      got=release
    else
      echo "   no CLI binary in the latest release: building from source"
    fi
  fi

  if [[ -z $got ]]; then
    step "building the CLI ($ref)"
    go=$(command -v go || true)
    if [[ -z $go ]] || ! printf '%s\n%s\n' "$go_min" "$("$go" env GOVERSION | sed 's/^go//')" | sort -V -C; then
      # official toolchain in the cache, checked against go.dev's sha256
      read -r gover gosum < <(curl -fsSL 'https://go.dev/dl/?mode=json' | python3 -I -c "
import json, sys
r = json.load(sys.stdin)[0]
f = next(f for f in r['files'] if f['os'] == '$os' and f['arch'] == '$arch' and f['kind'] == 'archive')
print(f['filename'], f['sha256'])")
      if [[ ! -x $cache/go/bin/go ]] || [[ $(cat "$cache/go.version" 2>/dev/null) != "$gover" ]]; then
        echo "   downloading $gover"
        curl -fsSL -o "$cache/go.tgz" "https://go.dev/dl/$gover"
        have=$( (sha256sum "$cache/go.tgz" 2>/dev/null || shasum -a 256 "$cache/go.tgz") | cut -d' ' -f1)
        [[ $have == "$gosum" ]] || die "checksum mismatch for $gover"
        rm -rf "$cache/go" && tar -C "$cache" -xzf "$cache/go.tgz" && rm -f "$cache/go.tgz"
        echo "$gover" >"$cache/go.version"
      fi
      go=$cache/go/bin/go
    fi
    src=$(mktemp -d)
    trap 'rm -rf "$src"' EXIT
    curl -fsSL "https://codeload.github.com/$repo/tar.gz/$ref" | tar -C "$src" -xz --strip-components 1
    (cd "$src/cli" && GOWORK=off CGO_ENABLED=0 GOTOOLCHAIN=local "$go" build -trimpath \
      -ldflags "-s -w -X main.version=$ref" -o "$target" ./cmd/arkflix)
  fi

  # launcher script (not a symlink): the mark lets the desktop installer and
  # this one replace each other, and nothing else
  cat >"$bin" <<LAUNCHER
#!/bin/sh
$mark (cli)
exec "$target" "\$@"
LAUNCHER
  chmod +x "$bin"
  echo "✅ $("$bin" --version 2>/dev/null || echo arkflix) → $bin"
fi

if [[ $server == 1 ]]; then
  step "arkflix-server on this machine"
  sudo -n true 2>/dev/null || sudo -v || die "the server install needs sudo"
  # the CLI talks to this machine itself (no SSH); keeps an existing config
  cfg=$("$bin" config path)
  [[ -f $cfg ]] || "$bin" config set ssh local >/dev/null
  "$bin" server up "${server_args[@]}"
fi

case :$PATH: in *":$(dirname "$bin"):"*) ;; *) echo "   ($(dirname "$bin") is not in PATH: open a new terminal)" ;; esac
[[ $server == 1 ]] || echo "   next: arkflix config   (asks which SSH server to use)"
