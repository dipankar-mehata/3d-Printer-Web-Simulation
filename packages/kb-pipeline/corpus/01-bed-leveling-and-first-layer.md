---
doc_id: kb-01-bed-leveling
title: First Layer Calibration, Bed Leveling & Adhesion Physics
category: calibration
tags: [g28, g29, z-offset, bed-leveling, bltouch, adhesion, spaghetti, brim, skirt, raft]
---

# First Layer Calibration, Bed Leveling & Adhesion Physics

## Homing Sequence (G28) and Coordinate Reference
Homing establishes the machine's mechanical zero reference `(X=0, Y=0, Z=0)` prior to any toolpath execution. During `G28`, each stepper axis moves toward its limit switch until triggered, backs off by a short safety bounce distance (`~5 mm`), and re-approaches slowly for micron-level repeatability. When an axis triggers its physical microswitch or optical sensor, the corresponding endstop LED flashes green. Skipping `G28` after manual carriage movement leaves the firmware with stale positional coordinates, causing out-of-bounds collisions or mid-air extrusion.

## Manual 4-Corner Screw Calibration
Manual tramming aligns the physical build plate plane parallel to the X-Y gantry plane using four spring-loaded leveling thumb-wheels located beneath the heated bed corners (`frontLeft`, `frontRight`, `backLeft`, `backRight`). Using a standard 0.10 mm feeler gauge or sheet of copy paper at each corner above the leveling screw, adjust each wheel until slight drag is felt against the brass nozzle tip while heated to printing temperature. Thermal expansion shifts bed flatness by `0.03–0.08 mm` between ambient room temperature (`22°C`) and `60–100°C`, so final tramming must always be performed at operating bed temperature.

## Automatic Bed Leveling (G29) and Bilinear Mesh Compensation
Even a well-trammed aluminum build plate exhibits subtle thermal bowing (`0.04–0.15 mm`). Executing `G29` deploys the inductive or BLTouch probe across a 5×5 coordinate grid (`25` sample points spanning `X=20..200 mm`, `Y=20..200 mm`). The firmware constructs a bilinear height matrix $Z_{\text{mesh}}(x, y)$ and continuously interpolates Z-leadscrew micro-adjustments during X-Y travel:
$$Z_{\text{comp}}(x,y) = (1-u)(1-v)z_{00} + u(1-v)z_{10} + (1-u)vz_{01} + uvz_{11}$$
If `autoBedLevelingEnabled` is turned off or `G29` is omitted from start G-code while corner tilt exceeds `0.15 mm`, one side of the part will experience nozzle grinding while the opposite corner suffers poor bed adhesion.

## Z-Offset Microstepping and Squish Mechanics
Z-offset (`machine.zOffsetMm`) defines the vertical distance separating the BLTouch trigger point (or Z endstop) from the actual brass nozzle orifice. Optimal first-layer squish compresses a cylindrical `0.40 mm` filament extrudate into a flat-topped oval cross-section (`~0.20 mm` height, `~0.44 mm` line width), maximizing real contact area against the PEI sheet.
- **Too High (`zOffsetMm > +0.15 mm`):** Filament is laid down nearly round with minimal normal pressure, producing gaps between adjacent extrusion lines, weak corner anchoring, and eventual part detachment (**spaghetti defect**).
- **Optimal (`zOffsetMm` within `[-0.08, +0.05] mm`):** Extrusion tracks fuse seamlessly without ridging, producing a smooth uniform bottom skin.
- **Too Low (`zOffsetMm < -0.15 mm`):** Excess backpressure inside the hotend causes brass nozzle scraping, elephant's foot flare, and extruder stepper skipping.

## Prime Line Extrusion and Adhesion Aids (Skirt, Brim, Raft)
Before entering Layer 0 contours, a two-pass prime strip along the front-left margin (`X=10 mm, Y=20..190 mm`) purges degraded filament from the melt zone and pressurizes the nozzle chamber.
- **Skirt:** A detached perimeter loop (`4 mm` outward) that stabilizes hotend pressure without touching the part. Ideal for large flat footprints.
- **Brim:** Concentric outward perimeter loops (`3–10 mm` wide) fused directly to the part's bottom perimeter. Strongly recommended when contact area is small (`< 120 mm²`) or when printing high-shrinkage polymers (ABS/PETG) to resist peel torque.
- **Raft:** Two sacrificial interface layers beneath the model. Useful on severely warped build plates, though it leaves a textured bottom surface.

## Diagnosing Bed Detachment and Spaghetti Failure
When a part loses adhesion mid-print, subsequent layers extrude into open air around the moving nozzle, forming tangled filament loops (**spaghetti**). Common root causes in telemetry include:
1. Positive Z-offset exceeding `+0.16 mm` (`adhesionRisk >= 0.65`).
2. Heated bed temperature set more than `15°C` below the polymer minimum (`bedTempTarget < minBedTemp - 15`).
3. Skipping both manual 4-corner leveling and `G29` probing on a tilted bed (`bedTiltNorm > 0.15 mm`).
4. Small footprint geometry (`contactAreaMm2 < 120 mm²`) printed without a `brim` or `raft`.
To recover cleanly: run `G28`, enable `G29` or perform 4-corner tramming, lower `zOffsetMm` in `0.01 mm` increments until close to `0.00 mm`, verify bed temperature matches the polymer datasheet, and enable a `5 mm` brim if contact area is narrow.
