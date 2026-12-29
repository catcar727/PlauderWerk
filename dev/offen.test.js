/* HA Chat im Dashboard: Der geöffnete Chat bleibt beim Tab-Wechsel offen. Braucht dev/run_ha.sh und dev/setup_ha.py.
   Mit --ohne läuft HA Chat ohne das Modul, dann müssen die Prüfungen nach langer Pause fehlschlagen. */
const {chromium} = require('/opt/node22/lib/node_modules/playwright');
const B = 'http://127.0.0.1:8123', code = require('fs').readFileSync(__dirname + '/../dashboard/chat-offen-halten.js', 'utf8');
const URI = 'data:text/javascript;base64,' + Buffer.from(code).toString('base64'), without = process.argv.includes('--ohne');
let bad = 0; const ok = (c, t) => { console.log(c ? 'OK  ' : 'FEHLER', t); if (!c) bad++; };
(async () => {
  const br = await chromium.launch({executablePath: '/usr/bin/google-chrome', args: ['--no-proxy-server']});
  const mk = async (viewport, user = 'anna') => {
    const c = await br.newContext({viewport, locale: 'de-DE'});
    /* 5 Minuten im Hintergrund dauern hier 1,5 Sekunden, Tab-Wechsel wird nachgestellt */
    await c.addInitScript(() => { const o = window.setTimeout; window.setTimeout = (f, d, ...a) => o(f, d === 300000 ? 1500 : d, ...a);
      let h = false; Object.defineProperty(document, 'hidden', {get: () => h}); Object.defineProperty(document, 'visibilityState', {get: () => h ? 'hidden' : 'visible'});
      window.tHide = v => { h = v; document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event(v ? 'blur' : 'focus')); };
      window.tCard = () => { let r = null; const f = n => { if (n.localName === 'ha-chat-card') r = n; for (const x of n.children || []) f(x); if (n.shadowRoot) f(n.shadowRoot); }; f(document.body); return r; };
      window.tGo = u => { history.pushState(null, '', u); window.dispatchEvent(new CustomEvent('location-changed', {detail: {replace: false}})); }; });
    const p = await c.newPage(); p.setDefaultTimeout(15000);
    await p.goto(B + '/'); await p.fill('input[name=username]', user); await p.fill('input[name=password]', 'test1234'); await p.keyboard.press('Enter');
    await p.waitForFunction(() => document.querySelector('home-assistant')?.hass?.connection); return p;
  };
  const ws = (p, m) => p.evaluate(m => document.querySelector('home-assistant').hass.callWS(m), m);
  const st = p => p.evaluate(() => { const c = tCard(); return c && {open: c._openId || null, draft: c.$ta?.value || '', send: !c.$primary?.disabled}; });
  const ready = p => p.waitForFunction(() => tCard()?._ready && tCard().$items.children.length);
  const long = async p => { await p.evaluate(() => tHide(true)); await p.waitForFunction(() => !document.querySelector('home-assistant').hass.connected); await p.evaluate(() => { tCard() && (tCard().old = 1); tHide(false); }); await p.waitForTimeout(3000); await ready(p); };
  const D = {width: 1300, height: 850}, M = {width: 390, height: 800};

  const s = await mk(D), info = await ws(s, {type: 'ha_chat/info'}), id = n => info.users.find(u => u.name === n).id;
  const [ben, clara] = await Promise.all(['Ben', 'Clara'].map(async n => (await ws(s, {type: 'ha_chat/create', members: [id(n)]})).conversation_id));
  if (!(await ws(s, {type: 'lovelace/dashboards/list'})).some(d => d.url_path === 'ha-chat')) await ws(s, {type: 'lovelace/dashboards/create', url_path: 'ha-chat', title: 'CHAT', mode: 'storage', show_in_sidebar: true});
  await ws(s, {type: 'lovelace/config/save', url_path: 'ha-chat', config: {views: [{type: 'panel', path: 'chat', title: 'Chat', cards: [{type: 'custom:ha-chat-full-card'}]}]}});
  for (const r of await ws(s, {type: 'lovelace/resources'})) await ws(s, {type: 'lovelace/resources/delete', resource_id: r.id});
  if (!without) await ws(s, {type: 'lovelace/resources/create', res_type: 'module', url: URI});

  const start = async (vp, user) => { const p = await mk(vp, user); await p.goto(B + '/ha-chat/chat'); await ready(p); return p; };
  const pick = (p, c) => p.evaluate(c => tCard()._open(c), c);
  const T = {
    'PC': async () => {
      const p = await start(D); await p.locator('ha-chat-card [data-a=open]').first().click(); const first = (await st(p)).open; ok(first, 'PC: Chat per Klick geöffnet');
      await pick(p, ben); await p.locator('ha-chat-card textarea').fill('Entwurf Ben'); await pick(p, clara); await p.locator('ha-chat-card textarea').fill('Entwurf Clara');
      await long(p); let x = await st(p); ok(x.open === clara && x.draft === 'Entwurf Clara' && x.send, 'PC: nach langer Pause im anderen Tab ist der Chat samt Entwurf offen');
      await pick(p, ben); ok((await st(p)).draft === 'Entwurf Ben', 'PC: Entwurf im zweiten Chat ist auch noch da');
      await p.reload(); await ready(p); await p.waitForTimeout(500); ok((await st(p)).open === ben, 'PC: nach Neuladen offen');
      await p.evaluate(() => tGo('/profile')); await p.waitForTimeout(2000); await p.evaluate(() => tGo('/ha-chat/chat')); await p.waitForTimeout(1500); await ready(p); ok((await st(p)).open === ben, 'PC: nach Wechsel zu einer anderen Seite in Home Assistant offen');
      await p.locator('ha-chat-card textarea').fill('Gesendet'); await p.locator('ha-chat-card textarea').press('Enter'); await p.waitForTimeout(1000); await p.reload(); await ready(p); await p.waitForTimeout(500);
      x = await st(p); ok(x.open === ben && x.draft === '', 'PC: Gesendetes kommt nicht als Entwurf zurück');
      await p.goto(B + '/ha-chat/chat?ha_chat=' + clara); await ready(p); await p.waitForTimeout(800); x = await st(p); ok(x.open === clara && x.draft === 'Entwurf Clara', 'PC: Link aus einer Mitteilung geht vor, Entwurf bleibt');
    },
    'Handy': async () => {
      const p = await start(M); await pick(p, ben); await long(p); ok((await st(p)).open === ben, 'Handy: nach langer Pause offen');
      await p.locator('ha-chat-card [data-a=back]').click(); await long(p); ok((await st(p)).open === null, 'Handy: nach „Zurück“ bleibt die Chatliste stehen');
    },
    'Personen': async () => {
      const p = await start(D); await pick(p, clara); await p.waitForTimeout(300);
      const old = await p.evaluate(() => sessionStorage.getItem('pw_chat_offen'));
      const q = await mk(D, 'ben'); await q.evaluate(v => v && sessionStorage.setItem('pw_chat_offen', v), old); await q.goto(B + '/ha-chat/chat'); await ready(q); await q.waitForTimeout(500);
      ok((await st(q)).open === null, 'Andere Person im selben Tab bekommt nichts davon');
    }
  };
  await Promise.all(Object.entries(T).map(([n, f]) => f().catch(e => ok(false, n + ': ' + e.message.slice(0, 200)))));
  await br.close(); console.log(bad ? bad + ' Fehler' : 'Alles in Ordnung'); process.exit(bad ? 1 : 0);
})();
