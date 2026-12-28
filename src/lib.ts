import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { Redis } from 'ioredis';

export const dataDir = resolve(process.env.DATA_DIR || './data');
export const maxFiles = Number(process.env.MAX_BATCH_FILES || 2000);
export const maxBytes = Number(process.env.MAX_FILE_BYTES || 20 * 1024 * 1024);
const redisUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
export const connect = () => new Redis(redisUrl, { maxRetriesPerRequest: null });
export const redis = connect();

export const imageTypes = new Set(['.jpg', '.jpeg', '.png', '.heic', '.heif', '.webp']);
export const isImage = (name: string) => imageTypes.has(extname(name).toLowerCase());

export type State = 'queued' | 'working' | 'done' | 'review' | 'failed';
export type Corners = [number, number][];
export type Settings = {
  background: string; width: number; height: number;
  /** 'same' keeps each file's own type, so names come back exactly as they went in. */
  format: 'same' | 'jpg' | 'png';
  enhance: boolean; maxKb: number;
};
export const defaults: Settings = { background: '#ffffff', width: 413, height: 531, format: 'same', enhance: true, maxKb: 0 };

export type Batch = { id: string; name: string; createdAt: string; settings: Settings };
export type Photo = {
  id: string; batchId: string; seq: number; name: string; state: State;
  /** The job that currently owns this photo. A job holding an older token has been superseded and must not write. */
  token: string;
  stage: string; message: string; notes: string[]; choices: Corners[];
  corners: Corners | null;       // outline found by the detector
  manual: Corners | null;        // outline drawn by the person
  output: string; bytes: number; seconds: number;
};

const K = {
  batches: 'pb:batches', batch: (id: string) => `pb:batch:${id}`, order: (id: string) => `pb:batch:${id}:photos`,
  seq: (id: string) => `pb:batch:${id}:seq`, photo: (id: string) => `pb:photo:${id}`, events: (id: string) => `pb:events:${id}`,
};
export const eventsKey = K.events;
export const uuid = randomUUID;

export const batchDir = (id: string) => join(dataDir, 'batches', id);
export const inputPath = (p: Photo) => join(batchDir(p.batchId), 'input', p.id + extname(p.name).toLowerCase());
export const outputPath = (p: Photo, token = p.output) => join(batchDir(p.batchId), 'output', `${p.id}.${token}`);
export const workPath = (p: Photo) => join(batchDir(p.batchId), 'work', p.id);

export function cleanSettings(raw: any): Settings {
  const num = (v: unknown, lo: number, hi: number, d: number) => Number.isFinite(Number(v)) && v !== '' && v != null ? Math.round(Math.min(hi, Math.max(lo, Number(v)))) : d;
  return {
    background: /^#[0-9a-f]{6}$/i.test(raw?.background) ? raw.background.toLowerCase() : defaults.background,
    width: num(raw?.width, 100, 2400, defaults.width), height: num(raw?.height, 100, 2400, defaults.height),
    format: ['same', 'jpg', 'png'].includes(raw?.format) ? raw.format : defaults.format,
    enhance: raw?.enhance !== false, maxKb: raw?.maxKb ? num(raw.maxKb, 10, 5000, 0) : 0,
  };
}

export function parseCorners(raw: any): Corners | null {
  const ok = Array.isArray(raw) && raw.length === 4 && raw.every(p => Array.isArray(p) && p.length === 2 && p.every(v => Number.isFinite(v) && v >= -0.05 && v <= 1.05));
  return ok ? raw.map((p: number[]) => [p[0], p[1]] as [number, number]) : null;
}

