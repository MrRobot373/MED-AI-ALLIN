"""Pixels: DICOM header fields, frames rendered to PNG, the frames worth looking at, and a contrast-enhanced view.

The enhancement is contrast-limited adaptive histogram equalisation (CLAHE), written with numpy so no imaging
library beyond Pillow is needed. It only changes how a picture is shown; the stored original is never altered."""

from __future__ import annotations

import io

import numpy as np
from PIL import Image, ImageOps

PREVIEW_MAX = 1600  # long edge of a stored preview frame

HEADER_FIELDS = (
    "Modality",
    "BodyPartExamined",
    "StudyDescription",
    "SeriesDescription",
    "ProtocolName",
    "StudyDate",
    "ViewPosition",
    "Laterality",
    "ImageLaterality",
    "Rows",
    "Columns",
    "NumberOfFrames",
    "PixelSpacing",
    "SliceThickness",
    "KVP",
    "ContrastBolusAgent",
    "PhotometricInterpretation",
    "Manufacturer",
    "InstitutionName",
    "PatientName",
    "PatientID",
    "PatientSex",
    "PatientAge",
)


def _ds(data: bytes, pixels: bool = True):
    import pydicom

    return pydicom.dcmread(io.BytesIO(data), force=True, stop_before_pixels=not pixels)


def _plain(value) -> str | int | float | list:
    from pydicom.multival import MultiValue

    if isinstance(value, (list, tuple, MultiValue)):
        return [_plain(v) for v in list(value)[:6]]
    if isinstance(value, (int, float)):
        return value
    return str(value)[:200]


def dicom_header(data: bytes) -> dict:
    ds = _ds(data, pixels=False)
    out = {}
    for tag in HEADER_FIELDS:
        value = getattr(ds, tag, None)
        if value not in (None, ""):
            try:
                out[tag] = _plain(value)
            except Exception:  # an odd value representation is not worth failing an upload for
                continue
    return out


def frame_count(header: dict) -> int:
    try:
        return max(int(header.get("NumberOfFrames") or 1), 1)
    except (TypeError, ValueError):
        return 1


