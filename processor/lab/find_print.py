"""Find the printed photograph around a face.

Registration forms are full of straight lines, so looking for "the best rectangle" picks up boxes and
ruled lines. Starting at the face and searching outwards for the four edges that enclose it is far steadier.
A real print edge also stops at the print's corners, while a ruled line carries on past them.
"""
import cv2
import numpy as np

FACE_PX = 110.0     # the search runs on a copy where the face is this wide
KEEP = 9            # candidate lines per side


def _edge_maps(lab):
    """0..1 maps of "a print edge could be here", for vertical and for horizontal edges.

    A ruled line is dark ink with the same paper on both sides. A print edge is a step: what lies on one
    side differs from what lies on the other. Both cues have to agree for a strong response.
    """
    lab = lab.astype(np.float32) * np.float32([1.0, 1.5, 1.5])
    sharp, soft = cv2.GaussianBlur(lab, (0, 0), 1.1), cv2.GaussianBlur(lab, (0, 0), 2.0)
    maps = []
    for axis in (1, 0):
        dx, dy = (1, 0) if axis else (0, 1)
        grad = np.abs(cv2.Sobel(sharp, cv2.CV_32F, dx, dy, ksize=3)).max(2) / 4
        step = np.zeros_like(grad)
        d = np.abs(np.roll(soft, 6, axis) - np.roll(soft, -6, axis)).max(2)
        step[6:-6, 6:-6] = d[6:-6, 6:-6]
        m = np.minimum(grad / 9, 1) * (0.3 + 0.7 * np.minimum(step / 14, 1))
        maps.append(cv2.dilate(m, np.ones((1, 3) if axis else (3, 1), np.uint8)))   # forgive paper curl
    return maps


def _sample(grad, x, y):
    h, w = grad.shape
    xi, yi = np.rint(x).astype(int), np.rint(y).astype(int)
    ok = (xi >= 0) & (yi >= 0) & (xi < w) & (yi < h)
    v = np.zeros(xi.shape, np.float32)
    v[ok] = grad[yi[ok], xi[ok]]
    return v, ok


def _lines(grad, lo, hi, a, b, centre, vertical, inwards):
    """Lines pos = p + t * (along - centre), scored by how much of [a, b] has an edge under it,
    less whatever clutters the strip just inside: handwriting is as busy beside a line as on it."""
    limit = grad.shape[1] if vertical else grad.shape[0]
    lo, hi = max(lo, 0), min(hi, limit - 1)
    if hi - lo < 3:
        return []
    along = np.linspace(a, b, 70)
    ps = np.arange(lo, hi, 1.0)
    found = []
    for t in np.tan(np.radians(np.arange(-14, 14.1, 0.5))):
        pos = ps[:, None] + t * (along[None] - centre)
        al = np.broadcast_to(along, pos.shape)
        v, ok = _sample(grad, pos, al) if vertical else _sample(grad, al, pos)
        s = v.sum(1) / np.maximum(ok.sum(1), 35)
        beside = [(_sample(grad, pos + o, al) if vertical else _sample(grad, al, pos + o))[0].mean(1)
                  for o in (8 * inwards, 14 * inwards)]
        s = s - 0.6 * np.maximum(*beside)
        for i in np.argsort(-s)[:4]:
            found.append((float(s[i]), float(ps[i]), float(t)))
    found.sort(reverse=True)
    kept = []
    for s, p, t in found:
        if all(abs(p - q) > 4 or abs(t - u) > 0.06 for _, q, u in kept):
            kept.append((s, p, t))
        if len(kept) == KEEP:
            break
    return kept


def _support(grad, p0, p1, vertical):
    """Mean edge support along each segment and just past both of its ends."""
    t = np.linspace(-0.22, 1.22, 100)[None, :, None]
    pts = p0[:, None] + (p1 - p0)[:, None] * t
    v, ok = _sample(grad, pts[..., 0], pts[..., 1])
    t = t[0, :, 0]
    inside = (t > 0.02) & (t < 0.98)
    beyond = (t < -0.05) | (t > 1.05)
    on = v[:, inside].mean(1)
    past = (v[:, beyond] * ok[:, beyond]).sum(1) / np.maximum(ok[:, beyond].sum(1), 1)
    return on, past


