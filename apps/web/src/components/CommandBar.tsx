import { memo, useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  Activity,
  Bot,
  Box,
  ChevronDown,
  Download,
  GraduationCap,
  HardDrive,
  Moon,
  Pause,
  Play,
  RotateCcw,
  Sun,
  Upload,
} from 'lucide-react';
import { strToU8, zipSync } from 'fflate';
import {
  PRINTER_PROCESS_LABELS,
  type LabScenarioId,
  type PrinterProcessType,
} from '@lab/protocol';
import { evaluateLabProgress } from '../diagnostics/labEvaluator';
import {
  buildSanitizedTelemetrySnapshot,
  LAB_DEFINITIONS,
  useLabStore,
} from '../store/useLabStore';

export const CommandBar = memo(function CommandBar() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);

  const activeLab = useLabStore((s) => s.activeLab);
  const printerProcess = useLabStore((s) => s.printerProcess);
  const setPrinterProcess = useLabStore((s) => s.setPrinterProcess);
  const slsConfig = useLabStore((s) => s.slsConfig);
  const slaConfig = useLabStore((s) => s.slaConfig);
  const crossOriginIsolated = useLabStore((s) => s.crossOriginIsolated);
  const rendererBackend = useLabStore((s) => s.rendererBackend);
  const playing = useLabStore((s) => s.playing);
  const speedMultiplier = useLabStore((s) => s.speedMultiplier);
  const slicingStatus = useLabStore((s) => s.slicingStatus);
  const slicingProgress = useLabStore((s) => s.slicingProgress);
  const postPrintStage = useLabStore((s) => s.postPrintStage);
  const currentLayer = useLabStore((s) => s.currentLayer);
  const model = useLabStore((s) => s.model);
  const isCustomGcode = useLabStore((s) => s.isCustomGcode);
  const themeMode = useLabStore((s) => s.themeMode);
  const rightDrawerOpen = useLabStore((s) => s.rightDrawerOpen);
  const chatDrawerOpen = useLabStore((s) => s.chatDrawerOpen);
  const nozzleTempActual = useLabStore((s) => s.nozzleTempActual);
  const bedTempActual = useLabStore((s) => s.bedTempActual);
  const activeFaults = useLabStore((s) => s.activeFaults);
  const completedObjectives = useLabStore((s) => s.completedObjectives);
  const viewportActions = useLabStore((s) => s.viewportActions);

  const setActiveLab = useLabStore((s) => s.setActiveLab);
  const setStorageModalOpen = useLabStore((s) => s.setStorageModalOpen);
  const setRightDrawerOpen = useLabStore((s) => s.setRightDrawerOpen);
  const setChatDrawerOpen = useLabStore((s) => s.setChatDrawerOpen);
  const toggleThemeMode = useLabStore((s) => s.toggleThemeMode);
  const startTutorial = useLabStore((s) => s.startTutorial);
  const resetSession = useLabStore((s) => s.resetSession);
  const labEval = evaluateLabProgress(useLabStore.getState());
  void completedObjectives;

  useEffect(() => {
    if (!exportMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [exportMenuOpen]);

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !viewportActions) return;
    await viewportActions.loadUploadedFile(file);
    e.target.value = '';
  };

  const triggerDownload = (filename: string, data: Uint8Array | string, mime: string) => {
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportGcode = () => {
    const state = useLabStore.getState();
    const content =
      state.slicedGcode ||
      `; 3D Printing Virtual Lab Export (${state.slicer.polymer})\nG28\nM104 S${state.slicer.nozzleTempC}\nM140 S${state.slicer.bedTempC}\n`;
    triggerDownload(`${state.model?.name.replace(/\s+/g, '_') ?? 'print'}.gcode`, content, 'text/plain');
    setExportMenuOpen(false);
  };

  const handleExportDiagnosticJson = () => {
    const state = useLabStore.getState();
    state.markObjectiveComplete('report_exported');
    const updatedState = useLabStore.getState();
    const report = {
      exportedAt: new Date().toISOString(),
      labScenario: updatedState.activeLab,
      telemetry: buildSanitizedTelemetrySnapshot(updatedState),
      slicerParams: updatedState.slicer,
      machineConfig: updatedState.machine,
      modelMetadata: updatedState.model,
      diagnostics: updatedState.diagnostics,
      completedObjectives: updatedState.completedObjectives,
    };
    triggerDownload(
      `lab-diagnostic-report-${updatedState.activeLab}.json`,
      JSON.stringify(report, null, 2),
      'application/json',
    );
    setExportMenuOpen(false);
  };

  const handleExport3mfArchive = () => {
    const state = useLabStore.getState();
    const bounds = state.model?.boundsPrinterMm ?? [0, 0, 0, 0, 0, 0];
    const modelXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <metadata name="Title">${state.model?.name ?? 'VirtualLabModel'}</metadata>
  <metadata name="Application">3D Printing Virtual Lab</metadata>
  <metadata name="TriangleCount">${state.model?.triangleCount ?? 0}</metadata>
  <metadata name="BoundsMm">${bounds.map((v) => v.toFixed(2)).join(',')}</metadata>
  <resources><object id="1" type="model"><mesh><vertices/><triangles/></mesh></object></resources>
  <build><item objectid="1"/></build>
</model>`;
    const zipped = zipSync({
      '[Content_Types].xml': strToU8(
        '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>',
      ),
      '3D/3dmodel.model': strToU8(modelXml),
      'Metadata/lab_settings.json': strToU8(
        JSON.stringify({ slicer: state.slicer, machine: state.machine }, null, 2),
      ),
    });
    triggerDownload(
      `${state.model?.name.replace(/\s+/g, '_') ?? 'lab-project'}.3mf`,
      zipped,
      'application/vnd.ms-package.3dmanufacturing-3dmodel+xml',
    );
    setExportMenuOpen(false);
  };

  const canPrint = isCustomGcode || Boolean(model);
  const workflowStep: 1 | 2 | 3 =
    postPrintStage !== 'none'
      ? 3
      : playing || currentLayer > 0
        ? 2
        : 1;

  return (
    <header className="relative z-50 w-full shrink-0 px-2.5 pt-2 sm:px-3">
      <div className="relative mx-auto flex min-h-11 w-full max-w-[1680px] flex-wrap items-center justify-between gap-1.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs shadow-sm backdrop-blur-xl">
        {/* Left: Brand + Lab Scenario */}
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex shrink-0 items-center gap-2 font-semibold tracking-tight text-[#111113]">
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#111113] text-white">
              <Box className="h-3.5 w-3.5" />
            </span>
            <span className="hidden sm:inline">3D Printing Virtual Lab</span>
          </div>

          <span className="hidden h-4 w-px bg-[#E4E4E7] sm:inline-block" />

          <label className="flex items-center gap-1.5 text-[#71717A]">
            <span className="hidden md:inline text-[11px] font-medium">Lab</span>
            <select
              aria-label="Guided Lab Scenario"
              data-testid="lab-selector"
              value={activeLab}
              onChange={(e) => setActiveLab(e.target.value as LabScenarioId)}
              className="max-w-[115px] sm:max-w-[150px] lg:max-w-[170px] truncate rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] transition hover:opacity-90 focus:outline-none"
            >
              {Object.values(LAB_DEFINITIONS).map((def) => (
                <option key={def.id} value={def.id}>
                  {def.title}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-1.5 text-[#71717A]">
            <span className="hidden lg:inline text-[11px] font-medium">Printer</span>
            <select
              aria-label="3D Printer Process"
              data-testid="printer-process-selector"
              value={printerProcess}
              onChange={(e) => setPrinterProcess(e.target.value as PrinterProcessType)}
              className="max-w-[125px] sm:max-w-[155px] truncate rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-2 py-1 text-[11px] font-semibold text-[var(--text-primary)] transition hover:opacity-90 focus:outline-none"
            >
              {(Object.entries(PRINTER_PROCESS_LABELS) as [PrinterProcessType, string][]).map(
                ([procId, label]) => (
                  <option key={procId} value={procId}>
                    {label}
                  </option>
                ),
              )}
            </select>
          </label>
        </div>

        {/* Center: Clean 3-Step Workflow Flow Indicator */}
        <div
          data-testid="workflow-step-pill"
          className="hidden xl:flex items-center gap-1 rounded-xl border border-[#E4E4E7] bg-[#F3F4F6]/85 px-2 py-1 text-[10px] font-medium"
        >
          {(
            [
              [1, '1. Prepare'],
              [2, '2. Print'],
              [3, '3. Finish'],
            ] as const
          ).map(([stepNum, label], idx) => (
            <div key={stepNum} className="flex items-center gap-1.5">
              {idx > 0 && <span className="text-[#D4D4D8]">→</span>}
              <span
                className={
                  workflowStep === stepNum
                    ? 'rounded-md bg-[#111113] px-2 py-0.5 font-semibold text-white'
                    : workflowStep > stepNum
                      ? 'text-[#111113]'
                      : 'text-[#71717A]'
                }
              >
                {label}
              </span>
            </div>
          ))}
        </div>

        {/* Right: Discreet Runtime Indicator + Unified Upload + Primary Print/Pause + Export Menu */}
        <div className="flex shrink-0 items-center gap-1.5">
          <div className="hidden lg:flex items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-[#F3F4F6]/80 px-2 py-1 text-[10px] font-medium text-[#52525B] tabular-nums">
            <span data-testid="renderer-badge" className="uppercase">
              {rendererBackend}
            </span>
            <span className="text-[#D4D4D8]">·</span>
            <span data-testid="coi-badge">
              {crossOriginIsolated ? 'SAB' : 'Transfer'}
            </span>
          </div>

          {/* Zero-Overlap Telemetry & AI Tutor Header Triggers */}
          <button
            type="button"
            data-testid="toggle-right-drawer"
            onClick={() => setRightDrawerOpen(!rightDrawerOpen)}
            title="Telemetry, Temperatures & Guided Lab Checklist"
            className={`touch-target flex h-8 items-center gap-1.5 rounded-xl border px-2 text-[11px] font-medium tabular-nums transition ${
              rightDrawerOpen
                ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-recessed)]'
            }`}
          >
            <Activity className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden xl:inline font-mono text-[10px]">
              {printerProcess === 'fdm'
                ? `${Math.round(nozzleTempActual)}/${Math.round(bedTempActual)}°C`
                : printerProcess === 'sls'
                  ? `${slsConfig.laserPowerW}W · ${slsConfig.bedPreheatC}°C`
                  : `405nm · ${slaConfig.exposureTimeS.toFixed(1)}s`}
            </span>
            {activeFaults.length > 0 && (
              <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
            )}
            <span className="hidden sm:inline font-mono text-[10px] opacity-85">
              {labEval.completedCount}/{labEval.totalCount}
            </span>
          </button>

          <button
            type="button"
            data-testid="toggle-ai-drawer"
            onClick={() => setChatDrawerOpen(!chatDrawerOpen)}
            title="AI Lab Assistant"
            className={`touch-target flex h-8 items-center gap-1 rounded-xl border px-2 text-[11px] font-medium transition ${
              chatDrawerOpen
                ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-recessed)]'
            }`}
          >
            <Bot className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden md:inline">AI</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".stl,.obj,.3mf,.glb,.gltf,.gcode,.gco,.g"
            onChange={handleFileUpload}
            className="hidden"
            data-testid="model-file-input"
          />
          <button
            type="button"
            data-testid="tutorial-btn"
            onClick={startTutorial}
            title="Start Interactive Walkthrough"
            className="touch-target flex h-8 items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 text-[11px] font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-recessed)]"
          >
            <GraduationCap className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
            <span className="hidden xl:inline">Tutorial</span>
          </button>

          <button
            type="button"
            data-testid="theme-toggle-btn"
            onClick={toggleThemeMode}
            title={themeMode === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            className="touch-target flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] transition hover:bg-[var(--bg-recessed)] hover:text-[var(--text-primary)]"
          >
            {themeMode === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            data-testid="upload-file-btn"
            onClick={() => fileInputRef.current?.click()}
            className="touch-target flex h-8 items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 text-[11px] font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-recessed)]"
          >
            <Upload className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
            <span className="hidden sm:inline">Upload</span>
          </button>

          <button
            type="button"
            data-testid="sim-play-btn"
            disabled={!canPrint}
            onClick={() => viewportActions?.setPlayback(!playing, speedMultiplier)}
            className="touch-target flex h-8 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3 text-[11px] font-semibold text-[var(--accent-fg)] shadow-xs transition hover:opacity-90 disabled:opacity-40"
          >
            {playing ? (
              <Pause className="h-3.5 w-3.5" />
            ) : (
              <Play className="h-3.5 w-3.5 fill-current" />
            )}
            <span>{playing ? 'Pause' : 'Print'}</span>
          </button>

          <div ref={menuRef} className="relative">
            <button
              type="button"
              data-testid="export-menu-btn"
              onClick={() => setExportMenuOpen((v) => !v)}
              className="flex h-8 items-center gap-1 rounded-xl border border-[#E4E4E7] bg-white px-2.5 text-[11px] font-medium text-[#111113] transition hover:bg-[#F3F4F6]"
            >
              <Download className="h-3.5 w-3.5 text-[#52525B]" />
              <span className="hidden sm:inline">Export</span>
              <ChevronDown className="h-3 w-3 text-[#71717A]" />
            </button>

            {exportMenuOpen && (
              <div className="absolute right-0 top-10 z-50 w-52 overflow-hidden rounded-xl border border-[#E4E4E7] bg-white/95 p-1 shadow-lg backdrop-blur-xl">
                <button
                  type="button"
                  onClick={handleExportGcode}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[11px] font-medium text-[#111113] hover:bg-[#F3F4F6]"
                >
                  <span>Export Toolpath</span>
                  <span className="font-mono text-[10px] text-[#71717A]">.gcode</span>
                </button>
                <button
                  type="button"
                  onClick={handleExport3mfArchive}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[11px] font-medium text-[#111113] hover:bg-[#F3F4F6]"
                >
                  <span>Export 3MF Project</span>
                  <span className="font-mono text-[10px] text-[#71717A]">.3mf</span>
                </button>
                <button
                  type="button"
                  data-testid="export-json-btn"
                  onClick={handleExportDiagnosticJson}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[11px] font-medium text-[#111113] hover:bg-[#F3F4F6]"
                >
                  <span>Diagnostic Report</span>
                  <span className="font-mono text-[10px] text-[#71717A]">.json</span>
                </button>
                <div className="my-1 h-px bg-[#E4E4E7]" />
                <button
                  type="button"
                  data-testid="open-storage-btn"
                  onClick={() => {
                    setExportMenuOpen(false);
                    setStorageModalOpen(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11px] font-medium text-[#52525B] hover:bg-[#F3F4F6] hover:text-[#111113]"
                >
                  <HardDrive className="h-3.5 w-3.5" />
                  <span>Local Cache &amp; OPFS</span>
                </button>
                <button
                  type="button"
                  data-testid="reset-session-btn"
                  onClick={() => {
                    setExportMenuOpen(false);
                    resetSession();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11px] font-medium text-[#52525B] hover:bg-[#F3F4F6] hover:text-[#111113]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset Studio Session</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Non-blocking Thin Hairline Slicing Progress Bar */}
        {slicingStatus === 'slicing' && (
          <div
            data-testid="slicing-progress-hairline"
            className="pointer-events-none absolute bottom-0 left-3 right-3 h-[2px] overflow-hidden rounded-full bg-[#E4E4E7]"
          >
            <div
              className="h-full bg-[#111113] transition-all duration-150"
              style={{ width: `${Math.max(8, Math.round(slicingProgress * 100))}%` }}
            />
          </div>
        )}
      </div>
    </header>
  );
});
