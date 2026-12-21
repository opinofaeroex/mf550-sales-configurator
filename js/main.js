import * as THREE from 'three';
import { ConfigStore } from './config/ConfigStore.js';
import { allConfigurations, configKey, parseKey, resolve, ASSETS, HEPA } from './config/catalog.js';
import { Viewer } from './scene/Viewer.js';
import { AssetLibrary } from './scene/AssetLibrary.js';
import { ProductScene } from './scene/ProductScene.js';
import { mountingSelector, optionGroup, productPanel, summaryPanel, makeToast } from './ui/controls.js';
import { autoFit, fitLayout } from './ui/fit.js';
import { InstallationView } from './install/InstallationView.js';
import { installationPanel } from './ui/installation.js';
import { Session } from './backend/session.js';
import { backendUi } from './ui/backendUi.js';
import { mediaUi } from './ui/media.js';
import { componentLabels } from './ui/selection.js';
import { Tags } from './ui/tags.js';
import { FiltrationView, filtrationPanel } from './ui/filtration.js';
import { Hotspots, expandedView } from './ui/hotspots.js';

export const VERSION = '0.7.0';   // studio rendering, Standard Base hardware animation, filtration illustration, website interactions

const $ = (id) => document.getElementById(id);
const toast = makeToast();
const store = new ConfigStore();
const viewer = new Viewer($('viewport'));
const library = new AssetLibrary();
const product = new ProductScene(viewer, library);

productPanel();
mountingSelector($('mount-top'), store, { variant: 'cards' });
mountingSelector($('car-track'), store, { variant: 'carousel' });
optionGroup($('opt-hepa'), store, 'hepa');
optionGroup($('opt-carbon'), store, 'carbon');
const refit = autoFit();                                        // scale the desktop layout to the window
summaryPanel(store, toast, refit);

// the 3D scene follows the store (only the slots that changed are swapped; the camera stays where it is)
const loading = $('vp-loading');
store.subscribe((view) => {
  product.apply(view).then(() => loading.classList.add('is-done')).catch((err) => {
    console.error('[scene]', err);
    loading.classList.add('is-error');
    $('vp-loading-text').textContent = 'The 3D model could not be loaded. Check the connection and reload.';
  });
});

$('btn-reset').addEventListener('click', () => { if (store.reset()) toast('Configuration reset to the default'); });
$('btn-view-reset').addEventListener('click', () => (install.active ? install.focus(true) : viewer.resetCamera(true)));
$('btn-filter-view').addEventListener('click', (e) => {
  const on = e.currentTarget.getAttribute('aria-pressed') !== 'true';
  e.currentTarget.setAttribute('aria-pressed', String(on)); product.setFilterView(on);
});
const step = (d) => {
  const ids = [...$('car-track').children].map((c) => c.dataset.mounting), i = ids.indexOf(store.view.selection.mounting);
  store.set({ mounting: ids[(i + d + ids.length) % ids.length] });
};
$('car-prev').addEventListener('click', () => step(-1));
$('car-next').addEventListener('click', () => step(1));

// installation view (Phase 3): the configured unit on the demonstration CNC lathe
const install = new InstallationView({ viewer, product, library, store });
const tags = install.tags = new Tags(viewer, $('tag-layer'));       // labels pinned in 3D (hardware, filtration, hotspots)
const installUi = installationPanel(install, store, toast, refit);

// click / tap a part: highlight and name it (CNC Machine, the mounting base, the unit's components, the HEPA element)
const selection = componentLabels({ viewer, product, install, store, layer: $('sel-layer') });
selection.onChange((s) => installUi.markSelected(s));          // a bolt or clip nut picked in 3D marks its hardware row

// filtration view (particles through the stages, inside views, step-by-step presentation)
const filtration = new FiltrationView({ viewer, product, install, store, tags });
filtrationPanel(filtration, { refit });
// website interactions (aeroex.com): hotspots on the unit, expanded 3D view with the mountings over it, full screen
const hotspots = new Hotspots({ viewer, product, store, layer: $('hs-layer'), hepaText: () => { const h = HEPA.find((x) => x.id === store.view.selection.hepa); return { title: `HEPA Filter ${h.label}`, text: `The final filter stage of this configuration: the ${h.label} HEPA filter (${h.size}). It captures the remaining fine particles and smoke.` }; } });
const syncHotspots = () => hotspots.setEnabled(!install.active && !filtration.active);
install.onChange(syncHotspots);
mountingSelector($('vp-mounts'), store, { variant: 'cards' });
const expanded = expandedView({ viewer });
filtration.onChange((st) => {                                    // the product's own filter view is off meanwhile
  syncHotspots();
  const fb = $('btn-filter-view'); fb.disabled = st.active;
  if (st.active && fb.getAttribute('aria-pressed') === 'true') { fb.setAttribute('aria-pressed', 'false'); product.setFilterView(false); }
});

// backend (Phase 4): Google sign-in for @aeroex.com, save, quotes, 7-day customer links — inert until configured
const session = new Session();
const backend = backendUi({ session, store, toast, appVersion: VERSION, refit });
session.init().catch((e) => console.error('[backend]', e));

// AR (the installation videos are pre-made: SEND VIDEO in backendUi)
mediaUi({ store, viewer, product, toast });
document.addEventListener('ar-exit', () => { const s = viewer.renderer.xr.getSession && viewer.renderer.xr.getSession(); if (s) s.end(); });

// diagnostics and test hooks (no secrets here: the page holds none)
window.app = { VERSION, THREE, store, viewer, library, product, install, selection, tags, filtration, hotspots, expanded, session, backend, fitLayout, catalog: { allConfigurations, configKey, parseKey, resolve, ASSETS } };
