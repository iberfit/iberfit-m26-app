# A03.25 — Visual Precision & Reference Intelligence 360
Date: 2027-01-01. Experimental branch only. Base: 8d93b8604c270158bdf4bde34ef020fdce17851f.
Status: REFERENCE_CALIBRATION_PASS / GENERATION_BLOCKED / NO_PUBLICATION.

## Executed evidence
Remote CPU isolated environment, Python 3.12.16, MediaPipe 0.10.32, Pillow 11.3.0, NumPy 2.6.0, opencv-contrib-python 5.1.0.95. Model: official Pose Landmarker Lite float16 v1, SHA256 59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a. A03.24: 18 checks passed, including five reference hashes. A03.25: 22 checks passed using three approved pairs and the owner's rejected A03.23 pair. Eight panels detected independently; lowest measured selected-landmark visibility 0.798. Wall time 1.29s; process peak RSS 211508 KiB on remote runner, not Windows owner's computer. No generative or paid inference requests. No production access and no existing approved asset writes.

| Reference | Observed start → final (2D) | Decision |
|---|---|---|
| Machine hip adduction | knee separation / width 0.697 → 0.261 | screen only |
| Front squat | left/right knee angles 175.5°/179.2° → 58.1°/29.8° | screen only |
| Goblet squat | knee angles 179.5°/175.6° → 89.5°/77.2° | screen only |
| Rejected pull-up | elbows 138.5°/143.6° → 116.8°/127.8°; hip y 0.527 → 0.524 | rejected |

Pull-up rejection: START_ELBOWS_NOT_EXTENDED, FINAL_ELBOWS_NOT_FLEXED, ELBOW_TRAVEL_INSUFFICIENT, HIP_ASCENT_INSUFFICIENT. Rejected private delivery SHA256 02f189a55fe3fe5f35f18431df902c9ac9c5393a939369dc9207ec87082cedbb; original pixels not uploaded to GitHub. Local test can be repeated with --rejected /path/to/delivery.webp. Manual GitHub offline workflow uses approved references only; no private rejected file needed. It has not been dispatched in this phase.

## Implemented protections
- CPU anatomical landmarks independently of generator; conservative, exercise-specific 2D phase screening. Rejects low-confidence, nonfinite, duplicate/swapped phases and unsupported inputs; unknown exercise deferred. Never a technical approval.
- Segmentation-based protected body area, independently measured equipment boxes mandatory, overlay margin and collision checking, reference-relative label/anatomy geometry, no automatic reposition of wall logo. No overlay is drawn until position is verified. Current code selects boxes, not finished art.
- Anatomy asset contract requires independently reviewed exact exercise, primary/secondary muscles, front/back, rights, owner approval, dimensions and binary hash. No reviewed pull-up inset currently available; no anatomical image fabricated.
- A03.24 exact reference verification remains unchanged. No approved image or manifest updated; no changes to production or publishing workflow. No secrets used.

## Structural conditioning research and decision
- MediaPipe Pose Landmarker: https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker — lightweight CPU screening; detection is not control of a generator.
- ControlNet: https://huggingface.co/docs/diffusers/using-diffusers/controlnet — structural guidance is plausible with a compatible model and pose condition; not evidence that FLUX.2 Klein 4B endpoint supports this interface. Model/license, reliable free compute and effectiveness remain unverified for this project.
- Free hosted GPU (https://research.google.com/colaboratory/faq.html) has variable availability and limits; not a guaranteed free unattended production dependency.
- Owner-provided authorized exercise photographs/video yield effective structural reference without GPU generation and are the priority for a true positive pull-up control. No external image used.

## Remaining release gates
The three approved examples calibrate only their own motion family. They do not validate the detector for all exercises, 3D motion, occlusion, equipment, chin clearance, grip, identity or anatomical truth. Need a technically reviewed real positive pull-up pair, additional independent positive/negative validation, verified anatomy asset, visual overlay evidence, and effective structural conditioning under a verified zero-charge cap before any new pilot can even be considered. Do not use automated screening or a green CI as permission to generate or publish. The manual workflow requires included GitHub Actions quota; do not raise the zero spending cap.
