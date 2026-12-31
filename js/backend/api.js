import { client } from './client.js';
import { ASSETS } from '../config/catalog.js';

/**
 * Backend calls. Each returns what the SERVER confirmed (a reference, a link…) or throws — the UI shows success only
 * after one of these resolves. Validation is repeated by the database (constraints, RLS, functions).
 */
const need = async () => { const sb = await client(); if (!sb) throw new Error('The AEROEX backend is not connected yet.'); return sb; };

/** CAD asset references saved with a configuration (so a record says which models it was built from). */
export function assetRefs(view) {
  const ref = (s) => (s ? { id: s.id, status: s.status, kits: ASSETS[s.id].kits || undefined, storage: ASSETS[s.id].storage || undefined } : null);
  return { product: ref(view.slots.product), base: ref(view.slots.base), hepa: ref(view.slots.hepa), carbon: ref(view.slots.carbon), prefilter: ref(view.slots.prefilter), kits: view.labels.kits };
}

/**
 * The selection columns of a record. `prefilter` (v1.0, migration 20261230000000_prefilter_option.sql) is sent only when
 * the option is chosen: a configuration without it saves the same row as before, so saving keeps working while the
 * migration has not been applied yet (a configuration with it is then refused by the server, and the app says so).
 */
const selectionCols = (view) => {
  const s = view.selection, cols = { config_key: view.key, mounting: s.mounting, hepa: s.hepa, carbon: s.carbon };
  if (s.prefilter) cols.prefilter = true;
  return cols;
};

export async function saveConfiguration(view, { title = '', notes = '' } = {}, appVersion = '') {
  const sb = await need();
  const { data, error } = await sb.from('configurations').insert({
    ...selectionCols(view),
    title: title.trim() || null, notes: notes.trim() || null, assets: assetRefs(view), app_version: appVersion,
  }).select('id, ref, created_at').single();
  if (error) throw error;
  return data;
}

/** Update a configuration this employee saved (the database allows only the author; owner fields cannot change). */
export async function updateConfiguration(id, view, { title = '', notes = '' } = {}, appVersion = '', previousKey = '') {
  const sb = await need();
  const cols = selectionCols(view);
  if (/-P1$/.test(previousKey)) cols.prefilter = !!view.selection.prefilter;   // taking the option off a record that had it
  const { data, error } = await sb.from('configurations').update({
    ...cols,
    title: title.trim() || null, notes: notes.trim() || null, assets: assetRefs(view), app_version: appVersion,
  }).eq('id', id).select('id, ref, updated_at').single();
  if (error) throw error;
  return data;
}

export async function getConfiguration(id) {
  const sb = await need();
  const { data, error } = await sb.from('configurations').select('*').eq('id', id).single();   // every column (prefilter only once the v1.0 migration is applied)
  if (error) throw error;
  return data;
}

export async function listConfigurations(limit = 50) {
  const sb = await need();
  const { data, error } = await sb.from('configurations').select('*')
    .order('created_at', { ascending: false }).limit(limit);
  if (error) throw error;
  return data;
}

export async function submitQuote(view, form, configurationId = null) {
  const sb = await need();
  const { data, error } = await sb.from('quote_requests').insert({
    ...selectionCols(view), configuration_id: configurationId,
    customer_name: form.name, company: form.company, email: form.email, phone: form.phone || null, country: form.country || null,
    quantity: Number(form.quantity) || 1, comments: form.comments || null,
  }).select('ref, created_at').single();
  if (error) throw error;
  return data;
}

export async function createShare(configurationId, customerLabel = '') {
  const sb = await need();
  const { data, error } = await sb.rpc('create_share', { p_configuration_id: configurationId, p_customer_label: customerLabel || null });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || !row.token) throw new Error('The server did not return a link.');
  return row;                                                    // { share_id, token, expires_at, video } — the token is shown once
}

export const VIDEO_BUCKET = 'install-videos';

/** Employee side: a short-lived URL to an installation video in the private bucket (Row Level Security: employees). */
export async function employeeVideoUrl(file, seconds = 1800) {
  const sb = await need();
  const { data, error } = await sb.storage.from(VIDEO_BUCKET).createSignedUrl(file, seconds);
  if (error) throw error;
  return data.signedUrl;
}

/** Customer side: the video of a valid link, signed by the share-video Edge Function (it checks the link again). */
export async function sharedVideoUrl(token) {
  const sb = await need();
  const { data, error } = await sb.functions.invoke('share-video', { body: { token } });
  if (error) throw error;
  return data;                                                   // { ok, url, file, mounting, expiresIn } or { ok:false, reason }
}

export async function listShares(configurationId) {
  const sb = await need();
  const { data, error } = await sb.from('shares').select('id, customer_label, created_at, expires_at, revoked_at, view_count, created_by_name, video')
    .eq('configuration_id', configurationId).order('created_at', { ascending: false });
  if (error) throw error;
  return data;
}

export async function revokeShare(shareId) {
  const sb = await need();
  const { data, error } = await sb.rpc('revoke_share', { p_share_id: shareId });
  if (error) throw error;
  return data;
}

/** Customer side (no account): the shared configuration, or { ok:false, reason } — decided by the server. */
export async function getShared(token) {
  const sb = await need();
  const { data, error } = await sb.rpc('get_shared_configuration', { p_token: token });
  if (error) throw error;
  return data;
}

export async function requestQuoteFromShare(token, form) {
  const sb = await need();
  const { data, error } = await sb.rpc('request_quote_from_share', {
    p_token: token, p_customer_name: form.name, p_company: form.company, p_email: form.email, p_phone: form.phone || null,
    p_country: form.country || null, p_quantity: Number(form.quantity) || 1, p_comments: form.comments || null });
  if (error) throw error;
  return data;                                                   // the quote reference
}

/** The customer page address for a token (the token stays in the # part: never sent to a server or kept in logs). */
export const shareUrl = (token) => new URL(`present.html#t=${encodeURIComponent(token)}`, location.href.split('#')[0].replace(/[^/]*$/, '')).href;
