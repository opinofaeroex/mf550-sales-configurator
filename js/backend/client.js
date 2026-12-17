import { BACKEND } from '../config/backend.js';

/**
 * The Supabase client, loaded only when the project is configured (vendor/supabase/supabase.js, supabase-js 2).
 * Sign-in uses Google OAuth with PKCE; the session lives in the browser's storage for this site only.
 */
export const configured = !!(BACKEND.url && BACKEND.anonKey);
let clientPromise = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script'); s.src = src; s.async = true;
    s.onload = resolve; s.onerror = () => reject(new Error(`could not load ${src}`));
    document.head.append(s);
  });
}

/** The Supabase client, or null when the backend is not configured. `base` = the site root (relative URL). */
export function client(base = './') {
  if (!configured) return Promise.resolve(null);
  if (!clientPromise) {
    clientPromise = (window.supabase ? Promise.resolve() : loadScript(`${base}vendor/supabase/supabase.js`)).then(() =>
      window.supabase.createClient(BACKEND.url, BACKEND.anonKey, {
        auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      }));
  }
  return clientPromise;
}

/** A readable message for a Supabase / PostgREST error (never a raw stack). */
export function messageOf(err) {
  if (!err) return 'Unknown error';
  const code = err.code || '', msg = err.message || String(err);
  if (code === '42501' || /row-level security|permission denied|not an AEROEX employee/i.test(msg)) return 'Your account is not allowed to do this (AEROEX Google accounts only).';
  if (code === '23514') return 'Some information is not valid. Check the fields and try again.';
  if (code === '54000') return 'Too many requests from this link. Please contact AEROEX directly.';
  if (/Failed to fetch|NetworkError|network/i.test(msg)) return 'No connection to the AEROEX server. Check the connection and try again.';
  return msg;
}
