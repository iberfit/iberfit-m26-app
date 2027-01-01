#!/usr/bin/env python3
"""A03.27+ isolated offline factory. No transport, tokens, publishing or approval authority."""
import argparse, copy, hashlib, importlib.util, io, json, math, re
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

BASE="cfaede5db447824789d50f092b36848bbbdf4990"
INVENTORY="b420beb2258a5384ede84262f755acbf74acdab153b882ed213e9df94b5efa06"
LOGO="d4707b688db39e11fee7d027bf9d3f2514225dfc806797ae3f9379d710ef07aa"
MASTER="b74f8de6b50e484fa11b5d6c928b681d4b63451ad5909d81630123603e44e0bb"
REFS={
 "IBF-ADUCCION-DE-CADERA-EN-MAQUINA":("4b331441c8f7240bc97dddacb94af8273d5dbdcd74947d543662f38aece72b4c",(461,21,623,165)),
 "IBF-SENTADILLA-FRONTAL-CON-BARRA":("4f04b6fa1c58b8e5b4cb104746bf061efd1a617402a505ed98ccb097d17660da",(464,29,617,177)),
 "IBF-SENTADILLA-GOBLET":("d97df4fe70655937634fa52b8322c9a88f20339f7384dbccdda627c7d4e44d5b",(455,44,605,205))}
def require(ok,why):
    if not ok:raise ValueError(why)
