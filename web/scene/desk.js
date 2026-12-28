import {
  AmbientLight, BackSide, BoxGeometry, BufferAttribute, CanvasTexture, CapsuleGeometry, CatmullRomCurve3, CylinderGeometry, DirectionalLight, DoubleSide, FrontSide,
  Group, HemisphereLight, Mesh, MeshLambertMaterial, MeshStandardMaterial, PCFShadowMap, PerspectiveCamera, Plane, PlaneGeometry, Raycaster, Scene, SRGBColorSpace, TorusGeometry, TubeGeometry, Vector2, Vector3, WebGLRenderer,
} from 'three';
import { count, nameOf } from './people.js';
import { drawForm, drawMat, drawPrint, finishedPrint } from './paper.js';

const PW = 8.4, PH = 10.8, FW = 21, FH = 29.7;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t;
const ease = { out: t => 1 - (1 - t) ** 3, inOut: t => t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2, back: t => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2, line: t => t };

/** A sheet of paper that can bend. */
class Sheet extends Group {
  constructor(w, h, map, nx = 18, ny = 24) {
    super(); this.w = w; this.h = h; const g = this.geo = new PlaneGeometry(w, h, nx, ny); this.flat = g.attributes.position.array.slice();
    const front = new Mesh(g, new MeshLambertMaterial({ map, side: FrontSide })), back = new Mesh(g, new MeshLambertMaterial({ color: '#f1eee6', side: BackSide }));
    front.castShadow = front.receiveShadow = true; this.front = front; this.add(front, back); this.bendX = this.bendY = this.lift = 0;
  }
  /** bendX/bendY curl the sheet along each axis; lift raises the corners, like paper that has been stapled for a year. */
  shape() {
    const p = this.geo.attributes.position, a = p.array, f = this.flat, key = `${this.bendX.toFixed(3)}|${this.bendY.toFixed(3)}|${this.lift.toFixed(3)}`; if (key === this.key) return; this.key = key;
    for (let i = 0; i < a.length; i += 3) { const u = f[i] / this.w * 2, v = f[i + 1] / this.h * 2; a[i + 2] = this.bendX * u * u + this.bendY * v * v + this.lift * Math.max(0, u * v) ** 2 * 1.6 + this.lift * .5 * Math.max(0, -u * v) ** 3; }
    p.needsUpdate = true; this.geo.computeVertexNormals();
  }
}

