#!/bin/sh
# Generate one texture image with Meshy text-to-image: tools/meshy-texture.sh <name> "<prompt>"
# Prints the downloaded image path. (Make it tileable afterwards: see tools/tileable.py.)
set -e
M="npm exec --yes --package=meshy-cli@0.4.0 -- meshy"
J='import json,sys;s=sys.stdin.read();print(json.loads(s[s.index("{"):])["result"]'
id=$($M text-to-image create --ai-model nano-banana-2 --aspect-ratio 1:1 --prompt "$2" --async --output-schema v1 --format json --no-update-check 2>&1 | python3 -c "$J[\"task_id\"])")
P=$($M project init --root meshy_output --name tex-$1 --task-id $id --task-type text-to-image --workspace . --output-schema v1 --format json --no-update-check 2>&1 | python3 -c "$J[\"project_dir\"])")
$M text-to-image wait $id --timeout 400 --project $P --stage tex --workspace . --output-schema v1 --format json --no-update-check >/dev/null 2>&1
$M download --task-json $P/task_$id.json --kind image --output-dir $P --project $P --stage tex --workspace . --output-schema v1 --format json --no-update-check >/dev/null 2>&1
echo "$1 $P/image_0.png"
