/* PlauderWerk – Dateien: Ordner für alle und ein eigener Bereich. Liegt in Home Assistant, siehe files.py. */
'use strict';
const AREAS = {me: 'Nur für mich', all: 'Gemeinsam'};
const FICON = {
  dir: '<svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2.500h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
  img: '<svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="14" rx="2"/><path d="M4 16l4.500-4.500 4 4 2.500-2.500 5 5"/><circle cx="15.500" cy="9.500" r="1.200"/></svg>',
  play: '<svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="14" rx="2"/><path d="M10.500 9.500l4 2.500-4 2.500z"/></svg>',
  tone: '<svg viewBox="0 0 24 24"><path d="M9 17V6l9-2v11"/><circle cx="6.800" cy="17" r="2.200"/><circle cx="15.800" cy="15" r="2.200"/></svg>'
};
const ficon = f => f.dir ? FICON.dir : {Foto: FICON.img, Video: FICON.play, Audio: FICON.tone}[kind(f)] || ICON.file;
const fcall = (cmd, at, more, ms) => call('plauderwerk/files/' + cmd, Object.assign({area: at.area, path: at.path}, more), ms || 60000);
const inside = (path, name) => path ? path + '/' + name : name;
const parent = path => path.split('/').slice(0, -1).join('/');
const leaf = path => path.split('/').pop();
const placeName = at => at.path ? '„' + leaf(at.path) + '“' : '„' + AREAS[at.area] + '“';
const FERR = {offline: 'Dafür brauche ich eine Verbindung.', timeout: 'Das dauert zu lange. Versuch es gleich noch einmal.', unknown_command: 'In Home Assistant fehlt das Update der Erweiterung „PlauderWerk Push“.'};
const ferr = e => FERR[e.code] || e.message;
const fPlace = (k, d) => { const p = LS.get(k, null); return p && AREAS[p.area] && typeof p.path === 'string' ? p : d; };