// Windows forbids these in names, and a ZIP built with them will not unpack there.
export const safeName = (name: string) => basename(name.replaceAll('\\', '/')).replace(/[<>:"|?*\u0000-\u001f]/g, '_').slice(0, 200) || 'photo.jpg';

export const outputFormat = (name: string, format: Settings['format']): 'jpg' | 'png' =>
  format === 'same' ? (extname(name).toLowerCase() === '.png' ? 'png' : 'jpg') : format;

/** Output names equal the original names. Only a true clash gets a number; only a changed file type changes the ending. */
export function outputNames(photos: Photo[], format: Settings['format']): Map<string, string> {
  const taken = new Set<string>(), out = new Map<string, string>();
  const wanted = photos.map(p => {
    const ext = extname(p.name), stem = p.name.slice(0, p.name.length - ext.length), type = outputFormat(p.name, format);
    const keep = type === 'png' ? /^\.png$/i.test(ext) : /^\.jpe?g$/i.test(ext);
    return { p, stem, ext: keep ? ext : `.${type}` };
  });
  for (const w of wanted) {                      // first holder of a name keeps it untouched
    const n = w.stem + w.ext;
    if (!taken.has(n.toLowerCase())) { taken.add(n.toLowerCase()); out.set(w.p.id, n); }
  }
  for (const w of wanted) {
    if (out.has(w.p.id)) continue;
    let i = 2, n = '';
    do n = `${w.stem} (${i++})${w.ext}`; while (taken.has(n.toLowerCase()));
    taken.add(n.toLowerCase()); out.set(w.p.id, n);
  }
  return out;
}

// ---- storage ------------------------------------------------------------------------------------

export const publish = (batchId: string, event: object) => redis.publish(K.events(batchId), JSON.stringify(event));

export async function saveBatch(b: Batch) {
  await redis.multi().set(K.batch(b.id), JSON.stringify(b)).zadd(K.batches, Date.parse(b.createdAt), b.id).exec();
}
export async function getBatch(id: string): Promise<Batch | null> {
  const raw = await redis.get(K.batch(id)); return raw ? JSON.parse(raw) : null;
}
export async function listBatches() {
  const ids = await redis.zrevrange(K.batches, 0, 29);
  return (await Promise.all(ids.map(async id => { const b = await getBatch(id); return b && { ...b, total: await redis.zcard(K.order(id)) }; }))).filter(Boolean);
}
export const nextSeq = (batchId: string) => redis.incr(K.seq(batchId));

export async function getPhoto(id: string): Promise<Photo | null> {
  const raw = await redis.get(K.photo(id)); return raw ? JSON.parse(raw) : null;
}
export async function addPhoto(p: Photo) {
  await redis.multi().set(K.photo(p.id), JSON.stringify(p)).zadd(K.order(p.batchId), p.seq, p.id).exec();
  await publish(p.batchId, { photo: p });
}

// Writes only if the photo still exists and, when a token is given, still belongs to that job. Atomic in Redis.
const GUARDED = `local c = redis.call('GET', KEYS[1]); if not c then return 0 end
if ARGV[2] ~= '' and cjson.decode(c).token ~= ARGV[2] then return 0 end
redis.call('SET', KEYS[1], ARGV[1]); return 1`;
export async function savePhoto(p: Photo, ifToken = '') {
  const ok = await redis.eval(GUARDED, 1, K.photo(p.id), JSON.stringify(p), ifToken);
  if (ok) await publish(p.batchId, { photo: p });
  return Boolean(ok);
}
export async function listPhotos(batchId: string): Promise<Photo[]> {
  const ids = await redis.zrange(K.order(batchId), 0, -1);
  if (!ids.length) return [];
  return (await redis.mget(ids.map(K.photo))).filter(Boolean).map(r => JSON.parse(r!));
}
export async function removePhoto(p: Photo) {
  await redis.multi().del(K.photo(p.id)).zrem(K.order(p.batchId), p.id).exec();
  await publish(p.batchId, { removed: p.id });
  await fs.rm(inputPath(p), { force: true });
  for (const dir of ['output', 'work'] as const) {
    const at = join(batchDir(p.batchId), dir);
    for (const f of await fs.readdir(at).catch(() => [])) if (f.startsWith(p.id)) await fs.rm(join(at, f), { force: true });
  }
}
export async function removeBatch(id: string) {
  const ids = await redis.zrange(K.order(id), 0, -1);
  await redis.del(K.batch(id), K.order(id), K.seq(id), ...ids.map(K.photo));
  await redis.zrem(K.batches, id);
  await fs.rm(batchDir(id), { recursive: true, force: true });
}
