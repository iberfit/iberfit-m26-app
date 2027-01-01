"""Package exactly one verified encrypted IBF file; never inspect plaintext."""
import os
import pathlib
import stat
import sys
import zipfile
import shutil

MAX_BYTES = 512 * 1024 * 1024
NAME = "iberfit-prod-recovery.ibf"

def pack(source, dest):
    src = pathlib.Path(source)
    target = pathlib.Path(dest)
    if src.name != NAME or src.is_symlink() or target.exists() or target.is_symlink():
        raise ValueError("PATH")
    fd = os.open(src, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_BINARY", 0))
    created = False
    try:
        with os.fdopen(fd, "rb") as inp:
            before = os.fstat(inp.fileno())
            if (not stat.S_ISREG(before.st_mode) or before.st_size < 53 or
                    before.st_size > MAX_BYTES - 1024 or inp.read(8) != b"IBFBAK01"):
                raise ValueError("CIPHERTEXT")
            inp.seek(0)
            # Exclusive creation, no inherited filenames, deterministic archive.
            outfd = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_BINARY", 0), 0o600)
            created = True
            with os.fdopen(outfd, "wb") as out:
                with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_STORED) as bundle:
                    info = zipfile.ZipInfo(NAME)
                    info.create_system = 3
                    info.external_attr = (stat.S_IFREG | 0o600) << 16
                    with bundle.open(info, "w") as entry:
                        shutil.copyfileobj(inp, entry, length=1024 * 1024)
                after = os.fstat(inp.fileno())
                if (before.st_size, before.st_mtime_ns, before.st_ctime_ns) != (after.st_size, after.st_mtime_ns, after.st_ctime_ns):
                    raise ValueError("SOURCE_DRIFT")
                out.flush()
                os.fsync(out.fileno())
        if target.stat().st_size > MAX_BYTES:
            raise ValueError("LIMIT")
    except BaseException:
        if created:
            target.unlink(missing_ok=True)
        raise

if __name__ == "__main__":
    try:
        if len(sys.argv) != 3:
            raise ValueError("ARGS")
        pack(sys.argv[1], sys.argv[2])
    except Exception:
        print("M44_PRIVATE_BUNDLE_REJECTED", file=sys.stderr)
        sys.exit(1)
