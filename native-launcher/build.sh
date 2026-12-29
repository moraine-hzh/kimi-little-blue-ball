#!/usr/bin/env bash
# Rebuilds native-launcher/launcher-win-x64.exe using Zig's bundled Windows cross-compiler.
# No MinGW installation needed: `zig cc` cross-compiles C + .rc icon resource in one step.
set -euo pipefail
cd "$(dirname "$0")"
zig cc -target x86_64-windows-gnu -municode -O2 -s -static \
  launcher.c icon.rc -Wl,--subsystem,windows \
  -o launcher-win-x64.exe -luser32 -lkernel32
