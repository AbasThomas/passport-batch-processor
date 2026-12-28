import { H, nameOf, person, W } from './people.js';

const OLD = ['#aeb7b4', '#c0ac92', '#a9a294', '#97a5b3', '#b9a99c'];
const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const BORDER = 30;

/** The print. `wipe` 0 is the tired snapshot with its white border, 1 is the finished photo. */
export function drawPrint(g, o) {
  const { who, wipe, colour, from = colour, recolour = 1 } = o;
  g.setTransform(g.canvas.width / W, 0, 0, g.canvas.height / H, 0, 0);
  const cut = wipe * H;
  if (wipe < 1) {
    g.fillStyle = '#f4f1e8'; g.fillRect(0, 0, W, H);
    g.save(); g.beginPath(); g.rect(BORDER, BORDER, W - 2 * BORDER, H - 2 * BORDER); g.clip();
    const b = g.createRadialGradient(300, 300, 80, 350, 450, 640); b.addColorStop(0, OLD[who % 5]); b.addColorStop(1, '#6f695c'); g.fillStyle = b; g.fillRect(0, 0, W, H);
    g.fillStyle = '#0000001f'; g.save(); g.translate(26, 14); g.filter = 'blur(14px)'; g.beginPath(); g.ellipse(350, 420, 190, 260, 0, 0, 7); g.fill(); g.filter = 'none'; g.restore();
    person(g, who, o);
    // a print that has lived in a file: warm cast, faded blacks, glare, a crease and a stray pen mark
    g.globalCompositeOperation = 'multiply'; g.fillStyle = '#f0d9ae'; g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'screen'; g.fillStyle = '#33291f'; g.fillRect(0, 0, W, H);
    const l = g.createLinearGradient(80, 0, 620, 700); l.addColorStop(.38, '#fff0'); l.addColorStop(.5, '#ffffff38'); l.addColorStop(.62, '#fff0'); g.fillStyle = l; g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'source-over'; g.strokeStyle = '#fff8'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(30, 742); g.quadraticCurveTo(240, 716, 420, 760); g.stroke();
    g.strokeStyle = '#2b3b9acc'; g.lineWidth = 5; g.lineCap = 'round'; g.beginPath(); g.moveTo(560, 96); g.quadraticCurveTo(600, 80, 640, 110); g.stroke();
    g.restore();
  }
  if (wipe > 0) {
    g.save(); g.beginPath(); g.rect(0, 0, W, cut); g.clip();
    g.fillStyle = from; g.fillRect(0, 0, W, H);
    if (recolour < 1 || from !== colour) { g.fillStyle = colour; g.fillRect(0, 0, W, H * recolour); if (recolour < 1) { g.fillStyle = '#0002'; g.fillRect(0, H * recolour, W, 10); } }
    person(g, who, o); g.restore();
    if (wipe < 1) { g.fillStyle = '#ffd53d'; g.fillRect(0, cut - 9, W, 9); }
  }
}

/** Finished prints are drawn once and kept. */
export function finishedPrint(who, colour) { const c = canvas(350, 450); drawPrint(c.getContext('2d'), { who, colour, wipe: 1, look: [0, 0], blink: 0, smile: .5 }); return c; }

