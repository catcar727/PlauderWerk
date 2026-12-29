/* Kein Bereich darf sich seitlich verschieben lassen, auch nicht auf schmalen Handys und mit langen Namen. */
const {chromium} = require('/opt/node22/lib/node_modules/playwright');
const LANG = 'https://abcdefghijklmnopqrstuvwxyz0123456789abcdef.ui.nabu.casa';
const FREI = ['newsTrack', 'files', 'vBody']; // hier ist Wischen gewollt
let bad = 0;
(async () => {
  const br = await chromium.launch({args: ['--no-proxy-server', '--disable-web-security']});
  const check = async (p, w, name) => {
    const r = await p.evaluate(frei => {
      const out = [], W = document.documentElement.clientWidth;
      if (window.visualViewport.width < W - 1 || document.documentElement.scrollWidth > W) out.push('Seite ' + document.documentElement.scrollWidth + ' statt ' + W);
      for (const e of document.querySelectorAll('body *')) {
        if (!e.getClientRects().length || frei.some(f => e.closest('#' + f))) continue;
        const o = getComputedStyle(e).overflowX;
        if ((o === 'auto' || o === 'scroll') && e.scrollWidth > e.clientWidth && e.tagName !== 'TEXTAREA') out.push(`${e.id || e.className}: ${e.scrollWidth} statt ${e.clientWidth}`);
        const b = e.getBoundingClientRect();
        if (e instanceof HTMLElement && b.right > W + .6 && b.width) out.push(`ragt heraus: ${e.tagName}.${e.className}#${e.id} bis ${b.right.toFixed(1)}`);
      }
      return [...new Set(out)].slice(0, 8);
    }, FREI);
    if (r.length) { bad++; console.log('FEHLER', w, name, r); }
  };
  await Promise.all([[320, 3], [360, 3], [384, 3.75], [411.4, 3.5]].map(async ([w, d]) => {
    const c = await br.newContext({viewport: {width: Math.floor(w), height: 780}, deviceScaleFactor: d, isMobile: true, hasTouch: true, locale: 'de-DE'}), p = await c.newPage();
    p.setDefaultTimeout(9000);
    await p.goto('http://127.0.0.1:8200/?u=anna'); await p.waitForTimeout(1600);
    await check(p, w, 'Neuigkeiten'); await p.click('#newsClose').catch(() => {});
    await check(p, w, 'Anmeldung'); await p.fill('#adr', LANG); await p.click('#loginBtn'); await p.waitForSelector('#list .row'); await p.waitForTimeout(500);
    await check(p, w, 'Chatliste');
    await p.click('#searchBtn'); await check(p, w, 'Suche');
    await p.click('#newBtn'); await p.waitForTimeout(300); await check(p, w, 'Neuer Chat'); await p.click('#sheetClose');
    await p.click('#nav [data-v=files]'); await p.waitForSelector('#fList .empty:not(:has-text("Wird geladen")), #fList .frow'); await check(p, w, 'Dateien');
    await p.evaluate(() => { fdata = {entries: [{name: 'W'.repeat(110), dir: true}, {name: 'x'.repeat(100) + '.pdf', size: 5e7, modified: 1, mime: 'application/pdf'}]}; fat = {area: 'all', path: 'W'.repeat(110)}; renderFilesView(); }); await check(p, w, 'Dateien mit langen Namen'); if (w === 320) await p.screenshot({path: '/tmp/shots/breite-dateien.png'});
    await p.evaluate(() => entrySheet(fdata.entries[1])); await check(p, w, 'Datei-Menü'); await p.click('#sheetClose'); await p.evaluate(() => { fat = {area: 'me', path: ''}; });
    await p.click('#nav [data-v=set]'); await p.waitForSelector('.set');
    await p.evaluate(l => { const o = N.state; N.state = () => JSON.stringify({...JSON.parse(o()), base: l, notif: false}); window.echt = {o, push, update}; push = {state: 'error', error: 'SERVICE_NOT_AVAILABLE_FOR_THIS_DEVICE_AND_PROJECT'}; update = {state: 'available'}; renderSettings(); }, LANG);
    await check(p, w, 'Einstellungen'); if (w === 360) await p.screenshot({path: '/tmp/shots/breite-einst.png'});
    for (const a of ['dbl', 'priv', 'lic']) { await p.click(`[data-act=${a}]`); await p.waitForTimeout(200); await check(p, w, a); await p.click('#sheetClose'); }
    await p.evaluate(() => { N.state = echt.o; push = echt.push; update = echt.update; S = Object.assign(S, JSON.parse(N.state())); });
    await p.click('#nav [data-v=fb]'); await p.waitForTimeout(200); await check(p, w, 'Feedback'); await p.click('#fbClose');
    await p.click('#nav [data-v=house]'); await p.waitForSelector('#chat:not([hidden])'); await p.waitForTimeout(500); await check(p, w, 'Haus'); await p.click('#chatBack');
    await p.click('#nav [data-v=chats]'); await p.locator('#list .row:has-text("Ben")').first().click(); await p.waitForTimeout(500);
    await p.fill('#input', 'https://example.org/' + 'x'.repeat(90) + ' ' + 'Donaudampfschiff'.repeat(6)); await p.click('#sendBtn'); await p.waitForTimeout(500);
    await p.click('#micBtn'); await p.waitForTimeout(1300); await check(p, w, 'Aufnahme'); await p.click('#recSend'); await p.waitForSelector('.b.out[data-id] .vo');
    await p.click('#attBtn'); await p.waitForTimeout(200); await check(p, w, 'Anhängen'); await p.click('[data-a=video]'); await p.waitForSelector('#vidP'); await check(p, w, 'Video wird vorbereitet'); await p.waitForSelector('#files .fi img'); await p.click('#sendBtn'); await p.waitForSelector('.b.out[data-id] .vid');
    await check(p, w, 'Chat');
    await p.click('#attBtn'); await check(p, w, 'Plus-Menü'); await p.click('[data-a=poll]'); await p.fill('#pollQ', 'x'.repeat(200)); await p.fill('[data-opt="0"]', 'Donaudampfschiff'.repeat(6)); await p.fill('[data-opt="1"]', 'kurz'); await check(p, w, 'Umfrage erstellen'); await p.click('[data-a=send]'); await p.waitForTimeout(600); await check(p, w, 'Umfrage');
    await p.click('#attBtn'); await p.click('[data-a=loc]'); await p.waitForSelector('#locS [data-a=send]'); await check(p, w, 'Standort suchen'); await p.click('#locS [data-a=send]'); await p.waitForTimeout(500); await check(p, w, 'Standort');
    await p.click('#chatInfo'); await p.waitForTimeout(300); await check(p, w, 'Chat-Info');
    await c.close();
  }));
  await br.close(); console.log(bad ? 'ERGEBNIS: ' + bad + ' FEHLER' : 'ERGEBNIS: alles in Ordnung'); process.exit(bad ? 1 : 0);
})().catch(e => { console.log('ABBRUCH', e.message.slice(0, 700)); process.exit(1); });
