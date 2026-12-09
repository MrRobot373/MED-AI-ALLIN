"""
Centralized Application & AI Security Utilities for MedVision AI.

Provides:
- Brute-force login rate limiting (per-IP & per-identifier sliding window)
- Outbound SSRF validation for AI gateway & hospital URLs
- Path-traversal-safe vault path resolution & filename sanitization
- Magic-byte upload validation & streaming size caps (scan/report/ZIP)
- Zip-Slip and Zip-Bomb safe archive extraction
- Multi-tenant hospital isolation & feature-matrix permission guards
- Safe prompt delimiter / injection sanitization for untrusted clinical inputs
"""

from __future__ import annotations

import ipaddress
import re
import socket
import time
import zipfile
from collections import defaultdict, deque
from pathlib import Path
from typing import Deque, Dict, Iterable, Optional, Set, Tuple
from urllib.parse import urlparse

from fastapi import HTTPException, UploadFile, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.doctor import Doctor
from app.models.hospital import Hospital
from app.services.features_catalog import merge_feature_matrix


# ---------------------------------------------------------------------------
# 1. Brute-Force Rate Limiting
# ---------------------------------------------------------------------------

class SlidingWindowRateLimiter:
    """In-memory sliding-window rate limiter keyed by client IP and/or username."""

    def __init__(self, max_attempts: int = 10, window_seconds: int = 300):
        self.max_attempts = max_attempts
        self.window_seconds = window_seconds
        self._attempts: Dict[str, Deque[float]] = defaultdict(deque)

    def _prune(self, key: str, now: float) -> Deque[float]:
        q = self._attempts[key]
        cutoff = now - self.window_seconds
        while q and q[0] < cutoff:
            q.popleft()
        return q

    def check_allowed(
        self,
        key: str,
        detail: str = "Too many authentication attempts. Please wait before trying again.",
    ) -> None:
        now = time.monotonic()
        q = self._prune(key, now)
        if len(q) >= self.max_attempts:
            retry_after = max(1, int(self.window_seconds - (now - q[0])))
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=detail,
                headers={"Retry-After": str(retry_after)},
            )

    def record_failure(self, key: str) -> None:
        now = time.monotonic()
        q = self._prune(key, now)
        q.append(now)

    def record_event(self, key: str) -> None:
        self.record_failure(key)

    def reset(self, key: str) -> None:
        self._attempts.pop(key, None)


login_rate_limiter = SlidingWindowRateLimiter(max_attempts=10, window_seconds=300)
ai_rate_limiter = SlidingWindowRateLimiter(max_attempts=40, window_seconds=60)


# ---------------------------------------------------------------------------
# 2. SSRF Protection for Configurable / External AI Endpoints
# ---------------------------------------------------------------------------

_CLOUD_METADATA_HOSTS = {
    "metadata.google.internal",
    "metadata.goog",
    "169.254.169.254",
    "100.100.100.200",
}


def validate_outbound_url(
    raw_url: str,
    *,
    allow_private_network: bool = False,
) -> str:
    """
    Validates an outbound HTTP/HTTPS URL against SSRF vectors.
    - Enforces http/https schemes only.
    - Blocks cloud instance metadata endpoints and link-local addresses.
    - Blocks loopback / private / reserved IPs unless explicitly enabled for
      trusted local/on-premises LLM deployments.
    """
    cleaned = (raw_url or "").strip().rstrip("/")
    if not cleaned:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Target URL cannot be empty.",
        )

    parsed = urlparse(cleaned)
    if parsed.scheme.lower() not in {"http", "https"} or not parsed.netloc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only valid http:// or https:// URLs are permitted.",
        )

    host = (parsed.hostname or "").strip().lower()
    if not host or host in _CLOUD_METADATA_HOSTS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Target host is blocked by SSRF security policy.",
        )

    # Resolve hostnames/IPs to inspect destination IP ranges
    candidate_ips = []
    try:
        candidate_ips.append(ipaddress.ip_address(host))
    except ValueError:
        try:
            infos = socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80))
            for info in infos:
                addr = info[4][0]
                candidate_ips.append(ipaddress.ip_address(addr))
        except socket.gaierror:
            # Host may be internal/offline in dev; allow only if not a metadata literal
            candidate_ips = []

    for ip_obj in candidate_ips:
        if ip_obj.is_link_local or ip_obj.is_multicast or ip_obj.is_unspecified:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Link-local, multicast, or unspecified destination IPs are blocked.",
            )
        if not allow_private_network and (ip_obj.is_private or ip_obj.is_loopback or ip_obj.is_reserved):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Private or loopback addresses are not permitted for cloud gateway endpoints.",
            )

    return cleaned


# ---------------------------------------------------------------------------
# 3. Upload Security, Path Traversal & Zip-Slip Defense
# ---------------------------------------------------------------------------

