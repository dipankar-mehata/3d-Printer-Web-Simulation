import { describe, expect, it } from 'vitest';
import { DEFAULT_MACHINE_CONFIG, DEFAULT_SLICER_PARAMS, SimLifecycleState } from '@lab/protocol';
import { evaluateLabProgress } from './labEvaluator';
import { useLabStore } from '../store/useLabStore';

describe('Deterministic 6-Lab Evaluator', () => {
  it('validates Lab 1 bed leveling pass & fail deterministically', () => {
    const base = useLabStore.getState();
    const failRes = evaluateLabProgress({
      ...base,
      activeLab: 'lab-1-bed-leveling',
      homedAtLeastOnce: false,
      bedMeshReady: false,
      machine: { ...DEFAULT_MACHINE_CONFIG, zOffsetMm: 0.28, manualLevelingCompleted: false },
      slicedGcode: '',
    });
    expect(failRes.passed).toBe(false);
    expect(failRes.completedCount).toBe(0);

    const passRes = evaluateLabProgress({
      ...base,
      activeLab: 'lab-1-bed-leveling',
      homedAtLeastOnce: true,
      bedMeshReady: true,
      machine: { ...DEFAULT_MACHINE_CONFIG, zOffsetMm: -0.02, autoBedLevelingEnabled: true },
      slicedGcode: ';LAYER:0\nG1 X10 Y10 E1',
      currentLayer: 2,
      activeFaults: [],
    });
    expect(passRes.passed).toBe(true);
  });

  it('validates Labs 2, 3, 4, 5, and 6 pass criteria cleanly', () => {
    const base = useLabStore.getState();

    const lab2 = evaluateLabProgress({
      ...base,
      activeLab: 'lab-2-thermal-warping',
      slicer: { ...DEFAULT_SLICER_PARAMS, polymer: 'ABS', bedTempC: 100, fanPercent: 15 },
      slicedGcode: ';LAYER:0\nG1 X10 Y10 E1',
      currentLayer: 3,
      activeFaults: [],
    });
    expect(lab2.passed).toBe(true);

    const lab3 = evaluateLabProgress({
      ...base,
      activeLab: 'lab-3-retraction-stringing',
      model: {
        id: 't',
        name: 'Dual-Tower Retraction Test (Stringing)',
        sourceUrl: null,
        triangleCount: 20,
        vertexCount: 12,
        isWatertight: true,
        overhangRatio: 0,
        contactAreaMm2: 300,
        boundsPrinterMm: [0, 0, 0, 10, 10, 10],
      },
      slicer: {
        ...DEFAULT_SLICER_PARAMS,
        polymer: 'PLA',
        nozzleTempC: 205,
        retractionDistanceMm: 5.0,
        retractionSpeedMmS: 45,
      },
      slicedGcode: ';LAYER:0\nG1 X10 Y10 E1',
      currentLayer: 2,
      activeFaults: [],
    });
    expect(lab3.passed).toBe(true);

    const lab4 = evaluateLabProgress({
      ...base,
      activeLab: 'lab-4-overhang-trees',
      model: {
        id: 'o',
        name: 'Overhang Bridge',
        sourceUrl: null,
        triangleCount: 20,
        vertexCount: 12,
        isWatertight: true,
        overhangRatio: 0.14,
        contactAreaMm2: 300,
        boundsPrinterMm: [0, 0, 0, 10, 10, 10],
      },
      slicer: { ...DEFAULT_SLICER_PARAMS, supportsEnabled: true, treeBranchAngleDeg: 40 },
      slicedGcode: ';LAYER:0\n;TYPE:SUPPORT\nG1 X10 Y10 E1',
      activeFaults: [],
    });
    expect(lab4.passed).toBe(true);

    const lab5 = evaluateLabProgress({
      ...base,
      activeLab: 'lab-5-infill-efficiency',
      slicer: { ...DEFAULT_SLICER_PARAMS, infillPattern: 'gyroid', infillDensityPercent: 20 },
      slicingStatus: 'ready',
      estimatedFilamentGrams: 5.4,
      volumetricFlowMm3S: 5.2,
      slicedGcode: ';LAYER:0\nG1 X10 Y10 E1',
    });
    expect(lab5.passed).toBe(true);

    const lab6 = evaluateLabProgress({
      ...base,
      activeLab: 'lab-6-fault-diagnosis',
      slicer: {
        ...DEFAULT_SLICER_PARAMS,
        polymer: 'PETG',
        bedTempC: 80,
        fanPercent: 40,
        retractionDistanceMm: 5.0,
        supportsEnabled: true,
      },
      machine: { ...DEFAULT_MACHINE_CONFIG, zOffsetMm: 0.0 },
      completedObjectives: { ai_consulted: true, report_exported: true },
      slicedGcode: ';LAYER:0\nG1 X10 Y10 E1',
      lifecycleState: SimLifecycleState.COMPLETED,
      activeFaults: [],
    });
    expect(lab6.passed).toBe(true);
  });
});
