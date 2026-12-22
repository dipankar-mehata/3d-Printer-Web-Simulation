import { type CSSProperties, type PointerEvent as ReactPointerEvent, useCallback, useEffect, useState } from 'react';
import { ArrowLeftRight, GripHorizontal, Maximize2, Minimize2 } from 'lucide-react';
import { CommandBar } from '../components/CommandBar';
import { ChatbotDrawer } from '../components/ChatbotDrawer';
import { FinishPage } from '../components/FinishPage';
import { ModelStudioPane } from '../components/ModelStudioPane';
import { StorageModal } from '../components/StorageModal';
import { TelemetryDrawer } from '../components/TelemetryDrawer';
import { TutorialOverlay } from '../components/TutorialOverlay';
import { ViewportPane } from '../components/ViewportPane';
import { LabStepLockEngine } from '../labs/LabStepLockEngine';
import { useLabStore } from '../store/useLabStore';
import { useFloatingDrag } from '../utils/floatingDrag';

function getPipDimensions(viewportW: number, collapsed: boolean): { w: number; h: number } {
  if (collapsed) return { w: 228, h: 42 };
  if (viewportW < 640) return { w: 248, h: 176 };
  return { w: 328, h: 240 };
}

function PipWindowHeader({
  title,
  draggingPip,
  pipCollapsed,
  onSwap,
  onRestore,
  onToggleCollapse,
  onPointerDown,
  onPointerMove,
  onPointerUp,
}: {
  title: string;
  draggingPip: boolean;
  pipCollapsed: boolean;
  onSwap: () => void;
  onRestore: () => void;
  onToggleCollapse: () => void;
  onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerUp: (e: ReactPointerEvent<HTMLDivElement>) => void;
}) {
  return (
    <div
      data-testid="pip-drag-handle"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      className={`flex h-[32px] touch-none select-none items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 text-[10px] font-semibold text-[var(--text-primary)] backdrop-blur-md ${
        draggingPip ? 'cursor-grabbing' : 'cursor-grab'
      }`}
    >
      <span className="flex items-center gap-1.5">
        <GripHorizontal className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
        {title}
      </span>
      <div className="flex items-center gap-1" onPointerDown={(e) => e.stopPropagation()}>
        <button
          type="button"
          data-testid="pip-swap-btn"
          onClick={onSwap}
          title="Swap Viewports"
          className="rounded px-1.5 py-0.5 text-[var(--text-primary)] hover:bg-[var(--bg-recessed)]"
        >
          <ArrowLeftRight className="h-3 w-3" />
        </button>
        <button
          type="button"
          data-testid="pip-restore-btn"
          onClick={onRestore}
          title="Restore Split View"
          className="rounded px-1.5 py-0.5 text-[var(--text-primary)] hover:bg-[var(--bg-recessed)]"
        >
          <Maximize2 className="h-3 w-3" />
        </button>
        <button
          type="button"
          data-testid="pip-collapse-btn"
          onClick={onToggleCollapse}
          title={pipCollapsed ? 'Expand PiP' : 'Collapse PiP'}
          className="rounded px-1.5 py-0.5 text-[var(--text-primary)] hover:bg-[var(--bg-recessed)]"
        >
          <Minimize2 className="h-3 w-3" />
        </button>
      </div>
    </div>
  );
}

