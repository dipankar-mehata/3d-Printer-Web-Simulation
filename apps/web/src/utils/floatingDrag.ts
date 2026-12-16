import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';

export interface FloatingPoint {
  x: number;
  y: number;
}

export interface FloatingSize {
  w: number;
  h: number;
}

/**
 * Computes minimum top Y coordinate so floating cards never slip under the CommandBar.
 */
export function getSafeMinTopPx(fallback = 62): number {
  if (typeof document === 'undefined') return fallback;
  const header = document.querySelector('header');
  if (!header) return fallback;
  const bottom = Math.ceil(header.getBoundingClientRect().bottom);
  return Number.isFinite(bottom) && bottom > 0 ? Math.max(fallback, bottom + 8) : fallback;
}

/**
 * Computes safe screen-clamped coordinates for any floating window/card,
 * preserving top CommandBar clearance and mobile safe-area edges.
 */
export function clampFloatingPoint(
  pt: FloatingPoint,
  size: FloatingSize,
  minTopPx = 62,
): FloatingPoint {
  const safeTop = getSafeMinTopPx(minTopPx);
  if (typeof window === 'undefined') {
    return { x: Math.max(8, pt.x), y: Math.max(safeTop, pt.y) };
  }
  const winW = window.innerWidth;
  const winH = window.innerHeight;
  const minX = 8;
  const maxX = Math.max(minX, winW - size.w - 8);
  const minY = safeTop;
  const maxY = Math.max(minY, winH - size.h - 8);
  return {
    x: Math.round(Math.max(minX, Math.min(maxX, pt.x))),
    y: Math.round(Math.max(minY, Math.min(maxY, pt.y))),
  };
}

/**
 * Unified GPU-accelerated Pointer Events drag hook (Desktop Mouse + Mobile Touch)
 * that clamps inside viewport bounds on drag and window resize without triggering
 * background OrbitControls cameras.
 */
export function useFloatingDrag(options: {
  active: boolean;
  size: FloatingSize;
  getDefaultPos: () => FloatingPoint;
  minTopPx?: number;
  resetKey?: string;
}) {
  const { active, size, getDefaultPos, minTopPx = 62, resetKey = '' } = options;
  const [pos, setPos] = useState<FloatingPoint>(() => clampFloatingPoint(getDefaultPos(), size, minTopPx));
  const [dragging, setDragging] = useState(false);

  const posRef = useRef<FloatingPoint>(pos);
  posRef.current = pos;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const hasDraggedRef = useRef(false);
  const wasActiveRef = useRef(false);
  const prevResetKeyRef = useRef(resetKey);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  useEffect(() => {
    if (!active) {
      wasActiveRef.current = false;
      hasDraggedRef.current = false;
      dragRef.current = null;
      setDragging(false);
      return;
    }
    const keyChanged = prevResetKeyRef.current !== resetKey;
    prevResetKeyRef.current = resetKey;
    if (!wasActiveRef.current || !hasDraggedRef.current || keyChanged) {
      if (keyChanged) hasDraggedRef.current = false;
      setPos(clampFloatingPoint(getDefaultPos(), size, minTopPx));
      wasActiveRef.current = true;
    } else {
      setPos((prev) => clampFloatingPoint(prev, size, minTopPx));
    }
  }, [active, getDefaultPos, minTopPx, resetKey, size.h, size.w]);

  useEffect(() => {
    const handleResize = () => {
      if (!active) return;
      if (!hasDraggedRef.current) {
        setPos(clampFloatingPoint(getDefaultPos(), size, minTopPx));
      } else {
        setPos((prev) => clampFloatingPoint(prev, size, minTopPx));
      }
    };
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, [active, getDefaultPos, minTopPx, size.h, size.w]);

  const onHandlePointerDown = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: posRef.current.x,
      originY: posRef.current.y,
    };
    hasDraggedRef.current = true;
    setDragging(true);
  }, []);

  const onHandlePointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const s = dragRef.current;
      if (!s || s.pointerId !== e.pointerId) return;
      e.stopPropagation();
      const next = clampFloatingPoint(
        {
          x: s.originX + (e.clientX - s.startX),
          y: s.originY + (e.clientY - s.startY),
        },
        size,
        minTopPx,
      );
      posRef.current = next;
      if (containerRef.current) {
        containerRef.current.style.transform = `translate3d(${next.x}px, ${next.y}px, 0)`;
      }
    },
    [minTopPx, size.h, size.w],
  );

  const onHandlePointerUp = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    const s = dragRef.current;
    if (!s || s.pointerId !== e.pointerId) return;
    e.stopPropagation();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragRef.current = null;
    setDragging(false);
    setPos({ ...posRef.current });
  }, []);

  return {
    containerRef: containerRef as RefObject<HTMLDivElement | null>,
    pos,
    dragging,
    onHandlePointerDown,
    onHandlePointerMove,
    onHandlePointerUp,
  };
}
