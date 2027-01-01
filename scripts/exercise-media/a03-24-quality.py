#!/usr/bin/env python3
"""A03.24 experimental offline gate. No network, inference, secrets or publishing."""
import argparse, copy, hashlib, json, math, tempfile
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageOps

ID = "IBF-DOMINADA-PRONADA"
REFS = {
 "IBF-ADUCCION-DE-CADERA-EN-MAQUINA": ("IBF-MANUAL-BATCH-20261007-B8-CERTIFIED", "4b331441c8f7240bc97dddacb94af8273d5dbdcd74947d543662f38aece72b4c"),
 "IBF-SENTADILLA-FRONTAL-CON-BARRA": ("IBF-MANUAL-BATCH-20261022-B9-APPROVED9", "4f04b6fa1c58b8e5b4cb104746bf061efd1a617402a505ed98ccb097d17660da"),
 "IBF-SENTADILLA-GOBLET": ("IBF-SENTADILLA-GOBLET", "d97df4fe70655937634fa52b8322c9a88f20339f7384dbccdda627c7d4e44d5b"),
}
MASTER = "b74f8de6b50e484fa11b5d6c928b681d4b63451ad5909d81630123603e44e0bb"
LOGO = "d4707b688db39e11fee7d027bf9d3f2514225dfc806797ae3f9379d710ef07aa"
REJECTED = "02f189a55fe3fe5f35f18431df902c9ac9c5393a939369dc9207ec87082cedbb"
POINTS = ("chin","left_shoulder","right_shoulder","left_elbow","right_elbow","left_wrist","right_wrist","left_hip","right_hip","left_knee","right_knee","left_foot","right_foot")

def require(ok, code):
    if not ok: raise ValueError(code)

def digest(data): return hashlib.sha256(data).hexdigest()
def sha(path): return digest(Path(path).read_bytes())
def verified(path, expected):
    require(sha(path)==expected, "REFERENCE_HASH_MISMATCH")
    with Image.open(path) as im: im.verify()

def audit_refs(repo):
    import base64, io
    repo=Path(repo)
    verified(repo/"public/iberfit/master/IBERFIT_MALE_MASTER_V1/front-master-v1.jpg",MASTER)
    verified(repo/"public/isotipo-iberfit.png",LOGO)
    for id,(folder,expected) in REFS.items():
        manifest=repo/"scripts/exercise-media/approved"/folder/"approved-batch.json"
        items=json.loads(manifest.read_text(encoding="utf-8"))["items"]
        rows=[x for x in items if x.get("exercise_id")==id and x.get("media",{}).get("movement",{}).get("sha256")==expected]
        require(len(rows)==1 and rows[0].get("human_approved") is True,"REFERENCE_APPROVAL_MISSING")
        row=rows[0]; src=repo/row["local_path"]
        data=src.read_bytes() if src.is_file() else base64.b64decode("".join((repo/x).read_text().strip() for x in row["source_base64_parts"]),validate=True)
        require(digest(data)==expected,"REFERENCE_HASH_MISMATCH")
        with Image.open(io.BytesIO(data)) as im: im.verify()
    return 5

def angle(a,b,c):
    u=(a[0]-b[0],a[1]-b[1]);v=(c[0]-b[0],c[1]-b[1])
    den=math.hypot(*u)*math.hypot(*v)
    require(den>0,"DEGENERATE_JOINT")
    return math.degrees(math.acos(max(-1,min(1,(u[0]*v[0]+u[1]*v[1])/den))))

def point(v,w,h):
    require(isinstance(v,(list,tuple)) and len(v)==2 and all(type(x) in (int,float) and math.isfinite(x) for x in v),"POINT_INVALID")
    require(0<=v[0]<w and 0<=v[1]<h,"POINT_OUTSIDE_FRAME")
    return v

