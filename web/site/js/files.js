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
