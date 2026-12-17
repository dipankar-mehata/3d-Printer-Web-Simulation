export type PrinterProcessType = 'fdm' | 'sls' | 'sla';

export const PRINTER_PROCESS_LABELS: Record<PrinterProcessType, string> = {
  fdm: 'FDM (Filament)',
  sls: 'SLS (Laser Powder)',
  sla: 'SLA (UV Resin)',
};

export type SlsMaterialId = 'PA12' | 'AlSi10Mg' | 'Ti6Al4V';

export interface SlsMaterialProfile {
  id: SlsMaterialId;
  name: string;
  densityGPerCm3: number;
  tensileMpa: number;
  meltPointC: number;
  recommendedLaserPowerW: number;
  recommendedBedPreheatC: number;
  recommendedChamberTempC: number;
  recommendedScanSpeedMmS: number;
  recommendedRecoaterSpeedMmS: number;
}

export const SLS_MATERIALS: Record<SlsMaterialId, SlsMaterialProfile> = {
  PA12: {
    id: 'PA12',
    name: 'PA12 Nylon Powder',
    densityGPerCm3: 1.01,
    tensileMpa: 48,
    meltPointC: 178,
    recommendedLaserPowerW: 32,
    recommendedBedPreheatC: 172,
    recommendedChamberTempC: 176,
    recommendedScanSpeedMmS: 3500,
    recommendedRecoaterSpeedMmS: 140,
  },
  AlSi10Mg: {
    id: 'AlSi10Mg',
    name: 'AlSi10Mg Aluminum Alloy',
    densityGPerCm3: 2.67,
    tensileMpa: 380,
    meltPointC: 660,
    recommendedLaserPowerW: 340,
    recommendedBedPreheatC: 195,
    recommendedChamberTempC: 180,
    recommendedScanSpeedMmS: 1200,
    recommendedRecoaterSpeedMmS: 110,
  },
  Ti6Al4V: {
    id: 'Ti6Al4V',
    name: 'Ti6Al4V Titanium Alloy',
    densityGPerCm3: 4.43,
    tensileMpa: 950,
    meltPointC: 1650,
    recommendedLaserPowerW: 280,
    recommendedBedPreheatC: 200,
    recommendedChamberTempC: 185,
    recommendedScanSpeedMmS: 1050,
    recommendedRecoaterSpeedMmS: 100,
  },
};

export interface SlsProcessConfig {
  material: SlsMaterialId;
  laserPowerW: number;
  bedPreheatC: number;
  chamberTempTargetC: number;
  recoaterSpeedMmS: number;
  scanSpeedMmS: number;
}

export const DEFAULT_SLS_CONFIG: SlsProcessConfig = {
  material: 'PA12',
  laserPowerW: SLS_MATERIALS.PA12.recommendedLaserPowerW,
  bedPreheatC: SLS_MATERIALS.PA12.recommendedBedPreheatC,
  chamberTempTargetC: SLS_MATERIALS.PA12.recommendedChamberTempC,
  recoaterSpeedMmS: SLS_MATERIALS.PA12.recommendedRecoaterSpeedMmS,
  scanSpeedMmS: SLS_MATERIALS.PA12.recommendedScanSpeedMmS,
};

export type SlaResinId = 'STANDARD' | 'TOUGH_ABS' | 'HIGH_TEMP';

export interface SlaResinProfile {
  id: SlaResinId;
  name: string;
  densityGPerCm3: number;
  greenTensileMpa: number;
  curedTensileMpa: number;
  recommendedExposureS: number;
  recommendedBottomExposureS: number;
  recommendedLiftHeightMm: number;
  recommendedLiftSpeedMmS: number;
  wavelengthNm: 405;
  recommendedVatTempC: number;
}

export const SLA_MATERIALS: Record<SlaResinId, SlaResinProfile> = {
  STANDARD: {
    id: 'STANDARD',
    name: 'Standard Resin',
    densityGPerCm3: 1.14,
    greenTensileMpa: 44,
    curedTensileMpa: 64,
    recommendedExposureS: 2.4,
    recommendedBottomExposureS: 26,
    recommendedLiftHeightMm: 6.0,
    recommendedLiftSpeedMmS: 65,
    wavelengthNm: 405,
    recommendedVatTempC: 27,
  },
  TOUGH_ABS: {
    id: 'TOUGH_ABS',
    name: 'Tough ABS-Like Resin',
    densityGPerCm3: 1.18,
    greenTensileMpa: 49,
    curedTensileMpa: 72,
    recommendedExposureS: 2.8,
    recommendedBottomExposureS: 30,
    recommendedLiftHeightMm: 7.0,
    recommendedLiftSpeedMmS: 55,
    wavelengthNm: 405,
    recommendedVatTempC: 28,
  },
  HIGH_TEMP: {
    id: 'HIGH_TEMP',
    name: 'High-Temp Engineering Resin',
    densityGPerCm3: 1.21,
    greenTensileMpa: 54,
    curedTensileMpa: 84,
    recommendedExposureS: 3.2,
    recommendedBottomExposureS: 34,
    recommendedLiftHeightMm: 7.5,
    recommendedLiftSpeedMmS: 50,
    wavelengthNm: 405,
    recommendedVatTempC: 32,
  },
};

