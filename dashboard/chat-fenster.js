/* PlauderWerk: HA Chat in einem eigenen Fenster, ohne Seitenleiste und Kopfzeile von Home Assistant.
   Ein Knopf neben der Suche löst den Chat aus der Webseite. Dieselbe Ansicht lässt sich im Browser auch als App
   „PlauderWerk“ installieren. Eingebunden als Dashboard-Ressource, siehe README. */
(() => {
  if (window.__pwFenster) return;
  window.__pwFenster = true;
  const PARAM = 'fenster', KEY = 'pw_fenster', NAME = 'plauderwerk-chat';
  const ICON = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192"><path d="M0 0h192v192H0z"/>'
    + '<g fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"><path d="M96 40 45 84v41q0 11 11 11h12v19l21-19h47q11 0 11-11V84z"/>'
    + '<path d="M80 91v7M112 91v7M83 113q13 10 26 0"/></g><circle cx="131" cy="49" r="8" fill="#f1b74e"/></svg>');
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
      display: 'standalone', background_color: '#ffffff', icons: [{src: ICON, sizes: 'any', type: 'image/svg+xml', purpose: 'any'}]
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
