"""Separate the person from the backdrop (U2-Net, human segmentation weights)."""
import cv2
import numpy as np


def _predict(bgr, sure_enough=None):
    """Look at the picture, and at its mirror image unless the first look was already clear-cut.
    Pale clothing on a pale backdrop is often clear in only one of the two."""
    a = yield from _forward(bgr)
    if sure_enough and ((a > 0.12) & (a < 0.88)).mean() < 0.035 and sure_enough(a):
        return a
    b = (yield from _forward(bgr[:, ::-1]))[:, ::-1]
    return np.maximum(a, b) * 0.65 + (a + b) * 0.175


def _forward(bgr):
    rgb = cv2.resize(bgr, (320, 320), interpolation=cv2.INTER_AREA)[:, :, ::-1].astype(np.float32)
    rgb /= max(float(rgb.max()), 1.0)
    x = ((rgb - np.float32([0.485, 0.456, 0.406])) / np.float32([0.229, 0.224, 0.225])).transpose(2, 0, 1)[None]
    y = yield {'infer': np.ascontiguousarray(x, np.float32)}       # the page runs the model and sends the mask back
    return (y - y.min()) / max(float(y.max() - y.min()), 1e-6)


def _guided(guide, mask, r, eps):
    """Guided filter: snaps a soft mask to the real edges in the photograph."""
    def box(v):
        return cv2.blur(v, (2 * r + 1, 2 * r + 1))
    mg, mm = box(guide), box(mask)
    a = (box(guide * mask) - mg * mm) / (box(guide * guide) - mg * mg + eps)
    b = mm - a * mg
    return box(a) * guide + box(b)


def _whole_side(mask, axis, face_w):
    """For the left and right shoulder: does it run out to the print's side, or at least to a natural width?"""
    h, w = mask.shape
    row = (mask[int(h * 0.95):] > 0.5).mean(0) > 0.5
    axis = int(np.clip(axis, 1, w - 2))
    out = []
    for side in (row[:axis][::-1], row[axis:]):
        reach = len(side) if side.all() else int(np.argmin(side))
        out.append(reach >= min(1.3 * face_w, 0.95 * len(side)))
    return out


def _shoulders(shape, axis, chin_y, face_w, raised=0.0):
    """Outline of ordinary shoulders below a face, as a soft mask. `raised` lifts it, in face widths."""
    f = face_w
    y = chin_y - raised * f
    pts = [(-0.36, -0.3), (-0.38, 0.12), (-0.62, 0.27), (-0.95, 0.42), (-1.18, 0.62), (-1.32, 0.95), (-1.36, 9),
           (1.36, 9), (1.32, 0.95), (1.18, 0.62), (0.95, 0.42), (0.62, 0.27), (0.38, 0.12), (0.36, -0.3)]
    m = np.zeros(shape, np.float32)
    grow = 1 + raised
    cv2.fillPoly(m, [np.int32([(axis + a * f * grow, y + b * f) for a, b in pts])], 1.0)
    return cv2.GaussianBlur(m, (0, 0), f * 0.05)


def _local_contrast(bgr):
    lab = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB)
    lab[:, :, 0] = cv2.createCLAHE(4, (3, 3)).apply(lab[:, :, 0])
    return cv2.cvtColor(lab, cv2.COLOR_LAB2BGR)


def _body(bgr, axis, chin_y, face_w):
    """Soft person mask, with extra effort when a shoulder has melted into the backdrop.

    Returns (mask, sure). Only the outline is ever inferred; the pixels inside it stay the photograph's own.
    """
    h, w = bgr.shape[:2]

    def clear(a):
        return all(_whole_side(cv2.resize(a, (w, h)), axis, face_w))

    def look(img):
        return cv2.resize((yield from _predict(img, clear if img is bgr else None)), (w, h), interpolation=cv2.INTER_CUBIC).astype(np.float32)
    m = yield from look(bgr)
    if all(_whole_side(m, axis, face_w)):
        return m, True
    room = _shoulders((h, w), axis, chin_y, face_w, raised=0.14)     # nothing may be added above this
    m = np.maximum(m, (yield from look(_local_contrast(bgr))) * room)
    good = _whole_side(m, axis, face_w)
    if all(good):
        return m, True
    if any(good):                                        # one good shoulder: use its outline for the other
        other = cv2.warpAffine(m, np.float32([[-1, 0, 2 * axis], [0, 1, 0]]), (w, h), borderMode=cv2.BORDER_REPLICATE) * room
    else:                                                # neither: an ordinary shoulder line beats a floating head
        other = _shoulders((h, w), axis, chin_y, face_w)
    cut = int(np.clip(axis, 0, w))
    if not good[0]:
        m[:, :cut] = np.maximum(m[:, :cut], other[:, :cut])
    if not good[1]:
        m[:, cut:] = np.maximum(m[:, cut:], other[:, cut:])
    return m, False


