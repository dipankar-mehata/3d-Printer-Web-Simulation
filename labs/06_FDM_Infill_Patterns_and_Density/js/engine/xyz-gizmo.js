import * as THREE from 'three';
import { el } from '../core/dom.js';

const AXES_DEF = [
  { axis: '+X', label: 'X', vec: new THREE.Vector3(1, 0, 0), color: '#ef4444', positive: true },
  { axis: '-X', label: '-X', vec: new THREE.Vector3(-1, 0, 0), color: '#fca5a5', positive: false },
  { axis: '+Y', label: 'Y', vec: new THREE.Vector3(0, 1, 0), color: '#22c55e', positive: true },
  { axis: '-Y', label: '-Y', vec: new THREE.Vector3(0, -1, 0), color: '#86efac', positive: false },
  { axis: '+Z', label: 'Z', vec: new THREE.Vector3(0, 0, 1), color: '#3b82f6', positive: true },
  { axis: '-Z', label: '-Z', vec: new THREE.Vector3(0, 0, -1), color: '#93c5fd', positive: false },
];

export function mountXyzGizmo(container, opts) {
  const { getCameraQuaternion, onSnapAxis, onOrbitDelta, testIdPrefix = 'gizmo' } = opts;

  let helpOpen = false;
  let projected = [];
  let dragState = null;
  let rafId = 0;
  let disposed = false;

  const helpPopover = el('div', {
    className: 'gizmo-help-popover hidden',
    role: 'dialog',
    'aria-label': '3D Viewport Controls Guide',
  }, [
    el('div', { className: 'field-row', style: 'margin-bottom:6px;font-weight:700;' }, [
      el('span', { text: '3D Controls Guide' }),
      el('button', {
        type: 'button',
        className: 'icon-btn',
        style: 'width:20px;height:20px;',
        text: '×',
        onClick: () => {
          helpOpen = false;
          helpPopover.classList.add('hidden');
        },
      }),
    ]),
    el('div', { style: 'color:var(--text-secondary);display:flex;flex-direction:column;gap:4px;' }, [
      el('p', { style: 'margin:0;' }, [
        el('strong', { style: 'color:var(--text-primary);', text: 'Windows / Mac: ' }),
        'Left-drag rotate, Right-drag (or Shift+drag) pan, Scroll zoom, Click/drag XYZ globe.',
      ]),
      el('p', { style: 'margin:0;' }, [
        el('strong', { style: 'color:var(--text-primary);', text: 'Mobile (iOS / Android): ' }),
        '1-finger rotate, 2-finger pinch zoom & pan, Tap XYZ globe axes (incl. -Y).',
      ]),
    ]),
  ]);

  const helpBtn = el('button', {
    type: 'button',
    className: 'icon-btn',
    title: '3D Viewport Controls Guide',
    'data-testid': `${testIdPrefix}-controls-help`,
    style: 'border-radius:999px;width:24px;height:24px;',
    text: '?',
    onClick: (e) => {
      e.stopPropagation();
      helpOpen = !helpOpen;
      helpPopover.classList.toggle('hidden', !helpOpen);
    },
  });

  const canvas = el('canvas', {
    className: 'xyz-gizmo-canvas',
    'data-testid': `${testIdPrefix}-xyz-globe`,
    title: 'Drag to orbit or click +X/-X/+Y/-Y/+Z/-Z to snap view',
  });

  const helpWrap = el('div', { style: 'position:relative;' }, [helpBtn, helpPopover]);
  const root = el('div', { className: 'xyz-gizmo-wrap' }, [helpWrap, canvas]);
  root.addEventListener('pointerdown', (e) => e.stopPropagation());
  container.appendChild(root);

  canvas.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    canvas.setPointerCapture(e.pointerId);
    dragState = { startX: e.clientX, startY: e.clientY, lastX: e.clientX, lastY: e.clientY, moved: false };
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!dragState) return;
    const dx = e.clientX - dragState.lastX;
    const dy = e.clientY - dragState.lastY;
    if (Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY) > 4) {
      dragState.moved = true;
    }
    dragState.lastX = e.clientX;
    dragState.lastY = e.clientY;
    if (dragState.moved && onOrbitDelta) onOrbitDelta(dx, dy);
  });

  canvas.addEventListener('pointerup', (e) => {
    const d = dragState;
    dragState = null;
    if (!d || d.moved) return;
    const rect = canvas.getBoundingClientRect();
    const lx = e.clientX - rect.left;
    const ly = e.clientY - rect.top;
    let best = null;
    let bestDist = 15;
    for (const item of projected) {
      const dist = Math.hypot(lx - item.sx, ly - item.sy);
      if (dist <= bestDist) {
        bestDist = dist;
        best = item;
      }
    }
    if (best && onSnapAxis) onSnapAxis(best.axis);
  });

  const invQuat = new THREE.Quaternion();
  const tmpVec = new THREE.Vector3();

  const render = () => {
    if (disposed) return;
    const camQuat = getCameraQuaternion();
    if (camQuat) {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const size = 76;
        if (canvas.width !== size * dpr || canvas.height !== size * dpr) {
          canvas.width = size * dpr;
          canvas.height = size * dpr;
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, size, size);

        const cx = size * 0.5;
        const cy = size * 0.5;
        const armR = 24;

        invQuat.copy(camQuat).invert();
        projected = AXES_DEF.map((def) => {
          tmpVec.copy(def.vec).applyQuaternion(invQuat);
          return {
            axis: def.axis,
            label: def.label,
            sx: cx + tmpVec.x * armR,
            sy: cy - tmpVec.y * armR,
            sz: tmpVec.z,
            color: def.color,
            positive: def.positive,
          };
        }).sort((a, b) => a.sz - b.sz);

        ctx.beginPath();
        ctx.arc(cx, cy, 34, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(128, 134, 148, 0.16)';
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(128, 134, 148, 0.34)';
        ctx.stroke();

        for (const item of projected) {
          if (item.positive) {
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.lineTo(item.sx, item.sy);
            ctx.lineWidth = 2;
            ctx.strokeStyle = item.color;
            ctx.stroke();
          }
          const r = item.positive ? 8.2 : item.axis === '-Y' ? 7.4 : 6.4;
          ctx.beginPath();
          ctx.arc(item.sx, item.sy, r, 0, Math.PI * 2);
          ctx.fillStyle = item.positive ? item.color : 'rgba(30, 41, 59, 0.85)';
          ctx.fill();
          if (!item.positive) {
            ctx.lineWidth = 1.4;
            ctx.strokeStyle = item.color;
            ctx.stroke();
          }
          ctx.fillStyle = '#ffffff';
          ctx.font = item.positive
            ? 'bold 9px system-ui, sans-serif'
            : 'bold 7.5px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(item.label, item.sx, item.sy + 0.5);
        }
      }
    }
    rafId = requestAnimationFrame(render);
  };

  rafId = requestAnimationFrame(render);

  return {
    root,
    setVisible(v) {
      root.classList.toggle('hidden', !v);
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(rafId);
      root.remove();
    },
  };
}
