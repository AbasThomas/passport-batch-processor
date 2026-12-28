"""Model weights: fetched once, then everything runs offline on this machine."""
import os
import threading
import urllib.request
from pathlib import Path

_DIR = Path(os.getenv('MODEL_DIR') or Path(__file__).resolve().parents[1] / 'models')
_SOURCES = {
    'face_detection_yunet_2023mar.onnx': (
        'https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/'
        'face_detection_yunet_2023mar.onnx', 200_000),
    'u2net_human_seg.onnx': (
        'https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2net_human_seg.onnx',
        170_000_000),
}
_lock = threading.Lock()


def path(name):
    url, min_size = _SOURCES[name]
    target = _DIR / name
    with _lock:
        if target.exists() and target.stat().st_size >= min_size:
            return str(target)
        _DIR.mkdir(parents=True, exist_ok=True)
        part = target.with_suffix('.part')
        print(f'Downloading {name} (first run only)...', flush=True)
        urllib.request.urlretrieve(url, part)
        if part.stat().st_size < min_size:
            raise RuntimeError(f'{name} downloaded incompletely; check the connection and start again')
        part.replace(target)
    return str(target)
