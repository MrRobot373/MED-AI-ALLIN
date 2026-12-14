"""Where uploaded files live, and the one place that reads and writes them.

With `DATA_ENCRYPTION_KEY` set, new files are written encrypted (AES-256-GCM); reads accept both
encrypted and plain files, so enabling encryption on an existing install is safe and
`python -m app.cli encrypt-existing` converts what is already there.

This protects the uploaded documents. The database and the search index are protected by
encrypting the disk or volume they sit on, which the installer asks the operator to confirm.

Where the bytes go: the server's disk (``STORAGE_BACKEND=local``, the default), or an S3-compatible object store
(``STORAGE_BACKEND=s3``: hosted installs, several app machines). Callers keep passing the same paths under
``DATA_DIR``; with S3 the path relative to ``DATA_DIR`` is the object key (under ``S3_PREFIX``).
"""

from __future__ import annotations

from pathlib import Path

from app.core import fileenc
from app.core.config import get_settings

_s3 = None


def _remote():
    """The S3 client when object storage is configured, else None."""
    global _s3
    s = get_settings()
    if (s.storage_backend or "local").lower() != "s3":
        return None
    if _s3 is None:
        from app.core.s3 import S3

        if not (s.s3_bucket and s.s3_endpoint and s.s3_access_key_id and s.s3_secret_access_key):
            raise RuntimeError(
                "STORAGE_BACKEND=s3 needs S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY."
            )
        _s3 = S3(s.s3_endpoint, s.s3_bucket, s.s3_region, s.s3_access_key_id, s.s3_secret_access_key)
    return _s3


def object_key(path: str | Path) -> str:
    """The object key for a path: relative to DATA_DIR, under S3_PREFIX."""
    s = get_settings()
    p = Path(path)
    try:
        rel = p.resolve().relative_to(s.data_dir.resolve()).as_posix()
    except ValueError:
        rel = p.as_posix().lstrip("/")
    prefix = (s.s3_prefix or "").strip("/")
    return f"{prefix}/{rel}" if prefix else rel


def _key() -> bytes | None:
    secret = get_settings().data_encryption_key
    return fileenc.derive_key(secret) if secret else None


def encryption_enabled() -> bool:
    return _key() is not None


def write(path: Path, data: bytes) -> None:
    key = _key()
    remote = _remote()
    if remote is not None:
        remote.put(object_key(path), fileenc.encrypt_bytes(data, key) if key else data)
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".part")
    tmp.write_bytes(fileenc.encrypt_bytes(data, key) if key else data)
    tmp.replace(path)


def read(path: str | Path) -> bytes:
    remote = _remote()
    raw = remote.get(object_key(path)) if remote is not None else Path(path).read_bytes()
    if fileenc.is_encrypted(raw[:8]):
        key = _key()
        if key is None:
            raise fileenc.DecryptionError("This file is encrypted but DATA_ENCRYPTION_KEY is not set.")
        return fileenc.decrypt_bytes(raw, key)
    return raw


def exists(path: str | Path) -> bool:
    remote = _remote()
    return remote.head(object_key(path)) if remote is not None else Path(path).exists()


def delete(path: str | Path) -> None:
    remote = _remote()
    if remote is not None:
        remote.delete(object_key(path))
        return
    Path(path).unlink(missing_ok=True)


def delete_tree(folder: str | Path) -> None:
    """Everything under a folder (a hospital's files when it is deleted)."""
    remote = _remote()
    if remote is not None:
        remote.delete_prefix(object_key(folder).rstrip("/") + "/")
        return
    import shutil

    shutil.rmtree(folder, ignore_errors=True)


def encrypt_existing(root: Path | None = None) -> tuple[int, int]:
    """Encrypts every plain upload in place. Returns (converted, already encrypted)."""
    key = _key()
    if key is None:
        raise fileenc.DecryptionError("Set DATA_ENCRYPTION_KEY first.")
    if _remote() is not None:
        raise RuntimeError(
            "Files in object storage are encrypted as they are written; convert local files before moving them."
        )
    base = root or get_settings().uploads_dir
    done = skipped = 0
    for p in base.rglob("*"):
        if not p.is_file() or p.suffix == ".part":
            continue
        with p.open("rb") as f:
            head = f.read(8)
        if fileenc.is_encrypted(head):
            skipped += 1
            continue
        write(p, p.read_bytes())
        done += 1
    return done, skipped
