"""One photograph, start to finish.

`run` is a generator: it yields a small dict as each stage completes, so the interface can show what is really
happening, and ends with {'done': True, ...}. Problems a person can solve raise NeedsYou.
"""
import io
import json
import time
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageCms, ImageOps

from . import cutout, faces, find_print, finish, frame

try:
    from pillow_heif import register_heif_opener
    register_heif_opener()
except ImportError:
    pass

Image.MAX_IMAGE_PIXELS = 120_000_000
CACHE = 3            # raise when a change makes saved cutouts out of date


class NeedsYou(Exception):
    def __init__(self, message, choices=()):
        super().__init__(message)
        self.choices = list(choices)


# ---------------------------------------------------------------- reading

def read(path):
    """Decode upright and in sRGB, whatever the phone did."""
    try:
        im = Image.open(path)
        im.draft('RGB', (4000, 4000))
        im = ImageOps.exif_transpose(im)
        icc = im.info.get('icc_profile')
        if im.mode in ('RGBA', 'LA', 'P'):
            im = im.convert('RGBA')
            im = Image.alpha_composite(Image.new('RGBA', im.size, 'white'), im)
        elif icc and im.mode == 'RGB':
            try:
                im = ImageCms.profileToProfile(im, ImageCms.ImageCmsProfile(io.BytesIO(icc)), ImageCms.createProfile('sRGB'))
            except ImageCms.PyCMSError:
                pass
        im = im.convert('RGB')
    except Exception as e:
        raise NeedsYou('This file could not be opened as a picture. Replace it with a JPG, PNG or HEIC.') from e
    im.thumbnail((4000, 4000), Image.LANCZOS)
    return cv2.cvtColor(np.asarray(im), cv2.COLOR_RGB2BGR)


def preview(bgr, path, longest=720):
    k = min(1, longest / max(bgr.shape[:2]))
    small = cv2.resize(bgr, None, fx=k, fy=k, interpolation=cv2.INTER_AREA) if k < 1 else bgr
    _write(path, cv2.imencode('.jpg', small, [cv2.IMWRITE_JPEG_QUALITY, 82])[1].tobytes())


def _write(path, data):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + '.tmp')
    tmp.write_bytes(data)
    tmp.replace(path)


def _upright(bgr):
    """Find faces, turning the picture in quarter turns if it was shot sideways or upside down."""
    codes = {1: cv2.ROTATE_90_COUNTERCLOCKWISE, 2: cv2.ROTATE_180, 3: cv2.ROTATE_90_CLOCKWISE}
    found = faces.find(bgr)
    if found and found[0].score > 0.9 and abs(found[0].tilt) < 35:
        return bgr, found, 0
    # The detector half-recognises sideways faces and then misplaces the eyes, so compare all four ways up.
    options = [(found[0].score + 0.04, 0, bgr, found)] if found else []
    for turns, code in codes.items():
        turned = cv2.rotate(bgr, code)
        seen = faces.find(turned)
        if seen:
            options.append((seen[0].score, turns, turned, seen))
    if options:
        _, turns, img, seen = max(options, key=lambda o: o[0])
        return img, seen, turns
    return bgr, faces.find(bgr, longest=2400, min_score=0.5), 0


# ---------------------------------------------------------------- geometry

def _norm(quad, shape):
    return (np.asarray(quad) / [shape[1], shape[0]]).round(4).tolist()


def _whole(shape):
    h, w = shape[:2]
    return np.float64([[0, 0], [w, 0], [w, h], [0, h]])


def _guess(face, shape):
    """A plausible outline to start from when the edges could not be found."""
    h, w = shape[:2]
    c, f = face.centre, face.width
    q = np.float64([[c[0] - 1.2 * f, c[1] - 1.6 * f], [c[0] + 1.2 * f, c[1] - 1.6 * f],
                    [c[0] + 1.2 * f, c[1] + 1.5 * f], [c[0] - 1.2 * f, c[1] + 1.5 * f]])
    return np.clip(q, 0, [w, h])


