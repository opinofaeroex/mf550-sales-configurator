import { configured, messageOf } from '../backend/client.js';
import * as api from '../backend/api.js';
import { MOUNTINGS, HEPA_TITLE, PREFILTER_TITLE } from '../config/catalog.js';
import { INSTALL_VIDEOS, videosReady } from '../config/media.js';

const $ = (id) => document.getElementById(id);
const fmt = (d) => new Date(d).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k !== null && k !== undefined)); return e; };

/** One modal dialog for every backend action (native <dialog>: focus trap, Esc, backdrop). */
export function openDialog(title, body, actions = []) {
  const dlg = $('dlg');
  $('dlg-title').textContent = title;
  $('dlg-body').replaceChildren(...[].concat(body));
  $('dlg-actions').replaceChildren(...actions);
  if (!dlg.open) dlg.showModal();
  return dlg;
}
export const closeDialog = () => { const d = $('dlg'); if (d.open) d.close(); };
const button = (label, onClick, cls = 'btn') => { const b = el('button', { type: 'button', className: cls, textContent: label }); b.addEventListener('click', onClick); return b; };
const status = (text, kind = '') => el('p', { className: `dlg-status ${kind}`, textContent: text, role: kind === 'is-error' ? 'alert' : 'status' });

/** A labelled field; `spec` mirrors the database constraints (supabase/migrations). */
function field(name, label, spec = {}) {
  const input = el(spec.multiline ? 'textarea' : 'input', { name, id: `f-${name}`, required: !!spec.required, ...spec.attrs });
  if (!spec.multiline) input.type = spec.type || 'text';
  return el('label', { className: 'dlg-field' }, el('span', { textContent: label + (spec.required ? ' *' : '') }), input);
}
const formData = (root) => Object.fromEntries([...root.querySelectorAll('input,textarea')].map((i) => [i.name, i.value.trim()]));

/** Validation in the browser = convenience; the database repeats it (and is the authority). */
export function validateQuote(f) {
  const errors = [];
  if (f.name.length < 2 || f.name.length > 120) errors.push('Name: 2 to 120 characters.');
  if (f.company.length < 2 || f.company.length > 160) errors.push('Company: 2 to 160 characters.');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email) || f.email.length > 254) errors.push('Email: a valid address.');
  if (f.phone && !/^[0-9+()\-.\s]{6,40}$/.test(f.phone)) errors.push('Phone: digits, spaces and + ( ) - . only.');
  const q = Number(f.quantity || 1); if (!Number.isInteger(q) || q < 1 || q > 999) errors.push('Quantity: 1 to 999.');
  if ((f.comments || '').length > 4000) errors.push('Comments: 4000 characters at most.');
  return errors;
}
export const quoteFields = () => [
  field('name', 'Contact name', { required: true, attrs: { maxLength: 120, autocomplete: 'name' } }),
  field('company', 'Company', { required: true, attrs: { maxLength: 160, autocomplete: 'organization' } }),
  field('email', 'Email', { required: true, type: 'email', attrs: { maxLength: 254, autocomplete: 'email' } }),
  field('phone', 'Phone', { type: 'tel', attrs: { maxLength: 40, autocomplete: 'tel' } }),
  field('country', 'Country / region', { attrs: { maxLength: 80, autocomplete: 'country-name' } }),
  field('quantity', 'Quantity', { type: 'number', attrs: { min: 1, max: 999, value: '1' } }),
  field('comments', 'Comments or special requirements', { multiline: true, attrs: { maxLength: 4000, rows: 3 } }),
];

