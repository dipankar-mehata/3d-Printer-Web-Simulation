# Zero-Cost, Open-Source 3D Printing Virtual Lab

A production-grade, **100% client-side, local-first 3D Printing Virtual Lab** supporting **FDM**, **SLS**, and **SLA** additive manufacturing processes—operating at **$0/month recurring infrastructure cost** at arbitrary user scale.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

---

## Key Features

### 1. Multi-Process 3D Printer Digital Twins
- **FDM (Filament — PLA, PETG, ABS):**
  - Articulated X-bed (`BedCarriage_X`), Y/Z printhead (`ZCarriageBridge` + `PrintHeadCarriage_Y`), rotating dual Z-leadscrews, flexing PTFE tube, rotating filament spool, and heated brass nozzle.
  - Real-time 4-corner elongating leveling screws, helical compression springs, and knurled thumbwheels with exact bed tilt plane & Z-offset physics.
  - Continuous `G28` homing trajectory, `G29` auto bed leveling mesh, under-melt temperature guard, and lumped-capacitance thermal ODEs (natural + forced fan convection).
- **SLS (Selective Laser Sintering — PA12, AlSi10Mg, Ti6Al4V):**
  - Powder-bed chamber, recessed build piston, feed hopper, overflow bin, X-Y galvo laser scanning mirror, and motorized recoater roller with sweep-synchronized powder dust particles.
- **SLA (405 nm UV Resin — Standard, Tough ABS-Like, High-Temp):**
  - Transparent lower optical chassis exposing the pulsing **405 nm UV LED matrix**, upward collimated UV optical rays, **flashing Monochrome Masking LCD** slice silhouettes, and rotating Z-axis stepper drive coupler.
  - Inverted Z-axis build plate, resin vat with FEP film, and plunge/expose/peel layer curing cycle.

### 2. Dual-Viewport Workspace & Interactive Part Inspector
- **Viewport A — 3D Model & Slicer Studio:**
  - **Create Model:** Built-in parametric 3D creator (Cube, Cylinder, Cone, Sphere, Arch/Bridge, Hollow Bracket) with live dimensions, rotation, scale, and bed drop (`minZ = 0`).
  - **Import Model:** Drag-and-drop `.stl` (ASCII & Binary), `.obj`, `.3mf` (`fflate`), `.glb`/`.gltf`, and `.gcode` with automatic centering, unit normalization, and `manifold-3d` repair.
  - **Real-Time Rust/WASM Slicer:** $O(N+K)$ sweep-line slicing, `Grid` / `Honeycomb` / `Gyroid` infill with live Density (`0–100%`) & Angle (`0°–180°`), and grounded organic Tree / Standard supports.
- **Viewport B — 3D Printer Simulation:**
  - Deterministic layer-by-layer deposition (`ExtrusionPool` + `SupportExtrusionPool`) with non-skipping, non-overwriting layer scrubbing.
  - **Click-to-Inspect Hardware Parts:** Click or tap any part on the FDM, SLS, or SLA printer to highlight only that sub-assembly cleanly and view its **Uses** and **Print Impact** in a frosted-glass dialog.
  - **Maximize / Minimize & Draggable PiP:** Maximize either viewport with a live, freely draggable Picture-in-Picture preview of the other.
- **Post-Print Finish Page & End Result Analysis:**
  - Process-specific post-processing: FDM support removal with guarded glass-shatter effect, SLS powder clearing, and SLA **IPA Wash Tank** + **Top-Down 405 nm UV Curing Chamber** projecting downward UV beams onto the rotating part.
  - Docked or freely floating End Result Analysis card with `×` Cut button and automatic dismissal on view changes.
- **Light & Dark Monochromatic Themes:** CSS-variable-driven theming synced across UI, `uPlot` telemetry charts, and both Three.js viewports.
- **All-Device Responsive:** Tuned for Desktop, Tablet, iOS, and Android (`100dvh`, safe-area insets, touch orbit/pinch-pan).

### 3. Client-Side AI Lab Assistant & Guided Labs
- **Guided Labs (1–6):** Interactive calibration, overhang/support, thermal, and multi-process diagnostics.
- **Hybrid RAG + Local LLM:** `Orama` hybrid BM25/vector search + 4-layer domain guardrail, with optional WebGPU (`@mlc-ai/web-llm`) and CPU WASM (`wllama`) inference cached in OPFS/Cache API with SHA-256 verification.

---

## Tech Stack (100% Permissive Open-Source)

- **Frontend:** React 19, TypeScript (strict), Vite, Tailwind CSS, Zustand, `uPlot` (MIT)
- **3D Graphics:** Three.js `WebGPURenderer` with automatic `WebGL2` fallback, `three-mesh-bvh`, `fflate` (MIT)
- **Computational Geometry:** Rust `slicer-wasm` (`wasm-bindgen`, MIT), `manifold-3d` (Apache-2.0), `Clipper2` (BSL-1.0)
- **AI / Search:** `Orama` (Apache-2.0), `@huggingface/transformers` (Apache-2.0), `@mlc-ai/web-llm` (Apache-2.0), `wllama` (MIT)
- **Testing:** Vitest + Playwright (Chromium & WebKit)

---

## Local Development & Verification

```bash
# Install dependencies
npm install

# Start local dev server
npm run dev

# Build protocol + typecheck + unit tests + production bundle
npm run build:protocol
npm run typecheck
npm test
npm run build

# Verify Cloudflare Pages (<25 MiB/file & COOP/COEP headers) and permissive licenses
npm run verify:cloudflare
npm run license:check

# Run Playwright E2E suite (Chromium & WebKit)
NO_PROXY=127.0.0.1,localhost no_proxy=127.0.0.1,localhost npx playwright test --config=packages/tests-e2e/playwright.config.ts --project=chromium --project=webkit
```

---

## License

This project is licensed under the **MIT License** — see the [LICENSE](./LICENSE) file for details.
