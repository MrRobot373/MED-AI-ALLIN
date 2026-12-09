"""
MedVision AI: Multimodal Modality Detection & Visual Verification Engine.
Identifies whether an uploaded image is an X-Ray, CT, MRI, or Ultrasound
using two complementary tiers:
Tier 1: DICOM Standard Header Metadata (0008,0060)
Tier 2: Visual Multi-Modal Deep Neural Verification & Feature Extraction
"""

import json
import re
from pathlib import Path
from typing import Dict, Any, Optional, Tuple
import httpx
from pydantic import BaseModel, Field

from app.config import settings
from app.services.radiology.ai_analyzer import prepare_multimodal_image
from app.services.radiology.report_classifier import report_classifier, ReportClassificationResult

# DICOM Modality Mapping Table (DICOM PS 3.3 CID 29)
DICOM_MODALITY_MAP: Dict[str, str] = {
    "CR": "X-Ray",
    "DX": "X-Ray",
    "RG": "X-Ray",
    "XA": "X-Ray",
    "RF": "X-Ray",
    "XRAY": "X-Ray",
    "X-RAY": "X-Ray",
    "CT": "CT",
    "MR": "MRI",
    "MRI": "MRI",
    "US": "Ultrasound",
    "USG": "Ultrasound",
    "IVUS": "Ultrasound",
    "SONOGRAPHY": "Ultrasound",
    "PT": "PET",
    "NM": "Nuclear Medicine",
}

CANONICAL_MODALITIES = ["X-Ray", "CT", "MRI", "Ultrasound", "Dermoscopy", "H&E Biopsy", "Fundus Photography", "General Reports"]


class ModalityVerificationResult(BaseModel):
    canonical_modality: str = Field(..., description="Canonical modality: X-Ray, CT, MRI, Ultrasound, etc.")
    declared_modality: str = Field(..., description="Modality selected or declared during upload")
    is_mismatch: bool = Field(False, description="True if declared modality contradicts image features/DICOM")
    mismatch_warning: Optional[str] = Field(None, description="Clinical mismatch alert description")
    anatomical_region: str = Field("Thorax", description="Detected anatomical region")
    projection_or_plane: str = Field("Frontal (PA/AP)", description="Planar projection, cross-sectional plane, or magnification view")
    visual_features: str = Field("", description="Objective visual physics justification")
    confidence_score: float = Field(1.0, description="Confidence in detected modality")
    report_type: Optional[str] = Field(None, description="Classified clinical discipline: Radiology, Dermatology, Histopathology, Ophthalmology")
    report_subtype: Optional[str] = Field(None, description="Classified clinical subtype")


class ModalityDetector:
    @staticmethod
    def normalize_modality_name(raw_name: Optional[str]) -> str:
        """Normalizes any string into a canonical modality name across all disciplines."""
        if not raw_name:
            return "X-Ray"
        clean = raw_name.strip().upper()
        
        # Exact code lookup
        if clean in DICOM_MODALITY_MAP:
            return DICOM_MODALITY_MAP[clean]
        
        # Cross-discipline heuristics
        if any(k in clean for k in ["GENERAL", "LAB", "PANEL", "BLOOD", "BIOCHEM"]):
            return "General Reports"
        if any(k in clean for k in ["DERM", "MELAN", "SKIN", "CUTANEOUS"]):
            return "Dermoscopy"
        if any(k in clean for k in ["FUNDUS", "RETIN", "OCT", "EYE", "OPHTHAL"]):
            return "Fundus Photography"
        if any(k in clean for k in ["BIOPSY", "HISTO", "PATHOL", "H&E", "CYTO"]):
            return "H&E Biopsy"
        if any(k in clean for k in ["CT", "COMPUTED TOMOGRAPHY", "CAT"]):
            return "CT"
        if any(k in clean for k in ["MR", "MAGNETIC RESONANCE"]):
            return "MRI"
        if any(k in clean for k in ["US", "ULTRASOUND", "ECHO", "SONO"]):
            return "Ultrasound"
        if any(k in clean for k in ["X-RAY", "XRAY", "RADIOGRAPH", "ROENTGEN", "CHEST"]):
            return "X-Ray"
        
        return raw_name.strip()

    async def detect_visual_modality(
        self,
        image_path: Path,
        declared_modality: Optional[str] = None,
        declared_region: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Queries the report_classifier to classify the visual modality and anatomical region.
        """
        vis = await report_classifier.visual_classify(image_path)
        if vis:
            return {
                "modality": vis.get("report_subtype", self.normalize_modality_name(declared_modality)),
                "report_type": vis.get("report_type", "Radiology"),
                "anatomical_region": vis.get("anatomical_region") or declared_region or "Thorax",
                "projection_or_plane": vis.get("view_or_plane", "Standard View"),
                "visual_features": vis.get("rationale", ""),
                "confidence": vis.get("confidence", 0.95),
            }

        return {
            "modality": self.normalize_modality_name(declared_modality),
            "report_type": "Radiology",
            "anatomical_region": declared_region or "Thorax",
            "projection_or_plane": "Frontal (PA/AP)",
            "visual_features": "Heuristic metadata fallback.",
            "confidence": 0.6
        }

    async def verify_and_resolve_modality(
        self,
        image_path: Optional[Path],
        declared_modality: Optional[str] = None,
        declared_region: Optional[str] = None,
        dicom_metadata: Optional[Dict[str, Any]] = None,
        text_sections: Optional[Dict[str, str]] = None,
        filename: Optional[str] = None,
    ) -> ModalityVerificationResult:
        """
        Executes complete multi-discipline classification and modality verification:
        1. Checks DICOM metadata if available.
        2. Conducts visual pixel verification across Radiology, Dermatology, Histopathology, Ophthalmology, General.
        3. Cross-checks against declared modality, resolving contradictions.
        """
        # If explicitly identified as General / Laboratory reports, preserve canonical modality
        if declared_modality and any(k in declared_modality.strip().lower() for k in ("general report", "lab report", "clinical document", "general")):
            return ModalityVerificationResult(
                canonical_modality="General Reports",
                declared_modality=declared_modality,
                is_mismatch=False,
                mismatch_warning=None,
                anatomical_region=declared_region or "General / Laboratory Panel",
                projection_or_plane="Document View",
                visual_features="General Clinical / Laboratory Document",
                confidence_score=0.95,
                report_type="General",
                report_subtype="General Reports",
            )

        res = await report_classifier.classify_report(
            image_path=image_path,
            declared_type=None,
            declared_subtype=declared_modality,
            declared_region=declared_region,
            dicom_metadata=dicom_metadata,
            text_sections=text_sections,
            filename=filename,
        )

        return ModalityVerificationResult(
            canonical_modality=res.canonical_modality,
            declared_modality=declared_modality or res.canonical_modality,
            is_mismatch=res.is_mismatch,
            mismatch_warning=res.mismatch_warning,
            anatomical_region=res.anatomical_region,
            projection_or_plane=res.view_or_plane,
            visual_features=res.classification_rationale,
            confidence_score=res.confidence_score,
            report_type=res.report_type,
            report_subtype=res.report_subtype,
        )


modality_detector = ModalityDetector()
