"""Decide which rectangle of the flattened photo becomes the finished passport photo."""
import cv2
import numpy as np


def subject_top(alpha, face_box):
    """Highest point of the head, including hair or a cap."""
    x, y, w, _ = face_box
    col = alpha[:, max(0, int(x - w * 0.15)):int(x + w * 1.15)]
    rows = np.flatnonzero((col > 0.5).sum(1) > max(2, w * 0.02))
    return float(min(rows[0] if len(rows) else y, y))


def crop(alpha, face_box, eyes_x, chin_y, aspect):
    """Return (x, y, w, h, notes). The rectangle may rise above the photo: that area is only backdrop.

    It never drops below the photo and only passes its sides where the person does not touch them,
    otherwise the body would end in mid-air.
    """
    H, W = alpha.shape
    notes = []
    top = subject_top(alpha, face_box)
    head = chin_y - top                                  # crown (or cap) to chin
    bare = min(head, face_box[3] * 1.28)                 # head without a tall cap
    want = max(bare / 0.62, head / 0.66)                 # ID framing: head about 60-70% of the height

    rows = np.flatnonzero((alpha > 0.5).mean(1) > 0.25)
    floor = float(rows[-1] + 1) if len(rows) else float(H)

    def side_room(x_edge):                               # does the body run off this side?
        strip = alpha[:, :max(2, W // 50)] if x_edge == 0 else alpha[:, -max(2, W // 50):]
        hit = np.flatnonzero(strip.mean(1) > 0.4)
        return float(hit[0]) if len(hit) else float(H)
    touch = min(side_room(0), side_room(1))              # first row where a side is reached

    h = want
    y = top - 0.09 * h
    if y + h > floor:
        y = floor - h
    w = h * aspect
    left, right = eyes_x, W - eyes_x
    if y + h > touch and w / 2 > min(left, right):       # shoulders cut by the print's side
        roomy = 2 * min(left, right)
        shift = min(abs(left - right) / 2, 0.05 * roomy) # allow being a touch off centre before zooming in
        w = min(w, W, roomy + 2 * shift)
        h = w / aspect
        if h < head / 0.86:                              # cannot tighten more without cutting the cap or chin
            h = head / 0.86
            w = h * aspect
            if w > W * 1.02:
                notes.append('The photo is too narrow for this shape, so the shoulders end at its edge')
        y = min(top - 0.08 * h, floor - h)
    x = eyes_x - w / 2
    if w <= W and y + h > touch:
        x = float(np.clip(x, 0, W - w))
    return x, y, w, h, notes


def cut(img, rect, size, border):
    """Resample the rectangle to the output size in one pass."""
    x, y, w, h = rect
    ow, oh = size
    kx, ky = w / ow, h / oh
    if max(kx, ky) > 1:                                  # shrinking: pre-filter by area first
        k = 1 / max(kx, ky)
        img = cv2.resize(img, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
        x, y, kx, ky = x * k, y * k, kx * k, ky * k
    m = np.float32([[kx, 0, x], [0, ky, y]])
    mode = cv2.BORDER_CONSTANT if border is not None else cv2.BORDER_REPLICATE
    return cv2.warpAffine(img, m, (ow, oh), flags=cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP,
                          borderMode=mode, borderValue=border if border is not None else 0)
