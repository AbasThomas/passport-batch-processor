import Fastify, { FastifyReply } from 'fastify';
import multipart from '@fastify/multipart';
import staticPlugin from '@fastify/static';
import archiver from 'archiver';
import sharp from 'sharp';
import unzipper from 'unzipper';
import { createReadStream, createWriteStream, existsSync, promises as fs } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import {
  addPhoto, Batch, batchDir, cleanSettings, connect, dataDir, eventsKey, getBatch, getPhoto, inputPath, isImage, listBatches,
  listPhotos, maxBytes, maxFiles, nextSeq, outputNames, outputPath, parseCorners, Photo, publish, removeBatch, removePhoto,
  safeName, saveBatch, uuid, workPath,
} from './lib.js';
import { checkPassword, endCookie, login, sessionCookie, signedIn } from './login.js';
import { enqueue } from './queue.js';

const app = Fastify({ logger: { level: process.env.LOG_LEVEL || 'warn' } });
const here = dirname(fileURLToPath(import.meta.url));
await fs.mkdir(join(dataDir, 'batches'), { recursive: true });
await app.register(multipart, { limits: { fileSize: 1024 ** 3, files: maxFiles } });
await app.register(staticPlugin, { root: resolve(here, '../public'), prefix: '/' });

// These pages can delete and export people's photographs, so other websites may not drive them.
app.addHook('onRequest', async (req, reply) => {
  const origin = req.headers.origin;
  if (req.method !== 'GET' && origin && new URL(origin).host !== req.headers.host) return reply.code(403).send({ error: 'Not allowed from another site' });
});

// With a password set, everything but the sign-in page needs a session. Without one, only this computer may open the app,
// so putting it online by mistake shows nobody anything.
const open = new Set(['/login', '/api/login', '/style.css', '/js/login.js']);
const local = (host = '') => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host);
app.addHook('onRequest', async (req, reply) => {
  const path = req.url.split('?')[0], l = login();
  reply.header('x-frame-options', 'DENY').header('x-content-type-options', 'nosniff').header('referrer-policy', 'no-referrer').header('x-robots-tag', 'noindex');
  if (!l) return local(req.headers.host) ? undefined : reply.code(403).type('text/plain').send('Set a password first: stop SnapID, then run  npm run share');
  if (open.has(path) || /^\/fonts\/[\w.-]+$/.test(path) || signedIn(req.headers.cookie, l)) return;
  return path.startsWith('/api/') ? reply.code(401).send({ error: 'Please sign in again' }) : reply.redirect('/login');
});

app.get('/login', (req, reply) => {
  const l = login();
  return !l || signedIn(req.headers.cookie, l) ? reply.redirect('/') : reply.header('cache-control', 'no-store').sendFile('login.html');
});
app.post('/api/login', { bodyLimit: 4096 }, async (req, reply) => {
  const ok = await checkPassword(String((req.body as any)?.password ?? ''));
  if (ok === 'busy') return reply.code(429).send({ error: 'Too many attempts. Wait a minute, then try again.' });
  if (!ok) return reply.code(401).send({ error: 'That password is not right.' });
  return reply.header('set-cookie', sessionCookie(req.headers['x-forwarded-proto'] === 'https')).send({ ok: true });
});
app.post('/api/logout', async (_req, reply) => reply.header('set-cookie', endCookie).send({ ok: true }));
app.get('/api/session', async () => ({ password: Boolean(login()) }));

class Missing extends Error { statusCode = 404; }
const id = (req: any) => String(req.params.id);
const batchOr404 = async (req: any) => { const b = await getBatch(id(req)); if (!b) throw new Missing('This batch no longer exists'); return b; };
const photoOr404 = async (req: any) => { const p = await getPhoto(id(req)); if (!p) throw new Missing('This photo no longer exists'); return p; };

// ---- batches ------------------------------------------------------------------------------------

app.get('/api/batches', () => listBatches());

