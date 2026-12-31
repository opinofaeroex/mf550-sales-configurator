import { ASSETS, CARBON, HEPA, HEPA_TITLE, MOUNTINGS, PREFILTER, PREFILTER_TITLE, PRODUCT, pendingReason } from '../config/catalog.js';

const ICONS = {
  shield: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z"/><path d="M9 12l2 2 4-4"/></svg>',
  layers: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/><path d="M3 17.5l9 5 9-5" opacity=".6"/></svg>',
  gear: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/></svg>',
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z"/></svg>',
};

/**
 * A mounting selector bound to the store — the top cards, and the same cards in the bar over the large view. Both are views of the
 * SAME store value: selecting in one updates the other through the store, never directly.
 */
export function mountingSelector(el, store, { variant, onPick = null }) {
  const cls = variant === 'carousel' ? 'ccard' : 'mcard';
  el.replaceChildren(...MOUNTINGS.map((m, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = cls; b.dataset.mounting = m.id;
    b.setAttribute('role', 'radio');
    const img = document.createElement('img');
    img.src = variant === 'carousel' ? m.image : m.card; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
    const label = document.createElement('span'); label.textContent = variant === 'carousel' ? m.long : m.label;
    b.append(img, label);
    b.title = m.long;
    b.addEventListener('click', () => { store.set({ mounting: m.id }); if (onPick) onPick(m.id); });
    b.addEventListener('keydown', (e) => {                         // radiogroup keys: arrows move the selection
      const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!d) return;
      e.preventDefault();
      const next = MOUNTINGS[(i + d + MOUNTINGS.length) % MOUNTINGS.length];
      store.set({ mounting: next.id });
      el.querySelector(`[data-mounting="${next.id}"]`).focus();
    });
    return b;
  }));
  store.subscribe((v) => {
    for (const b of el.children) {
      const on = b.dataset.mounting === v.selection.mounting;
      b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1;
      if (on && variant === 'carousel') {                          // keep the selected card in the track's view (the page never scrolls)
        const l = b.offsetLeft - el.offsetLeft, r = l + b.offsetWidth;
        if (l < el.scrollLeft) el.scrollLeft = l - 8; else if (r > el.scrollLeft + el.clientWidth) el.scrollLeft = r - el.clientWidth + 8;
      }
    }
  });
}

/** A compact segmented control (expanded view bar) for one field of the store: the same store value as the panels. */
const OPTIONS = { hepa: HEPA, carbon: CARBON, prefilter: PREFILTER };
const BOOLEAN = new Set(['carbon', 'prefilter']);

export function segmentGroup(el, store, field) {
  const options = OPTIONS[field];
  el.replaceChildren(...options.map((o) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'seg-btn'; b.dataset.value = String(o.id);
    b.setAttribute('role', 'radio'); b.textContent = BOOLEAN.has(field) ? (o.id ? 'Yes' : 'No') : o.label;
    b.title = field === 'carbon' ? `Carbon Filter Unit: ${o.id ? 'yes' : 'no'}` : field === 'prefilter' ? `${PREFILTER_TITLE}: ${o.id ? 'yes' : 'no'}` : `${HEPA_TITLE} ${o.label} (${o.size})`;
    b.addEventListener('click', () => store.set({ [field]: BOOLEAN.has(field) ? o.id === true : o.id }));
    return b;
  }));
  store.subscribe((v) => { for (const b of el.children) b.setAttribute('aria-checked', String(b.dataset.value === String(v.selection[field]))); });
}

