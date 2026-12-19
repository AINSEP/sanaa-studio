#!/usr/bin/env bash
set -euo pipefail
umask 077

# shellcheck source=development/craft-e2e/cloud/studio-state.sh
source "$(dirname -- "${BASH_SOURCE[0]}")/studio-state.sh"
cd -- "$cloud_dir/../../.."

if studio_running; then
  [[ $# == 0 && -s $state/url ]] || fail "Studio is already running or is still starting."
  cat "$state/url"
  exit 0
fi

case "${1:-}" in
  '') [[ $# == 0 && ! -e $state/pid ]] || fail "Studio already started in this output directory. Use --restart after a server crash." ;;
  --restart)
    [[ $# == 1 && -e $state/pid && ! -e $state/restart.txt ]] || fail "A restart requires a prior start and is allowed once."
    ;;
  *) fail "Usage: bash development/craft-e2e/cloud/start-studio.sh [--restart]" ;;
esac
[[ -s $cloud_dir/engines.env ]] || fail "engines.env is missing. Run the Codex Cloud environment setup."
# shellcheck source=/dev/null
source "$cloud_dir/engines.env"

if [[ ${1:-} == --restart ]]; then
  printf 'Studio restart attempted with a fresh data directory at %s UTC after the previous process exited.\n' \
    "$(date -u +%FT%T)" >"$state/restart.txt"
fi
rm -f -- "$state/url"
data=$(mktemp -d "${TMPDIR:-/tmp}/sanaa-craft.XXXXXX")
log=$(mktemp "$state/studio.XXXXXX.log")
nohup env SANAA_DATA_DIR="$data" SANAA_PORT="${SANAA_PORT:-4310}" SANAA_OPEN_BROWSER=0 \
  node --conditions=@sanaa/source --import tsx apps/server/src/main.ts </dev/null >"$log" 2>&1 9>&- &
pid=$!
stamp=$(process_stamp "$pid" || true)
printf '%s %s\n' "$pid" "$stamp" >"$state/pid"
trap 'if studio_running; then kill -TERM "$studio_pid" 2>/dev/null || true; fi' EXIT

for ((attempt=0; attempt<300; attempt++)); do
  url=$(awk '$1 == "SANAA_READY" {print $2; exit}' "$log")
  if studio_running && [[ $url =~ ^http://127\.0\.0\.1:[0-9]+$ ]]; then
    printf '%s\n' "$url" >"$state/url"
    trap - EXIT
    printf '%s\n' "$url"
    exit 0
  fi
  studio_running || fail "Studio exited before SANAA_READY. See $log."
  sleep 0.2
done
fail "Studio did not emit SANAA_READY within 60 seconds. See $log."
