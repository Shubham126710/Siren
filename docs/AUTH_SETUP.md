# Siren Authentication Setup (Firebase Auth + Cloud Firestore)

Siren is wired to Firebase project **`siren-audio-hub`** (`asia-south1`) with **Email/Password** and **Google** authentication enabled, **Cloud Firestore** provisioned, and owner-scoped rules deployed from [`firestore.rules`](../firestore.rules). Local `profiles.json` remains the fast offline source of truth, and **Guest mode** stays 100% usable offline.

## Provisioned Resources

- **Project ID:** `siren-audio-hub` (`387035375509`)
- **Web App:** `Siren Desktop` (`1:387035375509:web:7c62518f48855e80deb89c`)
- **Auth Providers:** `email/password` and `Google sign-in` (enabled via `firebase.json`)
- **Firestore Database:** `(default)` (Standard edition, `asia-south1`)
- **Security Rules:** `firestore.rules` (deployed, strictly owner-only on `users/{userId}` and `users/{userId}/eq_presets/{presetId}`)

## Local `.env` Setup

The 6 `VITE_FIREBASE_*` keys are already written to `.env` locally (gitignored — never commit `.env`). On a fresh clone:

```bash
cp .env.example .env
npx -y firebase-tools@latest apps:sdkconfig WEB 1:387035375509:web:7c62518f48855e80deb89c --project siren-audio-hub
```

Paste the returned values into `.env` and restart `npm run tauri dev` (or rebuild).

## Redeploying Auth or Firestore Rules

```bash
npx -y firebase-tools@latest deploy --only auth --project siren-audio-hub
npx -y firebase-tools@latest deploy --only firestore --project siren-audio-hub
```

## Desktop Google Sign-In (`siren://auth/callback`)

Google blocks OAuth inside embedded desktop WebViews (`disallowed_useragent`):

- **Browser preview (`npm run dev`):** uses `signInWithPopup` directly (ensure `localhost` is listed under **Authentication → Settings → Authorized domains**).
- **Tauri desktop builds:** uses `@tauri-apps/plugin-opener` (system browser) + `@tauri-apps/plugin-deep-link` (`siren://auth/callback`) via the deployed bridge at **`https://siren-audio-hub.web.app/auth/desktop`** (`hosting/auth/desktop/index.html`, set in `.env` as `VITE_FIREBASE_OAUTH_BRIDGE_URL`).
  - Redeploy bridge updates with: `npx -y firebase-tools@latest deploy --only hosting --project siren-audio-hub`
- **macOS:** `siren://` is declared in `src-tauri/Info.plist` and `src-tauri/tauri.conf.json`.
- **Windows:** `tauri-plugin-deep-link` registers `siren://` on launch via `app.deep_link().register_all()`.
