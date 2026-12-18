"""ECG recordings that arrive without anyone uploading them (M7b), for each hospital with the ECG module.

Folder feeds: ECG carts and management systems (GE MUSE, Philips TraceMaster, Schiller SEMA…) export each
recording as a file into a shared folder. The folder of a feed is ``ECG_FEEDS_DIR/<hospital code>/<feed name>``
(an administrator names the feed; nobody types a server path). Files whose size stopped changing are imported,
then moved to ``processed/`` (or ``failed/`` with a ``.reason.txt`` beside it).

DICOM receiver: carts that send DICOM (C-STORE) reach the hospital's receiver (AE title and port in Settings → ECG);
12-lead, general and ambulatory ECG waveform objects are accepted. Calling AE titles and addresses can be limited.

HL7 listener: ADT and ECG orders from the hospital system over MLLP (``hl7in``).

Every recording goes through the same reading, analysis, duplicate check and audit as an upload; the audit and
the recording name the feed. The status of each feed (last recording, counts, last error) is kept per hospital and
shown under Settings → ECG. ``tick()`` runs every few seconds from the application's background loop.
"""

from __future__ import annotations

import io
import re
import shutil
import socketserver
import threading
import time
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import AppError
from app.core.logging import get_logger
from app.db import hospital_session, system_session, utcnow
from app.models import Hospital, HospitalSetting
from app.services import audit, entitlements, hospitals, runtime_config
from app.services.ecg import hl7in, intake

logger = get_logger("ecg.feeds")
STATUS_KEY = "ecg_feed_status"
STABLE_POLLS = 2  # a file must keep the same size this many polls before it is imported
IGNORED = (".tmp", ".part", ".crdownload", ".swp", ".lock", ".reason.txt")
HL7_FEED = "HIS (HL7)"
_status_lock = threading.Lock()


# ---------------------------------------------------------------------------------------------
# Status per feed
# ---------------------------------------------------------------------------------------------


def _status_row(db: Session) -> HospitalSetting | None:
    return db.scalars(select(HospitalSetting).where(HospitalSetting.key == STATUS_KEY)).first()


def bump(db: Session, feed: str, ok: bool, detail: str = "") -> None:
    with _status_lock:
        row = _status_row(db)
        data = dict(row.value) if row else {}
        s = dict(data.get(feed) or {"received": 0, "failed": 0})
        now = utcnow().isoformat()
        if ok:
            s["received"] = int(s.get("received", 0)) + 1
            s["last_received"] = now
        else:
            s["failed"] = int(s.get("failed", 0)) + 1
            s["last_error"], s["last_error_at"] = detail[:300], now
        data[feed] = s
        if row is None:
            db.add(HospitalSetting(key=STATUS_KEY, value=data))
        else:
            row.value = data
        db.commit()


def status(db: Session) -> dict:
    row = _status_row(db)
    feeds = dict(row.value) if row else {}
    hid = db.info.get("hospital_id")
    return {
        "feeds": feeds,
        "listeners": {k: v for k, v in _listener_state.get(hid, {}).items()},
        "listeners_allowed": get_settings().ecg_feed_listeners,
        "folders_root": str(folder_root(db)),
    }


# ---------------------------------------------------------------------------------------------
# One recording from a feed
# ---------------------------------------------------------------------------------------------


def folder_root(db: Session) -> Path:
    """The hospital's feeds folder, named by its hospital code (codes are unique and never change)."""
    h = db.get(Hospital, db.info["hospital_id"])
    code = re.sub(r"[^A-Za-z0-9_-]+", "_", h.code if h is not None else "unknown")
    return get_settings().ecg_feeds_dir / code


def folder_path(db: Session, name: str) -> Path:
    safe = re.sub(r"[^A-Za-z0-9_-]+", "_", name.strip()).strip("_") or "feed"
    return folder_root(db) / safe