const hand = ['12 / 04 / 2011', '30 / 09 / 1998', '07 / 01 / 1995', '18 / 06 / 1984', '25 / 11 / 1961'];
export function drawForm(c, who) {
  const g = c.getContext('2d'), w = 1000, h = 1414; g.setTransform(c.width / w, 0, 0, c.height / h, 0, 0);
  g.fillStyle = '#fbfaf4'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#14211e'; g.font = '800 58px Archivo'; g.fillText('Registration', 70, 150); g.fillText('form', 70, 212);
  g.font = '500 25px Archivo'; g.fillStyle = '#5b6b66'; g.fillText('Sample only. Write clearly in blue ink.', 70, 262);
  // where the photo was: seen once it is pulled away
  g.setLineDash([12, 9]); g.strokeStyle = '#9aaaa4'; g.lineWidth = 3; g.strokeRect(560, 80, 370, 476); g.setLineDash([]);
  g.fillStyle = '#9aaaa4'; g.textAlign = 'center'; g.font = '500 27px Archivo'; g.fillText('Staple one passport', 745, 310); g.fillText('photograph here', 745, 346); g.textAlign = 'left';
  const rows = [['Full name', nameOf(who)], ['Date of birth', hand[who % 5]], ['Address', '14 Palm Close, Port Harcourt'], ['Next of kin', 'Same address'], ['Phone', '0800 000 0000']];
  let y = 660;
  for (const [label, value] of rows) {
    g.fillStyle = '#14211e'; g.font = '600 24px Archivo'; g.fillText(label, 70, y);
    g.strokeStyle = '#14211e'; g.lineWidth = 2; g.beginPath(); g.moveTo(290, y + 8); g.lineTo(930, y + 8); g.stroke();
    g.fillStyle = '#2438b4'; g.font = '62px "Reenie Beanie"'; g.save(); g.translate(306, y + 2); g.rotate(-.008); g.fillText(value, 0, 0); g.restore(); y += 104;
  }
  g.strokeStyle = '#c3cec9'; g.lineWidth = 2; for (let i = 0; i < 3; i++) { g.strokeRect(70, 1180 + i * 52, 26, 26); g.beginPath(); g.moveTo(120, 1202 + i * 52); g.lineTo(560 - i * 70, 1202 + i * 52); g.stroke(); }
  g.strokeStyle = '#2438b4'; g.lineWidth = 5; g.beginPath(); g.moveTo(74, 1192); g.lineTo(84, 1204); g.lineTo(104, 1174); g.stroke();
  g.lineWidth = 4; g.beginPath(); g.moveTo(660, 1300); g.bezierCurveTo(690, 1210, 720, 1330, 750, 1260); g.bezierCurveTo(780, 1210, 780, 1320, 830, 1270); g.bezierCurveTo(850, 1250, 880, 1290, 920, 1250); g.stroke();
}

/** The cutting mat: 1 cm squares, numbered edges, and the diagonal guides every real one has. */
export function drawMat(c, size) {
  const g = c.getContext('2d'), k = c.width / size; g.fillStyle = '#12594e'; g.fillRect(0, 0, c.width, c.height);
  const img = g.getImageData(0, 0, c.width, c.height), d = img.data; let s = 7;
  for (let i = 0; i < d.length; i += 4) { s = (s * 16807) % 2147483647; const n = (s / 2147483647 - .5) * 7; d[i] += n; d[i + 1] += n; d[i + 2] += n; } g.putImageData(img, 0, 0);
  for (let i = 0; i <= size; i++) { g.strokeStyle = i % 5 ? '#ffffff17' : '#ffffff40'; g.lineWidth = i % 5 ? 1.5 : 2.5; g.beginPath(); g.moveTo(i * k, 0); g.lineTo(i * k, c.height); g.moveTo(0, i * k); g.lineTo(c.width, i * k); g.stroke(); }
  g.strokeStyle = '#ffffff2e'; g.lineWidth = 2; for (const a of [30, 45, 60]) { const r = a * Math.PI / 180; g.beginPath(); g.moveTo(c.width * .2, c.height * .8); g.lineTo(c.width * .2 + Math.cos(r) * 2e4, c.height * .8 - Math.sin(r) * 2e4); g.stroke(); }
  g.fillStyle = '#ffffff70'; g.font = `600 ${.62 * k}px Archivo`; for (let i = 5; i < size; i += 5) for (const j of [size * .2, size * .8]) { g.fillText(i, i * k + 6, j * k - 6); g.fillText(i, j * k + 6, i * k - 6); }
}
