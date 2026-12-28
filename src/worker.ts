import { Worker } from 'bullmq';
import { mkdir, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { connect, getBatch, getPhoto, inputPath, outputFormat, outputPath, Photo, savePhoto, workPath } from './lib.js';
import type { Task } from './queue.js';

const service = process.env.PROCESSOR_URL || 'http://127.0.0.1:8000';
const concurrency = Number(process.env.WORKER_CONCURRENCY || 2);

/** Yields each JSON line of the image service's reply as it arrives. */
async function* steps(body: object) {
  const res = await fetch(`${service}/process`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(300_000),
  });
  if (!res.ok || !res.body) throw new Error(`image service answered ${res.status}`);
  let rest = '';
  for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
    const lines = (rest + chunk).split('\n');
    rest = lines.pop()!;
    for (const line of lines) if (line) yield JSON.parse(line);
  }
}

const worker = new Worker<Task>('passport-photos', async job => {
  const { photoId, token } = job.data;
  let p = await getPhoto(photoId);
  if (!p || p.token !== token) return;                         // removed or superseded while waiting
  const batch = await getBatch(p.batchId);
  if (!batch) return;
  const update = async (change: Partial<Photo>) => { p = { ...p!, ...change }; return savePhoto(p, token); };
  const target = outputPath(p, token), previous = p.output;
  if (!await update({ state: 'working', stage: 'read' })) return;
  await mkdir(dirname(target), { recursive: true });

  try {
    const { settings } = batch;
    let finished = false;
    for await (const s of steps({
      input_path: inputPath(p), output_path: target, work: workPath(p), corners: p.manual,
      settings: { ...settings, format: outputFormat(p.name, settings.format) },
    })) {
      let current = true;
      if (s.done) {
        finished = true;
        current = await update({ state: 'done', stage: '', output: token, corners: s.corners, notes: s.notes, bytes: s.bytes, seconds: s.seconds });
        if (current && previous) await rm(outputPath(p, previous), { force: true });
      } else if (s.review) {
        finished = true;
        current = await update({ state: 'review', stage: '', message: s.review, choices: s.choices });
      } else if (s.error) {
        finished = true;
        current = await update({ state: 'failed', stage: '', message: s.error });
      } else {
        current = await update({ stage: s.stage, corners: s.corners ?? p.corners });
      }
      if (!current) { await rm(target, { force: true }); return; }
    }
    if (!finished) throw new Error('image service stopped part-way');
  } catch (e) {
    // Only trouble reaching the service lands here, so it is worth trying again.
    const last = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    await update(last
      ? { state: 'failed', stage: '', message: 'The image service is not responding. Check that it is running, then try again.' }
      : { state: 'queued', stage: '' });
    throw e;
  }
}, { connection: connect(), concurrency, lockDuration: 120_000 });

worker.on('error', e => console.error('worker:', e.message));
worker.on('ready', () => console.log(`Worker ready, ${concurrency} photos at a time`));