export interface SlaProcessConfig {
  material: SlaResinId;
  exposureTimeS: number;
  bottomExposureS: number;
  liftHeightMm: number;
  liftSpeedMmS: number;
  wavelengthNm: 405;
  vatTempTargetC: number;
  uvHoodClosed: boolean;
  uvTestActive: boolean;
}

export const DEFAULT_SLA_CONFIG: SlaProcessConfig = {
  material: 'STANDARD',
  exposureTimeS: SLA_MATERIALS.STANDARD.recommendedExposureS,
  bottomExposureS: SLA_MATERIALS.STANDARD.recommendedBottomExposureS,
  liftHeightMm: SLA_MATERIALS.STANDARD.recommendedLiftHeightMm,
  liftSpeedMmS: SLA_MATERIALS.STANDARD.recommendedLiftSpeedMmS,
  wavelengthNm: 405,
  vatTempTargetC: SLA_MATERIALS.STANDARD.recommendedVatTempC,
  uvHoodClosed: true,
  uvTestActive: false,
};

export type PolymerId = 'PLA' | 'PETG' | 'ABS';

export interface PolymerProfile {
  id: PolymerId;
  name: string;
  tgCelsius: number;
  minMeltNozzleTemp: number;
  recommendedNozzleTemp: number;
  minNozzleTemp: number;
  maxNozzleTemp: number;
  overheatNozzleTemp: number;
  recommendedBedTemp: number;
  minBedTemp: number;
  maxBedTemp: number;
  overheatBedTemp: number;
  recommendedFanPercent: number;
  thermalExpansionCoeff: number;
  densityGPerCm3: number;
  tensileMpa: number;
  maxVolumetricFlowMm3S: number;
  recommendedRetractionMm: number;
  recommendedRetractionSpeedMmS: number;
}

export const POLYMER_PROFILES: Record<PolymerId, PolymerProfile> = {
  PLA: {
    id: 'PLA',
    name: 'Polylactic Acid (PLA)',
    tgCelsius: 60,
    minMeltNozzleTemp: 185,
    recommendedNozzleTemp: 205,
    minNozzleTemp: 190,
    maxNozzleTemp: 220,
    overheatNozzleTemp: 230,
    recommendedBedTemp: 60,
    minBedTemp: 45,
    maxBedTemp: 65,
    overheatBedTemp: 75,
    recommendedFanPercent: 100,
    thermalExpansionCoeff: 6.8e-5,
    densityGPerCm3: 1.24,
    tensileMpa: 55,
    maxVolumetricFlowMm3S: 15,
    recommendedRetractionMm: 5.0,
    recommendedRetractionSpeedMmS: 45,
  },
  PETG: {
    id: 'PETG',
    name: 'Polyethylene Terephthalate Glycol (PETG)',
    tgCelsius: 80,
    minMeltNozzleTemp: 220,
    recommendedNozzleTemp: 240,
    minNozzleTemp: 225,
    maxNozzleTemp: 250,
    overheatNozzleTemp: 260,
    recommendedBedTemp: 80,
    minBedTemp: 70,
    maxBedTemp: 85,
    overheatBedTemp: 95,
    recommendedFanPercent: 40,
    thermalExpansionCoeff: 6.0e-5,
    densityGPerCm3: 1.27,
    tensileMpa: 50,
    maxVolumetricFlowMm3S: 12,
    recommendedRetractionMm: 5.5,
    recommendedRetractionSpeedMmS: 40,
  },
  ABS: {
    id: 'ABS',
    name: 'Acrylonitrile Butadiene Styrene (ABS)',
    tgCelsius: 105,
    minMeltNozzleTemp: 225,
    recommendedNozzleTemp: 245,
    minNozzleTemp: 230,
    maxNozzleTemp: 255,
    overheatNozzleTemp: 265,
    recommendedBedTemp: 100,
    minBedTemp: 95,
    maxBedTemp: 110,
    overheatBedTemp: 120,
    recommendedFanPercent: 15,
    thermalExpansionCoeff: 9.0e-5,
    densityGPerCm3: 1.04,
    tensileMpa: 42,
    maxVolumetricFlowMm3S: 13,
    recommendedRetractionMm: 4.5,
    recommendedRetractionSpeedMmS: 45,
  },
};

export type InfillPattern = 'grid' | 'honeycomb' | 'gyroid';
export type SupportStyle = 'tree' | 'standard';
export type FilamentFinish = 'off-white' | 'cool-gray' | 'charcoal';
export type PostPrintStage = 'none' | 'completed' | 'cleaning' | 'cleaned';

