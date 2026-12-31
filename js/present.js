import * as THREE from 'three';
import { configured, messageOf } from './backend/client.js';
import { getShared, requestQuoteFromShare, sharedVideoUrl } from './backend/api.js';
import { PRODUCT, ASSETS, HEPA, HEPA_TITLE, resolve, validate, pendingReason } from './config/catalog.js';
import { videosReady } from './config/media.js';
import { Viewer } from './scene/Viewer.js';
import { AssetLibrary } from './scene/AssetLibrary.js';
import { ProductScene } from './scene/ProductScene.js';
import { InstallationView } from './install/InstallationView.js';
import { installationPanel } from './ui/installation.js';
import { mediaUi } from './ui/media.js';
import { componentLabels } from './ui/selection.js';
import { Tags } from './ui/tags.js';
import { FiltrationView, filtrationPanel } from './ui/filtration.js';
import { Hotspots, expandedView } from './ui/hotspots.js';
import { openDialog, closeDialog, quoteFields, validateQuote } from './ui/backendUi.js';

/**
 * Customer presentation (Phase 6): one configuration, read-only, from a 7-day link (#t=<token>). The SERVER decides
 * whether the link is valid (public.get_shared_configuration: hash, expiry, revocation) and returns only public
 * fields. No account, no employee function, nothing to change the configuration.
 */
const $ = (id) => document.getElementById(id);
const fmt = (d) => new Date(d).toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' });
const toastEl = $('toast'); let tt = 0;
const toast = (m) => { toastEl.textContent = m; toastEl.hidden = false; clearTimeout(tt); tt = setTimeout(() => { toastEl.hidden = true; }, 2600); };

function message(title, text) { $('p-main').hidden = true; $('p-message').hidden = false; $('p-msg-title').textContent = title; $('p-msg-text').textContent = text; }
const REASONS = {
  invalid: ['This link is not valid', 'Check that the whole link was copied, or ask your AEROEX contact for a new one.'],
  revoked: ['This presentation is no longer available', 'The link was withdrawn. Your AEROEX contact can send you a new one.'],
  expired: ['This presentation link has expired', 'Links are valid for 7 days. Your AEROEX contact can send you a new one.'],
};

