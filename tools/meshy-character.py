#!/usr/bin/env python3
"""Runs the Meshy character pipeline for one class (used for FLAGFALL's class models):
reference image (image-to-image, A-pose) -> image-to-3d (textured) -> remesh 10k -> rigging -> idle clip.
Usage: python3 tools/meshy-character.py <class> <reference.png> "<redraw prompt>" [name=actionId,...]
(extra clips from Meshy's animation catalog; default idle=0)
Writes everything under meshy_output/<project>/ and prints the project dir at the end."""
import json, subprocess, sys, os

CLS, REF, PROMPT = sys.argv[1], sys.argv[2], sys.argv[3]
ACTIONS = [a.split("=") for a in (sys.argv[4] if len(sys.argv) > 4 else "idle=0").split(",")]
M = ["npm", "exec", "--yes", "--package=meshy-cli@0.4.0", "--", "meshy"]
COMMON = ["--output-schema", "v1", "--format", "json", "--no-update-check"]
WS = ["--workspace", "."]
spent = 0


def run(args, timeout=900):
    r = subprocess.run(M + args + COMMON, capture_output=True, text=True, timeout=timeout)
    try:
        j = json.loads(r.stdout[r.stdout.index("{"):])
    except Exception:
        raise SystemExit(f"[{CLS}] bad output for {args[:2]}: {r.stdout[-400:]} {r.stderr[-400:]}")
    if not j.get("ok"):
        raise SystemExit(f"[{CLS}] {args[:2]} failed: {json.dumps(j.get('error'))[:600]}")
    return j["result"]


def log(*a):
    print(f"[{CLS}]", *a, flush=True)


def wait(resource, tid, proj, stage):
    global spent
    r = run([resource, "wait", tid, "--timeout", "880", "--project", proj, "--stage", stage] + WS, timeout=1000)
    t = r.get("task") or {}
    st = t.get("status")
    spent += t.get("consumed_credits") or 0
    log(stage, st, "credits", t.get("consumed_credits"))
    if st != "SUCCEEDED":
        raise SystemExit(f"[{CLS}] {stage} ended {st}")


# 1. reference
r = run(["image-to-image", "create", "--ai-model", "nano-banana-2", "--aspect-ratio", "3:4", "--prompt", PROMPT,
         "--reference-image-urls", REF, "--async"])
ref_id = r["task_id"]
p = run(["project", "init", "--root", "meshy_output", "--name", CLS, "--task-id", ref_id, "--task-type", "image-to-image"] + WS)
PROJ = os.path.relpath(p["project_dir"])
log("project", PROJ)
wait("image-to-image", ref_id, PROJ, "reference")
run(["download", "--task-json", f"{PROJ}/task_{ref_id}.json", "--kind", "image", "--output-dir", PROJ, "--project", PROJ,
     "--stage", "reference"] + WS)

# 2. model
r = run(["image-to-3d", "create", "--input-task-id", ref_id, "--model-type", "standard", "--should-texture", "true",
         "--enable-pbr", "true", "--texture-resolution", "2k", "--pose-mode", "a-pose", "--target-formats", "glb", "--async",
         "--project", PROJ, "--stage", "model"] + WS)
model_id = r["task_id"]
wait("image-to-3d", model_id, PROJ, "model")
run(["download", "--task-json", f"{PROJ}/task_{model_id}.json", "--asset", "thumbnail.primary", "--output-dir", f"{PROJ}/model",
     "--project", PROJ, "--stage", "model"] + WS)

# 3. remesh
r = run(["remesh", "create", "--input-task-id", model_id, "--topology", "triangle", "--target-polycount", "10000",
         "--target-formats", "glb", "--async", "--project", PROJ, "--stage", "remesh"] + WS)
rm_id = r["task_id"]
wait("remesh", rm_id, PROJ, "remesh")

# 4. rig (+ bundled walk/run)
r = run(["rigging", "create", "--input-task-id", rm_id, "--height-meters", "1.8", "--async", "--project", PROJ, "--stage", "rigging"] + WS)
rig_id = r["task_id"]
wait("rigging", rig_id, PROJ, "rigging")
for asset, name in [("result.rigged_character_glb_url", "rigged_character"),
                    ("result.basic_animations.walking_armature_glb_url", "walking_armature"),
                    ("result.basic_animations.running_armature_glb_url", "running_armature")]:
    run(["download", "--task-json", f"{PROJ}/task_{rig_id}.json", "--asset", asset, "--output", f"{PROJ}/rig/{name}.glb",
         "--project", PROJ, "--stage", "rigging"] + WS)

# 5. catalog clips (idle, plus any extra)
for name, action in ACTIONS:
    r = run(["animate", "create", "--rig-task-id", rig_id, "--action-id", action, "--async", "--project", PROJ, "--stage", f"anim-{name}"] + WS)
    an_id = r["task_id"]
    wait("animate", an_id, PROJ, f"anim-{name}")
    run(["download", "--task-json", f"{PROJ}/task_{an_id}.json", "--asset", "result.animation_glb_url", "--output", f"{PROJ}/rig/{name}.glb",
         "--project", PROJ, "--stage", f"anim-{name}"] + WS)
log("DONE", PROJ, "spent", spent)
