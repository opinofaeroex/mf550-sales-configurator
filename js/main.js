import * as THREE from 'three';
import { ConfigStore } from './config/ConfigStore.js';
import { allConfigurations, configKey, parseKey, resolve, ASSETS } from './config/catalog.js';
import { Viewer } from './scene/Viewer.js';
import { AssetLibrary } from './scene/AssetLibrary.js';
import { ProductScene } from './scene/ProductScene.js';
import { mountingSelector, optionGroup, productPanel, summaryPanel, makeToast } from './ui/controls.js';
import { autoFit, fitLayout } from './ui/fit.js';

export const VERSION = '0.3.0';   // Phase 2b: base models from the AEROEX kit CAD; layout fits the window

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
$('btn-view-reset').addEventListener('click', () => viewer.resetCamera(true));
const step = (d) => {
  const ids = [...$('car-track').children].map((c) => c.dataset.mounting), i = ids.indexOf(store.view.selection.mounting);
  store.set({ mounting: ids[(i + d + ids.length) % ids.length] });
};
$('car-prev').addEventListener('click', () => step(-1));
$('car-next').addEventListener('click', () => step(1));
for (const b of document.querySelectorAll('[data-phase]')) b.title = `Available from Phase ${b.dataset.phase}`;

// diagnostics and test hooks (no secrets here: the page holds none)
window.app = { VERSION, THREE, store, viewer, library, product, fitLayout, catalog: { allConfigurations, configKey, parseKey, resolve, ASSETS } };
