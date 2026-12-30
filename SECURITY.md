# Security Policy

## Architecture & Privacy Model

This project runs **100% client-side** in the user's browser as static HTML, CSS, and Vanilla JavaScript:

- **Zero backend servers, databases, or external API calls.**
- **Zero analytics, cookies, or tracking scripts.**
- User-uploaded 3D files (`.stl`, `.obj`, `.3mf`, `.glb`, `.gltf`) and `.gcode` files are parsed locally inside browser memory / Web Workers and are never transmitted over the network.
- All user-controlled DOM rendering avoids unsafe HTML injection by constructing elements via `textContent` and safe DOM helpers (`js/core/dom.js`).
- Uploaded G-code is sanitized line-by-line (numeric finiteness checks, build-volume clamping, comment stripping, and degenerate move filtering) before simulation.
- Static deployment headers in `3d-printing-vlab/_headers` set `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: credentialless`.

## Supported Versions

Only the latest commit on the `main` branch receives security updates.

## Reporting a Vulnerability

If you discover a security issue (for example, an XSS vector, unsafe file-loader behavior, or prototype-pollution risk in parsing imported files):

1. **Please do not open a public GitHub issue** with exploit details.
2. Report it privately using **GitHub Security Advisories** on this repository (`Security` → `Report a vulnerability`), or contact the repository maintainer directly via GitHub.
3. Include:
   - Affected file path (e.g., `3d-printing-vlab/js/...` or `labs/...`)
   - Minimal steps or sample input to reproduce
   - Potential impact

Reports are acknowledged as soon as possible and patched on `main` when confirmed.
