/* Dateibereich: Ordner, Ablegen aus dem Chat, Hochladen, Verschieben, Löschen. Braucht dev/run_ha.sh und dev/serve.py. */
const {chromium} = require('/opt/node22/lib/node_modules/playwright');
let bad = 0; const ok = (c, t) => { console.log(c ? 'OK  ' : 'FEHLER', t); if (!c) bad++; };
(async () => {
  const br = await chromium.launch({args: ['--no-proxy-server', '--disable-web-security']});
  const mk = async u => { const c = await br.newContext({viewport: {width: 390, height: 844}, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'de-DE'}), p = await c.newPage(); p.setDefaultTimeout(8000);
    p.on('pageerror', e => { bad++; console.log('JS-FEHLER', u, e.message); });
    await p.goto('http://127.0.0.1:8200/?u=' + u); await p.waitForTimeout(1700); await p.click('#newsClose').catch(() => {}); await p.fill('#adr', 'https://zuhause.example'); await p.click('#loginBtn'); await p.waitForSelector('#list .row'); return p; };
  const [a, b] = await Promise.all([mk('anna'), mk('ben')]), T = 'T' + Date.now().toString(36);
  const row = (p, n) => p.locator(`#fList .frow:has(.n:text-is("${n}"))`), da = (p, n) => row(p, n).waitFor().then(() => true, () => false), weg = (p, n) => row(p, n).waitFor({state: 'detached'}).then(() => true, () => false);
  const auf = async (p, area) => { await p.click('#nav [data-v=files]'); await p.click(`[data-fa=${area}]`); await p.waitForSelector('#fList .empty:not(:has-text("Wird geladen")), #fList .frow'); };
  const mehr = async (p, n, act) => { await row(p, n).locator('.fdots').click(); await p.click(`#sheet [data-a=${act}]`); };
  const ordner = async (p, n) => { await p.click('#fNew'); await p.click('[data-a=dir]'); await p.fill('#fname', n); await p.click('#sheet [data-a=ok]'); };
  await auf(a, 'all'); await ordner(a, T); ok(await da(a, T), 'Ordner anlegen'); await a.screenshot({path: '/tmp/shots/dateien.png'});
  await ordner(a, T); ok(await a.waitForSelector('#toast.show:has-text("gibt es hier schon")').then(() => true, () => false), 'Doppelter Name wird erklärt');
  /* Foto aus dem Chat ablegen */
  await a.click('#nav [data-v=chats]'); await a.click('#newBtn'); await a.click('.pick:has-text("Ben")'); await a.click('[data-a=go]'); await a.waitForSelector('#chat:not([hidden])');
  await a.evaluate(() => N.pick('photo')); await a.waitForSelector('#files .fi'); await a.click('#sendBtn'); const bild = a.locator('.b.out[data-id] img.pic').last(); await bild.waitFor();
  await bild.click(); await a.waitForSelector('#viewer:not([hidden])'); await a.waitForTimeout(300); await a.screenshot({path: '/tmp/shots/viewer.png'}); await a.click('#vKeep');
  await a.waitForSelector('#place .pick, #place [data-a=go]:not([disabled])'); await a.click('[data-pa=all]'); await a.click(`#place .pick:has-text("${T}")`); await a.waitForSelector('#place [data-a=go]:not([disabled])');
  await a.click('#place [data-a=dir]'); await a.fill('#fname', 'Urlaub'); await a.click('#sheet [data-a=ok]'); await a.waitForSelector('#place [data-pu]:has-text("Urlaub")'); await a.waitForSelector('#place [data-a=go]:not([disabled])'); await a.waitForTimeout(200); await a.screenshot({path: '/tmp/shots/ablegen.png'});
  await a.click('#place [data-a=go]'); ok(await a.waitForSelector('#toast.show:has-text("Abgelegt in „Urlaub“")').then(() => true, () => false), 'Foto aus der Ansicht in einen neuen Ordner ablegen');
  /* Datei über das Nachrichtenmenü: merkt sich den letzten Ordner */
  await a.evaluate(() => N.pick('file')); await a.waitForSelector('#files .fi'); await a.click('#sendBtn'); await a.waitForFunction(() => { const m = cached(cur).at(-1); return m.attachment && m.attachment.filename === 'Einkaufsliste.txt'; });
  await a.evaluate(() => msgSheet(cached(cur).at(-1))); await a.screenshot({path: '/tmp/shots/menue.png'}); await a.click('#sheet [data-a=keep]'); ok(await a.waitForSelector('#place [data-pu]:has-text("Urlaub")').then(() => true, () => false), 'Letzter Ordner ist vorgewählt');
  await a.waitForSelector('#toast:not(.show)', {state: 'attached'});
  await a.click('#place [data-a=go]:not([disabled])'); await a.waitForSelector('#toast.show:has-text("Abgelegt")'); await a.click('#chatBack');
  /* Ben sieht beides */
  await auf(b, 'all'); await row(b, T).locator('.fopen').click(); await row(b, 'Urlaub').locator('.fopen').click(); ok(await da(b, 'foto.jpg') && await da(b, 'Einkaufsliste.txt'), 'Ben sieht Foto und Datei im gemeinsamen Ordner'); await b.screenshot({path: '/tmp/shots/ordner.png'});
  await row(b, 'foto.jpg').locator('.fopen').click(); ok(await b.waitForFunction(() => { const i = document.querySelector('#vBody img'); return i && i.naturalWidth === 640; }).then(() => true, () => false) && await b.isHidden('#vKeep'), 'Foto öffnet sich'); await b.evaluate(() => onBack());
  await mehr(b, 'Einkaufsliste.txt', 'save'); await b.waitForFunction(() => __log.some(x => x[0] === 'download')); const d = await b.evaluate(async () => { const x = __log.find(l => l[0] === 'download'); return [x[2], await (await fetch(x[1])).text()]; }); ok(d[0] === 'Einkaufsliste.txt' && d[1] === 'Hallo', 'Auf dem Handy speichern');
  /* Langer Druck öffnet das Menü und tippt beim Loslassen nichts an */
  const h = await row(b, 'foto.jpg').boundingBox(), cdp = await b.context().newCDPSession(b); await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x: h.x + 120, y: h.y + 30}]}); await b.waitForTimeout(700); await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []}); await b.waitForTimeout(300);
  ok(await b.textContent('#sheetTitle') === 'foto.jpg' && await b.isVisible('#sheet') && await b.isHidden('#viewer'), 'Langer Druck öffnet das Menü'); await b.click('#sheetClose');
  /* Umbenennen, verschieben, zurück */
  await mehr(b, 'Einkaufsliste.txt', 'name'); ok(await b.inputValue('#fname') === 'Einkaufsliste', 'Endung bleibt beim Umbenennen außen vor'); await b.fill('#fname', 'Samstag'); await b.click('#sheet [data-a=ok]'); ok(await da(b, 'Samstag.txt'), 'Umbenennen');
  await mehr(b, 'Samstag.txt', 'move'); await b.waitForSelector('#place'); await b.click('[data-pa=me]'); await b.click('#place [data-a=go]:not([disabled])'); ok(await weg(b, 'Samstag.txt'), 'Verschieben in den eigenen Bereich');
  await b.evaluate(() => onBack()); ok(await da(b, 'Urlaub') && await b.textContent('#fUpName') === T, 'Zurück geht einen Ordner hoch');
  await b.click('[data-fa=me]'); ok(await da(b, 'Samstag.txt'), 'Datei liegt bei Ben'); await auf(a, 'me'); ok(await weg(a, 'Samstag.txt'), 'Anna sieht sie nicht');
  /* Hochladen */
  await b.click('#fNew'); await b.waitForTimeout(150); await b.screenshot({path: '/tmp/shots/plus.png'}); await b.click('[data-a=file]'); ok(await da(b, 'Einkaufsliste.txt') && await b.locator('.row.up').count() === 0, 'Datei vom Handy hochladen');
  /* Löschen */
  for (const n of ['Einkaufsliste.txt', 'Samstag.txt']) { await mehr(b, n, 'del'); await b.click('[data-a=yes]'); await weg(b, n); }
  await auf(a, 'all'); await mehr(a, T, 'del'); await a.click('[data-a=yes]'); await a.waitForSelector('#sheet :text("mitgelöscht")'); await a.click('[data-a=no]'); ok(await da(a, T), 'Voller Ordner: Abbrechen lässt alles da');
  await mehr(a, T, 'del'); await a.click('[data-a=yes]'); await a.waitForSelector('#sheet :text("mitgelöscht")'); await a.click('[data-a=yes]'); ok(await weg(a, T), 'Ordner mit Inhalt löschen');
  /* Ohne Verbindung und mit alter Erweiterung */
  await a.evaluate(() => { const c = call; window.alt = c; call = (t, ...r) => t.startsWith('plauderwerk/files') ? Promise.reject(new CallError('unknown_command')) : c(t, ...r); loadFiles(); }); ok(await a.waitForSelector('#fList :text("fehlt das Update")').then(() => true, () => false), 'Alte Erweiterung wird erklärt'); await a.evaluate(() => { call = alt; });
  await a.click('[data-fr]'); await a.waitForSelector('#fList .empty, #fList .frow'); await a.evaluate(() => { online = false; ws.onclose = null; ws.close(); goFiles({area: 'me', path: ''}); }); ok(await a.waitForSelector('#fList :text("Verbindung")').then(() => true, () => false), 'Ohne Netz steht da, woran es liegt');
  await br.close(); console.log(bad ? 'ERGEBNIS: ' + bad + ' FEHLER' : 'ERGEBNIS: alles in Ordnung'); process.exit(bad ? 1 : 0);
})().catch(e => { console.log('ABBRUCH', e.message.slice(0, 700)); process.exit(1); });
