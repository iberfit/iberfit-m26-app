# CONNECTED & LIVE 360 — universal activity preview (LOCAL30)

Status: LOCAL WIP, **not deployable**. Parent LOCAL29 (base 70754f59c19ce273a42e3255ee55991411a09915). No remote mutations. No change to production routes, native builds, authorization, cache/service worker, or provider transport. Existing authorized Apple/Health Connect formatters remain unchanged.

## Functional vertical

`universal-activity-preview.js` reads already authorized, bounded Apple/Health Connect formatted rows and finished owner checkpoints (reusing the existing validators), optionally with one user-selected normalized JSON file. The separate DOM panel mounts only on explicit injection in a QA harness. Distinguish source and origin: file claims are unverified, not authenticated provenance. No direct Strava/Garmin/Polar API or FIT/TCX/native-export parser. File is held in memory, not persisted or sent. No combined metric totals, coach sharing or route/HR/identifiers. Apple active duration is not substituted for Health Connect elapsed duration. Unknown values stay null. Own partial GPS remains indicated. Records with invalid own wall time are omitted, not rewritten. Current provider authorization only; retained and unknown omitted.

File schema (not an official provider export format):

```json
{"schema":"iberfit.activity-preview.v1","provider":"strava","records":[{"recordKey":"example-001","sport":"running","startedAt":"2026-12-14T19:00:00.000Z","endedAt":"2026-12-14T19:30:00.000Z","activeSeconds":1500,"distanceMeters":5000}]}
```

All keys exact; no raw routes, credentials, biometric fields or provider identifiers in the output. File is limited to 512000 UTF-8 bytes and 500 records; 500 own checkpoints and 40 external observations maximum. Exact repeated record key + payload within one file collapses; conflicting same-key payload fails the whole file. Separate file loads replace rather than append. Cross-provider overlap is a warning, never an identity match. Same-source overlapping intervals also warned. Half-open interval boundaries. No combined totals or deduced absence. UI limits rendering to 20 rows at a time with origin filter. The view clears on scope notification, visibility loss, explicit clear, or destruction. Read timeout 10 seconds; unresolved underlying reads may continue but never publish after cancellation. The host must provide authenticated, current owner observations, synchronously notify account/consent changes, and destroy on navigation. The controller cannot itself verify that an injected observation belongs to an owner; no production host is wired. File reads are explicit and do not create an authorization. A new direct integration must validate grants server-side.

## Provider boundaries and official documentation consulted

- Apple already has native QA reader, foreground lease and projection contracts; reuse rather than duplicate. HealthKit does not disclose read denial; empty is not proof of authorization or inactivity. Linux Swift check only exercises platform-neutral preview; CryptoKit/HealthKit/watchOS branches require Xcode and devices. https://developer.apple.com/documentation/HealthKit/authorizing-access-to-health-data
- Garmin official developer program application / Activity API: https://developer.garmin.com/gc-developer-program/overview/ and https://developer.garmin.com/gc-developer-program/enterprise/activity-api/
- Strava official authentication and API: https://developers.strava.com/docs/authentication/ and https://developers.strava.com/docs/reference/
- Polar AccessLink OAuth2: https://www.polar.com/accesslink-api/
- Samsung Health remains through existing Health Connect route where available. No provider registrations, credentials, subscriptions, tokens or device access obtained in this checkpoint. File labels are not readiness flags. The native Apple live relay remains a reference implementation; no Apple Watch capture certification. Direct providers must have registered backend OAuth, scope approval, encrypted server token storage, revocation, rate limits, data retention/sharing review and authorized fixtures before activation.

## Certification

Run new Node suite, accumulated directed suite, previous static verifiers, existing Swift platform-neutral preview, and `qa/connected-live360-universal-pilot.py` in Chromium (four viewports, synthetic records, real DOM/File API, no requests). Existing owner AES-GCM archive tested in Node; browser fixture uses injected synthetic checkpoint and validated synthetic provider responses, not real devices or browser IndexedDB. Previous native and server evidence is historical. No complete regression, signed native app, hosted Auth, RLS or real production route verified.
