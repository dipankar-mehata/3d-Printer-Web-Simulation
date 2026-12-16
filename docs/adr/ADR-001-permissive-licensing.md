# ADR-001: Strict Permissive Licensing Policy (Zero Copyleft)

- **Status:** Accepted
- **Date:** 2026-12-16
- **Deciders:** Principal Architecture & Legal Compliance Review

## Context

The 3D Printing Virtual Lab executes 100% client-side inside the user's browser, bundling TypeScript UI code, Three.js WebGPU/WebGL2 renderers, Web Workers, WebAssembly geometry kernels, and client-side AI inference adapters into a unified static distribution served via Cloudflare Pages.

Widely used desktop FDM slicing engines—including **CuraEngine**, **PrusaSlicer**, and **OrcaSlicer**—are licensed under **AGPLv3** or **GPLv3**. Similarly, common browser ZIP utilities such as **JSZip** carry dual `MIT OR GPLv3` licensing ambiguity. Compiling an AGPLv3 engine to WebAssembly and shipping it inside a browser application creates strong copyleft propagation risks across the combined web bundle.

## Decision

1. **Allowed License Allowlist:** All runtime and workspace dependencies (npm packages and Rust crates) must carry permissive licenses only:
   - `MIT`
   - `Apache-2.0`
   - `BSD-2-Clause` / `BSD-3-Clause` / `BSD`
   - `ISC`
   - `BSL-1.0`
   - Permissive public-domain equivalents (`0BSD`, `CC0-1.0`, `Unlicense`) where required by transitive tooling.
2. **Explicitly Forbidden Dependencies:**
   - Zero `AGPL-*`, `GPL-*`, `LGPL-*` (unless dynamically isolated, avoided altogether here), `SSPL-*`, or `EUPL-*` code anywhere in runtime or WASM crates.
   - **Slicer Kernel:** Built clean-room in Rust (`MIT`) paired with `manifold-3d` (`Apache-2.0`) and `Clipper2` (`BSL-1.0`). Never link CuraEngine, PrusaSlicer, OrcaSlicer, or Slic3r.
   - **3MF/ZIP Handling:** Use `fflate` (`MIT`) exclusively instead of `JSZip`.
3. **Automated Enforcement:** CI runs both `npm run license:check` (via `license-checker` plus custom transitive audit) and Rust crate license verification (`scripts/check-licenses.mjs`), failing any build that introduces a copyleft or unapproved license.

## Consequences

- **Positive:** The entire platform remains unambiguously permissive (`MIT` / `Apache-2.0` / `BSL-1.0`), deployable in academic, commercial, and open-source distributions without copyleft source-disclosure obligations.
- **Tradeoff:** Slicing algorithms (edge-bucket Z-slicing, perimeter offsetting, infill patterns, and Vanek/Rahm organic tree supports) are implemented directly in `crates/slicer-wasm` rather than wrapping CuraEngine.