def import_bytes(db: Session, feed: str, data: bytes, filename: str, location: str = "") -> tuple[bool, str]:
    """Import one recording from a machine feed into the hospital ``db`` is bound to. Returns (imported, message).
    The same ECG sent twice counts as received (not an error for the sender)."""
    try:
        rec = intake.create_recording(
            db, None, data, filename, None, location=location or None, source=feed
        )  # fmt: skip
    except AppError as exc:
        db.rollback()
        if exc.code == "duplicate":
            bump(db, feed, True)
            return True, exc.message
        bump(db, feed, False, f"{filename}: {exc.message}")
        audit.record(db, None, "ecg.feed_refused", f"{feed} refused {filename}: {exc.message[:160]}", outcome="failure")
        return False, exc.message
    rec_id, hid, number = rec.id, rec.hospital_id, rec.number
    bump(db, feed, True)
    intake.analyze_in_background(rec_id, hid)
    return True, number or rec_id


# ---------------------------------------------------------------------------------------------
# Folder feeds
# ---------------------------------------------------------------------------------------------

_seen: dict[str, tuple[int, int]] = {}  # path -> (size, polls unchanged)


def poll_folders(db: Session, cfg) -> int:
    done = 0
    for feed in cfg.ecg.folder_feeds:
        inbox = folder_path(db, feed.name)
        if not feed.enabled:
            continue
        try:
            inbox.mkdir(parents=True, exist_ok=True)
        except OSError as exc:
            bump(db, feed.name, False, f"folder is not reachable: {exc}")
            continue
        for f in sorted(inbox.iterdir()):
            if not f.is_file() or f.name.startswith(".") or f.name.lower().endswith(IGNORED):
                continue
            size = f.stat().st_size
            prev = _seen.get(str(f))
            polls = prev[1] + 1 if prev and prev[0] == size else 1
            _seen[str(f)] = (size, polls)
            if polls < STABLE_POLLS:
                continue  # still being written
            ok, msg = import_bytes(db, feed.name, f.read_bytes(), f.name, feed.location)
            dest = inbox / ("processed" if ok else "failed")
            dest.mkdir(exist_ok=True)
            target = dest / f.name
            if target.exists():
                target = dest / f"{f.stem}-{int(time.time())}{f.suffix}"
            shutil.move(str(f), target)
            if not ok:
                target.with_name(target.name + ".reason.txt").write_text(msg + "\n", encoding="utf-8")
            _seen.pop(str(f), None)
            done += 1
    return done


# ---------------------------------------------------------------------------------------------
# Network receivers (one DICOM and one HL7 listener per hospital, on the ports its administrator chose)
# ---------------------------------------------------------------------------------------------

_listener_state: dict[str, dict[str, dict]] = {}  # hospital -> {"dicom"|"hl7": {state, port, error}}
_ports: dict[int, tuple[str, str]] = {}  # port -> (hospital, kind)


def _allowed(addr: str, networks: list[str]) -> bool:
    import ipaddress

    if not networks:
        return True
    try:
        ip = ipaddress.ip_address(addr)
    except ValueError:
        return False
    return any(ip in ipaddress.ip_network(n, strict=False) for n in networks)


class _Receiver:
    kind = ""

    def __init__(self, hospital_id: str):
        self.hospital_id = hospital_id
        self.config: dict | None = None
        self.running = False
        self.failed_at = 0.0

    def _set(self, state: str, port: int | None = None, error: str | None = None) -> None:
        _listener_state.setdefault(self.hospital_id, {})[self.kind] = {
            "state": state, "port": port, "error": error, "since": utcnow().isoformat(),
        }  # fmt: skip

    def apply(self, cfg: dict) -> None:
        wanted = bool(cfg.get("enabled")) and get_settings().ecg_feed_listeners
        if cfg == self.config and self.running == wanted:
            return
        if cfg == self.config and not self.running and wanted and time.monotonic() - self.failed_at < 60:
            return  # a start that failed is tried again once a minute
        self.stop()
        self.config = dict(cfg)
        if not wanted:
            self._set("off" if cfg.get("enabled") is False else "not allowed on this server")
            return
        port = int(cfg["port"])
        owner = _ports.get(port)
        if owner and owner != (self.hospital_id, self.kind):
            self.failed_at = time.monotonic()
            self._set("error", port, f"port {port} is already used by another receiver on this server")
            return
        try:
            self.start(cfg)
        except Exception as exc:
            self.failed_at = time.monotonic()
            logger.warning("%s receiver of hospital %s did not start: %s", self.kind, self.hospital_id, exc)
            self._set("error", port, str(exc)[:200])
            return
        _ports[port] = (self.hospital_id, self.kind)
        self.running = True
        self._set("listening", port)

    def stop(self) -> None:
        if self.running:
            try:
                self.shutdown()
            except Exception:
                logger.warning("Stopping the %s receiver failed", self.kind, exc_info=True)
            self.running = False
        for p, owner in list(_ports.items()):
            if owner == (self.hospital_id, self.kind):
                _ports.pop(p)

    def start(self, cfg: dict) -> None:  # pragma: no cover - overridden
        raise NotImplementedError

    def shutdown(self) -> None:  # pragma: no cover - overridden
        raise NotImplementedError