def canon(x):return json.dumps(x,sort_keys=True,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode()
def sha(x):return hashlib.sha256(x).hexdigest()
def valid_hash(x):return isinstance(x,str) and re.fullmatch(r"[0-9a-f]{64}",x) is not None
def read_inventory(repo):
    files=sorted((repo/"scripts/exercise-media/approved").glob("*/approved-batch.json"));rows=[]
    for f in files:
        for i,r in enumerate(json.loads(f.read_text(encoding="utf-8"))["items"]):
            require(r.get("human_approved") is True and valid_hash(r["media"]["movement"]["sha256"]),"APPROVAL_INVALID")
            rows.append([f.parent.name,i,r])
    require(len(files)==41 and len(rows)==159 and sha(canon(rows))==INVENTORY,"APPROVAL_INVENTORY_CHANGED")
    return rows
def queue(repo):
    rows=read_inventory(repo);cat=json.loads((repo/"public/vendor/repdb/iberfit-canonical-media-map-v1.json").read_text(encoding="utf-8"))["items"]
    by={}
    for _,_,r in rows:by.setdefault(r["exercise_id"],[]).append(r)
    ids=[r["iberfit_id"] for r in cat];require(len(ids)==len(set(ids))==367,"CATALOG_DRIFT")
    jobs=[]
    for r in cat:
        id=r["iberfit_id"];approved=by.get(id,[]);hashes=sorted({a["media"]["movement"]["sha256"] for a in approved})
        status=("APPROVAL_VERSION_REVIEW" if len(hashes)>1 else "APPROVED_PROTECTED") if approved else ("EXTERNAL_REFERENCE" if r.get("image_paths") else "NO_VISUAL_REFERENCE")
        pr={"APPROVED_PROTECTED":0,"APPROVAL_VERSION_REVIEW":3,"EXTERNAL_REFERENCE":2,"NO_VISUAL_REFERENCE":1}[status]
        jobs.append({"exercise_id":id,"name":r["iberfit_name_es"],"status":status,"priority":pr,"approved_hashes":hashes,
                     "anatomy":anatomy_targets(approved),"generation_authorized":False,"publishable":False})
    jobs.sort(key=lambda x:(x["priority"]==0,x["priority"],x["exercise_id"]))
    return {"inventory":INVENTORY,"catalog_count":len(ids),"unknown_approved_ids":sorted(set(by)-set(ids)),"jobs":jobs}
def anatomy_targets(rows):
    profiles=[]
    for r in rows:
        m=r["media"].get("muscleZones",{});p=m.get("primary");s=m.get("secondary")
        if isinstance(p,list) and p and isinstance(s,list) and all(isinstance(x,str) and x.strip() for x in p+s):
            v={"primary":sorted(set(p)),"secondary":sorted(set(s))}
            if v not in profiles:profiles.append(v)
    if len(profiles)==1:return {"state":"APPROVED_METADATA_ONLY","targets":profiles[0]}
    return {"state":"DEFER_CONFLICT" if len(profiles)>1 else "DEFER_NO_TARGETS","targets":None}
def reference_profile(ref_bytes):
    require(set(ref_bytes)==set(REFS),"REFERENCE_SET_MISMATCH")
    result={}
    for id,(h,box) in REFS.items():
        data=ref_bytes[id];require(sha(data)==h,"REFERENCE_HASH_MISMATCH")
        with Image.open(io.BytesIO(data)) as im:require(im.size==(640,800),"REFERENCE_SIZE");im.verify()
        result[id]={"annotation":box,"width_fraction_full_card":round((box[2]-box[0])/640,4)}
    # Observed dual-mannequin region is not the production single-inset contract.
    return {"measurements":result,"experimental_width_fraction_full_card":[.23,.26],
            "production_contract_fraction":[.12,.16],"production_contract_changed":False,
            "annotation_method":"manual approximate pixel rectangle, not segmentation","requires_owner_review":True}
def rect(r,w=640,h=1600):
    require(isinstance(r,(list,tuple)) and len(r)==4 and all(type(x) is int for x in r),"RECT_INVALID")
    x,y,X,Y=r;require(0<=x<X<=w and 0<=y<Y<=h,"RECT_OUTSIDE");return tuple(r)
def overlaps(a,b):return a[0]<b[2] and a[2]>b[0] and a[1]<b[3] and a[3]>b[1]
def contains(a,b):return a[0]<=b[0] and a[1]<=b[1] and a[2]>=b[2] and a[3]>=b[3]
def layout(meta):
    require(set(meta["phases"])=={"start","final"},"PHASE_SET")
    wall=rect(meta["wall_box"]);require(.18<= (wall[2]-wall[0])/640<=.26,"WALL_SCALE")
    out={}
    for phase in ("start","final"):
        e=meta["phases"][phase];require(e["clean_raw_panel"] is True,"CLEAN_PANEL_REQUIRED")
        body=rect(e["body"]);equipment=[rect(r) for r in e["equipment"]];face=rect(e["face"])
        require(bool(equipment) and contains(body,face),"PROTECTION_EVIDENCE_REQUIRED")
        protected=[body,face,*equipment];label=rect(e["label"]);shirt=rect(e["shirt"])
        require(contains(body,shirt) and not overlaps(shirt,face) and not any(overlaps(shirt,x) for x in equipment),"SHIRT_UNSAFE")
        require(label[2]-label[0]>=120 and label[3]-label[1]>=44 and not any(overlaps(label,x) for x in protected),"LABEL_UNSAFE")
        require(not overlaps(wall,label),"WALL_LABEL_COLLISION")
        inset=None
        if phase=="final":
            inset=rect(e["anatomy"]);frac=(inset[2]-inset[0])/1280
            require(.23<=frac<=.26 and inset[0]>=280 and inset[1]<=160,"DUAL_ANATOMY_PROFILE")
            require(not any(overlaps(inset,x) for x in protected+[label,wall]),"ANATOMY_COLLISION")
        out[phase]={"label":label,"shirt":shirt,"anatomy":inset,"wall":wall,"wall_visible":not any(overlaps(wall,x) for x in protected)}
    return out
def decode(data,size=None):
    with Image.open(io.BytesIO(data)) as im:
        require(im.width*im.height<=4_000_000 and (size is None or im.size==size),"IMAGE_DIMENSIONS")
        im.load();return im.convert("RGBA")
def compose_preview(panels,logo,anatomy,meta,targets,*,fixture=False):
    # Only private review output: this function has no disk writes or publication transport.
    require(fixture,"REAL_CANDIDATE_BLOCKED_UNTIL_CERTIFICATION")
    require(meta["source_kind"]=="synthetic_test","SOURCE_KIND")
    require(set(panels)=={"start","final"} and sha(panels["start"])!=sha(panels["final"]),"DUPLICATE_PHASE")
    require(meta["identity_reference_sha256"]==MASTER and meta["identity_and_scene_reviewed"] is True,"IDENTITY_REVIEW_REQUIRED")
    require(meta["structural_reviewed"] is True and meta["equipment_reviewed"] is True,"STRUCTURAL_REVIEW_REQUIRED")
    require(sha(logo)==LOGO,"LOGO_HASH")
    a=meta["anatomy"];require(a["exercise_id"]==meta["exercise_id"] and a["sha256"]==sha(anatomy) and a["reviewed"] is True and a["rights_verified"] is True,"ANATOMY_EVIDENCE")
    require(targets["state"]=="APPROVED_METADATA_ONLY" and a["targets"]==targets["targets"],"ANATOMY_TARGET_MISMATCH")
    for p,data in panels.items():require(meta["phases"][p]["sha256"]==sha(data),"PIXEL_HASH_MISMATCH")
    plan=layout(meta);canvas=Image.new("RGBA",(1280,1600));mark=decode(logo);tile=decode(anatomy)
    def place(dest,asset,box,opacity=1):
        image=asset.copy();image.thumbnail((box[2]-box[0],box[3]-box[1]),Image.Resampling.LANCZOS)
        if opacity!=1:image.putalpha(image.getchannel("A").point(lambda x:int(x*opacity)))
        dest.alpha_composite(image,((box[0]+box[2]-image.width)//2,(box[1]+box[3]-image.height)//2))
    for i,p in enumerate(("start","final")):
        dest=decode(panels[p],(640,1600));q=plan[p]
        if q["wall_visible"]:place(dest,mark,q["wall"],.09)
        place(dest,mark,q["shirt"])
        if q["anatomy"]:place(dest,tile,q["anatomy"])
        d=ImageDraw.Draw(dest);b=q["label"];font=ImageFont.truetype("DejaVuSans.ttf",30)
        d.rounded_rectangle(b,radius=22,fill="#0b1310",outline="#c5a059",width=2)
        d.text(((b[0]+b[2])/2,(b[1]+b[3])/2),"Inicio" if i==0 else "Final",font=font,anchor="mm",fill="#d7ba7c")
        canvas.paste(dest,(i*640,0))
    result={}
    for name,im in (("master",canvas),("delivery",canvas.resize((640,800),Image.Resampling.LANCZOS))):
        buf=io.BytesIO();im.convert("RGB").save(buf,format="WEBP",quality=93,method=4);result[name]=buf.getvalue()
    receipt={"exercise_id":meta["exercise_id"],"source_kind":meta["source_kind"],"master_sha256":sha(result["master"]),"delivery_sha256":sha(result["delivery"]),"metadata_sha256":sha(canon(meta)),"state":"TEST_ONLY" if fixture else "REVIEW_REQUIRED","publishable":False,"human_approved":False}
    return result,receipt
def review_record(receipt,decision):
    require(receipt["state"]=="REVIEW_REQUIRED" and receipt["source_kind"]=="reviewed_raw_candidate","NOT_REAL_CANDIDATE")
    require(decision["exercise_id"]==receipt["exercise_id"] and decision["delivery_sha256"]==receipt["delivery_sha256"] and decision["metadata_sha256"]==receipt["metadata_sha256"],"REVIEW_HASH_MISMATCH")
    require(decision["decision"] in ("rejected","approve_requested") and isinstance(decision["reviewer"],str) and decision["reviewer"].strip(),"REVIEW_INVALID")
    # Supplied record is untrusted until authenticated by a separate owner-controlled authority.
    return {"state":"REJECTED" if decision["decision"]=="rejected" else "PENDING_AUTHENTICATED_OWNER_APPROVAL","publishable":False,"human_approved":False}
def provider_gate():
    return {"provider":"@cf/black-forest-labs/flux-2-klein-4b","zero_cost_cap_verified":False,"effective_pose_conditioning_verified":False,"positive_pullup_verified":False,"request_transport":False,"max_requests":0,"generation_authorized":False,"publishable":False}
def structural_packet(refs,model):
    # Actual extraction from approved pixels, not a generated or fabricated positive control.
    path=Path(__file__).with_name("a03-26-structural-pose.py")
    spec=importlib.util.spec_from_file_location("a0326",path);prior=importlib.util.module_from_spec(spec);spec.loader.exec_module(prior)
    previous=prior.load_prior();detector=previous.Detector(model);packets={}
    try:
        for id,data in refs.items():
            e=prior.evidence_pair(data,detector,previous,id)
            digest=prior.validate_evidence(e,id,sha(data),previous.MODEL_SHA256)
            packets[id]={"source_sha256":sha(data),"evidence_sha256":digest,"coordinate_space":"normalized panel-local 2D",
                         "phases":e["phases"],"decision":"REFERENCE_ONLY","provider_adapter_verified":False,"generation_authorized":False}
    finally:detector.close()
    return packets

def selftest(repo,refs,logo):
    q=queue(repo);profile=reference_profile(refs);n=0
    def check(ok,why):
        nonlocal n
        require(ok,why);n+=1
    def reject(fn):
        try:fn()
        except (ValueError,KeyError,TypeError):check(True,"REJECT");return
        raise ValueError("NEGATIVE_ACCEPTED")
    counts={}
    for j in q["jobs"]:counts[j["status"]]=counts.get(j["status"],0)+1
    check(len(q["jobs"])==367 and counts=={"NO_VISUAL_REFERENCE":123,"EXTERNAL_REFERENCE":89,"APPROVAL_VERSION_REVIEW":3,"APPROVED_PROTECTED":152},"QUEUE_COVERAGE")
    check(all(not j["generation_authorized"] and not j["publishable"] for j in q["jobs"]),"QUEUE_UNSAFE")
    check(len(q["unknown_approved_ids"])==1,"UNKNOWN_APPROVAL")
    check(sha(canon(queue(repo)))==sha(canon(q)),"QUEUE_NONDETERMINISTIC")
    check(all(.23<=v["width_fraction_full_card"]<=.26 for v in profile["measurements"].values()),"REFERENCE_GEOMETRY")
    bad=dict(refs);bad[next(iter(bad))]=b"bad";reject(lambda:reference_profile(bad))
    def png(color,size):
        b=io.BytesIO();Image.new("RGBA",size,color).save(b,format="PNG");return b.getvalue()
    # Synthetic in-memory raster fixtures only, never a candidate, never saved or uploaded.
    panels={"start":png("#102018",(640,1600)),"final":png("#14241a",(640,1600))};tile=png("#30443a",(320,300))
    id="IBF-SENTADILLA-GOBLET";targets=next(j["anatomy"] for j in q["jobs"] if j["exercise_id"]==id)
    m={"exercise_id":id,"source_kind":"synthetic_test","identity_reference_sha256":MASTER,"identity_and_scene_reviewed":True,"structural_reviewed":True,"equipment_reviewed":True,"wall_box":[25,300,155,430],"anatomy":{"exercise_id":id,"sha256":sha(tile),"reviewed":True,"rights_verified":True,"targets":targets["targets"]},"phases":{}}
    for p in panels:m["phases"][p]={"sha256":sha(panels[p]),"clean_raw_panel":True,"body":[180,460,580,1500],"face":[310,470,420,610],"equipment":[[150,1300,180,1440]],"shirt":[350,680,384,714],"label":[25,35,190,95],"anatomy":[302,30,620,310]}
    result,receipt=compose_preview(panels,logo,tile,m,targets,fixture=True)
    check(decode(result["master"]).size==(1280,1600),"MASTER_SIZE");check(decode(result["delivery"]).size==(640,800),"DELIVERY_SIZE")
    check(receipt["state"]=="TEST_ONLY" and not receipt["publishable"],"FIXTURE_APPROVAL")
    check(layout(m)["start"]["wall"]==layout(m)["final"]["wall"],"WALL_DRIFT")
    b=copy.deepcopy(m);b["phases"]["final"]["equipment"].append([30,310,90,390])
    check(layout(b)["start"]["wall_visible"] and not layout(b)["final"]["wall_visible"] and layout(b)["start"]["wall"]==layout(b)["final"]["wall"],"OCCLUSION_SHIFT")
    for path,value in [(("anatomy","exercise_id"),"IBF-WRONG"),(("anatomy","sha256"),"0"*64),(("anatomy","reviewed"),False),(("anatomy","rights_verified"),False),(("anatomy","targets"),{}),(("phases","start","sha256"),"0"*64),(("phases","final","anatomy"),[300,20,460,150]),(("phases","final","anatomy"),[302,500,620,820]),(("phases","start","label"),[250,600,430,660]),(("phases","start","shirt"),[320,480,350,520]),(("phases","start","clean_raw_panel"),False),(("structural_reviewed",),False),(("identity_and_scene_reviewed",),False)]:
        b=copy.deepcopy(m);v=b
        for k in path[:-1]:v=v[k]
        v[path[-1]]=value;reject(lambda:compose_preview(panels,logo,tile,b,targets,fixture=True))
    reject(lambda:compose_preview(panels,b"bad",tile,m,targets,fixture=True))
    reject(lambda:compose_preview({"start":panels["start"],"final":panels["start"]},logo,tile,m,targets,fixture=True))
    reject(lambda:compose_preview(panels,logo,tile,m,targets))
    reject(lambda:review_record(receipt,{}))
    simulated={**receipt,"source_kind":"reviewed_raw_candidate","state":"REVIEW_REQUIRED"}
    decision={"exercise_id":id,"delivery_sha256":simulated["delivery_sha256"],"metadata_sha256":simulated["metadata_sha256"],"reviewer":"test","decision":"approve_requested"}
    check(review_record(simulated,decision)["state"]=="PENDING_AUTHENTICATED_OWNER_APPROVAL","APPROVAL_BYPASS")
    reject(lambda:review_record(simulated,{**decision,"delivery_sha256":"0"*64}))
    check(review_record(simulated,{**decision,"decision":"rejected"})["state"]=="REJECTED","REJECT_RECORD")
    check(provider_gate()["max_requests"]==0 and not provider_gate()["generation_authorized"],"COST_GUARD")
    return {"new_checks":n,"queue_counts":counts,"unknown_approved_ids":q["unknown_approved_ids"],"anatomy_metadata_available":sum(j["anatomy"]["state"]=="APPROVED_METADATA_ONLY" for j in q["jobs"]),"reference_profile":profile,"provider":provider_gate(),"generation_requests":0,"real_candidates":0,"publishable":False}
def repo_refs(repo):
    import base64
    rows=read_inventory(repo);out={}
    for id,(h,_) in REFS.items():
        matches=[r for _,_,r in rows if r["exercise_id"]==id and r["media"]["movement"]["sha256"]==h]
        require(len(matches)==1,"REFERENCE_APPROVAL_MISSING");r=matches[0];p=repo/r["local_path"]
        out[id]=p.read_bytes() if p.is_file() else base64.b64decode("".join((repo/x).read_text().strip() for x in r["source_base64_parts"]),validate=True)
    return out
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--repo",type=Path,required=True);p.add_argument("--reference-dir",type=Path);p.add_argument("--queue",action="store_true");p.add_argument("--model",type=Path);a=p.parse_args()
    if a.queue:out=queue(a.repo)
    else:
        refs={id:(a.reference_dir/f"{i}.webp").read_bytes() for i,id in enumerate(REFS)} if a.reference_dir else repo_refs(a.repo)
        logo=(a.reference_dir/"logo.png" if a.reference_dir else a.repo/"public/isotipo-iberfit.png").read_bytes()
        out=selftest(a.repo,refs,logo)
        if a.model:
            packets=structural_packet(refs,a.model);out["structural_packets"]=packets;out["structural_reference_count"]=len(packets)
        else:out["structural_reference_count"]=0
    print(json.dumps(out,sort_keys=True,ensure_ascii=False,allow_nan=False))
