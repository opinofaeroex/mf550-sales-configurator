import { arSupport, openQuickLook, startWebXR, exportUSDZ } from '../media/ar.js';
import { qrcode } from '../../vendor/qrcode/qrcode.mjs';
import { openDialog, closeDialog } from './backendUi.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k != null)); return e; };
const btn = (label, onClick, cls = 'btn') => { const b = el('button', { type: 'button', className: cls, textContent: label }); b.addEventListener('click', onClick); return b; };

/**
 * View in AR for the configuration on screen (store.view): the configured product (base + Mist-Fit 550 as in the 3D
 * view, 1:1). iPhone / iPad: AR Quick Look with a USDZ made in the browser; Android with ARCore: WebXR; elsewhere the 3D
 * view stays, with a QR code to open the same configuration on a phone and a USDZ download.
 * (The installation videos are pre-made: SEND VIDEO in the configurator, the video panel on the customer page.)
 */
export function mediaUi({ store, viewer, product, toast }) {
  const ar = $('btn-ar');
  arSupport().then((s) => { ar.dataset.ar = s.quickLook ? 'quicklook' : s.webxr ? 'webxr' : 'none'; ar.disabled = false;
    ar.title = s.any ? 'Place this configuration in your room at real size' : 'Open on an iPhone, iPad or ARCore Android phone (QR code)'; });
  ar.addEventListener('click', async () => {
    const mode = ar.dataset.ar;
    try {
      if (mode === 'quicklook') { await openQuickLook(product, `Mist-Fit-550_${store.view.key}`); return; }
      if (mode === 'webxr') {
        const overlay = $('ar-overlay'); overlay.hidden = false;
        await startWebXR({ viewer, product, overlay, onEnd: () => { overlay.hidden = true; } });
        return;
      }
    } catch (e) { console.error('[ar]', e); toast('AR could not start on this device. The 3D view remains available.'); return; }
    // no AR here: the 3D view is the fallback; a QR code opens the same configuration on a phone
    const url = location.href;
    const qr = qrcode(0, 'M'); qr.addData(url); qr.make();
    const box = el('div', { className: 'qr' }); box.append(new DOMParser().parseFromString(qr.createSvgTag({ cellSize: 5, margin: 2, scalable: true }), 'image/svg+xml').documentElement);
    const usdz = btn('Download USDZ (iPhone / iPad)', async () => {
      const b = await exportUSDZ(product), a = el('a', { href: URL.createObjectURL(b), download: `Mist-Fit-550_${store.view.key}.usdz` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    });
    openDialog('View in AR', [el('p', { textContent: 'AR needs a phone or tablet: iPhone / iPad with Safari (AR Quick Look) or an Android phone with Chrome and ARCore. Scan to open this configuration there, then tap View in AR. Until then, the 3D view here shows the same model.' }), box, el('p', { className: 'dlg-status', textContent: store.view.key })],
      [usdz, btn('Close', closeDialog, 'btn btn-primary')]);
  });
}
