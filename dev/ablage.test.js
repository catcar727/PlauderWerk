/* „Meine Ablage“: fester Eintrag oben, sich selbst schreiben, aus anderen Chats kopieren und verschieben, leeren. */
const {chromium} = require('/opt/node22/lib/node_modules/playwright');
let bad = 0; const ok = (c, t) => { console.log(c ? 'OK  ' : 'FEHLER', t); if (!c) bad++; };
(async () => {
  const br = await chromium.launch({args: ['--no-proxy-server', '--disable-web-security']});
  const mk = async (u, alt) => { const c = await br.newContext({viewport: {width: 390, height: 844}, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'de-DE'}), p = await c.newPage(); p.setDefaultTimeout(8000);
    p.on('pageerror', e => { bad++; console.log('JS-FEHLER', u, e.message); });
    await p.goto('http://127.0.0.1:8200/?u=' + u); await p.waitForTimeout(1600); await p.click('#newsClose').catch(() => {});
    if (alt) await p.evaluate(() => { const c0 = call; call = (t, d, m) => t === 'plauderwerk/self_chat' ? Promise.reject(Object.assign(new Error('x'), {code: 'unknown_command'})) : t === 'ha_chat/conversations' ? c0(t, d, m).then(l => l.filter(c => !isSelf(c))) : c0(t, d, m); });
    await p.fill('#adr', 'https://test.example'); await p.click('#loginBtn'); await p.waitForSelector('#list .row'); return p; };
  const [a, b] = await Promise.all([mk('anna'), mk('ben')]), T = 't' + Date.now().toString(36);
  const top = p => p.locator('#list .row').first(), own = p => p.locator('#list .row:has(.n:text-is("Meine Ablage"))');
  const send = async (p, t) => { await p.fill('#input', t); await p.click('#sendBtn'); await p.waitForSelector(`.b.out[data-id]:has-text("${t}")`); };
  const halten = async (p, sel) => { const l = p.locator(sel).last(); await l.scrollIntoViewIfNeeded(); const h = await l.boundingBox(), s = await p.context().newCDPSession(p);
    await s.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x: h.x + 25, y: h.y + 12}]}); await p.waitForTimeout(700); await s.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []}); await p.waitForSelector('#sheet:not([hidden])'); };
  await own(a).waitFor(); await own(b).waitFor(); ok(await own(a).count() === 1 && (await top(a).textContent()).includes('Meine Ablage'), 'Steht einmal und ganz oben');
  await top(a).click(); ok(await a.textContent('#chatName') === 'Meine Ablage' && await a.textContent('#chatSub') === 'nur für dich', 'Kopfzeile');
  await send(a, 'Notiz ' + T); await a.waitForTimeout(500); ok(!(await a.locator('.b.out').last().textContent()).includes('gesendet'), 'Kein „gesendet“ bei sich selbst');
  await halten(a, `.b:has-text("Notiz ${T}")`); ok(await a.locator('[data-a=self],[data-a=hide]').count() === 0, 'Dort kein „In Meine Ablage“ und kein Ausblenden'); await a.click('#sheetClose'); await a.click('#chatBack');
  /* Ben schreibt Anna, sie übernimmt */
  await b.click('#newBtn'); await b.click('.pick:has-text("Anna")'); await b.click('[data-a=go]'); await b.waitForSelector('#chat:not([hidden])'); await send(b, 'Eins ' + T); await send(b, 'Zwei ' + T);
  ok((await a.waitForTimeout(600), (await top(a).textContent()).includes('Meine Ablage')), 'Bleibt oben, auch wenn woanders etwas Neues kommt');
  await a.locator('#list .row:has(.n:text-is("Ben"))').click(); await a.waitForSelector(`.b:has-text("Zwei ${T}")`);
  await halten(a, `.b:has-text("Eins ${T}")`); await a.click('[data-a=self]'); await a.screenshot({path: '/tmp/shots/ablage-auswahl.png'}); await a.click('[data-a=copy]'); await a.waitForSelector('#toast.show:has-text("kopiert")');
  ok(await a.locator(`.b:has-text("Eins ${T}")`).count() === 1, 'Kopieren lässt die Nachricht im Chat');
  await halten(a, `.b:has-text("Zwei ${T}")`); await a.click('[data-a=self]'); await a.click('[data-a=move]'); await a.waitForSelector('#toast.show:has-text("verschoben")');
  await a.locator(`.b:has-text("Zwei ${T}")`).waitFor({state: 'detached'}); ok(await b.locator(`.b:has-text("Zwei ${T}")`).count() === 1, 'Verschieben: bei Anna weg, bei Ben noch da');
  await a.click('#chatBack'); await top(a).click(); await a.waitForSelector(`.b:has-text("Zwei ${T}")`); ok(await a.locator(`.b:has-text("Eins ${T}")`).count() === 1, 'Beide liegen in der Ablage');
  await a.waitForTimeout(3000); await a.screenshot({path: '/tmp/shots/ablage-chat.png'}); await a.click('#chatBack'); await a.waitForTimeout(300); await a.screenshot({path: '/tmp/shots/ablage-liste.png'});
  /* Suche, Teilen */
  await a.click('#searchBtn'); await a.fill('#search', 'Zwei ' + T); await a.waitForSelector('#list .row[data-m]'); ok((await a.locator('#list .row[data-m] .n').allTextContents()).includes('Meine Ablage'), 'Suche nennt die Ablage beim Namen'); await a.click('#searchBtn');
  await a.evaluate(() => onOpen({share: {text: 'Geteilt', files: []}})); ok((await a.locator('#sheet .pick').first().textContent()).includes('Meine Ablage'), 'Beim Teilen aus anderen Apps steht sie zuerst'); await a.click('#sheetClose');
  /* Leeren */
  await top(a).click(); await a.click('#chatInfo'); await a.screenshot({path: '/tmp/shots/ablage-info.png'}); ok(await a.locator('[data-mute],[data-a=add],[data-a=name]').count() === 0, 'Keine Gruppen- und Stummschalter'); await a.click('[data-a=del]'); await a.click('[data-a=yes]'); await a.waitForSelector('#toast.show:has-text("leer")');
  await own(a).waitFor(); await top(a).click(); await a.waitForTimeout(600); ok(await a.locator('.b').count() === 0 && await a.isVisible('#msgs .empty'), 'Nach dem Leeren wieder da und leer');
  /* Ältere Erweiterung ohne Ablage */
  const c = await mk('clara', true); await c.waitForTimeout(1200); ok(await own(c).count() === 0, 'Ohne passende Erweiterung fehlt nur der Eintrag');
  await b.evaluate(() => removeChat(conv(cur), 'delete_conversation')); await b.waitForTimeout(500);
  await br.close(); console.log(bad ? 'ERGEBNIS: ' + bad + ' FEHLER' : 'ERGEBNIS: alles in Ordnung'); process.exit(bad ? 1 : 0);
})().catch(e => { console.log('ABBRUCH', e.message.slice(0, 700)); process.exit(1); });
