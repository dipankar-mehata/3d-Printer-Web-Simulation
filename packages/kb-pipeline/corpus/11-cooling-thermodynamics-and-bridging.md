---
doc_id: kb-11-cooling-bridging
title: Part Cooling Thermodynamics, Bridging & Minimum Layer Time
category: slicing
tags: [cooling, fan, bridging, minimum-layer-time, curling, overhang-cooling, thermodynamics]
---

# Part Cooling Thermodynamics, Bridging & Minimum Layer Time

## Convective Heat Transfer During Bead Solidification
Immediately after exiting the `205–250°C` brass orifice, extruded polymer beads sit above their melting threshold and deform easily under gravity or surface tension. The blower `CoolingFan` (`0–4800 RPM`) directs high-velocity ambient air directly across the fresh bead below the nozzle tip, accelerating convective solidification so overhangs freeze before sagging and subsequent layers do not squash soft lower walls.

## Bridging Across Unsupported Horizontal Spans
When printing horizontal spans (`90°` overhangs) directly between two vertical pillars without tree supports underneath, the extruder pulls taut molten strands across empty air. Successful bridging requires:
1. Moderate bridge speed (`25–40 mm/s`) to stretch the molten thread slightly in tension without snapping.
2. High cooling fan (`100%` for PLA) so the bridged span solidifies within milliseconds of leaving the nozzle.
3. Short span lengths (`<= 25 mm`); wider horizontal roofs (`> 25 mm`) or angled overhangs beyond `theta_crit` benefit substantially from **Organic Tree Supports**.

## Minimum Layer Time & Small Tower Melts
Small cross-section features—such as the tip of a cone, smokestack, or thin retraction tower—complete each layer in under `2 seconds`. Without sufficient cooling dwell between layers, residual heat accumulates until the tip turns into a mushy, leaning blob. Slowing outer perimeters on narrow layers or increasing fan speed preserves crisp vertical spire geometry.

## Balancing Interlayer Weld Strength vs Crisp Detail
Strong Z-axis interlayer fusion requires the new molten extrudate to briefly re-melt the surface chains of the layer directly beneath it (`T_interface > Tg`). Running `100%` fan cooling on engineering polymers like ABS or high-strength PETG quenches the interface too rapidly, causing brittle Z-axis delamination. Reserve `100%` cooling for PLA overhangs/bridges while keeping ABS at `0–15%` and PETG at `30–45%`.