/** Header session controls and the Save / Quote / Saved actions, bound to the session and the store. */
export function backendUi({ session, store, toast, appVersion, refit = () => {} }) {
  const chip = $('session-chip'), signin = $('btn-signin'), logout = $('btn-logout');
  const save = $('btn-save'), quote = $('btn-quote'), saved = $('btn-saved'), send = $('btn-send-video');
  let lastSaved = null;                                          // { id, ref, key, mine } of the configuration saved / opened here
  let me = null;

  session.subscribe((s) => {
    const on = s.status === 'employee';
    chip.textContent = !s.configured ? 'Preview · backend not connected' : on ? s.name || s.email : s.status === 'loading' || s.status === 'checking' ? 'Checking sign-in…' : 'Not signed in';
    chip.title = !s.configured ? 'Sign-in, saving, quotes and customer links need the AEROEX Supabase project (docs/BACKEND.md).' : on ? `Signed in as ${s.email}` : '';
    signin.hidden = !s.configured || on; logout.hidden = !on; logout.disabled = !on;
    const why = !s.configured ? 'Needs the AEROEX backend (Supabase project not connected yet)' : on ? '' : 'Sign in with your @aeroex.com Google account';
    me = on ? s.userId : null;
    for (const b of [save, quote, saved, send]) { b.disabled = !on; b.title = why; }
    if (on) send.title = 'Send the installation video of this mounting to a customer (7-day link)';
    if (!videosReady()) { send.disabled = true; send.title = INSTALL_VIDEOS.reason; }   // never an active button without its video
    $('actions-note').textContent = !s.configured ? 'Saving, quotes and customer links need the AEROEX backend (not connected yet).'
      : on ? `Signed in: save, request quotes and share 7-day customer links.${videosReady() ? '' : ' SEND VIDEO is off while the installation videos are revised.'}`
      : 'Sign in with your @aeroex.com Google account to save, quote and share.';
    if (s.message) toast(s.message);
    refit();
  });
  signin.addEventListener('click', () => session.signIn());
  logout.addEventListener('click', () => session.signOut());

  // ---- Save Configuration ------------------------------------------------------------------------------------------
  save.addEventListener('click', () => {
    const v = store.view, body = el('div', {}, summaryOf(v), field('title', 'Title (optional)', { attrs: { maxLength: 120, placeholder: 'e.g. Precision Parts — line 3 lathe' } }),
      field('notes', 'Internal notes (optional)', { multiline: true, attrs: { maxLength: 2000, rows: 3 } }));
    const run = (update) => async () => {
      for (const b of buttons) b.disabled = true; body.querySelector('.dlg-status')?.remove(); body.append(status(update ? 'Updating…' : 'Saving…'));
      try {
        const f = formData(body);
        const r = update ? await api.updateConfiguration(lastSaved.id, v, f, appVersion, lastSaved.key) : await api.saveConfiguration(v, f, appVersion);
        const ref = r.ref, when = r.updated_at || r.created_at;
        lastSaved = { id: r.id, ref, key: v.key, mine: true };
        openDialog(update ? 'Configuration updated' : 'Configuration saved', [el('p', { className: 'dlg-big', textContent: ref }), summaryOf(v), status(`${update ? 'Updated' : 'Saved'} ${fmt(when)} (confirmed by the AEROEX server).`, 'is-ok')],
          [button('Create customer link', () => shareFlow(lastSaved), 'btn btn-primary'), button('Close', closeDialog)]);
      } catch (e) { body.querySelector('.dlg-status')?.remove(); body.append(status(messageOf(e), 'is-error')); for (const b of buttons) b.disabled = false; }
    };
    // a configuration opened from the saved list (and saved by this employee) can be updated instead of saved again
    const canUpdate = lastSaved && lastSaved.mine;
    const buttons = canUpdate ? [button(`Update ${lastSaved.ref}`, run(true), 'btn btn-primary'), button('Save as new', run(false))] : [button('Save', run(false), 'btn btn-primary')];
    openDialog('Save Configuration', body, [...buttons, button('Cancel', closeDialog)]);
  });

  // ---- Request a Quote ---------------------------------------------------------------------------------------------
  quote.addEventListener('click', () => {
    const v = store.view, body = el('div', { className: 'dlg-form' }, summaryOf(v), ...quoteFields());
    const go = button('Submit request', async () => {
      body.querySelector('.dlg-status')?.remove();
      const f = formData(body), errors = validateQuote(f);
      if (errors.length) { body.append(status(errors.join(' '), 'is-error')); return; }
      go.disabled = true; body.append(status('Sending…'));
      try {
        const r = await api.submitQuote(v, f, lastSaved && lastSaved.key === v.key ? lastSaved.id : null);
        openDialog('Quote request received', [el('p', { className: 'dlg-big', textContent: r.ref }), summaryOf(v),
          status(`Recorded by the AEROEX server ${fmt(r.created_at)}. Quote reference ${r.ref}.`, 'is-ok')], [button('Close', closeDialog, 'btn btn-primary')]);
      } catch (e) { body.querySelector('.dlg-status')?.remove(); body.append(status(messageOf(e), 'is-error')); go.disabled = false; }
    }, 'btn btn-primary');
    openDialog('Request a Quote', body, [go, button('Cancel', closeDialog)]);
  });

  // ---- Saved configurations + customer links -----------------------------------------------------------------------
  saved.addEventListener('click', async () => {
    openDialog('Saved configurations', status('Loading…'), [button('Close', closeDialog)]);
    try {
      const rows = await api.listConfigurations();
      const list = el('ul', { className: 'saved-list' }, ...rows.map((r) => {
        const m = MOUNTINGS.find((x) => x.id === r.mounting);
        const links = el('div', { className: 'saved-links' });
        const li = el('li', {}, el('div', { className: 'saved-main' },
          el('b', { textContent: r.ref }), el('span', { textContent: r.title || m.long }), el('code', { textContent: r.config_key }),
          el('small', { textContent: `${r.created_by_name} · ${fmt(r.created_at)}` })),
          el('div', { className: 'saved-actions' },
            button('Open', () => { const p = { mounting: r.mounting, hepa: r.hepa, carbon: r.carbon, prefilter: !!r.prefilter }; store.set(p); lastSaved = { id: r.id, ref: r.ref, key: r.config_key, mine: !!me && r.created_by === me }; closeDialog(); toast(`Opened ${r.ref}`); }),
            button('Customer link…', () => shareFlow({ id: r.id, ref: r.ref, key: r.config_key })),
            button('Links', () => showLinks(r.id, links))), links);
        return li;
      }));
      openDialog('Saved configurations', rows.length ? list : status('No saved configuration yet.'), [button('Close', closeDialog)]);
    } catch (e) { openDialog('Saved configurations', status(messageOf(e), 'is-error'), [button('Close', closeDialog)]); }
  });

  async function showLinks(configId, box) {
    box.replaceChildren(status('Loading links…'));
    try {
      const rows = await api.listShares(configId), now = Date.now();
      box.replaceChildren(rows.length ? el('ul', { className: 'link-list' }, ...rows.map((s) => {
        const state = s.revoked_at ? 'revoked' : new Date(s.expires_at) <= now ? 'expired' : 'active';
        const li = el('li', { className: `is-${state}` }, el('span', { textContent: `${s.customer_label || 'Customer link'} · ${state === 'active' ? `expires ${fmt(s.expires_at)}` : state} · ${s.view_count} view(s)` }));
        if (state === 'active') li.append(button('Revoke', async (e) => {
          e.currentTarget.disabled = true;
          try { await api.revokeShare(s.id); toast('Link revoked'); showLinks(configId, box); } catch (err) { toast(messageOf(err)); }
        }));
        return li;
      })) : status('No customer link yet.'));
    } catch (e) { box.replaceChildren(status(messageOf(e), 'is-error')); }
  }

  function shareFlow(cfg) {
    const body = el('div', {}, el('p', { textContent: `Read-only presentation of ${cfg.ref} (${cfg.key}) for a customer. The link works for 7 days unless revoked.` }),
      field('label', 'Prepared for (optional)', { attrs: { maxLength: 120, placeholder: 'Customer or company name' } }));
    const go = button('Create link', async () => {
      go.disabled = true; body.append(status('Creating…'));
      try {
        const r = await api.createShare(cfg.id, formData(body).label), url = api.shareUrl(r.token);
        const box = el('input', { className: 'share-url', readOnly: true, value: url });
        openDialog('Customer link created', [box, status(`${cfg.ref}${videosReady() ? ` with the installation video ${r.video}` : ''}. Valid until ${fmt(r.expires_at)} (7 days). Shown once — copy it now; it can be revoked from Saved configurations.`, 'is-ok')],
          [button('Copy link', async () => { try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch { box.select(); } }, 'btn btn-primary'), button('Close', closeDialog)]);
        box.select();
      } catch (e) { body.querySelector('.dlg-status')?.remove(); body.append(status(messageOf(e), 'is-error')); go.disabled = false; }
    }, 'btn btn-primary');
    openDialog('Create customer link', body, [go, button('Cancel', closeDialog)]);
  }

  // ---- SEND VIDEO: the pre-made installation video of the selected mounting, in a 7-day customer link ----------------
  send.addEventListener('click', () => {
    if (!videosReady()) return;                                   // on hold: the button is disabled; nothing to send
    const v = store.view, file = `install-${v.selection.mounting}.mp4`;
    const player = el('video', { className: 'v-player', controls: true, playsInline: true, preload: 'metadata' });
    const vstat = status('Loading the installation video…');
    const body = el('div', {}, el('p', { textContent: `The ${v.labels.mountingLong} installation video (made from the installation animation), with this configuration, in a read-only customer page that works for 7 days.` }),
      summaryOf(v), player, vstat,
      field('label', 'Prepared for (optional)', { attrs: { maxLength: 120, placeholder: 'Customer or company name' } }));
    api.employeeVideoUrl(file).then((url) => {
      player.src = url;
      player.addEventListener('loadedmetadata', () => { vstat.textContent = `${file} · ${player.duration.toFixed(0)} s`; }, { once: true });
      player.addEventListener('error', () => { vstat.className = 'dlg-status is-error'; vstat.textContent = `The video ${file} could not be played (not in storage yet?).`; }, { once: true });
    }).catch((e) => { vstat.className = 'dlg-status is-error'; vstat.textContent = `The video ${file} could not be loaded: ${messageOf(e)}`; });
    const go = button('Create 7-day link', async () => {
      go.disabled = true; body.querySelector('.dlg-status.is-error')?.remove(); const st = status('Saving the configuration and creating the link…'); body.append(st);
      try {
        let cfg = lastSaved && lastSaved.key === v.key ? lastSaved : null;
        if (!cfg) { const r = await api.saveConfiguration(v, { title: formData(body).label ? `For ${formData(body).label}` : '' }, appVersion); cfg = lastSaved = { id: r.id, ref: r.ref, key: v.key, mine: true }; }
        const r = await api.createShare(cfg.id, formData(body).label), url = api.shareUrl(r.token);
        const box = el('input', { className: 'share-url', readOnly: true, value: url });
        openDialog('Video link ready', [box, summaryOf(v), status(`Configuration ${cfg.ref} with the installation video ${r.video}. Valid until ${fmt(r.expires_at)} (7 days). Shown once — copy it now; it can be revoked from Saved configurations.`, 'is-ok')],
          [button('Copy link', async () => { try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch { box.select(); } }, 'btn btn-primary'), button('Close', closeDialog)]);
        box.select();
      } catch (e) { st.remove(); body.append(status(messageOf(e), 'is-error')); go.disabled = false; }
    }, 'btn btn-primary');
    openDialog('Send installation video', body, [go, button('Cancel', closeDialog)]);
  });

  function summaryOf(v) {
    return el('dl', { className: 'dlg-summary' },
      el('div', {}, el('dt', { textContent: 'Mounting' }), el('dd', { textContent: v.labels.mountingLong })),
      el('div', {}, el('dt', { textContent: HEPA_TITLE }), el('dd', { textContent: v.labels.hepa.replace('HEPA ', '') })),
      el('div', {}, el('dt', { textContent: 'Carbon filter' }), el('dd', { textContent: v.labels.carbon })),
      el('div', {}, el('dt', { textContent: PREFILTER_TITLE }), el('dd', { textContent: v.labels.prefilter })),
      el('div', {}, el('dt', { textContent: 'Configuration ID' }), el('dd', {}, el('code', { textContent: v.key }))));
  }
  return { get lastSaved() { return lastSaved; } };
}

export { configured };
