#!/usr/bin/env bash
# Single check command. Quiet: full output in /tmp/labpal-<step>.log, tail shown on failure.
# Usage: ./check.sh            all steps
#        ./check.sh lint test  selected steps (lint typecheck test build e2e)
set -uo pipefail
cd "$(dirname "$0")"
export COREPACK_ENABLE_DOWNLOAD_PROMPT=0
PNPM="corepack pnpm"
steps=("$@")
[ ${#steps[@]} -eq 0 ] && steps=(lint typecheck test build e2e)

run() {
  local name=$1; shift
  local log="/tmp/labpal-$name.log"
  printf '%-10s ' "$name"
  if "$@" >"$log" 2>&1; then echo "ok"; else
    echo "FAIL (log: $log)"; tail -n 40 "$log"; exit 1
  fi
}

for s in "${steps[@]}"; do
  case $s in
    lint)      run lint $PNPM lint ;;
    typecheck) run typecheck $PNPM typecheck ;;
    test)      run test $PNPM test ;;
    build)     run build $PNPM build ;;
    e2e)       run e2e $PNPM e2e ;;
    *) echo "unknown step: $s"; exit 2 ;;
  esac
done
echo "all checks passed"
