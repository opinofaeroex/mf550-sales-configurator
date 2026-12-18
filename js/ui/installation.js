import { STAGES, TOTAL } from '../install/InstallationView.js';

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
    'The unit stands in the tray and is fixed by 8 screws through the tray\u2019s flange slots into its 8 bottom clip nuts (from the CAD).',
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
    [...prog.children].forEach((seg, i) => { seg.firstChild.style.width = `${i < st.stage ? 100 : i > st.stage ? 0 : Math.round(100 * Math.min(1, st.t / STAGES[i].dur))}%`; });
    prog.setAttribute('aria-valuenow', String(Math.round(st.progress * 100)));
    $('inst-kicker').textContent = `Installation · stage ${st.stage + 1} of ${STAGES.length} · ${st.mounting.long}`;
    $('inst-title').textContent = STAGES[st.stage].title;
    $('inst-text').textContent = stageText(st);
    $('inst-note').textContent = DEMO_NOTE;
    refit();
  }
  return { render, total: TOTAL };
}
