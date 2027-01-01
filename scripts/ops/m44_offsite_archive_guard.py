#!/usr/bin/env python3
"""Fail-closed parser for an externally downloaded M44 archive; never prints private content."""
import hashlib
import json
import os
import pathlib
import re
import shutil
import stat
import sys
import tempfile
import tarfile
import zipfile

CIPHER_NAME = "iberfit-prod-recovery.ibf"
MAX_CIPHER = 1024 * 1024 * 1024
MAX_TAR_BYTES = 2 * 1024 * 1024 * 1024
MAX_ITEMS = 100000
MAX_STORAGE_OBJECT_BYTES = 256 * 1024 * 1024  # Matches the exporter limit


def require(condition, reason):
    if not condition:
        raise ValueError("IBERFIT_OFFSITE_" + reason)


def hash_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def unwrap_zip(archive, expected_sha, destination):
    require(re.fullmatch(r"[0-9a-f]{64}", expected_sha or "") is not None,
            "EXPECTED_DIGEST_INVALID")
    target = pathlib.Path(destination)
    require(not target.exists() and not target.is_symlink(),
            "DESTINATION_ALREADY_EXISTS")
    require(target.parent.is_dir(), "DESTINATION_PARENT_INVALID")
    # The ZIP bytes checked by SHA-256 must be the SAME opened inode that
    # ZipFile parses. This avoids replacing the ZIP path between hashing and
    # extraction. Reject symlink inputs (O_NOFOLLOW on POSIX where available).
    source_path = pathlib.Path(archive)
    require(not source_path.is_symlink(), "SOURCE_SYMLINK_FORBIDDEN")
    open_flags = os.O_RDONLY | getattr(os, "O_BINARY", 0)
    open_flags |= getattr(os, "O_NOFOLLOW", 0)
    with os.fdopen(os.open(source_path, open_flags), "rb") as archive_fd:
        require(stat.S_ISREG(os.fstat(archive_fd.fileno()).st_mode),
                "SOURCE_NOT_REGULAR")
        digest = hashlib.sha256()
        for block in iter(lambda: archive_fd.read(1024 * 1024), b""):
            digest.update(block)
        require(digest.hexdigest() == expected_sha,
                "SOURCE_CHECKSUM_MISMATCH")
        archive_fd.seek(0)
        with zipfile.ZipFile(archive_fd) as bundle:
            entries = bundle.infolist()
            require(len(entries) == 1, "ZIP_ENTRY_COUNT_INVALID")
            info = entries[0]
            mode = (info.external_attr >> 16) & 0xFFFF
            require(info.filename == CIPHER_NAME and not info.is_dir(),
                    "ZIP_ENTRY_NAME_INVALID")
            require(not stat.S_ISLNK(mode) and
                    (mode == 0 or stat.S_ISREG(mode)),
                    "ZIP_ENTRY_TYPE_INVALID")
            require(info.compress_type in (zipfile.ZIP_STORED,
                                           zipfile.ZIP_DEFLATED),
                    "ZIP_COMPRESSION_UNSUPPORTED")
            require(53 <= info.file_size <= MAX_CIPHER,
                    "CIPHERTEXT_SIZE_INVALID")
            # Stage encrypted ciphertext on the destination filesystem. Even
            # SIGKILL mid-extraction leaves the caller's final .ibf ABSENT;
            # the abandoned private staged file is still encrypted and must
            # be swept from the ephemeral recovery volume after a crash.
            handle, staged_name = tempfile.mkstemp(
                prefix=".m44-cipher-stage-", dir=target.parent)
            staged = pathlib.Path(staged_name)
            try:
                with os.fdopen(handle, "wb") as output:
                    os.chmod(staged, 0o600)
                    total = 0
                    with bundle.open(info) as source:
                        header = source.read(8)
                        require(header == b"IBFBAK01",
                                "CIPHERTEXT_HEADER_INVALID")
                        output.write(header)
                        total += len(header)
                        for chunk in iter(
                                lambda: source.read(1024 * 1024), b""):
                            total += len(chunk)
                            require(total <= MAX_CIPHER,
                                    "CIPHERTEXT_LIMIT_EXCEEDED")
                            output.write(chunk)
                        require(total == info.file_size,
                                "CIPHERTEXT_TRUNCATED")
                    output.flush()
                    os.fsync(output.fileno())
                # No-overwrite atomic publication: POSIX hardlink (EEXIST
                # preserves even a concurrently created dangling symlink),
                # or Windows rename (which fails if the target exists).
                if os.name == "nt":
                    os.rename(staged, target)
                else:
                    os.link(staged, target)
            finally:
                staged.unlink(missing_ok=True)
    print("IBERFIT_OFFSITE_DRIVE_CIPHERTEXT_VERIFIED")


