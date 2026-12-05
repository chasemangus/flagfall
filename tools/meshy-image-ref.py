#!/usr/bin/env python3
"""One Meshy image-to-image picture (card art from references). Usage: REFS=a.png,b.png python3 tools/meshy-image-ref.py <name> <aspect> "<prompt>"
Saves into meshy_output/art-<name>/ and prints the image path."""
import json, subprocess, sys, os, glob

NAME, ASPECT, PROMPT = sys.argv[1], sys.argv[2], sys.argv[3]
M = ["npm", "exec", "--yes", "--package=meshy-cli@0.4.0", "--", "meshy"]
COMMON = ["--output-schema", "v1", "--format", "json", "--no-update-check"]
WS = ["--workspace", "."]

def run(args, timeout=900):
    r = subprocess.run(M + args + COMMON, capture_output=True, text=True, timeout=timeout)
    try:
        j = json.loads(r.stdout[r.stdout.index("{"):])
    except Exception:
        raise SystemExit(f"[{NAME}] bad output for {args[:2]}: {r.stdout[-400:]} {r.stderr[-400:]}")
    if not j.get("ok"):
        raise SystemExit(f"[{NAME}] {args[:2]} failed: {json.dumps(j.get('error'))[:600]}")
    return j["result"]

tid = run(["image-to-image", "create", "--ai-model", "nano-banana-2", "--aspect-ratio", ASPECT, "--prompt", PROMPT, "--reference-image-urls", os.environ["REFS"], "--async"])["task_id"]
proj = os.path.relpath(run(["project", "init", "--root", "meshy_output", "--name", f"art-{NAME}", "--task-id", tid, "--task-type", "image-to-image"] + WS)["project_dir"])
t = run(["image-to-image", "wait", tid, "--timeout", "880", "--project", proj, "--stage", "art"] + WS, timeout=1000).get("task") or {}
print(f"[{NAME}] {t.get('status')} credits {t.get('consumed_credits')}", flush=True)
run(["download", "--task-json", f"{proj}/task_{tid}.json", "--kind", "image", "--output-dir", proj, "--project", proj, "--stage", "art"] + WS)
print(sorted(glob.glob(f"{proj}/**/*.png", recursive=True) + glob.glob(f"{proj}/**/*.jpg", recursive=True)))
