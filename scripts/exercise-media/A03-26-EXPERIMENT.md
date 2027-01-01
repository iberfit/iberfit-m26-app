# A03.26 — Structural Pose Mastery 360

Date: 2027-01-01. Base: c080df822122c047b2c7d2c95cf854b299eb23aa. Experimental branch only; no merge, deploy, generation or publication. Status: OFFLINE_EVIDENCE_PASS / PILOT_BLOCKED.

## Actual execution
Remote CPU, same pinned MediaPipe 0.10.32 and Lite model as A03.25. 40 prior checks + 40 new checks passed in 2.19 s; no user PC RAM used. New suite binds coordinates to exact approved source, model and exercise; reconstructs exercise-specific 2D metrics from coordinates, rejects swapped/duplicate phases, low confidence, wrong source/model and unauthorized state. It produces JSON evidence only (no synthesized images). Coordinates refer to composed reference panels, not original 3D motion; digest integrity is not authentication or human approval.

41 approved manifests were retrieved from the exact base branch and 159 entries canonically fingerprinted: b420beb2258a5384ede84262f755acbf74acdab153b882ed213e9df94b5efa06. The suite rejects changed approval inventory. No approved asset or manifest changed. This is a manifest lock, not a fresh binary reread of all 159 assets; previous binary recovery remains separate.

## Reference results
| Reference | Result | Evidence |
|---|---|---|
| Machine hip adduction, front squat, goblet squat | Screen only | All three master references, actual landmarks |
| Dumbbell biceps curl | Screen only | elbow 173.6°/179.3° → 21.4°/7.4° |
| Dumbbell Romanian deadlift | Screen only | projected torso tilt 3.1° → 34.0° |
| Push-up | Defer | uncertain left elbow; second phase separately probed returned uncertain pose count |

The two new successful screens are conservative calibration profiles, not validated for all variants. Existing approvals remain untouched even when the detector defers.

## Historical pull-up
Repository canonical map labels pull-up-start.webp and pull-up-peak.webp as coach-approved legacy library reference for pronated pull-up, but also maps same images to other variants. Both existing files were retrieved and SHA-256 verified against the recorded base hashes. They are rear-view illustrations, not an owner-approved premium pair or a positive technical control. Actual detector: start angles 149.2°/142.3°; final uncertain left wrist. Independent visual inspection: chin obscured and bar changes pixel position. Do not use as a positive control or a conditioning source without rights and technical review. Earlier rejected generated pair remains rejected. No generation authorized.

## Composition and conditioning
A03.25 estimated anatomy width at 22–25% of full card; existing visual contract specifies 12–16%. The new layout gate detects this apparent mismatch rather than silently overriding the contract. Actual per-reference pixel annotation, reviewed exact-exercise anatomy asset, consistent fixed scene and final rendered review remain required. No anatomy image or new composite rendered.

Official sources consulted 2027-01-01:
- https://developers.cloudflare.com/workers-ai/models/flux-2-klein-4b/
- https://developers.cloudflare.com/changelog/post/2026-01-15-flux-2-klein-4b-workers-ai/
- https://developers.cloudflare.com/workers-ai/platform/pricing/
- https://huggingface.co/docs/diffusers/using-diffusers/controlnet

Workers AI FLUX.2 Klein 4B supports reference image inputs, not verified dedicated pose ControlNet interface. ControlNet supports structural guidance on compatible models; compatibility, free unattended compute and successful conditioning for this provider remain unverified. Cloudflare documents a daily free allocation with overage charges on paid plans. Account free-only status is not independently verified; no token accessed or request sent. No paid fallback. Provider gate has no network transport and cannot authorize generation. A reliable positive reference may come from owner-authorized photos, with exact-exercise grip, chin and equipment evidence; no requirement to provide it now.

## Reproduction
Manual workflow on experimental branch only, no secrets or generation; not dispatched. Requires included GitHub Actions allowance, no budget increase. Run locally only if desired: `python scripts/exercise-media/a03-26-structural-pose.py --repo . --model /path/to/pinned/model.task`. Optional private rejected image via --rejected; it was tested remotely without upload. With private file absent, prior-check count differs. Output contains normalized structural evidence and recorded deferrals. No production changes.
