<div align="center">
  <br />
  <img src="./src-tauri/app-icon.svg" alt="Siren" width="84" height="84" />
  <h1>Siren</h1>
  <p><strong>Precision acoustic control for desktop.</strong></p>
  <p>
    A lightweight, monochrome desktop hub for Bluetooth headphones — built with
    <strong>Tauri v2</strong>, <strong>Rust</strong>, <strong>React</strong>, and <strong>TypeScript</strong>.
  </p>

  <p>
    <img src="https://img.shields.io/badge/version-0.1.0-f4f4f5?style=flat-square&labelColor=09090b" alt="Version 0.1.0" />
    <img src="https://img.shields.io/badge/Tauri-v2-f4f4f5?style=flat-square&labelColor=09090b" alt="Tauri v2" />
    <img src="https://img.shields.io/badge/Rust-backend-f4f4f5?style=flat-square&labelColor=09090b" alt="Rust" />
    <img src="https://img.shields.io/badge/React-19-f4f4f5?style=flat-square&labelColor=09090b" alt="React 19" />
    <img src="https://img.shields.io/badge/TypeScript-strict-f4f4f5?style=flat-square&labelColor=09090b" alt="TypeScript" />
    <img src="https://img.shields.io/badge/platform-macOS--first-f4f4f5?style=flat-square&labelColor=09090b" alt="macOS-first" />
  </p>

  <p>
    <a href="#hardware">Hardware</a> ·
    <a href="#features">Features</a> ·
    <a href="#quick-start">Quick Start</a> ·
    <a href="#keyboard-shortcuts">Shortcuts</a> ·
    <a href="#architecture">Architecture</a> ·
    <a href="#roadmap">Roadmap</a>
  </p>
  <br />
</div>

---

> **Current Status:** Early development (`v0.1.0`). The UI and Tauri IPC layer are wired end-to-end against `MockSoundcoreAdapter` (simulated 100 ms hardware latency) while the real Soundcore RFCOMM / OpenSCQ30 backend (`src-tauri/src/adapters/soundcore.rs`) is being prepared.

Siren treats headphone software like a physical audio instrument — pure matte black (`#000000`), crisp `1px` hairline geometry, zero decorative bloat, and keyboard-first control. Brand-specific Bluetooth logic stays strictly behind a Rust `HeadphoneAdapter` trait so adding new headphone ecosystems never touches the UI.

<h2 id="hardware">Hardware Profiles</h2>

Included monochrome device renders and mock adapter profiles for testing desktop layouts, battery telemetry, and switching flows:

<table>
  <tr>
    <td align="center" width="25%">
      <img src="./public/devices/space-q45.png" alt="Soundcore Space Q45" width="140" /><br />
      <strong>Space Q45</strong><br />
      <sub><code>A3040</code> · Over-Ear · FW <code>04.06</code></sub>
    </td>
    <td align="center" width="25%">
      <img src="./public/devices/liberty-4-nc.png" alt="Soundcore Liberty 4 NC" width="140" /><br />
      <strong>Liberty 4 NC</strong><br />
      <sub><code>A3947</code> · Earbuds · FW <code>03.85</code></sub>
    </td>
    <td align="center" width="25%">
      <img src="./public/devices/life-q30.png" alt="Soundcore Life Q30" width="140" /><br />
      <strong>Life Q30</strong><br />
      <sub><code>A3028</code> · Over-Ear · FW <code>02.40</code></sub>
    </td>
    <td align="center" width="25%">
      <img src="./public/devices/q20i.png" alt="Soundcore Q20i" width="140" /><br />
      <strong>Q20i</strong><br />
      <sub><code>A3004</code> · Over-Ear · FW <code>01.58</code></sub>
    </td>
  </tr>
</table>

<h2 id="features">Features</h2>

