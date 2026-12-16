import {
  Activity,
  AlertTriangle,
  Award,
  Bot,
  CheckCircle2,
  ChevronLeft,
  Info,
  X,
  XOctagon,
} from 'lucide-react';
import { evaluateLabProgress } from '../diagnostics/labEvaluator';
import { LAB_DEFINITIONS, useLabStore } from '../store/useLabStore';
import { TelemetryChart } from './TelemetryChart';

export function TelemetryDrawer() {
  const open = useLabStore((s) => s.rightDrawerOpen);
  const setOpen = useLabStore((s) => s.setRightDrawerOpen);
  const chatDrawerOpen = useLabStore((s) => s.chatDrawerOpen);
  const setChatDrawerOpen = useLabStore((s) => s.setChatDrawerOpen);

  const fullState = useLabStore();
  const {
    activeLab,
    nozzleTempActual,
    nozzleTempTarget,
    bedTempActual,
    bedTempTarget,
    fanRpm,
    volumetricFlowMm3S,
    diagnostics,
    activeFaults,
  } = fullState;
  const evaluation = evaluateLabProgress(fullState);
  const faultCount = diagnostics.filter((d) => d.severity !== 'info').length + activeFaults.length;

  // Compact Floating Status Pill when Right Drawer is closed
  if (!open) {
    return (
      <div className="pointer-events-none fixed right-4 top-[72px] z-10 flex items-center gap-1.5">
        <div className="pointer-events-auto flex items-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-white/82 px-2.5 py-1.5 text-[11px] text-[#111113] shadow-sm backdrop-blur-xl tabular-nums">
          <button
            type="button"
            data-testid="toggle-right-drawer"
            onClick={() => setOpen(true)}
            title="Expand Telemetry & Guided Lab Checklist"
            className="flex items-center gap-2 rounded-lg px-1 py-0.5 transition hover:bg-[#F3F4F6]"
          >
            <span className="font-mono text-[10px] font-medium text-[#111113]">
              <span className={nozzleTempActual > 120 ? 'text-[#B45309]' : ''}>
                {Math.round(nozzleTempActual)}°C
              </span>
              {' / '}
              {Math.round(bedTempActual)}°C
            </span>
            <span className="text-[#D4D4D8]">·</span>
            <span className="flex items-center gap-1 text-[10px] font-medium text-[#52525B]">
              {activeFaults.length > 0 && (
                <span className="h-1.5 w-1.5 rounded-full bg-red-600" />
              )}
              {faultCount > 0 ? `${activeFaults.length || faultCount} Alert` : 'Nominal'}
            </span>
            <span className="rounded bg-[#F3F4F6] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#52525B]">
              Lab {evaluation.completedCount}/{evaluation.totalCount}
            </span>
            <ChevronLeft className="h-3.5 w-3.5 text-[#71717A]" />
          </button>

          <span className="h-4 w-px bg-[#E4E4E7]" />

          <button
            type="button"
            data-testid="toggle-ai-drawer"
            onClick={() => setChatDrawerOpen(!chatDrawerOpen)}
            title="Open AI Lab Assistant"
            className={`flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-medium transition ${
              chatDrawerOpen
                ? 'bg-[#111113] text-white'
                : 'bg-[#F3F4F6] text-[#111113] hover:bg-[#E4E4E7]'
            }`}
          >
            <Bot className="h-3 w-3" />
            <span>AI Tutor</span>
          </button>
        </div>
      </div>
    );
  }

  const labDef = LAB_DEFINITIONS[activeLab];

  return (
    <aside className="fixed bottom-[76px] right-4 top-[72px] z-20 flex w-[328px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-[#E4E4E7] bg-white/88 text-xs text-[#111113] shadow-lg backdrop-blur-xl">
      <div className="flex items-center justify-between border-b border-[#E4E4E7] px-3.5 py-2.5">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold tracking-tight text-[#111113]">
          <Activity className="h-3.5 w-3.5 text-[#52525B]" />
          Telemetry &amp; Diagnostics
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            data-testid="toggle-ai-drawer"
            onClick={() => setChatDrawerOpen(!chatDrawerOpen)}
            className={`flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-medium transition ${
              chatDrawerOpen
                ? 'bg-[#111113] text-white'
                : 'border border-[#E4E4E7] bg-white text-[#111113] hover:bg-[#F3F4F6]'
            }`}
          >
            <Bot className="h-3 w-3" />
            <span>AI Tutor</span>
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            title="Collapse Drawer"
            className="rounded-lg p-1 text-[#71717A] transition hover:bg-[#F3F4F6] hover:text-[#111113]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3.5 space-y-4">
        {/* Guided Lab Objectives */}
        <div
          data-testid="lab-evaluator-card"
          className="rounded-xl border border-[#E4E4E7] bg-[#F3F4F6]/65 p-3 space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="text-[11px] font-semibold text-[#111113]">{labDef.title}</div>
            <span
              data-testid="lab-pass-badge"
              className={`flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                evaluation.passed
                  ? 'bg-[#111113] text-white'
                  : 'border border-[#E4E4E7] bg-white text-[#52525B]'
              }`}
            >
              {evaluation.passed && <Award className="h-3 w-3" />}
              {evaluation.completedCount}/{evaluation.totalCount}
              {evaluation.passed ? ' PASS' : ''}
            </span>
          </div>
          <p className="text-[11px] leading-snug text-[#71717A]">{labDef.subtitle}</p>
          <ul className="space-y-1.5 pt-1">
            {evaluation.objectives.map((obj) => (
              <li key={obj.id} className="flex items-start gap-2 text-[11px]">
                <CheckCircle2
                  className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                    obj.passed ? 'text-[#111113]' : 'text-[#D4D4D8]'
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <div className={obj.passed ? 'font-medium text-[#111113]' : 'text-[#52525B]'}>
                    {obj.label}
                  </div>
                  <div className="font-mono text-[10px] text-[#71717A] tabular-nums">{obj.detail}</div>
                </div>
              </li>
            ))}
          </ul>
        </div>

        {/* Monochromatic Live KPI Grid */}
        <div className="grid grid-cols-2 gap-2 tabular-nums">
          <div className="rounded-xl border border-[#E4E4E7] bg-white p-2.5">
            <div className="text-[10px] font-medium text-[#71717A]">Nozzle Temp</div>
            <div className="mt-0.5 font-mono text-sm font-semibold text-[#111113]">
              <span className={nozzleTempActual > 120 ? 'text-[#B45309]' : ''}>
                {nozzleTempActual.toFixed(1)}°C
              </span>{' '}
              <span className="text-[10px] font-normal text-[#71717A]">/ {nozzleTempTarget}°C</span>
            </div>
          </div>
          <div className="rounded-xl border border-[#E4E4E7] bg-white p-2.5">
            <div className="text-[10px] font-medium text-[#71717A]">Bed Temp</div>
            <div className="mt-0.5 font-mono text-sm font-semibold text-[#111113]">
              {bedTempActual.toFixed(1)}°C{' '}
              <span className="text-[10px] font-normal text-[#71717A]">/ {bedTempTarget}°C</span>
            </div>
          </div>
          <div className="rounded-xl border border-[#E4E4E7] bg-white p-2.5">
            <div className="text-[10px] font-medium text-[#71717A]">Part Fan</div>
            <div className="mt-0.5 font-mono text-sm font-semibold text-[#111113]">
              {Math.round(fanRpm)} RPM
            </div>
          </div>
          <div className="rounded-xl border border-[#E4E4E7] bg-white p-2.5">
            <div className="text-[10px] font-medium text-[#71717A]">Volumetric Flow Q</div>
            <div className="mt-0.5 font-mono text-sm font-semibold text-[#111113]">
              {volumetricFlowMm3S.toFixed(2)} mm³/s
            </div>
          </div>
        </div>

        {/* uPlot Telemetry */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-[#71717A]">
            <span className="font-medium text-[#52525B]">Thermal &amp; Flow</span>
            <span className="font-mono text-[10px]">60Hz Ink</span>
          </div>
          <TelemetryChart />
        </div>

        {/* Active Print Diagnostics Feed */}
        <div className="space-y-2">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#71717A]">
            Active Print Diagnostics ({diagnostics.length})
          </div>
          {diagnostics.length === 0 ? (
            <div className="rounded-xl border border-[#E4E4E7] bg-[#F3F4F6]/60 p-3 text-[11px] text-[#71717A]">
              No active faults detected. Parameter envelope nominal.
            </div>
          ) : (
            <div className="space-y-2">
              {diagnostics.map((d) => (
                <div
                  key={d.id}
                  className={`rounded-xl border p-2.5 text-[11px] ${
                    d.severity === 'critical'
                      ? 'border-red-600/30 bg-red-50/70 text-[#111113]'
                      : d.severity === 'warning'
                        ? 'border-amber-700/25 bg-amber-50/60 text-[#111113]'
                        : 'border-[#E4E4E7] bg-[#F3F4F6] text-[#111113]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-semibold">
                    {d.severity === 'critical' ? (
                      <XOctagon className="h-3.5 w-3.5 shrink-0 text-red-600" />
                    ) : d.severity === 'warning' ? (
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#B45309]" />
                    ) : (
                      <Info className="h-3.5 w-3.5 shrink-0 text-[#52525B]" />
                    )}
                    <span>{d.title}</span>
                  </div>
                  <p className="mt-1 text-[#52525B]">{d.message}</p>
                  <p className="mt-1 text-[10px] text-[#71717A]">Hint: {d.rootCauseHint}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