def tls_context(cfg: dict):
    """The server-side TLS context for a receiver set to TLS, or None. Refuses to start without a certificate."""
    if not cfg.get("tls"):
        return None
    import ssl

    s = get_settings()
    if not (s.ecg_tls_cert and s.ecg_tls_key):
        raise AppError("TLS is on but ECG_TLS_CERT and ECG_TLS_KEY are not set on the server.")
    ctx = ssl.create_default_context(ssl.Purpose.CLIENT_AUTH)
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    ctx.load_cert_chain(str(s.ecg_tls_cert), str(s.ecg_tls_key))
    if cfg.get("require_client_cert"):
        if not s.ecg_tls_ca:
            raise AppError("Client certificates are required but ECG_TLS_CA is not set on the server.")
        ctx.load_verify_locations(str(s.ecg_tls_ca))
        ctx.verify_mode = ssl.CERT_REQUIRED
    return ctx


class DicomReceiver(_Receiver):
    kind = "dicom"

    def start(self, cfg: dict) -> None:
        from pynetdicom import AE, evt
        from pynetdicom.sop_class import (
            AmbulatoryECGWaveformStorage,
            GeneralECGWaveformStorage,
            TwelveLeadECGWaveformStorage,
            Verification,
        )

        hid, networks = self.hospital_id, list(cfg.get("allowed_hosts") or [])
        ae = AE(ae_title=cfg.get("ae_title") or "MEDAI")
        aets = [a for a in cfg.get("allowed_ae_titles") or [] if a]
        if aets:
            ae.require_calling_aet = aets  # others get an association reject
        for sop in (
            TwelveLeadECGWaveformStorage,
            GeneralECGWaveformStorage,
            AmbulatoryECGWaveformStorage,
            Verification,
        ):
            ae.add_supported_context(sop)
        location = cfg.get("location") or ""

        def on_store(event):
            ds = event.dataset
            ds.file_meta = event.file_meta
            buf = io.BytesIO()
            ds.save_as(buf, enforce_file_format=True)
            calling = str(event.assoc.requestor.ae_title).strip()
            db = hospital_session(hid)
            try:
                ok, _ = import_bytes(
                    db, f"DICOM {calling or 'unknown'}", buf.getvalue(), f"{getattr(ds, 'SOPInstanceUID', 'ecg')}.dcm",
                    location,
                )  # fmt: skip
            finally:
                db.close()
            return 0x0000 if ok else 0xC000  # Success / Cannot understand

        def on_requested(event):  # before the association is accepted: refuse addresses that are not allowed
            addr = event.assoc.requestor.address
            if not _allowed(addr, networks):
                logger.warning("DICOM association from %s refused (not an allowed sender)", addr)
                db = hospital_session(hid)
                try:
                    audit.record(
                        db, None, "ecg.feed_refused", f"DICOM connection from {addr} refused", outcome="failure"
                    )
                finally:
                    db.close()
                event.assoc.acse.send_reject(0x01, 0x01, 0x03)
                event.assoc.kill()

        self.server = ae.start_server(
            ("0.0.0.0", int(cfg["port"])), block=False,
            evt_handlers=[(evt.EVT_C_STORE, on_store), (evt.EVT_REQUESTED, on_requested)],
            ssl_context=tls_context(cfg),
        )  # fmt: skip

    def shutdown(self) -> None:
        self.server.shutdown()


