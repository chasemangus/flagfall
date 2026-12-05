#!/bin/sh
# Download the finished remesh GLB of a meshy-prop project: tools/meshy-fetch.sh <project dir>  -> <project>/remesh/model.glb
set -e
P=$1
RM=$(ls -t "$P"/task_*.json | head -1)
npm exec --yes --package=meshy-cli@0.4.0 -- meshy download --task-json "$RM" --asset model.glb --output-dir "$P/remesh" --project "$P" --stage remesh --workspace . --output-schema v1 --format json --no-update-check >/dev/null
ls "$P"/remesh/*.glb