def locate(bgr, found):
    """Choose the outline of the printed photo. Returns (quad, confidence, kind)."""
    main = found[0]
    rivals = [f for f in found[1:] if f.width > main.width * 0.55]
    if rivals:
        choices = [(find_print.around(bgr, f)[0], f) for f in [main, *rivals][:4]]
        raise NeedsYou(f'{len(rivals) + 1} faces found. Choose the photo to use.',
                       [_norm(q if q is not None else _guess(f, bgr.shape), bgr.shape) for q, f in choices])
    quad, conf = find_print.around(bgr, main)
    if quad is not None and conf >= 0.6:
        return quad, conf, 'print'
    share = main.width / bgr.shape[1]
    if share > 0.27 and 0.5 < bgr.shape[1] / bgr.shape[0] < 1.4:
        return _whole(bgr.shape), 0.9, 'whole'           # already a portrait, not a photo of one
    raise NeedsYou('The edges of the photo are not clear. Drag the corners onto it.',
                   [_norm(quad if quad is not None else _guess(main, bgr.shape), bgr.shape)])


def flatten(bgr, quad, inset=0.008, height=1240):
    q = np.float32(quad)
    tl, tr, br, bl = q
    w = (np.linalg.norm(tr - tl) + np.linalg.norm(br - bl)) / 2
    h = (np.linalg.norm(bl - tl) + np.linalg.norm(br - tr)) / 2
    if min(w, h) < 40:
        raise NeedsYou('The outlined area is too small. Drag the corners onto the photo.')
    k = float(np.clip(height / h, 0.05, 2.5))
    W, H = round(w * k), round(h * k)
    ix, iy = W * inset, H * inset
    dst = np.float32([[-ix, -iy], [W + ix, -iy], [W + ix, H + iy], [-ix, H + iy]])
    m = cv2.getPerspectiveTransform(q, dst)
    if k < 0.75:                                         # shrinking a lot: soften first to avoid shimmer
        bgr = cv2.GaussianBlur(bgr, (0, 0), 0.42 / k)
    return cv2.warpPerspective(bgr, m, (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE), min(w, h)


def level(img, face):
    tilt = face.tilt
    if abs(tilt) < 0.5:
        return img, 0.0
    turn = float(np.clip(tilt, -12, 12))
    h, w = img.shape[:2]
    m = cv2.getRotationMatrix2D(tuple(map(float, face.centre)), turn, 1)
    return cv2.warpAffine(img, m, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE), turn


# ---------------------------------------------------------------- output

def _colour(value):
    v = str(value or '#ffffff').lstrip('#')
    try:
        return tuple(int(v[i:i + 2], 16) for i in (4, 2, 0))
    except ValueError:
        return (255, 255, 255)


def encode(bgr, fmt, max_kb):
    im = Image.fromarray(cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB))
    if fmt == 'png':
        buf = io.BytesIO()
        im.save(buf, 'PNG', dpi=(300, 300))
        return buf.getvalue(), ''
    for q in (94, 90, 86, 82, 77, 72, 66, 60, 52, 44, 36):
        buf = io.BytesIO()
        im.save(buf, 'JPEG', quality=q, dpi=(300, 300), subsampling=0 if q > 85 else 2, optimize=True)
        if not max_kb or buf.tell() <= max_kb * 1000:
            return buf.getvalue(), ''
    return buf.getvalue(), f'Could not get under {max_kb} KB without spoiling the picture'


# ---------------------------------------------------------------- the run

