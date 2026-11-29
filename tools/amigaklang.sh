#!/usr/bin/env bash
# Open the real (Windows) AmigaKlang V1.5 editor under Wine — e.g. to compare a
# patch by ear / by eye against funklang.
#
#   npm run aklang                                   # just open the editor
#   npm run aklang -- patch.akp                      # open a patch
#   npm run aklang -- patch.akp --instrument 5 --edit 3 --design atari
#
# The V1.5 release lives outside this repo (AKLANG_V15_DIR, default
# ../AmigaKlang_2026-11, see tools/external-paths.ts) with its own run.sh, a
# 64-bit Wine (.wine-wow) and Wine prefix. Patch paths are converted to Windows
# paths so the editor can open them from anywhere.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIR="${AKLANG_V15_DIR:-$REPO/../AmigaKlang_2026-11}"
if [[ ! -x "$DIR/run.sh" || ! -f "$DIR/AmigaKlang.exe" ]]; then
  echo "AmigaKlang V1.5 not found at $DIR (set AKLANG_V15_DIR to the release folder with run.sh)" >&2
  exit 1
fi

WINE="${WINE:-$DIR/.wine-wow/bin/wine}"
WINEPATH="$(dirname "$WINE")/winepath"
export WINEPREFIX="$DIR/wineprefix" WINEARCH=win64 WINEDEBUG="${WINEDEBUG:--all}"

args=()
for a in "$@"; do
  if [[ "$a" != -* && -f "$a" ]]; then
    abs="$(readlink -f "$a")"
    if [[ -x "$WINEPATH" ]]; then a="$("$WINEPATH" -w "$abs" 2>/dev/null)"; else a="Z:${abs//\//\\}"; fi
  fi
  args+=("$a")
done

exec "$DIR/run.sh" "${args[@]}"
