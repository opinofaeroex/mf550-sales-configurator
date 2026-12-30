import * as THREE from 'three';
import { Muxer, ArrayBufferTarget } from '../../vendor/mp4-muxer/mp4-muxer.mjs';
import { Viewer } from '../scene/Viewer.js';
import { ProductScene } from '../scene/ProductScene.js';
import { InstallationView, STAGES } from '../install/InstallationView.js';
import { resolve, mountingOf } from '../config/catalog.js';

/**
 * Installation videos: one MP4 per mounting, made once (tools/render_videos.cjs) and stored — not rendered when a
 * customer link is sent. Each video is the installation view's own five-stage animation (InstallationView.poseAt /
 * cameraAt, the functions the live player uses), sampled frame by frame, with a title card, stage captions, a stage
 * progress line and an end card. The filtration options do not change the installation, so the unit is shown with the
 * default HEPA filter (95 %). On hold: see js/config/media.js.
 *
 * Deterministic: a frame depends only on its time, so the same mounting always gives the same picture.
 */
const CODECS = [
  { codec: 'avc1.640028', mux: 'avc', label: 'H.264' }, { codec: 'avc1.4d0028', mux: 'avc', label: 'H.264' },
  { codec: 'vp09.00.40.08', mux: 'vp9', label: 'VP9' }, { codec: 'av01.0.08M.08', mux: 'av1', label: 'AV1' },
];
export const TITLE = 3.0, END = 3.0;
export const videoFile = (mounting) => `install-${mounting}.mp4`;

export function videoSupported() { return typeof window.VideoEncoder === 'function' && typeof window.VideoFrame === 'function'; }

export async function pickCodec(width, height, fps, bitrate) {
  if (!videoSupported()) return null;
  for (const c of CODECS) {
    const config = { codec: c.codec, width, height, bitrate, framerate: fps, latencyMode: 'quality' };
    try { const r = await VideoEncoder.isConfigSupported(config); if (r.supported) return { ...c, config: r.config }; } catch { /* next */ }
  }
  return null;
}

const smooth = (u) => u * u * (3 - 2 * u);
const clamp01 = (x) => Math.max(0, Math.min(1, x));

/** The video's timeline: title, the five stages (their durations from the installation view), end card. */
export function timeline(durations = STAGES.map((s) => s.dur)) {
  const parts = [{ id: 'title', start: 0, dur: TITLE }];
  let t = TITLE;
  STAGES.forEach((s, i) => { parts.push({ id: 'stage', stage: i, start: t, dur: durations[i] }); t += durations[i]; });
  parts.push({ id: 'end', start: t, dur: END }); t += END;
  return { parts, duration: t };
}

/** One-line stage captions for the video (the panel has the longer texts). */
export function captions(mounting, place) {
  const m = mountingOf(mounting), surface = place.surface === 'roof' ? 'on the machine roof' : place.surface === 'floor' ? 'on the floor beside the machine' : 'on the right end wall';
  return [
    'The CNC lathe as supplied: nothing fitted yet.',
    `Installation location: Ø ${place.opening.diameterMm} mm opening in the ${place.opening.surface}.`,
    `${m.long} (kit ${m.kits.join(' + ')}) placed ${surface}${place.hose ? ', hose to the opening' : ''}.`,
    'Mist-Fit 550 lowered into the tray: 8 screws into its clip nuts.',
    `${m.long} installation complete.`,
  ];
}

/**
 * Render the installation video of one mounting. `library` = an AssetLibrary (models shared). Returns
 * { blob, mime, codec, width, height, fps, frames, duration, bytes, filename, stages }.
 */
