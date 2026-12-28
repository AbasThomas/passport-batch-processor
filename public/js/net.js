export async function api(url, { method = 'GET', body } = {}) {
  const r = await fetch(url, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body && JSON.stringify(body) });
  if (r.status === 401) { location.replace('/login'); return new Promise(() => {}); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || data.message || `The server answered ${r.status}`);
  return data;
}

const takes = /\.(jpe?g|png|heic|heif|webp|zip)$/i;

/** Files from a drop, looking inside dropped folders. */
export async function dropped(transfer) {
  const roots = [...transfer.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean);
  if (!roots.length) return [...transfer.files];
  const out = [];
  const walk = async (entry, top) => {
    if (entry.isFile) { const f = await new Promise((ok, no) => entry.file(ok, no)); if (top || takes.test(f.name)) out.push(f); return; }
    const reader = entry.createReader();
    for (;;) {                                               // browsers hand over at most 100 entries per call
      const some = await new Promise((ok, no) => reader.readEntries(ok, no));
      if (!some.length) break;
      for (const e of some) await walk(e, false);
    }
  };
  for (const r of roots) await walk(r, true);
  return out;
}

/** Send files a few at a time, one per request, so one bad file or hiccup never costs the rest. */
export async function send(batchId, files, onEach) {
  const queue = [...files], rejected = [];
  const lane = async () => {
    for (let f; (f = queue.shift());) {
      for (let attempt = 1; ; attempt++) {
        try {
          const form = new FormData(); form.append('photo', f, f.name);
          const r = await fetch(`/api/batches/${batchId}/photos`, { method: 'POST', body: form });
          if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `The server answered ${r.status}`);
          rejected.push(...(await r.json()).rejected);
          break;
        } catch (e) {
          if (attempt === 3) { rejected.push({ name: f.name, reason: e.message === 'Failed to fetch' ? 'Could not reach the server' : e.message }); break; }
          await new Promise(ok => setTimeout(ok, 700 * attempt));
        }
      }
      onEach();
    }
  };
  await Promise.all([lane(), lane(), lane()]);
  return rejected;
}