def _clutter_inside(grad, p, q, middle):
    """Edges found in a thin strip just inside a side. A wrongly placed side leaves paper, writing or the
    true print edge inside the strip; a well placed one has only plain backdrop there."""
    d = q - p
    n = np.stack([-d[:, 1], d[:, 0]], 1) / (np.linalg.norm(d, axis=1, keepdims=True) + 1e-6)
    n *= np.sign(((middle - p) * n).sum(1, keepdims=True))
    t = np.linspace(0.05, 0.95, 60)[None, :, None]
    base = p[:, None] + d[:, None] * t
    strip = [_sample(grad, *np.moveaxis(base + n[:, None] * o, 2, 0))[0] for o in (6, 9, 12, 15, 18)]
    return np.max(strip, axis=0).mean(1)


def _tighten(gray, quad, sides):
    """Slide each edge a few pixels onto the sharpest line nearby, preferring the inner one.

    Paper thickness and shadow give a print a double outline; the inner outline is the picture.
    """
    g = cv2.GaussianBlur(gray, (0, 0), 0.8)
    grads = (np.abs(cv2.Sobel(g, cv2.CV_32F, 0, 1, ksize=3)) / 36, np.abs(cv2.Sobel(g, cv2.CV_32F, 1, 0, ksize=3)) / 36)
    middle = quad.mean(0)
    lines = []
    for i in range(4):                                  # top, right, bottom, left
        p, q = quad[i], quad[(i + 1) % 4]
        n = np.array([-(q - p)[1], (q - p)[0]]) / (np.linalg.norm(q - p) + 1e-6)
        if np.dot(middle - p, n) < 0:
            n = -n                                      # pointing inwards
        best, pick = -1.0, (0.0, 0.0)
        if sides[i] > 0.16:
            t = np.linspace(0.06, 0.94, 80)[:, None]
            for a in np.arange(-5, 7.1, 0.5):
                for b in np.arange(max(a - 7, -5), min(a + 7, 7) + 0.1, 0.5):
                    pts = p + (q - p) * t + n * (a + (b - a) * t)
                    s = np.minimum(_sample(grads[i % 2], pts[:, 0], pts[:, 1])[0], 1).mean() + 0.012 * (a + b) / 2
                    if s > best:
                        best, pick = s, (a, b)
        lines.append((p + n * pick[0], q + n * pick[1]))

    def cross(m, o):
        d1, d2 = m[1] - m[0], o[1] - o[0]
        t = np.linalg.solve(np.stack([d1, -d2], 1), o[0] - m[0])[0]
        return m[0] + d1 * t
    top, right, bottom, left = lines
    return np.stack([cross(top, left), cross(top, right), cross(bottom, right), cross(bottom, left)])


