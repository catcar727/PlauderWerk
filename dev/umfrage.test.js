/* Umfragen, Standort und langer Druck auf Senden. Braucht dev/run_ha.sh und dev/serve.py. */
const {chromium} = require('/opt/node22/lib/node_modules/playwright');
let bad = 0; const ok = (c, t) => { console.log(c ? 'OK  ' : 'FEHLER', t); if (!c) bad++; };
(async () => {
  const br = await chromium.launch({args: ['--no-proxy-server', '--disable-web-security']});
  const mk = async u => { const c = await br.newContext({viewport: {width: 390, height: 844}, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'de-DE', timezoneId: 'Europe/Berlin'}), p = await c.newPage(); p.setDefaultTimeout(8000);
    p.on('pageerror', e => { bad++; console.log('JS-FEHLER', u, e.message); });
    await p.goto('http://127.0.0.1:8200/?u=' + u); await p.waitForTimeout(1600); await p.click('#newsClose').catch(() => {}); await p.fill('#adr', 'https://test.example'); await p.click('#loginBtn'); await p.waitForSelector('#list .row'); return p; };
  const [a, b] = await Promise.all([mk('anna'), mk('ben')]), T = 't' + Date.now().toString(36);
  const auf = async (p, n) => { await p.click('#newBtn'); await p.click(`.pick:has-text("${n}")`); await p.click('[data-a=go]'); await p.waitForSelector('#chat:not([hidden])'); };
  await auf(a, 'Ben'); await auf(b, 'Anna'); await a.waitForTimeout(400);
  const halten = async (p, s, ms) => { const r = await p.locator(s).boundingBox(), cdp = await p.context().newCDPSession(p), x = r.x + r.width / 2, y = r.y + r.height / 2;
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x, y}]}); await p.waitForTimeout(ms); await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []}); await p.waitForTimeout(250); };
  const menue = p => p.isVisible('[data-a=poll]'), zu = p => p.click('#sheetClose');
  /* Langer Druck */
  await halten(a, '#micBtn', 650); ok(await menue(a) && await a.evaluate(() => !rec), 'Langer Druck auf das Mikrofon öffnet das Menü, ohne aufzunehmen'); await a.screenshot({path: '/tmp/shots/plus.png'}); await zu(a);
  await a.fill('#input', 'Bleibt stehen'); await halten(a, '#sendBtn', 650); ok(await menue(a) && await a.inputValue('#input') === 'Bleibt stehen', 'Langer Druck auf Senden öffnet das Menü, ohne zu senden'); await zu(a);
  await a.fill('#input', 'Kurz ' + T); await a.tap('#sendBtn'); await b.waitForSelector(`.b.in:has-text("Kurz ${T}")`); ok(await a.isHidden('#sheet'), 'Kurzes Tippen sendet weiter');
  await a.tap('#micBtn'); await a.waitForSelector('#rec:not([hidden])'); ok(true, 'Kurzes Tippen nimmt weiter auf'); await a.click('#recDrop');
  /* Umfrage erstellen */
  const q = 'Was kochen wir? ' + T, inA = `.b.out[data-id]:has-text("${q}")`, inB = `.b.in:has-text("${q}")`;
  await a.click('#attBtn'); await a.click('[data-a=poll]'); await a.click('[data-a=send]'); await a.waitForSelector('#toast.show:has-text("Frage")'); ok(true, 'Ohne Frage geht es nicht');
  await a.fill('#pollQ', q); await a.fill('[data-opt="0"]', 'Pizza'); await a.click('[data-a=send]'); await a.waitForSelector('#toast.show:has-text("zwei")'); ok(await a.isVisible('#pollQ'), 'Eine Antwort reicht nicht');
  await a.fill('[data-opt="1"]', 'Suppe <b>x</b>'); await a.fill('[data-opt="2"]', 'Nudeln'); ok(await a.locator('[data-opt]').count() === 4, 'Neue Antwortfelder kommen von selbst');
  await zu(a); await a.click('#attBtn'); await a.click('[data-a=poll]'); ok(await a.inputValue('#pollQ') === q && await a.inputValue('[data-opt="2"]') === 'Nudeln', 'Entwurf bleibt nach Schließen erhalten');
  await a.click('[data-h="24"]'); await a.screenshot({path: '/tmp/shots/umfrage-neu.png'}); await a.click('[data-a=send]');
  await b.waitForSelector(inB + ' [data-po]'); ok(await b.locator(inB + ' [data-po]').count() === 3 && await b.locator(inB + ' .po-t b').count() === 0, 'Umfrage kommt an, Text wird nicht als Code ausgeführt');
  ok((await b.textContent(inB + ' .ans')).includes('Endet am'), 'Ende steht dabei');
  /* Abstimmen */
  const zahl = (p, s, i, n) => p.waitForFunction(([s, i, n]) => { const e = [...document.querySelectorAll('.b')].find(x => x.textContent.includes(s)); return e && e.querySelectorAll('[data-po] > b')[i].textContent === n; }, [q, i, n]).then(() => true, () => false);
  await b.tap(inB + ' [data-po="0"]'); ok(await zahl(a, q, 0, '1') && (await a.textContent(inA + ' [data-po="0"] small')) === 'Ben', 'Stimme kommt mit Namen an');
  await b.tap(inB + ' [data-po="2"]'); ok(await zahl(a, q, 2, '1') && await zahl(a, q, 0, ''), 'Stimme ändern');
  await a.tap(inA + ' [data-po="2"]'); ok(await zahl(b, q, 2, '2'), 'Beide stimmen ab'); await b.waitForTimeout(400); await a.screenshot({path: '/tmp/shots/umfrage.png'}); await b.screenshot({path: '/tmp/shots/umfrage-b.png'});
  await b.tap(inB + ' [data-po="2"]'); ok(await zahl(a, q, 2, '1'), 'Stimme zurückziehen'); await b.tap(inB + ' [data-po="0"]');
  await zahl(a, q, 0, '1'); await halten(a, inA + ' .txt', 600); await a.click('[data-a=close]'); await a.click('[data-a=yes]'); await b.waitForSelector(inB + ' .ans:has-text("Beendet")');
  ok(await b.locator(inB + ' [data-po]:disabled').count() === 3, 'Beenden sperrt das Abstimmen');
  await halten(b, inB + ' .txt', 600); ok(await b.isVisible('[data-a=reply]') && await b.locator('[data-a=close]').count() === 0, 'Andere können nicht beenden'); await zu(b);
  /* Mehrfach und anonym, schnell hintereinander getippt */
  const q2 = 'Welche Tage? ' + T, b2 = `.b.in:has-text("${q2}")`;
  await a.click('#attBtn'); await a.click('[data-a=poll]'); ok(await a.inputValue('#pollQ') === '', 'Nach dem Senden ist das Formular leer');
  await a.fill('#pollQ', q2); await a.fill('[data-opt="0"]', 'Montag'); await a.fill('[data-opt="1"]', 'Dienstag'); await a.fill('[data-opt="2"]', 'Mittwoch'); await a.locator('.set:has([data-psw=multiple]) .sw').click(); await a.locator('.set:has([data-psw=anonymous]) .sw').click(); await a.click('[data-a=send]');
  await b.waitForSelector(b2); await b.evaluate(q => { for (const i of [0, 1]) [...document.querySelectorAll('.b.in')].find(x => x.textContent.includes(q)).querySelectorAll('[data-po]')[i].click(); }, q2);
  await a.waitForFunction(q => { const e = [...document.querySelectorAll('.b.out')].find(x => x.textContent.includes(q)), l = e && e.querySelectorAll('[data-po] > b'); return l && l[0].textContent === '1' && l[1].textContent === '1'; }, q2); ok(true, 'Mehrere Antworten, schnell getippt');
  ok(await a.locator(`.b.out:has-text("${q2}") .po small`).count() === 0 && (await a.textContent(`.b.out:has-text("${q2}") .ans`)).includes('1 Person hat'), 'Anonym zeigt keine Namen');
  /* Ohne Netz: wird nachgesendet, genau einmal */
  const q3 = 'Offline-Frage ' + T;
  await a.evaluate(() => { __net(false); ws.close(); }); await a.waitForSelector('#offline:not([hidden])');
  await a.click('#attBtn'); await a.click('[data-a=poll]'); await a.fill('#pollQ', q3); await a.fill('[data-opt="0"]', 'Ja'); await a.fill('[data-opt="1"]', 'Nein'); await a.click('[data-a=send]'); await a.waitForSelector(`.b[data-lid]:has-text("${q3}") .po:disabled`);
  await a.evaluate(() => { __net(true); retry = 0; connect(); }); await b.waitForSelector(`.b.in:has-text("${q3}")`); await a.waitForSelector(`.b.out[data-id]:has-text("${q3}")`); await a.waitForTimeout(900);
  ok(await b.locator(`.b.in:has-text("${q3}")`).count() === 1 && await a.locator('.b[data-lid]').count() === 0, 'Ohne Netz erstellt, genau einmal nachgesendet');
  /* Bestätigung geht verloren */
  const q4 = 'Quittung ' + T;
  await a.evaluate(() => { const o = ws.onmessage; ws.onmessage = e => { const d = JSON.parse(e.data); if (d.type === 'result' && d.result && d.result.message_id || d.type === 'event') return ws.close(); o(e); }; });
  await a.click('#attBtn'); await a.click('[data-a=poll]'); await a.fill('#pollQ', q4); await a.fill('[data-opt="0"]', 'Ja'); await a.fill('[data-opt="1"]', 'Nein'); await a.click('[data-a=send]'); await b.waitForSelector(`.b.in:has-text("${q4}")`); await a.waitForSelector(`.b.out[data-id]:has-text("${q4}")`); await a.waitForTimeout(2500);
  ok(await b.locator(`.b.in:has-text("${q4}")`).count() === 1 && await a.locator('.b[data-lid]').count() === 0, 'Verlorene Bestätigung führt nicht zu doppelter Umfrage');
  /* Standort */
  const orte = p => p.locator('.b.in [data-map]').count(), vor = await orte(b);
  await a.click('#attBtn'); await a.click('[data-a=loc]'); ok(await a.locator('#locS [data-a=send]').count() === 0, 'Erst suchen, dann senden'); await a.waitForSelector('#locS:has-text("12 m")'); await a.waitForTimeout(500); await a.screenshot({path: '/tmp/shots/standort-neu.png'});
  await a.click('#locS [data-a=map]'); ok(await a.evaluate(() => __log.some(l => l[0] === 'openMap' && l[1] === 50.110511)), 'Vorher auf der Karte prüfen');
  await a.click('#locS [data-a=send]'); await b.waitForFunction(v => document.querySelectorAll('.b.in [data-map]').length === v + 1, vor); ok(await a.evaluate(() => __log.some(l => l[0] === 'locStop')), 'Standort kommt an, Suche endet');
  const l = b.locator('.b.in [data-map]').last(); ok((await l.textContent()).includes('auf etwa 12 m genau'), 'Genauigkeit steht dabei'); await l.tap(); ok(await b.evaluate(() => __log.some(l => l[0] === 'openMap' && l[1] === 50.110511 && l[2] === 8.682099)), 'Antippen öffnet die Karte');
  await b.waitForTimeout(300); await b.screenshot({path: '/tmp/shots/standort.png'});
  await b.locator('.b.in:has([data-map])').last().click({button: 'right'}); await b.click('[data-a=reply]'); await b.fill('#input', 'Bin gleich da'); await b.click('#sendBtn'); await a.waitForSelector('.b.in:has-text("Bin gleich da") .q:has-text("Standort")'); ok(true, 'Antwort auf einen Standort');
  for (const [v, s] of [['off', 'ausgeschaltet'], ['blocked', 'nicht erlaubt']]) { await a.evaluate(v => { __loc = [{state: v}]; }, v); await a.click('#attBtn'); await a.click('[data-a=loc]'); ok(await a.waitForSelector(`#sheetTitle:has-text("${s}")`).then(() => true, () => false), 'Standort ' + s); await zu(a); }
  await a.evaluate(() => { __loc = [{state: 'end'}]; }); await a.click('#attBtn'); await a.click('[data-a=loc]'); await a.waitForSelector('#locS [data-a=again]'); await a.evaluate(() => { __loc = null; }); await a.click('[data-a=again]'); await a.waitForSelector('#locS [data-a=send]'); ok(true, 'Nicht gefunden, noch einmal suchen');
  await a.evaluate(() => onBack()); ok(await a.isHidden('#sheet') && await a.evaluate(() => !loc) && await a.isVisible('#chat'), 'Zurück bricht die Suche ab');
  await a.evaluate(() => onLoc({state: 'fix', lat: 1, lon: 1, acc: 1})); ok(await a.isHidden('#sheet'), 'Späte Antwort stört nicht');
  /* Haus-Chat: Senden ist bei leerem Feld gesperrt, langer Druck geht trotzdem */
  await a.click('#chatBack'); await a.click('#nav [data-v=house]'); await a.waitForSelector('#chat:not([hidden])'); await a.waitForTimeout(400); await halten(a, '#sendBtn', 650); ok(await menue(a), 'Langer Druck im Haus-Chat'); await zu(a);
  await br.close(); console.log(bad ? 'ERGEBNIS: ' + bad + ' FEHLER' : 'ERGEBNIS: alles in Ordnung'); process.exit(bad ? 1 : 0);
})().catch(e => { console.log('ABBRUCH', e.message.slice(0, 700)); process.exit(1); });
