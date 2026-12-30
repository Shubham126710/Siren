# Siren

A lightweight, monochrome desktop hub for Bluetooth headphones built with **Tauri v2**, **React**, **TypeScript**, and **Tailwind CSS** (macOS-first).

Siren separates hardware protocol logic behind a trait-based Rust adapter (`HeadphoneAdapter`) so the interface stays completely decoupled from any specific brand. It currently ships with `MockSoundcoreAdapter` for fast local UI and IPC development alongside a stubbed `soundcore.rs` module ready for real RFCOMM / OpenSCQ30 packet logic.

## Features

- **Hardware-First Dashboard:** Battery readouts, segmented tick-bar telemetry meters, studio monochrome device renders, and instant ANC/EQ switching.
- **8-Band Equalizer:** Interactive sliders (`63Hz`–`8kHz`, `±12 dB`) with a dynamic hairline frequency curve, bypass toggle, flat reset, and local custom presets.
- **Ambient Sound Controls:** Quick cycling across `Noise Canceling`, `Transparency`, and `Normal` modes with attenuation strength and wind-noise controls.
- **Keyboard-Driven Navigation:** Native macOS menu bar items, keycap feedback badges, command palette (`⌘K`), and strict reduced-motion support.
- **WebGL Particle Stage:** Plain-WebGL monochrome bust used on the cover and 7-stage onboarding flow (no 3D library, pauses when offscreen or hidden).

## Local Development Setup

### Prerequisites

- **Node.js** (v18+ recommended) and `npm`
- **Rust** toolchain (`stable`, via [rustup](https://rustup.rs))
- **macOS Xcode Command Line Tools** (`xcode-select --install`)

### Run Locally

```bash
npm install
npm run tauri dev
```

### Build & Test

```bash
# Type-check and build the frontend
npm run build

# Run Rust adapter unit tests
cd src-tauri && cargo test
```

## Keyboard Shortcuts

| Action | Shortcut |
| --- | --- |
| Open command palette | `⌘K` |
| Cycle ambient / ANC mode | `⌘⇧A` |
| Bypass / restore EQ | `⌘B` |
| Back / cancel / dismiss | `esc` |
| Forward / confirm / next step | `⏎` |
| Switch dashboard tabs (Overview, EQ, Isolation, Presets, Diagnostics) | `⌘1`–`⌘5` |
| Reset EQ to flat | `⌘0` |
| Toggle particle stage | `⌘P` |
| Open preferences / settings | `⌘,` |
| View all keyboard shortcuts | `⌘/` |
| Switch stages (Cover / Setup) | `←` `→` / `1`–`7` |
| Quit Siren | `⌘Q` |

## Architecture

```text
src/
  pages/          Cover, Auth, Onboarding, and persistent Hub layout
  components/     Sidebar, ParticleAgent, HardwareRender, TickBatteryMeter, EQ curve, modals
  components/hub/ Overview, Equalizer, Ambient, Presets, Devices, Diagnostics, Settings tabs
  lib/            Typed Tauri invoke() wrapper (audioApi.ts), presets, SVG curve helpers
src-tauri/
  src/adapters/   HeadphoneAdapter trait (mod.rs), MockSoundcoreAdapter (mock.rs), soundcore.rs stub
  src/lib.rs      Tauri IPC commands and custom native macOS menu bar
public/
  devices/        Monochrome hardware renders (space-q45.png, liberty-4-nc.png, life-q30.png, q20i.png)
```

## Roadmap

- **Signed macOS `.dmg` Releases:** Automated Tauri v2 production builds distributed as Universal / Apple Silicon `.dmg` installers via GitHub Releases.
- **Real Soundcore Bluetooth Transport:** Implement RFCOMM / OpenSCQ30 packet serialization and device discovery inside `src-tauri/src/adapters/soundcore.rs`.
- **Multi-Brand Adapters:** Extend the `HeadphoneAdapter` trait to support additional headphone manufacturers.
- **Firmware & Profile Sync:** Live battery telemetry, device-stored EQ presets, and import/export profile files.