# The 2026-10-16 enriched format adds these exact files INSIDE the
# authenticated encrypted TAR. Preserve support for legacy TARs.
EXTRA_FILES = frozenset((
    "storage-inventory.json",
    "storage-post-inventory.json",
    "platform-catalog-source.json",
))
ACCESS_ACL_FILE = "access-acl-source.json"
ACCESS_ACL_KEYS = frozenset(("schema_acl", "column_acl", "database_acl"))
ROLE_FILE = "global-roles.sql"
VAULT_ROOT_FILE = "vault-root-key.json"
HOSTED_AUTH_FILE = "hosted-auth-config.json"
MAX_VAULT_ROOT_BYTES = 1024
MAX_HOSTED_AUTH_BYTES = 2 * 1024 * 1024
AUTH_CENSUS_FILE = "auth-vault-source.json"
VAULT_COMMITMENT_FILE = "vault-ciphertext-source.json"
MAX_VAULT_COMMITMENT_BYTES = 1024
AUTH_STORAGE_ROWS_FILE = "auth-storage-rows-source.json"
MAX_AUTH_STORAGE_ROWS_BYTES = 8192
AUTH_CENSUS_KEYS = frozenset((
    "auth_users", "auth_identities", "auth_sessions", "auth_refresh_tokens",
    "auth_mfa_factors", "auth_webauthn_credentials", "auth_oauth_clients",
    "auth_sso_providers", "auth_saml_providers", "auth_custom_oauth_providers",
    "vault_secrets", "storage_buckets", "storage_objects",
))
MAX_AUTH_CENSUS_BYTES = 8192
MAX_ROLES_BYTES = 8 * 1024 * 1024
CORE_ROLES = (
    "postgres", "anon", "authenticated", "authenticator",
    "service_role", "supabase_admin", "supabase_auth_admin",
    "supabase_storage_admin",
)
CATALOG_KEYS = frozenset((
    "roles", "role_memberships", "relation_security", "default_privileges",
    "function_security", "policies", "triggers", "constraints", "indexes",
    "extensions", "bucket_configuration", "migration_history",
))
MAX_JSON_BYTES = 64 * 1024 * 1024
HEX64 = re.compile(r"[0-9a-f]{64}")
UUID = re.compile(r"[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}", re.I)
TIMESTAMP = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z")


def allowed_tar_file(name):
    return name in EXTRA_FILES or name in (ACCESS_ACL_FILE, ROLE_FILE, AUTH_CENSUS_FILE, VAULT_ROOT_FILE, HOSTED_AUTH_FILE, VAULT_COMMITMENT_FILE, AUTH_STORAGE_ROWS_FILE) or name in ("database.pgcustom", "storage/manifest.json") or (
        re.fullmatch(r"storage/files/[0-9]{6,12}\.bin", name) is not None)


