import { STAGES } from '../install/InstallationView.js';

const $ = (id) => document.getElementById(id);

/** Customer-facing text: part numbers and drawing references taken out of a data sentence. */
export function plain(text) {
  return String(text || '')
    .replace(/\s*\((?:[^()]*?,\s*)?(?:the\s)?(?:[^()]*?\s)?[A-Z0-9]{3}[A-Z]{3}-\d{4}-[A-Z0-9]+\)/g, '')   // "(… M05SUB-0058-XB)"
    .replace(/\s*\b[A-Z0-9]{3}[A-Z]{3}-\d{4}-[A-Z0-9]+\b/g, '')
    .replace(/\s+([.,;])/g, '$1').trim();
}

/** Stage texts: what the stage shows, from the installation and hardware data (nothing beyond them), in plain words. */
export function stageText(st) {
  const m = st.mounting, d = st.place, M = st.machine; if (!d || !M) return '';
  const surface = d.surface === 'roof' ? 'roof' : d.surface === 'floor' ? 'floor beside the machine' : 'right end wall';
  const hd = st.hardware && st.hardware.data;
  const items = (st.hardware && st.hardware.items) || [];
  const joints = hd ? hd.operations.filter((o) => o.id !== 'unit' && items.some((r) => r.id === `${o.id}:bolt`)) : [];
  const fixing = joints.length
    ? ` ${joints.map((o) => o.summary).filter(Boolean).join(' ')}${(hd.flags || []).map((f) => ` ${f.text}`).join('')}`
    : hwWait(st) ? ' Its fixing hardware is being prepared\u2026'
      : hwPhase(st) === 'error' ? ' Its fixing hardware could not be loaded: reload the page.'
        : ' Its fixing to the machine is not shown.';
  const unitBolts = items.some((r) => r.id === 'unit:bolt');
  return [
    'The CNC machine before the installation: nothing is fitted yet.',
    `${plain(d.why)} Locate the knockout hole in the ${d.opening.surface} (\u00d8 ${d.opening.diameterMm} mm opening); if there is none, it is cut there first.`,
    `The ${m.long} is placed on the ${surface}${d.hose ? ' and a hose joins its collar to the opening' : ''}.${fixing}`,
    `The Mist-Fit 550 is lowered into the tray: its 8 clip-nut holes line up with the tray\u2019s flange slots.${unitBolts ? ' Eight bolts with sealing washers fix it.' : ''}`,
    `${m.long} installed${d.checks.ok ? ': no part of the base, the unit or the hose touches the machine (checked in the 3D model)' : ''}.`,
  ][st.stage];
}
const hwPhase = (st) => (st.hardware && st.hardware.status ? st.hardware.status.phase : 'loading');
const hwWait = (st) => ['loading', 'checking'].includes(hwPhase(st));
export const DEMO_NOTE = 'Shown on a demonstration CNC machine.';
export const KNOCKOUT = Object.freeze({
  title: 'Installation Preparation \u2013 CNC Knockout Hole',
  text: 'Before installing the Mist-Fit 550 mounting base, locate the knockout hole on the CNC Machine where the base will be installed. If a suitable knockout hole is not available, one must be created in the appropriate location before proceeding with the installation.',
  ok: 'Understood \u2013 Continue',
});

/**
 * The installation panel: View Installation toggle, stage card, and the stage bar — previous, the five stages (each
 * plays its own stage), next, Play / Pause / Resume, Replay stage, Refocus, Exploded, and a progress line.
 */
