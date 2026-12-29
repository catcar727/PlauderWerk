/* PlauderWerk: HA Chat in einem eigenen Fenster, ohne Seitenleiste und Kopfzeile von Home Assistant.
   Ein Knopf neben der Suche löst den Chat aus der Webseite. Dieselbe Ansicht lässt sich im Browser auch als App
   „PlauderWerk“ installieren. Eingebunden als Dashboard-Ressource, siehe README. */
(() => {
  if (window.__pwFenster) return;
  window.__pwFenster = true;
  const PARAM = 'fenster', KEY = 'pw_fenster', NAME = 'plauderwerk-chat';
  const ICON = 'data:image/png;base64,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';
  /* Merker je Fenster: Home Assistant entfernt den Zusatz in der Adresse beim Weiterklicken */
  let own = new URLSearchParams(location.search).has(PARAM);
  try { if (own) sessionStorage.setItem(KEY, '1'); else own = sessionStorage.getItem(KEY) === '1'; } catch (e) { /* Speicher gesperrt */ }
  const app = !!(window.externalApp || window.externalAppV2 || window.webkit?.messageHandlers?.externalBus);
  const pc = () => !app && window.top === window && matchMedia('(hover: hover) and (pointer: fine)').matches;
  const address = path => `${location.origin}${path}?${PARAM}=1`;
  let path = null, kiosk = false, win = null;

  const style = (root, css) => {
    if (root.querySelector('style[data-pw]')) return;
    const s = document.createElement('style');
    s.dataset.pw = ''; s.textContent = css; root.append(s);
  };

  const detach = () => {
    if (win && !win.closed) return win.focus();
    const w = Math.min(1000, screen.availWidth), h = Math.min(760, screen.availHeight);
    const x = (screen.availLeft || 0) + (screen.availWidth - w) / 2, y = (screen.availTop || 0) + (screen.availHeight - h) / 2;
    win = window.open(address(location.pathname), NAME, `popup,width=${w},height=${h},left=${Math.round(x)},top=${Math.round(y)}`);
  };

  const button = card => {
    const search = card.shadowRoot.querySelector('.list [data-a="search-all"]');
    if (!search || card.shadowRoot.querySelector('[data-pw-fenster]')) return;
    const b = document.createElement('button');
    b.className = 'ib card'; b.dataset.pwFenster = ''; b.title = 'In eigenem Fenster öffnen'; b.setAttribute('aria-label', b.title);
    b.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M19 19H5V5h7V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z"/></svg>';
    b.addEventListener('click', detach);
    search.before(b);
  };

  /* Name, Symbol und Startadresse für „Seite als App installieren“ */
  const manifest = on => {
    const link = document.querySelector('link[rel=manifest]');
    if (!link) return;
    link.dataset.pwAlt ||= link.getAttribute('href');
    const href = on ? 'data:application/manifest+json,' + encodeURIComponent(JSON.stringify({
      id: address(path), start_url: address(path), scope: location.origin + '/', name: 'PlauderWerk', short_name: 'PlauderWerk', lang: 'de',
      display: 'standalone', background_color: '#ffffff', icons: [{src: ICON, sizes: '192x192', type: 'image/png', purpose: 'any'}]
    })) : link.dataset.pwAlt;
    if (link.getAttribute('href') !== href) link.setAttribute('href', href);
  };

  const sync = () => {
    const here = path !== null && location.pathname === path;
    manifest(here && pc());
    if (own && kiosk !== here) {
      kiosk = here;
      window.dispatchEvent(new CustomEvent('hass-kiosk-mode', {detail: {enable: here}}));
    }
  };

  const setup = card => {
    const full = card.getRootNode().host;
    if (full?.localName !== 'ha-chat-full-card' || !card.isConnected) return;
    path = location.pathname;
    if (own) {
      style(full.shadowRoot, ':host{position:fixed!important;inset:0;z-index:100;background:var(--primary-background-color)}');
      style(card.shadowRoot, '.wrap{height:100vh!important;height:100dvh!important}ha-card{border:0!important;border-radius:0!important;box-shadow:none!important}');
    } else if (pc()) button(card);
    sync();
  };

  const find = (n, out = []) => {
    if (n.localName === 'ha-chat-card') out.push(n);
    for (const x of n.children || []) find(x, out);
    if (n.shadowRoot) find(n.shadowRoot, out);
    return out;
  };

  customElements.whenDefined('ha-chat-card').then(() => {
    const P = customElements.get('ha-chat-card').prototype, render = P._render;
    if (typeof render !== 'function') { console.warn('PlauderWerk: HA Chat hat sich geändert, das eigene Fenster fehlt.'); return; }
    P._render = function () { const r = render.call(this); setup(this); return r; };
    for (const e of ['location-changed', 'popstate']) window.addEventListener(e, () => setTimeout(sync));
    find(document.body).forEach(c => c.shadowRoot && setup(c));
  });
})();
