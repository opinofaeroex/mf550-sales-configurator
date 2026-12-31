/**
 * End-to-end checks of the Mist-Fit 550 sales configurator (Phase 2 + 2b).
 *
 *   npm test                                 # serves the app locally, runs headless Chromium
 *   MF550_GLB=/path/to/MF-550-210-B_GROUPED_ASSEMBLY.glb npm test    # use a local copy of the Mist-Fit 550 model
 *
 * Covers: the catalog (48 configurations with the v1.0 pre-filtration option, keys; the 24 earlier keys unchanged), every configuration through the real controls (summary, key, both
 * mounting selectors, address, 3D scene slots, no duplicates, no reload, camera kept), one top selector (no bottom strip), keyboard,
 * reset, opening by address, pending-model labelling, later-phase actions disabled; the six base models (kits, floor
 * contact, the unit seated in the tray, its 8 clip-nut holes in the tray's flange slots, nothing through the flanges,
 * stand joints); layouts at eight window sizes, the desktop ones fitted to one screen by the UI scale.
 */
const { spawn } = require('child_process');
const path = require('path');
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(path.join(require('child_process').execSync('npm root -g').toString().trim(), 'playwright'))); }

const ROOT = path.join(__dirname, '..');
const PORT = 8830 + Math.floor(Math.random() * 100);
const BASE = `http://127.0.0.1:${PORT}/`;
let failures = 0, passed = 0;
const check = (ok, msg) => { if (ok) passed++; else failures++; console.log(`  ${ok ? '✓' : '✗'} ${msg}`); };

