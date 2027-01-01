#!/usr/bin/env python3
"""Experimental offline reference calibration. No generation or publication paths."""
import argparse, base64, hashlib, importlib.util, io, json, math, resource, time
from pathlib import Path
from PIL import Image
import numpy as np

MODEL_SHA256="59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a"
MODEL_URL="https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task"
REJECTED_SHA256="02f189a55fe3fe5f35f18431df902c9ac9c5393a939369dc9207ec87082cedbb"
SQUATS={"IBF-SENTADILLA-FRONTAL-CON-BARRA","IBF-SENTADILLA-GOBLET"}
ADDUCTION="IBF-ADUCCION-DE-CADERA-EN-MAQUINA"
PULLUP="IBF-DOMINADA-PRONADA"
INDICES=(11,12,13,14,15,16,23,24,25,26,27,28,31,32)
PROFILES={ # Measured on the three approved 640x800 compositions; not a universal template.
 "anatomy_width_fraction_of_card":(.22,.25),
 "anatomy_top_fraction":(.025,.06),
 "label_width_fraction_of_card":(.10,.14),
 "label_height_fraction_of_card":(.025,.045),
 "wall_mark":"fixed background coordinates, never reposition when occluded",
}
def require(ok,code):
    if not ok: raise ValueError(code)
def sha(data): return hashlib.sha256(data).hexdigest()
def prior():
    f=Path(__file__).with_name("a03-24-quality.py")
    s=importlib.util.spec_from_file_location("a0324",f);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m

def reference_bytes(repo,old,id):
    folder,expected=old.REFS[id]
    manifest=repo/"scripts/exercise-media/approved"/folder/"approved-batch.json"
    rows=json.loads(manifest.read_text(encoding="utf-8"))["items"]
    row=next(x for x in rows if x["exercise_id"]==id and x["media"]["movement"]["sha256"]==expected)
    require(row["human_approved"] is True,"REFERENCE_NOT_APPROVED")
    path=repo/row["local_path"]
    data=path.read_bytes() if path.is_file() else base64.b64decode("".join((repo/x).read_text().strip() for x in row["source_base64_parts"]),validate=True)
    require(sha(data)==expected,"REFERENCE_HASH_MISMATCH")
    return data

def joint_angle(a,b,c):
    u=np.asarray(a)-b;v=np.asarray(c)-b
    den=float(np.linalg.norm(u)*np.linalg.norm(v))
    require(den>1e-6,"DEGENERATE_ANGLE")
    return float(np.degrees(np.arccos(np.clip(np.dot(u,v)/den,-1,1))))

class Detector:
    def __init__(self,path):
        require(sha(Path(path).read_bytes())==MODEL_SHA256,"UNPINNED_POSE_MODEL")
        import mediapipe as mp
        require(mp.__version__=="0.10.32","UNPINNED_MEDIAPIPE")
        self.mp=mp
        opts=mp.tasks.vision.PoseLandmarkerOptions(
            base_options=mp.tasks.BaseOptions(model_asset_path=str(path),delegate=mp.tasks.BaseOptions.Delegate.CPU),
            running_mode=mp.tasks.vision.RunningMode.IMAGE,num_poses=2,
            min_pose_detection_confidence=.5,min_pose_presence_confidence=.5,
            output_segmentation_masks=True)
        self.detector=mp.tasks.vision.PoseLandmarker.create_from_options(opts)
    def close(self): self.detector.close()
    def measure(self,panel):
        w,h=panel.size
        require(100<=w<=1600 and 200<=h<=2000,"PANEL_SIZE_UNSUPPORTED")
        rgb=np.asarray(panel.convert("RGB"))
        result=self.detector.detect(self.mp.Image(image_format=self.mp.ImageFormat.SRGB,data=rgb))
        require(len(result.pose_landmarks)==1,"POSE_COUNT_UNCERTAIN")
        require(result.segmentation_masks is not None and len(result.segmentation_masks)==1,"MASK_UNAVAILABLE")
        ls=result.pose_landmarks[0]
        require(len(ls)==33,"LANDMARK_COUNT_INVALID")
        points={i:(float(ls[i].x*w),float(ls[i].y*h)) for i in INDICES}
        for i,(x,y) in points.items():
            v,p=ls[i].visibility,ls[i].presence
            require(all(math.isfinite(a) for a in (x,y,v,p)) and v>=.75 and p>=.75,"LANDMARK_UNCERTAIN:"+str(i))
            require(0<=x<w and 0<=y<h,"LANDMARK_OUTSIDE_FRAME:"+str(i))
        mask=result.segmentation_masks[0].numpy_view().copy()
        if mask.ndim==3 and mask.shape[2]==1:mask=mask[:,:,0]
        require(mask.shape==(h,w) and np.isfinite(mask).all(),"MASK_INVALID")
        midhip=(points[23][1]+points[24][1])/2
        return {"size":[w,h],"elbow":[joint_angle(points[11],points[13],points[15]),joint_angle(points[12],points[14],points[16])],
                "knee":[joint_angle(points[23],points[25],points[27]),joint_angle(points[24],points[26],points[28])],
                "knee_gap":abs(points[25][0]-points[26][0])/w,
                "hip_y":midhip/h,
                "min_visibility":min(float(ls[i].visibility) for i in INDICES),
                "min_presence":min(float(ls[i].presence) for i in INDICES),
                "mask":mask}

