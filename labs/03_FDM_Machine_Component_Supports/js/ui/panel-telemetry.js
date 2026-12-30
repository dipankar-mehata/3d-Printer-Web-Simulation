import { clearChildren, el } from '../core/dom.js';
import { simFrameRef } from '../core/store.js';

export function mountTelemetryPanel({ rootEl, store }) {
  const nozEl = el('div', { className: 'kpi-value mono tabular-nums', text: '24°C' });
  const bedEl = el('div', { className: 'kpi-value mono tabular-nums', text: '24°C' });
  const flowEl = el('div', { className: 'kpi-value mono tabular-nums', text: '0.0' });
  const fanEl = el('div', { className: 'kpi-value mono tabular-nums', text: '100%' });
  const canvas = el('canvas', { className: 'telemetry-chart-canvas' });

  clearChildren(rootEl);
  rootEl.appendChild(
    el('div', { className: 'telemetry-kpi-grid' }, [
      el('div', { className: 'kpi-box' }, [el('div', { className: 'kpi-label', text: 'Nozzle / Chamber' }), nozEl]),
      el('div', { className: 'kpi-box' }, [el('div', { className: 'kpi-label', text: 'Bed / Vat' }), bedEl]),
      el('div', { className: 'kpi-box' }, [el('div', { className: 'kpi-label', text: 'Flow (mm³/s)' }), flowEl]),
      el('div', { className: 'kpi-box' }, [el('div', { className: 'kpi-label', text: 'Fan Speed' }), fanEl]),
    ]),
  );
  rootEl.appendChild(el('div', { className: 'panel-card-title', text: 'Thermal History (Canvas 2D)' }));
  rootEl.appendChild(canvas);

  const drawChart = () => {
    const isDark = store.getState().theme === 'dark';
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(180, canvas.clientWidth || 300);
    const h = 132;
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // Subtle gridlines synced to theme
    ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.16)' : 'rgba(71,85,105,0.16)';
    ctx.lineWidth = 1;
    for (let i = 1; i <= 3; i++) {
      const y = (h / 4) * i;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    const hist = simFrameRef.telemetryHistory;
    const drawSeries = (arr, maxVal, color) => {
      if (arr.length < 2) return;
      ctx.beginPath();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      for (let i = 0; i < arr.length; i++) {
        const px = (i / Math.max(1, arr.length - 1)) * (w - 8) + 4;
        const py = h - 8 - Math.min(1, arr[i] / maxVal) * (h - 16);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    };
    drawSeries(hist.nozzle, 300, isDark ? '#f8fafc' : '#111317');
    drawSeries(hist.bed, 300, isDark ? '#94a3b8' : '#64748b');
  };

  const timer = window.setInterval(() => {
    nozEl.textContent = `${Math.round(simFrameRef.nozzleTempActual)}/${Math.round(simFrameRef.nozzleTempTarget)}°C`;
    bedEl.textContent = `${Math.round(simFrameRef.bedTempActual)}/${Math.round(simFrameRef.bedTempTarget)}°C`;
    flowEl.textContent = simFrameRef.volumetricFlowMm3S.toFixed(1);
    fanEl.textContent = `${Math.round(simFrameRef.fanPercent)}%`;
    drawChart();
  }, 160);

  return {
    dispose: () => window.clearInterval(timer),
    redraw: drawChart,
  };
}
