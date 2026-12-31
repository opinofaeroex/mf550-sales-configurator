/**
 * Backend flows of the configurator and the customer page, against a MOCKED Supabase API (the browser side).
 * The database rules themselves (RLS, @aeroex.com, links, expiry, revocation) are tested on a real Postgres by
 * supabase/tests/run.sh. Together they cover the chain; a live Supabase project is still needed for an end-to-end run.
 *
 *   node tests/backend.cjs        (MF550_GLB=/path/to/MF-550-210-B_GROUPED_ASSEMBLY.glb to avoid the network)
 */
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(path.join(require('child_process').execSync('npm root -g').toString().trim(), 'playwright'))); }
const ROOT = path.join(__dirname, '..');
const PORT = 8730 + Math.floor(Math.random() * 90), BASE = `http://127.0.0.1:${PORT}/`;
const SB = 'https://test-project.supabase.co';
let failures = 0, passed = 0;
const check = (ok, msg) => { if (ok) passed++; else failures++; console.log(`  ${ok ? '✓' : '✗'} ${msg}`); };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

// a short H.264 MP4 standing in for an installation video in the mocked private bucket
const FIXTURE = (() => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mf550-be-')), 'install.mp4');
  try { execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=10', '-t', '2', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', f]); return f; } catch { return null; }
})();

