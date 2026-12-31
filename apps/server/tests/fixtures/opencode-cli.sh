#!/bin/sh
# Scripted OpenCode CLI fixture. It never calls any model API.
signed_out="$(dirname "$0")/opencode-signed-out"
case "$1" in
  auth)
    if [ "$2" = list ]; then
      # Like OpenCode, list SubQ under Environment only when SUBQ_API_KEY is visible. Studio strips that key, so a
      # signed-out owner has SubQ in neither section.
      printf 'Credentials\n'
      if [ ! -f "$signed_out" ]; then printf '  SubQ\n    oauth\n'; fi
      # A stderr notice that names SubQ must never read as a credential.
      printf '  SubQ: a newer provider version is available\n' >&2
      if [ -n "${SUBQ_API_KEY:-}" ]; then printf '\nEnvironment\n  SubQ\n    SUBQ_API_KEY\n'; fi
      exit 0
    fi ;;
  models)
    if [ -f "$(dirname "$0")/opencode-key-fixture" ]; then printf "%s\n" "openai/gpt-6.2"; fi
    # Without SubQ access OpenCode lists other providers' models but no SubQ rows.
    if [ ! -f "$(dirname "$0")/opencode-no-savant" ]; then printf '%s\n' 'subq/subq-savant-1.4'; fi
    printf '%s\n' 'example/other-model'
    exit 0 ;;
esac
for arg in "$@"; do
  case "$arg" in
    --version)
      printf '%s\n' '1.18.31'
      exit 0 ;;
    --help)
      printf '%s\n' '--model --session --auto'
      exit 0 ;;
    --models|--list-models)
      printf '%s\n' 'subq/subq-savant-1.4' 'example/other-model'
      exit 0 ;;
  esac
done
exec node "$0.mjs" "$@"