def geometry(e,w,h,phase):
    require(e.get("source") in ("manual_pixel_review","synthetic_test"),"IMAGE_EVIDENCE_REQUIRED")
    require(e.get("phase")==phase,"PHASE_MISMATCH")
    p={n:point(e["points"][n],w,h) for n in POINTS}
    bar=e["bar_y"];floor=e["floor_y"]
    require(all(type(x) in (int,float) and math.isfinite(x) for x in (bar,floor)) and 0<bar<floor<h,"EQUIPMENT_EVIDENCE_INVALID")
    require(e.get("grip_pronated") is True and e.get("fixed_bar") is True and e.get("no_support") is True,"GRIP_OR_SUPPORT_UNVERIFIED")
    require(e.get("single_person") is True and e.get("all_joints_visible") is True,"VISIBILITY_UNVERIFIED")
    angles=[]
    for side in ("left","right"):
        sh,el,wr,foot=(p[side+"_"+v] for v in ("shoulder","elbow","wrist","foot"))
        require(abs(wr[1]-bar)<=.025*h,"WRIST_OFF_BAR")
        require(floor-foot[1]>=.025*h,"FOOT_CLEARANCE_INSUFFICIENT")
        angles.append(angle(sh,el,wr))
        if phase=="final": require(el[1]>bar+.04*h,"ELBOW_NOT_BELOW_BAR")
    if phase=="start":
        require(p["chin"][1]-bar>=.045*h,"START_CHIN_TOO_HIGH")
        require(min(angles)>=155,"START_ELBOWS_NOT_EXTENDED")
    else:
        require(bar-p["chin"][1]>=.012*h,"FINAL_CHIN_NOT_ABOVE_BAR")
        require(max(angles)<=115,"FINAL_ELBOWS_NOT_FLEXED")
    return {"angles":angles,"chin_y":p["chin"][1],"bar_y":bar,"floor_y":floor,"p":p}

def pair_gate(start,final,w,h,allow_synthetic=False):
    if not allow_synthetic:
        require(start.get("source")==final.get("source")=="manual_pixel_review","REAL_PIXEL_EVIDENCE_REQUIRED")
        require(start.get("image_sha256")!=final.get("image_sha256"),"DUPLICATE_IMAGE")
    a=geometry(start,w,h,"start");b=geometry(final,w,h,"final")
    require(abs(a["bar_y"]-b["bar_y"])<=.015*h and abs(a["floor_y"]-b["floor_y"])<=.015*h,"CAMERA_OR_EQUIPMENT_DRIFT")
    for side in ("left","right"):
        require(math.dist(a["p"][side+"_wrist"],b["p"][side+"_wrist"])<=.035*h,"GRIP_MOVED")
    require(a["chin_y"]-b["chin_y"]>=.09*h,"PHASE_TRAVEL_INSUFFICIENT")
    require(min(a["angles"])-max(b["angles"])>=35,"PHASE_ANGLE_SEPARATION_INSUFFICIENT")
    return {"geometry":"pass","biomechanics":"pending_expert","publishable":False}

def fixture():
    def phase(name,chin,sh,el,hip,knee,foot):
        pts={"chin":(320,chin)}
        for side,sign in (("left",-1),("right",1)):
            for n,x,y in (("shoulder",82,sh),("elbow",180 if name=="final" else 140,el),("wrist",190,350),("hip",45,hip),("knee",55,knee),("foot",60,foot)):
                pts[side+"_"+n]=(320+sign*x,y)
        return {"source":"synthetic_test","phase":name,"points":pts,"bar_y":350,"floor_y":1540,"grip_pronated":True,"fixed_bar":True,"no_support":True,"single_person":True,"all_joints_visible":True}
    return phase("start",660,730,540,1020,1250,1450),phase("final",310,405,565,695,925,1125)

