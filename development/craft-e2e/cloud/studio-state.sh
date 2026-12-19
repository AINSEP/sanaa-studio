# shellcheck shell=bash
# Sourced by the Studio lifecycle scripts.
cloud_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
state="$cloud_dir/../out/studio"
mkdir -p -- "$state"
exec 9>"$state/lifecycle.lock"
flock 9

fail() { printf '%s\n' "$*" >&2; exit 1; }

process_stamp() {
  local stat
  if ! { IFS= read -r stat < "/proc/$1/stat"; } 2>/dev/null; then return 1; fi
  # Strip the parenthesized command, which can contain spaces and parentheses.
  awk '$1 != "Z" && $1 != "X" && NF >= 20 {print $20}' <<<"${stat##*) }"
}

studio_running() {
  [[ -f $state/pid ]] || return 1
  read -r studio_pid studio_stamp < "$state/pid"
  [[ $studio_pid =~ ^[1-9][0-9]*$ && $studio_stamp =~ ^[0-9]+$ ]] || return 1
  [[ $(process_stamp "$studio_pid") == "$studio_stamp" ]]
}