| Area | Details |
| --- | --- |
| **Hardware Overview** | Monumental battery numeral, segmented vertical tick-bar meters (`Left` / `Right` / `Case` or `Battery` / `Signal`), estimated listening time, and quick mode readout. |
| **8-Band Equalizer** | Interactive `63Hz`–`8kHz` sliders (`±12 dB`), live hairline SVG frequency curve, bypass toggle, flat reset, and built-in presets (*Signature*, *Bass Booster*, *Vocal Clarity*, *Studio Reference*, *Late Night*). |
| **Local Presets Library** | Create, duplicate, apply, and delete custom EQ profiles persisted locally in `localStorage`. |
| **Ambient Sound Matrix** | Instant cycling across **Noise Canceling**, **Transparency**, and **Normal** modes with attenuation level (`1–5`) and wind-noise reduction controls. |
| **Native macOS Polish** | Overlay titlebar, collapsible persistent sidebar with hover tooltips, domain-specific native menu bar (`Siren`, `Audio`, `Profiles`, `Stage`, `Window`, `Docs`), and global command palette. |
| **Lightweight WebGL Stage** | Plain-WebGL particle bust powering the Cover and 7-stage setup flow — zero 3D engine dependency, `webglcontextlost` recovery, automatic offscreen/hidden pause, and `prefers-reduced-motion` support. |
| **Built-In Diagnostics** | Dedicated IPC trace log capturing every Tauri command, payload summary, latency, and timestamp — keeping the main Overview free of debug clutter. |

<h2 id="quick-start">Quick Start</h2>

### Prerequisites

