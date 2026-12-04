#!/usr/bin/env python3
"""Adds Meshy catalog animations to an already-rigged character.
Usage: python3 tools/meshy-animate.py <project dir> <rig task id> name=actionId[,name=actionId...]
Clips land in <project>/rig/<name>.glb."""
import json, subprocess, sys

PROJ, RIG, SPEC = sys.argv[1], sys.argv[2], sys.argv[3]
M = ["npm", "exec", "--yes", "--package=meshy-cli@0.4.0", "--", "meshy"]
COMMON = ["--output-schema", "v1", "--format", "json", "--no-update-check"]
WS = ["--workspace", "."]
tag = PROJ.split("_")[-2] if "_" in PROJ else PROJ


def run(args, timeout=900):
    r = subprocess.run(M + args + COMMON, capture_output=True, text=True, timeout=timeout)
    j = json.loads(r.stdout[r.stdout.index("{"):])
    if not j.get("ok"):
        raise SystemExit(f"[{tag}] {args[:2]} failed: {json.dumps(j.get('error'))[:500]}")
    return j["result"]


spent = 0
for pair in SPEC.split(","):
    name, action = pair.split("=")
    tid = run(["animate", "create", "--rig-task-id", RIG, "--action-id", action, "--async", "--project", PROJ, "--stage", f"anim-{name}"] + WS)["task_id"]
    t = run(["animate", "wait", tid, "--timeout", "880", "--project", PROJ, "--stage", f"anim-{name}"] + WS, timeout=1000).get("task") or {}
    spent += t.get("consumed_credits") or 0
    if t.get("status") != "SUCCEEDED":
        raise SystemExit(f"[{tag}] {name} ended {t.get('status')}")
    run(["download", "--task-json", f"{PROJ}/task_{tid}.json", "--asset", "result.animation_glb_url", "--output", f"{PROJ}/rig/{name}.glb",
         "--overwrite", "--project", PROJ, "--stage", f"anim-{name}"] + WS)
    print(f"[{tag}] {name} ok", flush=True)
print(f"[{tag}] DONE spent {spent}", flush=True)
