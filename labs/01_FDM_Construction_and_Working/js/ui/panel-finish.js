import { computeRealLifeAnalysis } from '../analysis/analysis-engine.js';
import { clearChildren, downloadTextFile, el } from '../core/dom.js';
import { formatDuration } from '../core/math-utils.js';
import { simFrameRef } from '../core/store.js';

export function mountFinishUI({ barEl, cardEl, store, printerViewport, onPrintNew }) {
  let drag = null;
  let floatPos = { left: 20, top: 80 };

  const bindDrag = (header) => {
    header.addEventListener('pointerdown', (e) => {
      if (!store.getState().endAnalysisFloating || e.target.closest('button')) return;
      e.stopPropagation();
      const rect = cardEl.getBoundingClientRect();
      header.setPointerCapture(e.pointerId);
      drag = { dx: e.clientX - rect.left, dy: e.clientY - rect.top };
    });
    header.addEventListener('pointermove', (e) => {
      if (!drag) return;
      e.stopPropagation();
      const maxL = Math.max(8, window.innerWidth - cardEl.offsetWidth - 8);
      const maxT = Math.max(56, window.innerHeight - cardEl.offsetHeight - 8);
      floatPos = {
        left: Math.max(8, Math.min(maxL, e.clientX - drag.dx)),
        top: Math.max(56, Math.min(maxT, e.clientY - drag.dy)),
      };
      cardEl.style.left = `${floatPos.left}px`;
      cardEl.style.top = `${floatPos.top}px`;
    });
    const end = () => { drag = null; };
    header.addEventListener('pointerup', end);
    header.addEventListener('pointercancel', end);
  };

  const render = () => {
    const st = store.getState();
    const isFinish = st.activeMainView === 'finish' && st.postPrintStage !== 'none';
    barEl.classList.toggle('hidden', !isFinish);
    cardEl.classList.toggle('hidden', !isFinish || !st.showEndAnalysis);
    if (!isFinish) return;

    const proc = st.printerProcess;
    const hasSupports = Boolean(st.hasPrintableSupports && !st.supportsRemoved && (st.compiledPlan?.totalActualSupportBeads || 0) > 0);

    // 1. Post-Print Bar (Clean printer-free actions only)
    clearChildren(barEl);
    barEl.appendChild(el('span', { className: 'badge', style: 'background:var(--success-bg);color:var(--success);border-color:var(--success-border);', text: 'Print Complete' }));

    if (proc === 'sls' && !st.slsPowderCleared) {
      barEl.appendChild(
        el('button', {
          type: 'button',
          className: 'btn btn-primary',
          text: 'Clear Powder / Dust',
          onClick: () => printerViewport.startFinishAnim('sls_dust', () => store.setState({ slsPowderCleared: true })),
        }),
      );
    }

    if (proc === 'sla' && !st.slaIpaWashed) {
      barEl.appendChild(
        el('button', {
          type: 'button',
          className: 'btn btn-primary',
          text: 'Run IPA Wash Tank',
          onClick: () => printerViewport.startFinishAnim('sla_wash', () => store.setState({ slaIpaWashed: true })),
        }),
      );
    } else if (proc === 'sla' && !st.slaUvCured) {
      barEl.appendChild(
        el('button', {
          type: 'button',
          className: 'btn btn-primary',
          text: 'Run 405nm UV Cure',
          onClick: () =>
            printerViewport.startFinishAnim('sla_cure', () => {
              store.setState({ slaUvCured: true });
              printerViewport.updateSurfaceQuality();
            }),
        }),
      );
    }

    if (hasSupports) {
      barEl.appendChild(
        el('button', {
          type: 'button',
          className: 'btn',
          text: 'Remove Supports',
          onClick: () => {
            printerViewport.triggerSupportShatter(
              st.slicer.supportsEnabled,
              st.compiledPlan?.totalActualSupportBeads || 0,
              (didRun) => {
                if (didRun) store.setState({ supportsRemoved: true });
              },
            );
          },
        }),
      );
    }

    if (!st.showEndAnalysis) {
      barEl.appendChild(
        el('button', {
          type: 'button',
          className: 'btn',
          text: 'Show Analysis',
          onClick: () => store.setState({ showEndAnalysis: true }),
        }),
      );
    }

    barEl.appendChild(
      el('button', {
        type: 'button',
        className: 'btn',
        text: 'Print New Structure',
        onClick: onPrintNew,
      }),
    );

    // 2. End Result Analysis Card (Cut ×, Float/Dock, Zero ghost/fan-off flash)
    if (!st.showEndAnalysis) return;
    const analysis = computeRealLifeAnalysis(st, simFrameRef);
    cardEl.classList.toggle('is-floating', st.endAnalysisFloating);
    if (st.endAnalysisFloating) {
      cardEl.style.left = `${floatPos.left}px`;
      cardEl.style.top = `${floatPos.top}px`;
    } else {
      cardEl.style.left = '';
      cardEl.style.top = '';
    }

    const header = el('div', { className: 'analysis-header' }, [
      el('div', {}, [
        el('div', { style: 'font-size:12px;font-weight:700;', text: 'End Result Analysis' }),
        el('div', { style: 'font-size:10px;color:var(--text-secondary);', text: `${analysis.processLabel} · ${analysis.materialLabel}` }),
      ]),
      el('div', { style: 'display:flex;gap:4px;' }, [
        el('button', {
          type: 'button',
          className: 'btn',
          style: 'height:24px;padding:0 7px;',
          text: st.endAnalysisFloating ? 'Dock' : 'Float',
          onClick: () => store.setState({ endAnalysisFloating: !store.getState().endAnalysisFloating }),
        }),
        el('button', {
          type: 'button',
          className: 'icon-btn',
          style: 'width:24px;height:24px;',
          title: 'Cut / Close Analysis',
          text: '×',
          onClick: () => store.setState({ showEndAnalysis: false, endAnalysisFloating: false }),
        }),
      ]),
    ]);
    bindDrag(header);

    clearChildren(cardEl);
    cardEl.appendChild(header);
    cardEl.appendChild(
      el('div', { className: 'analysis-body' }, [
        el('div', { className: 'analysis-metrics' }, [
          el('div', { className: 'kpi-box' }, [el('div', { className: 'kpi-label', text: 'Print Quality' }), el('div', { className: 'kpi-value tabular-nums', text: `${analysis.qualityScore}% (${analysis.qualityGrade})` })]),
          el('div', { className: 'kpi-box' }, [el('div', { className: 'kpi-label', text: 'Strength' }), el('div', { className: 'kpi-value tabular-nums', text: `${analysis.strengthMpa} MPa` })]),
          el('div', { className: 'kpi-box' }, [el('div', { className: 'kpi-label', text: 'Surface Finish (Ra)' }), el('div', { className: 'kpi-value tabular-nums', text: `${analysis.raUm} µm` })]),
          el('div', { className: 'kpi-box' }, [el('div', { className: 'kpi-label', text: 'Real-Life Time' }), el('div', { className: 'kpi-value tabular-nums', text: formatDuration(analysis.timeSec) })]),
        ]),
        el('div', { className: 'kpi-box' }, [
          el('div', { className: 'kpi-label', text: 'Material Used' }),
          el('div', { style: 'font-size:12px;font-weight:700;', text: analysis.materialUsedPrimary }),
          el('div', { style: 'font-size:10px;color:var(--text-secondary);margin-top:2px;', text: analysis.postStatus }),
        ]),
        el('ul', { className: 'analysis-insights' }, analysis.insights.map((line) => el('li', { text: line }))),
        el('div', { className: 'analysis-actions' }, [
          el('button', {
            type: 'button',
            className: 'btn',
            text: 'Export Report (.json)',
            onClick: () => downloadTextFile(`print-analysis-${proc}.json`, JSON.stringify(analysis, null, 2), 'application/json'),
          }),
        ]),
      ]),
    );
  };

  [
    'activeMainView',
    'postPrintStage',
    'showEndAnalysis',
    'endAnalysisFloating',
    'supportsRemoved',
    'slsPowderCleared',
    'slaIpaWashed',
    'slaUvCured',
    'hasPrintableSupports',
  ].forEach((k) => store.subscribeKey(k, render));

  render();
  return { render };
}