def key_frames(frames: int, wanted: int) -> list[int]:
    """Frames spread evenly through the middle of a series (the ends are usually above or below the organ)."""
    if frames <= 1:
        return [0]
    wanted = max(1, wanted)
    if frames <= wanted:
        return list(range(frames))
    if wanted == 1:
        return [frames // 2]
    lo, hi = int(frames * 0.15), int(frames * 0.85) - 1
    if hi <= lo:
        lo, hi = 0, frames - 1
    step = (hi - lo) / (wanted - 1)
    return sorted({round(lo + i * step) for i in range(wanted)})


def _window(arr: np.ndarray, ds) -> np.ndarray:
    try:
        from pydicom.pixels import apply_modality_lut, apply_voi_lut

        arr = apply_modality_lut(arr, ds).astype("float32")
        return apply_voi_lut(arr, ds).astype("float32")
    except Exception:
        return arr


# CT windows in Hounsfield units, (centre, width): the presets a radiologist reads with (Round 1, S03-5)
CT_WINDOWS: dict[str, tuple[float, float]] = {
    "lung": (-600, 1500),
    "mediastinum": (40, 400),
    "soft_tissue": (50, 350),
    "liver": (60, 160),
    "bone": (400, 1800),
    "brain": (40, 80),
    "subdural": (75, 215),
}


def _hu(arr: np.ndarray, ds) -> np.ndarray:
    try:
        from pydicom.pixels import apply_modality_lut

        return apply_modality_lut(arr, ds).astype("float32")
    except Exception:
        slope, intercept = float(getattr(ds, "RescaleSlope", 1) or 1), float(getattr(ds, "RescaleIntercept", 0) or 0)
        return arr.astype("float32") * slope + intercept


def render_dicom_frame(data: bytes, frame: int = 0, max_dim: int = PREVIEW_MAX, window: str | None = None) -> bytes:
    ds = _ds(data)
    arr = ds.pixel_array
    colour = arr.shape[-1] in (3, 4) and arr.ndim >= 3
    if (arr.ndim == 3 and not colour) or arr.ndim == 4:
        arr = arr[min(max(frame, 0), arr.shape[0] - 1)]
    if colour or (arr.ndim == 3 and arr.shape[-1] in (3, 4)):
        img = Image.fromarray(np.asarray(arr).astype("uint8")[..., :3])
    elif window in CT_WINDOWS:
        centre, width = CT_WINDOWS[window]
        a = _hu(arr.astype("float32"), ds)
        lo, hi = centre - width / 2, centre + width / 2
        img = Image.fromarray((np.clip((a - lo) / (hi - lo), 0, 1) * 255.0).astype("uint8"))
    else:
        a = _window(arr.astype("float32"), ds)
        lo, hi = np.percentile(a, 0.5), np.percentile(a, 99.5)
        if hi <= lo:
            lo, hi = float(a.min()), float(a.max())
        a = np.clip((a - lo) / ((hi - lo) or 1.0), 0, 1) * 255.0
        if str(getattr(ds, "PhotometricInterpretation", "")) == "MONOCHROME1":
            a = 255.0 - a
        img = Image.fromarray(a.astype("uint8"))
    img.thumbnail((max_dim, max_dim))
    return _png(img)


def image_to_png(data: bytes, max_dim: int = PREVIEW_MAX) -> bytes:
    img = Image.open(io.BytesIO(data))
    img = ImageOps.exif_transpose(img)
    if img.mode not in ("RGB", "L"):
        img = img.convert("RGB")
    img.thumbnail((max_dim, max_dim))
    return _png(img)


def _png(img: Image.Image) -> bytes:
    buf = io.BytesIO()
    img.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def clahe(gray: np.ndarray, tiles: int = 8, clip: float = 2.5) -> np.ndarray:
    """Contrast-limited adaptive histogram equalisation of an 8-bit grey image."""
    h, w = gray.shape
    ty, tx = max(1, min(tiles, h // 16 or 1)), max(1, min(tiles, w // 16 or 1))
    ys = np.linspace(0, h, ty + 1).astype(int)
    xs = np.linspace(0, w, tx + 1).astype(int)
    lut = np.empty((ty, tx, 256), dtype="float32")
    for i in range(ty):
        for j in range(tx):
            tile = gray[ys[i] : ys[i + 1], xs[j] : xs[j + 1]]
            hist = np.bincount(tile.ravel(), minlength=256).astype("float32")
            limit = max(clip * tile.size / 256.0, 1.0)
            excess = np.clip(hist - limit, 0, None).sum()
            hist = np.minimum(hist, limit) + excess / 256.0
            cdf = hist.cumsum()
            lut[i, j] = (cdf - cdf[0]) / max(cdf[-1] - cdf[0], 1.0) * 255.0
    # Each pixel blends the mappings of the four nearest tile centres.
    cy = (ys[:-1] + ys[1:]) / 2.0
    cx = (xs[:-1] + xs[1:]) / 2.0
    fy = np.clip(np.interp(np.arange(h), cy, np.arange(ty)), 0, ty - 1)
    fx = np.clip(np.interp(np.arange(w), cx, np.arange(tx)), 0, tx - 1)
    y0, x0 = np.floor(fy).astype(int), np.floor(fx).astype(int)
    y1, x1 = np.minimum(y0 + 1, ty - 1), np.minimum(x0 + 1, tx - 1)
    wy, wx = (fy - y0)[:, None], (fx - x0)[None, :]
    g = gray.astype(int)
    top = lut[y0[:, None], x0[None, :], g] * (1 - wx) + lut[y0[:, None], x1[None, :], g] * wx
    bottom = lut[y1[:, None], x0[None, :], g] * (1 - wx) + lut[y1[:, None], x1[None, :], g] * wx
    return np.clip(top * (1 - wy) + bottom * wy, 0, 255).astype("uint8")


def enhance_png(png: bytes) -> bytes:
    """The contrast-enhanced view of a preview: CLAHE on the brightness, colour kept for colour images."""
    img = Image.open(io.BytesIO(png))
    img.load()
    if img.mode == "L":
        return _png(Image.fromarray(clahe(np.asarray(img))))
    ycbcr = img.convert("RGB").convert("YCbCr")
    y, cb, cr = ycbcr.split()
    y = Image.fromarray(clahe(np.asarray(y)))
    return _png(Image.merge("YCbCr", (y, cb, cr)).convert("RGB"))
