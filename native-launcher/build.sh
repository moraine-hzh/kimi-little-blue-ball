#!/usr/bin/env bash
# Rebuilds launcher-win-x64.exe deterministically using Zig 0.17.1's Windows cross-compiler.
# Usage:
#   ZIG=/path/to/zig ./build.sh [output.exe]
# ZIG defaults to `zig` on PATH; output defaults to launcher-win-x64.exe next to this script.
# Tested with Zig 0.17.1: LLVM/lld produces deterministic PE headers by default, so two builds
# with the same compiler version yield byte-identical binaries (verified by SHA-256 match).
set -euo pipefail
cd "$(dirname "$0")"
ZIG_BIN="${ZIG:-zig}"
OUT="${1:-launcher-win-x64.exe}"
"$ZIG_BIN" cc -target x86_64-windows-gnu -municode -O2 -s -static \
  launcher.c icon.rc -Wl,--subsystem,windows \
  -o "$OUT" -luser32 -lkernel32
