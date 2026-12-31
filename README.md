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
    <img src="https://img.shields.io/badge/v0.3.0--alpha-000000?style=flat-square&color=000000&labelColor=161618" alt="v0.3.0-alpha" />
  </p>

  <p align="center">
    <sub>
      <a href="#overview">Overview</a> &nbsp;·&nbsp;
      <a href="#hardware">Hardware</a> &nbsp;·&nbsp;
      <a href="#screenshots">Screenshots</a> &nbsp;·&nbsp;
      <a href="#download">Download</a> &nbsp;·&nbsp;
      <a href="#architecture">Architecture</a> &nbsp;·&nbsp;
      <a href="#shortcuts">Shortcuts</a> &nbsp;·&nbsp;
      <a href="#getting-started">Getting Started</a> &nbsp;·&nbsp;
      <a href="#roadmap">Roadmap</a>
    </sub>
  </p>
</div>

<br />

## Overview

Siren is a monochrome, matte-black (`#000000`) **cross-platform** desktop acoustic control hub for Bluetooth audio hardware built with Tauri v2, Rust, React, and TypeScript. It combines a native macOS `IOBluetooth` RFCOMM bridge (`ch.10`), a native Windows WinRT `RfcommDeviceService` / `StreamSocket` backend (CI-built), and a modular multi-vendor driver registry—with offline-first `profiles.json` persistence, honest OS telemetry fallbacks, and a browser preview mode for UI development.

<h2 id="hardware">Supported Hardware & Drivers</h2>

| Device / Category | Driver | Support Status | macOS / Windows |
| --- | --- | --- | --- |
| **soundcore Q20i (`A3004`)** | `soundcore` (`0cf12d31-…`) | `VERIFIED` | **macOS:** Live `IOBluetooth` RFCOMM `ch.10` (`pmset` battery, FW, ANC/Normal/Transparency, `0x02 0x81` EQ, `0x0b 0x01`/`0x0b 0x84` Dual Connections) · **Windows:** WinRT RFCOMM CI-built, hardware verification pending |
| **Soundcore Space Q45 (`A3040`)** | `soundcore` | `EXPERIMENTAL` | Unverified on live hardware |
| **Soundcore Life Q30 (`A3028`)** | `soundcore` | `EXPERIMENTAL` | Unverified on live hardware |
| **Soundcore Liberty 4 NC (`A3947`)** | `soundcore` | `EXPERIMENTAL` | Unverified on live hardware |
| **realme Buds T310 (`RMA2303`)** | `realme` (`0000079a-…` `OPOv1 ch.6`) | `VERIFIED (ANC + Telemetry)` | **macOS:** Live `OPOv1 ch.6` — L/R battery (`0x0106`), FW `1.1.0.45` (`0x0105`), multipoint host list (`0x0112`), active EQ preset ID (`0x010F`), and **verified `0x0404` / `0x8404` ANC switching** (`status=0x00`); EQ uses **Host DSP / Equalizer APO export / macOS AU guide** (`0` custom HW slots) |
| **Generic Bluetooth Headsets** | `generic_bt` | `READ-ONLY` | OS telemetry / battery where exposed; refuses mutating writes |

### Live-Verified `realme Buds T310` `OPOv1 ch.6` Protocol Table

