const $ = s => document.querySelector(s);
import { backdrops, pullable } from './start.js';
const sizes = [['35 × 45 mm', 413, 531], ['2 × 2 inch', 600, 600], ['1 × 1 inch', 300, 300]];
const types = [['same', 'As original'], ['jpg', 'JPG'], ['png', 'PNG']];
const hints = { same: 'Every filename stays exactly the same.', jpg: 'Names stay the same. PNG files will end in .jpg.', png: 'Names stay the same. JPG files will end in .png.' };
export const defaults = { background: '#ffffff', width: 413, height: 531, format: 'same', enhance: true, maxKb: 0 };

/** The output settings. Calls onChange with the full set whenever one is changed. */
export class Ticket {
  constructor(onChange) {
    this.form = $('#settings'); this.value = { ...defaults };
    const make = html => { const t = document.createElement('template'); t.innerHTML = html; return t.content.firstElementChild; };
    for (const [name, c] of backdrops) $('#rolls').append(make(`<label class="roll" style="--c:${c}" title="${name}"><input type="radio" name="background" value="${c}" aria-label="${name}"><i></i></label>`));
    $('#rolls').append(make('<label class="roll custom" title="Any colour"><input type="color" name="picked" value="#7fb8a4" aria-label="Any colour"><i></i></label>'));
    for (const r of $('#rolls').querySelectorAll('.roll:not(.custom)')) { const i = r.querySelector('i'), pick = r.querySelector('input'); let base = 50; r.addEventListener('pointerdown', () => { base = i.offsetHeight; }); pullable(r, 36, y => r.style.setProperty('--pull', `${base + y}px`), () => { if (!pick.checked) pick.click(); }); }
    for (const [name, w, h] of sizes) $('#sizes').append(make(`<label class="size" style="--w:${Math.round(w / h * (w > 300 ? 46 : 30))}px;--h:${w > 300 ? 46 : 30}px"><input type="radio" name="size" value="${w}x${h}"><i></i>${name}</label>`));
    $('#sizes').append(make('<label class="size" style="--w:36px;--h:36px"><input type="radio" name="size" value="custom"><i></i>Other</label>'));
    for (const [v, name] of types) $('#types').append(make(`<label><input type="radio" name="format" value="${v}">${name}</label>`));
    this.form.onsubmit = e => e.preventDefault();
    this.form.addEventListener('input', e => {
      if (e.target.type === 'number' && !(e.target.value >= 100 && e.target.value <= 2400)) return;
      this.read(e.target); this.paint(); clearTimeout(this.timer); this.timer = setTimeout(() => onChange(this.value), 450);
    });
    $('#ticketToggle').onclick = e => e.currentTarget.setAttribute('aria-expanded', $('#ticket').classList.toggle('open'));
    this.set(defaults);
  }

  read(from) {
    const f = this.form.elements, v = this.value;
    if (from.name === 'background') v.background = from.value;
    if (from.name === 'picked') { v.background = from.value; for (const r of f.background) r.checked = false; }
    if (from.name === 'size') { this.custom = from.value === 'custom'; if (!this.custom) [v.width, v.height] = from.value.split('x').map(Number); }
    if (from.name === 'width' || from.name === 'height') v[from.name] = Math.round(from.value);
    if (from.name === 'format') v.format = from.value;
    if (from.name === 'maxKb') v.maxKb = Number(from.value);
    if (from.name === 'enhance') v.enhance = from.checked;
    this.value = { ...v };
  }

  set(v) {
    this.value = { ...defaults, ...v }; this.custom = !sizes.some(([, w, h]) => w === v.width && h === v.height);
    this.paint();
  }

  paint() {
    const f = this.form.elements, v = this.value, known = backdrops.find(b => b[1] === v.background);
    for (const r of f.background) r.checked = r.value === v.background;
    if (!known) f.picked.value = v.background;
    const roll = $('.roll.custom'); roll.classList.toggle('on', !known); roll.style.setProperty('--picked', v.background);
    $('#backdropName').textContent = known ? known[0] : v.background;
    for (const r of f.size) r.checked = this.custom ? r.value === 'custom' : r.value === `${v.width}x${v.height}`;
    $('#customSize').hidden = !this.custom;
    for (const k of ['width', 'height']) if (document.activeElement !== f[k]) f[k].value = v[k];
    for (const r of f.format) r.checked = r.value === v.format;
    $('#typeHint').textContent = v.format === 'png' && v.maxKb ? `${hints.png} The size limit only works for JPG.` : hints[v.format];
    f.maxKb.value = String(v.maxKb); f.enhance.checked = v.enhance;
    $('#ticketSummary').textContent = `${known ? known[0] : v.background}, ${sizes.find(([, w, h]) => w === v.width && h === v.height)?.[0] ?? `${v.width} × ${v.height} px`}`;
    document.documentElement.style.setProperty('--ar', `${v.width} / ${v.height}`);
    document.documentElement.style.setProperty('--backdrop', v.background);
  }
}
