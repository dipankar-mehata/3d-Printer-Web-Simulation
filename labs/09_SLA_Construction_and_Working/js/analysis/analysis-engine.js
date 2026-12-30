import {
  POLYMER_PROFILES,
  PRINTER_PROCESS_LABELS,
  SLA_MATERIALS,
  SLS_MATERIALS,
} from '../core/constants.js';
import { clamp } from '../core/math-utils.js';

export function computeRealLifeAnalysis(state, simFrame) {
  const proc = state.printerProcess;
  const poly = POLYMER_PROFILES[state.slicer.polymer] || POLYMER_PROFILES.PLA;
  const slsMat = SLS_MATERIALS[state.slsConfig.material] || SLS_MATERIALS.PA12;
  const slaMat = SLA_MATERIALS[state.slaConfig.material] || SLA_MATERIALS.STANDARD;

  const h = clamp(state.slicer.layerHeightMm || 0.2, 0.02, 0.4);
  const density = clamp(state.slicer.infillDensityPercent ?? 20, 0, 100);
  const layers = Math.max(1, state.totalLayers || Math.round(20 / h));
  const areaMm2 = Math.PI * 0.875 * 0.875;
  const lenMm = Math.max(0, state.estimatedFilamentMm || 0);
  const volCm3 = Math.max(0.4, (lenMm * areaMm2) / 1000);
  const lenM = lenMm / 1000;

  let materialLabel = poly.name;
  let massGrams = volCm3 * poly.densityGPerCm3;
  let materialUsedPrimary = `${massGrams.toFixed(1)} g · ${lenM.toFixed(2)} m`;
  let postStatus = state.supportsRemoved ? 'Supports Removed' : state.hasPrintableSupports ? 'Ready for Support Removal' : 'No Supports Used';

  if (proc === 'sls') {
    materialLabel = slsMat.name;
    massGrams = volCm3 * slsMat.densityGPerCm3 * (state.slsPowderCleared ? 1 : 1.08);
    materialUsedPrimary = `${massGrams.toFixed(1)} g · ${volCm3.toFixed(1)} cm³ powder`;
    postStatus = state.slsPowderCleared ? 'Powder Cleared (Metallic Satin)' : 'Pending Powder Clearing';
  } else if (proc === 'sla') {
    materialLabel = slaMat.name;
    massGrams = volCm3 * slaMat.densityGPerCm3;
    materialUsedPrimary = `${volCm3.toFixed(1)} mL · ${massGrams.toFixed(1)} g resin`;
    postStatus =
      state.slaIpaWashed && state.slaUvCured
        ? 'IPA Washed + 405nm UV Cured'
        : state.slaIpaWashed
          ? 'IPA Washed (Pending UV Cure)'
          : 'Green Part (Pending IPA Wash + UV Cure)';
  }

  let timeSec = Math.max(120, Math.round(state.estimatedDurationSec || 180));
  if (proc === 'fdm') {
    timeSec += Math.round(state.slicer.bedTempC * 1.1 + state.slicer.nozzleTempC * 0.35 + layers * 0.85);
  } else if (proc === 'sls') {
    timeSec = Math.max(180, Math.round(state.slsConfig.bedPreheatC * 1.8 + layers * (240 / Math.max(50, state.slsConfig.recoaterSpeedMmS) + 1.4)));
  } else {
    const bot = Math.min(4, layers);
    const norm = Math.max(0, layers - bot);
    const liftT = ((2 * state.slaConfig.liftHeightMm) / Math.max(20, state.slaConfig.liftSpeedMmS)) * 6 + 1.5;
    timeSec = Math.max(180, Math.round(bot * (state.slaConfig.bottomExposureS + liftT) + norm * (state.slaConfig.exposureTimeS + liftT)));
  }

  const patMult = state.slicer.infillPattern === 'gyroid' ? 1.18 : state.slicer.infillPattern === 'honeycomb' ? 1.12 : 1.0;
  const fInfill = (0.28 + (density / 100) * 0.72) * patMult;
  let sigma = poly.tensileMpa;
  let fAniso = clamp(0.8 - Math.max(0, h - 0.12) * 0.65, 0.58, 0.82);
  let fInteg = clamp(1 - Math.max(simFrame?.maxMeltSeverityRecorded || 0, (simFrame?.maxHeatBuildupRecorded || 0) * 0.7) * 0.42, 0.55, 1);

  if (proc === 'sls') {
    sigma = slsMat.tensileMpa;
    fAniso = clamp(0.94 - Math.max(0, h - 0.1) * 0.4, 0.84, 0.95);
    fInteg = clamp(state.slsConfig.laserPowerW / slsMat.recommendedLaserPowerW, 0.82, 1.03);
  } else if (proc === 'sla') {
    sigma = state.slaUvCured ? slaMat.curedTensileMpa : slaMat.greenTensileMpa;
    fAniso = clamp(0.96 - Math.max(0, h - 0.05) * 0.35, 0.86, 0.97);
    fInteg = (state.slaIpaWashed ? 1.02 : 0.94) * (state.slaUvCured ? 1.06 : 0.86);
  }

  const strengthMpa = Math.max(4, Math.round(sigma * fInfill * fAniso * fInteg * 10) / 10);
  const strengthScore = clamp(Math.round((strengthMpa / Math.max(42, sigma * 0.95)) * 88), 10, 100);
  const strengthLabel = strengthScore >= 78 ? 'Engineering' : strengthScore >= 58 ? 'High' : strengthScore >= 36 ? 'Medium' : 'Low';

  const stairUm = (h * 1000) / 4;
  let raUm = 3.2 + stairUm * 0.28 + (density < 15 ? (15 - density) * 0.14 : 0);
  // Infill density supports top-skin bridging slightly: 0% hollow lowers surface flatness, >=20% improves top quality
  const infillQualityDelta = density < 20 ? -Math.round((20 - density) * 0.35) : Math.min(4, Math.round((density - 20) * 0.05));
  let quality = 92 + (0.2 - h) * 34 + infillQualityDelta;
  const insights = [];

  if (proc === 'fdm') {
    if (h <= 0.14) insights.push(`Fine ${h.toFixed(2)} mm layers produced crisp surface finish.`);
    else if (h >= 0.28) insights.push(`Draft ${h.toFixed(2)} mm layers traded smoothness for speed.`);
    if ((simFrame?.maxHeatBuildupRecorded || 0) > 0.15) {
      quality -= Math.round(10 + simFrame.maxHeatBuildupRecorded * 18);
      raUm += 4.2;
      insights.push(`Cooling fan stopped during print, causing heat buildup on ${poly.id}.`);
    }
    if ((simFrame?.maxMeltSeverityRecorded || 0) > 0.1) {
      quality -= Math.round(16 + simFrame.maxMeltSeverityRecorded * 24);
      raUm += 8;
      insights.push(`Overheat exceeded safe ${poly.id} limit (${poly.overheatNozzleTemp}°C).`);
    }
    if (state.modelInfo?.overhangRatio > 0.08 && !state.slicer.supportsEnabled) {
      quality -= 16;
      raUm += 6;
      insights.push('Unsupported overhangs reduced underside finish quality.');
    }
  } else if (proc === 'sls') {
    quality = 89 + (0.12 - h) * 40 + (state.slsPowderCleared ? 6 : 0);
    raUm = (state.slsPowderCleared ? 7.8 : 11.4) + stairUm * 0.12;
    insights.push(`Self-supporting ${slsMat.name} delivered near-isotropic metallic sinter bonding.`);
    insights.push(state.slsPowderCleared ? 'Loose powder cleared; satin metallic surface exposed.' : 'Run Clear Powder / Dust to reveal crisp metallic surface.');
  } else {
    quality = 88 + (0.06 - h) * 45 + (state.slaIpaWashed ? 4 : 0) + (state.slaUvCured ? 6 : 0);
    raUm = 1.4 + stairUm * 0.08 + (state.slaIpaWashed ? 0 : 1.9) + (state.slaUvCured ? 0 : 0.7);
    insights.push(`405 nm UV LCD masking cured ${layers} inverted resin layers.`);
    if (!state.slaIpaWashed || !state.slaUvCured) {
      insights.push('Complete IPA Wash Tank + UV Cure Chamber for full tensile strength.');
    }
  }

  if (insights.length < 2) {
    insights.push(`${state.slicer.infillPattern.toUpperCase()} infill (${density}% @ ${state.slicer.infillAngleDeg}°) rated ${strengthLabel} (${strengthMpa} MPa).`);
  }

  const qualityScore = clamp(Math.round(quality), 12, 100);
  const qualityGrade = qualityScore >= 90 ? 'A' : qualityScore >= 80 ? 'B' : qualityScore >= 68 ? 'C' : qualityScore >= 52 ? 'D' : 'F';

  return {
    processLabel: PRINTER_PROCESS_LABELS[proc],
    materialLabel,
    postStatus,
    materialUsedPrimary,
    massGrams: Math.round(massGrams * 10) / 10,
    volCm3: Math.round(volCm3 * 10) / 10,
    timeSec,
    strengthMpa,
    strengthScore,
    strengthLabel,
    raUm: Math.max(0.8, Math.round(raUm * 10) / 10),
    qualityScore,
    qualityGrade,
    insights,
  };
}
