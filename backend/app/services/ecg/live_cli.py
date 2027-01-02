"""``python -m app.cli live-simulator``: a monitor gateway for testing and training. It streams an ECG file (any
format MED-AI reads; the first lead, or II) to Live Assist in real time or faster, exactly as a gateway connected to a
bedside monitor does. Use only on a test or training installation."""

from __future__ import annotations

import json
import time
import urllib.error
import urllib.request

import numpy as np

from app.cli import command


def stream(url: str, token: str, signal: np.ndarray, fs: float, speed: float = 1.0, chunk_s: float = 1.0,
           vitals: bool = False, loop: bool = True, stop=None) -> int:  # fmt: skip
    n = max(1, int(chunk_s * fs))
    pos, t_start, sent, posts = 0, time.time(), 0.0, 0
    rng = np.random.default_rng(0)
    while stop is None or not stop.is_set():
        if pos + n > len(signal):
            if not loop:
                return posts
            pos = 0
        payload: dict = {"fs": fs, "units": "mV", "samples": [round(float(v), 4) for v in signal[pos : pos + n]]}
        if vitals:  # an illustrative SpO2 / blood pressure stream, as a monitor would forward it
            payload["vitals"] = {
                "spo2": int(rng.integers(95, 100)),
                "abp_sys": int(rng.integers(110, 130)),
                "abp_dia": int(rng.integers(65, 80)),
            }
        req = urllib.request.Request(
            url.rstrip("/") + "/api/ecg/live/ingest", data=json.dumps(payload).encode(), method="POST",
            headers={"Content-Type": "application/json", "X-Device-Token": token},
        )  # fmt: skip
        urllib.request.urlopen(req, timeout=10).read()  # noqa: S310 - the operator gives the URL
        pos += n
        posts += 1
        sent += chunk_s
        wait = t_start + sent / speed - time.time()
        if wait > 0:
            time.sleep(wait)
    return posts


def cmd_live_simulator(args) -> int:
    from ecg_engine.api import Engine

    with open(args.file, "rb") as f:
        parsed = Engine().read_file(f.read())
    lead = "II" if "II" in parsed.leads else sorted(parsed.leads)[0]
    x = np.asarray(parsed.leads[lead], dtype=np.float32)
    print(
        f"Streaming lead {lead} at {parsed.fs:g} Hz ({len(x) / parsed.fs:.0f} s, speed x{args.speed:g}). Ctrl+C stops."
    )
    try:
        stream(args.url, args.key, x, float(parsed.fs), speed=args.speed, vitals=args.vitals, loop=not args.once)
    except KeyboardInterrupt:
        pass
    except urllib.error.HTTPError as exc:  # a short answer, not a traceback (Round 1, BUG-008)
        why = {401: "the bed's key was refused (revoked, rotated or mistyped)", 403: "this bed may not send",
               404: "no MED-AI at that address", 413: "the chunk was too large"}.get(exc.code, exc.reason)  # fmt: skip
        print(f"Stopped: upload refused ({exc.code}) — {why}.")
        return 2
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        print(f"Stopped: could not reach {args.url} ({getattr(exc, 'reason', exc)}).")
        return 2
    return 0


command(
    "live-simulator",
    "stream an ECG file to Live Assist as a bedside monitor gateway would (testing and training)",
    (("--url",), {"required": True, "help": "MED-AI address, e.g. https://medai.clinic.local"}),
    (("--key",), {"required": True, "help": "the bed's device key (lv_…)"}),
    (("--file",), {"required": True, "help": "an ECG file"}),
    (("--speed",), {"type": float, "default": 1.0}),
    (("--vitals",), {"action": "store_true", "help": "also send illustrative SpO2 / blood pressure"}),
    (("--once",), {"action": "store_true", "help": "stop at the end of the file instead of looping"}),
)(cmd_live_simulator)
