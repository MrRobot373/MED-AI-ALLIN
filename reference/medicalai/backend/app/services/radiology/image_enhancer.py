"""
Phase 2: Medical Image Contrast Enhancement Engine.
Applies OpenCV CLAHE (Contrast Limited Adaptive Histogram Equalization)
to generate a secondary Enhanced Diagnostic Layer that highlights subtle fractures,
pneumothorax edges, and acoustic shadows.
"""

from pathlib import Path
import cv2
import numpy as np


class ImageEnhancer:
    def __init__(self, clip_limit: float = 2.0, tile_grid_size: int = 8):
        self.clip_limit = clip_limit
        self.tile_grid_size = (tile_grid_size, tile_grid_size)

    def apply_clahe(self, image_path: Path, output_path: Path) -> Path:
        """
        Reads an image file (PNG/JPEG/BMP), converts to grayscale if needed,
        applies CLAHE, and writes out the enhanced layer.
        """
        img = cv2.imread(str(image_path))
        if img is None:
            raise ValueError(f"Unable to read image at {image_path}")

        # If color image, convert to LAB color space to equalize L-channel (preserves color fidelity if ultrasound)
        if len(img.shape) == 3 and img.shape[2] == 3:
            lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB)
            l_channel, a_channel, b_channel = cv2.split(lab)
            
            clahe = cv2.createCLAHE(clipLimit=self.clip_limit, tileGridSize=self.tile_grid_size)
            cl = clahe.apply(l_channel)
            
            merged = cv2.merge((cl, a_channel, b_channel))
            enhanced = cv2.cvtColor(merged, cv2.COLOR_LAB2BGR)
        else:
            clahe = cv2.createCLAHE(clipLimit=self.clip_limit, tileGridSize=self.tile_grid_size)
            enhanced = clahe.apply(img)

        output_path.parent.mkdir(parents=True, exist_ok=True)
        cv2.imwrite(str(output_path), enhanced)
        return output_path

    def generate_inverted_negative(self, image_path: Path, output_path: Path) -> Path:
        """
        Generates photographic negative (inverted grayscale) for highlighting
        bone trabeculae and pneumothorax pleural lines.
        """
        img = cv2.imread(str(image_path), cv2.IMREAD_GRAYSCALE)
        if img is None:
            raise ValueError(f"Unable to read image at {image_path}")
            
        inverted = cv2.bitwise_not(img)
        output_path.parent.mkdir(parents=True, exist_ok=True)
        cv2.imwrite(str(output_path), inverted)
        return output_path


image_enhancer = ImageEnhancer()
