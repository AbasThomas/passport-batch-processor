import { Engine } from './engine.js';
import { dropped } from './files.js';
import { Start } from './start.js';
import { Ticket } from './ticket.js';
import { calm, Tile } from './tile.js';
import { Viewer } from './viewer.js';

const $ = s => document.querySelector(s);
const filters = [['all', 'All'], ['working', 'In progress'], ['done', 'Done'], ['look', 'Worth a look'], ['review', 'Needs you'], ['failed', 'Failed']];
const groupOf = p => p.state === 'queued' ? 'working' : p.state;
const plural = (n, one, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** Time left, judged from the last few photos on this very device. */
let marks = [], settledBefore = 0, lock = null;
function timeLeft(settled, waiting, busy) {
  if (!busy) { marks = []; settledBefore = settled; return ''; }
  if (settled !== settledBefore) { settledBefore = settled; marks.push([performance.now(), settled]); if (marks.length > 9) marks.shift(); }
  const [a, b] = [marks[0], marks.at(-1)];
  if (marks.length < 3 || b[1] <= a[1]) return '';
  const min = (b[0] - a[0]) / (b[1] - a[1]) * waiting / 60000;
  return min < 1 ? ' Less than a minute left.' : ` About ${plural(Math.round(min), 'minute')} left.`;
}
/** Phones dim and pause the page unless asked not to. */
async function stayAwake(busy) {
  if (busy && !lock && document.visibilityState === 'visible') { lock = 'asking'; lock = await navigator.wakeLock?.request('screen').catch(() => null) ?? null; lock?.addEventListener('release', () => { lock = null; }); }
  else if (!busy && lock?.release) lock.release();
}

let started = false, filter = 'all', query = '', reading = false, packing = false, saved = true, wasBusy = false, painting = false;
const photos = new Map(), tiles = new Map();

const engine = new Engine(p => { if (p) { put(p); if (p.state === 'done') saved = false; } paint(); });
const start = new Start(c => { ticket.set({ ...ticket.value, background: c }); engine.setSettings(ticket.value, true); start.colour(c); });
const ticket = new Ticket(settings => { engine.setSettings(settings, true); start.colour(settings.background); });
engine.setSettings(ticket.value, false); start.colour(ticket.value.background);
const viewer = new Viewer({ list: () => shown().map(p => p.id), get: id => photos.get(id), remove: removePhoto, redo: (id, how) => engine.redo(id, how), nameOf: id => engine.names().get(id) });

function put(p) {
  const known = tiles.get(p.id); photos.set(p.id, p);
  if (known) return known.update(p);
  const t = new Tile(p, id => viewer.open(id), q => engine.thumb(q)); tiles.set(p.id, t); $('#prints').append(t.node);
}
function drop(id) { tiles.get(id)?.node.remove(); tiles.delete(id); photos.delete(id); }
const noted = p => p.state === 'done' && p.notes.length > 0;
const matches = p => (filter === 'all' || groupOf(p) === filter || (filter === 'look' && noted(p))) && (!query || p.name.toLowerCase().includes(query));
const shown = () => [...photos.values()].filter(matches).sort((a, b) => a.seq - b.seq);

// ---- painting ------------------------------------------------------------------------------------

function paint() { if (!painting) { painting = true; requestAnimationFrame(() => { painting = false; paintNow(); }); } }

function paintNow() {
  const n = { all: photos.size, working: 0, done: 0, look: 0, review: 0, failed: 0 };
  let visible = 0;
  for (const p of photos.values()) { n[groupOf(p)]++; n.look += noted(p); const ok = matches(p); visible += ok; tiles.get(p.id).node.hidden = !ok; }
  for (const b of $('#filters').children) {
    const f = b.dataset.f, c = b.lastElementChild, text = n[f].toLocaleString();
    b.setAttribute('aria-pressed', f === filter); b.classList.toggle('has', n[f] > 0); b.hidden = ['working', 'failed', 'review', 'look'].includes(f) && !n[f] && filter !== f;
    if (c.textContent !== text) { c.textContent = text; c.classList.remove('bump'); if (f !== 'working') { void c.offsetWidth; c.classList.add('bump'); } }
  }
  $('#none').hidden = !started || visible > 0;
  $('#none').textContent = !photos.size ? (reading ? 'Bringing your photos in' : 'Nothing on the mat. Drop photos here to start.') : query ? `No filename contains “${query}”` : 'Nothing here right now';

  const total = n.all, settled = n.done + n.review + n.failed, busy = n.working > 0 && !engine.broken, share = total ? settled / total : 0;
  document.body.classList.toggle('cutting', busy && !engine.loading);
  const ruler = $('#ruler'); ruler.style.setProperty('--p', share); ruler.setAttribute('aria-valuenow', Math.round(share * 100)); $('.blade').classList.toggle('late', share > .6);
  $('#tally').textContent = `${settled} of ${total}`; drawTicks(total);
  document.title = busy ? `${settled} of ${total} | SnapID` : 'SnapID';

  const d = $('#download'), text = $('#stubText'), l = engine.loading, load = $('#load');
  d.setAttribute('aria-disabled', !n.done && !engine.broken); d.disabled = !n.done && !engine.broken;
  d.textContent = engine.broken ? 'Try again' : packing ? 'Packing' : n.done ? `Download ${plural(n.done, 'photo')}` : 'Download ZIP';
  load.hidden = !l; load.style.setProperty('--p', l?.loading ?? 0);
  const left = timeLeft(settled, n.working, busy); stayAwake(busy);
  text.textContent = engine.broken ? 'The photo tools could not load. Check your connection, or try an up-to-date Chrome or Edge.'
    : !started ? 'Finished photos are packed here, under their original names.'
    : l ? (l.loading < 1 ? `Getting the photo tools: ${Math.round(l.loading * l.total / 1e6)} of ${Math.round(l.total / 1e6)} MB` : 'Starting the photo tools')
    : busy ? `${plural(n.working, 'photo')} still in progress.${left}`
    : n.review ? `${plural(n.review, 'photo needs', 'photos need')} you to point out the edges.`
    : n.failed ? `${plural(n.failed, 'photo')} failed. The rest are ready.`
    : n.look ? `All done. ${plural(n.look, 'photo is', 'photos are')} worth a look before you send them.`
    : n.done ? 'All done. Packed under their original names.' : 'Add photos to start.';
  if (wasBusy && !busy && n.done) celebrate();
  wasBusy = busy;
  if (viewer.id) viewer.refresh();
}

/** The ruler has one tick per photo, so its length is the batch. */
let ticksFor = '';
function drawTicks(total) {
  const svg = $('.ticks'), w = svg.clientWidth, key = `${total}/${w}`;
  if (key === ticksFor || !w || !total) return; ticksFor = key;
  const minor = [1, 2, 5, 10, 20, 50, 100].find(s => w / total * s > 5) ?? 200, major = [1, 5, 10, 20, 25, 50, 100, 200, 500].find(s => s % minor === 0 && w / total * s > 44) ?? 1000;
  let out = '';
  for (let i = 0; i <= total; i += minor) { const x = (i / total * w).toFixed(1), big = i % major === 0; out += `<line x1="${x}" x2="${x}" y1="62" y2="${big ? 40 : 52}"/>`; if (big) out += `<text x="${x}" y="33" text-anchor="middle">${i}</text>`; }
  svg.innerHTML = out;
}

function celebrate() {
  $('#stub').classList.remove('ready'); void $('#stub').offsetWidth; $('#stub').classList.add('ready');
  const seen = shown().map(p => tiles.get(p.id)).filter(t => { const r = t.node.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; });
  seen.forEach(t => { const r = t.node.getBoundingClientRect(); t.hop((r.left + r.top) * .6); });
}

function say(message, items = []) {
  const n = $('#notice'), d = document.createElement('div'), b = document.createElement('button');
  d.textContent = message; b.textContent = 'Dismiss'; b.onclick = () => { n.hidden = true; };
  for (const i of items.slice(0, 40)) { const p = document.createElement('p'); p.textContent = `${i.name}: ${i.reason}`; d.append(p); }
  n.replaceChildren(d, b); n.hidden = false;
}

function confirmIt(title, body, action) {
  const d = $('#ask'); d.querySelector('h2').textContent = title; d.querySelector('p').textContent = body; d.querySelector('[value=yes]').textContent = action;
  d.returnValue = 'no'; d.showModal();
  return new Promise(ok => { d.onclose = () => ok(d.returnValue === 'yes'); });
}

// ---- adding --------------------------------------------------------------------------------------

/** Blank prints are dealt from where you let go. */
function deal(count, from) {
  if (calm.matches) return;
  const r = $('#mat').getBoundingClientRect(), cols = Math.max(2, Math.floor((r.width - 64) / 164));
  for (let i = 0; i < Math.min(count, 18); i++) {
    const s = document.createElement('i'); s.className = 'dealt'; document.body.append(s);
    const x = r.left + 60 + (i % cols) * 164, y = 170 + Math.floor(i / cols) * 230, turn = (i * 37 % 40) - 20;
    s.animate([{ transform: `translate(${from[0] - 35}px, ${from[1] - 45}px) rotate(${turn * 2}deg) scale(.6)`, opacity: 1 }, { transform: `translate(${x}px, ${y}px) rotate(${turn / 4}deg) scale(1.5)`, opacity: 1, offset: .8 }, { transform: `translate(${x}px, ${y}px) rotate(${turn / 4}deg) scale(1.5)`, opacity: 0 }],
      { duration: 720, delay: i * 32, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both' }).finished.then(() => s.remove());
  }
}

/** A camera flash covers the change from desk to work screen. */
async function enter() {
  if (!calm.matches) { await Promise.race([start.leave(), new Promise(ok => setTimeout(ok, 420))]); $('#flash').animate([{ opacity: 0 }, { opacity: .95, offset: .18 }, { opacity: 0 }], { duration: 620, easing: 'ease-out' }); await new Promise(ok => setTimeout(ok, 110)); }
  start.hide();
}

async function add(files, from = [innerWidth / 2, innerHeight / 2]) {
  files = [...files]; if (!files.length) return;
  if (!started) await enter();
  started = true; document.body.dataset.view = 'batch'; reading = true; deal(files.length, from); paint();
  const refused = [];
  for (const f of files) {
    if (/\.zip$/i.test(f.name)) refused.push(...await engine.addZip(f));
    else { const why = engine.addFile(f); if (why) refused.push({ name: f.name, reason: why }); }
  }
  reading = false; paint();
  if (refused.length) say(`${plural(refused.length, 'file was', 'files were')} not added`, refused);
}

async function removePhoto(id) {
  if (!await confirmIt(`Remove ${photos.get(id).name}?`, 'It is taken off the mat. Your own copy is not touched.', 'Remove')) return false;
  engine.remove(id); drop(id); paint(); return true;
}

async function startOver() {
  if (photos.size && !await confirmIt('Start over?', saved ? 'The mat is cleared for a new batch.' : 'You have finished photos you have not downloaded. Clearing the mat erases them.', 'Clear the mat')) return;
  engine.clear(); for (const id of [...photos.keys()]) drop(id);
  started = false; saved = true; wasBusy = false; filter = 'all'; query = $('#search').value = ''; $('#notice').hidden = true;
  document.body.dataset.view = 'start'; $('#mat').scrollTop = 0; paint(); start.show();
}

// ---- wiring --------------------------------------------------------------------------------------

$('#startOver').onclick = startOver; $('#brand').onclick = () => { if (started) startOver(); };
for (const [f, label] of filters) { const b = document.createElement('button'); b.type = 'button'; b.dataset.f = f; b.append(label, document.createElement('b')); b.onclick = () => { filter = f; $('#mat').scrollTop = 0; paint(); }; $('#filters').append(b); }
$('#search').oninput = e => { query = e.target.value.trim().toLowerCase(); paint(); };
for (const [button, input] of [['#pickFiles', '#files'], ['#addMore', '#files'], ['#pickFolder', '#folder']]) $(button).onclick = () => $(input).click();
$('#files').onchange = $('#folder').onchange = e => { add([...e.target.files].filter(f => e.target.id === 'files' || /\.(jpe?g|png|heic|heif|webp|zip)$/i.test(f.name))); e.target.value = ''; };
$('#viewDownload').addEventListener('click', () => { if (photos.size === 1) saved = true; });
$('#download').onclick = async () => {
  if (engine.broken) return engine.retryStart();
  if (packing) return; packing = true; paint();
  try {
    const url = URL.createObjectURL(await engine.zip()), a = document.createElement('a'); a.href = url; a.download = 'Passport photos.zip'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60_000);
    saved = true; const s = $('#stub'); s.classList.remove('torn', 'ready'); void s.offsetWidth; s.classList.add('torn');
  } catch (e) { say(`The ZIP could not be made. ${e.message}`); }
  packing = false; paint();
};

let depth = 0;
const hasFiles = e => e.dataTransfer?.types.includes('Files');
addEventListener('dragenter', e => { if (hasFiles(e)) { depth++; document.body.classList.add('dragging'); start.lift(true); } });
addEventListener('dragleave', e => { if (hasFiles(e) && --depth <= 0) { depth = 0; document.body.classList.remove('dragging'); start.lift(false); } });
addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
addEventListener('drop', async e => { if (!hasFiles(e)) return; e.preventDefault(); depth = 0; document.body.classList.remove('dragging'); const from = [e.clientX, e.clientY]; add(await dropped(e.dataTransfer), from); });
// The ruler is also a way through a long batch: slide along it to jump to a photo.
{
  const ruler = $('#ruler'), seek = $('#seek'); let on = false, target = null;
  const go = e => {
    const list = shown(), r = $('.ticks').getBoundingClientRect(), f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); if (!list.length) return;
    target = tiles.get(list[Math.min(list.length - 1, Math.floor(f * list.length))].id); seek.textContent = target.photo.name; seek.hidden = false; seek.style.setProperty('--x', `${Math.min(innerWidth - 120, Math.max(120, e.clientX - ruler.getBoundingClientRect().left))}px`);
    if (on) { const m = $('#mat'), t = target.node.getBoundingClientRect(); m.scrollTo({ top: m.scrollTop + t.top - innerHeight * .4 }); }
  };
  ruler.addEventListener('pointerdown', e => { on = true; ruler.setPointerCapture(e.pointerId); go(e); });
  ruler.addEventListener('pointermove', go);
  ruler.addEventListener('pointerup', () => { on = false; if (target) { target.node.classList.remove('found-it'); void target.node.offsetWidth; target.node.classList.add('found-it'); } });
  ruler.addEventListener('pointerleave', () => { if (!on) seek.hidden = true; }); ruler.addEventListener('pointercancel', () => { on = false; seek.hidden = true; });
}
$('#zoom').oninput = e => { $('#prints').style.setProperty('--cell', `${e.target.value}px`); for (const t of tiles.values()) if (t.photo.state !== 'done') t.placeRaw(); };
$('#prints').addEventListener('keydown', e => {
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: 0, ArrowDown: 0 }[e.key]; if (step === undefined || !e.target.closest('.print')) return; e.preventDefault();
  const all = [...$('#prints').children].filter(n => !n.hidden), cols = getComputedStyle($('#prints')).gridTemplateColumns.split(' ').length; all[all.indexOf(e.target) + (step || (e.key === 'ArrowDown' ? cols : -cols))]?.focus();
});

addEventListener('beforeunload', e => { if (!saved || [...photos.values()].some(p => groupOf(p) === 'working')) e.preventDefault(); });
addEventListener('resize', () => { ticksFor = ''; paint(); });
paint(); start.show();
