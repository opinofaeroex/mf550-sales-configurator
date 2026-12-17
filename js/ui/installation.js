import { STEPS } from '../install/InstallationView.js';

const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** The installation panel: View Installation toggle, step chips, prev / next / play, exploded view, step texts. */
export function installationPanel(view, store, toast, refit = () => {}) {
  const btn = $('btn-install'), vp = $('viewport'), steps = $('inst-steps');
  steps.replaceChildren(...STEPS.map((s, i) => {
    const li = document.createElement('li'), b = document.createElement('button');
    b.type = 'button'; b.textContent = `${i + 1}. ${s.title}`; b.dataset.step = String(i);
    b.addEventListener('click', () => { stopPlay(); view.go(i); });
    li.append(b); return li;
  }));
  let playing = 0, playingOn = false;
  const stopPlay = () => { playing++; playingOn = false; $('inst-play').textContent = 'Play'; };

  btn.addEventListener('click', async () => {
    if (view.active) { stopPlay(); view.exit(); return; }
    btn.disabled = true; btn.textContent = 'Loading the machine…';
    try { await view.enter(); } catch (e) { console.error('[installation]', e); toast('The installation view could not be loaded. Check the connection and try again.'); }
    btn.disabled = false; render(view.state());
  });
  $('inst-prev').addEventListener('click', () => { stopPlay(); view.go(view.step - 1); });
  $('inst-next').addEventListener('click', () => { stopPlay(); view.go(view.step + 1); });
  $('inst-explode').addEventListener('change', (e) => view.setExploded(e.target.checked));
  $('inst-play').addEventListener('click', async () => {
    if (playingOn) { stopPlay(); return; }
    playingOn = true; const id = ++playing; $('inst-play').textContent = 'Stop';
    for (let i = 0; i < STEPS.length; i++) {
      if (id !== playing || !view.active) return;
      await view.go(i); await wait(i === 1 ? 1700 : 1200);
    }
    if (id === playing) stopPlay();
  });
  // a mounting change while installed: same step, new location
  store.subscribe(async (v) => { if (!view.active) return; await view.product.ready; view.place(); view.camera(true); render(view.state()); });
  view.onChange(render);

  function render(st) {
    btn.setAttribute('aria-pressed', String(st.active)); btn.textContent = st.active ? 'Back to Product View' : 'View Installation';
    vp.classList.toggle('is-installing', st.active);
    $('inst-card').hidden = $('inst-bar').hidden = !st.active;
    $('btn-filter-view').hidden = st.active;
    if (!st.active || !st.place) { refit(); return; }
    const m = st.mounting, d = st.place, M = st.machine;
    for (const b of steps.querySelectorAll('button')) b.setAttribute('aria-current', Number(b.dataset.step) === st.step ? 'step' : 'false');
    $('inst-kicker').textContent = `Installation · step ${st.step + 1} of ${STEPS.length} · ${m.long}`;
    $('inst-title').textContent = STEPS[st.step].title;
    const surface = d.surface === 'roof' ? 'roof' : d.surface === 'floor' ? 'floor beside the machine' : 'right end wall';
    const text = [
      `${M.model}. Published envelope ${M.published.lengthMm} × ${M.published.widthMm} × ${M.published.heightMm} mm (L × W × H). Nothing fitted yet.`,
      `${d.why} Opening Ø ${d.opening.diameterMm} mm in the ${d.opening.surface}.`,
      `${m.long} — kit ${m.kits.join(' + ')} — on the ${surface}${d.hose ? `; a Ø ${d.hoseDiameterMm} mm hose joins its collar to the opening` : ''}.`,
      'The unit stands in the tray and is fixed by 8 screws through the tray\u2019s flange slots into its 8 bottom clip nuts.',
      `${m.long} installed${d.checks.ok ? ': no part of the base, the unit or the hose intersects the machine (checked in the CAD)' : ''}.`,
    ][st.step];
    $('inst-text').textContent = text;
    $('inst-note').textContent = 'Demonstration machine and layout (agreed with AEROEX) — not an installation drawing.';
    refit();
  }
}
