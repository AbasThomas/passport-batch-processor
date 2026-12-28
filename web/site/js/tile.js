import { cover, cssMatrix, homography } from './geometry.js';

export const stages = ['read', 'find', 'flatten', 'align', 'cutout', 'finish'];
export const stageText = { read: 'Opening', find: 'Finding the photo', flatten: 'Flattening', align: 'Levelling the face', cutout: 'Cutting out', finish: 'Finishing' };
export const calm = matchMedia('(prefers-reduced-motion: reduce)');
const reach = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { reach.unobserve(e.target); e.target.tile.load(); } }, { rootMargin: '400px' });

const el = (tag, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; return e; };
const svgNS = 'http://www.w3.org/2000/svg';

/** One print on the mat. Its movements follow the stages the image service reports, using the corners it really found. */
export class Tile {
  constructor(photo, onOpen, wantThumb) {
    this.wantThumb = wantThumb;
    this.photo = {};
    const b = this.node = el('button', 'print'); b.type = 'button'; b.tile = this; b.dataset.id = photo.id;
    b.onclick = () => onOpen(this.photo.id);
    this.sheet = el('span', 'sheet');
    this.sheet.style.setProperty('--tilt', `${((photo.seq * 7919) % 90) / 10 - 4.5}deg`);     // steady per photo
    this.raw = el('img', 'raw'); this.raw.alt = ''; this.raw.onload = () => this.placeRaw();
    this.marks = document.createElementNS(svgNS, 'svg'); this.marks.classList.add('found');
    this.brackets = ['M0 13V0h13', 'M0 13V0h-13', 'M0-13V0h-13', 'M0-13V0h13'].map((d, i) => {
      const p = document.createElementNS(svgNS, 'path'); p.setAttribute('d', d);
      p.style.setProperty('--hx', `${[14, -14, -14, 14][i]}px`); p.style.setProperty('--hy', `${[14, 14, -14, -14][i]}px`);
      this.marks.append(p); return p;
    });
    this.knife = el('i', 'knife');
    this.sheet.append(this.raw, this.marks, this.knife);
    this.steps = el('span', 'steps'); stages.forEach(() => this.steps.append(el('i')));
    this.name = el('span', 'name'); this.state = el('span', 'state');
    b.append(this.sheet, this.steps, this.name, this.state);
    this.scrub();
    this.update(photo, true);
    reach.observe(b);
  }

