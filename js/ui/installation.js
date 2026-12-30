import { STAGES } from '../install/InstallationView.js';

const $ = (id) => document.getElementById(id);
const MACHINE = 'CNC lathe (demonstration model, TT1800SY class)';

/** Stage texts: what the stage shows, from the installation and hardware data (nothing beyond them). */
export function stageText(st) {
  const m = st.mounting, d = st.place, M = st.machine; if (!d || !M) return '';
  const surface = d.surface === 'roof' ? 'roof' : d.surface === 'floor' ? 'floor beside the machine' : 'right end wall';
  const hd = st.hardware && st.hardware.data, ops = hd ? Object.fromEntries(hd.operations.map((o) => [o.id, o])) : {};
  const items = (st.hardware && st.hardware.items) || [];
  const qty = (id) => { const r = items.find((x) => x.id === id); return r ? r.qty : null; };
  const base = ops.base && qty('base:bolt')
    ? ` ${ops.base.title}: ${qty('base:bolt')} bolts 1/4-20${ops.base.washer === 'head' ? ' with sealing washers' : ', sealing washers'} and hex nuts ${ops.base.nut === 'machine' ? 'inside the machine' : 'under the stand top'} (${hd.drawing ? `drawing ${hd.drawing}` : 'as agreed with AEROEX'}).${(hd.flags || []).map((f) => ` ${f.title}: to be confirmed.`).join('')}`
    : hwWait(st) ? ' Its fixing hardware is being prepared\u2026'
      : hwPhase(st) === 'error' ? ' Its fixing hardware could not be loaded: reload the page.'
        : ' Its fixing to the machine is to be confirmed by AEROEX.';
  return [
    `${MACHINE}. Published envelope ${M.published.lengthMm} \u00d7 ${M.published.widthMm} \u00d7 ${M.published.heightMm} mm (L \u00d7 W \u00d7 H). Nothing fitted yet.`,
    `${d.why} Opening \u00d8 ${d.opening.diameterMm} mm in the ${d.opening.surface}.`,
    `${m.long} (kit ${m.kits.join(' + ')}) on the ${surface}${d.hose ? `; a \u00d8 ${d.hoseDiameterMm} mm hose joins its collar to the opening` : ''}.${base}`,
    ops.unit && qty('unit:bolt')
      ? 'The unit is lowered into the tray: its 8 clip-nut holes line up with the tray\u2019s 8 flange slots (from the CAD). The 8 bolts with sealing washers go through the slots into the clip nuts.'
      : 'The unit is lowered into the tray: its 8 clip-nut holes line up with the tray\u2019s 8 flange slots (from the CAD).',
    `${m.long} installed${d.checks.ok ? ': no part of the base, the unit or the hose intersects the machine (checked in the CAD)' : ''}.`,
  ][st.stage];
}
const hwPhase = (st) => (st.hardware && st.hardware.status ? st.hardware.status.phase : 'loading');
const hwWait = (st) => ['loading', 'checking'].includes(hwPhase(st));
export const DEMO_NOTE = 'Demonstration machine and layout (agreed with AEROEX) — not an installation drawing.';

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
    b.addEventListener('click', () => view.go(i));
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
  const xb = $('x-install');
  const toggle = async () => {
    if (shown()) { view.exit(); return; }
    btn.disabled = true; btn.textContent = 'Loading the machine\u2026'; if (xb) xb.disabled = true;
    try { if (onOpen) await onOpen(); await view.enter(); } catch (e) { console.error('[installation]', e); toast('The installation view could not be loaded. Check the connection and try again.'); }
    btn.disabled = false; if (xb) xb.disabled = false; render(view.state());
  };
  btn.addEventListener('click', toggle);
  if (xb) xb.addEventListener('click', toggle);
  const ex = $('inst-exit'); if (ex) ex.addEventListener('click', () => { if (view.active) view.exit(); });
  $('inst-prev').addEventListener('click', () => view.go(view.stage - 1));
  $('inst-next').addEventListener('click', () => view.go(view.stage + 1));
  $('inst-explode').addEventListener('change', (e) => view.setExploded(e.target.checked));
  $('inst-replay').addEventListener('click', () => view.replay());
  $('inst-focus').addEventListener('click', () => view.focus(true));
  play.addEventListener('click', () => {
    const st = view.state();
    if (st.playing) view.pause();
    else if (st.sequence || (!st.finished && st.t > 0)) view.resume();
    else view.playAll();
  });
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
    const d = H && H.data, hs = H && H.state, items = (H && H.items) || [], S = (H && H.status) || { phase: 'loading' };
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
          none: ['Fixing hardware for this mounting', 'Not yet supplied: to be confirmed by AEROEX.'],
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
            const sm = document.createElement('small'); sm.className = 'hw-source'; sm.textContent = it.source; sm.title = it.detail || it.source; li.append(sm);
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
          b.title = [it.name, it.where, it.part, it.note].filter(Boolean).join(' \u2014 ');
          li.append(b); return li;
        }));
      }
    }
    if (!d || !items.length) return;
    const cur = st.stage === 2 ? 'base' : st.stage === 3 ? 'unit' : null;
    for (const li of hwList.children) {
      const g = li.dataset.group, gStage = g === 'base' ? 2 : g === 'unit' ? 3 : null;
      li.classList.toggle('is-current', g === cur);
      li.classList.toggle('is-done', gStage !== null && st.stage > gStage);
      li.classList.toggle('is-next', gStage !== null && st.stage < gStage);
      if (!li.dataset.item) continue;
      const id = li.dataset.item, role = id.split(':')[1], state = li.querySelector('.hw-state');
      const live = g === cur && hs;
      const active = !!(live && (hs.phase === 'reveal' ? role !== 'tool' : hs.active >= 0 && (role !== 'tool' || !!hs.tool)));
      li.classList.toggle('is-active', active); li.classList.toggle('is-selected', id === selectedItem);
      let txt = '';
      if (gStage !== null && st.stage > gStage) txt = role === 'tool' ? '' : 'fitted';
      else if (live) {
        if (role === 'bolt') txt = hs.phase === 'before' ? '' : hs.phase === 'reveal' ? 'ready' : hs.phase === 'place' ? 'placing' : `${hs.installed} / ${hs.total} fastened`;
        else if (role === 'tool') txt = hs.active >= 0 ? `bolt ${hs.active + 1} of ${hs.total}` : hs.phase === 'done' ? 'done' : '';
        else txt = hs.phase === 'done' ? 'fitted' : hs.phase === 'before' ? '' : 'ready';
      }
      state.textContent = txt;
    }
  }

  /** The 3D selection changed: mark its hardware row (a bolt, washer or nut, or one of the unit's base clip nuts). */
  function markSelected(sel) {
    const items = view.state().hardware.items || [];
    const m = sel && /^hw:(base|unit):(bolt|washer|nut)$/.exec(sel.key);
    const clip = ['n168', 'n169', 'n170', 'n171', 'n172', 'n173', 'n174', 'n175'];
    selectedItem = !sel ? null : m ? `${m[1]}:${m[2]}` : clip.some((n) => sel.key === `part:${n}`) && items.some((i) => i.id === 'unit:nut') ? 'unit:nut' : null;
    for (const li of hwList.children) li.classList.toggle('is-selected', li.dataset.item === selectedItem);
  }
  return { render, markSelected };
}
