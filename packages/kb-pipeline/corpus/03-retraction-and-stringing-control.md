---
doc_id: kb-03-retraction-stringing
title: Retraction Mechanics, Pressure Control & Stringing Elimination
category: calibration
tags: [retraction, stringing, oozing, travel, bowden, direct-drive, dual-tower, temperature]
---

# Retraction Mechanics, Pressure Control & Stringing Elimination

## Why Filament Oozes During Non-Extruding Travels
During active extrusion (`G1`), molten filament inside the hotend melt zone is compressed like a viscous spring under `15–40 N` of drive force. When the toolhead stops extruding and performs a rapid `G0` travel move across an open air gap (for example, jumping `20–30 mm` between twin calibration towers), residual melt-zone pressure continues pushing molten polymer out of the `0.4 mm` nozzle orifice. As the nozzle glides across the gap, this leaked droplet stretches into a thin solid hair (**stringing / cobwebbing**).

## Retraction Distance and Retraction Speed
Retraction pulls filament backward (`G1 E-d F...`) immediately prior to a `G0` travel move, relieving melt-zone pressure and drawing the meniscus slightly up into the heatbreak before returning (`G1 E+d`) at the destination island.
- **Bowden Extruders (simulator default):** Typical retraction distance is `4.0–6.5 mm` at `40–55 mm/s` (`recommendedRetractionMm = 5.0 mm` for PLA, `5.5 mm` for PETG, `4.5 mm` for ABS). Distances below `2.5 mm` leave positive nozzle pressure during long travels.
- **Direct-Drive Extruders:** Shorter melt-to-gear path requires only `0.6–1.5 mm` retraction; excessive retraction (`> 6.5 mm`) pulls molten plastic up into the cold zone, risking heat-creep clogs.
- **TPU 95A Exception:** Flexible elastomers buckle under rapid high-distance pulls; cap TPU retraction around `1.5 mm` at `25 mm/s`.

## Thermal Influence on Melt Viscosity & Stringing
Polymer viscosity drops exponentially above recommended printing temperatures. Raising PLA from `200°C` to `225–230°C` or PETG above `250°C` lowers surface tension and viscosity enough that gravity drains filament from the nozzle even with moderate retraction. Lowering nozzle temperature in `5°C` steps toward the polymer's recommended sweet spot (`205°C` PLA, `240°C` PETG, `245°C` ABS) dramatically reduces oozing without compromising layer adhesion.

## Travel Speed and Wipe Synchronization
Fast `G0` travel speeds (`150–200 mm/s`) minimize the dwell duration spent crossing open air gaps, giving melted polymer less time to drool before the nozzle reaches the next perimeter. Slow travel moves (`< 80 mm/s`) amplify stringing wisps even when retraction distance is borderline adequate.

## Diagnosing and Fixing Dual-Tower Stringing (Lab 3)
When `stringing` triggers in the Print Diagnostics Feed (`stringingSeverity >= 0.45`):
1. Verify `retractionDistanceMm >= 4.0 mm` (for PLA/PETG/ABS Bowden profiles) and `retractionSpeedMmS >= 35 mm/s`.
2. Check whether `nozzleTempTarget` exceeds `recommendedNozzleTemp + 10°C`; reduce nozzle temperature back toward `200–210°C` for PLA or `235–240°C` for PETG.
3. Keep `travelSpeedMmS >= 140 mm/s` so inter-island jumps complete rapidly.
4. Confirm retraction is active on moves longer than `2.5 mm` in the emitted Marlin G-code (`G1 E...` prior to `;TYPE:TRAVEL` `G0`).
