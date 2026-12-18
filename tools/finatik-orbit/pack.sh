#!/usr/bin/env bash
# Run after model.py. Pack six camera angles per WebP to bound mobile decode memory.
set -eu
out=${1:-dist/flight}
mkdir -p "$out"
out=$(realpath "$out")
convert /tmp/frames/000.png -channel RGB -blur 0x0.78 +channel -quality 90 "$out/start.webp"
cd /tmp/frames
for n in $(seq 0 23); do
  frames=$(printf '%03d.png ' $(seq $((n*6)) $((n*6+5))))
  montage $frames -tile 3x2 -background none -geometry '+0+0' miff:- | convert - -channel RGB -blur 0x0.82 +channel -resize 1800x1200 -quality 84 -define webp:method=5 "$out/$n.webp"
done