function mockApi(opts = {}) {
  const st = { configs: [], quotes: [], shares: [], calls: [], signed: [], authorize: null, failNextQuote: !!opts.failNextQuote, employee: opts.employee !== false };
  const json = (route, status, body, headers = {}) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', ...headers }, body: body === undefined ? '' : JSON.stringify(body) });
  const handler = async (route) => {
    const req = route.request(), url = new URL(req.url()), m = req.method(), p = url.pathname;
    if (m === 'OPTIONS') return json(route, 204);
    let body = null; try { body = req.postDataJSON(); } catch { body = null; }
    st.calls.push({ m, p, body, accept: req.headers().accept || '' });
    const single = (req.headers().accept || '').includes('vnd.pgrst.object');
    if (p === '/auth/v1/authorize') { st.authorize = req.url(); return route.fulfill({ status: 200, contentType: 'text/html', body: '<p>Google sign-in (mock)</p>' }); }
    if (p === '/auth/v1/user') return json(route, 200, opts.user);
    if (p === '/auth/v1/logout') return json(route, 204);
    if (p === '/rest/v1/rpc/is_employee') return json(route, 200, st.employee);
    if (p === '/rest/v1/configurations' && m === 'POST') {
      const keyOk = body.config_key === `MF550-${{ standard: 'STD', pedestal: 'PED', 'offset-pedestal': 'OFFPED', 'side-mount': 'SIDE', 'floor-stand': 'FLOOR', 'machine-stand': 'MACH' }[body.mounting]}-${body.hepa.toUpperCase()}-${body.carbon ? 'C1' : 'C0'}${body.prefilter ? '-P1' : ''}`;
      if (!keyOk) return json(route, 400, { code: '23514', message: 'violates check constraint' });
      const row = { ...body, id: `cfg-${st.configs.length + 1}`, ref: `CFG-2026-0000${st.configs.length + 1}`, created_at: new Date().toISOString(), created_by: opts.user && opts.user.id, created_by_name: 'Alice Martin' };
      st.configs.unshift(row); return json(route, 201, single ? row : [row]);
    }
    if (p === '/rest/v1/configurations' && m === 'PATCH') {
      const id = (url.searchParams.get('id') || '').replace(/^eq\./, ''), row = st.configs.find((c) => c.id === id);
      if (!row) return json(route, 404, { message: 'not found' });
      Object.assign(row, body, { updated_at: new Date().toISOString() });
      return json(route, 200, single ? row : [row]);
    }
    if (p === '/rest/v1/configurations' && m === 'GET') return json(route, 200, st.configs);
    if (p === '/rest/v1/quote_requests' && m === 'POST') {
      if (st.failNextQuote) { st.failNextQuote = false; return json(route, 503, { message: 'NetworkError when attempting to fetch resource' }); }
      const row = { ref: `Q-2026-0000${st.quotes.length + 1}`, created_at: new Date().toISOString() }; st.quotes.push({ ...body, ...row });
      return json(route, 201, single ? row : [row]);
    }
    if (p === '/rest/v1/rpc/create_share') {
      const cfg = st.configs.find((c) => c.id === body.p_configuration_id);
      const tok = `tok_${'x'.repeat(40)}${st.shares.length}`, row = { share_id: `sh-${st.shares.length + 1}`, token: tok, expires_at: new Date(Date.now() + 7 * 864e5).toISOString(), video: `install-${cfg.mounting}.mp4` };
      st.shares.push({ id: row.share_id, configuration_id: body.p_configuration_id, customer_label: body.p_customer_label, token: tok, expires_at: row.expires_at, video: row.video, revoked_at: null, view_count: 0, created_at: new Date().toISOString(), created_by_name: 'Alice Martin' });
      return json(route, 200, [row]);
    }
    if (p === '/rest/v1/shares') return json(route, 200, st.shares.filter((s) => url.searchParams.get('configuration_id') === `eq.${s.configuration_id}`).map(({ token, ...s }) => s));
    if (p === '/rest/v1/rpc/revoke_share') { const s = st.shares.find((x) => x.id === body.p_share_id); s.revoked_at = new Date().toISOString(); return json(route, 200, s.revoked_at); }
    if (p === '/rest/v1/rpc/get_shared_configuration') {
      const t = body.p_token || '';
      if (t.startsWith('validpre')) return json(route, 200, { ok: true, configuration: { key: 'MF550-STD-H95-C0-P1', mounting: 'standard', hepa: 'h95', carbon: false, prefilter: true, title: 'Swiss lathe', ref: 'CFG-2026-00009', savedAt: '2026-12-30T10:00:00Z' },
        link: { expiresAt: new Date(Date.now() + 5 * 864e5).toISOString(), preparedFor: 'Precision Parts Ltd', createdAt: new Date().toISOString() }, video: { file: 'install-standard.mp4', mounting: 'standard' }, contact: { name: 'Alice Martin', email: 'alice@aeroex.com' } });
      if (t.startsWith('valid')) return json(route, 200, { ok: true, configuration: { key: 'MF550-SIDE-H99-C1', mounting: 'side-mount', hepa: 'h99', carbon: true, title: 'Line 3', ref: 'CFG-2026-00007', savedAt: '2026-12-17T10:00:00Z' },
        link: { expiresAt: new Date(Date.now() + 5 * 864e5).toISOString(), preparedFor: 'Precision Parts Ltd' }, contact: { name: 'Alice Martin', email: 'alice@aeroex.com' }, video: { file: 'install-side-mount.mp4', mounting: 'side-mount' } });
      if (t.startsWith('expired')) return json(route, 200, { ok: false, reason: 'expired', expiredAt: '2026-12-10T10:00:00Z' });
      if (t.startsWith('revoked')) return json(route, 200, { ok: false, reason: 'revoked' });
      return json(route, 200, { ok: false, reason: 'invalid' });
    }
    if (p === '/rest/v1/rpc/request_quote_from_share') return json(route, 200, 'Q-2026-00042');
    // private bucket: a signed URL for an employee (RLS) …
    if (p.startsWith('/storage/v1/object/sign/install-videos/') && m === 'POST') { st.signed.push(p.split('/').pop()); return json(route, 200, { signedURL: `/object/sign/install-videos/${p.split('/').pop()}?token=mock-signed` }); }
    if (p.startsWith('/storage/v1/object/sign/install-videos/') && m === 'GET') {
      if (!FIXTURE) return json(route, 404, { message: 'no fixture' });
      return route.fulfill({ status: 200, path: FIXTURE, headers: { 'content-type': 'video/mp4', 'access-control-allow-origin': '*' } });
    }
    // … and for a customer, through the share-video Edge Function (which checks the link)
    if (p === '/functions/v1/share-video') {
      const t = (body && body.token) || '';
      if (t.startsWith('valid')) return json(route, 200, { ok: true, url: `${SB}/storage/v1/object/sign/install-videos/install-side-mount.mp4?token=mock-signed`, file: 'install-side-mount.mp4', mounting: 'side-mount', expiresIn: 3600 });
      return json(route, 200, { ok: false, reason: 'invalid' });
    }
    return json(route, 404, { message: `mock: ${m} ${p}` });
  };
  return { st, handler };
}