export function createDesk(host, { onHint, onStep, still }) {
  const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
  renderer.outputColorSpace = SRGBColorSpace; renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFShadowMap;
  const el = renderer.domElement; host.append(el);
  const scene = new Scene(), camera = new PerspectiveCamera(30, 1, 1, 300);
  scene.add(new HemisphereLight('#ffffff', '#a9c9bf', 1.2), new AmbientLight('#fff', .42));
  const sun = new DirectionalLight('#fffaf0', 2.25); sun.position.set(-24, 24, 34); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 5; sun.shadow.bias = -.0006; sun.shadow.normalBias = .04;
  Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 1, far: 110 }); scene.add(sun);
  const max = renderer.capabilities.getMaxAnisotropy(), tex = c => { const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = Math.min(8, max); return t; };
  const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

  const MAT = 100, matC = canvas(2048, 2048); drawMat(matC, MAT);
  const mat = new Mesh(new PlaneGeometry(MAT, MAT), new MeshLambertMaterial({ map: tex(matC) })); mat.receiveShadow = true; scene.add(mat);

  const formC = canvas(1000, 1414), formT = tex(formC), form = new Sheet(FW, FH, formT, 14, 20); scene.add(form);
  const printC = canvas(700, 900), printG = printC.getContext('2d'), printT = tex(printC), print = new Sheet(PW, PH, printT); scene.add(print);

  const steel = new MeshStandardMaterial({ color: '#dfe6e8', metalness: .55, roughness: .3 }), yellow = new MeshStandardMaterial({ color: '#ffd021', roughness: .45 }), dark = new MeshStandardMaterial({ color: '#1b2f2a', roughness: .6 });
  const staple = new Mesh(new TubeGeometry(new CatmullRomCurve3([[-.75, 0, -.12], [-.75, 0, .13], [-.6, 0, .17], [.6, 0, .17], [.75, 0, .13], [.75, 0, -.12]].map(p => new Vector3(...p)), false, 'catmullrom', .05), 30, .055, 6), steel);
  staple.castShadow = true; scene.add(staple);

  // rotary cutter: a steel wheel on a yellow grip
  const cutter = new Group(), wheel = new Group(), disc = new Mesh(new CylinderGeometry(1.5, 1.5, .1, 48), steel), hub = new Mesh(new CylinderGeometry(.42, .42, .42, 24), dark), guard = new Mesh(new TorusGeometry(1.06, .16, 10, 40, 4.1), dark);
  disc.rotation.x = hub.rotation.x = Math.PI / 2; const notch = new Mesh(new BoxGeometry(.18, 1, .14), dark); notch.position.y = .8; wheel.add(disc, hub, notch); guard.rotation.z = .2;
  const grip = new Mesh(new CapsuleGeometry(.78, 6, 8, 20), yellow), pad = new Mesh(new CapsuleGeometry(.5, 3.2, 6, 16), dark); grip.position.set(-3.6, 3, .15); grip.rotation.z = .88; pad.position.set(-3.9, 3.6, .55); pad.rotation.z = .88;
  cutter.add(wheel, guard, grip, pad); cutter.traverse(o => { o.castShadow = true; }); cutter.rotation.x = Math.PI / 2; const cutterRig = new Group(); cutterRig.add(cutter); cutterRig.visible = false; scene.add(cutterRig);

  const pen = new Group(), ink = new MeshStandardMaterial({ color: '#2438b4', roughness: .35 }), barrel = new Mesh(new CylinderGeometry(.42, .42, 12, 20), new MeshStandardMaterial({ color: '#eef3f6', roughness: .25 })), cap = new Mesh(new CylinderGeometry(.5, .5, 4, 20), ink), tip = new Mesh(new CylinderGeometry(.42, .1, 1.3, 20), ink), clip = new Mesh(new BoxGeometry(.2, 3, .18), ink);
  cap.position.y = 6.4; tip.position.y = -6.6; clip.position.set(0, 6.2, .58); pen.add(barrel, cap, tip, clip); pen.traverse(o => { o.castShadow = true; }); scene.add(pen);

  const marks = [0, 1, 2, 3].map(() => { const g = new Group(), a = new Mesh(new BoxGeometry(1.9, .22, .08), yellow), b = new Mesh(new BoxGeometry(.22, 1.9, .08), yellow); a.position.x = .84; b.position.y = -.84; g.add(a, b); g.visible = false; scene.add(g); return g; });
  const strips = [0, 1, 2, 3].map(i => { const m = new Mesh(new PlaneGeometry(i % 2 ? .36 : PW, i % 2 ? PH : .36), new MeshStandardMaterial({ color: '#f4f1e8', roughness: .8, side: DoubleSide })); m.castShadow = true; m.visible = false; scene.add(m); return m; });
  const kept = [];

  // ---- state
  let who = 0, colour = '#ffffff', from = colour, recolour = 1, wipe = 0, smile = 0, blink = 0, look = [0, 0], phase = 'idle', running = false, dirty = 3, painted = '', touched = false, idleAt = performance.now() + 2600, lifted = 0, wantLift = 0, run = 0;
  const tweens = new Set(), pointer = new Vector2(9, 9), aim = new Vector3(), drag = { on: false, to: new Vector3(), vel: new Vector3(), grab: new Vector3() }, view = { x: 0, y: 0, tx: 0, ty: 0, dive: 0 };
  const layout = { narrow: false, form: [2.6, 1.2, -.12], spot: [0, .2], keep: [0, 0], dist: 70 };
  const tween = (ms, f, e = ease.out, delay = 0) => new Promise(ok => { const mine = run; if (still) { f(1); return ok(); } tweens.add({ from: performance.now() + delay, ms, f, e, ok, live: () => mine === run }); });
  const wait = ms => tween(ms, () => {}, ease.line);
  const paint = () => {
    const key = [who, colour, from, recolour.toFixed(2), wipe.toFixed(3), smile.toFixed(2), blink.toFixed(2), look[0].toFixed(2), look[1].toFixed(2)].join();
    if (key === painted) return; painted = key; drawPrint(printG, { who, colour, from, recolour, wipe, smile, blink, look }); printT.needsUpdate = true; dirty = 2;
  };
  const homeOf = () => { const [fx, fy, fr] = layout.form, x = (745 / 1000 - .5) * FW, y = (.5 - 318 / 1414) * FH, r = fr + .07; return { x: fx + x * Math.cos(fr) - y * Math.sin(fr), y: fy + x * Math.sin(fr) + y * Math.cos(fr), r }; };
  const placeStaple = () => { const p = homeOf(); staple.position.set(p.x - Math.sin(p.r) * (PH / 2 - .75) - .3, p.y + Math.cos(p.r) * (PH / 2 - .75), 1.02); staple.rotation.set(0, 0, p.r + .35); staple.visible = true; staple.scale.setScalar(1); };

  function deal(slide = true) {
    phase = 'arriving'; wipe = 0; smile = 0; from = colour; recolour = 1; print.scale.setScalar(1); print.visible = true;
    drawForm(formC, who); formT.needsUpdate = true; form.bendX = .22; form.bendY = .1; form.lift = .16; print.bendX = .22; print.bendY = -.12; print.lift = .55;
    const h = homeOf(), [fx, fy, fr] = layout.form, off = slide ? 46 : 0;
    const put = t => { const d = off * (1 - t); form.position.set(fx + d, fy + d * .25, .12); form.rotation.z = fr - d * .012; print.position.set(h.x + d, h.y + d * .25, .75); print.rotation.set(0, 0, h.r - d * .012); placeStaple(); staple.position.x += d; staple.position.y += d * .25; };
    put(slide ? 0 : 1); return tween(slide ? 900 : 1, put, ease.out).then(() => { phase = 'idle'; idleAt = performance.now() + (touched ? 14000 : 2600); onStep('idle', nameOf(who)); });
  }

  function popStaple() {
    const s = staple.position.clone(), a = 2 + Math.random() * 2; tween(720, t => { staple.position.set(s.x + a * 2.4 * t, s.y + a * t, s.z + 12 * t * (1 - t) * 2.2); staple.rotation.set(t * 9, t * 7, t * 4); staple.scale.setScalar(1 - t * t * .6); if (t === 1) staple.visible = false; }, ease.line);
  }

  /** Everything after the photo leaves the form: settle, find the corners, square up, trim, change the backdrop. */
  async function finishIt() {
    const mine = run, ok = () => mine === run; phase = 'working'; onStep('working');
    const [sx, sy] = layout.spot, K = layout.big, s = { x: print.position.x, y: print.position.y, z: print.position.z, r: print.rotation.z, rx: print.rotation.x, ry: print.rotation.y, bx: print.bendX, by: print.bendY, l: print.lift };
    const f = { x: form.position.x, y: form.position.y, r: form.rotation.z };
    tween(1000, t => { form.position.x = f.x + 44 * t; form.position.y = f.y + 16 * t; form.rotation.z = f.r - .5 * t; }, ease.inOut);
    await tween(700, t => { print.position.set(mix(s.x, sx, t), mix(s.y, sy, t), mix(s.z, .5, t) + Math.sin(t * Math.PI) * 3); print.rotation.set(mix(s.rx, 0, t), mix(s.ry, 0, t), mix(s.r, .16, t)); print.scale.setScalar(mix(1, K, t)); print.bendX = mix(s.bx, .3, t); print.bendY = mix(s.by, .1, t); print.lift = mix(s.l, .6, t); }, ease.inOut);
    if (!ok()) return;
    const corner = (i, spread, r) => { const x = (i === 0 || i === 3 ? -1 : 1) * (PW / 2 * K + spread), y = (i < 2 ? 1 : -1) * (PH / 2 * K + spread); return [sx + x * Math.cos(r) - y * Math.sin(r), sy + x * Math.sin(r) + y * Math.cos(r)]; };
    const setMarks = (spread, r) => marks.forEach((m, i) => { const [x, y] = corner(i, spread, r); m.position.set(x, y, 1.1); m.rotation.z = r - i * Math.PI / 2; m.visible = true; });
    onStep('find'); await tween(520, t => setMarks(mix(5, .45, t), mix(-.2, .16, t)), ease.back); await wait(160); if (!ok()) return;
    onStep('flatten'); await tween(520, t => { const r = mix(.16, 0, t); print.rotation.z = r; print.bendX = mix(.3, 0, t); print.bendY = mix(.1, 0, t); print.lift = mix(.6, 0, t); print.position.z = mix(.5, .14, t); setMarks(.45, r); }, ease.back); if (!ok()) return;
    marks.forEach(m => { m.visible = false; });
    onStep('cut'); cutterRig.visible = true; const w = PW * K / 2 - .16 * K, h = PH * K / 2 - .16 * K, path = [[-w, h], [w, h], [w, -h], [-w, -h], [-w, h]];
    for (let i = 0; i < 4; i++) {
      const [a, b] = [path[i], path[i + 1]], ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      await tween(300, t => { cutterRig.position.set(sx + mix(a[0], b[0], t), sy + mix(a[1], b[1], t), 1.5); cutterRig.rotation.z = ang; wheel.rotation.z -= .42; }, ease.inOut); if (!ok()) return;
      const m = strips[i]; m.visible = true; m.scale.set(K, K, 1); m.position.set(sx + (i === 1 ? w : i === 3 ? -w : 0), sy + (i === 0 ? h : i === 2 ? -h : 0), .3); m.rotation.set(0, 0, 0); m.material.opacity = 1; m.material.transparent = true;
      const p = m.position.clone(), dx = i === 1 ? 1 : i === 3 ? -1 : 0, dy = i === 0 ? 1 : i === 2 ? -1 : 0; tween(900, t => { m.position.set(p.x + dx * 3.4 * t, p.y + dy * 3.4 * t, .3 + Math.sin(t * 3.14) * 1.5); m.rotation.set(dy * t * 1.4, dx * t * 1.4, t * .25); m.material.opacity = 1 - t ** 3; if (t === 1) m.visible = false; });
    }
    const c = cutterRig.position.clone(); tween(520, t => { cutterRig.position.set(c.x - 26 * t, c.y + 10 * t, 1.5 + 12 * t); if (t === 1) cutterRig.visible = false; }, ease.inOut);
    onStep('backdrop'); from = colour; await tween(850, t => { wipe = t; look = [0, 0]; }, ease.inOut); if (!ok()) return;
    phase = 'done'; onStep('done', nameOf(who)); tween(420, t => { smile = t; print.position.z = .14 + Math.sin(t * Math.PI) * 2.2; }, ease.out); idleAt = performance.now() + (touched ? 9000 : 3800);
  }

  /** The finished photo joins the row and the next form arrives. */
  async function next() {
    if (phase !== 'done') return; phase = 'leaving'; onStep('leaving');
    const t0 = tex(finishedPrint(who, colour)), card = new Sheet(PW * .95, PH * .95, t0, 2, 2); card.position.copy(print.position); card.scale.copy(print.scale); scene.add(card); print.visible = false; kept.push(card);
    if (kept.length > layout.max) { const old = kept.shift(); tween(500, t => { old.position.y -= t * 2; old.position.z = .1; if (t === 1) { scene.remove(old); old.front.material.map.dispose(); old.geo.dispose(); } }, ease.line); }
    kept.forEach((k, i) => { const p = k.position.clone(), s = k.scale.x, r = k.rotation.z, [kx, ky, gap, ks] = layout.keep, tx = kx + (i - (kept.length - 1)) * gap, tr = ((i * 53) % 7 - 3) * .02; tween(720, t => { k.position.set(mix(p.x, tx, t), mix(p.y, ky, t), mix(p.z, 1.05, t) + i * .05 + (i === kept.length - 1 ? Math.sin(t * Math.PI) * 6 : 0)); k.scale.setScalar(mix(s, ks, t)); k.rotation.z = mix(r, tr, t); }, ease.inOut); });
    who = (who + 1) % count; await deal();
  }

  /** Do the pulling for someone who pressed the button instead of dragging. */
  async function pull() {
    if (phase !== 'idle') return; phase = 'pulled'; onStep('pulled'); popStaple(); const p = print.position.clone();
    await tween(520, t => { print.position.set(p.x - 3 * t, p.y - 1.5 * t, .75 + 7 * t); print.rotation.x = -.35 * t; print.rotation.y = .3 * t; print.bendY = mix(-.12, 1.3, Math.sin(t * 3.14)); }); if (phase === 'pulled') finishIt();
  }

  // ---- pointer
  const ray = new Raycaster(), plane = new Plane(new Vector3(0, 0, 1), -5), hit = new Vector3();
  const at = e => { const b = el.getBoundingClientRect(); pointer.set((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2); ray.setFromCamera(pointer, camera); };
  const over = () => print.visible && ray.intersectObject(print.front).length > 0;
  el.addEventListener('pointermove', e => {
    at(e); view.tx = pointer.x; view.ty = pointer.y; dirty = 2;
    if (drag.on) { if (ray.ray.intersectPlane(plane, hit)) drag.to.copy(hit).add(drag.grab); return; }
    el.style.cursor = over() && (phase === 'idle' || phase === 'done') ? (phase === 'idle' ? 'grab' : 'pointer') : '';
  });
  el.addEventListener('pointerdown', e => {
    at(e); if (!over()) return; touched = true;
    if (phase === 'done') return next();
    if (phase !== 'idle') return;
    phase = 'held'; onStep('held'); drag.on = true; drag.moved = 0; el.setPointerCapture(e.pointerId); el.style.cursor = 'grabbing'; popStaple();
    ray.ray.intersectPlane(plane, hit); drag.grab.copy(print.position).sub(hit).multiplyScalar(.6).setZ(0); drag.to.copy(hit).add(drag.grab);
  });
  const release = () => { if (!drag.on) return; drag.on = false; el.style.cursor = ''; finishIt(); };
  el.addEventListener('pointerup', release); el.addEventListener('pointercancel', release);
  el.addEventListener('touchstart', e => { const t = e.touches[0]; at(t); if (over() && (phase === 'idle' || phase === 'held')) e.preventDefault(); }, { passive: false });

  // ---- frame
  function size() {
    const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return; renderer.setPixelRatio(Math.min(devicePixelRatio, w < 700 ? 2 : 1.75)); renderer.setSize(w, h, false); camera.aspect = w / h;
    const n = layout.narrow = w < 900; const box = n ? { w, h: h * .58, cx: .5, cy: .34 } : { w: w * .56, h: h * .94, cx: .71, cy: .5 };
    layout.form = n ? [0, -4.4, -.1] : [.8, .2, -.12]; layout.big = n ? 1.5 : 1.75; layout.spot = n ? [0, .4] : [.4, 2.6]; layout.max = n ? 4 : 5; layout.keep = n ? [8.4, -11.4, 5, .5] : [9.6, -12.4, 5.1, .54];
    const need = n ? Math.max(25 / box.h, 27 / box.w * 1) : Math.max(33 / box.h, 30 / box.w); layout.dist = need * h / 2 / Math.tan(15 * Math.PI / 180);
    camera.setViewOffset(w, h, (.5 - box.cx) * w, (.5 - box.cy) * h, w, h); camera.updateProjectionMatrix();
    pen.position.set(n ? -10.5 : -12.6, n ? 3 : 4, .5); pen.rotation.z = .5; pen.visible = !n;
    if (phase === 'idle') { const p = homeOf(); form.position.set(layout.form[0], layout.form[1], .12); form.rotation.z = layout.form[2]; print.position.set(p.x, p.y, .75); print.rotation.set(0, 0, p.r); placeStaple(); }
    dirty = 3;
  }
  const v = new Vector3();
  function step(now) {
    if (!running) return; requestAnimationFrame(step);
    for (const t of tweens) { if (now < t.from) continue; if (!t.live()) { tweens.delete(t); t.ok(); continue; } const p = Math.min(1, (now - t.from) / t.ms); t.f(p === 1 ? 1 : t.e(p)); dirty = 2; if (p === 1) { tweens.delete(t); t.ok(); } }
    if (drag.on) {
      const px = print.position.x, py = print.position.y; print.position.lerp(v.set(drag.to.x, drag.to.y, 5.4), .2); const vx = print.position.x - px, vy = print.position.y - py;
      print.rotation.y = mix(print.rotation.y, clamp(vx * .5, -.7, .7), .16); print.rotation.x = mix(print.rotation.x, clamp(-vy * .5, -.7, .7), .16); print.rotation.z = mix(print.rotation.z, clamp(-vx * .12, -.3, .3), .1);
      print.bendX = mix(print.bendX, .35 + Math.abs(vx) * 1.7, .2); print.bendY = mix(print.bendY, .3 + Math.abs(vy) * 1.7, .2); dirty = 2;
    }
    if (Math.abs(view.tx - view.x) + Math.abs(view.ty - view.y) > .002) { view.x = mix(view.x, view.tx, .07); view.y = mix(view.y, view.ty, .07); dirty = 2; }
    if (Math.abs(wantLift - lifted) > .005) { lifted = mix(lifted, wantLift, .14); dirty = 2; if (phase === 'idle') { form.position.z = .12 + lifted * 3; form.bendX = .25 + lifted * 1.1; const p = homeOf(); print.position.z = .75 + lifted * 5; print.position.y = p.y + lifted * 1.2; staple.position.z = 1.02 + lifted * 5; } }
    if (phase === 'done' && !still) { print.rotation.y = mix(print.rotation.y, view.x * .16, .1); print.rotation.x = mix(print.rotation.x, -view.y * .14, .1); print.position.z = Math.max(print.position.z, .14 + Math.abs(view.x) * .9 + Math.abs(view.y) * .8); }
    if (!still && now % 4300 < 190) blink = Math.sin((now % 4300) / 190 * Math.PI); else blink = 0;
    if (phase === 'working' && wipe === 0) look = [mix(look[0], 0, .1), mix(look[1], 0, .1)];
    else if (Math.abs(pointer.x) <= 1.2) { ray.setFromCamera(pointer, camera); if (ray.ray.intersectPlane(plane, aim)) { const dx = clamp((aim.x - print.position.x) / 12, -1, 1), dy = clamp((print.position.y + 1.5 - aim.y) / 12, -1, 1); look = [mix(look[0], dx, .16), mix(look[1], dy, .16)]; } }
    if (!still && !document.hidden && now > idleAt) { if (phase === 'idle' && !touched) pull(); else if (phase === 'done') next(); }
    paint();
    if (dirty > 0) {
      dirty--; const D = layout.dist * (1 - view.dive * .45), a = .3 + view.y * -.035; camera.position.set(view.x * 2.6, -Math.sin(a) * D, Math.cos(a) * D); camera.lookAt(view.x * .4, 0, 0); form.shape(); print.shape(); kept.forEach(k => k.shape()); renderer.render(scene, camera);
      const w = host.clientWidth, h = host.clientHeight; print.updateMatrixWorld(); v.set(phase === 'idle' ? -PW / 2 : 0, phase === 'idle' ? -PH * .12 : -PH / 2, 0).applyMatrix4(print.matrixWorld).project(camera); onHint((v.x + 1) / 2 * w, (1 - v.y) / 2 * h);
    }
  }
  const watch = new ResizeObserver(size); watch.observe(host); size(); deal(false);
  return {
    start() { if (!running) { running = true; dirty = 3; view.dive = 0; requestAnimationFrame(step); } },
    stop() { running = false; },
    pull: () => { touched = true; return pull(); }, next: () => { touched = true; return next(); },
    colour(c) { if (c === colour) return; from = colour; colour = c; recolour = 0; if (wipe < 1 && phase !== 'done') { recolour = 1; from = c; return; } idleAt = performance.now() + 9000; tween(480, t => { recolour = t; if (t === 1) from = colour; }, ease.inOut); },
    lift(on) { wantLift = on ? 1 : 0; dirty = 2; },
    dive: () => tween(420, t => { view.dive = t; }, ease.inOut),
    get phase() { return phase; }, canvas: el,
  };
}

/** Without 3D: the same form and photo, laid flat. */
export function drawStill(host) {
  const box = document.createElement('div'); box.className = 'still'; const f = Object.assign(document.createElement('canvas'), { width: 700, height: 990 }), p = finishedPrint(0, '#ffffff');
  drawForm(f, 0); p.className = 'still-print'; box.append(f, p); host.append(box);
}
