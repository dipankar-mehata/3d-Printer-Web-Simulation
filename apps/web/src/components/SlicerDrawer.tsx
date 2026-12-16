import * as Tabs from '@radix-ui/react-tabs';
import * as Slider from '@radix-ui/react-slider';
import * as Switch from '@radix-ui/react-switch';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  FileCode2,
  Flame,
  Home,
  Layers,
  Move,
  RefreshCw,
  RotateCw,
  Scale,
  SlidersHorizontal,
  Thermometer,
  TreePine,
  Wrench,
} from 'lucide-react';
import {
  POLYMER_PROFILES,
  type BedAdhesionType,
  type BedCornerOffsets,
  type FilamentFinish,
  type InfillPattern,
  type PolymerId,
} from '@lab/protocol';
import { SAMPLE_MODELS, useLabStore, type TransformMode } from '../store/useLabStore';

function SliderRow(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  testId?: string;
  onChange: (value: number) => void;
  onPointerActivity?: (active: boolean) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-[11px]">
        <span className="font-medium text-[#52525B]">{props.label}</span>
        <span className="font-mono text-[11px] font-medium text-[#111113] tabular-nums">
          {props.value}
          {props.unit ?? ''}
        </span>
      </div>
      <Slider.Root
        data-testid={props.testId}
        className="relative flex h-4 w-full touch-none select-none items-center"
        value={[props.value]}
        min={props.min}
        max={props.max}
        step={props.step}
        onPointerDown={() => props.onPointerActivity?.(true)}
        onPointerUp={() => props.onPointerActivity?.(false)}
        onValueCommit={() => props.onPointerActivity?.(false)}
        onValueChange={(vals) => {
          const v = vals[0];
          if (v !== undefined) props.onChange(v);
        }}
      >
        <Slider.Track className="relative h-[3px] grow rounded-full bg-[#E4E4E7]">
          <Slider.Range className="absolute h-full rounded-full bg-[#111113]" />
        </Slider.Track>
        <Slider.Thumb className="block h-3.5 w-3.5 rounded-full border border-[#111113]/20 bg-white shadow-sm ring-1 ring-black/5 transition hover:scale-110 focus:outline-none focus:ring-2 focus:ring-[#111113]" />
      </Slider.Root>
    </div>
  );
}

const FINISH_OPTIONS: { id: FilamentFinish; label: string; hex: string }[] = [
  { id: 'off-white', label: 'Off-White', hex: '#F3F2ED' },
  { id: 'cool-gray', label: 'Cool Gray', hex: '#9CA3AF' },
  { id: 'charcoal', label: 'Charcoal', hex: '#2A2C32' },
];

