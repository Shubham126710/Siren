# Siren Authentication Setup (Supabase + Google OAuth)

Siren uses **Supabase Auth** with **PKCE** flow for Email/Password login and desktop-safe **Google OAuth** (system browser + `siren://auth/callback` deep link via Tauri v2). Guest mode remains available offline without any configuration.

## 1. Create a Supabase Project

1. Sign in at [supabase.com](https://supabase.com) and create a new project.
2. In **Project Settings → API**, copy:
   - **Project URL** (`https://<ref>.supabase.co`)
   - **anon / public key** (do **not** use the `service_role` key in client builds)

## 2. Configure Local Environment Variables

Copy `.env.example` to `.env` at the repository root and paste your keys:

```bash
cp .env.example .env
```

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
```

Restart `npm run tauri dev` (or rebuild) so Vite embeds the updated environment variables.

## 3. Configure Redirect URLs

In **Authentication → URL Configuration**:

1. Add the following to **Redirect URLs**:
   - `siren://auth/callback` *(required for macOS & Windows desktop OAuth)*
   - `http://localhost:1420/auth/callback` *(optional, for browser preview)*

## 4. Enable Email & Google Providers

In **Authentication → Providers**:

1. **Email**: enabled by default. Leave **Confirm email** on for production or turn it off during local testing.
2. **Google**:
   - Create an OAuth 2.0 Client ID (**Web application**) in [Google Cloud Console](https://console.cloud.google.com/apis/credentials).
   - Add your Supabase callback URL (`https://<ref>.supabase.co/auth/v1/callback`) to **Authorized redirect URIs**.
   - Paste the **Client ID** and **Client Secret** into **Supabase → Authentication → Providers → Google**, then toggle it **Enabled**.

## 5. Run the Profiles & Presets Migration (Optional Cloud Sync)

Open **SQL Editor** in your Supabase Dashboard and execute:

```
supabase/migrations/001_user_profiles.sql
```

This creates RLS-protected `public.profiles` and `public.eq_presets` tables strictly scoped to `auth.uid() = user_id`. Local `profiles.json` remains the fast offline source of truth.

## 6. Notes for Desktop Builds

- **macOS:** The `siren://` URL scheme is declared in `src-tauri/Info.plist` and `src-tauri/tauri.conf.json`. Packaged `.app` / `.dmg` bundles register it automatically when installed in `/Applications`.
- **Windows:** `tauri-plugin-deep-link` registers `siren://` on launch via `app.deep_link().register_all()`.
- **Guest Mode:** If `.env` is missing, Siren displays a clear notice on the Sign In screen and lets you continue offline via **Continue as Guest**.