def protected_json(path):
    require(path.is_file() and not path.is_symlink(), "METADATA_NOT_REGULAR")
    size = path.stat().st_size
    require(2 <= size <= MAX_JSON_BYTES, "METADATA_SIZE_INVALID")
    try:
        with path.open("r", encoding="utf-8") as stream:
            return json.load(stream)
    except (UnicodeError, ValueError):
        raise ValueError("IBERFIT_OFFSITE_METADATA_JSON_INVALID")


def inventory_rows(payload):
    require(isinstance(payload, list) and len(payload) <= MAX_ITEMS,
            "INVENTORY_INVALID")
    result = {}
    for x in payload:
        require(isinstance(x, dict) and set(x) == {
            "bucket_id", "name", "id", "version", "updated_at", "size"
        }, "INVENTORY_ENTRY_INVALID")
        bucket, name, uid = x["bucket_id"], x["name"], x["id"]
        require(isinstance(bucket, str) and bool(bucket)
                and isinstance(name, str) and bool(name)
                and isinstance(uid, str) and UUID.fullmatch(uid),
                "INVENTORY_IDENTITY_INVALID")
        require(x["version"] is None or isinstance(x["version"], str),
                "INVENTORY_VERSION_INVALID")
        require(x["updated_at"] is None or (
            isinstance(x["updated_at"], str)
            and TIMESTAMP.fullmatch(x["updated_at"])),
            "INVENTORY_TIMESTAMP_INVALID")
        require(x["size"] is None or (isinstance(x["size"], str)
                and re.fullmatch(r"0|[1-9]\d*", x["size"])),
                "INVENTORY_SIZE_INVALID")
        key = (bucket, name)
        require(key not in result, "INVENTORY_DUPLICATE")
        result[key] = (uid.lower(), x["version"], x["updated_at"], x["size"])
    return result


def validate_storage_manifest(base, archived_members):
    # Every historical generation has a Storage manifest inside its
    # authenticated TAR, even if it predates before/after inventories.
    manifest = protected_json(base / "storage" / "manifest.json")
    require(isinstance(manifest, dict)
            and set(manifest) == {"schema", "project", "objects"}
            and manifest["schema"] == "iberfit.storage.backup.v1"
            and manifest["project"] == "pjhmrhejsoofmouedavw"
            and isinstance(manifest["objects"], list)
            and len(manifest["objects"]) <= MAX_ITEMS,
            "MANIFEST_INVALID")
    seen = set()
    expected_members = set()
    result = {}
    for idx, x in enumerate(manifest["objects"]):
        require(isinstance(x, dict)
                and set(x) == {"bucket", "name", "relative", "bytes", "sha256"}
                and isinstance(x["bucket"], str) and bool(x["bucket"])
                and isinstance(x["name"], str) and bool(x["name"])
                and x["relative"] == "files/" + str(idx).zfill(6) + ".bin"
                and type(x["bytes"]) is int
                and 0 <= x["bytes"] <= MAX_STORAGE_OBJECT_BYTES
                and isinstance(x["sha256"], str)
                and HEX64.fullmatch(x["sha256"]),
                "MANIFEST_ENTRY_INVALID")
        key = (x["bucket"], x["name"])
        require(key not in seen, "MANIFEST_OBJECT_DUPLICATE")
        seen.add(key)
        expected_members.add("storage/" + x["relative"])
        result[key] = x["bytes"]

    # Never accept a successful historical unpack with missing, extra or
    # tampered Storage bytes just because it lacks enriched inventories.
    actual_members = {
        name for name in archived_members if name.startswith("storage/files/")
    }
    require(actual_members == expected_members, "STORAGE_FILES_SET_MISMATCH")
    for idx, x in enumerate(manifest["objects"]):
        target = base / "storage" / x["relative"]
        require(target.is_file() and not target.is_symlink(),
                "STORAGE_FILE_NOT_REGULAR")
        require(target.stat().st_size == x["bytes"],
                "STORAGE_FILE_SIZE_MISMATCH")
        require(hash_file(target) == x["sha256"],
                "STORAGE_FILE_CHECKSUM_MISMATCH")
    return result


