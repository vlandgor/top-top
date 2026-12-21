#!/usr/bin/env bash
# CHECK — types, then tests, printing one line when all is well and only the failures when not.
#   npm run check          everything (about a minute)
#   npm run check quick    without the bot teams and wing playthroughs (seconds)
cd "$(dirname "$0")/.." || exit 1
log=$(mktemp); trap 'rm -f "$log"' EXIT
npx tsc --noEmit > "$log" 2>&1 || { echo "TYPES FAILED"; head -30 "$log"; exit 1; }
skip=(); [ "$1" = quick ] && skip=(--exclude tests/room.test.ts --exclude tests/wing.test.ts --exclude tests/endless.test.ts)
NO_COLOR=1 npx vitest run --reporter=dot "${skip[@]}" > "$log" 2>&1
code=$?
if [ $code -ne 0 ]; then echo "TESTS FAILED"; grep -vE '^\s*$|^[·.x-]+$' "$log" | head -60; exit $code; fi
echo "OK: types, $(grep -E '^ *Tests ' "$log" | sed 's/  */ /g;s/^ //')"
