#!/usr/bin/env bash
set -euo pipefail
umask 077

here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
name=${1:-}
out=${2:-"$here/../out/fixtures"}
mkdir -p -- "$out"
stage=$(mktemp -d "$out/.fixture.XXXXXX")
trap 'rm -rf -- "$stage"' EXIT
ffmpeg_args=(-nostdin -hide_banner -loglevel error -y -f lavfi)
case "$name" in
  chart.png)
    [[ -s $out/$name ]] && exit 0
    ffmpeg "${ffmpeg_args[@]}" -i 'testsrc2=size=640x360:rate=1' -frames:v 1 -threads 1 "$stage/$name"
    ;;
  soft-chart.png)
    # The chart in muted colours, so a change in contrast or brightness shows.
    [[ -s $out/$name ]] && exit 0
    ffmpeg "${ffmpeg_args[@]}" -i 'testsrc2=size=640x360:rate=1' -frames:v 1 -threads 1 \
      -vf 'format=rgb24,colorlevels=romin=0.25:gomin=0.25:bomin=0.25:romax=0.75:gomax=0.75:bomax=0.75' "$stage/$name"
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
  page.pdf)
    [[ -s $out/$name ]] && exit 0
    python3 -B "$here/page.py" "$stage/$name"
    ;;
  scene.mp4)
    # A new background colour each second behind a moving white square.
    [[ -s $out/$name ]] && exit 0
    graph=''
    labels=''
    index=0
    for color in 0x1b4f72 0xa93226 0x196f3d 0x6c3483 0xb9770e 0x34495e; do
      graph+="color=c=$color:s=640x360:r=24:d=1[c$index];"
      labels+="[c$index]"
      index=$((index + 1))
    done
    graph+="${labels}concat=n=6:v=1:a=0[back];color=c=white:s=90x90:r=24:d=6[box];"
    graph+="[back][box]overlay=x=20+92*t:y=135+80*sin(2*t):shortest=1,format=yuv420p[video]"
    ffmpeg -nostdin -hide_banner -loglevel error -y -filter_complex "$graph" -map '[video]' \
      -c:v libx264 -threads 1 -movflags +faststart "$stage/$name"
    ;;
  drawing.dwg)
    # The header of a CAD drawing, which Studio cannot read, then filler.
    [[ -s $out/$name ]] && exit 0
    { printf 'AC1032\0\0\0\0\0'; head -c 400 /dev/zero | tr '\0' '\245'; } >"$stage/$name"
    ;;
  trail.pptx)
    [[ -s $out/$name ]] && exit 0
    python3 -B "$here/deck.py" "$stage/$name"
    ;;
  signin.svg)
    # A phone screen a designer might hand over: a heading, one line of text and a button.
    [[ -s $out/$name ]] && exit 0
    cat >"$stage/$name" <<'SVG'
<svg xmlns="http://www.w3.org/2000/svg" width="390" height="844" viewBox="0 0 390 844">
  <rect width="390" height="844" fill="#f7f5f0"/>
  <text x="32" y="180" font-family="Inter, sans-serif" font-size="34" font-weight="700" fill="#1d2b36">Hello there</text>
  <text x="32" y="222" font-family="Inter, sans-serif" font-size="17" fill="#4a5a66">Your notes are waiting.</text>
  <rect x="32" y="700" width="326" height="56" rx="14" fill="#2f5fd0"/>
  <text x="195" y="735" text-anchor="middle" font-family="Inter, sans-serif" font-size="18" font-weight="600" fill="#ffffff">Log in</text>
</svg>
SVG
    ;;
  leaflet.idml)
    [[ -s $out/$name ]] && exit 0
    python3 -B "$here/leaflet.py" "$stage/$name"
    ;;
  stage.anicraft)
    # An empty animation: a white 640x360 stage at 12 frames a second, with one layer and one frame.
    [[ -s $out/$name ]] && exit 0
    cat >"$stage/$name" <<'JSON'
{"format":"anicraft","version":3,"generator":"AniCraft 0.3.0","paths":[],"document":{
 "stage":{"width":640,"height":360,"fps":12.0,"background":{"r":1.0,"g":1.0,"b":1.0,"a":1.0}},
 "scenes":[{"name":"Scene 1","timeline":{"layers":[{"id":1,"name":"Layer 1","kind":"Normal","visible":true,"locked":false,
 "outline":false,"color":{"r":0.31,"g":0.64,"b":1.0,"a":1.0},
 "keyframes":[{"start":0,"duration":1,"elements":[],"tween":null,"label":""}]}]}}],
 "library":[],"next_id":2}}
JSON
    ;;
  *) printf 'Unknown Craft fixture: %s\n' "$name" >&2; exit 2 ;;
esac
mv -f -- "$stage/$name" "$out/$name"
