/* Nur zum Testen im Browser: ersetzt den Java-Teil. */
(() => {
  const q = new URLSearchParams(location.search), base = 'http://127.0.0.1:8123', U = q.get('u') || 'anna', files = new Map();
  const st = () => JSON.parse(sessionStorage.getItem('mock') || '{}'); let T = st();
  const save = () => sessionStorage.setItem('mock', JSON.stringify(T)), cid = base + '/';
  const form = o => new URLSearchParams(o); let net = true; window.__net = v => net = v; window.__log = [];
  async function login() {
    const j = async (u, b) => (await fetch(base + u, {method: 'POST', body: JSON.stringify(b)})).json();
    const f = await j('/auth/login_flow', {client_id: cid, handler: ['homeassistant', null], redirect_uri: cid});
    const r = await j('/auth/login_flow/' + f.flow_id, {client_id: cid, username: U, password: 'test1234'});
    const t = await (await fetch(base + '/auth/token', {method: 'POST', body: form({grant_type: 'authorization_code', code: r.result, client_id: cid})})).json();
    T = {refresh: t.refresh_token, access: t.access_token}; save();
  }
  window.N = {
    version: () => '1.0', deviceInfo: () => 'Android 16 (API 36) · Testgerät', state: () => JSON.stringify({base: T.refresh ? base : '', loggedIn: !!T.refresh, notif: true}),
    login: a => login().then(() => onLogin({ok: true}), e => onLogin({ok: false, error: String(e)})),
    token: async () => { if (!net) return setTimeout(() => onToken({ok: false, reason: 'net'}), 50); try { const r = await fetch(base + '/auth/token', {method: 'POST', body: form({grant_type: 'refresh_token', refresh_token: T.refresh, client_id: cid})}); if (r.status === 400) return onToken({ok: false, reason: 'auth'}); onToken({ok: true, access: T.access = (await r.json()).access_token}); } catch (e) { onToken({ok: false, reason: 'net'}); } },
    pick: k => { if (k === 'video') return N.video(); const c = document.createElement('canvas'); c.width = 640; c.height = 420; const g = c.getContext('2d'); g.fillStyle = '#3a3a3a'; g.fillRect(0, 0, 640, 420); g.fillStyle = '#e8b04b'; g.beginPath(); g.arc(450, 140, 50, 0, 7); g.fill(); g.fillStyle = '#8d8d8d'; g.beginPath(); g.moveTo(0, 420); g.lineTo(200, 170); g.lineTo(330, 330); g.lineTo(430, 220); g.lineTo(640, 420); g.fill();
      const id = 'f' + Date.now(); if (k === 'file') { files.set(id, {b: new Blob(['Hallo'], {type: 'text/plain'}), n: 'Einkaufsliste.txt'}); return onPicked({files: [{id, name: 'Einkaufsliste.txt', mime: 'text/plain', size: 5}]}); }
      c.toBlob(b => { files.set(id, {b, n: 'foto.jpg'}); onPicked({files: [{id, name: 'foto.jpg', mime: 'image/jpeg', size: b.size, thumb: c.toDataURL('image/jpeg', .5)}]}); }, 'image/jpeg'); },
    pickBg: page => { const c = document.createElement('canvas'), id = 'b' + Date.now(); c.width = 600; c.height = 900; const g = c.getContext('2d'); g.fillStyle = page === 'list' ? '#fff' : '#7fb4d8'; g.fillRect(0, 0, 600, 900); g.fillStyle = '#5d8f4e'; g.fillRect(0, 600, 600, 300); sessionStorage.setItem('bg_' + id, c.toDataURL('image/jpeg', .8)); setTimeout(() => onBg({page, id}), 50); },
    pickRaw: k => { const old = window.onPicked; window.onPicked = r => { window.onPicked = old; onRaw(r); }; N.pick(k); },
    uploadFile: async (id, area, path) => { try { if (!net) throw 0; const f = files.get(id), d = new FormData(); d.append('area', area); d.append('path', path); d.append('file', f.b, f.n); const r = await fetch(base + '/api/plauderwerk/files', {method: 'POST', headers: {Authorization: 'Bearer ' + T.access}, body: d}), j = await r.json(); onFileUp(r.ok ? {id, state: 'done'} : {id, state: 'error', error: j.message}); } catch (e) { onFileUp({id, state: 'error'}); } },
    bgImage: id => sessionStorage.getItem('bg_' + id) || '', dropBg: id => sessionStorage.removeItem('bg_' + id),
    recStart: () => { if (N.mic && N.mic !== 'ok') return onRec({state: N.mic}); const t0 = Date.now(); onRec({state: 'on'}); N.recT = setInterval(() => onRec({state: 'level', level: 20 + Math.random() * 70, ms: Date.now() - t0}), 100); N.rec0 = t0; },
    recCancel: () => { clearInterval(N.recT); N.rec0 = 0; __log.push(['recCancel']); },
    recStop: () => { if (!N.rec0) return; clearInterval(N.recT); const ms = Date.now() - N.rec0; N.rec0 = 0; if (ms < 700) return onRec({state: 'short'}); const s = Math.max(1, Math.round(ms / 1000)), n = 8000 * s, v = new DataView(new ArrayBuffer(44 + n)), w = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
      w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, 'data'); v.setUint32(40, n, true); for (let i = 0; i < n; i++) v.setUint8(44 + i, 128 + 40 * Math.sin(i / 4));
      const id = 'f' + Date.now(), name = `Sprachnachricht ${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}s.wav`, b = new Blob([v.buffer], {type: 'audio/wav'}); files.set(id, {b, n: name}); setTimeout(() => onRec({state: 'done', file: {id, name, mime: 'audio/wav', size: b.size}}), 60); },
    video: async () => { const c = document.createElement('canvas'); c.width = 320; c.height = 480; const g = c.getContext('2d'); let i = 0; const t = setInterval(() => { g.fillStyle = `hsl(${i++ * 9} 40% 45%)`; g.fillRect(0, 0, 320, 480); }, 40), m = new MediaRecorder(c.captureStream(25), {mimeType: 'video/webm'}), d = []; m.ondataavailable = e => d.push(e.data); onVideo({pct: 0}); setTimeout(() => onVideo({pct: 40}), 300);
      m.onstop = () => { clearInterval(t); const id = 'f' + Date.now(), b = new Blob(d, {type: 'video/webm'}); files.set(id, {b, n: 'Video.webm'}); onVideo({file: {id, name: 'Video.webm', mime: 'video/webm', size: b.size, thumb: c.toDataURL('image/jpeg', .5)}}); }; m.start(); setTimeout(() => m.stop(), 1200); },
    upload: async (id, conv) => { try { if (!net) throw 0; const f = files.get(id), d = new FormData(); d.append('conversation_id', conv); d.append('file', f.b, f.n); const r = await fetch(base + '/api/ha_chat/upload', {method: 'POST', headers: {Authorization: 'Bearer ' + T.access}, body: d}); const j = await r.json(); r.ok ? onUpload({id, state: 'done', att: j.id}) : onUpload({id, state: 'error', code: 'server', error: j.message}); } catch (e) { onUpload({id, state: 'error', code: 'net'}); } },
    setupPush: () => setTimeout(() => onPush({state: 'ok'}), 200), logout: () => { T = {}; save(); }, forget: () => { T = {}; save(); }, checkUpdate: () => setTimeout(() => onUpdate({state: 'current'}), 300)
  };
  N.locate = () => setTimeout(() => { const v = window.__loc || [{state: 'fix', lat: 50.110924, lon: 8.682127, acc: 480, ts: Date.now() / 1000, fine: true}, {state: 'fix', lat: 50.110511, lon: 8.682099, acc: 12, ts: Date.now() / 1000, fine: true}, {state: 'end'}]; v.forEach((x, i) => setTimeout(() => onLoc(x), 400 * i)); }, 200);
  for (const k of ['locStop', 'openMap', 'locSettings', 'dropVideo', 'appSettings', 'ready', 'dropAccess', 'dropFile', 'clearNotif', 'openUrl', 'download', 'copy', 'tick', 'share', 'requestNotif', 'notifSettings', 'loadUpdate', 'installUpdate']) if (!N[k]) N[k] = (...a) => { __log.push([k, ...a]); };
})();