async function main() {
  const token = new URLSearchParams(location.hash.slice(1)).get('t');
  message('Loading your presentation…', '');
  if (!token) { message(...REASONS.invalid); return; }
  if (!configured) { message('Presentation links are not active yet', 'The AEROEX presentation service is not connected yet. Please contact AEROEX Technologies.'); return; }
  let data;
  try { data = await getShared(token); } catch (e) { message('The presentation could not be loaded', messageOf(e)); return; }
  if (!data || !data.ok) {
    const [t, x] = REASONS[data && data.reason] || REASONS.invalid;
    message(t, data && data.reason === 'expired' && data.expiredAt ? `${x} (expired ${fmt(data.expiredAt)})` : x); return;
  }
  const c = data.configuration, cfg = { mounting: c.mounting, hepa: c.hepa, carbon: !!c.carbon, prefilter: !!c.prefilter };
  if (!validate(cfg).ok) { message('This configuration cannot be shown', 'Please contact your AEROEX contact.'); return; }
  const view = resolve(cfg);
  window.presentation = { view, data };                           // tests / diagnostics (public data only)

  $('p-message').hidden = true; $('p-main').hidden = false;
  document.title = `Mist-Fit 550 · ${view.labels.mountingLong} · AEROEX Technologies`;
  $('p-for').textContent = data.link.preparedFor ? `Presentation for ${data.link.preparedFor}` : 'Presentation';
  $('info-desc').textContent = PRODUCT.description;
  $('sum-mounting').textContent = view.labels.mountingLong;        // part numbers stay in the records, not on screen
  $('sum-hepa').textContent = view.labels.hepa.replace('HEPA ', '');
  $('sum-carbon').textContent = view.labels.carbon;
  $('sum-prefilter').textContent = view.labels.prefilter;
  $('sum-key').textContent = view.key;
  const pend = view.pending.map((a) => `${ASSETS[a].label} (${pendingReason(a)})`);
  $('sum-pending').hidden = !pend.length; $('sum-pending').textContent = pend.length ? `Not shown in 3D yet: ${pend.join('; ')}.` : '';
  const contact = $('p-contact'), a = document.createElement('a');
  a.href = `mailto:${data.contact.email}?subject=${encodeURIComponent(`Mist-Fit 550 ${view.key}`)}`; a.textContent = data.contact.email;
  const b = document.createElement('b'); b.textContent = data.contact.name;
  contact.replaceChildren('Your AEROEX contact: ', b, ' · ', a);
  $('p-expiry').textContent = `This presentation is available until ${fmt(data.link.expiresAt)}.`;

  // 3D, installation, video, AR — the same code and models as the configurator
  const viewer = new Viewer($('viewport')), library = new AssetLibrary(), product = new ProductScene(viewer, library);
  const store = { view, key: view.key, subscribe: (fn) => { fn(view); return () => {}; } };
  product.apply(view).then(() => $('vp-loading').classList.add('is-done')).catch((e) => {
    console.error('[scene]', e); $('vp-loading').classList.add('is-error'); $('vp-loading-text').textContent = 'The 3D model could not be loaded. Check the connection and reload.';
  });
  $('btn-view-reset').addEventListener('click', () => (window.presentation.install && window.presentation.install.active ? window.presentation.install.focus(true) : viewer.resetCamera(true)));
  $('btn-filter-view').addEventListener('click', (e) => { const on = e.currentTarget.getAttribute('aria-pressed') !== 'true'; e.currentTarget.setAttribute('aria-pressed', String(on)); product.setFilterView(on); });
  const install = new InstallationView({ viewer, product, library, store });
  install.tags = new Tags(viewer, $('tag-layer'));
  let expanded = null, filtration = null;                         // set below (the installation opens in the large view)
  const installUi = installationPanel(install, store, toast, () => {}, {
    onOpen: async () => { if (expanded) expanded.expand(); if (filtration && filtration.active) filtration.close(); },
    isOpen: () => install.active && !(filtration && filtration.active),
  });
  const selection = componentLabels({ viewer, product, install, store, layer: $('sel-layer') });
  selection.onChange((s) => installUi.markSelected(s));
  filtration = new FiltrationView({ viewer, product, install, store, tags: install.tags });
  filtrationPanel(filtration);
  filtration.onChange((st) => { const fb = $('btn-filter-view'); fb.disabled = st.active; if (st.active && fb.getAttribute('aria-pressed') === 'true') { fb.setAttribute('aria-pressed', 'false'); product.setFilterView(false); } });
  window.presentation.filtration = filtration;
  // as in the configurator: a played installation goes straight on to the filtration demonstration
  install.onComplete = async () => { if (filtration.active || !install.active) return; try { await filtration.open('machine', { fromInstall: true }); } catch (e) { console.error('[filtration]', e); } };
  const hotspots = new Hotspots({ viewer, product, store, layer: $('hs-layer'), hepaText: () => { const h = HEPA.find((x) => x.id === store.view.selection.hepa); return { title: `${HEPA_TITLE} \u00b7 ${h.label}`, text: `The final filter of this configuration (${h.size}): fine contaminants are captured by the HEPA filter.` }; } });
  const syncHotspots = () => hotspots.setEnabled(!install.active && !filtration.active);
  install.onChange(syncHotspots); filtration.onChange(syncHotspots);
  window.presentation.hotspots = hotspots;
  window.presentation.expanded = expanded = expandedView({ viewer, mounts: false });
  mediaUi({ store, viewer, product, toast });

  // the installation video of this link's mounting: a short-lived URL signed by the server for this valid link only.
  // While the videos are on hold (js/config/media.js) the section is removed and the server is never asked.
  const vEl = $('p-video'), vStat = $('p-video-status');
  if (!videosReady()) document.querySelector('.p-video').remove();
  else sharedVideoUrl(token).then((r) => {
    if (!r || !r.ok) { vStat.className = 'dlg-status is-error'; vStat.textContent = 'The installation video is not available. Please contact your AEROEX contact.'; return; }
    vEl.src = r.url; vEl.hidden = false;
    vStat.textContent = `${view.labels.mountingLong} installation · demonstration machine`;
    vEl.addEventListener('error', () => { vStat.className = 'dlg-status is-error'; vStat.textContent = 'The installation video could not be played. Please reload the page.'; }, { once: true });
  }).catch((e) => { console.error('[video]', e); vStat.className = 'dlg-status is-error'; vStat.textContent = 'The installation video could not be loaded. Please reload the page.'; });
  document.addEventListener('ar-exit', () => { const s = viewer.renderer.xr.getSession && viewer.renderer.xr.getSession(); if (s) s.end(); });

  // quote request through the link (the server checks the link again and limits requests per link)
  $('btn-quote').addEventListener('click', () => {
    const body = document.createElement('div'); body.className = 'dlg-form'; body.append(...quoteFields());
    const status = (t, k = '') => { body.querySelector('.dlg-status')?.remove(); const p = document.createElement('p'); p.className = `dlg-status ${k}`; p.textContent = t; body.append(p); };
    const go = document.createElement('button'); go.type = 'button'; go.className = 'btn btn-primary'; go.textContent = 'Send request';
    go.addEventListener('click', async () => {
      const f = Object.fromEntries([...body.querySelectorAll('input,textarea')].map((i) => [i.name, i.value.trim()]));
      const errors = validateQuote(f); if (errors.length) { status(errors.join(' '), 'is-error'); return; }
      go.disabled = true; status('Sending…');
      try {
        const ref = await requestQuoteFromShare(token, f);
        const done = document.createElement('p'); done.className = 'dlg-big'; done.textContent = ref;
        const ok = document.createElement('p'); ok.className = 'dlg-status is-ok'; ok.textContent = `Your request was received by AEROEX (reference ${ref}). ${data.contact.name} will contact you.`;
        const close = document.createElement('button'); close.type = 'button'; close.className = 'btn btn-primary'; close.textContent = 'Close'; close.addEventListener('click', closeDialog);
        openDialog('Request received', [done, ok], [close]);
      } catch (e) { status(messageOf(e), 'is-error'); go.disabled = false; }
    });
    const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'btn'; cancel.textContent = 'Cancel'; cancel.addEventListener('click', closeDialog);
    const intro = document.createElement('p'); intro.textContent = `Request a quote for ${view.labels.mountingLong}, HEPA ${view.labels.hepa.replace('HEPA ', '')}, carbon filter ${view.labels.carbon.toLowerCase()} (${view.key}).`;
    openDialog('Request a Quote', [intro, body], [go, cancel]);
  });
  window.presentation.viewer = viewer; window.presentation.product = product; window.presentation.install = install; window.presentation.selection = selection; window.presentation.THREE = THREE;
}

main().catch((e) => { console.error('[present]', e); message('The presentation could not be loaded', 'Please reload the page or contact AEROEX Technologies.'); });
