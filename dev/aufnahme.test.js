/* Sprachnachrichten und Videos: aufnehmen, senden, abspielen. Braucht dev/run_ha.sh und dev/serve.py. */
const {chromium} = require('/opt/node22/lib/node_modules/playwright');
let bad = 0; const ok = (c, t) => { console.log(c ? 'OK  ' : 'FEHLER', t); if (!c) bad++; };
(async () => {
  const br = await chromium.launch({executablePath: '/usr/bin/google-chrome', args: ['--no-proxy-server', '--disable-web-security', '--autoplay-policy=no-user-gesture-required']});
  const mk = async u => { const c = await br.newContext({viewport: {width: 390, height: 844}, deviceScaleFactor: 2, hasTouch: true, locale: 'de-DE'}), p = await c.newPage(); p.setDefaultTimeout(8000);
    p.on('pageerror', e => { bad++; console.log('JS-FEHLER', u, e.message); });
    await p.goto('http://127.0.0.1:8200/?u=' + u); await p.waitForTimeout(1700); await p.click('#newsClose').catch(() => {}); await p.fill('#adr', 'https://zuhause.example'); await p.click('#loginBtn'); await p.waitForSelector('#list .row'); return p; };
  const [a, b] = await Promise.all([mk('anna'), mk('ben')]);
  const auf = async (p, n) => { await p.click('#newBtn'); await p.click(`.pick:has-text("${n}")`); await p.click('[data-a=go]'); await p.waitForSelector('#chat:not([hidden])'); };
  await auf(a, 'Ben'); await auf(b, 'Anna'); await a.waitForTimeout(500);
  const vor = await b.locator('.b.in [data-vo]').count(), n = p => p.locator('.b.out [data-vo]').count(), va = await n(a);
  ok(await a.isVisible('#micBtn') && await a.isHidden('#sendBtn'), 'Leeres Feld zeigt das Mikrofon');
  await a.fill('#input', 'x'); ok(await a.isHidden('#micBtn') && await a.isVisible('#sendBtn'), 'Mit Text kommt Senden zurück'); await a.fill('#input', '');
  /* Aufnehmen und senden */
  await a.click('#micBtn'); await a.waitForSelector('#rec:not([hidden])'); ok(await a.isHidden('#bar'), 'Aufnahme ersetzt die Eingabe');
  await a.waitForTimeout(3100); await a.screenshot({path: '/tmp/shots/aufnahme.png'}); await a.click('#recSend');
  await b.waitForFunction(v => document.querySelectorAll('.b.in [data-vo]').length === v + 1, vor); ok(await a.isVisible('#micBtn'), 'Sprachnachricht kommt an');
  const v = b.locator('.b.in [data-vo]').last(); ok(await v.locator('span').textContent() === '0:03', 'Dauer steht dabei');
  await v.locator('button').click(); await b.waitForFunction(() => player.currentTime > .5); ok(await v.evaluate(e => e.classList.contains('play')), 'Abspielen');
  await a.fill('#input', 'währenddessen'); await a.click('#sendBtn'); await b.waitForSelector('.b.in:has-text("währenddessen")'); ok(await b.evaluate(() => !player.paused), 'Neue Nachricht unterbricht den Ton nicht');
  await b.screenshot({path: '/tmp/shots/sprache.png'});
  await v.locator('button').click(); ok(await b.evaluate(() => player.paused && !!vo), 'Pause');
  await v.locator('input').evaluate(i => { i.value = 700; i.dispatchEvent(new Event('input', {bubbles: true})); }); ok(await b.evaluate(() => Math.abs(player.currentTime - 2.1) < .3), 'Springen');
  await v.locator('button').click(); await b.waitForFunction(() => !vo); ok(await v.locator('span').textContent() === '0:03', 'Ende setzt zurück');
  await b.evaluate(() => { const m = cached(cur).filter(x => x.attachment && isVoice(x.attachment)).pop(); m.attachment.url = '/api/ha_chat/media/falsch'; playVoice(m); }); await b.waitForFunction(() => vo && player.currentTime > .2); ok(true, 'Abgelaufene Adresse wird erneuert'); await b.evaluate(() => stopVoice());
  /* Verwerfen, zu kurz, zurück, Hintergrund, Erlaubnis */
  await a.click('#micBtn'); await a.waitForTimeout(900); await a.click('#recDrop'); ok(await a.isVisible('#micBtn') && await a.evaluate(() => __log.some(l => l[0] === 'recCancel')), 'Verwerfen');
  await a.click('#micBtn'); await a.click('#recSend'); await a.waitForSelector('#toast.show:has-text("zu kurz")'); ok(await a.isVisible('#micBtn'), 'Zu kurze Aufnahme wird nicht gesendet');
  await a.click('#micBtn'); await a.waitForTimeout(900); await a.evaluate(() => onBack()); ok(await a.isVisible('#sheet') && await a.isVisible('#chat'), 'Zurück fragt nach'); await a.click('[data-a=no]'); ok(await a.isVisible('#rec'), 'Abbrechen lässt die Aufnahme laufen');
  await a.evaluate(() => N.recStop()); await a.waitForSelector('#rec.held'); ok(await n(a) === va + 1, 'Unterbrochene Aufnahme wartet'); await a.click('#recSend'); await b.waitForFunction(v => document.querySelectorAll('.b.in [data-vo]').length === v + 2, vor); ok(true, 'und lässt sich senden');
  await a.evaluate(() => { N.mic = 'blocked'; }); await a.click('#micBtn'); await a.waitForSelector('#sheet:has-text("Mikrofon nicht erlaubt")'); await a.click('#sheetClose'); ok(await a.isVisible('#micBtn'), 'Gesperrtes Mikrofon wird erklärt'); await a.evaluate(() => { N.mic = 'ok'; });
  /* Ohne Netz */
  await a.evaluate(() => { __net(false); ws.close(); }); await a.waitForSelector('#offline:not([hidden])'); await a.click('#micBtn'); await a.waitForTimeout(1200); await a.click('#recSend'); await a.waitForSelector('.b.out[data-lid] .vo'); await a.screenshot({path: '/tmp/shots/sprache-wartet.png'});
  await a.evaluate(() => { __net(true); onNet(); }); await b.waitForFunction(v => document.querySelectorAll('.b.in [data-vo]').length === v + 3, vor, {timeout: 15000}); ok(await a.locator('[data-lid]').count() === 0, 'Ohne Netz aufgenommen, später gesendet');
  /* Video */
  const vv = await b.locator('.b.in .vid').count(); await a.click('#attBtn'); await a.waitForTimeout(200); await a.screenshot({path: '/tmp/shots/anhang.png'}); await a.click('[data-a=video]'); await a.waitForSelector('#vidP'); ok(await a.isDisabled('#sendBtn'), 'Senden wartet, bis das Video fertig ist');
  await a.waitForSelector('#files .fi img'); await a.fill('#input', 'Schau mal'); await a.click('#sendBtn'); await b.waitForFunction(v => document.querySelectorAll('.b.in .vid').length === v + 1, vv); ok(true, 'Video kommt an'); await b.waitForTimeout(600); await b.screenshot({path: '/tmp/shots/video.png'});
  await b.locator('.b.in .vid').last().click(); await b.waitForFunction(() => { const x = document.querySelector('#vBody video'); return x && x.currentTime > .2; }); ok(true, 'Video spielt groß ab'); await b.click('#vClose');
  await a.click('#attBtn'); await a.click('[data-a=video]'); await a.waitForSelector('#vidP'); await a.click('#chatBack'); await a.waitForSelector('#sheet:has-text("Teilen mit")'); ok(true, 'Chat verlassen: fertiges Video fragt nach dem Ziel'); await a.click('#sheetClose');
  await a.click('#nav [data-v=house]'); await a.waitForSelector('#chat:not([hidden])'); ok(await a.isHidden('#micBtn'), 'Haus ohne Mikrofon'); await a.click('#chatBack');
  ok(/Du: Schau|Video: Schau mal/.test(await a.textContent('#list .row:has(.n:text-is("Ben")) .p')), 'Vorschau in der Liste');
  await br.close(); console.log(bad ? 'ERGEBNIS: ' + bad + ' FEHLER' : 'ERGEBNIS: alles in Ordnung'); process.exit(bad ? 1 : 0);
})().catch(e => { console.log('ABBRUCH', e.message.slice(0, 700)); process.exit(1); });
