# Binary Command Ring Buffer & SAB Telemetry Layout

## 1. Compiled G-Code Command Buffer (`packages/protocol`)

`sim.worker.ts` compiles parsed G-code into parallel struct-of-arrays (SoA) typed buffers for cache-friendly execution without GC pressure:
- `opcodes: Uint8Array` (`1` byte/cmd)
- `payloads: Float32Array` (`CMD_STRIDE = 9` floats/cmd):
  - `[0]` `X` (mm)
  - `[1]` `Y` (mm)
  - `[2]` `Z` (mm)
  - `[3]` `E` (mm filament delta or absolute)
  - `[4]` `F` (mm/min feedrate)
  - `[5]` `Temp` (target degC)
  - `[6]` `Fan` (0.0 – 1.0 duty cycle)
  - `[7]` `FeatureType` (`FeatureTypeCode` enum)
  - `[8]` `LayerIdx` (integer index encoded as exact float)

### Opcodes
- `0x00` `NOP`
- `0x01` `MOVE_RAPID` (`G0`)
- `0x02` `MOVE_EXTRUSION` (`G1`)
- `0x03` `HOME` (`G28`)
- `0x04` `AUTO_BED_LEVEL` (`G29`)
- `0x05` `SET_POSITIONING` (`G90`/`G91` encoded in `X`: `0=abs`, `1=rel`)
- `0x06` `SET_EXTRUDER_MODE` (`M82`/`M83` encoded in `E`: `0=abs`, `1=rel`)
- `0x07` `SET_NOZZLE_TEMP` (`M104`/`M109`, `F > 0` indicates wait)
- `0x08` `SET_BED_TEMP` (`M140`/`M190`, `F > 0` indicates wait)
- `0x09` `SET_FAN_SPEED` (`M106`/`M107`)
- `0x0A` `SET_LAYER` (`;LAYER:<n>`)
- `0x0B` `SET_FEATURE_TYPE` (`;TYPE:<tag>`)
- `0x0C` `COOLDOWN_END` (`M84` / end-of-print)

## 2. `SharedArrayBuffer` Live Telemetry & Bead Ring Layout

- **Header (`Int32Array`, 16 slots = 64 bytes):**
  - `[0]` `sequence` (monotonically incremented per frame via `Atomics.store`)
  - `[1]` `lifecycleState` (`SimLifecycleState`)
  - `[2]` `currentLayer`
  - `[3]` `totalLayers`
  - `[4]` `activeFaultMask` (bitmask of active defects)
  - `[5]` `beadWriteHead` (total deposited bead count written into ring)
  - `[6]` `beadRingCapacity` (ring capacity in bead records)
  - `[7]` `endstopFlags` (bit0=X, bit1=Y, bit2=Z, bit3=BLTouch deployed)
  - `[8]` `bedMeshReady` (`0` or `1`)
  - `[9]` `commandCursor`
- **Kinematic & Thermal Telemetry (`Float32Array`, 32 slots = 128 bytes at byte offset 64):**
  - `[0..2]` `nozzleX`, `nozzleY`, `nozzleZ` (mm)
  - `[3]` `ePos` (mm)
  - `[4]` `feedrateMmS` (mm/s)
  - `[5]` `volumetricFlowMm3S` ($Q = w \cdot h \cdot v$, $\text{mm}^3/\text{s}$)
  - `[6..7]` `nozzleTempActual`, `nozzleTempTarget` (°C)
  - `[8..9]` `bedTempActual`, `bedTempTarget` (°C)
  - `[10]` `fanRpm`
  - `[11]` `fanPercent` (0..100)
  - `[12]` `simTimeSec`
  - `[13]` `estimatedRemainingSec`
  - `[14]` `filamentUsedMm`
  - `[15]` `filamentUsedGrams`
  - `[16..19]` `warpSeverity`, `stringingSeverity`, `sagSeverity`, `adhesionRisk` (0..1)
  - `[20]` `zOffsetMm`
  - `[21]` `bedTiltNorm`
- **Bed Mesh (`Float32Array`, 25 slots = 100 bytes at byte offset 192):** 5×5 `G29` Z-probe height offsets (mm).
- **Bead Ring (`Float32Array`, `beadRingCapacity * 10` floats starting at byte offset 320):**
  - `[0..2]` `x0, y0, z0` (start mm)
  - `[3..5]` `x1, y1, z1` (end mm)
  - `[6]` `widthMm`
  - `[7]` `heightMm`
  - `[8]` `featureType` (`FeatureTypeCode`)
  - `[9]` `defectCodeAndSeverity` (packed layer/defect metric)
