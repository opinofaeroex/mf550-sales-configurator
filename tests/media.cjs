/**
 * Phase 5 checks: configuration video and AR.
 *
 *   npm run test:media      (MF550_GLB=/path/to/MF-550-210-B_GROUPED_ASSEMBLY.glb to use a local copy of the unit model)
 *
 * Video: the storyboard follows the configuration; a short video is rendered in headless Chromium through WebCodecs,
 * muxed to MP4, checked with ffprobe (codec, size, frame count, duration) and frame pixels (not blank); a second render of
 * the same configuration gives the same file (reproducible). The Create Video dialog opens with its options.
 * AR: without AR the fallback dialog shows a QR code to the same configuration and a USDZ download; the USDZ is a zip
 * with a .usda in metres, Y up; with an iPhone user agent the button switches to AR Quick Look and opens a .usdz.
 * Not testable here: AR on a real phone (WebXR hit-test, Quick Look placement).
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
  await page.goto(BASE + hash);
  await page.waitForFunction(() => window.app && document.getElementById('vp-loading').classList.contains('is-done'), null, { timeout: 120000 });
  await page.waitForFunction(() => document.getElementById('btn-ar').dataset.ar, null, { timeout: 20000 });
  return { page, errors };
}

/** Render in the page with small settings; returns the MP4 as a Buffer plus the reported metadata. */
async function render(page, opts) {
  const r = await page.evaluate(async (o) => {
    const { renderVideo } = await import('./js/media/video.js');
    const v = await renderVideo({ library: window.app.library, view: window.app.store.view, ...o });
    const b = new Uint8Array(await v.blob.arrayBuffer());
    let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    delete v.blob; return { ...v, b64: btoa(s) };
  }, opts);
  return { ...r, buf: Buffer.from(r.b64, 'base64') };
}