export function SlicerDrawer() {
  const open = useLabStore((s) => s.leftDrawerOpen);
  const setOpen = useLabStore((s) => s.setLeftDrawerOpen);

  const model = useLabStore((s) => s.model);
  const transform = useLabStore((s) => s.transform);
  const transformMode = useLabStore((s) => s.transformMode);
  const slicer = useLabStore((s) => s.slicer);
  const machine = useLabStore((s) => s.machine);
  const slicingStatus = useLabStore((s) => s.slicingStatus);
  const totalLayers = useLabStore((s) => s.totalLayers);
  const estimatedDurationSec = useLabStore((s) => s.estimatedDurationSec);
  const estimatedFilamentGrams = useLabStore((s) => s.estimatedFilamentGrams);
  const nozzlePoseMm = useLabStore((s) => s.nozzlePoseMm);
  const viewportActions = useLabStore((s) => s.viewportActions);

  const isCustomGcode = useLabStore((s) => s.isCustomGcode);
  const customGcodeName = useLabStore((s) => s.customGcodeName);
  const customGcodeDialect = useLabStore((s) => s.customGcodeDialect);
  const customGcodeBoundsMm = useLabStore((s) => s.customGcodeBoundsMm);
  const customGcodeOutOfBounds = useLabStore((s) => s.customGcodeOutOfBounds);

  const setTransformMode = useLabStore((s) => s.setTransformMode);
  const setTransform = useLabStore((s) => s.setTransform);
  const setSlicerParam = useLabStore((s) => s.setSlicerParam);
  const setPolymer = useLabStore((s) => s.setPolymer);
  const setFilamentFinish = useLabStore((s) => s.setFilamentFinish);
  const setInfillPattern = useLabStore((s) => s.setInfillPattern);
  const setAdhesionType = useLabStore((s) => s.setAdhesionType);
  const setMachineConfig = useLabStore((s) => s.setMachineConfig);
  const setBedCornerOffset = useLabStore((s) => s.setBedCornerOffset);
  const stepZOffset = useLabStore((s) => s.stepZOffset);
  const setOverhangInspecting = useLabStore((s) => s.setOverhangInspecting);

  if (!open) {
    return (
      <div className="pointer-events-none fixed left-4 top-[72px] z-10">
        <button
          type="button"
          onClick={() => setOpen(true)}
          title="Open Print Settings"
          className="pointer-events-auto flex items-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-white/82 px-3 py-2 text-[11px] font-medium text-[#111113] shadow-sm backdrop-blur-xl transition hover:bg-white"
        >
          <SlidersHorizontal className="h-3.5 w-3.5 text-[#52525B]" />
          <span>Print Setup</span>
          <ChevronRight className="h-3.5 w-3.5 text-[#71717A]" />
        </button>
      </div>
    );
  }

  const updateTransformField = (
    group: 'positionMm' | 'rotationDeg' | 'scale',
    axisIdx: 0 | 1 | 2,
    rawVal: string,
  ) => {
    const val = Number.parseFloat(rawVal);
    if (!Number.isFinite(val)) return;
    const next = {
      positionMm: [...transform.positionMm] as [number, number, number],
      rotationDeg: [...transform.rotationDeg] as [number, number, number],
      scale: [...transform.scale] as [number, number, number],
    };
    next[group][axisIdx] = val;
    setTransform(next);
    viewportActions?.applyTransform(next);
  };

  const polymerProfile = POLYMER_PROFILES[slicer.polymer];

  const branchDensityMode =
    slicer.treeMergeDistanceMm <= 3.5
      ? 'dense'
      : slicer.treeMergeDistanceMm >= 6.5
        ? 'sparse'
        : 'balanced';

  const setBranchDensity = (mode: 'sparse' | 'balanced' | 'dense') => {
    if (mode === 'sparse') {
      setSlicerParam('treeMergeDistanceMm', 7.0);
      setSlicerParam('treeTipDiameterMm', 1.8);
    } else if (mode === 'balanced') {
      setSlicerParam('treeMergeDistanceMm', 4.5);
      setSlicerParam('treeTipDiameterMm', 1.4);
    } else {
      setSlicerParam('treeMergeDistanceMm', 2.8);
      setSlicerParam('treeTipDiameterMm', 1.1);
    }
  };

  return (
    <aside className="fixed bottom-[76px] left-4 top-[72px] z-10 flex w-[296px] flex-col overflow-hidden rounded-2xl border border-[#E4E4E7] bg-white/82 text-xs text-[#111113] shadow-sm backdrop-blur-xl">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[#E4E4E7] px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-3.5 w-3.5 text-[#52525B]" />
          <span className="text-[11px] font-semibold tracking-tight text-[#111113]">
            Print Setup
          </span>
        </div>
        <button
          type="button"
          onClick={() => setOpen(false)}
          title="Collapse Print Setup"
          className="rounded-lg p-1 text-[#71717A] transition hover:bg-[#F3F4F6] hover:text-[#111113]"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
      </div>

      {/* Custom G-Code Loaded Mode */}
      {isCustomGcode ? (
        <div
          data-testid="custom-gcode-card"
          className="flex flex-1 flex-col justify-between overflow-y-auto p-3.5 space-y-4"
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#111113] px-2.5 py-1 text-[10px] font-semibold text-white">
                <FileCode2 className="h-3 w-3" />
                Custom G-Code Loaded
              </span>
              {customGcodeDialect && (
                <span className="rounded-md border border-[#E4E4E7] bg-[#F3F4F6] px-2 py-0.5 font-mono text-[10px] uppercase text-[#52525B]">
                  {customGcodeDialect}
                </span>
              )}
            </div>

            <div className="rounded-xl border border-[#E4E4E7] bg-white p-3 space-y-2">
              <div className="truncate font-medium text-[#111113]">{customGcodeName ?? 'Uploaded Toolpath'}</div>
              <div className="grid grid-cols-2 gap-2 text-[11px] text-[#52525B] tabular-nums">
                <div>
                  <div className="text-[10px] text-[#71717A]">Layers</div>
                  <div className="font-semibold text-[#111113]">{totalLayers}</div>
                </div>
                <div>
                  <div className="text-[10px] text-[#71717A]">Est. Time</div>
                  <div className="font-semibold text-[#111113]">
                    {Math.floor(estimatedDurationSec / 60)}m {String(Math.floor(estimatedDurationSec % 60)).padStart(2, '0')}s
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[#71717A]">Filament</div>
                  <div className="font-semibold text-[#111113]">{estimatedFilamentGrams.toFixed(1)} g</div>
                </div>
                <div>
                  <div className="text-[10px] text-[#71717A]">Footprint</div>
                  <div className="font-mono text-[10px] text-[#111113]">
                    {customGcodeBoundsMm
                      ? `${Math.round(customGcodeBoundsMm[3] - customGcodeBoundsMm[0])}×${Math.round(customGcodeBoundsMm[4] - customGcodeBoundsMm[1])}×${Math.round(customGcodeBoundsMm[5])}mm`
                      : '--'}
                  </div>
                </div>
              </div>
            </div>

            {customGcodeOutOfBounds && (
              <div className="rounded-xl border border-[#B45309]/30 bg-amber-50/70 p-3 space-y-2">
                <div className="flex items-start gap-1.5 text-[11px] font-medium text-[#92400E]">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>G-code coordinates extend outside the 220 × 220 mm bed.</span>
                </div>
                <button
                  type="button"
                  data-testid="autocenter-gcode-btn"
                  onClick={() => viewportActions?.autoCenterCustomGcode()}
                  className="w-full rounded-lg bg-[#111113] py-1.5 text-[11px] font-medium text-white hover:bg-[#27272A]"
                >
                  Auto-Center to Bed
                </button>
              </div>
            )}

            {/* Filament visual finish still works cleanly on imported G-code */}
            <div className="rounded-xl border border-[#E4E4E7] bg-[#F3F4F6]/60 p-2.5 space-y-1.5">
              <div className="text-[10px] font-medium text-[#71717A]">Filament Finish</div>
              <div className="grid grid-cols-3 gap-1">
                {FINISH_OPTIONS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFilamentFinish(f.id)}
                    className={`flex items-center justify-center gap-1.5 rounded-lg border py-1 text-[10px] font-medium transition ${
                      slicer.filamentFinish === f.id
                        ? 'border-[#111113] bg-white text-[#111113] shadow-xs'
                        : 'border-transparent bg-transparent text-[#52525B] hover:bg-white/70'
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full border border-black/15"
                      style={{ backgroundColor: f.hex }}
                    />
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <button
            type="button"
            data-testid="exit-custom-gcode-btn"
            onClick={() => viewportActions?.exitCustomGcodeMode()}
            className="w-full rounded-xl border border-[#E4E4E7] bg-white py-2 text-[11px] font-medium text-[#52525B] transition hover:bg-[#F3F4F6] hover:text-[#111113]"
          >
            Return to 3D Model Slicer
          </button>
        </div>
      ) : (
        <Tabs.Root defaultValue="simple" className="flex min-h-0 flex-1 flex-col">
          <div className="border-b border-[#E4E4E7] px-3 py-2">
            <Tabs.List className="grid grid-cols-2 rounded-xl bg-[#F3F4F6] p-0.5">
              <Tabs.Trigger
                value="simple"
                data-testid="tab-simple"
                className="flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11px] font-medium text-[#71717A] transition data-[state=active]:bg-white data-[state=active]:text-[#111113] data-[state=active]:shadow-xs"
              >
                <SlidersHorizontal className="h-3 w-3" />
                Simple
              </Tabs.Trigger>
              <Tabs.Trigger
                value="advanced"
                data-testid="tab-advanced"
                className="flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11px] font-medium text-[#71717A] transition data-[state=active]:bg-white data-[state=active]:text-[#111113] data-[state=active]:shadow-xs"
              >
                <Wrench className="h-3 w-3" />
                Advanced
              </Tabs.Trigger>
            </Tabs.List>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-3.5 space-y-4">
            {/* SIMPLE TAB: Uncluttered Beginner-First Print Controls */}
            <Tabs.Content value="simple" className="space-y-4 focus:outline-none">
              {/* Model Benchmark Quick Pick + Monochromatic Filament Finish */}
              <div className="space-y-2.5 rounded-xl border border-[#E4E4E7] bg-[#F3F4F6]/65 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#71717A]">
                    Model
                  </span>
                  <span className="font-mono text-[10px] text-[#71717A] tabular-nums">
                    {model ? `${model.triangleCount} tris` : '--'}
                  </span>
                </div>
                <select
                  aria-label="Sample Benchmark Model"
                  data-testid="sample-model-selector"
                  value={SAMPLE_MODELS.find((m) => m.name === model?.name)?.id ?? ''}
                  onChange={(e) => {
                    const found = SAMPLE_MODELS.find((m) => m.id === e.target.value);
                    if (found && viewportActions) {
                      void viewportActions.loadSampleModel(found.url, found.name);
                    }
                  }}
                  className="w-full rounded-lg border border-[#E4E4E7] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#111113] focus:border-[#111113] focus:outline-none"
                >
                  <option value="" disabled>
                    Select Sample STL
                  </option>
                  {SAMPLE_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>

                <div className="grid grid-cols-3 gap-1 pt-0.5">
                  {FINISH_OPTIONS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      data-testid={`finish-${f.id}`}
                      onClick={() => setFilamentFinish(f.id)}
                      className={`flex items-center justify-center gap-1 rounded-lg border py-1 text-[10px] font-medium transition ${
                        slicer.filamentFinish === f.id
                          ? 'border-[#111113] bg-white text-[#111113] shadow-xs'
                          : 'border-transparent text-[#52525B] hover:bg-white/70'
                      }`}
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-full border border-black/20"
                        style={{ backgroundColor: f.hex }}
                      />
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Material Preset */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-[#52525B]">Material</span>
                  <span className="font-mono text-[10px] text-[#71717A] tabular-nums">
                    Tg {polymerProfile.tgCelsius}°C
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1 rounded-xl bg-[#F3F4F6] p-1">
                  {(['PLA', 'PETG', 'ABS', 'TPU'] as PolymerId[]).map((poly) => (
                    <button
                      key={poly}
                      type="button"
                      data-testid={`polymer-${poly}`}
                      onClick={() => setPolymer(poly)}
                      className={`rounded-lg py-1 text-[11px] font-medium transition ${
                        slicer.polymer === poly
                          ? 'bg-[#111113] text-white shadow-xs'
                          : 'text-[#52525B] hover:text-[#111113]'
                      }`}
                    >
                      {poly}
                    </button>
                  ))}
                </div>
              </div>

              {/* Layer Quality Presets + Slider */}
              <div className="space-y-2.5 rounded-xl border border-[#E4E4E7] bg-[#F3F4F6]/65 p-2.5">
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-white p-0.5 border border-[#E4E4E7]">
                  {(
                    [
                      ['Fine', 0.12, 'quality-fine'],
                      ['Standard', 0.2, 'quality-standard'],
                      ['Draft', 0.28, 'quality-draft'],
                    ] as const
                  ).map(([label, height, tid]) => (
                    <button
                      key={label}
                      type="button"
                      data-testid={tid}
                      onClick={() => setSlicerParam('layerHeightMm', height)}
                      className={`rounded-md py-1 text-[10px] font-medium transition ${
                        Math.abs(slicer.layerHeightMm - height) < 0.015
                          ? 'bg-[#111113] text-white'
                          : 'text-[#52525B] hover:text-[#111113]'
                      }`}
                    >
                      {label} {height.toFixed(2)}
                    </button>
                  ))}
                </div>
                <SliderRow
                  label="Layer Height"
                  value={slicer.layerHeightMm}
                  min={0.08}
                  max={0.32}
                  step={0.04}
                  unit=" mm"
                  testId="layer-height-slider"
                  onChange={(v) => setSlicerParam('layerHeightMm', Math.round(v * 100) / 100)}
                />
              </div>

              {/* Infill Density & Pattern */}
              <div className="space-y-2.5 rounded-xl border border-[#E4E4E7] bg-[#F3F4F6]/65 p-2.5">
                <SliderRow
                  label="Infill Density"
                  value={slicer.infillDensityPercent}
                  min={0}
                  max={100}
                  step={5}
                  unit="%"
                  testId="infill-density-slider"
                  onChange={(v) => setSlicerParam('infillDensityPercent', v)}
                />
                <div className="grid grid-cols-4 gap-1 rounded-lg bg-white p-0.5 border border-[#E4E4E7]">
                  {(['grid', 'gyroid', 'cubic', 'lines'] as InfillPattern[]).map((pat) => (
                    <button
                      key={pat}
                      type="button"
                      data-testid={`infill-${pat}`}
                      onClick={() => setInfillPattern(pat)}
                      className={`rounded-md py-1 capitalize text-[10px] font-medium transition ${
                        slicer.infillPattern === pat
                          ? 'bg-[#111113] text-white'
                          : 'text-[#52525B] hover:text-[#111113]'
                      }`}
                    >
                      {pat}
                    </button>
                  ))}
                </div>
              </div>

              {/* Organic Tree Supports */}
              <div
                className="space-y-2.5 rounded-xl border border-[#E4E4E7] bg-[#F3F4F6]/65 p-2.5"
                onMouseEnter={() => setOverhangInspecting(true)}
                onMouseLeave={() => setOverhangInspecting(false)}
              >
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[11px] font-medium text-[#111113]">
                    <TreePine className="h-3.5 w-3.5 text-[#52525B]" />
                    Organic Tree Supports
                  </span>
                  <Switch.Root
                    data-testid="tree-supports-toggle"
                    checked={slicer.supportsEnabled}
                    onCheckedChange={(checked) => setSlicerParam('supportsEnabled', checked)}
                    className="relative h-5 w-9 rounded-full bg-[#D4D4D8] transition data-[state=checked]:bg-[#111113]"
                  >
                    <Switch.Thumb className="block h-4 w-4 translate-x-0.5 rounded-full bg-white shadow-xs transition data-[state=checked]:translate-x-4" />
                  </Switch.Root>
                </div>

                <SliderRow
                  label="Overhang Angle"
                  value={slicer.overhangThresholdDeg}
                  min={15}
                  max={80}
                  step={1}
                  unit="°"
                  testId="overhang-threshold-slider"
                  onPointerActivity={(active) => setOverhangInspecting(active)}
                  onChange={(v) => setSlicerParam('overhangThresholdDeg', v)}
                />

                {slicer.supportsEnabled && (
                  <div className="space-y-1 pt-0.5">
                    <div className="text-[10px] font-medium text-[#71717A]">Branch Density</div>
                    <div className="grid grid-cols-3 gap-1 rounded-lg border border-[#E4E4E7] bg-white p-0.5">
                      {(['sparse', 'balanced', 'dense'] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setBranchDensity(mode)}
                          className={`rounded-md py-1 capitalize text-[10px] font-medium transition ${
                            branchDensityMode === mode
                              ? 'bg-[#111113] text-white'
                              : 'text-[#52525B] hover:text-[#111113]'
                          }`}
                        >
                          {mode}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Bed Adhesion */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-[#52525B]">Bed Adhesion</div>
                <div className="grid grid-cols-4 gap-1 rounded-xl bg-[#F3F4F6] p-1">
                  {(['none', 'skirt', 'brim', 'raft'] as BedAdhesionType[]).map((adh) => (
                    <button
                      key={adh}
                      type="button"
                      data-testid={`adhesion-${adh}`}
                      onClick={() => setAdhesionType(adh)}
                      className={`rounded-lg py-1 capitalize text-[11px] font-medium transition ${
                        slicer.adhesionType === adh
                          ? 'bg-[#111113] text-white shadow-xs'
                          : 'text-[#52525B] hover:text-[#111113]'
                      }`}
                    >
                      {adh}
                    </button>
                  ))}
                </div>
              </div>

              {/* Temperatures */}
              <div className="space-y-2.5 rounded-xl border border-[#E4E4E7] bg-[#F3F4F6]/65 p-2.5">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#52525B]">
                  <Thermometer className="h-3.5 w-3.5 text-[#B45309]" />
                  <span>Temperatures</span>
                </div>
                <SliderRow
                  label="Nozzle"
                  value={slicer.nozzleTempC}
                  min={170}
                  max={275}
                  step={5}
                  unit="°C"
                  onChange={(v) => setSlicerParam('nozzleTempC', v)}
                />
                <SliderRow
                  label="Heated Bed"
                  value={slicer.bedTempC}
                  min={0}
                  max={115}
                  step={5}
                  unit="°C"
                  onChange={(v) => setSlicerParam('bedTempC', v)}
                />
              </div>
            </Tabs.Content>

            {/* ADVANCED TAB: Machine Calibration, Leveling, Retraction, Fan & Transforms */}
            <Tabs.Content value="advanced" className="space-y-4 focus:outline-none">
              {/* Machine Calibration */}
              <div className="space-y-2.5 rounded-xl border border-[#E4E4E7] bg-[#F3F4F6]/65 p-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[#111113]">
                    Bed Leveling (G28 / G29)
                  </span>
                  <Switch.Root
                    checked={machine.autoBedLevelingEnabled}
                    onCheckedChange={(checked) =>
                      setMachineConfig({ autoBedLevelingEnabled: checked })
                    }
                    className="relative h-5 w-9 rounded-full bg-[#D4D4D8] transition data-[state=checked]:bg-[#111113]"
                  >
                    <Switch.Thumb className="block h-4 w-4 translate-x-0.5 rounded-full bg-white shadow-xs transition data-[state=checked]:translate-x-4" />
                  </Switch.Root>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    data-testid="home-g28-btn"
                    onClick={() => viewportActions?.runCalibration('home')}
                    className="flex items-center justify-center gap-1 rounded-lg border border-[#E4E4E7] bg-white py-1.5 text-[11px] font-medium text-[#111113] hover:bg-[#F3F4F6]"
                  >
                    <Home className="h-3.5 w-3.5 text-[#52525B]" />
                    Home (G28)
                  </button>
                  <button
                    type="button"
                    data-testid="probe-g29-btn"
                    onClick={() => viewportActions?.runCalibration('g29_probe')}
                    className="flex items-center justify-center gap-1 rounded-lg border border-[#E4E4E7] bg-white py-1.5 text-[11px] font-medium text-[#111113] hover:bg-[#F3F4F6]"
                  >
                    <Crosshair className="h-3.5 w-3.5 text-[#52525B]" />
                    Probe (G29)
                  </button>
                </div>

                <div className="space-y-1.5 border-t border-[#E4E4E7] pt-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-[#52525B]">Z-Offset Microstep</span>
                    <span
                      data-testid="z-offset-readout"
                      className="font-mono font-semibold text-[#111113] tabular-nums"
                    >
                      {machine.zOffsetMm >= 0
                        ? `+${machine.zOffsetMm.toFixed(2)}`
                        : machine.zOffsetMm.toFixed(2)}{' '}
                      mm
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {[-0.05, -0.01, 0.01, 0.05].map((delta) => (
                      <button
                        key={delta}
                        type="button"
                        onClick={() => stepZOffset(delta)}
                        className="rounded-lg border border-[#E4E4E7] bg-white py-1 font-mono text-[10px] font-medium text-[#111113] hover:bg-[#F3F4F6]"
                      >
                        {delta > 0 ? `+${delta}` : delta}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* 4-Corner Manual Screw Level */}
              <div className="space-y-2 rounded-xl border border-[#E4E4E7] bg-[#F3F4F6]/65 p-2.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-[#111113]">4-Corner Screw Level</span>
                  <span className="font-mono text-[10px] text-[#71717A]">
                    {machine.manualLevelingCompleted ? 'Leveled' : 'Unleveled'}
                  </span>
                </div>
                {(
                  [
                    ['frontLeftMm', 'Front Left'],
                    ['frontRightMm', 'Front Right'],
                    ['backLeftMm', 'Back Left'],
                    ['backRightMm', 'Back Right'],
                  ] as [keyof BedCornerOffsets, string][]
                ).map(([corner, label]) => (
                  <SliderRow
                    key={corner}
                    label={label}
                    value={machine.bedCornerOffsets[corner]}
                    min={-0.5}
                    max={0.5}
                    step={0.05}
                    unit=" mm"
                    onChange={(v) => setBedCornerOffset(corner, Math.round(v * 100) / 100)}
                  />
                ))}
                <button
                  type="button"
                  onClick={() => viewportActions?.runCalibration('manual_level')}
                  className="w-full rounded-lg border border-[#E4E4E7] bg-white py-1.5 text-[11px] font-medium text-[#111113] hover:bg-[#F3F4F6]"
                >
                  Confirm 4-Corner Paper Test
                </button>
              </div>

              {/* Extrusion, Fan & Retraction */}
              <div className="space-y-2.5 rounded-xl border border-[#E4E4E7] bg-[#F3F4F6]/65 p-2.5">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#111113]">
                  <Flame className="h-3.5 w-3.5 text-[#52525B]" />
                  <span>Extrusion &amp; Cooling</span>
                </div>
                <SliderRow
                  label="Wall Perimeters"
                  value={slicer.wallCount}
                  min={1}
                  max={6}
                  step={1}
                  onChange={(v) => setSlicerParam('wallCount', v)}
                />
                <SliderRow
                  label="Print Speed"
                  value={slicer.printSpeedMmS}
                  min={15}
                  max={160}
                  step={5}
                  unit=" mm/s"
                  onChange={(v) => setSlicerParam('printSpeedMmS', v)}
                />
                <SliderRow
                  label="Part Cooling Fan"
                  value={slicer.fanPercent}
                  min={0}
                  max={100}
                  step={5}
                  unit="%"
                  onChange={(v) => setSlicerParam('fanPercent', v)}
                />
                <SliderRow
                  label="Retraction Distance"
                  value={slicer.retractionDistanceMm}
                  min={0}
                  max={10}
                  step={0.2}
                  unit=" mm"
                  onChange={(v) => setSlicerParam('retractionDistanceMm', Math.round(v * 10) / 10)}
                />
                <SliderRow
                  label="Retraction Speed"
                  value={slicer.retractionSpeedMmS}
                  min={10}
                  max={80}
                  step={5}
                  unit=" mm/s"
                  onChange={(v) => setSlicerParam('retractionSpeedMmS', v)}
                />
                {slicer.supportsEnabled && (
                  <SliderRow
                    label="Tree Max Lean Angle"
                    value={slicer.treeBranchAngleDeg}
                    min={15}
                    max={45}
                    step={1}
                    unit="°"
                    onChange={(v) => setSlicerParam('treeBranchAngleDeg', v)}
                  />
                )}
              </div>

              {/* Transform & Overhang Metrics */}
              <div className="space-y-2.5 rounded-xl border border-[#E4E4E7] bg-[#F3F4F6]/65 p-2.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-[#111113]">Model Transform</span>
                  <span
                    data-testid="overhang-ratio-readout"
                    className="font-mono text-[10px] text-[#52525B] tabular-nums"
                  >
                    Overhang {((model?.overhangRatio ?? 0) * 100).toFixed(1)}%
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      ['translate', 'Move', Move],
                      ['rotate', 'Rotate', RotateCw],
                      ['scale', 'Scale', Scale],
                    ] as const
                  ).map(([mode, label, Icon]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setTransformMode(mode as TransformMode)}
                      className={`flex items-center justify-center gap-1 rounded-lg border py-1 text-[10px] font-medium ${
                        transformMode === mode
                          ? 'border-[#111113] bg-[#111113] text-white'
                          : 'border-[#E4E4E7] bg-white text-[#52525B]'
                      }`}
                    >
                      <Icon className="h-3 w-3" />
                      {label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  data-testid="lay-flat-btn"
                  onClick={() => viewportActions?.layFlatOnBed()}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white py-1.5 text-[11px] font-medium text-[#111113] hover:bg-[#F3F4F6]"
                >
                  <Layers className="h-3.5 w-3.5 text-[#52525B]" />
                  Lay Flat on Face (MinZ = 0)
                </button>
                {(
                  [
                    ['positionMm', 'Position (mm)', 1],
                    ['rotationDeg', 'Rotation (°)', 5],
                    ['scale', 'Scale (×)', 0.1],
                  ] as const
                ).map(([group, title, step]) => (
                  <div key={group} className="space-y-1">
                    <div className="text-[10px] text-[#71717A]">{title}</div>
                    <div className="grid grid-cols-3 gap-1">
                      {(['X', 'Y', 'Z'] as const).map((axis, idx) => (
                        <label
                          key={axis}
                          className="flex items-center rounded-lg border border-[#E4E4E7] bg-white px-1.5 py-1"
                        >
                          <span className="mr-1 text-[9px] text-[#71717A]">{axis}</span>
                          <input
                            type="number"
                            step={step}
                            value={transform[group][idx as 0 | 1 | 2]}
                            onChange={(e) =>
                              updateTransformField(group, idx as 0 | 1 | 2, e.target.value)
                            }
                            className="w-full bg-transparent font-mono text-[10px] text-[#111113] tabular-nums focus:outline-none"
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              {/* Manual Axis Jog */}
              <div className="space-y-2 rounded-xl border border-[#E4E4E7] bg-[#F3F4F6]/65 p-2.5">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="font-semibold text-[#111113]">Manual Axis Jog</span>
                  <span className="font-mono text-[#71717A] tabular-nums">
                    {nozzlePoseMm.map((n) => n.toFixed(1)).join(', ')}
                  </span>
                </div>
                {(['X', 'Y', 'Z', 'E'] as const).map((axis) => (
                  <div key={axis} className="grid grid-cols-5 items-center gap-1">
                    <span className="font-mono text-[11px] font-semibold text-[#52525B]">{axis}</span>
                    {[-10, -1, 1, 10].map((d) => (
                      <button
                        key={d}
                        type="button"
                        data-testid={`jog-${axis}-${d}`}
                        onClick={() => viewportActions?.jogAxis(axis, d)}
                        className="rounded-md border border-[#E4E4E7] bg-white py-1 font-mono text-[10px] text-[#111113] hover:bg-[#F3F4F6]"
                      >
                        {d > 0 ? `+${d}` : d}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </Tabs.Content>
          </div>

          {/* Subtle Auto-Sync Footer */}
          <div className="flex items-center justify-between border-t border-[#E4E4E7] bg-[#F3F4F6]/80 px-3.5 py-2 text-[11px]">
            <div data-testid="reactive-slice-status" className="min-w-0 truncate text-[#52525B] tabular-nums">
              {slicingStatus === 'slicing'
                ? 'Updating toolpaths...'
                : totalLayers > 0
                  ? `${totalLayers} layers · ${Math.floor(estimatedDurationSec / 60)}m ${String(Math.floor(estimatedDurationSec % 60)).padStart(2, '0')}s · ${estimatedFilamentGrams.toFixed(1)}g`
                  : 'Ready to slice'}
            </div>
            <button
              type="button"
              data-testid="slice-btn"
              disabled={slicingStatus === 'slicing' || !model}
              onClick={() => viewportActions?.startSlice()}
              title="Force Re-Slice Now"
              className="ml-2 inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#E4E4E7] bg-white px-2 py-1 text-[10px] font-medium text-[#111113] transition hover:bg-[#F3F4F6] disabled:opacity-40"
            >
              <RefreshCw className={`h-3 w-3 ${slicingStatus === 'slicing' ? 'animate-spin' : ''}`} />
              <span>{slicingStatus === 'slicing' ? 'Syncing' : 'Re-slice'}</span>
            </button>
          </div>
        </Tabs.Root>
      )}
    </aside>
  );
}
