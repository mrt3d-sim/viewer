// A file of its own, so that the page policy needs no 'unsafe-inline' for scripts; index.html loads it blocking.
// Before any CSS: language and theme on <html>, so the first paint is already right (NFR-09, decision 103).
// Decision 144: `?theme=&lang=` from another app win, are stored, and leave the address bar; other parameters stay.
(function () {
  const d = document.documentElement;
  const q = new URLSearchParams(location.search);
  let t = q.get('theme');
  let l = q.get('lang');
  try {
    if (t === 'light' || t === 'dark' || t === 'system') localStorage.setItem('theme', t);
    else t = localStorage.getItem('theme');
    if (l === 'id' || l === 'en') localStorage.setItem('lang', l);
    else l = localStorage.getItem('lang');
  } catch {
    // storage unavailable
  }
  if (l === 'id' || l === 'en') d.lang = l;
  if (t === 'light' || t === 'dark') d.dataset.theme = t;
  if (q.has('theme') || q.has('lang')) {
    q.delete('theme');
    q.delete('lang');
    const rest = q.toString();
    history.replaceState(history.state, '', location.pathname + (rest ? '?' + rest : '') + location.hash);
  }
})();
