<div align="center">
  <br />
  <img src="./src-tauri/icons/icon.png" alt="Siren" width="72" height="72" />
  <br />
  <h1 align="center"><strong>Siren</strong></h1>
  <p align="center"><em>Precision acoustic control for desktop.</em></p>

  <p align="center">
    <img src="https://img.shields.io/badge/macOS-000000?style=flat-square&color=000000&labelColor=161618" alt="macOS" />&nbsp;
    <img src="https://img.shields.io/badge/Windows-000000?style=flat-square&color=000000&labelColor=161618" alt="Windows" />&nbsp;
    <img src="https://img.shields.io/badge/Tauri_v2-000000?style=flat-square&color=000000&labelColor=161618" alt="Tauri v2" />&nbsp;
    <img src="https://img.shields.io/badge/React_19-000000?style=flat-square&color=000000&labelColor=161618" alt="React 19" />&nbsp;
    <img src="https://img.shields.io/badge/TypeScript-000000?style=flat-square&color=000000&labelColor=161618" alt="TypeScript" />&nbsp;
    <img src="https://img.shields.io/badge/Tailwind-000000?style=flat-square&color=000000&labelColor=161618" alt="Tailwind CSS" />&nbsp;
    <img src="https://img.shields.io/badge/v0.3.2--alpha-000000?style=flat-square&color=000000&labelColor=161618" alt="v0.3.2-alpha" />&nbsp;
    <img src="https://visitor-badge.laobi.icu/badge?page_id=Shubham126710.Siren&left_text=VIEWS&left_color=%23161618&right_color=%23000000" alt="Views" />
  </p>

  <p align="center">
    <sub>
      <a href="https://siren-audio-hub.web.app">Website</a> &nbsp;·&nbsp;
      <a href="#download">Download (.dmg / .exe)</a> &nbsp;·&nbsp;
      <a href="https://github.com/Shubham126710/Siren/releases">Releases</a> &nbsp;·&nbsp;
      <a href="https://siren-audio-hub.web.app/privacy">Privacy</a> &nbsp;·&nbsp;
      <a href="https://siren-audio-hub.web.app/terms">Terms</a> &nbsp;·&nbsp;
      <a href="#overview">Overview</a> &nbsp;·&nbsp;
      <a href="#hardware">Hardware</a> &nbsp;·&nbsp;
      <a href="#screenshots">Screenshots</a> &nbsp;·&nbsp;
      <a href="#architecture">Architecture</a>
    </sub>
  </p>
</div>

<br />

## Overview

Siren is a matte-black (`#000000`) **cross-platform** desktop acoustic control hub for Bluetooth headphones and earbuds built with Tauri v2, Rust, React 19, and TypeScript. It combines a native macOS `IOBluetooth` RFCOMM bridge (`ch.10` for Soundcore, `OPOv1 ch.6` for realme), a native Windows WinRT `RfcommDeviceService` / `StreamSocket` backend (CI-built), and a modular multi-vendor driver registry — with offline-first `profiles.json` persistence, honest hardware vs. host DSP capability gating, and optional Firebase cloud sync.

<h2 id="highlights">What's New in <code>v0.3.2-alpha</code></h2>