def metrics_ok(m):
    require(len(m.get("size",[]))==2 and all(type(x) is int and x>0 for x in m["size"]),"METRICS_SIZE_INVALID")
    require(all(len(m.get(k,[]))==2 for k in ("elbow","knee")),"METRIC_ANGLES_MISSING")
    vals=[*m["elbow"],*m["knee"],m["hip_y"],m["knee_gap"],m["min_visibility"],m["min_presence"]]
    require(all(type(x) in (int,float) and math.isfinite(x) for x in vals),"METRICS_NOT_FINITE")
    require(all(0<=v<=180 for v in m["elbow"]+m["knee"]) and all(0<=m[k]<=1 for k in ("hip_y","knee_gap","min_visibility","min_presence")),"METRICS_OUT_OF_RANGE")
    require(m["min_visibility"]>=.75 and m["min_presence"]>=.75,"METRICS_UNCERTAIN")

def screen(id,a,b):
    """Conservative rejection screen, 2-D projection; never a technical approval."""
    for m in (a,b): metrics_ok(m)
    require(a["size"]==b["size"],"PHASE_FRAME_MISMATCH")
    reasons=[]
    if id in SQUATS:
        if min(a["knee"])<155:reasons.append("START_KNEE_NOT_EXTENDED")
        if max(b["knee"])>115:reasons.append("FINAL_KNEE_NOT_FLEXED")
        if min(x-y for x,y in zip(a["knee"],b["knee"]))<35:reasons.append("KNEE_TRAVEL_INSUFFICIENT")
        if b["hip_y"]-a["hip_y"]<.07:reasons.append("HIP_DESCENT_INSUFFICIENT")
    elif id==ADDUCTION:
        if a["knee_gap"]-b["knee_gap"]<.15:reasons.append("ADDUCTION_TRAVEL_INSUFFICIENT")
        if abs(a["hip_y"]-b["hip_y"])>.05:reasons.append("SEATED_HIP_DRIFT")
    elif id==PULLUP:
        if min(a["elbow"])<155:reasons.append("START_ELBOWS_NOT_EXTENDED")
        if max(b["elbow"])>115:reasons.append("FINAL_ELBOWS_NOT_FLEXED")
        if min(x-y for x,y in zip(a["elbow"],b["elbow"]))<35:reasons.append("ELBOW_TRAVEL_INSUFFICIENT")
        if a["hip_y"]-b["hip_y"]<.075:reasons.append("HIP_ASCENT_INSUFFICIENT")
    else:return {"decision":"DEFER","reasons":["UNVALIDATED_EXERCISE"],"publishable":False}
    return {"decision":"REJECT" if reasons else "SCREEN_PASS_ONLY","reasons":reasons,
            "equipment_chin_contact_and_identity":"INDEPENDENT_REVIEW_REQUIRED","publishable":False}

