/**
 * v0.8 checks: compact layout and typography, expanded view on base selection and installation, camera hint removed,
 * materials at close range (no speckle), HEPA filter frame, source line removed, drill fastening on all six bases
 * (tool access, axis, seating, collisions sampled over the whole time line, panel sync, play / pause / replay, base
 * switching), filtration in operation (machining-zone source, metal fines at stage 1, drainage), performance.
 *
 *   node tests/v08.cjs        (MF550_GLB=<local unit GLB> to avoid the network)
 */
const { spawn, execFileSync } = require('child_process');
const path = require('path');
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(path.join(execFileSync('npm', ['root', '-g']).toString().trim(), 'playwright'))); }

const ROOT = path.join(__dirname, '..');
const PORT = 9230 + Math.floor(Math.random() * 100);
const BASE = `http://127.0.0.1:${PORT}/`;
let failures = 0, passed = 0;
const check = (ok, msg) => { if (ok) passed++; else failures++; console.log(`  ${ok ? '✓' : '✗'} ${msg}`); };
// v0.7 layout, measured on the same machine (tests/v08.cjs history): 3D view at 1920 × 1000 and 1366 × 768
const V07 = { '1920x1000': [1208, 596], '1366x768': [715, 407] };
const BASES = ['standard', 'pedestal', 'offset-pedestal', 'side-mount', 'floor-stand', 'machine-stand'];

async function openPage(browser, viewport, hash = '#/configure/MF550-STD-H95-C0') {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); else if (m.text().startsWith('[hardware]')) console.log(`    (page) ${m.text()}`); });
  if (process.env.MF550_GLB) await page.route('https://opinofaeroex.github.io/**/*.glb', (r) => r.fulfill({ path: process.env.MF550_GLB, headers: { 'access-control-allow-origin': '*', 'content-type': 'model/gltf-binary' } }));
  await page.route('**/js/config/backend.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const BACKEND = Object.freeze({ url: '', anonKey: '', employeeDomain: 'aeroex.com' });" }));
  await page.addInitScript(() => {   // v1.0 knockout-hole dialog: answered automatically (window.__ko = 'ok' | 'cancel')
    window.__ko = window.__ko || 'cancel';
    document.addEventListener('DOMContentLoaded', () => {
      const d = document.getElementById('ko-dlg'); if (!d) return;
      new MutationObserver(() => { if (d.open) setTimeout(() => { if (d.open) document.getElementById(window.__ko === 'ok' ? 'ko-ok' : 'ko-cancel').click(); }, 0); }).observe(d, { attributes: true, attributeFilter: ['open'] });
    });
  });
  await page.goto(BASE + hash);
  await page.waitForFunction(() => window.app && document.getElementById('vp-loading').classList.contains('is-done'), null, { timeout: 120000 });
  return { page, errors };
}

