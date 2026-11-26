#!/usr/bin/env bash
# Use-case tests: every flow through the real HTTP handlers, against a fresh SQLite file per test.
#   any argument is passed on to "go test", for example: bash scripts/test-uc.sh -run 'TestUC06'
set -euo pipefail
cd "$(dirname "$0")/.."
go test ./test/usecases/... "$@"
