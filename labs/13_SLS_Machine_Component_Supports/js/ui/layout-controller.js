export function createLayoutController({ store, stageEl, modelPane, printerPane, onLayoutChange }) {
  let pipPos = { left: null, top: null };
  let activePipDrag = null;

  const clampPip = (pane, left, top) => {
    const rect = pane.getBoundingClientRect();
    const w = rect.width || 260;
    const h = rect.height || 180;
    const maxL = Math.max(8, window.innerWidth - w - 8);
    const maxT = Math.max(56, window.innerHeight - h - 8);
    return {
      left: Math.max(8, Math.min(maxL, left)),
      top: Math.max(56, Math.min(maxT, top)),
    };
  };

  const applyPipPosition = (pane) => {
    if (pipPos.left === null || pipPos.top === null) {
      const w = window.innerWidth < 768 ? 168 : 280;
      const h = window.innerWidth < 768 ? 120 : 196;
      pipPos = {
        left: Math.max(8, window.innerWidth - w - 16),
        top: Math.max(60, window.innerHeight - h - 16),
      };
    }
    const clamped = clampPip(pane, pipPos.left, pipPos.top);
    pipPos = clamped;
    pane.style.left = `${clamped.left}px`;
    pane.style.top = `${clamped.top}px`;
    pane.style.right = 'auto';
    pane.style.bottom = 'auto';
  };

  const bindPipDrag = (pane) => {
    const handle = pane.querySelector('.pip-drag-handle');
    if (!handle) return;
    handle.addEventListener('pointerdown', (e) => {
      if (!pane.classList.contains('is-pip')) return;
      if (e.target.closest('button')) return;
      e.stopPropagation();
      const rect = pane.getBoundingClientRect();
      handle.setPointerCapture(e.pointerId);
      activePipDrag = {
        pane,
        pointerId: e.pointerId,
        offsetX: e.clientX - rect.left,
        offsetY: e.clientY - rect.top,
      };
    });
    handle.addEventListener('pointermove', (e) => {
      if (!activePipDrag || activePipDrag.pane !== pane) return;
      e.stopPropagation();
      const next = clampPip(pane, e.clientX - activePipDrag.offsetX, e.clientY - activePipDrag.offsetY);
      pipPos = next;
      pane.style.left = `${next.left}px`;
      pane.style.top = `${next.top}px`;
    });
    const endDrag = () => {
      activePipDrag = null;
    };
    handle.addEventListener('pointerup', endDrag);
    handle.addEventListener('pointercancel', endDrag);
  };

  bindPipDrag(modelPane);
  bindPipDrag(printerPane);

  const applyLayout = (layout) => {
    stageEl.classList.remove('layout-model-max', 'layout-printer-max');
    modelPane.classList.remove('is-pip', 'is-minimized');
    printerPane.classList.remove('is-pip', 'is-minimized');
    modelPane.style.left = '';
    modelPane.style.top = '';
    printerPane.style.left = '';
    printerPane.style.top = '';

    if (layout === 'max-model') {
      stageEl.classList.add('layout-model-max');
      printerPane.classList.add('is-pip');
      applyPipPosition(printerPane);
    } else if (layout === 'max-printer') {
      stageEl.classList.add('layout-printer-max');
      modelPane.classList.add('is-pip');
      applyPipPosition(modelPane);
    }

    // Auto-dismiss End Result Analysis on any view layout switch
    if (store.getState().showEndAnalysis) {
      store.setState({ showEndAnalysis: false, endAnalysisFloating: false });
    }

    if (onLayoutChange) onLayoutChange(layout);
  };

  window.addEventListener('resize', () => {
    const layout = store.getState().viewportLayout;
    if (layout === 'max-model') applyPipPosition(printerPane);
    if (layout === 'max-printer') applyPipPosition(modelPane);
  });

  store.subscribeKey('viewportLayout', (layout) => applyLayout(layout));
  applyLayout(store.getState().viewportLayout);

  return { applyLayout };
}
