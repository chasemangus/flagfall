#!/bin/sh
# Pack a finished Meshy project into public/models/<class>.glb (1024px webp textures + idle/walk/run clips).
# Usage: tools/pack.sh <class> <meshy_output/project dir>   (needs gltf-transform: npm i @gltf-transform/cli)
set -e
CLS=$1; P=$2; G=${GLTF_TRANSFORM:-gltf-transform}; T=$(mktemp -d)
$G resize "$P/rig/rigged_character.glb" "$T/a.glb" --width 1024 --height 1024
$G webp "$T/a.glb" "$T/b.glb" --quality 82
$G prune "$T/b.glb" "$T/c.glb"
NODE_PATH=${PACK_NODE_PATH:-} node "${PACK_SCRIPT:-$(dirname "$0")/pack-character.mjs}" "$T/c.glb" "public/models/$CLS.glb" \
  idle="$P/rig/idle.glb" walk="$P/rig/walking_armature.glb" run="$P/rig/running_armature.glb"
ls -la "public/models/$CLS.glb"