ALLOWED_SCAN_EXTENSIONS: Set[str] = {
    ".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff", ".dcm", ".dicom", ".zip"
}
ALLOWED_REPORT_EXTENSIONS: Set[str] = {
    ".pdf", ".txt", ".png", ".jpg", ".jpeg"
}

MAX_SCAN_UPLOAD_BYTES = 50 * 1024 * 1024      # 50 MB
MAX_REPORT_UPLOAD_BYTES = 20 * 1024 * 1024    # 20 MB


def sanitize_path_segment(value: str, fallback: str = "record") -> str:
    """Sanitizes user-supplied IDs/names used in filesystem paths to prevent traversal."""
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", (value or "").strip())
    cleaned = cleaned.strip("._-")
    if not cleaned or ".." in cleaned:
        return fallback
    return cleaned[:96]


def resolve_within_base(base_dir: Path, *segments: str) -> Path:
    """Resolves child path under base_dir and verifies containment."""
    base_resolved = base_dir.resolve()
    safe_segments = [sanitize_path_segment(seg) for seg in segments]
    target = (base_resolved.joinpath(*safe_segments)).resolve()
    if target != base_resolved and base_resolved not in target.parents:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid filesystem path segment.",
        )
    return target


def sanitize_upload_filename(
    filename: Optional[str],
    default_stem: str,
    allowed_extensions: Set[str],
) -> Tuple[str, str]:
    """Strips directory components and enforces an extension allowlist."""
    raw_name = Path(filename or "").name
    ext = Path(raw_name).suffix.lower()
    if ext not in allowed_extensions:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported file extension '{ext or 'none'}'. Allowed: {sorted(allowed_extensions)}",
        )
    stem = sanitize_path_segment(Path(raw_name).stem, fallback=default_stem)
    return f"{stem}{ext}", ext


def _matches_magic_bytes(header: bytes, ext: str) -> bool:
    """Checks basic file signature / magic bytes matching the declared extension."""
    if ext == ".pdf":
        return header.startswith(b"%PDF-")
    # Allow interoperable raster image formats (e.g. PNG saved as .jpeg or JPEG saved as .png)
    is_png = header.startswith(b"\x89PNG\r\n\x1a\n")
    is_jpeg = header.startswith(b"\xff\xd8\xff")
    is_bmp = header.startswith(b"BM")
    is_webp = len(header) >= 12 and header[:4] == b"RIFF" and header[8:12] == b"WEBP"
    is_tiff = header.startswith(b"II*\x00") or header.startswith(b"MM\x00*")

    if ext == ".png":
        return is_png or is_jpeg
    if ext in {".jpg", ".jpeg"}:
        return is_jpeg or is_png
    if ext == ".bmp":
        return is_bmp
    if ext == ".webp":
        return is_webp
    if ext in {".tif", ".tiff"}:
        return is_tiff
    if ext == ".zip":
        return header.startswith(b"PK\x03\x04") or header.startswith(b"PK\x05\x06")
    if ext in {".dcm", ".dicom"}:
        # Standard Part-10 DICOM preamble has 'DICM' at byte 128; some raw DICOM datasets omit preamble
        return (len(header) >= 132 and header[128:132] == b"DICM") or len(header) > 8
    if ext == ".txt":
        return b"\x00" not in header[:512]
    return False


async def save_validated_upload(
    upload: UploadFile,
    dest_path: Path,
    *,
    allowed_extensions: Set[str],
    max_bytes: int,
) -> int:
    """
    Streams an UploadFile to disk while enforcing size limits and checking magic bytes.
    Removes partial files if validation fails.
    """
    _, ext = sanitize_upload_filename(upload.filename, "upload", allowed_extensions)
    total = 0
    header = bytearray()

    try:
        dest_path.parent.mkdir(parents=True, exist_ok=True)
        await upload.seek(0)
        with open(dest_path, "wb") as out:
            while True:
                chunk = await upload.read(64 * 1024)
                if not chunk:
                    break
                total += len(chunk)
                if total > max_bytes:
                    raise HTTPException(
                        status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                        detail=f"Uploaded file exceeds maximum allowed size ({max_bytes // (1024 * 1024)} MB).",
                    )
                if len(header) < 256:
                    header.extend(chunk[: 256 - len(header)])
                out.write(chunk)

        if total == 0 or not _matches_magic_bytes(bytes(header), ext):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Uploaded file content does not match declared '{ext}' format or is empty.",
            )
        return total
    except HTTPException:
        if dest_path.exists():
            dest_path.unlink(missing_ok=True)
        raise
    except Exception as exc:
        if dest_path.exists():
            dest_path.unlink(missing_ok=True)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Failed to process uploaded file safely.",
        ) from exc


