#!/usr/bin/env bash
# Empacota o app pra um sistema, em build/dist (o CI anexa na release).
# Uso: bin/package.sh linux|windows|macos <versão>
# Cada arquivo sai também sem a versão no nome (arkflix-linux-x86_64.tar.gz),
# pro link fixo .../releases/latest/download/<nome>.
#   linux:   arkflix-<v>-linux-x86_64.tar.gz (o que o install.sh baixa)
#   windows: arkflix-<v>-windows-x86_64-setup.exe (NSIS) e .zip portátil
#   macos:   arkflix-<v>-macos-universal.dmg (Intel + Apple Silicon)
# E os nomes de antes (arkflix-games-*): o updater das instalações antigas
# procura esses, no layout delas (ver legacy).
# O app web da janela (desktop/webui) precisa estar compilado antes (make desktop-web).
set -euo pipefail
target=${1:?linux|windows|macos} version=${2:?versão}
root=$(cd "$(dirname "$0")/.." && pwd)
app=$root/desktop dist=$root/build/dist work=$root/build/package/$target
rm -rf "$work" && mkdir -p "$work" "$dist"
[[ -f $app/webui/index.html ]] || { echo "❌ app web não compilado: make desktop-web" >&2; exit 1; }
ldflags="-s -w -X main.version=$version"
name=arkflix-$version

# sha256sum no Linux, shasum no macOS (mesmo formato de saída)
sha() {
  if command -v sha256sum >/dev/null; then (cd "$dist" && sha256sum "$1" >"$1.sha256")
  else (cd "$dist" && shasum -a 256 "$1" >"$1.sha256"); fi
}

# checksum do arquivo e uma cópia com nome sem versão: o GitHub entrega essa
# em .../releases/latest/download/<nome>, link fixo pro site e pro README
checksum() {
  local stable=${1/-$version/}
  sha "$1"
  cp "$dist/$1" "$dist/$stable"
  sha "$stable"
}

# Instalações de quando o app se chamava arkflix-games atualizam sozinhas
# procurando arkflix-games-<sistema> na release (o GitHub redireciona o repo
# renomeado). Mesmo app, com o nome que elas esperam. Dá pra tirar quando
# ninguém mais estiver numa versão anterior ao arkflix.
legacy() {
  cp "$dist/$1" "$dist/$2"
  sha "$2"
}

case $target in
linux)
  mkdir -p "$work/prefix/bin"
  (cd "$app" && CGO_ENABLED=1 go build -tags desktop,production,webkit2_41 -trimpath \
    -ldflags "$ldflags" -o "$work/prefix/bin/arkflix" .)
  tar -C "$work" -czf "$dist/$name-linux-x86_64.tar.gz" prefix/bin/arkflix
  checksum "$name-linux-x86_64.tar.gz"
  # o antigo troca o próprio binário (prefix/bin/arkflix-games) e o atalho
  # dele continua abrindo; o arkflix vai junto pro install.sh novo
  cp "$work/prefix/bin/arkflix" "$work/prefix/bin/arkflix-games"
  tar -C "$work" -czf "$dist/arkflix-games-linux-x86_64.tar.gz" prefix/bin/arkflix prefix/bin/arkflix-games
  sha arkflix-games-linux-x86_64.tar.gz
  ;;
windows)
  (cd "$app" && GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -tags desktop,production -trimpath \
    -ldflags "$ldflags -H windowsgui" -o "$work/arkflix.exe" .)
  (cd "$work" && zip -q -9 "$dist/$name-windows-x86_64.zip" arkflix.exe)
  checksum "$name-windows-x86_64.zip"
  if command -v makensis >/dev/null; then
    makensis -V2 -DVERSION="$(sed -E "s/^v//; s/-.*//" <<<"$version")" -DSRC="$work" -DOUT="$dist/$name-windows-x86_64-setup.exe" \
      "$root/packaging/windows/installer.nsi"
    checksum "$name-windows-x86_64-setup.exe"
    # o setup novo tira a instalação antiga (installer.nsi)
    legacy "$name-windows-x86_64-setup.exe" arkflix-games-windows-x86_64-setup.exe
  else
    echo "⏭️  sem makensis: só o .zip (o CI gera o instalador)"
  fi
  ;;
macos)
  bundle=$work/arkflix.app
  mkdir -p "$bundle/Contents/MacOS" "$bundle/Contents/Resources"
  for arch in arm64 amd64; do
    cc=clang; [[ $arch == amd64 ]] && cc="clang -arch x86_64"
    # o Wails usa UTType (UniformTypeIdentifiers): o CLI dele liga esse framework, aqui é à mão
    (cd "$app" && GOOS=darwin GOARCH=$arch CGO_ENABLED=1 CC="$cc" MACOSX_DEPLOYMENT_TARGET=11.0 \
      CGO_LDFLAGS="-framework UniformTypeIdentifiers" go build -tags desktop,production -trimpath \
      -ldflags "$ldflags" -o "$work/arkflix-$arch" .)
  done
  lipo -create -output "$bundle/Contents/MacOS/arkflix" "$work/arkflix-arm64" "$work/arkflix-amd64"
  cp "$root/packaging/macos/arkflix.icns" "$bundle/Contents/Resources/arkflix.icns"
  sed "s/@VERSION@/${version#v}/g" "$root/packaging/macos/Info.plist" >"$bundle/Contents/Info.plist"
  ln -s /Applications "$work/Applications"
  rm -f "$work"/arkflix-arm64 "$work"/arkflix-amd64
  hdiutil create -quiet -volname "arkflix" -srcfolder "$work" -ov -format UDZO "$dist/$name-macos-universal.dmg"
  checksum "$name-macos-universal.dmg"
  # o updater antigo copia "arkflix-games.app" de dentro do .dmg
  old=$work-legacy
  rm -rf "$old" && mkdir -p "$old"
  cp -R "$bundle" "$old/arkflix-games.app"
  ln -s /Applications "$old/Applications"
  hdiutil create -quiet -volname "arkflix" -srcfolder "$old" -ov -format UDZO "$dist/arkflix-games-macos-universal.dmg"
  sha arkflix-games-macos-universal.dmg
  ;;
*)
  echo "sistema desconhecido: $target" >&2
  exit 1
  ;;
esac
ls -1 "$dist" | sed 's/^/📦 /'