export interface SlicerParams {
  layerHeightMm: number;
  nozzleDiameterMm: number;
  lineWidthMm: number;
  wallCount: number;
  topBottomLayers: number;
  infillDensityPercent: number;
  infillPattern: InfillPattern;
  infillAngleDeg: number;
  printSpeedMmS: number;
  travelSpeedMmS: number;
  firstLayerSpeedMmS: number;
  nozzleTempC: number;
  bedTempC: number;
  fanPercent: number;
  retractionDistanceMm: number;
  retractionSpeedMmS: number;
  supportsEnabled: boolean;
  supportStyle: SupportStyle;
  supportDensityPercent: number;
  overhangThresholdDeg: number;
  treeBranchAngleDeg: number;
  treeMergeDistanceMm: number;
  treeTipDiameterMm: number;
  polymer: PolymerId;
  filamentFinish: FilamentFinish;
}

export const DEFAULT_SLICER_PARAMS: SlicerParams = {
  layerHeightMm: 0.2,
  nozzleDiameterMm: 0.4,
  lineWidthMm: 0.44,
  wallCount: 2,
  topBottomLayers: 4,
  infillDensityPercent: 20,
  infillPattern: 'gyroid',
  infillAngleDeg: 45,
  printSpeedMmS: 60,
  travelSpeedMmS: 150,
  firstLayerSpeedMmS: 25,
  nozzleTempC: 205,
  bedTempC: 60,
  fanPercent: 100,
  retractionDistanceMm: 5.0,
  retractionSpeedMmS: 45,
  supportsEnabled: false,
  supportStyle: 'tree',
  supportDensityPercent: 20,
  overhangThresholdDeg: 45,
  treeBranchAngleDeg: 40,
  treeMergeDistanceMm: 4.5,
  treeTipDiameterMm: 1.4,
  polymer: 'PLA',
  filamentFinish: 'off-white',
};

export interface BedCornerOffsets {
  frontLeftMm: number;
  frontRightMm: number;
  backLeftMm: number;
  backRightMm: number;
}

export interface MachineConfig {
  buildVolumeXMm: number;
  buildVolumeYMm: number;
  buildVolumeZMm: number;
  maxAccelMmS2: number;
  maxJerkMmS: number;
  filamentDiameterMm: number;
  zOffsetMm: number;
  autoBedLevelingEnabled: boolean;
  bedCornerOffsets: BedCornerOffsets;
  manualLevelingCompleted: boolean;
  extrusionFlowPercent: number;
}

export const DEFAULT_MACHINE_CONFIG: MachineConfig = {
  buildVolumeXMm: 220,
  buildVolumeYMm: 220,
  buildVolumeZMm: 250,
  maxAccelMmS2: 1200,
  maxJerkMmS: 8,
  filamentDiameterMm: 1.75,
  zOffsetMm: 0.0,
  autoBedLevelingEnabled: true,
  bedCornerOffsets: {
    frontLeftMm: 0.0,
    frontRightMm: 0.0,
    backLeftMm: 0.0,
    backRightMm: 0.0,
  },
  manualLevelingCompleted: false,
  extrusionFlowPercent: 100,
};

export type CameraPreset = 'isometric' | 'nozzle' | 'top' | 'cross-section';

export type LabScenarioId =
  | 'sandbox'
  | 'lab-1-bed-leveling'
  | 'lab-2-thermal-warping'
  | 'lab-3-retraction-stringing'
  | 'lab-4-overhang-trees'
  | 'lab-5-infill-efficiency'
  | 'lab-6-fault-diagnosis';

export type FaultType =
  | 'bed_adhesion'
  | 'warping'
  | 'stringing'
  | 'overhang_sag'
  | 'overheat_nozzle'
  | 'overheat_bed'
  | 'heat_buildup'
  | 'under_melt';
export type DiagnosticSeverity = 'info' | 'warning' | 'critical';

export interface DiagnosticEvent {
  id: string;
  timestampSec: number;
  layerIdx: number;
  faultType: FaultType | 'volumetric_flow' | 'thermal';
  severity: DiagnosticSeverity;
  title: string;
  message: string;
  rootCauseHint: string;
}

export interface SanitizedLabTelemetry {
  labId: LabScenarioId;
  currentLabStep: number;
  lifecycleState: string;
  polymer: PolymerId;
  nozzleTempActual: number;
  nozzleTempTarget: number;
  bedTempActual: number;
  bedTempTarget: number;
  fanPercent: number;
  zOffsetMm: number;
  bedLevelingDone: boolean;
  autoBedLevelingEnabled: boolean;
  supportsEnabled: boolean;
  overhangThresholdDeg: number;
  overhangRatio: number;
  infillPattern: InfillPattern;
  infillDensityPercent: number;
  retractionDistanceMm: number;
  retractionSpeedMmS: number;
  printSpeedMmS: number;
  currentLayer: number;
  totalLayers: number;
  volumetricFlowMm3S: number;
  activeFaults: FaultType[];
}

export type InferenceTier = 'webgpu' | 'cpu-wasm' | 'extractive';

export interface ModelTransform {
  positionMm: [number, number, number];
  rotationDeg: [number, number, number];
  scale: [number, number, number];
}
