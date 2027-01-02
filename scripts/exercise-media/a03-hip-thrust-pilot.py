#!/usr/bin/env python3
"""A03: private reference-edit packet for a missing bodyweight hip thrust.
No transport, no authorization, no publication, no modification of source files.
"""
import argparse
import base64
import hashlib
import io
import json
from pathlib import Path
from PIL import Image

TARGET = "IBF-HIP-THRUST-CON-PESO-CORPORAL"
SOURCE = "IBF-HIP-THRUST-CON-BARRA"
SOURCE_SHA = "e1850caf839cfe3e9bd11991e53403fa94ac7fe2fb49ef75ad0b7c4500b24fdf"
MODEL = "@cf/black-forest-labs/flux-2-klein-4b"
APPROVAL = "scripts/exercise-media/approved"
CATALOG = "public/vendor/repdb/iberfit-canonical-media-map-v1.json"

def require(ok, code):
    if not ok:
        raise ValueError(code)

def sha(data):
    return hashlib.sha256(data).hexdigest()

def packet(catalog, approval, data):
    target = [r for r in catalog["items"] if r["iberfit_id"] == TARGET]
    require(len(target) == 1 and target[0]["image_mode"] == "none" and not target[0]["image_paths"], "TARGET_NOT_UNCOVERED")
    matches = [r for r in approval["items"] if r["exercise_id"] == SOURCE and r["human_approved"] is True and r["media"]["movement"]["sha256"] == SOURCE_SHA]
    require(len(matches) == 1 and sha(data) == SOURCE_SHA, "SOURCE_NOT_VERIFIED")
    with Image.open(io.BytesIO(data)) as original:
        require(original.size == (640, 800), "REFERENCE_SIZE")
        original.load()
        panels = {}
        for i, phase in enumerate(("start", "final")):
            buf = io.BytesIO()
            original.crop((320*i, 0, 320*(i+1), 800)).convert("RGB").save(buf, format="PNG")
            panels[phase] = buf.getvalue()
    require(sha(panels["start"]) != sha(panels["final"]), "DUPLICATE_REFERENCE")
    common = (
        "Edit image 0, preserving the same athlete, black uniform, gym, stable bench, "
        "camera viewpoint, lighting, and foot placement. Remove the entire barbell, "
        "bar pad and plates without changing or hiding the athlete's hip or knees; "
        "reconstruct unobstructed clothing and anatomy naturally. No other load. "
        "Upper back remains supported on the fixed bench, both feet flat on the floor. "
        "Hands rest lightly on the front of the hips; no gripping imaginary equipment. "
        "Preserve realistic human proportions. Do not invent anatomy, text, branding "
        "or an anatomical inset; layout and official branding are separate."
    )
    prompts = {
        "start": common + " START: hips lowered under control, hip flexion clearly visible, torso inclined; no sitting on the floor.",
        "final": common + " FINAL: hips elevated to neutral extension, shoulders, hips and knees approximately aligned in the sagittal plane; no lumbar hyperextension; shins approximately vertical."
    }
    return {
        "schema": "iberfit.hip-thrust.reference-edit.v1",
        "exercise_id": TARGET, "source_id": SOURCE, "source_sha256": SOURCE_SHA,
        "source_kind": "approved_related_variant_not_exact_positive_control",
        "model": MODEL,
        "phases": {p: {"input_image_0_sha256": sha(panels[p]), "prompt": prompts[p]} for p in panels},
        "anatomy_proposal": {"primary": ["glúteos"], "secondary": ["isquiotibiales", "core"], "technical_review_required": True},
        "required_review": ["no_barbell_or_pad", "bench_contact", "both_feet_grounded", "same_camera_and_bench", "start_hip_flexion", "final_neutral_hip_extension", "identity", "anatomy_and_brand_composition"],
        "provider_free_only_verified": False, "effective_pose_conditioning_verified": False,
        "exact_positive_control_verified": False, "generation_authorized": False,
        "generation_requests": 0, "publishable": False, "human_approved": False
    }, panels

def source_bytes(repo, approval):
    row = next(r for r in approval["items"] if r["exercise_id"] == SOURCE and r["media"]["movement"]["sha256"] == SOURCE_SHA)
    root = (repo / APPROVAL / SOURCE).resolve()
    def safe(path):
        p = (repo / path).resolve()
        require(p.is_relative_to(root), "SOURCE_PATH_INVALID")
        return p
    p = safe(row["local_path"])
    if p.is_file():
        return p.read_bytes()
    return base64.b64decode("".join(safe(x).read_text().strip() for x in row["source_base64_parts"]), validate=True)

def run(repo, out):
    repo = repo.resolve()
    out = out.resolve()
    require(not out.is_relative_to(repo), "OUTPUT_MUST_BE_OUTSIDE_REPO")
    import importlib.util
    spec = importlib.util.spec_from_file_location("factory", Path(__file__).with_name("total-visual-factory.py"))
    factory = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(factory)
    queue = factory.queue(repo)
    job = next(j for j in queue["jobs"] if j["exercise_id"] == TARGET)
    require(job["status"] == "NO_VISUAL_REFERENCE" and not job["approved_hashes"], "TARGET_PROTECTED")
    c = json.loads((repo / CATALOG).read_text(encoding="utf-8"))
    a = json.loads((repo / APPROVAL / SOURCE / "approved-batch.json").read_text(encoding="utf-8"))
    manifest, panels = packet(c, a, source_bytes(repo, a))
    out.mkdir(parents=True, exist_ok=False)
    for phase, data in panels.items():
        (out / (phase + "-reference.png")).write_bytes(data)
    (out / "pilot.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    return manifest

if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--repo", type=Path, required=True)
    p.add_argument("--out", type=Path, required=True)
    a = p.parse_args()
    print(json.dumps(run(a.repo, a.out), ensure_ascii=False))