(async () => {
  const server = spawn(process.execPath, [path.join(ROOT, 'tools/serve.mjs'), '--root', ROOT, '--port', String(PORT), '--host', '127.0.0.1'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 900));
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    // ----------------------------------------------------------------------------------------------------------------
    console.log('\n[L] layout, typography, camera hint');
    for (const [w, h] of [[1920, 1000], [1366, 768]]) {
      const { page, errors } = await openPage(browser, { width: w, height: h });
      const L = await page.evaluate(() => {
        const R = (s) => document.querySelector(s).getBoundingClientRect(), v = R('#viewport');
        const fs = (s) => parseFloat(getComputedStyle(document.querySelector(s)).fontSize);
        return { vw: Math.round(v.width), vh: Math.round(v.height), top: Math.round(R('#mount-top').height), left: Math.round(R('.side-left').width), car: document.querySelector('.carousel') ? Math.round(R('.carousel').height) : 0, header: Math.round(R('.topbar').height),
          body: fs('body'), panelTitle: fs('.panel-title'), opt: fs('.opt-item'), info: fs('.info-title'), card: fs('.mcard span'), btn: fs('#btn-install'),
          hint: /drag to rotate|scroll to zoom|right-drag to pan/i.test(document.body.innerText), hintEl: !!document.querySelector('.vp-hint'), u: document.documentElement.dataset.fit };
      });
      const [w0, h0] = V07[`${w}x${h}`], gain = (L.vw * L.vh) / (w0 * h0);
      check(gain > 1.35 && L.top <= 60 && L.left <= 212 && L.car === 0 && L.header <= 52,
        `${w}×${h}: 3D view ${L.vw}×${L.vh} px (v0.7: ${w0}×${h0}, ${Math.round((gain - 1) * 100)} % larger); top cards ${L.top} px (v0.7 114), filtration panel ${L.left} px wide (v0.7 280), no bottom mounting strip (v0.7 160 px; removed in v0.9), header ${L.header} px (v0.7 64)`);
      if (w === 1920) {
        check(L.body === 13 && L.panelTitle <= 13 && L.opt === 13 && L.info <= 20 && L.card <= 13 && L.btn <= 13,
          `one type scale: body ${L.body} px, panel titles ${L.panelTitle}, options ${L.opt}, product title ${L.info}, cards ${L.card}, buttons ${L.btn} (v0.7: 14 / 16 / 16 / 28 / 13.5 / 14)`);
        check(!L.hint && !L.hintEl, 'the "Drag to rotate · scroll to zoom · right-drag to pan" text is gone from the view (orbit, zoom and pan unchanged: OrbitControls)');
        const orbit = await page.evaluate(async () => { const c = app.viewer.controls; return { rotate: c.enableRotate !== false, zoom: c.enableZoom !== false, pan: c.enablePan !== false }; });
        check(orbit.rotate && orbit.zoom && orbit.pan, 'camera controls still rotate, zoom and pan');
      }
      check(errors.length === 0, `no page errors ${errors.length ? JSON.stringify(errors.slice(0, 2)) : ''}`);
      await page.close();
    }

    // ----------------------------------------------------------------------------------------------------------------
    console.log('\n[E] base selection: expanded view with the unit at work on the machine');
    const { page, errors } = await openPage(browser, { width: 1600, height: 900 });
    const picks = [];
    for (const [i, m] of BASES.entries()) {
      const sel = i % 2 === 0 ? `#mount-top [data-mounting="${m}"]` : `#vp-mounts [data-mounting="${m}"]`;   // v0.9: no bottom strip
      if (i % 3 === 2) await page.evaluate(() => app.expanded.set(true, { animate: false }));
      else await page.evaluate(() => { app.expanded.set(false, { animate: false }); });
      await page.evaluate((q) => document.querySelector(q).click(), sel);
      await page.waitForFunction((m) => app.filtration.active && app.filtration.mode === 'machine' && app.store.view.selection.mounting === m && app.filtration.sim.running && app.install.state().place && app.install.state().mounting.id === m, m, { timeout: 120000 });
      await page.waitForFunction(() => !app.filtration.glide, null, { timeout: 30000 }).catch(() => {});   // the camera has reached the overview
      await page.waitForTimeout(300);
      picks.push(await page.evaluate((m) => {
        const a = app, vpEl = document.getElementById('viewport'), v = { width: vpEl.offsetWidth, height: vpEl.offsetHeight }, T = a.THREE;   // layout size (a transition may still scale it)
        const u = a.product.slots.product.object, b = new T.Box3().setFromObject(u), cam = a.viewer.camera;
        const inView = [b.min, b.max].every((p) => { const q = p.clone().project(cam); return Math.abs(q.x) < 1 && Math.abs(q.y) < 1; });
        return { m, expanded: a.expanded.active, full: Math.round(v.width) === innerWidth && Math.round(v.height) === innerHeight, step: a.filtration.steps[a.filtration.step].id, playing: a.filtration.playing, inView,
          xbar: !document.getElementById('xbar').hidden, sel: document.querySelector('#vp-mounts [aria-checked="true"]').dataset.mounting };
      }, m));
    }
    check(picks.every((p) => p.expanded && p.full && p.xbar && p.step === 'overview' && p.playing && p.inView && p.sel === p.m),
      `each of the six bases, picked from the top cards or the bar over the view, opens the full-window view with the configuration bar, the unit at work on the machine (filtration "in operation", playing) and the unit framed: ${picks.map((p) => `${p.m}${p.expanded && p.full && p.step === 'overview' && p.playing && p.inView ? '' : ` ✗ ${JSON.stringify(p)}`}`).join(', ')}`);
    const bar = await page.evaluate(async () => {
      const a = app; document.querySelector('#x-hepa [data-value="h99"]').click(); await a.product.ready; await new Promise((r) => setTimeout(r, 400));
      const after = { hepa: a.store.view.selection.hepa, sim: a.filtration.sim.hepa, active: a.filtration.active, key: document.getElementById('x-key').textContent, sum: document.getElementById('sum-hepa').textContent };
      document.querySelector('#x-carbon [data-value="true"]').click(); const carbon = a.store.view.selection.carbon;
      document.querySelector('#x-carbon [data-value="false"]').click();
      const t0 = a.filtration.t, step = a.filtration.step;
      document.getElementById('vp-exit').click(); await new Promise((r) => setTimeout(r, 400));
      const vpEl = document.getElementById('viewport'), v = { width: vpEl.offsetWidth };
      return { ...after, carbon, collapsed: !a.expanded.active && v.width < innerWidth, keptActive: a.filtration.active, keptStep: a.filtration.step === step, keptMount: a.store.view.selection.mounting };
    });
    check(bar.hepa === 'h99' && bar.sim === 'h99' && bar.active && bar.key === 'MF550-MACH-H99-C0' && bar.sum === '99%' && bar.carbon === true,
      `the bar's HEPA and carbon switches set the same configuration as the panels (${bar.key}, summary ${bar.sum}); the filtration follows the new HEPA filter without closing`);
    check(bar.collapsed && bar.keptActive && bar.keptStep && bar.keptMount === 'machine-stand', `Exit 3D view returns to the configurator layout; the base, the filtration and its step stay as they were${bar.collapsed && bar.keptActive && bar.keptStep ? '' : ' ' + JSON.stringify(bar)}`);
    const inst = await page.evaluate(async () => {
      const a = app; document.getElementById('btn-install').click();
      for (let i = 0; i < 300 && !(a.install.active && !a.filtration.active && a.install.hw.built && !document.getElementById('btn-install').disabled); i++) await new Promise((r) => setTimeout(r, 100));
      const vpEl = document.getElementById('viewport'), v = { width: vpEl.offsetWidth };
      const out = { active: a.install.active, flt: a.filtration.active, expanded: a.expanded.active, full: Math.round(v.width) === innerWidth, xb: document.getElementById('x-install').textContent, card: !document.getElementById('inst-card').hidden };
      document.getElementById('x-install').click(); out.closed = !a.install.active; out.stillExpanded = a.expanded.active;
      return out;
    });
    check(inst.active && !inst.flt && inst.expanded && inst.full && inst.card && inst.xb === 'Exit installation' && inst.closed && inst.stillExpanded,
      `View Installation opens the installation in the full-window view (stage card, stage bar, hardware); the bar\u2019s Installation button closes it again${inst.closed && inst.active ? '' : ' ' + JSON.stringify(inst)}`);

    // ----------------------------------------------------------------------------------------------------------------
    console.log('\n[M] materials: close range, HEPA filter frame; source lines');
    const mat = await page.evaluate(async () => {
      const a = app, T = a.THREE; a.stage.auto = false; if (a.filtration.active) a.filtration.close(); if (a.install.active) a.install.exit();
      a.expanded.set(false, { animate: false }); a.store.set({ mounting: 'standard', hepa: 'h95' }); await a.product.ready;
      const v = a.viewer, gl = v.renderer.getContext(), u = a.product.slots.product.object, b = new T.Box3().setFromObject(u), c = b.getCenter(new T.Vector3());
      const sample = () => {
        // 120 px square at the centre (v0.9: the taller view brings a rivet head to 80 px above the centre)
        v.render(); const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, n = 120, px = new Uint8Array(n * n * 4);
        gl.readPixels(Math.floor(W / 2 - n / 2), Math.floor(H / 2 - n / 2), n, n, gl.RGBA, gl.UNSIGNED_BYTE, px);
        let s = 0, s2 = 0, k = 0; for (let i = 0; i < px.length; i += 4) { const l = 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]; s += l; s2 += l * l; k++; }
        const mean = s / k; return { mean, sd: Math.sqrt(Math.max(0, s2 / k - mean * mean)) };
      };
      const at = (pos, tgt) => { v.camera.position.set(...pos); v.controls.target.set(...tgt); v.camera.lookAt(...tgt); v.controls.update(); };
      at([c.x + 0.1, c.y + 0.05, b.max.z + 0.36], [c.x, c.y + 0.05, b.max.z]); const front = sample();
      at([b.max.x + 0.36, c.y, c.z + 0.05], [b.max.x, c.y, c.z]); const side = sample();
      // the HEPA frame (the top filter's sides)
      let frame = null; a.product.slots.hepa.object.traverse((m) => { if (!frame && m.isMesh && m.material.surfClass === 'frame') frame = m.material; });
      const l = frame ? 0.2126 * frame.color.r + 0.7152 * frame.color.g + 0.0722 * frame.color.b : 0;
      // texts of the stage 1 / 2 interactables and filtration steps
      a.hotspots.setEnabled(true); a.hotspots.toggle('stage1');
      for (let i = 0; i < 80 && !(a.hotspots.state.stage1 > 0.99); i++) await new Promise((r) => setTimeout(r, 100)); a.viewer.render(); await new Promise((r) => setTimeout(r, 100));
      const box1 = document.querySelector('.hs-box').innerText;
      a.hotspots.toggle('stage2');
      for (let i = 0; i < 80 && !(a.hotspots.state.stage2 > 0.99); i++) await new Promise((r) => setTimeout(r, 100)); a.viewer.render(); await new Promise((r) => setTimeout(r, 100));
      const box2 = document.querySelector('.hs-box').innerText; a.hotspots.reset();
      const { stepsFor } = await import('/js/ui/filtration.js');
      const steps = stepsFor(a.store.view, true).filter((s) => s.id === 'stage1' || s.id === 'stage2');
      return { front, side, frame: !!frame, frameL: l, frameMetal: frame && frame.metalness, box1, box2, cites: steps.map((s) => s.cite || ''), names: steps.map((s) => s.sub) };
    });
    check(mat.front.sd < 8 && mat.side.sd < 8 && mat.front.mean > 120,
      `close range (0.36 m) on the powder-coated panels: even surface, no speckle (luminance spread ${mat.front.sd.toFixed(1)} / ${mat.side.sd.toFixed(1)} of 255 over 120 × 120 px; v0.7 showed blotches: the procedural normal was scaled by the mesh's de-quantisation factor)`);
    check(mat.frame && mat.frameL > 0.5 && mat.frameMetal < 0.6, `HEPA filter (top filter, ex Fibre Bed) sides: light galvanised frame (luminance ${mat.frameL.toFixed(2)}, metalness ${mat.frameMetal}) instead of near-black on the black stage; geometry unchanged`);
    check(!/source|aeroex\.com/i.test(mat.box1 + mat.box2) && /Mechanical Element/.test(mat.box1) && /Demister Element/.test(mat.box2) && mat.cites.every((c) => !c) && mat.names.join() === 'Mechanical Element,Demister Element',
      `Filter Stage 1 and 2: name and description kept, no "Source: aeroex.com" line (hotspot panels and filtration steps; removed from the data)${/Mechanical/.test(mat.box1) && /Demister/.test(mat.box2) ? '' : ' ' + JSON.stringify([mat.box1, mat.box2])}`);

    // ----------------------------------------------------------------------------------------------------------------
    const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
    if (!ONLY || ONLY.includes('F')) {
    console.log('\n[F] fastening with the drill: six bases');
    await page.evaluate(async () => { app.expanded.set(true, { animate: false }); await app.install.enter(); await app.install.hardwareReady; });
    // stage 3's first joint: the base to the machine (v1.0 Machine Stand: its 6 feet to the roof; its tray joint follows)
    const want = { standard: 4, pedestal: 8, 'offset-pedestal': 8, 'side-mount': 9, 'floor-stand': 4, 'machine-stand': 6 };
    const F = [];
    for (const m of BASES) {
      F.push(await page.evaluate(async (m) => {
        const a = app, T = a.THREE, I = a.install, Fm = await import('/js/install/Fastening.js');
        a.store.set({ mounting: m }); await a.product.ready; const t0 = performance.now(); await I.relayout(); await I.hardwareReady; const ms = performance.now() - t0;
        const B = I.hw.built, out = { m, ms: Math.round(ms), seqs: {} };
        if (!B) return { m, error: 'not built' };
        // no hardware of another mounting in the scene
        const names = []; a.viewer.content.traverse((o) => { if (o.name && o.name.startsWith('hardware:')) names.push(o.name); });
        out.stray = names.filter((n) => !B.base.getObjectByName(n)).length;
        for (const st of [2, 3]) {
          const s = I.hw.seq(st), K = I.hw.kit, W = s.parent.matrixWorld;
          const res = { n: s.ops.length, tools: s.ops.map((x) => `${x.tool}${x.side === 'nut' ? '@nut' : ''}`), flags: s.flags.length, axis: 0, contact: 0, seated: 0, hits: 0, samples: 0, drive: [], moved: 0 };
          I.pause(false); I.stage = st; I.autoCamera = false;
          const t0s = I.hw.start(st);
          // sample the whole joint time line every 0.1 s: tool pose vs the scene (machine solids skipped for tools inside it)
          const trisFor = new Map();
          for (let t = 0; t <= s.duration; t += 0.1) {
            I.t = t0s + t; I.apply({ camera: false });
            for (const tool of Object.values(s.tools)) {
              if (!tool.g.visible) continue;
              const x = s.ops.find((o) => o.tool === tool.id && t >= o.tTravel && t < o.tDone + 0.6) || s.ops.find((o) => o.tool === tool.id);
              const key = `${tool.id}:${x.side}`;
              if (!trisFor.has(key)) trisFor.set(key, Fm.trianglesNear(x.drive.obstacles, new T.Vector3().setFromMatrixPosition(tool.g.matrixWorld), 1.2));
              tool.g.updateMatrixWorld(true);
              const n = Fm.toolHits(K.slicesFor(tool.id, x.drive.af), tool.g.matrixWorld, trisFor.get(key), { any: true });
              res.samples++; if (n) res.hits++;
            }
          }
          // at the middle of each drive: tool axis on the bolt axis, socket on the hex / nut; the fastener advances and turns
          for (const x of s.ops) {
            if (x.tool === 'hand') continue;
            const tm = x.tDrive + x.driveDur * 0.5;
            I.t = t0s + tm; I.apply({ camera: false });
            const tool = s.tools[x.tool]; tool.g.updateMatrixWorld(true);
            const ty = new T.Vector3(0, 1, 0).transformDirection(tool.g.matrixWorld), want = x.drive.out.clone().transformDirection(W);
            const wp = new T.Vector3().setFromMatrixPosition(tool.g.matrixWorld);
            const part = x.side === 'nut' ? x.nutG : x.boltG; part.updateMatrixWorld(true);
            const head = (x.side === 'nut' ? part.position.clone() : part.position.clone().addScaledVector(x.out, K.bolt.flangeT)).applyMatrix4(W);
            res.axis = Math.max(res.axis, THREE_angle(ty, want)); res.contact = Math.max(res.contact, wp.distanceTo(head));
            if (wp.distanceTo(head) > 0.001) (res.bad = res.bad || []).push({ i: x.i, side: x.side, tool: x.tool, mm: +(wp.distanceTo(head) * 1000).toFixed(1), vis: part.visible, tTravel: +x.tTravel.toFixed(2), tDrive: +x.tDrive.toFixed(2), dur: +s.duration.toFixed(2), st });
            const p0 = part.position.clone(), q0 = part.quaternion.clone();
            I.t = t0s + tm + 0.15; I.apply({ camera: false });
            if (part.position.distanceTo(p0) > 1e-5 && part.quaternion.angleTo(q0) > 1e-3) res.moved++;
          }
          // end of the stage: every bolt seated, washers under the heads, nuts on the bolt ends
          I.t = I.durOf(st); I.apply({ camera: false });
          for (const x of s.ops) res.seated = Math.max(res.seated, x.boltG.position.distanceTo(x.bear));
          res.toolsGone = Object.values(s.tools).every((tl) => !tl.g.visible);
          out.seqs[st] = res;
        }
        function THREE_angle(a, b) { return a.angleTo(b) * 180 / Math.PI; }
        out.socket = I.hw.kit.bolt.afMm;
        return out;
      }, m));
    }
    for (const f of F) {
      if (f.error) { check(false, `${f.m}: ${f.error}`); continue; }
      const b = f.seqs[2], u = f.seqs[3];
      const drillN = (s) => s.tools.filter((t) => t.startsWith('drill')).length, handN = (s) => s.tools.filter((t) => t === 'hand').length;
      check(b.n === want[f.m] && u.n === 8 && f.stray === 0,
        `${f.m}: ${b.n} base fixings (holes measured in the kit CAD; ${f.m === 'offset-pedestal' || f.m === 'floor-stand' || f.m === 'machine-stand' ? 'closest drawing, agreed' : 'installation drawing'}) and 8 unit bolts; no hardware of another base left in the scene`);
      check(b.hits === 0 && u.hits === 0 && b.samples > 20 && u.samples > 20,
        `${f.m}: the tool never touches the machine, the base or the unit over the whole time line (${b.samples + u.samples} poses sampled every 0.1 s, triangle against tool boxes)`);
      check(b.axis < 1 && u.axis < 1 && b.contact < 0.001 && u.contact < 0.001 && b.moved === b.n - handN(b) && u.moved === u.n - handN(u),
        `${f.m}: during every drive the socket sits on the bolt head (or the nut) on its axis (≤ ${Math.max(b.axis, u.axis).toFixed(2)}°, ${(Math.max(b.contact, u.contact) * 1000).toFixed(2)} mm) and the fastener turns and advances with it${Math.max(b.contact, u.contact) > 0.001 ? ' ' + JSON.stringify([b.bad, u.bad]) : ''}`);
      check(b.seated < 1e-4 && u.seated < 1e-4 && b.toolsGone && u.toolsGone,
        `${f.m}: at the end of the stage every bolt is seated (≤ ${(Math.max(b.seated, u.seated) * 1000).toFixed(3)} mm), the tool has left; tools: base ${drillN(b)}/${b.n} drill${b.tools.some((t) => t.endsWith('@nut')) ? ` (${b.tools.filter((t) => t.endsWith('@nut')).length} on the nuts inside the machine)` : ''}${handN(b) ? `, ${handN(b)} by hand (flagged)` : ''}; unit ${drillN(u)}/8 drill${handN(u) ? `, ${handN(u)} by hand (flagged: no room)` : ''}; build ${f.ms} ms`);
    }
    const sm = F.find((f) => f.m === 'side-mount');
    check(sm && sm.seqs[3].tools.filter((t) => t === 'hand').length === 2 && F.filter((f) => f.m !== 'side-mount').every((f) => !f.seqs[3].tools.includes('hand') && !f.seqs[2].tools.includes('hand')),
      'only the 2 unit bolts on the wall side of the Side Mount have no room for the supplied drill or ratchet (22 mm to the wall plate): flagged and turned by hand with a turning arrow; every other bolt of every base is driven with the drill');
    check(F[0].socket > 9.3 && F[0].socket < 9.6, `drill socket resized to the bolt's hex measured in the CAD (${F[0].socket} mm A/F, 3/8 in) — the supplied 9/16 in socket, as in the assembly app`);

    console.log('\n[S] panel and 3D in step; play, pause, replay, stage selection');
    const S = await page.evaluate(async () => {
      const a = app, I = a.install; a.store.set({ mounting: 'standard' }); await a.product.ready; await I.relayout(); await I.hardwareReady;
      const s = I.hw.seq(3), x = s.ops[2], t0 = I.hw.start(3);
      I.pause(false); I.stage = 3; I.t = t0 + x.tDrive + x.driveDur * 0.5; I.autoCamera = true; I.apply(); I.emit();
      const row = (id) => document.querySelector(`#inst-hw-list [data-item="${id}"]`);
      const out = { bolt: row('unit:bolt').querySelector('.hw-state').textContent, active: row('unit:bolt').classList.contains('is-active'), tool: row('unit:tool').querySelector('.hw-state').textContent,
        tag: [...a.tags.items.keys()].some((k) => k === 'hw:unit:active') && /Bolt 3 of 8/.test(document.getElementById('tag-layer').innerText), base: row('base:bolt').querySelector('.hw-state').textContent };
      // pause mid-drive: nothing moves; resume: it goes on; replay: back to the start of the stage
      I.go(3, { play: false }); I.t = t0 + x.tDrive + 0.2; I.apply(); I.resume(); await new Promise((r) => setTimeout(r, 150)); I.pause();
      const p0 = x.boltG.position.clone(), tl = s.tools.drill.g.position.clone(), tt = I.t; await new Promise((r) => setTimeout(r, 500));
      out.frozen = x.boltG.position.distanceTo(p0) < 1e-9 && s.tools.drill.g.position.distanceTo(tl) < 1e-9 && I.t === tt;
      I.resume(); await new Promise((r) => setTimeout(r, 400)); out.resumed = I.t > tt; I.pause();
      I.replay(); await new Promise((r) => setTimeout(r, 200)); out.replay = I.t < 1 && I.stage === 3 && !x.boltG.visible; I.pause();
      // stage 2 shows no unit bolts; stage 1 no hardware at all
      I.go(1, { play: false }); const vis1 = []; a.viewer.content.traverse((o) => { if (o.name && o.name.startsWith('hardware:') && o.visible) vis1.push(o.name); });
      I.go(2, { play: false }); I.t = 1; I.apply({ camera: false }); const vis2 = []; a.viewer.content.traverse((o) => { if (o.name && o.name.includes(':unit:') && o.visible) vis2.push(o.name); });
      // the selection: a bolt picked in 3D marks its row
      I.go(4, { play: false }); await new Promise((r) => setTimeout(r, 300));
      const m = s.ops[0].bolt; const res = a.selection.resolvers.map((f) => f(m)).find(Boolean); if (res) a.selection.select({ ...res, point: new a.THREE.Vector3().setFromMatrixPosition(m.matrixWorld) });
      out.pickKey = res && res.key; out.pickRow = !!document.querySelector('#inst-hw-list .is-selected');
      out.vis1 = vis1.length; out.vis2 = vis2.length;
      return out;
    });
    check(S.bolt === '2 / 8 fastened' && S.active && S.tool === 'bolt 3 of 8' && S.tag && S.base === 'fitted',
      `while bolt 3 of 8 is driven: the hardware panel says "${S.bolt}", its rows are highlighted, the tool row says "${S.tool}", the label in 3D says "Bolt 3 of 8"; the base fixings (stage 3) show "${S.base}"`);
    check(S.frozen && S.resumed && S.replay, 'pause freezes the bolt and the drill (and the clock); resume continues; replay starts the stage again (the bolts back to their rows)');
    check(S.vis1 === 0 && S.vis2 === 0, 'no hardware is shown before its stage (stage 2: none; stage 3: no unit bolts)');
    check(S.pickKey === 'hw:unit:bolt' && S.pickRow, 'a bolt picked in 3D is named and its hardware row is marked');
    }

    // ----------------------------------------------------------------------------------------------------------------
    console.log('\n[P] filtration in operation: source, metal fines, drainage, pause, picking');
    const P = await page.evaluate(async () => {
      const a = app, T = a.THREE; if (a.install.active) a.install.exit(); a.stage.auto = true;
      await a.stage.pickMounting('standard');
      for (let i = 0; i < 200 && !(a.filtration.active && a.filtration.sim.running); i++) await new Promise((r) => setTimeout(r, 100));
      const sim = a.filtration.sim; a.filtration.pause();
      const zone = await (await fetch('data/installation/machining-zone.json')).json(), zc = new T.Vector3(...zone.centre), zh = new T.Vector3(...zone.half).addScalar(0.12);
      // newly spawned particles: where are they?
      for (const p of sim.st) p.alive = false;
      sim.step(1 / 30); sim.upload();
      let born = 0, inZone = 0; const v = new T.Vector3();
      for (let i = 0; i < sim.st.length; i++) { if (!sim.st[i].alive) continue; born++; v.fromArray(sim.pos, i * 3); if (Math.abs(v.x - zc.x) < zh.x && Math.abs(v.y - zc.y) < zh.y + 0.1 && Math.abs(v.z - zc.z) < zh.z) inZone++; }
      // run 20 s of illustration time
      for (let i = 0; i < 600; i++) { sim.step(1 / 30); }
      sim.upload();
      const S = JSON.parse(JSON.stringify(sim.stats));            // v1.0 statistics (per contaminant) in the v0.8 shape
      const st = { metal: { emitted: S.emitted.metal, stage1: S.caught.stage1.metal, stage2: S.caught.stage2.metal, hepa: S.caught.hepa.metal, escaped: S.escaped.metal }, drained: S.drain.started, drainedOut: S.drain.out };
      // a draining droplet moves down the path
      const d = sim.st.find((p) => p.alive && p.caught && p.drain && p.age > p.dwell); let down = false;
      if (d) { const s0 = d.s; sim.step(0.1); down = d.s < s0; }
      // paused: the particles stay put
      const before = Array.from(sim.pos.slice(0, 300)); await new Promise((r) => setTimeout(r, 400)); const still = before.every((x, i) => x === sim.pos[i]);
      const noPick = sim.points.raycast.toString().replace(/\s/g, '') === '()=>{}';
      return { born, inZone, st, down, still, noPick, upd: sim.stats.updateMs };
    });
    const mcaught = P.st.metal.stage1 + P.st.metal.stage2 + P.st.metal.hepa;
    check(P.born > 0 && P.inZone === P.born, `every new particle starts in the machine's cutting zone (behind the door window of the demonstration machine: ${P.inZone}/${P.born}) — none at the handles or outside the machine`);
    check(P.st.metal.emitted > 100 && P.st.metal.stage1 > 0.85 * mcaught && P.st.metal.escaped === 0,
      `metal shavings (v1.0: brown, the largest) are carried with the air and caught: ${P.st.metal.stage1} at stage 1, ${P.st.metal.stage2} at stage 2, ${P.st.metal.hepa} at the HEPA filter, ${P.st.metal.escaped} through (of ${P.st.metal.emitted})`);
    check(P.st.drained > 0 && P.st.drainedOut > 0 && P.down, `condensate coolant caught on the stage 1 element drains back through the inlet into the machine (${P.st.drained} droplets drained, ${P.st.drainedOut} back in the machine; along the front wall)`);
    check(P.still && P.noPick, 'paused: the particles stand still; the particles never take a click (raycast off)');
    check(P.upd < 3, `particle update ${P.upd.toFixed(2)} ms per step (2,600 particles + 260 tracers, one draw call)`);

    console.log('\n[R] performance (headless software renderer: relative numbers)');
    const R = await page.evaluate(async () => {
      const a = app, v = a.viewer, f = a.filtration; f.resume(); await new Promise((r) => setTimeout(r, 300)); f.pause();
      let n = 0; const t0 = performance.now(); for (let i = 0; i < 20; i++) { f.advance(1 / 60); v.render(); n++; } const frame = (performance.now() - t0) / n;
      const info = v.renderer.info; return { frame, calls: info.render.calls, tris: info.render.triangles, geos: info.memory.geometries };
    });
    check(R.frame > 0 && R.calls > 0, `full scene (machine, base, unit, filtration) renders: ${R.frame.toFixed(0)} ms per frame on the software renderer, ${R.calls} draw calls, ${(R.tris / 1000).toFixed(0)} k triangles`);
    check(errors.length === 0, `no page errors ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ''}`);
    await page.close();
  } finally {
    await browser.close();
    server.kill();
  }
  console.log(failures ? `\n${failures} check(s) failed, ${passed} passed` : `\nAll ${passed} checks passed`);
  process.exit(failures ? 1 : 0);
})();