- **Multi-Vendor Bluetooth & Real-Time Disconnect Sync:** Live support for **soundcore Q20i (`A3004`)** and **realme Buds T310 (`OPOv1 ch.6`)** with a dynamic `Audio → Switch Device` menubar (zero hardcoded device lists), serialized RFCOMM mutex, jittered contention backoff (`400ms–2200ms ±15%`), explicit `Channel Busy` (`0xe00002bc` / `0xe00002e7`) states, and 4s OS disconnect sync (including devices dropped from macOS `pairedDevices`).
- **Zero-Scroll `#000000` Desktop UI:** Single-viewport `01 / OVERVIEW` grid with explicit row tracks, zero-latency segmented CoreAudio / Windows `IAudioEndpointVolume` tick-bar with macOS Taptic Engine haptics (`NSHapticFeedbackPerformanceTime::Now`), and an **opt-in `0x010B` colorway accent tint** (pure `#000000` monochrome by default).
- **Inline EQ Curve Editor & Host DSP Workflow:** Drag 8-band nodes (`63 Hz`–`8 kHz`, `±12 dB`) directly inside `04 / PRESETS` with zero tab redirect, choose from **8 curated T310 Host-DSP presets** (`T310 Fix`, `Poweramp Techno`, `Clean Sub-Bass`, `Vocal Clarity`, `Rock / Live`, `Harman-Inspired`, `Late-Night Smooth`, `Flat`), and export one-click configs for **Equalizer APO** (Windows `.txt` with clipping-safe `Preamp`), **AU Lab / BlackHole** (macOS summary), and `siren.eq.v1` JSON.
- **Find My Device, Stereo Locator & Privacy:** Local-first `last_seen` breadcrumbs (opt-in coordinates never synced to Firestore), capability-gated `OPOv1 0x0400` ring probe, boosted stereo-isolated locator chimes (`Left` / `Right` / `Both` / `Stop`, `4.0/4.8 kHz` square + brickwall limiter, `30s` auto-stop, `0x1B` Spatial pause/restore, BT-connected safety guard), and hard-capped local usage stats (`7` days / `48` battery drain samples).
- **Optional Cloud Sync & Guest Mode:** Firebase Auth (Email/Password + Google OAuth via the [`siren-audio-hub.web.app/auth/desktop`](https://siren-audio-hub.web.app/auth/desktop) loopback bridge) with automatic two-way Cloud Firestore preset sync (Last-Write-Wins + `deletedAt` tombstones), or 100% offline **Guest mode**.

<h2 id="hardware">Supported Hardware & Drivers</h2>

| Device / Category | Driver | Support Status | macOS / Windows |
| --- | --- | --- | --- |
| **soundcore Q20i (`A3004`)** | `soundcore` (`0cf12d31-…`) | `VERIFIED` | **macOS:** Live `IOBluetooth` RFCOMM `ch.10` (`pmset` battery, FW, ANC/Normal/Transparency, `0x02 0x81` EQ, `0x0b 0x01`/`0x0b 0x84` Dual Connections) · **Windows:** WinRT RFCOMM CI-built, live hardware verification pending |
| **Soundcore Space Q45 (`A3040`)** | `soundcore` | `EXPERIMENTAL` | Unverified on live hardware |
| **Soundcore Life Q30 (`A3028`)** | `soundcore` | `EXPERIMENTAL` | Unverified on live hardware |
| **Soundcore Liberty 4 NC (`A3947`)** | `soundcore` | `EXPERIMENTAL` | Unverified on live hardware |
| **realme Buds T310 (`RMA2303`)** | `realme` (`0000079a-…` `OPOv1 ch.6`) | `VERIFIED (ANC + Telemetry)` | **macOS:** Live `OPOv1 ch.6` — L/R battery (`0x0106`), FW `1.1.0.45` (`0x0105`), multipoint host list (`0x0112`), active EQ preset ID (`0x010F`), and **verified `0x0404` / `0x8404` ANC switching** (`status=0x00`); extended opcodes (`0x0109`/`0x010B`/`0x010D`/`0x0110`/`0x0403`/`0x040B`/`0x0400`) remain capability-gated behind `experimental_writes` |
| **Generic Bluetooth Headsets** | `generic_bt` | `READ-ONLY` | OS battery / connection telemetry where exposed; refuses mutating writes |

### `realme Buds T310` `OPOv1 ch.6` Protocol Coverage

Framing (matching [`samiifound/Earshot`](https://github.com/samiifound/Earshot)): `0xAA | varint7_le(len(body)) | 0x00 0x00 | cmd: u16_le | seq: u8 | payload_len: u16_le | payload` (no checksum).

| Command | ID | Status on T310 (`FW 1.1.0.45`) | Notes |
| --- | --- | --- | --- |
| `HELLO` | `0x0100` → `0x8100` | Verified | `status=0x00`, abilities bitmap decoded |
| `QUERY_FIRMWARE` | `0x0105` → `0x8105` | Verified | `"1,2,1.1.0.45,2,2,1.1.0.45"` |
| `QUERY_BATTERY` | `0x0106` → `0x8106` | Verified | Per-bud `L`/`R`/`Case` + charging bit |
| `QUERY_DUAL_DEVICES` | `0x0112` → `0x8112` | Verified | Paired/active hosts (`MacBook Air`, etc.) |
| `QUERY_EQ` / `CUSTOM_EQ` | `0x010F` / `0x0122` | Verified (read-only) | Active preset ID; `0x0122` reports `0` custom HW slots → Host DSP export |
| `SET_ANC` | `0x0404` → `0x8404` | Verified | `ANC_MAX (0x08)`, `TRANSPARENCY (0x02)`, `OFF (0x01)`; strength `Min 0x04` / `Mod 0x10` gated |
| `IN_EAR` / `COLORWAY` / `SWITCHES` / `VOL_ENH` / `PUSH` | `0x0109` / `0x010B` / `0x010D` / `0x0110` / `0x0204` | Implemented (decoded) | Live readout pending contention-free `ch.6` pass |
| `SET_SWITCH` / `DUAL_ACTION` / `FIND_MY` | `0x0403` / `0x040B` / `0x0400` | Experimental (opt-in) | Gated behind `experimental_writes`; surfaces `UNSUPPORTED ON FIRMWARE` on NACK |

<p align="center">
  <img src="./.github/assets/cover.png" alt="Siren Cover Stage" width="100%" />
  <br />
  <sub><em>Depth-occluded <code>SIREN</code> wordmark behind the WebGL <code>ParticleAgent</code> bust and drifting depth-layered starfield.</em></sub>
</p>

## Screenshots

<table>
  <tr>
    <td width="50%" valign="top" align="center">
      <img src="./.github/assets/auth.png" alt="Siren Authentication" width="100%" />
      <br />
      <sub><em><code>01 / AUTH</code> — dynamic hardware preview, Email/Password &amp; Google OAuth bridge, offline Guest mode.</em></sub>
    </td>
    <td width="50%" valign="top" align="center">
      <img src="./.github/assets/workspace.png" alt="Siren Overview" width="100%" />
      <br />
      <sub><em><code>02 / OVERVIEW</code> — zero-scroll viewport, <code>Locate</code>, tick-bar meters, and 3-card strip (browser preview).</em></sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top" align="center">
      <img src="./.github/assets/presets.png" alt="Siren Presets — Inline 8-Band Curve Editor" width="100%" />
      <br />
      <sub><em><code>03 / PRESETS</code> — inline pointer-captured 8-band EQ curve editor with <code>Flat</code> reset and direct <code>Save</code> (no tab redirect).</em></sub>
    </td>
    <td width="50%" valign="top" align="center">
      <img src="./.github/assets/devices.png" alt="Siren Device — Dual Connections and Find My Device" width="100%" />
      <br />
      <sub><em><code>04 / DEVICE</code> — Dual Connections, Find My Device stereo locator, and 2×2 Hardware Controls (browser preview).</em></sub>
    </td>
  </tr>
</table>

<h2 id="download">Download & Install</h2>

- **Landing Page:** Visit **[siren-audio-hub.web.app](https://siren-audio-hub.web.app)** for the interactive interface tour, hardware compatibility matrix, and unsigned-build Gatekeeper / SmartScreen verification steps.
- **macOS (Apple Silicon `arm64`, macOS 11.0+):** Download `Siren_0.3.2-alpha_aarch64.dmg` from **[GitHub Releases (`v0.3.2-alpha`)](https://github.com/Shubham126710/Siren/releases/tag/v0.3.2-alpha)** and drag **Siren.app** into **Applications**.
- **Windows (x64):** Download `Siren_0.3.2-alpha_x64-setup.exe` from **[GitHub Releases (`v0.3.2-alpha`)](https://github.com/Shubham126710/Siren/releases/tag/v0.3.2-alpha)** (built via **[GitHub Actions (`windows-latest`)](https://github.com/Shubham126710/Siren/actions/workflows/windows-build.yml)**; MSI packages build on numeric `X.Y.Z` versions).

### Unsigned Builds (Important)

Siren binaries are **explicitly unsigned** (no paid Apple Developer ID notarization or Windows EV code-signing certificate). Always verify the downloaded file's SHA-256 checksum against the GitHub Release notes before launching.

- **macOS (Gatekeeper quarantine):**
  macOS flags unsigned apps downloaded from the internet as *"damaged"* or *"cannot be opened because the developer cannot be verified."*
  1. **System Settings:** Try opening `Siren.app`, then go to **System Settings → Privacy & Security** and click **Open Anyway** (or right-click `/Applications/Siren.app` → **Open**).
  2. **Terminal alternative** (clears quarantine attribute only):
     ```bash
     xattr -cr /Applications/Siren.app
     ```
  3. **Verify SHA-256:**
     ```bash
     shasum -a 256 ~/Downloads/Siren_0.3.2-alpha_aarch64.dmg
     ```
  Grant **Bluetooth** permission when prompted.

- **Windows (SmartScreen):**
  Windows Defender SmartScreen warns for newly published unsigned installers.
  1. Click **More info** → **Run anyway** if you verified the checksum.
  2. **Verify SHA-256 in PowerShell:**
     ```powershell
     Get-FileHash "$HOME\Downloads\Siren_0.3.2-alpha_x64-setup.exe" -Algorithm SHA256
     ```

### OAuth Bridge & Privacy Notes
- Desktop Google Sign-In uses a one-shot local `127.0.0.1:0` loopback callback paired with [`https://siren-audio-hub.web.app/auth/desktop`](https://siren-audio-hub.web.app/auth/desktop) (no client secrets bundled in the app).
- **Local-first by default:** Device `last_seen` breadcrumbs, opt-in GPS coordinates (`locationOptIn`, off by default), colorway tint preference, gesture backups, and capped 7-day usage stats stay strictly local in `app_data_dir()/profiles.json` and are **not** synced to Firestore.

<h2 id="architecture">Design System & Architecture</h2>

- **Matte Hardware Aesthetic:** Pure `#000000` canvas, `1px` `#1C1C1F` hairline dividers, `0px` corners, zero glow/gradients by default (optional `0x010B` colorway accent tint under `07 / SETTINGS`).
- **Technical Typography:** `DM Sans` UI headings, `Inter` Black (`900`) display hero wordmark, and `DM Mono` `tabular-nums` for battery, dB/Hz, firmware, and keycap readouts.
- **Native Desktop Integration:** Overlay titlebar clearing macOS traffic lights, dynamic native menu bar (`Siren`, `Audio`, `Profiles`, `Stage`, `Window`, `Docs`), native `tauri-macos-haptics` Taptic Engine feedback, async coalesced CoreAudio / `IAudioEndpointVolume` volume control, custom `2×` Retina `#000000` DMG installer, and squircle Dock icon generated from `public/logo.png`.
- **Modular Multi-Vendor Transport (`src-tauri/src/transport/`):**
  - `mod.rs` — shared `HeadsetTransport` trait, `MultiVendorTransport` router with `os_device_is_connected` real-time disconnect sync, Soundcore frame parser/checksum, and macOS `IOBluetooth` adapter (`src-tauri/native/macos_rfcomm.m`).
  - `windows_rfcomm.rs` — native Windows WinRT `RfcommDeviceService` / `StreamSocket` adapter (`#[cfg(target_os = "windows")]`).
  - `registry.rs` — vendor matching registry (SDP/RFCOMM UUID128 → Bluetooth name → MAC OUI → `GenericBt`).
  - `realme.rs` — `OPOv1 ch.6` driver with serialized retry/backoff, extended decoders (`0x0100`–`0x0204`), write-gated `0x0400`/`0x0403`/`0x040B` controls, and passive Fast Pair `ch.5` tracing.
  - `generic_bt.rs` — honest read-only OS fallback for unregistered Bluetooth headsets.
- **Offline Storage & Sync:**
  - `src-tauri/src/profiles.rs` — atomic `profiles.json` store with mutex-serialized writes, `last_seen` breadcrumb merge, privacy flags, and bounded `DeviceUsageStats` (`7` days / `48` drain samples).
  - `src/lib/presetSync.ts` + `src/lib/firebase.ts` — optional two-way Cloud Firestore Last-Write-Wins sync with `deletedAt` tombstones (owner-only rules in `firestore.rules`).
  - `src/lib/dspExport.ts` + `src/types/audio.ts` — single canonical `EQ_FREQUENCY_HZ` (`[63, 125, 250, 500, 1000, 2000, 4000, 8000]`) powering Equalizer APO `.txt`, AU Lab summary, and `siren.eq.v1` JSON exports.
  - `src/lib/stereoLocator.ts` — Web Audio `StereoPannerNode` locator with brickwall `DynamicsCompressorNode` limiter, fade-in, and `30s` auto-stop.

<h2 id="shortcuts">Navigation & Keyboard Shortcuts</h2>

| Key / Control | Action |
| --- | --- |
| <kbd>⌘</kbd> <kbd>K</kbd> | Open Command Palette (includes Find My Device & Volume) |
| <kbd>esc</kbd> | Step back / close active view |
| <kbd>⏎</kbd> | Primary action / continue |
| `DROP` / `LINK` | Toggle headphone connection (sidebar footer) |
| <kbd>⌘</kbd> <kbd>⇧</kbd> <kbd>A</kbd> | Cycle Noise Canceling / Transparency / Normal |
| <kbd>⌘</kbd> <kbd>B</kbd> | Bypass / restore 8-band EQ |
| <kbd>⌘</kbd> <kbd>M</kbd> / <kbd>M</kbd> | Mute / unmute system output volume |
| <kbd>⌘</kbd> <kbd>Q</kbd> | Quit Siren |

<details>
<summary><strong>Additional shortcuts</strong></summary>

<br />

| Key | Action |
| --- | --- |
| <kbd>⌘</kbd> <kbd>1</kbd>–<kbd>5</kbd> | Switch Hub tabs (Overview, Equalizer, Ambient Sound, Presets, Diagnostics) |
| <kbd>←</kbd> <kbd>→</kbd> | Switch cover sections (`01 Spatial`–`04 About`) |
| <kbd>⌘</kbd> <kbd>0</kbd> | Reset EQ to flat |
| <kbd>⌘</kbd> <kbd>S</kbd> | Save current EQ preset |
| <kbd>⌘</kbd> <kbd>N</kbd> | Connect / disconnect headphone |
| <kbd>⌘</kbd> <kbd>P</kbd> | Toggle ParticleAgent stage |
| <kbd>⌘</kbd> <kbd>D</kbd> | Jump to Dashboard Overview |
| <kbd>⌘</kbd> <kbd>⌃</kbd> <kbd>F</kbd> | Focus stage (fullscreen) |
| <kbd>⌘</kbd> <kbd>,</kbd> | Open Settings |
| <kbd>⌘</kbd> <kbd>/</kbd> | Keyboard shortcuts reference |

</details>

## Getting Started

Prerequisites: **Node.js** `v18+`, **Rust** stable toolchain (`rustup`), and **Xcode Command Line Tools** (`xcode-select --install`).

```bash
git clone https://github.com/Shubham126710/Siren.git
cd Siren
npm install

# Run full desktop app (Vite + Tauri v2)
npm run tauri dev

# Frontend-only dev server (http://localhost:1420)
npm run dev

# Type-check & production frontend build
npm run build

# Build unsigned macOS .dmg installer
npm run tauri build -- --bundles dmg

# Run Rust transport, protocol & storage unit tests
cd src-tauri && cargo test
```

## Project Structure

```text
Siren/
  src/
    pages/                CoverPage, AuthPage, OnboardingPage, HubPage
    components/           Sidebar, SirenLogo, ParticleAgent, HardwareRender,
                          TickBatteryMeter, VolumeTickBar, EqCurveSvg, PresetSyncController, modals
    components/hub/       Overview, Equalizer, Ambient, Presets, Devices, FindMyDevicePanel,
                          Diagnostics, Settings
    context/              AppContext, AuthContext
    lib/                  audioBridge.ts, deviceCapabilities.ts, dspExport.ts, presetSync.ts,
                          stereoLocator.ts, systemVolume.ts, haptics.ts, uiAudio.ts, presets.ts
    types/                audio.ts (canonical EQ_FREQUENCY_HZ)
  src-tauri/
    native/               macos_rfcomm.m (IOBluetooth RFCOMM + CoreAudio volume + haptics)
    src/transport/        mod.rs, windows_rfcomm.rs, registry.rs, realme.rs, generic_bt.rs
    src/profiles.rs       Atomic profiles.json store, last_seen breadcrumbs & capped usage stats
    src/volume.rs         Cross-platform CoreAudio / Windows IAudioEndpointVolume control
    src/lib.rs            Tauri IPC commands, loopback OAuth callback & dynamic menubar
    dmg/                  background.png (custom #000000 1320×800 Retina DMG installer art)
    icons/                Generated native icons (icon.icns, icon.ico, PNGs from public/logo.png)
  hosting/                Firebase Hosting desktop Google OAuth bridge (siren-audio-hub.web.app)
  public/                 logo.png & devices/*.png
  .github/assets/         README showcase screenshots (cover.png, auth.png, workspace.png, devices.png, presets.png)
  .github/workflows/      windows-build.yml (CI build & Release asset attachment)
```

---

<div align="center">
  <sub>Shubham Upadhyay &nbsp;·&nbsp; <a href="./LICENSE">MIT License</a> &nbsp;·&nbsp; <a href="./SECURITY.md">Security</a> &nbsp;·&nbsp; <a href="https://siren-audio-hub.web.app/privacy">Privacy</a> &nbsp;·&nbsp; <a href="https://siren-audio-hub.web.app/terms">Terms</a></sub>
</div>
