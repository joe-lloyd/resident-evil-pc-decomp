#!/usr/bin/env bash
# build_deps.sh - build the macOS game's two dependencies from pinned upstream
# sources into a private prefix. Nothing is installed system-wide.
#
#   SDL2 2.32.10   shared library  (window, GL context, input, audio)
#   FFmpeg 9.0.3   static, LGPL, decoders for the movies only
#
# Usage (from the repository root):
#   bash tools/macos/build_deps.sh [arm64|x86_64]      default: arm64
#
# Output: build/macos-deps/<arch>/{include,lib}. Downloads are cached in
# build/macos-deps/src and checked against the SHA-256 values below before
# anything is unpacked. Cross-building arm64 on an Intel Mac works: both
# projects are driven with the SDK's clang and -arch.
set -euo pipefail

ARCH="${1:-arm64}"
case "$ARCH" in arm64|x86_64) ;; *) echo "arch must be arm64 or x86_64" >&2; exit 64;; esac

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DEPS="$ROOT/build/macos-deps"
SRC="$DEPS/src"
PREFIX="$DEPS/$ARCH"
WORK="$DEPS/work-$ARCH"
MIN_MACOS="11.0"
JOBS="$(sysctl -n hw.ncpu)"

SDL_VER="2.32.10"
SDL_TGZ="SDL2-$SDL_VER.tar.gz"
SDL_URL="https://github.com/libsdl-org/SDL/releases/download/release-$SDL_VER/$SDL_TGZ"
SDL_SHA="5f5993c530f084535c65a6879e9b26ad441169b3e25d789d83287040a9ca5165"

FF_VER="9.0.3"
FF_TXZ="ffmpeg-$FF_VER.tar.xz"
FF_URL="https://ffmpeg.org/releases/$FF_TXZ"
FF_SHA="ca9648b3add91f598ae8fecdddc18d8e58adc210efff22fd14a3ed39664aa7da"

mkdir -p "$SRC" "$PREFIX" "$WORK"

fetch() {  # fetch <file> <url> <sha256>
    local file="$1" url="$2" sha="$3"
    if [ ! -f "$SRC/$file" ]; then
        curl -fL --retry 3 -o "$SRC/$file.part" "$url"
        mv "$SRC/$file.part" "$SRC/$file"
    fi
    local got
    got="$(shasum -a 256 "$SRC/$file" | awk '{print $1}')"
    if [ "$got" != "$sha" ]; then
        echo "SHA-256 mismatch for $file: got $got, want $sha" >&2
        exit 1
    fi
}

fetch "$SDL_TGZ" "$SDL_URL" "$SDL_SHA"
fetch "$FF_TXZ" "$FF_URL" "$FF_SHA"

SDK="$(xcrun --sdk macosx --show-sdk-path)"
export MACOSX_DEPLOYMENT_TARGET="$MIN_MACOS"

# --- SDL2 -------------------------------------------------------------------
if [ ! -f "$PREFIX/lib/libSDL2-2.0.0.dylib" ]; then
    rm -rf "$WORK/SDL2-$SDL_VER" "$WORK/sdl-build"
    tar -xzf "$SRC/$SDL_TGZ" -C "$WORK"
    cmake -S "$WORK/SDL2-$SDL_VER" -B "$WORK/sdl-build" \
        -DCMAKE_BUILD_TYPE=Release \
        -DCMAKE_OSX_ARCHITECTURES="$ARCH" \
        -DCMAKE_OSX_DEPLOYMENT_TARGET="$MIN_MACOS" \
        -DCMAKE_OSX_SYSROOT="$SDK" \
        -DCMAKE_INSTALL_PREFIX="$PREFIX" \
        -DCMAKE_C_FLAGS="-fmacro-prefix-map=$WORK/=" \
        -DSDL_SHARED=ON -DSDL_STATIC=OFF -DSDL_TEST=OFF \
        -DSDL_INSTALL_TESTS=OFF
    cmake --build "$WORK/sdl-build" -j "$JOBS"
    cmake --install "$WORK/sdl-build"
fi

# --- FFmpeg -----------------------------------------------------------------
# Only what src/platform/linux/video.cpp needs to play the PC AVIs (Cinepak
# video, PCM/ADPCM audio) and the asset migrator's MP4s (H.264 + AAC).
if [ ! -f "$PREFIX/lib/libavcodec.a" ]; then
    rm -rf "$WORK/ffmpeg-$FF_VER"
    tar -xJf "$SRC/$FF_TXZ" -C "$WORK"
    FFARCH="$ARCH"; [ "$ARCH" = arm64 ] && FFARCH=aarch64
    CROSS=()
    if [ "$(uname -m)" != "$ARCH" ]; then
        CROSS=(--enable-cross-compile --target-os=darwin)
    fi
    ASM=()
    # x86 SIMD needs nasm, which this build does not assume; the decoders are
    # fast enough in C for 320x240 movies.
    [ "$ARCH" = x86_64 ] && ASM=(--disable-x86asm)
    (
        cd "$WORK/ffmpeg-$FF_VER"
        # --prefix=/ with DESTDIR and --disable-debug keep this machine's paths
        # out of the libraries: FFmpeg embeds its configure line, and debug
        # info records the build folder. Its own __FILE__ is already relative.
        ./configure \
            --prefix=/ --disable-debug \
            --arch="$FFARCH" ${CROSS[@]+"${CROSS[@]}"} ${ASM[@]+"${ASM[@]}"} \
            --cc="clang -arch $ARCH -isysroot $SDK -mmacosx-version-min=$MIN_MACOS" \
            --cxx="clang++ -arch $ARCH -isysroot $SDK -mmacosx-version-min=$MIN_MACOS" \
            --extra-ldflags="-arch $ARCH -isysroot $SDK -mmacosx-version-min=$MIN_MACOS" \
            --enable-static --disable-shared --enable-pic \
            --disable-programs --disable-doc --disable-network \
            --disable-autodetect --disable-everything \
            --disable-avdevice --disable-avfilter --disable-swscale \
            --enable-avcodec --enable-avformat --enable-avutil --enable-swresample \
            --enable-protocol=file \
            --enable-demuxer=avi,mov \
            --enable-parser=h264,aac \
            --enable-decoder=cinepak,h264,aac,pcm_u8,pcm_s16le,adpcm_ima_wav,adpcm_ms
        make -j "$JOBS"
        make install DESTDIR="$PREFIX"
    )
fi

echo "macOS dependencies for $ARCH are in $PREFIX"
