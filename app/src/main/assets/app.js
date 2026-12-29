/* PlauderWerk – Oberfläche. Java (window.N) erledigt Anmeldung, Dateien, Push und Play-Updates. */
'use strict';
const N = window.N;
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const VER = N.version();
const LS = {
  get(k, d) { try { const v = localStorage.getItem('pw_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('pw_' + k, JSON.stringify(v)); return true; } catch (e) { return false; } },
  del(k) { localStorage.removeItem('pw_' + k); }
};
let toastT;
function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('show'), 2800); }
$$('.vlabel').forEach(e => e.textContent = VER);
const HOUSE = '__system__';
const ICON = {
  house: '<svg viewBox="0 0 24 24"><path d="M4 11l8-7 8 7v9H4z"/></svg>',
  group: '<svg viewBox="0 0 24 24"><circle cx="9" cy="9" r="3.4"/><path d="M3 19c.6-3.6 3-5 6-5s5.400 1.400 6 5M15.500 5.900a3.200 3.200 0 0 1 0 6.200M17.500 14.400c2 .6 3.200 2.100 3.500 4.600"/></svg>',
  file: '<svg viewBox="0 0 24 24"><path d="M6 3h8l4 4v14H6zM14 3v4h4"/></svg>',
  tray: '<svg viewBox="0 0 24 24"><path d="M4 13l3-8h10l3 8v6H4zM4 13h5c0 1.800 1.300 3 3 3s3-1.200 3-3h5"/></svg>',
  pin: '<svg viewBox="0 0 24 24"><path d="M12 21c4-5 6-8 6-11a6 6 0 0 0-12 0c0 3 2 6 6 11z"/><circle cx="12" cy="10" r="2"/></svg>'
};

/* ---------- Zustand ---------- */
let S = JSON.parse(N.state());
let me = LS.get('me', null), users = LS.get('users', []), convs = LS.get('convs', []), outbox = LS.get('outbox', []);
let feats = {}, presence = {}, reactions = ['👍', '❤️', '😂', '😮', '😢', '🙏'], assist = false;
let view = 'chats', cur = null, active = true, online = false, everOnline = false;
const msgs = new Map();        // Chat-Nummer -> Nachrichten
const more = new Map();        // Chat-Nummer -> gibt es ältere?
const typing = new Map();      // Chat-Nummer -> {name, bis}
let quiet = null; // Ruhezeit aus HA Chat, gilt für alle Geräte dieser Person
let reply = null, editing = null, files = [], newFrom = 0, push = {state: 'unknown'}, update = {state: 'none'};
const conv = id => convs.find(c => c.id === id);
const uname = id => id === HOUSE ? 'Haus' : id === me ? 'Du' : ((users.find(u => u.id === id) || {}).name || 'Unbekannt');
/* Meine Ablage: ein Einzelchat, in dem nur ich selbst bin */
const isSelf = c => !!c && !c.is_group && !c.is_system && !!me && c.other_id === me;
const cname = c => c.is_system ? (c.personal ? 'Haus, nur für dich' : 'Haus') : isSelf(c) ? 'Meine Ablage' : c.name;
const url = p => !p ? '' : /^https?:/.test(p) ? p : S.base + p;
const persist = (() => { let t; return () => { clearTimeout(t); t = setTimeout(() => {
  LS.set('me', me); LS.set('users', users); LS.set('convs', convs);
  const top = convs.slice(0, 20).map(c => c.id);
  for (const id of top) if (msgs.has(id)) LS.set('m_' + id, msgs.get(id).slice(-60));
}, 700); }; })();
const saveOutbox = () => { if (!LS.set('outbox', outbox)) toast('Der Speicher ist voll. Die Nachricht wird nur gesendet, solange die App offen ist.'); };
function cached(id) { if (!msgs.has(id)) msgs.set(id, LS.get('m_' + id, [])); return msgs.get(id); }

/* ---------- Verbindung zu Home Assistant ---------- */
let ws = null, wsN = 0, wait = new Map(), subId = 0, retry = 0, retryT, connecting = false, pingT;
class CallError extends Error { constructor(code, m) { super(m || code); this.code = code; } }
let tokenWait = [];
window.onToken = r => { const w = tokenWait; tokenWait = []; w.forEach(f => f(r)); };
const token = () => new Promise(res => { tokenWait.push(res); if (tokenWait.length === 1) N.token(); });
function call(type, data, ms) {
  return new Promise((ok, no) => {
    const s = ws;
    if (!s || s.readyState !== 1 || !online) return no(new CallError('offline'));
    const id = ++wsN, t = setTimeout(() => { wait.delete(id); no(new CallError('timeout')); if (s === ws) s.close(); }, ms || 20000);
    wait.set(id, r => { clearTimeout(t); r.success ? ok(r.result) : no(new CallError(r.error.code, r.error.message)); });
    wait.get(id).no = no; wait.get(id).t = t;
    s.send(JSON.stringify(Object.assign({id, type}, data)));
  });
}
async function connect() {
  if (!S.loggedIn || connecting || (ws && ws.readyState <= 1)) return;
  connecting = true; clearTimeout(retryT);
  const r = await token();
  if (!r.ok) { connecting = false; if (r.reason === 'auth') return expired(); return later(); }
  if (!S.loggedIn) { connecting = false; return; }
  let s;
  try { s = new WebSocket(S.base.replace(/^http/, 'ws') + '/api/websocket'); } catch (e) { connecting = false; return later(); }
  ws = s; wsN = 0;
  const giveUp = setTimeout(() => s.close(), 15000);
  s.onmessage = ev => {
    let d; try { d = JSON.parse(ev.data); } catch (e) { return; }
    if (d.type === 'auth_required') return s.send(JSON.stringify({type: 'auth', access_token: r.access}));
    if (d.type === 'auth_invalid') { clearTimeout(giveUp); N.dropAccess(); return s.close(); }
    if (d.type === 'auth_ok') { clearTimeout(giveUp); connecting = false; online = true; return begin(s); }
    if (d.type === 'result' || d.type === 'pong') { const w = wait.get(d.id); if (w) { wait.delete(d.id); w(d.type === 'pong' ? {success: true} : d); } return; }
    if (d.type === 'event' && d.id === subId) onEvent(d.event);
  };
  s.onclose = () => {
    clearTimeout(giveUp); if (s !== ws) return;
    ws = null; connecting = false; online = false; clearInterval(pingT);
    const w = [...wait.values()]; wait.clear(); w.forEach(x => { clearTimeout(x.t); x.no(new CallError('offline')); });
    typing.clear(); renderStatus(); later();
  };
}
function later() {
  if (!S.loggedIn) return;
  renderStatus(); clearTimeout(retryT);
  retryT = setTimeout(connect, Math.min(30000, 1500 * Math.pow(1.7, retry++)));
}
async function begin(s) {
  try {
    const info = await call('ha_chat/info');
    if (!info.allowed) { noAccess('Dein Benutzer ist in Home Assistant nicht für den Chat freigegeben.'); return; }
    if (me && me !== info.me) wipeCache();
    me = info.me; users = info.users; presence = info.presence || {}; reactions = info.reactions || reactions; assist = !!info.features.assist; feats = info.features; quiet = info.quiet || null;
    const p = call('ha_chat/subscribe'); subId = wsN; await p;
    convs = await call('ha_chat/conversations');
    if (s !== ws) return;
    retry = 0; everOnline = true; sendFocus();
    clearInterval(pingT); pingT = setInterval(() => { if (active) call('ping', null, 10000).catch(() => {}); }, 30000);
    renderAll();
    if (cur) await sync(cur);
    persist(); flush(); setupPush(); openPending(); ensureSelf();
  } catch (e) {
    if (e.code === 'unknown_command') return noAccess('In deinem Home Assistant fehlt die Erweiterung HA Chat.');
    if (s === ws) s.close();
  }
}
async function ensureSelf() {
  if (convs.some(isSelf)) return;
  try { const c = (await call('plauderwerk/self_chat')).conversation; if (!conv(c.id)) convs.push(c); renderList(); persist(); } catch (e) {} // ältere Erweiterung: dann gibt es die Ablage noch nicht
}
let blocked = '';
function noAccess(t) { blocked = t; renderStatus(); }
function expired() {
  S.loggedIn = false; N.forget(); renderLogin('Deine Anmeldung ist abgelaufen. Bitte melde dich neu an.');
}
function sendFocus() { if (online) call('ha_chat/focus', {conversation_id: active && cur ? cur : null, active}).catch(() => {}); }

/* ---------- Ereignisse ---------- */
function upsert(m) {
  const l = cached(m.conversation_id), i = l.findIndex(x => x.id === m.id);
  if (i >= 0) l[i] = m; else { l.push(m); l.sort((a, b) => a.id - b.id); }
}
function onEvent(e) {
  switch (e.event) {
    case 'message': {
      const m = e.message; typing.delete(m.conversation_id); upsert(m);
      if (m.sender_id === me) matchOutbox(m);
      if (cur === m.conversation_id) {
        const end = atEnd(); renderMsgs(end || m.sender_id === me ? 'end' : 'keep');
        if (active) markRead(cur);
      }
      break;
    }
    case 'message_updated': upsert(e.message); if (cur === e.message.conversation_id) renderMsgs('keep'); break;
    case 'conversation': {
      const i = convs.findIndex(c => c.id === e.conversation.id);
      if (i >= 0) convs[i] = e.conversation; else convs.push(e.conversation);
      convs.sort((a, b) => b.updated_at - a.updated_at);
      renderList(); if (cur === e.conversation.id) { renderHead(); renderMsgs('keep'); }
      break;
    }
    case 'conversation_removed':
      convs = convs.filter(c => c.id !== e.conversation_id);
      if (forgetChat(e.conversation_id) && !gone.has(e.conversation_id)) toast('Dieser Chat ist nicht mehr da.');
      msgs.delete(e.conversation_id); renderList(); break;
    case 'read': {
      const c = conv(e.conversation_id); if (!c) break;
      const m = c.members.find(x => x.user_id === e.user_id); if (m) m.last_read = Math.max(m.last_read || 0, e.last_read);
      if (e.user_id === me) { c.unread = 0; N.clearNotif(c.id); }
      renderList(); if (cur === c.id) renderMsgs('keep'); break;
    }
    case 'typing': {
      const t = {name: e.user_id === HOUSE ? 'Haus' : uname(e.user_id), until: Date.now() + 5500};
      typing.set(e.conversation_id, t); renderTyping(e.conversation_id);
      setTimeout(() => { if (typing.get(e.conversation_id) === t) { typing.delete(e.conversation_id); renderTyping(e.conversation_id); } }, 5600); break;
    }
    case 'presence': presence[e.user_id] = e; renderHead(); break;
    case 'presence_snapshot': presence = e.presence || {}; renderHead(); break;
    case 'messages_hidden': msgs.set(e.conversation_id, cached(e.conversation_id).filter(m => !e.message_ids.includes(m.id))); if (cur === e.conversation_id) renderMsgs('keep'); break;
    case 'history_cleared': msgs.set(e.conversation_id, cached(e.conversation_id).filter(m => m.id > e.upto)); if (cur === e.conversation_id) renderMsgs('end'); break;
    case 'users_changed': call('ha_chat/info').then(i => { users = i.users || users; renderList(); }).catch(() => {}); break;
    case 'resync': call('ha_chat/conversations').then(c => { convs = c; msgs.clear(); renderAll(); if (cur) sync(cur); }).catch(() => {}); break;
  }
  persist();
}
async function sync(id) {
  const l = await call('ha_chat/messages', {conversation_id: id, limit: 50});
  const old = cached(id), first = l.length ? l[0].id : Infinity;
  /* Ältere Seiten nur behalten, wenn sie lückenlos anschließen */
  const joined = old.some(m => m.id >= first);
  msgs.set(id, (joined ? old.filter(m => m.id < first) : []).concat(l));
  if (!joined || !more.has(id)) more.set(id, l.length === 50);
  l.filter(m => m.sender_id === me).forEach(matchOutbox);
  if (cur === id) { renderMsgs(atEnd() ? 'end' : 'keep'); if (active) markRead(id); }
  persist();
}
function markRead(id) {
  const c = conv(id); N.clearNotif(id);
  if (!online || !c) return;
  const l = cached(id), last = l.length ? l[l.length - 1].id : 0, mine = c.members.find(m => m.user_id === me);
  if (last && (c.unread || (mine && mine.last_read < last))) { c.unread = 0; if (mine) mine.last_read = last; call('ha_chat/read', {conversation_id: id}).catch(() => {}); renderList(); }
}

/* ---------- Postausgang: Senden wird nachgeholt ---------- */
let flushing = false, uploads = new Map();
window.onUpload = u => {
  const it = outbox.find(o => o.file && o.file.id === u.id);
  if (u.state === 'progress') { if (it) { it.pct = u.pct; const e = document.querySelector('[data-lid="' + it.lid + '"] .meta'); if (e) e.textContent = u.pct + ' %'; } return; }
  const w = uploads.get(u.id); if (w) { uploads.delete(u.id); u.state === 'done' ? w.ok(u.att) : w.no(new CallError(u.code || 'upload', u.error)); }
};
function enqueue(o) {
  const l = cached(o.conv);
  outbox.push(Object.assign({lid: 'l' + Date.now() + Math.random().toString(36).slice(2, 7), at: Date.now(), state: 'wait', lastId: l.length ? l[l.length - 1].id : 0}, o));
  saveOutbox(); if (cur === o.conv) renderMsgs('end'); flush();
}
function dropOut(it) { outbox = outbox.filter(o => o !== it); if (it.file) N.dropFile(it.file.id); saveOutbox(); }
const sameLoc = (a, b) => !a === !b && (!a || Math.abs(a.lat - b.lat) < 2e-6 && Math.abs(a.lon - b.lon) < 2e-6);
const samePoll = (a, b) => !a === !b && (!a || a.options.join('\n') === b.options.map(o => o.title).join('\n'));
/* Kam die Nachricht an, obwohl die Bestätigung fehlte? Dann nicht noch einmal senden. */
function matchOutbox(m) {
  const it = outbox.find(o => o.conv === m.conversation_id && o.tried && m.id > o.lastId && (o.text || '') === (m.text || '') &&
    (o.attId || '') === ((m.attachment || {}).id || '') && sameLoc(o.loc, m.location) && samePoll(o.poll, m.poll));
  if (it) { dropOut(it); if (cur === it.conv) renderMsgs('keep'); }
}
async function flush() {
  if (flushing || !online) return; flushing = true;
  try {
    const stale = new Set(outbox.filter(o => o.tried && o.state !== 'error').map(o => o.conv));
    for (const id of stale) await sync(id);
    let it;
    while (online && (it = outbox.find(o => o.state === 'wait'))) {
      it.state = 'sending'; if (cur === it.conv) renderMsgs('keep');
      try {
        if (it.file && !it.attId) {
          it.attId = await new Promise((ok, no) => { uploads.set(it.file.id, {ok, no}); N.upload(it.file.id, it.conv); });
          saveOutbox();
        }
        it.tried = true; saveOutbox();
        const r = it.poll ? await call('ha_chat/poll_create', {conversation_id: it.conv, question: it.text, options: it.poll.options, multiple: it.poll.multiple, anonymous: it.poll.anonymous, closes_at: it.poll.hours ? Date.now() / 1000 + it.poll.hours * 3600 : null})
          : await call('ha_chat/send', Object.assign({conversation_id: it.conv, text: it.text || '', reply_to: it.reply ? it.reply.id : null, attachment_id: it.attId || null}, it.loc ? {location: it.loc} : null));
        if (outbox.includes(it)) dropOut(it);
        if (cur === it.conv && !cached(it.conv).some(m => m.id === r.message_id)) await sync(it.conv);
      } catch (e) {
        if (!outbox.includes(it)) continue;
        if (['offline', 'timeout', 'net'].includes(e.code)) { it.state = 'wait'; saveOutbox(); break; }
        it.state = 'error'; it.err = e.message; saveOutbox();
      }
      if (cur === it.conv) renderMsgs('keep');
    }
  } catch (e) { /* nächster Versuch nach dem Verbinden */ }
  flushing = false; if (cur) renderMsgs('keep');
  if (outbox.some(o => o.state === 'wait')) setTimeout(() => { if (online) flush(); }, 4000);
}
outbox.forEach(o => { if (o.state === 'sending') o.state = 'wait'; });

/* ---------- Zeiten und Texte ---------- */
const hm = t => new Date(t * 1000).toLocaleTimeString('de-DE', {hour: '2-digit', minute: '2-digit'});
const dayNo = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x.getTime(); };
function dayName(t) {
  const n = Math.round((dayNo(Date.now()) - dayNo(t * 1000)) / 864e5), d = new Date(t * 1000);
  return n <= 0 ? 'Heute' : n === 1 ? 'Gestern' : n < 7 ? d.toLocaleDateString('de-DE', {weekday: 'long'}) : d.toLocaleDateString('de-DE', {day: 'numeric', month: 'long', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric'});
}
const shortTime = t => dayNo(t * 1000) === dayNo(Date.now()) ? hm(t) : Math.round((dayNo(Date.now()) - dayNo(t * 1000)) / 864e5) < 7 ? dayName(t) : new Date(t * 1000).toLocaleDateString('de-DE', {day: '2-digit', month: '2-digit', year: '2-digit'});
/* Sprachnachrichten erkennt die App am Dateinamen, darin steht auch die Dauer (Recorder.java) */
const VOICE = /^Sprachnachricht (\d+)m(\d\d)s\./;
const isVoice = a => !!a && (a.mime || '').startsWith('audio/') && VOICE.test(a.filename || a.name || '');
const voiceSec = a => { const x = (a.filename || a.name || '').match(VOICE); return x ? +x[1] * 60 + +x[2] : 0; };
const mmss = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
const kind = a => { const m = (a && a.mime) || ''; if (isVoice(a)) return 'Sprachnachricht'; return m.startsWith('image/') ? 'Foto' : m.startsWith('video/') ? 'Video' : m.startsWith('audio/') ? 'Audio' : 'Datei'; };
const stripHouse = (t, c) => c && c.is_system ? String(t || '').replace(/^@haus\s+/i, '') : t || '';
function preview(m, c) {
  if (!m) return isSelf(c) ? 'Nachrichten und Dateien nur für dich' : 'Noch keine Nachrichten';
  if (m.deleted) return 'Nachricht gelöscht';
  let t = stripHouse(m.text, c);
  if (m.attachment) t = kind(m.attachment) + (t ? ': ' + t : '');
  else if (m.location) t = 'Standort'; else if (m.poll) t = 'Umfrage: ' + t;
  const who = isSelf(c) ? '' : m.sender_id === me ? 'Du: ' : c && c.is_group && m.sender_id !== HOUSE ? m.sender_name.split(' ')[0] + ': ' : '';
  return who + t;
}
const linkify = t => esc(t).replace(/https?:\/\/[^\s<]+/g, u => { const e = u.match(/(?:[.,;:!?)]|&quot;|&#39;)+$/), c = e ? u.slice(0, -e[0].length) : u; return '<a href="#" data-url="' + c + '">' + c + '</a>' + (e ? e[0] : ''); });
const NUM = ['Keine', 'Eine', 'Zwei', 'Drei', 'Vier', 'Fünf', 'Sechs', 'Sieben', 'Acht', 'Neun', 'Zehn', 'Elf', 'Zwölf'];
function avatar(c, s) {
  const inner = c.is_system ? ICON.house : c.is_group ? ICON.group : isSelf(c) ? ICON.tray : esc((c.name || '?').trim().charAt(0).toUpperCase());
  return `<span class="av${s ? ' s' : ''}">${inner}${c.picture && !c.is_system && !isSelf(c) ? `<img src="${esc(url(c.picture))}" alt="">` : ''}</span>`;
}
document.addEventListener('error', e => { if (e.target.tagName === 'IMG' && e.target.closest('.av')) e.target.remove(); }, true);

/* ---------- Chatliste und Plaudi ---------- */
const muted = c => c.muted_until && (c.muted_until < 0 || c.muted_until * 1000 > Date.now());
const TIPS = ['Halte eine Nachricht gedrückt, dann kannst du antworten oder reagieren.', 'Frag das Haus: „Wie warm ist es im Wohnzimmer?“', 'Ohne Netz schreibst du einfach weiter. Ich sende es, sobald die App wieder verbunden ist.', 'Alle Nachrichten liegen bei dir zu Hause.', 'Fotos teilst du auch direkt aus der Galerie mit mir.', 'Tipp oben auf den Namen, um einen Chat stummzuschalten.'];
function renderHero(tip) {
  const un = convs.reduce((a, c) => a + (muted(c) ? 0 : c.unread), 0), b = $('#buddy');
  b.classList.toggle('wait', !online); b.classList.toggle('sleep', online && !un);
  const last = convs.filter(c => c.unread && !muted(c))[0];
  let t, s;
  if (blocked) { t = 'Kein Zugriff'; s = blocked; }
  else if (!online && everOnline || !online && retry > 1) { t = 'Keine Verbindung'; s = 'Ich versuche es weiter. Lesen und Schreiben geht trotzdem.'; }
  else if (!online) { t = 'Einen Moment'; s = 'Verbinde mit deinem Zuhause.'; }
  else if (un) { t = (NUM[un] || un) + (un === 1 ? ' neue Nachricht' : ' neue Nachrichten'); s = last ? 'Zuletzt von ' + (last.last_message ? (last.last_message.sender_id === HOUSE ? 'Haus' : last.last_message.sender_name) : cname(last)) : ''; }
  else { t = 'Alles gelesen'; s = 'Gerade ist es ruhig.'; }
  $('#sayT').textContent = t; $('#sayS').textContent = tip || s;
}
$('#buddy').addEventListener('click', () => { const b = $('#buddy'); b.classList.remove('poke'); void b.getBoundingClientRect(); b.classList.add('poke'); renderHero(TIPS[Math.floor(Math.random() * TIPS.length)]); setTimeout(() => b.classList.remove('poke'), 500); });
let query = '', found = null, searchT;
function rowHtml(c) {
  const t = typing.get(c.id), m = c.last_message;
  return `<button class="row" data-c="${c.id}">${avatar(c)}<span class="m"><span class="n" style="display:block">${esc(cname(c))}</span><span class="p${t ? ' typing' : ''}" style="display:block">${t ? esc(c.is_group && !c.is_system ? t.name + ' schreibt' : 'schreibt gerade') : esc(preview(m, c))}</span></span>` +
    `<span class="r"><span class="t">${m ? esc(shortTime(m.created_at)) : ''}</span>${c.unread ? `<span class="cnt${muted(c) ? ' mute' : ''}" aria-label="${c.unread} ungelesen">${c.unread > 99 ? '99+' : c.unread}</span>` : ''}</span></button>`;
}
/* Einzelchats ohne sichtbare Nachricht stehen nicht in der Liste. Schreibt jemand, sind sie wieder da. */
const listed = c => isSelf(c) || c.is_group || c.is_system || c.last_message || c.unread || drafts.has(c.id) || outbox.some(o => o.conv === c.id);
const selfFirst = l => l.filter(isSelf).concat(l.filter(c => !isSelf(c)));
function renderList() {
  const q = query.trim().toLowerCase();
  let h = selfFirst(convs).filter(c => !q ? listed(c) : cname(c).toLowerCase().includes(q) || c.members.some(m => m.user_id !== me && m.name.toLowerCase().includes(q))).map(rowHtml).join('');
  if (q) {
    if (h) h = '<div class="lab">Chats</div>' + h;
    if (found && found.length) h += '<div class="lab">Nachrichten</div>' + found.map(m => `<button class="row" data-c="${m.conversation_id}" data-m="${m.id}"><span class="m"><span class="n" style="display:block">${esc(m.conversation_is_system ? 'Haus' : isSelf(conv(m.conversation_id)) ? 'Meine Ablage' : m.conversation_name)}</span><span class="p" style="display:block">${esc(preview(m, {is_group: true, is_system: m.conversation_is_system}))}</span></span><span class="r"><span class="t">${esc(shortTime(m.created_at))}</span></span></button>`).join('');
    if (!h) h = `<div class="empty">${online ? 'Nichts gefunden.' : 'Ohne Verbindung durchsuche ich nur die Namen.'}</div>`;
  } else if (!h) h = `<div class="empty">${everOnline ? 'Noch keine Chats. Tippe oben auf das Plus.' : 'Deine Chats erscheinen, sobald die Verbindung steht.'}</div>`;
  $('#list').innerHTML = h;
  $$('#nav button').forEach(b => { if (b.dataset.v === 'house') b.classList.toggle('new', convs.some(c => c.is_system && c.unread && !muted(c))); });
  renderHero();
}
let listT, listHeld = false;
$('#list').addEventListener('touchstart', e => { listHeld = false; const r = e.target.closest('.row[data-c]:not([data-m])'); if (r) listT = setTimeout(() => { listHeld = true; N.tick(); infoSheet(conv(+r.dataset.c)); }, 480); }, {passive: true});
for (const ev of ['touchend', 'touchmove', 'touchcancel']) $('#list').addEventListener(ev, () => clearTimeout(listT), {passive: true});
$('#list').addEventListener('contextmenu', e => { e.preventDefault(); if ('ontouchstart' in window) return; const r = e.target.closest('.row[data-c]:not([data-m])'); if (r) infoSheet(conv(+r.dataset.c)); });
$('#list').addEventListener('click', e => { if (listHeld) { listHeld = false; return; } const r = e.target.closest('.row'); if (r) openChat(+r.dataset.c, r.dataset.m ? +r.dataset.m : 0); });
$('#searchBtn').addEventListener('click', () => { const b = $('#searchBox'); b.hidden = !b.hidden; $('#hero').hidden = !b.hidden; if (b.hidden) { query = ''; found = null; $('#search').value = ''; renderList(); } else $('#search').focus(); });
$('#search').addEventListener('input', e => {
  query = e.target.value; found = null; renderList(); clearTimeout(searchT);
  const q = query.trim(); if (q.length < 2) return;
  searchT = setTimeout(async () => { try { const r = await call('ha_chat/search', {query: q, limit: 40}); if (query.trim() === q) { found = r; renderList(); } } catch (x) {} }, 300);
});
function renderStatus() {
  renderHero(); const o = $('#offline'); o.hidden = online || !(everOnline || retry > 1);
  o.textContent = 'Keine Verbindung. Nachrichten werden nachgesendet.'; renderHead();
}
function renderAll() { renderList(); renderStatus(); if (cur) { renderHead(); renderMsgs('keep'); } if (view === 'set') renderSettings(); if (view === 'files') loadFiles(true); }

/* ---------- Chat ---------- */
const box = $('#msgs');
const atEnd = () => box.scrollHeight - box.scrollTop - box.clientHeight < 80;
const drafts = new Map();
async function openChat(id, jump) {
  const c = conv(id); if (!c) return;
  if (cur && cur !== id) leaveDraft();
  stopVoice();
  cur = id; reply = null; editing = null; files = [];
  const mine = c.members.find(m => m.user_id === me); newFrom = c.unread && mine ? mine.last_read : 0;
  $('#chat').hidden = false; $('#chatSearch').hidden = true; $('#cq').value = ''; chatHits = null;
  $('#input').value = drafts.get(id) || ''; $('#input').placeholder = c.is_system ? (assist ? 'Das Haus fragen' : 'Nachricht an alle') : 'Nachricht';
  grow(); renderQuote(); renderFiles(); renderHead(); renderMsgs('end'); sendFocus();
  if (jump) return jumpTo(id, jump);
  if (online) try { await sync(id); if (cur === id && newFrom) renderMsgs('new'); } catch (e) {}
}
function leaveDraft() { if (rec && !rec.send) recDrop(); const t = $('#input').value; if (t.trim() && !editing) drafts.set(cur, t); else drafts.delete(cur); files.forEach(f => N.dropFile(f.id)); files = []; }
function closeChat() { leaveDraft(); stopVoice(); cur = null; reply = editing = null; $('#chat').hidden = true; sendFocus(); renderList(); }
const leaveChat = () => rec && !rec.send ? confirmSheet('Deine Aufnahme ist noch nicht gesendet und wird verworfen.', 'Verwerfen', closeChat) : closeChat();
$('#chatBack').addEventListener('click', leaveChat);
function lastSeen(c) {
  const p = presence[c.other_id]; if (!p || p.hidden) return '';
  if (p.online) return 'online';
  return p.last_seen ? 'zuletzt ' + (dayNo(p.last_seen * 1000) === dayNo(Date.now()) ? 'um ' + hm(p.last_seen) : shortTime(p.last_seen)) : '';
}
function renderHead() {
  if (!cur) return; const c = conv(cur); if (!c) return;
  $('#chatName').textContent = c.is_system ? 'Haus' : cname(c); $('#chatAv').innerHTML = avatar(c, true);
  const t = typing.get(cur), s = $('#chatSub'); s.classList.toggle('typing', !!t);
  s.textContent = t ? (c.is_group && !c.is_system ? t.name + ' schreibt' : 'schreibt gerade') : !online ? 'nicht verbunden' : c.is_system ? 'Meldungen und Fragen' : c.is_group ? c.members.map(m => m.user_id === me ? 'Du' : m.name.split(' ')[0]).join(', ') : isSelf(c) ? 'nur für dich' : lastSeen(c);
  s.hidden = !s.textContent;
  const hs = convs.filter(x => x.is_system).sort((a, b) => a.personal - b.personal), ht = $('#houseTabs');
  ht.hidden = !(c.is_system && hs.length > 1);
  if (!ht.hidden) ht.innerHTML = hs.map(x => `<button class="chip${x.id === cur ? ' on' : ''}" data-h="${x.id}">${x.personal ? 'Nur für dich' : 'Für alle'}${x.unread && x.id !== cur ? ' · ' + x.unread : ''}</button>`).join('');
}
$('#houseTabs').addEventListener('click', e => { const b = e.target.closest('[data-h]'); if (b && +b.dataset.h !== cur) openChat(+b.dataset.h); });
function renderTyping(id) { if (cur === id) renderHead(); if (view === 'chats') renderList(); }
let chatHits = null, flash = 0;
function body(m, c) {
  if (m.deleted) return 'Nachricht gelöscht';
  let h = '';
  if (m.important) h += '<div class="imp">Wichtig</div>';
  if (m.forwarded) h += '<div class="meta" style="text-align:left;margin:0 0 3px">Weitergeleitet</div>';
  if (m.reply) h += `<button class="q" data-jump="${m.reply.id}"><b>${esc(uname(m.reply.sender_id))}</b><span>${m.reply.deleted ? 'Nachricht gelöscht' : esc(stripHouse(m.reply.text, c) || (m.reply.has_attachment ? 'Anhang' : 'Standort'))}</span></button>`;
  const a = m.attachment;
  if (a) {
    const u = esc(url(a.url)), k = kind(a);
    if (k === 'Foto') h += `<img class="pic" src="${u}" alt="Foto" loading="lazy" data-view="img">`;
    else if (k === 'Video') h += `<div class="vid" data-view="video"><video class="pic" src="${u}#t=0.1" preload="metadata" playsinline></video></div>`;
    else if (k === 'Sprachnachricht') h += voiceHtml(a, m.id);
    else if (k === 'Audio') h += `<audio controls preload="none" src="${u}"></audio>`;
    else h += `<button class="file" data-dl="1">${ICON.file}<span>${esc(a.filename)}<small>${fmtB(a.size)} · antippen zum Laden</small></span></button>`;
  }
  if (m.location) h += locHtml(m.location, m);
  const t = stripHouse(m.text, c); if (t) h += `<div class="txt${m.poll ? ' ask' : ''}">${linkify(t)}</div>`;
  if (m.poll) h += pollHtml(m.poll, m.id);
  if (m.buttons && m.buttons.length) {
    if (m.answer) h += `<div class="ans">${esc(m.answer.user_id === me ? 'Du' : m.answer.user_name)}: ${esc(m.answer.title)}</div>`;
    else h += '<div class="btns">' + m.buttons.map((b, i) => `<button data-btn="${i}">${esc(b)}</button>`).join('') + '</div>';
  }
  if (m.reactions && m.reactions.length) h += '<div class="re">' + reGroup(m).map(r => `<button class="${r.me ? 'me' : ''}" data-re="${esc(r.e)}">${esc(r.e)}${r.n > 1 ? ' ' + r.n : ''}</button>`).join('') + '</div>';
  return h;
}
const fmtB = b => b < 1048576 ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b / 1048576).toFixed(1).replace('.', ',') + ' MB';
function voiceHtml(a, id) {
  const s = voiceSec(a);
  return `<div class="vo"${id ? ` data-vo="${id}"` : ''} data-s="${s}"><button class="vo-b" aria-label="Abspielen"${id ? '' : ' disabled'}><svg viewBox="0 0 24 24"><path class="pl" d="M8 5l11 7-11 7z"/><path class="pa" d="M8 5v14M16 5v14"/></svg></button><input type="range" min="0" max="1000" value="0" aria-label="Stelle"${id ? '' : ' disabled'}><span>${mmss(s)}</span></div>`;
}
/* Umfrage: votes merkt sich die eigene Wahl, bis Home Assistant sie bestätigt */
const votes = new Map(); // Nachricht -> {set, n: laufende Aufrufe}
const pollOver = p => p.closed || !!p.closes_at && p.closes_at * 1000 <= Date.now();
const pollMine = m => new Set(m.poll.options.map((o, i) => o.mine ? i : -1).filter(i => i >= 0));
function pollHtml(p, id) {
  const over = pollOver(p), w = votes.get(id), n = p.options.map((o, i) => (o.count || 0) - (w && o.mine ? 1 : 0) + (w && w.set.has(i) ? 1 : 0)), max = Math.max(1, ...n), all = Math.max(1, p.voters || 0);
  const info = [over ? 'Beendet' : p.closes_at ? 'Endet ' + (dayNo(p.closes_at * 1000) === dayNo(Date.now()) ? 'heute um ' : 'am ' + new Date(p.closes_at * 1000).toLocaleDateString('de-DE', {day: 'numeric', month: 'long'}) + ' um ') + hm(p.closes_at) : '', id ? (p.voters ? p.voters + (p.voters === 1 ? ' Person hat' : ' Personen haben') + ' abgestimmt' : 'Noch keine Stimmen') : '', p.multiple && !over ? 'Mehrere Antworten möglich' : '', p.anonymous ? 'Anonym' : ''].filter(Boolean).join(' · ');
  return '<div class="poll">' + p.options.map((o, i) => {
    const mine = w ? w.set.has(i) : !!o.mine, who = (o.voters || []).join(', ');
    return `<button class="po${mine ? ' mine' : ''}${p.multiple ? ' multi' : ''}${over && n[i] && n[i] === max ? ' win' : ''}" data-po="${i}" aria-pressed="${mine}"${over || !id ? ' disabled' : ''}><i class="po-k"></i><span class="po-t">${esc(o.title)}${who ? `<small>${esc(who)}</small>` : ''}</span><b>${n[i] || ''}</b><i class="po-b"><i style="width:${Math.min(100, Math.round(n[i] / all * 100))}%"></i></i></button>`;
  }).join('') + `</div><div class="ans">${esc(info)}</div>`;
}
async function vote(m, i) {
  const w = votes.get(m.id) || {set: pollMine(m), n: 0}, had = w.set.has(i);
  if (!online) return toast('Zum Abstimmen brauche ich eine Verbindung.');
  if (!m.poll.multiple) w.set.clear(); had ? w.set.delete(i) : w.set.add(i);
  w.n++; votes.set(m.id, w); renderMsgs('keep');
  try { await call('ha_chat/poll_vote', {message_id: m.id, options: [...w.set]}); } catch (e) { fail(e); if (w.n === 1 && online) sync(m.conversation_id).catch(() => {}); }
  if (!--w.n) { votes.delete(m.id); if (cur) renderMsgs('keep'); }
}
/* Standort */
const accText = a => a == null ? '' : 'auf etwa ' + (a < 1000 ? Math.max(1, Math.round(a)) + ' m' : (a / 1000).toFixed(1).replace('.', ',') + ' km') + ' genau';
function locHtml(l, m) {
  const old = m && l.ts && m.created_at - l.ts > 300 ? 'Stand ' + (dayNo(l.ts * 1000) === dayNo(m.created_at * 1000) ? '' : shortTime(l.ts) + ' ') + hm(l.ts) : '';
  return `<${m ? 'button' : 'span'} class="file"${m ? ` data-map="${+l.lat},${+l.lon}"` : ''}>${ICON.pin}<span>Standort<small>${[accText(l.acc), old, m ? 'antippen für die Karte' : ''].filter(Boolean).join(' · ')}</small></span></${m ? 'button' : 'span'}>`;
}
function reGroup(m) { const g = {}; for (const r of m.reactions) { const e = r.emoji, u = r.user_id; g[e] = g[e] || {e, n: 0, me: false}; g[e].n++; if (u === me) g[e].me = true; } return Object.values(g); }
/* Nur Geändertes neu zeichnen, damit Bilder nicht flackern und Töne weiterlaufen */
let drawn = new Map();
function patch(parts) {
  const next = new Map(); let at = box.firstChild; const tpl = document.createElement('template');
  for (const [k, h] of parts) {
    let d = drawn.get(k);
    if (!d || d.h !== h || d.c !== cur || d.el.parentNode !== box) { tpl.innerHTML = h; d = {h, c: cur, el: tpl.content.firstElementChild}; }
    next.set(k, d);
    if (d.el === at) at = at.nextSibling; else box.insertBefore(d.el, at);
  }
  while (at) { const n = at.nextSibling; at.remove(); at = n; }
  drawn = next; paintVoice();
}
function renderMsgs(mode) {
  const c = conv(cur); if (!c) return;
  const l = chatHits || cached(cur), top = box.scrollTop, height = box.scrollHeight;
  const parts = [['push', '<div class="push"></div>']], add = (k, x) => parts.push([k, x]); let day = 0, prev = null, marked = false;
  if (!l.length && !outbox.some(o => o.conv === cur)) add('empty', `<div class="empty">${chatHits ? 'Nichts gefunden.' : c.is_system ? 'Hier meldet sich dein Haus. Du kannst es auch etwas fragen.' : isSelf(c) ? 'Schick dir selbst Nachrichten, Fotos und Dateien. Aus anderen Chats holst du etwas hierher, indem du es gedrückt hältst.' : 'Schreib die erste Nachricht.'}</div>`);
  const readers = c.members.filter(m => m.user_id !== me);
  for (const m of l) {
    const d = dayNo(m.created_at * 1000); if (d !== day) { day = d; prev = null; add('d' + d, `<div class="day">${esc(dayName(m.created_at))}</div>`); }
    if (newFrom && !marked && m.id > newFrom && m.sender_id !== me && !chatHits) { marked = true; prev = null; add('new', '<div class="day new" id="newMark">Neue Nachrichten</div>'); }
    const out = m.sender_id === me, cont = prev && prev.sender_id === m.sender_id && m.created_at - prev.created_at < 300;
    const read = out && readers.length && readers.every(r => (r.last_read || 0) >= m.id);
    add('m' + m.id, `<div class="b ${out ? 'out' : 'in'}${cont ? ' cont' : ''}${m.deleted ? ' gone' : ''}${m.sender_id === HOUSE ? ' house' : ''}${flash === m.id ? ' flash' : ''}" data-id="${m.id}">` +
      (!out && c.is_group && !cont ? `<div class="who">${esc(uname(m.sender_id) === 'Unbekannt' ? m.sender_name : uname(m.sender_id))}</div>` : '') + body(m, c) +
      `<div class="meta">${m.edited_at && !m.deleted ? 'bearbeitet · ' : ''}${hm(m.created_at)}${out && !m.deleted && !c.is_system && !isSelf(c) ? (read ? ' · gelesen' : ' · gesendet') : ''}</div></div>`);
    prev = m;
  }
  if (!chatHits) for (const o of outbox) if (o.conv === cur) {
    add(o.lid, `<div class="b out" data-lid="${o.lid}">` + (o.reply ? `<span class="q"><b>${esc(o.reply.who)}</b><span>${esc(o.reply.text)}</span></span>` : '') +
      (o.file ? (isVoice(o.file) ? voiceHtml(o.file) : o.file.thumb ? `<div class="${kind(o.file) === 'Video' ? 'vid' : ''}"><img class="pic" src="${o.file.thumb}" alt="${kind(o.file)}"></div>` : `<span class="file">${ICON.file}<span>${esc(o.file.name)}<small>${fmtB(o.file.size)}</small></span></span>`) : '') +
      (o.loc ? locHtml(o.loc) : '') + (o.text ? `<div class="txt${o.poll ? ' ask' : ''}">${linkify(stripHouse(o.text, c))}</div>` : '') + (o.poll ? pollHtml({options: o.poll.options.map(t => ({title: t})), multiple: o.poll.multiple, anonymous: o.poll.anonymous}) : '') +
      `<div class="meta">${o.state === 'error' ? '<span class="err">Nicht gesendet, antippen</span>' : o.state === 'sending' ? (o.pct && !o.attId ? o.pct + ' %' : 'wird gesendet') : 'wartet auf Verbindung'}</div></div>`);
  }
  patch(parts);
  const nm = $('#newMark');
  if (mode === 'end') box.scrollTop = box.scrollHeight;
  else if (mode === 'new' && nm) box.scrollTop = Math.max(0, nm.offsetTop - box.offsetTop - 60);
  else if (mode === 'top') box.scrollTop = top + box.scrollHeight - height;
  else box.scrollTop = top + 2 >= height - box.clientHeight ? box.scrollHeight : top;
  $('#toEnd').hidden = atEnd();
}
/* Bilder und Videos laden nach und machen den Verlauf länger: unten bleiben */
for (const ev of ['load', 'loadedmetadata']) box.addEventListener(ev, e => { if (/^(IMG|VIDEO)$/.test(e.target.tagName) && box.scrollHeight - box.scrollTop - box.clientHeight < e.target.offsetHeight + 90 && !flash) box.scrollTop = box.scrollHeight; }, true);
let loadingOld = false;
box.addEventListener('scroll', async () => {
  $('#toEnd').hidden = atEnd();
  if (box.scrollTop > 120 || loadingOld || chatHits || !online || !more.get(cur)) return;
  const id = cur, l = cached(id); if (!l.length) return;
  loadingOld = true;
  try { const o = await call('ha_chat/messages', {conversation_id: id, before: l[0].id, limit: 50}); more.set(id, o.length === 50); if (o.length) { msgs.set(id, o.concat(cached(id))); if (cur === id) renderMsgs('top'); } } catch (e) {}
  loadingOld = false;
});
$('#toEnd').addEventListener('click', () => { if (gap) { gap = false; sync(cur).then(() => renderMsgs('end')).catch(() => {}); } box.scrollTo({top: box.scrollHeight, behavior: 'smooth'}); });
let gap = false;
async function jumpTo(id, mid) {
  if (chatHits) { chatHits = null; $('#chatSearch').hidden = true; $('#cq').value = ''; }
  if (!cached(id).some(m => m.id === mid)) {
    /* Lücke schließen: ältere Seiten laden, bis die Stelle da ist */
    try {
      if (!cached(id).length) await sync(id);
      for (let i = 0; i < 12 && cur === id && !cached(id).some(m => m.id === mid); i++) {
        const o = await call('ha_chat/messages', {conversation_id: id, before: cached(id)[0].id, limit: 200}); if (!o.length) break;
        msgs.set(id, o.concat(cached(id))); more.set(id, o.length === 200);
      }
    } catch (e) { return toast('Ohne Verbindung komme ich nicht so weit zurück.'); }
  }
  if (cur !== id) return;
  flash = mid; renderMsgs('keep'); const el = box.querySelector(`[data-id="${mid}"]`);
  if (!el) { flash = 0; return toast('Diese Nachricht finde ich nicht mehr.'); }
  el.scrollIntoView({block: 'center'}); setTimeout(() => { flash = 0; const x = box.querySelector('.flash'); if (x) x.classList.remove('flash'); }, 1600);
}
$('#chatSearchBtn').addEventListener('click', () => { const b = $('#chatSearch'); b.hidden = !b.hidden; if (b.hidden) { chatHits = null; $('#cq').value = ''; renderMsgs('end'); } else $('#cq').focus(); });
$('#cq').addEventListener('input', e => {
  clearTimeout(searchT); const q = e.target.value.trim(), id = cur;
  if (q.length < 2) { if (chatHits) { chatHits = null; renderMsgs('end'); } return; }
  searchT = setTimeout(async () => { try { const r = await call('ha_chat/search', {query: q, conversation_id: id, limit: 60}); if (cur === id && $('#cq').value.trim() === q) { chatHits = r.sort((a, b) => a.id - b.id); renderMsgs('end'); } } catch (x) { toast('Suchen geht nur mit Verbindung.'); } }, 300);
});

/* Antippen und Halten */
const msgOf = el => { const b = el.closest('.b[data-id]'); return b ? (chatHits || cached(cur)).find(m => m.id === +b.dataset.id) : null; };
box.addEventListener('click', async e => {
  if (held) { held = false; return; }
  const u = e.target.closest('[data-url]'); if (u) { e.preventDefault(); return N.openUrl(u.dataset.url); }
  const lid = e.target.closest('[data-lid]'); if (lid) return outSheet(lid.dataset.lid);
  const m = msgOf(e.target); if (!m) return;
  if (chatHits) return jumpTo(cur, m.id);
  const j = e.target.closest('[data-jump]'); if (j) return jumpTo(cur, +j.dataset.jump);
  const vb = e.target.closest('[data-vo]'); if (vb) { if (e.target.closest('.vo-b')) playVoice(m); return; }
  const re = e.target.closest('[data-re]'); if (re) return react(m, re.dataset.re);
  const po = e.target.closest('[data-po]'); if (po) return vote(m, +po.dataset.po);
  const mp = e.target.closest('[data-map]'); if (mp) return N.openMap(...mp.dataset.map.split(',').map(Number));
  const bt = e.target.closest('[data-btn]'); if (bt) return press(m, +bt.dataset.btn);
  if (e.target.closest('[data-dl]')) { N.download(url(m.attachment.url), m.attachment.filename, m.attachment.mime || ''); return; }
  const v = e.target.closest('[data-view]'); if (v) return openViewer(m, v.dataset.view);
});
let holdT, held = false;
box.addEventListener('touchstart', e => { held = false; const m = msgOf(e.target); if (!m || m.deleted || chatHits) return; holdT = setTimeout(() => { held = true; N.tick(); msgSheet(m); }, 420); }, {passive: true});
for (const ev of ['touchend', 'touchmove', 'touchcancel']) box.addEventListener(ev, () => clearTimeout(holdT), {passive: true});
box.addEventListener('contextmenu', e => { e.preventDefault(); if ('ontouchstart' in window && held) return; const m = msgOf(e.target); if (m && !m.deleted) msgSheet(m); });
const fail = e => toast(e.code === 'offline' || e.code === 'timeout' ? 'Dafür brauche ich eine Verbindung.' : e.message);
const react = (m, emoji) => call('ha_chat/react', {message_id: m.id, emoji}).catch(fail);
async function press(m, i) {
  const ask = (m.confirms || [])[i];
  const go = () => { $$(`.b[data-id="${m.id}"] .btns button`).forEach(b => b.disabled = true); call('ha_chat/press', {message_id: m.id, index: i}).catch(e => { fail(e); renderMsgs('keep'); }); };
  ask ? confirmSheet(ask, m.buttons[i], go) : go();
}
function msgSheet(m) {
  const own = m.sender_id === me, c = conv(cur), mineRe = new Set((m.reactions || []).filter(r => r.user_id === me).map(r => r.emoji));
  openSheet('Nachricht', `<div class="emo">${reactions.map(r => `<button data-e="${esc(r)}" class="${mineRe.has(r) ? 'me' : ''}" aria-label="Mit ${esc(r)} reagieren">${esc(r)}</button>`).join('')}</div>` +
    '<button class="act" data-a="reply">Antworten</button>' + (m.text ? '<button class="act" data-a="copy">Text kopieren</button>' : '') +
    (m.attachment ? '<button class="act" data-a="keep">In Ordner ablegen</button><button class="act" data-a="save">Auf dem Handy speichern</button>' : '') + (own && m.text && !m.poll ? '<button class="act" data-a="edit">Bearbeiten</button>' : '') +
    (m.poll && m.poll.can_close && !pollOver(m.poll) ? '<button class="act" data-a="close">Umfrage beenden</button>' : '') +
    (!isSelf(c) && !m.poll && !m.deleted && convs.some(isSelf) ? '<button class="act" data-a="self">In Meine Ablage</button>' : '') +
    (isSelf(c) ? '' : '<button class="act" data-a="hide">Nur bei mir ausblenden</button>') + (own ? `<button class="act red" data-a="del">${isSelf(c) ? 'Löschen' : 'Für alle löschen'}</button>` : ''), t => {
    const e = t.closest('[data-e]'); if (e) { closeSheet(); return react(m, e.dataset.e); }
    const a = t.closest('[data-a]'); if (!a) return; closeSheet();
    switch (a.dataset.a) {
      case 'reply': reply = {id: m.id, who: uname(m.sender_id), text: stripHouse(m.text, c) || (m.attachment ? kind(m.attachment) : 'Standort')}; editing = null; renderQuote(); return $('#input').focus();
      case 'copy': N.copy(stripHouse(m.text, c)); return;
      case 'self': return selfSheet(m);
      case 'keep': return keepSheet(m.attachment);
      case 'save': return N.download(url(m.attachment.url), m.attachment.filename, m.attachment.mime || '');
      case 'edit': editing = m; reply = null; $('#input').value = stripHouse(m.text, c); grow(); renderQuote(); return $('#input').focus();
      case 'close': return confirmSheet('Danach kann niemand mehr abstimmen. Das Ergebnis bleibt sichtbar.', 'Umfrage beenden', () => call('ha_chat/poll_close', {message_id: m.id}).catch(fail));
      case 'hide': return confirmSheet('Diese Nachricht verschwindet nur bei dir.', 'Ausblenden', () => call('ha_chat/hide', {message_id: m.id}).catch(fail));
      case 'del': return confirmSheet((isSelf(c) ? 'Die Nachricht wird gelöscht.' : 'Die Nachricht wird bei allen gelöscht.') + ' Das lässt sich nicht rückgängig machen.', 'Löschen', () => call('ha_chat/delete', {message_id: m.id}).catch(fail));
    }
  });
}
function outSheet(lid) {
  const it = outbox.find(o => o.lid === lid); if (!it || it.state === 'sending') return;
  openSheet('Noch nicht gesendet', (it.err ? `<p>${esc(it.err)}</p>` : '') + '<button class="act" data-a="again">Erneut senden</button><button class="act red" data-a="drop">Verwerfen</button>', t => {
    const a = t.closest('[data-a]'); if (!a) return; closeSheet();
    if (a.dataset.a === 'drop') { dropOut(it); return renderMsgs('keep'); }
    it.state = 'wait'; it.err = ''; saveOutbox(); renderMsgs('keep'); online ? flush() : connect();
  });
}

/* Schreiben */
const inp = $('#input');
function grow() { inp.style.height = '44px'; inp.style.height = Math.min(132, inp.scrollHeight + 2) + 'px';
  const empty = !inp.value.trim() && !files.length, c = conv(cur), mic = empty && !vid && !editing && !!c && !c.is_system;
  $('#micBtn').hidden = !mic; $('#sendBtn').hidden = mic; $('#sendBtn').disabled = empty || !!vid && vid.conv === cur;
}
let typedAt = 0;
inp.addEventListener('input', () => { grow(); if (online && inp.value.trim() && Date.now() - typedAt > 3500) { typedAt = Date.now(); call('ha_chat/typing', {conversation_id: cur}).catch(() => {}); } });
inp.addEventListener('focus', () => setTimeout(() => { if (cur && !chatHits) box.scrollTop = box.scrollHeight; }, 250));
function renderQuote() {
  const q = $('#quote'), x = editing || reply; q.hidden = !x; if (!x) return;
  q.innerHTML = `<div><b>${editing ? 'Nachricht bearbeiten' : esc(reply.who)}</b><span>${esc(editing ? editing.text : reply.text)}</span></div><button class="ring-btn small" id="qx" aria-label="Verwerfen"><svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7L7 17"/></svg></button>`;
  $('#qx').onclick = () => { if (editing) inp.value = ''; reply = editing = null; grow(); renderQuote(); };
}
$('#sendBtn').addEventListener('mousedown', e => e.preventDefault());
$('#sendBtn').addEventListener('click', () => {
  let t = inp.value.trim(); const c = conv(cur); if (!c || (!t && !files.length)) return;
  if (c.is_system && assist && t && !/^[@/]/.test(t) && !files.length) t = '@Haus ' + t;
  if (editing) {
    const m = editing; if (!t) return;
    return call('ha_chat/edit', {message_id: m.id, text: t}).then(() => { if (editing === m) { editing = null; inp.value = ''; grow(); renderQuote(); } }).catch(fail);
  }
  newFrom = 0;
  if (files.length) files.forEach((f, i) => enqueue({conv: cur, text: i ? '' : t, reply: i ? null : reply, file: f}));
  else enqueue({conv: cur, text: t, reply});
  files = []; reply = null; inp.value = ''; drafts.delete(cur); grow(); renderQuote(); renderFiles();
});
function attSheet() {
  if (editing) return toast('Beim Bearbeiten geht kein Anhang.');
  openSheet('Anhängen', '<button class="act" data-a="photo">Foto oder Video auswählen</button><button class="act" data-a="camera">Foto aufnehmen</button><button class="act" data-a="video">Video aufnehmen<small>Bis zu drei Minuten</small></button><button class="act" data-a="file">Datei auswählen</button>' + (feats.polls === false ? '' : '<button class="act" data-a="poll">Umfrage oder Abstimmung erstellen</button>') + '<button class="act" data-a="loc">Standort senden<small>Einmalig, wo du gerade bist</small></button>', t => { const a = t.closest('[data-a]'); if (!a) return; closeSheet(); if (a.dataset.a === 'poll') return pollSheet(); if (a.dataset.a === 'loc') return locSheet(); if (a.dataset.a === 'video') { if (vid) return toast('Das letzte Video wird noch vorbereitet.'); vidConv = cur; } N.pick(a.dataset.a); });
}
$('#attBtn').addEventListener('click', attSheet);
/* Langer Druck auf Senden oder Mikrofon öffnet dasselbe Menü. Der Klick danach zählt nicht. */
let sendT, sendHeld = false;
const onSend = e => !!e.target.closest('.send'), holdSend = () => { sendHeld = true; N.tick(); attSheet(); };
$('#bar').addEventListener('touchstart', e => { sendHeld = false; clearTimeout(sendT); if (onSend(e)) sendT = setTimeout(holdSend, 450); }, {passive: true});
for (const ev of ['touchend', 'touchmove', 'touchcancel']) $('#bar').addEventListener(ev, () => clearTimeout(sendT), {passive: true});
$('#bar').addEventListener('contextmenu', e => { if (!onSend(e)) return; e.preventDefault(); clearTimeout(sendT); if ($('#sheet').hidden) holdSend(); });
$('#bar').addEventListener('mousedown', () => { if ($('#sheet').hidden) sendHeld = false; });
$('#bar').addEventListener('click', e => { if (sendHeld && onSend(e)) { sendHeld = false; e.stopPropagation(); e.preventDefault(); } }, true);

/* Nach langem Druck liegt das Menü unter dem Finger: Loslassen darf dort nichts auslösen */
document.addEventListener('touchend', e => { if (!sendHeld && !held && !listHeld) return; sendHeld = held = listHeld = false; if (e.cancelable) e.preventDefault(); }, {capture: true, passive: false});

/* ---------- Umfrage erstellen ---------- */
const POLL_MAX = 10, POLL_END = [[0, 'Kein Ende'], [1, 'In 1 Stunde'], [24, 'In 1 Tag'], [168, 'In 1 Woche']];
let pollNew = null; // Entwurf, bleibt erhalten, wenn das Fenster versehentlich zugeht
function pollSheet() {
  const id = cur; if (!id) return;
  if (!pollNew || pollNew.conv !== id) pollNew = {conv: id, q: '', opts: ['', ''], multiple: false, anonymous: false, hours: 0};
  const p = pollNew, field = (v, i) => `<input class="field" data-opt="${i}" maxlength="100" placeholder="Antwort ${i + 1}" value="${esc(v)}" enterkeyhint="next" autocomplete="off">`;
  const sw = (k, t, s) => `<label class="set"><div class="l">${t}<small>${s}</small></div><span class="sw"><input type="checkbox" data-psw="${k}"${p[k] ? ' checked' : ''}><span></span></span></label>`;
  openSheet('Umfrage oder Abstimmung', `<input class="field" id="pollQ" maxlength="300" placeholder="Deine Frage" value="${esc(p.q)}" enterkeyhint="next" autocomplete="off"><div class="fb-l">Antworten</div><div id="pollO">${p.opts.map(field).join('')}</div>` +
    sw('multiple', 'Mehrere Antworten erlauben', 'Jede Person kann mehr als eine Antwort wählen') + sw('anonymous', 'Anonym abstimmen', 'Im Chat steht nur die Zahl der Stimmen, keine Namen') +
    `<div class="fb-l">Ende</div><div class="chips" id="pollE">${POLL_END.map(([h, t]) => `<button class="chip${h === p.hours ? ' on' : ''}" data-h="${h}">${t}</button>`).join('')}</div><button class="btn solid wide" data-a="send">Senden</button>`, t => {
    if (t.dataset.psw) { p[t.dataset.psw] = t.checked; return; }
    const h = t.closest('[data-h]'); if (h) { p.hours = +h.dataset.h; $$('#pollE .chip').forEach(c => c.classList.toggle('on', c === h)); return; }
    if (!t.closest('[data-a=send]')) return;
    const q = p.q.trim(), options = [...new Set(p.opts.map(o => o.trim()).filter(Boolean))];
    if (!q) { toast('Schreib zuerst deine Frage.'); return $('#pollQ').focus(); }
    if (options.length < 2) { toast('Gib mindestens zwei verschiedene Antworten an.'); return $$('#pollO input').find(i => !i.value.trim())?.focus(); }
    pollNew = null; closeSheet(); if (cur === id) newFrom = 0;
    enqueue({conv: id, text: q, poll: {options, multiple: p.multiple, anonymous: p.anonymous, hours: p.hours}});
  });
  $('#pollQ').oninput = e => { p.q = e.target.value; };
  $('#pollO').oninput = e => {
    p.opts[+e.target.dataset.opt] = e.target.value;
    /* Ist das letzte Feld benutzt, kommt ein neues dazu */
    if (p.opts[p.opts.length - 1].trim() && p.opts.length < POLL_MAX) { p.opts.push(''); $('#pollO').insertAdjacentHTML('beforeend', field('', p.opts.length - 1)); }
  };
  $('#sheetBody').onkeydown = e => { if (e.key !== 'Enter' || !e.target.matches('#pollQ,[data-opt]')) return; e.preventDefault(); const l = $$('#pollQ,#pollO input'), n = l[l.indexOf(e.target) + 1]; n ? n.focus() : e.target.blur(); };
}
/* Die Tastatur darf das Feld im Fenster nicht verdecken */
$('#sheetBody').addEventListener('focusin', e => { if (!e.target.matches('.field')) return; setTimeout(() => {
  const d = e.target.getBoundingClientRect().bottom + 20 - (innerHeight - parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sab') || 0)); if (d > 0) $('.sheet-in').scrollTop += d; }, 350); });

/* ---------- Standort senden ---------- */
/* loc: {conv, reply, fix, end}. Java meldet immer genauere Werte, bis das Fenster zugeht oder die Suche endet. */
let loc = null;
function locSheet() {
  if (!cur) return; const l = {conv: cur, reply, fix: null, end: false};
  openSheet('Standort senden', '<div id="locS"></div>', t => {
    const a = t.closest('[data-a]'); if (!a || loc !== l) return;
    if (a.dataset.a === 'map') return N.openMap(l.fix.lat, l.fix.lon);
    if (a.dataset.a === 'again') { l.end = false; l.fix = null; locDraw(); return N.locate(); }
    const f = l.fix; closeSheet(); if (cur === l.conv) { newFrom = 0; if (reply === l.reply) { reply = null; renderQuote(); } }
    enqueue({conv: l.conv, text: '', reply: l.reply, loc: {lat: f.lat, lon: f.lon, acc: f.acc, ts: f.ts, source: 'gps'}});
  });
  loc = l; locDraw(); N.locate();
}
function locDraw() {
  const f = loc.fix;
  $('#locS').innerHTML = f ? `<p>Gefunden, ${accText(f.acc) || 'Genauigkeit unbekannt'}.${loc.end ? '' : ' Ich suche noch genauer.'}${f.fine ? '' : ' Android gibt der App nur den ungefähren Ort.'}</p><button class="btn solid wide" data-a="send">Diesen Standort senden</button><button class="btn wide" data-a="map">Auf der Karte prüfen</button>`
    : loc.end ? '<p>Ich finde deinen Standort gerade nicht. Am Fenster oder draußen klappt es besser.</p><button class="btn solid wide" data-a="again">Noch einmal suchen</button>' : '<p>Ich suche deinen Standort. Das dauert ein paar Sekunden.</p>';
}
function locStop() { if (loc) { loc = null; N.locStop(); } }
window.onLoc = r => {
  if (!loc) return;
  if (r.state === 'fix') { loc.fix = r; return locDraw(); }
  if (r.state === 'end') { loc.end = true; return locDraw(); }
  if (r.state === 'blocked') return openSheet('Standort nicht erlaubt', '<p>Erlaube PlauderWerk in den Android-Einstellungen unter „Berechtigungen“ den Standort. Danach kannst du ihn verschicken.</p><button class="btn solid wide" data-a="set">Einstellungen öffnen</button>', t => { if (t.closest('[data-a]')) { closeSheet(); N.appSettings(); } });
  if (r.state === 'off') return openSheet('Standort ist ausgeschaltet', '<p>Schalte auf dem Handy den Standort ein und versuche es dann noch einmal.</p><button class="btn solid wide" data-a="set">Einstellungen öffnen</button>', t => { if (t.closest('[data-a]')) { closeSheet(); N.locSettings(); } });
  closeSheet(); toast('Ohne Erlaubnis kann ich deinen Standort nicht senden.');
};
window.onPicked = r => {
  if (r.error) toast(r.error);
  const l = r.files || []; if (!l.length) return;
  if (!cur) { pendingShare = {files: l}; return openPending(); }
  files = files.concat(l); renderFiles(); grow();
};
function renderFiles() {
  const f = $('#files'), v = vid && vid.conv === cur; f.hidden = !files.length && !v;
  f.innerHTML = files.map((x, i) => `<div class="fi">${x.thumb ? `<img src="${x.thumb}" alt="">` : esc(x.name)}<button data-x="${i}" aria-label="Entfernen">✕</button></div>`).join('') + (v ? `<div class="fi">Video wird vorbereitet<span id="vidP">${vid.pct} %</span><button data-xv="1" aria-label="Entfernen">✕</button></div>` : '');
}
$('#files').addEventListener('click', e => { if (e.target.closest('[data-xv]')) { vid = null; N.dropVideo(); renderFiles(); return grow(); } const b = e.target.closest('[data-x]'); if (b) { N.dropFile(files.splice(+b.dataset.x, 1)[0].id); renderFiles(); grow(); } });

/* Aufgenommenes Video: wird erst verkleinert, dann hängt es an der Nachricht */
let vid = null, vidConv = 0;
window.onVideo = r => {
  if (r.pct === 0) { vid = {conv: vidConv || cur, pct: 0}; renderFiles(); return grow(); }
  if (!vid) { if (r.file) N.dropFile(r.file.id); return; }
  if (r.pct) { vid.pct = r.pct; const e = $('#vidP'); if (e) e.textContent = r.pct + ' %'; return; }
  const c = vid.conv; vid = null; renderFiles(); grow();
  if (r.error) return toast(r.error);
  /* Inzwischen ein anderer Chat offen: nachfragen, statt es dort anzuhängen */
  if (cur && cur === c) return onPicked({files: [r.file]});
  pendingShare = {files: [r.file]}; openPending();
};

/* ---------- Sprachnachricht aufnehmen ---------- */
/* rec: {conv, on, file, send, reply}. Mit file ist die Aufnahme beendet und wartet auf Senden oder Verwerfen. */
let rec = null;
const BARS = 34;
$('#recW').innerHTML = '<i></i>'.repeat(BARS);
function recUi() {
  const on = !!rec && (rec.on || !!rec.file); $('#rec').hidden = !on; $('#bar').hidden = on; $('#rec').classList.toggle('held', !!(rec && rec.file));
}
$('#micBtn').addEventListener('mousedown', e => e.preventDefault());
$('#micBtn').addEventListener('click', () => { if (rec || !cur) return; stopVoice(); rec = {conv: cur}; N.recStart(); });
$('#recSend').addEventListener('click', () => { if (!rec || rec.send) return; rec.send = true; rec.reply = reply; rec.file ? recSend() : N.recStop(); });
$('#recDrop').addEventListener('click', () => { if (rec && !rec.send) recDrop(); });
function recDrop() { if (!rec) return; rec.file ? N.dropFile(rec.file.id) : N.recCancel(); rec = null; recUi(); grow(); }
function recSend() {
  const {conv: c, file, reply: r} = rec; rec = null; recUi();
  if (cur === c) { newFrom = 0; reply = null; renderQuote(); grow(); }
  enqueue({conv: c, text: '', reply: r, file});
}
window.onRec = r => {
  if (!rec) { if (r.file) N.dropFile(r.file.id); else if (r.state === 'on') N.recCancel(); return; }
  switch (r.state) {
    case 'on': rec.on = true; $('#recT').textContent = '0:00'; $$('#recW i').forEach(i => i.style.height = ''); return recUi();
    case 'level': { const w = $('#recW'), i = w.firstChild; i.style.height = Math.max(3, Math.round(r.level * .26)) + 'px'; w.appendChild(i); $('#recT').textContent = mmss(r.ms / 1000); return; }
    case 'done': rec.file = r.file; if (rec.send) return recSend(); $('#recT').textContent = mmss(voiceSec(r.file)); recUi(); return toast('Die Aufnahme ist beendet. Du kannst sie senden oder verwerfen.');
  }
  rec = null; recUi(); grow();
  if (r.state === 'short') toast('Die Aufnahme war zu kurz.');
  else if (r.state === 'denied') toast('Ohne Mikrofon geht keine Sprachnachricht.');
  else if (r.state === 'blocked') openSheet('Mikrofon nicht erlaubt', '<p>Erlaube PlauderWerk in den Android-Einstellungen unter „Berechtigungen“ das Mikrofon. Danach kannst du Sprachnachrichten aufnehmen.</p><button class="btn solid wide" data-a="set">Einstellungen öffnen</button>', t => { if (t.closest('[data-a]')) { closeSheet(); N.appSettings(); } });
  else toast('Das Mikrofon lässt sich gerade nicht nutzen.');
};

/* ---------- Sprachnachricht abspielen ---------- */
/* Ein Spieler für alle, damit der Ton weiterläuft, wenn der Verlauf neu gezeichnet wird */
const player = new Audio(); let vo = null; // {id, at: gewünschte Stelle 0 bis 1, again: Adresse schon erneuert}
player.preload = 'auto';
const voLen = e => isFinite(player.duration) && player.duration ? player.duration : +e.dataset.s || 1;
function paintVoice() {
  $$('#msgs [data-vo]').forEach(e => {
    const on = !!vo && vo.id === +e.dataset.vo, i = e.querySelector('input'), len = on ? voLen(e) : +e.dataset.s;
    const at = on ? (vo.at != null ? vo.at * len : player.currentTime) : 0, play = on && !player.paused, b = e.querySelector('button');
    e.classList.toggle('play', play); if (b.getAttribute('aria-label') !== (play ? 'Pause' : 'Abspielen')) b.setAttribute('aria-label', play ? 'Pause' : 'Abspielen');
    if (!i.matches(':active')) i.value = Math.round(at / (len || 1) * 1000); i.style.setProperty('--p', i.value / 10 + '%');
    e.lastChild.textContent = mmss(at > 0 ? at : +e.dataset.s);
  });
}
const voStart = () => player.play().catch(() => {});
function playVoice(m, at) {
  if (vo && vo.id === m.id) { if (at != null) { if (player.readyState) player.currentTime = at * player.duration; else vo.at = at; return paintVoice(); } if (player.paused) voStart(); else player.pause(); return; }
  $$('#msgs audio').forEach(a => a.pause());
  vo = {id: m.id, at: at == null ? null : at}; player.src = url(m.attachment.url); voStart(); paintVoice();
}
function stopVoice() { if (!vo) return; vo = null; player.pause(); player.removeAttribute('src'); player.load(); paintVoice(); }
player.addEventListener('loadedmetadata', () => { if (vo && vo.at != null) { if (isFinite(player.duration)) player.currentTime = vo.at * player.duration; vo.at = null; } paintVoice(); });
for (const e of ['timeupdate', 'play', 'pause']) player.addEventListener(e, paintVoice);
player.addEventListener('ended', stopVoice);
player.addEventListener('error', async () => {
  if (!vo || !player.getAttribute('src')) return; const v = vo;
  /* Die Adresse gilt nur einen Tag: einmal frisch holen */
  if (!v.again && online && cur) { v.again = true; try { await sync(cur); } catch (e) {} const m = vo === v && cached(cur).find(x => x.id === v.id); if (m && m.attachment) { player.src = url(m.attachment.url); return voStart(); } }
  if (vo !== v) return; stopVoice(); toast(online ? 'Die Sprachnachricht lässt sich nicht abspielen.' : 'Dafür brauche ich eine Verbindung.');
});
box.addEventListener('input', e => { const v = e.target.closest('[data-vo]'); if (!v) return; clearTimeout(holdT); const m = msgOf(v); if (m) playVoice(m, e.target.value / 1000); });

/* Bild groß */
let shown = null;
function openViewer(m, k) {
  stopVoice();
  shown = m.attachment; $('#vKeep').hidden = !shown.id; const u = esc(url(shown.url));
  $('#vBody').innerHTML = k === 'img' ? `<img src="${u}" alt="Foto">` : `<video src="${u}" controls autoplay playsinline></video>`; $('#viewer').hidden = false;
}
const closeViewer = () => { $('#viewer').hidden = true; $('#vBody').innerHTML = ''; };
$('#vClose').addEventListener('click', closeViewer);
$('#vKeep').addEventListener('click', () => { const a = shown; closeViewer(); keepSheet(a); });
$('#vSave').addEventListener('click', () => N.download(url(shown.url), shown.filename, shown.mime || ''));
$('#vBody').addEventListener('click', e => { if (e.target.tagName === 'IMG') e.target.classList.toggle('zoom'); });

/* ---------- Neuer Chat und Chat-Infos ---------- */
function pickUsers(list, sel) { return list.map(u => `<button class="pick${sel.has(u.id) ? ' on' : ''}" data-u="${esc(u.id)}">${avatar({name: u.name, picture: u.picture}, true)}<span>${esc(u.name)}</span><span class="k"></span></button>`).join(''); }
$('#newBtn').addEventListener('click', () => {
  const l = users.filter(u => u.id !== me), sel = new Set();
  if (!l.length) return toast(online ? 'Es ist noch niemand sonst für den Chat freigegeben.' : 'Dafür brauche ich eine Verbindung.');
  let name = '';
  const draw = () => { $('#sheetBody').innerHTML = '<p>Wähle eine Person oder mehrere für eine Gruppe.</p>' + pickUsers(l, sel) + (sel.size > 1 ? `<input class="field" id="gname" maxlength="60" placeholder="Name der Gruppe" value="${esc(name)}">` : '') + `<button class="btn solid wide" data-a="go" ${sel.size ? '' : 'disabled'}>${sel.size > 1 ? 'Gruppe anlegen' : 'Chat öffnen'}</button>`; };
  openSheet('Neuer Chat', '', async t => {
    if ($('#gname')) name = $('#gname').value;
    const u = t.closest('[data-u]'); if (u) { const id = u.dataset.u; sel.has(id) ? sel.delete(id) : sel.add(id); return draw(); }
    if (!t.closest('[data-a]')) return;
    if (sel.size > 1 && !name.trim()) { toast('Gib der Gruppe einen Namen.'); return $('#gname').focus(); }
    try {
      const r = await call('ha_chat/create', {members: [...sel], name: sel.size > 1 ? name.trim() : null});
      if (!conv(r.conversation_id)) convs = await call('ha_chat/conversations');
      closeSheet(); renderList(); openChat(r.conversation_id);
    } catch (e) { fail(e); }
  }); draw();
});
$('#chatInfo').addEventListener('click', () => infoSheet(conv(cur)));
function infoSheet(c) {
  if (!c) return; const grp = c.is_group && !c.is_system;
  if (isSelf(c)) return openSheet(cname(c), '<p>Hier schreibst nur du, und nur du siehst den Chat. Fotos und Dateien hältst du gedrückt, um sie unter „Dateien“ in einen Ordner zu legen.</p><button class="act red" data-a="del">Ablage leeren</button>', t => { if (t.closest('[data-a]')) deleteSheet(c); });
  const rest = users.filter(u => !c.members.some(m => m.user_id === u.id));
  openSheet(cname(c), (muted(c) ? '<button class="act" data-mute="off">Stummschaltung aufheben</button>' : '<button class="act" data-mute="8h">8 Stunden stummschalten</button><button class="act" data-mute="1w">Eine Woche stummschalten</button><button class="act" data-mute="always">Immer stummschalten</button>') +
    (c.is_group ? `<div class="fb-l">Mitglieder</div>` + c.members.map(m => `<div class="pick">${avatar({name: m.name, picture: m.picture}, true)}<span>${esc(m.user_id === me ? 'Du' : m.name)}</span></div>`).join('') : '') +
    (grp ? `<div class="fb-l">Gruppe</div><button class="act" data-a="name">Umbenennen</button>${rest.length ? '<button class="act" data-a="add">Person hinzufügen</button>' : ''}<button class="act red" data-a="del">Gruppe verlassen oder löschen</button>` : c.is_system ? '' : '<button class="act red" data-a="del">Chat löschen</button>'), t => {
    const mu = t.closest('[data-mute]');
    if (mu) { closeSheet(); return call('ha_chat/mute', {conversation_id: c.id, duration: mu.dataset.mute}).then(r => { c.muted_until = r.muted_until; renderList(); toast(muted(c) ? 'Der Chat ist stumm.' : 'Der Chat ist wieder laut.'); }).catch(fail); }
    const a = t.closest('[data-a]'); if (!a) return;
    if (a.dataset.a === 'del') return deleteSheet(c);
    if (a.dataset.a === 'name') return openSheet('Gruppe umbenennen', `<input class="field" id="gname" maxlength="60" value="${esc(c.name)}"><button class="btn solid wide" data-a="ok">Speichern</button>`, x => { if (!x.closest('[data-a]')) return; const n = $('#gname').value.trim(); if (!n) return; closeSheet(); call('ha_chat/update_group', {conversation_id: c.id, name: n}).catch(fail); });
    openSheet('Person hinzufügen', pickUsers(rest, new Set()), x => { const u = x.closest('[data-u]'); if (u) { closeSheet(); call('ha_chat/update_group', {conversation_id: c.id, add: [u.dataset.u]}).catch(fail); } });
  });
}

/* ---------- Chat oder Gruppe löschen ---------- */
const gone = new Set(); // löscht dieses Gerät gerade selbst
/* Räumt alles weg, was auf dem Handy zu diesem Chat liegt. Sagt, ob er gerade offen war. */
function forgetChat(id) {
  const open = cur === id; if (open) { $('#input').value = ''; editing = null; closeChat(); }
  drafts.delete(id); outbox.filter(o => o.conv === id).forEach(dropOut);
  msgs.set(id, []); LS.del('m_' + id); N.clearNotif(id); return open;
}
function selfSheet(m) {
  openSheet('In Meine Ablage', '<button class="act" data-a="copy">Kopieren<small>Die Nachricht bleibt auch in diesem Chat.</small></button>' +
    '<button class="act" data-a="move">Verschieben<small>Die Nachricht verschwindet danach bei dir aus diesem Chat. Die anderen sehen sie dort weiter.</small></button>', async t => {
    const a = t.closest('[data-a]'), to = convs.find(isSelf); if (!a || !to) return; closeSheet();
    try {
      const r = await call('ha_chat/forward', {message_id: m.id, conversation_ids: [to.id]}, 60000);
      if (r && r.count === 0) return toast('Diese Nachricht lässt sich nicht ablegen.');
      if (a.dataset.a === 'move') await call('ha_chat/hide', {message_id: m.id});
      toast(a.dataset.a === 'move' ? 'In Meine Ablage verschoben.' : 'In Meine Ablage kopiert.');
    } catch (e) { fail(e); }
  });
}
function deleteSheet(c) {
  if (isSelf(c)) return confirmSheet('Alle Nachrichten, Fotos und Dateien in Meine Ablage werden gelöscht. Was du unter „Dateien“ abgelegt hast, bleibt. Das lässt sich nicht rückgängig machen.', 'Alles löschen', () => removeChat(c, 'delete_conversation').then(ensureSelf));
  const grp = c.is_group, mine = c.created_by === me, last = c.members.length < 2, n = '„' + cname(c) + '“';
  const forMe = !grp ? 'Der Chat verschwindet nur bei dir. Schreibt ihr euch wieder, beginnt er leer.' :
    last ? 'Du bist allein in der Gruppe. Sie wird mit allen Nachrichten gelöscht.' :
    'Du verlässt die Gruppe und bekommst keine Nachrichten mehr. Die anderen behalten sie.' + (mine ? ' Danach kann sie niemand mehr für alle löschen.' : '');
  const forAll = grp ? 'Die Gruppe und alle Nachrichten, Fotos und Dateien werden bei allen gelöscht.' : 'Der Chat und alle Nachrichten, Fotos und Dateien werden bei euch beiden gelöscht.';
  const all = !grp || mine && !last;
  openSheet(n + ' löschen', `<button class="act" data-a="me">Nur für mich löschen<small>${forMe}</small></button>` +
    (all ? `<button class="act red" data-a="all">Für alle löschen<small>${forAll}</small></button>` : last ? '' : '<p>Für alle löschen kann nur, wer die Gruppe angelegt hat.</p>'), t => {
    const a = t.closest('[data-a]'); if (!a) return; const every = a.dataset.a === 'all';
    confirmSheet(n + ': ' + (every ? forAll : forMe) + ' Das lässt sich nicht rückgängig machen.', every ? 'Für alle löschen' : 'Nur für mich löschen',
      () => removeChat(c, every ? 'delete_conversation' : grp ? 'leave' : 'clear_history'));
  });
}
async function removeChat(c, cmd) {
  gone.add(c.id);
  try {
    await call('ha_chat/' + cmd, {conversation_id: c.id}); forgetChat(c.id);
    if (cmd === 'clear_history') { c.last_message = null; c.unread = 0; } else { convs = convs.filter(x => x.id !== c.id); msgs.delete(c.id); }
    persist(); renderList(); toast(c.is_group ? 'Die Gruppe ist gelöscht.' : isSelf(c) ? 'Deine Ablage ist leer.' : 'Der Chat ist gelöscht.');
  } catch (e) { fail(e); } finally { gone.delete(c.id); }
}

/* ---------- Fenster von unten ---------- */
let sheetFn = null;
function openSheet(t, html, fn) { locStop(); $('#sheetBody').onkeydown = null; $('#sheetTitle').textContent = t; $('#sheetBody').innerHTML = html; sheetFn = fn || null; $('#sheet').hidden = false; $('.sheet-in').scrollTop = 0; }
function closeSheet() { locStop(); $('#sheet').hidden = true; sheetFn = null; }
function confirmSheet(text, label, go) { openSheet('Sicher?', `<p>${esc(text)}</p><button class="btn solid wide" data-a="yes">${esc(label)}</button><button class="btn wide" data-a="no">Abbrechen</button>`, t => { const a = t.closest('[data-a]'); if (!a) return; closeSheet(); if (a.dataset.a === 'yes') go(); }); }
$('#sheetClose').addEventListener('click', closeSheet);
$('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet') return closeSheet(); if (sheetFn && $('#sheetBody').contains(e.target)) sheetFn(e.target); });

/* ---------- Teilen aus anderen Apps, Tipp auf eine Meldung ---------- */
let pendingChat = 0, pendingShare = null;
window.onOpen = r => { if (r.conv) pendingChat = r.conv; if (r.share) pendingShare = r.share; openPending(); };
function openPending() {
  if (pendingChat && conv(pendingChat)) { const c = pendingChat; pendingChat = 0; closeOverlays(); return openChat(c); }
  if (pendingShare && convs.length && S.loggedIn) {
    const s = pendingShare; pendingShare = null; closeOverlays(); if (s.error) toast(s.error);
    openSheet('Teilen mit', selfFirst(convs).filter(c => !c.is_system).concat(convs.filter(c => c.is_system)).map(c => `<button class="pick" data-u="${c.id}">${avatar(c, true)}<span>${esc(cname(c))}</span></button>`).join(''), t => {
      const u = t.closest('[data-u]'); if (!u) return; closeSheet(); openChat(+u.dataset.u); files = s.files || []; if (s.text) inp.value = s.text; renderFiles(); grow();
    });
  }
}
function closeOverlays() { locStop(); $('#sheet').hidden = $('#fb').hidden = $('#news').hidden = true; closeViewer(); }

/* ---------- Push ---------- */
async function setupPush() {
  try { const c = await call('plauderwerk/config'); if (!c.ready) push = {state: 'bridge'}; else { if (push.state !== 'ok') push = {state: 'busy'}; N.setupPush(JSON.stringify(c)); } }
  catch (e) { if (e.code === 'unknown_command') push = {state: 'bridge'}; }
  if (view === 'set') renderSettings();
}
window.onPush = r => { push = r; if (view === 'set') renderSettings(); };
const PUSH = {
  unknown: 'Wird nach dem Verbinden geprüft', busy: 'Wird eingerichtet', ok: 'Dieses Handy ist angemeldet',
  bridge: 'In Home Assistant fehlt noch „PlauderWerk Push“', error: 'Einrichtung fehlgeschlagen'
};

/* ---------- Einstellungen ---------- */
const row = (l, s, r) => `<div class="set"><div class="l">${l}${s ? `<small>${s}</small>` : ''}</div>${r || ''}</div>`;
const UPD = {none: 'Neue Versionen kommen über Google Play', checking: 'Frage bei Google Play nach', current: 'Du hast die neueste Version', available: 'Eine neue Version ist da', loading: 'Wird im Hintergrund geladen', ready: 'Geladen, bereit zum Neustart', error: 'Google Play antwortet gerade nicht'};
function renderSettings() {
  S = Object.assign(S, JSON.parse(N.state()));
  let h = '<div class="sec-t">Verbindung</div>' + row(esc(uname2()), esc(S.base.replace(/^https?:\/\//, '')) + (online ? ' · verbunden' : ' · nicht verbunden'), '<button class="btn" data-act="logout">Abmelden</button>');
  h += '<div class="sec-t">Benachrichtigungen</div>' + row('Push', esc(push.state === 'error' && push.error ? push.error : PUSH[push.state] || ''), push.state === 'ok' ? '<button class="btn" data-act="testPush">Testen</button>' : push.state === 'error' ? '<button class="btn" data-act="retryPush">Erneut</button>' : '');
  if (quiet) h += row('Ruhezeit', quietText(), '<button class="btn" data-act="quiet">Einstellen</button>');
  h += row('Meldungen kommen doppelt?', 'Das liegt meist an der Home-Assistant-App', '<button class="btn" data-act="dbl">Hilfe</button>');
  h += row('Erlaubnis', S.notif ? 'Erteilt' : 'Android blockiert Meldungen von PlauderWerk', `<button class="btn" data-act="notif">${S.notif ? 'Ton und Anzeige' : 'Erlauben'}</button>`);
  h += '<div class="sec-t">Darstellung</div>' + row('Hintergrund', bgText(), '<button class="btn" data-act="bg">Ändern</button>');
  h += '<div class="sec-t">Updates</div>' + row('Version ' + esc(VER), UPD[update.state] + (update.state === 'loading' && update.pct ? ', ' + update.pct + ' %' : ''), update.state === 'ready' ? '<button class="btn solid" data-act="install">Neu starten</button>' : update.state === 'available' ? '<button class="btn solid" data-act="load">Laden</button>' : '<button class="btn" data-act="check">Jetzt suchen</button>');
  h += '<div class="sec-t">Info &amp; Hilfe</div>' + row('Neuigkeiten', '', '<button class="btn" data-act="news">Ansehen</button>') + row('Einführung', '', '<button class="btn" data-act="intro">Ansehen</button>') + row('Feedback', '', '<button class="btn" data-act="fb">Senden</button>') + row('Datenschutz', '', '<button class="btn" data-act="priv">Lesen</button>') + row('Verwendete Software', '', '<button class="btn" data-act="lic">Ansehen</button>');
  $('#settings').innerHTML = h + `<div class="foot">PlauderWerk ${esc(VER)}<br>${esc(N.deviceInfo())}</div>`;
}
/* ---------- Hintergrund ---------- */
/* where: chat, list (Startseite), all oder two. Nur bei two hat die Startseite eigene Werte. */
const BG0 = {mode: 'off', tpl: 'nacht', col: '#14213d', mot: 'plauder', photo: '', dim: {tpl: 0, mix: 0, pic: 30}, blur: 0};
const bgFresh = () => ({where: 'all', cfg: {chat: JSON.parse(JSON.stringify(BG0)), list: null}});
let bg = LS.get('bg', null) || bgFresh(), bgPage = 'chat';
const bgKey = p => bg.where === 'two' ? p : 'chat', bgCfg = p => bg.cfg[bgKey(p)];
const bgSave = () => LS.set('bg', bg);
const bgUri = s => 'url("data:image/svg+xml,' + encodeURIComponent(s).replace(/'/g, '%27') + '")';
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, f) => '#' + rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * f).toString(16).padStart(2, '0')).join('');
const hsl = (h, s, l) => '#' + [0, 8, 4].map(n => { const k = (n + h / 30) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); }).join('');
function hueLight(c) { const [r, g, b] = rgb(c).map(v => v / 255), M = Math.max(r, g, b), m = Math.min(r, g, b), d = M - m; return [d ? Math.round(60 * (M === r ? (g - b) / d + 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4)) % 360 : 0, Math.round((M + m) * 50)]; }
const photoUrls = new Map();
function photoUrl(id) {
  if (!id) return '';
  if (!photoUrls.has(id)) {
    let u = '';
    try { const d = N.bgImage(id); if (d) { const x = atob(d.slice(d.indexOf(',') + 1)), a = new Uint8Array(x.length); for (let i = 0; i < x.length; i++) a[i] = x.charCodeAt(i); u = URL.createObjectURL(new Blob([a], {type: 'image/jpeg'})); } } catch (e) {}
    photoUrls.set(id, u);
  }
  return photoUrls.get(id);
}
const svgUris = new Map();
function svgUri(k, make) { if (!svgUris.has(k)) svgUris.set(k, bgUri(make())); return svgUris.get(k); }
/* Aussehen einer Seite (chat oder list). null heißt: schwarz wie bisher. */
function bgLook(page, always) {
  if (!always && bg.where !== 'all' && bg.where !== 'two' && bg.where !== page) return null;
  const c = bgCfg(page), o = {dim: c.dim[c.mode] || 0, blur: 0, bar: '#141414', bin: '#242424', out: '#ffffff', ac: '#e8b04b'};
  if (c.mode === 'tpl') { const t = BG.THEMES.find(x => x.id === c.tpl) || BG.THEMES[0], h = page === 'list' && t.home; return Object.assign(o, {img: svgUri(t.id + (h ? '-h' : ''), () => h || t.svg), bar: t.bar, bin: t.bin, out: t.out, ac: t.ac}); }
  if (c.mode === 'mix') { if (svgUris.size > 40) svgUris.clear(); return Object.assign(o, {img: svgUri(c.col + c.mot, () => BG.wrap(c.col, c.mot ? BG.MOTIFS[c.mot](c.mot === 'sterne' ? '#ffffff' : mix(c.col, '#ffffff', .2)) : '')), bar: mix(c.col, '#000000', .35), bin: mix(c.col, '#ffffff', .13)}); }
  if (c.mode === 'pic') { const u = photoUrl(c.photo); return u ? Object.assign(o, {img: `url("${u}")`, blur: c.blur, foto: true}) : null; }
  return null;
}
function bgPaint(layer, host, l, scale) {
  layer.hidden = !l; host.classList.toggle('bg', !!l); host.classList.toggle('foto', !!(l && l.foto)); layer.classList.toggle('foto', !!(l && l.foto));
  const v = l ? {'--bar': l.bar + 'd9', '--bar7': l.bar + 'b3', '--bin': l.bin, '--bout': l.out, '--warm': l.ac} : {};
  for (const k of ['--bar', '--bar7', '--bin', '--bout', '--warm']) v[k] ? host.style.setProperty(k, v[k]) : host.style.removeProperty(k);
  if (!l) return;
  const [i, b] = layer.children, r = l.blur * (scale || 1);
  if (layer.bgImg !== l.img) { layer.bgImg = l.img; i.style.backgroundImage = l.img; }
  i.style.filter = r ? `blur(${r}px)` : ''; i.style.inset = r ? -2 * r + 'px' : ''; b.style.opacity = l.dim / 100;
}
function applyBg() { bgPaint($('#bgHome'), $('#app'), view === 'chats' ? bgLook('list') : null); bgPaint($('#bgChat'), $('#chat'), bgLook('chat')); }
function bgTidy(old) { for (const id of old) if (id && ![bg.cfg.chat, bg.cfg.list].some(c => c && c.photo === id)) { const u = photoUrls.get(id); if (u) URL.revokeObjectURL(u); photoUrls.delete(id); N.dropBg(id); } }
const bgPhotos = () => [bg.cfg.chat, bg.cfg.list].map(c => c && c.photo);
function bgReset() { const old = bgPhotos(); bg = bgFresh(); bgTidy(old); applyBg(); }
const MOTS = [['', 'Ohne'], ['plauder', 'Zuhause'], ['punkte', 'Punkte'], ['wellen', 'Wellen'], ['sterne', 'Sterne'], ['huegel', 'Hügel']];
const COLS = ['#141414', '#14213d', '#123c3a', '#23402a', '#4a2036', '#5a2b1c', '#38285e', '#3b3f46'];
const bgName = c => c.mode === 'tpl' ? (BG.THEMES.find(t => t.id === c.tpl) || BG.THEMES[0]).name : c.mode === 'mix' ? 'Selbst gestaltet' : c.mode === 'pic' && c.photo ? 'Eigenes Foto' : 'Schwarz';
function bgText() { const c = bg.cfg.chat; return bg.where === 'two' ? `Chats: ${bgName(c)}, Startseite: ${bgName(bg.cfg.list)}` : bgName(c) + (bgName(c) === 'Schwarz' ? '' : {chat: ', nur in Chats', list: ', nur auf der Startseite', all: ', in Chats und auf der Startseite'}[bg.where]); }
function miniPaint() {
  $$('.mini').forEach(m => {
    const p = m.dataset.pg, ph = m.querySelector('.ph'), l = bgLook(p); bgPaint(ph.querySelector('.bgl'), ph, l, .27);
    const c = l || {bar: '#000000', bin: '#161616', out: '#ffffff', ac: '#e8b04b'}, u = (s, k, cl) => `<u class="${cl || ''}" style="${s};background:${k}"></u>`;
    ph.querySelector('.in').innerHTML = u('', c.bar + 'd9', 'h') + u('', c.bar + 'd9', 'f') + (p === 'chat' ? u('left:8px;top:96px;width:52px;height:17px', c.bin) + u('right:8px;top:119px;width:62px;height:24px', c.out) + u('left:8px;top:149px;width:44px;height:17px', c.bin)
      : u('left:10px;top:36px;width:18px;height:18px;border-radius:50%;border:1px solid #fff', 'none') + u('left:36px;top:38px;width:48px;height:4px', '#fff') + u('left:36px;top:47px;width:30px;height:3px', '#ccc') + u('left:0;right:0;top:64px;height:46px;border-radius:0', c.bar + 'b3') + [70, 93].map(y => u(`left:10px;top:${y}px;width:11px;height:11px;border-radius:50%;border:1px solid #aaa`, 'none') + u(`left:28px;top:${y + 1}px;width:34px;height:3px`, '#fff') + u(`left:28px;top:${y + 7}px;width:48px;height:2px`, '#bbb')).join('') + u('right:9px;top:72px;width:8px;height:8px;border-radius:50%', c.ac));
  });
}
function bgBody() {
  const two = bg.where === 'two', c = bgCfg(bgPage), [hu, li] = hueLight(c.col), chip = (k, v, on, t) => `<button class="chip${on ? ' on' : ''}" data-${k}="${v}">${t}</button>`;
  const rg = (k, t, min, max, v, unit) => `<label class="rg">${t}<input type="range" data-r="${k}" min="${min}" max="${max}" value="${v}"><output>${unit === null ? '' : v + unit}</output></label>`;
  let h = '<div class="minis">' + [['chat', 'Chats'], ['list', 'Startseite']].map(([p, t]) => `<button class="mini${two && p === bgPage ? ' on' : ''}" data-pg="${p}"><span class="ph"><span class="bgl"><i></i><b></b></span><span class="in"></span></span>${t}</button>`).join('') + '</div>';
  h += '<div class="fb-l">Wo soll er zu sehen sein?</div><div class="chips">' + [['chat', 'Nur in Chats'], ['list', 'Nur auf der Startseite'], ['all', 'Überall gleich'], ['two', 'Je Seite ein eigener']].map(([k, t]) => chip('w', k, bg.where === k, t)).join('') + '</div>';
  if (two) h += '<div class="fb-l">Welche Seite stellst du gerade ein?</div><div class="chips">' + chip('p', 'chat', bgPage === 'chat', 'Chats') + chip('p', 'list', bgPage === 'list', 'Startseite') + '</div>';
  h += '<div class="fb-l">Hintergrund</div><div class="chips">' + [['off', 'Schwarz'], ['tpl', 'Vorlagen'], ['mix', 'Selbst gestalten'], ['pic', 'Eigenes Foto']].map(([k, t]) => chip('m', k, c.mode === k, t)).join('') + '</div>';
  if (c.mode === 'tpl') h += '<div class="tiles">' + BG.THEMES.map(t => `<button class="tile${t.id === c.tpl ? ' on' : ''}" data-t="${t.id}"><i style='background-image:${svgUri(t.id, () => t.svg)}'></i>${t.name}</button>`).join('') + '</div>';
  if (c.mode === 'mix') h += '<div class="fb-l">Farbe</div><div class="cols">' + COLS.map((x, i) => `<button class="${x === c.col ? 'on' : ''}" data-c="${x}" style="background:${x}" aria-label="Farbe ${i + 1}"></button>`).join('') + '</div>' + rg('hue', 'Farbton', 0, 359, hu, null) + rg('light', 'Helligkeit', 6, 24, Math.max(6, Math.min(24, li)), null) + '<div class="fb-l">Muster</div><div class="chips">' + MOTS.map(([k, t]) => chip('k', k, k === c.mot, t)).join('') + '</div>';
  if (c.mode === 'pic') h += `<button class="btn solid wide" data-foto="1">${c.photo ? 'Anderes Foto auswählen' : 'Foto auswählen'}</button><p>Das Foto bleibt auf diesem Handy.</p>`;
  if (c.mode !== 'off') h += '<div style="margin-top:12px">' + rg('dim', 'Abdunkeln', 0, 70, c.dim[c.mode], ' %') + (c.mode === 'pic' ? rg('blur', 'Weichzeichnen', 0, 20, c.blur, '') : '') + '</div>';
  $('#bgSheet').innerHTML = h; miniPaint();
}
function bgChanged() { bgSave(); applyBg(); if ($('#bgSheet')) bgBody(); if (view === 'set') renderSettings(); }
function bgSheet() {
  bgPage = 'chat';
  openSheet('Hintergrund', '<div id="bgSheet"></div>', t => {
    const b = t.closest('button'); if (!b) return; const d = b.dataset, c = bgCfg(bgPage);
    if (d.w) { bg.where = d.w; if (d.w === 'two' && !bg.cfg.list) bg.cfg.list = JSON.parse(JSON.stringify(bg.cfg.chat)); if (d.w !== 'two') bgPage = 'chat'; }
    else if (d.pg) { if (bg.where !== 'two') return; bgPage = d.pg; }
    else if (d.p) bgPage = d.p; else if (d.m) c.mode = d.m; else if (d.t) c.tpl = d.t; else if (d.c) c.col = d.c; else if ('k' in d) c.mot = d.k;
    else if (d.foto) return N.pickBg(bgKey(bgPage)); else return;
    bgChanged();
  });
  bgBody();
}
$('#sheetBody').addEventListener('input', e => {
  const k = e.target.dataset.r; if (!k) return; const c = bgCfg(bgPage), v = +e.target.value, o = e.target.nextElementSibling;
  if (k === 'dim') { c.dim[c.mode] = v; o.textContent = v + ' %'; } else if (k === 'blur') { c.blur = v; o.textContent = v; }
  else { c.col = hsl(+$('[data-r=hue]').value, .45, +$('[data-r=light]').value / 100); $$('.cols button').forEach(b => b.classList.remove('on')); }
  miniPaint(); applyBg();
});
$('#sheetBody').addEventListener('change', e => { if (e.target.dataset.r) { bgSave(); if (view === 'set') renderSettings(); } });
window.onBg = r => {
  if (r.error) return toast(r.error);
  const c = bg.cfg[r.page]; if (!S.loggedIn || !c) return N.dropBg(r.id);
  const old = bgPhotos(); c.photo = r.id; c.mode = 'pic'; bgTidy(old); bgChanged();
};

/* ---------- Ruhezeit ---------- */
const quietNow = () => quiet.mode === 'on' ? quiet : quiet.mode === 'default' && quiet.default.enabled ? quiet.default : null;
function quietText() { const q = quietNow(); return q ? `Täglich von ${esc(q.start)} bis ${esc(q.end)} Uhr keine Meldungen` : 'Aus, Meldungen kommen rund um die Uhr'; }
function quietSheet() {
  const q = quietNow(), v = q || (quiet.mode === 'default' ? quiet.default : quiet);
  openSheet('Ruhezeit', `<label class="set"><div class="l">Meldungen aussetzen<small>Gilt jeden Tag, auf dem Handy und im Browser</small></div><span class="sw"><input type="checkbox" id="qOn"${q ? ' checked' : ''}><span></span></span></label>
    <div class="times" id="qTimes"${q ? '' : ' hidden'}><label>Von<input class="field" type="time" id="qFrom" value="${esc(v.start)}"></label><label>Bis<input class="field" type="time" id="qTo" value="${esc(v.end)}"></label></div>
    <p>Nachrichten kommen trotzdem an. Nach der Ruhezeit bekommst du eine Zusammenfassung. Als wichtig markierte Nachrichten und deine Erinnerungen melden sich immer.</p>
    <button class="btn solid wide" data-a="save">Speichern</button>`, async t => {
    if (t.id === 'qOn') { $('#qTimes').hidden = !t.checked; return; }
    if (!t.closest('[data-a=save]')) return;
    const on = $('#qOn').checked, start = $('#qFrom').value.slice(0, 5), end = $('#qTo').value.slice(0, 5);
    if (on && (!start || !end)) return toast('Trage beide Uhrzeiten ein.');
    if (on && start === end) return toast('Beginn und Ende müssen verschieden sein.');
    try { quiet = await call('ha_chat/set_quiet', on ? {mode: 'on', start, end} : {mode: 'off'}); closeSheet(); renderSettings(); toast(on ? 'Die Ruhezeit ist gespeichert.' : 'Die Ruhezeit ist aus.'); }
    catch (e) { fail(e); }
  });
}
const uname2 = () => (users.find(u => u.id === me) || {}).name || 'Angemeldet';
$('#settings').addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  switch (b.dataset.act) {
    case 'logout': return confirmSheet(outbox.length ? 'Nicht gesendete Nachrichten gehen dabei verloren. Der Verlauf bleibt in Home Assistant.' : 'Auf diesem Handy werden alle Chats entfernt. In Home Assistant bleiben sie erhalten.', 'Abmelden', logout);
    case 'testPush': return call('ha_chat/test_push').then(() => toast('Schließ die App. In etwa zehn Sekunden kommt eine Testmeldung.')).catch(fail);
    case 'retryPush': return online ? setupPush() : connect();
    case 'notif': return S.notif ? N.notifSettings() : N.requestNotif();
    case 'check': update = {state: 'checking'}; renderSettings(); return N.checkUpdate();
    case 'load': return N.loadUpdate();
    case 'install': return N.installUpdate();
    case 'news': return openNews(NEWS.slice(0, 6), 'Neuigkeiten');
    case 'intro': return openNews(INTRO, 'Einführung');
    case 'fb': return openFeedback();
    case 'quiet': return quietSheet();
    case 'bg': return bgSheet();
    case 'dbl': return openSheet('Doppelte Meldungen', DOUBLE);
    case 'priv': return openSheet('Datenschutz', PRIVACY);
    case 'lic': return openSheet('Verwendete Software', LICENSES);
  }
});
window.onUpdate = r => {
  update = r; const b = $('#updateBar'); b.hidden = !['available', 'ready'].includes(r.state);
  b.innerHTML = r.state === 'ready' ? '<span>Die neue Version ist geladen.</span><button class="btn solid" data-u="i">Neu starten</button>' : '<span>Eine neue Version ist da.</span><button class="btn solid" data-u="l">Laden</button>';
  if (view === 'set') renderSettings();
};
$('#updateBar').addEventListener('click', e => { const b = e.target.closest('[data-u]'); if (b) b.dataset.u === 'i' ? N.installUpdate() : N.loadUpdate(); });
const PRIVACY = '<div class="ds"><h4>Kurz gesagt</h4><ul><li>Keine Werbung, kein Tracking, keine Analyse.</li><li>Alle Nachrichten und Bilder liegen auf eurem Home Assistant. Wer dort Administrator ist, könnte sie lesen.</li></ul><h4>Was das Handy verlässt</h4><ul><li>Nachrichten, Bilder und dein Anzeigename gehen an euren Home Assistant.</li><li>Für Push bekommt Google (Firebase) eine Geräte-Kennung und das Signal „neue Nachricht“ mit einer Zufallsnummer und der Nummer des Chats. Den Text holt die App danach direkt von eurem Home Assistant.</li><li>Google Play liefert die Updates.</li></ul><h4>Dateien</h4><ul><li>Was du unter „Dateien“ ablegst, liegt als gewöhnliche Datei auf eurem Home Assistant oder dem Netzlaufwerk, das dort eingestellt ist. „Nur für mich“ zeigt die App nur dir. Wer direkten Zugriff auf diesen Speicher hat, kann aber alles darin öffnen.</li></ul><h4>Auf dem Handy</h4><ul><li>Die letzten Nachrichten, damit du sie ohne Netz lesen kannst, und dein Zugang, verschlüsselt. Beim Abmelden wird beides entfernt.</li><li>Fotos werden vor dem Senden verkleinert. Ort und Kameradaten werden dabei entfernt.</li><li>Das Mikrofon nutzt die App nur, während du eine Sprachnachricht aufnimmst. Aufgenommene Videos werden verkleinert, der Aufnahmeort wird entfernt.</li><li>Den Standort fragt die App nur ab, wenn du ihn senden willst. Er geht einmalig an euren Home Assistant, nie im Hintergrund. Tippst du auf einen Standort, öffnet ihn deine Karten-App.</li><li>Ein eigenes Hintergrundbild bleibt auf dem Handy und wird beim Abmelden gelöscht.</li></ul></div>';
const DOUBLE = '<div class="ds"><p>Ist auf dem Handy auch die Home-Assistant-App installiert, meldet sie neue Nachrichten ebenfalls. So schaltest du das dort ab:</p><ul><li>Öffne die Android-Einstellungen, dann „Apps“, dann „Home Assistant“.</li><li>Tippe auf „Benachrichtigungen“ und dann auf die Kategorien.</li><li>Schalte „Chat“ aus. Andere Meldungen von Home Assistant kommen weiter an.</li></ul></div>';
const LICENSES = '<div class="ds"><ul><li>HA Chat von uh-si, MIT-Lizenz (läuft in Home Assistant)</li><li>Firebase Cloud Messaging und AndroidX mit Media3, Apache-Lizenz 2.0</li><li>Google Play In-App Updates, Play Core Software Development Kit Terms of Service</li><li>Schrift Manrope, SIL Open Font License 1.1</li></ul></div>';

/* ---------- Anmelden und Abmelden ---------- */
function renderLogin(err) {
  $('#app').hidden = $('#chat').hidden = true; closeOverlays(); $('#login').hidden = false; $('#loginBtn').disabled = false; $('#loginBtn').textContent = 'Anmelden';
  $('#loginErr').textContent = err || ''; if (!$('#adr').value) $('#adr').value = S.base || '';
}
$('#loginBtn').addEventListener('click', () => {
  let a = $('#adr').value.trim().replace(/\/+$/, ''); if (!a) { $('#loginErr').textContent = 'Trage zuerst die Adresse ein.'; return; }
  if (!/^https?:\/\//i.test(a)) a = 'https://' + a;
  $('#loginErr').textContent = ''; $('#loginBtn').disabled = true; $('#loginBtn').textContent = 'Verbinde'; N.login(a);
});
$('#adr').addEventListener('keydown', e => { if (e.key === 'Enter') $('#loginBtn').click(); });
window.onLogin = r => {
  if (!r.ok) return renderLogin(r.error);
  S = JSON.parse(N.state()); blocked = ''; retry = 0; everOnline = false; $('#login').hidden = true; $('#app').hidden = false; show('chats'); renderAll(); connect();
  if (!S.notif) N.requestNotif();
};
function wipeCache() { Object.keys(localStorage).filter(k => k.startsWith('pw_') && !['pw_newsSeen'].includes(k)).forEach(k => localStorage.removeItem(k)); outbox.forEach(o => o.file && N.dropFile(o.file.id)); convs = []; outbox = []; users = []; msgs.clear(); more.clear(); drafts.clear(); votes.clear(); pollNew = null; bgReset(); fat = {area: 'me', path: ''}; fdata = null; fups = []; }
async function logout() {
  if (S.webhook && online) try { await call('plauderwerk/unregister', {webhook_id: S.webhook}, 6000); } catch (e) {}
  S.loggedIn = false; const s = ws; ws = null; online = false; clearTimeout(retryT); clearInterval(pingT); if (s) s.close();
  cur = null; me = null; push = {state: 'unknown'}; wipeCache(); setTimeout(wipeCache, 900); N.logout(); renderLogin('');
}

/* ---------- Bereiche ---------- */
function show(v) {
  if (v === 'fb') return openFeedback();
  if (v === 'house') { const h = convs.filter(c => c.is_system).sort((a, b) => (b.unread > 0) - (a.unread > 0) || a.personal - b.personal)[0]; return h ? openChat(h.id) : toast('Der Haus-Kanal erscheint, sobald die Verbindung steht.'); }
  view = v; $$('.view').forEach(e => e.classList.toggle('active', e.id === 'v-' + v)); $$('#nav button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  applyBg(); if (v === 'set') renderSettings(); else if (v === 'files') loadFiles(); else renderList();
}
$('#nav').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) show(b.dataset.v); });

/* ---------- Einführung & Neuigkeiten (Vollbild beim Öffnen) ---------- */
const HOUSEPATH = 'M16 44 48 16l32 28v24a8 8 0 0 1-8 8H44L30 88V76h-6a8 8 0 0 1-8-8z';
const ART = {
  umfrage: '<svg viewBox="0 0 200 200"><rect x="36" y="44" width="128" height="112" rx="16"/><path class="m" d="M56 76h88M56 104h88M56 132h88"/><path class="a" d="M56 76h70M56 104h34M56 132h16"/><circle class="fa pulse" cx="144" cy="60" r="5"/></svg>',
  mikro: '<svg viewBox="0 0 200 200"><rect x="82" y="38" width="36" height="72" rx="18"/><path d="M64 94a36 36 0 0 0 72 0M100 130v26M80 156h40"/><path class="m" d="M36 82v28M50 70v52M150 70v52M164 82v28"/><circle class="fa pulse" cx="146" cy="46" r="7"/></svg>',
  bild: '<svg viewBox="0 0 200 200"><rect x="58" y="24" width="84" height="152" rx="16"/><path class="m" d="M58 138l26-30 20 22 14-14 24 26"/><path class="a" d="M70 152h34M96 164h34"/><circle class="fa pulse" cx="114" cy="66" r="8"/></svg>',
  hello: `<svg viewBox="0 0 96 96"><g class="float"><path d="${HOUSEPATH}"/><path d="M38 48v5M58 48v5M40 62c5 4 11 4 16 0"/><circle class="fa pulse" cx="70" cy="22" r="4"/></g></svg>`,
  home: '<svg viewBox="0 0 200 200"><path d="M40 96l60-50 60 50v60H40z"/><path class="m" d="M66 104h50M66 122h34"/><path class="a" d="M84 104h48a8 8 0 0 1 8 8v14a8 8 0 0 1-8 8h-26l-12 12v-12"/><circle class="fa pulse" cx="146" cy="66" r="5"/></svg>',
  push: '<svg viewBox="0 0 200 200"><rect x="62" y="26" width="76" height="148" rx="14"/><path class="m" d="M88 38h24"/><g class="float"><rect x="44" y="70" width="112" height="44" rx="12" style="fill:#000"/><path class="m" d="M76 86h62M76 98h40"/><circle class="fa" cx="60" cy="92" r="5"/></g></svg>',
  house: '<svg viewBox="0 0 200 200"><path d="M36 56h100a14 14 0 0 1 14 14v36a14 14 0 0 1-14 14H76l-22 20v-20H36a14 14 0 0 1-14-14V70a14 14 0 0 1 14-14z"/><path class="m" d="M44 80h76"/><rect x="44" y="94" width="34" height="14" rx="7"/><rect x="86" y="94" width="34" height="14" rx="7" class="a"/><path class="m" d="M150 134l16-14 16 14v22h-32z"/></svg>',
  offline: '<svg viewBox="0 0 200 200"><path class="m" d="M52 82a68 68 0 0 1 96 0M70 102a42 42 0 0 1 60 0"/><circle class="ft" cx="100" cy="128" r="4"/><path class="a" d="M58 52l84 96"/><g class="float"><path d="M84 160h32M108 152l8 8-8 8"/></g></svg>',
  feedback: '<svg viewBox="0 0 200 200"><path d="M46 52h108a14 14 0 0 1 14 14v52a14 14 0 0 1-14 14H96l-30 24v-24H46a14 14 0 0 1-14-14V66a14 14 0 0 1 14-14z"/><path class="m" d="M60 80h80M60 98h52"/><circle class="fa pulse" cx="150" cy="58" r="6"/></svg>'
};
ART.ordner = '<svg viewBox="0 0 200 200"><path d="M34 66a12 12 0 0 1 12-12h32l14 16h62a12 12 0 0 1 12 12v58a12 12 0 0 1-12 12H46a12 12 0 0 1-12-12z"/><path class="m" d="M34 90h132"/><g class="float"><path class="a" d="M100 104v30M88 123l12 12 12-12"/></g></svg>';
const INTRO = [
  {art: 'hello', t: 'Willkommen bei PlauderWerk', p: 'Hier schreibt ihr euch Nachrichten, einzeln oder in Gruppen, mit Fotos, Videos und Sprachnachrichten. Plaudi zeigt dir auf der Startseite, ob es etwas Neues gibt.'},
  {art: 'home', t: 'Alles bleibt zu Hause', p: 'Eure Nachrichten liegen auf eurem eigenen Home Assistant und nicht bei einem Anbieter.'},
  {art: 'push', t: 'Meldungen und Antworten', p: 'Neue Nachrichten kommen auch bei geschlossener App an. Du antwortest direkt in der Meldung.'},
  {art: 'house', t: 'Das Haus redet mit', p: 'Im Bereich Haus stehen Meldungen mit Knöpfen. Du kannst das Haus auch etwas fragen.'},
  {art: 'offline', t: 'Auch ohne Netz', p: 'Die letzten Nachrichten bleiben lesbar. Was du ohne Verbindung schreibst, sendet die App, sobald sie wieder verbunden ist.'},
  {art: 'feedback', t: 'Halten für mehr', p: 'Halte eine Nachricht gedrückt, um zu antworten, zu reagieren, zu bearbeiten oder zu löschen. Dein Feedback ist unten nur einen Tipp entfernt.'}
];
const NEWS = [
  {v: '1.9', art: 'ordner', t: 'Meine Ablage', p: 'Ganz oben in der Chatliste steht jetzt „Meine Ablage“, ein Chat nur für dich. Schick dir dort selbst Nachrichten, Fotos und Dateien. Hältst du in einem anderen Chat eine Nachricht gedrückt, kopierst oder verschiebst du sie dorthin.'},
  {v: '1.8', art: 'ordner', t: 'Dateien in Ordnern ablegen', p: 'Halte im Chat ein Foto oder eine Datei gedrückt und wähle „In Ordner ablegen“. Unter „Dateien“ findest du alles wieder: in einem Bereich nur für dich und einem gemeinsamen. Dort legst du Ordner an und lädst auch Dateien vom Handy hoch.'},
  {v: '1.7', art: 'umfrage', t: 'Umfragen und Standort', p: 'Tippe im Chat auf das Plus oder halte den Senden-Knopf gedrückt. Dort erstellst du Umfragen und Abstimmungen und schickst einmalig deinen Standort. Abgestimmt wird direkt im Chat.'},
  {v: '1.6', art: 'mikro', t: 'Sprachnachrichten und Videos', p: 'Tippe im Chat auf das Mikrofon, sprich und tippe auf Senden. Videos nimmst du über das Plus auf, bis zu drei Minuten. Die App verkleinert sie vor dem Senden und entfernt den Aufnahmeort.'},
  {v: '1.5', art: 'bild', t: 'Dein eigener Hintergrund', p: 'In den Einstellungen unter Darstellung wählst du aus sechs Vorlagen, mischst Farbe und Muster selbst oder nimmst ein eigenes Foto. Chats und Startseite können je einen eigenen Hintergrund haben.'},
  {v: '1.4', art: 'push', t: 'Ruhezeit für Meldungen', p: 'In den Einstellungen legst du fest, von wann bis wann keine Meldungen kommen. Das gilt auf dem Handy und im Browser. Danach bekommst du eine Zusammenfassung.'},
  {v: '1.3', art: 'home', t: 'Chats und Gruppen löschen', p: 'Halte einen Chat in der Liste gedrückt oder tippe im Chat oben auf den Namen. Du kannst ihn nur für dich oder für alle löschen.'},
  {v: '1.2', art: 'home', t: 'Passt jetzt auf den Bildschirm', p: 'Eine lange Adresse in den Einstellungen machte die Seite zu breit. Sie bricht jetzt um, und nichts lässt sich mehr seitlich verschieben.'},
  {v: '1.1', art: 'hello', t: 'Hilfe bei doppelten Meldungen', p: 'In den Einstellungen steht jetzt, wie du doppelte Meldungen abschaltest, wenn auch die Home-Assistant-App installiert ist.'},
  {v: '1.0', art: 'hello', t: 'PlauderWerk ist da', p: 'Der Chat für euer Zuhause: Einzel- und Gruppenchats, Fotos, Reaktionen, Meldungen vom Haus.'}
];
const vNum = v => String(v || '0').split('.').reduce((a, x, i) => a + (+x || 0) / Math.pow(100, i), 0);
let newsIdx = 0, newsList = [];
function maybeShowNews() {
  const seen = LS.get('newsSeen', null);
  LS.set('newsSeen', VER);
  if (!seen) {
    const neu = NEWS.filter(n => n.v === VER);
    return openNews(INTRO.concat(neu.length ? [] : []), 'Willkommen · Version ' + VER);
  }
  if (seen === VER) return;
  const list = NEWS.filter(n => vNum(n.v) > vNum(seen) && vNum(n.v) <= vNum(VER));
  if (list.length) openNews(list, 'Neu seit Version ' + seen);
}
function openNews(list, kicker) {
  newsList = list; newsIdx = 0;
  $('#newsKicker').textContent = kicker || 'Neuigkeiten';
  $('#newsTrack').innerHTML = list.map(n => `<div class="slide"><div class="art">${ART[n.art] || ''}</div><div class="tag">${n.v ? 'Version ' + n.v : 'PlauderWerk'}</div><h3>${n.t}</h3><p>${n.p}</p></div>`).join('');
  $('#newsDots').innerHTML = list.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('');
  $('#news').hidden = false; $('#newsTrack').scrollLeft = 0; newsMark(0);
}
function newsMark(i) {
  newsIdx = i;
  $$('#newsDots i').forEach((d, k) => d.classList.toggle('on', k === i));
  $$('#newsTrack .slide').forEach((d, k) => d.classList.toggle('vis', k === i));
  $('#newsNext').textContent = i === newsList.length - 1 ? 'Los geht’s' : 'Weiter';
}
function closeNews() { $('#news').hidden = true; }
$('#newsTrack').addEventListener('scroll', e => { const t = e.target, i = Math.round(t.scrollLeft / t.clientWidth); if (i !== newsIdx) newsMark(i); });
$('#newsNext').addEventListener('click', () => {
  if (newsIdx >= newsList.length - 1) return closeNews();
  const t = $('#newsTrack'); t.scrollTo({left: (newsIdx + 1) * t.clientWidth, behavior: 'smooth'}); newsMark(newsIdx + 1);
});
$('#newsClose').addEventListener('click', closeNews);

/* ---------- Feedback ---------- */
const FB = {
  type: ['Lob', 'Fehler', 'Idee / Wunsch', 'Frage'],
  area: ['Chats', 'Fotos und Dateien', 'Push', 'Haus', 'Anmeldung', 'Plaudi', 'Design', 'Sonstiges'],
  quick: ['Push kommt nicht', 'Push kommt doppelt', 'Nachricht bleibt hängen', 'Keine Verbindung unterwegs', 'Foto lässt sich nicht senden', 'Aufnahme klappt nicht', 'Haus antwortet nicht', 'Gefällt mir sehr']
};
const fbSel = {type: 'Lob', area: new Set(), quick: new Set(), rate: 0};
function fbRender() {
  $('#fbType').innerHTML = FB.type.map(t => `<button class="chip ${fbSel.type === t ? 'on' : ''}" data-fbt="${t}">${t}</button>`).join('');
  $('#fbArea').innerHTML = FB.area.map(t => `<button class="chip ${fbSel.area.has(t) ? 'on' : ''}" data-fba="${t}">${t}</button>`).join('');
  $('#fbQuick').innerHTML = FB.quick.map(t => `<button class="chip ${fbSel.quick.has(t) ? 'on' : ''}" data-fbq="${t}">${t}</button>`).join('');
  const words = ['', 'geht so', 'okay', 'gut', 'sehr gut', 'großartig'];
  $('#fbRate').innerHTML = [1, 2, 3, 4, 5].map(i => `<button class="${i <= fbSel.rate ? 'on' : ''}" data-fbr="${i}" aria-label="${i} von 5"></button>`).join('') + `<span>${fbSel.rate ? fbSel.rate + ' / 5 · ' + words[fbSel.rate] : 'antippen'}</span>`;
}
const devInfo = () => { return N.deviceInfo(); };
function openFeedback() { fbRender(); $('#fbDevInfo').textContent = 'PlauderWerk ' + VER + ' · ' + devInfo(); $('#fb').hidden = false; }
function closeFeedback() { $('#fb').hidden = true; }
function fbCompose() {
  const L = ['PlauderWerk ' + VER + ' – Feedback', '', 'Art: ' + fbSel.type];
  if (fbSel.area.size) L.push('Bereich: ' + [...fbSel.area].join(', '));
  if (fbSel.rate) L.push('Bewertung: ' + '●'.repeat(fbSel.rate) + '○'.repeat(5 - fbSel.rate) + ' (' + fbSel.rate + '/5)');
  if (fbSel.quick.size) L.push('', ...[...fbSel.quick].map(q => '• ' + q));
  const txt = $('#fbText').value.trim(); if (txt) L.push('', txt);
  if ($('#fbDev').checked) {
    L.push('', '—', 'App: PlauderWerk ' + VER, 'Gerät: ' + devInfo(),
      'Verbindung: ' + (online ? 'ja' : 'nein') + ' · Push: ' + (PUSH[push.state] || push.state));
  }
  return L.join('\n');
}
$('#fb').addEventListener('click', e => {
  if (e.target.id === 'fb') return closeFeedback();
  const b = e.target.closest('[data-fbt],[data-fba],[data-fbq],[data-fbr]'); if (!b) return;
  if (b.dataset.fbt) fbSel.type = b.dataset.fbt;
  const tog = (set, v) => set.has(v) ? set.delete(v) : set.add(v);
  if (b.dataset.fba) tog(fbSel.area, b.dataset.fba);
  if (b.dataset.fbq) tog(fbSel.quick, b.dataset.fbq);
  if (b.dataset.fbr) fbSel.rate = +b.dataset.fbr === fbSel.rate ? 0 : +b.dataset.fbr;
  fbRender();
});
$('#fbClose').addEventListener('click', closeFeedback);
$('#fbSend').addEventListener('click', () => {
  const text = fbCompose();
  N.share('PlauderWerk ' + VER + ' – Feedback', text);
  closeFeedback(); $('#fbText').value = ''; fbSel.area.clear(); fbSel.quick.clear(); fbSel.rate = 0;
});


/* ---------- Zurück-Taste, App im Vordergrund ---------- */
window.onBack = () => {
  if (!$('#viewer').hidden) { closeViewer(); return true; }
  if (!$('#news').hidden) { closeNews(); return true; }
  if (!$('#sheet').hidden) { closeSheet(); return true; }
  if (!$('#fb').hidden) { closeFeedback(); return true; }
  if (!$('#login').hidden) return false;
  if (cur) { if (!$('#chatSearch').hidden) { $('#chatSearchBtn').click(); return true; } leaveChat(); return true; }
  if (view === 'files' && fat.path) { $('#fUp').click(); return true; }
  if (view !== 'chats') { show('chats'); return true; }
  if (!$('#searchBox').hidden) { $('#searchBtn').click(); return true; }
  return false;
};
window.onActive = on => {
  active = on; if (!S.loggedIn) return;
  if (!on) return sendFocus();
  S = Object.assign(S, JSON.parse(N.state())); renderAll(); retry = 0;
  if (!online) { if (!connecting) connect(); return; }
  sendFocus(); if (cur) markRead(cur);
  call('ping', null, 5000).catch(() => {});
};
window.onNet = () => { if (!online && !connecting) { retry = 0; connect(); } };

/* ---------- Start ---------- */
(() => {
  applyBg();
  if (S.loggedIn) { $('#app').hidden = false; renderAll(); connect(); } else renderLogin('');
  const sp = $('#splash'); let done = false;
  const hide = () => { if (done) return; done = true; sp.classList.add('out'); setTimeout(() => { sp.remove(); if (!pendingChat && !cur) maybeShowNews(); }, 300); };
  setTimeout(hide, 1150); sp.addEventListener('click', hide);
  N.ready();
})();
