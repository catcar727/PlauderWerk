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
    pick: k => { const c = document.createElement('canvas'); c.width = 640; c.height = 420; const g = c.getContext('2d'); g.fillStyle = '#3a3a3a'; g.fillRect(0, 0, 640, 420); g.fillStyle = '#e8b04b'; g.beginPath(); g.arc(450, 140, 50, 0, 7); g.fill(); g.fillStyle = '#8d8d8d'; g.beginPath(); g.moveTo(0, 420); g.lineTo(200, 170); g.lineTo(330, 330); g.lineTo(430, 220); g.lineTo(640, 420); g.fill();
      const id = 'f' + Date.now(); if (k === 'file') { files.set(id, {b: new Blob(['Hallo'], {type: 'text/plain'}), n: 'Einkaufsliste.txt'}); return onPicked({files: [{id, name: 'Einkaufsliste.txt', mime: 'text/plain', size: 5}]}); }
      c.toBlob(b => { files.set(id, {b, n: 'foto.jpg'}); onPicked({files: [{id, name: 'foto.jpg', mime: 'image/jpeg', size: b.size, thumb: c.toDataURL('image/jpeg', .5)}]}); }, 'image/jpeg'); },
    pickBg: page => { const c = document.createElement('canvas'), id = 'b' + Date.now(); c.width = 600; c.height = 900; const g = c.getContext('2d'); g.fillStyle = page === 'list' ? '#fff' : '#7fb4d8'; g.fillRect(0, 0, 600, 900); g.fillStyle = '#5d8f4e'; g.fillRect(0, 600, 600, 300); sessionStorage.setItem('bg_' + id, c.toDataURL('image/jpeg', .8)); setTimeout(() => onBg({page, id}), 50); },
    bgImage: id => sessionStorage.getItem('bg_' + id) || '', dropBg: id => sessionStorage.removeItem('bg_' + id),
    upload: async (id, conv) => { try { if (!net) throw 0; const f = files.get(id), d = new FormData(); d.append('conversation_id', conv); d.append('file', f.b, f.n); const r = await fetch(base + '/api/ha_chat/upload', {method: 'POST', headers: {Authorization: 'Bearer ' + T.access}, body: d}); const j = await r.json(); r.ok ? onUpload({id, state: 'done', att: j.id}) : onUpload({id, state: 'error', code: 'server', error: j.message}); } catch (e) { onUpload({id, state: 'error', code: 'net'}); } },
    setupPush: () => setTimeout(() => onPush({state: 'ok'}), 200), logout: () => { T = {}; save(); }, forget: () => { T = {}; save(); }, checkUpdate: () => setTimeout(() => onUpdate({state: 'current'}), 300)
  };
  for (const k of ['ready', 'dropAccess', 'dropFile', 'clearNotif', 'openUrl', 'download', 'copy', 'tick', 'share', 'requestNotif', 'notifSettings', 'loadUpdate', 'installUpdate']) if (!N[k]) N[k] = (...a) => { __log.push([k, ...a]); };
})();
