/* Zwei Personen chatten in der echten Oberfläche gegen den Test-Server. */
const {chromium} = require('/opt/node22/lib/node_modules/playwright');
let bad = 0; const ok = (c, t) => { console.log(c ? 'OK  ' : 'FEHLER', t); if (!c) bad++; };
(async () => {
  const br = await chromium.launch({executablePath: '/usr/bin/google-chrome', args: ['--no-proxy-server', '--disable-web-security']});
  const mk = async u => { const c = await br.newContext({viewport: {width: 390, height: 844}, deviceScaleFactor: 2, hasTouch: true, locale: 'de-DE', timezoneId: 'Europe/Berlin'}); const p = await c.newPage(); p.setDefaultTimeout(8000);
    p.on('pageerror', e => { bad++; console.log('JS-FEHLER', u, e.message); }); p.on('console', m => m.type() === 'error' && !/Failed to load|ERR_/.test(m.text()) && console.log('Konsole', u, m.text()));
    await p.goto('http://127.0.0.1:8200/?u=' + u); await p.waitForTimeout(1700); return p; };
  const [a, b] = await Promise.all([mk('anna'), mk('ben')]);
  await a.screenshot({path: '/tmp/shots/login.png'});
  for (const p of [a, b]) { await p.click('#newsClose').catch(() => {}); await p.fill('#adr', 'https://mein-zuhause.example'); await p.click('#loginBtn'); await p.waitForSelector('#list .row'); }
  ok(true, 'Anmelden und Chatliste laden');
  const T = 't' + Date.now().toString(36);
  /* neuer Einzelchat */
  await a.click('#newBtn'); await a.click('.pick:has-text("Ben")'); await a.click('[data-a=go]'); await a.waitForSelector('#chat:not([hidden])');
  await a.fill('#input', 'Kommst du heute noch einkaufen? ' + T); await a.click('#sendBtn');
  await a.waitForSelector(`.b.out[data-id]:has-text("${T}")`); ok(true, 'Senden');
  await b.waitForSelector('#list .row:has(.n:text-is("Anna")) .cnt'); ok(true, 'Ben sieht ungelesen');
  await b.screenshot({path: '/tmp/shots/liste.png'});
  await b.click('#list .row:has(.n:text-is("Anna"))'); await b.waitForSelector(`.b.in:has-text("${T}")`);
  await a.waitForSelector(`.b.out:has-text("${T}"):has-text("gelesen")`); ok(true, 'Gelesen kommt zurück');
  ok(await a.textContent('#chatSub') === 'online', 'Online-Status');
  await b.type('#input', 'Ja'); await a.waitForSelector('#chatSub.typing'); ok(true, 'Schreibt gerade');
  await b.fill('#input', 'Ja, ich fahre gleich los <b>x</b> https://example.org/a?b=1&c=2.'); await b.click('#sendBtn'); await a.waitForSelector('.b.in a[data-url]');
  ok(await a.evaluate(() => !document.querySelector('.b .txt b') && [...document.querySelectorAll('.b.in a')].pop().dataset.url === 'https://example.org/a?b=1&c=2'), 'Fremder Text wird nicht als Code ausgeführt, Link stimmt');
  /* Foto */
  await b.click('#attBtn'); await b.click('[data-a=photo]'); await b.waitForSelector('#files .fi'); await b.fill('#input', 'Der Himmel gerade'); await b.click('#sendBtn');
  await a.waitForSelector('.b.in img.pic'); await a.waitForFunction(() => { const i = [...document.querySelectorAll('.b.in img.pic')].pop(); return i.complete && i.naturalWidth === 640; }); ok(true, 'Foto kommt an und wird angezeigt');
  await b.click('#attBtn'); await b.click('[data-a=file]'); await b.waitForSelector('#files .fi'); await b.click('#sendBtn'); await a.waitForSelector('.b.in .file:has-text("Einkaufsliste")'); ok(true, 'Datei kommt an');
  /* Antworten, Reaktion, Bearbeiten, Löschen */
  const last = p => p.locator('.b.in[data-id]').last();
  await a.locator('.b.in:has-text("fahre gleich los")').last().click({button: 'right'}); await a.screenshot({path: '/tmp/shots/menue.png'}); await a.click('.emo button >> nth=1'); await b.waitForSelector('.b.out .re'); ok(true, 'Reaktion');
  await a.locator('.b.in:has-text("Himmel") .txt').last().click({button: 'right'}); await a.click('[data-a=reply]'); await a.fill('#input', 'Schön! Bring bitte Milch mit.'); await a.click('#sendBtn'); await b.waitForSelector('.b.in .q'); ok(true, 'Antwort mit Zitat');
  await a.locator('.b.out:has-text("Milch")').last().click({button: 'right'}); await a.click('[data-a=edit]'); await a.fill('#input', 'Schön! Bring bitte Hafermilch mit.'); await a.click('#sendBtn'); await b.waitForSelector('.b.in:has-text("Hafermilch"):has-text("bearbeitet")'); ok(true, 'Bearbeiten');
  await b.fill('#input', 'Vertippt'); await b.click('#sendBtn'); await b.waitForSelector('.b.out[data-id]:has-text("Vertippt")'); await b.locator('.b.out:has-text("Vertippt")').last().click({button: 'right'}); await b.click('[data-a=del]'); await b.click('[data-a=yes]'); await a.waitForSelector('.b.in.gone'); ok(true, 'Für alle löschen');
  await b.fill('#input', 'Bin in 20 Minuten da'); await b.click('#sendBtn'); await a.waitForSelector('.b.in:has-text("20 Minuten")'); await a.waitForTimeout(300); await a.screenshot({path: '/tmp/shots/chat.png'});
  /* Ohne Netz */
  await a.evaluate(() => { __net(false); ws.close(); }); await a.waitForSelector('#offline:not([hidden])');
  await a.fill('#input', 'Offline eins ' + T); await a.click('#sendBtn'); await a.fill('#input', 'Offline zwei ' + T); await a.click('#sendBtn');
  ok(await a.locator('.b.out[data-lid]').count() === 2, 'Ohne Netz wartet die Nachricht'); await a.screenshot({path: '/tmp/shots/offline.png'});
  await a.reload(); await a.waitForTimeout(300); await a.waitForSelector('#list .row:has(.n:text-is("Ben"))');
  await b.waitForSelector(`.b.in:has-text("Offline zwei ${T}")`); await b.waitForTimeout(800);
  ok(await b.locator(`.b.in:has-text("Offline eins ${T}")`).count() === 1 && await b.locator(`.b.in:has-text("Offline zwei ${T}")`).count() === 1, 'Nach Neustart der App genau einmal nachgesendet');
  /* Bestätigung geht verloren */
  await a.waitForTimeout(1500); await a.locator('#list .row:has(.n:text-is("Ben"))').click();
  await a.evaluate(() => { const o = ws.onmessage; ws.onmessage = e => { const d = JSON.parse(e.data); if (d.type === 'result' && d.result && d.result.message_id || d.type === 'event') return ws.close(); o(e); }; });
  await a.fill('#input', 'Ohne Quittung ' + T); await a.click('#sendBtn'); await b.waitForSelector(`.b.in:has-text("Ohne Quittung ${T}")`); await a.waitForSelector(`.b.out[data-id]:has-text("Ohne Quittung ${T}")`); await a.waitForTimeout(2500);
  ok(await b.locator(`.b.in:has-text("Ohne Quittung ${T}")`).count() === 1 && await a.locator('.b[data-lid]').count() === 0, 'Verlorene Bestätigung führt nicht zu doppelter Nachricht');
  /* Haus */
  await a.click('#chatBack'); await a.click('#nav [data-v=house]'); await a.waitForSelector('#chatName:has-text("Haus")'); await a.fill('#input', 'Wie spät ist es?'); await a.click('#sendBtn'); await a.waitForSelector('.b.house', {timeout: 15000});
  ok(!(await a.locator('.b.out .txt').last().textContent()).includes('@'), 'Haus antwortet, ohne sichtbares @Haus');
  await a.evaluate(() => call('call_service', {domain: 'ha_chat', service: 'send_message', service_data: {message: 'Die Waschmaschine ist fertig.', conversation: 'Home', buttons: [{title: 'Erledigt', action: 'x'}, {title: 'Später erinnern', action: 'y'}]}}).catch(e => call('call_service', {domain: 'ha_chat', service: 'send_message', service_data: {message: 'Die Waschmaschine ist fertig.', buttons: [{title: 'Erledigt', action: 'x'}, {title: 'Später erinnern', action: 'y'}]}})));
  await a.waitForSelector('[data-btn]'); await a.waitForTimeout(400); await a.screenshot({path: '/tmp/shots/haus.png'}); await a.locator('[data-btn="0"]').last().click(); await a.waitForSelector('.ans:has-text("Erledigt")'); ok(true, 'Knopf im Haus-Kanal');
  await a.click('#chatBack');
  /* Gruppe */
  await a.click('#newBtn'); await a.click('.pick:has-text("Ben")'); await a.click('.pick:has-text("Clara")'); await a.fill('#gname', 'Familie ' + T); await a.screenshot({path: '/tmp/shots/neu.png'}); await a.click('[data-a=go]'); await a.waitForSelector(`#chatName:has-text("Familie")`); await a.fill('#input', 'Wer holt morgen das Paket?'); await a.click('#sendBtn'); await b.click('#chatBack'); await b.waitForSelector(`#list .row:has-text("Familie ${T}") .cnt`); ok(true, 'Gruppe');
  await a.click('#chatInfo'); await a.screenshot({path: '/tmp/shots/info.png'}); await a.click('[data-mute="8h"]'); await a.waitForSelector('#toast.show'); await a.click('#chatBack');
  /* Suche */
  await b.click('#searchBtn'); await b.fill('#search', 'Hafermilch'); await b.waitForSelector('#list .row[data-m]'); await b.click('#list .row[data-m]'); await b.waitForSelector('.b.flash:has-text("Hafermilch")'); ok(true, 'Suche springt zur Nachricht');
  /* Einstellungen, Teilen, Meldung, Neuigkeiten, Feedback, Abmelden */
  await a.click('#nav [data-v=set]'); await a.waitForSelector('.set'); await a.waitForTimeout(3000); await a.screenshot({path: '/tmp/shots/einst.png'}); await a.click('[data-act=intro]'); await a.waitForTimeout(500); await a.screenshot({path: '/tmp/shots/intro.png'}); await a.click('#newsClose');
  await a.click('#nav [data-v=fb]'); await a.waitForTimeout(200); await a.screenshot({path: '/tmp/shots/fb.png'}); await a.click('#fbClose');
  await a.evaluate(() => onOpen({share: {text: 'Geteilter Text', files: []}})); await a.click('.pick:has-text("Ben")'); ok(await a.inputValue('#input') === 'Geteilter Text', 'Teilen aus anderer App');
  await a.fill('#input', ''); for (let i = 0; i < 3; i++) await a.evaluate(() => onBack()); ok(await a.evaluate(() => onBack()) === false, 'Zurück-Taste endet auf der Startseite');
  await a.click('#nav [data-v=set]'); await a.click('[data-act=logout]'); await a.click('[data-a=yes]'); await a.waitForSelector('#login:not([hidden])'); await a.waitForTimeout(1200);
  ok(await a.evaluate(() => Object.keys(localStorage).join()) === 'pw_newsSeen', 'Abmelden entfernt alle Chats vom Gerät');
  await br.close(); console.log(bad ? 'ERGEBNIS: ' + bad + ' FEHLER' : 'ERGEBNIS: alles in Ordnung');
})().catch(e => { console.log('ABBRUCH', e.message.slice(0, 900)); process.exit(1); });
