/**
 * v1.0 checks: the knockout-hole preparation before every new installation, the blue turning arrow on every bolt of
 * all six bases (the tool does not spin), the machine X-ray during the base-to-roof stage of the roof-bolted bases, the
 * Machine Stand fixed to the roof (6 bolts from the Adjustable Stand drawing, its tray set in place afterwards), the
 * filtration demonstration starting by itself after a played installation (and reset by a base change), the three
 * contaminants (brown stopped at Stage 1, yellow at Stage 2 with exactly 1 in 10 draining back, grey at the HEPA filter,
 * blue clean air), the access door and door frame out of the way of filter stages 1 and 2, the Pre-Filtration System
 * option, the HEPA title and no drawing titles or part numbers on screen.
 *
 *   node tests/v10.cjs        (MF550_GLB=<local unit GLB> to avoid the network; ONLY=K,A,X,M,F,P,D,C,T to run some sections)
 */
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(path.join(execFileSync('npm', ['root', '-g']).toString().trim(), 'playwright'))); }

const ROOT = path.join(__dirname, '..');
const PORT = 9530 + Math.floor(Math.random() * 100);
const BASE = `http://127.0.0.1:${PORT}/`;
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
const run = (k) => !ONLY || ONLY.includes(k);
let failures = 0, passed = 0;
const check = (ok, msg) => { if (ok) passed++; else failures++; console.log(`  ${ok ? '✓' : '✗'} ${msg}`); };
const BASES = ['standard', 'pedestal', 'offset-pedestal', 'side-mount', 'floor-stand', 'machine-stand'];
const ROOF = ['standard', 'pedestal', 'offset-pedestal', 'machine-stand'];
const SHOTS = process.env.SHOTS || '';

async function openPage(browser, { viewport = { width: 1600, height: 900 }, hash = '#/configure/MF550-STD-H95-C0' } = {}) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  if (process.env.MF550_GLB) await page.route('https://opinofaeroex.github.io/**/*.glb', (r) => r.fulfill({ path: process.env.MF550_GLB, headers: { 'access-control-allow-origin': '*', 'content-type': 'model/gltf-binary' } }));
  await page.route('**/js/config/backend.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const BACKEND = Object.freeze({ url: '', anonKey: '', employeeDomain: 'aeroex.com' });" }));
  await page.goto(BASE + hash);
  await page.waitForFunction(() => window.app && document.getElementById('vp-loading').classList.contains('is-done'), null, { timeout: 120000 });
  await page.evaluate(() => {
    app.stage.auto = false;
    // helpers used by the checks (test-side only)
    window.T = {
      wait: (ms) => new Promise((r) => setTimeout(r, ms)),
      ko: () => document.getElementById('ko-dlg').open,
      async until(fn, ms = 60000) { const t0 = performance.now(); while (!fn() && performance.now() - t0 < ms) await T.wait(25); return fn(); },
      /** Open the installation view; answer the knockout dialog with 'ok' or 'cancel'; the hardware ready. */
      async enter(answer = 'cancel') {
        document.getElementById('btn-install').click();
        await T.until(() => app.install.active && T.ko());
        const asked = T.ko(), playingBefore = app.install.playing;
        document.getElementById(answer === 'ok' ? 'ko-ok' : 'ko-cancel').click();
        await T.wait(50); await app.install.hardwareReady;
        return { asked, playingBefore };
      },
      async exit() { if (app.filtration.active) app.filtration.close(); if (app.install.active) app.install.exit(); if (T.ko()) document.getElementById('ko-cancel').click(); await T.wait(30); },
      async base(m) { app.store.set({ mounting: m }); await app.product.ready; await T.wait(30); if (app.install.active) { await T.until(() => app.install.shownMounting === m); await app.install.hardwareReady; } },
      pose(stage, t) { const I = app.install; I.pause(false); I.loopId = (I.loopId || 0) + 1; I.stage = stage; I.t = t; I.autoCamera = false; I.apply({ camera: false }); I.emit(); return I.state(); },
    };
  });
  return { page, errors };
}

