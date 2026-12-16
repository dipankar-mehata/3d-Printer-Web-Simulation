# ADR-002: Clean-Room Rust/WASM Slicer with `manifold-3d`, `Clipper2`, and `simd128`

- **Status:** Accepted
- **Date:** 2026-12-16
- **Deciders:** Computational Geometry & Systems Architecture

## Context

In-browser slicing of arbitrary `.stl`, `.obj`, and `.3mf` user uploads requires:
1. Fast watertight mesh validation and non-manifold repair (`manifold-3d`, Apache-2.0).
2. Deterministic $O(N + K)$ Z-plane contour extraction and loop chaining.
3. Exact 2D polygon offsetting and boolean operations (`Clipper2`, BSL-1.0).
4. Real-time organic tree support generation (Vanek Clever Support + Rahm branch merging) with fast 2D SDF collision avoidance.
5. Progressive streaming back to the UI and Simulation Worker without stalling the 60 fps Three.js render loop.

## Decision

1. **Crate Implementation:** Implement `crates/slicer-wasm` in Rust (`edition = "2021"`, `MIT` license) compiled to `wasm32-unknown-unknown` with `wasm-bindgen` and WASM `simd128` enabled (`RUSTFLAGS="-C target-feature=+simd128"`).
2. **Memory & Transfer Model:**
   - Raw `Float32Array` positions and `Uint32Array` indices are transferred zero-copy via `Transferable` `ArrayBuffer`s to `slicer.worker.ts`.
   - WASM linear memory is capped strictly under `2 GB` (targeting `< 250 MB` baseline footprint).
3. **Progressive Streaming:** Emit batches every `~10` layers containing tree support branch geometry, extruded toolpath segments, and Marlin G-code chunks so the UI renders growing tree supports live and `sim.worker.ts` can begin pre-print preparation immediately.

## Consequences

- **Positive:** Near-native geometric throughput, full deterministic reproducibility across platforms, zero server compute cost, and strict permissive licensing (`MIT` + `Apache-2.0` + `BSL-1.0`).
- **Tradeoff:** Requires Rust + `wasm32-unknown-unknown` + `wasm-pack` in the build toolchain, with compiled `.wasm` artifacts committed or built during CI/Vite bundling (`< 25 MiB` per Cloudflare Pages file limit).
