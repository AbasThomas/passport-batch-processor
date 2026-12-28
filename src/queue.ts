import { Queue } from 'bullmq';
import { Corners, Photo, redis, savePhoto, uuid } from './lib.js';

export type Task = { photoId: string; token: string };
export const queue = new Queue<Task>('passport-photos', { connection: redis });

/** One photo, one job. Re-queuing hands the photo a new token, which quietly retires any job still running for it. */
export async function enqueue(photo: Photo, { manual, first = false }: { manual?: Corners | null; first?: boolean } = {}) {
  const token = uuid().slice(0, 8);
  const p: Photo = { ...photo, token, state: 'queued', stage: '', message: '', notes: [], choices: [], manual: manual === undefined ? photo.manual : manual };
  if (!await savePhoto(p)) return null;
  await queue.add('process', { photoId: p.id, token }, {
    jobId: `${p.id}-${token}`, lifo: first, attempts: 4, backoff: { type: 'exponential', delay: 1500 },
    removeOnComplete: true, removeOnFail: 500,
  });
  return p;
}