/* ---------- Bereich „Dateien“ ---------- */
let fat = {area: 'me', path: ''}, fdata = null, fnote = '', floadN = 0;
let fups = []; // laufende Uploads
async function loadFiles(quietly) {
  const n = ++floadN, at = fat; if (!quietly) { fdata = null; fnote = ''; } renderFilesView();
  try { const r = await fcall('list', at); if (n !== floadN) return; fdata = r; fnote = ''; }
  catch (e) {
    if (n !== floadN) return;
    if (e.code === 'not_found' && at.path) { fat = {area: at.area, path: parent(at.path)}; return loadFiles(); }
    if (quietly && fdata) return; fdata = null; fnote = ferr(e);
  }
  renderFilesView();
}
function goFiles(at) { fat = at; $('#v-files .scroll').scrollTop = 0; loadFiles(); }
const fileSub = f => f.dir ? 'Ordner' : fmtB(f.size) + ' · ' + shortTime(f.modified);
function renderFilesView() {
  if (view !== 'files') return;
  $('#fAreas').innerHTML = Object.entries(AREAS).map(([k, t]) => `<button class="chip${k === fat.area ? ' on' : ''}" data-fa="${k}">${t}</button>`).join('');
  const up = $('#fUp'); up.hidden = !fat.path; $('#fUpName').textContent = leaf(fat.path);
  let h = fups.map(u => `<div class="row up"><span class="av">${ICON.file}</span><span class="m"><span class="n">${esc(u.name)}</span><span class="p">${u.err ? esc(u.err) : 'wird hochgeladen' + (u.pct ? ', ' + u.pct + ' %' : '')}</span></span>${u.err ? `<button class="ring-btn small" data-fx="${esc(u.id)}" aria-label="Ausblenden"><svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7L7 17"/></svg></button>` : ''}</div>`).join('');
  if (fdata) {
    h += fdata.entries.map((f, i) => `<div class="row frow"><button class="fopen" data-f="${i}"><span class="av">${ficon(f)}</span><span class="m"><span class="n">${esc(f.name)}</span><span class="p">${fileSub(f)}</span></span></button><button class="fdots" data-fm="${i}" aria-label="Mehr zu ${esc(f.name)}"><svg viewBox="0 0 24 24"><circle cx="12" cy="6" r="1.300"/><circle cx="12" cy="12" r="1.300"/><circle cx="12" cy="18" r="1.300"/></svg></button></div>`).join('');
    if (fdata.cut) h += '<div class="empty">Hier liegt mehr, als ich anzeigen kann. Verteile die Dateien auf Ordner.</div>';
    if (!h) h = `<div class="empty">${fat.path ? 'Dieser Ordner ist leer.' : fat.area === 'me' ? 'Hier legst du Dateien nur für dich ab.' : 'Was hier liegt, sehen alle, die mitchatten.'}<br>Halte im Chat ein Foto oder eine Datei gedrückt und wähle „In Ordner ablegen“, oder tippe oben auf das Plus.</div>`;
  } else h += `<div class="empty">${fnote ? esc(fnote) + '<br><button class="btn" data-fr="1">Erneut versuchen</button>' : 'Wird geladen.'}</div>`;
  $('#fList').innerHTML = h;
}
$('#fAreas').addEventListener('click', e => { const b = e.target.closest('[data-fa]'); if (b) goFiles({area: b.dataset.fa, path: ''}); });
$('#fUp').addEventListener('click', () => goFiles({area: fat.area, path: parent(fat.path)}));
let fHoldT, fHeld = false;
const fEntry = el => { const b = el.closest('[data-f]'); return b && fdata ? fdata.entries[+b.dataset.f] : null; };
$('#fList').addEventListener('touchstart', e => { fHeld = false; const f = fEntry(e.target); if (f) fHoldT = setTimeout(() => { fHeld = true; N.tick(); entrySheet(f); }, 480); }, {passive: true});
for (const ev of ['touchend', 'touchmove', 'touchcancel']) $('#fList').addEventListener(ev, () => clearTimeout(fHoldT), {passive: true});
/* Das Loslassen nach dem Halten darf im neuen Fenster nichts antippen */
document.addEventListener('touchend', e => { if (!fHeld) return; fHeld = false; if (e.cancelable) e.preventDefault(); }, {capture: true, passive: false});
$('#fList').addEventListener('contextmenu', e => { e.preventDefault(); if ('ontouchstart' in window) return; const f = fEntry(e.target); if (f) entrySheet(f); });
$('#fList').addEventListener('click', e => {
  if (fHeld) { fHeld = false; return; }
  if (e.target.closest('[data-fr]')) return loadFiles();
  const x = e.target.closest('[data-fx]'); if (x) { fups = fups.filter(u => u.id !== x.dataset.fx); return renderFilesView(); }
  const m = e.target.closest('[data-fm]'); if (m) return entrySheet(fdata.entries[+m.dataset.fm]);
  const f = fEntry(e.target); if (!f) return;
  if (f.dir) return goFiles({area: fat.area, path: inside(fat.path, f.name)});
  const k = kind(f); if (k === 'Datei') return entrySheet(f);
  withUrl(f, a => k === 'Audio' ? openSheet(f.name, `<audio controls autoplay src="${esc(url(a.url))}" style="width:100%"></audio>`) : openViewer({attachment: a}, k === 'Foto' ? 'img' : 'video'));
});
function withUrl(f, go) {
  const at = {area: fat.area, path: inside(fat.path, f.name)};
  fcall('url', at).then(r => go({url: r.url, filename: f.name, mime: f.mime})).catch(e => { toast(ferr(e)); if (e.code === 'not_found') loadFiles(true); });
}
const again = p => p.then(() => loadFiles(true)).catch(e => { toast(ferr(e)); if (e.code === 'not_found') loadFiles(true); });
function entrySheet(f) {
  const at = {area: fat.area, path: inside(fat.path, f.name)};
  openSheet(f.name, (f.dir ? '' : '<button class="act" data-a="save">Auf dem Handy speichern</button>') +
    '<button class="act" data-a="name">Umbenennen</button><button class="act" data-a="move">Verschieben</button><button class="act red" data-a="del">Löschen</button>', t => {
    const a = t.closest('[data-a]'); if (!a) return; closeSheet();
    switch (a.dataset.a) {
      case 'save': return withUrl(f, x => N.download(url(x.url), x.filename, x.mime || ''));
      case 'name': { const cut = f.dir ? f.name.length : f.name.replace(/\.[^.]*$/, '').length; return nameSheet('Umbenennen', f.name.slice(0, cut), 'Speichern', n => again(fcall('rename', at, {name: n + f.name.slice(cut)}))); }
      case 'move': return placeSheet(f.name + ' verschieben', 'Hierher verschieben', fat, to => again(fcall('move', at, {to_area: to.area, to_path: to.path}, 120000).then(() => toast('Liegt jetzt in ' + placeName(to) + '.'))), f.dir ? at : null);
      case 'del': return confirmSheet((f.dir ? 'Der Ordner ' : '') + '„' + f.name + '“ wird ' + (fat.area === 'all' ? 'für alle ' : '') + 'gelöscht. Das lässt sich nicht rückgängig machen.', 'Löschen', () => delEntry(at, f));
    }
  });
}
function delEntry(at, f) {
  fcall('delete', at).then(() => loadFiles(true)).catch(e => {
    if (e.code !== 'not_empty') { toast(ferr(e)); return loadFiles(true); }
    const n = +e.message;
    confirmSheet(`In „${f.name}“ ${n === 1 ? 'liegt noch etwas' : 'liegen noch ' + n + ' Dateien und Ordner'}. Alles darin wird mitgelöscht.`, 'Ordner mit Inhalt löschen', () => again(fcall('delete', at, {recursive: true}, 120000)));
  });
}
function nameSheet(title, value, label, go) {
  openSheet(title, `<input class="field" id="fname" maxlength="100" placeholder="Name" value="${esc(value)}"><button class="btn solid wide" data-a="ok">${label}</button>`, t => {
    if (!t.closest('[data-a]')) return; const n = $('#fname').value.trim(); if (!n) return $('#fname').focus(); closeSheet(); go(n);
  });
  $('#fname').focus(); $('#fname').select();
}
$('#fNew').addEventListener('click', () => {
  openSheet('Hinzufügen', '<button class="act" data-a="dir">Neuer Ordner</button><button class="act" data-a="photo">Foto oder Video hochladen</button><button class="act" data-a="file">Datei hochladen</button><p>Fotos und Dateien bleiben hier in voller Größe, höchstens 100 MB je Datei.</p>', t => {
    const a = t.closest('[data-a]'); if (!a) return; closeSheet();
    if (a.dataset.a !== 'dir') return online ? N.pickRaw(a.dataset.a) : toast(FERR.offline);
    const at = fat; nameSheet('Neuer Ordner', '', 'Anlegen', n => again(fcall('mkdir', at, {name: n})));
  });
});

/* ---------- Hochladen ---------- */
window.onRaw = r => {
  if (r.error) toast(r.error);
  const l = r.files || []; if (!l.length) return;
  if (view !== 'files') show('files');
  for (const f of l) { fups.push({id: f.id, name: f.name, pct: 0}); N.uploadFile(f.id, fat.area, fat.path); }
  renderFilesView();
};
window.onFileUp = u => {
  const it = fups.find(x => x.id === u.id); if (!it) return;
  if (u.state === 'progress') { it.pct = u.pct; return renderFilesView(); }
  N.dropFile(u.id);
  if (u.state === 'done') { fups = fups.filter(x => x !== it); if (view === 'files') loadFiles(true); }
  else { it.err = u.error || 'Nicht hochgeladen, die Verbindung ist abgebrochen.'; renderFilesView(); }
};

/* ---------- Ordner auswählen, zum Ablegen und Verschieben ---------- */
function placeSheet(title, label, start, go, not) {
  let at = start, l = null, note = '', n = 0;
  const draw = () => {
    $('#sheetBody').innerHTML = '<div id="place"><div class="chips">' + Object.entries(AREAS).map(([k, t]) => `<button class="chip${k === at.area ? ' on' : ''}" data-pa="${k}">${t}</button>`).join('') + '</div>' +
      (at.path ? `<button class="pick" data-pu="1"><span class="av s"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></span><span>${esc(leaf(at.path))}</span></button>` : '') +
      (l ? l.map((f, i) => `<button class="pick" data-pf="${i}"><span class="av s">${FICON.dir}</span><span>${esc(f.name)}</span></button>`).join('') : `<p>${note ? esc(note) : 'Wird geladen.'}</p>`) +
      `<button class="act" data-a="dir"${l ? '' : ' disabled'}>Neuer Ordner</button><button class="btn solid wide" data-a="go"${l ? '' : ' disabled'}>${label}</button></div>`;
  };
  const load = async () => {
    const k = ++n; l = null; note = ''; draw(); const mine = $('#place').parentNode;
    try { const r = await fcall('list', at); if (k !== n) return; l = r.entries.filter(f => f.dir && !(not && not.area === at.area && not.path === inside(at.path, f.name))); }
    catch (e) { if (k !== n) return; if (e.code === 'not_found' && at.path) { at = {area: at.area, path: ''}; return sheetFn === click && load(); } note = ferr(e); }
    if (sheetFn === click && mine) draw();
  };
  const click = async t => {
    const a = t.closest('[data-pa]'), f = t.closest('[data-pf]'), b = t.closest('[data-a]');
    if (a) { at = {area: a.dataset.pa, path: ''}; return load(); }
    if (t.closest('[data-pu]')) { at = {area: at.area, path: parent(at.path)}; return load(); }
    if (f && l) { at = {area: at.area, path: inside(at.path, l[+f.dataset.pf].name)}; return load(); }
    if (!b || !l) return;
    if (b.dataset.a === 'go') { closeSheet(); return go(at); }
    nameSheet('Neuer Ordner', '', 'Anlegen', name => fcall('mkdir', at, {name}).then(r => { at = {area: at.area, path: inside(at.path, r.name)}; }).catch(e => toast(ferr(e))).then(open));
  };
  const open = () => { openSheet(title, '', click); load(); };
  open();
}
/* Anhang aus einem Chat ablegen. Home Assistant kopiert selbst, das Handy lädt nichts herunter. */
function keepSheet(att) {
  placeSheet('In Ordner ablegen', 'Hier ablegen', fPlace('keepAt', {area: 'me', path: ''}), at => {
    LS.set('keepAt', at);
    fcall('keep', at, {attachment_id: att.id}, 120000).then(() => { toast('Abgelegt in ' + placeName(at) + '.'); if (view === 'files') loadFiles(true); }).catch(e => toast(ferr(e)));
  });
}
