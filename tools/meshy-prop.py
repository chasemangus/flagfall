#!/usr/bin/env python3
"""Meshy pipeline for a hand-held prop (FLAGFALL guns): clean reference (image-to-image) -> textured image-to-3d -> remesh.
Usage: python3 tools/meshy-prop.py <name> <reference.png> "<redraw prompt>" [polycount]"""
import json, subprocess, sys, os

NAME, REF, PROMPT = sys.argv[1], sys.argv[2], sys.argv[3]
POLY = sys.argv[4] if len(sys.argv) > 4 else "3000"
M = ["npm", "exec", "--yes", "--package=meshy-cli@0.4.0", "--", "meshy"]
COMMON = ["--output-schema", "v1", "--format", "json", "--no-update-check"]
WS = ["--workspace", "."]
spent = 0


def run(args, timeout=900):
    r = subprocess.run(M + args + COMMON, capture_output=True, text=True, timeout=timeout)
    try:
        j = json.loads(r.stdout[r.stdout.index("{"):])
    except Exception:
        raise SystemExit(f"[{NAME}] bad output for {args[:2]}: {r.stdout[-400:]} {r.stderr[-400:]}")
    if not j.get("ok"):
        raise SystemExit(f"[{NAME}] {args[:2]} failed: {json.dumps(j.get('error'))[:600]}")
    return j["result"]


def log(*a):
    print(f"[{NAME}]", *a, flush=True)


def wait(resource, tid, proj, stage):
    global spent
    t = run([resource, "wait", tid, "--timeout", "880", "--project", proj, "--stage", stage] + WS, timeout=1000).get("task") or {}
    spent += t.get("consumed_credits") or 0
    log(stage, t.get("status"), "credits", t.get("consumed_credits"))
    if t.get("status") != "SUCCEEDED":
        raise SystemExit(f"[{NAME}] {stage} ended {t.get('status')}")


r = run(["image-to-image", "create", "--ai-model", "nano-banana-2", "--aspect-ratio", "4:3", "--prompt", PROMPT,
         "--reference-image-urls", REF, "--async"])
ref_id = r["task_id"]
PROJ = os.path.relpath(run(["project", "init", "--root", "meshy_output", "--name", f"gun-{NAME}", "--task-id", ref_id,
                            "--task-type", "image-to-image"] + WS)["project_dir"])
log("project", PROJ)
wait("image-to-image", ref_id, PROJ, "reference")
run(["download", "--task-json", f"{PROJ}/task_{ref_id}.json", "--kind", "image", "--output-dir", PROJ, "--project", PROJ, "--stage", "reference"] + WS)

r = run(["image-to-3d", "create", "--input-task-id", ref_id, "--model-type", "standard", "--should-texture", "true", "--enable-pbr", "true",
         "--texture-resolution", "2k", "--target-formats", "glb", "--async", "--project", PROJ, "--stage", "model"] + WS)
model_id = r["task_id"]
wait("image-to-3d", model_id, PROJ, "model")
run(["download", "--task-json", f"{PROJ}/task_{model_id}.json", "--asset", "thumbnail.primary", "--output-dir", f"{PROJ}/model",
     "--project", PROJ, "--stage", "model"] + WS)

r = run(["remesh", "create", "--input-task-id", model_id, "--topology", "triangle", "--target-polycount", POLY, "--target-formats", "glb",
         "--async", "--project", PROJ, "--stage", "remesh"] + WS)
rm_id = r["task_id"]
wait("remesh", rm_id, PROJ, "remesh")
run(["download", "--task-json", f"{PROJ}/task_{rm_id}.json", "--list"] )
log("DONE", PROJ, rm_id, "spent", spent)
