import { memo, useEffect, useRef, useState } from 'react';
import { HelpCircle, X } from 'lucide-react';
import * as THREE from 'three';

export type GizmoAxis = '+X' | '-X' | '+Y' | '-Y' | '+Z' | '-Z';

interface OrientationGizmoProps {
  getCameraQuaternion: () => THREE.Quaternion | null;
  onSnapAxis: (axis: GizmoAxis) => void;
  onOrbitDelta: (dx: number, dy: number) => void;
  visible?: boolean;
  testIdPrefix?: string;
}

interface ProjectedAxis {
  axis: GizmoAxis;
  label: string;
  sx: number;
  sy: number;
  sz: number;
  color: string;
  positive: boolean;
}

const AXES_DEF: Array<{ axis: GizmoAxis; label: string; vec: THREE.Vector3; color: string; positive: boolean }> = [
  { axis: '+X', label: 'X', vec: new THREE.Vector3(1, 0, 0), color: '#ef4444', positive: true },
  { axis: '-X', label: '-X', vec: new THREE.Vector3(-1, 0, 0), color: '#fca5a5', positive: false },
  { axis: '+Y', label: 'Y', vec: new THREE.Vector3(0, 1, 0), color: '#22c55e', positive: true },
  { axis: '-Y', label: '-Y', vec: new THREE.Vector3(0, -1, 0), color: '#86efac', positive: false },
  { axis: '+Z', label: 'Z', vec: new THREE.Vector3(0, 0, 1), color: '#3b82f6', positive: true },
  { axis: '-Z', label: '-Z', vec: new THREE.Vector3(0, 0, -1), color: '#93c5fd', positive: false },
];

export const OrientationGizmo = memo(function OrientationGizmo({
  getCameraQuaternion,
  onSnapAxis,
  onOrbitDelta,
  visible = true,
  testIdPrefix = 'gizmo',
}: OrientationGizmoProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const projectedRef = useRef<ProjectedAxis[]>([]);
  const dragRef = useRef<{ startX: number; startY: number; lastX: number; lastY: number; moved: boolean } | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);

  useEffect(() => {
    if (!visible) return;
    let rafId = 0;
    const invQuat = new THREE.Quaternion();
    const tmpVec = new THREE.Vector3();

    const draw = () => {
      const canvas = canvasRef.current;
      const camQuat = getCameraQuaternion();
      if (canvas && camQuat) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const size = 72;
          if (canvas.width !== size * dpr || canvas.height !== size * dpr) {
            canvas.width = size * dpr;
            canvas.height = size * dpr;
          }
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, size, size);

          const cx = size * 0.5;
          const cy = size * 0.5;
          const armR = 23;

          invQuat.copy(camQuat).invert();
          const projected: ProjectedAxis[] = AXES_DEF.map((def) => {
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

          projectedRef.current = projected;

          // Subtle globe circle
          ctx.beginPath();
          ctx.arc(cx, cy, 32, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(128, 134, 148, 0.14)';
          ctx.fill();
          ctx.lineWidth = 1;
          ctx.strokeStyle = 'rgba(128, 134, 148, 0.28)';
          ctx.stroke();

          // Draw axis arms & handles back-to-front
          for (const item of projected) {
            if (item.positive) {
              ctx.beginPath();
              ctx.moveTo(cx, cy);
              ctx.lineTo(item.sx, item.sy);
              ctx.lineWidth = 2;
              ctx.strokeStyle = item.color;
              ctx.stroke();
            }

            const r = item.positive ? 8 : item.axis === '-Y' ? 7 : 6;
            ctx.beginPath();
            ctx.arc(item.sx, item.sy, r, 0, Math.PI * 2);
            ctx.fillStyle = item.positive ? item.color : 'rgba(51, 65, 85, 0.82)';
            ctx.fill();
            if (!item.positive) {
              ctx.lineWidth = 1.4;
              ctx.strokeStyle = item.color;
              ctx.stroke();
            }

            ctx.fillStyle = '#ffffff';
            ctx.font = item.positive
              ? 'bold 9px system-ui, -apple-system, sans-serif'
              : 'bold 7.5px system-ui, -apple-system, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(item.label, item.sx, item.sy + 0.5);
          }
        }
      }
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [visible, getCameraQuaternion]);

  if (!visible) return null;

  return (
    <div
      className="pointer-events-auto absolute right-2.5 top-2.5 z-10 flex items-start gap-1.5"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="relative">
        <button
          type="button"
          data-testid={`${testIdPrefix}-controls-help`}
          onClick={() => setHelpOpen((o) => !o)}
          title="3D Viewport Controls Guide"
          className="flex h-6 w-6 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] shadow-sm backdrop-blur-md hover:text-[var(--text-primary)]"
        >
          <HelpCircle className="h-3.5 w-3.5" />
        </button>
        {helpOpen && (
          <div
            role="dialog"
            aria-label="3D Controls Guide"
            className="absolute right-0 top-8 z-40 w-60 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 text-[10px] leading-snug text-[var(--text-primary)] shadow-xl backdrop-blur-md"
          >
            <div className="mb-1.5 flex items-center justify-between font-semibold">
              <span>3D Viewport Controls</span>
              <button
                type="button"
                onClick={() => setHelpOpen(false)}
                className="rounded p-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
            <div className="space-y-1 text-[var(--text-secondary)]">
              <p>
                <strong className="text-[var(--text-primary)]">Windows / Mac:</strong> Left-drag rotate, Right-drag (or Shift+drag) pan, Scroll zoom, Click/drag XYZ globe.
              </p>
              <p>
                <strong className="text-[var(--text-primary)]">Mobile (iOS / Android):</strong> 1-finger rotate, 2-finger pinch zoom &amp; pan, Tap XYZ globe axes.
              </p>
            </div>
          </div>
        )}
      </div>

      <canvas
        ref={canvasRef}
        data-testid={`${testIdPrefix}-xyz-globe`}
        title="Drag to orbit or click X/Y/Z handles to snap view"
        style={{ width: 72, height: 72, touchAction: 'none' }}
        className="cursor-grab rounded-full active:cursor-grabbing"
        onPointerDown={(e) => {
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          dragRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            lastX: e.clientX,
            lastY: e.clientY,
            moved: false,
          };
        }}
        onPointerMove={(e) => {
          const d = dragRef.current;
          if (!d) return;
          const dx = e.clientX - d.lastX;
          const dy = e.clientY - d.lastY;
          if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 4) {
            d.moved = true;
          }
          d.lastX = e.clientX;
          d.lastY = e.clientY;
          if (d.moved) {
            onOrbitDelta(dx, dy);
          }
        }}
        onPointerUp={(e) => {
          const d = dragRef.current;
          dragRef.current = null;
          if (!d || d.moved) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const lx = e.clientX - rect.left;
          const ly = e.clientY - rect.top;
          let best: ProjectedAxis | null = null;
          let bestDist = 14;
          for (const item of projectedRef.current) {
            const dist = Math.hypot(lx - item.sx, ly - item.sy);
            if (dist <= bestDist) {
              bestDist = dist;
              best = item;
            }
          }
          if (best) {
            onSnapAxis(best.axis);
          }
        }}
      />
    </div>
  );
});
