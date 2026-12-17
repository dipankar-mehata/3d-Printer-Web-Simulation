import {
  POLYMER_PROFILES,
  PRINTER_PROCESS_LABELS,
  type MachineConfig,
  type PrinterProcessType,
  SLA_MATERIALS,
  type SlaProcessConfig,
  type SlicerParams,
  SLS_MATERIALS,
  type SlsProcessConfig,
} from '@lab/protocol';

export interface AnalysisInputState {
  printerProcess: PrinterProcessType;
  slicer: SlicerParams;
  machine: MachineConfig;
  slsConfig: SlsProcessConfig;
  slaConfig: SlaProcessConfig;
  slsPowderCleared: boolean;
  slaIpaWashed: boolean;
  slaUvCured: boolean;
  estimatedDurationSec: number;
  estimatedFilamentMm: number;
  estimatedFilamentGrams: number;
  totalLayers: number;
  model: { overhangRatio?: number; boundsPrinterMm?: [number, number, number, number, number, number] } | null;
  activeFaults: string[];
  bedMeshReady: boolean;
  maxMeltSeverityRecorded: number;
  maxHeatBuildupRecorded: number;
}

export interface RealLifePrintAnalytics {
  printerProcess: PrinterProcessType;
  processLabel: string;
  materialLabel: string;
  postProcessingStatus: string;
  materialUsedPrimary: string;
  materialUsedMassGrams: number;
  materialUsedVolumeCm3: number;
  materialUsedLengthM: number;
  realPrintTimeSec: number;
  structuralStrengthMpa: number;
  strengthScore: number;
  strengthLabel: 'Low' | 'Medium' | 'High' | 'Engineering';
  surfaceRoughnessRaUm: number;
  surfaceGrade: 'Mirror Fine' | 'Smooth' | 'Standard' | 'Rough';
  qualityScore: number;
  qualityGrade: 'A' | 'B' | 'C' | 'D' | 'F';
  insights: string[];
}