(async () => {
  const server = spawn(process.execPath, [path.join(ROOT, 'tools/serve.mjs'), '--root', ROOT, '--port', String(PORT), '--host', '127.0.0.1'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 900));
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    // ----------------------------------------------------------------------------------------------------------------
    if (run('K')) {
      console.log('\n[K] knockout-hole preparation before every new installation');
      const { page, errors } = await openPage(browser);
      const K = await page.evaluate(async () => {
        const a = app, I = a.install, out = {};
        const e1 = await T.enter('cancel');
        out.first = { asked: e1.asked, playing: e1.playingBefore, title: document.getElementById('ko-title').textContent, text: document.getElementById('ko-text').textContent, ok: document.getElementById('ko-ok').textContent };
        out.afterCancel = { ko: T.ko(), playing: I.playing, stage: I.stage };
        document.getElementById('inst-play').click(); await T.wait(80);
        out.playAsks = { ko: T.ko(), playing: I.playing };
        document.getElementById('ko-ok').click(); await T.wait(150);
        out.afterOk = { ko: T.ko(), playing: I.playing, stage: I.stage, seq: I.sequence };
        I.pause(); document.querySelector('#inst-steps button[data-step="2"]').click(); await T.wait(80);
        out.sameProcess = { ko: T.ko(), stage: I.stage, playing: I.playing };
        const p0 = I.process;
        a.store.set({ mounting: 'pedestal' }); await a.product.ready; await T.until(() => T.ko(), 10000);
        out.baseChange = { ko: T.ko(), process: I.process - p0, stage: I.stage, t: I.t, playing: I.playing };
        document.getElementById('ko-ok').click(); await T.wait(150);
        out.afterOk2 = { playing: I.playing, stage: I.stage, seq: I.sequence };
        await T.exit();
        const e2 = await T.enter('cancel'); out.reenter = e2.asked;
        out.stages = I.state().steps.length;
        await T.exit();
        return out;
      });
      check(K.first.asked && !K.first.playing && K.first.title === 'Installation Preparation – CNC Knockout Hole' && K.first.text === 'Before installing the Mist-Fit 550 mounting base, locate the knockout hole on the CNC Machine where the base will be installed. If a suitable knockout hole is not available, one must be created in the appropriate location before proceeding with the installation.' && K.first.ok === 'Understood – Continue',
        `View Installation shows "${K.first.title}" with the required message and an "${K.first.ok}" button before anything plays`);
      check(!K.afterCancel.ko && !K.afterCancel.playing && K.playAsks.ko && !K.playAsks.playing, 'without the acknowledgement nothing plays: Cancel closes it, and Play asks again first');
      check(!K.afterOk.ko && K.afterOk.playing && K.afterOk.stage === 0 && K.afterOk.seq, 'Understood – Continue starts the installation from stage 1');
      check(!K.sameProcess.ko && K.sameProcess.stage === 2 && K.sameProcess.playing, 'within the same installation it is not asked again (a stage button plays at once)');
      check(K.baseChange.ko && K.baseChange.process === 1 && K.baseChange.stage === 0 && K.baseChange.t === 0 && !K.baseChange.playing && K.afterOk2.playing && K.afterOk2.seq && K.reenter,
        'a base change starts a new installation: stage 1, paused, the warning again; opening the view again asks again');
      check(K.stages === 5, 'the warning is not part of the installation timeline: the five engineering stages are unchanged');
      check(errors.length === 0, `no page errors ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ''}`);
      await page.close();
    }

    // ----------------------------------------------------------------------------------------------------------------
    if (run('A') || run('X') || run('M') || run('T')) {
      console.log('\n[A] blue turning arrow on every bolt, all six bases; [X] machine X-ray; [M] Machine Stand roof fixing; [T] texts');
      const { page, errors } = await openPage(browser);
      await page.evaluate(async () => { await T.enter('cancel'); T.pose(0, 1); let c = 0; app.install.machine.traverse((o) => { if (o.isMesh && o.material && o.material.transparent && o.material.opacity < 0.5 && !o.name.startsWith('DEMO_Hose')) c++; }); window.T.glass = c; });
      const rows = [];
      for (const m of BASES) {
        rows.push(await page.evaluate(async (m) => {
          const a = app, I = a.install, THREE = a.THREE; await T.base(m); if (T.ko()) document.getElementById('ko-cancel').click();
          const H = I.hw, out = { m, joints: [], xray: {}, texts: [] };
          const worldQ = (o) => o.getWorldQuaternion(new THREE.Quaternion()), worldP = (o) => o.getWorldPosition(new THREE.Vector3());
          for (const st of [2, 3]) for (const j of H.joints(st)) {
            const s = j.s, parentQ = worldQ(s.parent);
            let arrows = 0, aligned = 0, around = 0, cw = 0, boltCw = 0, still = 0, n = 0;
            for (const x of s.ops) {
              const d = x.drive, into = d.out.clone().negate().applyQuaternion(parentQ).normalize();
              const at = (f) => I.hw.start(st) + j.t0 + x.tDrive + f * x.driveDur;
              const sample = (f) => {
                T.pose(st, at(f));
                const tool = Object.values(s.tools).find((tt) => tt.g.visible);
                const turned = x.side === 'nut' ? x.nutG : x.boltG;
                return { vis: s.arrow.visible, col: s.arrow.userData.mat.color.getHex(), p: worldP(s.arrow), q: worldQ(s.arrow), tq: tool ? tool.g.quaternion.clone() : null, tm: tool ? tool.movers.map((mv) => mv.o.matrix.elements.slice()) : [], fq: worldQ(turned), hex: worldP(turned) };
              };
              const A = sample(0.3), B = sample(0.6); n++;
              if (A.vis && B.vis && A.col === 0x2f8fff) arrows++;
              if (new THREE.Vector3(0, 0, 1).applyQuaternion(A.q).dot(into) > 0.999) aligned++;
              // the arrow is on the turned element's axis, at its hex (within a few mm along the axis)
              const off = A.p.clone().sub(A.hex), along = off.dot(into), radial = off.clone().addScaledVector(into, -along).length();
              if (radial < 1e-3 && Math.abs(along) < 0.03) around++;
              const turn = (q0, q1) => { const r = q1.clone().multiply(q0.clone().invert()); const ang = 2 * Math.acos(Math.min(1, Math.abs(r.w))); const ax = new THREE.Vector3(r.x, r.y, r.z).multiplyScalar(Math.sign(r.w) || 1); return ax.lengthSq() > 1e-12 ? Math.sign(ax.dot(into)) * ang : 0; };
              if (turn(A.q, B.q) > 0.3) cw++;
              if (turn(A.fq, B.fq) > 0.05) boltCw++;
              const sameTool = A.tq && B.tq && A.tq.angleTo(B.tq) < 1e-6 && A.tm.every((e, k) => e.every((v, i) => Math.abs(v - B.tm[k][i]) < 1e-9));
              if (sameTool || x.tool === 'hand') still++;
            }
            T.pose(st, I.durOf(st));
            const end = H.jointStates[j.id];
            out.joints.push({ id: j.id, n, arrows, aligned, around, cw, boltCw, still, fastened: end && end.installed === end.total, tools: [...new Set(s.ops.map((x) => x.tool))], hand: s.ops.filter((x) => x.tool === 'hand').length, oneArrow: !!s.arrow });
          }
          // X-ray: early in the base stage (before any tool works inside the machine) and in the other stages
          for (const [k, st, t] of [['s1', 0, 1], ['s2early', 2, 2.0], ['s2end', 2, I.durOf(2)], ['s3late', 3, 2.0], ['s4', 4, 1]]) { T.pose(st, t); out.xray[k] = +(I.xrayK || 0).toFixed(3); }
          const transparent = () => { let c = 0; I.machine.traverse((o) => { if (o.isMesh && o.material && o.material.transparent && o.material.opacity < 0.5 && !o.name.startsWith('DEMO_Hose')) c++; }); return c; };
          T.pose(0, 1); out.restored = transparent() - T.glass;           // the machine's own see-through parts (windows) excluded
          // texts of every stage (card, hardware panel, labels pinned in 3D during the fastening)
          for (let st = 0; st < 5; st++) {
            const ts = st === 2 || st === 3 ? [1, I.hw.start(st) + 1.0, I.hw.start(st) + 6] : [1];
            for (const t of ts) { T.pose(st, t); a.viewer.render(); await T.wait(10); out.texts.push(document.getElementById('inst-card').innerText + '\n' + document.getElementById('tag-layer').innerText); }
          }
          if (m === 'machine-stand') {
            const holes = (await (await fetch('data/hardware/holes.json')).json()).mountings['machine-stand'].stand.holes;
            const s = I.hw.built.seqs.stand, J = I.hw.joints(2);
            const seats = s.ops.map((x) => x.seat.toArray()), match = holes.every((h) => seats.some((p) => Math.hypot(p[0] - h.bearing[0], p[1] - h.bearing[1], p[2] - h.bearing[2]) < 1e-6));
            const base = J.find((j) => j.id === 'base');
            const tray = (stage, t) => { T.pose(stage, t); return I.hw.built.placed.map((p) => ({ vis: p.o.visible, dy: +(p.o.position.y - p.p.y).toFixed(4) })); };
            out.ms = {
              order: J.map((j) => j.id).join(','), n: s.ops.length, match, washer: s.ops.every((x) => x.washer === 'nut' && x.nutKind === 'machine' && x.farWasherAt && x.nutAt),
              nutsInside: s.ops.every((x) => x.nutAt.y < x.seat.y - 0.0015),
              trayDuringStand: tray(2, I.hw.start(2) + 3), trayDropping: tray(2, I.hw.start(2) + base.t0 - 0.6), trayPlaced: tray(2, I.hw.start(2) + base.t0 + 0.5), trayLater: tray(4, 1),
              flags: (I.hw.built.data.flags || []).map((f) => f.title), rows: I.hw.items().filter((r) => r.group === 'stand' && r.role).map((r) => `${r.qty || ''} ${r.name}`.trim()),
            };
            T.pose(2, I.hw.start(2) + 3); out.ms.text = document.getElementById('inst-text').textContent;
          }
          return out;
        }, m));
        const r = rows[rows.length - 1];
        for (const j of r.joints) {
          check(j.oneArrow && j.arrows === j.n && j.aligned === j.n && j.around === j.n && j.cw === j.n,
            `${r.m} · ${j.id}: a blue arrow around each of the ${j.n} fasteners while it is tightened, across the bolt axis, turning clockwise seen from the tool side (${j.arrows}/${j.aligned}/${j.around}/${j.cw})`);
          check(j.still === j.n && j.boltCw === j.n && j.fastened,
            `${r.m} · ${j.id}: the ${j.tools.join(' / ')} holds still on the fastener (no spinning tool) while the bolt or nut turns home (tightening sense), every fastener seated at the end`);
        }
        if (ROOF.includes(r.m)) check(r.xray.s1 === 0 && r.xray.s2early === 1 && r.xray.s2end === 1 && r.xray.s3late === 0 && r.xray.s4 === 0 && r.restored === 0,
          `${r.m}: the CNC machine is in X-ray for the whole base-to-roof stage (in at the start, still on at its end), normal again from the next stage on (materials restored)`);
        else check(r.xray.s2early === 0 && r.xray.s1 === 0 && r.xray.s4 === 0 && r.restored === 0, `${r.m}: no X-ray stage (not bolted through the roof); materials restored`);
        const bad = r.texts.map((t) => (t.match(/M05S|M10S|MF55-|MF05-|099M|\bERP\b|CS-\d|drawing|agreed|to be confirmed|TT1800|AEROEX kit|\bkit\b/i) || [])[0]).filter(Boolean);
        check(bad.length === 0 && r.texts.length >= 9, `${r.m}: no drawing titles, part numbers or internal notes in any stage text, hardware panel or label (${r.texts.length} views${bad.length ? `; found: ${[...new Set(bad)].join(', ')}` : ''})`);
      }
      const ms = rows.find((x) => x.m === 'machine-stand').ms;
      check(ms.order === 'stand,base' && ms.n === 6 && ms.match && ms.washer && ms.nutsInside && ms.rows.slice(0, 3).join('|') === '6 Hex flange bolt 1/4-20 × 3/4|6 Bonded sealing washer 1/4 × 5/8|6 Hex nut 1/4-20' && /Cordless drill|ratchet/.test(ms.rows[3]),
        `Machine Stand: first the stand feet to the roof — 6 bolts at the 6 foot holes measured in the kit CAD, sealing washers and hex nuts inside the machine (the Adjustable Stand drawing) — then its tray (${ms.order})`);
      check(ms.trayDuringStand.every((p) => !p.vis) && ms.trayDropping.every((p) => p.vis && p.dy > 0) && ms.trayPlaced.every((p) => p.vis && p.dy === 0) && ms.trayLater.every((p) => p.vis && p.dy === 0),
        'Machine Stand: its tray is not there while the feet are bolted, is lowered onto the stand top, then stays in place');
      check(ms.flags.join() === 'Hose connection' && /stand feet are bolted through the machine roof/.test(ms.text) && /not shown/.test(ms.text),
        `Machine Stand: the fixing is no longer "to be confirmed"; the parts on the drawing without CAD (adaptor, hose clamps, chip strainer) are named as not shown ("${ms.text.slice(0, 160)}…")`);
      check(errors.length === 0, `no page errors ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ''}`);
      if (SHOTS) {
        await page.evaluate(async () => { await T.base('standard'); if (T.ko()) document.getElementById('ko-cancel').click(); const j = app.install.hw.joints(2)[0], x = j.s.ops[1]; app.install.autoCamera = true; app.install.from = null; T.pose(2, app.install.hw.start(2) + j.t0 + x.tDrive + 0.4); app.install.apply(); });
        await page.waitForTimeout(300); await page.screenshot({ path: path.join(SHOTS, 'v10-arrow-standard.png') });
      }
      await page.close();
    }

    // ----------------------------------------------------------------------------------------------------------------
    if (run('F')) {
      console.log('\n[F] the filtration demonstration after a played installation; reset by a base change');
      const { page, errors } = await openPage(browser, { hash: '#/configure/MF550-MACH-H99-C1' });
      const F = [];
      for (const m of ['machine-stand', 'standard', 'side-mount']) {
        F.push(await page.evaluate(async (m) => {
          const a = app, I = a.install, Fv = a.filtration;
          await T.base(m);
          if (!I.active) await T.enter('ok'); else { if (T.ko()) document.getElementById('ko-ok').click(); await T.wait(50); }
          if (!I.playing) { I.playAll(); }
          I.loopId = (I.loopId || 0) + 1;                                  // the test drives the clock
          let guard = 0; while (I.playing && guard++ < 4000) I.advance(0.25);
          const completed = I.stage === 4 && I.t >= I.durOf(4) - 1e-6;
          await T.until(() => Fv.active, 20000); await T.wait(300);
          const st = Fv.state(), e0 = Fv.sim.stats.emitted.total; Fv.advance(0.5);
          const out = { m, completed, active: Fv.active, mode: Fv.mode, fromInstall: Fv.fromInstall, playing: Fv.playing, steps: st.steps.map((s) => s.id).join(','), card: !document.getElementById('flt-card').hidden, instCard: getComputedStyle(document.getElementById('inst-card')).display === 'none', held: I.held, running: Fv.sim.running && Fv.sim.stats.emitted.total > e0, step0: st.steps[0].id };
          // it carries on by itself through the steps to the outlet (the existing presentation clock)
          for (let k = 0; k < 400 && Fv.step < Fv.steps.length - 1; k++) Fv.advance(0.25);
          out.reachedOutlet = Fv.steps[Fv.step].id === 'outlet';
          // a new base: the filtration closes, the installation starts again (stage 1, warning first)
          const next = m === 'machine-stand' ? 'standard' : m === 'standard' ? 'side-mount' : 'machine-stand';
          const p0 = I.process; a.store.set({ mounting: next }); await a.product.ready;
          await T.until(() => !Fv.active && T.ko(), 15000);
          out.reset = { flt: Fv.active, ko: T.ko(), stage: I.stage, t: I.t, playing: I.playing, process: I.process - p0, held: I.held, card: !document.getElementById('inst-card').hidden };
          document.getElementById('ko-cancel').click(); await T.wait(50); await I.hardwareReady;
          return out;
        }, m));
      }
      for (const r of F) {
        check(r.completed && r.active && r.mode === 'machine' && r.fromInstall && r.playing && r.running && r.card && r.instCard && r.held && r.step0 === 'overview',
          `${r.m}: the played installation ends and the filtration demonstration starts by itself in the same scene (machine, installed unit), particles running${r.completed && r.active && r.mode === 'machine' && r.fromInstall && r.playing && r.running && r.card && r.instCard && r.held && r.step0 === 'overview' ? '' : ' ' + JSON.stringify(r)}`);
        check(/^overview,source,inlet,stage1,stage2,impeller,fibrebed,hepa,(carbon,)?outlet$/.test(r.steps) && r.reachedOutlet,
          `${r.m}: it shows the whole pathway, then the cutting zone, the inlet, every stage and the clean-air outlet, moving on by itself (${r.steps})`);
        check(!r.reset.flt && r.reset.ko && r.reset.stage === 0 && r.reset.t === 0 && !r.reset.playing && r.reset.process === 1 && !r.reset.held && r.reset.card,
          `${r.m}: a new base closes the demonstration and restarts the installation at stage 1 (the warning shown again)`);
      }
      const single = await page.evaluate(async () => {
        const a = app, I = a.install, Fv = a.filtration;
        if (Fv.active) Fv.close(); await T.wait(50);
        I.go(4); I.loopId++; let g = 0; while (I.playing && g++ < 400) I.advance(0.25);
        await T.wait(600); const r = { flt: Fv.active, stage: I.stage };
        await T.exit(); return r;
      });
      check(!single.flt && single.stage === 4, 'playing only the last stage on its own does not start the demonstration (only a whole installation does)');
      check(errors.length === 0, `no page errors ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ''}`);
      await page.close();
    }

    // ----------------------------------------------------------------------------------------------------------------
    if (run('P')) {
      console.log('\n[P] three contaminants and clean air, all six bases');
      const { page, errors } = await openPage(browser);
      const P = [];
      for (const m of BASES) {
        P.push(await page.evaluate(async (m) => {
          const a = app, Fv = a.filtration;
          a.store.set({ mounting: m, carbon: m === 'machine-stand' || m === 'pedestal' }); await a.product.ready;
          if (!Fv.active) await Fv.open('machine', { overview: true }); else { await T.wait(100); await a.install.product.ready; await T.wait(100); }
          await T.until(() => Fv.active && Fv.sim.nodes);
          await T.wait(1800); Fv.pause(); await T.wait(100);              // the camera has reached the step; the clock stopped
          const sim = Fv.sim, kinds = (n) => { sim.refresh({}); const ks = []; for (const p of sim.st) if (p.alive) ks.push(p.kind); return ks.slice(0, n); };
          const k1 = kinds(60).join(''), k2 = kinds(60).join('');
          sim.refresh({});
          let minDrainS = Infinity, drainBelowEnd = 0;
          for (let i = 0; i < 1500; i++) { sim.step(1 / 30); for (const p of sim.st) if (p.alive && p.draining) { minDrainS = Math.min(minDrainS, p.s); if (p.s < sim.drainEnd - 1e-6) drainBelowEnd++; } }
          sim.upload();
          const S = JSON.parse(JSON.stringify(sim.stats)), c = sim.census();
          const sizes = { 0: [], 1: [], 2: [] }; for (const p of sim.st) if (p.alive) sizes[p.kind].push(p.size);
          const mm = (l) => [Math.min(...l), Math.max(...l)];
          const nodes = sim.nodes, hepaIdx = nodes.findIndex((n) => n.stage === 'hepa'), firstClean = nodes.findIndex((n) => n.zone === 'carbon' || n.zone === 'outlet');
          const trS = sim.tr.filter((q) => q.alive).map((q) => q.s0);
          const place = a.install.state().place, open = new a.THREE.Vector3(...place.opening.centre), v = new a.THREE.Vector3();
          sim.place(v, sim.drainEnd, 0, 0.9, 0, 0, 0, 0);
          a.viewer.render(); await T.wait(20);
          const tag = Fv.tags.items.get('flt:drain'), tp = Fv.tags.positions()['flt:drain'];
          const la = sim.lane.geometry.attributes.position, lEnd = new a.THREE.Vector3().fromBufferAttribute(la, la.count - 1), lane = sim.lane.visible && sim.lane.parent === sim.points && lEnd.distanceTo(v) < 1e-6 && sim.lane.raycast.toString().replace(/\s/g, '') === '()=>{}';
          return { m, S, c, k: k1 === k2 && k1.length === 60, sizes: { metal: mm(sizes[0]), coolant: mm(sizes[1]), fine: mm(sizes[2]) },
            cleanFromHepaTop: trS.length > 0 && trS.every((s) => s >= nodes[hepaIdx].s + nodes[hepaIdx].thick - 1e-6), carbonPath: firstClean >= 0 && nodes[firstClean].zone === (a.store.view.selection.carbon ? 'carbon' : 'outlet'),
            drainEndAtOpening: v.distanceTo(open), drainBelowEnd, lane, tag: !!tag && tag.shownTitle === 'Condensate coolant draining back' && !!tp, draws: sim.points.parent ? 1 : 0, pool: sim.st.length, pick: (() => { try { return sim.points.raycast.toString().replace(/\s/g, '') === '()=>{}'; } catch { return false; } })(), ms: S.updateMs };
        }, m));
      }
      for (const r of P) {
        const S = r.S, cool = S.emitted.coolant, drainShare = S.drain.assigned / cool;
        check(S.emitted.metal > 500 && S.caught.stage1.metal > 0 && S.caught.stage2.metal === 0 && S.caught.hepa.metal === 0 && S.escaped.metal === 0,
          `${r.m}: brown metal shavings (${S.emitted.metal}) are caught at Stage 1 only (${S.caught.stage1.metal}); none beyond it`);
        check(S.drain.assigned === Math.floor(cool / 10) && S.caught.stage1.coolant <= S.drain.assigned && S.caught.stage2.coolant > 0 && S.caught.hepa.coolant === 0 && S.escaped.coolant === 0 && S.drain.out > 0 && r.drainBelowEnd === 0,
          `${r.m}: yellow coolant: exactly 1 in 10 assigned to the condensate return (${S.drain.assigned} of ${cool} = ${(drainShare * 100).toFixed(2)} %), caught on the Stage 1 element and drained back into the machine (${S.drain.out}); the other 9 in 10 go up and are caught at Stage 2 (${S.caught.stage2.coolant}); none beyond Stage 2`);
        check(S.caught.stage1.fine === 0 && S.caught.stage2.fine === 0 && S.caught.hepa.fine > 0 && S.escaped.fine === 0 && S.leaks === 0,
          `${r.m}: grey fine contaminants pass Stages 1 and 2 and are caught in the HEPA filter (${S.caught.hepa.fine}); none reaches the outlet; no particle ever passes the stage that catches it`);
        check(S.clean > 0 && r.cleanFromHepaTop && r.carbonPath, `${r.m}: blue clean air from the top of the HEPA filter${r.m === 'machine-stand' || r.m === 'pedestal' ? ' up through the carbon canisters' : ''} out of the outlet (${S.clean} tracers)`);
        check(r.drainEndAtOpening < 0.12 && r.tag && r.lane, `${r.m}: the condensate goes no further than the machine opening (${(r.drainEndAtOpening * 1000).toFixed(0)} mm from it); a dashed guide marks its return lane and the label "Condensate coolant draining back" is shown at it${r.tag ? '' : ' (label missing)'}${r.lane ? '' : ' (guide missing)'}`);
        const okK = r.k && r.sizes.metal[0] > r.sizes.coolant[1] && r.sizes.coolant[0] > r.sizes.fine[1] && r.sizes.metal[1] <= 0.0072 && r.draws === 1 && r.pool === 2600 && r.pick && r.ms < 8;
        check(okK, `${r.m}: the same sequence after every restart; brown > yellow > grey in size (brown ≤ the earlier brown particles); the particles in one draw call from a fixed pool, never picked; ${r.ms.toFixed(2)} ms per step${okK ? '' : ' ' + JSON.stringify({ k: r.k, sizes: r.sizes, draws: r.draws, pool: r.pool, pick: r.pick })}`);
      }
      check(errors.length === 0, `no page errors ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ''}`);
      if (SHOTS) {
        await page.evaluate(async () => { const Fv = app.filtration; Fv.goto(Fv.steps.findIndex((s) => s.id === 'stage1'), { play: false }); await T.wait(1600); for (let i = 0; i < 90; i++) Fv.advance(1 / 30); Fv.pause(); });
        await page.screenshot({ path: path.join(SHOTS, 'v10-particles-stage1.png') });
        await page.evaluate(async () => { const Fv = app.filtration; Fv.goto(0, { play: false }); await T.wait(1600); for (let i = 0; i < 60; i++) Fv.advance(1 / 30); Fv.pause(); });
        await page.screenshot({ path: path.join(SHOTS, 'v10-particles-overview.png') });
      }
      await page.close();
    }

    // ----------------------------------------------------------------------------------------------------------------
    if (run('D')) {
      console.log('\n[D] access door and door frame out of the way of filter stages 1 and 2');
      const { page, errors } = await openPage(browser);
      const D = await page.evaluate(async () => {
        const h = app.hotspots, u = app.product.slots.product.object, out = {};
        const settle = () => T.until(() => Object.keys(h.state).every((k) => Math.abs(h.state[k] - h.target[k]) < 1e-3), 15000);
        const drawer = (n) => u.getObjectByName(n).position.x;
        const x29 = drawer('n29');
        h.toggle('door'); await settle(); out.doorOnly = h.hiddenParts();
        h.toggle('stage1'); await settle(); out.s1 = { hidden: h.hiddenParts(), moved: drawer('n29') - x29 };
        h.toggle('stage2'); await settle(); out.s2 = { hidden: h.hiddenParts(), s1in: h.state.stage1 === 0 };
        h.toggle('stage2'); await settle(); out.back = h.hiddenParts();
        h.toggle('stage1'); await settle(); out.s1again = h.hiddenParts();
        h.toggle('door'); await settle(); out.closed = h.hiddenParts();
        h.toggle('stage2'); await settle(); out.reset0 = h.hiddenParts(); h.reset(); out.afterReset = h.hiddenParts();
        return out;
      });
      const both = (l) => l.includes('n157') && l.includes('n158');
      check(D.doorOnly.length === 0 && both(D.s1.hidden) && D.s1.moved > 0.25 && both(D.s2.hidden) && D.s2.s1in && D.back.length === 0 && both(D.s1again) && D.closed.length === 0 && D.afterReset.length === 0,
        'opening Filter Stage 1 or 2 puts the access door and the door frame out of the view (the drawer slides out in clear view); switching between the stages keeps them hidden; putting the drawer back, closing the door or a reset shows them again; the door alone stays visible as before');
      check(errors.length === 0, `no page errors ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ''}`);
      if (SHOTS) {
        await page.evaluate(async () => { const h = app.hotspots; h.toggle('stage1'); await T.until(() => h.state.stage1 > 0.999, 15000); });
        await page.screenshot({ path: path.join(SHOTS, 'v10-stage1-door.png') });
      }
      await page.close();
    }

    // ----------------------------------------------------------------------------------------------------------------
    if (run('C')) {
      console.log('\n[C] Pre-Filtration System option; HEPA title; customer-facing texts');
      const { page, errors } = await openPage(browser);
      const C = await page.evaluate(async () => {
        const a = app, $ = (s) => document.querySelector(s), out = {};
        $('#opt-prefilter [data-value="true"]').click(); await a.product.ready;
        out.yes = { key: a.store.key, hash: location.hash, sum: $('#sum-prefilter').textContent, seg: $('#x-prefilter [data-value="true"]').getAttribute('aria-checked'), note: $('#opt-prefilter').textContent, pend: $('#sum-pending').textContent, slot: a.product.slots.prefilter.object, prefilterSlot: a.store.view.slots.prefilter.status };
        // kept while moving between sections and other options
        a.store.set({ mounting: 'side-mount' }); a.store.set({ hepa: 'h99' }); a.store.set({ carbon: true }); await a.product.ready;
        out.kept = a.store.view.selection.prefilter && a.store.key === 'MF550-SIDE-H99-C1-P1';
        await a.filtration.open('unit'); out.steps = a.filtration.steps.map((s) => s.id).join(','); out.note = $('#flt-carbon').textContent;
        const pre = a.filtration.steps.find((s) => s.id === 'prefilter'); out.preText = pre ? `${pre.title} · ${pre.sub}` : '';
        a.filtration.close();
        $('#x-prefilter [data-value="false"]').click(); await a.product.ready;
        out.no = { key: a.store.key, sum: $('#sum-prefilter').textContent, pend: $('#sum-pending').hidden };
        await a.filtration.open('unit'); out.stepsNo = a.filtration.steps.map((s) => s.id).join(','); a.filtration.close();
        location.hash = '#/configure/MF550-PED-H95-C0-P1'; await T.wait(200); await a.product.ready;
        out.byAddress = a.store.view.selection.prefilter && a.store.view.selection.mounting === 'pedestal';
        location.hash = '#/configure/MF550-PED-H95-C0'; await T.wait(200);
        out.oldKey = a.store.view.selection.prefilter === false && a.store.key === 'MF550-PED-H95-C0';
        // HEPA title wherever the component title is shown
        const H = 'HEPA Filter - High Efficiency Filter';
        await a.filtration.open('unit'); a.viewer.render(); await T.wait(30);
        const fHepa = a.filtration.steps.find((s) => s.id === 'hepa').title, tHepa = a.filtration.tags.items.get('flt:hepa').shownTitle, fib = a.filtration.tags.items.get('flt:fibrebed');
        const fibStep = a.filtration.steps.find((s) => s.id === 'fibrebed');
        a.filtration.close(); await T.wait(30);
        a.hotspots.toggle('hepa'); await T.until(() => a.hotspots.state.hepa > 0.99, 10000); a.viewer.render(); await T.wait(30);
        const hsTitle = document.querySelector('.hs-panel b').textContent; a.hotspots.reset();
        out.hepa = { legend: $('#panel-hepa legend').textContent === H, sum: [...document.querySelectorAll('.sum-list dt')].some((d) => d.textContent === H), feature: [...document.querySelectorAll('#features b')].some((b) => b.textContent === H), fHepa: fHepa === H, tHepa: tHepa === H, hs: hsTitle.startsWith(H) };
        out.fib = { tag: !!fib && /Fibrebed/.test(fib.shownTitle) && /model pending/.test(fib.shownSub), step: !!fibStep && /Fibrebed/.test(fibStep.sub) && /3D model to follow/.test(fibStep.sub) && /not shown/.test(fibStep.text) };
        // texts on screen: summary, cards, product panel, mounting tooltips, the base's pick label
        const pick = a.product.resolvePick((() => { let m = null; a.product.slots.base.object.traverse((o) => { if (!m && o.isMesh) m = o; }); return m; })());
        out.screen = [$('.summary').innerText, $('.side-left').innerText, $('#features').innerText, ...[...document.querySelectorAll('.mcard')].map((b) => b.title), pick.title + ' ' + pick.sub].join('\n');
        return out;
      });
      check(C.yes.key === 'MF550-STD-H95-C0-P1' && C.yes.hash === '#/configure/MF550-STD-H95-C0-P1' && C.yes.sum === 'Included' && C.yes.seg === 'true' && /3D model to follow/.test(C.yes.note) && /Pre-Filtration System \(3D model to follow\)/.test(C.yes.pend) && C.yes.slot === null && C.yes.prefilterSlot === 'pending',
        `Pre-Filtration System "Yes": in the configuration (ID ${C.yes.key}, address, summary "Included", both selectors); no CAD supplied, so nothing is drawn and the app says "3D model to follow"`);
      check(C.kept && /^inlet,prefilter,stage1/.test(C.steps) && /Pre-Filtration System · Selected option · 3D model to follow/.test(C.preText) && /Pre-Filtration System: selected, not shown in 3D/.test(C.note) && !/prefilter/.test(C.stepsNo),
        `kept through other choices; the filtration presentation includes it as a step (with the note that it is not shown) and drops it with "No" (${C.steps})`);
      check(C.no.key === 'MF550-SIDE-H99-C1' && C.no.sum === 'Not included' && C.no.pend && C.byAddress && C.oldKey,
        '"No": the earlier key, "Not included"; a -P1 address opens it; every earlier key still opens its configuration without it');
      check(Object.values(C.hepa).every(Boolean), `"HEPA Filter - High Efficiency Filter" is the HEPA filter's title in the options, summary, product panel, filtration step and label, and the hotspot (${JSON.stringify(C.hepa)})`);
      check(C.fib.tag && C.fib.step, 'Filter Stage 3 (Fibrebed) is in the stage list and labels, marked "model pending" / "3D model to follow" (not drawn, no position invented)');
      const bad = C.screen.match(/M05S|M10S|MF55-|MF05-|099M|\bERP\b|drawing|agreed|kit\b/gi);
      check(!bad, `no part numbers or drawing references on screen (summary, options, product panel, mounting buttons, the base's label)${bad ? `: ${bad.join(', ')}` : ''}`);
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