class _Hl7Handler(socketserver.BaseRequestHandler):
    def handle(self):
        buf = b""
        self.request.settimeout(60)
        if hasattr(self.request, "do_handshake"):
            try:
                self.request.do_handshake()
            except OSError as exc:
                logger.warning("HL7 TLS handshake failed: %s", exc)
                return
        while True:
            try:
                chunk = self.request.recv(65536)
            except OSError:
                return
            if not chunk:
                return
            buf += chunk
            if len(buf) > 2_000_000:
                return  # not HL7
            while hl7in.START in buf and hl7in.END in buf:
                s = buf.index(hl7in.START)
                e = buf.index(hl7in.END, s)
                text = buf[s + 1 : e].decode("latin-1", "replace")
                buf = buf[e + len(hl7in.END) :]
                self.request.sendall(hl7in.frame(receive_hl7(self.server.hospital_id, text)))


def receive_hl7(hospital_id: str, text: str) -> str:
    """Apply one HL7 message for this hospital and return the ACK (also used by the HTTPS route)."""
    db = hospital_session(hospital_id)
    try:
        msg, code, info = hl7in.handle(db, text)
        bump(db, HL7_FEED, code == "AA", info)
        return hl7in.ack(msg, code, info)
    except Exception:
        logger.warning("HL7 message failed", exc_info=True)
        return hl7in.ack(None, "AE", "internal error")
    finally:
        db.close()


class _Hl7Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True
    hospital_id = ""
    networks: list[str] = []
    ssl_context = None

    def get_request(self):
        sock, addr = super().get_request()
        if self.ssl_context is not None:
            sock.settimeout(30)  # a client that never finishes the handshake does not hold a thread
            # the handshake happens in the connection's own thread (_Hl7Handler), not in the accept loop
            sock = self.ssl_context.wrap_socket(sock, server_side=True, do_handshake_on_connect=False)
        return sock, addr

    def verify_request(self, request, client_address) -> bool:
        if _allowed(client_address[0], self.networks):
            return True
        logger.warning("HL7 connection from %s refused (not an allowed sender)", client_address[0])
        db = hospital_session(self.hospital_id)
        try:
            audit.record(
                db, None, "ecg.feed_refused", f"HL7 connection from {client_address[0]} refused", outcome="failure"
            )
        finally:
            db.close()
        return False


class Hl7Listener(_Receiver):
    kind = "hl7"

    def start(self, cfg: dict) -> None:
        ctx = tls_context(cfg)
        self.server = _Hl7Server(("0.0.0.0", int(cfg["port"])), _Hl7Handler)
        self.server.hospital_id, self.server.networks = self.hospital_id, list(cfg.get("allowed_hosts") or [])
        self.server.ssl_context = ctx
        threading.Thread(target=self.server.serve_forever, daemon=True, name=f"hl7-{self.hospital_id}").start()

    def shutdown(self) -> None:
        self.server.shutdown()
        self.server.server_close()


_receivers: dict[tuple[str, str], _Receiver] = {}


def _receiver(hospital_id: str, kind: str) -> _Receiver:
    key = (hospital_id, kind)
    if key not in _receivers:
        _receivers[key] = (DicomReceiver if kind == "dicom" else Hl7Listener)(hospital_id)
    return _receivers[key]


def stop_all() -> None:
    for r in _receivers.values():
        r.stop()
    _receivers.clear()
    _listener_state.clear()


# ---------------------------------------------------------------------------------------------
# The background pass
# ---------------------------------------------------------------------------------------------


def tick_hospital(hospital_id: str) -> int:
    db = hospital_session(hospital_id)
    try:
        on = "ecg" in entitlements.hospital_modules(db, hospital_id)
        cfg = runtime_config.load(db)
        for kind in ("dicom", "hl7"):
            section = getattr(cfg.ecg, kind).model_dump()
            if not on:
                section["enabled"] = False
            _receiver(hospital_id, kind).apply(section)
        return poll_folders(db, cfg) if on else 0
    finally:
        db.close()


def tick() -> int:
    sysdb = system_session()
    try:
        ids = [h.id for h in hospitals.active(sysdb)]
    finally:
        sysdb.close()
    for (hid, _kind), r in list(_receivers.items()):
        if hid not in ids:
            r.stop()
    done = 0
    for hid in ids:
        try:
            done += tick_hospital(hid)
        except Exception:
            logger.warning("ECG feeds pass failed for hospital %s", hid, exc_info=True)
    return done
