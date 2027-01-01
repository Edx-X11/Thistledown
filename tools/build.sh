#!/bin/sh
# Builds every download into dist/. Needs Go, zip and tar.   tools/build.sh [only one, such as darwin-arm64]
set -e; cd "$(dirname "$0")/.."; v=$(cat VERSION); mkdir -p dist build
for t in windows-amd64 windows-arm64 darwin-arm64 darwin-amd64 linux-amd64 linux-arm64 freebsd-amd64; do
  [ -z "$1" ] || [ "$1" = "$t" ] || continue; os=${t%-*} arch=${t#*-}; d="build/$t"; rm -rf "$d"; mkdir -p "$d"; x=""; w=""; [ $os = windows ] && x=.exe w="-H windowsgui"
  CGO_ENABLED=0 GOOS=$os GOARCH=$arch go build -trimpath -ldflags "-s -w $w -X main.version=$v" -o "$d/thistledown$x" ./cmd/thistledown
  case $os in
    darwin) a="$d/Thistledown.app/Contents"; mkdir -p "$a/MacOS" "$a/Resources"; mv "$d/thistledown" "$a/MacOS/"; sed "s/VERSION/$v/g" packaging/Info.plist > "$a/Info.plist"; cp packaging/icon.icns "$a/Resources/"; (cd "$d" && rm -f "../../dist/Thistledown-$v-mac-$arch.zip" && zip -qry "../../dist/Thistledown-$v-mac-$arch.zip" "Thistledown.app");;
    windows) (cd "$d" && mv thistledown.exe "Thistledown.exe" && rm -f "../../dist/Thistledown-$v-windows-$arch.zip" && zip -q "../../dist/Thistledown-$v-windows-$arch.zip" "Thistledown.exe");;
    *) cp packaging/thistledown.desktop packaging/install.sh web/icon.svg "$d/"; tar -czf "dist/Thistledown-$v-$os-$arch.tar.gz" -C "$d" thistledown thistledown.desktop install.sh icon.svg;;
  esac; echo "$t"
done
