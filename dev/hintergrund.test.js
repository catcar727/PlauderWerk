/* Hintergründe einstellen. Läuft ohne Home Assistant, nur mit dev/serve.py und Beispielchats im Zwischenspeicher. */
const {chromium} = require('/opt/node22/lib/node_modules/playwright');
let bad = 0; const ok = (c, t) => { console.log(c ? 'OK  ' : 'FEHLER', t); if (!c) bad++; };
(async () => {
  const br = await chromium.launch({args: ['--no-proxy-server']}), now = Math.floor(Date.now() / 1000);
  for (const w of [320, 390]) {
    const p = await (await br.newContext({viewport: {width: w, height: 844}, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'de-DE'})).newPage(); p.setDefaultTimeout(6000); await p.route(/:8123/, r => r.abort());
    p.on('pageerror', e => { bad++; console.log('JS-FEHLER', e.message); });
    await p.addInitScript(now => {
      if (sessionStorage.getItem('init')) return; sessionStorage.setItem('init', '1'); sessionStorage.setItem('mock', '{"refresh":"x"}');
      const m = (id, s, text, x) => Object.assign({id, conversation_id: 1, sender_id: s, sender_name: s === 'a' ? 'Anna' : 'Ben', text, created_at: now - 900 + id * 60}, x), L = [m(1, 'b', 'Bist du schon unterwegs?'), m(2, 'a', 'Ja, in zehn Minuten.', {reply: {id: 1, sender_id: 'b', text: 'Bist du schon unterwegs?'}}), m(3, 'b', 'Brot und Milch wären super.', {reactions: [{emoji: '👍', user_id: 'a'}]}), m(4, 'b', '', {deleted: true})];
      const mem = [{user_id: 'a', name: 'Anna', last_read: 2}, {user_id: 'b', name: 'Ben', last_read: 4}], P = (k, v) => localStorage.setItem('pw_' + k, JSON.stringify(v));
      P('newsSeen', '1.0'); P('me', 'a'); P('users', [{id: 'a', name: 'Anna'}, {id: 'b', name: 'Ben'}]); P('m_1', L);
      P('convs', [{id: 1, name: 'Ben', other_id: 'b', members: mem, unread: 2, last_message: L[2], updated_at: now}, {id: 2, name: 'Familie', is_group: true, members: mem, unread: 0, last_message: m(9, 'a', 'Samstag passt mir gut.'), updated_at: now}]);
    }, now);
    await p.goto('http://127.0.0.1:8200/'); await p.waitForTimeout(1700); await p.click('#newsClose').catch(() => {});
    const st = () => p.evaluate(() => ({home: !document.querySelector('#bgHome').hidden && document.querySelector('#bgHome i').style.backgroundImage, chat: !document.querySelector('#bgChat').hidden && document.querySelector('#bgChat i').style.backgroundImage}));
    const breit = () => p.evaluate(() => { const s = document.querySelector('.sheet-in'); return s.scrollWidth <= s.clientWidth && document.documentElement.scrollWidth <= innerWidth && [...s.querySelectorAll('*')].every(e => !e.getClientRects().length || e.closest('.ph') || e.getBoundingClientRect().right <= innerWidth); });
    const shot = n => w === 390 ? p.screenshot({path: `/tmp/shots/bg-${n}.png`}) : null, tap = s => p.click('#bgSheet ' + s);
    const sheet = async () => { await p.click('#nav [data-v=set]'); await p.click('[data-act=bg]'); }, home = async () => { await p.click('#sheetClose'); await p.click('#nav [data-v=chats]'); };
    let s = await st(); ok(!s.home && !s.chat, w + ': Anfangs schwarz wie bisher');
    await sheet(); ok(await breit(), 'Auswahl nicht zu breit'); await tap('[data-m=tpl]'); await tap('[data-t=meer]'); await p.waitForTimeout(200); ok(await breit(), 'Vorlagen nicht zu breit'); await shot('vorlagen');
    ok(!(await st()).home, 'Einstellungen selbst bleiben schwarz'); await home(); s = await st(); ok(s.home && s.chat && s.home !== s.chat, 'Vorlage auf beiden Seiten, Startseite mit eigener Fassung'); await shot('home');
    await p.click('#list .row'); await p.waitForTimeout(200); await shot('chat'); await p.click('#chatBack');
    await sheet(); await tap('[data-w=chat]'); await home(); s = await st(); ok(!s.home && s.chat, 'Nur in Chats');
    await sheet(); await tap('[data-w=list]'); await home(); s = await st(); ok(s.home && !s.chat, 'Nur auf der Startseite');
    await sheet(); await tap('[data-w=two]'); await tap('[data-m=pic]'); await tap('[data-foto]'); await p.waitForTimeout(300); await tap('[data-p=list]'); await tap('[data-m=pic]'); await tap('[data-foto]'); await p.waitForTimeout(300);
    ok(await breit(), 'Foto nicht zu breit'); await shot('foto'); await home(); s = await st(); ok(/blob:/.test(s.home) && /blob:/.test(s.chat) && s.home !== s.chat, 'Zwei verschiedene Fotos'); await shot('foto-home');
    await p.click('#list .row'); await p.waitForTimeout(200); await shot('foto-chat'); await p.click('#chatBack');
    await p.reload(); await p.waitForTimeout(1600); s = await st(); ok(/blob:/.test(s.home) && /blob:/.test(s.chat) && s.home !== s.chat, 'Bleibt nach Neustart');
    await sheet(); await tap('[data-p=list]'); await tap('[data-m=mix]'); await tap('[data-k=huegel]'); await p.fill('[data-r=hue]', '120'); await p.fill('[data-r=dim]', '20'); await p.dispatchEvent('[data-r=dim]', 'change'); ok(await breit(), 'Selbst gestalten nicht zu breit'); await shot('mix');
    ok(await p.evaluate(() => { const b = JSON.parse(localStorage.getItem('pw_bg')); return b.cfg.list.dim.mix === 20 && b.cfg.chat.mode === 'pic'; }), 'Regler gespeichert, Chats unverändert');
    await home(); await p.click('#nav [data-v=set]'); await shot('set'); await p.evaluate(() => { bgCfg('chat'); wipeCache(); }); s = await st(); ok(!s.home && !s.chat && await p.evaluate(() => !Object.keys(sessionStorage).some(k => k.startsWith('bg_'))), 'Abmelden löscht Auswahl und Fotos');
  }
  await br.close(); console.log(bad ? 'ERGEBNIS: ' + bad + ' FEHLER' : 'ERGEBNIS: alles in Ordnung'); process.exit(bad ? 1 : 0);
})().catch(e => { console.log('ABBRUCH', e.message.slice(0, 700)); process.exit(1); });