  /** Move across a finished photo to wipe back to the snapshot it came from. */
  scrub() {
    const n = this.node, s = this.sheet;
    n.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch' || calm.matches) return;
      const r = n.getBoundingClientRect(), x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y = Math.min(1, Math.max(0, (e.clientY - r.top) / s.offsetHeight));
      s.style.setProperty('--ry', `${(x - .5) * 16}deg`); s.style.setProperty('--rx', `${(.5 - y) * 12}deg`); s.style.setProperty('--cut', `${x * 100}%`);
      if (this.photo.state === 'done') this.peek();
    });
    n.addEventListener('pointerleave', () => { s.classList.remove('peeking'); s.style.removeProperty('--rx'); s.style.removeProperty('--ry'); clearTimeout(this.peekGone); this.peekGone = setTimeout(() => s.querySelectorAll('.peek-clip, .peek-line').forEach(e => e.remove()), 250); });
  }
  peek() {
    const { sheet: s, photo: p } = this; clearTimeout(this.peekGone); s.classList.add('peeking');
    if (s.querySelector('.peek-clip') || !p.before || !p.corners) return;
    const box = el('span', 'peek-clip'), im = el('img', 'peek'), bar = el('i', 'peek-line'); im.alt = ''; box.append(im); s.append(box, bar);
    im.onload = () => { const w = s.clientWidth, h = s.clientHeight, iw = im.naturalWidth, ih = im.naturalHeight; im.style.width = `${iw}px`; im.style.height = `${ih}px`; im.style.transform = cssMatrix(homography(p.corners.map(([a, b]) => [a * iw, b * ih]), [[0, 0], [w, 0], [w, h], [0, h]])) ?? ''; };
    im.src = p.before;
  }

  load() { this.visible = true; this.showRaw(); this.showFinal(false); }

  showRaw() {
    const p = this.photo;
    if (!this.visible || (p.state === 'done' && p.output)) return;
    if (!p.before) return this.wantThumb(p);
    const src = p.before;
    if (this.raw.getAttribute('src') !== src) this.raw.src = src;
  }

  placeRaw() {
    const w = this.sheet.clientWidth, h = this.sheet.clientHeight, { naturalWidth: iw, naturalHeight: ih } = this.raw;
    if (!w || !iw) return;
    const c = cover(iw, ih, w, h);
    Object.assign(this.raw.style, { width: `${iw * c.k}px`, height: `${ih * c.k}px` });
    this.box = { w, h, iw: iw * c.k, ih: ih * c.k, x: c.x, y: c.y };
    this.raw.classList.add('ready');
    if (!this.flat) this.raw.style.transform = `translate(${c.x}px, ${c.y}px)`;
    this.restBrackets();
    if (this.pendingCorners) { const q = this.pendingCorners; this.pendingCorners = null; this.flatten(q); }
  }

  restBrackets() {
    const { w, h } = this.box; [[8, 8], [w - 8, 8], [w - 8, h - 8], [8, h - 8]].forEach((p, i) => this.bracket(i, p));
  }
  bracket(i, [x, y]) { this.brackets[i].style.transform = `translate(${x}px, ${y}px)`; }

  /** Brackets close on the real corners, then the picture is pulled square, exactly as the service just did. */
  flatten(corners) {
    if (!this.box) { this.pendingCorners = corners; return; }
    const { w, h, iw, ih, x, y } = this.box, src = corners.map(([u, v]) => [u * iw, v * ih]), from = src.map(([a, b]) => [a + x, b + y]);
    const to = [[0, 0], [w, 0], [w, h], [0, h]];
    from.forEach((p, i) => this.bracket(i, p));
    this.flat = true;
    const frames = [];
    for (let i = 0; i <= 22; i++) {
      const t = i / 22, e = 1 - (1 - t) ** 3, m = cssMatrix(homography(src, from.map((p, j) => [p[0] + (to[j][0] - p[0]) * e, p[1] + (to[j][1] - p[1]) * e])));
      if (!m) return;
      frames.push({ transform: m });
    }
    this.raw.style.transform = frames.at(-1).transform;
    if (!calm.matches) this.raw.animate(frames, { duration: 750, delay: 420, fill: 'backwards' });
  }

  showFinal(animate) {
    const p = this.photo;
    if (!this.visible || !p.output || p.state !== 'done' || this.shown === p.output) return;
    this.shown = p.output;
    const img = el('img', 'final'); img.alt = ''; img.src = p.after;
    img.decode().catch(() => {}).then(() => {
      if (this.shown !== p.output) return;
      const old = this.sheet.querySelectorAll('.final');
      this.knife.before(img);
      const tidy = () => { old.forEach(o => o.remove()); if (this.photo.state === 'done') { this.raw.removeAttribute('src'); this.raw.classList.remove('ready'); this.flat = false; } };
      if (!animate || calm.matches) return tidy();
      img.animate([{ clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0)' }], { duration: 620, easing: 'cubic-bezier(.4,0,.2,1)' }).finished.then(tidy, tidy);
      this.knife.animate([{ top: 0, opacity: 1 }, { top: '100%', opacity: 1 }], { duration: 620, easing: 'cubic-bezier(.4,0,.2,1)' });
    });
  }

  update(p, first = false) {
    const was = this.photo; this.photo = p;
    const { node } = this;
    if (was.name !== p.name) { this.name.textContent = p.name; node.title = p.name; }
    node.dataset.state = p.state; node.dataset.stage = p.stage; node.classList.toggle('noted', p.state === 'done' && p.notes.length > 0);
    this.state.textContent = p.state === 'done' ? (p.notes.length ? 'Worth a look' : 'Done')
      : p.state === 'working' ? stageText[p.stage] ?? 'Working' : { queued: 'Waiting', review: 'Needs you', failed: 'Failed' }[p.state];
    const at = p.state === 'working' ? stages.indexOf(p.stage) : p.state === 'done' ? 5 : -1;
    [...this.steps.children].forEach((s, i) => s.classList.toggle('on', i <= at));
    if (first) return;
    this.showRaw();
    if (p.state === 'working' && p.stage === 'flatten' && p.corners) this.flatten(p.corners);
    if (p.state === 'review' || (p.state === 'queued' && was.state !== 'queued' && !p.output)) { this.flat = false; if (this.box) this.placeRaw(); }
    if (p.state === 'done') this.showFinal(true);
  }

  hop(delay) {
    if (!calm.matches) this.sheet.animate([{ transform: 'none' }, { transform: 'translateY(-12px) scale(1.03)' }, { transform: 'none' }], { duration: 480, delay, easing: 'ease-in-out' });
  }
}
