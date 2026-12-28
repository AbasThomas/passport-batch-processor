const $ = s => document.querySelector(s);
export const backdrops = [['White', '#ffffff'], ['Light grey', '#e3e6e8'], ['Light blue', '#bcdcf4'], ['Royal blue', '#1c4fa1'], ['Red', '#c8102e']];
const says = { idle: 'Pull the photo off', held: 'Now let go', pulled: 'Got it', working: 'Got it', find: 'Finding the edges', flatten: 'Flattening', cut: 'Trimming', backdrop: 'New backdrop', done: 'Next passport' };

/** Pull something down with a finger or the mouse; a plain click works as well. */
export function pullable(node, max, moved, done) {
  let y0 = null, y = 0;
  node.addEventListener('pointerdown', e => { y0 = e.clientY; y = 0; node.setPointerCapture(e.pointerId); node.classList.add('held'); });
  node.addEventListener('pointermove', e => { if (y0 === null) return; const d = Math.max(-14, e.clientY - y0); y = d > max ? max + (d - max) * .25 : d; moved(y); });
  const end = e => { if (y0 === null) return; const pulled = y > 22; y0 = null; node.classList.remove('held'); moved(0); if (pulled && e.type === 'pointerup') done(); };
  node.addEventListener('pointerup', end); node.addEventListener('pointercancel', end);
}

/** The opening screen: the 3D desk, the hanging backdrops and the tag that follows the photo. */
export class Start {
  constructor(onColour) {
    this.onColour = onColour; this.tag = $('#tag'); this.phase = '';
    this.rolls = backdrops.map(([name, c]) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'pullroll'; b.title = `${name} backdrop`; b.setAttribute('aria-label', `${name} backdrop`); b.style.setProperty('--c', c); b.append(document.createElement('i'));
      const pick = () => this.onColour(c); b.onclick = pick; pullable(b, 130, y => b.style.setProperty('--y', `${y}px`), pick); $('#hang').append(b); return [b, c];
    });
    this.tag.onclick = () => { if (this.phase === 'idle') this.desk?.pull(); else if (this.phase === 'done') this.desk?.next(); };
  }
  colour(c) { this.want = c; for (const [b, v] of this.rolls) b.setAttribute('aria-pressed', v === c); this.desk?.colour(c); }

  async show() {
    this.visible = true; const host = $('#desk');
    if (this.desk) return this.desk.start();
    if (this.loading) return; this.loading = true;
    try {
      await Promise.all(['800 20px Archivo', '500 20px Archivo', '600 20px Archivo', '20px "Reenie Beanie"'].map(f => document.fonts.load(f)));
      const mod = await import('./desk.js'), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
      try { this.desk = mod.createDesk(host, { still, onHint: (x, y) => this.place(x, y), onStep: s => this.say(s) }); this.desk.colour(this.want); if (this.visible) this.desk.start(); }
      catch { host.replaceChildren(); mod.drawStill(host); $('#hang').hidden = true; }                 // no 3D on this device
    } catch { /* the page works without the scenery */ }
    host.classList.add('on');
  }
  hide() { this.visible = false; this.desk?.stop(); }
  say(step) {
    this.phase = step; const t = this.tag, text = says[step]; t.hidden = !text; if (!text) return;
    if (t.textContent !== text) { t.textContent = text; t.classList.add('swap'); requestAnimationFrame(() => requestAnimationFrame(() => t.classList.remove('swap'))); }
    t.classList.toggle('points-right', step === 'idle'); t.classList.toggle('still-working', step !== 'idle' && step !== 'done');
  }
  place(x, y) {
    const t = this.tag, w = t.offsetWidth, low = this.phase !== 'idle', W = innerWidth, left = low ? x - w / 2 : x - w - 10;
    t.style.setProperty('--x', `${Math.max(8, Math.min(W - w - 8, left))}px`); t.style.setProperty('--y', `${Math.min(innerHeight - 56, y + (low ? 18 : -22))}px`);
  }
  lift(on) { this.desk?.lift(on); }
  leave() { return this.visible && this.desk ? this.desk.dive() : null; }
}