def _prepare(input_path, work, corners):
    """Everything that does not depend on the output settings. Saved, so a new backdrop takes a moment."""
    src, found, _ = _upright(read(input_path))           # corners are always relative to the upright picture
    notes = []
    preview(src, f'{work}-before.jpg')
    yield {'stage': 'find'}
    if corners:
        quad = np.float64(corners) * [src.shape[1], src.shape[0]]
        conf, kind = 1.0, 'manual'
    else:
        if not found:
            raise NeedsYou('No face found. Outline the photo by hand, or replace the file.',
                           [_norm(_whole(src.shape) * 0.6 + np.float64([src.shape[1], src.shape[0]]) * 0.2, src.shape)])
        quad, conf, kind = locate(src, found)
    for attempt in (1, 2):
        outline = _norm(quad, src.shape)
        yield {'stage': 'flatten', 'corners': outline}
        flat, pixels = flatten(src, quad, 0 if kind == 'whole' else 0.008)
        inner = faces.find(flat, min_score=0.6)
        if not inner:
            raise NeedsYou('No face inside the outline. Drag the corners onto the photo.', [outline])
        yield {'stage': 'align'}
        flat, turned = level(flat, inner[0])
        if turned:
            inner = faces.find(flat, min_score=0.6) or inner
        face = inner[0]
        yield {'stage': 'cutout'}
        alpha, sure = cutout.matte(flat, face.centre, face.chin_y, face.width)
        if alpha is None or alpha.mean() < 0.12:
            raise NeedsYou('The person could not be separated from the backdrop. Check the outline.', [outline])
        x0, x1 = (int(np.clip(v, 0, flat.shape[1])) for v in (face.box[0], face.box[0] + face.width))
        cut_off = (alpha[:4, x0:x1] > 0.5).mean() > 0.15
        if attempt == 1 and cut_off and kind == 'print':     # a cap crosses the line: the real top edge is higher
            higher = quad.copy()
            higher[0] += (quad[0] - quad[3]) * 0.22
            higher[1] += (quad[1] - quad[2]) * 0.22
            quad = np.clip(higher, 0, [src.shape[1] - 1, src.shape[0] - 1])
            continue
        break
    if pixels < 160:
        notes.append(f'Small original ({int(pixels)} px wide), so the result is a little soft')
    if cut_off and kind != 'whole':
        notes.append('The head touches the top of the outline, so check nothing is cut off')
    if not sure:
        notes.append('The clothes blend into the old backdrop, so check the shoulders')
    meta = {'v': CACHE, 'corners': outline, 'box': face.box.tolist(), 'eyes_x': float(face.points[:2, 0].mean()),
            'chin_y': face.chin_y, 'notes': notes, 'confidence': round(conf, 2), 'kind': kind,
            'turned': round(turned, 1), 'manual': bool(corners)}
    _write(f'{work}-flat.jpg', cv2.imencode('.jpg', flat, [cv2.IMWRITE_JPEG_QUALITY, 96])[1].tobytes())
    _write(f'{work}-alpha.png', cv2.imencode('.png', (alpha * 255).astype(np.uint8), [cv2.IMWRITE_PNG_COMPRESSION, 2])[1].tobytes())
    _write(f'{work}.json', json.dumps(meta).encode())
    yield flat, alpha, meta


def _cached(work, corners):
    try:
        meta = json.loads(Path(f'{work}.json').read_text())
        if meta['v'] != CACHE or (corners and meta['corners'] != np.round(corners, 4).tolist()) or (not corners and meta['manual']):
            return None
        flat = cv2.imdecode(np.fromfile(f'{work}-flat.jpg', np.uint8), cv2.IMREAD_COLOR)
        alpha = cv2.imdecode(np.fromfile(f'{work}-alpha.png', np.uint8), cv2.IMREAD_GRAYSCALE)
        return (flat, alpha.astype(np.float32) / 255, meta) if flat is not None and alpha is not None else None
    except (OSError, ValueError, KeyError, cv2.error):
        return None


def run(input_path, output_path, work, settings, corners=None):
    started = time.time()
    ready = _cached(work, corners)
    if ready is None:
        for step in _prepare(input_path, work, corners):
            if isinstance(step, dict):
                yield step
            else:
                ready = step
    flat, alpha, meta = ready

    yield {'stage': 'finish', 'corners': meta['corners']}
    size = (int(settings.get('width') or 413), int(settings.get('height') or 531))
    *rect, notes = frame.crop(alpha, meta['box'], meta['eyes_x'], meta['chin_y'], size[0] / size[1])
    notes = meta['notes'] + notes

    img = flat
    if settings.get('enhance', True):
        img, _ = finish.tone(img, alpha)
        img = finish.denoise(img)
    img = cutout.clean_edges(img, alpha)
    person = frame.cut(img, rect, size, None)
    a = np.clip(frame.cut(alpha, rect, size, 0.0), 0, 1)
    if settings.get('enhance', True):
        person = finish.sharpen(person)
    a = a[..., None]
    out = person.astype(np.float32) * a + np.float32(_colour(settings.get('background'))) * (1 - a)
    out = np.clip(out + 0.5, 0, 255).astype(np.uint8)

    data, warn = encode(out, 'png' if settings.get('format') == 'png' else 'jpg', settings.get('maxKb'))
    if warn:
        notes.append(warn)
    _write(output_path, data)
    yield {'done': True, 'corners': meta['corners'], 'notes': notes, 'bytes': len(data),
           'confidence': meta['confidence'], 'levelled': meta['turned'], 'seconds': round(time.time() - started, 2)}
