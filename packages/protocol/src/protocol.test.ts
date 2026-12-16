import { describe, expect, it } from 'vitest';
import {
  allocateCommandBuffer,
  CommandOpcode,
  computeSabByteLength,
  createSabViews,
  decodeFaultMask,
  FaultMask,
  FeatureTypeCode,
  HeaderSlot,
  packBeadSegment,
  POLYMER_PROFILES,
  readCommand,
  readSnapshotFromArrays,
  SimLifecycleState,
  TelemetrySlot,
  unpackBeadSegment,
  writeCommand,
} from './index.js';

describe('@lab/protocol', () => {
  it('packs and unpacks binary G-code command ring records losslessly', () => {
    const { opcodes, payloads } = allocateCommandBuffer(4);
    writeCommand(opcodes, payloads, 0, {
      opcode: CommandOpcode.MOVE_EXTRUSION,
      x: 110.25,
      y: 95.5,
      z: 0.4,
      e: 2.345,
      f: 3600,
      temp: 205,
      fan: 0.8,
      featureType: FeatureTypeCode.WALL_OUTER,
      layerIdx: 1,
    });

    const cmd = readCommand(opcodes, payloads, 0);
    expect(cmd.opcode).toBe(CommandOpcode.MOVE_EXTRUSION);
    expect(cmd.x).toBeCloseTo(110.25, 4);
    expect(cmd.y).toBeCloseTo(95.5, 4);
    expect(cmd.z).toBeCloseTo(0.4, 4);
    expect(cmd.e).toBeCloseTo(2.345, 4);
    expect(cmd.f).toBeCloseTo(3600, 4);
    expect(cmd.temp).toBeCloseTo(205, 4);
    expect(cmd.fan).toBeCloseTo(0.8, 4);
    expect(cmd.featureType).toBe(FeatureTypeCode.WALL_OUTER);
    expect(cmd.layerIdx).toBe(1);
  });

  it('reads and writes SharedArrayBuffer telemetry and bead ring layout', () => {
    const capacity = 64;
    const sab = new SharedArrayBuffer(computeSabByteLength(capacity));
    const views = createSabViews(sab, capacity);

    Atomics.store(views.header, HeaderSlot.SEQUENCE, 42);
    Atomics.store(views.header, HeaderSlot.LIFECYCLE, SimLifecycleState.PRINTING);
    Atomics.store(views.header, HeaderSlot.CURRENT_LAYER, 12);
    Atomics.store(views.header, HeaderSlot.TOTAL_LAYERS, 80);
    Atomics.store(
      views.header,
      HeaderSlot.FAULT_MASK,
      FaultMask.WARPING | FaultMask.STRINGING,
    );
    Atomics.store(views.header, HeaderSlot.BEAD_WRITE_HEAD, 1);

    views.telemetry[TelemetrySlot.NOZZLE_X] = 123.5;
    views.telemetry[TelemetrySlot.NOZZLE_TEMP_ACTUAL] = 204.8;
    views.telemetry[TelemetrySlot.VOLUMETRIC_FLOW_MM3_S] = 5.28;

    packBeadSegment(views.beadRing, 0, {
      x0: 10,
      y0: 20,
      z0: 0.2,
      x1: 30,
      y1: 20,
      z1: 0.2,
      widthMm: 0.44,
      heightMm: 0.2,
      featureType: FeatureTypeCode.INFILL,
      layerIdx: 5,
      defectMetric: 0.25,
    });

    const snap = readSnapshotFromArrays(views.header, views.telemetry, true);
    expect(snap.sequence).toBe(42);
    expect(snap.lifecycleState).toBe(SimLifecycleState.PRINTING);
    expect(snap.currentLayer).toBe(12);
    expect(snap.totalLayers).toBe(80);
    expect(snap.nozzleX).toBeCloseTo(123.5, 4);
    expect(snap.nozzleTempActual).toBeCloseTo(204.8, 3);
    expect(snap.volumetricFlowMm3S).toBeCloseTo(5.28, 4);
    expect(decodeFaultMask(snap.faultMask)).toEqual(['warping', 'stringing']);

    const bead = unpackBeadSegment(views.beadRing, 0);
    expect(bead.x0).toBeCloseTo(10, 4);
    expect(bead.x1).toBeCloseTo(30, 4);
    expect(bead.featureType).toBe(FeatureTypeCode.INFILL);
    expect(bead.layerIdx).toBe(5);
    expect(bead.defectMetric).toBeCloseTo(0.25, 2);
  });

  it('exposes calibrated polymer glass-transition temperatures and overheat limits', () => {
    expect(POLYMER_PROFILES.PLA.tgCelsius).toBe(60);
    expect(POLYMER_PROFILES.PLA.overheatNozzleTemp).toBe(230);
    expect(POLYMER_PROFILES.PETG.tgCelsius).toBe(80);
    expect(POLYMER_PROFILES.PETG.overheatNozzleTemp).toBe(260);
    expect(POLYMER_PROFILES.ABS.tgCelsius).toBe(105);
    expect(POLYMER_PROFILES.ABS.overheatBedTemp).toBe(120);
  });
});
