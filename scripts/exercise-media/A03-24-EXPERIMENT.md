# A03.24 — Visual Quality & Biomechanical Excellence (experimental, NO GO)

Checkpoint: A03.23 workflow run 53174054631 succeeded technically; subsequent generated delivery was explicitly rejected by owner. Rejected delivery SHA-256 `02f189a55fe3fe5f35f18431df902c9ac9c5393a939369dc9207ec87082cedbb`; pixels are not committed. Manual phase annotations in the regression are from that image, not a pose detector. The old generation workflow is disabled in this branch; no secrets or inference calls are used.

## Verified fault boundaries
- FLUX reference images did not enforce posture: final chin below bar, little phase travel.
- Fixed coordinate branding and mannequin overlaid face/arm. A central crop can remove equipment; a valid file hash is not a biomechanics QA pass.
- Approved references (machine hip adduction, front squat, goblet squat), master identity and official mark are all checked byte-for-byte. No approved file is edited. The approved references show real movement, small labels, reserved anatomical region and restrained green/gold gym lighting.

## Run
`python3 scripts/exercise-media/a03-24-quality.py --repo .` (Pillow only, no AI). Existing registered workflow now executes offline tests only. The optional `--landmarks IMAGE MODEL MODEL_SHA256` adapter uses a separately installed MediaPipe model; it is not certified or enabled. It never establishes chin/bar/contact/gym/identity by itself. `--compose START FINAL EVIDENCE_JSON LOGO ANATOMY OUT` rejects missing independent pixel evidence, image hash mismatch, non-reviewed anatomy, unsafe logo or label placement, overlaps, phase/geometry defects. It writes candidates only to a new output directory; never authorizes publication. The test positive path is synthetic, not an approved exercise.

## Decision / free route
- Cloudflare FLUX.2 Klein supports multi-reference editing, not a documented hard pose-conditioning input. Repeating prompts alone is not accepted. https://developers.cloudflare.com/changelog/post/2026-01-15-flux-2-klein-4b-workers-ai/
- ControlNet adds explicit structural conditioning (pose/depth), but requires a compatible model and compute. https://huggingface.co/docs/diffusers/using-diffusers/controlnet . SDXL OpenPose adapter candidate https://huggingface.co/xinsir/controlnet-openpose-sdxl-1.0 ; check base and all dependency/model rights before commercial use. No reliable zero-cost remote GPU has been established; Colab free resources fluctuate and are not suitable as a guaranteed autonomous backend: https://research.google.com/colaboratory/faq.html .
- MediaPipe Pose Landmarker Lite can provide independent landmark measurements on CPU runner, not generate exercise photographs. https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker . Pin model bytes and calibrated thresholds; verify difficult poses against manually inspected images before using for rejection, never for approval.
- First-choice production source under hard 0 CLP: authorized own photo/video frames of actual exercises, with fixed camera/light, exercise-specific phase evidence; apply editorial processing after geometry screening. No personally identifiable content may enter public GitHub. Optional GPU experiment only upon verified legitimate free quota, model license, privacy and explicit authorization. No auto paid fallback.
- Anatomy asset for dominada must have separately approved rights and exact primary/secondary muscle mapping. Do not copy squat/adduction highlights or claim a generic diagram is valid. No certified asset exists yet, so composition of a real candidate remains blocked.

## Acceptance status
Offline reference audit and regression passed in workspace (18 checks including the rejected file hash; remote selftest omits private image bytes). No live generation, no release, no production change. Pending: certify pose detector with real positive/negative examples, independent equipment/chin evidence, approved pull-up anatomical asset, look/identity review against 3 masters, only then authorize at most one controlled pair. Do not rerun former A03.23 generation SHA or bulk queue.
