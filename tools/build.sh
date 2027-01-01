#!/bin/sh
# Builds every download into dist/. Needs Go, zip and tar.   tools/build.sh [only one, such as darwin-arm64]
set -e; cd "$(dirname "$0")/.."; v=$(cat VERSION); mkdir -p dist build
for t in windows-amd64 windows-arm64 darwin-arm64 darwin-amd64 linux-amd64 linux-arm64 freebsd-amd64; do
  [ -z "$1" ] || [ "$1" = "$t" ] || continue; os=${t%-*} arch=${t#*-}; d="build/$t"; rm -rf "$d"; mkdir -p "$d"; x=""; w=""; [ $os = windows ] && x=.exe w="-H windowsgui"
  CGO_ENABLED=0 GOOS=$os GOARCH=$arch go build -trimpath -ldflags "-s -w $w -X main.version=$v" -o "$d/edx-chat$x" ./cmd/edx-chat
  case $os in
    darwin) a="$d/EDX Chat.app/Contents"; mkdir -p "$a/MacOS" "$a/Resources"; mv "$d/edx-chat" "$a/MacOS/"; sed "s/VERSION/$v/g" packaging/Info.plist > "$a/Info.plist"; cp packaging/icon.icns "$a/Resources/"; (cd "$d" && rm -f "../../dist/EDX-Chat-$v-mac-$arch.zip" && zip -qry "../../dist/EDX-Chat-$v-mac-$arch.zip" "EDX Chat.app");;
    windows) (cd "$d" && mv edx-chat.exe "EDX Chat.exe" && rm -f "../../dist/EDX-Chat-$v-windows-$arch.zip" && zip -q "../../dist/EDX-Chat-$v-windows-$arch.zip" "EDX Chat.exe");;
    *) cp packaging/edx-chat.desktop packaging/install.sh web/icon.svg "$d/"; tar -czf "dist/EDX-Chat-$v-$os-$arch.tar.gz" -C "$d" edx-chat edx-chat.desktop install.sh icon.svg;;
  esac; echo "$t"
done
