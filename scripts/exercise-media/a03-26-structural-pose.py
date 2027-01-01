#!/usr/bin/env python3
"""Offline structural evidence, not a generator, publisher or exercise approval."""
import argparse, base64, hashlib, importlib.util, io, json, math, re, time
from pathlib import Path
from PIL import Image
import numpy as np

HERE=Path(__file__).parent
BASE="c080df822122c047b2c7d2c95cf854b299eb23aa"
EXTRA={
 "IBF-CURL-DE-BICEPS-CON-MANCUERNAS":"4bbdffe95d8b3324ee7eb70f7a1f73400717b4b74890180fe950f3e92cd83328",
 "IBF-PESO-MUERTO-RUMANO-CON-MANCUERNAS":"e804560ff8fed337647f9e56dcf7ebdaeecf09c79b71b022156bb84a9dee34f5",
 "IBF-FLEXION-DE-BRAZOS":"7a1eb670b632862dc3b8f777a0606193662eb9589121e8ca149c6ca3e6878ee9"}
VENDOR={"start":"48c5a209b8680a248517ca4af768fdd9db7b991484fc0fefb50b7e590f95df6c",
        "peak":"83de2dbaaf9f6cbc1555ca141c673f731fef3beca99b55ab30f001877ce8d0f5"}
JOINTS={"left_shoulder":11,"right_shoulder":12,"left_elbow":13,"right_elbow":14,"left_wrist":15,"right_wrist":16,
        "left_hip":23,"right_hip":24,"left_knee":25,"right_knee":26,"left_ankle":27,"right_ankle":28,"left_foot":31,"right_foot":32}
def require(ok, code):
    if not ok: raise ValueError(code)
