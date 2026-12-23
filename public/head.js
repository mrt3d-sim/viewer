// A file of its own, so that the page policy needs no 'unsafe-inline' for scripts; index.html loads it blocking.
// Before any CSS: language and theme on <html>, so the first paint is already right (NFR-09, decision 103).
// Decision 580, what counts, in this order: `?theme=&lang=` from another app (once: they leave the address bar, other parameters
// stay), the cookie of all apps, this app's own copy. The app starts from that copy, so it follows the other two.
(function () {
  const d = document.documentElement;
  const q = new URLSearchParams(location.search);
  // `sim`, simulated day and night, is this app's own: the cookie may say it, an address may not.
  const known = { theme: ['light', 'dark', 'system', 'sim'], lang: ['id', 'en'] };
  let theme;
  const shared = () => new URLSearchParams(/(?:^|; )mrt3d_prefs=([^;]*)/.exec(document.cookie)?.[1]);
  // The only code that writes the cookie, for those parameters and for the menus. Showing a page never does.
  window.sharePref = (name, value) => {
    if (name === 'theme') theme = value;
    const prefs = shared();
    prefs.set(name, value);
    // 3d.example.org writes it for example.org, where all apps are; localhost has no domain to name.
    const domain = location.hostname.split('.').slice(1).join('.');
    document.cookie =
      `mrt3d_prefs=${prefs}; path=/; max-age=31536000; samesite=lax` +
      (domain && `; domain=${domain}`) +
      (location.protocol === 'https:' ? '; secure' : '');
  };
  const choice = (name) => {
    const is = (value) => known[name].includes(value);
    const asked = q.get(name) === 'sim' ? null : q.get(name);
    if (is(asked)) window.sharePref(name, asked);
    const value = is(asked) ? asked : shared().get(name);
    try {
      if (!is(value)) return localStorage.getItem(name);
      localStorage.setItem(name, value);
    } catch {
      // storage unavailable
    }
    return value;
  };
  theme = choice('theme');
  const lang = choice('lang');
  if (lang === 'id' || lang === 'en') d.lang = lang;
  if (theme === 'light' || theme === 'dark') d.dataset.theme = theme;
  if (q.has('theme') || q.has('lang')) {
    q.delete('theme');
    q.delete('lang');
    const rest = q.toString();
    history.replaceState(history.state, '', location.pathname + (rest ? '?' + rest : '') + location.hash);
  }
  // Back from another app may show this page as it was left. `sim` shows as light or dark, and other pages of this app write the
  // own copy too, so the cookie is compared with the choice that this page knows.
  addEventListener('pageshow', (e) => {
    const now = shared();
    const other = (name, chosen) => known[name].includes(now.get(name)) && now.get(name) !== chosen;
    if (e.persisted && (other('theme', theme ?? 'system') || other('lang', d.lang))) location.reload();
  });
})();
