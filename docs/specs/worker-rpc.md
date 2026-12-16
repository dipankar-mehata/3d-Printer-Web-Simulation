# Worker RPC Protocol Specification (`packages/protocol`)

This specification defines the strongly typed message contracts between the **Main UI Thread** and the three dedicated Web Workers:
1. `slicer.worker.ts` — Mesh repair, overhang evaluation, contour slicing, organic tree supports, and G-code emission.
2. `sim.worker.ts` — G-code lexer, binary command ring compiler, fixed-timestep kinematics (`dt = 1/120 s`), thermal RC ODE, and defect physics.
3. `ai.worker.ts` — 4-layer guardrail pipeline, Orama hybrid RAG, and 3-tier inference ladder (`web-llm` / `wllama` / Extractive Tier-3).

## 1. Zero-Copy & Cross-Origin Isolation Transport Rules

- **Mesh Transfers (`UI -> slicer.worker.ts`):** Raw `Float32Array` vertex positions (`3 * N`) and `Uint32Array` triangle indices (`3 * T`) are passed in the `postMessage(..., [positions.buffer, indices.buffer])` transfer list.
- **Simulation State Bridge (`sim.worker.ts -> UI`):**
  - If `crossOriginIsolated === true` and `SharedArrayBuffer` is defined, `UI` allocates the SharedArrayBuffer (`STATE_SAB_BYTES`) and sends it via `SIM_INIT`. `sim.worker.ts` updates kinematic pose, thermal telemetry, and ring-buffered newly deposited bead segments in-place using `Atomics.store` on the control header.
  - If `crossOriginIsolated === false`, `sim.worker.ts` emits coalesced `SIM_FRAME_BATCH` messages with `Transferable` `Float32Array` / `Uint8Array` payloads.

## 2. RPC Envelopes

All worker commands carry `{ type: string; requestId: string; payload: ... }`. Errors emit `{ type: 'ERROR'; requestId?: string; code: string; message: string }`.
