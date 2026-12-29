/* PlauderWerk: Hintergründe als gezeichnete SVG-Bilder, 390 x 844, flache Farben, kein Netz nötig */
'use strict';
const BG = (() => {
const W = 390, H = 844;
const rnd = s => () => (s = (s * 16807) % 2147483647) / 2147483647;
const wrap = (bg, x) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMax slice"><rect width="${W}" height="${H}" fill="${bg}"/>${x}</svg>`;
const hill = (y, a, f, p, c) => { let d = `M0 ${H}V${y}`; for (let x = 0; x <= W; x += 10) d += `L${x} ${(y + Math.sin(x / f + p) * a + Math.sin(x / f * 2.3 + p * 2) * a * .3).toFixed(1)}`; return `<path fill="${c}" d="${d}V${H}Z"/>`; };
const stars = (n, seed, c, maxY) => { const r = rnd(seed); let s = ''; for (let i = 0; i < n; i++) s += `<circle cx="${(r() * W).toFixed(1)}" cy="${(r() * maxY).toFixed(1)}" r="${(.5 + r() * r() * 1.5).toFixed(2)}" fill="${c}" opacity="${(.3 + r() * .6).toFixed(2)}"/>`; return s; };

function nacht(dy = 0) { /* dy: auf der Startseite steht das Sternbild tiefer, frei von Text */
  const P = [[16, 44], [48, 16], [80, 44], [80, 76], [44, 76], [30, 88], [30, 76], [16, 76]].map(([x, y]) => [92 + x * 2.15, 130 + dy + y * 2.15]);
  return wrap('#0b1230', '<rect y="470" width="390" height="374" fill="#101a40"/><rect y="610" width="390" height="234" fill="#17244f"/>' + stars(120, 77, '#dfe6ff', 690) +
    `<path d="M${P.map(p => p.join(' ')).join('L')}Z" fill="none" stroke="#8fa3e6" stroke-width="1" opacity=".6"/>` +
    P.map(p => `<circle cx="${p[0]}" cy="${p[1]}" r="3" fill="#fff"/>`).join('') + '<circle cx="243" cy="' + (177 + dy) + '" r="5" fill="#f3c969"/>' +
    hill(716, 16, 70, 1, '#0a1029') + hill(762, 12, 48, 3, '#060a1c'));
}
function berge() {
  const ridge = (y, a, step, seed, c) => { const r = rnd(seed); let d = `M-20 ${H}V${y}`, up = true; for (let x = -10; x < W + 50; x += step * (.6 + r() * .8)) { d += `L${x.toFixed(0)} ${(y + (up ? -a : a * .35) * (.45 + r() * .7)).toFixed(0)}`; up = !up; } return `<path fill="${c}" d="${d}V${H}Z"/>`; };
  return wrap('#3a2140', '<rect y="250" width="390" height="600" fill="#542a48"/><rect y="370" width="390" height="500" fill="#74364a"/><rect y="465" width="390" height="400" fill="#96474a"/><circle cx="272" cy="452" r="56" fill="#f2a35e"/>' +
    ridge(520, 80, 74, 11, '#6d3450') + ridge(615, 85, 62, 29, '#4d2748') + ridge(695, 70, 66, 53, '#331b38') + ridge(772, 48, 54, 97, '#1e1126'));
}
function wald(home) {
  const fir = (x, y, h, c) => { const w = h * .36; let d = `M${x} ${y - h}`, l = ''; for (let i = 1; i <= 5; i++) { const yy = y - h + h * .19 * i, o = w * (.2 + i * .16); d += `L${(x + o).toFixed(1)} ${yy.toFixed(1)}L${(x + o * .55).toFixed(1)} ${(yy - 1).toFixed(1)}`; l = `L${(x - o * .55).toFixed(1)} ${(yy - 1).toFixed(1)}L${(x - o).toFixed(1)} ${yy.toFixed(1)}` + '|' + l; }
    const left = l.split('|').filter(Boolean).map(s => { const m = s.match(/L[^L]+/g); return m[0] + m[1]; }).join(''); return `<path fill="${c}" d="${d}V${y + 60}H${x - 3}${left}Z"/>`; };
  const row = (y, h, n, seed, c) => { const r = rnd(seed); let s = `<rect y="${Math.round(y - h * .42)}" width="${W}" height="${H}" fill="${c}"/>`; for (let i = 0; i <= n; i++) s += fir(Math.round(i * W / n + (r() - .5) * 26), y + 4, h * (.62 + r() * .6), c); return s; };
  return wrap('#3f5d59', `<circle ${home ? 'cx="335" cy="182" r="32"' : 'cx="112" cy="210" r="42"'} fill="#7d9a8f"/>` + row(420, 150, 15, 5, '#365350') + row(540, 190, 11, 19, '#294441') + row(670, 230, 8, 41, '#1b322f') + row(800, 250, 6, 83, '#0e1f1d'));
}
function meer(home) {
  const o = home ? 138 : 0; /* Startseite: kleinerer Turm unterhalb der ersten Chats */
  const wave = (y, c, o) => { let d = `M${-60 + o} ${H}V${y}`; for (let x = -60 + o; x < W + 60; x += 60) d += `q15 -15 30 0t30 0`; return `<path fill="${c}" d="${d}V${H}Z"/>`; };
  return wrap('#0d3a4a', '<rect y="330" width="390" height="520" fill="#11495a"/>' +
    `<g transform="${home ? 'translate(90 308) scale(.7)' : ''}">` + '<path d="M286 266L-326 34V334Z" fill="#f6d98b" opacity=".16"/><path d="M286 266L554 206V318Z" fill="#f6d98b" opacity=".16"/>' +
    '<path d="M196 566l34-34 28-8 52-2 36 16 60 34V640H190Z" fill="#0a2833"/>' +
    '<path d="M268 526l8-236h24l8 236Z" fill="#e9e2d0"/><path d="M273.500 366h29l1.600 46h-32.200zM270.300 456h35.400l1.600 46h-38.600z" fill="#c8553d"/><path d="M270 284h36v8h-36z" fill="#0a2833"/><path d="M277 252h22v32h-22z" fill="#f6d98b"/><path d="M272 252l16-20 16 20z" fill="#c8553d"/></g>' +
    wave(566 + o, '#176273', 0) + wave(618 + o, '#125263', -22) + wave(676 + o, '#0e4252', -8) + wave(736 + o, '#0a3240', -34) + wave(792 + o, '#07242f', -14));
}
function haeuser(home) {
  const r = rnd(321), win = ['#ffc56b', '#ffc56b', '#ffd998', '#3c3350', '#3c3350'];
  const row = (y, c, min, max, lit) => { let x = -14, s = ''; while (x < W) { const w = min + r() * (max - min), h = w * (1 + r() * .8), t = y - h, roof = w * (.34 + r() * .22);
      s += `<path fill="${c}" d="M${x.toFixed(0)} ${H}V${t.toFixed(0)}L${(x + w / 2).toFixed(0)} ${(t - roof).toFixed(0)}L${(x + w).toFixed(0)} ${t.toFixed(0)}V${H}Z"/><rect fill="${c}" x="${(x + w * .7).toFixed(0)}" y="${(t - roof * .95).toFixed(0)}" width="${(w * .11).toFixed(0)}" height="${(roof * .8).toFixed(0)}"/>`;
      if (lit) { const n = w > 74 ? 3 : 2, ww = 10, g = (w - n * ww) / (n + 1); for (let yy = t + 14; yy < y + 40; yy += 30) for (let i = 0; i < n; i++) s += `<rect x="${(x + g + i * (ww + g)).toFixed(1)}" y="${yy.toFixed(0)}" width="${ww}" height="15" rx="1.500" fill="${win[Math.floor(r() * 5)]}"/>`; }
      x += w + 1; } return s; };
  return wrap('#221c3a', '<rect y="380" width="390" height="470" fill="#2c2347"/>' + stars(46, 9, '#efe6ff', 420) + `<g transform="translate(${home ? '246 -14' : '0 0'})"><circle cx="86" cy="196" r="34" fill="#f4e3c0"/><circle cx="101" cy="186" r="30" fill="#221c3a"/></g>` +
    row(560, '#3a2e58', 44, 70, false) + row(672, '#1f1833', 62, 92, true) + row(806, '#120e20', 74, 104, true));
}
const ICONS = ['M4 11l8-7 8 7v9H4z', 'M4 5h16v11H11l-4 4v-4H4z', 'M12 20C5 15 3 12 3 9a4.500 4.500 0 0 1 9-1 4.500 4.500 0 0 1 9 1c0 3-2 6-9 11z', 'M5 9h11v6a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM16 11h2a2 2 0 0 1 0 5h-2M8 3v3M12 3v3', 'M12 21v-9M12 14C6 14 4 11 4 7c5 0 8 2 8 7zM12 12c0-5 3-7 8-7 0 5-3 7-8 7z', 'M12 4a6 6 0 0 0-3 11v2h6v-2a6 6 0 0 0-3-11zM10 20h4', 'M6 17V11a6 6 0 0 1 12 0v6l1.500 1h-15zM10 21h4', 'M8 12a4 4 0 1 1 3 4l-7 0M14 12l7 0M18 12v3'];
const MOTIFS = {
  plauder: c => { const r = rnd(1234); let s = ''; for (let j = 0; j < 15; j++) for (let i = 0; i < 7; i++) { const x = i * 62 - (j % 2 ? 31 : 0) + 4, y = j * 60 + 2, k = (i * 3 + j * 5) % 7; s += `<path transform="translate(${x} ${y}) rotate(${((r() - .5) * 36).toFixed(0)} 16 16) scale(1.35)" d="${ICONS[k]}"/>`; } return `<g fill="none" stroke="${c}" stroke-width="1.100" stroke-linecap="round" stroke-linejoin="round">${s}</g>`; },
  punkte: c => { let s = ''; for (let y = 13; y < H; y += 26) for (let x = 13; x < W; x += 26) s += `<circle cx="${x}" cy="${y}" r="1.700"/>`; return `<g fill="${c}">${s}</g>`; },
  wellen: c => { let s = ''; for (let y = 10; y < H + 20; y += 26) s += `<path d="M-40 ${y}${'q20 -18 40 0t40 0'.repeat(6)}"/>`; return `<g fill="none" stroke="${c}" stroke-width="1.200">${s}</g>`; },
  sterne: c => stars(150, 55, c, H),
  huegel: c => `<g opacity=".5">${hill(560, 26, 62, 1, c)}</g><g opacity=".5">${hill(660, 22, 50, 4, c)}</g><g opacity=".6">${hill(750, 16, 44, 2, c)}</g>`
};
const THEMES = [
  {id: 'nacht', name: 'Sternenhaus', text: 'Nachthimmel, in dem Plaudi als Sternbild steht', svg: nacht(), home: nacht(345), bin: '#1d2958', out: '#eef1ff', ac: '#f3c969', bar: '#0b1230'},
  {id: 'berge', name: 'Abendberge', text: 'Bergketten im letzten Licht', svg: berge(), bin: '#3b2040', out: '#fff1e6', ac: '#ffb575', bar: '#2c1832'},
  {id: 'wald', name: 'Nebelwald', text: 'Tannen, die im Morgendunst verschwinden', svg: wald(), home: wald(true), bin: '#152b28', out: '#eef6f1', ac: '#b9dcae', bar: '#142725'},
  {id: 'meer', name: 'Leuchtturm', text: 'Ruhige See mit Licht am Ufer', svg: meer(), home: meer(true), bin: '#0a2d39', out: '#f4f7f3', ac: '#f6d98b', bar: '#092a36'},
  {id: 'haeuser', name: 'Nachbarschaft', text: 'Dächer am Abend, in manchen Fenstern brennt Licht', svg: haeuser(), home: haeuser(true), bin: '#3a2e58', out: '#fff6e6', ac: '#ffc56b', bar: '#191429'},
  {id: 'muster', name: 'Plaudermuster', text: 'Kleine Linienzeichnungen von zu Hause, ganz zurückhaltend', svg: wrap('#141414', MOTIFS.plauder('#3b3b3b')), bin: '#262626', out: '#ffffff', ac: '#e8b04b', bar: '#0c0c0c'}
];
return {THEMES, MOTIFS, wrap};
})();
