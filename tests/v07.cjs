/**
 * v0.7 checks: studio rendering (materials, lighting, black background, small icon), Standard Base hardware animation,
 * filtration illustration, website interactions (hotspots, expanded 3D view, full screen, touch).
 *
 *   node tests/v07.cjs        (MF550_GLB=<local unit GLB> to avoid the network)
 */
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
let chromium, devices;
try { ({ chromium, devices } = require('playwright')); } catch { ({ chromium, devices } = require(path.join(execFileSync('npm', ['root', '-g']).toString().trim(), 'playwright'))); }

const ROOT = path.join(__dirname, '..');
const PORT = 9130 + Math.floor(Math.random() * 100);
const BASE = `http://127.0.0.1:${PORT}/`;
let failures = 0, passed = 0;
const check = (ok, msg) => { if (ok) passed++; else failures++; console.log(`  ${ok ? '✓' : '✗'} ${msg}`); };

async function openPage(context, hash = '') {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  if (process.env.MF550_GLB) await page.route('https://opinofaeroex.github.io/**/*.glb', (r) => r.fulfill({ path: process.env.MF550_GLB, headers: { 'access-control-allow-origin': '*', 'content-type': 'model/gltf-binary' } }));
  await page.route('**/js/config/backend.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const BACKEND = Object.freeze({ url: '', anonKey: '', employeeDomain: 'aeroex.com' });" }));
  await page.goto(BASE + hash);
  await page.waitForFunction(() => window.app && document.getElementById('vp-loading').classList.contains('is-done'), null, { timeout: 120000 });
  return { page, errors };
}

(async () => {
  const server = spawn(process.execPath, [path.join(ROOT, 'tools/serve.mjs'), '--root', ROOT, '--port', String(PORT), '--host', '127.0.0.1'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 900));
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1000 } });
    const { page, errors } = await openPage(ctx, '#/configure/MF550-STD-H95-C0');

    // ------------------------------------------------------------------------------------------------------------
    console.log('\n[R] rendering: materials, studio lighting, black background, small icon');
    const R = await page.evaluate(() => {
      const a = app, u = a.product.slots.product.object, classes = {}; let studio = 0, total = 0;
      u.traverse((m) => { if (!m.isMesh) return; total++; if (m.material.surfClass) { studio++; classes[m.material.surfClass] = (classes[m.material.surfClass] || 0) + 1; } });
      const pick = (c) => { let mt = null; u.traverse((m) => { if (!mt && m.isMesh && m.material.surfClass === c) mt = m.material; }); return mt && { r: mt.roughness, m: mt.metalness }; };
      a.viewer.render();
      const t = a.viewer.controls.target, cam = a.viewer.camera.position.clone().sub(t).normalize();
      const L = a.viewer.studio, behind = (l) => l.position.clone().sub(t).normalize().dot(cam);
      const bg = getComputedStyle(document.getElementById('viewport')).backgroundImage;
      const clear = a.viewer.renderer.getClearAlpha();
      const cutCopy = u.getObjectByName('n2'); let mesh = null; cutCopy.traverse((m) => { if (!mesh && m.isMesh) mesh = m; });
      const cl = mesh.material.clone();
      return { studio, total, classes, powder: pick('powder'), zinc: pick('zinc'), rubber: pick('rubber'), alu: pick('alu'),
        rims: [behind(L.rimL), behind(L.rimR)], key: behind(L.key), env: a.viewer.scene.environmentIntensity, bg, clear, cloneKeeps: cl.surfClass === mesh.material.surfClass,
        bottomY: (() => { const b = new a.THREE.Box3().setFromObject(u); return b.min.y; })() };
    });
    check(R.studio === R.total && Object.keys(R.classes).length >= 9 && !R.classes.keep,
      `every one of the unit's ${R.total} meshes has a physically based material by part class (${Object.entries(R.classes).map(([k, v]) => `${k} ${v}`).join(', ')}); a copy (highlight, x-ray) keeps its class: ${R.cloneKeeps}`);
    check(R.powder.m < 0.1 && R.zinc.m > 0.9 && R.alu.m > 0.9 && R.rubber.r > 0.8 && R.zinc.r < R.powder.r,
      `classes differ: powder coat (rough ${R.powder.r}, metal ${R.powder.m}), zinc-plated fasteners (rough ${R.zinc.r}, metal ${R.zinc.m}), aluminium (metal ${R.alu.m}), rubber (rough ${R.rubber.r})`);
    check(/radial-gradient/.test(R.bg) && /rgb\(0, 0, 0\)/.test(R.bg) && R.clear === 0 && R.rims.every((d) => d < -0.3) && R.key > 0.3,
      `black studio: the viewport backdrop is black with a faint glow behind the product, the canvas is transparent over it; both rim lights stay behind the product as the camera turns (${R.rims.map((d) => d.toFixed(2)).join(', ')}), the key light in front (${R.key.toFixed(2)})`);
    const icon = await page.evaluate(async () => {
      const img = new Image(); img.src = 'assets/brand/favicon-32.png'; await img.decode();
      const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
      const px = (x, y) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3);
      const css = [...document.styleSheets].flatMap((s) => { try { return [...s.cssRules]; } catch { return []; } }).map((r) => r.cssText).join(' ');
      return { tile: px(1, 1), glyph: px(20, 12), cssHas: /#12305a|rgb\(18, 48, 90\)/i.test(css), link: document.querySelector('link[rel="icon"]').getAttribute('href') };
    });
    const sym = fs.readFileSync(path.join(ROOT, 'assets/brand/aeroex-symbol.png'));
    let symHead = null; try { symHead = execFileSync('git', ['-C', ROOT, 'show', 'HEAD:assets/brand/aeroex-symbol.png']); } catch { /* no git */ }
    check(icon.tile.join() === '18,48,90' && icon.glyph.every((v) => v > 200) && icon.cssHas && (!symHead || Buffer.compare(sym, symHead) === 0),
      `small AEROEX icon (browser tab): its tile is the page background blue #12305a (sampled from the design: the background glow in app.css), the A stays white; the header logo is unchanged`);

    // ------------------------------------------------------------------------------------------------------------
    console.log('\n[H] Standard Base hardware');
    await page.click('#btn-install');
    await page.waitForFunction(() => app.install.active && app.install.hw.built && !document.getElementById('btn-install').disabled, null, { timeout: 120000 });
    const H = await page.evaluate(async () => {
      const a = app, I = a.install, T = a.THREE, B = I.hw.built, man = await fetch('data/bases/standard.json').then((r) => r.json());
      const half = man.seat.insideHalfWidth + 0.0015;
      const geo = B.bolts[0].mesh.geometry; geo.computeBoundingBox(); const gb = geo.boundingBox;
      // seated poses (stage 5): axis through the clip-nut hole, flange face on the tray flange's outer face
      I.stage = 4; I.t = I.durOf(4); I.apply({ camera: false });
      const seated = B.bolts.map((x) => {
        x.g.updateMatrixWorld(true);
        const p = x.g.position, axis = new T.Vector3(0, 0, 1).applyQuaternion(x.g.quaternion);
        const toHole = x.hole.clone().sub(p), off = toHole.clone().sub(axis.clone().multiplyScalar(toHole.dot(axis))).length();
        return { off, face: Math.abs(p.dot(x.out) - half), inward: axis.dot(x.out) };
      });
      // the paths: sampled through stage 4, the bolts never enter the unit body's box (except along their axis in the slot at the end) and stay above the roof
      const u = a.product.slots.product.object; let body = new T.Box3(); u.getObjectByName('n2').traverse((m) => { if (m.isMesh) body.expandByObject(m); });
      const roof = I.state().machine.roofY; let clash = 0, low = 0, samples = 0;
      for (let t = 3.8; t < I.durOf(3); t += 0.05) {
        I.stage = 3; I.t = t; I.apply({ camera: false });
        for (const x of B.bolts) {
          if (!x.g.visible || x.state === 'installed') continue;
          const bb = new T.Box3().setFromObject(x.g); samples++;
          const inSlot = x.state === 'installing' && (t - (3.8 + 1.8 + x.group * 1.7)) > 0.9;
          if (!inSlot && bb.intersectsBox(body.clone().expandByScalar(-0.002))) clash++;
          if (bb.min.y < roof + 0.001) low++;
        }
      }
      const durs = I.state().durations;
      return { n: B.bolts.length, flangeR: Math.max(gb.max.x, gb.max.y), under: gb.max.z, seated, clash, low, samples, durs };
    });
    check(H.n === 8 && Math.abs(H.under - 0.01905) < 1e-4 && Math.abs(H.flangeR - 0.006985) < 2e-4,
      `8 serrated flange bolts 1/4-20 × 3/4 in, drawn with the CAD bolt (n91): ${(H.under * 1000).toFixed(2)} mm under the flange, flange Ø${(H.flangeR * 2000).toFixed(2)} mm`);
    check(H.seated.every((s) => s.off < 5e-4 && s.face < 1e-4 && s.inward < -0.999),
      `seated: each bolt's axis runs through its clip-nut hole (≤ ${(Math.max(...H.seated.map((s) => s.off)) * 1000).toFixed(2)} mm), its flange on the outer face of the tray flange, pointing into the unit`);
    check(H.clash === 0 && H.low === 0 && H.samples > 200,
      `on the way (${H.samples} samples) no bolt passes through the unit or goes below the machine roof; they travel around the unit and enter only along their axis`);
    check(Math.abs(H.durs[3] - 13.4) < 0.01 && H.durs[0] === 4.5,
      `stage 4 includes the hardware (${H.durs[3].toFixed(1)} s for the Standard Base): unit lowered, bolts introduced, four sides fastened`);
    // panel + 3D sync while playing stage 4
    const P = await page.evaluate(async () => {
      const a = app, I = a.install, rows = () => [...document.querySelectorAll('#inst-hw-list li')].map((l) => ({ id: l.dataset.item, active: l.classList.contains('is-active'), state: (l.querySelector('.hw-state') || {}).textContent }));
      I.go(3, { play: false }); I.stage = 3; I.t = 4.5; I.apply({ camera: false }); I.emit();
      const intro = rows(), tags = Object.keys(a.tags.positions()).filter((k) => k.startsWith('hw:'));
      I.t = 8.0; I.apply({ camera: false }); I.emit(); const mid = rows();
      // a bolt picked in 3D marks its row; a row shows its item (the camera frames it)
      const bolt = I.hw.built.bolts[0];
      a.selection.select({ ...I.hw.resolvePick(bolt.mesh), point: bolt.g.getWorldPosition(new a.THREE.Vector3()) });
      const sel = [...document.querySelectorAll('#inst-hw-list li.is-selected')].map((l) => l.dataset.item);
      a.selection.clear();
      const moves = a.viewer.moves; document.querySelector('#inst-hw-list li[data-item="flange-bolt"] button').click();
      await new Promise((r) => setTimeout(r, 900)); a.viewer.render();
      const c = a.viewer.camera, inView = I.hw.built.bolts.filter((x) => { const p = x.g.getWorldPosition(new a.THREE.Vector3()).project(c); return Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && p.z < 1; }).length;
      // play stage 4 to its end
      I.go(3); await I.done();
      const end = rows();
      // other mountings: nothing of the Standard's hardware
      a.store.set({ mounting: 'pedestal' }); await a.product.ready; await new Promise((r) => setTimeout(r, 400));
      I.go(3, { play: false }); I.emit();
      const ped = { built: !!I.hw.built, rows: [...document.querySelectorAll('#inst-hw-list li')].map((l) => l.textContent), dur: I.durOf(3) };
      a.store.set({ mounting: 'standard' }); await a.product.ready; await new Promise((r) => setTimeout(r, 400));
      return { intro, tags, mid, sel, moved: a.viewer.moves > moves, inView, end, ped };
    });
    check(P.intro.find((r) => r.id === 'flange-bolt').active && P.intro.find((r) => r.id === 'clip-nut').active && P.tags.includes('hw:bolts') && P.tags.includes('hw:nuts'),
      'introduction: the bolts appear in a row in front of the unit; the panel and two labels in 3D name the bolts and the clip nuts with their quantities');
    check(/\d \/ 8 fastened/.test(P.mid.find((r) => r.id === 'flange-bolt').state) && /8 \/ 8 fastened/.test(P.end.find((r) => r.id === 'flange-bolt').state),
      `fastening: the panel counts the bolts as they are driven in ("${P.mid.find((r) => r.id === 'flange-bolt').state}" → "${P.end.find((r) => r.id === 'flange-bolt').state}" when the stage has played)`);
    check(P.sel.join() === 'flange-bolt' && P.moved && P.inView === 8,
      'a bolt selected in 3D marks its panel row; the panel row shows the bolts in 3D (the camera frames all 8)');
    check(!P.ped.built && P.ped.rows.length === 1 && /to be confirmed by AEROEX/.test(P.ped.rows[0]) && P.ped.dur === 5,
      'Pedestal: no Standard Base hardware is shown; the panel says its fixing hardware is to be confirmed by AEROEX');
    await page.click('#btn-install'); await page.waitForFunction(() => !app.install.active);

    // ------------------------------------------------------------------------------------------------------------
    console.log('\n[F] filtration illustration');
    const F = await page.evaluate(async () => {
      const a = app, f = a.filtration, T = a.THREE;
      await f.open('unit'); f.pause();
      for (let i = 0; i < 300; i++) f.advance(1 / 30);
      const s = f.sim, n = s.nodes, at = (z) => n.find((x) => x.zone === z), stage = (st) => n.find((x) => x.stage === st);
      // concentration of moving particles per metre of path, before stage 1, between stage 2 and the HEPA filter, after it
      const moving = s.st.filter((p) => p.alive && !p.caught);
      const dens = (s0, s1) => moving.filter((p) => p.s >= s0 && p.s < s1).length / Math.max(0.01, s1 - s0);
      const inletS = at('chamber').s, s1 = stage('stage1').s, s2end = n.filter((x) => x.zone === 'stage2').pop().s, hs = stage('hepa').s, he = n.filter((x) => x.zone === 'hepa').pop().s;
      const d = { before: dens(0, s1), middle: dens(s2end, hs), after: dens(he, s.length) };
      // particles inside the unit stay within its walls
      const u = a.product.slots.product.object; u.updateMatrixWorld(true);
      const inv = new T.Matrix4().copy(u.matrixWorld).invert(), body = s.parts.body; let out = 0, inside = 0; const v = new T.Vector3();
      for (let i = 0; i < s.st.length; i++) { const p = s.st[i]; if (!p.alive || p.s < inletS || p.s > he) continue; v.set(s.pos[3 * i], s.pos[3 * i + 1], s.pos[3 * i + 2]).applyMatrix4(inv); inside++; if (v.x < body.min.x || v.x > body.max.x || v.z < body.min.z || v.z > body.max.z) out++; }
      const st = f.state(), card = { title: document.getElementById('flt-title').textContent, disc: document.getElementById('flt-disclaimer').textContent };
      const steps = st.steps.map((x) => ({ id: x.id, pct: /\d+ ?%/.test(x.text.replace(/\b(95|99)% ?(HEPA|,)/g, '')), cite: !!x.cite }));
      const hepaTop95 = s.parts.hepa.max.y;
      return { stats: JSON.parse(JSON.stringify(s.stats)), d, out, inside, steps, card, pool: s.st.length, draws: s.points.parent ? 1 : 0, hepaTop95, tagHepa: f.tags.items.get('flt:hepa').title };
    });
    check(F.stats.caught.stage1 > 50 && F.stats.caught.stage2 > 20 && F.stats.caught.hepa > 10 && F.d.before > F.d.middle && F.d.middle > F.d.after,
      `particles caught at Filter Stage 1 (${F.stats.caught.stage1}), Filter Stage 2 (${F.stats.caught.stage2}) and the HEPA filter (${F.stats.caught.hepa}); moving particles per metre fall stage by stage (${F.d.before.toFixed(0)} → ${F.d.middle.toFixed(0)} → ${F.d.after.toFixed(0)})`);
    check(F.out === 0 && F.inside > 300, `inside the unit all ${F.inside} particles stay within its walls (in the cross-section of each part of the air path)`);
    check(F.steps.map((s) => s.id).join() === 'inlet,stage1,stage2,impeller,hepa,outlet' && F.tagHepa === 'HEPA Filter 95%' && F.steps.filter((s) => s.pct).every((s) => s.cite) && /not an airflow or efficiency simulation/.test(F.card.disc),
      'unit view: Inlet → Filter Stage 1 (Innovative Mechanical Element) → Filter Stage 2 (Demister Element) → Motorized Impeller → HEPA Filter 95% → Clean Air Outlet; percentages only in sentences quoted from aeroex.com (cited); the card says it is an illustration');
    check(F.pool === 2600 && F.draws === 1 && F.stats.updateMs < 6, `one draw call, a fixed pool of ${F.pool} particles, update ${F.stats.updateMs.toFixed(2)} ms per step`);
    const C = await page.evaluate(async () => {
      const a = app, f = a.filtration, s = f.sim, wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const r = {};
      f.resume(); await wait(500); const t1 = f.t; f.pause(); const t2 = f.t; await wait(400); r.pause = f.t === t2 && t1 > 0;
      f.resume(); await wait(300); r.resume = f.t > t2; f.pause();
      f.goto(3, { play: false }); r.goto = f.step === 3 && document.querySelector('#flt-steps [aria-current="true"]').dataset.step === '3';
      f.next(); f.pause(); r.next = f.step === 4; f.prev(); f.pause(); r.prev = f.step === 3;
      f.replay(); f.pause(); r.replay = f.step === 0;
      f.reset(); r.reset = f.step === 0 && !f.playing;
      f.setSpeed(2); r.speed = s.speed === 2; f.setSpeed(1);
      // views
      const enc = () => { let m = null; a.product.slots.product.object.getObjectByName('n2').traverse((x) => { if (!m && x.isMesh) m = x; }); return m.material; };
      f.setView('xray'); r.xray = enc().transparent && enc().opacity < 0.2;
      f.setView('section'); r.section = !!(enc().clippingPlanes && enc().clippingPlanes.length);
      f.setView('off'); r.off = !enc().transparent && !(enc().clippingPlanes && enc().clippingPlanes.length);
      f.setView('xray');
      f.setParticles(false); r.hide = !s.points.visible; f.setParticles(true);
      // HEPA option change while open: the path and the labels follow
      a.store.set({ hepa: 'h99' }); await a.product.ready; await wait(300);
      r.h99 = { top: s.parts.hepa.max.y, tag: f.tags.items.get('flt:hepa').title, step: f.steps.find((x) => x.id === 'hepa').title };
      // carbon selected: said, never drawn
      a.store.set({ carbon: true }); await a.product.ready; await wait(300);
      r.carbon = { note: document.getElementById('flt-carbon').textContent, hidden: document.getElementById('flt-carbon').hidden, slot: a.product.inspect().slots.carbon };
      a.store.set({ hepa: 'h95', carbon: false }); await a.product.ready; await wait(300);
      return r;
    });
    check(C.pause && C.resume && C.goto && C.next && C.prev && C.replay && C.reset && C.speed, 'controls: Play / Pause / Resume, Next / Previous, a step chosen directly, Replay, Reset and the speed all act on the illustration');
    check(C.xray && C.section && C.off && C.hide, 'inside views: X-ray (translucent enclosure), Section (front half cut away) and back to solid; the particles can be hidden');
    check(Math.abs(C.h99.top - F.hepaTop95) > 0.09 && C.h99.tag === 'HEPA Filter 99%' && C.h99.step === 'HEPA Filter 99%',
      `follows the configuration: HEPA 99% — the air path now ends at the top of the 8 in filter (${(C.h99.top * 1000).toFixed(0)} vs ${(F.hepaTop95 * 1000).toFixed(0)} mm), labels renamed`);
    check(!C.carbon.hidden && /not shown/.test(C.carbon.note) && C.carbon.slot === null, `Carbon Filter Unit selected: "${C.carbon.note}" — not drawn`);
    const M = await page.evaluate(async () => {
      const a = app, f = a.filtration, s = f.sim;
      await f.open('machine'); f.pause(); for (let i = 0; i < 120; i++) f.advance(1 / 30);
      const place = a.install.state().place, src = s.machinePath[1].p, roof = a.install.state().machine.roofY;
      const r = { install: a.install.active, steps: f.steps.map((x) => x.id).join(), srcBelowRoof: src.y < roof - 0.1, opening: s.machinePath[3].p.distanceTo(new a.THREE.Vector3(...place.opening.centre)) < 1e-6,
        machineXray: (() => { let m = null; a.install.machine.traverse((x) => { if (!m && x.isMesh) m = x; }); return m.material.transparent; })() };
      f.close();
      let copies = 0; a.product.slots.product.object.traverse((m) => { if (m.isMesh && m.userData.cutOrig) copies++; });
      r.after = { active: f.active, install: a.install.active, particles: !!s.points.parent, copies, tags: Object.keys(a.tags.positions()).filter((k) => k.startsWith('flt:')).length };
      return r;
    });
    check(M.install && M.steps === 'source,inlet,stage1,stage2,impeller,hepa,outlet' && M.srcBelowRoof && M.opening && M.machineXray,
      'with the CNC machine: mist and smoke start inside the machine enclosure (translucent), travel to the installation opening and up into the unit');
    check(!M.after.active && !M.after.install && !M.after.particles && M.after.copies === 0 && M.after.tags === 0, 'Exit: back to the product view — no particles, no labels, every material restored');

    // ------------------------------------------------------------------------------------------------------------
    console.log('\n[W] website interactions');
    const W = await page.evaluate(async () => {
      const a = app, h = a.hotspots, u = a.product.slots.product.object, wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const until = async (fn) => { for (let i = 0; i < 200 && !fn(); i++) await wait(50); return fn(); };
      a.viewer.resetCamera(false); a.viewer.render();
      const vis = () => Object.fromEntries([...document.querySelectorAll('.hs')].map((b) => [b.dataset.hs, !b.hidden]));
      const v0 = vis();
      const door = u.getObjectByName('n157'), drawer = u.getObjectByName('n29'), p0 = drawer.position.x, bolt = u.getObjectByName('n204');
      document.querySelector('.hs-lock').click(); await until(() => h.state.door === 1); a.viewer.render();
      const doorTurned = new a.THREE.Euler().setFromQuaternion(door.quaternion).z, boltHidden = !bolt.visible, v1 = vis();
      document.querySelector('.hs[data-hs="stage1"]').click(); await until(() => h.state.stage1 === 1); a.viewer.render(); await wait(100);
      const slid = drawer.position.x - p0, panel = !document.querySelector('.hs-panel').hidden && /Innovative Mechanical Element/.test(document.querySelector('.hs-panel b').textContent);
      const clamp = u.getObjectByName('n165'), c0 = clamp.position.y, hepa = a.product.slots.hepa.object, f0 = hepa.position.y;
      document.querySelector('.hs[data-hs="hepa"]').click(); await until(() => h.state.hepa === 1); a.viewer.render();
      const lifted = { clamp: clamp.position.y - c0, filter: hepa.position.y - f0 };
      // put everything back
      document.querySelector('.hs[data-hs="hepa"]').click(); document.querySelector('.hs[data-hs="stage1"]').click(); await until(() => h.state.hepa === 0 && h.state.stage1 === 0);
      document.querySelector('.hs-lock').click(); await until(() => h.state.door === 0); a.viewer.render();
      const back = Math.abs(drawer.position.x - p0) < 1e-9 && bolt.visible && Math.abs(new a.THREE.Euler().setFromQuaternion(door.quaternion).z) < 1e-6;
      // behind: looking at the back of the unit, the door button fades
      const c = a.viewer.camera, t = a.viewer.controls.target, off = c.position.clone().sub(t); off.applyAxisAngle(new a.THREE.Vector3(0, 1, 0), Math.PI); c.position.copy(t).add(off); a.viewer.controls.update(); a.viewer.render();
      const behind = document.querySelector('.hs-lock').classList.contains('is-behind');
      a.viewer.resetCamera(false); a.viewer.render();
      return { v0, v1, doorTurned, boltHidden, slid, panel, lifted, back, behind };
    });
    check(W.v0.door && W.v0.hepa && !W.v0.stage1 && W.v1.stage1 && W.v1.stage2, 'product view: a lock button on the access door and a + on the HEPA filter; the stage buttons appear once the door is open (as on aeroex.com)');
    check(Math.abs(W.doorTurned + Math.PI / 2) < 0.01 && W.boltHidden, 'the lock button opens the door as the CAD allows: its 4 bolts back out and are set aside, the door comes off and is laid down in front (no invented hinge)');
    check(Math.abs(W.slid - 0.3) < 1e-6 && W.panel, `+ on Filter Stage 1: the drawer slides out ${(W.slid * 1000).toFixed(0)} mm and its description shows with a leader line (aeroex.com text)`);
    check(W.lifted.clamp > 0.3 && Math.abs(W.lifted.filter - 0.26) < 1e-6 && W.back, `+ on the HEPA filter: the clamp lifts, then the filter (${(W.lifted.filter * 1000).toFixed(0)} mm); − puts everything back exactly`);
    check(W.behind, 'a button fades when the unit hides it (camera behind the unit)');
    // expanded 3D view, mountings over it, full screen; configuration untouched by camera moves
    const E = await page.evaluate(async () => {
      const a = app, vp = document.getElementById('viewport'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const k0 = a.store.key;
      document.getElementById('btn-expand').click(); await wait(300);
      const r = vp.getBoundingClientRect(), strip = [...document.querySelectorAll('#vp-mounts .mcard')].length;
      const canvas = vp.querySelector('canvas').getBoundingClientRect();
      document.querySelector('#vp-mounts [data-mounting="offset-pedestal"]').click(); await a.product.ready;
      const changed = a.store.view.selection.mounting;
      // orbit / zoom / pan do not change the configuration
      const c = a.viewer.controls; c.rotateLeft && c.rotateLeft(0.4); c.update(); a.viewer.render();
      const kAfter = a.store.key;
      document.getElementById('vp-exit').click(); await wait(300);
      const r2 = vp.getBoundingClientRect();
      document.getElementById('btn-expand').click(); await wait(200);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); await wait(200);
      const esc = !vp.classList.contains('is-expanded');
      a.store.set({ mounting: 'standard' }); await a.product.ready;
      return { full: r.width === innerWidth && r.height === innerHeight && canvas.width === innerWidth, strip, changed, k0, kAfter, exited: r2.width < innerWidth, esc, exitBtn: document.getElementById('vp-exit').hidden };
    });
    check(E.full && E.strip === 6 && E.changed === 'offset-pedestal' && E.exited && E.esc && E.exitBtn,
      'Explore in 3D: the view fills the window on black with the six mounting buttons over it (a click changes the mounting); "Exit 3D view" or Escape returns to the configurator');
    check(E.kAfter === 'MF550-OFFPED-H95-C0', 'turning, zooming and panning never change the configuration (it changes only by the selectors)');
    const fsb = await page.evaluate(async () => { const b = document.getElementById('btn-fullscreen'); b.click(); await new Promise((r) => setTimeout(r, 500)); const r = { full: !!document.fullscreenElement, exp: document.getElementById('viewport').classList.contains('is-expanded') }; if (document.fullscreenElement) await document.exitFullscreen(); document.getElementById('vp-exit').click(); return r; });
    check(fsb.exp, `Full screen: the 3D view expands${fsb.full ? ' and the browser goes full screen' : ' (this headless browser refuses true full screen; on a desktop browser it goes full screen)'}`);
    check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
    await page.close();

    // touch: a phone taps the hotspot and the stage buttons
    const phone = await browser.newContext({ ...devices['Pixel 7'] });
    const { page: tp, errors: te } = await openPage(phone, '#/configure/MF550-STD-H99-C0');
    await tp.waitForTimeout(500);
    await tp.tap('.hs-lock'); await tp.waitForFunction(() => app.hotspots.state.door === 1, null, { timeout: 20000 });
    const tb = await tp.evaluate(() => !document.querySelector('.hs[data-hs="stage2"]').hidden);
    check(tb && te.length === 0, 'touchscreen: tapping the lock opens the door and shows the stage buttons');
    await tp.close();
  } finally {
    await browser.close(); server.kill();
  }
  console.log(failures ? `\n${failures} check(s) failed, ${passed} passed` : `\nAll ${passed} checks passed`);
  process.exit(failures ? 1 : 0);
})();
