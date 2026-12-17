# Smart Device Connect 360 — SDC01

Base: live production 2f5152855bd4ffc98173535ebb24b09308d175cc. This is a preparation branch, not activation or distribution.

- Native Wear OS setup is opened from the existing authenticated Client device card through a distinct exact-origin, main-frame, fixed-message WebView channel. Older APKs/browser do not show the control.
- The native screen automatically checks connected nodes and the reachable IBERFIT capability on resume. It distinguishes device presence from app capability, not verified installation or health/account authorization. Multiple nodes require explicit target selection; no broadcast, no stored node IDs, no account identifiers or health data cross the bridge.
- Google Play navigation requires an explicit native tap, rechecks the selected node, uses the fixed package URI and a bounded timeout. Availability of a listing is not asserted. QA never opens the production listing.
- Production watch permission prompts require an explicit review tap. DEBUG test ceremony is retained. CI compiles both Wear variants; no production signing or distribution added in this step.
- Remaining: official signed Wear artifact using the exact phone identity, monotonic per-form-factor version and signature verification; verify distribution channel; bilateral persistent device consent and authenticated account binding with revocation, reconnect and multi-device handling; actual end-to-end watch/phone testing. Do not activate remote sports or distribute a watch build until those gates pass.
- References: Android Developers Wear OS standalone apps / capability discovery and RemoteActivityHelper (stable 1.2.0).
