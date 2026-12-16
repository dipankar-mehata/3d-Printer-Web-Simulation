# 3D Printing Virtual Lab

A production-grade, **100% client-side, local-first FDM 3D Printing Virtual Lab** operating at **$0/month recurring infrastructure cost**.

## Architecture Highlights
- **3D Rendering:** Three.js `WebGPURenderer` with automatic `WebGL2` fallback, rigged digital twin (`fdm_printer.glb` + procedural fallback), `three-mesh-bvh` + TSL real-time overhang highlighting, chunked `ExtrusionPool` (`16,384` beads/slab, `drawRange` + adaptive `8-gon`/`4-gon` LOD), and progressive organic `SupportTreeMesh`.
- **In-Browser Slicer (`crates/slicer-wasm`):** Clean-room permissive Rust (`MIT`, `+simd128`) + `manifold-3d` (`Apache-2.0`) + `clipper2-rust` (`BSL-1.0`) — **zero AGPL/GPL dependencies** (`fflate` MIT used instead of `JSZip`).
- **Simulation & Kinematics:** Dedicated Web Worker executing Marlin G-code (`G0/G1`, `G28`, `G29`, `M104/M109`, `M140/M190`, `M106/M107`), `120 Hz` trapezoidal lookahead (`1x–100x`), thermal RC ODEs, and 4 deterministic failure simulations (`bed_adhesion`, `warping`, `stringing`, `overhang_sag`).
- **Guardrailed AI Tutor:** Offline-ready Orama hybrid BM25+vector index (`416` chunks, `BAAI/bge-small-en-v1.5`), 4-layer prompt-injection & domain gate (`100%` block rate on 100 red-team queries), read-only `<lab_telemetry>` grounding, and 3-tier inference (`WebLLM` -> `wllama` -> `Extractive Tier 3`).

## Quickstart & Local COOP/COEP Dev Server

Vite automatically sets `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: credentialless` in both `dev` and `preview` modes:

```bash
npm install
npm run build:protocol
npm run dev
```

## Build, Audit & Verification Commands

```bash
npm run license:check      # Enforce MIT/Apache-2.0/BSD/ISC/BSL-1.0 across npm & Cargo
npm run build:wasm         # Compile crates/slicer-wasm (wasm32 +simd128)
npm run build:kb           # Rebuild Orama KB index & bge-small-en-v1.5 centroids
npm run typecheck          # Strict TypeScript checks across all workspaces
npm test                   # Vitest suites + 160-prompt guardrail benchmark
npm run build              # Production Vite + TS build
npm run verify:cloudflare  # Enforce <25 MiB per file, COOP/COEP _headers & clean bundle
npm run test:e2e           # Playwright cross-browser suite (Chromium, Firefox, WebKit)
```

## Zero-Cost Deployment to Cloudflare Pages

1. Connect the repository to **Cloudflare Pages** (Free Tier) or deploy directly via Wrangler:
   - Build command: `npm run build`
   - Build output directory: `apps/web/dist`
2. Or deploy from CLI:
   ```bash
   npx wrangler pages deploy apps/web/dist --project-name 3d-printing-virtual-lab
   ```
3. `apps/web/public/_headers` configures `COOP: same-origin` and `COEP: credentialless` (so `SharedArrayBuffer` activates while CORS byte-range downloads from Hugging Face Hub continue working cleanly) plus immutable caching for `/assets/*` and `/wasm/*`.

## Documentation Index
- [Architecture Overview](ARCHITECTURE.md)
- [User Lab Manual (Labs 1–6)](USER_LAB_MANUAL.md)
- [ADR-001: Permissive Licensing](adr/ADR-001-permissive-licensing.md)
- [ADR-002: Rust/WASM Slicer](adr/ADR-002-rust-wasm-slicer-and-manifold-clipper2.md)
- [ADR-003: COOP/COEP & SAB Fallback](adr/ADR-003-coop-coep-credentialless-and-sab-fallback.md)
- [ADR-004: Hybrid RAG & AI Guardrails](adr/ADR-004-client-side-hybrid-rag-and-4-layer-guardrails.md)
- [Specs](specs/worker-rpc.md)