Framing (matching [`samiifound/Earshot`](https://github.com/samiifound/Earshot)): `0xAA | varint7_le(len(body)) | 0x00 0x00 | cmd: u16_le | seq: u8 | payload_len: u16_le | payload` (no checksum).

| Command | ID | Status on T310 (`FW 1.1.0.45`) | Observed Live Result |
| --- | --- | --- | --- |
| `HELLO` | `0x0100` → `0x8100` | Verified | `status=0x00`, capabilities bitmask `bf 1f 5a 20 45 04 40 00` |
| `QUERY_BATTERY` | `0x0106` → `0x8106` | Verified | Per-bud `L:80%` / `R:70%` / `Case: closed` (`01 50 02 46 03 00`) |
| `QUERY_FIRMWARE` | `0x0105` → `0x8105` | Verified | `"1,2,1.1.0.45,2,2,1.1.0.45"` |
| `QUERY_DUAL_DEVICES` | `0x0112` → `0x8112` | Verified | Returns paired/active hosts (`MacBook Air`, `Shyama's F36`, `realme GT 6T`) |
| `QUERY_EQ` | `0x010F` → `0x810F` | Verified (read-only) | Active preset ID (`eq_id = 3`); `0x0122` returned `0` custom slots |
| `SET_ANC` | `0x0404` → `0x8404` | Verified | `ANC_MAX (0x08)`, `TRANSPARENCY (0x02)`, `OFF (0x01)` all ACK `status=0x00` with link intact |
| Custom HW EQ / `SET_EQ_PRESET` | — | Host DSP | Export **`siren_realme_eq.txt`** (Equalizer APO `GraphicEQ:`) on Windows or follow the macOS `BlackHole + AU Lab` guide inside `02 / EQUALIZER` |

<p align="center">
  <img src="./.github/assets/cover.png" alt="Siren Cover Stage" width="100%" />
  <br />
  <sub><em>Depth-occluded <code>SIREN</code> wordmark behind the WebGL <code>ParticleAgent</code> bust and sparse ambient starfield.</em></sub>
</p>

## Screenshots

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./.github/assets/auth.png" alt="Siren Sign In" width="100%" />
      <br />
      <sub><em>Authentication — tab-synced header, <code>Q20i</code> hardware preview, zero-shift form.</em></sub>
    </td>
    <td width="50%" align="center">
      <img src="./.github/assets/workspace.png" alt="Siren Overview — soundcore Q20i" width="100%" />
      <br />
      <sub><em><code>01 / OVERVIEW</code> — live <code>soundcore Q20i</code> (<code>70%</code>, <code>AAC</code>, <code>38h 38m</code>, <code>FW 00.26</code>, <code>Soundcore Signature</code>).</em></sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="./.github/assets/devices.png" alt="Siren Devices — Dual Connections and Hardware Controls" width="100%" />
  <br />
  <sub><em><code>05 / DEVICES</code> — <code>A3004</code> live card, Dual Connections multipoint routing, and 2×2 on-device Hardware Controls.</em></sub>
</p>

<h2 id="download">Download & Install</h2>

- **macOS (Apple Silicon `arm64`, macOS 11.0+):** Download `Siren_0.3.0-alpha_aarch64.dmg` from **[GitHub Releases](https://github.com/Shubham126710/Siren/releases)** and drag **Siren.app** into **Applications**.
- **Windows (x64):** NSIS (`.exe`) installers—and MSI (`.msi`) on numeric `X.Y.Z` versions—are built via **[GitHub Actions (`windows-latest`)](https://github.com/Shubham126710/Siren/actions/workflows/windows-build.yml)** and attached to `v0.3.0-alpha` and subsequent `v*` releases.

> **macOS first-launch note (unsigned preview):** `v0.3.0-alpha` is not notarized with an Apple Developer certificate, so macOS Gatekeeper may block the first open. Use either option:
> 1. Right-click `/Applications/Siren.app` in Finder → **Open** → **Open**.
> 2. Or clear the quarantine flag in Terminal:
>    ```bash
>    xattr -cr /Applications/Siren.app
>    ```
>
> Grant **Bluetooth** access when prompted so Siren can discover and connect to your paired headset.

<h2 id="architecture">Design System & Architecture</h2>

- **Matte Hardware Aesthetic:** Pure `#000000` canvas, `1px` `#1C1C1F` hairline dividers, `0px` corners, and zero glow, drop shadow, or gradient clutter across workspace views.
- **Technical Typography:** `DM Sans` UI headings, `Inter` Black (`900`) display hero wordmark, and `DM Mono` `tabular-nums` for battery percentages, dB/Hz readouts, firmware, and keycap labels.
- **Depth-Occluded Cover Stage:** Plain-WebGL `ParticleAgent` bust with a branchless `#000000` silhouette mask pass (no 3D library), `webglcontextlost` recovery, and automatic offscreen/hidden/reduced-motion pausing.
- **Native Desktop Integration:** Overlay titlebar clearing macOS traffic lights, custom domain-specific macOS menu bar (`Siren`, `Audio`, `Profiles`, `Stage`, `Window`, `Docs`), custom `2×` Retina `#000000` DMG installer window, and squircle Dock/app icon generated from `public/logo.png` (composited with visible `#F4F4F5` S-wave inside `src-tauri/icons/icon.icns`).
- **Modular Multi-Vendor Transport (`src-tauri/src/transport/`):**
  - `mod.rs` — shared `HeadsetTransport` trait, frame builder/checksum parser, `A3004` state decoder, `0x0b 0x01`/`0x0b 0x84` multipoint logic, and macOS `IOBluetooth` adapter (`src-tauri/native/macos_rfcomm.m`, plus read-only `CoreBluetooth` SDP/BLE probe).
  - `windows_rfcomm.rs` — native Windows WinRT `RfcommDeviceService` / `StreamSocket` adapter behind `#[cfg(target_os = "windows")]`.
  - `registry.rs` — vendor matching registry (SDP/RFCOMM UUID128 → Bluetooth name → MAC OUI → `GenericBt`).
  - `realme.rs` — live verified `OPOv1 ch.6` driver (`L/R battery`, `FW 1.1.0.45`, multipoint list, `0x0404` ANC switching) plus passive Fast Pair `ch.5` tracer and `siren_realme_eq.txt` Equalizer APO export.
  - `generic_bt.rs` — honest read-only OS fallback for unregistered Bluetooth headsets.
  - Paired with atomic `profiles.json` offline persistence (`src-tauri/src/profiles.rs`), frame-matched TX/RX tracing (`SIREN_BT_DEBUG=1`), and centralized capability gating (`src/lib/deviceCapabilities.ts`).

<h2 id="shortcuts">Navigation & Keyboard Shortcuts</h2>

| Key / Control | Action |
| --- | --- |
| <kbd>⌘</kbd> <kbd>K</kbd> | Open Command Palette |
| <kbd>esc</kbd> | Step back / close active view |
| <kbd>⏎</kbd> | Primary action / continue |
| `DROP` / `LINK` | Toggle headphone connection (sidebar footer) |
| <kbd>⌘</kbd> <kbd>⇧</kbd> <kbd>A</kbd> | Cycle Noise Canceling / Transparency / Normal |
| <kbd>⌘</kbd> <kbd>B</kbd> | Bypass / restore 8-band EQ |
| <kbd>⌘</kbd> <kbd>Q</kbd> | Quit Siren |

<sub><em>Sign Out is available inside Settings and the Command Palette (<kbd>⌘</kbd><kbd>K</kbd>).</em></sub>

<details>
<summary><strong>Additional shortcuts</strong></summary>

<br />

| Key | Action |
| --- | --- |
| <kbd>⌘</kbd> <kbd>1</kbd>–<kbd>5</kbd> | Switch Hub tabs (Overview, EQ, Isolation, Presets, Diagnostics) |
| <kbd>1</kbd>–<kbd>7</kbd> / <kbd>←</kbd> <kbd>→</kbd> | Switch acoustic stages (Cover / Setup) |
| <kbd>⌘</kbd> <kbd>0</kbd> | Reset EQ to flat |
| <kbd>⌘</kbd> <kbd>S</kbd> | Save current EQ preset |
| <kbd>⌘</kbd> <kbd>N</kbd> | Connect / disconnect headphone |
| <kbd>⌘</kbd> <kbd>P</kbd> | Toggle ParticleAgent stage |
| <kbd>⌘</kbd> <kbd>D</kbd> | Jump to Dashboard Overview |
| <kbd>⌘</kbd> <kbd>M</kbd> | Toggle compact mini-player |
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

# Run Rust transport & protocol unit tests
cd src-tauri && cargo test
```

## Project Structure

```text
Siren/
  src/
    pages/                CoverPage, AuthPage, OnboardingPage, HubPage
    components/           Sidebar, SirenLogo, ParticleAgent, AmbientConstellation,
                          HardwareRender, TickBatteryMeter, EqCurveSvg, modals
    components/hub/       Overview, Equalizer, Ambient, Presets, Devices, Diagnostics, Settings
    context/              AppContext (shared state, IPC calls, persistence, keycap feedback)
    lib/                  audioBridge.ts, deviceCapabilities.ts, battery.ts, presets.ts
  src-tauri/
    native/               macos_rfcomm.m (Objective-C IOBluetooth RFCOMM + read-only CoreBluetooth probe)
    src/transport/        mod.rs, windows_rfcomm.rs, registry.rs, realme.rs, generic_bt.rs
    src/profiles.rs       Atomic offline profiles.json persistence
    src/adapters/         Legacy mock/adapter traits kept for reference
    src/lib.rs            Tauri IPC commands & native macOS menu bar
    dmg/                  background.png (custom #000000 1320×800 Retina DMG installer art)
    icons/                Generated native icons (icon.icns, icon.ico, PNGs from public/logo.png)
  public/
    logo.png              Canonical Siren mark source asset
    devices/              space-q45.png, liberty-4-nc.png, life-q30.png, q20i.png, realme-t310.png
  .github/assets/         README showcase screenshots (cover.png, auth.png, workspace.png, devices.png)
```

## Roadmap

### v0.1 Visual Milestone
- [x] Matte-black hardware UI, auth gates, and 1–7 setup workflow
- [x] Depth-occluded `SIREN` cover stage with sparse ambient starfield
- [x] Native macOS squircle app icon & Dock integration

### Phase 2 — Live Hardware (`v0.2.0-alpha`)
- [x] Native macOS `IOBluetooth` RFCOMM `ch.10` control for `soundcore Q20i` (`A3004`)
- [x] Live `pmset` battery percentage, firmware, dynamic listening-time estimate, and ANC / Transparency / Normal toggling
- [x] Live `0x02 0x81` 8-band EQ writes, frame-matched `send_and_trace`, and offline `profiles.json` preset/EQ persistence
- [x] Dual Connections controls, per-model capability gating, and Hardware Controls reference

### Phase 3 — Distribution & Expansion
- [x] Custom `#000000` unsigned macOS `.dmg` installer (`Siren_0.2.0-alpha_aarch64.dmg`)
- [ ] Apple Developer signing & notarization
- [ ] Extended live verification for Space Q45 (`A3040`), Life Q30 (`A3028`), and Liberty 4 NC (`A3947`)

### Phase 4 — Windows Support (In Progress · CI-Built)
- [x] Native WinRT RFCOMM adapter (`src-tauri/src/transport/windows_rfcomm.rs`) targeting Soundcore UUID128 `0cf12d31-fac3-4553-bd80-d6832e7b3004` via `RfcommDeviceService` & `StreamSocket`
- [x] GitHub Actions `windows-latest` CI & release workflow (`.github/workflows/windows-build.yml`) building NSIS (`.exe`) and MSI (`.msi`) installers
- [ ] Live Windows 10/11 hardware verification on `soundcore Q20i` (`A3004`) — RFCOMM socket connect, EQ/ANC writes, `0x0b 0x01` multipoint host MAC filtering, and fine-grained Windows HFP/GATT battery API

---

<div align="center">
  <sub>Shubham Upadhyay &nbsp;·&nbsp; <a href="./LICENSE">MIT License</a></sub>
</div>
