"""Tone, noise and sharpness.

Every operation here is a global or local filter on the pixels that were photographed. Nothing is generated,
reshaped or repainted. In particular exposure is judged from the backdrop, never from the face: judging it
from the whole picture is what makes ordinary "auto enhance" lighten dark skin.
"""
import cv2
import numpy as np


def tone(bgr, alpha):
    """Use the old backdrop as a grey card: remove its colour cast and lift a dim snapshot slightly."""
    backdrop = bgr[alpha < 0.03]
    if len(backdrop) < bgr.shape[0] * bgr.shape[1] * 0.04:
        return bgr, 'no backdrop to measure'
    ref = np.percentile(backdrop.astype(np.float32), 70, axis=0)
    if ref.min() < 95 or (ref.max() - ref.min()) / ref.max() > 0.16:
        return bgr, 'coloured backdrop, left as is'        # a red or blue backdrop says nothing about the light
    cast = np.clip(ref.mean() / ref, 0.92, 1.08)
    lift = float(np.clip(232 / ref.mean(), 1.0, 1.10))
    lut = np.stack([np.clip(np.arange(256) * c * lift, 0, 255) for c in cast], 1)
    # roll off the top end so bright cloth is not clipped by the lift
    lut = np.where(lut > 225, 225 + (lut - 225) * 0.72, lut).astype(np.uint8)
    return cv2.LUT(bgr, lut.reshape(1, 256, 3)), 'balanced to backdrop'


def denoise(bgr):
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    noise = float(np.median(np.abs(cv2.Laplacian(gray, cv2.CV_32F)))) / 0.6745
    if noise < 3:
        return bgr
    return cv2.fastNlMeansDenoisingColored(bgr, None, min(1.5 + noise * 0.2, 4), 6, 5, 15)


def sharpen(bgr, amount=0.45):
    """Unsharp mask on lightness only, limited so it cannot ring around edges."""
    lab = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB)
    l = lab[:, :, 0].astype(np.float32)
    detail = l - cv2.GaussianBlur(l, (0, 0), 1.1)
    lab[:, :, 0] = np.clip(l + np.clip(detail * amount, -9, 9), 0, 255).astype(np.uint8)
    return cv2.cvtColor(lab, cv2.COLOR_LAB2BGR)
