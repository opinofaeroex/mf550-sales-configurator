/**
 * Fit the desktop layout to the window: one CSS variable, --u, scales every size of the desktop UI (see app.css).
 * fitLayout() picks the LARGEST scale (≤ 1) at which nothing overflows — no panel runs into the carousel, nothing is cut
 * at the bottom, the mounting cards and the header fit their width — by bisection on real measurements, so it adapts to
 * the fonts of the machine (Segoe UI on Windows, SF on macOS…) and to whatever text the panels hold.
 * Below MIN_U the layout does not shrink further: the page scrolls instead (class fit-scroll). Tablets and phones
 * (≤ 1180 px wide) use their own one-column layout at scale 1.
 */
export const MIN_U = 0.6;
const DESKTOP_MIN_W = 1181;

function overflows() {
  const de = document.documentElement;
  if (de.scrollHeight > window.innerHeight || de.scrollWidth > window.innerWidth + 1) return true;
  for (const sel of ['.side-right', '.carousel', '.side-left']) {            // nothing may end below the window, not even by a fraction of a pixel
    const el = document.querySelector(sel); if (el && el.getBoundingClientRect().bottom > window.innerHeight) return true;
  }
  for (const sel of ['.side-left', '.side-right']) {
    const el = document.querySelector(sel); if (el && el.scrollHeight > el.clientHeight + 1) return true;
  }
  for (const sel of ['.mount-cards', '.topbar']) {
    const el = document.querySelector(sel); if (el && el.scrollWidth > el.clientWidth + 1) return true;
  }
  return false;
}

function setU(u) {
  const de = document.documentElement;
  de.style.setProperty('--u', u.toFixed(3));
  de.classList.toggle('dense', u < 0.92);
}

export function fitLayout() {
  const de = document.documentElement;
  de.classList.remove('fit-scroll');
  if (window.innerWidth < DESKTOP_MIN_W) { setU(1); de.dataset.fit = '1'; return 1; }
  setU(1);
  if (!overflows()) { de.dataset.fit = '1'; return 1; }
  setU(MIN_U);
  if (overflows()) { de.classList.add('fit-scroll'); de.dataset.fit = 'scroll'; return MIN_U; }
  let lo = MIN_U, hi = 1;                       // lo always fits, hi does not
  for (let i = 0; i < 9; i++) {
    const mid = (lo + hi) / 2; setU(mid);
    if (overflows()) hi = mid; else lo = mid;
  }
  const u = Math.floor(lo * 200) / 200;           // a little margin below the limit, in 0.005 steps
  setU(u); de.dataset.fit = u.toFixed(3);
  return u;
}

/** Fit now, on every window resize, once the web fonts are in, and whenever `notify()` is called (content changed). */
export function autoFit() {
  let queued = false;
  const notify = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; fitLayout(); }); };
  window.addEventListener('resize', notify);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(notify);
  fitLayout();
  return notify;
}
