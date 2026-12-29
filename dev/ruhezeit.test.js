/* Ruhezeit einstellen. Prüft Anzeige, Speichern, Neustart und die Wirkung auf Meldungen in HA Chat. */
const {chromium} = require('/opt/node22/lib/node_modules/playwright');
let bad = 0; const ok = (c, t) => { console.log(c ? 'OK  ' : 'FEHLER', t); if (!c) bad++; };
(async () => {
  const br = await chromium.launch({args: ['--no-proxy-server', '--disable-web-security']});
  const p = await (await br.newContext({viewport: {width: 360, height: 780}, hasTouch: true, isMobile: true, locale: 'de-DE'})).newPage(); p.setDefaultTimeout(8000);
  p.on('pageerror', e => { bad++; console.log('JS-FEHLER', e.message); });
  await p.goto('http://127.0.0.1:8200/?u=clara'); await p.waitForTimeout(1500); await p.click('#newsClose').catch(() => {}); await p.fill('#adr', 'https://test.example'); await p.click('#loginBtn'); await p.waitForSelector('#list .row');
  const set = () => p.click('#nav [data-v=set]'), line = () => p.locator('#settings .set:has-text("Ruhezeit")').innerText();
  const q = () => p.evaluate(async () => (await call('ha_chat/info')).quiet);
  await set(); ok(/Aus,/.test(await line()), 'Anfangs aus');
  await p.click('[data-act=quiet]'); ok(await p.isHidden('#qTimes'), 'Uhrzeiten erst nach dem Einschalten'); await p.click('.sheet-in .sw, #sheetBody .sw');
  await p.fill('#qFrom', '00:00'); await p.fill('#qTo', '00:00'); await p.click('[data-a=save]'); ok(await p.isVisible('#sheet') && (await q()).mode !== 'on', 'Gleiche Uhrzeiten werden abgelehnt');
  await p.fill('#qFrom', '21:30'); await p.fill('#qTo', '06:45'); await p.waitForTimeout(300); await p.screenshot({path: '/tmp/shots/ruhezeit.png'});
  ok(await p.evaluate(() => { const s = document.querySelector('.sheet-in'); return s.scrollWidth <= s.clientWidth; }), 'Nichts ist zu breit');
  await p.click('[data-a=save]'); await p.waitForSelector('#sheet', {state: 'hidden'}); let v = await q(); ok(v.mode === 'on' && v.start === '21:30' && v.end === '06:45', 'In Home Assistant gespeichert'); ok((await line()).includes('21:30 bis 06:45'), 'Anzeige stimmt');
  await p.reload(); await p.waitForSelector('#list .row'); await p.waitForTimeout(800); await set(); ok((await line()).includes('21:30 bis 06:45'), 'Bleibt nach Neustart');
  const tz = await p.evaluate(async () => (await call('get_config')).time_zone);
  const now = new Date(await p.evaluate(() => Date.now())), hm = d => new Intl.DateTimeFormat('de-DE', {timeZone: tz, hour: '2-digit', minute: '2-digit'}).format(d);
  for (const [a, b, soll] of [[-60, 60, true], [60, 120, false]]) { await p.click('[data-act=quiet]'); await p.fill('#qFrom', hm(+now + a * 6e4)); await p.fill('#qTo', hm(+now + b * 6e4)); await p.click('[data-a=save]'); await p.waitForSelector('#sheet', {state: 'hidden'}); ok((await q()).active === soll, soll ? 'Innerhalb der Zeit sind Meldungen ausgesetzt' : 'Außerhalb kommen Meldungen'); }
  await p.click('[data-act=quiet]'); await p.click('#sheetBody .sw'); await p.click('[data-a=save]'); await p.waitForSelector('#sheet', {state: 'hidden'}); ok((await q()).mode === 'off' && /Aus,/.test(await line()), 'Ausschalten');
  await br.close(); console.log(bad ? 'ERGEBNIS: ' + bad + ' FEHLER' : 'ERGEBNIS: alles in Ordnung'); process.exit(bad ? 1 : 0);
})().catch(e => { console.log('ABBRUCH', e.message.slice(0, 700)); process.exit(1); });
