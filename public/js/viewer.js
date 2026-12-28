import { api } from './net.js';
import { stageText } from './tile.js';
const $ = s => document.querySelector(s);
const svg = (tag, at) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in at) e.setAttribute(k, at[k]); return e; };

/** Close-up of one photo: the original with a draggable outline beside the finished result. */
export class Viewer {
  constructor({ list, get, remove, fail }) {
    Object.assign(this, { list, get, remove, fail });
    this.dialog = $('#viewer'); this.before = $('#viewBefore'); this.after = $('#viewAfter');
    $('#viewClose').onclick = () => this.dialog.close();
    this.dialog.onpointerdown = e => { if (e.target === this.dialog) this.dialog.close(); };
    this.dialog.onclose = () => { const id = this.id; this.id = null; document.querySelector(`.print[data-id="${id}"]`)?.focus(); };
    $('#viewPrev').onclick = () => this.step(-1); $('#viewNext').onclick = () => this.step(1);
    this.dialog.onkeydown = e => { if (e.target.closest('.handle')) return; if (e.key === 'ArrowLeft') this.step(-1); if (e.key === 'ArrowRight') this.step(1); };
    $('#viewApply').onclick = () => this.redo({ corners: this.corners.map(p => p.map(v => +v.toFixed(4))) });
    $('#viewAuto').onclick = () => this.redo({ auto: true });
    $('#viewRemove').onclick = async () => { const id = this.id, next = this.neighbour(1) ?? this.neighbour(-1); if (await this.remove(id)) next ? this.open(next) : this.dialog.close(); };
    this.before.onload = () => { this.drawOutline(); };
    this.handles = [0, 1, 2, 3].map(i => this.makeHandle(i));
  }

  neighbour(d) { const ids = this.list(); const i = ids.indexOf(this.id); return i < 0 ? undefined : ids[i + d]; }
  step(d) { const n = this.neighbour(d); if (n) this.open(n); }

  open(id) {
    this.id = id; this.corners = null; this.edited = false; this.shown = null; this.after.hidden = true; this.src = '';
    if (!this.dialog.open) this.dialog.showModal();
    this.refresh();
  }

  refresh() {
    const p = this.id && this.get(this.id);
    if (!p) { if (this.dialog.open) this.dialog.close(); return; }
    $('#viewName').textContent = p.name;
    const ids = this.list(), i = ids.indexOf(p.id);
    $('#viewCount').textContent = i < 0 ? '' : `${i + 1} of ${ids.length}`;
    $('#viewPrev').disabled = !this.neighbour(-1); $('#viewNext').disabled = !this.neighbour(1);

    const src = `/api/photos/${p.id}/before?v=${p.output || p.state === 'review' ? 1 : 0}`;
    if (this.src !== src) { this.src = src; this.before.src = src; }
    if (!this.edited) this.corners = structuredClone(p.state === 'review' ? (p.choices.length === 1 ? p.choices[0] : null) : p.corners);
    this.drawOutline();

    const busy = p.state === 'queued' || p.state === 'working', done = p.state === 'done';
    const status = $('#viewStatus'); status.classList.toggle('busy', busy);
    status.textContent = p.state === 'working' ? stageText[p.stage] ?? 'Working' : p.state === 'queued' ? 'Waiting' : done ? '' : 'No result yet';
    if (done && this.shown !== p.output) { this.shown = p.output; this.after.src = `/api/photos/${p.id}/after?v=${p.output}`; this.after.hidden = false; this.after.classList.remove('in'); void this.after.offsetWidth; this.after.classList.add('in'); }
    this.after.style.opacity = done ? 1 : .25;

    const hint = $('#sourceHint'); hint.replaceChildren();
    if (this.edited) hint.textContent = 'Drag the corners to fit, then use this outline.';
    else if (p.state === 'review' || p.state === 'failed') { const s = document.createElement('strong'); s.textContent = p.message; hint.append(s); }
    else hint.textContent = 'If the outline is off, drag its corners onto the photo.';
    $('#resultInfo').textContent = done ? [`${Math.max(1, Math.round(p.bytes / 1000))} KB`, ...p.notes].join('. ') : '';
    const needsPick = p.state === 'review' && !this.corners;
    $('#viewApply').hidden = !(this.edited || (p.state === 'review' && !needsPick));
    $('#viewDownload').hidden = !done || this.edited; $('#viewDownload').href = `/api/photos/${p.id}/after?download`;
    $('#viewAuto').textContent = p.state === 'failed' ? 'Try again' : 'Find the edges again'; $('#viewAuto').hidden = busy || p.state === 'review';
  }

