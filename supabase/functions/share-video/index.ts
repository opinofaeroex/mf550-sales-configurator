// Supabase Edge Function "share-video": the installation video of a VALID customer link.
//
// The customer page (present.html#t=<token>) sends the token; the database function public.share_video checks the
// token's hash, its 7-day expiry and revocation and returns the video file of the link's mounting; this function then
// signs a short-lived URL to that file in the PRIVATE bucket "install-videos" (valid for at most 1 hour and never past
// the link's expiry). The service-role key is the Edge Function's own environment variable: it never reaches a browser.
//
// Deployed by the Supabase GitHub integration from supabase/config.toml (verify_jwt = false: customers have no
// account; the link token is the credential and is checked here).
import { createClient } from 'npm:@supabase/supabase-js@2';

const ALLOWED_ORIGINS = ['https://opinofaeroex.github.io', 'http://localhost:8080', 'http://127.0.0.1:8080'];
const BUCKET = 'install-videos';

function cors(origin: string | null) {
  return {
    'Access-Control-Allow-Origin': origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}

/** The project's secret (service) key from the function's own environment: the new secret keys, else the legacy key. */
function serviceKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');
    if (keys && typeof keys.default === 'string') return keys.default;
  } catch { /* not set */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
}

Deno.serve(async (req) => {
  const headers = { ...cors(req.headers.get('origin')), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST') return reply({ ok: false, reason: 'method' }, 405);

  let token: unknown = null;
  try { token = (await req.json())?.token; } catch { /* not JSON */ }
  if (typeof token !== 'string' || token.length < 20 || token.length > 100) return reply({ ok: false, reason: 'invalid' }, 400);

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey(), { auth: { persistSession: false } });
  const { data, error } = await admin.rpc('share_video', { p_token: token });
  if (error) { console.error('share_video', error.message); return reply({ ok: false, reason: 'error' }, 500); }
  if (!data?.ok) return reply({ ok: false, reason: data?.reason ?? 'invalid' });

  const secondsLeft = Math.floor((Date.parse(data.expiresAt) - Date.now()) / 1000);
  const ttl = Math.max(60, Math.min(3600, secondsLeft));
  const signed = await admin.storage.from(BUCKET).createSignedUrl(data.path, ttl);
  if (signed.error || !signed.data) { console.error('sign', signed.error?.message); return reply({ ok: false, reason: 'missing' }, 404); }
  return reply({ ok: true, url: signed.data.signedUrl, file: data.path, mounting: data.mounting, expiresIn: ttl });
});
