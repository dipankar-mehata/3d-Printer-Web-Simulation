---
doc_id: kb-09-surface-defects
title: Surface Defect Taxonomy, Ringing, Z-Banding & Under-Extrusion
category: troubleshooting
tags: [under-extrusion, over-extrusion, elephants-foot, ringing, ghosting, z-banding, pillowing, seams]
---

# Surface Defect Taxonomy, Ringing, Z-Banding & Under-Extrusion

## Under-Extrusion and Nozzle Clogging
Under-extrusion manifests as thin, gappy perimeters, weak layer bonding, and sparse incomplete top surfaces. Primary causes include:
- **Volumetric Flow Exceeded:** Printing too fast for hotend heating wattage ($Q = w \cdot h \cdot v > Q_{\max}$), dropping melt temperature inside the nozzle core.
- **Nozzle Temperature Too Low:** Cold melt viscosity spikes drive force above stepper holding torque, causing extruder gear clicking.
- **Partial Heatbreak Clog:** Excessive retraction (`> 7 mm`) pulls molten filament into the cold heatsink zone where it solidifies and restricts flow.

## Elephant's Foot (Bottom Layer Flare)
Elephant's foot appears as a bulbous `0.2–0.6 mm` outward bulge along the first 1–3 layers touching the build plate. It occurs when `zOffsetMm` is set too negative (`< -0.12 mm`)—squishing excess plastic laterally—or when the heated bed runs well above the polymer's glass transition ($T_g$), keeping bottom layers soft under the weight of upper layers. Raise Z-offset by `+0.02 mm` increments and keep bed temperature within recommended bounds.

## Z-Seam Blobs and Layer Start Artifacts
Every closed perimeter loop (`WALL-OUTER`) begins and ends at a seam vertex. Without tuned retraction and fast travel wipes, momentary nozzle pause during Z-hop creates small vertical ridges along the seam line. Aligning seams onto sharp rear corners or randomizing start points masks visual seams on cylindrical parts.

## Ringing / Ghosting Vibrations
Wavy ripples echoing after sharp `90°` corners indicate mechanical frame resonance excited by high jerk or acceleration. Stiffening X/Y belt tension, keeping `maxAccelMmS2 <= 1200 mm/s²`, and reducing outer wall speed (`WALL-OUTER` at `80%` of infill speed) eliminates visible ringing.

## Pillowing on Top Solid Layers
Bumpy, blistered top skins with tiny pinholes occur when sparse infill sits beneath too few solid top layers (`topBottomLayers < 3`) or insufficient part cooling causes bridged top lines to curl upward over empty infill cells. Increasing `topBottomLayers` to `4–5` and running `100%` PLA fan cooling guarantees smooth, flat top caps.

## Layer Shifting and Stepper Skips
Sudden horizontal offset between upper and lower halves of a print happens when the nozzle collides with curled warped corners (`warping`) or travels faster than stepper torque can sustain. Fixing corner warping and securing bed adhesion prevents nozzle-part collisions.