def draw_guide(e,path):
    im=Image.new("RGB",(640,1600),"#101c16");d=ImageDraw.Draw(im)
    p=e["points"]; d.line((30,e["bar_y"],610,e["bar_y"]),fill="#aeb6b0",width=14)
    d.line((30,e["floor_y"],610,e["floor_y"]),fill="#58665e",width=5)
    for side in ("left","right"):
        for n,m in (("wrist","elbow"),("elbow","shoulder"),("shoulder","hip"),("hip","knee"),("knee","foot")):
            d.line((*p[side+"_"+n],*p[side+"_"+m]),fill="#e0e5df",width=14)
        for n in ("wrist","elbow","shoulder","hip","knee","foot"):
            x,y=p[side+"_"+n];d.ellipse((x-9,y-9,x+9,y+9),fill="#55a66f")
    x,y=p["chin"];d.ellipse((x-45,y-95,x+45,y),outline="#e0e5df",width=10)
    d.line((*p["left_shoulder"],*p["right_shoulder"]),fill="#e0e5df",width=14)
    d.line((*p["left_hip"],*p["right_hip"]),fill="#e0e5df",width=14)
    im.save(path)

def box(v,w,h):
    require(isinstance(v,(list,tuple)) and len(v)==4 and all(type(x) in (int,float) and math.isfinite(x) for x in v),"BOX_INVALID")
    x,y,r,b=v;require(0<=x<r<=w and 0<=y<b<=h,"BOX_OUTSIDE_FRAME")
    return tuple(v)
def overlap(a,b):return a[0]<b[2] and a[2]>b[0] and a[1]<b[3] and a[3]>b[1]
def contained(a,b):return a[0]>=b[0] and a[1]>=b[1] and a[2]<=b[2] and a[3]<=b[3]

def layout_check(meta, phase):
    w,h=640,1600
    protected=[box(meta[k],w,h) for k in ("body_box","equipment_box","face_box")]
    shirt=box(meta["shirt_safe_box"],w,h); face=protected[2]
    require(contained(shirt,protected[0]) and not overlap(shirt,face) and not overlap(shirt,protected[1]),"UNSAFE_SHIRT_ZONE")
    # Explicit empty space, no fixed coordinates over the subject.
    label=box(meta["label_box"],w,h)
    require(label[2]-label[0]>=120 and label[3]-label[1]>=42,"LABEL_TOO_SMALL")
    require(not any(overlap(label,p) for p in protected),"LABEL_OVERLAP")
    inset=None
    if phase=="final":
        inset=box(meta["anatomy_box"],w,h)
        require(inset[0]>=300 and inset[1]<200 and inset[2]-inset[0]>=240 and inset[3]-inset[1]>=180,"ANATOMY_LAYOUT_INVALID")
        require(not any(overlap(inset,p) for p in protected) and not overlap(label,inset),"ANATOMY_OVERLAP")
    require(meta.get("no_generated_branding") is True,"GENERATED_BRANDING_UNVERIFIED")
    return shirt,label,inset

