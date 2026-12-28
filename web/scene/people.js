// Five invented sitters, drawn with code. 700 x 900 units, the proportions of a 35 x 45 mm print.
// Each is a stack of flat planes with one light from the left, so they read at thumbnail size and up close.
export const W = 700, H = 900;
const P = d => new Path2D(d);

const FACE = P('M228 352C226 246 282 196 350 196s124 50 122 156c-1 84-14 140-50 184-24 30-50 46-72 46s-48-16-72-46c-36-44-49-100-50-184z');
const FACE_SHADE = P('M372 190c70 8 104 66 102 162-1 84-14 140-50 184-24 30-48 45-76 47 36-26 50-54 52-86 1-20 26-34 34-66 9-38 0-62 2-98 2-46-14-104-64-143z');
const NECK = P('M284 500h132v150c14 34 46 44 78 54L350 800 206 704c32-10 64-20 78-54z');
const NECK_SHADE = P('M284 530c26 40 48 56 68 56 24 0 46-20 64-52v116c6 16 16 26 28 34-60-6-128-46-160-112z');
const EAR = P('M232 350c-24-14-38 4-34 34 4 32 18 56 40 52z');
const BUST = 'M34 900c4-116 52-158 132-180l78-24 106 78 106-78 78 24c80 22 128 64 132 180z';

const skins = {
  deep: { base: '#5b3323', shade: '#3f2118', light: '#7b4a33', lip: '#8a3f3c', lipDark: '#54231f' },
  brown: { base: '#85502f', shade: '#5f3520', light: '#a86d47', lip: '#a5524a', lipDark: '#6b2e29' },
  warm: { base: '#a8683d', shade: '#7d4727', light: '#c98a5c', lip: '#b85d50', lipDark: '#7a342c' },
  dark: { base: '#47281d', shade: '#2f1813', light: '#653d2c', lip: '#763634', lipDark: '#431b19' },
};
const HAIR = '#17110f', HAIR_LIT = '#3a2c27';

function fill(g, c, d) { g.fillStyle = c; g.fill(typeof d === 'string' ? P(d) : d); }
function line(g, c, w, d, cap = 'round') { g.strokeStyle = c; g.lineWidth = w; g.lineCap = cap; g.lineJoin = 'round'; g.stroke(typeof d === 'string' ? P(d) : d); }
function within(g, path, f) { g.save(); g.clip(typeof path === 'string' ? P(path) : path); f(); g.restore(); }

function features(g, s, o, who) {
  const { look: [lx, ly], blink } = o, smile = 0.22 + o.smile * 0.78;      // at rest, pleasant rather than stern
  // cheek and forehead planes
  fill(g, s.light, 'M256 300c10-52 42-78 84-82-30 26-46 54-50 92-4 30-34 22-34-10z');
  g.save(); g.globalAlpha = .45; g.translate(0, smile * -6); fill(g, s.light, 'M250 436c14-18 40-18 56-4-6 18-40 26-56 4z'); g.restore();
  // nose
  fill(g, s.shade, 'M352 356c8 30 12 58 32 84 8 12 2 28-14 28-8 8-28 8-36 0 14-4 18-18 18-40z');
  fill(g, s.light, 'M340 360c6 24 2 52-6 72-4 10 2 20 12 20 8 0 12-8 10-20-2-26-6-50-16-72z');
  line(g, s.lipDark, 5, 'M322 458c4 8 14 10 22 6M380 458c-4 8-12 10-20 6');
  // brows
  const lift = smile * -7;
  g.save(); g.translate(0, lift);
  const brow = who.brow ?? 13;
  fill(g, HAIR, `M254 338c14-18 42-${brow + 11} 72-${brow - 1}l-4 14c-26-8-48-4-68 ${brow - 6}z`);
  fill(g, HAIR, `M446 338c-14-18-42-${brow + 11}-72-${brow - 1}l4 14c26-8 48-4 68 ${brow - 6}z`);
  g.restore();
  // eyes
  for (const [cx, dir] of [[294, 1], [406, -1]]) {
    g.save(); g.translate(cx, 378); g.scale(dir, 1);
    const open = Math.max(0.02, 1 - blink) * (1 - smile * 0.22);
    const eye = P(`M-36 6C-22 ${-20 * open} 12 ${-24 * open} 34 ${8}C16 ${20 * open} -20 ${20 * open} -36 6z`);
    if (open > 0.12) {
      fill(g, '#f3e9df', eye);
      within(g, eye, () => {
        const ix = lx * 11 * dir, iy = ly * 6;
        g.fillStyle = '#2a140c'; g.beginPath(); g.arc(ix, iy, 17, 0, 7); g.fill();
        g.fillStyle = '#6a3a1f'; g.beginPath(); g.arc(ix, iy + 2, 12, 0, 7); g.fill();
        g.fillStyle = '#120806'; g.beginPath(); g.arc(ix, iy, 8, 0, 7); g.fill();
        g.fillStyle = '#fff'; g.beginPath(); g.arc(ix - 6 * dir, iy - 6, 4.6, 0, 7); g.fill();
        g.fillStyle = '#0000002e'; g.fillRect(-40, -26, 80, 16);
      });
    }
    line(g, HAIR, 7, `${who.lashes ? 'M-50-3L-37 7' : 'M-37 7'}C-22 ${-20 * open} 12 ${-24 * open} 36 9`);
    line(g, s.shade, 4, 'M-26-22C-8-34 14-32 30-14');
    g.restore();
  }
  // mouth
  const k = smile * 13, w = 44 + smile * 14;
  fill(g, s.lipDark, `M${350 - w} ${512 - k}C${322} 494 338 492 350 499c12-7 28-5 ${w} ${13 - k}-16 10-30 13-${w} 13s-28-3-${w}-13z`);
  fill(g, s.lip, `M${350 - w} ${512 - k}C322 ${512 + k * .3} 336 ${513 + k * .5} 350 ${513 + k * .5}s28-1 ${w} ${-1 - k * 1.5}C${378 + smile * 6} ${540 + k * .3} 364 544 350 544s-${28 + smile * 6}-4-${w}-${32 + k}z`);
  fill(g, '#ffffff30', `M326 ${526 + k * .3}c14 6 34 6 48 0-6 9-40 9-48 0z`);
  if (smile > .4) line(g, s.shade, 4, 'M284 482c-7 9-9 18-6 28M416 482c7 9 9 18 6 28');
}