export function computeRealLifeEngineeringAnalysis(state: AnalysisInputState): RealLifePrintAnalytics {
  const proc = state.printerProcess;
  const poly = POLYMER_PROFILES[state.slicer.polymer];
  const slsMat = SLS_MATERIALS[state.slsConfig.material];
  const slaMat = SLA_MATERIALS[state.slaConfig.material];

  const safeLayerH = Number.isFinite(state.slicer.layerHeightMm)
    ? Math.max(0.02, state.slicer.layerHeightMm)
    : 0.2;
  const safeDensity = Number.isFinite(state.slicer.infillDensityPercent)
    ? Math.max(0, Math.min(100, state.slicer.infillDensityPercent))
    : 20;
  const safeLayers = Math.max(
    1,
    Number.isFinite(state.totalLayers) && state.totalLayers > 0
      ? state.totalLayers
      : Math.round(20 / safeLayerH),
  );

  // 1. Exact Material Volume (cm^3) and Mass (g) across FDM / SLS / SLA
  const areaMm2 = Math.PI * (state.machine.filamentDiameterMm * 0.5) ** 2;
  const safeLengthMm = Number.isFinite(state.estimatedFilamentMm) ? Math.max(0, state.estimatedFilamentMm) : 0;
  const baseVolCm3 = Math.max(0.4, (safeLengthMm * areaMm2) / 1000);
  const lengthM = safeLengthMm / 1000;

  let materialLabel = poly.name;
  let massGrams = baseVolCm3 * poly.densityGPerCm3;
  let materialUsedPrimary = `${massGrams.toFixed(1)} g · ${lengthM.toFixed(2)} m`;
  let postProcessingStatus = 'Support Removal Ready';

  if (proc === 'sls') {
    materialLabel = slsMat.name;
    // SLS includes mild unsintered powder cake retention before cleaning
    massGrams = baseVolCm3 * slsMat.densityGPerCm3 * (state.slsPowderCleared ? 1.0 : 1.08);
    materialUsedPrimary = `${massGrams.toFixed(1)} g · ${baseVolCm3.toFixed(1)} cm³ powder`;
    postProcessingStatus = state.slsPowderCleared
      ? 'Powder Cleared (Bead-Blasted Finish)'
      : 'Pending Powder Cake Clearing';
  } else if (proc === 'sla') {
    materialLabel = slaMat.name;
    massGrams = baseVolCm3 * slaMat.densityGPerCm3;
    materialUsedPrimary = `${baseVolCm3.toFixed(1)} mL · ${massGrams.toFixed(1)} g resin`;
    postProcessingStatus =
      state.slaIpaWashed && state.slaUvCured
        ? 'IPA Washed + 405nm UV Cured'
        : state.slaIpaWashed
          ? 'IPA Washed (Ready for UV Cure)'
          : 'Green Part (Needs IPA Wash + UV Cure)';
  }

  // 2. Real-Life Calibrated Print Time
  const baseDuration = Number.isFinite(state.estimatedDurationSec) ? Math.max(0, state.estimatedDurationSec) : 0;
  let realPrintTimeSec = 180;
  if (proc === 'fdm') {
    const heatupSec = Math.round(state.slicer.bedTempC * 1.1 + state.slicer.nozzleTempC * 0.35);
    const layerChangeOverhead = safeLayers * 0.85;
    realPrintTimeSec = Math.max(120, Math.round(baseDuration + heatupSec + layerChangeOverhead));
  } else if (proc === 'sls') {
    const preheatSec = Math.round(state.slsConfig.bedPreheatC * 1.8);
    const recoatSecPerLayer = 240 / Math.max(50, state.slsConfig.recoaterSpeedMmS) + 1.4;
    const scanLenMm = Math.max(200, safeLengthMm);
    const scanSec = scanLenMm / Math.max(400, state.slsConfig.scanSpeedMmS);
    realPrintTimeSec = Math.max(
      180,
      Math.round(preheatSec + safeLayers * recoatSecPerLayer + scanSec),
    );
  } else {
    const bottomLayers = Math.min(4, safeLayers);
    const normLayers = Math.max(0, safeLayers - bottomLayers);
    const liftTimePerLayer = (2 * state.slaConfig.liftHeightMm) / Math.max(20, state.slaConfig.liftSpeedMmS) * 6 + 1.5;
    realPrintTimeSec = Math.max(
      180,
      Math.round(
        bottomLayers * (state.slaConfig.bottomExposureS + liftTimePerLayer) +
          normLayers * (state.slaConfig.exposureTimeS + liftTimePerLayer),
      ),
    );
  }

  // 3. Structural Strength (MPa) & Rating
  // sigma_eff = sigma_mat * f_infill(rho, pattern) * f_anisotropy(proc, h) * f_process_integrity
  const patternMult =
    state.slicer.infillPattern === 'gyroid' ? 1.18 : state.slicer.infillPattern === 'honeycomb' ? 1.12 : 1.0;
  const fInfill = (0.28 + (safeDensity / 100) * 0.72) * Math.min(1.18, patternMult);

  let sigmaMaterial = poly.tensileMpa;
  let fAnisotropy = Math.max(0.58, Math.min(0.82, 0.80 - Math.max(0, safeLayerH - 0.12) * 0.65));
  let fIntegrity = Math.max(
    0.55,
    1 - Math.max(state.maxMeltSeverityRecorded, state.maxHeatBuildupRecorded * 0.7) * 0.42,
  );

  if (proc === 'sls') {
    sigmaMaterial = slsMat.tensileMpa;
    // Near-isotropic thermal sintering along Z & XY
    fAnisotropy = Math.max(0.84, Math.min(0.95, 0.94 - Math.max(0, safeLayerH - 0.10) * 0.4));
    const powerFactor = Math.min(1.03, Math.max(0.82, state.slsConfig.laserPowerW / slsMat.recommendedLaserPowerW));
    fIntegrity = powerFactor;
  } else if (proc === 'sla') {
    sigmaMaterial = state.slaUvCured ? slaMat.curedTensileMpa : slaMat.greenTensileMpa;
    fAnisotropy = Math.max(0.86, Math.min(0.97, 0.96 - Math.max(0, safeLayerH - 0.05) * 0.35));
    const washBoost = state.slaIpaWashed ? 1.02 : 0.94;
    const cureBoost = state.slaUvCured ? 1.06 : 0.86;
    fIntegrity = washBoost * cureBoost;
  }

  const structuralStrengthMpa = Math.max(
    4.0,
    Math.round(sigmaMaterial * fInfill * fAnisotropy * fIntegrity * 10) / 10,
  );
  // Normalize score nicely while ensuring monotonic density / cure / process response
  const strengthScore = Math.max(
    10,
    Math.min(
      100,
      Math.round(
        (structuralStrengthMpa / Math.max(42, sigmaMaterial * 0.95)) * 88 +
          (proc === 'sls' ? 8 : proc === 'sla' && state.slaUvCured ? 7 : 0),
      ),
    ),
  );
  const strengthLabel: RealLifePrintAnalytics['strengthLabel'] =
    strengthScore >= 78 ? 'Engineering' : strengthScore >= 58 ? 'High' : strengthScore >= 36 ? 'Medium' : 'Low';

  // 4. Surface Roughness (Ra in µm) & Quality Score
  const stairStepUm = (safeLayerH * 1000) / 4;
  let raUm = 3.2 + stairStepUm * 0.28;
  let quality = 94 + (0.2 - safeLayerH) * 34;
  const insights: string[] = [];

  const overhangRatio = Number.isFinite(state.model?.overhangRatio)
    ? (state.model?.overhangRatio ?? 0)
    : 0;
  if (proc === 'fdm') {
    if (safeLayerH <= 0.14) {
      insights.push(`Fine ${safeLayerH.toFixed(2)}mm layers produced crisp vertical finish.`);
    } else if (safeLayerH >= 0.28) {
      insights.push(`Draft ${safeLayerH.toFixed(2)}mm layers traded surface smoothness for speed.`);
    }

    if (overhangRatio > 0.08 && !state.slicer.supportsEnabled) {
      quality -= 18;
      raUm += 6.5;
      insights.push('Unsupported overhangs caused minor sagging; enable Tree Supports to stabilize.');
    } else if (overhangRatio > 0.08 && state.slicer.supportsEnabled) {
      insights.push(
        `${state.slicer.supportStyle === 'tree' ? 'Organic tree' : 'Standard'} supports stabilized steep overhangs.`,
      );
    }

    const fanOffHeatRisk =
      state.maxHeatBuildupRecorded > 0.15 || state.activeFaults.includes('heat_buildup');
    if (fanOffHeatRisk) {
      quality -= Math.round(10 + state.maxHeatBuildupRecorded * 18);
      raUm += 4.2;
      insights.push(
        `Stopped cooling fan caused ${poly.id} heat buildup and layer drooping.`,
      );
    }

    if (
      state.maxMeltSeverityRecorded > 0.1 ||
      state.activeFaults.includes('overheat_nozzle') ||
      state.activeFaults.includes('overheat_bed')
    ) {
      quality -= Math.round(16 + state.maxMeltSeverityRecorded * 26);
      raUm += 8.0;
      insights.push(
        `Overheat exceeded safe ${poly.id} limit (${poly.overheatNozzleTemp}°C), deforming outer walls.`,
      );
    }

    if ((state.bedMeshReady || state.machine.manualLevelingCompleted) && !state.activeFaults.includes('bed_adhesion')) {
      quality += 2;
    }
    if (state.activeFaults.includes('bed_adhesion')) {
      quality -= 20;
      raUm += 5.5;
    }
    if (state.activeFaults.includes('warping')) quality -= 14;
    if (state.activeFaults.includes('stringing')) quality -= 8;
  } else if (proc === 'sls') {
    quality = 89 + (0.12 - safeLayerH) * 40 + (state.slsPowderCleared ? 6 : 0);
    raUm = (state.slsPowderCleared ? 7.8 : 11.4) + stairStepUm * 0.12;
    insights.push(
      `Self-supporting ${slsMat.name} sinter bed delivered near-isotropic bonding (${(fAnisotropy * 100).toFixed(0)}% Z-isotropy).`,
    );
    insights.push(
      state.slsPowderCleared
        ? 'Loose unsintered powder brushed clear; matte sintered surface ready.'
        : 'Click Clear Powder / Dust to strip loose bed cake & improve surface Ra.',
    );
  } else {
    quality =
      88 +
      (0.06 - safeLayerH) * 45 +
      (state.slaIpaWashed ? 4 : 0) +
      (state.slaUvCured ? 6 : 0);
    raUm =
      1.4 +
      stairStepUm * 0.08 +
      (state.slaIpaWashed ? 0 : 1.9) +
      (state.slaUvCured ? 0 : 0.7);
    insights.push(
      `405 nm UV LCD masking cured ${safeLayers} inverted layers at ${safeLayerH.toFixed(2)} mm resolution.`,
    );
    if (!state.slaIpaWashed || !state.slaUvCured) {
      insights.push(
        `Complete ${!state.slaIpaWashed ? 'IPA Wash Tank' : ''}${!state.slaIpaWashed && !state.slaUvCured ? ' + ' : ''}${!state.slaUvCured ? 'UV Cure Chamber' : ''} to reach ${slaMat.curedTensileMpa} MPa full strength.`,
      );
    } else {
      insights.push(`UV post-cure crosslinked photopolymer to ${structuralStrengthMpa.toFixed(1)} MPa tensile strength.`);
    }
  }

  const surfaceRoughnessRaUm = Math.max(0.8, Math.round(raUm * 10) / 10);
  const surfaceGrade: RealLifePrintAnalytics['surfaceGrade'] =
    surfaceRoughnessRaUm <= 3.5
      ? 'Mirror Fine'
      : surfaceRoughnessRaUm <= 9.5
        ? 'Smooth'
        : surfaceRoughnessRaUm <= 16.0
          ? 'Standard'
          : 'Rough';

  const qualityScore = Math.max(12, Math.min(100, Math.round(Number.isFinite(quality) ? quality : 82)));
  const qualityGrade: RealLifePrintAnalytics['qualityGrade'] =
    qualityScore >= 90 ? 'A' : qualityScore >= 80 ? 'B' : qualityScore >= 68 ? 'C' : qualityScore >= 52 ? 'D' : 'F';

  if (insights.length < 3) {
    insights.push(
      `${state.slicer.infillPattern.toUpperCase()} infill (${Math.round(safeDensity)}% @ ${state.slicer.infillAngleDeg}°) rated ${strengthLabel} (${structuralStrengthMpa.toFixed(1)} MPa).`,
    );
  }

  return {
    printerProcess: proc,
    processLabel: PRINTER_PROCESS_LABELS[proc],
    materialLabel,
    postProcessingStatus,
    materialUsedPrimary,
    materialUsedMassGrams: Math.round(massGrams * 10) / 10,
    materialUsedVolumeCm3: Math.round(baseVolCm3 * 10) / 10,
    materialUsedLengthM: Math.round(lengthM * 100) / 100,
    realPrintTimeSec,
    structuralStrengthMpa,
    strengthScore,
    strengthLabel,
    surfaceRoughnessRaUm,
    surfaceGrade,
    qualityScore,
    qualityGrade,
    insights: insights.slice(0, 4),
  };
}