async function open(browser, { page: file = '', hash = '', session = null, api = mockApi(), configured = true, viewport = { width: 1600, height: 900 }, videos = null } = {}) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|NetworkError|503/.test(m.text())) errors.push(m.text()); });
  if (process.env.MF550_GLB) await page.route('https://opinofaeroex.github.io/**/*.glb', (r) => r.fulfill({ path: process.env.MF550_GLB, headers: { 'access-control-allow-origin': '*', 'content-type': 'model/gltf-binary' } }));
  await page.route('**/js/config/backend.js', (r) => r.fulfill({ contentType: 'text/javascript', body: configured
    ? `export const BACKEND = Object.freeze({ url: '${SB}', anonKey: 'test-anon-key', employeeDomain: 'aeroex.com' });`
    : "export const BACKEND = Object.freeze({ url: '', anonKey: '', employeeDomain: 'aeroex.com' });" }));
  await page.route(`${SB}/**`, api.handler);
  // videos: null = the shipped js/config/media.js (on hold); 'ready' = the state once the revised videos are approved
  if (videos) await page.route('**/js/config/media.js', (r) => r.fulfill({ contentType: 'text/javascript',
    body: `export const INSTALL_VIDEOS = Object.freeze({ status: '${videos}', reason: 'test' }); export const videosReady = () => INSTALL_VIDEOS.status === 'ready';` }));
  if (session) await page.addInitScript((s) => localStorage.setItem('sb-test-project-auth-token', JSON.stringify(s)), session);
  await page.addInitScript(() => {   // v1.0 knockout-hole dialog: answered automatically (window.__ko = 'ok' | 'cancel')
    window.__ko = window.__ko || 'cancel';
    document.addEventListener('DOMContentLoaded', () => {
      const d = document.getElementById('ko-dlg'); if (!d) return;
      new MutationObserver(() => { if (d.open) setTimeout(() => { if (d.open) document.getElementById(window.__ko === 'ok' ? 'ko-ok' : 'ko-cancel').click(); }, 0); }).observe(d, { attributes: true, attributeFilter: ['open'] });
    });
  });
  await page.goto(BASE + file + hash);
  return { page, errors, api };
}

