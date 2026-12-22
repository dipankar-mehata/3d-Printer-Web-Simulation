# 3D Printing Virtual Lab — Project Working & Calculations

## 1. Architecture Overview
- **Frontend:** React + TypeScript + Vite + Tailwind CSS + Zustand (`apps/web/src/store/useLabStore.ts`).
- **3D Engine:** Three.js WebGL2 (`ViewportScene.ts`, `ModelStudioScene.ts`, `FinishPostProcessStage.ts`).
- **Dual-Viewport Workflow:**
  - Landing default: `'max-model'` (Model & Slicer Studio enlarged, 3D Printer in draggable PiP).
  - `Send G-Code to 3D Printer`: Automatically switches to `'max-printer'` once support gate passes.
  - Changing printer process (`FDM`/`SLS`/`SLA`) or `Reset Printer`: Automatically returns to `'max-model'`.

## 2. Hard Build-Volume Boundaries (`apps/web/src/utils/printBounds.ts`)
| Process | X Range (mm) | Y Range (mm) | Z Range (mm) | Inner Margin (mm) |
|---------|--------------|--------------|--------------|-------------------|
| FDM     | [0, 220]     | [0, 220]     | [0, 250]     | 5                 |
| SLS     | [0, 200]     | [0, 200]     | [0, 220]     | 5                 |
| SLA     | [0, 192]     | [0, 120]     | [0, 200]     | 4                 |

Auto-fit scales oversized models uniformly to `95%` of the limiting axis and centers `(X, Y)` at `(width/2, depth/2)` with `minZ = 0`.

## 3. Dynamic SLA IPA Wash Tank & UV Cure Chamber Sizing (`FinishPostProcessStage.ts`)
- Live `THREE.Box3` of `clippingGroup` is measured before animation starts.
- `padXY = Math.max(20, Math.max(footprintX, footprintY) * 0.25)`
- `padZ = Math.max(25, partHeight * 0.25)`
- **IPA Wash Tank:** `tankW = Math.max(108, footprintX + 2 * padXY)`, `tankD = Math.max(108, footprintY + 2 * padXY)`, `tankH = Math.max(72, partHeight + 2 * padZ)`.
- Liquid level: `liquidH = Math.min(tankH - 4, Math.max(58, partHeight + padZ * 0.85))`.
- **UV Cure Chamber:** `radius = Math.max(172, footprintX + 2 * padXY, footprintY + 2 * padXY) * 0.5`, `chamberH = Math.max(108, partHeight + 2 * padZ)`.
- Camera auto-frame distance: `dist = (sphere.radius / Math.sin(fovRad / 2)) * 1.45`.

## 4. Mandatory Support-Need Gate
- When `printerProcess !== 'sls'`, `!allowUnsupportedDemo`, `!supportsEnabled`, and `overhangRatio > 0.04` (or `supportAnalysis.needsSupports`), both `Send G-Code to 3D Printer` and `Start Print` are hard-blocked with a pulsing warning banner.
- Enabling supports clears the warning immediately.

## 5. Direct URL Lab Routing & Embed API (`apps/web/src/labs/labRouter.ts`)
- Query parameter: `?lab=lab-01` .. `?lab=lab-16`
- Path alias: `/lab/lab-01` .. `/lab/lab-16`
- Optional params: `embed=1`, `theme=light|dark`, `lock=1|0`
- Emitted `postMessage` events (`source: "3d-printing-vlab"`):
  - `LAB_READY`
  - `LAB_STEP_CHANGED`
  - `LAB_COMPLETED`

## 6. Interactive 3D Modules
- **Experiment 15 (`MaterialJettingRig.ts`):** Inkjet droplet jetting, UV curing lamps, leveling roller, mono/dual/multicolor mode, and soluble support dissolution.
- **Experiment 16 (`BinderJettingRig.ts`):** Metal/sand/ceramic powder selector, recoater roller, room-temperature binder droplets, depowdering, and furnace sintering glow.
