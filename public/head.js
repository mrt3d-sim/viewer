// A file of its own, so that the page policy needs no 'unsafe-inline' for scripts; index.html loads it blocking.
// Before any CSS: language and theme on <html>, so the first paint is already right (NFR-09, decision 103).
// Decision 580, what counts, in this order: `?theme=&lang=` from another app (once: they leave the address bar, other parameters
// stay), the cookie of all apps, this app's own copy. The app starts from that copy, so it follows the other two.
// The accessibility choices are in the cookie only.
(function () {
  const d = document.documentElement;
  const q = new URLSearchParams(location.search);
  // `sim`, simulated day and night, is this app's own: the cookie may say it, an address may not.
  const known = { theme: ['light', 'dark', 'system', 'sim'], lang: ['id', 'en'] };
  // What was chosen on this page, for a browser that keeps no cookies: there it holds until the page is loaded again.
  let kept = '';
  const shared = () => new URLSearchParams(/(?:^|; )mrt3d_prefs=([^;]*)/.exec(document.cookie)?.[1] ?? kept);
  // Accessibility choices (decision 635): one attribute of <html> each, a11y.css and the app follow them. A choice only adds to
  // what the system asks for, so that stays on whatever the cookie says. The table is that of src/a11y/a11y.js (a11y.test.tsx).
  const choices = {
    text: ['large', 'larger'],
    read: ['easy'],
    contrast: ['more'],
    motion: ['less'],
    links: ['underline'],
    focus: ['strong'],
    view: ['text'],
    announce: ['off'],
  };
  const system = {
    contrast: window.matchMedia?.('(prefers-contrast: more)'),
    motion: window.matchMedia?.('(prefers-reduced-motion: reduce)'),
  };
  const mark = () => {
    const prefs = shared();
    for (const [name, values] of Object.entries(choices)) {
      const value = values.includes(prefs.get(name)) ? prefs.get(name) : system[name]?.matches && values[0];
      if (value) d.dataset[name] = value;
      else delete d.dataset[name];
    }
  };
  mark();
  for (const media of Object.values(system)) media?.addEventListener('change', mark);
  // The only code that writes the cookie, for those parameters and for the menus. Showing a page never does. An empty value removes the key.
  window.sharePref = (name, value) => {
    const prefs = shared();
    if (value) prefs.set(name, value);
    else prefs.delete(name);
    kept = String(prefs);
    // 3d.example.org writes it for example.org, where all apps are; localhost has no domain to name.
    const domain = location.hostname.split('.').slice(1).join('.');
    document.cookie =
      `mrt3d_prefs=${prefs}; path=/; max-age=31536000; samesite=lax` +
      (domain && `; domain=${domain}`) +
      (location.protocol === 'https:' ? '; secure' : '');
    mark();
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
  const theme = choice('theme');
  const lang = choice('lang');
  if (lang === 'id' || lang === 'en') d.lang = lang;
  if (theme === 'light' || theme === 'dark') d.dataset.theme = theme;
  if (q.has('theme') || q.has('lang')) {
    q.delete('theme');
    q.delete('lang');
    const rest = q.toString();
    history.replaceState(history.state, '', location.pathname + (rest ? '?' + rest : '') + location.hash);
  }
  // Another tab may have chosen something since, and Back may show this page as it was left: the app reads its own copy again.
  const follow = () => {
    choice('theme');
    choice('lang');
    mark();
    dispatchEvent(new Event('prefs'));
  };
  addEventListener('focus', follow);
  addEventListener('pageshow', (e) => e.persisted && follow());
})();