- **Node.js** `v18+` and `npm`
- **Rust** stable toolchain via [rustup](https://rustup.rs)
- **macOS Xcode Command Line Tools** (`xcode-select --install`)

### Run Locally

```bash
git clone https://github.com/Shubham126710/Siren.git
cd Siren
npm install
npm run tauri dev
```

### Build & Verify

```bash
# Type-check and build the frontend bundle
npm run build

# Run Rust adapter unit tests
cd src-tauri && cargo test
```

> **Tip for 8 GB Macs:** `src-tauri/.cargo/config.toml` caps parallel Cargo jobs to `4`, and `Cargo.toml` minimizes debug symbols on dependencies so `npm run tauri dev` stays light on memory and disk.

<h2 id="keyboard-shortcuts">Keyboard Shortcuts</h2>

Every primary action mirrors its native macOS keycap directly in the interface and highlights on keypress.

| Action | Shortcut |
| --- | --- |
| Quick Command Palette | <kbd>⌘</kbd> <kbd>K</kbd> |
| Cycle Ambient / ANC Mode | <kbd>⌘</kbd> <kbd>⇧</kbd> <kbd>A</kbd> |
| Bypass / Restore EQ | <kbd>⌘</kbd> <kbd>B</kbd> |
| Quit Siren | <kbd>⌘</kbd> <kbd>Q</kbd> |
| Back / Cancel / Dismiss | <kbd>esc</kbd> |
| Forward / Confirm / Next Step | <kbd>⏎</kbd> |

<details>
<summary><strong>View all shortcuts</strong></summary>

<br />

| Action | Shortcut |
| --- | --- |
| Switch Hub Tabs (Overview / EQ / Isolation / Presets / Diagnostics) | <kbd>⌘</kbd> <kbd>1</kbd>–<kbd>5</kbd> |
| Switch Acoustic Stage (Cover / Setup) | <kbd>1</kbd>–<kbd>7</kbd> or <kbd>←</kbd> <kbd>→</kbd> |
| Reset EQ to Flat | <kbd>⌘</kbd> <kbd>0</kbd> |
| Save Current EQ Preset | <kbd>⌘</kbd> <kbd>S</kbd> |
| Connect / Disconnect Headphone | <kbd>⌘</kbd> <kbd>N</kbd> |
| Toggle Particle Stage | <kbd>⌘</kbd> <kbd>P</kbd> |
| Dashboard View | <kbd>⌘</kbd> <kbd>D</kbd> |
| Compact Mini-Player | <kbd>⌘</kbd> <kbd>M</kbd> |
| Focus Stage (Fullscreen) | <kbd>⌘</kbd> <kbd>⌃</kbd> <kbd>F</kbd> |
| Preferences / Settings | <kbd>⌘</kbd> <kbd>,</kbd> |
| Keyboard Shortcuts Reference | <kbd>⌘</kbd> <kbd>/</kbd> |

</details>

<h2 id="architecture">Architecture</h2>

Siren decouples the React frontend from Bluetooth hardware through a single Rust trait boundary:

```mermaid
flowchart LR
  UI["React UI<br/>(Hub · EQ · Ambient)"] --> API["Typed Wrapper<br/>src/lib/audioApi.ts"]
  API --> IPC["Tauri v2 IPC<br/>src-tauri/src/lib.rs"]
  IPC --> Trait["HeadphoneAdapter Trait<br/>adapters/mod.rs"]
  Trait --> Mock["MockSoundcoreAdapter<br/>adapters/mock.rs"]
  Trait -. "Planned" .-> SC["Soundcore RFCOMM<br/>adapters/soundcore.rs"]
```

<details>
<summary><strong>Project Structure</strong></summary>

```text
src/
  pages/
    CoverPage.tsx             Atmospheric landing stage & 7-stage rail
    AuthPage.tsx              Split hairline sign-in / account creation
    OnboardingPage.tsx        Entry point for the 7-step setup wizard
    HubPage.tsx               Persistent layout (titlebar, sidebar, status strip)
  components/
    Sidebar.tsx               Collapsible navigation rail & hover tooltips
    SirenLogo.tsx             Canonical /public/logo.png macOS squircle mark
    AmbientConstellation.tsx  Lightweight starfield canvas behind cover hero
    ParticleAgent.tsx         Plain-WebGL monochrome particle bust + occlusion mask
    HardwareRender.tsx        Device PNG loader with SVG silhouette fallback
    TickBatteryMeter.tsx      Segmented vertical tick-bar telemetry meter
    EqCurveSvg.tsx            Flat monochrome SVG frequency response curve
    OnboardingOrchestrator.tsx Unified 7-step workflow + particle stage sync
    CommandPalette.tsx        Global ⌘K launcher
    ShortcutsModal.tsx        Shortcuts, codec, acoustic reference & diagnostics
    MacActionButton.tsx       Keycap-annotated buttons & tactile badges
    hub/                      Overview, Equalizer, Ambient, Presets, Devices, Diagnostics, Settings
  lib/
    audioApi.ts               Typed wrappers around Tauri invoke()
    presets.ts                Built-in EQ curves, mock device metadata & profiles
  context/
    AppContext.tsx            Shared state, IPC actions, keyboard feedback & persistence
src-tauri/
  src/
    adapters/mod.rs           HeadphoneAdapter trait, DeviceInfo, AncMode, AdapterError
    adapters/mock.rs          In-memory MockSoundcoreAdapter + unit tests
    adapters/soundcore.rs     Stubbed RFCOMM / OpenSCQ30 adapter target
    lib.rs                    Tauri IPC commands & native macOS menu bar
public/
  logo.png                    Canonical Siren mark (source for src-tauri/icons/icon.icns)
  devices/                    Monochrome hardware cutout PNGs
```

</details>

<h2 id="roadmap">Roadmap (Phase 2)</h2>

| Status | Milestone |
| --- | --- |
| Done | Tauri v2 + React + Rust trait architecture & `MockSoundcoreAdapter` |
| Done | v0.1 visual milestone: layered cover stage, refined auth, 8-band EQ, local presets, native macOS menu bar & keycap navigation |
| Next | **Soundcore Q20i Bluetooth Adapter Layer** — real RFCOMM / OpenSCQ30 discovery and packet framing inside `src-tauri/src/adapters/soundcore.rs` |
| Next | **Signed Tauri macOS `.dmg` Build** — Apple Silicon & Universal installers packaged with native `icons/icon.icns` via GitHub Releases |
| Planned | **Multi-Brand Adapter Support** — pluggable Rust adapters for additional headphone ecosystems |
| Planned | **Live Profile Sync & Firmware** — import/export EQ JSON profiles, real-time battery telemetry, and firmware inspection |

## Design Principles

- **Zero visual noise:** Matte `#000000` canvas, `1px` `#1C1C1F` hairlines, `0px` corners, no gradients, glow, or drop shadows.
- **Hardware detent motion:** Crisp `110ms`–`180ms` CSS transitions (`cubic-bezier(0.22, 1, 0.36, 1)`) with full `prefers-reduced-motion` support.
- **Decoupled by design:** Frontend communicates exclusively through typed Tauri `invoke()` wrappers (`src/lib/audioApi.ts`).

## Contributing

Issues, hardware protocol notes (especially Soundcore RFCOMM packet captures and OpenSCQ30 references), and pull requests are welcome. Before opening a PR, please run:

```bash
npm run build && (cd src-tauri && cargo test)
```

---

<div align="center">
  <sub>Built for desktop listeners who prefer precision instruments over bloated utility apps.</sub>
</div>
