# Siren Authentication Setup (Firebase Auth + Cloud Firestore)

Siren uses **Firebase Auth** (Email/Password + Google OAuth) and **Cloud Firestore** for optional cloud profile & EQ preset sync. Local `profiles.json` remains the fast offline source of truth, and **Guest mode** stays 100% usable without configuring Firebase.

## 1. Authenticate Firebase CLI & Create/Select Project

This environment has no active Firebase CLI login (`FIREBASE_TOKEN`, `GOOGLE_APPLICATION_CREDENTIALS`, and local login cache are absent). Run once on your machine:

```bash
npx -y firebase-tools@latest login
npx -y firebase-tools@latest projects:create siren-audio-hub --display-name "Siren"
npx -y firebase-tools@latest use siren-audio-hub
```

*(Or run `npx -y firebase-tools@latest use <YOUR_EXISTING_PROJECT_ID>` to reuse an existing project.)*

## 2. Enable Auth Providers & Cloud Firestore

In the **Firebase Console** (`https://console.firebase.google.com`):

1. **Authentication → Sign-in method**:
   - Enable **Email/Password**.
   - Enable **Google** (select a support email and save).
2. **Authentication → Settings → Authorized domains**:
   - Confirm `localhost` is listed (no protocol/port).
3. **Cloud Firestore**:
   - Create a database in your preferred region.
   - Deploy the owner-scoped security rules checked into this repo:
     ```bash
     npx -y firebase-tools@latest deploy --only firestore:rules
     ```

## 3. Register a Web App & Populate `.env`

1. In **Project Settings → Your apps → Web (`</>`)**, register an app named `Siren Desktop`.
2. Copy `.env.example` to `.env` at the repository root and paste the 6 config values:

```bash
cp .env.example .env
```

```env
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=...
VITE_FIREBASE_PROJECT_ID=...
VITE_FIREBASE_STORAGE_BUCKET=...
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...
```

Restart `npm run tauri dev` (or rebuild) so Vite picks up the `.env` values. `.env` is ignored by `.gitignore` and must never be committed.

## 4. Desktop Google Sign-In (`siren://auth/callback`)

Google blocks OAuth inside embedded desktop WebViews (`disallowed_useragent`). Siren routes desktop Google OAuth through the system browser using `@tauri-apps/plugin-opener` and catches the returning token via `@tauri-apps/plugin-deep-link` (`siren://auth/callback`):

- **Plain browser dev previews** (`npm run dev`): uses `signInWithPopup` automatically.
- **Tauri desktop builds:** set `VITE_FIREBASE_OAUTH_BRIDGE_URL` (recommended: a tiny HTTPS page on Firebase Hosting that completes Google Sign-In and redirects to `siren://auth/callback#id_token=...&access_token=...`) or `VITE_GOOGLE_OAUTH_CLIENT_ID` in `.env`.
- **macOS:** `siren://` is declared in `src-tauri/Info.plist` and `src-tauri/tauri.conf.json`.
- **Windows:** `tauri-plugin-deep-link` registers `siren://` on launch via `app.deep_link().register_all()`.
