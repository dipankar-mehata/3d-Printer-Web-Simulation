import { memo } from 'react';
import {
  Activity,
  AlertTriangle,
  Award,
  CheckCircle2,
  Info,
  X,
  XOctagon,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { evaluateLabProgress } from '../diagnostics/labEvaluator';
import { LAB_DEFINITIONS, useLabStore } from '../store/useLabStore';
import { TelemetryChart } from './TelemetryChart';

export const TelemetryDrawer = memo(function TelemetryDrawer() {
  const open = useLabStore((s) => s.rightDrawerOpen);
  const setOpen = useLabStore((s) => s.setRightDrawerOpen);

  const hud = useLabStore(
    useShallow((s) => ({
      printerProcess: s.printerProcess,
      slsConfig: s.slsConfig,
      slaConfig: s.slaConfig,
      activeLab: s.activeLab,
      nozzleTempActual: s.nozzleTempActual,
      nozzleTempTarget: s.nozzleTempTarget,
      bedTempActual: s.bedTempActual,
      bedTempTarget: s.bedTempTarget,
      partTempC: s.partTempC,
      fanRpm: s.fanRpm,
      volumetricFlowMm3S: s.volumetricFlowMm3S,
      diagnostics: s.diagnostics,
      activeFaults: s.activeFaults,
      completedObjectives: s.completedObjectives,
      bedMeshReady: s.bedMeshReady,
      homedAtLeastOnce: s.homedAtLeastOnce,
      slicer: s.slicer,
      machine: s.machine,
    })),
  );

  if (!open) return null;

  const evaluation = evaluateLabProgress(useLabStore.getState());
  const labDef = LAB_DEFINITIONS[hud.activeLab];

  return (
    <aside
      data-testid="telemetry-drawer"
      className="fixed inset-x-2.5 bottom-2.5 top-[62px] z-40 flex flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)] shadow-xl backdrop-blur-xl sm:left-auto sm:right-3 sm:w-[348px] lg:static lg:inset-auto lg:z-20 lg:h-full lg:w-[336px] lg:shrink-0"
    >
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-3.5 py-2.5">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold tracking-tight text-[var(--text-primary)]">
          <Activity className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
          Telemetry &amp; Diagnostics
        </span>
        <button
          type="button"
          onClick={() => setOpen(false)}
          title="Close Telemetry Drawer"
          className="touch-target rounded-lg p-1 text-[var(--text-secondary)] transition hover:bg-[var(--bg-recessed)] hover:text-[var(--text-primary)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3.5">
        {/* Guided Lab Objectives */}
        <div
          data-testid="lab-evaluator-card"
          className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)] p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="text-[11px] font-semibold text-[var(--text-primary)]">{labDef.title}</div>
            <span
              data-testid="lab-pass-badge"
              className={`flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                evaluation.passed
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
              }`}
            >
              {evaluation.passed && <Award className="h-3 w-3" />}
              {evaluation.completedCount}/{evaluation.totalCount}
              {evaluation.passed ? ' PASS' : ''}
            </span>
          </div>
          <p className="text-[11px] leading-snug text-[var(--text-secondary)]">{labDef.subtitle}</p>
          <ul className="space-y-1.5 pt-1">
            {evaluation.objectives.map((obj) => (
              <li key={obj.id} className="flex items-start gap-2 text-[11px]">
                <CheckCircle2
                  className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                    obj.passed ? 'text-[var(--text-primary)]' : 'text-[var(--border-subtle)]'
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <div className={obj.passed ? 'font-medium text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'}>
                    {obj.label}
                  </div>
                  <div className="font-mono text-[10px] text-[var(--text-secondary)] tabular-nums">{obj.detail}</div>
                </div>
              </li>
            ))}
          </ul>
        </div>

        {/* Process-Adaptive Live KPI Grid */}
        {hud.printerProcess === 'fdm' && (
          <div className="grid grid-cols-2 gap-2 tabular-nums">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
              <div className="text-[10px] font-medium text-[var(--text-secondary)]">Nozzle Temp</div>
              <div className="mt-0.5 font-mono text-sm font-semibold text-[var(--text-primary)]">
                <span className={hud.nozzleTempActual > 120 ? 'text-amber-600 dark:text-amber-400' : ''}>
                  {hud.nozzleTempActual.toFixed(1)}°C
                </span>{' '}
                <span className="text-[10px] font-normal text-[var(--text-secondary)]">/ {hud.nozzleTempTarget}°C</span>
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
              <div className="text-[10px] font-medium text-[var(--text-secondary)]">Bed Temp</div>
              <div className="mt-0.5 font-mono text-sm font-semibold text-[var(--text-primary)]">
                {hud.bedTempActual.toFixed(1)}°C{' '}
                <span className="text-[10px] font-normal text-[var(--text-secondary)]">/ {hud.bedTempTarget}°C</span>
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
              <div className="text-[10px] font-medium text-[var(--text-secondary)]">Part / Fan</div>
              <div className="mt-0.5 font-mono text-xs font-semibold text-[var(--text-primary)]">
                {hud.partTempC.toFixed(0)}°C · {Math.round(hud.fanRpm)} RPM
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
              <div className="text-[10px] font-medium text-[var(--text-secondary)]">Volumetric Flow Q</div>
              <div className="mt-0.5 font-mono text-sm font-semibold text-[var(--text-primary)]">
                {hud.volumetricFlowMm3S.toFixed(2)} mm³/s
              </div>
            </div>
          </div>
        )}

        {hud.printerProcess === 'sls' && (
          <div className="grid grid-cols-2 gap-2 tabular-nums">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
              <div className="text-[10px] font-medium text-[var(--text-secondary)]">Chamber Temp</div>
              <div className="mt-0.5 font-mono text-sm font-semibold text-[var(--text-primary)]">
                {hud.nozzleTempActual.toFixed(1)}°C{' '}
                <span className="text-[10px] font-normal text-[var(--text-secondary)]">/ {hud.slsConfig.chamberTempTargetC}°C</span>
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
              <div className="text-[10px] font-medium text-[var(--text-secondary)]">Powder Pre-Heat</div>
              <div className="mt-0.5 font-mono text-sm font-semibold text-[var(--text-primary)]">
                {hud.bedTempActual.toFixed(1)}°C{' '}
                <span className="text-[10px] font-normal text-[var(--text-secondary)]">/ {hud.slsConfig.bedPreheatC}°C</span>
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
              <div className="text-[10px] font-medium text-[var(--text-secondary)]">Laser Output</div>
              <div className="mt-0.5 font-mono text-sm font-semibold text-[var(--text-primary)]">
                {hud.slsConfig.laserPowerW} W · {hud.slsConfig.scanSpeedMmS} mm/s
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
              <div className="text-[10px] font-medium text-[var(--text-secondary)]">Recoater Roller</div>
              <div className="mt-0.5 font-mono text-xs font-semibold text-[var(--text-primary)]">
                {hud.slsConfig.recoaterSpeedMmS} mm/s · {hud.slsConfig.material}
              </div>
            </div>
          </div>
        )}

        {hud.printerProcess === 'sla' && (
          <div className="grid grid-cols-2 gap-2 tabular-nums">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
              <div className="text-[10px] font-medium text-[var(--text-secondary)]">UV Mask Wavelength</div>
              <div className="mt-0.5 font-mono text-sm font-semibold text-[var(--text-primary)]">
                405 nm UV LED
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
              <div className="text-[10px] font-medium text-[var(--text-secondary)]">Layer / Bottom Exp</div>
              <div className="mt-0.5 font-mono text-sm font-semibold text-[var(--text-primary)]">
                {hud.slaConfig.exposureTimeS.toFixed(1)}s / {hud.slaConfig.bottomExposureS}s
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
              <div className="text-[10px] font-medium text-[var(--text-secondary)]">Resin Vat Temp</div>
              <div className="mt-0.5 font-mono text-sm font-semibold text-[var(--text-primary)]">
                {hud.bedTempActual.toFixed(1)}°C{' '}
                <span className="text-[10px] font-normal text-[var(--text-secondary)]">/ {hud.slaConfig.vatTempTargetC}°C</span>
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
              <div className="text-[10px] font-medium text-[var(--text-secondary)]">Z-Peel Lift</div>
              <div className="mt-0.5 font-mono text-xs font-semibold text-[var(--text-primary)]">
                {hud.slaConfig.liftHeightMm.toFixed(1)}mm @ {hud.slaConfig.liftSpeedMmS}mm/s
              </div>
            </div>
          </div>
        )}

        {/* uPlot Telemetry */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
            <span className="font-medium text-[var(--text-primary)]">Thermal &amp; Flow</span>
            <span className="font-mono text-[10px]">60Hz Ink</span>
          </div>
          <TelemetryChart />
        </div>

        {/* Active Print Diagnostics Feed */}
        <div className="space-y-2">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            Active Print Diagnostics ({hud.diagnostics.length})
          </div>
          {hud.diagnostics.length === 0 ? (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)] p-3 text-[11px] text-[var(--text-secondary)]">
              No active faults detected. Parameter envelope nominal.
            </div>
          ) : (
            <div className="space-y-2">
              {hud.diagnostics.map((d) => (
                <div
                  key={d.id}
                  className={`rounded-xl border p-2.5 text-[11px] ${
                    d.severity === 'critical'
                      ? 'border-red-500/40 bg-red-500/10 text-[var(--text-primary)]'
                      : d.severity === 'warning'
                        ? 'border-amber-500/40 bg-amber-500/10 text-[var(--text-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-recessed)] text-[var(--text-primary)]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-semibold">
                    {d.severity === 'critical' ? (
                      <XOctagon className="h-3.5 w-3.5 shrink-0 text-red-500" />
                    ) : d.severity === 'warning' ? (
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                    ) : (
                      <Info className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
                    )}
                    <span>{d.title}</span>
                  </div>
                  <p className="mt-1 text-[var(--text-secondary)]">{d.message}</p>
                  <p className="mt-1 text-[10px] text-[var(--text-secondary)]">Hint: {d.rootCauseHint}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
});
