# shellcheck shell=bash
# Sourced by setup.sh.
fail() { printf '%s\n' "$*" >&2; exit 1; }

verify_archive() {
  local archive=$1 actual_hash
  [[ -f $archive && $(stat -c %s -- "$archive") == "$bytes" ]] || return 1
  actual_hash=$(sha256sum <"$archive") || return 1
  [[ ${actual_hash%% *} == "$digest" ]]
}

inspect_elf() {
  local cli=$1 dynamic needed libraries
  [[ -f $cli && -x $cli ]] || fail "Expected an executable file at $cli."
  dynamic=$(LC_ALL=C readelf -d -- "$cli")
  needed=$(awk '/\(NEEDED\)/ {print $NF}' <<<"$dynamic")
  printf '%s NEEDED libraries:\n%s\n' "$engine" "${needed:-(none)}"
  [[ -n $needed ]] || return 0
  libraries=$(LC_ALL=C ldd "$cli") || fail "ldd failed for $engine: $libraries"
  if [[ $libraries == *'not found'* ]]; then fail "Unresolved library for $engine: $libraries"; fi
}

unpack() {
  # List and validate every member before extracting. Python's data filter also
  # checks resolved link destinations and rejects special files.
  python3 - "$@" <<'PY'
import sys
import tarfile
from pathlib import Path, PurePosixPath

archive, destination, root = sys.argv[1:]
if not hasattr(tarfile, "data_filter"):
    sys.exit("Python tarfile with the data extraction filter is required.")
with tarfile.open(archive, "r:gz") as bundle:
    members = bundle.getmembers()
    for member in members:
        path = PurePosixPath(member.name)
        if path.parts[:1] != (root,) or ".." in path.parts:
            sys.exit(f"Unsafe tar member: {member.name!r}")
    bundle.extractall(destination, members=members, filter=tarfile.data_filter)
    engine_root = Path(destination).resolve() / root
    for member in members:
        if member.issym() and not (Path(destination) / member.name).resolve().is_relative_to(engine_root):
            sys.exit(f"Tar symlink points outside the engine root: {member.name!r}")
PY
}

install_engine() (
  archive="$target/release.tar.gz"
  stage=$(mktemp -d "$target/.stage.XXXXXX")
  trap 'rm -rf -- "$stage"' EXIT
  if ! verify_archive "$archive"; then
    printf 'Downloading %s %s\n' "$engine" "$version"
    curl --fail --silent --show-error --location --retry 3 --connect-timeout 30 --max-time 900 \
      --proto '=https' --proto-redir '=https' --output "$stage/release.tar.gz" "$url"
    verify_archive "$stage/release.tar.gz" || fail "$engine $version failed its size or SHA-256 check."
    mv -f -- "$stage/release.tar.gz" "$archive"
  fi
  if [[ -d $target/$root ]]; then
    inspect_elf "$target/$root/$executable"
  else
    unpack "$archive" "$stage" "$root"
    inspect_elf "$stage/$root/$executable"
    mv -T -- "$stage/$root" "$target/$root"
  fi
)