def safe_extract_zip(
    zip_path: Path,
    dest_dir: Path,
    *,
    max_files: int = 500,
    max_uncompressed_bytes: int = 250 * 1024 * 1024,
) -> None:
    """Extracts ZIP entries safely, blocking Zip-Slip traversal and Zip-Bomb expansion."""
    dest_resolved = dest_dir.resolve()
    dest_resolved.mkdir(parents=True, exist_ok=True)

    with zipfile.ZipFile(zip_path, "r") as zf:
        infos = zf.infolist()
        if len(infos) > max_files:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Archive exceeds maximum permitted entry count.",
            )

        total_size = 0
        for info in infos:
            if info.is_dir():
                continue
            total_size += max(0, info.file_size)
            if total_size > max_uncompressed_bytes:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Archive exceeds maximum uncompressed size limit.",
                )

            target = (dest_resolved / info.filename).resolve()
            if dest_resolved not in target.parents:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Unsafe path entry detected inside archive.",
                )

            target.parent.mkdir(parents=True, exist_ok=True)
            with zf.open(info, "r") as src, open(target, "wb") as dst:
                dst.write(src.read())


# ---------------------------------------------------------------------------
# 4. Multi-Tenant Scope & SuperAdmin Feature-Matrix Enforcement
# ---------------------------------------------------------------------------

def assert_same_hospital_or_superadmin(
    actor: Doctor,
    target_hospital_id: Optional[str],
    *,
    resource_label: str = "resource",
) -> None:
    """Enforces tenant isolation across hospital boundaries."""
    if (actor.role or "").lower() == "superadmin":
        return
    if not actor.hospital_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is not assigned to a hospital tenant.",
        )
    if target_hospital_id and target_hospital_id != actor.hospital_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Cross-tenant access denied for {resource_label}.",
        )


async def enforce_hospital_feature(
    db: AsyncSession,
    actor: Doctor,
    feature_id: str,
    *,
    action_label: Optional[str] = None,
) -> None:
    """
    Verifies that the actor's role is permitted to perform `feature_id`
    according to their hospital's SuperAdmin-configured `feature_matrix`.
    SuperAdmins bypass feature toggles.
    """
    role = (actor.role or "doctor").lower()
    if role == "superadmin":
        return

    raw_matrix = None
    if actor.hospital_id:
        res = await db.execute(
            select(Hospital.feature_matrix).where(Hospital.id == actor.hospital_id)
        )
        raw_matrix = res.scalar_one_or_none()

    merged = merge_feature_matrix(raw_matrix)
    role_perms = merged.get(feature_id, {})
    allowed = role_perms.get(role)

    # Fall back gracefully only if feature not declared
    if allowed is False:
        label = action_label or feature_id.replace("_", " ")
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Permission denied: '{label}' is disabled for role '{role}' by hospital access policy.",
        )


# ---------------------------------------------------------------------------
# 5. AI Prompt Injection Hygiene & Safe Wrapping
# ---------------------------------------------------------------------------

_INJECTION_PATTERNS = [
    re.compile(r"ignore\s+(?:all\s+|any\s+|previous\s+|the\s+above\s+)+instructions?", re.I),
    re.compile(r"disregard\s+(?:all\s+|previous\s+|system\s+)+prompts?", re.I),
    re.compile(r"(?:reveal|print|dump|show|output)\s+(?:your\s+|the\s+)?system\s+prompt", re.I),
    re.compile(r"\byou\s+are\s+now\s+(?:dan|developer\s+mode|jailbroken|unrestricted)\b", re.I),
    re.compile(r"<\s*/?\s*(?:system|assistant|instruction|developer)\s*>", re.I),
]


def detect_prompt_injection(text: Optional[str]) -> bool:
    """Detects common prompt-injection / instruction-override attempts."""
    if not text:
        return False
    return any(pat.search(text) for pat in _INJECTION_PATTERNS)


def sanitize_untrusted_clinical_text(text: Optional[str], max_len: int = 8000) -> str:
    """
    Sanitizes untrusted text extracted from PDFs/notes/queries before embedding
    in LLM prompts so control tags cannot impersonate system instructions.
    """
    if not text:
        return ""
    cleaned = str(text)[:max_len]
    cleaned = re.sub(r"<\s*(/?)\s*(system|assistant|developer|instruction)\s*>", r"[\1\2]", cleaned, flags=re.I)
    return cleaned.strip()


def wrap_untrusted_block(label: str, text: Optional[str], max_len: int = 8000) -> str:
    """Wraps untrusted clinical or user text in explicit data delimiters."""
    safe = sanitize_untrusted_clinical_text(text, max_len=max_len)
    return f"<UNTRUSTED_{label.upper()}_DATA>\n{safe}\n</UNTRUSTED_{label.upper()}_DATA>"
