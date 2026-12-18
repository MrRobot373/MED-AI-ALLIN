"""PTB-XL test set for the ECG suite (M10.1).

    python -m app.cli eval-data ptbxl [--count 300]

Downloads a fixed sample of PTB-XL 1.0.3 test-fold (strat_fold 10) records at 500 Hz from PhysioNet into
``DATA_DIR/evals/ptbxl`` with their cardiologist labels. PTB-XL: Wagner P et al., Scientific Data 7:154 (2020),
PhysioNet, CC BY 4.0. Fold 10 is the dataset's recommended test fold; confirm against the training reports in
``reference/cardiotic-ai/ml`` that it was not used to train the models before quoting the numbers.
"""

from __future__ import annotations

import ast
import csv
import io
import json
import struct
from pathlib import Path

import httpx

from app.core.config import get_settings

BASE = "https://physionet.org/files/ptb-xl/1.0.3/"
LEADS = ["I", "II", "III", "AVR", "AVL", "AVF", "V1", "V2", "V3", "V4", "V5", "V6"]


def folder() -> Path:
    return get_settings().data_dir / "evals" / "ptbxl"


def download(count: int = 300, progress=print) -> int:
    """Fetches the sample (skipping files already there). Returns how many records are available."""
    out = folder()
    out.mkdir(parents=True, exist_ok=True)
    with httpx.Client(timeout=60, follow_redirects=True) as http:
        db_csv = out / "ptbxl_database.csv"
        if not db_csv.exists():
            progress("Fetching the PTB-XL record list…")
            r = http.get(BASE + "ptbxl_database.csv")
            r.raise_for_status()
            db_csv.write_bytes(r.content)
        rows = [
            r
            for r in csv.DictReader(io.StringIO(db_csv.read_text(encoding="utf-8")))
            if r["strat_fold"] == "10" and r["validated_by_human"] == "True"
        ]
        step = max(1, len(rows) // count)
        sample = rows[::step][:count]
        labels = {}
        for i, r in enumerate(sample, start=1):
            stem = r["filename_hr"]  # records500/xxxxx/xxxxx_hr
            for ext in (".hea", ".dat"):
                dest = out / (Path(stem).name + ext)
                if not dest.exists():
                    resp = http.get(BASE + stem + ext)
                    resp.raise_for_status()
                    dest.write_bytes(resp.content)
            labels[Path(stem).name] = {"ecg_id": r["ecg_id"], "scp_codes": ast.literal_eval(r["scp_codes"])}
            if i % 25 == 0:
                progress(f"  {i}/{len(sample)} records")
    (out / "labels.json").write_text(json.dumps(labels, indent=1), encoding="utf-8")
    return len(labels)


def read(name: str) -> tuple[dict, float]:
    """One record as {lead: samples in mV} and its sampling rate (WFDB format 16)."""
    base = folder()
    head = (base / f"{name}.hea").read_text(encoding="utf-8", errors="replace").splitlines()
    n_sig, fs, n = int(head[0].split()[1]), float(head[0].split()[2]), int(head[0].split()[3])
    gains, baselines, names = [], [], []
    for line in head[1 : 1 + n_sig]:
        parts = line.split()
        if parts[1] != "16":
            raise ValueError(f"{name}: format {parts[1]} is not supported")
        gain = parts[2].split("/")[0]
        g, _, b = gain.partition("(")
        gains.append(float(g))
        baselines.append(int(b.rstrip(")")) if b else 0)
        names.append(parts[-1].upper())
    raw = (base / f"{name}.dat").read_bytes()
    v = struct.unpack(f"<{n * n_sig}h", raw[: 2 * n * n_sig])
    leads = {names[c]: [(v[t * n_sig + c] - baselines[c]) / gains[c] for t in range(n)] for c in range(n_sig)}
    return {k: leads[k] for k in LEADS if k in leads}, fs


def labels() -> dict:
    p = folder() / "labels.json"
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}
