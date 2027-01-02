# Foundation & Reliability 1000 — CP15 / 2027-01-01

Draft only; never deploy or execute the protected production backup from this PR.

## Source recovery coherence

Previously M44 exported its database dump and selected Auth/Storage/Vault
commitments using an exported read-only repeatable-read snapshot, but captured
the initial Storage object inventory and twelve-category platform catalog
afterward in separate sessions. A concurrent change could therefore bind the
archive to a different recovery point.

Both queries now run inside the existing source transaction before its ready
marker, are validated before pg_dump imports the same exported snapshot, and
must succeed before any archive is created. Existing encrypted archive names
and format are unchanged. A later independent Storage read after object-byte
download, manifest verification and restored Storage parity remain mandatory.
Invalid catalog/Storage structures or pre-existing output files abort export.
No additional hosted credentials or permissions are required.

The synthetic PostgreSQL 17 test now restores owner and ACL entries into a
disposable database in the same cluster, checks catalog parity and Storage
metadata equality, and separately proves that an RLS policy substitution and
a table ACL grant are rejected even when row counts do not change. This
exercises the existing v1 fingerprint; no assertion of effective grants or
complete hosted platform recovery follows from it.

## Limits

PostgreSQL catalog deparsing and shared global role state are not a guarantee
against every concurrent DDL operation. Global role export remains separate;
external Storage bytes are not part of the MVCC snapshot. Auth config, Vault
root, Storage and Edge runtime recovery still require independent proof.
The real full-catalog restored Foundation authority rehearsal, custody and
RTO/RPO remain open. The synthetic fixture is not real customer data. No
production backup is run from the candidate PR; the protected gate is unchanged.
