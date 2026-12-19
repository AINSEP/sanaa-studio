#!/usr/bin/env bash
set -euo pipefail

# shellcheck source=development/craft-e2e/cloud/studio-state.sh
source "$(dirname -- "${BASH_SOURCE[0]}")/studio-state.sh"
if studio_running; then
  kill -TERM "$studio_pid" || { if studio_running; then fail "Could not stop Studio PID $studio_pid."; fi; }
  for ((attempt=0; attempt<150; attempt++)); do
    studio_running || break
    sleep 0.2
  done
  if studio_running; then fail "Studio PID $studio_pid did not stop within 30 seconds."; fi
fi
rm -f -- "$state/url"