export function installationPanel(view, store, toast, refit = () => {}, { onOpen = null, isOpen = null } = {}) {
  const btn = $('btn-install'), vp = $('viewport'), steps = $('inst-steps'), play = $('inst-play');
  steps.replaceChildren(...STAGES.map((s, i) => {
    const li = document.createElement('li'), b = document.createElement('button');
    b.type = 'button'; b.textContent = `${i + 1}. ${s.title}`; b.dataset.step = String(i);
    b.title = `Show stage ${i + 1}: ${s.title}`;
    b.addEventListener('click', () => gated(() => view.go(i))());
    li.append(b); return li;
  }));
  // progress line: one segment per stage, sized by its duration
  const prog = $('inst-progress');
  prog.replaceChildren(...STAGES.map((s) => { const seg = document.createElement('span'); seg.style.flexGrow = String(s.dur); seg.append(document.createElement('i')); return seg; }));
  // hardware of the mounting (stage 4 on): one row per item; a row shows its item in 3D
  const hw = $('inst-hw'), hwList = $('inst-hw-list');
  let hwKey = '', selectedItem = null;

  // the installation is "open" when it is on screen (the filtration view may use it underneath: then it is not)
  const shown = () => (isOpen ? isOpen() : view.active);
  // the knockout-hole preparation: confirmed once per installation process (entering the view, or a base change);
  // nothing plays before it is confirmed
  const ko = $('ko-dlg'); let koPending = null, acked = -1;
  $('ko-title').textContent = KNOCKOUT.title; $('ko-text').textContent = KNOCKOUT.text; $('ko-ok').textContent = KNOCKOUT.ok;
  const settle = (ok) => { const r = koPending; koPending = null; if (r) r(ok); };
  $('ko-ok').addEventListener('click', () => { acked = view.process; ko.close('ok'); settle(true); });
  $('ko-cancel').addEventListener('click', () => { ko.close('cancel'); settle(false); });
  ko.addEventListener('close', () => settle(ko.returnValue === 'ok'));
  const askKnockout = () => {
    if (acked === view.process) return Promise.resolve(true);
    if (koPending) return new Promise((r) => { const prev = koPending; koPending = (ok) => { prev(ok); r(ok); }; });
    return new Promise((r) => { koPending = r; ko.returnValue = ''; if (!ko.open) ko.showModal(); $('ko-ok').focus(); });
  };
  /** A new installation: the preparation is confirmed, then the installation plays from stage 1. */
  const startNew = async () => { if (await askKnockout() && view.active && shown()) view.playAll(); };
  /** Any playback waits for the preparation to be confirmed. */
  const gated = (fn) => async () => { if (await askKnockout() && view.active) fn(); };
  view.onRestart = () => { if (shown()) startNew(); };
  const xb = $('x-install');
  const toggle = async () => {
    if (shown()) { view.exit(); return; }
    btn.disabled = true; btn.textContent = 'Loading the machine\u2026'; if (xb) xb.disabled = true;
    let entered = false;
    try { if (onOpen) await onOpen(); await view.enter(); entered = true; } catch (e) { console.error('[installation]', e); toast('The installation view could not be loaded. Check the connection and try again.'); }
    btn.disabled = false; if (xb) xb.disabled = false; render(view.state());
    if (entered) startNew();
  };
  btn.addEventListener('click', toggle);
  if (xb) xb.addEventListener('click', toggle);
  const ex = $('inst-exit'); if (ex) ex.addEventListener('click', () => { if (view.active) view.exit(); });
  $('inst-prev').addEventListener('click', gated(() => view.go(view.stage - 1)));
  $('inst-next').addEventListener('click', gated(() => view.go(view.stage + 1)));
  $('inst-explode').addEventListener('change', (e) => view.setExploded(e.target.checked));
  $('inst-replay').addEventListener('click', gated(() => view.replay()));
  $('inst-focus').addEventListener('click', () => view.focus(true));
  play.addEventListener('click', gated(() => {
    const st = view.state();
    if (st.playing) view.pause();
    else if (st.sequence || (!st.finished && st.t > 0)) view.resume();
    else view.playAll();
  }));
  // a mounting change while installed: same stage, new location
  store.subscribe(async () => { if (!view.active) return; await view.product.ready; view.relayout(); });
  view.onChange(render);

  function render(st) {
    const on = shown();
    btn.setAttribute('aria-pressed', String(on)); btn.textContent = on ? 'Back to Product View' : 'View Installation';
    if (xb) { xb.setAttribute('aria-pressed', String(on)); xb.textContent = on ? 'Exit installation' : 'Installation'; }
    vp.classList.toggle('is-installing', st.active);
    $('inst-card').hidden = $('inst-bar').hidden = !st.active;
    $('btn-filter-view').hidden = st.active;
    if (!st.active || !st.place) { refit(); return; }
    for (const b of steps.querySelectorAll('button')) {
      const i = Number(b.dataset.step);
      b.setAttribute('aria-current', i === st.stage ? 'step' : 'false');
      b.classList.toggle('is-done', i < st.stage);
    }
    $('inst-prev').disabled = st.stage === 0; $('inst-next').disabled = st.stage === STAGES.length - 1;
    const paused = !st.playing && (st.sequence || (!st.finished && st.t > 0));
    play.textContent = st.playing ? 'Pause' : paused ? 'Resume' : 'Play';
    play.setAttribute('aria-label', st.playing ? 'Pause the installation' : paused ? 'Resume the installation' : 'Play the whole installation from stage 1');
    $('inst-focus').setAttribute('aria-pressed', String(st.autoCamera));
    $('inst-focus').title = st.autoCamera ? 'The camera follows the stages' : 'Refocus: the camera follows the stages again';
    $('inst-explode').checked = st.exploded;
    // progress: done stages full, the current one by its time
    [...prog.children].forEach((seg, i) => { seg.style.flexGrow = String(st.durations[i]); seg.firstChild.style.width = `${i < st.stage ? 100 : i > st.stage ? 0 : Math.round(100 * Math.min(1, st.t / st.durations[i]))}%`; });
    prog.setAttribute('aria-valuenow', String(Math.round(st.progress * 100)));
    $('inst-kicker').textContent = `Installation · stage ${st.stage + 1} of ${STAGES.length} · ${st.mounting.long}`;
    $('inst-title').textContent = STAGES[st.stage].title;
    $('inst-text').textContent = stageText(st);
    $('inst-note').textContent = DEMO_NOTE;
    renderHardware(st);
    refit();
  }

  function renderHardware(st) {
    const H = st.hardware, show = st.stage >= 2;
    hw.hidden = !show; if (!show) return;
    const d = H && H.data, items = (H && H.items) || [], S = (H && H.status) || { phase: 'loading' };
    const key = d && items.length ? `${H.mounting}:${items.map((i) => i.id || i.name).join('|')}` : `${S.phase}:${H && H.mounting}:${Math.ceil(S.done || 0)}`;
    if (key !== hwKey) {
      hwKey = key;
      $('inst-hw-title').textContent = d ? d.title : `Hardware: ${st.mounting.long}`;
      if (!d || !items.length) {
        // while the hardware loads or its tool access is checked, or when it failed: say which (never a silent wait)
        const li = document.createElement('li'); li.className = `hw-row ${S.phase === 'error' || S.phase === 'none' ? 'is-flag' : 'is-wait'}`;
        li.innerHTML = '<span class="hw-name"></span><span class="hw-where"></span>';
        const [name, where] = {
          loading: ['Loading the hardware\u2026', ''],
          checking: ['Checking the tool access\u2026', S.n ? `Bolt ${Math.min(S.n, Math.max(1, Math.ceil(S.done)))} of ${S.n}` : ''],
          error: ['The fastening animation could not be loaded', `${S.reason || ''} Reload the page.`.trim()],
          none: ['Fixing hardware', 'Not shown for this mounting.'],
          ready: ['Loading the hardware\u2026', ''],
        }[S.phase] || ['Loading the hardware\u2026', ''];
        li.querySelector('.hw-name').textContent = name; li.querySelector('.hw-where').textContent = where;
        li.dataset.phase = S.phase;
        hwList.replaceChildren(li);
      } else {
        hwList.replaceChildren(...items.map((it) => {
          const li = document.createElement('li'); li.dataset.group = it.group;
          if (it.kind === 'title') {
            li.className = 'hw-group'; li.dataset.stage = String(it.stage);
            const b = document.createElement('b'); b.textContent = it.name; li.append(b);
            if (it.source) { const sm = document.createElement('small'); sm.className = 'hw-source'; sm.textContent = it.source; li.append(sm); }
            return li;
          }
          if (it.kind === 'flag') {
            li.className = 'hw-row is-flag';
            li.innerHTML = '<span class="hw-name"></span><span class="hw-where"></span>';
            li.querySelector('.hw-name').textContent = it.name; li.querySelector('.hw-where').textContent = it.where;
            return li;
          }
          li.className = `hw-row hw-${it.role}${it.flagged ? ' is-flagged' : ''}`; li.dataset.item = it.id;
          const b = document.createElement(it.role === 'tool' ? 'div' : 'button'); if (it.role !== 'tool') { b.type = 'button'; b.title = `Show ${it.name} in 3D`; b.addEventListener('click', () => view.focusHardware(it.id)); }
          b.className = 'hw-main';
          b.innerHTML = '<span class="hw-qty"></span><span class="hw-name"></span><span class="hw-state"></span><span class="hw-where"></span>';
          b.querySelector('.hw-qty').textContent = it.qty ? `${it.qty} \u00d7` : it.role === 'tool' ? '' : '?';
          b.querySelector('.hw-name').textContent = it.name;
          b.querySelector('.hw-where').textContent = it.where || '';
          b.title = [it.name, it.where].filter(Boolean).join(' \u2014 ');
          li.append(b); return li;
        }));
      }
    }
    if (!d || !items.length) return;
    // each joint's group: its stage (from its title row) and its live state (several joints may share a stage)
    const stageOf = {}; for (const it of items) if (it.kind === 'title') stageOf[it.group] = it.stage;
    const J = (H && H.joints) || {};
    for (const li of hwList.children) {
      const g = li.dataset.group, gStage = stageOf[g] ?? null, js = J[g];
      const same = gStage !== null && st.stage === gStage, done = gStage !== null && (st.stage > gStage || (same && !!js && js.phase === 'done'));
      li.classList.toggle('is-current', same && !done);
      li.classList.toggle('is-done', done);
      li.classList.toggle('is-next', gStage !== null && st.stage < gStage);
      if (!li.dataset.item) continue;
      const id = li.dataset.item, role = id.split(':')[1], state = li.querySelector('.hw-state');
      const live = same && js && js.phase !== 'before' ? js : null;
      const active = !!(live && (live.phase === 'reveal' ? role !== 'tool' : live.active >= 0 && (role !== 'tool' || !!live.tool)));
      li.classList.toggle('is-active', active); li.classList.toggle('is-selected', id === selectedItem);
      let txt = '';
      if (done) txt = role === 'tool' ? '' : 'fitted';
      else if (live) {
        if (role === 'bolt') txt = live.phase === 'reveal' ? 'ready' : live.phase === 'place' ? 'placing' : `${live.installed} / ${live.total} fastened`;
        else if (role === 'tool') txt = live.active >= 0 ? `bolt ${live.active + 1} of ${live.total}` : '';
        else txt = 'ready';
      }
      state.textContent = txt;
    }
  }

  /** The 3D selection changed: mark its hardware row (a bolt, washer or nut, or one of the unit's base clip nuts). */
  function markSelected(sel) {
    const items = view.state().hardware.items || [];
    const m = sel && /^hw:(stand|base|unit):(bolt|washer|nut)$/.exec(sel.key);
    const clip = ['n168', 'n169', 'n170', 'n171', 'n172', 'n173', 'n174', 'n175'];
    selectedItem = !sel ? null : m ? `${m[1]}:${m[2]}` : clip.some((n) => sel.key === `part:${n}`) && items.some((i) => i.id === 'unit:nut') ? 'unit:nut' : null;
    for (const li of hwList.children) li.classList.toggle('is-selected', li.dataset.item === selectedItem);
  }
  return { render, markSelected };
}