app.post('/api/batches', async req => {
  const body = (req.body ?? {}) as any, now = new Date();
  const b: Batch = {
    id: uuid(), createdAt: now.toISOString(), settings: cleanSettings(body.settings),
    name: String(body.name || '').trim().slice(0, 80) || now.toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }),
  };
  await Promise.all(['input', 'output', 'work'].map(d => fs.mkdir(join(batchDir(b.id), d), { recursive: true })));
  await saveBatch(b);
  return { batch: b, photos: [] };
});

app.get('/api/batches/:id', async req => ({ batch: await batchOr404(req), photos: await listPhotos(id(req)) }));

app.patch('/api/batches/:id', async req => {
  const b = await batchOr404(req), body = req.body as any;
  if (typeof body.name === 'string' && body.name.trim()) b.name = body.name.trim().slice(0, 80);
  const changed = body.settings && JSON.stringify(cleanSettings(body.settings)) !== JSON.stringify(b.settings);
  if (body.settings) b.settings = cleanSettings(body.settings);
  await saveBatch(b);
  await publish(b.id, { batch: b });
  // Cutouts are kept, so applying a new backdrop or size to finished photos takes a fraction of a second each.
  if (changed) for (const p of await listPhotos(b.id)) if (p.state === 'done' || p.state === 'working') await enqueue(p);
  return b;
});

app.delete('/api/batches/:id', async req => { await batchOr404(req); await removeBatch(id(req)); return { ok: true }; });

// ---- adding photos ------------------------------------------------------------------------------

const capped = (limit: number) => {
  let n = 0;
  return new Transform({ transform(c, _e, cb) { n += c.length; n > limit ? cb(new Error(`Larger than ${Math.round(limit / 1048576)} MB`)) : cb(null, c); } });
};

async function store(batchId: string, original: string, stream: NodeJS.ReadableStream) {
  const seq = await nextSeq(batchId);
  if (seq > maxFiles) throw new Error(`A batch holds at most ${maxFiles} photos`);
  const p: Photo = {
    id: uuid(), batchId, seq, name: safeName(original), state: 'queued', token: '', stage: '', message: '', notes: [], choices: [],
    corners: null, manual: null, output: '', bytes: 0, seconds: 0,
  };
  const path = inputPath(p);
  try { await pipeline(stream, capped(maxBytes), createWriteStream(path, { flags: 'wx' })); }
  catch (e) { await fs.rm(path, { force: true }); throw e; }
  await addPhoto(p);
  await enqueue(p);
}

app.post('/api/batches/:id/photos', async req => {
  const { id: batchId } = await batchOr404(req);
  let added = 0;
  const rejected: { name: string; reason: string }[] = [];
  const attempt = async (name: string, s: NodeJS.ReadableStream) => {
    try { await store(batchId, name, s); added++; } catch (e: any) { s.resume(); rejected.push({ name: safeName(name), reason: e.message }); }
  };
  for await (const part of req.parts()) {
    if (part.type !== 'file') continue;
    const name = part.filename || 'photo.jpg';
    if (/\.zip$/i.test(name)) {
      const tmp = join(batchDir(batchId), `upload-${uuid()}.zip`);
      try {
        await pipeline(part.file, createWriteStream(tmp));
        const zip = await unzipper.Open.file(tmp);
        for (const f of zip.files) {
          const junk = f.type !== 'File' || f.path.startsWith('__MACOSX') || /(^|\/)\./.test(f.path);
          if (!junk && isImage(f.path)) await attempt(f.path, f.stream());
        }
      } catch { rejected.push({ name: safeName(name), reason: 'This ZIP could not be opened' }); }
      finally { await fs.rm(tmp, { force: true }); }
    } else if (isImage(name)) await attempt(name, part.file);
    else { part.file.resume(); rejected.push({ name: safeName(name), reason: 'Not a JPG, PNG, WebP or HEIC picture' }); }
  }
  return { added, rejected };
});

// ---- single photos ------------------------------------------------------------------------------

app.post('/api/photos/:id/redo', async (req, reply) => {
  const p = await photoOr404(req), body = (req.body ?? {}) as any;
  let manual: Photo['manual'] | undefined;
  if (body.corners) { manual = parseCorners(body.corners); if (!manual) return reply.code(400).send({ error: 'Four corners are needed' }); }
  else if (body.auto) manual = null;
  return enqueue(p, { manual, first: true });
});