def validate_enriched_archive(base, manifest_sizes):
    before = inventory_rows(protected_json(base / "storage-inventory.json"))
    after = inventory_rows(protected_json(base / "storage-post-inventory.json"))
    require(before == after, "INVENTORY_CHANGED_DURING_EXPORT")
    require(len(manifest_sizes) == len(before),
            "MANIFEST_COUNT_MISMATCH")
    require(set(manifest_sizes) == set(before),
            "INVENTORY_MANIFEST_MISMATCH")
    for key, bytes_count in manifest_sizes.items():
        size = before[key][3]
        require(size is None or int(size) == bytes_count,
                "STORAGE_SIZE_MISMATCH")
    catalog = protected_json(base / "platform-catalog-source.json")
    require(isinstance(catalog, dict) and
            set(catalog) == CATALOG_KEYS | {"schema"} and
            catalog.get("schema") == "iberfit.m44.platform.catalog.v1" and
            all(isinstance(catalog.get(k), str)
                and HEX64.fullmatch(catalog[k]) for k in CATALOG_KEYS),
            "PLATFORM_CATALOG_INVALID")



def validate_optional_auth_census(path):
    require(path.is_file() and not path.is_symlink(), "AUTH_CENSUS_NOT_REGULAR")
    require(150 <= path.stat().st_size <= MAX_AUTH_CENSUS_BYTES,
            "AUTH_CENSUS_SIZE_INVALID")
    census = protected_json(path)
    require(isinstance(census, dict) and
            set(census) == {"schema", "captured_at", "counts"} and
            census["schema"] == "iberfit.m44.auth-vault-cardinality.v1",
            "AUTH_CENSUS_SCHEMA_INVALID")
    stamp = census["captured_at"]
    require(isinstance(stamp, str) and re.fullmatch(
        r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z", stamp),
        "AUTH_CENSUS_TIME_INVALID")
    counts = census["counts"]
    require(isinstance(counts, dict) and set(counts) == AUTH_CENSUS_KEYS
            and all(type(n) is int and 0 <= n <= 9007199254740991
                    for n in counts.values()),
            "AUTH_CENSUS_COUNTS_INVALID")


def validate_optional_vault_commitment(base):
    item = base / VAULT_COMMITMENT_FILE
    require(item.is_file() and not item.is_symlink() and
            100 <= item.stat().st_size <= MAX_VAULT_COMMITMENT_BYTES,
            "VAULT_COMMITMENT_FILE_INVALID")
    require(os.name == "nt" or (item.stat().st_mode & 0o077) == 0,
            "VAULT_COMMITMENT_NOT_PRIVATE")
    v = protected_json(item)
    require(isinstance(v, dict) and set(v) == {"schema", "rows", "sha256"}
            and v["schema"] == "iberfit.m44.vault-ciphertext-commitment.v1"
            and type(v["rows"]) is int and 0 <= v["rows"] <= 9007199254740991
            and isinstance(v["sha256"], str) and re.fullmatch(r"[a-f0-9]{64}", v["sha256"]),
            "VAULT_COMMITMENT_INVALID")
    validate_optional_auth_census(base / AUTH_CENSUS_FILE)
    census = protected_json(base / AUTH_CENSUS_FILE)
    require(v["rows"] == census["counts"]["vault_secrets"], "VAULT_COMMITMENT_COUNT_MISMATCH")


def validate_optional_auth_storage_rows(base):
    item = base / AUTH_STORAGE_ROWS_FILE
    require(item.is_file() and not item.is_symlink() and
            100 <= item.stat().st_size <= MAX_AUTH_STORAGE_ROWS_BYTES,
            "AUTH_STORAGE_ROWS_FILE_INVALID")
    require(os.name == "nt" or (item.stat().st_mode & 0o077) == 0,
            "AUTH_STORAGE_ROWS_NOT_PRIVATE")
    v = protected_json(item)
    keys = AUTH_CENSUS_KEYS - {"vault_secrets"}
    require(isinstance(v, dict) and set(v) == {"schema", "tables"}
            and v["schema"] == "iberfit.m44.auth-storage-row-commitment.v1"
            and isinstance(v["tables"], dict) and set(v["tables"]) == keys,
            "AUTH_STORAGE_ROWS_INVALID")
    validate_optional_auth_census(base / AUTH_CENSUS_FILE)
    counts = protected_json(base / AUTH_CENSUS_FILE)["counts"]
    for key in keys:
        t = v["tables"][key]
        require(isinstance(t, dict) and set(t) == {"rows", "sha256"}
                and type(t["rows"]) is int and t["rows"] == counts[key]
                and isinstance(t["sha256"], str) and HEX64.fullmatch(t["sha256"]),
                "AUTH_STORAGE_ROWS_INVALID")


def validate_optional_platform_credentials(base):
    # Only check plaintext INSIDE the operator's authenticated decrypt workspace.
    # Never print even a digest of Vault root keys or hosted Auth settings.
    root_path = base / VAULT_ROOT_FILE
    auth_path = base / HOSTED_AUTH_FILE
    for item, limit in ((root_path, MAX_VAULT_ROOT_BYTES),
                        (auth_path, MAX_HOSTED_AUTH_BYTES)):
        require(item.is_file() and not item.is_symlink() and
                125 <= item.stat().st_size <= limit,
                "PLATFORM_SECRET_FILE_INVALID")
        require(os.name == "nt" or (item.stat().st_mode & 0o077) == 0,
                "PLATFORM_SECRET_FILE_NOT_PRIVATE")
    root = protected_json(root_path)
    require(isinstance(root, dict) and
            set(root) == {"schema", "project_ref", "root_key"} and
            root["schema"] == "iberfit.m44.vault-root-key-archive.v1" and
            root["project_ref"] == "pjhmrhejsoofmouedavw" and
            isinstance(root["root_key"], str) and
            re.fullmatch(r"[0-9a-f]{64}", root["root_key"]) is not None,
            "VAULT_KEY_ARCHIVE_INVALID")
    hosted = protected_json(auth_path)
    require(isinstance(hosted, dict) and
            set(hosted) == {"schema", "project_ref", "config"} and
            hosted["schema"] == "iberfit.m44.hosted-auth-config-archive.v1" and
            hosted["project_ref"] == "pjhmrhejsoofmouedavw" and
            isinstance(hosted["config"], dict) and
            len(hosted["config"]) >= 8,
            "HOSTED_AUTH_ARCHIVE_INVALID")
    config = hosted["config"]
    require(config.get("site_url") == "https://app.iberfit.cl/" and
            config.get("disable_signup") is True and
            config.get("external_anonymous_users_enabled") is not True and
            config.get("mailer_autoconfirm") is not True and
            config.get("mailer_allow_unverified_email_sign_ins") is not True and
            config.get("mailer_secure_email_change_enabled") is True,
            "HOSTED_AUTH_SECURITY_DRIFT")
    for name in ("smtp_host", "smtp_admin_email", "smtp_user",
                 "smtp_sender_name"):
        require(isinstance(config.get(name), str) and
                bool(config[name].strip()), "HOSTED_AUTH_SMTP_INVALID")
    try:
        strength = int(config.get("password_min_length"))
        port = int(config.get("smtp_port"))
    except (ValueError, TypeError):
        raise ValueError("IBERFIT_OFFSITE_HOSTED_AUTH_NUMERIC_INVALID")
    require(strength >= 8 and 1 <= port <= 65535,
            "HOSTED_AUTH_LIMIT_INVALID")


def validate_optional_role_archive(path):
    require(path.is_file() and not path.is_symlink(), "ROLES_NOT_REGULAR")
    size = path.stat().st_size
    require(300 <= size <= MAX_ROLES_BYTES, "ROLES_SIZE_INVALID")
    try:
        sql = path.read_text(encoding="utf-8")
    except UnicodeError:
        raise ValueError("IBERFIT_OFFSITE_ROLES_UTF8_INVALID")
    require(re.search(r"^--\s*PostgreSQL database cluster dump",
                      sql, flags=re.M) is not None,
            "ROLES_PGDUMP_HEADER_MISSING")
    require("PostgreSQL database cluster dump complete" in sql,
            "ROLES_PGDUMP_TRAILER_MISSING")
    # Role-password declarations are forbidden even if the dump is encrypted.
    # Never print raw SQL, role names, arguments or recovered paths.
    require(re.search(r"\bPASSWORD\b", sql, re.I) is None,
            "ROLES_PASSWORD_CLAUSE_FORBIDDEN")
    for name in CORE_ROLES:
        quoted = re.escape(name)
        require(re.search(
            r"\bCREATE\s+ROLE\s+(?:\"" + quoted + r"\"|" + quoted + r")\s*;",
            sql, re.I) is not None, "ROLES_REQUIRED_ROLE_MISSING")
    require(re.search(r"\bALTER\s+ROLE\s+", sql, re.I) is not None,
            "ROLES_ATTRIBUTES_MISSING")


def publish_verified_archive(stage, destination, existed, *,
                             supports_replace_directory=None):
    # POSIX replaces an EMPTY directory atomically. Windows cannot replace
    # an existing directory; and a mounted destination cannot be replaced
    # even on POSIX. Keep the explicit rollback fallback for those cases.
    if supports_replace_directory is None:
        supports_replace_directory = os.name != "nt"
    require(not destination.is_symlink(), "RESTORE_DIR_SYMLINK_FORBIDDEN")
    staging_inside_mount = stage.parent == destination
    if existed:
        require(destination.is_dir(), "RESTORE_DESTINATION_CHANGED")
        contents = list(destination.iterdir())
        require(contents == [stage] if staging_inside_mount
                else not contents, "RESTORE_DESTINATION_CHANGED")
    else:
        require(not destination.exists(), "RESTORE_DESTINATION_CHANGED")
    if (not existed or supports_replace_directory) and not staging_inside_mount:
        # Staging is a sibling, so this is one same-filesystem namespace
        # operation. A crash cannot expose a partially moved file set.
        os.replace(stage, destination)
        return
    # Windows compatibility when the caller supplied an existing empty dir.
    # This fallback remains only exception-safe, not crash-atomic.
    published = []
    try:
        for child in stage.iterdir():
            final = destination / child.name
            require(not final.exists() and not final.is_symlink(),
                    "RESTORE_DESTINATION_CHANGED")
            os.rename(child, final)
            published.append(final)
    except BaseException:
        for final in reversed(published):
            if final.is_dir() and not final.is_symlink():
                shutil.rmtree(final)
            else:
                final.unlink(missing_ok=True)
        raise


def unpack_tar(archive, directory):
    # Refuse the supplied symlink itself instead of silently resolving it
    # to a different location that might hold unrelated data.
    supplied = pathlib.Path(directory)
    require(not supplied.is_symlink(), "RESTORE_DIR_SYMLINK_FORBIDDEN")
    base = supplied.resolve()
    existed = base.exists()
    require(not existed or (base.is_dir() and not any(base.iterdir())),
            "RESTORE_DIR_NOT_EMPTY")
    require(base.parent.is_dir(), "RESTORE_PARENT_INVALID")
    # A mount point or separate device must keep decrypted temporary bytes
    # within the explicitly selected recovery volume. Replacing that root
    # with os.replace is not portable and often returns EBUSY/EXDEV.
    mounted_target = existed and (
        os.path.ismount(base)
        or base.stat().st_dev != base.parent.stat().st_dev
    )
    stage_parent = base if mounted_target else base.parent
    # Sibling staging permits an atomic namespace commit. Mount targets
    # instead retain the previous rollback implementation for compatibility.
    with tempfile.TemporaryDirectory(prefix=".m44-private-stage-",
                                     dir=stage_parent) as temp:
        stage = pathlib.Path(temp)
        os.chmod(stage, 0o700)
        present = set()
        total = 0
        with tarfile.open(archive, mode="r:") as bundle:
            for member in bundle:
                name = member.name.removeprefix("./").rstrip("/")
                require(name not in present, "TAR_DUPLICATE_ENTRY")
                present.add(name)
                if member.isdir():
                    require(name in ("storage", "storage/files"), "TAR_UNSAFE_DIRECTORY")
                    (stage / name).mkdir(parents=True, exist_ok=True)
                    continue
                require(member.isfile() and allowed_tar_file(name), "TAR_UNSAFE_ENTRY")
                # Apply producer-compatible limits at the TAR header
                # BEFORE writing the untrusted member to private staging.
                # Legacy Storage is still accepted; excessive blobs are not.
                limit = (MAX_VAULT_ROOT_BYTES if name == VAULT_ROOT_FILE
                         else MAX_HOSTED_AUTH_BYTES if name == HOSTED_AUTH_FILE
                         else MAX_AUTH_CENSUS_BYTES if name == AUTH_CENSUS_FILE
                         else MAX_VAULT_COMMITMENT_BYTES if name == VAULT_COMMITMENT_FILE
                         else MAX_AUTH_STORAGE_ROWS_BYTES if name == AUTH_STORAGE_ROWS_FILE
                         else 1024 if name == ACCESS_ACL_FILE
                         else MAX_JSON_BYTES if name in EXTRA_FILES or name == "storage/manifest.json"
                         else MAX_ROLES_BYTES if name == ROLE_FILE
                         else MAX_STORAGE_OBJECT_BYTES
                         if name.startswith("storage/files/")
                         else MAX_TAR_BYTES)
                require(0 <= member.size <= limit, "TAR_MEMBER_TOO_LARGE")
                total += member.size
                require(total <= MAX_TAR_BYTES and len(present) <= MAX_ITEMS,
                        "TAR_LIMIT_EXCEEDED")
                target = stage / name
                target.parent.mkdir(parents=True, exist_ok=True)
                require(target.resolve().is_relative_to(stage), "TAR_PATH_ESCAPE")
                source = bundle.extractfile(member)
                require(source is not None, "TAR_MEMBER_MISSING")
                with source, open(target, "xb") as output:
                    os.chmod(target, 0o600)
                    shutil.copyfileobj(source, output, length=1024 * 1024)
                    # A maliciously truncated TAR may have a valid header
                    # but fewer extracted bytes; never publish it.
                    require(output.tell() == member.size,
                            "TAR_MEMBER_SIZE_MISMATCH")
        require({"database.pgcustom", "storage/manifest.json"}.issubset(present),
                "TAR_REQUIRED_COMPONENT_MISSING")
        # Even legacy backups claim a PostgreSQL custom-format dump. Reject an
        # empty/wrongly labeled body before reporting a structurally valid TAR.
        # The real pg_restore is STILL required to prove SQL restorability.
        database_dump = stage / "database.pgcustom"
        require(database_dump.is_file() and not database_dump.is_symlink()
                and database_dump.stat().st_size >= 16,
                "PGCUSTOM_ARCHIVE_INVALID")
        with database_dump.open("rb") as stream:
            require(stream.read(5) == b"PGDMP", "PGCUSTOM_MAGIC_INVALID")
        # Both legacy and enriched backups carry Storage hashes. The
        # inventories/catalog are additional guarantees, never a reason
        # to skip the bytes check on an older authenticated archive.
        manifest_sizes = validate_storage_manifest(stage, present)
        extension = present.intersection(EXTRA_FILES)
        require(not extension or extension == EXTRA_FILES,
                "PARTIAL_ENRICHED_ARCHIVE")
        if extension:
            validate_enriched_archive(stage, manifest_sizes)
        if ACCESS_ACL_FILE in present:
            require(extension == EXTRA_FILES, "ACCESS_ACL_WITHOUT_ENRICHED_ARCHIVE")
            acl = protected_json(stage / ACCESS_ACL_FILE)
            require(isinstance(acl, dict)
                    and set(acl) == ACCESS_ACL_KEYS | {"schema"}
                    and acl.get("schema") == "iberfit.m44.access-acl-supplement.v1"
                    and all(isinstance(acl.get(k), str) and HEX64.fullmatch(acl[k])
                            for k in ACCESS_ACL_KEYS), "ACCESS_ACL_INVALID")
        if ROLE_FILE in present:
            require(extension == EXTRA_FILES, "ROLES_WITHOUT_ENRICHED_METADATA")
            validate_optional_role_archive(stage / ROLE_FILE)
        if AUTH_CENSUS_FILE in present:
            require(extension == EXTRA_FILES and ROLE_FILE in present,
                    "AUTH_CENSUS_WITHOUT_ENRICHED_ARCHIVE")
            validate_optional_auth_census(stage / AUTH_CENSUS_FILE)
        newer = present.intersection({VAULT_ROOT_FILE, HOSTED_AUTH_FILE})
        if newer:
            require(newer == {VAULT_ROOT_FILE, HOSTED_AUTH_FILE}
                    and extension == EXTRA_FILES and ROLE_FILE in present
                    and AUTH_CENSUS_FILE in present,
                    "PLATFORM_SECRETS_ARCHIVE_PARTIAL")
            validate_optional_platform_credentials(stage)
        if VAULT_COMMITMENT_FILE in present:
            require(newer == {VAULT_ROOT_FILE, HOSTED_AUTH_FILE}, "VAULT_COMMITMENT_WITHOUT_PLATFORM_ARCHIVE")
            validate_optional_vault_commitment(stage)
        if AUTH_STORAGE_ROWS_FILE in present:
            require(VAULT_COMMITMENT_FILE in present, "AUTH_STORAGE_ROWS_WITHOUT_VAULT_COMMITMENT")
            validate_optional_auth_storage_rows(stage)
        # All members, hashes and optional role data must pass before a
        # single publish operation makes them visible.
        publish_verified_archive(stage, base, existed,
                                 supports_replace_directory=(
                                     os.name != "nt" and not mounted_target))
    # No unverified snapshot is announced. This marker is only emitted
    # after staging and full publication have both succeeded.
    print("IBERFIT_OFFSITE_STORAGE_MANIFEST_BYTES_SHA256_VERIFIED")
    if extension:
        print("IBERFIT_OFFSITE_ENRICHED_STORAGE_BYTES_SHA256_VERIFIED")
    if ACCESS_ACL_FILE in present:
        print("IBERFIT_OFFSITE_ACCESS_ACL_SOURCE_STRUCTURE_VERIFIED_ONLY")
    print("IBERFIT_OFFSITE_DECRYPTED_ARCHIVE_STRUCTURE_VERIFIED")

def main():
    require(len(sys.argv) == 5 if sys.argv[1:2] == ["unwrap"] else
            len(sys.argv) == 4 if sys.argv[1:2] == ["unpack"] else False,
            "USAGE_INVALID")
    if sys.argv[1] == "unwrap":
        unwrap_zip(sys.argv[2], sys.argv[3], sys.argv[4])
    else:
        unpack_tar(sys.argv[2], sys.argv[3])


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, zipfile.BadZipFile, tarfile.TarError, EOFError):
        print("IBERFIT_OFFSITE_VALIDATION_FAILED", file=sys.stderr)
        sys.exit(1)
