# 3D Printing Virtual Lab — System Architecture

## 1. Zero-Cost Client-Side Execution Topology

```mermaid
flowchart TB
    subgraph CDN["Edge Static CDN (Cloudflare Pages Free Tier, <25 MiB/file)"]
        WEB["React 19 + Vite + Three.js WebGPU/WebGL2 Bundle"]
        WASM["slicer_wasm.wasm (+simd128) & manifold.wasm"]
        KB["kb-index.orama.json (416 chunks) + kb-centroids.json"]
        GLB["fdm_printer.glb (97.5 KiB rigged digital twin)"]
    end

    subgraph HF["Hugging Face Hub (CORS Byte-Range Requests)"]
        BGE["Xenova/bge-small-en-v1.5 (384-dim embeddings)"]
        LLM["Qwen2.5-1.5B-Instruct MLC / SmolLM2-360M GGUF (Opt-in)"]
    end

    subgraph BROWSER["User Browser (100% Local-First Compute, $0/month)"]
        UI["Main UI Thread (Zustand Transient + uPlot + Three.js rAF)"]
        SW["slicer.worker.ts (manifold-3d + Rust/Clipper2 + Vanek/Rahm Trees)"]
        SIM["sim.worker.ts (Binary Command Ring + 120Hz Kinematics + Thermal ODE)"]
        AI["ai.worker.ts (4-Layer Guardrails + Orama Hybrid RAG + 3-Tier LLM)"]
        STORE["OPFS + Cache API (SHA-256 Verified Local Weights & Models)"]

        UI <-->|"Transferable ArrayBuffers / 10-Layer Stream"| SW
        UI <-->|"SharedArrayBuffer + Atomics (or Transferable Fallback)"| SIM
        UI <-->|"Sanitized <lab_telemetry> + Verified Citations"| AI
        AI <--> STORE
    end

    CDN -->|"HTTPS + COOP: same-origin + COEP: credentialless"| BROWSER
    HF -->|"One-Time CORS Byte-Range Fetch"| STORE
```

## 2. Memory & Frame Rate Budgets

| Metric | Budget | Enforcement Mechanism |
| :--- | :--- | :--- |
| Static Asset Max File Size | `< 25 MiB` per file | Automated `verify:cloudflare` CI gate (`largest <= 10.3 MiB`) |
| Baseline Browser Memory | `< 250 MB` | Lazy dynamic import for WebLLM (`Tier 1`) & wllama (`Tier 2`); Tier 3 default |
| Simulation Frame Loop | `>= 55 fps` desktop, `>= 30 fps` iGPU | `120 Hz` worker sub-stepping, SAB lock-free reads, chunked `ExtrusionPool` (`< 15` slabs, `drawRange` + `addUpdateRange`), adaptive `8-gon -> 4-gon` bead LOD |
| Cross-Origin Isolation | `crossOriginIsolated === true` | `COOP: same-origin` + `COEP: credentialless` (`_headers` & Vite), automatic `Transferable` fallback when `crossOriginIsolated === false` |
| License Hygiene | Zero Copyleft | `license-checker` + `cargo metadata` gate blocking `AGPL`, `GPL`, and `jszip` |

## 3. Core Subsystem Architecture
- **Shared Binary Protocol ([packages/protocol](file:///Users/dipankarmehata/3D%20Printing%20Lab/packages/protocol/src/sab.ts)):** Defines Stride-9 compiled G-code commands and the `SharedArrayBuffer` telemetry + `65,536`-slot bead ring buffer layout.
- **Clean-Room Rust/WASM Slicer ([crates/slicer-wasm](file:///Users/dipankarmehata/3D%20Printing%20Lab/crates/slicer-wasm/src/lib.rs)):** Executes watertight validation, $O(N+K)$ Z-plane edge-bucket slicing, `clipper2-rust` (`BSL-1.0`) perimeter/infill planning (`Grid`, `Gyroid`, `Cubic`, `Lines`), and Vanek/Rahm organic tree supports with 2D clearance SDFs.
- **Physics & Defect Simulator ([simEngine.ts](file:///Users/dipankarmehata/3D%20Printing%20Lab/apps/web/src/workers/simEngine.ts)):** Runs `G28` homing, `G29` 5×5 bed probing, lumped thermal RC ODEs, trapezoidal motion lookahead, and 4 deterministic failure modes (`bed_adhesion`, `warping`, `stringing`, `overhang_sag`).
- **4-Layer Guardrailed AI ([guardrailEngine.ts](file:///Users/dipankarmehata/3D%20Printing%20Lab/apps/web/src/workers/guardrailEngine.ts)):** Blocks prompt injections & off-topic queries ($T_{\text{domain}} = 0.38$, `100%` block rate on 100 red-team prompts), grounds answers strictly in read-only `<lab_telemetry>`, and verifies every cited `chunk_id` against Orama retrieval results.
