#!/usr/bin/env bash
# Use-case tests: every flow through the real HTTP handlers, with fake adapters.
# They run twice: with the data in memory, and with Firestore in the emulator.
#   --require-emulator   fail when the emulator cannot run (used before a deploy)
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/java21.sh

echo "== Use-case tests, data in memory"
BALTO_TESTS=uc npx vitest run --root backend

if [ "$BALTO_EMULATORS" = yes ]; then
  echo "== Use-case tests, Firestore emulator"
  firebase emulators:exec --project demo-balto --only firestore \
    "BALTO_TESTS=uc BALTO_STORE=firestore npx vitest run --root backend"
elif [ "${1:-}" = "--require-emulator" ]; then
  echo "ERROR: the Firestore emulator needs Java 21 or later, and none was found." >&2
  echo "Install one (for example: brew install --cask temurin@21) and run again." >&2
  exit 1
else
  echo "!! SKIPPED: use-case tests against the Firestore emulator. It needs Java 21 or later."
  echo "!! Install one (for example: brew install --cask temurin@21). A deploy does not skip this."
fi
