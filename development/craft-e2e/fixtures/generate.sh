#!/usr/bin/env bash
set -euo pipefail
umask 077

here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
out="$here/../out/fixtures"
name=${1:-}
mkdir -p -- "$out"
stage=$(mktemp -d "$out/.fixture.XXXXXX")
trap 'rm -rf -- "$stage"' EXIT
ffmpeg_args=(-nostdin -hide_banner -loglevel error -y -f lavfi)
case "$name" in
  chart.png)
    [[ -s $out/$name ]] && exit 0
    ffmpeg "${ffmpeg_args[@]}" -i 'testsrc2=size=640x360:rate=1' -frames:v 1 -threads 1 "$stage/$name"
    ;;
  motion.mp4)
    [[ -s $out/$name ]] && exit 0
    ffmpeg "${ffmpeg_args[@]}" -i 'testsrc2=size=640x360:rate=24:duration=4' \
      -c:v libx264 -threads 1 -pix_fmt yuv420p -movflags +faststart "$stage/$name"
    ;;
  tone.wav)
    [[ -s $out/$name ]] && exit 0
    ffmpeg "${ffmpeg_args[@]}" -i 'sine=frequency=440:sample_rate=48000:duration=4' -c:a pcm_s16le "$stage/$name"
    ;;
  mark.svg)
    [[ -s $out/$name ]] && exit 0
    cat >"$stage/$name" <<'SVG'
<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240">
  <circle cx="120" cy="120" r="100" fill="#176d78"/>
  <path d="M62 150 L120 58 L178 150 Z" fill="#fff4ce"/>
</svg>
SVG
    ;;
  trail.pptx)
    [[ -s $out/$name ]] && exit 0
    python3 -B "$here/deck.py" "$stage/$name"
    ;;
  *) printf 'Unknown Craft fixture: %s\n' "$name" >&2; exit 2 ;;
esac
mv -f -- "$stage/$name" "$out/$name"