def matte(bgr, face_centre, chin_y, face_w):
    """Return (alpha 0..1 float32, sure) for the person whose face is at face_centre."""
    h, w = bgr.shape[:2]
    m, sure = yield from _body(bgr, face_centre[0], chin_y, face_w)
    raw, m = m, np.clip((m - 0.22) / 0.5, 0, 1)

    # Only the piece that holds the face counts; drop stray marks and bits of other things.
    solid = (m > 0.5).astype(np.uint8)
    solid = cv2.morphologyEx(solid, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    n, labels, stats, _ = cv2.connectedComponentsWithStats(solid)
    fx, fy = (int(np.clip(v, 0, lim - 1)) for v, lim in zip(face_centre, (w, h)))
    if n < 2:
        return None, False
    label = labels[fy, fx] or 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
    keep = (labels == label).astype(np.uint8)
    contours, _ = cv2.findContours(keep, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    cv2.drawContours(keep, contours, -1, 1, -1)          # a person has no holes in this framing

    # Shoulders are smooth. Bridge the notches that staples and washed-out cloth leave in them.
    y = int(min(chin_y + 0.05 * h, h - 12))
    small = cv2.resize(keep[y:].astype(np.float32), None, fx=0.2, fy=0.2, interpolation=cv2.INTER_AREA)   # wide shapes need no detail
    k = w // 45 | 1
    body = cv2.copyMakeBorder(small, 0, k, 0, 0, cv2.BORDER_REPLICATE)
    body = cv2.morphologyEx(body, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))[:small.shape[0]]
    body = cv2.GaussianBlur(cv2.resize(body, (w, h - y), interpolation=cv2.INTER_LINEAR), (0, 0), w / 110)
    hint = cv2.dilate(raw[y:], np.ones((9, 9), np.uint8)) > 0.12       # never bridge plain backdrop
    keep[y:] = np.where((body > 0.5) & hint, 1, keep[y:] * (body > 0.35))

    reach = max(3, w // 90) | 1
    near = cv2.dilate(keep, np.ones((reach, reach), np.uint8)).astype(np.float32)
    core = cv2.erode(keep, np.ones((reach, reach), np.uint8)).astype(np.float32)
    m = np.maximum(m * near, core)

    guide = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY).astype(np.float32) / 255
    fine = _guided(guide, m, max(3, w // 120), 4e-4)
    fine = np.clip((fine - 0.18) / 0.68, 0, 1)
    return np.maximum(fine * near, core).astype(np.float32), sure


def clean_edges(bgr, alpha):
    """Replace the old backdrop's colour in half-transparent pixels, so no pale or dark fringe is left."""
    img = bgr.astype(np.float32)
    a = np.clip(alpha, 0, 1)
    r = max(5, bgr.shape[1] // 60)
    solid = np.clip((a - 0.9) * 10, 0, 1)
    weight = cv2.blur(solid, (2 * r + 1, 2 * r + 1))
    inner = cv2.blur(img * solid[..., None], (2 * r + 1, 2 * r + 1)) / np.maximum(weight, 1e-3)[..., None]
    mix = np.clip((0.98 - a) / 0.35, 0, 1) * np.clip(weight * 25, 0, 1)
    return np.clip(img * (1 - mix[..., None]) + inner * mix[..., None], 0, 255).astype(np.uint8)