async function openPage(browser, viewport, hash = '') {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  if (process.env.MF550_GLB) await page.route('https://opinofaeroex.github.io/**/*.glb', (r) => r.fulfill({ path: process.env.MF550_GLB, headers: { 'access-control-allow-origin': '*', 'content-type': 'model/gltf-binary' } }));
  // these checks cover the app without a backend (the signed-in flows are tests/backend.cjs)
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
    console.log('\n[1] configuration catalog');
    const { page, errors } = await openPage(browser, { width: 1600, height: 900 });
    const cat = await page.evaluate(() => {
      const c = app.catalog, all = c.allConfigurations(), keys = all.map(c.configKey);
      const bad = ['MF550-XX-H95-C0', 'MF550-STD-H90-C0', 'MF550-STD-H95-C2', '', 'MF550-STD-H95'].map(c.parseKey);
      const old = all.filter((x) => !x.prefilter).map(c.configKey);
      return { n: all.length, unique: new Set(keys).size, round: all.every((x) => { const p = c.parseKey(c.configKey(x)); return p && p.mounting === x.mounting && p.hepa === x.hepa && p.carbon === x.carbon && p.prefilter === x.prefilter; }),
        oldKeys: old.length === 24 && old.every((k) => /^MF550-[A-Z]+-H9[59]-C[01]$/.test(k)) && keys.filter((k) => k.endsWith('-P1')).length === 24,
        mountings: [...new Set(all.map((x) => x.mounting))], hepa: [...new Set(all.map((x) => x.hepa))], carbon: [...new Set(all.map((x) => x.carbon))], prefilter: [...new Set(all.map((x) => x.prefilter))],
        bad: bad.every((x) => x === null), example: c.configKey({ mounting: 'offset-pedestal', hepa: 'h99', carbon: true }),
        refused: app.store.set({ mounting: 'roof' }) === false && app.store.set({ hepa: 'h90' }) === false && app.store.key === 'MF550-STD-H95-C0' };
    });
    check(cat.n === 48 && cat.unique === 48 && cat.round && cat.oldKeys && cat.bad && cat.mountings.length === 6 && cat.mountings.includes('offset-pedestal') && cat.hepa.length === 2 && cat.carbon.length === 2 && cat.prefilter.length === 2,
      `48 configurations generated from one catalog (6 mountings incl. Offset Pedestal × 2 HEPA × 2 carbon × 2 pre-filtration), 48 distinct keys, every key parses back to its configuration; the 24 earlier keys are unchanged (no pre-filtration) and the 24 new ones end in -P1; malformed keys refused`);
    check(cat.example === 'MF550-OFFPED-H99-C1' && cat.refused, `deterministic keys (Offset Pedestal, HEPA 99 %, carbon → ${cat.example}); an unknown mounting or HEPA value is refused and the state is unchanged`);

    console.log('\n[2] all 48 configurations through the controls');
    // the configuration controls alone (picking a base also opens the large machine view: tested in tests/v08.cjs)
    await page.evaluate(() => { app.stage.auto = false; });
    const r = await page.evaluate(async () => {
      const a = app, $ = (s) => document.querySelector(s), wait = (ms) => new Promise((res) => setTimeout(res, ms));
      const loads0 = a.library.loads, out = []; let filterMoves = 0, mountMoves = 0;
      for (const cfg of a.catalog.allConfigurations()) {
        const m0 = a.viewer.moves;
        $(`#mount-top [data-mounting="${cfg.mounting}"]`).click(); await a.product.ready;
        const m1 = a.viewer.moves; mountMoves += m1 - m0;
        $(`#opt-hepa [data-value="${cfg.hepa}"]`).click();
        $(`#opt-carbon [data-value="${cfg.carbon}"]`).click();
        $(`#opt-prefilter [data-value="${cfg.prefilter}"]`).click();
        await a.product.ready; await wait(20);
        filterMoves += a.viewer.moves - m1;
        const key = a.catalog.configKey(cfg), view = a.catalog.resolve(cfg), sc = a.product.inspect();
        const top = [...document.querySelectorAll('#mount-top [aria-checked="true"]')].map((b) => b.dataset.mounting);
        const car = [...document.querySelectorAll('#vp-mounts [aria-checked="true"]')].map((b) => b.dataset.mounting);   // the bar over the large view
        out.push({ key, ok: a.store.key === key && $('#sum-key').textContent === key && location.hash === `#/configure/${key}`
          && $('#sum-mounting').textContent === view.labels.mounting && !$('#sum-kits') && !/M05SIK/.test($('.summary').textContent) && $('#sum-hepa').textContent === view.labels.hepa.replace('HEPA ', '') && $('#sum-carbon').textContent === view.labels.carbon && $('#sum-prefilter').textContent === view.labels.prefilter
          && top.join() === cfg.mounting && car.join() === cfg.mounting
          && $(`#opt-hepa [data-value="${cfg.hepa}"]`).classList.contains('is-on') && document.querySelectorAll('#opt-hepa .is-on').length === 1
          && $(`#opt-carbon [data-value="${cfg.carbon}"]`).classList.contains('is-on') && document.querySelectorAll('#opt-carbon .is-on').length === 1
          && $(`#opt-prefilter [data-value="${cfg.prefilter}"]`).classList.contains('is-on') && document.querySelectorAll('#opt-prefilter .is-on').length === 1
          && sc.slots.product === 'mf550' && sc.assets.length === new Set(sc.assets).size && sc.children <= 4
          && Object.entries(sc.slots).every(([s, id]) => (id === null) === !(view.slots[s] && view.slots[s].status === 'available')),
        pendingShown: view.pending.every((p) => $('#sum-pending').textContent.includes(a.catalog.ASSETS[p].label)) && !$('#vp-pending').hidden === view.pending.length > 0 });
      }
      const loads1 = a.library.loads;
      for (const m of ['standard', 'machine-stand', 'pedestal', 'floor-stand']) { a.store.set({ mounting: m }); await a.product.ready; }
      return { out, filterMoves, mountMoves, firstLoads: loads1 - loads0, reloads: a.library.loads - loads1, changes: a.store.changes };
    });
    const okAll = r.out.filter((x) => x.ok).length;
    check(r.out.length === 48 && okAll === 48,
      `every one of the 48 configurations set through the top cards and the HEPA / carbon / pre-filtration radios: summary (no part numbers on screen), configuration ID, address, both mounting selectors and the radios all show it (${okAll}/48)${okAll < 48 ? ' — failing: ' + r.out.filter((x) => !x.ok).map((x) => x.key).join(', ') : ''}`);
    check(r.out.every((x) => x.pendingShown), 'what is not drawn yet (the Pre-Filtration System: 3D model to follow) is named in the summary and over the 3D view for every configuration that has it (no stand-in geometry, no invented position)');
    check(r.firstLoads === 7 && r.reloads === 0 && r.filterMoves === 0 && r.mountMoves === 5,
      `3D scene: one object per slot, no duplicates after ${r.changes} changes; each base, HEPA filter and carbon unit model loaded once (${r.firstLoads} new: 5 bases, the 99 % filter, the carbon unit — the 95 % filter came with the page; v1.0: two requests at the same moment share one load, where v0.9 loaded one model twice; ${r.reloads} reloads on revisits); a filter change never moves the camera, a mounting change re-frames once (${r.mountMoves}× for 5 changes)`);

    console.log('\n[2b] base models: the unit seated on each base');
    const fit = await page.evaluate(async () => {
      const a = app, T = app.THREE, out = [];
      for (const m of a.catalog.allConfigurations().map((c) => c.mounting).filter((x, i, l) => l.indexOf(x) === i)) {
        a.store.set({ mounting: m }); await a.product.ready;
        const asset = a.catalog.ASSETS[`base-${m}`], man = await (await fetch(asset.manifest)).json();
        const base = a.product.slots.base.object, unit = a.product.slots.product.object;
        base.updateMatrixWorld(true); unit.updateMatrixWorld(true);
        const bb = new T.Box3().setFromObject(base), ub = new T.Box3().setFromObject(unit), seat = a.product.seatWorld();
        // every clip-nut hole in a flange slot: nearest slot (in world), offsets along its axis, across it, vertically
        const slots = man.seat.slots.map((s) => ({ c: new T.Vector3(...s.centre).applyMatrix4(base.matrixWorld), ax: new T.Vector3(...s.axis).transformDirection(base.matrixWorld), s }));
        const fx = a.product.fixingsWorld().map((p) => {
          const q = new T.Vector3(...p);
          const best = slots.map((s) => ({ s, d: q.clone().sub(s.c) })).sort((u, v) => u.d.length() - v.d.length())[0];
          const along = Math.abs(best.d.dot(best.s.ax)), dy = q.y - seat[1];
          const across = Math.sqrt(Math.max(0, best.d.lengthSq() - best.d.dot(best.s.ax) ** 2 - best.d.y ** 2));
          return { along, across, inY: dy >= best.s.s.yMin && dy <= best.s.s.yMax, slot: best.s };
        });
        const usedSlots = new Set(fx.map((f) => f.slot)).size;
        // nothing of the unit through the tray flanges: max reach beyond the flange's inner face, below the flange top
        let reach = -1, n = 0; const half = man.seat.insideHalfWidth, top = seat[1] + man.seat.flangeTopAbovePlate, v = new T.Vector3();
        unit.traverse((o) => { if (!o.isMesh) return; const pos = o.geometry.attributes.position;
          for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld); if (v.y > top) continue; n++;
            reach = Math.max(reach, Math.abs(v.x - seat[0]) - half, Math.abs(v.z - seat[2]) - half); } });
        out.push({ m, kits: asset.kits.join('+'), floor: bb.min.y, seatOnBase: Math.abs(ub.min.y - seat[1]),
          along: Math.max(...fx.map((f) => f.along)), across: Math.max(...fx.map((f) => f.across)), inY: fx.every((f) => f.inY), usedSlots,
          reachMm: reach * 1000, nLow: n, joint: man.joint ? man.joint.maxHoleOffsetMm : null, nodes: base.getObjectByName ? countNamed(base) : 0 });
      }
      function countNamed(o) { let k = 0; o.traverse((x) => { if (/^(M05|M10|099)/.test(x.name)) k++; }); return k; }
      return out;
    });
    for (const f of fit) {
      check(Math.abs(f.floor) < 1e-4 && f.seatOnBase < 5e-4 && f.usedSlots === 8 && f.along < 0.006 && f.across < 0.0006 && f.inY && f.reachMm <= 1.5 && f.nodes > 0 && (f.joint === null || f.joint < 0.5),
        `${f.m} (${f.kits}): base on the floor, unit standing on the tray plate (${(f.seatOnBase * 1000).toFixed(2)} mm), its 8 clip-nut holes in the 8 flange slots (≤ ${(f.across * 1000).toFixed(2)} mm off centre, within the slot height), nothing through the flanges (clip nuts reach ${f.reachMm.toFixed(2)} mm past the inner face, flange 1.5 mm)${f.joint !== null ? `, Standard kit on the stand's 10 in bolt pattern (${f.joint} mm)` : ''}`);
    }

    console.log('\n[2c] HEPA filters (supplied CAD) and Carbon Filter Unit');
    const hp = await page.evaluate(async () => {
      const a = app, $ = (q) => document.querySelector(q), T = a.THREE;
      const unitBox = (id) => { const o = a.product.slots.product.object.getObjectByName(id); o.updateMatrixWorld(true); return new T.Box3().setFromObject(o); };
      const info = () => {
        const o = a.product.slots.hepa.object, own = a.product.slots.product.object.getObjectByName(a.catalog.ASSETS.mf550.hepaNode);
        let shownOwn = 0; own.traverse((m) => { if (m.isMesh && own.visible) shownOwn++; });
        o.updateMatrixWorld(true); const b = new T.Box3().setFromObject(o);
        return { slot: a.product.inspect().slots.hepa, min: b.min.toArray(), max: b.max.toArray(), ownVisible: own.visible, shownOwn, inUnit: o.parent === a.product.slots.product.object };
      };
      a.store.set({ mounting: 'standard', hepa: 'h95', carbon: false }); await a.product.ready;
      const loads0 = a.library.loads, seat = unitBox('n65'), own99 = unitBox('n51');
      const i95 = info(), h0 = a.product.highlights || 0;
      $('#opt-hepa [data-value="h99"]').click(); await a.product.ready;
      const i99 = info(), hl = (a.product.highlights || 0) - h0;
      $('#btn-filter-view').click();
      let xray = 0, solid = 0; a.product.slots.product.object.traverse((m) => { if (m.isMesh && m.material.transparent && m.material.opacity < 0.5) xray++; });
      a.product.slots.hepa.object.traverse((m) => { if (m.isMesh && !(m.material.transparent && m.material.opacity < 0.5)) solid++; });
      $('#btn-filter-view').click();
      let back = 0; a.product.root.traverse((m) => { if (m.isMesh && m.material.transparent && m.material.opacity < 0.5) back++; });
      for (const h of ['h95', 'h99', 'h95']) { a.store.set({ hepa: h }); await a.product.ready; }
      const loads = a.library.loads - loads0;
      const notes = [...document.querySelectorAll('#opt-hepa .opt-note')].map((n) => n.textContent);
      a.store.set({ carbon: true }); await a.product.ready;
      const carbon = { pend: a.store.view.pending.join(), slot: a.product.inspect().slots.carbon, badge: document.getElementById('vp-pending').hidden ? '' : document.getElementById('vp-pending').textContent,
        note: document.querySelector('#opt-carbon [data-value="true"] .opt-note').textContent, sum: document.getElementById('sum-pending').textContent };
      a.store.reset(); await a.product.ready;
      return { seat: [seat.min.y, seat.getCenter(new T.Vector3()).toArray()], own99: [own99.min.toArray(), own99.max.toArray()], i95, i99, hl, xray, solid, back, loads, notes, carbon, pend0: a.store.view.pending.length };
    });
    const mm = (x) => (x * 1000).toFixed(2);
    const c95 = [(hp.i95.min[0] + hp.i95.max[0]) / 2, (hp.i95.min[2] + hp.i95.max[2]) / 2];
    const d95 = { bottom: hp.i95.min[1] - hp.seat[0], height: hp.i95.max[1] - hp.i95.min[1], cx: c95[0] - hp.seat[1][0], cz: c95[1] - hp.seat[1][2] };
    const d99 = Math.max(...[0, 1, 2].map((i) => Math.max(Math.abs(hp.i99.min[i] - hp.own99[0][i]), Math.abs(hp.i99.max[i] - hp.own99[1][i]))));
    check(hp.i95.slot === 'hepa-95' && Math.abs(d95.bottom) < 0.0005 && Math.abs(d95.height - 0.1016) < 0.0005 && Math.abs(d95.cx) < 0.0005 && Math.abs(d95.cz) < 0.0005,
      `HEPA 95 %: its own model (14.25 × 14.25 × 4 in) with its gasket on the unit's HEPA seat (bottom ${mm(d95.bottom)} mm, depth ${mm(d95.height)} mm, centre ${mm(d95.cx)} / ${mm(d95.cz)} mm from the unit CAD's Filter Gasket)`);
    check(hp.i99.slot === 'hepa-99' && d99 < 0.0005,
      `HEPA 99 %: its own model (14.25 × 14.25 × 8 in) exactly where the unit CAD has its HEPA filter (largest bounding-box difference ${mm(d99)} mm)`);
    check(!hp.i95.ownVisible && !hp.i99.ownVisible && hp.i95.shownOwn === 0 && hp.i99.shownOwn === 0 && hp.i95.inUnit && hp.i99.inUnit && hp.loads <= 1 && hp.hl === 1 && hp.notes[0].includes('4 in deep') && hp.notes[1].includes('8 in deep') && hp.pend0 === 0,
      `one HEPA filter in the unit at any time (the unit CAD's own filter is hidden; the filter moves and hides with the unit); switching back and forth loads each model once (${hp.loads} new load), highlights the new filter and the options say "4 in deep" / "8 in deep"`);
    check(hp.xray > 100 && hp.solid >= 3 && hp.back === 0, `filter view: the unit shell turns translucent (${hp.xray} parts), the HEPA filter stays solid (${hp.solid} parts); switching it off restores every material`);
    check(hp.carbon.pend === '' && hp.carbon.slot === 'carbon-unit' && !hp.carbon.badge && !hp.carbon.sum && /on the HEPA filter · shown in 3D/.test(hp.carbon.note),
      `Carbon Filter Unit "Yes" (v0.9): its CAD model (M05SAF-0218-XB) is drawn on the unit, the option says "${hp.carbon.note}", nothing listed as pending (position checks: tests/v09.cjs)`);

    console.log('\n[5] installation view (demonstration machine)');
    await page.click('#btn-install');
    await page.waitForFunction(() => app.install.active && !document.getElementById('btn-install').disabled, null, { timeout: 120000 });
    const iv = await page.evaluate(async () => {
      const a = app, out = [], data = a.install.data;
      for (const m of ['standard', 'pedestal', 'offset-pedestal', 'side-mount', 'floor-stand', 'machine-stand']) {
        a.store.set({ mounting: m }); await a.product.ready; await a.install.go(4, { play: false });
        const d = data.mountings[m], b = a.product.slots.base.object, u = a.product.slots.product.object;
        b.updateMatrixWorld(true);
        const seat = new a.THREE.Vector3().setFromMatrixPosition(b.matrixWorld), ub = new a.THREE.Box3().setFromObject(u);
        const vis = (n) => { const o = a.install.machine.getObjectByName(n); return !!o && o.visible; };
        const variantsOk = d.adaptedParts.every((p) => vis(`${p}__${m}`) && !vis(p)) && Object.keys(data.mountings).filter((x) => x !== m).every((x) => !vis(`Roof_Cover__${x}`) && !vis(`Main_Enclosure__${x}`));
        const hoseOk = !!d.hose === vis(`DEMO_Hose__${m}`);
        await a.install.go(0, { play: false }); const s0 = !b.visible && !u.visible && !vis(`Main_Enclosure__${m}`);
        await a.install.go(1, { play: false }); const s1 = a.install.ring.visible && !b.visible;
        await a.install.go(2, { play: false }); const s2 = b.visible && !u.visible;
        await a.install.go(3, { play: false }); const s3 = b.visible && u.visible;
        out.push({ m, seatErr: seat.distanceTo(new a.THREE.Vector3(...d.seat)), unitOnSeat: Math.abs(ub.min.y - d.seat[1]), variantsOk, hoseOk, steps: s0 && s1 && s2 && s3, ok: d.checks.ok, text: document.getElementById('inst-text').textContent.length > 20 });
      }
      a.install.setExploded(true); const ex = a.product.slots.product.object.position.y; a.install.setExploded(false); const ex0 = a.product.slots.product.object.position.y;
      document.getElementById('btn-install').click(); a.expanded.set(false, { animate: false });
      return { out, exploded: ex - ex0, back: !a.install.active && a.product.root.position.length() === 0 && document.getElementById('inst-card').hidden };
    });
    for (const x of iv.out) check(x.seatErr < 1e-4 && x.unitOnSeat < 5e-4 && x.variantsOk && x.hoseOk && x.steps && x.ok && x.text,
      `installation ${x.m}: product on its demonstration seat (${(x.seatErr * 1000).toFixed(2)} mm), unit on the tray, the machine's adapted parts and ${x.m === 'floor-stand' || x.m === 'machine-stand' ? 'hose' : 'no hose'} shown, 5 steps (machine → location → base → unit → installed); pipeline check: no part intersects the machine`);
    check(iv.exploded > 0.2 && iv.back, `exploded view lifts the unit (${(iv.exploded * 1000).toFixed(0)} mm); Back to Product View restores the product scene`);


    console.log('\n[6] component labels: click / tap a part (configurator)');
    // a screen point on `targetExpr` that the selection resolves to `key` (sampled vertices; checked with the same picker)
    const pointOn = (expr, key) => page.evaluate(([expr, key]) => {
      const a = app, T = a.THREE, root = eval(expr), r = a.viewer.renderer.domElement.getBoundingClientRect(), v = new T.Vector3(), cand = [];
      root.updateMatrixWorld(true);
      root.traverse((m) => { if (!m.isMesh || m.userData.selOverlay) return; const pos = m.geometry.attributes.position, step = Math.max(1, Math.floor(pos.count / 400));
        for (let i = 0; i < pos.count; i += step) cand.push(v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld).clone()); });
      const c = new T.Box3().setFromObject(root).getCenter(new T.Vector3()); cand.unshift(c);
      for (const w of cand) {
        const q = w.clone().lerp(c, 0.02).project(a.viewer.camera); if (q.z > 1) continue;
        const x = r.left + (q.x * 0.5 + 0.5) * r.width, y = r.top + (-q.y * 0.5 + 0.5) * r.height;
        if (x < r.left + 4 || y < r.top + 4 || x > r.right - 4 || y > r.bottom - 4 || document.elementFromPoint(x, y) !== a.viewer.renderer.domElement) continue;
        const ok = [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].every(([dx, dy]) => { const h = a.selection.pick(x + dx, y + dy); return h && h.key === key; });
        if (ok) return { x, y };                                     // inside the part, not on its edge
      }
      return null;
    }, [expr, key]);
    const selState = () => page.evaluate(() => { const s = app.selection.state(), el = document.querySelector('.sel-callout'); return { ...(s || {}), sel: !!s, shown: !!el && !el.hidden && el.style.opacity !== '0', text: el ? el.querySelector('.sel-title').textContent : '' }; });
    const MLABELS = { standard: 'Standard', pedestal: 'Pedestal', 'offset-pedestal': 'Offset Pedestal', 'side-mount': 'Side Mount', 'floor-stand': 'Floor Stand', 'machine-stand': 'Machine Stand' };
    const baseOk = [];
    for (const [m, label] of Object.entries(MLABELS)) {
      await page.evaluate(async (m) => { app.store.set({ mounting: m }); await app.product.ready; app.viewer.render(); }, m);
      await page.waitForTimeout(1200);
      let pt = null, st = {};
      for (let k = 0; k < 4 && st.title !== label; k++) {
        pt = await pointOn('a.product.slots.base.object', `base:${m}`);
        if (pt) { await page.mouse.click(pt.x, pt.y); await page.waitForTimeout(200); st = await selState(); }
        if (st.title !== label) await page.waitForTimeout(500);
      }
      baseOk.push({ m, ok: !!pt && st.title === label && st.text === label && st.highlighted > 0 && st.shown, got: st.title || (pt ? 'clicked, nothing selected' : 'no visible point') });
    }
    check(baseOk.every((x) => x.ok), `each mounting base, clicked in the 3D view, is highlighted and labelled with its name: ${baseOk.map((x) => `${x.got || 'nothing'}${x.ok ? '' : ' ✗'}`).join(', ')}`);
    await page.evaluate(async () => { app.store.set({ mounting: 'standard', hepa: 'h99' }); await app.product.ready; });
    await page.waitForTimeout(600);
    let pt = await pointOn("a.product.slots.product.object.getObjectByName('n2')", 'part:n2');
    if (pt) await page.mouse.click(pt.x, pt.y); await page.waitForTimeout(150);
    const body = await selState();
    // the label follows the part when the camera moves
    const follow = await page.evaluate(async () => {
      const a = app, c = a.viewer.camera, t = a.viewer.controls.target, off = c.position.clone().sub(t);
      off.applyAxisAngle(new a.THREE.Vector3(0, 1, 0), 0.5); c.position.copy(t).add(off); a.viewer.controls.update(); a.viewer.render();
      const cur = a.selection.current, w = cur.target.localToWorld(cur.anchorLocal.clone()).project(c), r = a.layerRect = document.getElementById('sel-layer').getBoundingClientRect();
      const ex = (w.x * 0.5 + 0.5) * r.width, ey = (-w.y * 0.5 + 0.5) * r.height, dot = document.querySelector('.sel-dot').style.transform.match(/-?[\d.]+/g).map(Number);
      return { err: Math.hypot(dot[0] + 5 - ex, dot[1] + 5 - ey) };
    });
    check(body.title === 'Unit Body' && body.sub === 'Mist-Fit 550' && body.highlighted > 0 && follow.err < 1.5,
      `a Mist-Fit 550 part, clicked, is highlighted and named from the verified part list ("${body.title}"); the label follows it when the camera turns (${follow.err.toFixed(2)} px)`);
    // HEPA filter: in the filter view the translucent shell lets the click through to the filter; when the option changes
    // the selection moves to the newly shown filter model
    await page.click('#btn-filter-view'); await page.waitForTimeout(300);
    pt = await pointOn('a.product.slots.hepa.object', `hepa:${await page.evaluate(() => app.store.view.selection.hepa)}`);
    if (pt) await page.mouse.click(pt.x, pt.y); await page.waitForTimeout(150);
    const h99 = await selState();
    await page.evaluate(async () => { app.store.set({ hepa: app.store.view.selection.hepa === 'h99' ? 'h95' : 'h99' }); await app.product.ready; }); await page.waitForTimeout(300);
    const h95 = await selState(), onNew = await page.evaluate(() => app.selection.current && app.selection.current.target === app.product.slots.hepa.object && app.selection.current.overlays.length > 0);
    await page.click('#btn-filter-view');
    check(!!pt && h99.title === 'HEPA Filter - High Efficiency Filter' && h95.title === h99.title && /^(95|99)% · /.test(h99.sub) && /^(95|99)% · /.test(h95.sub) && h95.sub !== h99.sub && /in · Mist-Fit 550 option$/.test(h95.sub) && onNew,
      `the HEPA filter is selectable through the filter view; changing the option moves the selection to the new filter ("${h99.title}": ${h99.sub} → ${h95.sub})`);
    // empty space clears the selection
    const empty = await page.evaluate(() => { const r = app.viewer.renderer.domElement.getBoundingClientRect();
      for (let y = r.bottom - 30; y > r.top + 30; y -= 25) for (let x = r.left + 30; x < r.right - 60; x += 40) if (document.elementFromPoint(x, y) === app.viewer.renderer.domElement && !app.selection.pick(x, y)) return { x, y };
      return null; });
    if (empty) await page.mouse.click(empty.x, empty.y); await page.waitForTimeout(150);
    const cleared = await selState();
    check(!!empty && !cleared.sel && !cleared.shown, 'a click on empty space clears the selection and its label');
    // names: every unit part has a verified, readable name (no STEP instance numbers, no technical identifiers)
    const names = await page.evaluate(() => { const u = app.product.slots.product.object, bad = [], seen = new Set(); let n = 0;
      u.traverse((o) => { const l = app.product.labelFor(o); if (!l) return; n++; seen.add(l.title); if (/_|\(\d+\)$|^n\d+$|-\d+$|\.step/i.test(l.title)) bad.push(l.title); });
      return { n, distinct: seen.size, bad }; });
    check(names.n >= 200 && names.bad.length === 0, `${names.n} unit parts carry verified names (${names.distinct} distinct, from the assembly app's part list); none shows a technical identifier${names.bad.length ? ': ' + names.bad.slice(0, 5).join(', ') : ''}`);
    // touch: a tap selects
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: true });
      const tp = await ctx.newPage();
      if (process.env.MF550_GLB) await tp.route('https://opinofaeroex.github.io/**/*.glb', (r) => r.fulfill({ path: process.env.MF550_GLB, headers: { 'access-control-allow-origin': '*', 'content-type': 'model/gltf-binary' } }));
      await tp.route('**/js/config/backend.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const BACKEND = Object.freeze({ url: '', anonKey: '', employeeDomain: 'aeroex.com' });" }));
      await tp.goto(BASE); await tp.waitForFunction(() => window.app && document.getElementById('vp-loading').classList.contains('is-done'), null, { timeout: 120000 }); await tp.waitForTimeout(800);
      const q = await tp.evaluate(() => { const a = app, T = a.THREE, o = a.product.slots.product.object.getObjectByName('n2'), r = a.viewer.renderer.domElement.getBoundingClientRect();
        const c = new T.Box3().setFromObject(o).getCenter(new T.Vector3()).project(a.viewer.camera); return { x: r.left + (c.x * 0.5 + 0.5) * r.width, y: r.top + (-c.y * 0.5 + 0.5) * r.height }; });
      await tp.touchscreen.tap(q.x, q.y); await tp.waitForTimeout(200);
      const ts = await tp.evaluate(() => app.selection.state());
      check(!!ts && ts.title === 'Unit Body', `a tap on a touchscreen selects and labels a part ("${ts && ts.title}")`);
      await ctx.close();
    }

    console.log('\n[7] installation stage bar (real clicks) and labels in the installation view');
    await page.evaluate(async () => { app.store.set({ mounting: 'machine-stand', hepa: 'h99' }); await app.product.ready; });
    await page.evaluate(() => { window.__ko = 'ok'; });              // the knockout-hole preparation confirmed: the stages play
    await page.click('#btn-install'); await page.waitForFunction(() => app.install.active && !document.getElementById('btn-install').disabled, null, { timeout: 120000 }); await page.waitForTimeout(800);
    // the stages play in real time: on this software renderer the full-window view is rendered at half resolution
    await page.evaluate(() => { app.viewer.renderer.setPixelRatio(0.5); app.viewer.resize(); });
    const tops = await page.evaluate(() => ['inst-prev', 'inst-next', 'inst-play', 'inst-replay', 'inst-focus', 'inst-explode', 'inst-exit', 'btn-view-reset', 'vp-exit', 'x-install', ...[...document.querySelectorAll('#inst-steps button')].map((b, i) => (b.id = `stage-chip-${i}`))]
      .map((id) => { const el = document.getElementById(id), r = el.getBoundingClientRect(), top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { id, ok: top === el || el.contains(top) || (el.closest('label') && el.closest('label').contains(top)) }; }));
    check(tops.every((x) => x.ok), `every control over the 3D view receives the click (the canvas is beneath them): ${tops.filter((x) => !x.ok).map((x) => x.id).join(', ') || `all ${tops.length}`}`);
    const chips = [];
    for (let i = 0; i < 5; i++) {
      await page.click(`#stage-chip-${i}`); await page.waitForTimeout(250);
      const a1 = await page.evaluate(() => { const s = app.install.state(); return { stage: s.stage, playing: s.playing, cur: document.querySelector('#inst-steps [aria-current="step"]').dataset.step, title: document.getElementById('inst-title').textContent }; });
      await page.evaluate(() => app.install.done()); const a2 = await page.evaluate(() => { const s = app.install.state(); return { finished: s.finished, playing: s.playing }; });
      chips.push(a1.stage === i && a1.playing && Number(a1.cur) === i && a2.finished && !a2.playing);
    }
    check(chips.every(Boolean), 'each of the five stage buttons shows its own stage at once and plays that stage\u2019s animation to its end');
    await page.click('#inst-prev'); await page.waitForTimeout(200); const pv = await page.evaluate(() => app.install.stage);
    await page.click('#inst-next'); await page.waitForTimeout(200); const nx = await page.evaluate(() => app.install.stage);
    await page.evaluate(() => app.install.done());
    check(pv === 3 && nx === 4, 'Previous and Next step through the stages');
    await page.click('#inst-play'); await page.waitForTimeout(1200);
    const pl = await page.evaluate(() => { const s = app.install.state(); return { stage: s.stage, seq: s.sequence, playing: s.playing, btn: document.getElementById('inst-play').textContent, prog: Number(document.getElementById('inst-progress').getAttribute('aria-valuenow')) }; });
    await page.click('#inst-play'); await page.waitForTimeout(500);
    const pa = await page.evaluate(() => { const s = app.install.state(); return { playing: s.playing, t: s.t, btn: document.getElementById('inst-play').textContent }; });
    await page.waitForTimeout(500); const pa2 = await page.evaluate(() => app.install.t);
    await page.click('#inst-play'); await page.waitForTimeout(600);
    const re = await page.evaluate(() => { const s = app.install.state(); return { playing: s.playing, t: s.t, btn: document.getElementById('inst-play').textContent }; });
    check(pl.stage === 0 && pl.seq && pl.playing && pl.btn === 'Pause' && pl.prog > 0 && !pa.playing && pa.btn === 'Resume' && Math.abs(pa2 - pa.t) < 1e-6 && re.playing && re.t > pa.t && re.btn === 'Pause',
      `Play runs the whole installation from stage 1 (progress ${pl.prog} %), Pause stops it in place, Resume continues`);
    await page.click('#stage-chip-2'); await page.waitForTimeout(1500);
    const t1 = await page.evaluate(() => app.install.t);
    await page.click('#inst-replay'); await page.waitForTimeout(150);
    const t2 = await page.evaluate(() => ({ t: app.install.t, stage: app.install.stage, playing: app.install.playing }));
    check(t1 > 1 && t2.t < 0.6 && t2.stage === 2 && t2.playing, `Replay restarts the current stage (${t1.toFixed(1)} s → ${t2.t.toFixed(2)} s)`);
    // a component clicked while the stage plays: selected and labelled, the playback and the camera carry on
    await page.waitForTimeout(900);
    const bp = await pointOn('a.product.slots.base.object', 'base:machine-stand');
    if (bp) await page.mouse.click(bp.x, bp.y);
    const during = await page.evaluate(() => ({ sel: app.selection.state(), playing: app.install.playing, auto: app.install.autoCamera }));
    await page.waitForTimeout(400);
    const track = await page.evaluate(() => { const a = app, cur = a.selection.current; if (!cur) return { err: 99 }; a.viewer.render(); const w = cur.target.localToWorld(cur.anchorLocal.clone()).project(a.viewer.camera), r = document.getElementById('sel-layer').getBoundingClientRect();
      const dot = document.querySelector('.sel-dot').style.transform.match(/-?[\d.]+/g).map(Number); return { err: Math.hypot(dot[0] + 5 - (w.x * 0.5 + 0.5) * r.width, dot[1] + 5 - (-w.y * 0.5 + 0.5) * r.height) }; });
    check(!!bp && during.sel && during.sel.title === 'Machine Stand' && during.playing && during.auto && track.err < 1.5,
      `a base clicked while it is being installed is labelled "${during.sel && during.sel.title}"; the stage keeps playing, the camera keeps following, the label moves with the base (${track.err.toFixed(2)} px)`);
    await page.evaluate(() => app.install.done());
    const mp = await pointOn('a.install.machine', 'machine');
    if (mp) await page.mouse.click(mp.x, mp.y); await page.waitForTimeout(150);
    const cnc = await selState();
    check(!!mp && cnc.title === 'CNC Machine' && cnc.text === 'CNC Machine' && !/STEP|TT1800|_/.test(cnc.text + cnc.sub) && cnc.highlighted > 10,
      `the CNC machine, clicked, is highlighted and labelled exactly "${cnc.title}" (no file or mesh name)`);
    // hidden objects cannot be selected: at stage 1 the base is not there
    await page.click('#stage-chip-0'); await page.evaluate(() => app.install.done());
    const hidden = await page.evaluate(() => { const a = app, T = a.THREE, b = a.product.slots.base.object, r = a.viewer.renderer.domElement.getBoundingClientRect(); b.updateMatrixWorld(true);
      const c = new T.Vector3().setFromMatrixPosition(b.matrixWorld).project(a.viewer.camera), x = r.left + (c.x * 0.5 + 0.5) * r.width, y = r.top + (-c.y * 0.5 + 0.5) * r.height, h = a.selection.pick(x, y);
      return { visible: b.visible, key: h ? h.key : null }; });
    check(!hidden.visible && hidden.key !== 'base:machine-stand', `a hidden object cannot be selected (stage 1, where the base is not installed yet: ${hidden.key || 'nothing'} under the cursor)`);
    // the user turns the view: the camera stops following; Refocus brings it back
    const cv = await page.evaluate(() => { const r = app.viewer.renderer.domElement.getBoundingClientRect(); for (let y = r.top + r.height * 0.5; y < r.bottom - 40; y += 20) for (let x = r.left + r.width * 0.75; x < r.right - 40; x += 20) if (document.elementFromPoint(x, y) === app.viewer.renderer.domElement) return { x, y }; return null; });
    await page.mouse.move(cv.x, cv.y); await page.mouse.down(); await page.mouse.move(cv.x - 80, cv.y - 10, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(200);
    const moved = await page.evaluate(() => ({ auto: app.install.autoCamera, pressed: document.getElementById('inst-focus').getAttribute('aria-pressed') }));
    await page.click('#inst-focus'); await page.waitForTimeout(900);
    const ref = await page.evaluate(() => { const a = app, want = a.install.stagePose(a.install.stage, a.install.t); return { auto: a.install.autoCamera, pressed: document.getElementById('inst-focus').getAttribute('aria-pressed'), err: a.viewer.camera.position.distanceTo(want.position) }; });
    check(!moved.auto && moved.pressed === 'false' && ref.auto && ref.pressed === 'true' && ref.err < 0.05, `turning the view stops the stage camera; Refocus brings the camera back to the stage (${(ref.err * 1000).toFixed(0)} mm)`);
    await page.click('#inst-exit'); await page.waitForFunction(() => !app.install.active);
    await page.evaluate(() => { app.viewer.renderer.setPixelRatio(1); app.viewer.resize(); });
    await page.evaluate(() => app.expanded.set(false, { animate: false }));
    check(errors.length === 0, `no page errors ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ''}`);

    console.log('\n[3] selectors, keyboard, reset, address');
    const s = await page.evaluate(async () => {
      const a = app, $ = (q) => document.querySelector(q), out = {};
      // v0.9: the bottom strip is gone; the top cards are the selector (the bar over the large view is the same store)
      out.noStrip = !$('.carousel') && !$('#car-track') && !$('#car-prev') && !$('#car-next') && !/Standard Base[\s\S]*Pedestal Stand/.test(document.querySelector('.config').innerText);
      $('#vp-mounts [data-mounting="floor-stand"]').click();
      out.carToTop = $('#mount-top [aria-checked="true"]').dataset.mounting === 'floor-stand' && a.store.view.selection.mounting === 'floor-stand';
      const t = $('#mount-top [data-mounting="pedestal"]'); t.click(); t.focus();
      t.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      out.key = a.store.view.selection.mounting; out.focus = document.activeElement.dataset.mounting;
      a.store.set({ hepa: 'h99', carbon: true }); $('#btn-reset').click(); out.reset = a.store.key;
      const B = (id) => document.getElementById(id);
      out.disabled = ['btn-quote', 'btn-save', 'btn-saved'].every((id) => B(id).disabled && /backend/i.test(B(id).title)) && /backend not connected/i.test(B('session-chip').textContent)
        && B('btn-send-video').disabled && /being revised/i.test(B('btn-send-video').title) && !B('btn-install').disabled && !B('btn-ar').disabled;
      return out;
    });
    check(s.noStrip && s.carToTop,
      'one mounting selector at the top: the bottom strip (Standard Base, Pedestal Stand, …) is removed; the bar over the large view and the top cards are one selection');
    check(s.key === 'offset-pedestal' && s.focus === 'offset-pedestal' && s.reset === 'MF550-STD-H95-C0' && s.disabled,
      'arrow keys move the mounting selection (radio group); Reset Configuration returns to MF550-STD-H95-C0; without the backend, Save / Quote / Saved are disabled and say why; SEND VIDEO is disabled while the installation videos are revised (says so); installation and AR are available');
    check(errors.length === 0, `no page errors ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ''}`);
    await page.close();

    const d1 = await openPage(browser, { width: 1600, height: 900 }, '#/configure/MF550-SIDE-H99-C1');
    const addr = await d1.page.evaluate(() => ({ key: app.store.key, top: document.querySelector('#mount-top [aria-checked="true"]').dataset.mounting, carbon: document.querySelector('#opt-carbon .is-on').dataset.value }));
    await d1.page.close();
    const d2 = await openPage(browser, { width: 1600, height: 900 }, '#/configure/MF550-ROOF-H99-C1');
    const bad = await d2.page.evaluate(() => app.store.key);
    await d2.page.close();
    check(addr.key === 'MF550-SIDE-H99-C1' && addr.top === 'side-mount' && addr.carbon === 'true' && bad === 'MF550-STD-H95-C0',
      'a configuration opens from its address (#/configure/MF550-SIDE-H99-C1); an unknown key in the address falls back to the default');

    console.log('\n[4] layout');
    for (const [w, h, label] of [[2560, 1340, 'large'], [1920, 1000, 'full HD'], [1600, 900, 'desktop'], [1392, 706, 'the Configurator_ModifyScale window'], [1366, 768, 'laptop'], [1280, 640, 'short laptop'], [1024, 1366, 'tablet portrait'], [820, 1180, 'small tablet']]) {
      const { page: p, errors: e } = await openPage(browser, { width: w, height: h });
      const L = await p.evaluate(() => {
        const R = (s) => document.querySelector(s).getBoundingClientRect();
        const hit = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
        const parts = ['#mount-top', '.side-left', '#viewport', '.side-right'].map(R);
        let overlaps = 0; for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) if (hit(parts[i], parts[j])) overlaps++;
        const v = R('#viewport'), cards = [...document.querySelectorAll('#mount-top .mcard')].length, c6 = [...document.querySelectorAll('#vp-mounts .mcard')].length;
        const fits = document.documentElement.scrollHeight <= innerHeight + 1;
        const vis = (s) => { const r = R(s); return r.bottom <= innerHeight + 1 && r.top >= 0; };
        const allVisible = ['#panel-carbon', '#viewport', '#btn-save', '#btn-quote', '#sum-key'].every(vis);
        const mt = document.getElementById('mount-top'), topFits = mt.scrollHeight <= mt.clientHeight && mt.scrollWidth <= mt.clientWidth + 1;
        return { overlaps, allVisible, topFits, u: document.documentElement.dataset.fit, hscroll: document.documentElement.scrollWidth > innerWidth + 1, vw: Math.round(v.width), vh: Math.round(v.height), cards, c6, fits,
          canvas: document.querySelector('#viewport canvas').getBoundingClientRect().height - v.height };
      });
      const desktop = w >= 1181;
      check(L.overlaps === 0 && !L.hscroll && L.cards === 6 && L.c6 === 6 && L.vh >= (desktop ? 230 : 320) && Math.abs(L.canvas) < 1 && (!desktop || (L.fits && L.allVisible && L.topFits)) && e.length === 0,
        `${label} ${w}×${h}: no overlapping panels, no sideways page scroll, all six mounting cards in both selectors${desktop ? ' (top row without a scrollbar)' : ''}, 3D view ${L.vw}×${L.vh} px${desktop ? `, everything on one screen incl. the 3D view and all actions (UI scale ${L.u})` : ', the page scrolls (one column)'}`);
      await p.close();
    }
  } finally {
    await browser.close();
    server.kill();
  }
  console.log(failures ? `\n${failures} check(s) failed, ${passed} passed` : `\nAll ${passed} checks passed`);
  process.exit(failures ? 1 : 0);
})();
