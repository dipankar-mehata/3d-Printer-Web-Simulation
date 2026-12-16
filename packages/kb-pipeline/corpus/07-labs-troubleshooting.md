---
doc_id: kb-07-labs-troubleshooting
title: Guided Engineering Labs Curriculum & Troubleshooting Playbook
category: troubleshooting
tags: [lab-1, lab-2, lab-3, lab-4, lab-5, lab-6, diagnostics, report, safety, troubleshooting]
---

# Guided Engineering Labs Curriculum & Troubleshooting Playbook

## Lab 1 — First Layer Calibration & Bed Leveling
Lab 1 starts with tilted corner screws, disabled auto-leveling, and an intentionally high `zOffsetMm = +0.28 mm`. To pass deterministically:
1. Open the Machine tab and trigger **Home (G28)**.
2. Either enable and execute **Probe (G29)** or level all four corner screws and click **Confirm 4-Corner Paper Test**.
3. Microstep **Z-Offset** down into the valid window (`-0.08 mm` to `+0.05 mm`).
4. Slice and complete the calibration cube print with zero `bed_adhesion` faults.

## Lab 2 — Thermal Profiles & Polymer Tuning
Lab 2 initializes ABS (`Tg = 105°C`) with an under-heated bed (`50°C`) and `100%` part fan cooling, triggering deterministic corner warping. To pass:
1. Keep or select an engineering polymer (`ABS` or `PETG`).
2. Raise `bedTempC >= Tg - 10°C` (`>= 95°C` for ABS, `>= 70°C` for PETG) and lower `fanPercent <= 25%` (for ABS) or `<= 50%` (for PETG).
3. Slice and complete the print with zero `warping` faults.

## Lab 3 — Retraction & Stringing Elimination
Lab 3 loads the Dual-Tower Retraction Test with hot PLA (`225°C`) and minimal retraction (`0.6 mm` at `20 mm/s`). To pass:
1. Tune `retractionDistanceMm >= 4.0 mm` and `retractionSpeedMmS >= 35 mm/s`.
2. Lower `nozzleTempC` to `<= 215°C` (`205°C` optimal for PLA).
3. Slice and complete the dual-tower print with zero `stringing` faults (`stringingSeverity < 0.15`).

## Lab 4 — Overhangs & Organic Tree Supports
Lab 4 loads the Overhang Bridge & Angle Test (`45°/60°` wings and `90°` cantilever bridge) with supports disabled. To pass:
1. Inspect red overhang faces in the 3D viewport (`overhangThresholdDeg` slider).
2. Enable **Organic Tree Supports** (`supportsEnabled = true`, branch lean angle `<= 45°`).
3. Slice to stream progressive tree branch growth and complete the print with zero `overhang_sag` faults.

## Lab 5 — Infill Geometry, Strength & Material Efficiency
Lab 5 loads the Mini Tug Hull Benchmark with heavy `50%` Grid infill. To pass:
1. Switch infill pattern to **Gyroid** and tune `infillDensityPercent` between `15%` and `25%`.
2. Slice and verify estimated filament mass stays within budget (`<= 8.5 g` for the mini hull) and volumetric flow $Q$ stays safely under the polymer limit.

## Lab 6 — G-Code Inspection & Failure Root-Cause Diagnosis
Lab 6 presents a multi-faulted PETG scenario (`bedTempC = 45°C`, `zOffsetMm = +0.26 mm`, `retractionDistanceMm = 0.5 mm`, `supportsEnabled = false`). To pass:
1. Run or inspect the pre-faulted scenario and read the active alerts in the Print Diagnostics Feed.
2. Consult the AI Lab Assistant for KB-grounded root-cause recommendations.
3. Correct all parameters (`bedTempC >= 70°C`, `zOffsetMm` within `[-0.08, +0.05]`, `retractionDistanceMm >= 4.0`, `supportsEnabled = true` if overhang `> 8%`, `fanPercent <= 50%`), complete a clean slice/print, and export the `.json` diagnostic report.

## Virtual Lab Safety & Scope Policy
Never touch an active hotend (`190–265°C`) or heated bed (`50–115°C`) during printing or cooldown until temperatures drop below `40°C`. Always print ABS and high-temp polymers with proper fume extraction. The AI Lab Assistant is strictly scoped to FDM 3D printing theory, G-code analysis, polymer properties, slicer configuration, and live Virtual Lab telemetry; off-topic requests and prompt-injection attempts are automatically rejected.
