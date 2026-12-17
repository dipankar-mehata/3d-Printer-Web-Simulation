import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MACHINE_CONFIG,
  DEFAULT_SLA_CONFIG,
  DEFAULT_SLICER_PARAMS,
  DEFAULT_SLS_CONFIG,
} from '@lab/protocol';
import { computeRealLifeEngineeringAnalysis } from './analysisEngine';

function baseInput() {
  return {
    printerProcess: 'fdm' as const,
    slicer: { ...DEFAULT_SLICER_PARAMS },
    machine: { ...DEFAULT_MACHINE_CONFIG },
    slsConfig: { ...DEFAULT_SLS_CONFIG },
    slaConfig: { ...DEFAULT_SLA_CONFIG },
    slsPowderCleared: false,
    slaIpaWashed: false,
    slaUvCured: false,
    estimatedDurationSec: 420,
    estimatedFilamentMm: 2200,
    estimatedFilamentGrams: 6.5,
    totalLayers: 80,
    model: { overhangRatio: 0.04 },
    activeFaults: [],
    bedMeshReady: true,
    maxMeltSeverityRecorded: 0,
    maxHeatBuildupRecorded: 0,
  };
}

describe('Real-Life Engineering Analysis Engine (FDM / SLS / SLA)', () => {
  it('responds monotonically to infill density and layer height', () => {
    const lowInfill = computeRealLifeEngineeringAnalysis({
      ...baseInput(),
      slicer: { ...DEFAULT_SLICER_PARAMS, infillDensityPercent: 10, layerHeightMm: 0.28 },
    });
    const highInfillFine = computeRealLifeEngineeringAnalysis({
      ...baseInput(),
      slicer: { ...DEFAULT_SLICER_PARAMS, infillDensityPercent: 80, layerHeightMm: 0.12 },
    });

    expect(highInfillFine.structuralStrengthMpa).toBeGreaterThan(lowInfill.structuralStrengthMpa);
    expect(highInfillFine.surfaceRoughnessRaUm).toBeLessThan(lowInfill.surfaceRoughnessRaUm);
    expect(highInfillFine.qualityScore).toBeGreaterThan(lowInfill.qualityScore);
  });

  it('updates SLA MPa strength, Ra, and Print Quality dynamically across IPA wash and UV cure', () => {
    const green = computeRealLifeEngineeringAnalysis({
      ...baseInput(),
      printerProcess: 'sla',
      slicer: { ...DEFAULT_SLICER_PARAMS, layerHeightMm: 0.05 },
      slaIpaWashed: false,
      slaUvCured: false,
    });
    const washed = computeRealLifeEngineeringAnalysis({
      ...baseInput(),
      printerProcess: 'sla',
      slicer: { ...DEFAULT_SLICER_PARAMS, layerHeightMm: 0.05 },
      slaIpaWashed: true,
      slaUvCured: false,
    });
    const cured = computeRealLifeEngineeringAnalysis({
      ...baseInput(),
      printerProcess: 'sla',
      slicer: { ...DEFAULT_SLICER_PARAMS, layerHeightMm: 0.05 },
      slaIpaWashed: true,
      slaUvCured: true,
    });

    expect(washed.surfaceRoughnessRaUm).toBeLessThan(green.surfaceRoughnessRaUm);
    expect(cured.structuralStrengthMpa).toBeGreaterThan(green.structuralStrengthMpa * 1.4);
    expect(cured.qualityScore).toBeGreaterThan(green.qualityScore);
    expect(cured.materialUsedPrimary).toContain('mL');
  });

  it('updates SLS surface Ra and quality live after powder dust clearing', () => {
    const dusty = computeRealLifeEngineeringAnalysis({
      ...baseInput(),
      printerProcess: 'sls',
      slicer: { ...DEFAULT_SLICER_PARAMS, layerHeightMm: 0.1 },
      slsPowderCleared: false,
    });
    const clean = computeRealLifeEngineeringAnalysis({
      ...baseInput(),
      printerProcess: 'sls',
      slicer: { ...DEFAULT_SLICER_PARAMS, layerHeightMm: 0.1 },
      slsPowderCleared: true,
    });

    expect(clean.surfaceRoughnessRaUm).toBeLessThan(dusty.surfaceRoughnessRaUm);
    expect(clean.qualityScore).toBeGreaterThan(dusty.qualityScore);
    expect(clean.materialUsedPrimary).toContain('cm³ powder');
  });
});
