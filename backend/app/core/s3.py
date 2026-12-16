"""A small S3 client (AWS Signature V4, path-style) for object storage of uploaded files on hosted installs.

Works with AWS S3 (choose an India region, e.g. ap-south-1 Mumbai), MinIO, and other S3-compatible stores. Only
what MED-AI needs: put, get, head, delete, list and delete by prefix. No extra dependency.
"""

from __future__ import annotations

import hashlib
import hmac
import xml.etree.ElementTree as ET
from datetime import UTC, datetime
from urllib.parse import quote

import httpx

from app.core.errors import ServiceUnavailable
from app.core.logging import get_logger

logger = get_logger("s3")


class S3Error(ServiceUnavailable):
    """The object store refused or failed. Shown as "file storage is not available" (503); details go to the log."""

    def __init__(self, detail: str):
        super().__init__("File storage is not available right now. Try again; if it persists, tell your administrator.",
                         code="storage_unavailable")  # fmt: skip
        self.detail = detail
        logger.warning("Object storage: %s", detail)


def _query(query: dict[str, str]) -> str:
    return "&".join(f"{quote(k, safe='-_.~')}={quote(v, safe='-_.~')}" for k, v in sorted(query.items()))


def _sign(key: bytes, msg: str) -> bytes:
    return hmac.new(key, msg.encode(), hashlib.sha256).digest()


class S3:
    def __init__(self, endpoint: str, bucket: str, region: str, access_key: str, secret_key: str, timeout: float = 60):
        self.endpoint = endpoint.rstrip("/")
        self.host = httpx.URL(self.endpoint).host + (
            f":{httpx.URL(self.endpoint).port}" if httpx.URL(self.endpoint).port else ""
        )
        self.bucket, self.region = bucket, region
        self.access_key, self.secret_key = access_key, secret_key
        self.http = httpx.Client(timeout=timeout)

    # ------------------------------------------------------------------ signing
    def _headers(self, method: str, path: str, query: dict[str, str], body: bytes) -> dict[str, str]:
        now = datetime.now(UTC)
        amz_date, day = now.strftime("%Y%m%dT%H%M%SZ"), now.strftime("%Y%m%d")
        payload_hash = hashlib.sha256(body).hexdigest()
        canonical_query = _query(query)
        headers = {"host": self.host, "x-amz-content-sha256": payload_hash, "x-amz-date": amz_date}
        signed = ";".join(sorted(headers))
        canonical = "\n".join(
            [
                method,
                path,
                canonical_query,
                "".join(f"{k}:{headers[k]}\n" for k in sorted(headers)),
                signed,
                payload_hash,
            ]
        )
        scope = f"{day}/{self.region}/s3/aws4_request"
        to_sign = "\n".join(["AWS4-HMAC-SHA256", amz_date, scope, hashlib.sha256(canonical.encode()).hexdigest()])
        k = _sign(_sign(_sign(_sign(("AWS4" + self.secret_key).encode(), day), self.region), "s3"), "aws4_request")
        signature = hmac.new(k, to_sign.encode(), hashlib.sha256).hexdigest()
        return {
            **{k2: v for k2, v in headers.items() if k2 != "host"},
            "Authorization": f"AWS4-HMAC-SHA256 Credential={self.access_key}/{scope}, SignedHeaders={signed}, "
            f"Signature={signature}",
        }

    def _request(
        self, method: str, key: str = "", query: dict[str, str] | None = None, body: bytes = b""
    ) -> httpx.Response:
        path = "/" + quote(self.bucket) + ("/" + quote(key, safe="/-_.~") if key else "")
        query = query or {}
        url = self.endpoint + path + (("?" + _query(query)) if query else "")
        # the URL is sent exactly as signed (no re-encoding of the query)
        return self.http.request(method, httpx.URL(url), content=body, headers=self._headers(method, path, query, body))

    # ------------------------------------------------------------------ operations
    def put(self, key: str, data: bytes) -> None:
        r = self._request("PUT", key, body=data)
        if r.status_code not in (200, 201):
            raise S3Error(f"Could not store {key}: {r.status_code} {r.text[:200]}")

    def get(self, key: str) -> bytes:
        r = self._request("GET", key)
        if r.status_code == 404:
            raise FileNotFoundError(key)
        if r.status_code != 200:
            raise S3Error(f"Could not read {key}: {r.status_code} {r.text[:200]}")
        return r.content

    def head(self, key: str) -> bool:
        r = self._request("HEAD", key)
        if r.status_code in (200, 404):
            return r.status_code == 200
        raise S3Error(f"Could not check {key}: {r.status_code}")

    def delete(self, key: str) -> None:
        r = self._request("DELETE", key)
        if r.status_code not in (200, 204, 404):
            raise S3Error(f"Could not delete {key}: {r.status_code} {r.text[:200]}")

    def list(self, prefix: str) -> list[str]:
        keys: list[str] = []
        token = None
        while True:
            q = {"list-type": "2", "prefix": prefix}
            if token:
                q["continuation-token"] = token
            r = self._request("GET", "", query=q)
            if r.status_code != 200:
                raise S3Error(f"Could not list {prefix}: {r.status_code} {r.text[:200]}")
            root = ET.fromstring(r.content)
            prefix_ns = root.tag.split("}")[0] + "}" if root.tag.startswith("{") else ""
            for c in root.findall(f"{prefix_ns}Contents"):
                k = c.find(f"{prefix_ns}Key")
                keys.append(k.text or "" if k is not None else "")
            truncated = root.find(f"{prefix_ns}IsTruncated")
            nxt = root.find(f"{prefix_ns}NextContinuationToken")
            if truncated is None or truncated.text != "true" or nxt is None:
                return keys
            token = nxt.text

    def delete_prefix(self, prefix: str) -> int:
        keys = self.list(prefix)
        for k in keys:
            self.delete(k)
        return len(keys)
