#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

cloud_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
cd -- "$cloud_dir/../../.."
# shellcheck source=development/craft-e2e/cloud/setup-engine.sh
source "$cloud_dir/setup-engine.sh"
trap 'printf "Craft setup failed at %s:%s\n" "${BASH_SOURCE[0]}" "$LINENO" >&2' ERR

[[ $(uname -s) == Linux && $(uname -m) == x86_64 ]] || fail "The pinned Craft engines require x86_64 Linux."
node -e 'if (Number(process.versions.node.split(".")[0]) < 24) { console.error("Node 24 or newer is required."); process.exitCode = 1; }'
node --version
if command -v pnpm >/dev/null; then
  package_manager=(pnpm)
elif command -v corepack >/dev/null; then
  package_manager=(corepack pnpm)
else
  fail "pnpm or Corepack is required."
fi
"${package_manager[@]}" --version
for tool in curl sha256sum stat python3 readelf ldd flock; do
  command -v "$tool" >/dev/null || fail "$tool is required."
done
ELECTRON_SKIP_BINARY_DOWNLOAD=1 "${package_manager[@]}" install --frozen-lockfile

# Opt in only on a dedicated environment. Fixtures use FFmpeg and frame sampling
# falls back to it when Studio cannot extract frames.
if [[ ${CRAFT_INSTALL_FFMPEG:-0} == 1 ]] && { ! command -v ffmpeg >/dev/null || ! command -v ffprobe >/dev/null; }; then
  apt=(apt-get)
  if (( EUID != 0 )); then apt=(sudo -n apt-get); fi
  "${apt[@]}" update
  "${apt[@]}" install -y --no-install-recommends ffmpeg
fi

cache=${CRAFT_ENGINES_DIR:-"$HOME/.cache/sanaa-craft"}
mkdir -p -- "$cache"
cache=$(cd -- "$cache" && pwd -P)
exec 9>"$cache/.setup.lock"
flock 9

env_stage=$(mktemp "$cloud_dir/.engines.XXXXXX")
trap 'rm -f -- "$env_stage"' EXIT
while read -r engine version url digest bytes root executable; do
  [[ -n $engine && $engine != \#* ]] || continue
  target="$cache/$engine-$version"
  mkdir -p -- "$target"
  install_engine
  printf 'export SANAA_%s_PATH=%q\n' "${engine^^}" "$target/$root/$executable" >>"$env_stage"
done < "$cloud_dir/engine-pins.tsv"
mv -f -- "$env_stage" "$cloud_dir/engines.env"
