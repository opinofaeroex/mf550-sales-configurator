/**
 * v0.9 checks: the fastening hardware loads wherever the app is deployed (Vercel ignore rules, a missing model is
 * reported, never "loading" forever), the tool-access check keeps the page responsive, the Carbon Filter Unit CAD
 * (M05SAF-0218-XB) on the selected HEPA filter (position, clamp, no intersection, installation, filtration, label),
 * the bottom mounting strip removed, the installation restarting on every base change (all six bases and back),
 * the impeller turning (only its rotor, about its own axis, one animation), and View Installation framing the
 * machine, the base and the unit in a centred isometric view (smooth move, controls kept).
 *
 *   node tests/v09.cjs        (MF550_GLB=<local unit GLB> to avoid the network; ONLY=V,C,R,I,F to run some sections)
 */
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(path.join(execFileSync('npm', ['root', '-g']).toString().trim(), 'playwright'))); }

const ROOT = path.join(__dirname, '..');
const PORT = 9330 + Math.floor(Math.random() * 100);
const BASE = `http://127.0.0.1:${PORT}/`;
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
const run = (k) => !ONLY || ONLY.includes(k);
let failures = 0, passed = 0;
const check = (ok, msg) => { if (ok) passed++; else failures++; console.log(`  ${ok ? '✓' : '✗'} ${msg}`); };
const BASES = ['standard', 'pedestal', 'offset-pedestal', 'side-mount', 'floor-stand', 'machine-stand'];

async function openPage(browser, { viewport = { width: 1600, height: 900 }, hash = '#/configure/MF550-STD-H95-C0', route = null } = {}) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  if (process.env.MF550_GLB) await page.route('https://opinofaeroex.github.io/**/*.glb', (r) => r.fulfill({ path: process.env.MF550_GLB, headers: { 'access-control-allow-origin': '*', 'content-type': 'model/gltf-binary' } }));
  await page.route('**/js/config/backend.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const BACKEND = Object.freeze({ url: '', anonKey: '', employeeDomain: 'aeroex.com' });" }));
  if (route) await route(page);
  await page.addInitScript(() => {   // v1.0 knockout-hole dialog: answered automatically (window.__ko = 'ok' | 'cancel')
    window.__ko = window.__ko || 'cancel';
    document.addEventListener('DOMContentLoaded', () => {
      const d = document.getElementById('ko-dlg'); if (!d) return;
      new MutationObserver(() => { if (d.open) setTimeout(() => { if (d.open) document.getElementById(window.__ko === 'ok' ? 'ko-ok' : 'ko-cancel').click(); }, 0); }).observe(d, { attributes: true, attributeFilter: ['open'] });
    });
  });
  await page.goto(BASE + hash);
  await page.waitForFunction(() => window.app && document.getElementById('vp-loading').classList.contains('is-done'), null, { timeout: 120000 });
  await page.evaluate(() => { app.stage.auto = false; });
  return { page, errors };
}