def analyze_pair(data,detector,id):
    with Image.open(io.BytesIO(data)) as im:
        require(im.size==(640,800),"REFERENCE_DIMENSIONS_INVALID")
        a=detector.measure(im.crop((0,0,320,800)))
        b=detector.measure(im.crop((320,0,640,800)))
    return a,b,screen(id,a,b)

def safe_layout(mask, equipment, *, equipment_reviewed=False, anatomy=False):
    """Select clear label/anatomy regions on a raw panel, no drawing or cropping.
    Equipment boxes must be independently measured in original panel pixels.
    No inferred equipment-only clearance or branding placement."""
    require(equipment_reviewed is True and bool(equipment),"EQUIPMENT_EVIDENCE_REQUIRED")
    require(mask.ndim==2 and np.isfinite(mask).all() and 0<=float(mask.min())<=float(mask.max())<=1,"MASK_INVALID")
    h,w=mask.shape
    require(100<=w<=1600 and 200<=h<=2000,"MASK_SIZE_UNSUPPORTED")
    old=prior()
    protect=[old.box(r,w,h) for r in equipment]
    occupied=mask>=.15
    require(.03<=float(occupied.mean())<=.90,"MASK_OCCUPANCY_UNCERTAIN")
    margin=max(4,round(w*.025))
    def clear(r):
        x,y,x2,y2=r
        a,b,c,d=max(0,x-margin),max(0,y-margin),min(w,x2+margin),min(h,y2+margin)
        return not occupied[b:d,a:c].any() and not any(old.overlap((a,b,c,d),p) for p in protect)
    def region(width,height,xs,ys):
        rw,rh=round(w*width),round(h*height)
        for y in ys:
            for x in xs:
                r=(round(w*x),round(h*y),round(w*x)+rw,round(h*y)+rh)
                if r[2]<=w and r[3]<=h and clear(r):return r
        raise ValueError("NO_SAFE_OVERLAY_ZONE")
    inset=region(.46,.18,[.49,.46],[.03,.05,.07]) if anatomy else None
    if inset:protect.append(inset)
    label=region(.24,.038,[.09,.04,.36],[.16,.19,.13,.23,.10])
    return {"label_box":label,"anatomy_box":inset,"publishable":False}

def anatomy_contract(meta,data,id,primary,secondary):
    """Does not invent or re-use anatomy highlights; checks an independently reviewed asset."""
    require(meta.get("exercise_id")==id and meta.get("rights_verified") is True and meta.get("owner_approved") is True and meta.get("muscle_targets_reviewed") is True,"ANATOMY_APPROVAL_REQUIRED")
    require(meta.get("views")==["front","back"],"ANATOMY_VIEWS_REQUIRED")
    require(bool(primary) and sorted(meta.get("primary",[]))==sorted(primary) and sorted(meta.get("secondary",[]))==sorted(secondary),"ANATOMY_MUSCLE_MISMATCH")
    require(meta.get("sha256")==sha(data),"ANATOMY_HASH_MISMATCH")
    with Image.open(io.BytesIO(data)) as im:
        require(im.width>=280 and im.height>=240 and im.width<=2000 and im.height<=2000,"ANATOMY_RESOLUTION_INVALID")
        im.verify()
    return {"anatomy":"REVIEWED_ASSET_ONLY","publishable":False}

def summarize(a,b):return {key:[round(x,3) for x in val] if isinstance(val,list) else round(val,3) for key,val in a.items() if key!="mask"}, {key:[round(x,3) for x in val] if isinstance(val,list) else round(val,3) for key,val in b.items() if key!="mask"}

