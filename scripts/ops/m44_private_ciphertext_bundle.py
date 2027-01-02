"""Package one encrypted IBF from a private workspace, never plaintext.

The CLI takes a layout selector, not filesystem paths. Both supported
production/synthetic callers run in a dedicated workspace on Linux.
"""
import os
import stat
import sys
import zipfile
from contextlib import ExitStack

MAX_BYTES = 512 * 1024 * 1024
NAME = "iberfit-prod-recovery.ibf"
ARCHIVE = "archive.zip"
DIR_FLAGS = os.O_RDONLY | getattr(os, "O_DIRECTORY", 0) | getattr(os, "O_NOFOLLOW", 0)


def identity(info):
    return info.st_dev, info.st_ino


def fingerprint(info):
    return (*identity(info), info.st_size, info.st_mtime_ns, info.st_ctime_ns, info.st_nlink)


def private_directory(fd):
    info = os.fstat(fd)
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
        raise ValueError("PRIVATE_DIRECTORY")


def pack(layout):
    # Fail closed if descriptor-relative, no-follow operations are unavailable.
    if (sys.platform != "linux" or not os.O_NOFOLLOW or not os.O_DIRECTORY or
            not {os.open, os.stat, os.unlink}.issubset(os.supports_dir_fd)):
        raise ValueError("PLATFORM")
    if layout not in ("--runner", "--synthetic"):
        raise ValueError("LAYOUT")

    with ExitStack() as stack:
        root = os.open(".", DIR_FLAGS)
        stack.callback(os.close, root)
        private_directory(root)
        if layout == "--runner":
            source_dir = os.open("cipher", DIR_FLAGS, dir_fd=root)
            stack.callback(os.close, source_dir)
            target_dir = os.open("private-custody", DIR_FLAGS, dir_fd=root)
        else:
            source_dir = root
            target_dir = os.open("custody", DIR_FLAGS, dir_fd=root)
        stack.callback(os.close, target_dir)
        private_directory(source_dir)
        private_directory(target_dir)

        fd = os.open(NAME, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=source_dir)
        with os.fdopen(fd, "rb") as inp:
            before = os.fstat(inp.fileno())
            if (not stat.S_ISREG(before.st_mode) or before.st_nlink != 1 or
                    before.st_size < 53 or before.st_size > MAX_BYTES - 1024 or
                    inp.read(8) != b"IBFBAK01"):
                raise ValueError("CIPHERTEXT")
            inp.seek(0)
            outfd = os.open(ARCHIVE, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW,
                            0o600, dir_fd=target_dir)
            created = os.fstat(outfd)
            try:
                with os.fdopen(outfd, "wb") as out:
                    with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_STORED) as bundle:
                        info = zipfile.ZipInfo(NAME)
                        info.create_system = 3
                        info.external_attr = (stat.S_IFREG | 0o600) << 16
                        remaining = before.st_size
                        with bundle.open(info, "w") as entry:
                            while remaining:
                                block = inp.read(min(remaining, 1024 * 1024))
                                if not block:
                                    raise ValueError("SOURCE_DRIFT")
                                entry.write(block)
                                remaining -= len(block)
                            if inp.read(1):
                                raise ValueError("SOURCE_DRIFT")
                    after = os.fstat(inp.fileno())
                    current = os.stat(NAME, dir_fd=source_dir, follow_symlinks=False)
                    if fingerprint(before) != fingerprint(after) or fingerprint(after) != fingerprint(current):
                        raise ValueError("SOURCE_DRIFT")
                    if layout == "--runner" and identity(os.stat("cipher", dir_fd=root, follow_symlinks=False)) != identity(os.fstat(source_dir)):
                        raise ValueError("SOURCE_DIRECTORY_DRIFT")
                    if layout == "--runner":
                        target_current = os.stat("private-custody", dir_fd=root, follow_symlinks=False)
                    else:
                        target_current = os.stat("custody", dir_fd=root, follow_symlinks=False)
                    if identity(target_current) != identity(os.fstat(target_dir)):
                        raise ValueError("TARGET_DIRECTORY_DRIFT")
                    out.flush()
                    if os.fstat(out.fileno()).st_size > MAX_BYTES:
                        raise ValueError("LIMIT")
                    os.fsync(out.fileno())
                    if identity(os.stat(ARCHIVE, dir_fd=target_dir, follow_symlinks=False)) != identity(created):
                        raise ValueError("TARGET_DRIFT")
            except BaseException:
                # Only remove the file this invocation created; never a replacement.
                try:
                    current = os.stat(ARCHIVE, dir_fd=target_dir, follow_symlinks=False)
                    if identity(current) == identity(created):
                        os.unlink(ARCHIVE, dir_fd=target_dir)
                except FileNotFoundError:
                    pass
                raise


if __name__ == "__main__":
    try:
        if len(sys.argv) != 2:
            raise ValueError("ARGS")
        pack(sys.argv[1])
    except Exception:
        print("M44_PRIVATE_BUNDLE_REJECTED", file=sys.stderr)
        sys.exit(1)
