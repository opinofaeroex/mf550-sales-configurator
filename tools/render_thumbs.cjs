/**
 * Render the mounting images from the 3D models (the same scene code as the app):
 *   node tools/render_thumbs.cjs            -> assets/ui/card-<mounting>.png (base alone) and product-<mounting>.png (unit on base)
 *   MF550_GLB=/path/to/MF-550-210-B_GROUPED_ASSEMBLY.glb node tools/render_thumbs.cjs   # local copy of the unit model
 */
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs');
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(path.join(require('child_process').execSync('npm root -g').toString().trim(), 'playwright'))); }
const ROOT = path.join(__dirname, '..'); const PORT = 8930 + Math.floor(Math.random() * 50);
(async () => {
  const server = spawn(process.execPath, [path.join(ROOT, 'tools/serve.mjs'), '--root', ROOT, '--port', String(PORT), '--host', '127.0.0.1'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 800));
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
    page.on('pageerror', (e) => console.error('PAGEERR', e.message));
    if (process.env.MF550_GLB) await page.route('https://opinofaeroex.github.io/**/*.glb', (r) => r.fulfill({ path: process.env.MF550_GLB, headers: { 'access-control-allow-origin': '*', 'content-type': 'model/gltf-binary' } }));
    await page.goto(`http://127.0.0.1:${PORT}/tools/thumbs.html`); await page.waitForFunction('window.ready');
    const ids = await page.evaluate('window.mountings');
    for (const id of ids) {
      for (const [file, opt] of [[`card-${id}.png`, { unit: false, w: 456, h: 296, dir: [-0.62, 0.55, 1] }],
                                 [`product-${id}.png`, { unit: true, w: 360, h: 520, dir: [-0.5, 0.16, 1] }]]) {
        const url = await page.evaluate(([m, o]) => window.render(m, o), [id, opt]);
        fs.writeFileSync(path.join(ROOT, 'assets/ui', file), Buffer.from(url.split(',')[1], 'base64'));
        console.log('wrote', file);
      }
    }
  } finally { await browser.close(); server.kill(); }
})();
