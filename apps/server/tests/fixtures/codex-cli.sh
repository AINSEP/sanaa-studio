#!/bin/sh
# Keep inventory probes independent of Node startup latency under the test runner.
if [ "$1" = login ] && [ "$2" = status ]; then
  printf '%s\n' 'Logged in using ChatGPT'
  exit 0
fi
for arg in "$@"; do
  case "$arg" in
    --version)
      printf '%s\n' 'codex-cli 0.160.0'
      exit 0 ;;
    --help)
      printf '%s\n' '--model --sandbox --json --skip-git-repo-check'
      exit 0 ;;
  esac
done
exec node "$0.mjs" "$@"
