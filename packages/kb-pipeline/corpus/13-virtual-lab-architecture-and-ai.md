---
doc_id: kb-13-ai-and-client-architecture
title: Virtual Lab Architecture, Cross-Origin Isolation & Guardrailed AI Reference
category: architecture
tags: [webgpu, webgl2, wasm, opfs, sharedarraybuffer, coop, coep, orama, rag, guardrail]
---

# Virtual Lab Architecture, Cross-Origin Isolation & Guardrailed AI Reference

## 100% Client-Side Execution and Zero-Cost Architecture
Every subsystem in the 3D Printing Virtual Lab—Three.js `WebGPURenderer` / `WebGL2` rendering, `manifold-3d` repair, Rust/WASM contour slicing, Vanek/Rahm organic tree support growth, `120 Hz` G-code kinematic/thermal ODE simulation, and Orama hybrid RAG AI tutoring—executes locally inside the browser with `$0/month` recurring server compute.

## Cross-Origin Isolation and SharedArrayBuffer Fallback
Cloudflare Pages serves `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: credentialless` so `window.crossOriginIsolated === true` unlocks lock-free `SharedArrayBuffer` telemetry streaming while still allowing CORS byte-range downloads of quantized embeddings and model weights from Hugging Face Hub. Whenever an embedded environment lacks cross-origin isolation, the transport bridge switches seamlessly to coalesced `Transferable` typed array batches.

## Three-Tier AI Inference Ladder & Local Storage Controls
1. **Tier 3 (Instant Extractive Hybrid RAG + Telemetry Rule Advisor):** Immediate `$0` download mode pairing Orama hybrid BM25 + semantic vector retrieval with deterministic telemetry diagnostics.
2. **Tier 2 (CPU WASM via `wllama`):** Runs lightweight quantized GGUF models (`Qwen2.5-0.5B-Instruct` / `SmolLM2-360M`) on CPU WASM for devices without WebGPU.
3. **Tier 1 (WebGPU via `@mlc-ai/web-llm`):** Opt-in hardware-accelerated `Qwen2.5-1.5B-Instruct` 4-bit inference cached locally in OPFS and Cache API with SHA-256 verification and one-click clear-cache controls in the Storage Modal.

## Four-Layer AI Guardrail Pipeline
1. **Pre-LLM Injection & Domain Gate:** Blocks adversarial prompt-injection attempts and off-topic queries below domain similarity threshold $T_{\text{domain}}$ before invoking any LLM.
2. **Read-Only Telemetry Grounding:** Injects a sanitized `<lab_telemetry>` XML block stripping arbitrary user filenames or untrusted strings.
3. **Constrained Generation:** Enforces `temperature: 0.1` and JSON schema `{ answer, citations, suggestedActions }` strictly grounded in retrieved chunks.
4. **Post-Generation Verification:** Validates that every cited `chunk_id` belongs to the retrieved top-$k$ set, falling back deterministically to a verified Extractive RAG card if any citation mismatch occurs.
