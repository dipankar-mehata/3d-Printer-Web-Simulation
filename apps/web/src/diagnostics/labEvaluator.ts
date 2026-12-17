import { POLYMER_PROFILES, SimLifecycleState, type LabScenarioId } from '@lab/protocol';
import { type LabStoreState, transientTelemetry } from '../store/useLabStore';

export interface EvaluatedObjective {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface LabEvaluationResult {
  labId: LabScenarioId;
  passed: boolean;
  completedCount: number;
  totalCount: number;
  objectives: EvaluatedObjective[];
}

export function evaluateLabProgress(state: LabStoreState): LabEvaluationResult {
  const poly = POLYMER_PROFILES[state.slicer.polymer];
  const bedLeveled =
    state.machine.manualLevelingCompleted ||
    (state.machine.autoBedLevelingEnabled && state.bedMeshReady);
  const printedOrActive =
    state.slicedGcode.length > 0 &&
    (state.currentLayer >= 1 ||
      state.lifecycleState === SimLifecycleState.PRINTING ||
      state.lifecycleState === SimLifecycleState.FINISHING ||
      state.lifecycleState === SimLifecycleState.COOLDOWN ||
      state.lifecycleState === SimLifecycleState.COMPLETED);

  let objectives: EvaluatedObjective[] = [];

  if (state.activeLab === 'sandbox') {
    objectives = [
      {
        id: 'model',
        label: 'Load or upload a 3D model',
        passed: state.model !== null,
        detail: state.model ? state.model.name : 'Pending model load',
      },
      {
        id: 'slice',
        label: 'Slice geometry into Marlin G-code',
        passed: state.slicedGcode.length > 0,
        detail: state.slicedGcode.length > 0 ? `${state.totalLayers} layers` : 'Not sliced',
      },
      {
        id: 'print',
        label: 'Run print simulation',
        passed: printedOrActive,
        detail: printedOrActive ? 'Active / Completed' : 'Press Print',
      },
    ];
  } else if (state.activeLab === 'lab-1-bed-leveling') {
    objectives = [
      {
        id: 'home',
        label: 'Run G28 Homing sequence',
        passed: state.homedAtLeastOnce || Boolean(state.completedObjectives['home']),
        detail: state.homedAtLeastOnce ? 'Homed' : 'Click Home (G28)',
      },
      {
        id: 'level',
        label: 'Complete 4-corner manual leveling or G29 5x5 probe',
        passed: bedLeveled || Boolean(state.completedObjectives['level']),
        detail: bedLeveled ? 'Level calibrated' : 'Run G29 or Confirm 4-Corner',
      },
      {
        id: 'zoffset',
        label: 'Tune Z-offset within [-0.08, +0.05] mm',
        passed: state.machine.zOffsetMm >= -0.08 && state.machine.zOffsetMm <= 0.05,
        detail: `Current: ${state.machine.zOffsetMm.toFixed(2)} mm`,
      },
      {
        id: 'nospaghetti',
        label: 'Slice & print without bed detachment fault',
        passed: printedOrActive && !state.activeFaults.includes('bed_adhesion'),
        detail: state.activeFaults.includes('bed_adhesion')
          ? 'Bed adhesion fault active'
          : printedOrActive
            ? 'Adhesion nominal'
            : 'Slice & start print',
      },
    ];
  } else if (state.activeLab === 'lab-2-thermal-warping') {
    const isEngPolymer = state.slicer.polymer === 'ABS' || state.slicer.polymer === 'PETG';
    const maxFan = state.slicer.polymer === 'ABS' ? 25 : 50;
    const thermalOk =
      state.slicer.bedTempC >= poly.tgCelsius - 10 && state.slicer.fanPercent <= maxFan;

    objectives = [
      {
        id: 'eng_polymer',
        label: 'Select engineering polymer (ABS or PETG)',
        passed: isEngPolymer,
        detail: `Active: ${state.slicer.polymer} (Tg=${poly.tgCelsius}°C)`,
      },
      {
        id: 'thermal_tune',
        label: `Set Bed >= ${poly.tgCelsius - 10}°C and Fan <= ${maxFan}%`,
        passed: thermalOk,
        detail: `Bed=${state.slicer.bedTempC}°C, Fan=${state.slicer.fanPercent}%`,
      },
      {
        id: 'no_warp',
        label: 'Slice & print with zero corner warping defects',
        passed:
          printedOrActive &&
          !state.activeFaults.includes('warping') &&
          transientTelemetry.warpSeverity < 0.45,
        detail: state.activeFaults.includes('warping') ? 'Warping detected' : 'Thermal stress safe',
      },
    ];
  } else if (state.activeLab === 'lab-3-retraction-stringing') {
    const retractOk =
      state.slicer.retractionDistanceMm >= 4.0 &&
      state.slicer.retractionSpeedMmS >= 35 &&
      state.slicer.nozzleTempC <= 215;

    objectives = [
      {
        id: 'towers_loaded',
        label: 'Load Dual-Tower Retraction Test',
        passed: state.model?.name.toLowerCase().includes('stringing') ?? false,
        detail: state.model?.name ?? 'Pending',
      },
      {
        id: 'retract_tune',
        label: 'Tune retraction >= 4.0 mm @ >= 35 mm/s & nozzle <= 215°C',
        passed: retractOk,
        detail: `${state.slicer.retractionDistanceMm}mm @ ${state.slicer.retractionSpeedMmS}mm/s, ${state.slicer.nozzleTempC}°C`,
      },
      {
        id: 'no_stringing',
        label: 'Print dual towers with stringing severity < 0.15',
        passed:
          printedOrActive &&
          !state.activeFaults.includes('stringing') &&
          transientTelemetry.stringingSeverity < 0.15,
        detail: `Severity: ${transientTelemetry.stringingSeverity.toFixed(2)}`,
      },
    ];
  } else if (state.activeLab === 'lab-4-overhang-trees') {
    objectives = [
      {
        id: 'overhang_check',
        label: 'Inspect overhang faces above critical angle threshold',
        passed: (state.model?.overhangRatio ?? 0) > 0.05,
        detail: `Overhang: ${((state.model?.overhangRatio ?? 0) * 100).toFixed(1)}%`,
      },
      {
        id: 'trees_enabled',
        label: 'Enable Organic Tree Supports (lean <= 45°)',
        passed: state.slicer.supportsEnabled && state.slicer.treeBranchAngleDeg <= 45,
        detail: state.slicer.supportsEnabled ? `${state.slicer.treeBranchAngleDeg}° lean` : 'Disabled',
      },
      {
        id: 'trees_sliced',
        label: 'Slice with tree supports & avoid overhang sag fault',
        passed:
          state.slicedGcode.includes(';TYPE:SUPPORT') &&
          !state.activeFaults.includes('overhang_sag'),
        detail: state.slicedGcode.includes(';TYPE:SUPPORT')
          ? 'Tree support toolpaths emitted'
          : 'Slice with supports enabled',
      },
    ];
  } else if (state.activeLab === 'lab-5-infill-efficiency') {
    const gyroidOk =
      state.slicer.infillPattern === 'gyroid' &&
      state.slicer.infillDensityPercent >= 15 &&
      state.slicer.infillDensityPercent <= 25;
    const underBudget =
      state.slicingStatus === 'ready' &&
      state.estimatedFilamentGrams > 0 &&
      state.estimatedFilamentGrams <= 8.5;

    objectives = [
      {
        id: 'gyroid_range',
        label: 'Configure Gyroid infill between 15% and 25%',
        passed: gyroidOk,
        detail: `${state.slicer.infillPattern} @ ${state.slicer.infillDensityPercent}%`,
      },
      {
        id: 'mass_budget',
        label: 'Slice & keep estimated filament mass <= 8.5 g',
        passed: underBudget,
        detail:
          state.estimatedFilamentGrams > 0
            ? `${state.estimatedFilamentGrams.toFixed(1)} g`
            : 'Slice model',
      },
      {
        id: 'flow_safe',
        label: 'Maintain volumetric flow within polymer melt limit',
        passed:
          state.slicedGcode.length > 0 &&
          state.volumetricFlowMm3S <= poly.maxVolumetricFlowMm3S,
        detail: `Q = ${state.volumetricFlowMm3S.toFixed(2)} / ${poly.maxVolumetricFlowMm3S} mm³/s`,
      },
    ];
  } else if (state.activeLab === 'lab-6-fault-diagnosis') {
    const fixedParams =
      state.slicer.bedTempC >= 70 &&
      state.machine.zOffsetMm >= -0.08 &&
      state.machine.zOffsetMm <= 0.05 &&
      state.slicer.retractionDistanceMm >= 4.0 &&
      state.slicer.fanPercent <= 50 &&
      ((state.model?.overhangRatio ?? 0) <= 0.08 || state.slicer.supportsEnabled) &&
      state.slicedGcode.length > 0 &&
      state.activeFaults.length === 0;

    objectives = [
      {
        id: 'ai_consulted',
        label: 'Consult AI Lab Assistant for KB-grounded root cause',
        passed: Boolean(state.completedObjectives['ai_consulted']),
        detail: state.completedObjectives['ai_consulted'] ? 'Verified citations reviewed' : 'Open AI Lab Tutor',
      },
      {
        id: 'remediated',
        label: 'Fix root-cause thermal, Z-offset, retraction & support params',
        passed: fixedParams,
        detail: fixedParams ? 'All parameters remediated & sliced' : 'Adjust faulted settings & slice',
      },
      {
        id: 'report_exported',
        label: 'Export diagnostic .json report',
        passed: Boolean(state.completedObjectives['report_exported']),
        detail: state.completedObjectives['report_exported'] ? 'Report exported' : 'Click .json export',
      },
    ];
  }

  const completedCount = objectives.filter((o) => o.passed).length;
  return {
    labId: state.activeLab,
    passed: objectives.length > 0 && completedCount === objectives.length,
    completedCount,
    totalCount: objectives.length,
    objectives,
  };
}
