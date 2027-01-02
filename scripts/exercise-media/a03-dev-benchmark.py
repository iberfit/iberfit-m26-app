#!/usr/bin/env python3
"""Bounded private benchmark. Never publishes or modifies approved assets."""
import argparse, base64, hashlib, importlib.util, io, json, os, tarfile
from pathlib import Path
from PIL import Image

TARGET = "IBF-PRESS-DE-PECHO-CON-BARRA"
SOURCE = "IBF-PRESS-DE-PECHO-CON-MANCUERNAS"
SOURCE_SHA = "450fda7f82ffdf10442be58d098e8a2db0aeba15a07872c814068efff9135c82"
MODEL = "@cf/black-forest-labs/flux-2-dev"
URL = "https://api.cloudflare.com/client/v4/accounts/5b03d387427d367674b9d05b8bdf7c84/ai/run/" + MODEL
WIDTH, HEIGHT, STEPS = 512, 1280, 20
# Conservative integer tile accounting: 1 input tile + 3 output tiles per phase.
ESTIMATED_NEURONS = 2 * STEPS * (18.75 + 3 * 37.5)
MAX_IMAGE_BYTES = 8_000_000

def require(ok, msg):
    if not ok:
        raise ValueError(msg)

def sha(b):
    return hashlib.sha256(b).hexdigest()

def prepare(repo):
    repo = repo.resolve()
    spec = importlib.util.spec_from_file_location("factory", Path(__file__).with_name("total-visual-factory.py"))
    f = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(f)
    q = f.queue(repo)
    job = next(j for j in q["jobs"] if j["exercise_id"] == TARGET)
    require(job["status"] == "NO_VISUAL_REFERENCE" and not job["approved_hashes"], "TARGET_NOT_PENDING")
    folder = repo / "scripts/exercise-media/approved" / SOURCE
    rows = json.loads((folder / "approved-batch.json").read_text(encoding="utf-8"))["items"]
    rows = [r for r in rows if r["exercise_id"] == SOURCE and r["human_approved"] is True and r["media"]["movement"]["sha256"] == SOURCE_SHA]
    require(len(rows) == 1, "APPROVED_SOURCE_REQUIRED")
    r = rows[0]
    def safe(p):
        path = (repo / p).resolve()
        require(path.is_relative_to(folder.resolve()), "SOURCE_ESCAPE")
        return path
    local = safe(r["local_path"])
    data = local.read_bytes() if local.is_file() else base64.b64decode("".join(safe(p).read_text().strip() for p in r["source_base64_parts"]), validate=True)
    require(sha(data) == SOURCE_SHA, "REFERENCE_HASH_MISMATCH")
    refs = {}
    with Image.open(io.BytesIO(data)) as im:
        require(im.size == (640,800), "REFERENCE_SIZE")
        # Same crop on both phases; remove pre-existing labels and anatomy tile.
        for n, phase in enumerate(("Inicio", "Final")):
            crop = im.crop((n*320, 215, (n+1)*320, 561)).convert("RGB")
            b = io.BytesIO()
            crop.save(b, format="PNG")
            refs[phase] = b.getvalue()
    require(sha(refs["Inicio"]) != sha(refs["Final"]), "DUPLICATE_PHASE")
    return refs

def prompt(phase):
    pose = ("barbell lowered close to mid chest, elbows bent, wrists stacked above forearms" if phase == "Inicio"
            else "barbell raised above chest, elbows extended without hyperextension, wrists neutral")
    return ("Create a premium realistic instructional sports photograph based on the body pose and camera in image 0. "
            "Adult male athlete, plain black sportswear, dark gym, restrained vertical green lighting, warm gold accents. "
            "Flat barbell bench press using ONE straight horizontal barbell with symmetrical plates and a safe bench rack. "
            "Both hands hold the same bar with a closed overhand grip, feet planted, head and upper back supported. "
            "The full barbell, bench and athlete are visible; realistic proportions and plausible contact, no spotter. "
            "Match camera, athlete, equipment and foot placement in both phases. "
            "Neutral branding-free scene, no logos, lettering, labels or anatomical inset. "
            "Photographic composition with the exercise prominent and no unnecessary empty space. Phase: " + pose + ".")