export function WorkspaceShell() {
  const viewportLayout = useLabStore((s) => s.viewportLayout);
  const pipCollapsed = useLabStore((s) => s.pipCollapsed);
  const rightDrawerOpen = useLabStore((s) => s.rightDrawerOpen);
  const chatDrawerOpen = useLabStore((s) => s.chatDrawerOpen);
  const activeMainView = useLabStore((s) => s.activeMainView);
  const endAnalysisFloating = useLabStore((s) => s.endAnalysisFloating);
  const setViewportLayout = useLabStore((s) => s.setViewportLayout);
  const setPipCollapsed = useLabStore((s) => s.setPipCollapsed);

  const isMaxModel = viewportLayout === 'max-model';
  const isMaxPrinter = viewportLayout === 'max-printer';
  const isPipActive = isMaxModel || isMaxPrinter;
  const desktopRightDocked =
    rightDrawerOpen || chatDrawerOpen || (activeMainView === 'finish' && !endAnalysisFloating);

  const [winWidth, setWinWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280,
  );
  useEffect(() => {
    const onResize = () => setWinWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  const pipSize = getPipDimensions(winWidth, pipCollapsed);

  const getDefaultPipPos = useCallback(() => {
    if (typeof window === 'undefined') return { x: 880, y: 460 };
    const winW = window.innerWidth;
    const winH = window.innerHeight;
    const rightReserve = desktopRightDocked && winW >= 1024 ? 376 : 16;
    return {
      x: winW - pipSize.w - rightReserve,
      y: winH - pipSize.h - 76,
    };
  }, [desktopRightDocked, pipSize.h, pipSize.w]);

  const pipDrag = useFloatingDrag({
    active: isPipActive,
    size: pipSize,
    getDefaultPos: getDefaultPipPos,
    minTopPx: 62,
    resetKey: `${viewportLayout}:${desktopRightDocked ? 'dock' : 'open'}`,
  });

  const pipStyle: CSSProperties = {
    left: 0,
    top: 0,
    width: `${pipSize.w}px`,
    height: `${pipSize.h}px`,
    transform: `translate3d(${pipDrag.pos.x}px, ${pipDrag.pos.y}px, 0)`,
    willChange: pipDrag.dragging ? 'transform' : 'auto',
  };

  const pipOuterClass =
    'pointer-events-auto fixed z-30 overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl';

  return (
    <div
      data-testid="workspace-shell"
      className="safe-area-shell relative flex h-[100dvh] w-screen flex-col overflow-hidden bg-[var(--bg-app)] text-[var(--text-primary)] select-none"
    >
      <CommandBar />

      {/* Non-Overlapping Flex Workspace Stage + Dedicated Right Panel Dock */}
      <main className="relative flex min-h-0 flex-1 flex-col gap-2.5 overflow-hidden p-2.5 sm:p-3 lg:flex-row">
        {/* Primary Dual-Viewport Stage */}
        <div className="relative flex min-h-0 flex-1 flex-col gap-2.5 overflow-hidden lg:flex-row">
          <div
            ref={isMaxPrinter ? pipDrag.containerRef : undefined}
            data-testid={isMaxPrinter ? 'pip-window' : undefined}
            onPointerDown={isMaxPrinter ? (e) => e.stopPropagation() : undefined}
            onWheel={isMaxPrinter ? (e) => e.stopPropagation() : undefined}
            className={
              isMaxModel
                ? 'h-full w-full'
                : isMaxPrinter
                  ? pipOuterClass
                  : 'min-h-0 flex-1 lg:w-1/2'
            }
            style={isMaxPrinter ? pipStyle : undefined}
          >
            {isMaxPrinter && (
              <PipWindowHeader
                title="PiP: Model Studio"
                draggingPip={pipDrag.dragging}
                pipCollapsed={pipCollapsed}
                onSwap={() => setViewportLayout('max-model')}
                onRestore={() => setViewportLayout('split')}
                onToggleCollapse={() => setPipCollapsed(!pipCollapsed)}
                onPointerDown={pipDrag.onHandlePointerDown}
                onPointerMove={pipDrag.onHandlePointerMove}
                onPointerUp={pipDrag.onHandlePointerUp}
              />
            )}
            <div className={isMaxPrinter ? 'h-[calc(100%-32px)] w-full' : 'h-full w-full'}>
              <ModelStudioPane />
            </div>
          </div>

          <div
            ref={isMaxModel ? pipDrag.containerRef : undefined}
            data-testid={isMaxModel ? 'pip-window' : undefined}
            onPointerDown={isMaxModel ? (e) => e.stopPropagation() : undefined}
            onWheel={isMaxModel ? (e) => e.stopPropagation() : undefined}
            className={
              isMaxPrinter
                ? 'h-full w-full'
                : isMaxModel
                  ? pipOuterClass
                  : 'min-h-0 flex-1 lg:w-1/2'
            }
            style={isMaxModel ? pipStyle : undefined}
          >
            {isMaxModel && (
              <PipWindowHeader
                title="PiP: 3D Printer"
                draggingPip={pipDrag.dragging}
                pipCollapsed={pipCollapsed}
                onSwap={() => setViewportLayout('max-printer')}
                onRestore={() => setViewportLayout('split')}
                onToggleCollapse={() => setPipCollapsed(!pipCollapsed)}
                onPointerDown={pipDrag.onHandlePointerDown}
                onPointerMove={pipDrag.onHandlePointerMove}
                onPointerUp={pipDrag.onHandlePointerUp}
              />
            )}
            <div className={isMaxModel ? 'h-[calc(100%-32px)] w-full' : 'h-full w-full'}>
              <ViewportPane />
            </div>
          </div>
        </div>

        {/* Dedicated Right Panel Column (In-Flow on Desktop >=1024px, Zero-Overlap Sheet on <1024px) */}
        <TelemetryDrawer />
        <FinishPage />
        <ChatbotDrawer />
      </main>

      <StorageModal />
      <TutorialOverlay />
      <LabStepLockEngine />
    </div>
  );
}