function sessionFor(email, name) {
  const now = Math.floor(Date.now() / 1000), user = { id: '00000000-0000-0000-0000-00000000000a', aud: 'authenticated', role: 'authenticated', email, app_metadata: { provider: 'google' }, user_metadata: { full_name: name } };
  const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, email, role: 'authenticated', exp: now + 3600, app_metadata: user.app_metadata, user_metadata: user.user_metadata })}.c2ln`;
  return { session: { access_token: jwt, token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, refresh_token: 'r', user }, user };
}
const ready = (page) => page.waitForFunction(() => window.app && document.getElementById('vp-loading').classList.contains('is-done'), null, { timeout: 120000 });

(async () => {
  const server = spawn(process.execPath, [path.join(ROOT, 'tools/serve.mjs'), '--root', ROOT, '--port', String(PORT), '--host', '127.0.0.1'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 900));
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    console.log('\n[B1] signed out / non-employee');
    {
      const { page, errors, api } = await open(browser);
      await ready(page); await page.waitForFunction(() => document.getElementById('session-chip').textContent === 'Not signed in');
      const s = await page.evaluate(() => ({ signin: !document.getElementById('btn-signin').hidden, save: document.getElementById('btn-save').disabled, title: document.getElementById('btn-save').title }));
      await page.click('#btn-signin'); await page.waitForTimeout(1200);
      const a = api.st.authorize ? new URL(api.st.authorize) : null;
      check(s.signin && s.save && /@aeroex\.com Google/.test(s.title) && a && a.searchParams.get('provider') === 'google' && a.searchParams.get('hd') === 'aeroex.com' && a.searchParams.get('code_challenge_method') === 's256' && errors.length === 0,
        'signed out: "Sign in with Google" shown, Save / Quote disabled and say why; sign-in goes to Google OAuth (PKCE) with the aeroex.com hosted domain');
      await page.close();
    }
    {
      const { session, user } = sessionFor('mallory@gmail.com', 'Mallory');
      const api = mockApi({ employee: false, user });
      const { page } = await open(browser, { session, api });
      await ready(page); await page.waitForTimeout(1500);
      const s = await page.evaluate(() => ({ chip: document.getElementById('session-chip').textContent, save: document.getElementById('btn-save').disabled, toast: document.getElementById('toast').textContent }));
      check(s.chip === 'Not signed in' && s.save && /not an AEROEX Google account/.test(s.toast) && api.st.calls.some((c) => c.p === '/auth/v1/logout'),
        'an account the database does not accept as an employee is signed out again with a message; nothing is enabled');
      await page.close();
    }

    console.log('\n[B2] employee: save, quote, customer link, revoke');
    const { session, user } = sessionFor('alice@aeroex.com', 'Alice Martin');
    const api = mockApi({ user, failNextQuote: true });
    const { page, errors } = await open(browser, { session, api, hash: '#/configure/MF550-OFFPED-H99-C1', videos: 'ready' });
    await ready(page); await page.waitForFunction(() => document.getElementById('session-chip').textContent === 'Alice Martin', null, { timeout: 20000 });
    check(await page.evaluate(() => !document.getElementById('btn-save').disabled && !document.getElementById('btn-quote').disabled && !document.getElementById('btn-logout').hidden),
      'employee signed in (database said yes): name in the header, Save / Quote / Saved enabled, Log out shown');
    await page.click('#btn-save'); await page.fill('#f-title', 'Precision Parts — line 3'); await page.click('#dlg-actions .btn-primary');
    await page.waitForFunction(() => document.getElementById('dlg-title').textContent === 'Configuration saved');
    const saved = api.st.calls.find((c) => c.p === '/rest/v1/configurations' && c.m === 'POST');
    const ref = await page.evaluate(() => document.querySelector('#dlg-body .dlg-big').textContent);
    check(saved && saved.body.config_key === 'MF550-OFFPED-H99-C1' && saved.body.mounting === 'offset-pedestal' && saved.body.hepa === 'h99' && saved.body.carbon === true
      && saved.body.title === 'Precision Parts — line 3' && saved.body.assets.base.id === 'base-offset-pedestal' && saved.body.assets.kits === 'M05SIK-0008-XA' && ref === 'CFG-2026-00001',
      `Save Configuration sends the selection, its key and the CAD asset references; the reference shown (${ref}) is the one the server returned`);
    await page.click('#dlg-actions .btn-primary'); await page.fill('#f-label', 'Precision Parts Ltd'); await page.click('#dlg-actions .btn-primary');
    await page.waitForFunction(() => document.getElementById('dlg-title').textContent === 'Customer link created');
    const link = await page.evaluate(() => document.querySelector('.share-url').value);
    check(/present\.html#t=tok_x{40}0$/.test(link) && api.st.calls.some((c) => c.p === '/rest/v1/rpc/create_share' && c.body.p_configuration_id === 'cfg-1' && c.body.p_customer_label === 'Precision Parts Ltd'),
      'Create customer link: created by the server function for that saved configuration; the token is in the # part of the link (never sent to a server)');
    await page.keyboard.press('Escape');
    // quote: validation first, then a failing server, then success — success only after the server's reference
    await page.click('#btn-quote'); await page.click('#dlg-actions .btn-primary');
    const v1 = await page.evaluate(() => ({ err: document.querySelector('#dlg-body .dlg-status.is-error')?.textContent || '', sent: 0 }));
    const sentBefore = api.st.calls.filter((c) => c.p === '/rest/v1/quote_requests').length;
    await page.fill('#f-name', 'Dana Lee'); await page.fill('#f-company', 'Precision Parts Ltd'); await page.fill('#f-email', 'dana@precision.example'); await page.fill('#f-phone', '+1 705 555 0100'); await page.fill('#f-quantity', '2');
    await page.click('#dlg-actions .btn-primary');
    await page.waitForFunction(() => document.querySelector('#dlg-body .dlg-status.is-error'), null, { timeout: 20000 });
    const v2 = await page.evaluate(() => ({ title: document.getElementById('dlg-title').textContent, err: document.querySelector('#dlg-body .dlg-status.is-error').textContent }));
    await page.click('#dlg-actions .btn-primary');
    await page.waitForFunction(() => document.getElementById('dlg-title').textContent === 'Quote request received', null, { timeout: 20000 });
    const q = api.st.quotes[0], qref = await page.evaluate(() => document.querySelector('#dlg-body .dlg-big').textContent);
    check(/Name|Email/.test(v1.err) && sentBefore === 0, 'quote form: missing fields are reported in the form and nothing is sent');
    check(v2.title === 'Request a Quote' && /connection/i.test(v2.err), 'a failed submission shows an error and NO confirmation');
    check(q && q.config_key === 'MF550-OFFPED-H99-C1' && q.customer_name === 'Dana Lee' && q.quantity === 2 && q.configuration_id === 'cfg-1' && qref === 'Q-2026-00001',
      `quote request: confirmation and reference (${qref}) shown only after the server confirmed; linked to the saved configuration`);
    await page.keyboard.press('Escape');
    // SEND VIDEO: the pre-made video of the mounting (private bucket, signed for the employee), then a 7-day link
    check(await page.evaluate(() => { const b = document.getElementById('btn-send-video'); return b.textContent === 'SEND VIDEO' && !b.disabled && !document.getElementById('btn-video'); }),
      '[videos released] SEND VIDEO replaces Create Video and is enabled for a signed-in employee');
    await page.click('#btn-send-video');
    await page.waitForFunction(() => document.getElementById('dlg-title').textContent === 'Send installation video');
    if (FIXTURE) await page.waitForFunction(() => { const v = document.querySelector('#dlg-body video'); return v && v.readyState >= 1 && v.duration > 0; }, null, { timeout: 20000 });
    const sv = await page.evaluate(() => ({ src: document.querySelector('#dlg-body video').src, stat: document.querySelector('#dlg-body .dlg-status').textContent }));
    check(api.st.signed.includes('install-offset-pedestal.mp4') && /install-offset-pedestal\.mp4\?token=mock-signed/.test(sv.src) && (!FIXTURE || /install-offset-pedestal\.mp4 · \d+ s/.test(sv.stat)),
      `[videos released] SEND VIDEO plays the pre-made video of the selected mounting from the private bucket (signed URL for the employee): ${sv.stat}`);
    await page.fill('#f-label', 'Precision Parts Ltd'); await page.click('#dlg-actions .btn-primary');
    await page.waitForFunction(() => document.getElementById('dlg-title').textContent === 'Video link ready');
    const vl = await page.evaluate(() => ({ url: document.querySelector('.share-url').value, msg: document.querySelector('#dlg-body .dlg-status.is-ok').textContent }));
    const posts = api.st.calls.filter((c) => c.p === '/rest/v1/configurations' && c.m === 'POST').length;
    check(/present\.html#t=tok_x{40}1$/.test(vl.url) && /install-offset-pedestal\.mp4/.test(vl.msg) && /7 days/.test(vl.msg) && posts === 1,
      '[videos released] a 7-day customer link for the saved configuration (not saved twice), with the video of its mounting as returned by the server');
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.app.store.set({ mounting: 'standard' }));
    await page.click('#btn-send-video'); await page.waitForFunction(() => document.getElementById('dlg-title').textContent === 'Send installation video');
    await page.click('#dlg-actions .btn-primary'); await page.waitForFunction(() => document.getElementById('dlg-title').textContent === 'Video link ready');
    const sh = api.st.shares[api.st.shares.length - 1];
    check(api.st.signed.includes('install-standard.mp4') && sh.video === 'install-standard.mp4' && api.st.configs[0].mounting === 'standard' && api.st.configs[0].config_key === 'MF550-STD-H99-C1',
      '[videos released] after a mounting change, SEND VIDEO saves the new configuration and its link carries the Standard video (never the previous one)');
    await page.keyboard.press('Escape');
    // a saved configuration opened again can be updated by its author
    await page.click('#btn-saved'); await page.waitForSelector('.saved-list li');
    await page.click('.saved-list li:last-child .saved-actions button:nth-child(1)');
    await page.waitForFunction(() => window.app.store.key === 'MF550-OFFPED-H99-C1');
    await page.click('#btn-save');
    const ub = await page.evaluate(() => [...document.querySelectorAll('#dlg-actions button')].map((b) => b.textContent));
    await page.fill('#f-title', 'Precision Parts — line 3 (rev 2)'); await page.click('#dlg-actions .btn-primary');
    await page.waitForFunction(() => document.getElementById('dlg-title').textContent === 'Configuration updated');
    const patch = api.st.calls.find((c) => c.p === '/rest/v1/configurations' && c.m === 'PATCH');
    check(ub.join('|') === 'Update CFG-2026-00001|Save as new|Cancel' && patch && patch.body.title === 'Precision Parts — line 3 (rev 2)' && patch.body.config_key === 'MF550-OFFPED-H99-C1',
      'a saved configuration opened from the list can be updated by its author (Update CFG-… or Save as new)');
    await page.keyboard.press('Escape');
    await page.click('#btn-saved'); await page.waitForSelector('.saved-list li');
    await page.click('.saved-list li:last-child .saved-actions button:nth-child(3)'); await page.waitForSelector('.link-list li.is-active button');
    await page.click('.link-list li.is-active button'); await page.waitForSelector('.link-list li.is-revoked');
    check(api.st.calls.some((c) => c.p === '/rest/v1/rpc/revoke_share' && c.body.p_share_id === 'sh-1') && errors.length === 0,
      'Saved configurations lists the saved record; its links can be revoked (server function), the list then shows the link as revoked');
    await page.close();

    console.log('\n[B2p] v1.0 Pre-Filtration System: saved, quoted, reopened and shown to the customer');
    {
      const { session: sp, user: up } = sessionFor('alice@aeroex.com', 'Alice Martin');
      const apiP = mockApi({ user: up });
      const { page: pp, errors: ep } = await open(browser, { session: sp, api: apiP, hash: '#/configure/MF550-STD-H95-C0-P1' });
      await ready(pp); await pp.waitForFunction(() => document.getElementById('session-chip').textContent === 'Alice Martin', null, { timeout: 20000 });
      await pp.click('#btn-save'); await pp.click('#dlg-actions .btn-primary');
      await pp.waitForFunction(() => document.getElementById('dlg-title').textContent === 'Configuration saved');
      const dlgText = await pp.evaluate(() => document.getElementById('dlg-body').textContent);
      const s1 = apiP.st.calls.find((c) => c.p === '/rest/v1/configurations' && c.m === 'POST');
      await pp.keyboard.press('Escape');
      await pp.click('#btn-quote'); await pp.fill('#f-name', 'Sam Ortiz'); await pp.fill('#f-company', 'Precision Parts Ltd'); await pp.fill('#f-email', 'sam@precision.example'); await pp.click('#dlg-actions .btn-primary');
      await pp.waitForFunction(() => document.getElementById('dlg-title').textContent === 'Quote request received', null, { timeout: 20000 });
      const q1 = apiP.st.calls.find((c) => c.p === '/rest/v1/quote_requests' && c.m === 'POST');
      await pp.keyboard.press('Escape');
      await pp.evaluate(() => window.app.store.set({ prefilter: false })); await pp.click('#btn-save');
      const saveBtns = await pp.evaluate(() => [...document.querySelectorAll('#dlg-actions button')].map((b) => b.textContent));
      await pp.click('#dlg-actions button:nth-child(2)');               // Save as new
      await pp.waitForFunction(() => document.getElementById('dlg-title').textContent === 'Configuration saved');
      const s2 = apiP.st.calls.filter((c) => c.p === '/rest/v1/configurations' && c.m === 'POST')[1];
      await pp.keyboard.press('Escape');
      await pp.click('#btn-saved'); await pp.waitForSelector('.saved-list li');
      await pp.click('.saved-list li:last-child .saved-actions button:nth-child(1)');
      const reopened = await pp.waitForFunction(() => window.app.store.key === 'MF550-STD-H95-C0-P1', null, { timeout: 10000 }).then(() => true, () => false);
      check(s1 && s1.body.config_key === 'MF550-STD-H95-C0-P1' && s1.body.prefilter === true && s1.body.assets.prefilter && s1.body.assets.prefilter.status === 'pending' && /Pre-Filtration System\s*Included/.test(dlgText)
        && q1 && q1.body.config_key === 'MF550-STD-H95-C0-P1' && q1.body.prefilter === true,
        'with the Pre-Filtration System, Save and Request a Quote send it (prefilter: true, key …-P1, its asset "pending"); the confirmation summary lists it');
      check(saveBtns.includes('Save as new') && s2 && s2.body.config_key === 'MF550-STD-H95-C0' && !('prefilter' in s2.body) && reopened && ep.length === 0,
        'without it the record is the same as before v1.0 (no prefilter field: saving works before the database migration); a saved record with it opens with it selected');
      await pp.close();
      const { page: cp, errors: ce } = await open(browser, { page: 'present.html', hash: '#t=validpre_' + 'a'.repeat(30), api: mockApi({}) });
      await cp.waitForFunction(() => window.presentation && window.presentation.view, null, { timeout: 60000 });
      const cs = await cp.evaluate(() => ({ key: document.getElementById('sum-key').textContent, pre: document.getElementById('sum-prefilter').textContent, kits: /M05SIK/.test(document.querySelector('.summary') ? document.querySelector('.summary').textContent : document.body.textContent) }));
      check(cs.key === 'MF550-STD-H95-C0-P1' && cs.pre === 'Included' && !cs.kits && ce.length === 0, `the customer page shows the shared configuration's Pre-Filtration System (${cs.pre}) and no part numbers`);
      await cp.close();
    }

    console.log('\n[B2b] installation videos on hold (the shipped state)');
    {
      const { session: s2, user: u2 } = sessionFor('alice@aeroex.com', 'Alice Martin');
      const api2 = mockApi({ user: u2 });
      const { page: p, errors: e } = await open(browser, { session: s2, api: api2, hash: '#/configure/MF550-PED-H95-C0' });
      await ready(p); await p.waitForFunction(() => document.getElementById('session-chip').textContent === 'Alice Martin', null, { timeout: 20000 });
      const st = await p.evaluate(() => { const b = document.getElementById('btn-send-video'); return { dis: b.disabled, title: b.title, save: !document.getElementById('btn-save').disabled, note: document.getElementById('actions-note').textContent }; });
      await p.evaluate(() => document.getElementById('btn-send-video').click()); await p.waitForTimeout(300);
      const opened = await p.evaluate(() => document.getElementById('dlg').open);
      check(st.dis && /being revised/.test(st.title) && st.save && /SEND VIDEO is off while the installation videos are revised/.test(st.note) && !opened && !api2.st.signed.length,
        'videos on hold: for a signed-in employee SEND VIDEO is disabled and says why (Save stays enabled); nothing opens and no video is requested from storage');
      await p.click('#btn-save'); await p.click('#dlg-actions .btn-primary');
      await p.waitForFunction(() => document.getElementById('dlg-title').textContent === 'Configuration saved');
      await p.click('#dlg-actions .btn-primary'); await p.click('#dlg-actions .btn-primary');
      await p.waitForFunction(() => document.getElementById('dlg-title').textContent === 'Customer link created');
      const msg = await p.evaluate(() => document.querySelector('#dlg-body .dlg-status').textContent);
      check(!/video/i.test(msg) && /Valid until/.test(msg) && e.length === 0, `videos on hold: a customer link can still be created for the configuration; its message names no video ("${msg.slice(0, 60)}…")`);
      await p.close();
      const capi = mockApi();
      const { page: c, errors: ce } = await open(browser, { page: 'present.html', hash: '#t=valid_' + 'a'.repeat(30), api: capi });
      await c.waitForFunction(() => window.presentation && document.getElementById('vp-loading').classList.contains('is-done'), null, { timeout: 120000 });
      await c.waitForTimeout(800);
      const cv = await c.evaluate(() => ({ section: !!document.querySelector('.p-video'), video: !!document.getElementById('p-video') }));
      check(!cv.section && !cv.video && !capi.st.calls.some((x) => x.p === '/functions/v1/share-video') && ce.length === 0,
        'videos on hold: the customer page shows no video section and never asks the server for a video');
      await c.close();
    }

    console.log('\n[B3] customer page (present.html)');
    {
      const capi = mockApi();
      const { page: p, errors: e } = await open(browser, { page: 'present.html', hash: '#t=valid_' + 'a'.repeat(30), api: capi, videos: 'ready' });
      await p.waitForFunction(() => window.presentation && document.getElementById('vp-loading').classList.contains('is-done'), null, { timeout: 120000 });
      const s = await p.evaluate(() => ({ key: document.getElementById('sum-key').textContent, mount: document.getElementById('sum-mounting').firstChild.textContent, for: document.getElementById('p-for').textContent,
        contact: document.getElementById('p-contact').textContent, expiry: document.getElementById('p-expiry').textContent,
        internal: ['btn-save', 'btn-saved', 'session-chip', 'btn-signin', 'mount-top', 'opt-hepa', 'btn-reset'].filter((id) => document.getElementById(id)),
        slots: window.presentation.product.inspect().slots }));
      check(s.key === 'MF550-SIDE-H99-C1' && s.mount === 'Side Mount' && /Precision Parts Ltd/.test(s.for) && /alice@aeroex\.com/.test(s.contact) && /available until/.test(s.expiry) && s.slots.base === 'base-side-mount' && e.length === 0,
        'a valid link shows the shared configuration read-only: 3D (Side Mount base), specification, key, contact, expiry');
      check(s.internal.length === 0, 'no employee function on the customer page: no sign-in, no saving, no saved list, no configuration controls');
      if (FIXTURE) await p.waitForFunction(() => { const v = document.getElementById('p-video'); return !v.hidden && v.readyState >= 1 && v.duration > 0; }, null, { timeout: 20000 });
      const cv = await p.evaluate(() => ({ src: document.getElementById('p-video').src, hidden: document.getElementById('p-video').hidden, stat: document.getElementById('p-video-status').textContent }));
      check(!cv.hidden && /install-side-mount\.mp4/.test(cv.src) && capi.st.calls.some((c) => c.p === '/functions/v1/share-video' && c.body.token.startsWith('valid_')) && !capi.st.signed.length,
        `[videos released] the customer page plays the installation video of the shared mounting, signed by the server function for this link (no direct bucket access): ${cv.stat}`);
      await p.click('#btn-quote'); await p.fill('#f-name', 'Sam Ortiz'); await p.fill('#f-company', 'Precision Parts Ltd'); await p.fill('#f-email', 'sam@precision.example'); await p.click('#dlg-actions .btn-primary');
      await p.waitForFunction(() => document.getElementById('dlg-title').textContent === 'Request received', null, { timeout: 20000 });
      check(capi.st.calls.some((c) => c.p === '/rest/v1/rpc/request_quote_from_share' && c.body.p_token.startsWith('valid_') && c.body.p_customer_name === 'Sam Ortiz'),
        'the customer can request a quote through the link (server function checks the link again); confirmation after the server reply');
      await p.click('#dlg-actions .btn'); await p.waitForFunction(() => !document.getElementById('dlg').open);
      await p.click('#btn-install');
      const instOk = await p.waitForFunction(() => window.presentation.install.active && !document.getElementById('inst-card').hidden, null, { timeout: 120000 }).then(() => true, () => false);
      const inst = await p.evaluate(() => ({ m: window.presentation.install.state().mounting.id, card: !document.getElementById('inst-card').hidden, exp: !!(window.presentation.expanded && window.presentation.expanded.active) }));
      check(instOk && inst.m === 'side-mount' && inst.card && inst.exp, `the installation view works on the customer page for the shared mounting, in the full-window view${instOk && inst.m === 'side-mount' && inst.card && inst.exp ? '' : ' ' + JSON.stringify(inst)}`);
      await p.click('#inst-exit'); await p.waitForFunction(() => !window.presentation.install.active);
      if (await p.evaluate(() => window.presentation.expanded.active)) { await p.click('#vp-exit'); await p.waitForFunction(() => !window.presentation.expanded.active); await p.waitForTimeout(400); }
      await p.click('#btn-ar'); await p.waitForFunction(() => document.getElementById('dlg').open && document.getElementById('dlg-title').textContent === 'View in AR');
      const qr = await p.evaluate(() => ({ svg: !!document.querySelector('#dlg .qr svg'), key: document.getElementById('dlg-body').textContent.includes('MF550-SIDE-H99-C1') }));
      await p.click('#dlg-actions .btn-primary');
      check(qr.svg && qr.key && e.length === 0, 'View in AR (QR fallback on desktop) is available to the customer for the shared configuration');
      await p.close();
    }
    for (const [hash, want, label] of [['#t=expired_' + 'a'.repeat(30), /expired/i, 'an expired link'], ['#t=revoked_' + 'a'.repeat(30), /no longer available/i, 'a revoked link'], ['#t=' + 'z'.repeat(32), /not valid/i, 'an unknown link'], ['', /not valid/i, 'a link without token']]) {
      const { page: p, errors: e } = await open(browser, { page: 'present.html', hash });
      await p.waitForFunction(() => !document.getElementById('p-message').hidden && !/Loading/.test(document.getElementById('p-msg-title').textContent), null, { timeout: 20000 });
      const s = await p.evaluate(() => ({ t: document.getElementById('p-msg-title').textContent, main: document.getElementById('p-main').hidden, cfg: !!window.presentation }));
      check(want.test(s.t) && s.main && !s.cfg && e.length === 0, `${label} is refused with a clear message ("${s.t}") and shows no configuration`);
      await p.close();
    }
    {
      const { page: p } = await open(browser, { page: 'present.html', hash: '#t=valid_' + 'a'.repeat(30), configured: false });
      await p.waitForFunction(() => /not active yet/.test(document.getElementById('p-msg-title').textContent), null, { timeout: 20000 });
      check(true, 'without the backend the customer page says links are not active yet');
      await p.close();
    }
  } finally {
    await browser.close(); server.kill();
  }
  console.log(failures ? `\n${failures} check(s) failed, ${passed} passed` : `\nAll ${passed} checks passed`);
  process.exit(failures ? 1 : 0);
})();
