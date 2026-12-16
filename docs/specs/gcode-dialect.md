# Supported G-Code Dialect Specification (Marlin / Klipper Subset)

All sliced output emitted by `crates/slicer-wasm` and parsed by `sim.worker.ts` conforms to this Marlin-compatible G-code dialect.

## Motion & Coordinate Commands
- `G0 X.. Y.. Z.. F..` — Rapid non-extruding travel move.
- `G1 X.. Y.. Z.. E.. F..` — Linear interpolated print or retraction move.
- `G28 [X] [Y] [Z]` — Home axes with 2-stage endstop bounce.
- `G29` — Run 5×5 automatic bed-leveling mesh probe (populates bilinear Z-compensation matrix).
- `G90` / `G91` — Absolute / Relative XYZ positioning.
- `M82` / `M83` — Absolute / Relative extruder (`E`) positioning.
- `G92 E0` — Reset extruder coordinate counter.

## Thermal & Cooling Commands
- `M104 S<temp>` — Set nozzle temperature without waiting.
- `M109 S<temp>` — Set nozzle temperature and wait until thermal ODE reaches within ±1.5 °C.
- `M140 S<temp>` — Set heated bed temperature without waiting.
- `M190 S<temp>` — Set heated bed temperature and wait until within ±1.0 °C.
- `M106 S<0..255>` — Set part cooling fan PWM duty cycle.
- `M107` — Turn part cooling fan off (`S0`).

## Metadata Comments
- `;LAYER:<n>` — Zero-based layer transition marker.
- `;TYPE:WALL-OUTER` | `;TYPE:WALL-INNER` | `;TYPE:INFILL` | `;TYPE:SUPPORT` | `;TYPE:SKIRT` | `;TYPE:BRIM` | `;TYPE:PRIME` | `;TYPE:TRAVEL`
- `;TIME:<seconds>` — Estimated print duration.
- `;FILAMENT_MM:<mm>` — Estimated filament consumption.
