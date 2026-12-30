# 3D Printing Virtual Lab (FDM · SLA · SLS)

A **100% client-side, zero-cost, open-source 3D Printing Virtual Lab** built with **pure HTML5, CSS3, and Vanilla JavaScript (ES6+ Modules & Web Workers)**—no build tools, no bundlers, no backend servers, and no recurring hosting cost.

Includes both the full **3D Printing Virtual Lab Simulator** (`3d-printing-vlab/`) and **14 completely isolated, standalone virtual lab modules** (`labs/`).

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![CI](https://github.com/dipankar-mehata/3d-Printer-Web-Simulation/actions/workflows/ci.yml/badge.svg)](./.github/workflows/ci.yml)

---

## Features

- **Three Realistic 3D Printer Rigs (WebGL2 / Three.js):**
  - **FDM (Fused Deposition Modeling):** Pole-locked Cartesian gantry with straight vertical Z guide poles, linear bearings, dual Z leadscrews, elongating 4-corner bed leveling screws & springs, flexing PTFE Bowden tube, machined flanged filament spool, heatsink fins, dual cooling ducts, PEI grid plate, and live status LCD.
  - **SLA (Stereolithography):** Transparent lower optical housing exposing a pulsing `405 nm` UV LED matrix, unobstructed monochrome masking LCD screen, enlarged crystal-clear resin vat with see-through photopolymer resin, inverted Z-axis build plate, and post-print IPA Wash + UV Cure Chamber.
  - **SLS (Selective Laser Sintering):** Rigidly bolted overhead laser gantry & X-Y galvo scanning mirror, powder feed hopper & overflow chute, non-rotating linear recoater roller (`-X → +X` and `+X → -X` continuous sweep with leading-edge powder dust particles), downward-stepping Z build piston, and post-print powder clearing.
- **Interactive Tap-to-Inspect & Construction Tours:** Tap/click any printer component to highlight it and inspect its **Uses** and **Working** (with smooth camera zoom-in during Labs 1, 9, and 12).
- **Zero-Build Browser Slicer (`Web Worker`):** Clean-room pure JS slicing engine with `O(N+K)` Z-interval bucketing, Grid / Honeycomb / Gyroid infill, occupancy-cleared non-overlapping Tree & Linear supports, overhang detection, floating-island checks, support interface layers, and realistic flat-bottomed stadium extrusion beads.
- **Real-Time Telemetry & End Result Analysis:** Continuous natural + forced-convection thermal ODEs (even at `0%` fan speed), deterministic layer scrubbing, print quality / tensile strength (`MPa`) / surface finish (`Ra µm`) / weight / print time analysis, and JSON/G-code export.
- **Responsive Light & Dark Monochromatic UI:** Works smoothly across Desktop, Tablet, Android, and iOS with dynamic viewport units (`100dvh`), safe-area insets, touch orbit/pinch controls, and an unblurred 4-panel spotlight tutorial.

---

## Repository Layout

```text
.
├── 3d-printing-vlab/          # Full multi-process simulator (FDM, SLS, SLA)
├── labs/                      # 14 completely isolated standalone virtual labs
│   ├── 01_FDM_Construction_and_Working/
│   ├── 02_FDM_Primitive_Component/
│   ├── 03_FDM_Machine_Component_Supports/
│   ├── 04_FDM_Complex_Component_Supports/
│   ├── 05_FDM_Layer_Height_and_Speed/
│   ├── 06_FDM_Infill_Patterns_and_Density/
│   ├── 07_FDM_Angles_and_Self_Supporting_Designs/
│   ├── 08_FDM_Support_Configurations/
│   ├── 09_SLA_Construction_and_Working/
│   ├── 10_SLA_Machine_Component_Supports/
│   ├── 11_SLA_Complex_Component_Supports/
│   ├── 12_SLS_Construction_and_Working/
│   ├── 13_SLS_Machine_Component_Supports/
│   └── 14_SLS_Complex_Component_Supports/
├── .github/workflows/ci.yml   # Automated ESM syntax, language & isolation CI
├── LICENSE                    # MIT License
├── THIRD_PARTY_NOTICES.md     # Attribution for vendored MIT libraries
├── SECURITY.md                # Security policy & threat model
├── CONTRIBUTING.md            # Contribution guidelines
└── CODE_OF_CONDUCT.md         # Community standards
```

Every folder inside `labs/` is **100% standalone**: it ships with its own `index.html`, `css/`, `js/` (vendored Three.js / `fflate` + strictly its single printer rig), `js/lab-config.js`, and required `.stl` sample models—with zero cross-folder dependencies.

---

## All 14 Standalone Virtual Labs

| # | Folder | Printer | Focus |
| :- | :--- | :---: | :--- |
| 01 | `01_FDM_Construction_and_Working` | FDM | Auto-zoom part tour (`Back`/`Next`), Tap-to-Inspect, demo cube `Print` |
| 02 | `02_FDM_Primitive_Component` | FDM | Primitive geometries & `PLA`/`PETG`/`ABS` |
| 03 | `03_FDM_Machine_Component_Supports` | FDM | Machine components, `.stl` import & supports |
| 04 | `04_FDM_Complex_Component_Supports` | FDM | Complex overhangs, Tree/Linear supports & removal |
| 05 | `05_FDM_Layer_Height_and_Speed` | FDM | Layer height ridges (`0.08–0.36 mm`) & speed vs. time |
| 06 | `06_FDM_Infill_Patterns_and_Density` | FDM | Grid / Honeycomb / Gyroid infill & live strength/weight/quality |
| 07 | `07_FDM_Angles_and_Self_Supporting_Designs` | FDM | Overhang gauge (`30°–75°`), rotation & DfAM comparisons |
| 08 | `08_FDM_Support_Configurations` | FDM | Linear vs. Tree, density, Z-gap & interface layer |
| 09 | `09_SLA_Construction_and_Working` | SLA | Auto-zoom part tour, transparent UV optics & clear vat |
| 10 | `10_SLA_Machine_Component_Supports` | SLA | Machine parts, 4 SLA resins, IPA wash & UV cure |
| 11 | `11_SLA_Complex_Component_Supports` | SLA | Complex resin parts, supports, wash & cure |
| 12 | `12_SLS_Construction_and_Working` | SLS | Auto-zoom part tour, bolted laser gantry & recoater |
| 13 | `13_SLS_Machine_Component_Supports` | SLS | Machine parts, 4 SLS powders & dust clearing |
| 14 | `14_SLS_Complex_Component_Supports` | SLS | Conformal/lattice/interlocking parts & powder clearing |

---

## Run Locally

Because ES6 modules and Web Workers require HTTP (not `file://`), serve the repository with any static server:

```bash
git clone https://github.com/dipankar-mehata/3d-Printer-Web-Simulation.git
cd 3d-Printer-Web-Simulation
python3 -m http.server 8080
# or: npx serve . -l 8080
```

Then open:
- **Full Simulator:** `http://localhost:8080/3d-printing-vlab/`
- **Standalone Labs:** `http://localhost:8080/labs/01_FDM_Construction_and_Working/` (…through `14_SLS_Complex_Component_Supports/`)

To run or deploy a single lab independently:
```bash
npx serve ./labs/01_FDM_Construction_and_Working -l 8080
```

---

## Free Static Deployment ($0/month)

- **GitHub Pages:** Settings → Pages → Deploy from branch `main` / `/ (root)`. (`.nojekyll` is already included.)
- **Cloudflare Pages / Netlify:** Deploy the repository root (or any single `labs/<lab-folder>` or `3d-printing-vlab/`) with **no build command**. `3d-printing-vlab/_headers` includes recommended security & cross-origin headers.

---

## Security & Privacy

- **100% Local Execution:** Uploaded `.stl`, `.obj`, `.3mf`, `.glb`, and `.gcode` files never leave the user's browser—there are no API calls, telemetry beacons, or backend servers.
- **Permissive Dependencies Only:** Only **MIT-licensed** pure JavaScript dependencies (`Three.js` and `fflate`) are vendored. Zero copyleft (`GPL`/`AGPL`) libraries and no `JSZip`.
- See [SECURITY.md](./SECURITY.md) for full details and vulnerability reporting instructions.

---

## License

Released under the [MIT License](./LICENSE).  
Copyright (c) 2026 Dipankar Mehata.  
Third-party library attributions are documented in [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).
