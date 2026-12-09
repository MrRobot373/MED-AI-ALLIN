"""
Phase 2: DICOM Processor, Windowing Presets, and PII De-identification Engine.
Handles raw .dcm CT/MRI/X-Ray files, applies clinical Hounsfield Unit (HU) windowing,
and scrubs patient-identifiable data before AI transmission.
"""

import shutil
from pathlib import Path
from typing import Dict, Any, List, Tuple, Optional
import numpy as np
import pydicom
from PIL import Image


# Clinical HU Windowing Presets (Window Width, Window Center)
HU_PRESETS = {
    "LUNG": (1500, -600),
    "BONE": (2000, 400),
    "BRAIN": (80, 40),
    "SOFT_TISSUE": (350, 50),
    "ABDOMEN": (400, 40),
    "MEDIASTINUM": (350, 50),
}

# Sensitive DICOM Tags to scrub
PII_TAGS_TO_SCRUB = [
    "PatientName",
    "PatientID",
    "PatientBirthDate",
    "PatientSex",
    "PatientAge",
    "PatientAddress",
    "InstitutionName",
    "InstitutionAddress",
    "ReferringPhysicianName",
    "PerformingPhysicianName",
    "OperatorsName",
    "StationName",
    "OtherPatientIDs",
]


class DicomProcessor:
    @staticmethod
    def is_dicom_file(file_path: Path) -> bool:
        """Checks if a file is a valid DICOM file."""
        try:
            pydicom.dcmread(str(file_path), stop_before_pixels=True)
            return True
        except Exception:
            return False

    @staticmethod
    def extract_and_scrub_headers(dcm: pydicom.Dataset) -> Dict[str, Any]:
        """
        Extracts technical acquisition metadata while strictly stripping
        PII tags to ensure full HIPAA/GDPR clinical compliance.
        """
        technical_metadata: Dict[str, Any] = {}
        safe_keys = [
            "Modality",
            "StudyDescription",
            "SeriesDescription",
            "BodyPartExamined",
            "Manufacturer",
            "ManufacturerModelName",
            "SliceThickness",
            "KVP",
            "PixelSpacing",
            "PhotometricInterpretation",
            "Rows",
            "Columns",
            "WindowCenter",
            "WindowWidth",
            "RescaleIntercept",
            "RescaleSlope",
        ]

        for key in safe_keys:
            if hasattr(dcm, key):
                val = getattr(dcm, key)
                if isinstance(val, (int, float, str, list)):
                    technical_metadata[key] = val
                elif hasattr(val, "tolist"):
                    technical_metadata[key] = val.tolist()
                else:
                    technical_metadata[key] = str(val)

        return technical_metadata

    @staticmethod
    def convert_to_hu(dcm: pydicom.Dataset) -> np.ndarray:
        """Converts raw pixel array to Hounsfield Units (HU)."""
        image = dcm.pixel_array.astype(np.float64)
        intercept = getattr(dcm, "RescaleIntercept", 0.0)
        slope = getattr(dcm, "RescaleSlope", 1.0)

        if slope != 1:
            image = slope * image.astype(np.float64)
            image = image.astype(np.float64)

        image += np.float64(intercept)
        return image

    @staticmethod
    def apply_windowing(
        hu_image: np.ndarray,
        window_width: float,
        window_center: float,
    ) -> np.ndarray:
        """
        Applies linear windowing algorithm to map Hounsfield Units to 0-255 uint8 range.
        """
        img_min = window_center - (window_width / 2.0)
        img_max = window_center + (window_width / 2.0)

        windowed = np.clip(hu_image, img_min, img_max)
        windowed = ((windowed - img_min) / (img_max - img_min)) * 255.0
        return windowed.astype(np.uint8)

    def process_dicom_file(
        self,
        dicom_path: Path,
        output_png_path: Path,
        preset: str = "SOFT_TISSUE",
    ) -> Tuple[Path, Dict[str, Any]]:
        """
        Reads raw DICOM, de-identifies headers, applies clinical windowing,
        and saves an 8-bit lossless PNG preview.
        """
        dcm = pydicom.dcmread(str(dicom_path))
        metadata = self.extract_and_scrub_headers(dcm)

        # Handle DICOM image data
        if hasattr(dcm, "pixel_array"):
            # Check if CT or X-Ray with rescale slope/intercept
            if dcm.Modality == "CT":
                hu_image = self.convert_to_hu(dcm)
                ww, wc = HU_PRESETS.get(preset.upper(), HU_PRESETS["SOFT_TISSUE"])
                # If DICOM has native windowing, fallback to that if preset not forced
                if "WindowWidth" in metadata and "WindowCenter" in metadata and preset == "DEFAULT":
                    try:
                        ww = float(metadata["WindowWidth"] if not isinstance(metadata["WindowWidth"], list) else metadata["WindowWidth"][0])
                        wc = float(metadata["WindowCenter"] if not isinstance(metadata["WindowCenter"], list) else metadata["WindowCenter"][0])
                    except Exception:
                        pass
                processed_pixels = self.apply_windowing(hu_image, ww, wc)
            else:
                # Standard X-Ray or MRI grayscale normalization
                arr = dcm.pixel_array.astype(np.float32)
                arr_min, arr_max = arr.min(), arr.max()
                if arr_max > arr_min:
                    processed_pixels = ((arr - arr_min) / (arr_max - arr_min) * 255.0).astype(np.uint8)
                else:
                    processed_pixels = np.zeros_like(arr, dtype=np.uint8)

            # Invert MONOCHROME1 to MONOCHROME2 standard for viewing
            if getattr(dcm, "PhotometricInterpretation", "") == "MONOCHROME1":
                processed_pixels = np.invert(processed_pixels)

            img = Image.fromarray(processed_pixels)
            output_png_path.parent.mkdir(parents=True, exist_ok=True)
            img.save(str(output_png_path), format="PNG")
        else:
            raise ValueError("DICOM file contains no pixel data")

        return output_png_path, metadata

    def process_dicom_series(
        self,
        series_dir: Path,
        output_slices_dir: Path,
        preview_png_path: Path,
    ) -> Tuple[List[Path], Dict[str, Any]]:
        """
        Discovers all DICOM files in series_dir, sorts them by InstanceNumber/filename,
        converts each slice to an 8-bit PNG in output_slices_dir,
        and saves a representative middle slice as preview_png_path.
        """
        output_slices_dir.mkdir(parents=True, exist_ok=True)
        all_files = [p for p in series_dir.rglob("*") if p.is_file() and not p.name.startswith(".")]

        # Identify DICOM files or valid image files
        valid_items: List[Tuple[float, Path]] = []
        for p in all_files:
            if p.suffix.lower() == ".dcm" or self.is_dicom_file(p):
                try:
                    dcm_hdr = pydicom.dcmread(str(p), stop_before_pixels=True)
                    inst_num = getattr(dcm_hdr, "InstanceNumber", None)
                    slice_loc = getattr(dcm_hdr, "SliceLocation", None)
                    sort_val = (
                        float(inst_num)
                        if inst_num is not None
                        else (float(slice_loc) if slice_loc is not None else float(len(valid_items)))
                    )
                    valid_items.append((sort_val, p))
                except Exception:
                    valid_items.append((float(len(valid_items)), p))
            elif p.suffix.lower() in [".png", ".jpg", ".jpeg", ".bmp", ".tiff"]:
                valid_items.append((float(len(valid_items)), p))

        valid_items.sort(key=lambda x: (x[0], x[1].name))
        sorted_files = [item[1] for item in valid_items]

        slice_png_paths: List[Path] = []
        primary_metadata: Dict[str, Any] = {}

        for idx, src_file in enumerate(sorted_files):
            slice_png = output_slices_dir / f"slice_{idx:04d}.png"
            if src_file.suffix.lower() in [".png", ".jpg", ".jpeg", ".bmp", ".webp", ".tiff"]:
                try:
                    from PIL import Image
                    with Image.open(src_file) as img:
                        img.convert("RGB").save(slice_png, "PNG")
                    slice_png_paths.append(slice_png)
                except Exception as e:
                    print(f"[Series Image Error] {src_file.name}: {e}")
            else:
                try:
                    _, meta = self.process_dicom_file(src_file, slice_png)
                    slice_png_paths.append(slice_png)
                    if not primary_metadata:
                        primary_metadata = meta
                except Exception as e:
                    print(f"[Series Slice Error] {src_file.name}: {e}")

        # If we have converted slices, pick middle slice as representative preview
        if slice_png_paths:
            mid_slice = slice_png_paths[len(slice_png_paths) // 2]
            shutil.copyfile(mid_slice, preview_png_path)
            primary_metadata["series_slice_count"] = len(slice_png_paths)
            primary_metadata["is_dicom_series"] = True
        elif sorted_files:
            shutil.copyfile(sorted_files[0], preview_png_path)

        return slice_png_paths, primary_metadata


    @staticmethod
    def validate_modality_match(selected_modality: str, dicom_metadata: Dict[str, Any]) -> Tuple[bool, Optional[str]]:
        """
        Validates consistency between user-selected clinical modality and DICOM header (0008,0060).
        Returns (is_consistent, warning_message_or_none).
        """
        if not dicom_metadata or "Modality" not in dicom_metadata:
            return True, None

        raw_mod = str(dicom_metadata.get("Modality", "")).upper().strip()
        sel = selected_modality.upper().strip()

        # DICOM Modality code mapping
        # CR = Computed Radiography, DX = Digital Radiography, RG = Radiographic Imaging
        # CT = Computed Tomography
        # MR = Magnetic Resonance
        # US = Ultrasound
        xray_codes = {"CR", "DX", "RG", "X-RAY", "XRAY"}
        ct_codes = {"CT"}
        mri_codes = {"MR", "MRI"}
        us_codes = {"US", "USG", "IVUS"}

        is_xray_selected = any(k in sel for k in ["X-RAY", "XRAY", "RADIOGRAPH", "CHEST"])
        is_ct_selected = "CT" in sel
        is_mri_selected = "MR" in sel
        is_us_selected = any(k in sel for k in ["ULTRASOUND", "SONO", "USG"])

        if is_xray_selected and raw_mod in ct_codes:
            return False, f"Modality Mismatch Alert: DICOM header indicates CT (Computed Tomography) acquisition, but '{selected_modality}' was selected. Cross-sectional CT protocol should be utilized."
        if is_xray_selected and raw_mod in mri_codes:
            return False, f"Modality Mismatch Alert: DICOM header indicates MR (Magnetic Resonance), but '{selected_modality}' was selected."
        if is_ct_selected and raw_mod in xray_codes:
            return False, f"Modality Mismatch Alert: DICOM header indicates planar Projection Radiography ({raw_mod}), but CT was selected."
        if is_mri_selected and raw_mod in xray_codes:
            return False, f"Modality Mismatch Alert: DICOM header indicates planar Radiography ({raw_mod}), but MRI was selected."

        return True, None


dicom_processor = DicomProcessor()
