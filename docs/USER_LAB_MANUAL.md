# 3D Printing Virtual Lab — Student Engineering Manual

Welcome to the **100% Client-Side, Local-First FDM 3D Printing Virtual Lab**. All geometry repair, Z-plane slicing, organic tree support growth, 120 Hz kinematics, thermal ODE simulation, and guardrailed AI tutoring run directly in your browser.

---

## Lab 1 — First Layer Calibration & Bed Leveling

- **Learning Objective:** Establish a repeatable machine zero (`G28`), calibrate bed tramming via manual 4-corner adjustment or `G29` 5×5 mesh probing, tune Z-offset squish, and eliminate first-layer detachment (**spaghetti**).
- **Initial Fault State:** Tilted bed corner screws, disabled auto-leveling, and high `zOffsetMm = +0.28 mm`.
- **Procedure:**
  1. Select **Lab 1: First Layer & Bed Leveling** from the Top Command Bar.
  2. Open the **Machine** tab in the left drawer and click **Home (G28)**; observe the X, Y, Z endstop LEDs flash green.
  3. Either enable **Auto Bed Leveling (G29)** and click **Probe (G29)** (inspecting the 5×5 bed mesh heatmap), OR zero all four corner screws and click **Confirm 4-Corner Paper Test**.
  4. Microstep **Z-Offset** (`-0.05` / `-0.01 mm`) into the optimal window `[-0.08, +0.05] mm`.
  5. Click **Slice & Prepare Print**, then press **Print**.
- **Pass Criteria (`4/4 PASS`):** `G28` homed, bed leveled, Z-offset in range, and print progresses cleanly with zero `bed_adhesion` faults.

---

## Lab 2 — Thermal Profiles & Polymer Tuning

- **Learning Objective:** Understand glass-transition temperature ($T_g$) contraction physics and eliminate corner warping on engineering thermoplastics (**ABS** $T_g=105^\circ\text{C}$, **PETG** $T_g=80^\circ\text{C}$).
- **Initial Fault State:** ABS selected with `bedTempC = 50°C` and `fanPercent = 100%`.
- **Procedure:**
  1. Select **Lab 2: Thermal Profiles & Warping**.
  2. In the **Slicer** tab, inspect the active polymer's $T_g$ readout (`105°C` for ABS or `80°C` for PETG).
  3. Raise **Heated Bed Temperature** to at least `Tg - 10°C` (`>= 95°C` for ABS; `>= 70°C` for PETG).
  4. Lower **Part Cooling Fan** to `<= 25%` for ABS (`<= 50%` for PETG).
  5. Slice and run the print at `25x–100x`; confirm thermal curves on `uPlot` stabilize and zero `warping` alerts fire.
- **Pass Criteria (`3/3 PASS`):** Engineering polymer selected, thermal envelope within $T_g$ bounds, zero corner warping.

---

## Lab 3 — Retraction & Stringing Elimination

- **Learning Objective:** Eliminate molten oozing across `G0` travel moves by balancing retraction distance, retraction speed, and melt viscosity (nozzle temperature).
- **Initial Fault State:** Dual-Tower Retraction Test loaded with hot PLA (`225°C`) and insufficient retraction (`0.6 mm` at `20 mm/s`).
- **Procedure:**
  1. Select **Lab 3: Retraction & Stringing**.
  2. Increase **Retraction Distance** to `>= 4.0 mm` (`5.0 mm` recommended) and **Retraction Speed** to `>= 35 mm/s`.
  3. Reduce **Nozzle Temperature** to `<= 215°C` (`205°C` recommended for PLA).
  4. Slice and execute the dual-tower print; inspect travel moves (`Travel` visibility toggle) and confirm stringing severity remains `< 0.15`.
- **Pass Criteria (`3/3 PASS`):** Dual-tower test loaded, retraction & nozzle temp tuned, zero `stringing` faults.

---

## Lab 4 — Overhangs & Organic Tree Supports

- **Learning Objective:** Analyze critical overhang angle $\theta_{\text{crit}}$ using real-time GPU overhang highlighting and generate Vanek/Rahm organic tree supports.
- **Initial Fault State:** Overhang Bridge & Angle Test (`45°/60°` wings and `90°` cantilever) with supports disabled.
- **Procedure:**
  1. Select **Lab 4: Overhangs & Tree Supports**.
  2. Open the **Model** tab and sweep the **Critical Overhang Threshold ($\theta_{\text{crit}}$)** slider to observe red overhang shading update live via `three-mesh-bvh` + TSL shader.
  3. Open the **Slicer** tab and enable **Organic Tree Supports** (keeping **Max Branch Lean Angle** `<= 45°`).
  4. Click **Slice & Prepare Print** and watch the hollow green branching support trees grow live as 10-layer batches stream from Rust/WASM!
- **Pass Criteria (`3/3 PASS`):** Overhangs inspected, tree supports enabled (`<= 45°` lean), `;TYPE:SUPPORT` toolpaths sliced cleanly with zero `overhang_sag` faults.

---

## Lab 5 — Infill Geometry, Strength & Material Efficiency

- **Learning Objective:** Balance part strength, filament mass, print duration, and volumetric flow $Q = w \cdot h \cdot v$ by comparing **Grid** vs **Gyroid** TPMS infill.
- **Initial Fault State:** Mini Tug Hull Benchmark configured with heavy `50%` Grid infill.
- **Procedure:**
  1. Select **Lab 5: Infill Strength & Efficiency**.
  2. Switch **Infill Pattern** to **Gyroid** and adjust **Infill Density** between `15%` and `25%`.
  3. Slice the model and verify estimated filament mass stays `<= 8.5 g` and volumetric flow stays below the polymer's `maxVolumetricFlowMm3S` limit.
- **Pass Criteria (`3/3 PASS`):** Gyroid `15–25%`, filament mass `<= 8.5 g`, volumetric flow within melt limit.

---

## Lab 6 — G-Code Inspection & Failure Root-Cause Diagnosis

- **Learning Objective:** Diagnose a compound multi-faulted engineering scenario using telemetry charts, the Print Diagnostics Feed, and the guardrailed AI Lab Assistant, remediate all parameters, and export a verified audit report.
- **Initial Fault State:** Multi-faulted PETG setup (`bedTempC = 45°C`, `zOffsetMm = +0.26 mm`, `retractionDistanceMm = 0.5 mm`, `supportsEnabled = false`).
- **Procedure:**
  1. Select **Lab 6: Fault Root-Cause Diagnosis**.
  2. Open **AI Lab Tutor**, review the read-only `<lab_telemetry>` pills, and ask the assistant to diagnose the active configuration with KB citations.
  3. Apply the remediated PETG settings (`bedTempC >= 70°C`, `fanPercent <= 50%`, `zOffsetMm` within `[-0.08, +0.05] mm`, `retractionDistanceMm >= 4.0 mm`, `supportsEnabled = true` for overhanging parts) and slice cleanly.
  4. Click **`.json`** in the Top Command Bar export menu to export your diagnostic report.
- **Pass Criteria (`3/3 PASS`):** AI consulted with verified citations, all fault parameters remediated and sliced with zero active faults, diagnostic `.json` exported.