export async function renderInstallationVideo({ library, mounting, width = 1280, height = 720, fps = 30, bitrate = 5e6,
  onProgress = () => {}, signal, logoUrl = 'assets/brand/aeroex-symbol.png', resolveUrl = (p) => p }) {
  const codec = await pickCodec(width, height, fps, bitrate);
  if (!codec) throw new Error('This browser cannot encode video (WebCodecs).');
  const view = resolve({ mounting, hepa: 'h95', carbon: false });
  let tl = timeline(), frames = Math.round(tl.duration * fps);

  const box = document.createElement('div');
  Object.assign(box.style, { position: 'fixed', left: '-20000px', top: '0', width: `${width}px`, height: `${height}px` });
  document.body.append(box);
  const viewer = new Viewer(box); viewer.manual = true; viewer.renderer.setPixelRatio(1); viewer.resize();
  const product = new ProductScene(viewer, library);
  const inst = new InstallationView({ viewer, product, library, store: { view, subscribe: () => () => {} }, resolveUrl });
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d');
  const logo = whiten(await new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = logoUrl; }));
  const bg = background(width, height);

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({ target, video: { codec: codec.mux, width, height, frameRate: fps }, fastStart: 'in-memory' });
  let encErr = null;
  const encoder = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { encErr = e; } });
  encoder.configure(codec.config);
  try {
    await product.apply(view);
    await inst.enter(); await inst.hardwareReady;                    // the fastening is checked before the frames
    tl = timeline(inst.state().durations); frames = Math.round(tl.duration * fps);   // stage 4 is longer with hardware
    viewer.moveId = (viewer.moveId || 0) + 1;                       // the camera is set per frame below
    const place = inst.state().place, caps = captions(mounting, place), m = mountingOf(mounting);
    const pose0 = inst.stagePose(0, 0), wide = { position: pose0.target.clone().lerp(pose0.position, 1.18), target: pose0.target.clone() };

    for (let f = 0; f < frames; f++) {
      if (signal && signal.aborted) throw new DOMException('Video cancelled', 'AbortError');
      if (encErr) throw encErr;
      const T = f / fps, part = tl.parts.find((p) => T < p.start + p.dur) || tl.parts[tl.parts.length - 1], u = clamp01((T - part.start) / part.dur);
      // ---- the installation view at this moment ------------------------------------------------------------------
      let stage, t, pose;
      if (part.id === 'title') {                                   // the machine as supplied, the camera closing in
        stage = 0; t = 0; const k = smooth(u);
        pose = { position: wide.position.clone().lerp(pose0.position, k), target: pose0.target.clone() };
      } else if (part.id === 'stage') {
        stage = part.stage; t = T - part.start;
        inst.stage = stage; inst.t = t;
        pose = inst.cameraAt(stage, t, stage === 0 ? null : inst.endOf(stage - 1));
      } else {                                                      // end: installed, the slow turn continues
        stage = STAGES.length - 1; t = inst.durOf(stage);
        pose = inst.stagePose(stage, t + (T - part.start));
      }
      inst.stage = stage; inst.t = t;
      inst.poseAt(stage, t);
      product.setImpellerAngle(T * product.impellerRps * 2 * Math.PI);   // the impeller turns with the video's clock
      viewer.camera.position.copy(pose.position); viewer.controls.target.copy(pose.target); viewer.camera.lookAt(pose.target); viewer.camera.updateMatrixWorld();
      viewer.render();
      // ---- 2D composite: background, 3D, captions, progress, branding --------------------------------------------
      ctx.drawImage(bg, 0, 0);
      ctx.drawImage(viewer.renderer.domElement, 0, 0, width, height);
      overlay(ctx, { part, u, T, tl, caps, m, logo, W: width, H: height });
      const frame = new VideoFrame(canvas, { timestamp: Math.round(T * 1e6), duration: Math.round(1e6 / fps) });
      encoder.encode(frame, { keyFrame: f % (fps * 2) === 0 }); frame.close();
      if (encoder.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 0));
      if (f % 5 === 0) { onProgress((f + 1) / frames); await new Promise((r) => setTimeout(r, 0)); }
    }
    await encoder.flush(); muxer.finalize();
    const blob = new Blob([target.buffer], { type: 'video/mp4' });
    onProgress(1);
    return { blob, mime: 'video/mp4', codec: codec.label, codecString: codec.codec, width, height, fps, frames, duration: frames / fps, bytes: blob.size,
      filename: videoFile(mounting), mounting, stages: tl.parts.filter((p) => p.id === 'stage').map((p) => ({ stage: p.stage + 1, title: STAGES[p.stage].title, start: p.start, end: p.start + p.dur })) };
  } finally {
    try { if (encoder.state !== 'closed') encoder.close(); } catch { /* closed */ }
    viewer.dispose(); box.remove();
  }
}

/** The app's dark navy background with its soft blue glow (the 3D canvas is transparent). */
function background(W, H) {
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  const lin = g.createLinearGradient(0, 0, 0, H); lin.addColorStop(0, '#0a1628'); lin.addColorStop(1, '#050b16');
  g.fillStyle = lin; g.fillRect(0, 0, W, H);
  const rad = g.createRadialGradient(W / 2, H * 0.55, 0, W / 2, H * 0.55, W * 0.6); rad.addColorStop(0, 'rgba(18,48,90,1)'); rad.addColorStop(1, 'rgba(18,48,90,0)');
  g.fillStyle = rad; g.fillRect(0, 0, W, H);
  return c;
}

/** The AEROEX symbol in white (drawn on the dark video). */
function whiten(img) {
  if (!img) return null;
  const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  return c;
}

const FONT = '"Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

