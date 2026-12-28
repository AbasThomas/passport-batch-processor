import { Unzip, UnzipInflate, Zip, ZipPassThrough } from './fflate.js';

const picture = /\.(jpe?g|png|heic|heif|webp)$/i, MB = 1048576, maxBytes = 25 * MB;
const extOf = n => /\.[^.]+$/.exec(n)?.[0] ?? '';
const formatOf = (name, f) => f === 'same' ? (/\.png$/i.test(name) ? 'png' : 'jpg') : f;
/** Many ZIP tools forget to mark names as UTF-8, which turns accented letters into gibberish. */
const readable = n => { if (!/[\u0080-\u00ff]/.test(n) || /[^\u0000-\u00ff]/.test(n)) return n; try { return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(n, c => c.charCodeAt(0))); } catch { return n; } };
const clean = n => readable(n).split(/[\\/]/).pop().replace(/[<>:"|?*\u0000-\u001f]/g, '_').slice(0, 200) || 'photo.jpg';

/** Keeps the batch in memory and feeds photos to the image worker. Nothing here sends anything anywhere. */
export class Engine {
  constructor(onChange) { this.onChange = onChange; this.photos = new Map(); this.seq = 0; this.runs = 0; this.queue = []; this.workers = []; this.loading = null; this.broken = ''; this.thumbLine = Promise.resolve(); }

  // ---- photos
  addFile(file, name = file.name) {
    if (!picture.test(name)) return 'Not a JPG, PNG, WebP or HEIC picture';
    if (!file.size) return 'This file is empty';
    if (file.size > maxBytes) return `Larger than ${maxBytes / MB} MB`;
    const p = { id: `p${++this.seq}`, seq: this.seq, name: clean(name), file, state: 'queued', stage: '', message: '', notes: [], choices: [], corners: null, manual: null, output: '', bytes: 0, before: null, after: null, cache: null, tries: 0 };
    this.photos.set(p.id, p); this.enqueue(p); return null;
  }

  async addZip(zip) {
    const problems = []; let failed = null;
    const un = new Unzip(f => {
      const junk = f.name.startsWith('__MACOSX') || /(^|\/)\./.test(f.name) || !picture.test(f.name); if (junk) return;
      const chunks = []; let size = 0, over = false;
      f.ondata = (err, d, last) => {
        if (err) { problems.push({ name: clean(f.name), reason: 'Could not be unpacked' }); over = true; return; }
        if (over) return; size += d.length;
        if (size > maxBytes) { over = true; chunks.length = 0; problems.push({ name: clean(f.name), reason: `Larger than ${maxBytes / MB} MB` }); f.terminate?.(); return; }
        chunks.push(d);
        if (last) { const why = this.addFile(new File(chunks, clean(f.name))); if (why) problems.push({ name: clean(f.name), reason: why }); }
      };
      f.start();
    });
    un.register(UnzipInflate);
    try {
      const reader = zip.stream().getReader(), n0 = this.seq;
      for (let r; !(r = await reader.read()).done;) un.push(r.value);
      un.push(new Uint8Array(0), true);
      if (this.seq === n0 && !problems.length) failed = 'No pictures inside this ZIP';
    } catch { failed = 'This ZIP could not be opened'; }
    if (failed) problems.push({ name: zip.name, reason: failed });
    return problems;
  }

  change(p, values) {
    if (values.before) { if (p.before) URL.revokeObjectURL(p.before); }
    if (values.after && p.after) { const old = p.after; setTimeout(() => URL.revokeObjectURL(old), 3000); }
    const next = Object.assign(p, values); this.onChange({ ...next });
  }

  enqueue(p, first = false) {
    p.token = `${p.id}.${++this.runs}`;                  // an older job for this photo no longer counts
    this.queue = this.queue.filter(q => q !== p); first ? this.queue.unshift(p) : this.queue.push(p);
    this.change(p, { state: 'queued', stage: '', message: '', notes: [], choices: [] });
    this.wake();
  }
  redo(id, { corners, auto } = {}) { const p = this.photos.get(id); if (corners) p.manual = corners; if (auto) p.manual = null; if (corners || auto) p.cache = null; p.tries = 0; this.enqueue(p, true); }
  remove(id) { const p = this.photos.get(id); this.queue = this.queue.filter(q => q !== p); this.photos.delete(id); for (const u of [p.before, p.after]) if (u) URL.revokeObjectURL(u); p.token = null; }
  clear() { for (const id of [...this.photos.keys()]) this.remove(id); }
  setSettings(s, apply) { this.settings = s; if (apply) for (const p of this.photos.values()) if (p.state === 'done' || p.state === 'working') this.enqueue(p); }

  /** A small preview while a photo waits, made one at a time so big batches do not fill the memory. */
  thumb(p) {
    const live = this.photos.get(p.id); if (!live || live.thumbing) return; live.thumbing = true;
    this.thumbLine = this.thumbLine.then(async () => {
      if (live.before || !this.photos.has(live.id)) return;
      const bmp = await createImageBitmap(live.file, { resizeWidth: 360, resizeQuality: 'medium' }), c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
      c.getContext('2d').drawImage(bmp, 0, 0); bmp.close();
      const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', .75));
      if (blob && !live.before && this.photos.has(live.id)) this.change(live, { before: URL.createObjectURL(blob) });
    }).catch(() => { /* HEIC has no quick preview; the engine makes one */ });
  }

  // ---- workers
  wake() {
    if (this.broken) return;
    if (!this.workers.length) {
      const cores = navigator.hardwareConcurrency || 2, roomy = cores >= 8 && (navigator.deviceMemory ?? 4) >= 8 && !matchMedia('(pointer: coarse)').matches;
      this.wanted = roomy ? 2 : 1; this.threads = crossOriginIsolated ? Math.max(1, Math.min(4, Math.floor(cores / this.wanted) - (cores > 2 ? 1 : 0))) : 1;
      this.spawn();
    }
    for (const w of this.workers) if (w.ready && !w.job) this.next(w);
  }

  spawn() {
    const w = new Worker('/js/worker.js', { type: 'module' }), first = !this.workers.some(o => o.ready);
    this.workers.push(w); w.postMessage({ start: this.threads });
    w.onmessage = ({ data: m }) => {
      if (m.loading !== undefined) { if (first) { this.loading = m; this.onChange(null); } return; }
      if (m.broken) return first ? this.stop(m.broken) : this.lose(w);
      if (m.ready) { w.ready = true; this.loading = null; this.onChange(null); if (this.workers.length < this.wanted) this.spawn(); return this.next(w); }
      this.reply(w, m);
    };
    w.onerror = e => { e.preventDefault?.(); if (!w.ready && first) return this.stop(e.message || 'The image engine could not start'); this.lose(w); };
  }
  /** A worker ran out of memory or crashed: put its photo back and start afresh. */
  lose(w) {
    w.terminate(); this.workers = this.workers.filter(o => o !== w); const p = w.job; this.wanted = 1;
    if (p && p.token === w.token) { if (++p.tries < 2) this.enqueue(p, true); else this.change(p, { state: 'failed', stage: '', message: 'This device ran out of memory on this photo. Try a smaller copy.' }); }
    if (!this.workers.length && this.queue.length) this.spawn();
  }
  stop(reason) { this.broken = reason; this.loading = null; this.workers.forEach(w => w.terminate()); this.workers = []; this.onChange(null); }
  retryStart() { this.broken = ''; this.onChange(null); this.wake(); }

  next(w) {
    const p = this.queue.shift(); w.job = p; if (!p) return; w.token = p.token;
    this.change(p, { state: 'working', stage: 'read' });
    w.postMessage({ token: p.token, file: p.file, corners: p.manual, cache: p.cache, settings: { ...this.settings, format: formatOf(p.name, this.settings.format) } });
  }
  reply(w, m) {
    const p = w.job, mine = p && p.token === m.token && this.photos.has(p.id), s = m.step;
    if (mine) {
      const v = {}; if (m.before) { v.before = URL.createObjectURL(m.before); v.sharp = true; }
      if (s.done) Object.assign(v, { state: 'done', stage: '', output: m.token, after: URL.createObjectURL(m.after), result: m.after, bytes: s.bytes, notes: s.notes, corners: s.corners, cache: m.cache });
      else if (s.review) Object.assign(v, { state: 'review', stage: '', message: s.review, choices: s.choices });
      else if (s.error) Object.assign(v, { state: 'failed', stage: '', message: s.error });
      else { v.stage = s.stage; if (s.corners) v.corners = s.corners; }
      this.change(p, v);
    }
    if (m.end) { w.job = null; this.next(w); }
  }

  // ---- results
  names() {
    const taken = new Set(), out = new Map(), f = this.settings.format, list = [...this.photos.values()].sort((a, b) => a.seq - b.seq).map(p => {
      const ext = extOf(p.name), type = formatOf(p.name, f), keep = type === 'png' ? /^\.png$/i : /^\.jpe?g$/i;
      return { id: p.id, stem: p.name.slice(0, p.name.length - ext.length), ext: keep.test(ext) ? ext : `.${type}` };
    });
    const claim = (w, n) => { taken.add(n.toLowerCase()); out.set(w.id, n); };
    for (const w of list) if (!taken.has((w.stem + w.ext).toLowerCase())) claim(w, w.stem + w.ext);
    for (const w of list) if (!out.has(w.id)) { let i = 2; while (taken.has(`${w.stem} (${i})${w.ext}`.toLowerCase())) i++; claim(w, `${w.stem} (${i})${w.ext}`); }
    return out;
  }
  async zip() {
    const names = this.names(), chunks = [], all = [...this.photos.values()].sort((a, b) => a.seq - b.seq);
    let finish; const ended = new Promise((ok, no) => { finish = [ok, no]; });
    const z = new Zip((err, d, last) => { if (err) return finish[1](err); chunks.push(d); if (last) finish[0](); });
    const put = (name, data) => { const e = new ZipPassThrough(name); z.add(e); e.push(data, true); };
    for (const p of all) if (p.state === 'done') put(names.get(p.id), new Uint8Array(await p.result.arrayBuffer()));
    const left = all.filter(p => p.state !== 'done'), cell = v => `"${(/^[=+\-@]/.test(v) ? `'${v}` : v).replaceAll('"', '""')}"`;
    if (left.length) put('not-included.csv', new TextEncoder().encode('\ufeffFile,Status,Reason\r\n' + left.map(p => [p.name, p.state, p.message].map(cell).join()).join('\r\n')));
    z.end(); await ended; return new Blob(chunks, { type: 'application/zip' });
  }
}
