#!/bin/sh
# Claude Code fixture that advertises the live chat flags, so Jini keeps one process per chat.
if [ "$1" = auth ] && [ "$2" = status ]; then
  printf '%s\n' '{"loggedIn":true,"authMethod":"claude.ai"}'
  exit 0
fi
for arg in "$@"; do
  case "$arg" in
    --version)
      printf '%s\n' '2.1.341 (Claude Code)'
      exit 0 ;;
    --help)
      printf '%s\n' '--model --append-system-prompt --setting-sources --chrome --name --replay-user-messages'
      exit 0 ;;
  esac
done
exec node "$0.mjs" "$@"
