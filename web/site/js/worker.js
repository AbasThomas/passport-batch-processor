// The image engine: the Python pipeline and the cutout model, both running inside this browser tab.
const base = new URL('/engine-1/', location.origin).href;
const parts = ['pyodide.asm.wasm', 'pyodide.asm.mjs', 'python_stdlib.zip', 'pyodide-lock.json', 'person.0', 'person.1', 'face.bin', 'ort-wasm-simd-threaded.wasm'];
const lab = ['__init__', 'browser', 'cutout', 'faces', 'find_print', 'finish', 'frame', 'pipeline', 'weights'];
const packages = ['numpy', 'opencv-python', 'pillow', 'pillow-heif'];
let py, browser, session, ort, gpu = null, trial = null;

const unzip = async (...chunks) => new Uint8Array(await new Response(new Blob(chunks).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());

async function fetchAll() {
  const lock = await (await fetch(base + 'pyodide-lock.json')).json();
  const wheels = [...packages, 'cffi', 'pycparser'].map(k => lock.packages[k].file_name);
  const sizes = await (await fetch(base + 'sizes.json')).json(), names = [...parts, ...wheels];
  const total = names.reduce((n, k) => n + sizes[k], 0), keep = {}; let got = 0, told = 0;
  await Promise.all(names.map(async name => {
    for (let attempt = 1; ; attempt++) {
      let mine = 0;
      try {
        const r = await fetch(base + name); if (!r.ok) throw new Error(`${name}: ${r.status}`);
        const chunks = [], reader = r.body.getReader();
        for (let c; !(c = await reader.read()).done;) {
          mine += c.value.length; got += c.value.length; if (/^(person|face)/.test(name)) chunks.push(c.value);
          if (got - told > 4e5) { told = got; postMessage({ loading: Math.min(got / total, 1), total }); }
        }
        if (mine !== sizes[name]) throw new Error(`${name} arrived incomplete`);
        if (chunks.length) keep[name] = new Uint8Array(await new Blob(chunks).arrayBuffer());
        return;
      } catch (e) { got -= mine; if (attempt === 4) throw e; await new Promise(ok => setTimeout(ok, 1500 * attempt)); }
    }
  }));
  postMessage({ loading: 1, total });
  return keep;
}

async function start(threads) {
  const files = await fetchAll();
  const { loadPyodide } = await import(base + 'pyodide.mjs');
  py = await loadPyodide({ indexURL: base });
  await py.loadPackage(packages, { messageCallback() {} });
  py.FS.writeFile('/face.onnx', files['face.bin']); py.FS.mkdirTree('/app/lab'); py.FS.mkdir('/job');
  await Promise.all(lab.map(async n => py.FS.writeFile(`/app/lab/${n}.py`, await (await fetch(`${base}lab/${n}.py`)).text())));
  py.runPython('import sys; sys.path.insert(0, "/app"); import cv2; cv2.setNumThreads(1)');
  browser = py.pyimport('lab.browser');
  ort = await import(base + 'ort.wasm.min.mjs');
  ort.env.wasm.wasmPaths = base; ort.env.wasm.numThreads = threads; ort.env.logLevel = 'error';
  const model = await unzip(files['person.0'], files['person.1']);       // one gzip file in two parts, to suit hosts with a size limit per file
  session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'], logSeverityLevel: 3 });
  postMessage({ ready: true });
  const phone = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  if (!phone && navigator.gpu && 'Suspending' in WebAssembly) startGpu(model).catch(() => {});
}

/** The graphics chip can be many times faster, but drivers vary. It is only used once it has matched the normal route on a real photo. */
async function startGpu(model) {
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter || adapter.isFallbackAdapter || adapter.info?.isFallbackAdapter) return;
  const alt = await import(base + 'ort.jspi.min.mjs');
  alt.env.wasm.wasmPaths = base; alt.env.wasm.wasmBinary = await unzip(await (await fetch(base + 'gpu.bin')).arrayBuffer()); alt.env.wasm.numThreads = 1; alt.env.logLevel = 'error';
  trial = { ort: alt, session: await alt.InferenceSession.create(model, { executionProviders: ['webgpu'], logSeverityLevel: 3 }) };
}
async function runOn(o, s, data) {
  const out = await s.run({ [s.inputNames[0]]: new o.Tensor('float32', data, [1, 3, 320, 320]) }, [s.outputNames[0]]);
  const t = out[s.outputNames[0]]; return t.getData ? await t.getData() : t.data;
}
async function judge(data, expected, normalTime) {
  const t = trial; trial = null;
  const within = (job, ms) => Promise.race([job, new Promise((_, no) => setTimeout(() => no(new Error('too slow')), ms))]);
  try {
    await within(runOn(t.ort, t.session, data.slice()), 8000);         // the first run also compiles shaders
    const from = performance.now(), got = await within(runOn(t.ort, t.session, data.slice()), normalTime), took = performance.now() - from;
    let worst = 0; for (let i = 0; i < got.length; i++) { const d = Math.abs(got[i] - expected[i]); if (!(d <= worst)) worst = d; }
    if (worst < 0.04 && took < normalTime * 0.7) gpu = t; else await t.session.release();
  } catch { /* stay on the normal route */ }
}

