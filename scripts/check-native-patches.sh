#!/bin/bash
# Applies the AZWAH Chromium source patches in build order to pristine copies of the files they touch (fetched from the pinned
# upstream revision) and reports the first one that does not apply. Run before dispatching a Chromium build.
# Usage: scripts/check-native-patches.sh [workdir]
set -euo pipefail
cd "$(dirname "$0")/.."
REV=$(node -p "require('./native-chromium/upstream.json').revision")
WORK=${1:-/tmp/azwah-patch-check}
ORDER="canvas-noise identity audio-screen gpu-fonts rects-webgl-ua media-webrtc workers battery-speech"
rm -rf "$WORK" && mkdir -p "$WORK" && cd "$WORK" && git init -q .
FILES=$(for p in $ORDER; do grep '^diff --git a/' "$OLDPWD/native-chromium/$p.patch" | sed 's|diff --git a/\([^ ]*\) .*|\1|'; done | sort -u)
CACHE=/tmp/azwah-patch-cache/$REV
for f in $FILES; do
  mkdir -p "$(dirname "$f")" "$CACHE/$(dirname "$f")"
  if [ ! -s "$CACHE/$f" ]; then
    for attempt in 1 2 3 4 5; do
      if curl -sf "https://chromium.googlesource.com/chromium/src/+/$REV/$f?format=TEXT" | base64 -d > "$CACHE/$f.part" && [ -s "$CACHE/$f.part" ]; then mv "$CACHE/$f.part" "$CACHE/$f"; break; fi
      sleep $((attempt * 2))
    done
  fi
  [ -s "$CACHE/$f" ] || { echo "could not fetch $f"; exit 2; }
  cp "$CACHE/$f" "$f"
done
git add -A && git -c user.email=a@b -c user.name=x commit -qm base
for p in $ORDER; do
  if git apply --whitespace=nowarn "$OLDPWD/native-chromium/$p.patch" 2>/tmp/azwah-apply.err; then echo "applies: $p"; else echo "DOES NOT APPLY: $p"; cat /tmp/azwah-apply.err; exit 1; fi
done
echo "all patches apply in order on $REV"
