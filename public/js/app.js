import { api, dropped, send } from './net.js';
import { Ticket } from './ticket.js';
import { calm, Tile } from './tile.js';
import { Viewer } from './viewer.js';

const $ = s => document.querySelector(s), KEY = 'snapid-batch';
const store = { get: () => { try { return localStorage.getItem(KEY); } catch { return null; } }, set: v => { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch { /* private window */ } } };
const filters = [['all', 'All'], ['working', 'In progress'], ['done', 'Done'], ['look', 'Worth a look'], ['review', 'Needs you'], ['failed', 'Failed']];
const groupOf = p => p.state === 'queued' ? 'working' : p.state;
const plural = (n, one, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`;

let batch = null, events = null, filter = 'all', query = '', uploading = 0, wasBusy = false, painting = false;
const photos = new Map(), tiles = new Map();

const ticket = new Ticket(async settings => {
  if (!batch) return;
  try { batch.settings = (await api(`/api/batches/${batch.id}`, { method: 'PATCH', body: { settings } })).settings; } catch (e) { say(e.message); }
});
const viewer = new Viewer({ list: () => shown().map(p => p.id), get: id => photos.get(id), remove: removePhoto, fail: e => say(e.message) });

// ---- batch ---------------------------------------------------------------------------------------

function clear() {
  events?.close(); events = null; batch = null; photos.clear(); tiles.clear();
  $('#prints').replaceChildren(); $('#notice').hidden = true; filter = 'all'; query = $('#search').value = ''; wasBusy = false;
}

function goStart() {
  clear(); store.set(null); document.body.dataset.view = 'start'; $('#batchName').textContent = 'SnapID'; paint(); recent();
}

function show(data) {
  clear(); batch = data.batch; store.set(batch.id);
  document.body.dataset.view = 'batch'; $('#batchName').textContent = batch.name;
  ticket.set(batch.settings);
  data.photos.forEach(p => put(p)); paint(); listen();
}

function listen() {
  const id = batch.id; events = new EventSource(`/api/batches/${id}/events`);
  events.onmessage = async e => {
    const m = JSON.parse(e.data);
    if (m.hello) {                                                    // (re)connected: catch up on anything missed
      const fresh = await api(`/api/batches/${id}`).catch(() => null);
      if (!fresh || batch?.id !== id) return;
      const live = new Set(fresh.photos.map(p => p.id)); for (const k of photos.keys()) if (!live.has(k)) drop(k);
      fresh.photos.forEach(p => put(p));
    } else if (m.photo) put(m.photo); else if (m.removed) drop(m.removed);
    paint();
  };
}

function put(p) {
  const known = tiles.get(p.id); photos.set(p.id, p);
  if (known) return known.update(p);
  const t = new Tile(p, id => viewer.open(id)); tiles.set(p.id, t);
  const after = [...tiles.values()].findLast(o => o !== t && o.photo.seq < p.seq);      // keep upload order
  after ? after.node.after(t.node) : $('#prints').prepend(t.node);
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
    b.setAttribute('aria-pressed', f === filter); b.classList.toggle('has', n[f] > 0); b.hidden = ['failed', 'review', 'look'].includes(f) && !n[f] && filter !== f;
    if (c.textContent !== text) { c.textContent = text; c.classList.remove('bump'); if (f !== 'working') { void c.offsetWidth; c.classList.add('bump'); } }
  }
  $('#none').hidden = !batch || visible > 0;
  $('#none').textContent = !photos.size ? (uploading ? 'Bringing your photos in' : 'This batch is empty. Drop photos here to start.') : query ? `No filename contains “${query}”` : 'Nothing here right now';

  const total = n.all + uploading, settled = n.done + n.review + n.failed, busy = n.working + uploading > 0, share = total ? settled / total : 0;
  document.body.classList.toggle('cutting', busy);
  const ruler = $('#ruler'); ruler.style.setProperty('--p', share); ruler.setAttribute('aria-valuenow', Math.round(share * 100)); $('.blade').classList.toggle('late', share > .6);
  $('#tally').textContent = `${settled} of ${total}`; drawTicks(total);
  document.title = busy ? `${settled} of ${total} | SnapID` : 'SnapID';

  const d = $('#download'), text = $('#stubText');
  d.setAttribute('aria-disabled', !n.done); d.tabIndex = n.done ? 0 : -1;
  if (n.done) d.href = `/api/batches/${batch.id}/export`; else d.removeAttribute('href');
  d.textContent = n.done ? `Download ${plural(n.done, 'photo')}` : 'Download ZIP';
  text.textContent = !batch ? 'Finished photos are packed here, under their original names.'
    : uploading ? `Bringing in ${plural(uploading, 'more file')}. Keep this page open.`
    : busy ? `${plural(n.working, 'photo')} still in progress. You can download the finished ones now.`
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

async function add(files, from = [innerWidth / 2, innerHeight / 2]) {
  files = [...files]; if (!files.length) return;
  try { if (!batch) show(await api('/api/batches', { method: 'POST', body: { settings: ticket.value } })); }
  catch (e) { document.body.dataset.view = 'batch'; return say(`Could not start a batch. ${e.message}`); }
  const into = batch.id; deal(files.length, from); uploading += files.length; paint();
  const rejected = await send(into, files, () => { uploading--; paint(); });
  if (rejected.length && batch?.id === into) say(`${plural(rejected.length, 'file was', 'files were')} not added`, rejected);
}

async function removePhoto(id) {
  const p = photos.get(id);
  if (!await confirmIt(`Remove ${p.name}?`, 'The original upload and the finished photo are deleted from this app. Your own copy is not touched.', 'Remove')) return false;
  try { await api(`/api/photos/${id}`, { method: 'DELETE' }); } catch (e) { say(e.message); return false; }
  drop(id); paint(); return true;
}

// ---- menus and wiring ----------------------------------------------------------------------------

const openBatch = async id => { try { show(await api(`/api/batches/${id}`)); } catch { goStart(); } };
const when = iso => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

async function recent() {
  const list = await api('/api/batches').catch(() => []), box = $('#recent'); box.replaceChildren(); box.hidden = !list.length;
  if (!list.length) return;
  const s = document.createElement('span'); s.textContent = 'Or pick up an earlier batch'; box.append(s);
  for (const b of list.slice(0, 4)) { const k = document.createElement('button'); k.textContent = `${b.name} (${b.total})`; k.onclick = () => openBatch(b.id); box.append(k); }
}

const menu = $('#batchMenu'), menuButton = $('#batchButton');
const closeMenu = () => { menu.hidden = true; menuButton.setAttribute('aria-expanded', 'false'); };
menuButton.onclick = async () => {
  if (!menu.hidden) return closeMenu();
  const list = await api('/api/batches').catch(() => []);
  const item = (text, side, act, cls = '') => { const b = document.createElement('button'), t = document.createElement('span'), m = document.createElement('small'); t.textContent = text; m.textContent = side; b.className = cls; b.append(t, m); b.onclick = () => { closeMenu(); act(); }; return b; };
  menu.replaceChildren(item('Start a new batch', '', goStart));
  if (list.length) menu.append(document.createElement('hr'));
  for (const b of list) { const k = item(b.name, `${plural(b.total, 'photo')}, ${when(b.createdAt)}`, () => openBatch(b.id)); if (b.id === batch?.id) k.setAttribute('aria-current', 'true'); menu.append(k); }
  if (batch) menu.append(document.createElement('hr'), item('Delete this batch', '', async () => {
    if (!await confirmIt(`Delete ${batch.name}?`, `${plural(photos.size, 'photo')} and all finished results are erased from this computer. This cannot be undone.`, 'Delete batch')) return;
    await api(`/api/batches/${batch.id}`, { method: 'DELETE' }).catch(e => say(e.message)); goStart();
  }, 'danger'));
  if ((await api('/api/session').catch(() => ({}))).password) menu.append(document.createElement('hr'), item('Sign out', '', async () => { await api('/api/logout', { method: 'POST' }).catch(() => {}); location.replace('/login'); }));
  menu.hidden = false; menuButton.setAttribute('aria-expanded', 'true'); menu.querySelector('button').focus();
};
document.addEventListener('click', e => { if (!e.target.closest('.menu-wrap')) closeMenu(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !menu.hidden) { closeMenu(); menuButton.focus(); } });

for (const [f, label] of filters) { const b = document.createElement('button'); b.type = 'button'; b.dataset.f = f; b.append(label, document.createElement('b')); b.onclick = () => { filter = f; $('#mat').scrollTop = 0; paint(); }; $('#filters').append(b); }
$('#search').oninput = e => { query = e.target.value.trim().toLowerCase(); paint(); };
for (const [button, input] of [['#pickFiles', '#files'], ['#addMore', '#files'], ['#pickFolder', '#folder']]) $(button).onclick = () => $(input).click();
$('#files').onchange = $('#folder').onchange = e => { add([...e.target.files].filter(f => e.target.id === 'files' || /\.(jpe?g|png|heic|heif|webp|zip)$/i.test(f.name))); e.target.value = ''; };
$('#download').onclick = () => { const s = $('#stub'); s.classList.remove('torn', 'ready'); void s.offsetWidth; s.classList.add('torn'); };

let depth = 0;
const hasFiles = e => e.dataTransfer?.types.includes('Files');
addEventListener('dragenter', e => { if (hasFiles(e)) { depth++; document.body.classList.add('dragging'); } });
addEventListener('dragleave', e => { if (hasFiles(e) && --depth <= 0) { depth = 0; document.body.classList.remove('dragging'); } });
addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
addEventListener('drop', async e => { if (!hasFiles(e)) return; e.preventDefault(); depth = 0; document.body.classList.remove('dragging'); const from = [e.clientX, e.clientY]; add(await dropped(e.dataTransfer), from); });
addEventListener('beforeunload', e => { if (uploading) e.preventDefault(); });
addEventListener('resize', () => { ticksFor = ''; paint(); });

const last = store.get();
last ? openBatch(last) : goStart();
