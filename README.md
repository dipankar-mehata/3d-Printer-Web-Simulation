# 3D Printing Virtual Lab

A **100% client-side, local-first FDM 3D Printing Virtual Lab** built to run entirely in the browser with **$0/month recurring server infrastructure cost**.

## Overview

The 3D Printing Virtual Lab simulates the complete FDM 3D printing workflow in the browser—from loading 3D meshes and slicing toolpaths in WebAssembly to executing Marlin-style G-code kinematics, thermal modeling, failure-mode simulation, and an offline-capable AI lab tutor.

### Key Capabilities

- **Interactive 3D Viewport:** Built with Three.js (`WebGPURenderer` with automatic `WebGL2` fallback), rigged FDM printer digital twin, real-time overhang inspection, chunked extrusion visualization, and organic support tree rendering.
- **In-Browser WASM Slicer (`crates/slicer-wasm`):** Rust (`+simd128`) + `manifold-3d` + `clipper2-rust` compiled to WebAssembly with permissive open-source dependencies.
- **Kinematics & Physics Simulation:** Dedicated Web Worker executing Marlin G-code (`G0/G1`, `G28`, `G29`, `M104/M109`, `M140/M190`, `M106/M107`), `120 Hz` trapezoidal lookahead (`1x–100x` playback), thermal RC ODEs, and deterministic failure simulations (`bed_adhesion`, `warping`, `stringing`, `overhang_sag`).
- **Offline-Ready AI Tutor:** Hybrid BM25 + vector search (`@orama/orama`) over a pre-built knowledge base with multi-layer prompt-injection guardrails, read-only telemetry grounding, and tiered client-side inference (`WebLLM` → `wllama` → extractive fallback).
- **Zero Backend & Privacy-First:** All slicing, simulation, and storage (`OPFS` / Cache API) stay on the user's device. No API keys or server-side databases are required.

---

## Project Structure

```text
.
├── apps/
│   └── web/                # React 19 + TypeScript + Vite + Three.js frontend & workers
├── crates/
│   └── slicer-wasm/        # Rust/WebAssembly slicer crate
├── packages/
│   ├── kb-pipeline/        # Knowledge base indexing & guardrail evaluation
│   ├── protocol/           # Shared worker RPC & ring-buffer types
│   └── tests-e2e/          # Playwright end-to-end tests
├── docs/                   # Architecture, ADRs, specs, and user lab manual
├── scripts/                # Build, license audit, and bundle verification scripts
└── wrangler.toml           # Cloudflare Pages configuration
```

---

## Local Development

### Prerequisites

- **Node.js** 20+ (22 recommended) and **npm**
- **Rust** toolchain with `wasm32-unknown-unknown` target and `wasm-bindgen-cli` (only required if rebuilding `crates/slicer-wasm`)

### Quick Start

```bash
# 1. Install workspace dependencies
npm install

# 2. Build shared protocol types
npm run build:protocol

# 3. (Optional) Compile the Rust/WASM slicer
npm run build:wasm

# 4. Start the local dev server (with COOP/COEP headers enabled)
npm run dev
```

### Verification & Testing

```bash
npm run typecheck          # TypeScript checks across all workspaces
npm test                   # Unit tests + guardrail benchmark
npm run license:check      # Permissive license audit across npm & Cargo
npm run build              # Production build (apps/web/dist)
npm run verify:cloudflare  # Verify <25 MiB per-file limit & COOP/COEP _headers
npm run test:e2e           # Playwright cross-browser E2E tests
```

---

## Deploying & Hosting Online for Free

Because this app runs **100% in the browser**, you can host the static build (`apps/web/dist`) for **$0/month** on several free platforms.

### Option 1: Cloudflare Pages (Recommended — Free Tier)

Cloudflare Pages is recommended because it serves from a root domain (`*.pages.dev`), respects `apps/web/public/_headers` (`Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: credentialless`), and enables `SharedArrayBuffer` for maximum worker performance.

#### Via GitHub Integration (Automatic Deploys)
1. Push this repository to GitHub.
2. Log in to the [Cloudflare Dashboard](https://dash.cloudflare.com/) and go to **Workers & Pages → Create → Pages → Connect to Git**.
3. Select your repository (`3d-Printer-Web-Simulation`).
4. Configure the build settings:
   - **Build command:** `npm run build` *(or `npm run build:wasm && npm run build` if building WASM in CI)*
   - **Build output directory:** `apps/web/dist`
5. Click **Save and Deploy**. Every push to `main` will automatically rebuild and publish your live URL.

#### Via CLI (Wrangler)
```bash
npm run build
npx wrangler login
npm run deploy:cloudflare
```

---

### Option 2: Vercel or Netlify (Free Tier)

1. Connect your GitHub repository to **Vercel** or **Netlify**.
2. Set the **Build Command** to `npm run build` and **Output Directory** to `apps/web/dist`.
3. Add the following response headers (in `vercel.json` or `netlify.toml`) so `SharedArrayBuffer` works:
   - `Cross-Origin-Opener-Policy: same-origin`
   - `Cross-Origin-Embedder-Policy: credentialless`

---

### Option 3: GitHub Pages (Free Tier)

1. In your GitHub repository, go to **Settings → Pages**.
2. Under **Build and deployment**, set **Source** to **GitHub Actions**.
3. Create a workflow (e.g. `.github/workflows/deploy.yml`) that runs `npm ci`, builds the Rust/WASM crate and production bundle (`npm run build:wasm && npm run build`), and uploads `apps/web/dist` via `actions/upload-pages-artifact` + `actions/deploy-pages`.
4. **Important:** Some assets (such as `/kb/*`) are fetched from the root path (`/`). GitHub Pages works cleanly when paired with a **custom root domain**; if hosting under a subpath (`username.github.io/repo-name/`), update root-relative asset paths to respect `import.meta.env.BASE_URL`. Note also that GitHub Pages does not natively send COOP/COEP headers, so the app will automatically use its non-`SharedArrayBuffer` fallback mode.

---

## Security Practices

- **No Secrets in Source:** This application requires no backend API keys, database credentials, or environment secrets.
- **Environment Files Ignored:** `.env*`, `.dev.vars`, `.wrangler/`, and key/certificate files (`*.pem`, `*.key`, etc.) are excluded via `.gitignore`.
- **Safe Client-Side AI:** The AI tutor enforces a 4-layer prompt-injection and domain guardrail and reads only sanitized, read-only telemetry.

---

## Documentation

- [Architecture Overview](docs/ARCHITECTURE.md)
- [User Lab Manual (Labs 1–6)](docs/USER_LAB_MANUAL.md)
- [Design Decisions (ADRs)](docs/adr/ADR-001-permissive-licensing.md)

## License

Released under the **MIT License**.
