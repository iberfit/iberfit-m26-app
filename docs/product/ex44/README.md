# EX44 — Private dated preparation read candidate (NO-GO)

This increment stages a distinct, opt-in private read contract. The existing
U60 reader and response schema remain unchanged for existing clients. The new
client reader requires `preparationReadVersion: 1`, a distinct transport method
`occurrencePreparationPrivateRead`, an explicit response version and, for an
existing execution, a valid independent observations collection. It does not
fall back to v1 or silently interpret missing content as no observations. It
preserves the existing authorization-context, identity, immutable source and
execution checks. There is no runtime caller or network implementation yet.

The exact U60 definition in this directory was reconstructed from the historical
source and the live catalog response. Its MD5 a022c4e11a7431775a5a76b710f17f0d
matches QA (queried EX44) and PROD (queried EX43). It includes autonomous dates and
U72 pause fields. `node scripts/ex44_stage_preparation_reader.mjs
docs/product/ex44/u60-reviewed-definition.sql.txt` (on one line) generates a JSON
candidate, not a migration. It uses the EX42 guard on the stored collection and
the authoritative frozen queue, after the existing authorization and typed
mirror checks, before the existing read size cap. An execution without a stored
field returns [] in the negotiated reader; this does not certify write support
or prove that any locally recorded observation was persisted. A date with no
execution still returns null. The SQL source is not installed or compiled.

The candidate uses a new private function name and includes a separate explicit
revocation and rollback instruction. Before any installation, verify the live
fingerprint, and install and revoke default EXECUTE privileges in a single
transaction in an isolated environment; never expose this candidate directly.
A versioned authorized public gateway/transport, authorization tests with
synthetic users, redaction in general bootstrap, and exact readback EX41 are
required before enabling the UI. The returned preparation records must not be
included in effective-set metrics or in a general history listing.

## Ordinary execution blocker

The tracked M37/RC29 definition stores sourceSnapshot from publishedSnapshot,
prescription or the source body; `publishedSnapshot` can itself be an array of
blocks. Its ordinary progress path merges a caller-supplied patch and
progressSnapshot. Therefore the dated queue contract cannot safely be copied
into ordinary writes: the server needs a provably immutable canonical queue
from the authorized original source at start, with protection against legacy
patches replacing it. The live QA RC29 catalog confirms the generic patch merge
anchor and its reviewed MD5 9ac9d2ae740b433a161f21cca2015a0c. A future ordinary
adapter must freeze that source without relying on client input, cover old
snapshot shapes, preserve existing completion and lock behavior, and review
all writers and mirror/redaction paths. No ordinary adapter or new schema was
applied. Keep the EX40/EX41 guard and UI disabled. Do not claim history or
persistence is complete.
