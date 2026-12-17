import { renderVideo, videoSupported, pickCodec } from '../media/video.js';
import { arSupport, openQuickLook, startWebXR, exportUSDZ } from '../media/ar.js';
import { qrcode } from '../../vendor/qrcode/qrcode.mjs';
import { openDialog, closeDialog } from './backendUi.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k != null)); return e; };
const btn = (label, onClick, cls = 'btn') => { const b = el('button', { type: 'button', className: cls, textContent: label }); b.addEventListener('click', onClick); return b; };
const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;

/** Create Video and View in AR, for the configuration on screen (store.view). */
export function mediaUi({ store, library, viewer, product, toast }) {
  const video = $('btn-video'), ar = $('btn-ar');
  video.disabled = !videoSupported();
  video.title = videoSupported() ? 'Render an MP4 video of this configuration in your browser' : 'This browser cannot encode video (needs WebCodecs)';

  video.addEventListener('click', async () => {
    const hd = el('select', { id: 'v-size' }, el('option', { value: '1280x720', textContent: 'HD 1280 × 720, 30 fps' }), el('option', { value: '1920x1080', textContent: 'Full HD 1920 × 1080, 30 fps' }));
    const inst = el('input', { type: 'checkbox', id: 'v-inst', checked: true });
    const body = el('div', {}, el('p', { textContent: `A presentation video of ${store.view.key}: the product, its mounting, HEPA and carbon options, the complete unit and its demonstration installation. Rendered in this browser from the CAD models; this can take a few minutes, keep this tab open.` }),
      el('label', { className: 'dlg-field' }, el('span', { textContent: 'Resolution' }), hd),
      el('label', { className: 'dlg-check' }, inst, ' Include the installation on a CNC lathe (demonstration)'));
    openDialog('Create Video', body, [btn('Create video', () => run(hd.value, inst.checked), 'btn btn-primary'), btn('Cancel', closeDialog)]);
  });

  async function run(size, installation) {
    const [w, h] = size.split('x').map(Number), view = store.view, ctl = new AbortController();
    const bar = el('progress', { max: 1, value: 0, className: 'v-progress' }), note = el('p', { className: 'dlg-status', textContent: 'Preparing…' });
    openDialog('Creating video…', [bar, note], [btn('Cancel', () => { ctl.abort(); closeDialog(); })]);
    const codec = await pickCodec(w, h, 30, 6e6);
    note.textContent = codec ? `Rendering ${w} × ${h} frames and encoding ${codec.label}…` : 'This browser cannot encode video.';
    try {
      const r = await renderVideo({ library, view, width: w, height: h, fps: 30, installation, signal: ctl.signal, onProgress: (p) => { bar.value = p; } });
      const url = URL.createObjectURL(r.blob);
      const player = el('video', { src: url, controls: true, playsInline: true, className: 'v-player' });
      const dl = el('a', { href: url, download: r.filename, className: 'btn btn-primary', textContent: 'Download MP4' });
      openDialog('Video ready', [player, el('p', { className: 'dlg-status is-ok', textContent: `${r.filename} · ${r.width} × ${r.height}, ${r.fps} fps, ${r.duration.toFixed(1)} s, ${r.codec}, ${mb(r.bytes)}` })],
        [dl, btn('Close', () => { closeDialog(); setTimeout(() => URL.revokeObjectURL(url), 1000); })]);
    } catch (e) {
      if (e.name === 'AbortError') { toast('Video cancelled'); return; }
      console.error('[video]', e); openDialog('Video not created', el('p', { className: 'dlg-status is-error', textContent: e.message || String(e) }), [btn('Close', closeDialog)]);
    }
  }

  // ---- AR ------------------------------------------------------------------------------------------------------------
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