def compose(start_file,final_file,evidence,logo_file,anatomy_file,out):
    """Experimental, refuses unreviewed evidence, no output until all gates pass.
    Evidence is local/manual and hash-bound; synthetic evidence cannot compose.
    Anatomy must be a separately reviewed asset for this exact exercise, not a squat inset.
    """
    require(evidence.get("exercise_id")==ID,"EXERCISE_MISMATCH")
    require(evidence.get("human_visual_review") is True,"VISUAL_REVIEW_REQUIRED")
    require(evidence.get("identity_reference_sha256")==MASTER and evidence.get("same_identity_and_scene") is True,"IDENTITY_UNVERIFIED")
    require(evidence.get("style_reference_hashes")==sorted(x[1] for x in REFS.values()),"STYLE_REFERENCE_MISMATCH")
    anatomy=evidence["anatomy"]
    require(anatomy.get("exercise_id")==ID and anatomy.get("owner_approved") is True and anatomy.get("muscle_targets_reviewed") is True and anatomy.get("rights_verified") is True,"ANATOMY_NOT_CERTIFIED")
    require(sha(anatomy_file)==anatomy.get("sha256"),"ANATOMY_HASH_MISMATCH")
    verified(logo_file,LOGO)
    panels=[]; layouts=[]
    for phase,path in (("start",start_file),("final",final_file)):
        e=evidence[phase]
        require(e.get("image_sha256")==sha(path),"IMAGE_EVIDENCE_HASH_MISMATCH")
        with Image.open(path) as im:
            require(im.size==(640,1600),"PANEL_ASPECT_REQUIRES_REFRAME")
            panels.append(im.convert("RGBA"))
        layouts.append(layout_check(e,phase))
    pair_gate(evidence["start"],evidence["final"],640,1600)
    with Image.open(logo_file) as im: logo=im.convert("RGBA")
    with Image.open(anatomy_file) as im: inset=im.convert("RGBA")
    try: font=ImageFont.truetype("DejaVuSans.ttf",30)
    except OSError: font=ImageFont.load_default()
    for i,(im,(shirt,label,region)) in enumerate(zip(panels,layouts)):
        mark=logo.copy();mark.thumbnail((min(44,int(shirt[2]-shirt[0])),min(44,int(shirt[3]-shirt[1]))),Image.Resampling.LANCZOS)
        im.alpha_composite(mark,(int((shirt[0]+shirt[2]-mark.width)/2),int((shirt[1]+shirt[3]-mark.height)/2)))
        d=ImageDraw.Draw(im);d.rounded_rectangle(label,radius=24,fill="#0b1310",outline="#c5a059",width=2)
        d.text(((label[0]+label[2])/2,(label[1]+label[3])/2),("Inicio","Final")[i],font=font,anchor="mm",fill="#d7ba7c")
        if region:
            tile=inset.copy();tile.thumbnail((int(region[2]-region[0]),int(region[3]-region[1])),Image.Resampling.LANCZOS)
            im.alpha_composite(tile,(int(region[0]),int(region[1])))
    canvas=Image.new("RGB",(1280,1600),"#0b1310");canvas.paste(panels[0].convert("RGB"),(0,0));canvas.paste(panels[1].convert("RGB"),(640,0))
    ImageDraw.Draw(canvas).line((639,0,639,1599),fill="#536257",width=1)
    out=Path(out);require(not out.exists(),"OUTPUT_ALREADY_EXISTS");out.mkdir(parents=True)
    canvas.save(out/"master.webp",quality=94,method=6)
    canvas.resize((640,800),Image.Resampling.LANCZOS).save(out/"delivery.webp",quality=92,method=6)
    (out/"REVIEW.json").write_text(json.dumps({"schema":"iberfit.a03.24.candidate.v1","exercise_id":ID,"publishable":False,"human_approved":False,"biomechanics":"pending_expert","master_sha256":sha(out/"master.webp"),"delivery_sha256":sha(out/"delivery.webp")},indent=2))

def rejected_evidence():
    # Measured manually from the rejected 640×800 composed image, panel-local pixels.
    # Can only reject, never approve: support and grip not fully verified.
    a={"source":"manual_pixel_review","phase":"start","bar_y":78,"floor_y":770,"grip_pronated":True,"fixed_bar":True,"no_support":True,"single_person":True,"all_joints_visible":True,"image_sha256":"rejected-start","points":{"chin":(157,222),"left_shoulder":(85,218),"right_shoulder":(237,218),"left_elbow":(45,165),"right_elbow":(277,168),"left_wrist":(47,79),"right_wrist":(274,79),"left_hip":(114,425),"right_hip":(210,425),"left_knee":(109,550),"right_knee":(208,552),"left_foot":(103,749),"right_foot":(220,750)}}
    b=copy.deepcopy(a);b.update(phase="final",bar_y=91,image_sha256="rejected-final")
    b["points"].update(chin=(157,218),left_wrist=(45,91),right_wrist=(278,91))
    return a,b

