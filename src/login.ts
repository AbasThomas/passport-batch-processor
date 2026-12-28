import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

/** One shared password. The file holds only a salted hash, plus a secret that signs sessions; a new password replaces both,
 *  which signs everyone out. Read on every check so a change applies at once. */
const path = join(resolve(process.env.DATA_DIR || './data'), 'login.json');
type Login = { salt: string; hash: string; secret: string };
export function login(): Login | null {
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch (e: any) { if (e.code === 'ENOENT') return null; throw e; }
}
const derive = (password: string, salt: string) => scryptSync(password.normalize('NFKC'), Buffer.from(salt, 'hex'), 32);

export function setPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify({ salt, hash: derive(password, salt).toString('hex'), secret: randomBytes(32).toString('hex') }), { mode: 0o600 });
}

// Guesses are checked strictly one at a time with a pause after each wrong one, whoever sends them.
let line: Promise<unknown> = Promise.resolve(), waiting = 0;
export async function checkPassword(password: string): Promise<boolean | 'busy'> {
  if (waiting >= 20) return 'busy';
  waiting++;
  const turn = line.then(async () => {
    const l = login();
    const ok = Boolean(l) && password.length <= 200 && timingSafeEqual(derive(password, l!.salt), Buffer.from(l!.hash, 'hex'));
    if (!ok) await new Promise(r => setTimeout(r, 1000));
    return ok;
  });
  line = turn.catch(() => {});
  try { return await turn; } finally { waiting--; }
}

const DAYS = 7;
const sign = (until: string, l: Login) => createHmac('sha256', l.secret).update(until).digest('base64url');
export function sessionCookie(secure: boolean) {
  const until = String(Date.now() + DAYS * 864e5);
  return `snapid=${until}.${sign(until, login()!)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${DAYS * 86400}${secure ? '; Secure' : ''}`;
}
export const endCookie = 'snapid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0';
export function signedIn(cookie: string | undefined, l: Login) {
  const [until, mark] = (/(?:^|;\s*)snapid=([^;]+)/.exec(cookie ?? '')?.[1] ?? '').split('.');
  if (!until || !mark || !(Number(until) > Date.now())) return false;
  const a = Buffer.from(mark), b = Buffer.from(sign(until, l));
  return a.length === b.length && timingSafeEqual(a, b);
}
