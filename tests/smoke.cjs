/**
 * End-to-end checks of the Mist-Fit 550 sales configurator (Phase 2 + 2b).
 *
 *   npm test                                 # serves the app locally, runs headless Chromium
 *   MF550_GLB=/path/to/MF-550-210-B_GROUPED_ASSEMBLY.glb npm test    # use a local copy of the Mist-Fit 550 model
 *
 * Covers: the catalog (24 configurations, keys), every configuration through the real controls (summary, key, both
 * mounting selectors, address, 3D scene slots, no duplicates, no reload, camera kept), carousel arrows, keyboard,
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
      return { n: all.length, unique: new Set(keys).size, round: all.every((x) => { const p = c.parseKey(c.configKey(x)); return p && p.mounting === x.mounting && p.hepa === x.hepa && p.carbon === x.carbon; }),
        mountings: [...new Set(all.map((x) => x.mounting))], hepa: [...new Set(all.map((x) => x.hepa))], carbon: [...new Set(all.map((x) => x.carbon))],
        bad: bad.every((x) => x === null), example: c.configKey({ mounting: 'offset-pedestal', hepa: 'h99', carbon: true }),
        refused: app.store.set({ mounting: 'roof' }) === false && app.store.set({ hepa: 'h90' }) === false && app.store.key === 'MF550-STD-H95-C0' };
    });
    check(cat.n === 24 && cat.unique === 24 && cat.round && cat.bad && cat.mountings.length === 6 && cat.mountings.includes('offset-pedestal') && cat.hepa.length === 2 && cat.carbon.length === 2,
      `24 configurations generated from one catalog (6 mountings incl. Offset Pedestal × 2 HEPA × 2 carbon), 24 distinct keys, every key parses back to its configuration, malformed keys refused`);
    check(cat.example === 'MF550-OFFPED-H99-C1' && cat.refused, `deterministic keys (Offset Pedestal, HEPA 99 %, carbon → ${cat.example}); an unknown mounting or HEPA value is refused and the state is unchanged`);

    console.log('\n[2] all 24 configurations through the controls');
    const r = await page.evaluate(async () => {
      const a = app, $ = (s) => document.querySelector(s), wait = (ms) => new Promise((res) => setTimeout(res, ms));
      const loads0 = a.library.loads, out = []; let filterMoves = 0, mountMoves = 0;
      for (const cfg of a.catalog.allConfigurations()) {
        const m0 = a.viewer.moves;
        $(`#mount-top [data-mounting="${cfg.mounting}"]`).click(); await a.product.ready;
        const m1 = a.viewer.moves; mountMoves += m1 - m0;
        $(`#opt-hepa [data-value="${cfg.hepa}"]`).click();
        $(`#opt-carbon [data-value="${cfg.carbon}"]`).click();
        await a.product.ready; await wait(20);
        filterMoves += a.viewer.moves - m1;
        const key = a.catalog.configKey(cfg), view = a.catalog.resolve(cfg), sc = a.product.inspect();
        const top = [...document.querySelectorAll('#mount-top [aria-checked="true"]')].map((b) => b.dataset.mounting);
        const car = [...document.querySelectorAll('#car-track [aria-checked="true"]')].map((b) => b.dataset.mounting);
        out.push({ key, ok: a.store.key === key && $('#sum-key').textContent === key && location.hash === `#/configure/${key}`
          && $('#sum-mounting').firstChild.textContent === view.labels.mounting && $('#sum-kits').textContent === view.labels.kits && $('#sum-hepa').textContent === view.labels.hepa.replace('HEPA ', '') && $('#sum-carbon').textContent === view.labels.carbon
          && top.join() === cfg.mounting && car.join() === cfg.mounting
          && $(`#opt-hepa [data-value="${cfg.hepa}"]`).classList.contains('is-on') && document.querySelectorAll('#opt-hepa .is-on').length === 1
          && $(`#opt-carbon [data-value="${cfg.carbon}"]`).classList.contains('is-on') && document.querySelectorAll('#opt-carbon .is-on').length === 1
          && sc.slots.product === 'mf550' && sc.assets.length === new Set(sc.assets).size && sc.children <= 4
          && Object.entries(sc.slots).every(([s, id]) => (id === null) === !(view.slots[s] && view.slots[s].status === 'available')),
        pendingShown: view.pending.every((p) => $('#sum-pending').textContent.includes(a.catalog.ASSETS[p].label)) && !$('#vp-pending').hidden === view.pending.length > 0 });
      }
      const loads1 = a.library.loads;
      for (const m of ['standard', 'machine-stand', 'pedestal', 'floor-stand']) { a.store.set({ mounting: m }); await a.product.ready; }
      return { out, filterMoves, mountMoves, firstLoads: loads1 - loads0, reloads: a.library.loads - loads1, changes: a.store.changes };
    });
    const okAll = r.out.filter((x) => x.ok).length;
    check(r.out.length === 24 && okAll === 24,
      `every one of the 24 configurations set through the top cards and the HEPA / carbon radios: summary, configuration ID, address, both mounting selectors and the radios all show it (${okAll}/24)${okAll < 24 ? ' — failing: ' + r.out.filter((x) => !x.ok).map((x) => x.key).join(', ') : ''}`);
    check(r.out.every((x) => x.pendingShown), 'assets not supplied yet (HEPA elements, carbon unit) are named as "3D model pending" in the summary and over the 3D view for every configuration (no stand-in geometry)');
    check(r.firstLoads === 5 && r.reloads === 0 && r.filterMoves === 0 && r.mountMoves === 5,
      `3D scene: one object per slot, no duplicates after ${r.changes} changes; each base model loaded once (${r.firstLoads} new, ${r.reloads} reloads on revisits); a filter change never moves the camera, a mounting change re-frames once (${r.mountMoves}× for 5 changes)`);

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

    console.log('\n[3] selectors, keyboard, reset, address');
    const s = await page.evaluate(async () => {
      const a = app, $ = (q) => document.querySelector(q), out = {};
      $('#car-track [data-mounting="floor-stand"]').click();
      out.carToTop = $('#mount-top [aria-checked="true"]').dataset.mounting === 'floor-stand' && a.store.view.selection.mounting === 'floor-stand';
      $('#car-next').click(); out.next = a.store.view.selection.mounting;
      $('#car-next').click(); out.wrap = a.store.view.selection.mounting;
      $('#car-prev').click(); out.prev = a.store.view.selection.mounting;
      const t = $('#mount-top [data-mounting="pedestal"]'); t.click(); t.focus();
      t.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      out.key = a.store.view.selection.mounting; out.focus = document.activeElement.dataset.mounting;
      a.store.set({ hepa: 'h99', carbon: true }); $('#btn-reset').click(); out.reset = a.store.key;
      out.disabled = ['btn-quote', 'btn-install', 'btn-ar', 'btn-video', 'btn-save'].every((id) => document.getElementById(id).disabled && /Phase/.test(document.getElementById(id).title));
      return out;
    });
    check(s.carToTop && s.next === 'machine-stand' && s.wrap === 'standard' && s.prev === 'machine-stand',
      'the bottom carousel and the top cards are one selection: a carousel card selects the top card too; the arrows step through the six mountings and wrap around');
    check(s.key === 'offset-pedestal' && s.focus === 'offset-pedestal' && s.reset === 'MF550-STD-H95-C0' && s.disabled,
      'arrow keys move the mounting selection (radio group); Reset Configuration returns to MF550-STD-H95-C0; quote, installation, AR, video and save stay disabled with their phase named');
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
        const parts = ['#mount-top', '.side-left', '#viewport', '.side-right', '.carousel'].map(R);
        let overlaps = 0; for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) if (hit(parts[i], parts[j])) overlaps++;
        const v = R('#viewport'), cards = [...document.querySelectorAll('#mount-top .mcard')].length, c6 = [...document.querySelectorAll('#car-track .ccard')].length;
        const fits = document.documentElement.scrollHeight <= innerHeight + 1;
        const vis = (s) => { const r = R(s); return r.bottom <= innerHeight + 1 && r.top >= 0; };
        const allVisible = ['#panel-carbon', '.carousel', '#btn-save', '#btn-quote', '#sum-key'].every(vis);
        return { overlaps, allVisible, u: document.documentElement.dataset.fit, hscroll: document.documentElement.scrollWidth > innerWidth + 1, vw: Math.round(v.width), vh: Math.round(v.height), cards, c6, fits,
          canvas: document.querySelector('#viewport canvas').getBoundingClientRect().height - v.height };
      });
      const desktop = w >= 1181;
      check(L.overlaps === 0 && !L.hscroll && L.cards === 6 && L.c6 === 6 && L.vh >= (desktop ? 230 : 320) && Math.abs(L.canvas) < 1 && (!desktop || (L.fits && L.allVisible)) && e.length === 0,
        `${label} ${w}×${h}: no overlapping panels, no sideways page scroll, all six mounting cards in both selectors, 3D view ${L.vw}×${L.vh} px${desktop ? `, everything on one screen incl. the carousel and all actions (UI scale ${L.u})` : ', the page scrolls (one column)'}`);
      await p.close();
    }
  } finally {
    await browser.close();
    server.kill();
  }
  console.log(failures ? `\n${failures} check(s) failed, ${passed} passed` : `\nAll ${passed} checks passed`);
  process.exit(failures ? 1 : 0);
})();
