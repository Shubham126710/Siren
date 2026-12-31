<div align="center">
  <br />
  <img src="./src-tauri/icons/icon.png" alt="Siren" width="72" height="72" />
  <br />
  <h1 align="center"><strong>Siren</strong></h1>
  <p align="center"><em>Precision acoustic control for desktop.</em></p>

  <p align="center">
    <img src="https://img.shields.io/badge/macOS-000000?style=flat-square&color=000000&labelColor=161618" alt="macOS" />&nbsp;
    <img src="https://img.shields.io/badge/Tauri_v2-000000?style=flat-square&color=000000&labelColor=161618" alt="Tauri v2" />&nbsp;
    <img src="https://img.shields.io/badge/React_19-000000?style=flat-square&color=000000&labelColor=161618" alt="React 19" />&nbsp;
    <img src="https://img.shields.io/badge/TypeScript-000000?style=flat-square&color=000000&labelColor=161618" alt="TypeScript" />&nbsp;
    <img src="https://img.shields.io/badge/Tailwind-000000?style=flat-square&color=000000&labelColor=161618" alt="Tailwind CSS" />&nbsp;
    <img src="https://img.shields.io/badge/v0.1-000000?style=flat-square&color=000000&labelColor=161618" alt="v0.1" />
  </p>

  <p align="center">
    <sub>
      <a href="#overview">Overview</a> &nbsp;·&nbsp;
      <a href="#screenshots">Screenshots</a> &nbsp;·&nbsp;
      <a href="#architecture">Architecture</a> &nbsp;·&nbsp;
      <a href="#shortcuts">Shortcuts</a> &nbsp;·&nbsp;
      <a href="#getting-started">Getting Started</a> &nbsp;·&nbsp;
      <a href="#roadmap">Roadmap</a>
    </sub>
  </p>
</div>

<br />

## Overview

Siren is a monochrome, matte-black (`#000000`) desktop acoustic instrument for Soundcore Bluetooth hardware built with Tauri v2, Rust, React, and TypeScript. Brand-specific Bluetooth logic stays isolated behind a trait-based Rust `HeadphoneAdapter` boundary, running end-to-end against `MockSoundcoreAdapter` in `v0.1` while real RFCOMM / OpenSCQ30 transport is prepared for Phase 2.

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
      <sub><em>Authentication — tab-synced header, hardware preview, zero-shift form.</em></sub>
    </td>
    <td width="50%" align="center">
      <img src="./.github/assets/workspace.png" alt="Siren Hardware Workspace" width="100%" />
      <br />
      <sub><em>Workspace — battery telemetry, tick-bar meters, collapsible sidebar.</em></sub>
    </td>
  </tr>
</table>

<h2 id="architecture">Design System & Architecture</h2>

- **Matte Hardware Aesthetic:** Pure `#000000` canvas, `1px` `#1C1C1F` hairline dividers, `0px` corners, and zero glow, drop shadow, or gradient clutter across workspace views.
- **Technical Typography:** `DM Sans` UI headings, `Inter` Black (`900`) display hero wordmark, and `DM Mono` `tabular-nums` for battery percentages, dB/Hz readouts, firmware, and keycap labels.
- **Depth-Occluded Cover Stage:** Plain-WebGL `ParticleAgent` bust with a branchless `#000000` silhouette mask pass (no 3D library), `webglcontextlost` recovery, and automatic offscreen/hidden/reduced-motion pausing.
- **Native macOS Integration:** Overlay titlebar clearing traffic lights, custom domain-specific macOS menu bar (`Siren`, `Audio`, `Profiles`, `Stage`, `Window`, `Docs`), and squircle Dock/app icon generated from `public/logo.png` (composited with visible `#F4F4F5` S-wave inside `src-tauri/icons/icon.icns`).
- **Decoupled Rust Boundary:** Frontend talks exclusively through typed `invoke()` wrappers (`src/lib/audioApi.ts`) to `HeadphoneAdapter` (`MockSoundcoreAdapter` today; `soundcore.rs` stub ready for Phase 2).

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

# Run Rust adapter unit tests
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
    lib/                  audioApi.ts (typed Tauri invoke), presets.ts, svgCurve.ts
  src-tauri/
    src/adapters/         HeadphoneAdapter trait (mod.rs), MockSoundcoreAdapter, soundcore.rs stub
    src/lib.rs            Tauri IPC commands & native macOS menu bar
    icons/                Generated native icons (icon.icns, icon.ico, PNGs from public/logo.png)
  public/
    logo.png              Canonical Siren mark source asset
    devices/              space-q45.png, liberty-4-nc.png, life-q30.png, q20i.png
  .github/assets/         README showcase screenshots (cover.png, auth.png, workspace.png)
```

## Roadmap

### v0.1 Visual Milestone
- [x] Matte-black hardware UI, auth gates, and 1–7 setup workflow
- [x] Depth-occluded `SIREN` cover stage with sparse ambient starfield
- [x] Native macOS squircle app icon & Dock integration

### Phase 2
- [ ] Real Soundcore Q20i Bluetooth / RFCOMM hardware adapter layer
- [ ] Live EQ, ANC isolation, spatial audio, and codec telemetry
- [ ] Native macOS `.dmg` packaging & notarization

---

<div align="center">
  <sub>Shubham Upadhyay &nbsp;·&nbsp; <a href="./LICENSE">MIT License</a></sub>
</div>