  async redo(body) {
    const p = this.get(this.id), wasReview = p.state === 'review', next = this.list().find(id => id !== p.id && this.get(id).state === 'review');
    try { await api(`/api/photos/${p.id}/redo`, { method: 'POST', body }); } catch (e) { return this.fail(e); }
    this.edited = false;
    if (wasReview && next) this.open(next); else this.refresh();          // work straight through the ones that need a person
  }

  drawOutline() {
    const w = this.before.clientWidth, h = this.before.clientHeight, o = $('#outline'); o.replaceChildren();
    const p = this.get(this.id);
    this.handles.forEach(k => { k.hidden = !this.corners || !w; });
    if (!w || !p) return;
    o.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const path = q => 'M' + q.map(([x, y]) => `${x * w} ${y * h}`).join('L') + 'z';
    if (this.corners) {
      o.append(svg('path', { class: 'shade', d: `M0 0H${w}V${h}H0z${path(this.corners)}` }), svg('path', { class: 'edge', d: path(this.corners) }));
      this.handles.forEach((k, i) => { k.style.left = `${this.corners[i][0] * 100}%`; k.style.top = `${this.corners[i][1] * 100}%`; });
    } else if (p.state === 'review') p.choices.forEach((q, i) => {
      const c = svg('path', { class: 'choice', d: path(q), tabindex: 0, role: 'button', 'aria-label': `Use photo ${i + 1}` });
      const pick = () => { this.corners = structuredClone(q); this.edited = true; this.refresh(); };
      c.onclick = pick; c.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } };
      o.append(c);
    });
  }

  move(i, x, y) {
    this.corners[i] = [Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))];
    if (!this.edited) { this.edited = true; this.refresh(); } else this.drawOutline();
  }

  makeHandle(i) {
    const k = document.createElement('button'); k.type = 'button'; k.className = 'handle'; k.hidden = true;
    k.setAttribute('aria-label', `${['Top left', 'Top right', 'Bottom right', 'Bottom left'][i]} corner, arrow keys move it`);
    const loupe = $('#loupe'), g = loupe.getContext('2d');
    const at = e => { const r = this.before.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
    const zoom = () => {
      const [x, y] = this.corners[i], im = this.before, s = 46 * im.naturalWidth / im.clientWidth;
      g.fillStyle = '#0c463d'; g.fillRect(0, 0, 140, 140);
      g.drawImage(im, x * im.naturalWidth - s / 2, y * im.naturalHeight - s / 2, s, s, 0, 0, 140, 140);
      g.strokeStyle = '#ffd53d'; g.lineWidth = 2; g.beginPath(); g.moveTo(70, 52); g.lineTo(70, 88); g.moveTo(52, 70); g.lineTo(88, 70); g.stroke();
      loupe.style.left = `${x * 100}%`; loupe.style.top = `${y * 100}%`; loupe.style.marginTop = y < .3 ? '30px' : '';
    };
    k.onpointerdown = e => { k.setPointerCapture(e.pointerId); const [x, y] = at(e); this.grip = [this.corners[i][0] - x, this.corners[i][1] - y]; loupe.hidden = false; zoom(); };
    k.onpointermove = e => { if (!k.hasPointerCapture(e.pointerId)) return; const [x, y] = at(e); this.move(i, x + this.grip[0], y + this.grip[1]); zoom(); };
    k.onpointerup = k.onpointercancel = () => { loupe.hidden = true; };
    k.onkeydown = e => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return;
      e.preventDefault(); const n = e.shiftKey ? .02 : .003; this.move(i, this.corners[i][0] + d[0] * n, this.corners[i][1] + d[1] * n);
    };
    $('#handles').append(k); return k;
  }
}
