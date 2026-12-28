// One command for a local run: Redis, image service, worker and web server. Ctrl+C stops everything it started.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
const win = process.platform === 'win32';
const port = process.env.PORT || '3000', servicePort = 8000;
const env = {
  ...process.env, PORT: port, DATA_DIR: join(root, 'data'), PYTHONUTF8: '1',
  PROCESSOR_URL: `http://127.0.0.1:${servicePort}`,
};
const children = [];
let stopping = false;

const open = p => new Promise(ok => { const s = net.connect(p, '127.0.0.1'); s.once('connect', () => { s.destroy(); ok(true); }); s.once('error', () => ok(false)); });
const wait = ms => new Promise(r => setTimeout(r, ms));
/** Major version of the Redis on a port: 0 if something else (or a locked Redis) answers, null if the port is free. */
const redisMajor = p => new Promise(ok => {
  const s = net.connect(p, '127.0.0.1'); let text = '';
  const end = v => { s.destroy(); ok(v); };
  s.setTimeout(1500, () => end(0));
  s.once('connect', () => s.write('INFO server\r\n'));
  s.on('data', d => { text += d; const m = /redis_version:(\d+)/.exec(text); if (m) end(Number(m[1])); else if (text.startsWith('-')) end(0); });
  s.once('error', e => end(e.code === 'ECONNREFUSED' ? null : 0));
  s.once('close', () => ok(0));
});
function stop(message, code = 0) {
  if (stopping) return; stopping = true;
  if (message) console.error(`\n${message}`);
  for (const c of children.reverse()) c.kill();
  setTimeout(() => process.exit(code), 600);
}
function run(name, cmd, args, opts = {}) {
  if (stopping) return;
  const c = spawn(cmd, args, { env, stdio: opts.log ? ['ignore', opts.log, opts.log] : 'inherit', cwd: opts.cwd });
  children.push(c);
  c.on('error', e => stop(`${name} could not start: ${e.message}`, 1));
  c.on('exit', code => { if (!stopping) stop(`${name} stopped (${code}).${opts.log ? ' The reason is in data/redis.log.' : ''}`, 1); });
  return c;
}
process.on('SIGINT', () => stop()); process.on('SIGTERM', () => stop());

for (const [p, what] of [[port, 'the web page'], [servicePort, 'the image service']])
  if (await open(p)) { console.error(`Port ${p}, needed by ${what}, is already in use. Close the other program and start again.`); process.exit(1); }

// Python packages: installed once, again only when requirements.txt changes.
const venv = join(root, 'processor', '.venv'), python = join(venv, win ? 'Scripts/python.exe' : 'bin/python');
if (!existsSync(python)) {
  console.log('Creating the Python environment...');
  execFileSync(win ? 'python' : 'python3', ['-m', 'venv', venv], { stdio: 'inherit' });
}
const want = createHash('sha1').update(readFileSync('processor/requirements.txt')).digest('hex'), stamp = join(venv, 'installed.txt');
if (!existsSync(stamp) || readFileSync(stamp, 'utf8') !== want) {
  console.log('Installing Python packages (only when they change)...');
  execFileSync(python, ['-m', 'pip', 'install', '-q', '-r', 'processor/requirements.txt'], { stdio: 'inherit' });
  writeFileSync(stamp, want);
}
execFileSync(process.execPath, ['node_modules/typescript/bin/tsc'], { stdio: 'inherit' });

// npm run share: a password first, then the public link once everything is up.
const share = process.argv.includes('--share');
let tailscale = 'tailscale';
if (share) {
  const usual = 'C:\\Program Files\\Tailscale\\tailscale.exe';
  if (win && existsSync(usual)) tailscale = usual;
  try { execFileSync(tailscale, ['version'], { stdio: 'ignore' }); }
  catch { console.error('Tailscale is not installed. Get it from https://tailscale.com/download, sign in, then run this again.'); process.exit(1); }
  try { execFileSync(process.execPath, ['dist/set-password.js', '--if-missing'], { stdio: 'inherit', env }); }
  catch { process.exit(1); }
}

// The job queue needs Redis 5 or newer. An older one already on this computer is left alone and stepped around.
let redisPort = 6379, major;
while ((major = await redisMajor(redisPort)) !== null && major < 5) {
  console.log(`Port ${redisPort} is taken by ${major ? `Redis ${major}, which is too old` : 'another program'}; trying the next one.`);
  if (++redisPort > 6399) { stop('No free port for Redis between 6379 and 6399.', 1); break; }
}
env.REDIS_URL = `redis://127.0.0.1:${redisPort}`;
if (!stopping && major === null) {
  mkdirSync('data', { recursive: true });
  const local = join(root, 'redis5', 'redis-server.exe');
  run('Redis', win && existsSync(local) ? local : 'redis-server', ['--port', String(redisPort), '--bind', '127.0.0.1', '--save', '30', '1'], { log: openSync('data/redis.log', 'w'), cwd: join(root, 'data') });
  for (let i = 0; i < 100 && !stopping && !await open(redisPort); i++) await wait(100);
  if (!stopping && !await open(redisPort)) stop('Redis did not start.', 1);
}

console.log('Loading the image models...');
run('Image service', python, ['-m', 'uvicorn', 'app:app', '--host', '127.0.0.1', '--port', String(servicePort), '--log-level', 'warning'], { cwd: join(root, 'processor') });
while (!stopping && !await open(servicePort)) await wait(300);
if (!stopping) { run('Worker', process.execPath, ['dist/worker.js']); run('Web server', process.execPath, ['dist/server.js']); }
if (share && !stopping) {
  while (!stopping && !await open(port)) await wait(200);
  console.log('Opening the public link. The first time, Tailscale asks you to approve it in the browser.\n');
  const link = spawn(tailscale, ['funnel', port], { stdio: 'inherit' });      // lives only as long as this window
  children.push(link);
  link.on('error', e => console.error(`The public link could not start: ${e.message}`));
  link.on('exit', () => { if (!stopping) console.error('\nThe public link closed. SnapID still works on this computer.'); });
}