def sha(data):return hashlib.sha256(data).hexdigest()
def canon(x):return json.dumps(x,sort_keys=True,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode()
def load_prior():
    s=importlib.util.spec_from_file_location("a0325",HERE/"a03-25-reference-intelligence.py")
    m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m

def inventory(repo):
    root=repo/"scripts/exercise-media/approved"; rows=[]; files=sorted(root.glob("*/approved-batch.json"))
    for f in files:
        entries=json.loads(f.read_text(encoding="utf-8"))["items"]
        for i,row in enumerate(entries):
            h=row["media"]["movement"]["sha256"]
            require(re.fullmatch("[0-9a-f]{64}",h) and row.get("human_approved") is True,"APPROVAL_INVALID")
            rows.append([f.parent.name,i,row])
    require(len(files)==41 and len(rows)==159,"APPROVAL_COUNT_CHANGED")
    return sha(canon(rows))

def source(repo,id,expected):
    f=repo/"scripts/exercise-media/approved"/id/"approved-batch.json"
    rows=json.loads(f.read_text(encoding="utf-8"))["items"]
    matches=[r for r in rows if r["exercise_id"]==id and r["media"]["movement"]["sha256"]==expected and r["human_approved"] is True]
    require(len(matches)==1,"REFERENCE_NOT_APPROVED")
    r=matches[0];p=repo/r["local_path"]
    data=p.read_bytes() if p.is_file() else base64.b64decode("".join((repo/x).read_text().strip() for x in r["source_base64_parts"]),validate=True)
    require(sha(data)==expected,"REFERENCE_HASH_MISMATCH");return data

def coordinates(detector,panel):
    w,h=panel.size
    result=detector.detector.detect(detector.mp.Image(image_format=detector.mp.ImageFormat.SRGB,data=np.asarray(panel.convert("RGB"))))
    require(len(result.pose_landmarks)==1,"POSE_COUNT_UNCERTAIN")
    ls=result.pose_landmarks[0];out={}
    for name,i in JOINTS.items():
        p=ls[i];v=[float(p.x),float(p.y),float(p.visibility),float(p.presence)]
        require(all(math.isfinite(x) and 0<=x<=1 for x in v),"POINT_INVALID:"+name)
        require(min(v[2:])>=.75,"LANDMARK_UNCERTAIN:"+name)
        out[name]=v
    return {"size":[w,h],"points":out}

def midpoint(p,name):
    return [(p["left_"+name][i]+p["right_"+name][i])/2 for i in range(2)]
def torso_degrees(c):
    p=c["points"];w,h=c["size"];s=midpoint(p,"shoulder");hip=midpoint(p,"hip")
    return math.degrees(math.atan2(abs((s[0]-hip[0])*w),abs((s[1]-hip[1])*h)))
def extension_screen(id,a,b,ca,cb):
    # Conservative reference-specific 2D checks; no clinical or universal claim.
    if id=="IBF-CURL-DE-BICEPS-CON-MANCUERNAS":
        ok=min(a["elbow"])>=155 and max(b["elbow"])<=75 and min(x-y for x,y in zip(a["elbow"],b["elbow"]))>=70 and abs(a["hip_y"]-b["hip_y"])<=.05
    elif id=="IBF-PESO-MUERTO-RUMANO-CON-MANCUERNAS":
        ok=min(a["elbow"]+b["elbow"])>=145 and min(a["knee"])>=155 and min(b["knee"])>=120 and torso_degrees(cb)-torso_degrees(ca)>=20
    else:return "DEFER_UNCALIBRATED_PROFILE"
    return "SCREEN_PASS_ONLY" if ok else "REJECT"

def evidence_pair(data,detector,previous,id):
    with Image.open(io.BytesIO(data)) as im:
        require(im.size==(640,800),"REFERENCE_DIMENSIONS_INVALID")
        panels=[im.crop((x,0,x+320,800)) for x in (0,320)]
    a,b=[detector.measure(p) for p in panels];ca,cb=[coordinates(detector,p) for p in panels]
    if id in EXTRA:
        decision=extension_screen(id,a,b,ca,cb)
    else:decision=previous.screen(id,a,b)["decision"]
    # The hash binds the measured coordinates to source pixels; no image or provider payload emitted.
    return {"schema":"iberfit.pose.evidence.v1","exercise_id":id,"source_sha256":sha(data),
            "model_sha256":previous.MODEL_SHA256,"source_kind":"approved_composed_reference",
            "phases":{"start":ca,"final":cb},"phase_metrics":{"start_elbow":a["elbow"],"final_elbow":b["elbow"],
            "start_torso":torso_degrees(ca),"final_torso":torso_degrees(cb)},"decision":decision,
            "structural_adapter":"NOT_VERIFIED","generation_authorized":False,"publishable":False}

def derived_metrics(c,previous):
    w,h=c["size"];p=c["points"]
    def xy(name):return np.array([p[name][0]*w,p[name][1]*h])
    def angles(a,b,z):return [previous.joint_angle(xy(side+"_"+a),xy(side+"_"+b),xy(side+"_"+z)) for side in ("left","right")]
    return {"size":c["size"],"elbow":angles("shoulder","elbow","wrist"),"knee":angles("hip","knee","ankle"),
            "knee_gap":abs(p["left_knee"][0]-p["right_knee"][0]),"hip_y":midpoint(p,"hip")[1],
            "min_visibility":min(v[2] for v in p.values()),"min_presence":min(v[3] for v in p.values())}

def validate_evidence(e,id,source_hash,model_hash):
    require(e.get("exercise_id")==id and e.get("source_sha256")==source_hash and e.get("model_sha256")==model_hash,"EVIDENCE_BINDING_MISMATCH")
    require(e.get("source_kind")=="approved_composed_reference" and e.get("decision")=="SCREEN_PASS_ONLY","EVIDENCE_NOT_CALIBRATED")
    require(e.get("generation_authorized") is False and e.get("publishable") is False and e.get("structural_adapter")=="NOT_VERIFIED","UNAUTHORIZED_STATE")
    phases=e["phases"];require(set(phases)=={"start","final"},"PHASES_INVALID")
    for c in phases.values():
        require(c["size"]==[320,800] and set(c["points"])==set(JOINTS),"STRUCTURE_INVALID")
        for p in c["points"].values():require(len(p)==4 and all(type(x) in (int,float) and math.isfinite(x) and 0<=x<=1 for x in p) and min(p[2:])>=.75,"POINT_INVALID")
    require(canon(phases["start"])!=canon(phases["final"]),"DUPLICATE_PHASE")
    previous=load_prior();a,b=[derived_metrics(phases[k],previous) for k in ("start","final")]
    decision=extension_screen(id,a,b,phases["start"],phases["final"]) if id in EXTRA else previous.screen(id,a,b)["decision"]
    require(decision=="SCREEN_PASS_ONLY","STRUCTURAL_PHASE_MISMATCH")
    return sha(canon(e))

def layout_policy(repo,previous):
    c=json.loads((repo/"scripts/exercise-media/contract.json").read_text())["media_contract"]["visual_system"]
    ref=previous.PROFILES["anatomy_width_fraction_of_card"]
    official=(c["anatomy_inset"]["width_percent_min"]/100,c["anatomy_inset"]["width_percent_max"]/100)
    # Existing reference estimates appear inconsistent; don't silently override production contract.
    return {"reference_fraction":ref,"contract_fraction":official,"decision":"DEFER_LAYOUT_CONTRACT_CONFLICT" if max(ref[0],official[0])>min(ref[1],official[1]) else "MANUAL_PIXEL_REVIEW_REQUIRED",
            "wall_logo":"same relative coordinates; never relocate for visibility","output_created":False}

def provider_gate():
    # No request transport exists. A user-supplied bool or token cannot override this.
    return {"provider":"@cf/black-forest-labs/flux-2-klein-4b","reference_image_conditioning":"DOCUMENTED",
            "dedicated_pose_conditioning":"UNVERIFIED","account_free_only":"UNVERIFIED",
            "positive_pullup":"UNAVAILABLE","decision":"BLOCKED","generation_requests":0,"publishable":False}

def run(repo,model,rejected=None):
    import copy
    start=time.monotonic();p=load_prior();baseline=p.run(repo,model,rejected)
    require(baseline["generation_authorized"] is False,"PRIOR_GATE_FAILED")
    inv=inventory(repo);require(inv==INVENTORY_SHA,"APPROVAL_INVENTORY_CHANGED")
    d=p.Detector(model);reports={};checks=0
    def check(ok,code):
        nonlocal checks
        require(ok,code);checks+=1
    def reject(fn):
        try:fn()
        except (ValueError,KeyError,TypeError):check(True,"REJECT");return
        raise ValueError("INVALID_EVIDENCE_ACCEPTED")
    try:
        old=p.prior()
        for id in list(old.REFS)+list(EXTRA):
            data=p.reference_bytes(repo,old,id) if id in old.REFS else source(repo,id,EXTRA[id])
            try:e=evidence_pair(data,d,p,id)
            except ValueError as err:
                require(id in EXTRA,"MASTER_REFERENCE_FAILED:"+str(err));reports[id]={"decision":"DEFER","reason":str(err)};continue
            if e["decision"]!="SCREEN_PASS_ONLY":
                reports[id]={"decision":e["decision"],"metrics":e["phase_metrics"]};continue
            digest=validate_evidence(e,id,sha(data),p.MODEL_SHA256);check(len(digest)==64,"EVIDENCE_HASH_INVALID")
            bad=copy.deepcopy(e);bad["phases"]["final"]=bad["phases"]["start"];reject(lambda:validate_evidence(bad,id,sha(data),p.MODEL_SHA256))
            bad=copy.deepcopy(e);bad["source_sha256"]="0"*64;reject(lambda:validate_evidence(bad,id,sha(data),p.MODEL_SHA256))
            bad=copy.deepcopy(e);bad["generation_authorized"]=True;reject(lambda:validate_evidence(bad,id,sha(data),p.MODEL_SHA256))
            bad=copy.deepcopy(e);bad["phases"]["start"],bad["phases"]["final"]=bad["phases"]["final"],bad["phases"]["start"];reject(lambda:validate_evidence(bad,id,sha(data),p.MODEL_SHA256))
            bad=copy.deepcopy(e);bad["phases"]["start"]["points"]["left_wrist"][2]=.1;reject(lambda:validate_evidence(bad,id,sha(data),p.MODEL_SHA256))
            bad=copy.deepcopy(e);bad["model_sha256"]="0"*64;reject(lambda:validate_evidence(bad,id,sha(data),p.MODEL_SHA256))
            reports[id]={"decision":e["decision"],"pose_evidence_sha256":digest,"metrics":e["phase_metrics"],"structural_evidence":e}
        path=repo/"public/vendor/repdb/images/flat"
        vendor={}
        for phase,expected in VENDOR.items():
            data=(path/f"pull-up-{phase}.webp").read_bytes();check(sha(data)==expected,"VENDOR_REFERENCE_CHANGED")
            try:
                m=d.measure(Image.open(io.BytesIO(data)));vendor[phase]={"elbow":m["elbow"],"visibility":m["min_visibility"]}
            except ValueError as err:vendor[phase]={"decision":"DEFER","reason":str(err)}
        vendor["decision"]="DEFER_NOT_POSITIVE_CONTROL";vendor["limitations"]=["rear-view hides chin","bar position differs between phases","no independent rights/technical clearance for conditioning"]
        check(vendor["decision"].startswith("DEFER"),"VENDOR_PROMOTED")
        layout=layout_policy(repo,p);check(not layout["output_created"],"LAYOUT_WRITE")
        check(provider_gate()["generation_requests"]==0,"NETWORK_INFERENCE")
    finally:d.close()
    return {"schema":"iberfit.a03.26.offline.v1","prior_checks":baseline["prior_checks"]+baseline["new_checks"],"new_checks":checks,
            "approval_entries":159,"approval_inventory_sha256":inv,"approved_reference_results":reports,"vendor_pullup":vendor,"layout":layout,"provider":provider_gate(),"generation_authorized":False,"publishable":False,"seconds":round(time.monotonic()-start,2)}

INVENTORY_SHA="b420beb2258a5384ede84262f755acbf74acdab153b882ed213e9df94b5efa06"
if __name__=="__main__":
    a=argparse.ArgumentParser();a.add_argument("--repo",type=Path,required=True);a.add_argument("--model",type=Path,required=True);a.add_argument("--rejected",type=Path);v=a.parse_args()
    print(json.dumps(run(v.repo,v.model,v.rejected),sort_keys=True,allow_nan=False))
