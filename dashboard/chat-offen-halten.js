/* PlauderWerk: hält den geöffneten Chat von HA Chat im Browser offen.
   Home Assistant baut das Dashboard nach 5 Minuten im Hintergrund (und nach jedem Neuladen) neu auf.
   HA Chat startet dann mit der Chatliste. Dieses Modul merkt sich Chat und Entwürfe je Browser-Tab
   und stellt sie wieder her. Eingebunden als Dashboard-Ressource, siehe README. */
(() => {
  if (window.__pwChatOffen) return;
  window.__pwChatOffen = true;
  const KEY = 'pw_chat_offen', seen = new Set();
  const usable = c => c._ready && c.isConnected && !c.config?._popup;

  const save = c => {
    if (!usable(c) || !c._pwDone) return;
    const drafts = {...(c._drafts || {})};
    if (c._openId && c._mode?.type !== 'edit') drafts[c._openId] = c.$ta.value;
    for (const k in drafts) if (!drafts[k]) delete drafts[k];
    try { sessionStorage.setItem(KEY, JSON.stringify({me: c._me(), id: c._openId || null, drafts})); } catch (e) { /* Speicher voll oder gesperrt */ }
  };

  const restore = (c, reopen) => {
    if (!usable(c) || c._pwDone) return;
    c._pwDone = true;
    let s = null;
    try { s = JSON.parse(sessionStorage.getItem(KEY)); } catch (e) { /* nichts gemerkt */ }
    if (!s || s.me !== c._me()) return;
    c._drafts = {...s.drafts, ...(c._drafts || {})};
    if (reopen && !c._openId && s.id && c._client.convs.has(s.id)) { c._open(s.id); c._updatePrimary?.(); }
  };

  const find = (n, out = []) => {
    if (n.localName === 'ha-chat-card') out.push(n);
    for (const x of n.children || []) find(x, out);
    if (n.shadowRoot) find(n.shadowRoot, out);
    return out;
  };

  customElements.whenDefined('ha-chat-card').then(() => {
    const P = customElements.get('ha-chat-card').prototype, render = P._render, open = P._open;
    if (![render, open, P._me, P._schedule].every(f => typeof f === 'function')) {
      console.warn('PlauderWerk: HA Chat hat sich geändert, der Chat bleibt beim Tab-Wechsel nicht offen.');
      return;
    }
    P._open = function (id) { restore(this, false); return open.call(this, id); };
    P._render = function () {
      seen.add(this);
      restore(this, true);
      const r = render.call(this);
      save(this);
      return r;
    };
    const saveAll = () => seen.forEach(c => (c.isConnected ? save(c) : seen.delete(c)));
    document.addEventListener('input', () => saveAll(), true);
    document.addEventListener('visibilitychange', () => { if (document.hidden) saveAll(); });
    window.addEventListener('pagehide', saveAll);
    find(document.body).forEach(c => c._wrap && c._schedule());
  });
})();