def measure_landmarks(image_path,model_path,model_sha256):
    """Optional CPU MediaPipe adapter; no download or AI generation.
    Chin, grip orientation, support contacts and bar/floor remain independent evidence.
    """
    require(sha(model_path)==model_sha256,"POSE_MODEL_HASH_MISMATCH")
    import mediapipe as mp
    with Image.open(image_path) as im: w,h=im.size
    mpimage=mp.Image.create_from_file(str(image_path))
    opts=mp.tasks.vision.PoseLandmarkerOptions(base_options=mp.tasks.BaseOptions(model_asset_path=str(model_path)),running_mode=mp.tasks.vision.RunningMode.IMAGE,num_poses=2,min_pose_detection_confidence=.75,min_pose_presence_confidence=.75)
    with mp.tasks.vision.PoseLandmarker.create_from_options(opts) as detector:
        result=detector.detect(mpimage)
    require(len(result.pose_landmarks)==1,"POSE_COUNT_UNCERTAIN")
    points={}
    for name,i in (("left_shoulder",11),("right_shoulder",12),("left_elbow",13),("right_elbow",14),("left_wrist",15),("right_wrist",16),("left_hip",23),("right_hip",24),("left_knee",25),("right_knee",26),("left_foot",31),("right_foot",32)):
        p=result.pose_landmarks[0][i]
        require(p.visibility is not None and p.visibility>=.80 and p.presence is not None and p.presence>=.80,"LANDMARK_UNCERTAIN:"+name)
        points[name]=point((p.x*w,p.y*h),w,h)
    return {"source":"mediapipe_unvalidated","image_sha256":sha(image_path),"model_sha256":model_sha256,"points":points,"equipment_and_chin":"independent_pixel_review_required","publishable":False}

