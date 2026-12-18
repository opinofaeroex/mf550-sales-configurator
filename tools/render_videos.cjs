/**
 * Renders the six installation videos (one per mounting) in headless Chromium from the app's own installation
 * animation, and writes data/videos.json (the manifest the app and the tests read).
 *
 *   node tools/render_videos.cjs <out-dir> [mounting ...]      (MF550_GLB=<local unit GLB> to avoid the network)
 *
 * The MP4 files are NOT committed (the repository is public): they are uploaded to the private Supabase Storage
 * bucket "install-videos" (docs/BACKEND.md) and handed out per valid customer link.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(path.join(require('child_process').execSync('npm root -g').toString().trim(), 'playwright'))); }

const ROOT = path.join(__dirname, '..');
const OUT = path.resolve(process.argv[2] || 'videos');
const ALL = ['standard', 'pedestal', 'offset-pedestal', 'side-mount', 'floor-stand', 'machine-stand'];
const WANT = process.argv.slice(3).length ? process.argv.slice(3) : ALL;
const SETTINGS = { width: 1280, height: 720, fps: 30, bitrate: 3e6 };
const PORT = 9130 + Math.floor(Math.random() * 100);

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const server = spawn(process.execPath, [path.join(ROOT, 'tools/serve.mjs'), '--root', ROOT, '--port', String(PORT), '--host', '127.0.0.1'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 900));
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const manifestPath = path.join(ROOT, 'data/videos.json');
  const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : { bucket: 'install-videos', videos: {} };
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    page.on('pageerror', (e) => console.error('[page]', String(e)));
    if (process.env.MF550_GLB) await page.route('https://opinofaeroex.github.io/**/*.glb', (r) => r.fulfill({ path: process.env.MF550_GLB, headers: { 'access-control-allow-origin': '*', 'content-type': 'model/gltf-binary' } }));
    await page.goto(`http://127.0.0.1:${PORT}/tools/video.html`);
    await page.waitForFunction(() => window.ready);
    for (const m of WANT) {
      const t0 = Date.now();
      const poll = setInterval(async () => { try { const p = await page.evaluate(() => window.progress || 0); process.stdout.write(`\r${m}: ${(p * 100).toFixed(0)} %   `); } catch { /* busy */ } }, 15000);
      const r = await page.evaluate(([m, s]) => window.render(m, s), [m, SETTINGS]);
      clearInterval(poll);
      const parts = []; for (let i = 0; i < r.bytes; i += 3e6) parts.push(Buffer.from(await page.evaluate(([i]) => window.chunk(i, 3e6), [i]), 'base64'));
      const buf = Buffer.concat(parts), file = path.join(OUT, r.filename);
      if (buf.length !== r.bytes) throw new Error(`${m}: received ${buf.length} of ${r.bytes} bytes`);
      fs.writeFileSync(file, buf);
      manifest.videos[m] = { file: r.filename, codec: r.codecString, width: r.width, height: r.height, fps: r.fps, frames: r.frames, duration: r.duration, bytes: r.bytes,
        sha256: crypto.createHash('sha256').update(buf).digest('hex'), stages: r.stages, rendered: new Date().toISOString().slice(0, 10) };
      console.log(`\r${m}: ${r.frames} frames, ${(r.bytes / 1048576).toFixed(1)} MB, ${r.codec}, ${((Date.now() - t0) / 1000).toFixed(0)} s -> ${file}`);
      fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 1) + '\n');
    }
  } finally { await browser.close(); server.kill(); }
})().catch((e) => { console.error(e); process.exit(1); });
