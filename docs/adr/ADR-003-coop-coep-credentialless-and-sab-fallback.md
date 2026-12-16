# ADR-003: Cross-Origin Isolation (`COOP`/`COEP: credentialless`) and `SharedArrayBuffer` Fallback

- **Status:** Accepted
- **Date:** 2026-12-16
- **Deciders:** Web Platform & Edge Deployment Architecture

## Context

High-frequency simulation (`120 Hz` kinematics at `1x`–`100x` speed) and multi-threaded WASM benefit from `SharedArrayBuffer` (SAB) and `Atomics`, which browsers gate behind `window.crossOriginIsolated === true`. Enabling cross-origin isolation requires HTTP response headers:
- `Cross-Origin-Opener-Policy: same-origin`
- `Cross-Origin-Embedder-Policy: <policy>`

However, setting `Cross-Origin-Embedder-Policy: require-corp` blocks cross-origin byte-range requests to **Hugging Face Hub** unless every upstream CDN asset returns `Cross-Origin-Resource-Policy: cross-origin`—which causes model weight fetches (`Qwen2.5`, `SmolLM2`, `bge-small-en-v1.5`) to fail in production.

## Decision

1. **Headers Configuration:** Both `apps/web/public/_headers` (Cloudflare Pages) and `apps/web/vite.config.ts` (`server.headers` and `preview.headers`) serve:
   - `Cross-Origin-Opener-Policy: same-origin`
   - `Cross-Origin-Embedder-Policy: credentialless`
2. **Automatic Transport Negotiation (`packages/protocol`):**
   - When `globalThis.crossOriginIsolated === true` and `typeof SharedArrayBuffer !== 'undefined'`, `sim.worker.ts` writes kinematic poses, thermal states, defect flags, and bead rings directly into a shared `SharedArrayBuffer` read lock-free in `requestAnimationFrame`.
   - Whenever `crossOriginIsolated === false` (e.g., older Safari contexts, embedded iframes, or restricted corporate proxies), the runtime seamlessly falls back to coalesced `Transferable` `Float32Array`/`Uint8Array` frame batches per animation tick via `MessagePort`/`Worker.postMessage` without dropping functionality.

## Consequences

- **Positive:** Achieves `crossOriginIsolated === true` on modern Chromium, Firefox, and Safari while keeping CORS byte-range downloads from Hugging Face Hub working cleanly under `$0/month` Cloudflare Pages static hosting.
- **Tradeoff:** Both SAB and Transferable transports must remain binary-compatible through a shared `TelemetryFrameView` abstraction in `packages/protocol`.
