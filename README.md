# ViewportLab

Desktop responsive-testing studio and screenshot workbench built with Tauri v2, React, TypeScript, and a Playwright Chromium sidecar.

## Features

- Native child WebView2 viewport with CDP device metrics, DPR, touch emulation, User-Agent, and dark/light `prefers-color-scheme` overrides.
- Curated device presets (iPhone 16 Pro, Pixel 9, iPad Pro 11", Laptop 13", Desktop 1080p, 4K UHD), orientation rotation, and custom device profiles.
- Playwright Chromium screenshot sidecar supporting Viewport, Full-Page, and Batch All Presets captures in PNG or WebP, with optional hardware bezel framing.
- Built-in Captures gallery drawer with clipboard copy, file/folder actions, and persistent history, favorites, and settings.
- Keyboard shortcuts: `Ctrl+L` (focus URL bar), `Ctrl+R` / `F5` (reload viewport), `Ctrl+Shift+S` (capture screenshot).

## Prerequisites

- **Node.js** (18+)
- **Playwright Chromium** (installed via `sidecar/`):
  ```powershell
  cd sidecar
  npm install
  npx playwright install chromium
  ```
- **Rust** (stable toolchain with MSVC/LLVM linker on Windows for Tauri v2)

## Development & Build

Install root frontend and Tauri CLI dependencies:

```powershell
npm install
```

Run the frontend build check:

```powershell
npx tsc --noEmit
npm run build
```

Run the Tauri desktop app in development:

```powershell
npm run tauri dev
```

Build the production desktop bundle:

```powershell
npm run tauri build
```
