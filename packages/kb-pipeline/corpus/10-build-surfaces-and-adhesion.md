---
doc_id: kb-10-build-surfaces
title: Build Plate Materials, PEI Adhesion & Bed Maintenance
category: calibration
tags: [pei, glass, build-plate, adhesion, isopropyl, thermal-expansion, petg-release]
---

# Build Plate Materials, PEI Adhesion & Bed Maintenance

## Textured PEI Spring Steel Sheets
Textured Polyetherimide (PEI) magnetic sheets are the Virtual Lab's default build surface (`220×220 mm`). Micro-textured polymer valleys mechanically interlock with molten PLA, PETG, ABS, and TPU when heated near $T_g$, then automatically release parts once the steel sheet cools below `38°C` due to differential thermal contraction.

## Cleaning and Surface Prep
Skin oils, dust, and silicone residue drastically degrade PEI adhesion even when bed temperature and Z-offset are properly tuned. Wipe the cool PEI plate with `90%+` isopropyl alcohol (IPA) before printing, or wash periodically with warm water and mild dish soap. Never use acetone on PEI sheets, as harsh solvents craze and embrittle the polyetherimide coating.

## PETG and TPU Over-Adhesion Precautions
Unlike ABS which tends to warp off cold plates, PETG and TPU form extremely strong chemical/mechanical bonds to smooth PEI or bare glass. On textured PEI, set `zOffsetMm` slightly higher (`+0.02 mm` vs PLA) and allow the bed to cool completely below `35°C` before flexing the magnetic steel plate to remove the finished part.

## Thermal Soak and Bed Flatness Uniformity
Aluminum heater beds (`4 mm` thick) exhibit an initial transient bow while ramping from `22°C` to `100°C`. Allowing a `2–3 minute` thermal soak before executing `G29` 5×5 probing ensures the bilinear height matrix captures steady-state thermal geometry rather than transient warm-up distortion.
