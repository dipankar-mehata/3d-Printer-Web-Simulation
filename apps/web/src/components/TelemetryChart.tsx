import { useEffect, useRef } from 'react';
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import { transientTelemetry, useLabStore } from '../store/useLabStore';

const WINDOW_SAMPLES = 120;

export function TelemetryChart() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const themeMode = useLabStore((s) => s.themeMode);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const isDark = themeMode === 'dark';

    const times = new Array<number>(WINDOW_SAMPLES).fill(0).map((_, i) => i - WINDOW_SAMPLES);
    const nozzleActual = new Array<number>(WINDOW_SAMPLES).fill(24);
    const nozzleTarget = new Array<number>(WINDOW_SAMPLES).fill(0);
    const bedActual = new Array<number>(WINDOW_SAMPLES).fill(24);
    const partTemp = new Array<number>(WINDOW_SAMPLES).fill(24);
    const flowRate = new Array<number>(WINDOW_SAMPLES).fill(0);

    const plot = new uPlot(
      {
        width: Math.max(240, el.clientWidth || 280),
        height: 146,
        cursor: { show: false },
        legend: { show: true },
        scales: {
          x: { time: false },
          temp: { range: [0, 280] },
          flow: { range: [0, 20] },
        },
        axes: [
          {
            stroke: isDark ? '#a1a1aa' : '#71717a',
            grid: { stroke: isDark ? 'rgba(244,244,246,0.08)' : 'rgba(17,17,19,0.06)' },
            values: (_u, vals) => vals.map((v) => `${Math.round(v)}s`),
          },
          {
            scale: 'temp',
            stroke: isDark ? '#a1a1aa' : '#52525b',
            grid: { stroke: isDark ? 'rgba(244,244,246,0.08)' : 'rgba(17,17,19,0.06)' },
            size: 34,
          },
          {
            scale: 'flow',
            side: 1,
            stroke: isDark ? '#a1a1aa' : '#71717a',
            grid: { show: false },
            size: 30,
          },
        ],
        series: [
          {},
          { label: 'Noz °C', stroke: isDark ? '#f4f4f6' : '#111113', width: 2, scale: 'temp' },
          { label: 'Target', stroke: isDark ? '#71717a' : '#a1a1aa', width: 1.25, dash: [4, 4], scale: 'temp' },
          { label: 'Bed °C', stroke: isDark ? '#a1a1aa' : '#52525b', width: 1.5, scale: 'temp' },
          { label: 'Part °C', stroke: isDark ? '#fb7185' : '#e11d48', width: 1.35, dash: [2, 2], scale: 'temp' },
          { label: 'Flow', stroke: isDark ? '#f59e0b' : '#b45309', width: 1.4, scale: 'flow' },
        ],
      },
      [times, nozzleActual, nozzleTarget, bedActual, partTemp, flowRate],
      el,
    );

    let sampleIdx = 0;
    const interval = setInterval(() => {
      sampleIdx += 1;
      times.push(Math.round(transientTelemetry.simTimeSec * 10) / 10 || sampleIdx * 0.1);
      nozzleActual.push(Number.isFinite(transientTelemetry.nozzleTempActual) ? transientTelemetry.nozzleTempActual : 24);
      nozzleTarget.push(Number.isFinite(transientTelemetry.nozzleTempTarget) ? transientTelemetry.nozzleTempTarget : 0);
      bedActual.push(Number.isFinite(transientTelemetry.bedTempActual) ? transientTelemetry.bedTempActual : 24);
      partTemp.push(Number.isFinite(transientTelemetry.partTempC) ? transientTelemetry.partTempC : 24);
      flowRate.push(Number.isFinite(transientTelemetry.volumetricFlowMm3S) ? transientTelemetry.volumetricFlowMm3S : 0);
      if (times.length > WINDOW_SAMPLES) {
        times.shift();
        nozzleActual.shift();
        nozzleTarget.shift();
        bedActual.shift();
        partTemp.shift();
        flowRate.shift();
      }
      plot.setData([times, nozzleActual, nozzleTarget, bedActual, partTemp, flowRate]);
    }, 100);

    const ro = new ResizeObserver(() => {
      if (el.clientWidth > 100) {
        plot.setSize({ width: el.clientWidth, height: 146 });
      }
    });
    ro.observe(el);

    return () => {
      clearInterval(interval);
      ro.disconnect();
      plot.destroy();
    };
  }, [themeMode]);

  return (
    <div
      ref={containerRef}
      data-testid="uplot-thermal-container"
      className="w-full overflow-hidden rounded-xl border border-[#E4E4E7] bg-white p-1.5"
    />
  );
}
