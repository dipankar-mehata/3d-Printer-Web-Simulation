import * as THREE from 'three';
import { el } from '../core/dom.js';

export function createPartInspector({ container, camera, getActiveRigRoot, isEnabled, onFocusNode = null }) {
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let downPos = null;
  let activeMeta = null;
  let highlighted = [];

  const tooltip = el('div', {
    className: 'part-inspector-tooltip hidden',
    role: 'dialog',
    'data-testid': 'part-inspector-dialog',
  });
  container.appendChild(tooltip);

  const clearHighlight = () => {
    for (const item of highlighted) {
      item.mesh.material = item.origMat;
      item.cloned.forEach((m) => m.dispose());
    }
    highlighted = [];
  };

  const applyHighlight = (node, partId) => {
    clearHighlight();
    node.traverse((obj) => {
      if (!obj.isMesh) return;
      const meta = obj.userData?.partInfo;
      if (meta && meta.id !== partId) return;
      const origMat = obj.material;
      const list = Array.isArray(origMat) ? origMat : [origMat];
      const cloned = list.map((m) => {
        const c = m.clone();
        if (c.emissive) {
          c.emissive.setHex(0x38bdf8);
          c.emissiveIntensity = Math.max(c.emissiveIntensity || 0, 0.38);
        }
        return c;
      });
      obj.material = Array.isArray(origMat) ? cloned : cloned[0];
      highlighted.push({ mesh: obj, origMat, cloned });
    });
  };

  const showTooltip = (meta, clientX = null, clientY = null, tourNav = null) => {
    const rect = container.getBoundingClientRect();
    const w = Math.min(310, Math.max(230, rect.width - 20));
    tooltip.style.width = `${w}px`;
    tooltip.style.maxHeight = `${Math.max(130, rect.height - 24)}px`;
    tooltip.style.overflowY = 'auto';

    const kids = [
      el('div', { className: 'field-row', style: 'margin-bottom:6px;' }, [
        el('div', { style: 'display:flex;align-items:center;gap:6px;min-width:0;' }, [
          el('span', { className: 'badge', style: 'background:var(--accent);color:var(--accent-fg);', text: meta.printerType.toUpperCase() }),
          el('strong', { style: 'font-size:11.5px;overflow-wrap:break-word;', text: meta.title }),
        ]),
        el('button', {
          type: 'button',
          className: 'icon-btn',
          style: 'width:22px;height:22px;flex-shrink:0;',
          text: '×',
          onClick: () => {
            if (tourNav?.onClose) tourNav.onClose();
            hide();
          },
        }),
      ]),
      el('p', { style: 'margin:0 0 5px;color:var(--text-secondary);font-size:11px;line-height:1.45;' }, [
        el('strong', { style: 'color:var(--text-primary);', text: 'Uses: ' }),
        meta.uses,
      ]),
      el('p', { style: 'margin:0;color:var(--text-secondary);font-size:11px;line-height:1.45;' }, [
        el('strong', { style: 'color:var(--text-primary);', text: 'Working: ' }),
        meta.printImpact,
      ]),
    ];

    if (tourNav) {
      kids.push(
        el('div', { className: 'field-row', style: 'margin-top:9px;padding-top:8px;border-top:1px solid var(--border-subtle);' }, [
          el('button', {
            type: 'button',
            className: 'btn',
            style: 'height:24px;padding:0 8px;',
            disabled: tourNav.index <= 0,
            text: 'Back',
            onClick: () => tourNav.onBack(),
          }),
          el('span', { className: 'mono tabular-nums', style: 'font-size:10px;color:var(--text-secondary);', text: `${tourNav.index + 1} / ${tourNav.total}` }),
          el('button', {
            type: 'button',
            className: 'btn btn-primary',
            style: 'height:24px;padding:0 10px;',
            text: tourNav.index >= tourNav.total - 1 ? 'Done' : 'Next',
            onClick: () => tourNav.onNext(),
          }),
        ]),
      );
    }

    tooltip.replaceChildren(...kids);
    tooltip.classList.remove('hidden');

    const h = Math.min(rect.height - 20, Math.max(130, tooltip.offsetHeight || 168));
    let left = 14;
    let top = 14;
    if (clientX !== null && clientY !== null) {
      const relX = clientX - rect.left;
      const relY = clientY - rect.top;
      left = relX + 14 + w <= rect.width - 10 ? relX + 14 : relX - w - 14;
      top = relY + 14 + h <= rect.height - 14 ? relY + 14 : relY - h - 14;
    }
    left = Math.max(10, Math.min(rect.width - w - 10, left));
    top = Math.max(10, Math.min(rect.height - h - 12, top));
    tooltip.style.left = `${Math.round(left)}px`;
    tooltip.style.top = `${Math.round(top)}px`;
  };

  const hide = () => {
    activeMeta = null;
    tooltip.classList.add('hidden');
    clearHighlight();
  };

  const findPart = (obj, rigRoot) => {
    let cur = obj;
    let firstMeta = null;
    let topNode = null;
    while (cur && cur !== rigRoot) {
      const m = cur.userData?.partInfo;
      if (m) {
        if (!firstMeta) {
          firstMeta = m;
          topNode = cur;
        } else if (m.id === firstMeta.id) {
          topNode = cur;
        }
      }
      cur = cur.parent;
    }
    return firstMeta && topNode ? { meta: firstMeta, node: topNode } : null;
  };

  const onDown = (e) => {
    downPos = { x: e.clientX, y: e.clientY, t: performance.now() };
  };

  const onUp = (e) => {
    const start = downPos;
    downPos = null;
    if (!start || !isEnabled()) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) >= 6) return; // ignore orbit/pan drags
    if (performance.now() - start.t > 450) return; // ignore long presses/drags
    if (e.target.closest('.part-inspector-tooltip, .xyz-gizmo-wrap, button, input, select')) return;

    const rigRoot = getActiveRigRoot();
    if (!rigRoot || !rigRoot.visible) return;
    const rect = container.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;

    ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObject(rigRoot, true);
    let found = null;
    for (const h of hits) {
      if (!h.object.visible) continue;
      found = findPart(h.object, rigRoot);
      if (found) break;
    }
    if (!found) {
      hide();
      return;
    }
    if (activeMeta && activeMeta.id === found.meta.id) {
      hide();
      return;
    }
    activeMeta = found.meta;
    applyHighlight(found.node, found.meta.id);
    if (onFocusNode) onFocusNode(found.node);
    showTooltip(found.meta, e.clientX, e.clientY);
  };

  container.addEventListener('pointerdown', onDown);
  container.addEventListener('pointerup', onUp);

  return {
    tick() {},
    reset: hide,
    getPartsList() {
      const rigRoot = getActiveRigRoot();
      if (!rigRoot) return [];
      const seen = new Map();
      rigRoot.traverse((obj) => {
        const m = obj.userData?.partInfo;
        if (m && !seen.has(m.id)) {
          seen.set(m.id, { meta: m, node: obj });
        }
      });
      return Array.from(seen.values());
    },
    highlightPart(partId, tourNav = null) {
      const item = this.getPartsList().find((p) => p.meta.id === partId);
      if (!item) return null;
      activeMeta = item.meta;
      applyHighlight(item.node, item.meta.id);
      if (onFocusNode) onFocusNode(item.node);
      showTooltip(item.meta, null, null, tourNav);
      return item.meta;
    },
    dispose() {
      clearHighlight();
      container.removeEventListener('pointerdown', onDown);
      container.removeEventListener('pointerup', onUp);
      tooltip.remove();
    },
  };
}