/** A radio group (HEPA 95 / 99, carbon yes / no, pre-filtration yes / no) bound to one field of the store. */
export function optionGroup(el, store, field) {
  const options = OPTIONS[field];
  const name = `opt-${field}`;
  el.replaceChildren(...options.map((o) => {
    const lab = document.createElement('label'); lab.className = 'opt-item'; lab.dataset.value = String(o.id);
    const input = document.createElement('input'); input.type = 'radio'; input.name = name; input.value = String(o.id);
    input.addEventListener('change', () => store.set({ [field]: BOOLEAN.has(field) ? o.id === true : o.id }));
    const dot = document.createElement('span'); dot.className = 'opt-dot'; dot.setAttribute('aria-hidden', 'true');
    const text = document.createElement('span'); text.textContent = o.label;
    const st = o.asset && ASSETS[o.asset].status;
    if (field === 'hepa' && st === 'available') {
      const n = document.createElement('small'); n.className = 'opt-note is-ok'; n.textContent = `${o.size.replace(/^.* × /, '')} deep · shown in 3D`; text.append(n);
    } else if (field === 'carbon' && st === 'available') {
      const n = document.createElement('small'); n.className = 'opt-note is-ok'; n.textContent = 'on the HEPA filter · shown in 3D'; text.append(n);
    } else if (field === 'prefilter' && st === 'pending') {
      const n = document.createElement('small'); n.className = 'opt-note'; n.textContent = 'in the configuration \u00b7 3D model to follow'; text.append(n);
    } else if (st === 'position-pending') {
      const n = document.createElement('small'); n.className = 'opt-note'; n.textContent = 'Mounting position to be confirmed'; text.append(n);
    } else if (st && st !== 'available') {
      const n = document.createElement('small'); n.className = 'opt-note'; n.textContent = '3D model pending'; text.append(n);
    }
    lab.append(input, dot, text);
    return lab;
  }));
  store.subscribe((v) => {
    const cur = String(v.selection[field]);
    for (const lab of el.children) {
      const on = lab.dataset.value === cur;
      lab.classList.toggle('is-on', on); lab.querySelector('input').checked = on;
    }
  });
}

/** Product panel (static text from the catalog). */
export function productPanel() {
  document.getElementById('info-title').textContent = PRODUCT.name;
  document.getElementById('info-desc').textContent = PRODUCT.description;
  document.getElementById('features').replaceChildren(...PRODUCT.features.map((f) => {
    const li = document.createElement('li');
    li.innerHTML = ICONS[f.icon] || '';
    const t = document.createElement('div');
    const b = document.createElement('b'); b.textContent = f.title; t.append(b);
    if (f.text) { const s = document.createElement('small'); s.textContent = f.text; t.append(s); }
    li.append(t);
    return li;
  }));
}

/** Configuration summary, key and the list of assets still to be supplied — always the store's current view. */
export function summaryPanel(store, toast, onChange = () => {}) {
  const $ = (id) => document.getElementById(id);
  store.subscribe((v) => {
    $('sum-mounting').textContent = v.labels.mounting;            // part numbers stay in the records, not on screen
    $('sum-hepa').textContent = v.labels.hepa.replace('HEPA ', '');
    $('sum-carbon').textContent = v.labels.carbon;
    $('sum-prefilter').textContent = v.labels.prefilter;
    $('sum-key').textContent = v.key;
    const pend = v.pending.map((a) => `${ASSETS[a].label} (${pendingReason(a)})`);
    const p = $('sum-pending'); p.hidden = !pend.length;
    p.textContent = pend.length ? `Not shown in 3D yet: ${pend.join('; ')}.` : '';
    const vp = $('vp-pending'); vp.hidden = !pend.length;
    vp.innerHTML = '';
    if (pend.length) { const b = document.createElement('b'); b.textContent = 'Not shown in 3D yet: '; vp.append(b, pend.join(' · ')); }
    onChange();                                                    // the panel's height may have changed: re-fit the layout
  });
  $('btn-copy-key').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(store.key); toast(`Copied ${store.key}`); } catch { toast(store.key); }
  });
}

export function makeToast() {
  const el = document.getElementById('toast'); let t = 0;
  return (msg) => { el.textContent = msg; el.hidden = false; clearTimeout(t); t = setTimeout(() => { el.hidden = true; }, 2200); };
}