const people = [
  { // pupil, hair in cornrows gathered into two puffs
    name: 'Adaeze Obi', skin: 'brown', lashes: true, brow: 12,
    back(g) {
      for (const [x, d] of [[196, 1], [504, -1]]) {
        g.fillStyle = HAIR; for (const [a, b, r] of [[0, 0, 74], [-34 * d, -30, 46], [20 * d, -52, 46], [-46 * d, 26, 42], [6 * d, 46, 44]]) { g.beginPath(); g.arc(x + a, 214 + b, r, 0, 7); g.fill(); }
        line(g, HAIR_LIT, 6, `M${x - 40} 190c10-22 26-34 46-36M${x - 24} 230c4-14 14-26 28-32M${x + 14} 250c12-6 20-16 22-28`);
      }
    },
    hair(g) {
      const cap = 'M222 346c-8-108 48-170 128-170s136 62 128 170c-14-48-34-78-56-94-40 16-104 16-144 0-22 16-42 46-56 94z'; fill(g, HAIR, cap);
      within(g, cap, () => { for (let i = -5; i <= 5; i++) line(g, HAIR_LIT, 5, `M${350 + i * 7} 176C${350 + i * 18} 206 ${350 + i * 25} 244 ${350 + i * 30} 352`); });
      for (const x of [262, 438]) { g.fillStyle = '#f2b632'; g.beginPath(); g.arc(x, 214, 15, 0, 7); g.fill(); }
    },
    wear(g) {
      fill(g, '#f7f4ee', BUST); fill(g, '#d5d3d8', 'M456 696l78 24c80 22 128 64 132 180H520c6-90-14-150-64-204z');
      fill(g, '#24458f', 'M150 900c-2-70 10-128 40-184l54-20c-10 64 24 130 106 164 82-34 116-100 106-164l54 20c30 56 42 114 40 184z');
      fill(g, '#1a336d', 'M456 696l54 20c30 56 42 114 40 184H420c40-60 48-130 36-204z');
      fill(g, '#fff', 'M244 676l106 124-66 40c-44-44-66-92-74-146z'); fill(g, '#e2e0e6', 'M456 676L350 800l66 40c44-44 66-92 74-146z');
    },
    extra(g) { g.fillStyle = '#f2b632'; for (const x of [212, 488]) { g.beginPath(); g.arc(x, 438, 8, 0, 7); g.fill(); } },
  },
  { // low fade, white shirt, striped tie
    name: 'Tobi Alade', skin: 'deep', brow: 17,
    hair(g) {
      fill(g, HAIR, 'M224 344c-12-112 38-176 126-176s138 64 126 176c-6-30-14-54-26-72-54-24-146-24-200 0-12 18-20 42-26 72z');
      fill(g, HAIR_LIT, 'M270 200c24-18 52-24 84-22-32 8-56 20-76 40-10 8-16-10-8-18z');
      line(g, HAIR, 3, 'M250 272c54-24 146-24 200 0');
    },
    wear(g) {
      fill(g, '#fbfaf7', BUST); fill(g, '#cfd6e2', 'M456 696l78 24c80 22 128 64 132 180H498c10-86 0-148-42-204z');
      fill(g, '#8e1f2f', 'M322 782h56l12 40 34 78H276l34-78z');
      within(g, 'M322 782h56l12 40 34 78H276l34-78z', () => { for (let i = 0; i < 6; i++) line(g, '#f0c04a', 9, `M260 ${850 + i * 34}l180-90`, 'butt'); });
      fill(g, '#fff', 'M240 672l110 114-84 62c-34-46-50-94-54-150z'); fill(g, '#dfe4ec', 'M460 672L350 786l84 62c34-46 50-94 54-150z');
      fill(g, '#a52a3b', 'M314 772c22-10 50-10 72 0l-14 52h-44z'); line(g, '#f0c04a', 8, 'M326 812l48-26', 'butt');
    },
  },
  { // teal hijab
    name: 'Halima Bello', skin: 'warm', lashes: true, brow: 11, covered: true,
    back(g) { fill(g, '#0d5c63', 'M350 96c-124 0-186 92-186 226 0 140 6 260-34 420h440c-40-160-34-280-34-420 0-134-62-226-186-226z'); },
    hair() {},
    wear(g) {
      fill(g, '#d98a2b', BUST);
      fill(g, '#12777f', 'M168 520c30 130 110 170 182 170s152-40 182-170c22 120 52 180 104 240-90 80-190 104-286 104S154 840 64 760c52-60 82-120 104-240z');
      line(g, '#0d5c63', 8, 'M190 640c60 80 130 104 220 96M150 712c70 74 180 100 300 72M250 690c60 34 130 34 200-6');
    },
    front(g) {
      const veil = new Path2D('M350 92c-128 0-192 96-190 232 2 160 60 316 190 330 130-14 188-170 190-330 2-136-62-232-190-232z'); veil.addPath(P('M350 226c-74 0-112 54-112 134 0 92 44 214 112 214s112-122 112-214c0-80-38-134-112-134z'));
      g.fillStyle = '#12777f'; g.fill(veil, 'evenodd');
      fill(g, '#0d5c63', 'M462 330c6 118-38 236-112 246v78c130-14 188-170 190-330 2-96-30-172-94-210 44 62 14 132 16 216z');
      fill(g, '#2a98a0', 'M196 300c4-88 50-152 124-170-48 42-76 92-82 160-2 26-42 34-42 10z');
      line(g, '#0a4b51', 5, 'M238 360c0-80 38-134 112-134s112 54 112 134');
    },
  },
  { // man with fila cap, short beard, embroidered agbada
    name: 'Kunle Ajayi', skin: 'dark', brow: 18,
    beard(g) {
      const b = P('M232 420c10 70 26 104 56 134 22 24 42 34 62 34s40-10 62-34c30-30 46-64 56-134-16 34-32 58-54 66-36-14-92-14-128 0-22-8-38-32-54-66z'); fill(g, HAIR, b);
      line(g, HAIR_LIT, 4, 'M262 500c8 18 18 32 30 42M300 552c14 14 30 20 46 22');
      fill(g, HAIR, 'M300 492c14-12 36-14 50-6 14-8 36-6 50 6-16-2-34 0-50 2-16-2-34-4-50-2z');
    },
    hair(g) {
      fill(g, HAIR, 'M224 350c-6-40 0-80 12-104h228c12 24 18 64 12 104-6-26-12-44-20-58H244c-8 14-14 32-20 58z');
      fill(g, '#7a2c4c', 'M214 268c-6-104 40-176 160-172 78 4 134 46 128 108-2 28-10 48-16 64-80-26-192-26-272 0z');
      fill(g, '#5a1d37', 'M386 96c72 6 122 48 116 108-2 28-10 48-16 64-22-7-48-12-74-15 30-52 24-112-26-157z');
      line(g, '#e6b04b', 7, 'M218 238c84-24 190-24 272 0M222 216c84-22 186-22 270 0');
      for (let i = 0; i < 7; i++) line(g, '#e6b04b', 5, `M${246 + i * 34} ${196 - Math.sin(i / 6 * 3.1) * 8}l10-12 10 12-10 12z`);
    },
    wear(g) {
      fill(g, '#ece6da', BUST); fill(g, '#cbc2b1', 'M456 696l78 24c80 22 128 64 132 180H480c14-90 8-150-24-204z');
      line(g, '#7a2c4c', 9, 'M250 690c12 66 44 112 100 128 56-16 88-62 100-128'); line(g, '#e6b04b', 6, 'M232 698c14 80 52 130 118 148 66-18 104-68 118-148');
      for (const d of [1, -1]) { g.save(); g.translate(350, 0); g.scale(d, 1); line(g, '#7a2c4c', 7, 'M112 742c60 6 84 40 70 74s-64 28-62-6 40-26 38-4'); line(g, '#e6b04b', 5, 'M96 804c10 40 40 62 84 70M100 850c14 20 30 34 52 46'); g.restore(); }
    },
  },
  { // gele headwrap, round glasses, coral beads
    name: 'Ekaette Udo', skin: 'brown', lashes: true, brow: 11,
    back(g) { fill(g, '#b3391f', 'M128 232C84 120 176 60 262 74c60-66 176-70 232 6 92-8 132 82 84 162-24 40-68 66-112 68H234c-46 0-88-34-106-78z'); },
    hair(g) {
      fill(g, '#e2582b', 'M216 330c-60-26-92-78-68-126 40 20 92 24 140 6 50-20 100-66 178-74 60-4 110 40 98 104-10 48-44 78-86 90-20-54-66-84-130-84-62 0-112 28-132 84z');
      fill(g, '#f39a3d', 'M148 204c-14-54 26-104 92-108 50-2 86 20 92 60-50 44-120 68-184 48z');
      fill(g, '#b3391f', 'M340 178c44-30 88-44 138-38 52 8 86 44 82 92-40-44-110-70-220-54z');
      line(g, '#ffd58a', 5, 'M172 188c40 10 86 6 130-20M190 150c34 8 72 4 108-14M390 170c50-10 100 4 142 36M230 300c14-30 40-52 74-62');
    },
    wear(g) {
      fill(g, '#2f7d4f', BUST); fill(g, '#205a38', 'M456 696l78 24c80 22 128 64 132 180H470c20-90 14-150-14-204z');
      g.fillStyle = '#ffd58a'; for (const [x, y] of [[96, 850], [170, 800], [232, 866], [470, 866], [534, 800], [606, 850], [150, 884], [560, 884]]) for (let i = 0; i < 5; i++) { g.save(); g.translate(x, y); g.rotate(i * 1.257); g.beginPath(); g.ellipse(0, -11, 6, 10, 0, 0, 7); g.fill(); g.restore(); }
      fill(g, skins.brown.base, 'M250 692c14 62 46 92 100 92s86-30 100-92l-48-30H298z'); fill(g, skins.brown.shade, 'M404 662l46 30c-14 62-46 92-100 92 40-28 58-68 54-122z');
      for (let r = 0; r < 2; r++) for (let i = 0; i < 13; i++) { const a = Math.PI * (0.08 + i / 12 * 0.84); g.fillStyle = i % 3 ? '#e4452f' : '#ff7a55'; g.beginPath(); g.arc(350 - Math.cos(a) * (84 + r * 22), 672 + Math.sin(a) * (62 + r * 26), 10, 0, 7); g.fill(); }
    },
    extra(g) {
      for (const x of [206, 494]) { g.fillStyle = '#e4452f'; g.beginPath(); g.arc(x, 446, 14, 0, 7); g.fill(); g.fillStyle = '#ffd58a'; g.beginPath(); g.arc(x, 474, 10, 0, 7); g.fill(); }
      g.fillStyle = '#ffffff1f'; for (const x of [292, 408]) { g.beginPath(); g.arc(x, 380, 52, 0, 7); g.fill(); }
      line(g, '#1d1a1a', 8, 'M344 380a52 52 0 1 1-104 0 52 52 0 1 1 104 0zM460 380a52 52 0 1 1-104 0 52 52 0 1 1 104 0zM240 372l-20-6M460 372l20-6');
    },
  },
];
export const count = people.length;
export const nameOf = i => people[i % count].name;

/** Draw a sitter without any backdrop. */
export function person(g, i, o) {
  const who = people[i % count], s = skins[who.skin];
  const DROP = 46;                                                     // sits the head down on the shoulders
  g.save(); g.translate(0, DROP); who.back?.(g); g.restore();
  fill(g, s.base, NECK); fill(g, s.shade, NECK_SHADE);
  who.wear(g);
  g.save(); g.translate(0, DROP);
  if (!who.covered) { fill(g, s.base, EAR); g.save(); g.translate(700, 0); g.scale(-1, 1); fill(g, s.shade, EAR); g.restore(); }
  fill(g, s.base, FACE); fill(g, s.shade, FACE_SHADE);
  who.beard?.(g);
  features(g, s, o, who);
  who.hair(g); who.front?.(g); who.extra?.(g);
  g.restore();
}
