#!/usr/bin/env bash
# usage: tools/run.sh <Local Server root> <b1..b5>   (pinned Node + existing no-io guard)
set -euo pipefail
ls="$1"; card="$2"; here="$(cd "$(dirname "$0")/.." && pwd)"
kick="$ls/outputs/phase2-parallel-kickoff-1"; guard="$ls/sku-dev/outputs/sku-dev-auth-only-local-1/tools/no-io-guard.cjs"
node="$(sed -n 's/^ *"node": "\(.*\)",*$/\1/p' "$kick/SOURCE-LOCK.json")"
"$node" --require "$guard" "$here/tools/build.cjs" "$kick/inputs/claude-2" "$card" ${3:-}
"$node" --require "$guard" "$here/tests/$card.cjs"
