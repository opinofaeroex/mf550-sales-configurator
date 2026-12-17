# Backend setup (Supabase + Google Workspace sign-in)

The configurator works without a backend: the 3D configurator, installation view, video and AR run in the browser.
Sign-in, **Save Configuration**, **Request a Quote** and **customer links** need one Supabase project. Everything for it
is in this repository; only the project and the Google sign-in client have to be created by someone at AEROEX with the
right accounts. Nothing below needs a secret in the repository.

| What | Where it lives | Public? |
| --- | --- | --- |
| Project URL, anon (publishable) key | `js/config/backend.js` | Yes, by design: every rule is enforced by the database |
| Google OAuth client secret | Supabase dashboard (Google provider) | **No**: never in the repository |
| `service_role` key, database password | Supabase dashboard only | **No**: never in the repository, never needed by the app |

## 1. Create the Supabase project

1. Sign in at <https://supabase.com/dashboard> with the AEROEX account that will own it, **New project**.
2. Name `mf550-sales-configurator`, a region close to the sales team, a strong database password (keep it in the
   company password manager; the app never uses it).
3. When it is ready, note the **Project URL** and the **anon / publishable key** (Project Settings → API).

## 2. Create the database

Either paste `supabase/migrations/20261217000000_sales_configurator.sql` into **SQL Editor** and **Run**, or with the
Supabase CLI:

```bash
supabase link --project-ref <project-ref>
supabase db push
```

This creates:

| Object | Purpose |
| --- | --- |
| `configurations` | Saved configurations (`CFG-YYYY-NNNNN`), selection, key, CAD asset references, owner |
| `quote_requests` | Quote requests (`Q-YYYY-NNNNN`) from employees or through a customer link; content is fixed once sent, only `status` changes |
| `shares` | Customer links: SHA-256 of the token (the token itself is never stored), expiry (1–7 days), revocation, view and quote counters |
| `is_employee()` | Signed in **and** email exactly `@aeroex.com` **and** signed in with Google. Used by every Row Level Security policy |
| `create_share`, `revoke_share` | Employees only. The token is returned once, to the employee who created the link |
| `get_shared_configuration` | Anyone with a token: checks hash, expiry and revocation on the server; returns only the public fields |
| `request_quote_from_share` | Anyone with a valid token: checks the link again; at most 5 quote requests per link |
| `hook_before_user_created` | Optional Auth hook (step 4) |

Row Level Security is on for all three tables; customers (`anon`) have no table access at all, only the two functions.
The rules are tested on a local PostgreSQL with `npm run test:db` (34 checks; see `supabase/tests/`).

## 3. Google Workspace sign-in

In the Google Cloud console, in a project that belongs to the **aeroex.com** organization:

1. **APIs & Services → OAuth consent screen**: User type **Internal**. Only accounts of the aeroex.com Workspace
   can then sign in at all. App name "AEROEX Sales Configurator", support email, the scopes `email`, `profile`, `openid`.
2. **Credentials → Create credentials → OAuth client ID → Web application**:
   * Authorized JavaScript origins: `https://opinofaeroex.github.io` (and `http://localhost:8080` for local testing)
   * Authorized redirect URI: `https://<project-ref>.supabase.co/auth/v1/callback`
3. Copy the **Client ID** and **Client secret**.

In Supabase:

4. **Authentication → Sign In / Providers → Google**: enable, paste Client ID and Client secret, save.
5. **Authentication → Sign In / Providers → Email**: disable (only Google sign-in is used).
6. **Authentication → URL Configuration**:
   * Site URL: `https://opinofaeroex.github.io/mf550-sales-configurator/`
   * Redirect URLs: `https://opinofaeroex.github.io/mf550-sales-configurator/**` and, for local testing,
     `http://localhost:8080/**`

The app asks Google for the `aeroex.com` hosted domain (`hd`) and uses the PKCE flow. That is only a convenience:
**who is an employee is decided by the database** (`is_employee()`), and the app signs out any account the database
does not accept.

## 4. Optional: refuse non-AEROEX accounts at sign-up

**Authentication → Hooks → Before User Created → Postgres function → `public.hook_before_user_created`**. Accounts
that are not `@aeroex.com` are then not even created. (With the consent screen set to Internal they cannot reach
Supabase anyway; the database rules apply in every case.)

## 5. Connect the site

Edit `js/config/backend.js` (the only change in the code):

```js
export const BACKEND = Object.freeze({
  url: 'https://<project-ref>.supabase.co',
  anonKey: '<anon / publishable key>',
  employeeDomain: 'aeroex.com',
});
```

Commit it; GitHub Pages publishes it within a minute. The header then shows **Sign in with Google**.

## 6. Check it works (live)

1. Sign in with an @aeroex.com Google account: your name appears; Save, Request a Quote and Saved are enabled.
2. Try a personal Google account (if the consent screen is not Internal): it must be refused and signed out.
3. **Save Configuration**: the reference `CFG-…` comes from the server. **Create customer link**: copy the link.
4. Open the link in a private window: the configuration is shown read-only, with installation, video and AR, and
   **Request a Quote**. Send a test request; the reference `Q-…` comes from the server.
5. Back in **Saved → Links**, revoke the link; reload the private window: "This presentation is no longer available".
6. In Supabase → Table Editor, `quote_requests` shows both test requests.

## Where quote requests go

Requests are stored in `quote_requests` and read in Supabase (Table Editor or SQL). **No email is sent** yet; if the
sales team wants a notification, add a Supabase Database Webhook on `quote_requests` inserts to the company's mail
service (needs that service's key, kept in Supabase, not here).

## Never

* Put the `service_role` key, the database password or the Google client secret in this repository or in the browser.
* Check employees in the browser only: the database checks every request.
* Store a customer token: only its hash is stored, and the link is shown once to the employee who created it.
