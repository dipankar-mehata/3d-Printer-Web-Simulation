import { memo, useCallback, useEffect, useState } from 'react';
import {
  Award,
  Clock,
  Download,
  GripHorizontal,
  Layers,
  Maximize2,
  Minimize2,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { computeRealLifeAnalytics, useLabStore } from '../store/useLabStore';
import { getSafeMinTopPx, useFloatingDrag } from '../utils/floatingDrag';

function formatRealTime(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, Math.round(seconds)) : 0;
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const rem = safe % 60;
  if (hrs > 0) return `${hrs}h ${mins}m ${rem}s`;
  return `${mins}m ${rem}s`;
}

export const FinishPage = memo(function FinishPage() {
  const activeMainView = useLabStore((s) => s.activeMainView);
  const endAnalysisFloating = useLabStore((s) => s.endAnalysisFloating);
  const setEndAnalysisFloating = useLabStore((s) => s.setEndAnalysisFloating);
  const dismissEndAnalysis = useLabStore((s) => s.dismissEndAnalysis);
  const setActiveMainView = useLabStore((s) => s.setActiveMainView);

  const sliceSlice = useLabStore(
    useShallow((s) => ({
      slicer: s.slicer,
      machine: s.machine,
      model: s.model,
      customGcodeName: s.customGcodeName,
      slicedGcode: s.slicedGcode,
      hasPrintableSupports: s.hasPrintableSupports,
      postPrintStage: s.postPrintStage,
      estimatedDurationSec: s.estimatedDurationSec,
      estimatedFilamentMm: s.estimatedFilamentMm,
      estimatedFilamentGrams: s.estimatedFilamentGrams,
      activeFaults: s.activeFaults,
      bedMeshReady: s.bedMeshReady,
      maxMeltSeverityRecorded: s.maxMeltSeverityRecorded,
      maxHeatBuildupRecorded: s.maxHeatBuildupRecorded,
      viewportActions: s.viewportActions,
    })),
  );

  const [winW, setWinW] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280,
  );
  useEffect(() => {
    const onResize = () => setWinW(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const floatSize =
    winW < 640 ? { w: Math.min(344, Math.max(280, winW - 20)), h: 420 } : { w: 368, h: 470 };

  const getDefaultFloatPos = useCallback(() => {
    if (typeof window === 'undefined') return { x: 16, y: 68 };
    // Avoid overlapping PiP in bottom-right: float top-left below CommandBar
    return { x: 16, y: getSafeMinTopPx(68) };
  }, []);

  const isVisible = activeMainView === 'finish';
  const drag = useFloatingDrag({
    active: isVisible && endAnalysisFloating,
    size: floatSize,
    getDefaultPos: getDefaultFloatPos,
    minTopPx: 62,
  });

  if (!isVisible) return null;

  const fullState = useLabStore.getState();
  const analytics = computeRealLifeAnalytics(fullState);
  const hasSupports =
    sliceSlice.hasPrintableSupports && sliceSlice.postPrintStage !== 'cleaned';

  const triggerDownload = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const safeMeters = Number.isFinite(sliceSlice.estimatedFilamentMm)
    ? (sliceSlice.estimatedFilamentMm / 1000).toFixed(2)
    : '0.00';
  const safeGrams = Number.isFinite(sliceSlice.estimatedFilamentGrams)
    ? sliceSlice.estimatedFilamentGrams.toFixed(1)
    : '0.0';

  const cardInner = (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl backdrop-blur-xl">
      {/* Header with Drag Handle (when Floating), Float/Dock Toggle, and Cut (x) Button */}
      <div
        data-testid={endAnalysisFloating ? 'finish-drag-handle' : undefined}
        onPointerDown={endAnalysisFloating ? drag.onHandlePointerDown : undefined}
        onPointerMove={endAnalysisFloating ? drag.onHandlePointerMove : undefined}
        onPointerUp={endAnalysisFloating ? drag.onHandlePointerUp : undefined}
        onPointerCancel={endAnalysisFloating ? drag.onHandlePointerUp : undefined}
        className={`flex shrink-0 items-start justify-between gap-2 border-b border-[var(--border-subtle)] px-3.5 py-2.5 ${
          endAnalysisFloating
            ? `touch-none select-none ${drag.dragging ? 'cursor-grabbing' : 'cursor-grab'}`
            : ''
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
            {endAnalysisFloating && (
              <GripHorizontal className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
            )}
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            <span>End Result Analysis</span>
          </div>
          <h2 className="mt-0.5 truncate text-sm font-bold text-[var(--text-primary)]">
            {sliceSlice.model?.name ?? sliceSlice.customGcodeName ?? 'Completed Print'}
          </h2>
        </div>

        <div
          className="flex shrink-0 items-center gap-1"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            data-testid="finish-float-btn"
            onClick={() => setEndAnalysisFloating(!endAnalysisFloating)}
            title={endAnalysisFloating ? 'Dock Analysis Panel' : 'Float & Drag Analysis Card'}
            className="touch-target flex h-8 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-2 text-[10px] font-semibold text-[var(--text-primary)] transition hover:opacity-85"
          >
            {endAnalysisFloating ? (
              <>
                <Minimize2 className="h-3 w-3" />
                <span>Dock</span>
              </>
            ) : (
              <>
                <Maximize2 className="h-3 w-3" />
                <span>Float</span>
              </>
            )}
          </button>

          <button
            type="button"
            data-testid="finish-cut-btn"
            aria-label="Close End Result Analysis"
            onClick={dismissEndAnalysis}
            title="Dismiss Analysis (Cut)"
            className="touch-target flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] transition hover:bg-[var(--bg-recessed)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="min-h-0 flex-1 overflow-y-auto p-3.5">
        {/* Key Real-Life Metrics Grid */}
        <div className="grid grid-cols-3 gap-2">
          <div
            data-testid="finish-quality-card"
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)] p-2.5"
          >
            <div className="flex items-center gap-1 text-[10px] font-medium text-[var(--text-secondary)]">
              <Award className="h-3 w-3" />
              Print Quality
            </div>
            <div className="mt-1 flex items-baseline gap-1 font-mono text-base font-bold text-[var(--text-primary)] tabular-nums">
              {analytics.qualityScore}%
              <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                ({analytics.qualityGrade})
              </span>
            </div>
          </div>

          <div
            data-testid="finish-strength-card"
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)] p-2.5"
          >
            <div className="flex items-center gap-1 text-[10px] font-medium text-[var(--text-secondary)]">
              <ShieldCheck className="h-3 w-3" />
              Strength
            </div>
            <div className="mt-1 text-xs font-bold text-[var(--text-primary)]">
              {analytics.strengthLabel}
            </div>
            <div className="font-mono text-[10px] text-[var(--text-secondary)] tabular-nums">
              {analytics.strengthScore}/100
            </div>
          </div>

          <div
            data-testid="finish-time-card"
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)] p-2.5"
          >
            <div className="flex items-center gap-1 text-[10px] font-medium text-[var(--text-secondary)]">
              <Clock className="h-3 w-3" />
              Print Time
            </div>
            <div className="mt-1 font-mono text-xs font-bold text-[var(--text-primary)] tabular-nums">
              {formatRealTime(analytics.realPrintTimeSec)}
            </div>
            <div className="font-mono text-[10px] text-[var(--text-secondary)] tabular-nums">
              {safeMeters}m · {safeGrams}g
            </div>
          </div>
        </div>

        {/* Summary Insights */}
        <div className="mt-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)] p-3">
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            <Layers className="h-3 w-3" />
            Calibration &amp; Cooling Summary
          </div>
          <ul className="mt-1.5 space-y-1 text-[11px] leading-relaxed text-[var(--text-secondary)]">
            {analytics.insights.map((line, i) => (
              <li key={i}>• {line}</li>
            ))}
          </ul>
        </div>

        {/* Actions */}
        <div className="mt-3.5 flex flex-col gap-2">
          {hasSupports && (
            <button
              type="button"
              data-testid="finish-cleanup-supports-btn"
              disabled={sliceSlice.postPrintStage === 'cleaning'}
              onClick={() => sliceSlice.viewportActions?.cleanupSupports()}
              className="touch-target flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] text-xs font-semibold text-[var(--accent-fg)] transition hover:opacity-90 disabled:opacity-50"
            >
              {sliceSlice.postPrintStage === 'cleaning'
                ? 'Detaching Supports...'
                : 'Clean Up Supports'}
            </button>
          )}

          <button
            type="button"
            data-testid="finish-new-print-btn"
            onClick={() => {
              setActiveMainView('studio');
              sliceSlice.viewportActions?.removeFinishedPart();
            }}
            className="touch-target flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-recessed)]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Remove Part &amp; Print New
          </button>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                const report = {
                  exportedAt: new Date().toISOString(),
                  model: sliceSlice.model?.name ?? sliceSlice.customGcodeName,
                  analytics,
                  slicer: sliceSlice.slicer,
                  machine: sliceSlice.machine,
                };
                triggerDownload(
                  `print-analytics-${Date.now()}.json`,
                  JSON.stringify(report, null, 2),
                  'application/json',
                );
              }}
              className="flex h-8 w-full items-center justify-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)] text-[10px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <Download className="h-3 w-3" />
              Report (.json)
            </button>
            <button
              type="button"
              onClick={() => {
                if (!sliceSlice.slicedGcode) return;
                triggerDownload(
                  `${(sliceSlice.model?.name ?? 'completed-print').replace(/\s+/g, '_')}.gcode`,
                  sliceSlice.slicedGcode,
                  'text/plain',
                );
              }}
              className="flex h-8 w-full items-center justify-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)] text-[10px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <Download className="h-3 w-3" />
              Toolpath (.gcode)
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  if (endAnalysisFloating) {
    return (
      <div
        ref={drag.containerRef}
        data-testid="finish-page"
        onPointerDown={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
        className="pointer-events-auto fixed left-0 top-0 z-30"
        style={{
          width: `${floatSize.w}px`,
          maxHeight: `${floatSize.h}px`,
          transform: `translate3d(${drag.pos.x}px, ${drag.pos.y}px, 0)`,
          willChange: drag.dragging ? 'transform' : 'auto',
        }}
      >
        {cardInner}
      </div>
    );
  }

  return (
    <aside
      data-testid="finish-page"
      className="fixed inset-x-2.5 bottom-2.5 top-[62px] z-40 flex flex-col sm:left-auto sm:right-3 sm:w-[360px] lg:static lg:inset-auto lg:z-20 lg:h-full lg:w-[348px] lg:shrink-0"
    >
      {cardInner}
    </aside>
  );
});