def around(bgr, face):
    """Return (corners tl,tr,br,bl in image pixels, confidence 0..1), or (None, 0)."""
    k = FACE_PX / face.width
    H, W = bgr.shape[:2]
    c = face.centre
    reach = face.width * 2.6
    x0, y0 = np.maximum(np.floor(c - [reach, reach * 1.15]), 0).astype(int)
    x1, y1 = np.minimum(np.ceil(c + [reach, reach * 1.35]), [W, H]).astype(int)
    crop = bgr[y0:y1, x0:x1]
    crop = cv2.resize(crop, None, fx=k, fy=k, interpolation=cv2.INTER_AREA if k < 1 else cv2.INTER_CUBIC)
    h, w = crop.shape[:2]
    lab = cv2.cvtColor(crop, cv2.COLOR_BGR2LAB)
    gx, gy = _edge_maps(lab)

    fx, fy = (c - [x0, y0]) * k
    f = FACE_PX
    left = _lines(gx, fx - 2.0 * f, fx - 0.62 * f, fy - 0.9 * f, fy + 1.1 * f, fy, True, 1)
    right = _lines(gx, fx + 0.62 * f, fx + 2.0 * f, fy - 0.9 * f, fy + 1.1 * f, fy, True, -1)
    top = _lines(gy, fy - 2.6 * f, fy - 0.72 * f, fx - 0.8 * f, fx + 0.8 * f, fx, False, 1)
    bottom = _lines(gy, fy + 0.95 * f, fy + 2.9 * f, fx - 0.8 * f, fx + 0.8 * f, fx, False, -1)

    # The frame itself is an acceptable (weaker) edge when the print runs off the picture.
    for lst, pos, on in ((left, 0, x0 == 0), (right, w - 1, x1 == W), (top, 0, y0 == 0), (bottom, h - 1, y1 == H)):
        if on:
            lst.append((-1.0, float(pos), 0.0))
    if not (left and right and top and bottom):
        return None, 0.0

    L, R, T, B = (np.array(v, np.float64) for v in (left, right, top, bottom))
    idx = np.stack(np.meshgrid(*(np.arange(len(v)) for v in (L, R, T, B)), indexing='ij'), -1).reshape(-1, 4)
    l, r, t, b = L[idx[:, 0]], R[idx[:, 1]], T[idx[:, 2]], B[idx[:, 3]]

    def meet(v, z):   # x = p + s (y - fy);  y = q + u (x - fx)
        x = (v[:, 1] + v[:, 2] * (z[:, 1] - z[:, 2] * fx - fy)) / (1 - v[:, 2] * z[:, 2])
        return np.stack([x, z[:, 1] + z[:, 2] * (x - fx)], 1)

    tl, tr, br, bl = meet(l, t), meet(r, t), meet(r, b), meet(l, b)
    wide = (np.linalg.norm(tr - tl, axis=1) + np.linalg.norm(br - bl, axis=1)) / 2
    tall = (np.linalg.norm(bl - tl, axis=1) + np.linalg.norm(br - tr, axis=1)) / 2
    aspect = wide / np.maximum(tall, 1)
    ok = (aspect > 0.55) & (aspect < 1.25)
    if not ok.any():
        return None, 0.0
    idx, l, r, t, b, tl, tr, br, bl, wide, tall, aspect = (
        a[ok] for a in (idx, l, r, t, b, tl, tr, br, bl, wide, tall, aspect))

    mid = (tl + tr + br + bl) / 4
    sides, past, inside = [], [], []
    for grad, p, q, vert, line in ((gx, tl, bl, True, l), (gx, tr, br, True, r),
                                   (gy, tl, tr, False, t), (gy, bl, br, False, b)):
        on, off = _support(grad, p, q, vert)
        frame = line[:, 0] < 0
        sides.append(np.where(frame, 0.15, on))
        past.append(np.where(frame, 0.0, off))
        inside.append(_clutter_inside(grad, p, q, mid))
    sides, past, inside = np.array(sides), np.array(past), np.array(inside)

    skew = np.abs(l[:, 2] - r[:, 2]) + np.abs(t[:, 2] - b[:, 2])
    square = np.abs((l[:, 2] + r[:, 2]) / 2 + (t[:, 2] + b[:, 2]) / 2)
    shape = np.minimum(np.abs(aspect - 0.78), np.abs(aspect - 1.0) + 0.05)
    off_centre = np.abs(mid[:, 0] - fx) / wide
    fill = f / wide                                     # portraits are framed so the face takes 30-60% of the width
    framing = np.maximum(0.31 - fill, 0) + np.maximum(fill - 0.62, 0)
    score = (sides.mean(0) * 0.6 + sides.min(0) * 0.4 - 0.30 * past.mean(0) - 0.7 * inside.mean(0)
             - 0.45 * skew - 0.7 * square - 0.7 * shape - 3.0 * framing - 0.5 * np.maximum(off_centre - 0.06, 0))

    # A line right across the picture between the top edge and the head means the real top edge is lower.
    top_picks = np.argsort(-score)[:150]
    a0, a1, z0, z1 = tl[top_picks], bl[top_picks], tr[top_picks], br[top_picks]
    crossing = np.zeros(len(top_picks))
    for step in np.arange(0.035, 0.26, 0.0125):
        for lean in (-0.02, 0.0, 0.02):
            a, z = a0 + (a1 - a0) * (step + lean), z0 + (z1 - z0) * (step - lean)
            clear = (a[:, 1] + z[:, 1]) / 2 < fy - 0.75 * f
            crossing = np.maximum(crossing, _support(gy, a, z, False)[0] * clear)
    i = int(top_picks[np.argmax(score[top_picks] - 0.35 * np.maximum(crossing - 0.3, 0))])
    quad = _tighten(lab[:, :, 0], np.stack([tl[i], tr[i], br[i], bl[i]]), sides[:, i]) / k + [x0, y0]
    quad = np.clip(quad, 0, [W - 1, H - 1])
    conf = float(np.clip((sides[:, i].mean() * 0.6 + sides[:, i].min() * 0.4) * 1.25 - skew[i], 0, 1))
    return quad, conf
