#!/bin/sh
# Pack a Meshy prop GLB for the game: tools/pack-prop.sh <in.glb> <public/models/props/name.glb> [texture px]
set -e
G=${GLTF_TRANSFORM:-/tmp/mt/node_modules/.bin/gltf-transform}; T=$(mktemp -d); PX=${3:-512}
$G resize "$1" "$T/a.glb" --width $PX --height $PX >/dev/null
$G webp "$T/a.glb" "$T/b.glb" --quality 80 >/dev/null
$G prune "$T/b.glb" "$2" >/dev/null
ls -la "$2"