app.delete('/api/photos/:id', async req => { await removePhoto(await photoOr404(req)); return { ok: true }; });

const image = (reply: FastifyReply, path: string, type = 'image/jpeg') =>
  reply.header('cache-control', 'private, max-age=31536000, immutable').type(type).send(createReadStream(path));

/** The picture as it arrived, upright. The image service saves one per photo; before that, make a quick one here. */
app.get('/api/photos/:id/before', async (req, reply) => {
  const p = await photoOr404(req), saved = `${workPath(p)}-before.jpg`;
  if (existsSync(saved)) return image(reply, saved);
  const quick = await sharp(inputPath(p)).rotate().resize(720, 720, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer().catch(() => null);
  if (!quick) return reply.code(404).send({ error: 'No preview yet' });
  return reply.header('cache-control', 'no-store').type('image/jpeg').send(quick);
});

const typeOf = async (path: string) => { const f = await fs.open(path); try { const b = Buffer.alloc(1); await f.read(b, 0, 1, 0); return b[0] === 0x89 ? 'image/png' : 'image/jpeg'; } finally { await f.close(); } };
const attachment = (name: string) => `attachment; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16))}`;

app.get('/api/photos/:id/after', async (req, reply) => {
  const p = await photoOr404(req);
  if (!p.output || !existsSync(outputPath(p))) return reply.code(404).send({ error: 'Not finished yet' });
  if ((req.query as any).download !== undefined) {
    const b = await getBatch(p.batchId);
    reply.header('content-disposition', attachment(outputNames(await listPhotos(p.batchId), b!.settings.format).get(p.id)!));
  }
  return image(reply, outputPath(p), await typeOf(outputPath(p)));
});

app.get('/api/batches/:id/export', async (req, reply) => {
  const b = await batchOr404(req), photos = await listPhotos(b.id), names = outputNames(photos, b.settings.format);
  const done = photos.filter(p => p.state === 'done' && existsSync(outputPath(p)));
  if (!done.length) return reply.code(409).send({ error: 'No finished photos to download yet' });
  const zip = archiver('zip', { store: true });                  // JPG and PNG do not shrink further
  zip.on('error', e => { app.log.error(e); reply.raw.destroy(e); });
  for (const p of done) zip.file(outputPath(p), { name: names.get(p.id)! });
  const left = photos.filter(p => p.state !== 'done');
  if (left.length) {
    const cell = (v: string) => `"${(/^[=+\-@]/.test(v) ? `'${v}` : v).replaceAll('"', '""')}"`;
    zip.append('\ufeffFile,Status,Reason\r\n' + left.map(p => [p.name, p.state, p.message].map(cell).join(',')).join('\r\n'), { name: 'not-included.csv' });
  }
  void zip.finalize();
  return reply.header('content-disposition', attachment(`${safeName(b.name)}.zip`)).type('application/zip').send(zip);
});

// ---- live updates -------------------------------------------------------------------------------

const listeners = new Map<string, Set<(m: string) => void>>();
const sub = connect();
await sub.psubscribe(eventsKey('*'));
sub.on('pmessage', (_p, channel, message) => listeners.get(channel)?.forEach(send => send(message)));

app.get('/api/batches/:id/events', async (req, reply) => {
  const key = eventsKey((await batchOr404(req)).id);
  reply.hijack();
  reply.raw.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
  const send = (m: string) => { reply.raw.write(`data: ${m}\n\n`); };
  const set = listeners.get(key) ?? new Set(); listeners.set(key, set.add(send));
  send('{"hello":true}');
  const beat = setInterval(() => reply.raw.write(':\n\n'), 20_000);
  req.raw.on('close', () => { clearInterval(beat); set.delete(send); if (!set.size) listeners.delete(key); });
});

const port = Number(process.env.PORT || 3000), host = process.env.HOST || '127.0.0.1';
await app.listen({ port, host });
console.log(`Open http://localhost:${port}`);
