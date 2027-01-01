#!/bin/sh
# Builds the engine for Android phones. Needs the NDK (ANDROID_NDK_HOME or inside ANDROID_HOME).
set -eu
cd "$(dirname "$0")/.."; ndk="${ANDROID_NDK_HOME:-${ANDROID_NDK_LATEST_HOME:-$(ls -d "$ANDROID_HOME"/ndk/* | sort -V | tail -1)}}"; host=$(ls "$ndk/toolchains/llvm/prebuilt" | head -1); v="$(cat VERSION)"
one() { # Android's name, Go's name, compiler
  CGO_ENABLED=1 GOOS=android GOARCH=$2 GOARM=7 CC="$ndk/toolchains/llvm/prebuilt/$host/bin/$3" CGO_LDFLAGS="-Wl,-z,max-page-size=16384" go build -buildmode=c-shared -trimpath \
    -ldflags "-s -w -X main.version=$v" -o "android/app/src/main/jniLibs/$1/libtd.so" ./cmd/mobile
  rm -f "android/app/src/main/jniLibs/$1/libtd.h"
}
one arm64-v8a arm64 aarch64-linux-android26-clang; one armeabi-v7a arm armv7a-linux-androideabi26-clang; one x86_64 amd64 x86_64-linux-android26-clang
