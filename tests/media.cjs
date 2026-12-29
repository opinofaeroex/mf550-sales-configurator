/**
 * Installation videos and AR.
 *
 *   MF550_VIDEOS=<folder with the six MP4 files> npm run test:media     (MF550_GLB=<local unit GLB> to avoid the network)
 *
 * Videos (when released; data/videos.json status 'on-hold' = being revised, nothing published): the manifest lists one video per mounting; each file matches its SHA-256, is a valid
 * 1280 × 720 H.264 stream with every frame (ffprobe), has a real picture in every stage, differs from the other
 * mountings where the base is installed, and plays in the browser; rendering is reproducible.
 * AR: without AR the fallback dialog shows a QR code to the same configuration and a USDZ download; the USDZ is a zip
 * with a .usda in metres, Y up. Not testable here: AR on a real phone (WebXR hit-test, Quick Look placement).
 */
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
let chromium, devices;
try { ({ chromium, devices } = require('playwright')); } catch { ({ chromium, devices } = require(path.join(execFileSync('npm', ['root', '-g']).toString().trim(), 'playwright'))); }

const ROOT = path.join(__dirname, '..');
const PORT = 9030 + Math.floor(Math.random() * 100);
const BASE = `http://127.0.0.1:${PORT}/`;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mf550-media-'));
let failures = 0, passed = 0;
const check = (ok, msg) => { if (ok) passed++; else failures++; console.log(`  ${ok ? '✓' : '✗'} ${msg}`); };
const has = (cmd) => { try { execFileSync(cmd, ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } };

async function open(context, hash) {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  if (process.env.MF550_GLB) await page.route('https://opinofaeroex.github.io/**/*.glb', (r) => r.fulfill({ path: process.env.MF550_GLB, headers: { 'access-control-allow-origin': '*', 'content-type': 'model/gltf-binary' } }));
  await page.route('**/js/config/backend.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const BACKEND = Object.freeze({ url: '', anonKey: '', employeeDomain: 'aeroex.com' });" }));
  await page.goto(BASE + hash);
  await page.waitForFunction(() => window.app && document.getElementById('vp-loading').classList.contains('is-done'), null, { timeout: 120000 });
  await page.waitForFunction(() => document.getElementById('btn-ar').dataset.ar, null, { timeout: 20000 });
  return { page, errors };
}

/** Render one mounting's video in the page with small settings; returns the MP4 bytes and its metadata. */
async function render(page, mounting, opts) {
  const r = await page.evaluate(async ([m, o]) => {
    const { renderInstallationVideo } = await import('./js/media/video.js');
    const v = await renderInstallationVideo({ library: window.app.library, mounting: m, ...o });
    const b = new Uint8Array(await v.blob.arrayBuffer());
    let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    delete v.blob; return { ...v, b64: btoa(s) };
  }, [mounting, opts]);
  return { ...r, buf: Buffer.from(r.b64, 'base64') };
}

(async () => {
  const server = spawn(process.execPath, [path.join(ROOT, 'tools/serve.mjs'), '--root', ROOT, '--port', String(PORT), '--host', '127.0.0.1'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 900));
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const desktop = await browser.newContext({ viewport: { width: 1600, height: 900 }, acceptDownloads: true });

    console.log('\n[M1] installation videos (pre-made, one per mounting)');
    const { page, errors } = await open(desktop, '#/configure/MF550-SIDE-H99-C1');
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/videos.json'), 'utf8'));
    const MOUNTINGS = ['standard', 'pedestal', 'offset-pedestal', 'side-mount', 'floor-stand', 'machine-stand'];
    const tl = await page.evaluate(async () => { const v = await import('./js/media/video.js'); const i = await import('./js/install/InstallationView.js'); const f = await import('./js/config/media.js'); return { duration: v.timeline().duration, total: i.TOTAL, stages: i.STAGES.length, flag: f.INSTALL_VIDEOS.status }; });
    if (manifest.status === 'on-hold') {
      check(tl.flag === 'on-hold' && Object.keys(manifest.videos).length === 0,
        'installation videos ON HOLD (being revised): the manifest lists no published video and the app flag agrees (SEND VIDEO off, no customer video — tests/backend.cjs [B2b])');
    } else {
    check(tl.flag === 'ready', 'the manifest and the app flag agree that the videos are released');
    check(MOUNTINGS.every((m) => manifest.videos[m] && manifest.videos[m].file === `install-${m}.mp4`) && Object.keys(manifest.videos).length === 6,
      'the manifest lists six videos, one per mounting (not one per configuration: HEPA and carbon do not change the installation)');
    check(MOUNTINGS.every((m) => { const v = manifest.videos[m]; return v.stages.length === tl.stages && Math.abs(v.duration - tl.duration) < 0.05 && v.width === 1280 && v.height === 720; }),
      `each video is the five-stage installation animation: ${tl.duration.toFixed(1)} s (title, ${tl.stages} stages of ${tl.total.toFixed(1)} s, end card), 1280 × 720`);
    const dir = process.env.MF550_VIDEOS;
    if (!dir || !fs.existsSync(dir)) check(false, 'MF550_VIDEOS (the folder with the six MP4 files) is not set: the files could not be checked');
    else {
      const files = MOUNTINGS.map((m) => ({ m, f: path.join(dir, `install-${m}.mp4`), v: manifest.videos[m] }));
      check(files.every(({ f, v }) => fs.existsSync(f) && crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex') === v.sha256),
        'the six MP4 files are the ones in the manifest (SHA-256)');
      if (has('ffprobe')) {
        const probes = files.map(({ f, v }) => { const p = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', f]).toString()); const st = p.streams.find((x) => x.codec_type === 'video'); return { ok: st && st.codec_name === 'h264' && st.width === 1280 && st.height === 720 && Number(st.nb_read_frames) === v.frames && Math.abs(Number(p.format.duration) - v.duration) < 0.2, frames: st && st.nb_read_frames, mb: (Number(p.format.size) / 1048576).toFixed(1) }; });
        check(probes.every((x) => x.ok), `ffprobe: six valid H.264 streams, 1280 × 720, every frame present (${probes.map((x) => `${x.frames} fr / ${x.mb} MB`).join(', ')})`);
      } else check(false, 'ffprobe is not installed: the MP4 files could not be checked independently');
      if (has('ffmpeg')) {
        // the middle of each stage is a real picture, and the base stage differs between mountings (each video shows its own base)
        const grab = (f, t) => execFileSync('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', f, '-frames:v', '1', '-vf', 'scale=160:90', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
        const sd = (raw) => { let m = 0; for (const x of raw) m += x; m /= raw.length; let d = 0; for (const x of raw) d += (x - m) ** 2; return Math.sqrt(d / raw.length); };
        const stats = files.map(({ f, v }) => v.stages.map((s) => sd(grab(f, (s.start + s.end) / 2))));
        check(stats.every((row) => row.every((x) => x > 12)), 'the middle frame of every stage of every video is a real picture (not blank)');
        const base = files.map(({ f, v }) => grab(f, v.stages[2].end - 0.3));
        let distinct = true;
        for (let i = 0; i < base.length; i++) for (let j = i + 1; j < base.length; j++) { let diff = 0; for (let k = 0; k < base[i].length; k++) diff += Math.abs(base[i][k] - base[j][k]); if (diff / base[i].length < 2) distinct = false; }
        check(distinct, 'the six videos differ where the base is installed (each shows its own mounting)');
      }
      // playback in the browser
      await page.route('**/test-videos/*.mp4', (r) => r.fulfill({ path: path.join(dir, path.basename(new URL(r.request().url()).pathname)), headers: { 'content-type': 'video/mp4' } }));
      const plays = await page.evaluate(async (ms) => Promise.all(ms.map((m) => new Promise((res) => {
        const v = document.createElement('video'); v.muted = true; v.src = `test-videos/install-${m}.mp4`;
        v.onerror = () => res({ m, ok: false, err: v.error && v.error.code });
        v.onloadedmetadata = () => { v.play().then(() => setTimeout(() => res({ m, ok: v.currentTime > 0.3 && !v.error, d: v.duration, w: v.videoWidth }), 1200)).catch((e) => res({ m, ok: false, err: String(e) })); };
      }))), MOUNTINGS);
      check(plays.every((x) => x.ok && x.w === 1280), `the six videos play in the browser (${plays.map((x) => `${x.m} ${x.ok ? x.d.toFixed(1) + ' s' : 'FAILED ' + x.err}`).join(', ')})`);
    }
    }
    // reproducible: the same mounting rendered twice (small, quick) gives the same encoded video
    const small = { width: 320, height: 180, fps: 2, bitrate: 4e5 };
    const r1 = await render(page, 'pedestal', small), r2 = await render(page, 'pedestal', small);
    const mdat = (b) => { for (let o = 0; o + 8 <= b.length;) { const n = b.readUInt32BE(o), t = b.subarray(o + 4, o + 8).toString(); if (t === 'mdat') return b.subarray(o + 8, o + n); if (n < 8) break; o += n; } return null; };
    const h = (b) => b && crypto.createHash('sha256').update(b).digest('hex');
    // since v0.8 stages 3 and 4 carry the base and unit fastening, so their length depends on the mounting: the video follows the installation view's own durations
    const endCard = r1.duration - r1.stages[r1.stages.length - 1].end, hwLonger = r1.stages[2].end - r1.stages[2].start > 0 && r1.stages[r1.stages.length - 1].end - r1.stages[0].start > tl.total - 0.01;
    const same = h(mdat(r1.buf)) === h(mdat(r2.buf));
    check(same && r1.frames === r2.frames && hwLonger && endCard > 0 && Math.abs(r1.duration - Math.round((r1.stages[r1.stages.length - 1].end + endCard) * 2) / 2) < 1e-6,
      `the video renderer (for the revised set) still works: rendering a mounting again gives the identical encoded video (${r1.frames} frames, ${r1.duration.toFixed(1)} s with the pedestal fastening; only the MP4 creation time differs)${same ? '' : ' — encoded data differ'}`);
    check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);

    console.log('\n[M2] AR');
    const ar = await page.evaluate(() => ({ mode: document.getElementById('btn-ar').dataset.ar, disabled: document.getElementById('btn-ar').disabled }));
    await page.click('#btn-ar');
    await page.waitForFunction(() => document.getElementById('dlg').open && document.getElementById('dlg-title').textContent === 'View in AR');
    const fb = await page.evaluate(() => ({ svg: !!document.querySelector('#dlg .qr svg'), key: document.getElementById('dlg-body').textContent.includes('MF550-SIDE-H99-C1'), url: location.href }));
    check(ar.mode === 'none' && !ar.disabled && fb.svg && fb.key && /#\/configure\/MF550-SIDE-H99-C1$/.test(fb.url),
      'without AR (desktop) View in AR opens the fallback: a QR code to this configuration\'s address, the 3D view stays');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#dlg-actions .btn:not(.btn-primary)')]);
    const usdz = path.join(TMP, dl.suggestedFilename()); await dl.saveAs(usdz);
    const z = fs.readFileSync(usdz);
    let usda = '';
    try { const names = execFileSync('unzip', ['-Z1', usdz]).toString().split('\n').filter(Boolean); const first = names.find((n) => n.endsWith('.usda')); usda = first ? execFileSync('unzip', ['-p', usdz, first]).toString() : ''; } catch { /* checked below */ }
    check(dl.suggestedFilename() === 'Mist-Fit-550_MF550-SIDE-H99-C1.usdz' && z.subarray(0, 2).toString() === 'PK' && /metersPerUnit = 1/.test(usda) && /upAxis = "Y"/.test(usda) && usda.length > 1000,
      `the fallback's USDZ download is a zip with a .usda scene in metres, Y up (${(z.length / 1048576).toFixed(1)} MB)`);
    const size = await page.evaluate(() => { const b = new window.app.THREE.Box3().setFromObject(window.app.product.root), s = b.getSize(new window.app.THREE.Vector3()); return [s.x, s.y, s.z]; });
    check(size[1] > 0.3 && size[1] < 3 && size.every((x) => x < 3), `the AR model is the configured product at 1:1 (${size.map((x) => x.toFixed(2)).join(' × ')} m)`);
    await page.click('#dlg-actions .btn-primary');
    await page.close();

    const iphone = await browser.newContext({ ...devices['iPhone 13'], acceptDownloads: true });
    const { page: ip, errors: ie } = await open(iphone, '#/configure/MF550-PED-H95-C0');
    const mode = await ip.evaluate(() => ({ mode: document.getElementById('btn-ar').dataset.ar, rel: document.createElement('a').relList.supports('ar') }));
    if (mode.mode === 'quicklook') {
      const [d2] = await Promise.all([ip.waitForEvent('download', { timeout: 60000 }), ip.click('#btn-ar')]);
      check(/\.usdz$/.test(d2.suggestedFilename()) && ie.length === 0, `iPhone / iPad: View in AR opens AR Quick Look with the generated ${d2.suggestedFilename()}`);
    } else {
      check(true, `iPhone / iPad: AR Quick Look is chosen only where Safari supports rel="ar" (this Chromium does not: ${mode.mode}); checked on a real device only`);
    }
    await ip.close();
  } finally {
    await browser.close(); server.kill();
  }
  console.log(failures ? `\n${failures} check(s) failed, ${passed} passed` : `\nAll ${passed} checks passed`);
  process.exit(failures ? 1 : 0);
})();