async function infer() {
  const proxy = browser.tensor, view = proxy.getBuffer('f32'), data = view.data.slice(); view.release(); proxy.destroy();
  if (gpu) { try { return await runOn(gpu.ort, gpu.session, data.slice()); } catch { gpu = null; } }
  const from = performance.now(), mask = await runOn(ort, session, data), took = performance.now() - from;
  if (trial) await judge(data, mask, took);
  return mask;
}

/** Phones save in wider colour spaces. The browser converts those properly, so let it; everything else goes in untouched. */
async function source(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 65536)), profile = /ICC_PROFILE|iCCP/.test(head) && !/sRGB|s.R.G.B/s.test(head.slice(head.search(/ICC_PROFILE|iCCP/)));
  if (!profile || typeof OffscreenCanvas === 'undefined') return bytes;
  try {
    const bmp = await createImageBitmap(file), k = Math.min(1, 4000 / Math.max(bmp.width, bmp.height)), c = new OffscreenCanvas(Math.round(bmp.width * k), Math.round(bmp.height * k)), g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
    return new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.97 })).arrayBuffer());
  } catch { return bytes; }                                  // HEIC outside Safari: the engine reads it itself
}

const cacheNames = ['-flat.jpg', '-alpha.png', '.json'];
async function run({ token, file, settings, corners, cache }) {
  const FS = py.FS, take = name => { try { return FS.readFile(`/job/${name}`); } catch { return null; } };
  for (const f of FS.readdir('/job')) if (f[0] !== '.') FS.unlink(`/job/${f}`);
  FS.writeFile('/job/in', cache ? new Uint8Array(1) : await source(file));
  if (cache) for (const n of cacheNames) FS.writeFile(`/job/w${n}`, new Uint8Array(await cache[n].arrayBuffer()));
  browser.begin('/job/in', '/job/out', '/job/w', JSON.stringify(settings), JSON.stringify(corners ?? null));
  let mask, end = null, shownBefore = false;
  for (;;) {
    let r;
    if (mask) { const m = py.toPy(mask); r = browser.step(m); m.destroy(); mask = undefined; } else r = browser.step();
    if (!r) break;
    if (r === 'infer') { mask = await infer(); continue; }
    const step = JSON.parse(r), msg = { token, step };
    if (!shownBefore) { const b = take('w-before.jpg'); if (b) { msg.before = new Blob([b], { type: 'image/jpeg' }); shownBefore = true; } }
    if (step.done || step.review || step.error) { end = msg; if (!step.done) break; } else postMessage(msg);
  }
  end ??= { token, step: { error: 'Processing stopped part-way' } };
  if (end.step.done) {
    end.after = new Blob([take('out')], { type: settings.format === 'png' ? 'image/png' : 'image/jpeg' });
    end.cache = Object.fromEntries(cacheNames.map(n => [n, new Blob([take(`w${n}`)])]));
  }
  postMessage({ ...end, end: true });
}

onmessage = async ({ data }) => {
  try { data.start ? await start(data.start) : await run(data); }
  catch (e) { postMessage(data.start ? { broken: String(e?.message ?? e) } : { token: data.token, end: true, step: { error: String(e?.message ?? e).slice(0, 300) } }); }
};