def selftest(repo=None,local_refs=None,rejected=None):
    if repo: require(audit_refs(repo)==5,"REFERENCE_AUDIT_FAILED")
    if local_refs:
        for name,expected in {**{id:x[1] for id,x in REFS.items()},"master":MASTER,"logo":LOGO}.items(): verified(Path(local_refs)/(name+".img"),expected)
    a,b=fixture();assert pair_gate(a,b,640,1600,True)["publishable"] is False
    tests=1
    def reject(fn,code):
        nonlocal tests
        try: fn()
        except ValueError as e: require(str(e)==code,"WRONG_REJECTION:"+str(e));tests+=1;return
        raise AssertionError("ACCEPTED_INVALID:"+code)
    reject(lambda:pair_gate(a,b,640,1600),"REAL_PIXEL_EVIDENCE_REQUIRED")
    for field,value,code in [("no_support",False,"GRIP_OR_SUPPORT_UNVERIFIED"),("grip_pronated",False,"GRIP_OR_SUPPORT_UNVERIFIED"),("all_joints_visible",False,"VISIBILITY_UNVERIFIED")]:
        c=copy.deepcopy(b);c[field]=value;reject(lambda:pair_gate(a,c,640,1600,True),code)
    c=copy.deepcopy(b);c["points"]["chin"]=(320,500);reject(lambda:pair_gate(a,c,640,1600,True),"FINAL_CHIN_NOT_ABOVE_BAR")
    c=copy.deepcopy(b);c["points"]["left_foot"]=(260,1539);reject(lambda:pair_gate(a,c,640,1600,True),"FOOT_CLEARANCE_INSUFFICIENT")
    c=copy.deepcopy(b);c["bar_y"]=380;reject(lambda:pair_gate(a,c,640,1600,True),"CAMERA_OR_EQUIPMENT_DRIFT")
    c=copy.deepcopy(b);c["points"]["left_wrist"]=(60,350);reject(lambda:pair_gate(a,c,640,1600,True),"GRIP_MOVED")
    x,y=rejected_evidence()
    reject(lambda:geometry(y,320,800,"final"),"FINAL_CHIN_NOT_ABOVE_BAR")
    if rejected: require(sha(rejected)==REJECTED,"REJECTED_FIXTURE_HASH_MISMATCH");tests+=1
    m={"body_box":(100,350,530,1500),"equipment_box":(30,300,610,345),"face_box":(250,360,390,480),"shirt_safe_box":(280,520,360,590),"label_box":(20,25,185,85),"anatomy_box":(320,20,620,290),"no_generated_branding":True}
    layout_check(m,"final");tests+=1
    c=copy.deepcopy(m);c["shirt_safe_box"]=(270,375,350,435);reject(lambda:layout_check(c,"final"),"UNSAFE_SHIRT_ZONE")
    c=copy.deepcopy(m);c["anatomy_box"]=(320,190,620,490);reject(lambda:layout_check(c,"final"),"ANATOMY_OVERLAP")
    c=copy.deepcopy(m);c["no_generated_branding"]=False;reject(lambda:layout_check(c,"final"),"GENERATED_BRANDING_UNVERIFIED")
    with tempfile.TemporaryDirectory() as d:
        for e in (a,b): draw_guide(e,Path(d)/(e["phase"]+".png"))
        require(not (Path(d)/"delivery.webp").exists(),"UNEXPECTED_OUTPUT")
        reject(lambda:compose(None,None,{"exercise_id":ID},None,None,Path(d)/"delivery"),"VISUAL_REVIEW_REQUIRED")
        # Positive end-to-end composition with synthetic fixtures only. No false approval.
        logo_path=Path(local_refs)/"logo.img" if local_refs else Path(repo)/"public/isotipo-iberfit.png" if repo else None
        if logo_path:
            tmp=Path(d); tile=tmp/"synthetic-anatomy.png";Image.new("RGBA",(300,220),(35,55,45,255)).save(tile)
            evidence={"exercise_id":ID,"human_visual_review":True,"identity_reference_sha256":MASTER,"same_identity_and_scene":True,"style_reference_hashes":sorted(v[1] for v in REFS.values()),"anatomy":{"exercise_id":ID,"owner_approved":True,"muscle_targets_reviewed":True,"rights_verified":True,"sha256":sha(tile)}}
            for e in (a,b):
                phase=e["phase"]
                evidence[phase]={**e,**m,"source":"manual_pixel_review","image_sha256":sha(tmp/(phase+".png"))}
            broken=copy.deepcopy(evidence);broken["anatomy"]["owner_approved"]=False
            reject(lambda:compose(tmp/"start.png",tmp/"final.png",broken,logo_path,tile,tmp/"blocked"),"ANATOMY_NOT_CERTIFIED")
            require(not (tmp/"blocked").exists(),"BLOCKED_OUTPUT_CREATED")
            compose(tmp/"start.png",tmp/"final.png",evidence,logo_path,tile,tmp/"composed")
            for file,size in (("master.webp",(1280,1600)),("delivery.webp",(640,800))):
                with Image.open(tmp/"composed"/file) as im:require(im.size==size,"OUTPUT_SIZE_MISMATCH")
            require(json.loads((tmp/"composed/REVIEW.json").read_text())["publishable"] is False,"PUBLICATION_GUARD_FAILED");tests+=1
    return {"schema":"iberfit.a03.24.offline.v1","tests":tests,"reference_hashes":5 if repo or local_refs else 0,"generation_requests":0,"generation_authorized":False,"production_modified":False,"biomechanical_detector":"not_certified","publishable":False}

if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--repo");p.add_argument("--local-refs");p.add_argument("--rejected")
    p.add_argument("--compose",nargs=6,metavar=("START","FINAL","EVIDENCE_JSON","LOGO","ANATOMY","OUT"))
    p.add_argument("--landmarks",nargs=3,metavar=("IMAGE","MODEL","MODEL_SHA256"))
    args=p.parse_args()
    if args.compose:
        start,final,evidence,logo,anatomy,out=args.compose
        compose(start,final,json.loads(Path(evidence).read_text()),logo,anatomy,out)
    elif args.landmarks:
        print(json.dumps(measure_landmarks(*args.landmarks),sort_keys=True))
    else: print(json.dumps(selftest(args.repo,args.local_refs,args.rejected),sort_keys=True))
