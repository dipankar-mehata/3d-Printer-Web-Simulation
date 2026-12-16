---
doc_id: kb-02-polymer-thermal
title: Polymer Datasheets, Glass Transition (Tg) & Thermal Warping
category: polymer
tags: [pla, petg, abs, tpu, tg, glass-transition, warping, curling, thermal, fan, ode]
---

# Polymer Datasheets, Glass Transition (Tg) & Thermal Warping

## Polymer Glass-Transition Physics and Thermal Contraction
Thermoplastics solidify from a molten state (`190–265°C`) down toward build chamber temperature. As newly deposited upper layers cool and contract horizontally, they exert tensile shear stress across the cooler bottom layers anchored to the build plate. Whenever the bed temperature sits significantly below the polymer's **glass-transition temperature ($T_g$)**, the bottom layer turns rigid and brittle while upper layers shrink, lifting corners upward off the bed (**corner warping / curling**). Maintaining the heated bed near $T_g$ keeps the first few layers slightly compliant, relaxing internal contraction stresses without detaching from the PEI surface.

## PLA (Polylactic Acid) Datasheet
- **Glass Transition ($T_g$):** `60°C`
- **Nozzle Temperature:** `190–225°C` (recommended `205°C`)
- **Bed Temperature:** `45–70°C` (recommended `60°C`)
- **Part Cooling Fan:** `100%` after Layer 2 (`0%` on Layer 0 for maximum bed grip)
- **Coefficient of Thermal Expansion:** `6.8 × 10⁻⁵ /°C`
- **Max Volumetric Flow (0.4 mm brass):** `15 mm³/s`
- **Characteristics:** Low shrinkage, minimal warping, high stiffness, low odor, ideal for overhangs and fine dimensional calibration cubes. Softens quickly above `55°C` in hot environments.

## PETG (Polyethylene Terephthalate Glycol) Datasheet
- **Glass Transition ($T_g$):** `80°C`
- **Nozzle Temperature:** `225–255°C` (recommended `240°C`)
- **Bed Temperature:** `70–90°C` (recommended `80°C`)
- **Part Cooling Fan:** `30–50%` (recommended `40%`; excessive `100%` cooling weakens interlayer weld strength)
- **Coefficient of Thermal Expansion:** `6.0 × 10⁻⁵ /°C`
- **Max Volumetric Flow:** `12 mm³/s`
- **Characteristics:** Tough, ductile, chemical-resistant, prone to nozzle oozing/stringing if nozzle temperature is above `245°C` or retraction is under-tuned. Needs slightly less squish (`+0.02 mm` Z-offset) than PLA on textured PEI to avoid over-bonding.

## ABS (Acrylonitrile Butadiene Styrene) Datasheet
- **Glass Transition ($T_g$):** `105°C`
- **Nozzle Temperature:** `230–265°C` (recommended `245°C`)
- **Bed Temperature:** `90–115°C` (recommended `100°C`)
- **Part Cooling Fan:** `0–20%` (recommended `15%`; high fan cooling triggers severe delamination and corner curl)
- **Coefficient of Thermal Expansion:** `9.0 × 10⁻⁵ /°C`
- **Max Volumetric Flow:** `13 mm³/s`
- **Safety & Ventilation Note:** ABS emits styrene VOCs and ultrafine particles during extrusion; always print in a ventilated enclosure and avoid `100%` part fan blasts on bottom layers.

## TPU 95A (Thermoplastic Polyurethane) Datasheet
- **Glass Transition ($T_g$):** `-20°C`
- **Nozzle Temperature:** `210–240°C` (recommended `225°C`)
- **Bed Temperature:** `35–65°C` (recommended `50°C`)
- **Part Cooling Fan:** `50–70%` (recommended `60%`)
- **Max Volumetric Flow:** `4.5 mm³/s` (print slowly at `20–35 mm/s` to avoid filament buckling in the extruder)
- **Retraction:** Keep short (`1.0–2.0 mm` at `25 mm/s`) because elastomeric filament compresses inside Bowden tubes.

## Lumped-Capacitance Thermal ODE & Cooling Curve
In the simulator, both the hotend cartridge (`40 W` heater, fast time constant $\tau_{\text{heat}} \approx 11\text{ s}$) and aluminum heated bed (`180 W` heater, higher thermal capacitance $\tau_{\text{heat}} \approx 22\text{ s}$) obey a first-order thermal RC differential equation balancing heater input against convective heat loss to `22°C` ambient air. Wait commands (`M109` and `M190`) pause motion until actual temperatures settle within `±1.5°C` (nozzle) and `±1.0°C` (bed). After the final layer (`M84`), natural cooling decays exponentially toward ambient so parts release cleanly once bed temperature falls below `38°C`.

## Mitigating Corner Warping Faults
If telemetry triggers `warping` (`warpSeverity >= 0.45`):
1. Check `bedTempTarget` against the active polymer's $T_g$: ensure bed temperature is at least `Tg - 10°C` (`>= 95°C` for ABS, `>= 70°C` for PETG, `>= 55°C` for PLA).
2. Reduce `fanPercent` to `0–20%` for ABS or `30–40%` for PETG, especially on the first 4 layers.
3. Add a `5–8 mm` **Brim** to increase corner edge hold-down area against contraction curl.