def run(repo,model,rejected):
    start=time.monotonic();old=prior()
    previous=old.selftest(repo=repo,rejected=rejected)
    require(previous["generation_requests"]==0 and previous["generation_authorized"] is False,"PRIOR_GATE_FAILED")
    detector=Detector(model);reports={};checks=0
    def check(ok,label):
        nonlocal checks
        require(bool(ok),label);checks+=1
    def rejects(fn,label):
        try:fn()
        except (ValueError,KeyError,TypeError):check(True,label);return
        check(False,label)
    try:
        for id in old.REFS:
            data=reference_bytes(repo,old,id);a,b,res=analyze_pair(data,detector,id)
            check(res["decision"]=="SCREEN_PASS_ONLY","APPROVED_REFERENCE_SCREEN:"+id)
            check(screen(id,b,a)["decision"]=="REJECT","SWAPPED_PHASES_NOT_REJECTED:"+id)
            check(screen(id,a,a)["decision"]=="REJECT","IDENTICAL_PHASES_NOT_REJECTED:"+id)
            check(float((a["mask"]>=.15).mean())>.03 and float((b["mask"]>=.15).mean())>.03,"REAL_MASK_EMPTY")
            reports[id]={"start":summarize(a,b)[0],"final":summarize(a,b)[1],"decision":res["decision"]}
        if rejected:
            data=Path(rejected).read_bytes();check(sha(data)==REJECTED_SHA256,"REJECTED_SOURCE_MISMATCH")
            a,b,res=analyze_pair(data,detector,PULLUP)
            check(res["decision"]=="REJECT","REJECTED_PAIR_NOT_CAUGHT")
            check("ELBOW_TRAVEL_INSUFFICIENT" in res["reasons"] and "HIP_ASCENT_INSUFFICIENT" in res["reasons"],"REJECTED_TRAVEL_NOT_CAUGHT")
            reports["REJECTED_PULLUP"]={"start":summarize(a,b)[0],"final":summarize(a,b)[1],**res}
        # Synthetic mask/layout regression without generating any file.
        m=np.zeros((800,320),dtype=np.float32);m[260:740,100:220]=1
        plan=safe_layout(m,[(0,230,320,242)],equipment_reviewed=True,anatomy=True)
        check(plan["anatomy_box"] is not None and not old.overlap(plan["label_box"],plan["anatomy_box"]),"SAFE_LAYOUT_FAILED")
        rejects(lambda:safe_layout(m,[],equipment_reviewed=False,anatomy=True),"UNVERIFIED_EQUIPMENT_ACCEPTED")
        m[0:260,:]=1
        rejects(lambda:safe_layout(m,[(0,230,320,242)],equipment_reviewed=True,anatomy=True),"OCCUPIED_OVERLAY_ACCEPTED")
        rejects(lambda:anatomy_contract({},b"",PULLUP,["dorsal ancho"],["biceps"]),"UNAPPROVED_ANATOMY_ACCEPTED")
        check(screen("UNKNOWN",a,b)["decision"]=="DEFER","UNKNOWN_EXERCISE_ACCEPTED")
        bad={**a,"min_visibility":.2}
        rejects(lambda:screen(PULLUP,bad,b),"LOW_CONFIDENCE_ACCEPTED")
        bad={**a,"hip_y":float("nan")}
        rejects(lambda:screen(PULLUP,bad,b),"NAN_ACCEPTED")
    finally:detector.close()
    return {"schema":"iberfit.a03.25.calibration.v1","prior_checks":previous["tests"],"new_checks":checks,
            "reference_hashes":5,"model_sha256":MODEL_SHA256,"detector_version":"0.10.32","reports":reports,
            "generation_requests":0,"generation_authorized":False,"publishable":False,
            "certification":"REFERENCE_CALIBRATION_ONLY; POSITIVE_PULLUP_NOT_AVAILABLE",
            "anatomy":"NO_REVIEWED_PULLUP_ASSET","peak_rss_kib":resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,"wall_seconds":round(time.monotonic()-start,2)}

if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--repo",type=Path,required=True);p.add_argument("--model",type=Path,required=True);p.add_argument("--rejected",type=Path);a=p.parse_args()
    print(json.dumps(run(a.repo,a.model,a.rejected),sort_keys=True))
