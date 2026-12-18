/**
 * Supabase project of the sales configurator. Both values are PUBLIC by design (the anon key only lets a browser call
 * the API; every rule is enforced by the database — supabase/migrations). Never put the service_role key or the
 * database password here or anywhere in this repository.
 *
 * Empty = backend not connected: sign-in, Save, Request a Quote and customer links show that they need the project.
 * Fill in from Supabase → Project Settings → API (see docs/BACKEND.md), commit, and GitHub Pages serves the change.
 */
export const BACKEND = Object.freeze({
  url: 'https://avdgtsaavorahzapebfk.supabase.co',              // project MistFit-550_SalesConfigurator (org AEROEX)
  anonKey: 'sb_publishable_v1HU0jN1WZzeXYD1OQ_4Fg_LmmDjNey',     // publishable key: public by design, RLS decides
  employeeDomain: 'aeroex.com',
});
