/* Chats und Gruppen löschen, nur für sich und für alle. Legt eigene Gruppen an, Benutzer sind Anna und Ben. */
const {chromium} = require('/opt/node22/lib/node_modules/playwright');
let bad = 0; const ok = (c, t) => { console.log(c ? 'OK  ' : 'FEHLER', t); if (!c) bad++; };
(async () => {
  const br = await chromium.launch({args: ['--no-proxy-server', '--disable-web-security']});
  const mk = async u => { const c = await br.newContext({viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true, locale: 'de-DE'}), p = await c.newPage(); p.setDefaultTimeout(8000);
    p.on('pageerror', e => { bad++; console.log('JS-FEHLER', u, e.message); });
    await p.goto('http://127.0.0.1:8200/?u=' + u); await p.waitForTimeout(1600); await p.click('#newsClose').catch(() => {}); await p.fill('#adr', 'https://test.example'); await p.click('#loginBtn'); await p.waitForSelector('#list .row'); return p; };
  const [a, b] = await Promise.all([mk('anna'), mk('ben')]), T = 't' + Date.now().toString(36);
  /* Personen am Namen suchen: „Anna: …“ steht auch in der Vorschau von Gruppen. */
  const row = (p, n) => p.locator(['Anna', 'Ben'].includes(n) ? `#list .row:has(.n:text-is("${n}"))` : `#list .row:has-text("${n}")`);
  const weg = (p, n) => row(p, n).first().waitFor({state: 'detached'}).then(() => true, () => false);
  const da = (p, n) => row(p, n).first().waitFor().then(() => true, () => false);
  const send = async (p, t) => { await p.fill('#input', t); await p.click('#sendBtn'); await p.waitForSelector(`.b.out[data-id]:has-text("${t}")`); };
  const direkt = async (p, n) => { await p.click('#newBtn'); await p.click(`.pick:has-text("${n}")`); await p.click('[data-a=go]'); await p.waitForSelector('#chat:not([hidden])'); };
  const gruppe = async (p, n) => { await p.click('#newBtn'); await p.click('.pick:has-text("Ben")'); await p.click('.pick:has-text("Clara")'); await p.fill('#gname', n); await p.click('[data-a=go]'); await p.waitForSelector(`#chatName:has-text("${n}")`); };
  const del = async (p, w) => { await p.click('[data-a=del]'); await p.click(`[data-a=${w}]`); await p.click('[data-a=yes]'); };
  /* Einzelchat nur für mich */
  await direkt(a, 'Ben'); await send(a, 'Eins ' + T); await da(b, 'Eins ' + T);
  await a.fill('#input', 'halber Entwurf'); await a.click('#chatInfo'); await a.click('[data-a=del]'); await a.waitForTimeout(300); await a.screenshot({path: '/tmp/shots/loeschen.png'});
  await a.click('[data-a=me]'); await a.click('[data-a=no]'); ok(await a.isVisible('#chat') && await a.locator(`.b:has-text("Eins ${T}")`).count() === 1, 'Abbrechen ändert nichts');
  await a.click('#chatInfo'); await del(a, 'me'); ok(await weg(a, 'Ben') && await a.isHidden('#chat'), 'Nur für mich: Chat verschwindet bei Anna');
  ok(await row(b, 'Eins ' + T).count() === 1, 'Ben behält den Chat');
  await a.reload(); await a.waitForTimeout(2500); ok(await row(a, 'Ben').count() === 0, 'Bleibt nach Neustart der App weg');
  await row(b, 'Anna').first().click(); await send(b, 'Zwei ' + T); ok(await da(a, 'Zwei ' + T), 'Neue Nachricht holt den Chat zurück');
  await row(a, 'Ben').first().click(); await a.waitForSelector(`.b:has-text("Zwei ${T}")`); ok(await a.locator(`.b:has-text("Eins ${T}")`).count() === 0, 'Alter Verlauf bleibt weg');
  /* Einzelchat für alle, Ben hat ihn offen */
  await a.click('#chatInfo'); await del(a, 'all'); ok(await weg(a, 'Ben') && await b.locator('#chat').waitFor({state: 'hidden'}).then(() => weg(b, 'Anna')), 'Für alle: bei beiden weg, offener Chat schließt sich');
  /* Gruppe: Ben darf nicht für alle */
  await gruppe(a, 'G1 ' + T); await send(a, 'Hallo ' + T); await a.click('#chatBack'); await da(b, 'G1 ' + T);
  const h = await row(b, 'G1 ' + T).boundingBox(), cdp = await b.context().newCDPSession(b), pt = [{x: h.x + 120, y: h.y + 30}];
  await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: pt}); await b.waitForTimeout(650); await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  ok(await b.isVisible('[data-a=del]') && await b.isHidden('#chat'), 'Langes Drücken in der Liste öffnet das Menü');
  await b.click('[data-a=del]'); ok(await b.locator('[data-a=all]').count() === 0, 'Mitglied kann die Gruppe nicht für alle löschen');
  await b.click('[data-a=me]'); await b.click('[data-a=yes]'); ok(await weg(b, 'G1 ' + T) && await row(a, 'G1 ' + T).count() === 1, 'Gruppe nur für mich: Ben ist raus, Anna behält sie');
  /* Gruppe für alle */
  await gruppe(a, 'G2 ' + T); await send(a, 'Hallo ' + T); await da(b, 'G2 ' + T); await a.click('#chatInfo'); await del(a, 'all');
  ok(await weg(a, 'G2 ' + T) && await weg(b, 'G2 ' + T), 'Gruppe für alle löschen');
  /* Haus und ohne Netz */
  await a.click('#nav [data-v=house]'); await a.waitForSelector('#chat:not([hidden])'); await a.click('#chatInfo'); ok(await a.locator('[data-a=del]').count() === 0, 'Haus-Kanal lässt sich nicht löschen'); await a.click('#sheetClose'); await a.click('#chatBack');
  await a.evaluate(() => { online = false; ws.onclose = null; ws.close(); }); await row(a, 'G1 ' + T).click(); await a.click('#chatInfo'); await del(a, 'me'); await a.waitForSelector('#toast.show:has-text("Verbindung")'); ok(await a.locator(`.b:has-text("Hallo ${T}")`).count() === 1, 'Ohne Netz bleibt alles da');
  /* Aufräumen */
  await a.reload(); for (const n of ['G1 ', 'G2 ']) while (await a.waitForTimeout(1200).then(() => row(a, n + 't').count())) { await row(a, n + 't').first().click(); const id = await a.evaluate(() => cur); await a.evaluate(i => removeChat(conv(i), 'delete_conversation'), id); await a.waitForFunction(i => !conv(i), id); }
  await br.close(); console.log(bad ? 'ERGEBNIS: ' + bad + ' FEHLER' : 'ERGEBNIS: alles in Ordnung'); process.exit(bad ? 1 : 0);
})().catch(e => { console.log('ABBRUCH', e.message.slice(0, 700)); process.exit(1); });
