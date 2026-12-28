/** Solve the 3x3 projective map taking four source points to four target points. */
export function homography(src, dst) {
  const m = [];
  src.forEach(([x, y], i) => {
    const [u, v] = dst[i];
    m.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  });
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    [m[c], m[p]] = [m[p], m[c]];
    if (Math.abs(m[c][c]) < 1e-12) return null;
    for (let r = 0; r < 8; r++) if (r !== c) { const k = m[r][c] / m[c][c]; for (let j = c; j < 9; j++) m[r][j] -= k * m[c][j]; }
  }
  return m.map((row, i) => row[8] / row[i]);
}

export const cssMatrix = h => h && `matrix3d(${[h[0], h[3], 0, h[6], h[1], h[4], 0, h[7], 0, 0, 1, 0, h[2], h[5], 0, 1].map(v => +v.toFixed(8)).join()})`;

/** Where an image sits when it covers a box: scale and offset. */
export function cover(iw, ih, w, h) {
  const k = Math.max(w / iw, h / ih);
  return { k, x: (w - iw * k) / 2, y: (h - ih * k) / 2 };
}
