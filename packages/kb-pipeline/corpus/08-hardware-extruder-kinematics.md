---
doc_id: kb-08-kinematics-extruder
title: Stepper Kinematics, Trapezoidal Lookahead & Extruder Physics
category: calibration
tags: [kinematics, acceleration, jerk, lookahead, stepper, volumetric-flow, bowden, direct-drive]
---

# Stepper Kinematics, Trapezoidal Lookahead & Extruder Physics

## Cartesian X-Y-Z Motion Architecture
A standard Cartesian FDM printer decouples motion across three orthogonal stepper-driven axes: the X-carriage slides horizontally along the Z-gantry rail carrying the hotend assembly, the heated bed translates along Y-axis linear bearings, and dual trapezoidal Z-leadscrews elevate the X-gantry beam vertically layer by layer. Because the build plate holds the printed part, high Y-axis mass requires bounded acceleration (`1000–1500 mm/s²`) to prevent ringing artifacts on tall prints.

## Trapezoidal Acceleration and Jerk Lookahead
Stepper motors cannot jump instantaneously from `0 mm/s` to `100 mm/s` without losing magnetic step synchronization. The firmware motion planner computes a trapezoidal velocity profile for every G0/G1 segment:
1. **Acceleration Ramp:** Speed increases linearly at $a_{\max}$ (`1200 mm/s²`) from entry junction jerk (`maxJerkMmS = 8 mm/s`) toward target feedrate $v_{\text{target}}$.
2. **Cruise Phase:** Constant velocity motion whenever segment length exceeds combined acceleration and deceleration distances.
3. **Deceleration Ramp:** Velocity ramps down smoothly before sharp corners so stopping distance $d_{\text{stop}} = \frac{v^2}{2a_{\max}}$ never overshoots target coordinates.
On very short curved segments (`< 1 mm`), lookahead junctions blend entry/exit speeds to preserve smooth surface finish.

## Filament Volumetric Conservation
Extruder step commands (`E` in `mm` of `1.75 mm` raw filament) enforce exact volume conservation between raw filament feed and deposited rectangular-oval road geometry:
$$\Delta E = \frac{L \cdot w \cdot h}{\pi (d_{\text{fil}} / 2)^2}$$
For a `1.75 mm` filament (`cross-section = 2.405 mm²`), a `10 mm` line at `0.44 mm` width and `0.20 mm` height requires $\Delta E = \frac{0.88}{2.405} = 0.3659\text{ mm}$ of filament advance. Adjusting `lineWidthMm` or `layerHeightMm` scales `E` proportionally inside `gcode_emitter.rs`.

## Hotend Melt Zone Backpressure & Nozzle Orifice Sizing
Standard `0.40 mm` brass nozzles strike an optimal balance between fine XY corner detail and volumetric throughput (`12–15 mm³/s`). Swapping to smaller `0.25 mm` nozzles improves sharp text resolution but quadruples hydraulic pressure drop ($\Delta P \propto r^{-4}$), requiring slower print speeds (`25–35 mm/s`). Larger `0.60 mm` nozzles boost volumetric flow above `22 mm³/s` for thick structural parts with fewer perimeters.

## Spool Friction & Filament Tangling Prevention
Smooth filament feed requires low rotational drag on the top-mounted `SpoolHolder`. Never let the free end of a filament spool snap loose during unloading, as cross-wound loops can bind tightly mid-print and starve the extruder.
