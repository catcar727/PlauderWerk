/* HA Chat im eigenen Fenster: Knopf, Ansicht ohne Home Assistant drumherum, Installation als App.
   Braucht dev/run_ha.sh und dev/setup_ha.py. Weitere Dashboard-Module zum Mitprüfen als Argumente, Bilder mit BILDER=Ordner. */
const {chromium} = require('/opt/node22/lib/node_modules/playwright'), fs = require('fs');
const B = 'http://127.0.0.1:8123', shots = process.env.BILDER;
const files = [__dirname + '/../dashboard/chat-fenster.js', ...process.argv.slice(2)];
let bad = 0; const ok = (c, t) => { console.log(c ? 'OK  ' : 'FEHLER', t); if (!c) bad++; };
(async () => {
  const br = await chromium.launch({executablePath: '/usr/bin/google-chrome', args: ['--no-proxy-server']});
  const ctx = await br.newContext({viewport: {width: 1300, height: 850}, screen: {width: 1920, height: 1080}, locale: 'de-DE'});
  await ctx.addInitScript(() => {
    window.tFind = name => { let r = null; const f = n => { if (n.localName === name) r = n; for (const x of n.children || []) f(x); if (n.shadowRoot) f(n.shadowRoot); }; f(document.body); return r; };
    window.tGo = u => { history.pushState(null, '', u); window.dispatchEvent(new CustomEvent('location-changed', {detail: {replace: false}})); };
  });
  const p = await ctx.newPage(); p.setDefaultTimeout(15000);
  await p.goto(B + '/'); await p.fill('input[name=username]', 'anna'); await p.fill('input[name=password]', 'test1234'); await p.keyboard.press('Enter');
  await p.waitForFunction(() => document.querySelector('home-assistant')?.hass?.connection);
  const ws = m => p.evaluate(m => document.querySelector('home-assistant').hass.callWS(m), m);
  const ben = (await ws({type: 'ha_chat/info'})).users.find(u => u.name === 'Ben').id;
  const conv = (await ws({type: 'ha_chat/create', members: [ben]})).conversation_id;
  if (!(await ws({type: 'lovelace/dashboards/list'})).some(d => d.url_path === 'ha-chat')) await ws({type: 'lovelace/dashboards/create', url_path: 'ha-chat', title: 'CHAT', mode: 'storage', show_in_sidebar: true});
  await ws({type: 'lovelace/config/save', url_path: 'ha-chat', config: {views: [{type: 'panel', path: 'chat', title: 'Chat', cards: [{type: 'custom:ha-chat-full-card'}]}]}});
  for (const r of await ws({type: 'lovelace/resources'})) await ws({type: 'lovelace/resources/delete', resource_id: r.id});
  for (const f of files) await ws({type: 'lovelace/resources/create', res_type: 'module', url: 'data:text/javascript;base64,' + fs.readFileSync(f).toString('base64')});

  const ready = q => q.waitForFunction(() => { const c = tFind('ha-chat-card'); return c?._ready && c.$items.children.length; });
  /* Was liegt an den Ecken und in der Mitte wirklich obenauf? */
  const alone = q => q.evaluate(() => {
    const top = (x, y) => { let e = document.elementFromPoint(x, y); while (e?.shadowRoot?.elementFromPoint(x, y) && e.shadowRoot.elementFromPoint(x, y) !== e && e.localName !== 'ha-chat-card') e = e.shadowRoot.elementFromPoint(x, y); return e?.localName; };
    const w = innerWidth - 3, h = innerHeight - 3, r = tFind('ha-chat-card').shadowRoot.querySelector('.wrap').getBoundingClientRect();
    return [[3, 3], [w, 3], [3, h], [w, h], [w / 2, h / 2]].every(([x, y]) => top(x, y) === 'ha-chat-card') && Math.abs(r.height - innerHeight) < 2 && Math.abs(r.width - innerWidth) < 2;
  });
  const shot = (q, n) => shots && q.screenshot({path: `${shots}/${n}.png`});
  const manifest = async q => JSON.parse((await (await ctx.newCDPSession(q)).send('Page.getAppManifest')).data || '{}');

  await p.goto(B + '/ha-chat/chat'); await ready(p);
  ok(!(await alone(p)), 'Normale Seite: Home Assistant bleibt wie bisher');
  await p.evaluate(c => tFind('ha-chat-card')._open(c), conv); await p.locator('ha-chat-card textarea').fill('Angefangen'); await shot(p, 'webseite');
  const [w] = await Promise.all([p.waitForEvent('popup'), p.locator('ha-chat-card [data-pw-fenster]').click()]);
  w.setDefaultTimeout(15000); await ready(w); await w.waitForTimeout(1500);
  ok(await alone(w), 'Fenster: nur der Chat ist zu sehen'); await shot(w, 'fenster');
  ok(await w.locator('ha-chat-card [data-pw-fenster]').count() === 0, 'Fenster: kein zweiter Knopf');
  if (files.length > 1) ok(await w.evaluate(c => { const x = tFind('ha-chat-card'); return x._openId === c && x.$ta.value === 'Angefangen'; }, conv), 'Fenster: offener Chat und angefangener Text kommen mit');
  await p.locator('ha-chat-card [data-pw-fenster]').click(); await p.waitForTimeout(500); ok(ctx.pages().length === 2, 'Zweiter Klick öffnet kein weiteres Fenster');
  await p.close(); await w.evaluate(c => tFind('ha-chat-card')._open(c), conv);
  await w.locator('ha-chat-card textarea').fill('Aus dem Fenster'); await w.locator('ha-chat-card textarea').press('Enter');
  await w.locator('ha-chat-card .msgs', {hasText: 'Aus dem Fenster'}).waitFor(); ok(true, 'Fenster: Senden geht, auch wenn die Webseite zu ist');
  await w.reload(); await ready(w); await w.waitForTimeout(1500); ok(await alone(w), 'Fenster: nach Neuladen weiter nur der Chat');
  /* setViewportSize ändert auch die Bildschirmgröße, am PC bleibt sie gleich */
  await w.evaluate(() => { for (const [k, v] of [['width', 1920], ['height', 1080]]) Object.defineProperty(screen, k, {get: () => v}); });
  await w.setViewportSize({width: 420, height: 700}); await w.waitForTimeout(1000); ok(await alone(w), 'Fenster: auch schmal nur der Chat'); await shot(w, 'fenster-schmal');
  await w.setViewportSize({width: 1000, height: 760});

  let m = await manifest(w); ok(m.name === 'PlauderWerk' && m.start_url === B + '/ha-chat/chat?fenster=1', 'Als App: Name und Startadresse stimmen');
  const e = (await (await ctx.newCDPSession(w)).send('Page.getInstallabilityErrors')).installabilityErrors.map(x => x.errorId).filter(x => x !== 'in-incognito');
  ok(!e.length, 'Als App: Chrome kann sie installieren ' + e.join());
  await w.evaluate(() => tGo('/profile')); await w.waitForTimeout(2000); m = await manifest(w);
  ok(m.name === 'Home Assistant' && await w.evaluate(() => !document.querySelector('home-assistant').hass.kioskMode), 'Andere Seite in Home Assistant: alles wieder normal');
  await w.evaluate(() => tGo('/ha-chat/chat')); await w.waitForTimeout(1500); await ready(w); await w.waitForTimeout(500); ok(await alone(w), 'Zurück zum Chat: wieder nur der Chat');
  const n = await ctx.newPage(); await n.goto(B + '/ha-chat/chat'); await ready(n); ok(!(await alone(n)), 'Neuer Tab: normale Seite');
  await br.close(); console.log(bad ? bad + ' Fehler' : 'Alles in Ordnung'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e.message); process.exit(1); });