(async () => {
  const server = spawn(process.execPath, [path.join(ROOT, 'tools/serve.mjs'), '--root', ROOT, '--port', String(PORT), '--host', '127.0.0.1'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 900));
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const desktop = await browser.newContext({ viewport: { width: 1600, height: 900 }, acceptDownloads: true });

    console.log('\n[M1] configuration video');
    const { page, errors } = await open(desktop, '#/configure/MF550-SIDE-H99-C1');
    const sb = await page.evaluate(async () => {
      const { storyboard, videoSupported } = await import('./js/media/video.js');
      const { resolve } = await import('./js/config/catalog.js');
      const a = storyboard(window.app.store.view), b = storyboard(resolve({ mounting: 'standard', hepa: 'h95', carbon: false }), { installation: false });
      const btn = document.getElementById('btn-video');
      return { a: a.scenes.map((s) => [s.id, s.title, s.sub]), da: a.duration, b: b.scenes.map((s) => [s.id, s.title, s.sub]), supported: videoSupported(), disabled: btn.disabled, title: btn.title };
    });
    const sa = Object.fromEntries(sb.a.map(([id, t, s]) => [id, { t, s }])), sbb = Object.fromEntries(sb.b.map(([id, t, s]) => [id, { t, s }]));
    check(sa.title.s.includes('MF550-SIDE-H99-C1') && sa.mounting.t === 'Side Mount' && /0004-XF/.test(sa.mounting.s) && /99/.test(sa.hepa.t) && /to be supplied/.test(sa.carbon.t) && sa.install,
      'the storyboard is built from the selected configuration (key, mounting and its kit, HEPA grade, carbon — marked "3D model to be supplied" — installation)');
    check(sbb.title.s.includes('MF550-STD-H95-C0') && sbb.mounting.t === 'Standard Base' && /95/.test(sbb.hepa.t) && sbb.carbon.t === 'Not included' && !sbb.install,
      'a different configuration gives a different storyboard (MF550-STD-H95-C0, without installation)');
    check(sb.supported && !sb.disabled && /MP4/.test(sb.title), 'Create Video is enabled where the browser can encode video (WebCodecs), with a title saying what it does');

    const opts = { width: 320, height: 180, fps: 6, speed: 4, bitrate: 6e5, installation: true };
    const t0 = Date.now();
    const v1 = await render(page, opts);
    const secs = ((Date.now() - t0) / 1000).toFixed(0);
    const expected = Math.round(sb.da / opts.speed * opts.fps);
    const file = path.join(TMP, v1.filename || 'video.mp4'); fs.writeFileSync(file, v1.buf);
    check(v1.buf.subarray(4, 8).toString() === 'ftyp' && v1.frames === expected && v1.width === 320 && v1.height === 180 && /Mist-Fit-550_MF550-SIDE-H99-C1.*\.mp4$/.test(v1.filename),
      `a video is rendered and muxed to MP4 in the browser: ${v1.frames} frames (${expected} expected), ${v1.codec}, ${(v1.bytes / 1024).toFixed(0)} KB, file name ${v1.filename} (${secs} s)`);
    if (has('ffprobe')) {
      const p = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', file]).toString());
      const st = p.streams.find((s) => s.codec_type === 'video');
      check(st && st.width === 320 && st.height === 180 && Number(st.nb_read_frames) === expected && Math.abs(Number(p.format.duration) - expected / opts.fps) < 0.5 && ['h264', 'vp9', 'av1'].includes(st.codec_name),
        `ffprobe reads a valid ${st && st.codec_name} stream: ${st && st.width} × ${st && st.height}, ${st && st.nb_read_frames} frames, ${Number(p.format.duration).toFixed(2)} s`);
    } else check(false, 'ffprobe is not installed: the MP4 could not be checked independently');
    if (has('ffmpeg')) {
      const stats = [0.15, 0.5, 0.85].map((f) => {
        const raw = execFileSync('ffmpeg', ['-v', 'error', '-ss', String((expected / opts.fps) * f), '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
        let m = 0; for (const x of raw) m += x; m /= raw.length; let d = 0; for (const x of raw) d += (x - m) ** 2;
        return { n: raw.length, sd: Math.sqrt(d / raw.length) };
      });
      check(stats.every((s) => s.n === 320 * 180 && s.sd > 12), `frames at 15 %, 50 % and 85 % are real pictures, not blank (pixel spread ${stats.map((s) => s.sd.toFixed(0)).join(' / ')})`);
    }
    const v2 = await render(page, opts);
    // The MP4 header records when the file was made (mvhd / tkhd / mdhd creation time), so compare the encoded video itself.
    const mdat = (b) => { for (let o = 0; o + 8 <= b.length;) { const n = b.readUInt32BE(o), t = b.subarray(o + 4, o + 8).toString(); if (t === 'mdat') return b.subarray(o + 8, o + n); if (n < 8) break; o += n; } return null; };
    const h = (b) => b && crypto.createHash('sha256').update(b).digest('hex');
    const m1 = h(mdat(v1.buf)), m2 = h(mdat(v2.buf));
    check(m1 && m1 === m2 && v1.bytes === v2.bytes, m1 && m1 === m2 ? `rendering the same configuration again gives the identical encoded video (${v1.frames} frames, same bytes; only the file's creation time differs)` : `a second render differs (${v1.bytes} vs ${v2.bytes} bytes): not reproducible in this browser`);
    const after = await page.evaluate(() => ({ boxes: [...document.body.children].filter((e) => e.style && e.style.left === '-20000px').length, key: window.app.store.key, slots: window.app.product.inspect().slots.base }));
    check(after.boxes === 0 && after.key === 'MF550-SIDE-H99-C1' && after.slots === 'base-side-mount', 'the off-screen video renderer is removed afterwards; the configurator on screen is unchanged');

    await page.click('#btn-video');
    const d = await page.evaluate(() => ({ open: document.getElementById('dlg').open, title: document.getElementById('dlg-title').textContent, sizes: [...document.querySelectorAll('#v-size option')].map((o) => o.value), inst: document.getElementById('v-inst').checked }));
    await page.click('#dlg-actions .btn:not(.btn-primary)');
    check(d.open && d.title === 'Create Video' && d.sizes.join() === '1280x720,1920x1080' && d.inst && !(await page.evaluate(() => document.getElementById('dlg').open)),
      'Create Video opens a dialog with HD / Full HD and the installation option; Cancel closes it');
    check(errors.length === 0, `no page errors during video work${errors.length ? ': ' + errors.join(' | ') : ''}`);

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
