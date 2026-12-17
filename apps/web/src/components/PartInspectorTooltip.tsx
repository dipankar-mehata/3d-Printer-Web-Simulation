import { memo } from 'react';
import { Info, X } from 'lucide-react';
import type { PrinterPartMetadata } from '../viewport/PrinterRig';

export interface PartInspectorTooltipProps {
  meta: PrinterPartMetadata | null;
  clientX: number;
  clientY: number;
  containerRect: { left: number; top: number; width: number; height: number } | null;
  onClose: () => void;
}

export const PartInspectorTooltip = memo(function PartInspectorTooltip({
  meta,
  clientX,
  clientY,
  containerRect,
  onClose,
}: PartInspectorTooltipProps) {
  if (!meta || !containerRect) return null;

  const dialogW = Math.min(290, Math.max(210, containerRect.width - 20));
  const dialogH = 166;
  const relX = clientX - containerRect.left;
  const relY = clientY - containerRect.top;

  // Flip cleanly so tooltip never clips past Viewport B edges or overlaps menus
  const preferRight = relX + 16 + dialogW <= containerRect.width - 10;
  const rawLeft = preferRight ? relX + 16 : relX - dialogW - 16;
  const leftPx = Math.max(10, Math.min(containerRect.width - dialogW - 10, rawLeft));

  const preferBelow = relY + 16 + dialogH <= containerRect.height - 68;
  const rawTop = preferBelow ? relY + 16 : relY - dialogH - 16;
  const topPx = Math.max(10, Math.min(containerRect.height - dialogH - 68, rawTop));

  return (
    <div
      role="dialog"
      aria-label={`Part Inspector: ${meta.title}`}
      data-testid="part-inspector-dialog"
      onPointerDown={(e) => e.stopPropagation()}
      style={{
        left: `${leftPx}px`,
        top: `${topPx}px`,
        width: `${dialogW}px`,
        backgroundColor: 'color-mix(in srgb, var(--bg-surface) 84%, transparent)',
        backdropFilter: 'blur(14px)',
        WebkitBackdropFilter: 'blur(14px)',
      }}
      className="pointer-events-auto absolute z-30 rounded-2xl border border-[var(--border-subtle)] p-3 text-xs text-[var(--text-primary)] shadow-xl transition-opacity duration-200"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="rounded bg-[var(--accent)] px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-[var(--accent-fg)]">
              {meta.printerType}
            </span>
            <span className="flex items-center gap-1 text-[10px] font-medium text-[var(--text-secondary)]">
              <Info className="h-3 w-3" />
              Hardware Part
            </span>
          </div>
          <h4 className="mt-1 truncate text-xs font-semibold text-[var(--text-primary)]">
            {meta.title}
          </h4>
        </div>
        <button
          type="button"
          data-testid="part-inspector-close"
          onClick={onClose}
          title="Close Part Info"
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mt-2 space-y-1.5 text-[11px] leading-snug">
        <div>
          <span className="font-semibold text-[var(--text-primary)]">Uses: </span>
          <span className="text-[var(--text-secondary)]">{meta.uses}</span>
        </div>
        <div>
          <span className="font-semibold text-[var(--text-primary)]">Print Impact: </span>
          <span className="text-[var(--text-secondary)]">{meta.printImpact}</span>
        </div>
      </div>
    </div>
  );
});
