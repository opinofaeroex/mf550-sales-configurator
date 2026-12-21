import { STAGES } from '../install/InstallationView.js';

const $ = (id) => document.getElementById(id);
const MACHINE = 'CNC lathe (demonstration model, TT1800SY class)';

/** Stage texts: what the stage shows, from the installation data (nothing beyond it). */
export function stageText(st) {
  const m = st.mounting, d = st.place, M = st.machine; if (!d || !M) return '';
  const surface = d.surface === 'roof' ? 'roof' : d.surface === 'floor' ? 'floor beside the machine' : 'right end wall';
  return [
    `${MACHINE}. Published envelope ${M.published.lengthMm} × ${M.published.widthMm} × ${M.published.heightMm} mm (L × W × H). Nothing fitted yet.`,
    `${d.why} Opening Ø ${d.opening.diameterMm} mm in the ${d.opening.surface}.`,
    `${m.long} (kit ${m.kits.join(' + ')}) on the ${surface}${d.hose ? `; a Ø ${d.hoseDiameterMm} mm hose joins its collar to the opening` : ''}. Its fixing to the machine is not in the CAD: to be confirmed by AEROEX engineering.`,
    st.hardware && st.hardware.data
      ? 'The unit is lowered into the tray: its 8 clip-nut holes line up with the tray\u2019s 8 flange slots (from the CAD). Then the 8 serrated flange bolts 1/4-20 \u00d7 3/4 in go through the slots into the clip nuts.'
      : 'The unit is lowered into the tray: its 8 clip-nut holes line up with the tray\u2019s 8 flange slots (from the CAD). The fastener for this mounting is to be confirmed by AEROEX.',
    `${m.long} installed${d.checks.ok ? ': no part of the base, the unit or the hose intersects the machine (checked in the CAD)' : ''}.`,
  ][st.stage];
}
export const DEMO_NOTE = 'Demonstration machine and layout (agreed with AEROEX) — not an installation drawing.';

/**
 * The installation panel: View Installation toggle, stage card, and the stage bar — previous, the five stages (each
 * plays its own stage), next, Play / Pause / Resume, Replay stage, Refocus, Exploded, and a progress line.
 */
export function installationPanel(view, store, toast, refit = () => {}) {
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

  btn.addEventListener('click', async () => {
    if (view.active) { view.exit(); return; }
    btn.disabled = true; btn.textContent = 'Loading the machine…';
    try { await view.enter(); } catch (e) { console.error('[installation]', e); toast('The installation view could not be loaded. Check the connection and try again.'); }
    btn.disabled = false; render(view.state());
  });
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
    btn.setAttribute('aria-pressed', String(st.active)); btn.textContent = st.active ? 'Back to Product View' : 'View Installation';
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
    const H = st.hardware, show = st.stage >= 3;
    hw.hidden = !show; if (!show) return;
    const d = H && H.data, hs = H && H.state;
    const key = d ? `${H.mounting}` : `none:${H && H.mounting}`;
    if (key !== hwKey) {
      hwKey = key;
      $('inst-hw-title').textContent = d ? d.title : `Hardware: ${st.mounting.long}`;
      if (!d) {
        const li = document.createElement('li'); li.className = 'hw-row is-flag';
        li.innerHTML = '<span class="hw-name"></span><span class="hw-where"></span>';
        li.querySelector('.hw-name').textContent = 'Fixing hardware for this mounting';
        li.querySelector('.hw-where').textContent = 'Not yet supplied: to be confirmed by AEROEX. (Hardware is shown only where it is verified: the Standard Base.)';
        hwList.replaceChildren(li);
      } else {
        hwList.replaceChildren(...d.items.map((it) => {
          const li = document.createElement('li'); li.className = `hw-row${it.qty ? '' : ' is-flag'}`; li.dataset.item = it.id;
          const b = document.createElement(it.qty ? 'button' : 'div'); if (it.qty) { b.type = 'button'; b.title = `Show ${it.name} in 3D`; b.addEventListener('click', () => view.focusHardware(it.id)); }
          b.className = 'hw-main';
          b.innerHTML = '<span class="hw-qty"></span><span class="hw-name"></span><span class="hw-state"></span><span class="hw-where"></span>';
          b.querySelector('.hw-qty').textContent = it.qty ? `${it.qty} \u00d7` : '?';
          b.querySelector('.hw-name').textContent = it.name;
          b.querySelector('.hw-where').textContent = `${it.where}${it.part ? ` \u00b7 ${it.part}` : ''}${it.status ? ` \u00b7 ${it.status}` : ''}`;
          li.append(b); return li;
        }));
      }
    }
    if (!d) return;
    for (const li of hwList.children) {
      const id = li.dataset.item, state = li.querySelector('.hw-state');
      const active = !!(hs && hs.active.includes(id));
      li.classList.toggle('is-active', active); li.classList.toggle('is-selected', id === selectedItem);
      if (id === 'flange-bolt') state.textContent = !hs || hs.phase === 'before' ? '' : hs.phase === 'intro' ? 'ready' : `${hs.installed} / ${hs.total} fastened`;
      if (id === 'clip-nut') state.textContent = 'on the unit';
      if (id === 'machine-fixing') state.textContent = 'to be confirmed';
    }
  }

  /** The 3D selection changed: mark its hardware row (a bolt, or one of the unit's base clip nuts). */
  function markSelected(sel) {
    const d = view.state().hardware.data;
    const nutNodes = d ? (d.items.find((i) => i.id === 'clip-nut') || {}).nodes || [] : [];
    selectedItem = !sel ? null : sel.key === 'hw:flange-bolt' ? 'flange-bolt' : nutNodes.some((n) => sel.key === `part:${n}`) ? 'clip-nut' : null;
    for (const li of hwList.children) li.classList.toggle('is-selected', li.dataset.item === selectedItem);
  }
  return { render, markSelected };
}
