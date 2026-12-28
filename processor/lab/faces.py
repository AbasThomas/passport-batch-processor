"""Face detection (YuNet). Boxes and landmarks are returned in the pixels of the image passed in."""
import threading
from dataclasses import dataclass

import cv2
import numpy as np

from . import weights

_local = threading.local()  # the OpenCV detector keeps state, so each thread owns one


@dataclass
class Face:
    box: np.ndarray        # x, y, w, h
    points: np.ndarray     # 5x2: eye, eye, nose, mouth corner, mouth corner (left to right in the image)
    score: float

    @property
    def width(self):
        return float(self.box[2])

    @property
    def centre(self):
        return self.box[:2] + self.box[2:] / 2

    @property
    def tilt(self):
        """Degrees the eye line is off level; positive means the right-hand eye sits lower."""
        d = self.points[1] - self.points[0]
        return float(np.degrees(np.arctan2(d[1], d[0])))

    @property
    def chin_y(self):
        eyes, mouth = self.points[:2].mean(0), self.points[3:].mean(0)
        return float(max(mouth[1] + (mouth[1] - eyes[1]) * 0.78, self.box[1] + self.box[3] * 0.97))


def find(bgr, longest=1280, min_score=0.7):
    h, w = bgr.shape[:2]
    k = min(1.0, longest / max(h, w))
    small = cv2.resize(bgr, (round(w * k), round(h * k)), interpolation=cv2.INTER_AREA) if k < 1 else bgr
    if not hasattr(_local, 'net'):
        _local.net = cv2.FaceDetectorYN.create(
            weights.path('face_detection_yunet_2023mar.onnx'), '', (320, 320), min_score, 0.3, 50)
    _local.net.setInputSize((small.shape[1], small.shape[0]))
    _, rows = _local.net.detect(small)
    if rows is None:
        return []
    out = [Face(r[:4] / k, r[4:14].reshape(5, 2) / k, float(r[14])) for r in rows]
    return sorted(out, key=lambda f: -f.width)