/** gitignore-style rules (as Vercel reads .vercelignore): is `file` (repository path) left out? */
function ignored(rules, file) {
  let out = false;
  for (let raw of rules) {
    raw = raw.trim(); if (!raw || raw.startsWith('#')) continue;
    const neg = raw.startsWith('!'); let pat = neg ? raw.slice(1) : raw;
    const anchored = pat.startsWith('/') || pat.slice(0, -1).includes('/'); pat = pat.replace(/^\//, '').replace(/\/$/, '');
    const re = new RegExp(`^${pat.split('*').map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*')}$`);
    const parts = file.split('/');
    let hit = false;
    if (anchored) { for (let k = 1; k <= parts.length; k++) if (re.test(parts.slice(0, k).join('/'))) hit = true; }
    else for (let k = 0; k < parts.length; k++) if (re.test(parts[k])) hit = true;   // a name matches at any depth
    if (hit) out = !neg;
  }
  return out;
}

(async () => {
  const server = spawn(process.execPath, [path.join(ROOT, 'tools/serve.mjs'), '--root', ROOT, '--port', String(PORT), '--host', '127.0.0.1'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 900));
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    // ----------------------------------------------------------------------------------------------------------------
    if (run('V')) {
      console.log('\n[V] the fastening hardware on every deployment');
      const rules = fs.readFileSync(path.join(ROOT, '.vercelignore'), 'utf8').split('\n');
      const files = execFileSync('git', ['-C', ROOT, 'ls-files', '--cached', '--others', '--exclude-standard']).toString().trim().split('\n');
      const app = files.filter((f) => /^(index\.html|present\.html|css\/|js\/|data\/|assets\/|vendor\/)/.test(f));
      const out = app.filter((f) => ignored(rules, f));
      const v08 = ['node_modules', 'tests', 'pipeline', 'tools', 'supabase', 'docs', '*.md', '!README.md', 'package.json', 'package-lock.json', '.gitignore'];
      const was = app.filter((f) => ignored(v08, f));
      check(out.length === 0 && app.includes('assets/models/tools/drill.glb') && was.includes('assets/models/tools/drill.glb') && ignored(rules, 'tests/v09.cjs') && ignored(rules, 'pipeline/convert_carbon.py') && !ignored(rules, 'README.md'),
        `Vercel: none of the ${app.length} files the app loads is left out by .vercelignore (in v0.8 its rule "tools" also removed ${was.join(', ')}: the drill and ratchet were missing there, so the bolts never appeared); tests, pipeline and tools stay out`);

      // a model that does not load: the panel and the stage text say so (never "Loading…" for ever, never "to be confirmed")
      const { page, errors } = await openPage(browser, { route: (p) => p.route('**/assets/models/tools/drill.glb', (r) => r.fulfill({ status: 404, body: 'not found' })) });
      const E = await page.evaluate(async () => {
        const a = app; document.getElementById('btn-install').click();
        for (let i = 0; i < 300 && !a.install.active; i++) await new Promise((r) => setTimeout(r, 50));
        await a.install.hardwareReady; await new Promise((r) => setTimeout(r, 200));
        a.install.go(2, { play: false }); await new Promise((r) => setTimeout(r, 200));
        const st = a.install.state();
        return { phase: st.hardware.status.phase, reason: st.hardware.status.reason || '', panel: document.getElementById('inst-hw').innerText, text: document.getElementById('inst-text').textContent };
      });
      check(E.phase === 'error' && /could not be loaded/.test(E.panel) && /drill\.glb|404/i.test(E.reason) && /Reload the page/.test(E.panel) && !/Loading the hardware/.test(E.panel) && /could not be loaded: reload the page/.test(E.text) && !/to be confirmed by AEROEX/.test(E.text),
        `a fastening model that does not load (drill 404) is reported in the hardware panel ("${E.panel.split('\n').slice(1, 3).join(' · ')}") and the stage text; nothing waits silently`);
      void errors; await page.close();

      // normal load: status from loading through the tool-access check to ready; the page stays responsive meanwhile
      const { page: p2, errors: e2 } = await openPage(browser);
      const H = await p2.evaluate(async () => {
        const a = app, t0 = performance.now(), phases = []; let maxGap = 0, maxLoad = 0, last = performance.now(), done = false, sawBolt = '', checkMs = 0;
        document.getElementById('btn-install').click();
        for (let i = 0; i < 300 && !a.install.active; i++) await new Promise((r) => setTimeout(r, 20));
        const shownAt = performance.now() - t0, stage = a.install.state().stage;
        a.install.hardwareReady.then(() => { done = true; });
        while (!done && performance.now() - t0 < 120000) {
          const ph0 = a.install.state().hardware.status.phase;
          await new Promise((r) => setTimeout(r, 15)); const n = performance.now();
          // the longest the page went without running a timer: during the tool-access check, and while models load
          if (ph0 === 'checking') { maxGap = Math.max(maxGap, n - last); checkMs += n - last; } else maxLoad = Math.max(maxLoad, n - last);
          last = n;
          const ph = a.install.state().hardware.status.phase; if (phases[phases.length - 1] !== ph) phases.push(ph);
          const t = document.getElementById('inst-hw').innerText; if (/Checking the tool access/.test(t) && /Bolt \d+ of \d+/.test(t)) sawBolt = t.match(/Bolt \d+ of \d+/)[0];
        }
        const st = a.install.state();
        return { shownAt: Math.round(shownAt), stage, readyAt: Math.round(performance.now() - t0), maxGap: Math.round(maxGap), maxLoad: Math.round(maxLoad), checkMs: Math.round(checkMs), phases, sawBolt, items: st.hardware.items.length, phase: st.hardware.status.phase };
      });
      check(H.stage === 4 && H.items === 10 && H.phase === 'ready' && H.phases.includes('checking') && H.sawBolt && H.maxGap < 700,
        `View Installation shows the installed set (${H.shownAt} ms) and prepares the fastening in the background: ${H.phases.join(' → ')} (panel "Checking the tool access… ${H.sawBolt}"), ready after ${(H.readyAt / 1000).toFixed(1)} s; during the ${(H.checkMs / 1000).toFixed(1)} s tool-access check the page never stalled longer than ${H.maxGap} ms (v0.8 ran the whole check in one block); longest stall while the models load and first draw: ${H.maxLoad} ms (software renderer)`);
      check(e2.length === 0, `no page errors ${e2.length ? JSON.stringify(e2.slice(0, 3)) : ''}`);
      await p2.close();
    }

    // ----------------------------------------------------------------------------------------------------------------
    if (run('C')) {
      console.log('\n[C] Carbon Filter Unit (M05SAF-0218-XB) on the HEPA filter');
      const { page, errors } = await openPage(browser);
      const C = await page.evaluate(async () => {
        const a = app, T = a.THREE, out = {};
        const clampVis = () => a.catalog.ASSETS.mf550.clampNodes.map((n) => a.product.slots.product.object.getObjectByName(n)).every((o) => o && o.visible);
        const clampHidden = () => a.catalog.ASSETS.mf550.clampNodes.map((n) => a.product.slots.product.object.getObjectByName(n)).every((o) => o && !o.visible);
        out.off = { slot: a.product.slots.carbon.object, clamp: clampVis() };
        for (const h of ['h95', 'h99']) {
          a.store.set({ carbon: true, hepa: h }); await a.product.ready;
          const u = a.product.slots.product.object, c = a.product.slots.carbon.object, hp = a.product.slots.hepa.object; u.updateMatrixWorld(true);
          const inv = new T.Matrix4().copy(u.matrixWorld).invert();
          const lb = (o) => new T.Box3().setFromObject(o).applyMatrix4(inv);
          const g = c.getObjectByName('gasket'), gb = lb(g), hb = lb(hp), cb = lb(c);
          // carbon triangles against the unit's (and the HEPA filter's) triangles, the carbon unit lifted 0.3 mm off its
          // seat so the gasket's contact face does not count; clamp parts hidden (not drawn) are left out
          const tris = (root, filter) => { const L = []; root.updateMatrixWorld(true); root.traverse((m) => { if (!m.isMesh || m.userData.selOverlay || !filter(m)) return; for (let x = m; x; x = x.parent) if (!x.visible) return; const pa = m.geometry.attributes.position, ix = m.geometry.index, n = ix ? ix.count : pa.count, M = new T.Matrix4().multiplyMatrices(inv, m.matrixWorld), v = new T.Vector3(); const arr = new Float32Array(n * 3); for (let i = 0; i < n; i++) { v.fromBufferAttribute(pa, ix ? ix.getX(i) : i).applyMatrix4(M); arr[i * 3] = v.x; arr[i * 3 + 1] = v.y; arr[i * 3 + 2] = v.z; } L.push(arr); }); return L; };
          const inC = (m) => { for (let x = m; x; x = x.parent) if (x === c) return true; return false; };
          const ct = tris(c, () => true).map((arr) => { for (let i = 1; i < arr.length; i += 3) arr[i] += 0.0003; return arr; });
          const box = cb.clone().expandByScalar(0.002);
          const ut = tris(u, (m) => !inC(m));
          // candidate unit triangles inside the carbon box, on a 2 cm grid
          const cell = 0.02, grid = new Map(), key = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
          let cand = 0;
          for (const arr of ut) for (let o = 0; o < arr.length; o += 9) {
            const mn = [Math.min(arr[o], arr[o + 3], arr[o + 6]), Math.min(arr[o + 1], arr[o + 4], arr[o + 7]), Math.min(arr[o + 2], arr[o + 5], arr[o + 8])];
            const mx = [Math.max(arr[o], arr[o + 3], arr[o + 6]), Math.max(arr[o + 1], arr[o + 4], arr[o + 7]), Math.max(arr[o + 2], arr[o + 5], arr[o + 8])];
            if (mx[0] < box.min.x || mn[0] > box.max.x || mx[1] < box.min.y || mn[1] > box.max.y || mx[2] < box.min.z || mn[2] > box.max.z) continue;
            cand++; const t = arr.slice(o, o + 9);
            for (let i = Math.floor(mn[0] / cell); i <= Math.floor(mx[0] / cell); i++) for (let j = Math.floor(mn[1] / cell); j <= Math.floor(mx[1] / cell); j++) for (let k = Math.floor(mn[2] / cell); k <= Math.floor(mx[2] / cell); k++) {
              const kk = `${i},${j},${k}`; if (!grid.has(kk)) grid.set(kk, []); grid.get(kk).push(t);
            }
          }
          // triangle-triangle intersection (Moller): segments of each triangle against the other
          const tri = (t) => [new T.Vector3(t[0], t[1], t[2]), new T.Vector3(t[3], t[4], t[5]), new T.Vector3(t[6], t[7], t[8])];
          const ray = new T.Ray(), hitP = new T.Vector3();
          const segHits = (p, q, A) => { const d = q.clone().sub(p), len = d.length(); if (len < 1e-9) return false; ray.set(p, d.divideScalar(len)); const r = ray.intersectTriangle(A[0], A[1], A[2], false, hitP); return !!r && hitP.distanceTo(p) <= len; };
          const triHit = (P, Q) => { for (let i = 0; i < 3; i++) { if (segHits(P[i], P[(i + 1) % 3], Q) || segHits(Q[i], Q[(i + 1) % 3], P)) return true; } return false; };
          let hits = 0, tested = 0;
          for (const arr of ct) for (let o = 0; o < arr.length && hits < 5; o += 9) {
            const t = arr.subarray(o, o + 9), P = tri(t), seen = new Set();
            const mn = [Math.min(t[0], t[3], t[6]), Math.min(t[1], t[4], t[7]), Math.min(t[2], t[5], t[8])], mx = [Math.max(t[0], t[3], t[6]), Math.max(t[1], t[4], t[7]), Math.max(t[2], t[5], t[8])];
            for (let i = Math.floor(mn[0] / cell); i <= Math.floor(mx[0] / cell); i++) for (let j = Math.floor(mn[1] / cell); j <= Math.floor(mx[1] / cell); j++) for (let k = Math.floor(mn[2] / cell); k <= Math.floor(mx[2] / cell); k++) {
              for (const q of grid.get(`${i},${j},${k}`) || []) { if (seen.has(q)) continue; seen.add(q); tested++; if (triHit(P, tri(q))) hits++; }
            }
          }
          out[h] = {
            slot: a.product.inspect().slots.carbon, inUnit: c.parent === u, clampHidden: clampHidden(),
            seatGapMm: (gb.min.y - hb.max.y) * 1000, cxMm: ((gb.min.x + gb.max.x) / 2 - (hb.min.x + hb.max.x) / 2) * 1000, czMm: ((gb.min.z + gb.max.z) / 2 - (hb.min.z + hb.max.z) / 2) * 1000,
            gasketMm: [(gb.max.x - gb.min.x) * 1000, (gb.max.z - gb.min.z) * 1000], hepaMm: [(hb.max.x - hb.min.x) * 1000, (hb.max.z - hb.min.z) * 1000],
            topMm: cb.max.y * 1000, hits, tested, cand,
            parts: ['housing', 'plenum', 'gasket', 'fasteners', 'canisters'].every((n) => c.getObjectByName(n)),
          };
        }
        // the label of a picked carbon part, and the HEPA hotspot lifting the carbon unit with the filter
        const c = a.product.slots.carbon.object; let mesh = null; c.traverse((m) => { if (!mesh && m.isMesh && m.parent.name === 'canisters') mesh = m; }); if (!mesh) c.traverse((m) => { if (!mesh && m.isMesh) mesh = m; });
        out.label = a.product.resolvePick(mesh);
        const y0 = c.position.y, h0 = a.product.slots.hepa.object.position.y;
        a.hotspots.setEnabled(true); a.hotspots.toggle('hepa');
        for (let i = 0; i < 80 && !(a.hotspots.state.hepa > 0.99); i++) await new Promise((r) => setTimeout(r, 100));
        out.lift = { carbon: c.position.y - y0, hepa: a.product.slots.hepa.object.position.y - h0 };
        a.hotspots.toggle('hepa'); for (let i = 0; i < 80 && !(a.hotspots.state.hepa < 0.01); i++) await new Promise((r) => setTimeout(r, 100));
        out.back = Math.abs(c.position.y - y0);
        a.hotspots.setEnabled(false);
        // carbon off again: removed, clamp back
        a.store.set({ carbon: false }); await a.product.ready;
        out.offAgain = { slot: a.product.slots.carbon.object, clamp: clampVis(), scene: (() => { let n = 0; a.viewer.scene.traverse((o) => { if (o.name === 'slot:carbon') n++; }); return n; })() };
        // filtration with carbon: a step of its own, the air through the four canisters
        a.store.set({ carbon: true, hepa: 'h95' }); await a.product.ready;
        await a.filtration.open('unit'); a.filtration.pause(); for (let i = 0; i < 300; i++) a.filtration.advance(1 / 30);
        const s = a.filtration.sim, q = s.unitNodes.find((x) => x.sec.type === 'quad');
        out.flt = { steps: a.filtration.state().steps.map((x) => x.id).join(), quad: q ? q.sec.cs.length : 0, tag: !!a.filtration.tags.items.get('flt:carbon'), stats: s.stats.caught };
        // tracers in the canisters stay inside the four circles
        const u = a.product.slots.product.object, inv = new T.Matrix4().copy(u.matrixWorld).invert(), P = s.parts.carbon, v = new T.Vector3(); let inside = 0, outside = 0;
        for (let i = 0; i < s.tr.length; i++) { const p = s.tr[i]; if (!p.alive) continue; const j = s.st.length + i; if (3 * j + 2 >= s.pos.length) break; v.set(s.pos[3 * j], s.pos[3 * j + 1], s.pos[3 * j + 2]).applyMatrix4(inv); if (v.y < P.min.y + 0.03 || v.y > P.max.y - 0.03) continue; const dx = v.x - q.c[0], dz = v.z - q.c[1]; (q.sec.cs.some(([x, z]) => Math.hypot(dx - x, dz - z) <= q.sec.r / 0.8 + 1e-4) ? inside++ : outside++); }
        out.flt.tracers = { inside, outside };
        a.filtration.close();
        return out;
      });
      check(C.off.slot === null && C.off.clamp, 'carbon "No": no carbon unit in the scene, the filter clamp with its bolts, nuts and knobs is drawn');
      for (const h of ['h95', 'h99']) {
        const x = C[h];
        check(x.slot === 'carbon-unit' && x.inUnit && x.parts && Math.abs(x.seatGapMm) < 0.1 && Math.abs(x.cxMm) < 0.1 && Math.abs(x.czMm) < 0.1 && Math.abs(x.gasketMm[0] - x.hepaMm[0]) < 1 && x.clampHidden,
          `HEPA ${h.slice(1)} % + carbon: the CAD model (tray, plate, gasket, 8 small parts, 4 canisters) with its HEPA housing gasket (${x.gasketMm.map((v) => v.toFixed(1)).join(' × ')} mm) on the filter's top face (${x.seatGapMm.toFixed(3)} mm), centred (${x.cxMm.toFixed(3)} / ${x.czMm.toFixed(3)} mm); top of the canisters ${(x.topMm).toFixed(0)} mm above the unit's CAD origin; filter clamp not drawn`);
        check(x.hits === 0 && x.tested > 0, `HEPA ${h.slice(1)} % + carbon: no carbon triangle intersects the unit or the HEPA filter (${x.tested} triangle pairs tested near ${x.cand} unit triangles; gasket contact face excluded by a 0.3 mm lift)`);
      }
      check(C.label && C.label.key === 'carbon' && C.label.title === 'Carbon Filter Unit', `a picked carbon part is named "${C.label && C.label.title}"`);
      check(C.lift.carbon > 0.25 && Math.abs(C.lift.carbon - C.lift.hepa) < 1e-6 && C.back < 1e-6, `the HEPA filter's + lifts the carbon unit with the filter (${(C.lift.carbon * 1000).toFixed(0)} mm) and puts both back`);
      check(C.offAgain.slot === null && C.offAgain.clamp && C.offAgain.scene === 0, 'carbon back to "No": the carbon unit is removed (none left in the scene) and the clamp is drawn again');
      check(/hepa,carbon,outlet/.test(C.flt.steps) && C.flt.quad === 4 && C.flt.tag && C.flt.tracers.outside === 0,
        `filtration with carbon: its own step after the HEPA filter (${C.flt.steps}), the air path through its 4 canisters (clean-air tracers in the canisters: ${C.flt.tracers.inside} inside the circles, ${C.flt.tracers.outside} outside), labelled; no capture claimed for it`);
      check(errors.length === 0, `no page errors ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ''}`);

      // the drill never meets the carbon unit (unit bolts, all six bases, carbon on with the 8 in filter)
      console.log('    (tool against the carbon unit, six bases)');
      await page.evaluate(async () => { const a = app; a.store.set({ carbon: true, hepa: 'h99' }); await a.product.ready; a.expanded.set(true, { animate: false }); await a.install.enter(); await a.install.hardwareReady; });
      const K = [];
      for (const m of BASES) {
        K.push(await page.evaluate(async (m) => {
          const a = app, T = a.THREE, I = a.install, Fm = await import('/js/install/Fastening.js');
          a.store.set({ mounting: m }); await a.product.ready; await I.relayout(); await I.hardwareReady;
          const s = I.hw.seq(3); if (!s) return { m, error: 'no unit sequence' };
          const c = a.product.slots.carbon.object; let hits = 0, samples = 0;
          I.pause(false); I.stage = 3; I.autoCamera = false; const t0 = I.hw.start(3);
          for (let t = 0; t <= s.duration; t += 0.1) {
            I.t = t0 + t; I.apply({ camera: false });
            for (const tool of Object.values(s.tools)) {
              if (!tool.g.visible) continue; samples++;
              const x = s.ops.find((o) => o.tool === tool.id && t >= o.tTravel && t < o.tDone + 0.6) || s.ops.find((o) => o.tool === tool.id);
              const tris = Fm.trianglesNear([c], new T.Vector3().setFromMatrixPosition(tool.g.matrixWorld), 1.2);
              tool.g.updateMatrixWorld(true);
              const M = new T.Matrix4().multiplyMatrices(tool.g.matrixWorld, new T.Matrix4());
              hits += Fm.toolHits(I.hw.kit.slicesFor(tool.id, x.drive.af), M, tris, { any: true });
            }
          }
          return { m, hits, samples, carbon: !!c };
        }, m));
      }
      check(K.every((k) => k.carbon && k.hits === 0 && k.samples > 50), `with the carbon unit on, the drill never touches it while the 8 unit bolts are driven on any base (${K.map((k) => `${k.m} ${k.samples} poses`).join(', ')})`);
      await page.close();
    }

    // ----------------------------------------------------------------------------------------------------------------
    if (run('R')) {
      console.log('\n[R] the installation restarts on every base change');
      const { page, errors } = await openPage(browser, { viewport: { width: 1600, height: 900 } });
      await page.evaluate(async () => { const a = app; document.getElementById('btn-install').click(); for (let i = 0; i < 300 && !a.install.active; i++) await new Promise((r) => setTimeout(r, 50)); await a.install.hardwareReady; });
      const R = [];
      for (const m of [...BASES.slice(1), 'standard', 'side-mount']) {          // all six, then back to earlier ones
        R.push(await page.evaluate(async (m) => {
          const a = app, I = a.install, prev = a.store.view.selection.mounting;
          // somewhere in the middle of the previous base's installation: stage 4, unit bolts half driven, playing
          I.go(3, { play: false }); I.t = I.hw.start(3) + (I.hw.durationOf(3) || 2) / 2; I.apply(); I.resume(); await new Promise((r) => setTimeout(r, 120));
          const before = { stage: I.state().stage, playing: I.state().playing, hw: (() => { let n = 0; a.viewer.scene.traverse((o) => { if (o.name && o.name.startsWith('hardware:')) { let v = true; for (let x = o; x; x = x.parent) if (!x.visible) v = false; if (v) n++; } }); return n; })() };
          const r0 = I.restarts || 0, imp0 = a.product.impeller.angle;
          a.stage.auto = true; document.querySelector(`#mount-top [data-mounting="${m}"]`).click(); a.stage.auto = false;
          for (let i = 0; i < 200 && (I.restarts || 0) === r0; i++) await new Promise((r) => setTimeout(r, 25));
          const st = I.state();
          const b = a.product.slots.base.object, u = a.product.slots.product.object;
          const shown = (o) => { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; };   // drawn: it and all its parents visible
          // (switching back to a base already checked, its hardware is ready at once: it must belong to the new base and be hidden at stage 1)
          const hwOld = [], hwShown = [], toolsShown = [];
          a.viewer.scene.traverse((o) => { if (!o.name) return; if (o.name.startsWith('hardware:')) { if (!b.getObjectByName(o.name)) hwOld.push(o.name); if (shown(o)) hwShown.push(o.name); } if (/^tool:[a-z]+:[a-z]+$/.test(o.name) && shown(o)) toolsShown.push(o.name); });
          const at = { stage: st.stage, t: st.t, playing: st.playing, sequence: st.sequence, progress: st.progress, phase: st.hardware.status.phase, hwObjects: hwOld.length + hwShown.length, tools: toolsShown.length, base: b.visible, unit: u.visible, mounting: st.mounting.id, flt: a.filtration.active };
          // the camera settles on the machine alone, isometric (a 0.65 s move; the software renderer can stall while the new base loads)
          const want = I.isoPose(false), v = a.viewer;
          for (let i = 0; i < 120 && v.camera.position.distanceTo(want.position) > 0.005; i++) await new Promise((r) => setTimeout(r, 50));
          const cam = { err: v.camera.position.distanceTo(want.position), tErr: v.controls.target.distanceTo(want.target), dir: v.camera.position.clone().sub(v.controls.target).normalize().toArray() };
          await I.hardwareReady; await new Promise((r) => setTimeout(r, 100));
          const st2 = I.state(); const hd = st2.hardware.data;
          const stray = []; a.viewer.scene.traverse((o) => { if (o.name && o.name.startsWith('hardware:') && !b.getObjectByName(o.name)) stray.push(o.name); });
          return { m, prev, before, at, cam, ready: { phase: st2.hardware.status.phase, items: st2.hardware.items.length, title: hd && hd.title, stage: st2.stage, t: st2.t, stray: stray.length },
            impKept: a.product.impeller.angle !== 0 && a.product.impeller.angle !== imp0 ? true : a.product.impeller.angle !== 0 };
        }, m));
      }
      for (const r of R) {
        const ok = r.before.stage === 3 && r.before.playing && r.at.stage === 0 && r.at.t === 0 && !r.at.playing && !r.at.sequence && r.at.progress === 0 && r.at.hwObjects === 0 && r.at.tools === 0 && !r.at.base && !r.at.unit && r.at.mounting === r.m
          && r.cam.err < 0.005 && r.cam.tErr < 0.005 && r.ready.phase === 'ready' && r.ready.items > 0 && r.ready.stage === 0 && r.ready.t === 0 && r.ready.stray === 0;
        check(ok, `${r.prev} → ${r.m}: from stage 4 playing (bolts half driven, ${r.before.hw} hardware parts shown) back to stage 1 at 0 s, paused, progress 0, no hardware or tool of the previous base left, machine alone in the isometric view (${(r.cam.err * 1000).toFixed(1)} mm), then "${r.ready.title}" ready (${r.ready.items} rows)${ok ? '' : ' ' + JSON.stringify(r)}`);
      }
      // a filter change keeps the stage (same unit); a base change while the unit is at work in the filtration
      const F = await page.evaluate(async () => {
        const a = app, I = a.install;
        I.go(2, { play: false }); await new Promise((r) => setTimeout(r, 300)); const s0 = I.state().stage, r0 = I.restarts;
        a.store.set({ hepa: 'h99' }); await a.product.ready; await new Promise((r) => setTimeout(r, 300));
        const hepaKeep = { stage: I.state().stage, restarts: I.restarts === r0, was: s0 };
        a.store.set({ hepa: 'h95' }); await a.product.ready;
        await a.filtration.open('machine');
        a.stage.auto = true; document.querySelector('#mount-top [data-mounting="pedestal"]').click(); a.stage.auto = false;
        for (let i = 0; i < 200 && a.install.state().mounting.id !== 'pedestal'; i++) await new Promise((r) => setTimeout(r, 25));
        await a.product.ready; await new Promise((r) => setTimeout(r, 400));
        const held = { stage: I.state().stage, flt: a.filtration.active, base: a.product.slots.base.object.visible, unit: a.product.slots.product.object.visible, pending: I.pendingRestart };
        a.filtration.close(); await new Promise((r) => setTimeout(r, 300));
        const after = { stage: I.state().stage, t: I.state().t, active: I.active, pending: I.pendingRestart };
        // a base picked and the filtration closed at once, before the new base has loaded: nothing of the filtration
        // (X-ray materials, labels) comes back afterwards (in v0.8 a late update could re-apply them)
        await a.filtration.open('machine');
        a.stage.auto = true; document.querySelector('#mount-top [data-mounting="floor-stand"]').click(); a.stage.auto = false;
        a.filtration.close();
        await a.product.ready; await new Promise((r) => setTimeout(r, 2500));
        let see = 0; a.product.slots.product.object.traverse((m) => { if (m.isMesh && m.material.transparent && m.material.opacity < 0.5) see++; });
        const late = { tags: [...a.tags.items.keys()].filter((k) => k.startsWith('flt:')).length, see, active: a.filtration.active, sim: a.filtration.sim.running };
        return { hepaKeep, held, after, late };
      });
      check(F.hepaKeep.stage === F.hepaKeep.was && F.hepaKeep.restarts, `a HEPA change keeps the installation where it is (stage ${F.hepaKeep.stage + 1}): only a base change restarts it`);
      check(F.held.flt && F.held.stage === 4 && F.held.base && F.held.unit && F.held.pending && F.after.active && F.after.stage === 0 && F.after.t === 0 && !F.after.pending,
        'a base picked while the unit is shown at work (filtration over the open installation): the unit stays installed for the filtration; closing it shows the installation restarted at stage 1');
      check(F.late.tags === 0 && F.late.see === 0 && !F.late.active && !F.late.sim, `a base picked and the filtration closed at once (before the base loads): no filtration label, X-ray material or particle comes back afterwards (${F.late.tags} labels, ${F.late.see} see-through parts)`);
      check(errors.length === 0, `no page errors ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ''}`);
      await page.close();
    }

    // ----------------------------------------------------------------------------------------------------------------
    if (run('I')) {
      console.log('\n[I] the impeller turns');
      const { page, errors } = await openPage(browser);
      const I = await page.evaluate(async () => {
        const a = app, T = a.THREE, P = a.product, I = P.impeller, u = P.slots.product.object, R = a.catalog.ASSETS.mf550.impeller;
        const world = (n) => { const o = u.getObjectByName(n); o.updateMatrixWorld(true); return o.matrixWorld.clone(); };
        // a vertex of a blade, the motor, the bellmouth and an unrelated part before and after a quarter turn
        const vtx = (n) => { let m = null; u.getObjectByName(n).traverse((x) => { if (!m && x.isMesh) m = x; }); m.updateMatrixWorld(true); return new T.Vector3().fromBufferAttribute(m.geometry.attributes.position, 0).applyMatrix4(m.matrixWorld); };
        const inv = new T.Matrix4().copy(u.matrixWorld).invert();
        const still = ['n201', 'n202', 'n2', 'n29', 'n66', 'n157'].map((n) => [n, world(n)]);
        const b0 = vtx('n193').applyMatrix4(inv), sh0 = vtx('n199').applyMatrix4(inv);
        P.impellerOn = false; P.setImpellerAngle(0); const z0 = vtx('n193').applyMatrix4(inv);
        P.setImpellerAngle(Math.PI / 2); const z1 = vtx('n193').applyMatrix4(inv);
        const c = new T.Vector3(...I.centre), r0 = Math.hypot(z0.x - c.x, z0.z - c.z), r1 = Math.hypot(z1.x - c.x, z1.z - c.z);
        const ang = Math.atan2(z1.z - c.z, z1.x - c.x) - Math.atan2(z0.z - c.z, z0.x - c.x);
        const turned = ((ang + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
        const stillOk = still.every(([n, M]) => world(n).equals(M));
        P.impellerOn = true;
        // it keeps turning on its own (real time), the scene drawn only when the inside can be seen
        const a0 = I.angle, f0 = a.viewer.frames; let acc = 0, last = I.angle;
        const t0 = performance.now(); while (performance.now() - t0 < 1500) { await new Promise((r) => setTimeout(r, 30)); let d = I.angle - last; if (d < -Math.PI) d += 2 * Math.PI; acc += d; last = I.angle; }
        const closedFrames = a.viewer.frames - f0;
        document.getElementById('btn-filter-view').click(); const f1 = a.viewer.frames; await new Promise((r) => setTimeout(r, 2500)); const openFrames = a.viewer.frames - f1, exposed = P.impellerExposed(), wants = P.tickImpeller(0.016); document.getElementById('btn-filter-view').click();
        // one animation for the scene, still one after base changes, the installation and the filtration
        for (const m of ['pedestal', 'side-mount', 'standard']) { a.store.set({ mounting: m }); await a.product.ready; }
        document.getElementById('btn-install').click(); for (let i = 0; i < 300 && !a.install.active; i++) await new Promise((r) => setTimeout(r, 50));
        const inInstall = I.angle; await new Promise((r) => setTimeout(r, 600)); const inInstall2 = I.angle;
        await a.install.hardwareReady; document.getElementById('btn-install').click();
        await a.filtration.open('unit'); a.filtration.close();
        return { sense: I.sense, curve: I.bladeCurve, centre: I.centre, rotor: I.rotor.map((o) => o.name).join(), pivotIn: I.pivot.parent.name,
          r0, r1, dy: Math.abs(z1.y - z0.y), turned, stillOk, moved: b0.distanceTo(sh0) > 0, acc, closedFrames, openFrames, animators: a.viewer.animators.size, sameObj: a.product.impeller === I,
          inInstall: inInstall !== inInstall2, rps: P.impellerRps, exposed, wants };
      });
      check(I.rotor === 'n191,n192,n193,n194,n195,n196,n197,n198,n199,n200' && I.pivotIn === 'n190' && Math.abs(I.centre[0] + 0.1766) < 0.002 && Math.abs(I.centre[2]) < 0.002,
        `the turning parts are the impeller's 8 blades, shroud and back plate (CAD names), on one pivot in the Impeller assembly; axis: the unit's vertical through the back plate's centre (${(I.centre[0] * 1000).toFixed(1)}, ${(I.centre[2] * 1000).toFixed(1)} mm in the CAD frame)`);
      check(Math.abs(I.r0 - I.r1) < 1e-5 && I.dy < 1e-5 && Math.abs(Math.abs(I.turned) - Math.PI / 2) < 1e-4 && I.stillOk,
        `a quarter turn moves a blade point ${(Math.abs(I.turned) * 180 / Math.PI).toFixed(2)}° round the axis at the same radius and height; the drive motor, the inlet bellmouth, the body, the filter drawers and the door do not move`);
      check(I.acc > 0.5 && I.inInstall, `it turns on its own (${(I.acc / (2 * Math.PI)).toFixed(2)} turns in 1.5 s on the software renderer, display speed ${I.rps} turn/s; sense from the blade curve: tips ${I.curve > 0 ? 'ahead in +θ' : 'behind'}), also while the installation is shown`);
      check(I.closedFrames === 0 && I.openFrames >= 2 && I.exposed && I.wants, `frames are drawn for it only while the inside can be seen (${I.closedFrames} frames in 1.5 s with the unit closed; with the filter view on it asks for every frame: ${I.openFrames} drawn in 2.5 s on the software renderer)`);
      check(I.animators === 1 && I.sameObj, 'one impeller animation for the scene: still one after three base changes, the installation and the filtration (no duplicate loops)');
      check(errors.length === 0, `no page errors ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ''}`);
      await page.close();
    }

    // ----------------------------------------------------------------------------------------------------------------
    if (run('F')) {
      console.log('\n[F] View Installation: machine, base and unit centred in an isometric view');
      const { page, errors } = await openPage(browser, { viewport: { width: 1600, height: 900 }, hash: '#/configure/MF550-STD-H99-C1' });
      const out = [];
      for (const m of BASES) {
        out.push(await page.evaluate(async (m) => {
          const a = app, T = a.THREE, I = a.install, v = a.viewer;
          if (I.active) { document.getElementById('btn-install').click(); for (let i = 0; i < 100 && I.active; i++) await new Promise((r) => setTimeout(r, 30)); }
          a.expanded.set(false, { animate: false }); a.store.set({ mounting: m }); await a.product.ready;
          v.resetCamera(false); await new Promise((r) => setTimeout(r, 100));
          const p0 = v.camera.position.clone();
          const moves = [], mt = v.moveTo.bind(v); v.moveTo = (p, anim) => { moves.push(anim !== false); return mt(p, anim); };   // smooth = an animated move
          document.getElementById('btn-install').click();
          for (let i = 0; i < 300 && !I.active; i++) await new Promise((r) => setTimeout(r, 10));
          const path = []; const t0 = performance.now(); while (performance.now() - t0 < 1100) { path.push(v.camera.position.clone()); await new Promise((r) => setTimeout(r, 40)); }
          const st = I.state(), want = I.isoPose(true);
          const dir = v.camera.position.clone().sub(v.controls.target).normalize();
          const side = Math.sign(dir.x) || 1, iso = new T.Vector3(side, 1, 1).normalize();
          const vbox = (o) => { const bx = new T.Box3(); o.updateMatrixWorld(true); o.traverse((m) => { if (!m.isMesh || m.userData.selOverlay || m.userData.hardware || m.userData.tool) return; for (let x = m; x; x = x.parent) if (!x.visible) return; if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); bx.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld)); }); return bx; };
          const mb = vbox(I.machine), mc = mb.getCenter(new T.Vector3());   // the machine as drawn (its other mountings' variant parts are hidden)
          // every corner of the combined box (machine + base + unit with its filters) and of each object in the view
          v.camera.updateMatrixWorld(); const ndc = []; const corners = (b) => { for (let i = 0; i < 8; i++) { const p = new T.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).project(v.camera); ndc.push(Math.max(Math.abs(p.x), Math.abs(p.y))); } };
          corners(want.box);
          const objs = [I.machine, a.product.slots.base.object, a.product.slots.product.object];
          const all = objs.every((o) => o && o.visible) && !!a.product.slots.carbon.object;
          // intermediate camera positions: a smooth move, not a jump
          const mids = path.filter((p) => p.distanceTo(p0) > 0.05 && p.distanceTo(v.camera.position) > 0.05).length;
          const ctrl = v.controls.enabled !== false && v.controls.enableRotate !== false && v.controls.enableZoom !== false;
          v.moveTo = mt;
          return { m, stage: st.stage, expanded: a.expanded.active, iso: dir.dot(iso), err: v.camera.position.distanceTo(want.position), centred: Math.hypot(v.controls.target.x - mc.x, v.controls.target.z - mc.z), maxNdc: Math.max(...ndc), all, mids, animated: moves.length > 0 && moves.every(Boolean), ctrl };
        }, m));
      }
      for (const r of out) {
        const ok = r.stage === 4 && r.expanded && r.iso > 0.9999 && r.err < 0.005 && r.centred < 0.001 && r.maxNdc <= 1 && r.maxNdc > 0.8 && r.all && r.animated && r.ctrl;
        check(ok, `${r.m}: View Installation opens the large view on the complete installation (machine, base, unit with HEPA and carbon), isometric (direction ${r.iso.toFixed(5)}), the machine centred across the view (${(r.centred * 1000).toFixed(2)} mm), the combined box filling ${(r.maxNdc * 100).toFixed(0)} % of the half-view without clipping, reached by an animated 0.65 s move (${r.mids} frames in between on the software renderer); orbit and zoom stay on${ok ? '' : ' ' + JSON.stringify(r)}`);
      }
      check(errors.length === 0, `no page errors ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ''}`);
      await page.close();
    }
  } finally {
    await browser.close();
    server.kill();
  }
  console.log(failures ? `\n${failures} check(s) failed, ${passed} passed` : `\nAll ${passed} checks passed`);
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