function overlay(ctx, { part, u, T, tl, caps, m, logo, W, H }) {
  const k = H / 720;
  ctx.save(); ctx.textBaseline = 'alphabetic';
  if (part.id === 'title' || part.id === 'end') {
    const a = part.id === 'title' ? 1 - smooth(clamp01((u - 0.72) / 0.28)) : smooth(clamp01(u / 0.3));
    ctx.fillStyle = `rgba(5,11,22,${0.82 * a})`; ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = a; ctx.textAlign = 'center';
    if (logo) { const h = 92 * k, w = (logo.width / logo.height) * h; ctx.drawImage(logo, W / 2 - w / 2, H / 2 - 190 * k, w, h); }
    ctx.fillStyle = '#5aa6ff'; ctx.font = `700 ${19 * k}px ${FONT}`;
    ctx.fillText(part.id === 'title' ? 'AEROEX TECHNOLOGIES · INSTALLATION' : 'INSTALLATION COMPLETE', W / 2, H / 2 - 52 * k);
    ctx.fillStyle = '#fff'; ctx.font = `700 ${52 * k}px ${FONT}`; ctx.fillText('Mist-Fit 550', W / 2, H / 2 + 6 * k);
    ctx.fillStyle = '#c3cfe0'; ctx.font = `500 ${26 * k}px ${FONT}`; ctx.fillText(`${m.long} · kit ${m.kits.join(' + ')}`, W / 2, H / 2 + 50 * k);
    ctx.fillStyle = '#8496b0'; ctx.font = `500 ${17 * k}px ${FONT}`;
    ctx.fillText(part.id === 'title' ? 'Demonstration machine and layout — not an installation drawing' : 'aeroex.com', W / 2, H / 2 + 100 * k);
    ctx.restore(); return;
  }
  // stage caption, lower left (fades in at the start of each stage)
  const i = part.stage, a = smooth(clamp01((T - part.start) / 0.5));
  const x = 48 * k, y = H - 132 * k, w = Math.min(W - 96 * k, 760 * k);
  ctx.globalAlpha = 0.9 * a; ctx.fillStyle = 'rgba(6,16,32,1)'; ctx.fillRect(x, y, w, 92 * k);
  ctx.globalAlpha = a; ctx.fillStyle = '#2f8cff'; ctx.fillRect(x, y, 5 * k, 92 * k);
  ctx.textAlign = 'left'; ctx.fillStyle = '#5aa6ff'; ctx.font = `700 ${15 * k}px ${FONT}`;
  ctx.fillText(`STAGE ${i + 1} OF ${STAGES.length} · ${m.long.toUpperCase()}`, x + 22 * k, y + 27 * k);
  ctx.fillStyle = '#fff'; ctx.font = `700 ${27 * k}px ${FONT}`; ctx.fillText(STAGES[i].title, x + 22 * k, y + 58 * k);
  ctx.fillStyle = '#c3cfe0'; ctx.font = `500 ${16 * k}px ${FONT}`; ctx.fillText(caps[i], x + 22 * k, y + 81 * k, w - 40 * k);
  // progress: one segment per stage
  ctx.globalAlpha = 1; const px = 48 * k, pw = W - 96 * k, py = H - 26 * k, gap = 6 * k, total = STAGES.reduce((s, x2) => s + x2.dur, 0);
  let cx = px;
  STAGES.forEach((s, j) => {
    const sw = (pw - gap * (STAGES.length - 1)) * (s.dur / total);
    const p = tl.parts.find((q) => q.id === 'stage' && q.stage === j), fill = j < i ? 1 : j > i ? 0 : clamp01((T - p.start) / p.dur);
    ctx.fillStyle = 'rgba(120,160,220,.28)'; ctx.fillRect(cx, py, sw, 4 * k);
    ctx.fillStyle = '#5aa6ff'; ctx.fillRect(cx, py, sw * fill, 4 * k);
    cx += sw + gap;
  });
  // branding and the demonstration note, top
  if (logo) { const h = 34 * k, lw = (logo.width / logo.height) * h; ctx.globalAlpha = 0.92; ctx.drawImage(logo, 40 * k, 30 * k, lw, h); ctx.textAlign = 'left'; ctx.fillStyle = '#fff'; ctx.font = `800 ${19 * k}px ${FONT}`; ctx.fillText('AEROEX', 40 * k + lw + 12 * k, 30 * k + 25 * k); }
  ctx.globalAlpha = 0.85; ctx.textAlign = 'right'; ctx.fillStyle = '#ffd79a'; ctx.font = `500 ${14 * k}px ${FONT}`;
  ctx.fillText('Demonstration machine and layout — not an installation drawing', W - 40 * k, 52 * k);
  ctx.restore();
}