def save_phase(out, phase, data, key):
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    bundle = io.BytesIO()
    with tarfile.open(fileobj=bundle, mode="w:gz") as tar:
        entry = tarfile.TarInfo(phase + ".png"); entry.size = len(data)
        tar.addfile(entry, io.BytesIO(data))
    iv = os.urandom(12)
    sealed = AESGCM(key).encrypt(iv, bundle.getvalue(), None)
    with (out / (phase + ".enc")).open("xb") as f:
        f.write(iv + sealed[-16:] + sealed[:-16])

def generate(refs, out, token, key, session, *, free_confirmed):
    require(free_confirmed is True, "FREE_PLAN_CONFIRMATION_REQUIRED")
    require(bool(token) and len(key) == 32, "SECRET_INVALID")
    require(ESTIMATED_NEURONS <= 10000, "ESTIMATE_OVER_DAILY_FREE_LIMIT")
    require(set(refs) == {"Inicio","Final"}, "REFERENCE_SET_INVALID")
    # One request per phase, no automatic retries or redirects; failed phase stops.
    for phase in ("Inicio", "Final"):
        require(not (out / (phase + ".enc")).exists(), "OUTPUT_ALREADY_EXISTS")
    for phase in ("Inicio", "Final"):
        print("REQUEST_ATTEMPT:" + phase, flush=True)
        response = session.post(URL, headers={"Authorization":"Bearer "+token},
            data={"prompt":prompt(phase),"width":str(WIDTH),"height":str(HEIGHT),"steps":str(STEPS),"seed":"72504","guidance":"4"},
            files={"input_image_0":("reference.png",refs[phase],"image/png")},timeout=(15,150),allow_redirects=False)
        if response.status_code != 200:
            try:
                codes = [str(e.get("code","unknown"))[:24] for e in response.json().get("errors",[])]
            except (ValueError,AttributeError,TypeError):
                codes = []
            # Do not log provider text, credentials, images or unsafe input.
            print(json.dumps({"phase":phase,"http":response.status_code,"codes":codes,"retry":False}),flush=True)
            raise RuntimeError("PROVIDER_REJECTED_STOP")
        payload = response.json()
        require(payload.get("success") is True,"PROVIDER_UNSUCCESSFUL_STOP")
        encoded = payload["result"]["image"]
        require(isinstance(encoded,str) and len(encoded)<=MAX_IMAGE_BYTES*2,"IMAGE_RESPONSE_SIZE")
        raw = base64.b64decode(encoded,validate=True)
        require(100<len(raw)<=MAX_IMAGE_BYTES,"IMAGE_SIZE")
        with Image.open(io.BytesIO(raw)) as im:
            require(im.size==(WIDTH,HEIGHT),"OUTPUT_DIMENSIONS_UNEXPECTED")
            im.load()
            b=io.BytesIO(); im.convert("RGB").save(b,format="PNG")
        save_phase(out,phase,b.getvalue(),key)
        print("ENCRYPTED_AND_SAVED:"+phase,flush=True)

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--repo",type=Path,required=True);p.add_argument("--out",type=Path,required=True)
    p.add_argument("--generate",action="store_true")
    a=p.parse_args()
    require(not a.out.resolve().is_relative_to(a.repo.resolve()),"OUTPUT_OUTSIDE_REPO_REQUIRED")
    refs=prepare(a.repo)
    print(json.dumps({"target":TARGET,"reference_sha256":SOURCE_SHA,"estimated_neurons":ESTIMATED_NEURONS,"model":MODEL,
                      "generation_authorized":a.generate,"publication":False,"review_required":True}),flush=True)
    if not a.generate:
        return
    import requests
    from requests.adapters import HTTPAdapter
    a.out.mkdir(parents=True,exist_ok=False)
    with requests.Session() as session:
        session.mount("https://",HTTPAdapter(max_retries=0))
        generate(refs,a.out,os.environ["CF_TOKEN"],bytes.fromhex(os.environ["ARTIFACT_KEY"]),session,
                 free_confirmed=os.environ.get("FREE_PLAN_CONFIRMED")=="true")

if __name__=="__main__":
    main()
